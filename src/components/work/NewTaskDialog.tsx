"use client";
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/ui/Icon';
import Avatar from '@/components/ui/Avatar';
import type { MyProject, Person, TaskItem } from '@/lib/work/types';
import { toastSuccess } from '@/lib/toast';
import { PRIORITY_LABEL } from './ui';
import { createTask, fromDateInput } from './taskApi';

type Props = {
  open: boolean;
  onClose: () => void;
  onCreated: (task: TaskItem) => void;
  projects: MyProject[];
  people: Person[];
  meId?: string;
  defaultProjectId?: string;
};

/** Full "new task" form: project, assignees, status, priority, dates and description. */
export default function NewTaskDialog({ open, onClose, onCreated, projects, people, meId, defaultProjectId }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const usable = projects.filter(p => !p.closed);
  const [projectId, setProjectId] = useState(defaultProjectId || '');
  const [assignees, setAssignees] = useState<string[]>(meId ? [meId] : []);
  const [picker, setPicker] = useState(false);
  const [who, setWho] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const project = usable.find(p => p.id === projectId);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const groups = [...new Set(usable.map(p => p.workspaceName))].sort();

  return (
    <dialog ref={ref} className="w-modal w-modal-lg" aria-label="New task" onClose={onClose} onClick={e => { if (e.target === ref.current) onClose(); }}>
      <form onSubmit={async e => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        if (!projectId) { setError('Choose a project.'); return; }
        setBusy(true); setError('');
        try {
          const task = await createTask(projectId, {
            title: String(f.get('title') || '').trim(),
            description: String(f.get('description') || ''),
            status: String(f.get('status') || project?.statuses[0]?.key || 'TODO'),
            priority: String(f.get('priority') || 'MEDIUM'),
            startDate: fromDateInput(String(f.get('start') || '')),
            dueDate: fromDateInput(String(f.get('due') || '')),
            assigneeIds: assignees,
          });
          toastSuccess('Task created');
          form.reset();
          onCreated(task);
          onClose();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not create the task'); }
        finally { setBusy(false); }
      }}>
        <h2>New task</h2>
        <label className="f" htmlFor="nt-title">Task name</label>
        <input id="nt-title" name="title" className="input" required maxLength={200} placeholder="What needs to be done?" autoFocus />

        <div className="w-form2">
          <div>
            <label className="f" htmlFor="nt-project">Project</label>
            <select id="nt-project" className="input" required value={projectId} onChange={e => setProjectId(e.target.value)}>
              <option value="">Choose a project</option>
              {groups.map(g => <optgroup key={g} label={g}>{usable.filter(p => p.workspaceName === g).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
            </select>
          </div>
          <div className="w-picker">
            <span className="f">Assignees</span>
            <button type="button" className="input w-pickbtn" aria-expanded={picker} onClick={() => setPicker(v => !v)}>
              {assignees.length === 0 ? <span className="text-muted">Unassigned</span> : (
                <span className="w-chips">{assignees.map(id => people.find(p => p.id === id)).filter(Boolean).slice(0, 3).map(p => <span key={p!.id} className="w-chip"><Avatar name={p!.name} seed={p!.email} />{p!.id === meId ? 'Me' : p!.name.split(' ')[0]}</span>)}{assignees.length > 3 && <span className="w-chip">+{assignees.length - 3}</span>}</span>
              )}
              <Icon name="down" size={14} />
            </button>
            {picker && <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 4 }} onClick={() => setPicker(false)} aria-hidden="true" />
              <div className="w-menu" role="group" aria-label="Choose assignees" style={{ width: '100%' }}>
                <input className="w-search" style={{ width: '100%', marginBottom: 6 }} placeholder="Search people" value={who} onChange={e => setWho(e.target.value)} />
                {people.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(who.toLowerCase())).map(p => (
                  <label key={p.id}>
                    <input type="checkbox" checked={assignees.includes(p.id)} onChange={() => setAssignees(a => (a.includes(p.id) ? a.filter(x => x !== p.id) : [...a, p.id]))} />
                    <Avatar name={p.name} seed={p.email} /><span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}{p.id === meId ? ' (me)' : ''}</span>
                  </label>
                ))}
              </div>
            </>}
          </div>
        </div>

        <div className="w-form4">
          <div><label className="f" htmlFor="nt-status">Status</label>
            <select id="nt-status" name="status" className="input" key={projectId}>{(project?.statuses || [{ key: 'TODO', label: 'To Do' }]).map(s => <option key={s.key} value={s.key}>{s.label}</option>)}</select></div>
          <div><label className="f" htmlFor="nt-pri">Priority</label>
            <select id="nt-pri" name="priority" className="input" defaultValue="MEDIUM">{(['URGENT', 'HIGH', 'MEDIUM', 'LOW'] as const).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></div>
          <div><label className="f" htmlFor="nt-start">Start</label><input id="nt-start" name="start" type="date" className="input" /></div>
          <div><label className="f" htmlFor="nt-due">Due</label><input id="nt-due" name="due" type="date" className="input" /></div>
        </div>

        <label className="f" htmlFor="nt-desc">Description <span className="text-muted">(optional)</span></label>
        <textarea id="nt-desc" name="description" className="input" rows={4} placeholder="Context, links, acceptance criteria…" />

        {error && <div className="w-err" role="alert">{error}</div>}
        <div className="ftr"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create task'}</button></div>
      </form>
    </dialog>
  );
}
