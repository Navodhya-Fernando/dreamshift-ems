import test from 'node:test';
import assert from 'node:assert/strict';
import { daysUntil, dueLabel, formatDuration, isDoneStatus, isOverdue, normalizePriority, projectHealth, statsFor, workspaceHealth } from '../src/lib/work/metrics.ts';

const NOW = new Date('2026-11-30T09:00:00Z');
const t = (over = {}) => ({ status: 'TODO', dueDate: undefined, timeSpent: 0, subtaskTotal: 0, subtaskDone: 0, ...over });

test('done statuses include legacy spellings', () => {
  for (const s of ['DONE', 'Completed', 'completed', 'COMPLETED']) assert.ok(isDoneStatus(s));
  for (const s of ['TODO', 'In Progress', '', undefined]) assert.ok(!isDoneStatus(s));
});

test('priorities normalise to four values', () => {
  assert.equal(normalizePriority('Medium'), 'MEDIUM');
  assert.equal(normalizePriority('urgent'), 'URGENT');
  assert.equal(normalizePriority('whatever'), 'MEDIUM');
});

test('days and overdue compare calendar days', () => {
  assert.equal(daysUntil('2026-11-30T23:59:00Z', NOW), 0);
  assert.equal(daysUntil('2026-11-29T00:00:00Z', NOW), -1);
  assert.ok(isOverdue({ status: 'TODO', dueDate: '2026-11-29T10:00:00Z' }, NOW));
  assert.ok(!isOverdue({ status: 'DONE', dueDate: '2026-11-01T10:00:00Z' }, NOW));
  assert.ok(!isOverdue({ status: 'TODO' }, NOW));
});

test('stats count open, overdue, blocked and credit subtask progress', () => {
  const s = statsFor([t({ status: 'DONE', timeSpent: 60 }), t({ status: 'BLOCKED', dueDate: '2026-11-20T00:00:00Z' }), t({ subtaskTotal: 4, subtaskDone: 2 }), t()], NOW);
  assert.deepEqual({ total: s.total, done: s.done, open: s.open, overdue: s.overdue, blocked: s.blocked, timeSpent: s.timeSpent }, { total: 4, done: 1, open: 3, overdue: 1, blocked: 1, timeSpent: 60 });
  assert.equal(s.progress, 35); // (1 + 0.5*0.8) / 4
  assert.equal(statsFor([], NOW).progress, 0);
});

test('project health', () => {
  const stats = (o = {}) => ({ total: 4, done: 1, open: 3, overdue: 0, blocked: 0, timeSpent: 0, progress: 40, ...o });
  assert.equal(projectHealth({ status: 'CLOSED', stats: stats() }, NOW), 'COMPLETE');
  assert.equal(projectHealth({ deadline: '2026-11-20T00:00:00Z', stats: stats() }, NOW), 'OFF_TRACK');
  assert.equal(projectHealth({ deadline: '2027-01-20T00:00:00Z', stats: stats({ overdue: 1 }) }, NOW), 'AT_RISK');
  assert.equal(projectHealth({ deadline: '2026-12-03T00:00:00Z', stats: stats() }, NOW), 'AT_RISK');
  assert.equal(projectHealth({ deadline: '2027-01-20T00:00:00Z', stats: stats() }, NOW), 'ON_TRACK');
});

test('workspace health is 100 when nothing is late and drops with problems', () => {
  const base = { total: 10, done: 5, open: 5, overdue: 0, blocked: 0, timeSpent: 0, progress: 50 };
  assert.equal(workspaceHealth(base, ['ON_TRACK']), 100);
  assert.equal(workspaceHealth({ ...base, overdue: 1, blocked: 1 }, ['ON_TRACK', 'OFF_TRACK']), 73); // 100 - 10 (overdue) - 5 (blocked) - 12.5 (1 of 2 projects behind)
  assert.ok(workspaceHealth({ ...base, overdue: 5, blocked: 5 }, ['OFF_TRACK']) >= 0);
});

test('labels', () => {
  assert.equal(formatDuration(3720), '1h 02m');
  assert.equal(formatDuration(59), '0m');
  assert.deepEqual(dueLabel('2026-11-28T00:00:00Z', 'TODO', NOW), { text: '2 days late', tone: 'late' });
  assert.equal(dueLabel('2026-11-30T00:00:00Z', 'TODO', NOW).text, 'Today');
  assert.equal(dueLabel(undefined, 'TODO', NOW).tone, 'none');
  assert.equal(dueLabel('2026-11-28T00:00:00Z', 'DONE', NOW).tone, 'done');
});
