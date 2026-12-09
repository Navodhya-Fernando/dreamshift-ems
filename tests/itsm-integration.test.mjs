import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { signItsmToken } from '../src/lib/itsm/token.ts';
import { signWebhook, verifyWebhook } from '../src/lib/itsm/webhook.ts';
import { notificationsFor } from '../src/lib/itsm/events.ts';

const SECRET = 'test-only-secret-not-for-production-use-0123456789';
const user = { id: '64b7f0c2a1b2c3d4e5f60718', email: 'a@dreamshift.local', name: 'A', role: 'EMPLOYEE', employmentStatus: 'ACTIVE' };

test('ITSM token is a valid short-lived HS256 JWT with the expected claims', () => {
  const now = Date.UTC(2026, 11, 9);
  const [h, p, s] = signItsmToken(user, SECRET, { now }).split('.');
  assert.equal(createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url'), s);
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
  assert.equal(claims.iss, 'dreamshift-ems'); assert.equal(claims.aud, 'dreamshift-itsm');
  assert.equal(claims.sub, user.id); assert.equal(claims.exp - claims.iat, 300);
  assert.ok(claims.jti);
});

test('ITSM token refuses weak secrets', () => {
  assert.throws(() => signItsmToken(user, 'short'));
});

test('webhook verification accepts valid, rejects tampered, stale and unsigned', () => {
  const now = 1_800_000_000_000, ts = now / 1000, body = '{"a":1}';
  const sig = signWebhook(SECRET, ts, body);
  assert.equal(verifyWebhook(SECRET, String(ts), sig, body, now).ok, true);
  assert.equal(verifyWebhook(SECRET, String(ts), 'sha256=' + sig, body, now).ok, true);
  assert.equal(verifyWebhook(SECRET, String(ts), sig, '{"a":2}', now).ok, false);
  assert.equal(verifyWebhook(SECRET, String(ts - 301), signWebhook(SECRET, ts - 301, body), body, now).ok, false);
  assert.equal(verifyWebhook(SECRET, String(ts), null, body, now).ok, false);
  assert.equal(verifyWebhook('', String(ts), sig, body, now).ok, false);
});

const ev = (type, payload, actor = 'eng') => ({ id: 'e1', type, version: 1, actor_id: actor, entity_type: 'ticket', entity_id: 't1', payload, idempotency_key: `${type}:t1` });

test('engineer reply notifies requester, never the author', () => {
  const items = notificationsFor(ev('ticket.comment_added', { reference: 'DS-1001', requester_id: 'req', assignee_id: 'eng', excerpt: 'Fixed' }));
  assert.deepEqual(items.map(i => i.userId), ['req']);
  assert.equal(items[0].link, '/requests/DS-1001');
  assert.equal(items[0].dedupeKey, 'itsm:ticket.comment_added:t1:req');
});

test('assignment notifies engineer and requester with the right links', () => {
  const items = notificationsFor(ev('ticket.assigned', { reference: 'DS-7', requester_id: 'req', assignee_id: 'eng2' }, 'lead'));
  assert.deepEqual(items.map(i => [i.userId, i.link]), [['eng2', '/itsm/tickets/DS-7'], ['req', '/requests/DS-7']]);
});

test('confirmation request and unknown events', () => {
  assert.equal(notificationsFor(ev('ticket.status_changed', { reference: 'DS-1', requester_id: 'req', to: 'awaiting_confirmation' }))[0].title, 'Please confirm DS-1 is done');
  assert.deepEqual(notificationsFor(ev('something.else', {})), []);
});

test('alerts reach only the recipients ITSM chose, with an EMS path', () => {
  const items = notificationsFor({ ...ev('alert.raised', { title: 'Urgent DS-9 has no engineer', message: 'P1', recipients: ['lead', 7, 'eng'],
    link: 'http://localhost:3000/itsm/tickets/DS-9' }, null), entity_type: 'alert' });
  assert.deepEqual(items.map(i => [i.userId, i.link]), [['lead', '/itsm/tickets/DS-9'], ['eng', '/itsm/tickets/DS-9']]);
});

test('bookings notify both people, never the one who acted', () => {
  const made = notificationsFor({ ...ev('booking.created', { engineer_id: 'eng', requester_id: 'emp', requester_name: 'Ana',
    engineer_name: 'Ravi', topic: 'Dashboard help', starts_at: '2026-12-10T04:30:00+00:00' }, 'emp'), entity_type: 'booking' });
  assert.deepEqual(made.map(i => [i.userId, i.link]), [['eng', '/itsm/schedule']]);
  assert.match(made[0].message, /Dashboard help on Thu 10 Dec,? 10:00/);
  const gone = notificationsFor({ ...ev('booking.cancelled', { engineer_id: 'eng', requester_id: 'emp', cancelled_by_name: 'Ravi',
    topic: 'Dashboard help' }, 'eng'), entity_type: 'booking' });
  assert.deepEqual(gone.map(i => [i.userId, i.link]), [['emp', '/help/book']]);
});

import { messageSourceRef } from '../src/lib/itsm/convert.ts';
test('message selections map to a stable, order-independent source ref', () => {
  const a = messageSourceRef(['b', 'a', 'a']), b = messageSourceRef(['a', 'b']);
  assert.equal(a, b);
  assert.match(a, /^ems-msg:[a-f0-9]{32}$/);
  assert.notEqual(a, messageSourceRef(['a']));
});
