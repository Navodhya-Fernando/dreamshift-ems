/**
 * Offline changes: when the device is offline, supported edits are saved in IndexedDB on this device and sent,
 * in order, as soon as the connection returns. The page receives an immediate "queued" success so optimistic
 * screens keep the change. Reading offline is handled by the service worker cache (public/ems-sw.js).
 */
export type QueuedRequest = { id?: number; url: string; method: string; body: string | null; queuedAt: number; label: string };

const DB = 'ems-offline';
const STORE = 'outbox';
const EVENT = 'dreamshift:outbox';

/** Requests that are safe to replay later. Bulk imports and sign-in stay online-only. */
const RULES: Array<[RegExp, string[], string]> = [
  [/^\/api\/tasks$/, ['POST'], 'New task'],
  [/^\/api\/tasks\/[a-f0-9]{24}$/, ['PUT', 'DELETE'], 'Task change'],
  [/^\/api\/tasks\/[a-f0-9]{24}\/comments$/, ['POST', 'PATCH', 'DELETE'], 'Comment'],
  [/^\/api\/projects\/[a-f0-9]{24}\/comments$/, ['POST', 'PATCH', 'DELETE'], 'Comment'],
  [/^\/api\/time-entries(\/[a-f0-9]{24})?$/, ['POST', 'PUT', 'DELETE'], 'Time entry'],
  [/^\/api\/time\/timer$/, ['POST'], 'Timer'],
  [/^\/api\/notifications$/, ['PATCH'], 'Inbox'],
  [/^\/api\/messages(\/[a-f0-9]{24})?$/, ['POST', 'PATCH', 'DELETE'], 'Message'],
];
export function queueRule(path: string, method: string) {
  return RULES.find(([re, methods]) => re.test(path) && methods.includes(method))?.[2] || null;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = run(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(r.result); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}

export const pendingChanges = () => tx<QueuedRequest[]>('readonly', s => s.getAll() as IDBRequest<QueuedRequest[]>);
export async function enqueue(item: Omit<QueuedRequest, 'id'>) { await tx('readwrite', s => s.add(item)); window.dispatchEvent(new Event(EVENT)); }
async function remove(id: number) { await tx('readwrite', s => s.delete(id)); window.dispatchEvent(new Event(EVENT)); }
export const onOutboxChange = (f: () => void) => { window.addEventListener(EVENT, f); return () => window.removeEventListener(EVENT, f); };

/** A response the page can treat as success; the change is applied for real when it syncs. */
export function queuedResponse(path: string, body: string | null) {
  let data: unknown = { queued: true };
  if (path === '/api/time/timer') {
    const b = body ? JSON.parse(body) : {};
    if (b.action === 'start') { const at = new Date(Date.now() - (Number(b.startedMinutesAgo) || 0) * 60_000).toISOString(); data = { sessionId: 'offline', taskId: b.taskId, taskTitle: 'Timer started offline', note: b.note || '', startedAt: at, runningSince: at, elapsedSeconds: 0, revision: 0 }; }
    else if (b.action === 'stop') data = null;
    return new Response(JSON.stringify({ success: true, queued: true, data, serverNow: Date.now() }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (path === '/api/tasks' && body) { const b = JSON.parse(body); data = { _id: `offline-${Date.now()}`, ...b, queued: true }; }
  return new Response(JSON.stringify({ success: true, queued: true, data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

/**
 * Sends queued changes in order. Timer actions are adjusted for the time spent offline: a start becomes
 * "started N minutes ago", a stop drops the minutes between pressing Stop and reconnecting.
 */
export async function replay(send: typeof fetch): Promise<{ sent: number; failed: string[] }> {
  const items = (await pendingChanges()).sort((a, b) => (a.id || 0) - (b.id || 0));
  let sent = 0; const failed: string[] = [];
  for (const item of items) {
    let body = item.body;
    if (item.url === '/api/time/timer' && body) {
      const b = JSON.parse(body);
      const minutesAgo = Math.round((Date.now() - item.queuedAt) / 60_000);
      if (b.action === 'start') b.startedMinutesAgo = (Number(b.startedMinutesAgo) || 0) + minutesAgo;
      if (b.action === 'stop') b.discardSeconds = (Number(b.discardSeconds) || 0) + Math.round((Date.now() - item.queuedAt) / 1000);
      if (b.action !== 'start') {
        const current = await send('/api/time/timer', { cache: 'no-store' }).then(r => r.json()).catch(() => null);
        if (current?.data) { b.sessionId = current.data.sessionId; b.revision = current.data.revision; }
      }
      body = JSON.stringify(b);
    }
    try {
      const r = await send(item.url, { method: item.method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body });
      if (r.status >= 500) break; // server trouble: keep the rest and try again later
      if (!r.ok) failed.push(item.label);
      await remove(item.id!);
      sent++;
    } catch { break; } // still offline
  }
  return { sent, failed };
}

/** Called on sign-out so nothing of this account stays on the device. */
export async function clearOfflineData() {
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'clear-user-data' }); } catch { /* ignore */ }
  try { await new Promise<void>(resolve => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => resolve(); }); } catch { /* ignore */ }
  try { for (const k of await caches.keys()) if (k.startsWith('ems-pages') || k.startsWith('ems-data')) await caches.delete(k); } catch { /* ignore */ }
}
