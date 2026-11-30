"use client";
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/ui/Icon';
import type { ProjectDetail } from '@/lib/work/types';
import { toastError, toastSuccess } from '@/lib/toast';
import { fromDateInput, toDateInput } from './taskApi';

type Template = { key: string; title: string };

/** Project actions in the header: edit settings, duplicate, delete. */
export default function ProjectSettings({ project, workspaceId }: { project: ProjectDetail['project']; workspaceId: string }) {
  const router = useRouter();
  const edit = useRef<HTMLDialogElement>(null);
  const del = useRef<HTMLDialogElement>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [confirmName, setConfirmName] = useState('');

  const openEdit = () => {
    setMenu(false); setError(''); edit.current?.showModal();
    if (!templates) {
      fetch('/api/task-templates').then(r => r.json()).then(j => setTemplates(j.success ? (j.data || []).map((t: Template) => ({ key: String(t.key), title: String(t.title || t.key) })) : []))
        .catch(() => setTemplates([]));
    }
  };

  const duplicate = async () => {
    setMenu(false); setBusy(true);
    try {
      const r = await fetch(`/api/projects/${project.id}/duplicate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `${project.name} (copy)` }) });
      const j = await r.json();
      if (!r.ok || !j.success) throw new Error(j.error || 'Could not duplicate the project');
      toastSuccess(`Duplicated with ${j.data.copiedTaskCount} task${j.data.copiedTaskCount === 1 ? '' : 's'}`);
      router.push(`/projects/${j.data.project._id}`);
    } catch (e) { toastError(e instanceof Error ? e.message : 'Could not duplicate the project'); }
    finally { setBusy(false); }
  };

  return <>
    <div className="w-picker">
      <button type="button" className="btn" aria-expanded={menu} aria-haspopup="menu" disabled={busy} onClick={() => setMenu(v => !v)}><Icon name="settings" size={16} />Project<Icon name="down" size={14} /></button>
      {menu && <>
        <div style={{ position: 'fixed', inset: 0, zIndex: 4 }} onClick={() => setMenu(false)} aria-hidden="true" />
        <div className="w-menu" role="menu" style={{ left: 'auto', right: 0, width: 210 }}>
          <button type="button" role="menuitem" className="w-mi" onClick={openEdit}><Icon name="edit" size={16} />Edit details</button>
          <button type="button" role="menuitem" className="w-mi" onClick={() => void duplicate()}><Icon name="duplicate" size={16} />Duplicate project</button>
          <button type="button" role="menuitem" className="w-mi danger" onClick={() => { setMenu(false); setConfirmName(''); setError(''); del.current?.showModal(); }}><Icon name="trash" size={16} />Delete project</button>
        </div>
      </>}
    </div>

    <dialog ref={edit} className="w-modal" aria-label="Edit project" onClick={e => { if (e.target === edit.current) edit.current?.close(); }}>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('');
        const f = new FormData(e.currentTarget);
        const lines = String(f.get('statuses') || '').split('\n').map(l => l.trim()).filter(Boolean);
        const taskStatuses = lines.map(l => ({ key: l.toUpperCase().replace(/\s+/g, '_').replace(/[^A-Z0-9_]/g, ''), label: l })).filter(s => s.key);
        try {
          if (!taskStatuses.length) throw new Error('Add at least one task status.');
          // The API replaces every field, so send the full set.
          const r = await fetch(`/api/projects/${project.id}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: String(f.get('name') || '').trim() || project.name,
              description: String(f.get('description') || ''),
              deadline: fromDateInput(String(f.get('deadline') || '')),
              status: f.get('closed') ? 'CLOSED' : 'ACTIVE',
              startDate: fromDateInput(String(f.get('startDate') || '')),
              taskStatuses,
              taskTemplate: String(f.get('template') || project.taskTemplate || 'NO_TEMPLATE'),
            }),
          });
          const j = await r.json();
          if (!r.ok || !j.success) throw new Error(j.error || 'Could not save the project');
          edit.current?.close(); toastSuccess('Project updated'); router.refresh();
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not save the project'); }
        finally { setBusy(false); }
      }}>
        <h2>Project details</h2>
        <label className="f" htmlFor="ps-name">Name</label>
        <input id="ps-name" name="name" className="input" required defaultValue={project.name} maxLength={120} />
        <label className="f" htmlFor="ps-desc">Description</label>
        <textarea id="ps-desc" name="description" className="input" rows={3} defaultValue={project.description || ''} />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div><label className="f" htmlFor="ps-start">Start</label><input id="ps-start" name="startDate" type="date" className="input" defaultValue={toDateInput(project.startDate)} /></div>
          <div><label className="f" htmlFor="ps-dl">Deadline</label><input id="ps-dl" name="deadline" type="date" className="input" defaultValue={toDateInput(project.deadline)} /></div>
        </div>
        <label className="f" htmlFor="ps-st">Task statuses <span className="text-muted">(one per line, in board order)</span></label>
        <textarea id="ps-st" name="statuses" className="input" rows={5} defaultValue={project.taskStatuses.map(s => s.label).join('\n')} />
        <label className="f" htmlFor="ps-tpl">Task template</label>
        <select id="ps-tpl" name="template" className="input" defaultValue={project.taskTemplate || 'NO_TEMPLATE'} key={templates ? 'loaded' : 'loading'}>
          {(templates || [{ key: project.taskTemplate || 'NO_TEMPLATE', title: templates === null ? 'Loading…' : 'No template' }]).map(t => <option key={t.key} value={t.key}>{t.title}</option>)}
        </select>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14 }}><input type="checkbox" name="closed" defaultChecked={project.status === 'CLOSED'} />Project is closed</label>
        {error && <div className="w-err" role="alert">{error}</div>}
        <div className="ftr"><button type="button" className="btn" onClick={() => edit.current?.close()}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </dialog>

    <dialog ref={del} className="w-modal" aria-label="Delete project" onClick={e => { if (e.target === del.current) del.current?.close(); }}>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('');
        try {
          const r = await fetch(`/api/projects/${project.id}`, { method: 'DELETE' });
          const j = await r.json();
          if (!r.ok || !j.success) throw new Error(j.error || 'Could not delete the project');
          del.current?.close(); toastSuccess('Project deleted'); router.push(`/projects/workspace/${workspaceId}`);
        } catch (err) { setError(err instanceof Error ? err.message : 'Could not delete the project'); setBusy(false); }
      }}>
        <h2>Delete {project.name}?</h2>
        <p className="text-muted">This permanently removes the project, its {project.stats.total} task{project.stats.total === 1 ? '' : 's'} and their comments. It can’t be undone.</p>
        <label className="f" htmlFor="pd-name">Type the project name to confirm</label>
        <input id="pd-name" className="input" value={confirmName} onChange={e => setConfirmName(e.target.value)} autoComplete="off" />
        {error && <div className="w-err" role="alert">{error}</div>}
        <div className="ftr"><button type="button" className="btn" onClick={() => del.current?.close()}>Cancel</button><button className="btn btn-danger" disabled={busy || confirmName.trim() !== project.name.trim()}>{busy ? 'Deleting…' : 'Delete project'}</button></div>
      </form>
    </dialog>
  </>;
}
