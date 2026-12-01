"use client";

import { useEffect, useState } from 'react';
import Icon from '@/components/ui/Icon';
import { toastError, toastSuccess } from '@/lib/toast';

type Template = { key: string; title: string; description?: string; steps: string[]; isSystem?: boolean };

/** Reusable checklists: pick one when creating a project and its steps become tasks. */
export default function TaskTemplatesPage() {
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetch('/api/task-templates', { cache: 'no-store' }).then(r => r.json())
      .then(j => { if (live) { if (j.success) setTemplates(j.data); else setError(j.error || 'Could not load templates'); } })
      .catch(() => { if (live) setError('Could not load templates'); });
    return () => { live = false; };
  }, [version]);

  const mine = (templates || []).filter(t => !t.isSystem);
  const builtIn = (templates || []).filter(t => t.isSystem && t.key !== 'NO_TEMPLATE');

  const list = (items: Template[], empty: string) => items.length === 0 ? <div className="w-empty">{empty}</div> : items.map(t => (
    <div key={t.key} className="w-tpl">
      <button type="button" className="w-row" aria-expanded={open === t.key} onClick={() => setOpen(o => (o === t.key ? null : t.key))}>
        <span className="w-ib" data-type={t.isSystem ? 'system' : 'assignment'}><Icon name="list" size={15} /></span>
        <span className="t"><b>{t.title}</b><small>{t.description || `${t.steps.length} step${t.steps.length === 1 ? '' : 's'}`}</small></span>
        <span className="w-tag">{t.steps.length} steps</span>
        <Icon name="down" size={16} />
      </button>
      {open === t.key && <ol className="w-tpl-steps">{t.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
    </div>
  ));

  return (
    <div className="page-wrapper">
      <div className="w-hd">
        <div><h1>Task templates</h1><p>Reusable checklists. Choose one when you create or edit a project, and its steps become tasks.</p></div>
      </div>
      <div className="w-split" style={{ gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)' }}>
        <form className="w-card p w-form" onSubmit={async e => {
          e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
          const title = String(f.get('title') || '').trim(); if (!title) return;
          const steps = String(f.get('steps') || '').split('\n').map(l => l.trim().replace(/^[-*\d.)\s]+/, '')).filter(Boolean);
          if (!steps.length) { toastError('Add at least one step.'); return; }
          setSaving(true);
          try {
            const r = await fetch('/api/task-templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, description: String(f.get('description') || '').trim(), steps }) });
            const j = await r.json(); if (!r.ok || !j.success) throw new Error(j.error || 'Could not save the template');
            toastSuccess('Template created'); form.reset(); setVersion(v => v + 1);
          } catch (err) { toastError(err instanceof Error ? err.message : 'Could not save the template'); }
          finally { setSaving(false); }
        }}>
          <h2>New template</h2>
          <label className="f" htmlFor="tp-title">Name</label>
          <input id="tp-title" name="title" className="input" required maxLength={120} placeholder="e.g. New client onboarding" />
          <label className="f" htmlFor="tp-desc">When to use it <span className="text-muted">(optional)</span></label>
          <input id="tp-desc" name="description" className="input" maxLength={300} placeholder="e.g. For every new Career Accelerator client" />
          <label className="f" htmlFor="tp-steps">Steps <span className="text-muted">(one per line, in order)</span></label>
          <textarea id="tp-steps" name="steps" className="input" rows={8} placeholder={'Kick-off call\nCollect CV and LinkedIn\nATS review\nFirst draft\nClient sign-off'} />
          <p className="w-hint">Each step becomes a task in the project, in this order.</p>
          <div className="ftr" style={{ marginTop: 14 }}><button className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Create template'}</button></div>
        </form>
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          {error && <div className="w-err" role="alert">{error}</div>}
          <section className="w-card"><div className="w-ch"><h2>Your templates</h2><span className="w-due">{templates ? mine.length : ''}</span></div>{templates ? list(mine, 'No templates yet. Create one on the left.') : <div className="w-empty"><span className="ds-shiny">Loading…</span></div>}</section>
          {builtIn.length > 0 && <section className="w-card"><div className="w-ch"><h2>Built in</h2></div>{list(builtIn, '')}</section>}
        </div>
      </div>
    </div>
  );
}
