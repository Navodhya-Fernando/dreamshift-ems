/*
 * DreamShift EMS service worker: offline reading and push notifications.
 * - App code and icons: cache first (file names change on every release).
 * - Pages and API reads: network first; the last good copy is kept so pages open offline.
 * - Your data is cached only on this device and is cleared when you sign out.
 * Changes made offline are queued by the page (see src/lib/offline.ts), not here.
 */
const STATIC = 'ems-static-v4';
const PAGES = 'ems-pages-v3';
const DATA = 'ems-data-v3';
const KEEP = [STATIC, PAGES, DATA];
const LIMITS = { [PAGES]: 80, [DATA]: 200 };

self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (!KEEP.includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'clear-user-data') event.waitUntil(Promise.all([caches.delete(PAGES), caches.delete(DATA)]));
});

const OFFLINE_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · DreamShift EMS</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1424;color:#e8eefb;font:16px -apple-system,system-ui,sans-serif">
<div style="max-width:420px;padding:32px;text-align:center"><h1 style="font-size:22px;margin:0 0 8px">You’re offline</h1>
<p style="color:#9fb0cc;line-height:1.5;margin:0 0 20px">This page hasn’t been opened on this device yet, so there is no saved copy. Pages you have visited open offline, and changes you make are saved when you reconnect.</p>
<button onclick="location.reload()" style="padding:10px 18px;border-radius:10px;border:0;background:#0a84ff;color:#fff;font-weight:600">Try again</button>
<button onclick="location.href='/'" style="padding:10px 18px;border-radius:10px;border:1px solid #2a3a5c;background:none;color:#e8eefb;font-weight:600;margin-left:8px">Home</button></div></body></html>`;

async function trim(name) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  const extra = keys.length - (LIMITS[name] || 100);
  for (let i = 0; i < extra; i++) await cache.delete(keys[i]);
}

async function networkFirst(request, cacheName, fallback) {
  try {
    const response = await fetch(request);
    const signIn = response.redirected && new URL(response.url).pathname.startsWith('/auth');
    if (response.ok && !signIn && !response.headers.get('content-type')?.includes('text/event-stream')) {
      const copy = response.clone();
      caches.open(cacheName).then(c => c.put(request, copy)).then(() => trim(cacheName)).catch(() => {});
    }
    return response;
  } catch {
    const cached = await caches.match(request, { cacheName, ignoreVary: true });
    if (cached) return cached;
    return fallback();
  }
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = url.pathname;
  if (path.startsWith('/api/auth') || path.startsWith('/api/cron') || path.includes('/stream') || request.headers.get('accept')?.includes('text/event-stream')) return;

  if (path.startsWith('/_next/static/') || path.startsWith('/app-icons') || /\.(woff2?|png|svg|ico)$/.test(path)) {
    event.respondWith(caches.match(request, { cacheName: STATIC }).then(hit => hit || fetch(request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(STATIC).then(c => c.put(request, copy)); }
      return res;
    })));
    return;
  }

  if (path.startsWith('/api/')) {
    event.respondWith(networkFirst(request, DATA, () => new Response(JSON.stringify({ success: false, offline: true, error: 'You are offline and this information has not been saved on this device yet.' }), { status: 503, headers: { 'Content-Type': 'application/json' } })));
    return;
  }

  const wantsPage = request.mode === 'navigate' || request.headers.get('accept')?.includes('text/html') || request.headers.get('RSC') === '1';
  if (wantsPage) {
    event.respondWith(networkFirst(request, PAGES, async () => {
      if (request.headers.get('RSC') === '1') return Response.error(); // the app then loads the page normally, from the cache below
      return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }));
  }
});

self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch { /* ignore */ }
  event.waitUntil(self.registration.showNotification('DreamShift EMS', {
    body: typeof data.body === 'string' ? data.body : 'You have a new work update.',
    tag: typeof data.tag === 'string' ? data.tag : 'ems-update',
    icon: '/app-icons/192.png',
    badge: '/app-icons/192.png',
    data: { path: typeof data.path === 'string' && data.path.startsWith('/') ? data.path : '/notifications' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.path || '/notifications', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find(c => new URL(c.url).origin === self.location.origin);
    if (client) { await client.navigate(target); return client.focus(); }
    return self.clients.openWindow(target);
  })());
});
