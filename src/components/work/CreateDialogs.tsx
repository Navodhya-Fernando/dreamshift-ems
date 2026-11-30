"use client";
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon from '@/components/ui/Icon';
import { toastSuccess } from '@/lib/toast';

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) throw new Error(j.error || 'Something went wrong. Please try again.');
  return j.data;
}

/** Button + native <dialog> form. `fields` render inside the form; `submit` returns where to go (or nothing to just refresh). */
function DialogButton({ label, title, primary, children, submit }: { label: string; title: string; primary?: boolean; children: React.ReactNode; submit: (form: FormData) => Promise<string | void> }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return <>
    <button type="button" className={`btn ${primary ? 'btn-primary' : ''}`} onClick={() => { setError(''); ref.current?.showModal(); }}><Icon name="plus" size={16} />{label}</button>
    <dialog ref={ref} className="w-modal" aria-label={title} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
      <form onSubmit={async e => {
        e.preventDefault();
        setBusy(true); setError('');
        try {
          const to = await submit(new FormData(e.currentTarget));
          ref.current?.close();
          (e.target as HTMLFormElement).reset();
          if (to) router.push(to); else router.refresh();
        } catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); }
        finally { setBusy(false); }
      }}>
        <h2>{title}</h2>
        {children}
        {error && <div className="w-err" role="alert">{error}</div>}
        <div className="ftr">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Create'}</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function NewWorkspaceButton() {
  return (
    <DialogButton label="New workspace" title="New workspace" primary submit={async f => {
      const ws = await post('/api/workspaces', { name: String(f.get('name') || '').trim() });
      toastSuccess('Workspace created');
      return `/projects/workspace/${ws._id}`;
    }}>
      <label className="f" htmlFor="ws-name">Name</label>
      <input id="ws-name" name="name" className="input" required maxLength={80} placeholder="e.g. Career Services" autoFocus />
      <p className="text-muted" style={{ marginTop: 8 }}>You’ll be its owner and can invite members afterwards.</p>
    </DialogButton>
  );
}

export function NewProjectButton({ workspaceId, primary = true }: { workspaceId: string; primary?: boolean }) {
  return (
    <DialogButton label="New project" title="New project" primary={primary} submit={async f => {
      const deadline = String(f.get('deadline') || '');
      const project = await post('/api/projects', { workspaceId, name: String(f.get('name') || '').trim(), description: String(f.get('description') || '').trim(), deadline: deadline || undefined });
      toastSuccess('Project created');
      return `/projects/${project._id}`;
    }}>
      <label className="f" htmlFor="pj-name">Name</label>
      <input id="pj-name" name="name" className="input" required maxLength={120} placeholder="e.g. December intake — CV programme" autoFocus />
      <label className="f" htmlFor="pj-desc">Description <span className="text-muted">(optional)</span></label>
      <textarea id="pj-desc" name="description" className="input" rows={3} />
      <label className="f" htmlFor="pj-deadline">Deadline <span className="text-muted">(optional)</span></label>
      <input id="pj-deadline" name="deadline" type="date" className="input" />
    </DialogButton>
  );
}
