"use client";
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toastError } from '@/lib/toast';

export type TicketCard = { kind: 'itsm_ticket'; reference: string; title: string; href: string };
export const DRAFT_KEY = 'ems:itsm:chat-draft';

/** True when ITSM is enabled for this deployment (the proxy answers 404 otherwise). Checked once per page. */
export function useItsmEnabled() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/itsm/admin/me', { cache: 'no-store' }).then(r => { if (live) setOn(r.ok); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return on;
}

export function TicketCardView({ card }: { card: TicketCard }) {
  return <Link href={card.href} className="w-card p" style={{ display: 'block', marginTop: 8, padding: '10px 12px' }}>
    <small style={{ color: 'var(--ink3)' }}>Technical request · {card.reference}</small>
    <b style={{ display: 'block' }}>{card.title}</b>
  </Link>;
}

/** Bar shown while picking messages to turn into a request. */
export function ConvertBar({ selected, thread, onCancel }: { selected: string[]; thread: { conversationId?: string; peerUserId?: string }; onCancel: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await fetch('/api/itsm/convert', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'draft', ...thread, messageIds: selected }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error?.message || d?.error || 'Could not prepare the request');
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ draft: d, thread, messageIds: selected }));
      router.push('/requests/new?from=chat');
    } catch (e) { toastError((e as Error).message); setBusy(false); }
  };
  return <div className="w-card p" role="region" aria-label="Create a request from messages" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 12px' }}>
    <span style={{ flex: 1 }}>{selected.length ? `${selected.length} message${selected.length === 1 ? '' : 's'} selected` : 'Select the messages that describe the problem'}</span>
    <button type="button" className="btn" onClick={onCancel}>Cancel</button>
    <button type="button" className="btn btn-primary" disabled={!selected.length || busy} onClick={go}>{busy ? 'Preparing…' : 'Create request'}</button>
  </div>;
}
