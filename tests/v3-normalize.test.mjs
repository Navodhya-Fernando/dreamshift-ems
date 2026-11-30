import test from 'node:test';
import assert from 'node:assert/strict';
import { BSON, ObjectId } from 'mongodb';
import { taskRules, projectRules } from '../scripts/v3-normalize-data.mjs';

const u1 = new ObjectId(), u2 = new ObjectId(), p1 = new ObjectId(), w1 = new ObjectId();
const rules = taskRules(new Map([['afrah@dreamshift.net', u1]]), new Map([['arafat', u2]]));
const patch = (doc, list = rules) => Object.assign({}, ...list.map(([, rule]) => rule(doc) || {}));

test('legacy task fields are copied into canonical fields', () => {
  const set = patch({ project_id: String(p1), assignee: 'Afrah@DreamShift.net', due_date: '2026-12-04', status: 'in_progress' });
  assert.ok(set.projectId.equals(p1));
  assert.deepEqual(set.assigneeIds.map(String), [String(u1)]);
  assert.equal(set.dueDate.toISOString().slice(0, 10), '2026-12-04');
  assert.equal(set.status, 'IN_PROGRESS');
});

test('assignees match by unique name and merge with existing ids', () => {
  const set = patch({ projectId: p1, assigneeId: String(u1), assignee: 'arafat' });
  assert.deepEqual(set.assigneeIds.map(String).sort(), [String(u1), String(u2)].sort());
});

test('already-canonical tasks and unknown assignees produce no change', () => {
  assert.deepEqual(patch({ projectId: p1, assigneeIds: [u1], dueDate: new Date(), status: 'DONE' }), {});
  assert.deepEqual(patch({ projectId: p1, assignee: 'someone unknown' }), {});
});

test('invalid ids and dates are never written', () => {
  assert.deepEqual(patch({ project_id: 'not-an-id', due_date: 'someday' }), {});
});

test('project workspace and deadline are normalised', () => {
  const set = patch({ workspace_id: String(w1), end_date: '2026-12-18' }, projectRules);
  assert.ok(set.workspaceId.equals(w1));
  assert.equal(set.deadline.toISOString().slice(0, 10), '2026-12-18');
});

const clone = v => BSON.EJSON.parse(BSON.EJSON.stringify(v, { relaxed: false }), { relaxed: false });

// A tiny in-memory stand-in for the MongoDB collections the script touches.
function fakeDb(data) {
  const match = (doc, id) => String(doc._id) === String(id);
  const apply = (doc, u) => { Object.assign(doc, u.$set || {}); for (const k of Object.keys(u.$unset || {})) delete doc[k]; };
  return {
    collection: name => ({
      find: () => ({ async *[Symbol.asyncIterator]() { for (const d of data[name]) yield clone(d); } }),
      bulkWrite: async ops => { for (const o of ops) apply(data[name].find(d => match(d, o.updateOne.filter._id)), o.updateOne.update); return { modifiedCount: ops.length }; },
      updateOne: async (f, u) => { apply(data[name].find(d => match(d, f._id)), u); return { modifiedCount: 1 }; },
    }),
  };
}

test('apply then restore returns every document to its original state', async () => {
  const { plan, applyChanges, restore } = await import('../scripts/v3-normalize-data.mjs');
  const fs = await import('node:fs');
  const original = [
    { _id: new ObjectId(), projectId: String(p1), assignee: 'afrah@dreamshift.net', status: 'todo' },
    { _id: new ObjectId(), projectId: p1, assigneeIds: [u2], status: 'DONE' },
  ];
  const data = { tasks: clone(original) };
  const db = fakeDb(data);
  const { changes } = await plan(db, 'tasks', rules);
  assert.equal(changes.length, 1);
  await applyChanges(db, changes);
  assert.ok(data.tasks[0].projectId instanceof ObjectId);
  assert.deepEqual(data.tasks[0].assigneeIds.map(String), [String(u1)]);
  const file = `/tmp/v3-normalize-test-${process.pid}.json`;
  fs.writeFileSync(file, BSON.EJSON.stringify(changes.map(({ collection, _id, before, absent }) => ({ collection, _id, before, absent })), undefined, 0, { relaxed: false }));
  await restore(db, file);
  fs.unlinkSync(file);
  assert.equal(BSON.EJSON.stringify(data.tasks, { relaxed: false }), BSON.EJSON.stringify(original, { relaxed: false }));
});

test('dates stored as text become real dates; empty text clears; bad text is left alone', () => {
  const set = patch({ projectId: p1, assigneeIds: [u1], status: 'TODO', dueDate: '2026-12-04T06:30:00.000Z', startDate: '', endDate: 'someday', subtasks: [{ title: 'a', dueDate: '2026-12-01' }, { title: 'b' }] });
  assert.ok(set.dueDate instanceof Date && set.dueDate.toISOString() === '2026-12-04T06:30:00.000Z');
  assert.equal(set.startDate, null);
  assert.ok(!('endDate' in set));
  assert.ok(set.subtasks[0].dueDate instanceof Date);
  assert.deepEqual(set.subtasks[1], { title: 'b' });
  const pset = patch({ workspaceId: w1, deadline: '2026-12-18', createdAt: new Date() }, projectRules);
  assert.ok(pset.deadline instanceof Date && !('createdAt' in pset));
});
