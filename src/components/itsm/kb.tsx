"use client";
/** Help articles for everyone: plain search, readable articles, and suggestions while writing a request. */
import { Fragment, useEffect, useState } from 'react';
import Link from 'next/link';
import Icon from '@/components/ui/Icon';
import { fmtDate, itsm, ItsmError } from './api';
import Ask from './Ask';

export type Finding = { kind: string; severity: 'block' | 'warn'; line: number };
export type ArticleVersion = { version: number; title: string; status: string; change_note: string; author_id: string | null; reviewer_id: string | null; sensitive_findings: Finding[]; created_at: string; published_at: string | null };
export type Article = {
  id: string; slug: string; status: string; category: string; knowledge_type: string; audience: string[]; classification: string;
  related_systems: string[]; owner_id: string | null; source_url: string | null; last_verified_at: string | null; review_due_at: string | null;
  title: string | null; body_md: string | null; published_version: number | null; versions: ArticleVersion[];
};
export type ArticleSummary = { slug: string; status: string; category: string; knowledge_type: string; title: string; related_systems: string[]; review_due_at: string | null };
export type SearchHit = { chunk_id: number; slug: string; title: string; version: number; heading: string; snippet: string; citation: string };

/* ---- Small, safe Markdown renderer: builds React elements, never injects HTML. ---- */
function inline(text: string, key = 0): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)\s]+|\/[^)\s]*)\))/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) out.push(<b key={`${key}-${i++}`}>{t.slice(2, -2)}</b>);
    else if (t.startsWith('`')) out.push(<code key={`${key}-${i++}`}>{t.slice(1, -1)}</code>);
    else { const label = t.slice(1, t.indexOf('](')); out.push(<a key={`${key}-${i++}`} href={m[2]} target={m[2].startsWith('/') ? undefined : '_blank'} rel="noreferrer">{label}</a>); }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ md }: { md: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  let i = 0, k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const code: string[] = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++; blocks.push(<pre key={k++} className="kb-code"><code>{code.join('\n')}</code></pre>); continue;
    }
    const h = /^(#{1,4})\s+(.+)$/.exec(line);
    if (h) { const level = Math.min(h[1].length + 1, 4); const Tag = `h${level}` as 'h2' | 'h3' | 'h4'; blocks.push(<Tag key={k++}>{inline(h[2], k)}</Tag>); i++; continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line); const items: string[] = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      const L = ordered ? 'ol' : 'ul';
      blocks.push(<L key={k++}>{items.map((t, j) => <li key={j}>{inline(t, j)}</li>)}</L>); continue;
    }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s+)/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={k++}>{para.map((p, j) => <Fragment key={j}>{j > 0 && <br />}{inline(p, j)}</Fragment>)}</p>);
  }
  return <div className="kb-body">{blocks}</div>;
}

/** Turn ts_headline's <b> markers into safe bold text. */
function Snippet({ text }: { text: string }) {
  return <>{text.split(/(<b>.*?<\/b>)/g).map((s, i) => s.startsWith('<b>') ? <b key={i}>{s.slice(3, -4)}</b> : <Fragment key={i}>{s}</Fragment>)}</>;
}

function useSearch(q: string, delay = 300) {
  const [state, setState] = useState<{ term: string; hits: SearchHit[] | null; error: string }>({ term: '', hits: null, error: '' });
  const term = q.trim();
  useEffect(() => {
    if (term.length < 3) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      itsm<{ results: SearchHit[] }>(`knowledge/search?q=${encodeURIComponent(term)}&limit=8`, { signal: ctl.signal })
        .then(d => setState({ term, hits: d.results, error: '' }))
        .catch(e => { if (e.name !== 'AbortError') setState({ term, hits: null, error: e.message }); });
    }, delay);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [term, delay]);
  const current = term.length >= 3 && state.term === term;
  return { hits: current ? state.hits : null, error: current ? state.error : '' };
}

/** One result per article, best section first. */
const byArticle = (hits: SearchHit[]) => hits.filter((h, i) => hits.findIndex(x => x.slug === h.slug) === i);

