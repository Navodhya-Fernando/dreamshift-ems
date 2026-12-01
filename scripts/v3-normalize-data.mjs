#!/usr/bin/env node
/**
 * EMS 3.0 data normalisation.
 *
 * The database still holds records written by the old Streamlit app (snake_case fields, ids stored
 * as strings, assignees stored as an email or a name). Every API query therefore has to match each
 * field several ways, which stops MongoDB from using its indexes. This script copies the legacy
 * values into the canonical fields the Next.js models use, so queries can later be simplified.
 *
 *   node scripts/v3-normalize-data.mjs            # dry run (default): report only, changes nothing
 *   node scripts/v3-normalize-data.mjs --apply    # save a backup file, then write the changes
 *   node scripts/v3-normalize-data.mjs --restore backups/<file>.json   # undo an applied run
 *
 * Safety: additive only. It sets missing canonical fields and converts string ids to ObjectIds;
 * it never deletes documents or removes the legacy fields, so the current app keeps working.
 * --apply first writes the original value of every changed field to backups/, so --restore can undo it.
 * Reads MONGODB_URI and DB_NAME from .env in the project folder (or .env.local, or the shell).
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { BSON, MongoClient, ObjectId } from 'mongodb';

const APPLY = process.argv.includes('--apply');
const BATCH = 500;

/** Reads .env (then .env.local for anything still missing). Variables already set in the shell win. */
function loadEnvFiles() {
  for (const file of ['.env', '.env.local']) {
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!m || line.trim().startsWith('#') || process.env[m[1]]) continue;
      let value = m[2];
      if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
      else value = value.replace(/\s+#.*$/, '');
      process.env[m[1]] = value;
    }
  }
}

