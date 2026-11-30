"use client";
import { useEffect, useRef, useState } from 'react';
import { useTimer } from '@/components/layout/TimerProvider';
import { formatDuration } from '@/lib/work/metrics';
import { IDLE_EVENT, idleDetector, readIdleSettings } from './idle';

type Away = { from: number; to: number };
const clock = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/**
 * Notices time away while the timer runs and asks what to do with it.
 * - Sleep, lid closed or a frozen tab: a heartbeat that stops ticking for longer than the limit.
 * - With permission (Chrome, Edge): the browser's system-wide idle state, so time spent away from the keyboard counts too.
 */
export default function IdleWatcher() {
  const { timer, act, busy } = useTimer();
  const running = Boolean(timer?.runningSince);
  const runningSince = timer?.runningSince ? Date.parse(timer.runningSince) : 0;
  const [away, setAway] = useState<Away | null>(null);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const bump = () => setSettingsVersion(v => v + 1);
    window.addEventListener(IDLE_EVENT, bump);
    return () => window.removeEventListener(IDLE_EVENT, bump);
  }, []);

  useEffect(() => {
    if (!running) return;
    const cfg = readIdleSettings();
    if (!cfg.enabled) return;
    const limit = Math.max(1, cfg.minutes) * 60_000;
    const report = (from: number, to: number) => {
      const start = Math.max(from, runningSince);
      if (to - start >= limit) setAway(a => a ?? { from: start, to });
    };

    let last = Date.now();
    const beat = window.setInterval(() => {
      const now = Date.now();
      if (now - last > Math.max(limit, 3 * 60_000)) report(last, now);
      last = now;
    }, 20_000);

    const abort = new AbortController();
    const D = idleDetector();
    if (cfg.system && D) {
      void (async () => {
        try {
          const state = await navigator.permissions.query({ name: 'idle-detection' as PermissionName });
          if (state.state !== 'granted') return;
          const det = new D();
          let idleSince = 0;
          det.addEventListener('change', () => {
            if (det.userState === 'idle' || det.screenState === 'locked') { if (!idleSince) idleSince = Date.now() - limit; }
            else if (idleSince) { report(idleSince, Date.now()); idleSince = 0; }
          });
          await det.start({ threshold: Math.max(60_000, limit), signal: abort.signal });
        } catch { /* not available: the heartbeat still covers sleep */ }
      })();
    }
    return () => { window.clearInterval(beat); abort.abort(); };
  }, [running, runningSince, settingsVersion]);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (away && running && !d.open) d.showModal();
    if ((!away || !running) && d.open) d.close();
  }, [away, running]);

  const idleSeconds = away ? Math.round((away.to - away.from) / 1000) : 0;

  return (
    <dialog ref={dialog} className="w-modal" aria-label="You were away" onClose={() => setAway(null)}>
      {away && <>
        <h2>You were away for {formatDuration(idleSeconds)}</h2>
        <p className="text-muted" style={{ lineHeight: 1.5 }}>
          From {clock(away.from)} to {clock(away.to)} the timer kept running on <b style={{ color: 'var(--ink)' }}>{timer?.taskTitle}</b>. What should happen to that time?
        </p>
        <div className="w-idle">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => { if (await act('discard', undefined, undefined, { seconds: idleSeconds })) setAway(null); }}>Remove it and keep timing</button>
          <button type="button" className="btn" disabled={busy} onClick={async () => { if (await act('stop', undefined, undefined, { discardSeconds: Math.round((Date.now() - away.from) / 1000) })) setAway(null); }}>Remove it and stop the timer at {clock(away.from)}</button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setAway(null)}>Keep it, I was working</button>
        </div>
      </>}
    </dialog>
  );
}
