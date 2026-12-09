"use client";
/** Browser-side calls to the ITSM service, always through the EMS proxy (/api/itsm). */
export type FormField = { key: string; label: string; type: string; required?: boolean; options?: string[]; help?: string; min?: number; max?: number };
export type RequestType = { id: string; code: string; name: string; description: string; kind: string; form_schema: FormField[]; requires_approval: boolean };
export type Category = { id: string; code: string; name: string; description: string; request_types: RequestType[] };
export type Ticket = {
  id: string; reference: string; kind: string; title: string; description: string; status: string; priority: string;
  requester_id: string; requester_name?: string; assignee_id: string | null; assignee_name?: string | null;
  suggested_assignee_id?: string | null; category_name?: string; request_type_name?: string;
  form_data: Record<string, unknown>; business_impact: string; business_justification: string;
  requested_deadline: string | null; committed_deadline: string | null; estimated_effort_minutes: number | null;
  actual_effort_minutes: number; related_systems: string[]; approval_status: string; resolution: string | null;
  version: number; created_at: string; updated_at: string; closed_at: string | null; allowed_transitions?: string[];
};
export type Comment = { id: string; author_id: string | null; author_name: string | null; visibility: 'public' | 'internal'; body: string; created_at: string };

export class ItsmError extends Error {
  constructor(message: string, public status: number, public details?: Record<string, string>) { super(message); }
}

export async function itsm<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  const r = await fetch(`/api/itsm/${path.replace(/^\/+/, '')}`, { ...rest, headers, body: json !== undefined ? JSON.stringify(json) : rest.body, cache: 'no-store' });
  const text = await r.text();
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!r.ok) {
    const d = data as { error?: string | { message?: string; details?: Record<string, string> } } | null;
    const msg = typeof d?.error === 'string' ? d.error : d?.error?.message || `Request failed (${r.status})`;
    throw new ItsmError(msg, r.status, typeof d?.error === 'object' ? d.error.details : undefined);
  }
  return data as T;
}

export const STATUS_LABEL: Record<string, string> = {
  submitted: 'Submitted', triage: 'In triage', accepted: 'Accepted', scheduled: 'Scheduled', in_progress: 'In progress',
  testing: 'Testing', awaiting_confirmation: 'Awaiting your confirmation', closed: 'Closed', waiting_for_info: 'Needs your input',
  blocked: 'Blocked', on_hold: 'On hold', rejected: 'Not going ahead', cancelled: 'Cancelled', reopened: 'Reopened',
};
export const STATUS_TONE: Record<string, string> = {
  submitted: 'todo', triage: 'todo', accepted: 'progress', scheduled: 'progress', in_progress: 'progress', testing: 'review',
  awaiting_confirmation: 'review', closed: 'done', waiting_for_info: 'custom', blocked: 'blocked', on_hold: 'custom',
  rejected: 'blocked', cancelled: 'todo', reopened: 'custom',
};
export const ACTION_LABEL: Record<string, string> = {
  triage: 'Move to triage', accepted: 'Accept', scheduled: 'Schedule', in_progress: 'Start work', testing: 'Move to testing',
  awaiting_confirmation: 'Ask requester to confirm', closed: 'Close', waiting_for_info: 'Ask for information', blocked: 'Mark blocked',
  on_hold: 'Put on hold', rejected: 'Reject', cancelled: 'Cancel', reopened: 'Reopen',
};
export const NEEDS_REASON = new Set(['rejected', 'cancelled', 'on_hold', 'blocked', 'waiting_for_info', 'reopened']);
export const fmtDate = (iso: string | null | undefined) => iso ? new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
export const fmtWhen = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function StatusBadge({ status }: { status: string }) {
  return <span className={`w-st ${STATUS_TONE[status] || 'custom'}`}>{STATUS_LABEL[status] || status}</span>;
}
