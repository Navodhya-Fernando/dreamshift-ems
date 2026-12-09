import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import dbConnect from '@/lib/mongoose';
import Conversation from '@/models/Conversation';
import Message from '@/models/Message';
import User from '@/models/User';
import { publishMessageEvent } from '@/lib/messageEvents';
import { checkRateLimit } from '@/lib/rateLimit';
import { currentItsmIdentity, itsmConfig, itsmFetch, ItsmAccessError } from '@/lib/itsm/server';
import { messageSourceRef } from '@/lib/itsm/convert';

// Convert selected chat messages into a technical request (docs/itsm ADR-004).
// Only messages the caller explicitly selected, in a thread they belong to, are ever read or sent
// to the ITSM service; nothing scans conversations in the background.
const MAX_MESSAGES = 30;
type Body = { action?: 'draft' | 'create'; conversationId?: string; peerUserId?: string; messageIds?: string[]; ticket?: Record<string, unknown> };
type Row = { _id: mongoose.Types.ObjectId; conversationId?: mongoose.Types.ObjectId; senderId: mongoose.Types.ObjectId; recipientId: mongoose.Types.ObjectId; content: string; createdAt: Date };

const fail = (status: number, error: string) => NextResponse.json({ success: false, error }, { status });

export async function POST(req: Request) {
  if (!itsmConfig().enabled) return fail(404, 'Not found');
  try {
    const me = await currentItsmIdentity();
    if (!checkRateLimit(`itsm:convert:${me.id}`, 20, 60_000).allowed) return fail(429, 'Too many requests');
    const body = (await req.json().catch(() => ({}))) as Body;
    const ids = Array.from(new Set((body.messageIds || []).map(String))).filter(id => mongoose.isValidObjectId(id));
    if (!ids.length || ids.length > MAX_MESSAGES) return fail(400, `Select between 1 and ${MAX_MESSAGES} messages`);
    await dbConnect();

    // Thread access: a group the caller belongs to, or the caller's own direct-message thread.
    let threadFilter: Record<string, unknown>;
    if (body.conversationId) {
      if (!mongoose.isValidObjectId(body.conversationId)) return fail(400, 'Invalid conversation');
      const ok = await Conversation.exists({ _id: body.conversationId, participantIds: me.id });
      if (!ok) return fail(403, 'Forbidden message access');
      threadFilter = { conversationId: new mongoose.Types.ObjectId(body.conversationId) };
    } else if (body.peerUserId && mongoose.isValidObjectId(body.peerUserId)) {
      const a = new mongoose.Types.ObjectId(me.id), b = new mongoose.Types.ObjectId(body.peerUserId);
      threadFilter = { conversationId: null, $or: [{ senderId: a, recipientId: b }, { senderId: b, recipientId: a }] };
    } else return fail(400, 'conversationId or peerUserId is required');

    const rows = await Message.find({ ...threadFilter, _id: { $in: ids.map(id => new mongoose.Types.ObjectId(id)) }, deletedAt: null })
      .sort({ createdAt: 1 }).lean<Row[]>();
    if (rows.length !== ids.length) return fail(403, 'Some selected messages are not in this conversation');
    const sourceRef = messageSourceRef(ids);

    if (body.action === 'draft') {
      const people = await User.find({ _id: { $in: rows.map(r => r.senderId) } }, { name: 1 }).lean<{ _id: mongoose.Types.ObjectId; name?: string }[]>();
      const names = new Map(people.map(p => [String(p._id), p.name || 'Teammate']));
      const messages = rows.map(r => ({ author: names.get(String(r.senderId)) || 'Teammate', text: String(r.content).slice(0, 4000), at: r.createdAt.toISOString().slice(0, 16) }));
      const res = await itsmFetch('tickets/draft', { method: 'POST', identity: me, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ messages, source_ref: sourceRef }) });
      return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
    }

    if (body.action !== 'create' || !body.ticket || typeof body.ticket !== 'object') return fail(400, 'Invalid action');
    const { source: _s, source_ref: _r, ...ticket } = body.ticket; void _s; void _r; // EMS decides the source, not the browser
    const res = await itsmFetch('tickets', { method: 'POST', identity: me, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...ticket, source: 'message', source_ref: sourceRef }) });
    const created = await res.json().catch(() => null);
    if (!res.ok) return NextResponse.json(created ?? { success: false, error: 'Could not create the request' }, { status: res.status });

    if (res.status === 201) {
      // First time only: drop a linked ticket card into the conversation it came from.
      const first = rows[0];
      const card = { kind: 'itsm_ticket' as const, reference: created.reference, title: created.title, href: `/requests/${encodeURIComponent(created.reference)}` };
      const content = `Created request ${created.reference}: ${created.title}`;
      if (body.conversationId) {
        const conv = await Conversation.findById(body.conversationId, { participantIds: 1 }).lean<{ participantIds: mongoose.Types.ObjectId[] }>();
        const others = (conv?.participantIds || []).map(String).filter(id => id !== me.id);
        await Message.create({ conversationId: body.conversationId, senderId: me.id, recipientId: others[0] || me.id, recipientIds: others, content, card, status: 'SENT', deliveredAt: new Date() });
        await Conversation.updateOne({ _id: body.conversationId }, { $set: { lastMessage: content, lastMessageAt: new Date() } });
        publishMessageEvent([me.id, ...others], { type: 'message', userId: me.id, at: new Date().toISOString(), conversationId: body.conversationId });
      } else {
        const peer = String(first.senderId) === me.id ? String(first.recipientId) : String(first.senderId);
        await Message.create({ senderId: me.id, recipientId: peer, recipientIds: [peer], content, card, status: 'SENT', deliveredAt: new Date() });
        publishMessageEvent([me.id, peer], { type: 'message', userId: peer, at: new Date().toISOString() });
      }
    }
    return NextResponse.json(created, { status: res.status });
  } catch (error) {
    if (error instanceof ItsmAccessError) return fail(error.status, error.message);
    console.warn('ITSM convert failed', error instanceof Error ? error.name : 'error');
    return fail(502, 'The service desk is unavailable. Please try again shortly.');
  }
}
