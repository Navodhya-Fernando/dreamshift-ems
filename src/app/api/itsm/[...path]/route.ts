import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/lib/rateLimit';
import { currentItsmIdentity, itsmConfig, itsmFetch, ItsmAccessError } from '@/lib/itsm/server';

// Backend-for-frontend proxy to the ITSM service (docs/itsm ADR-002). The browser never holds an
// ITSM token; every call is re-authorised here. Disabled (404) unless ENABLE_ITSM=true.
const ALLOWED_ROOTS = new Set(['tickets', 'catalogue', 'dashboard', 'admin', 'knowledge', 'systems', 'assistant', 'schedule']);
const MAX_BODY_BYTES = 256 * 1024;
const FORWARD_HEADERS = ['content-type', 'idempotency-key', 'x-correlation-id'];

async function proxy(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  if (!itsmConfig().enabled) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  const { path } = await ctx.params;
  if (!path.length || !ALLOWED_ROOTS.has(path[0]) || path.some(s => !s || s === '.' || s === '..' || s.includes('\\')))
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  try {
    const identity = await currentItsmIdentity();
    const rate = checkRateLimit(`itsm:${identity.id}`, 120, 60_000);
    if (!rate.allowed) return NextResponse.json({ success: false, error: 'Too many requests' }, { status: 429 });
    const headers = new Headers();
    for (const h of FORWARD_HEADERS) { const v = req.headers.get(h); if (v) headers.set(h, v); }
    let body: string | undefined;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      body = await req.text();
      if (Buffer.byteLength(body) > MAX_BODY_BYTES) return NextResponse.json({ success: false, error: 'Request too large' }, { status: 413 });
    }
    const search = new URL(req.url).search;
    const upstream = await itsmFetch(path.map(encodeURIComponent).join('/') + search, { method: req.method, headers, body, identity });
    const text = await upstream.text();
    return new NextResponse(text || null, { status: upstream.status, headers: { 'content-type': upstream.headers.get('content-type') || 'application/json' } });
  } catch (error) {
    if (error instanceof ItsmAccessError) return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    console.warn('ITSM proxy failed', error instanceof Error ? error.name : 'error');
    return NextResponse.json({ success: false, error: 'The service desk is unavailable. Please try again shortly.' }, { status: 502 });
  }
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE };
