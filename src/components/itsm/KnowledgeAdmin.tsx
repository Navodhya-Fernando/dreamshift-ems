"use client";
/** Engineering: write, review and publish help articles. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { fmtDate, itsm, ItsmError } from './api';
import { Markdown, type Article, type ArticleSummary } from './kb';

const VSTATUS: Record<string, [string, string]> = {
  draft: ['Draft', 'todo'], review: ['Waiting for review', 'review'], approved: ['Approved, not live yet', 'progress'],
  published: ['Live', 'done'], superseded: ['Replaced', 'custom'], rejected: ['Sent back', 'blocked'], archived: ['Archived', 'custom'],
};
const Pill = ({ s }: { s: string }) => <span className={`w-st ${VSTATUS[s]?.[1] || 'custom'}`}>{VSTATUS[s]?.[0] || s}</span>;
const NEXT: Record<string, { to: string; label: string; primary?: boolean }[]> = {
  draft: [{ to: 'review', label: 'Send for review', primary: true }],
  review: [{ to: 'approved', label: 'Approve', primary: true }, { to: 'rejected', label: 'Send back' }],
  approved: [{ to: 'published', label: 'Make it live', primary: true }],
};
const FINDING: Record<string, string> = {
  aws_access_key: 'an AWS access key', private_key: 'a private key', github_token: 'a GitHub token', slack_token: 'a Slack token',
  api_key: 'an API key', jwt: 'a login token', password_assignment: 'a password or secret', connection_string: 'a database password',
  email: 'an email address', phone: 'a phone number',
};

export function KnowledgeList() {
  const [items, setItems] = useState<ArticleSummary[] | null>(null);
  const [error, setError] = useState<ItsmError | null>(null);
  useEffect(() => { itsm<{ articles: ArticleSummary[] }>('knowledge/articles?include_unpublished=true').then(d => setItems(d.articles)).catch(setError); }, []);
  if (error) return <div className="w-card p"><div className="w-err" role="alert">{error.status === 403 ? 'Only the technology team can manage articles.' : error.message}</div></div>;
  const waiting = (items || []).filter(a => a.status !== 'published' && a.status !== 'archived');
  return <>
    <div className="w-hd"><div><h1>Help articles</h1><p>Write once, answer many times. Articles go live only after someone else approves them.</p></div>
      <div className="act"><Link className="btn" href="/itsm">Engineering</Link><Link className="btn btn-primary" href="/itsm/knowledge/new">New article</Link></div></div>
    <div className="w-card">
      {!items ? <div className="w-empty">Loading…</div> : items.length === 0 ? <div className="w-empty"><b>No articles yet.</b>Start with the questions people ask most.</div>
        : items.map(a => <Link key={a.slug} href={`/itsm/knowledge/${a.slug}`} className="w-row">
          <div className="t"><b>{a.title}</b><small>{a.category}{a.related_systems.length ? ` · ${a.related_systems.join(', ')}` : ''}{a.review_due_at ? ` · review by ${fmtDate(a.review_due_at)}` : ''}</small></div>
          <Pill s={a.status} />
        </Link>)}
    </div>
    {waiting.length > 0 && <p className="w-hint">{waiting.length} article{waiting.length === 1 ? ' is' : 's are'} not live yet.</p>}
  </>;
}

const AUDIENCES: [string, string][] = [['all', 'Everyone'], ['staff', 'Technology team only']];

export function KnowledgeEditor({ slug }: { slug: string | null }) {
  const router = useRouter();
  const [a, setA] = useState<Article | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [audience, setAudience] = useState('all');
  const [systems, setSystems] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = (d: Article) => {
    setA(d);
    const latest = d.versions[d.versions.length - 1];
    setTitle(latest?.title || d.title || '');
    setBody(d.body_md || '');
    setAudience(d.audience[0] || 'all');
    setSystems(d.related_systems.join(', '));
  };
  useEffect(() => { if (slug) itsm<Article>(`knowledge/articles/${encodeURIComponent(slug)}`).then(load).catch(e => setError(e.message)); }, [slug]);

  const run = async (fn: () => Promise<Article>) => {
    setBusy(true); setError('');
    try { const d = await fn(); load(d); setNote(''); return d; } catch (e) { setError((e as ItsmError).message); return null; } finally { setBusy(false); }
  };
  const meta = { audience: [audience], related_systems: systems.split(',').map(s => s.trim()).filter(Boolean) };
  const save = async () => {
    if (!slug) {
      const s = newSlug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
      const d = await run(() => itsm<Article>('knowledge/articles', { method: 'POST', json: { slug: s, title, body_md: body, change_note: note || 'First version', ...meta } }));
      if (d) router.replace(`/itsm/knowledge/${d.slug}`);
    } else {
      await run(() => itsm<Article>(`knowledge/articles/${encodeURIComponent(slug)}/versions`, { method: 'POST', json: { title, body_md: body, change_note: note, ...meta } }));
    }
  };
  const move = (version: number, to: string) => run(() => itsm<Article>(`knowledge/articles/${encodeURIComponent(slug!)}/versions/${version}/transitions`, { method: 'POST', json: { to } }));
  const archive = () => run(() => itsm<Article>(`knowledge/articles/${encodeURIComponent(slug!)}/archive`, { method: 'POST' }));

  if (slug && !a && !error) return <div className="w-empty">Loading…</div>;
  const latest = a?.versions[a.versions.length - 1];
  const findings = latest?.sensitive_findings || [];
  const dirty = a ? (title !== (latest?.title || '') || body !== (a.body_md || '')) : true;

  return <div style={{ maxWidth: 860 }}>
    <div className="w-hd"><div><h1>{slug ? title || 'Article' : 'New help article'}</h1>
      <p>{a ? <>Live version: {a.published_version ? `v${a.published_version}` : 'none yet'} · <Link href={`/help/${a.slug}`}>See what employees see</Link></> : 'Write in plain words. Use ## for section headings and - for lists.'}</p></div>
      <div className="act"><Link className="btn" href="/itsm/knowledge">All articles</Link></div></div>

    {error && <div className="w-err" role="alert">{error}</div>}
    {latest && NEXT[latest.status] && !dirty && <div className="w-hint" role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <span>Version {latest.version} is <b>{VSTATUS[latest.status][0].toLowerCase()}</b>.</span>
      {NEXT[latest.status].map(n => <button key={n.to} type="button" disabled={busy} className={`btn ${n.primary ? 'btn-primary' : ''}`} onClick={() => move(latest.version, n.to)}>{n.label}</button>)}
    </div>}
    {findings.length > 0 && <div className={findings.some(f => f.severity === 'block') ? 'w-err' : 'w-hint'} role="alert" style={{ marginTop: 10 }}>
      {findings.some(f => f.severity === 'block') ? <b>Remove this before review: </b> : <b>Check before publishing: </b>}
      {findings.map((f, i) => <span key={i}>{i ? '; ' : ''}{FINDING[f.kind] || f.kind} on line {f.line}</span>)}.
    </div>}

    <div className="w-card p w-form" style={{ marginTop: 12 }}>
      <label className="f" htmlFor="kb-title" style={{ marginTop: 0 }}>Title</label>
      <input id="kb-title" className="input" value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. How to reset your email password" />
      {!slug && <><label className="f" htmlFor="kb-slug">Web address (optional)</label>
        <input id="kb-slug" className="input" value={newSlug} onChange={e => setNewSlug(e.target.value.toLowerCase())} placeholder="made from the title if left empty" /></>}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end' }}>
        <label className="f" htmlFor="kb-body">Article</label>
        <button type="button" className="btn btn-ghost" onClick={() => setPreview(p => !p)}>{preview ? 'Edit' : 'Preview'}</button>
      </div>
      {preview ? <div className="w-card p"><Markdown md={body} /></div>
        : <textarea id="kb-body" className="input" rows={16} value={body} onChange={e => setBody(e.target.value)} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <div><label className="f" htmlFor="kb-aud">Who can read it</label>
          <select id="kb-aud" className="input" value={audience} onChange={e => setAudience(e.target.value)}>
            {AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            {!AUDIENCES.some(([v]) => v === audience) && <option value={audience}>{audience.replace('dept:', 'Department: ')}</option>}
          </select></div>
        <div><label className="f" htmlFor="kb-sys">Related systems</label>
          <input id="kb-sys" className="input" value={systems} onChange={e => setSystems(e.target.value)} placeholder="e.g. ems, brevo" /></div>
      </div>
      {slug && <><label className="f" htmlFor="kb-note">What changed?</label>
        <input id="kb-note" className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="One line for the reviewer" /></>}
      <div className="ftr" style={{ marginTop: 16, display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-primary" disabled={busy || title.trim().length < 3 || (!!slug && !dirty)} onClick={save}>{busy ? 'Saving…' : slug ? 'Save as new draft' : 'Save draft'}</button>
        {a?.published_version && <button type="button" className="btn" disabled={busy} onClick={archive}>Take offline</button>}
      </div>
    </div>

    {a && a.versions.length > 0 && <section className="w-card w-sec" aria-label="Version history">
      <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>History</h2>
      {[...a.versions].reverse().map(v => <div key={v.version} className="w-row">
        <span className="w-tag">v{v.version}</span>
        <div className="t"><b>{v.change_note || v.title}</b><small>{v.author_id}{v.reviewer_id ? `, reviewed by ${v.reviewer_id}` : ''} · {fmtDate(v.published_at || v.created_at)}</small></div>
        <Pill s={v.status} />
      </div>)}
    </section>}
  </div>;
}
