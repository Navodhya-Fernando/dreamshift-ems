"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import Icon, { PlayGlyph } from '@/components/ui/Icon';
import Avatar from '@/components/ui/Avatar';
import DiscussionThread from '@/components/ui/DiscussionThread';
import { useTimer } from '@/components/layout/TimerProvider';
import { formatDuration, shortDate } from '@/lib/work/metrics';
import type { Person, StatusOption, TaskItem } from '@/lib/work/types';
import { toastError, toastSuccess } from '@/lib/toast';
import { PRIORITY_LABEL, People } from './ui';
import { deleteTask, duplicateTask, fromDateInput, loadTask, toDateInput, type TaskFull } from './taskApi';

const noop = () => () => {};

type Props = {
  task: TaskItem;
  projectName: string;
  statuses: StatusOption[];
  people: Person[];
  /** Applies an optimistic change and persists it; resolves false when the save failed and was rolled back. */
  onPatch: (changes: Partial<TaskItem>, body: Record<string, unknown>) => Promise<boolean>;
  onClose: () => void;
  onRemoved: () => void;
  onDuplicated: () => void;
  /** Render in the page instead of as a slide-over (the full task page). */
  inline?: boolean;
};

/** Side panel for one task. Keyed by task id by the parent, so every task starts with fresh local state. */
export default function TaskPanel({ task, projectName, statuses, people, onPatch, onClose, onRemoved, onDuplicated, inline = false }: Props) {
  const [full, setFull] = useState<TaskFull | null>(null);
  const [loadError, setLoadError] = useState('');
  const [picker, setPicker] = useState(false);
  const [who, setWho] = useState('');
  const [newSub, setNewSub] = useState('');
  const [busy, setBusy] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const { timer, act, busy: timerBusy } = useTimer();
  const byId = new Map(people.map(p => [p.id, p]));
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  useEffect(() => {
    let live = true;
    loadTask(task.id).then(d => { if (live) setFull(d); }).catch(e => { if (live) setLoadError(e instanceof Error ? e.message : 'Could not load task details.'); });
    return () => { live = false; };
  }, [task.id]);

  useEffect(() => {
    if (inline) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, inline]);

  const saveSubtasks = async (next: TaskFull['subtasks']) => {
    const prev = full;
    setFull(f => (f ? { ...f, subtasks: next } : f));
    const ok = await onPatch({ subtaskTotal: next.length, subtaskDone: next.filter(s => s.isCompleted).length }, { subtasks: next });
    if (!ok) setFull(prev);
  };

  const running = timer?.taskId === task.id;
  const done = task.status === 'DONE';

  if (!mounted) return null;
  const body = (
    <div ref={panel} className={inline ? 'w-card w-taskpage' : 'w-panel'} role={inline ? undefined : 'dialog'} aria-modal={inline ? undefined : true} aria-label={task.title} tabIndex={-1}>
      <div className="w-ph">
        <span className="crumb">{projectName}</span>
        <button type="button" className={`btn ${running ? 'btn-primary' : ''}`} disabled={timerBusy} onClick={() => void act(running ? 'stop' : 'start', task.id)} title={running ? 'Stop the timer' : 'Track time on this task'}>
          {running ? <><span className="w-live" aria-hidden="true" />Stop timer</> : <><PlayGlyph size={11} />Start timer</>}
        </button>
        {!inline && <Link href={`/tasks/${task.id}`} className="btn btn-ghost icon-btn" title="Open full page" aria-label="Open full page"><Icon name="link" size={17} /></Link>}
        <button type="button" className="btn btn-ghost icon-btn" disabled={busy} title="Duplicate" aria-label="Duplicate task" onClick={async () => {
          setBusy(true);
          try { await duplicateTask(task.id); toastSuccess('Task duplicated'); onDuplicated(); } catch (e) { toastError(e instanceof Error ? e.message : 'Could not duplicate'); } finally { setBusy(false); }
        }}><Icon name="duplicate" size={17} /></button>
        <button type="button" className="btn btn-ghost icon-btn" disabled={busy} title="Delete" aria-label="Delete task" onClick={async () => {
          if (!window.confirm(`Delete “${task.title}”? Its comments are removed too.`)) return;
          setBusy(true);
          try { await deleteTask(task.id); toastSuccess('Task deleted'); onRemoved(); } catch (e) { toastError(e instanceof Error ? e.message : 'Could not delete'); setBusy(false); }
        }}><Icon name="trash" size={17} /></button>
        {!inline && <button type="button" className="btn btn-ghost icon-btn" onClick={onClose} aria-label="Close panel"><Icon name="close" size={18} /></button>}
      </div>

      <div className="w-pb">
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <button type="button" className={`w-chk round${done ? ' on' : ''}`} style={{ marginTop: 9 }} aria-label={done ? 'Mark as not done' : 'Mark as done'}
            onClick={() => void onPatch({ status: done ? 'TODO' : 'DONE' }, done ? { status: 'TODO', endDate: null } : { status: 'DONE' })}>
            {done && <Icon name="check" size={12} strokeWidth={3} />}
          </button>
          <textarea className="w-title" rows={1} defaultValue={task.title} aria-label="Task title"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
            onBlur={e => { const v = e.currentTarget.value.trim(); if (v && v !== task.title) void onPatch({ title: v }, { title: v }); else e.currentTarget.value = task.title; }} />
        </div>

        <dl className="w-props">
          <dt>Status</dt>
          <dd><select className="w-select" value={task.status} aria-label="Status" onChange={e => void onPatch({ status: e.target.value }, { status: e.target.value })}>
            {statuses.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select></dd>

          <dt>Assignees</dt>
          <dd className="w-picker">
            <button type="button" className="btn btn-ghost" style={{ paddingInline: 6 }} aria-expanded={picker} onClick={() => setPicker(v => !v)}>
              <People ids={task.assigneeIds} people={byId} max={5} />
              <Icon name="down" size={14} />
            </button>
            {picker && <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 4 }} onClick={() => setPicker(false)} aria-hidden="true" />
              <div className="w-menu" role="group" aria-label="Choose assignees">
                <input className="w-search" style={{ width: '100%', marginBottom: 6 }} placeholder="Search people" value={who} onChange={e => setWho(e.target.value)} autoFocus />
                {people.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(who.toLowerCase())).map(p => {
                  const on = task.assigneeIds.includes(p.id);
                  return (
                    <label key={p.id}>
                      <input type="checkbox" checked={on} onChange={() => {
                        const next = on ? task.assigneeIds.filter(id => id !== p.id) : [...task.assigneeIds, p.id];
                        void onPatch({ assigneeIds: next }, { assigneeIds: next });
                      }} />
                      <Avatar name={p.name} seed={p.email} />
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                    </label>
                  );
                })}
              </div>
            </>}
          </dd>

          <dt>Priority</dt>
          <dd><select className="w-select" value={task.priority} aria-label="Priority" onChange={e => void onPatch({ priority: e.target.value as TaskItem['priority'] }, { priority: e.target.value })}>
            {(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select></dd>

          <dt>Dates</dt>
          <dd>
            <input type="date" className="w-select" aria-label="Start date" value={toDateInput(task.startDate)} onChange={e => void onPatch({ startDate: fromDateInput(e.target.value) || undefined }, { startDate: fromDateInput(e.target.value) })} />
            <span className="text-muted">→</span>
            <input type="date" className="w-select" aria-label="Due date" value={toDateInput(task.dueDate)} onChange={e => void onPatch({ dueDate: fromDateInput(e.target.value) || undefined }, { dueDate: fromDateInput(e.target.value) })} />
          </dd>

          <dt>Time tracked</dt>
          <dd><span className="num">{formatDuration(task.timeSpent)}</span>{task.createdAt && <span className="text-muted" style={{ fontSize: 12.5 }}>· created {shortDate(task.createdAt)}</span>}</dd>
        </dl>

        {loadError ? <div className="w-err" role="alert">{loadError}</div> : !full ? (
          <div className="text-muted" style={{ padding: '8px 0' }}><span className="ds-shiny">Loading details…</span></div>
        ) : <>
          <div className="w-psec">
            <h3>Description</h3>
            <textarea className="w-desc" defaultValue={full.description} placeholder="Add context, links or acceptance criteria…" aria-label="Description"
              onBlur={async e => {
                const v = e.currentTarget.value;
                if (v === full.description) return;
                const ok = await onPatch({}, { description: v });
                if (ok) setFull(f => (f ? { ...f, description: v } : f));
              }} />
          </div>

          <div className="w-psec">
            <h3>Subtasks <span className="muted">{full.subtasks.filter(s => s.isCompleted).length}/{full.subtasks.length}</span></h3>
            {full.subtasks.map((s, i) => (
              <div key={i} className={`w-sub${s.isCompleted ? ' done' : ''}`}>
                <button type="button" className={`w-chk${s.isCompleted ? ' on' : ''}`} aria-label={s.isCompleted ? `Reopen ${s.title}` : `Complete ${s.title}`}
                  onClick={() => void saveSubtasks(full.subtasks.map((x, j) => (j === i ? { ...x, isCompleted: !x.isCompleted } : x)))}>
                  {s.isCompleted && <Icon name="check" size={12} strokeWidth={3} />}
                </button>
                <span>{s.title}</span>
                <button type="button" className="btn btn-ghost icon-btn" style={{ width: 26, height: 26 }} aria-label={`Remove ${s.title}`} onClick={() => void saveSubtasks(full.subtasks.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
              </div>
            ))}
            <form className="w-add" style={{ marginTop: 8 }} onSubmit={e => {
              e.preventDefault();
              const t = newSub.trim();
              if (!t) return;
              setNewSub('');
              void saveSubtasks([...full.subtasks, { title: t, isCompleted: false }]);
            }}>
              <input value={newSub} onChange={e => setNewSub(e.target.value)} placeholder="Add a subtask and press Enter" aria-label="New subtask" />
            </form>
          </div>
        </>}

        <div className="w-psec">
          <DiscussionThread title="Comments" endpoint={`/api/tasks/${task.id}/comments`} emptyMessage="No comments yet. Use @name to mention someone." />
        </div>
      </div>
    </div>
  );
  if (inline) return body;
  // Portal to <body>: a glass ancestor would otherwise become the backdrop root and the panel could not blur the page.
  return createPortal(<><div className="w-scrim" onClick={onClose} aria-hidden="true" />{body}</>, document.body);
}
