/** Turn ITSM outbox events into EMS inbox notifications. Pure, so it is unit-tested. */
export type ItsmEvent = {
  id: string; type: string; version: number; actor_id: string | null; entity_type: string; entity_id: string;
  payload: Record<string, unknown>; correlation_id?: string; idempotency_key: string; occurred_at?: string;
};
export type InboxItem = { userId: string; type: 'assignment' | 'mention' | 'deadline' | 'system'; title: string; message: string; link: string; dedupeKey: string };

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
/** Company time zone for times written into notifications (the inbox has no per-person zone). */
const DISPLAY_TZ = process.env.ITSM_DISPLAY_TIME_ZONE || 'Asia/Colombo';
function meetingTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return ' on ' + new Intl.DateTimeFormat('en-GB', { timeZone: DISPLAY_TZ, weekday: 'short', day: 'numeric', month: 'short',
    hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function notificationsFor(event: ItsmEvent): InboxItem[] {
  const p = event.payload || {};
  const ref = str(p.reference) || 'your request';
  const requester = str(p.requester_id);
  const assignee = str(p.assignee_id);
  const link = `/requests/${encodeURIComponent(ref)}`;
  const engineerLink = `/itsm/tickets/${encodeURIComponent(ref)}`;
  const items: InboxItem[] = [];
  const add = (userId: string | null, type: InboxItem['type'], title: string, message: string, href = link) => {
    if (!userId || userId === event.actor_id) return; // never notify people about their own actions
    items.push({ userId, type, title, message, link: href, dedupeKey: `itsm:${event.idempotency_key}:${userId}` });
  };
  switch (event.type) {
    case 'ticket.created':
      add(str(p.suggested_assignee_id), 'assignment', `New request ${ref}`, String(p.title || 'A new request needs triage'), engineerLink);
      break;
    case 'ticket.assigned':
      add(assignee, 'assignment', `${ref} assigned to you`, 'You are now the engineer on this request.', engineerLink);
      add(requester, 'system', `${ref} has an engineer`, 'An engineer has picked up your request.');
      break;
    case 'ticket.comment_added':
      add(requester, 'mention', `New reply on ${ref}`, String(p.excerpt || ''));
      add(assignee, 'mention', `New reply on ${ref}`, String(p.excerpt || ''), engineerLink);
      break;
    case 'ticket.deadline_changed':
      add(requester, 'deadline', `Delivery date set for ${ref}`, p.committed_deadline ? `Committed for ${String(p.committed_deadline).slice(0, 10)}.` : 'The committed date was removed.');
      break;
    case 'ticket.status_changed': {
      const to = str(p.to);
      if (to === 'waiting_for_info') add(requester, 'system', `${ref} needs more information`, String(p.reason || 'An engineer has a question.'));
      else if (to === 'awaiting_confirmation') add(requester, 'system', `Please confirm ${ref} is done`, 'Check the result and confirm, or reopen it.');
      else if (to === 'rejected' || to === 'cancelled') add(requester, 'system', `${ref} was ${to}`, String(p.reason || ''));
      else if (to) add(requester, 'system', `${ref} is now ${to.replace(/_/g, ' ')}`, '');
      break;
    }
    case 'ticket.completed':
      add(requester, 'system', `${ref} is closed`, 'Thanks for confirming.');
      add(assignee, 'system', `${ref} is closed`, 'The request was confirmed and closed.', engineerLink);
      break;
    case 'alert.raised': {
      // From the ITSM alerting agent. Recipients were chosen by ITSM code, not by the model.
      const recipients = Array.isArray(p.recipients) ? p.recipients.filter((x): x is string => typeof x === 'string') : [];
      let href = '/itsm';
      try { const u = new URL(String(p.link || ''), 'http://ems.local'); href = u.pathname; } catch { /* keep default */ }
      for (const r of recipients.slice(0, 20)) add(r, 'system', String(p.title || 'Service desk alert'), String(p.message || ''), href);
      break;
    }
    case 'booking.created': {
      const at = meetingTime(str(p.starts_at));
      add(str(p.engineer_id), 'assignment', `New meeting with ${str(p.requester_name) || 'a colleague'}`,
        `${String(p.topic || '')}${at}`.trim(), '/itsm/schedule');
      add(str(p.requester_id), 'system', `Meeting booked with ${str(p.engineer_name) || 'an engineer'}`,
        `${String(p.topic || '')}${at}`.trim(), '/help/book');
      break;
    }
    case 'booking.cancelled': {
      const who = str(p.cancelled_by_name) || 'Someone';
      const msg = `${who} cancelled "${String(p.topic || 'the meeting')}".${p.reason ? ` ${String(p.reason)}` : ''}`;
      add(str(p.engineer_id), 'system', 'Meeting cancelled', msg, '/itsm/schedule');
      add(str(p.requester_id), 'system', 'Meeting cancelled', msg, '/help/book');
      break;
    }
    case 'ticket.reopened':
      add(assignee, 'assignment', `${ref} was reopened`, String(p.reason || ''), engineerLink);
      break;
  }
  return items;
}
