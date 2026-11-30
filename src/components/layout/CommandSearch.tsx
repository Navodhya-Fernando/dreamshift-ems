"use client";
import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Icon, { type IconName } from '@/components/ui/Icon';
import { applyTheme, readTheme } from '@/components/theme/theme';

type Result = { id: string; kind: string; title: string; subtitle: string; href: string };
type Command = { id: string; title: string; icon: IconName; run: () => void; hint?: string };

/** ⌘K / Ctrl+K palette: jump to any page, run quick commands, or search tasks, projects and meetings. */
export default function CommandSearch() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const go = (href: string) => () => router.push(href);
  const commands: Command[] = useMemo(() => [
    { id: 'new', title: 'New task', icon: 'plus', hint: 'N', run: () => router.push('/tasks?new=1') },
    { id: 'meet', title: 'Schedule a meeting', icon: 'video', run: go('/calendar/meetings') },
    { id: 'theme', title: 'Switch light / dark', icon: 'moon', run: () => {
      const current = readTheme();
      const dark = current === 'dark' || (current === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      applyTheme(dark ? 'light' : 'dark');
    } },
    { id: 'home', title: 'Home', icon: 'home', run: go('/') },
    { id: 'tasks', title: 'My tasks', icon: 'tasks', run: go('/tasks') },
    { id: 'inbox', title: 'Inbox', icon: 'inbox', run: go('/notifications') },
    { id: 'cal', title: 'Calendar', icon: 'calendar', run: go('/calendar') },
    { id: 'time', title: 'Timesheet', icon: 'clock', run: go('/time') },
    { id: 'msg', title: 'Messages', icon: 'chat', run: go('/messages') },
    { id: 'ws', title: 'Workspaces', icon: 'workspaces', run: go('/workspaces') },
    { id: 'an', title: 'Analytics', icon: 'analytics', run: go('/analytics') },
    { id: 'set', title: 'Settings', icon: 'settings', run: go('/settings') },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [router]);

  const term = q.trim().toLowerCase();
  const shownCommands = term ? commands.filter(c => c.title.toLowerCase().includes(term)) : commands;
  const total = shownCommands.length + results.length;

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(v => !v); } };
    const openEvt = () => setOpen(true);
    window.addEventListener('keydown', key);
    window.addEventListener('dreamshift:open-search', openEvt);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('dreamshift:open-search', openEvt); };
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (open) { if (!d?.open) d?.showModal(); setQ(''); setActive(0); input.current?.focus(); }
    else if (d?.open) d.close();
  }, [open]);

  useEffect(() => {
    setResults([]); setActive(0); setError('');
    if (!open || term.length < 2) { setBusy(false); return; }
    setBusy(true);
    const abort = new AbortController();
    const id = window.setTimeout(async () => {
      try {
        const r = await fetch('/api/search?q=' + encodeURIComponent(q), { signal: abort.signal });
        const j = await r.json();
        if (!r.ok || !j.success) throw Error(j.error || 'Search failed');
        if (!abort.signal.aborted) setResults(j.data);
      } catch (e) { if (!abort.signal.aborted) setError(e instanceof Error ? e.message : 'Search failed'); }
      finally { if (!abort.signal.aborted) setBusy(false); }
    }, 220);
    return () => { window.clearTimeout(id); abort.abort(); };
  }, [q, term, open]);

  const runAt = (i: number) => {
    setOpen(false);
    if (i < shownCommands.length) shownCommands[i].run();
    else { const r = results[i - shownCommands.length]; if (r) router.push(r.href); }
  };

  return (
    <dialog ref={dialog} className="command-dialog" aria-label="Search and commands" onCancel={() => setOpen(false)} onClick={e => { if (e.target === dialog.current) setOpen(false); }}>
      <div className="command-input">
        <Icon name="search" size={20} />
        <input ref={input} aria-label="Search tasks, projects, meetings or commands" value={q} onChange={e => setQ(e.target.value)}
          placeholder="Search tasks, projects, people, or type a command"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(v => Math.min(v + 1, total - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive(v => Math.max(0, v - 1)); }
            if (e.key === 'Enter' && total) { e.preventDefault(); runAt(active); }
          }} />
        <span className="ds-kbd">esc</span>
      </div>
      <div className="command-results" aria-live="polite">
        {shownCommands.map((c, i) => (
          <button key={c.id} type="button" className={`command-result ${i === active ? 'selected' : ''}`} onMouseEnter={() => setActive(i)} onClick={() => runAt(i)}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}><Icon name={c.icon} size={16} />{c.title}</span>
            {c.hint && <span className="ds-kbd">{c.hint}</span>}
          </button>
        ))}
        {term.length >= 2 && (busy ? <p role="status" className="ds-shiny">Searching…</p> : error ? <p role="alert">{error}</p> : !results.length ? <p>No matching tasks, projects or meetings.</p> :
          results.map((r, j) => {
            const i = shownCommands.length + j;
            return (
              <button type="button" className={`command-result ${i === active ? 'selected' : ''}`} key={r.kind + r.id} onMouseEnter={() => setActive(i)} onClick={() => runAt(i)}>
                <div><strong>{r.title}</strong><span className="text-muted text-sm">{r.subtitle}</span></div>
                <span className="text-muted text-sm">{r.kind}</span>
              </button>
            );
          }))}
      </div>
      <div className="command-footer">↑ ↓ to move · Enter to open · Esc to close</div>
    </dialog>
  );
}
