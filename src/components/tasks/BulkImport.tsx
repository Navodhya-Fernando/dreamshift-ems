"use client";
import { useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import type { MyProject } from '@/lib/work/types';
import { PRIORITY_LABEL } from '@/components/work/ui';

type Preview = { count: number; rows: Array<{ title: string; priority: string; status: string; dueDate: string | null; assignee: string }> };
const SAMPLE = 'title,description,due_date,priority,status,assignee_email\nReview CV for Dinil,Check formatting and ATS keywords,2026-12-04,HIGH,TODO,afrah@dreamshift.net\nSend November report,,2026-12-05,MEDIUM,TODO,\n';

export default function BulkImport({ projects }: { projects: MyProject[] }) {
  const [project, setProject] = useState('');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [requestId, setRequestId] = useState('');
  const reset = () => { setPreview(null); setErrors([]); setResult(''); setRequestId(''); };
  const groups = [...new Set(projects.filter(p => !p.closed).map(p => p.workspaceName))].sort();

  async function run(isPreview: boolean) {
    setBusy(true); setErrors([]); setResult('');
    const id = requestId || crypto.randomUUID(); setRequestId(id);
    try {
      const r = await fetch('/api/tasks/bulk', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: project, csv, preview: isPreview, requestId: id }) });
      const j = await r.json();
      if (!r.ok || !j.success) { setErrors(j.errors || [j.error || 'Import failed']); return; }
      if (isPreview) setPreview(j.data);
      else { setResult(`${j.data.created} task${j.data.created === 1 ? '' : 's'} created (${j.data.count} in the file).`); setPreview(null); setCsv(''); setFileName(''); setRequestId(''); }
    } catch { setErrors(['Could not complete the import. Try again without changing the file; nothing is created twice.']); }
    finally { setBusy(false); }
  }

  return <>
    <Link href="/tasks" className="w-crumb"><Icon name="left" size={16} />My tasks</Link>
    <div className="w-hd"><div><h1>Import tasks</h1><p>Create up to 200 tasks in one project from a CSV file. You review everything before it is saved.</p></div></div>
    <div className="w-split w-split-wide">
      <section className="w-card p" style={{ display: 'grid', gap: 4 }}>
        <ol className="w-steps">
          <li><b>Choose the project</b>
            <select className="input" value={project} disabled={busy} onChange={e => { setProject(e.target.value); reset(); }} aria-label="Project">
              <option value="">Select a project</option>
              {groups.map(g => <optgroup key={g} label={g}>{projects.filter(p => !p.closed && p.workspaceName === g).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
            </select></li>
          <li><b>Add your CSV</b>
            <label className="w-drop">
              <input type="file" accept=".csv,text/csv" disabled={busy} onChange={async e => { const f = e.target.files?.[0]; reset(); if (!f) return; if (f.size > 250_000) { setErrors(['The file is larger than 250 KB.']); return; } setFileName(f.name); setCsv(await f.text()); }} />
              <Icon name="download" size={20} /><span>{fileName ? <b>{fileName}</b> : <>Drop a .csv file here or <u>browse</u></>}</span>
            </label>
            <details className="w-details"><summary>…or paste the rows</summary>
              <textarea className="input mono" rows={6} value={csv} disabled={busy} onChange={e => { setCsv(e.target.value); setFileName(''); reset(); }} placeholder={SAMPLE} aria-label="CSV text" />
            </details></li>
          <li><b>Check the preview, then create</b>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-primary" disabled={!csv.trim() || !project || busy} onClick={() => void run(true)}>{busy && !preview ? 'Checking…' : 'Check and preview'}</button>
              {preview && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void run(false)}>{busy ? 'Creating…' : `Create ${preview.count} tasks`}</button>}
            </div></li>
        </ol>
        {errors.length > 0 && <div className="w-err" role="alert">{errors.map((e, i) => <div key={i}>{e}</div>)}</div>}
        {result && <div className="w-ok" role="status">{result} <Link href={`/projects/${project}`}>Open the project →</Link></div>}
      </section>
      <aside className="w-card p w-help">
        <h2>File format</h2>
        <p>The first row holds the column names. Only <code>title</code> is required.</p>
        <table className="w-tbl"><tbody>
          <tr><td><code>title</code></td><td>Task name</td></tr>
          <tr><td><code>description</code></td><td>Optional details</td></tr>
          <tr><td><code>due_date</code></td><td>YYYY-MM-DD</td></tr>
          <tr><td><code>priority</code></td><td>LOW, MEDIUM, HIGH or URGENT</td></tr>
          <tr><td><code>status</code></td><td>A status of the project, e.g. TODO</td></tr>
          <tr><td><code>assignee_email</code></td><td>Blank means you</td></tr>
        </tbody></table>
        <button type="button" className="btn" style={{ marginTop: 12 }} onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([SAMPLE], { type: 'text/csv' })); a.download = 'dreamshift-task-template.csv'; a.click(); URL.revokeObjectURL(a.href); }}><Icon name="download" size={16} />Download template</button>
      </aside>
    </div>
    {preview && (
      <section className="w-card w-sec">
        <div className="w-ch"><h2>{preview.count} tasks ready</h2><span className="w-due">Nothing is saved until you press Create.</span></div>
        <div className="w-scroll"><table className="w-tbl" style={{ minWidth: 640 }}>
          <thead><tr><th>Title</th><th>Assignee</th><th>Priority</th><th>Status</th><th className="r">Due</th></tr></thead>
          <tbody>{preview.rows.map((r, i) => <tr key={i}><td className="nm">{r.title}</td><td>{r.assignee}</td><td>{PRIORITY_LABEL[r.priority] || r.priority}</td><td>{r.status}</td><td className="r">{r.dueDate?.slice(0, 10) || '—'}</td></tr>)}</tbody>
        </table></div>
      </section>
    )}
  </>;
}