const isHexId = v => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v);
const toId = v => (v instanceof ObjectId ? v : isHexId(v) ? new ObjectId(v) : null);
const toDate = v => {
  if (!v || v instanceof Date) return v instanceof Date ? v : null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Dates saved as text (older app versions sent ISO strings straight to the database) become real dates; empty text becomes null. */
export const textDates = (label, fields) => [label, doc => {
  const set = {};
  for (const f of fields) {
    const v = doc[f];
    if (typeof v !== 'string') continue;
    if (!v.trim()) { set[f] = null; continue; }
    const d = toDate(v);
    if (d) set[f] = d;
  }
  if (Array.isArray(doc.subtasks) && fields.includes('dueDate') && doc.subtasks.some(s => typeof s?.dueDate === 'string')) {
    set.subtasks = doc.subtasks.map(s => (typeof s?.dueDate === 'string' ? { ...s, dueDate: s.dueDate.trim() ? toDate(s.dueDate) : null } : s));
  }
  return Object.keys(set).length ? set : null;
}];

/** Each rule returns the $set for one document, or null when nothing needs to change. */
export function taskRules(usersByEmail, usersByName) {
  return [
    ['tasks.projectId from project_id / string id', t => {
      if (t.projectId instanceof ObjectId) return null;
      const id = toId(t.projectId) || toId(t.project_id);
      return id ? { projectId: id } : null;
    }],
    ['tasks.assigneeIds from assigneeId / assignee (email or name)', t => {
      if (Array.isArray(t.assigneeIds) && t.assigneeIds.length && t.assigneeIds.every(v => v instanceof ObjectId)) return null;
      const ids = new Map();
      for (const v of Array.isArray(t.assigneeIds) ? t.assigneeIds : []) { const id = toId(v); if (id) ids.set(String(id), id); }
      const single = toId(t.assigneeId);
      if (single) ids.set(String(single), single);
      if (typeof t.assignee === 'string' && t.assignee.trim()) {
        const key = t.assignee.trim();
        const u = usersByEmail.get(key.toLowerCase()) || usersByName.get(key.toLowerCase());
        if (u) ids.set(String(u), u);
      }
      return ids.size ? { assigneeIds: [...ids.values()] } : null;
    }],
    ['tasks.dueDate from due_date', t => (t.dueDate || !t.due_date ? null : toDate(t.due_date) && { dueDate: toDate(t.due_date) })],
    ['tasks.startDate from start_date', t => (t.startDate || !t.start_date ? null : toDate(t.start_date) && { startDate: toDate(t.start_date) })],
    ['tasks.createdAt from created_at', t => (t.createdAt || !t.created_at ? null : toDate(t.created_at) && { createdAt: toDate(t.created_at) })],
    textDates('tasks: text dates -> dates', ['dueDate', 'startDate', 'endDate', 'createdAt', 'updatedAt']),
    ['tasks.status upper-cased', t => (typeof t.status === 'string' && t.status !== t.status.toUpperCase() ? { status: t.status.toUpperCase() } : null)],
  ];
}

export const projectRules = [
  ['projects.workspaceId from workspace_id / string id', p => {
    if (p.workspaceId instanceof ObjectId) return null;
    const id = toId(p.workspaceId) || toId(p.workspace_id);
    return id ? { workspaceId: id } : null;
  }],
  ['projects.deadline from end_date', p => (p.deadline || !p.end_date ? null : toDate(p.end_date) && { deadline: toDate(p.end_date) })],
  ['projects.createdAt from created_at', p => (p.createdAt || !p.created_at ? null : toDate(p.created_at) && { createdAt: toDate(p.created_at) })],
  textDates('projects: text dates -> dates', ['deadline', 'startDate', 'endDate', 'createdAt', 'updatedAt']),
];

/** Works out every change for one collection without writing anything. */
export async function plan(db, collection, rules) {
  const stats = Object.fromEntries(rules.map(([name]) => [name, { count: 0, samples: [] }]));
  const changes = [];
  let scanned = 0;
  for await (const doc of db.collection(collection).find({})) {
    scanned++;
    const set = {};
    for (const [name, rule] of rules) {
      const patch = rule(doc);
      if (!patch) continue;
      Object.assign(set, patch);
      stats[name].count++;
      if (stats[name].samples.length < 3) stats[name].samples.push(String(doc._id));
    }
    if (!Object.keys(set).length) continue;
    // Remember each field's value before the change (absent fields are recorded as absent) so --restore can undo it exactly.
    const before = {}, absent = [];
    for (const key of Object.keys(set)) { if (key in doc) before[key] = doc[key]; else absent.push(key); }
    changes.push({ collection, _id: doc._id, set, before, absent });
  }
  return { scanned, stats, changes };
}

export async function applyChanges(db, changes) {
  let written = 0;
  for (let i = 0; i < changes.length; i += BATCH) {
    const byCollection = new Map();
    for (const c of changes.slice(i, i + BATCH)) {
      const list = byCollection.get(c.collection) || [];
      list.push({ updateOne: { filter: { _id: c._id }, update: { $set: c.set } } });
      byCollection.set(c.collection, list);
    }
    for (const [collection, ops] of byCollection) written += (await db.collection(collection).bulkWrite(ops, { ordered: false })).modifiedCount;
  }
  return written;
}

export async function restore(db, file) {
  const entries = BSON.EJSON.parse(fs.readFileSync(file, 'utf8'));
  let restored = 0;
  for (const e of entries) {
    const update = {};
    if (Object.keys(e.before).length) update.$set = e.before;
    if (e.absent.length) update.$unset = Object.fromEntries(e.absent.map(k => [k, '']));
    restored += (await db.collection(e.collection).updateOne({ _id: e._id }, update)).modifiedCount;
  }
  console.log(`Restored ${restored} of ${entries.length} documents from ${file}.`);
}

async function main() {
  loadEnvFiles();
  const uri = process.env.MONGODB_URI;
  if (!uri) { console.error('MONGODB_URI is not set. Add it to .env in the project folder.'); process.exit(1); }
  if (!/^mongodb(\+srv)?:\/\//.test(uri)) { console.error('MONGODB_URI must start with mongodb:// or mongodb+srv:// — check the value in .env.'); process.exit(1); }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db(process.env.DB_NAME || 'dreamshift');
  console.log(`${APPLY ? 'APPLYING' : 'DRY RUN'} on database "${db.databaseName}"\n`);

  const users = await db.collection('users').find({}, { projection: { email: 1, name: 1 } }).toArray();
  const usersByEmail = new Map(users.filter(u => u.email).map(u => [String(u.email).toLowerCase(), u._id]));
  const usersByName = new Map();
  for (const u of users) { const k = String(u.name || '').toLowerCase(); if (k) usersByName.set(k, usersByName.has(k) ? null : u._id); }
  for (const [k, v] of usersByName) if (!v) usersByName.delete(k); // ambiguous names are never guessed

  const restoreFile = process.argv[process.argv.indexOf('--restore') + 1];
  if (process.argv.includes('--restore')) {
    if (!restoreFile || !fs.existsSync(restoreFile)) { console.error('Usage: npm run db:normalize -- --restore backups/<file>.json'); process.exit(1); }
    await restore(db, restoreFile);
    await client.close();
    return;
  }

  const report = {
    tasks: await plan(db, 'tasks', taskRules(usersByEmail, usersByName)),
    projects: await plan(db, 'projects', projectRules),
  };
  for (const [collection, r] of Object.entries(report)) {
    console.log(`${collection}: ${r.scanned} scanned`);
    for (const [name, s] of Object.entries(r.stats)) console.log(`  ${String(s.count).padStart(6)}  ${name}${s.samples.length ? `  (e.g. ${s.samples.join(', ')})` : ''}`);
  }
  const changes = [...report.tasks.changes, ...report.projects.changes];
  if (!APPLY) {
    console.log(`\n${changes.length} documents would change. Nothing was written. Run with --apply to make the changes (a backup file is saved first).`);
  } else if (!changes.length) {
    console.log('\nNothing to change.');
  } else {
    fs.mkdirSync('backups', { recursive: true });
    const file = `backups/v3-normalize-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    fs.writeFileSync(file, BSON.EJSON.stringify(changes.map(({ collection, _id, before, absent }) => ({ collection, _id, before, absent })), undefined, 1, { relaxed: false }));
    console.log(`\nBackup of the original values saved to ${file}`);
    const written = await applyChanges(db, changes);
    console.log(`Updated ${written} documents. To undo: npm run db:normalize -- --restore ${file}`);
    await db.collection('migration_runs').insertOne({ name: 'v3-normalize-data', at: new Date(), backupFile: file, updated: written,
      counts: Object.fromEntries(Object.entries(report).map(([k, r]) => [k, Object.fromEntries(Object.entries(r.stats).map(([n, s]) => [n, s.count]))])) });
  }
  await client.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(err => { console.error(err); process.exit(1); });
}
