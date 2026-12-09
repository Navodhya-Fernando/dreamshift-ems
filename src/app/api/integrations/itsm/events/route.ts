import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { itsmConfig } from '@/lib/itsm/server';
import { verifyWebhook } from '@/lib/itsm/webhook';
import { notificationsFor, type ItsmEvent } from '@/lib/itsm/events';
import { notifyUserOnce } from '@/lib/notifications';

// Signed event delivery from the ITSM outbox worker into the EMS inbox (docs/itsm ADR-005).
// Idempotent: each notification carries a dedupe key derived from the event's idempotency key.
export async function POST(req: Request) {
  const cfg = itsmConfig();
  if (!cfg.enabled) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  const body = await req.text();
  if (body.length > 64 * 1024) return NextResponse.json({ success: false, error: 'Too large' }, { status: 413 });
  const check = verifyWebhook(cfg.webhookSecret, req.headers.get('x-itsm-timestamp'), req.headers.get('x-itsm-signature'), body);
  if (!check.ok) return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  let event: ItsmEvent;
  try { event = JSON.parse(body); } catch { return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 }); }
  if (!event?.idempotency_key || !event?.type) return NextResponse.json({ success: false, error: 'Invalid event' }, { status: 400 });
  let delivered = 0;
  for (const item of notificationsFor(event)) {
    if (!mongoose.isValidObjectId(item.userId)) continue; // ITSM-only or demo identities have no EMS inbox
    if (await notifyUserOnce({ ...item, metadata: { source: 'itsm', eventType: event.type, entityId: event.entity_id } })) delivered++;
  }
  return NextResponse.json({ success: true, data: { delivered } });
}
