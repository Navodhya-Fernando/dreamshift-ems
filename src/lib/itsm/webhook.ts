import { createHmac, timingSafeEqual } from 'node:crypto';

/** ITSM → EMS webhook signatures: HMAC-SHA256 over `${timestamp}.${rawBody}`, hex, with a replay window. */
export const WEBHOOK_TOLERANCE_SECONDS = 300;

export function signWebhook(secret: string, timestamp: number, body: string) {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

export function verifyWebhook(secret: string, timestampHeader: string | null, signatureHeader: string | null, body: string, nowMs = Date.now()) {
  if (!secret) return { ok: false as const, reason: 'not configured' };
  const ts = Number(timestampHeader);
  if (!Number.isInteger(ts)) return { ok: false as const, reason: 'missing timestamp' };
  if (Math.abs(Math.floor(nowMs / 1000) - ts) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false as const, reason: 'stale timestamp' };
  const expected = Buffer.from(signWebhook(secret, ts, body), 'hex');
  const given = Buffer.from(String(signatureHeader || '').replace(/^sha256=/, ''), 'hex');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false as const, reason: 'bad signature' };
  return { ok: true as const };
}