export function HelpCentre({ initial }: { initial?: ArticleSummary[] | null }) {
  const [list, setList] = useState<ArticleSummary[] | null>(initial ?? null);
  const [q, setQ] = useState('');
  const { hits, error } = useSearch(q);
  useEffect(() => { if (!initial) itsm<{ articles: ArticleSummary[] }>('knowledge/articles').then(d => setList(d.articles)).catch(() => setList([])); }, [initial]);

  return <>
    <div className="w-hd"><div><h1>Help</h1><p>Type your question in your own words. If nothing here helps, ask the tech team.</p></div>
      <div className="act"><Link href="/help/book" className="btn">Talk to an engineer</Link><Link href="/requests/new" className="btn btn-primary"><Icon name="plus" size={16} />Ask the tech team</Link></div></div>
    <Ask />
    <div className="w-card p w-sec">
      <label className="f" htmlFor="help-q" style={{ marginTop: 0 }}>Or search the help articles</label>
      <input id="help-q" className="input" type="search" placeholder="e.g. reset my email password" value={q} onChange={e => setQ(e.target.value)} />
    </div>
    <div className="w-card w-sec" aria-live="polite">
      {error && <div className="w-err" role="alert">{error}</div>}
      {q.trim().length >= 3 ? (
        hits === null ? <div className="w-empty">Searching…</div>
          : hits.length === 0 ? <div className="w-empty"><b>No articles match that yet.</b>The tech team can help: <Link href="/requests/new">ask them here</Link>.</div>
            : byArticle(hits).map(h => <Link key={h.slug} href={`/help/${h.slug}`} className="w-row">
              <div className="t"><b>{h.title}</b><small><Snippet text={h.snippet} /></small></div><Icon name="right" size={16} />
            </Link>)
      ) : <>
        <h2 style={{ fontSize: 15, fontWeight: 650, padding: '14px 16px 4px' }}>All help articles</h2>
        {!list ? <div className="w-empty">Loading…</div> : list.length === 0
          ? <div className="w-empty">No help articles yet. <Link href="/requests/new">Ask the tech team</Link> instead.</div>
          : list.map(a => <Link key={a.slug} href={`/help/${a.slug}`} className="w-row"><div className="t"><b>{a.title}</b></div><Icon name="right" size={16} /></Link>)}
      </>}
    </div>
  </>;
}

export function HelpArticle({ slug, initial }: { slug: string; initial?: Article | null }) {
  const [a, setA] = useState<Article | null>(initial ?? null);
  const [error, setError] = useState<ItsmError | null>(null);
  useEffect(() => { if (!initial) itsm<Article>(`knowledge/articles/${encodeURIComponent(slug)}`).then(setA).catch(setError); }, [slug, initial]);
  if (error) return <div className="w-card p"><div className="w-err" role="alert">{error.status === 404 ? 'This article is not available.' : error.message}</div><p style={{ marginTop: 12 }}><Link href="/help">Back to Help</Link></p></div>;
  if (!a) return <div className="w-empty">Loading…</div>;
  return <article style={{ maxWidth: 760 }}>
    <p><Link href="/help">← Help</Link></p>
    <h1 style={{ fontSize: 24, fontWeight: 700, margin: '8px 0 4px' }}>{a.title}</h1>
    <p style={{ color: 'var(--ink3)', fontSize: 13 }}>Last checked {fmtDate(a.last_verified_at)}</p>
    <div className="w-card p" style={{ marginTop: 12 }}>{a.body_md ? <Markdown md={a.body_md} /> : <p>This article has no published text yet.</p>}</div>
    <div className="w-hint" style={{ marginTop: 12 }}>Still stuck? <Link href="/requests/new">Ask the tech team</Link> and mention this article.</div>
  </article>;
}

/** Shown under the request summary: articles that might solve it before anyone waits. */
export function ArticleSuggestions({ text }: { text: string }) {
  const { hits } = useSearch(text, 500);
  if (!hits || hits.length === 0) return null;
  return <div className="w-hint" role="note" style={{ marginTop: 8 }}>
    <b>These might help right away:</b>
    <ul style={{ margin: '6px 0 0 18px' }}>{byArticle(hits).slice(0, 3).map(h => <li key={h.slug}><Link href={`/help/${h.slug}`} target="_blank">{h.title}</Link></li>)}</ul>
  </div>;
}
