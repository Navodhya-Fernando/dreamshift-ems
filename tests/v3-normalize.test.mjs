import test from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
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
