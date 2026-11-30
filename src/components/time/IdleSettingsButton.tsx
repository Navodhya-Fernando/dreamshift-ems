"use client";
import { useRef, useState } from 'react';
import Icon from '@/components/ui/Icon';
import { idleDetector, readIdleSettings, requestSystemIdle, writeIdleSettings, type IdleSettings } from './idle';

/** "Away detection" settings: on/off, how long counts as away, and system-wide detection where the browser supports it. */
export default function IdleSettingsButton({ asCard = false }: { asCard?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [cfg, setCfg] = useState<IdleSettings | null>(null);
  const [note, setNote] = useState('');
  const supported = typeof window !== 'undefined' && Boolean(idleDetector());
  const save = (next: IdleSettings) => { setCfg(next); writeIdleSettings(next); };
  const open = () => { setCfg(readIdleSettings()); setNote(''); ref.current?.showModal(); };

  return <>
    <button type="button" className={asCard ? 'btn' : 'btn'} onClick={open}><Icon name="timer" size={16} />Away detection</button>
    <dialog ref={ref} className="w-modal" aria-label="Away detection" onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
      {cfg && <>
        <h2>Away detection</h2>
        <p className="text-muted" style={{ lineHeight: 1.5 }}>When the timer is running and you step away, EMS asks whether to keep or remove that time.</p>
        <label className="w-switch"><input type="checkbox" checked={cfg.enabled} onChange={e => save({ ...cfg, enabled: e.target.checked })} /><span>Ask me about time away</span></label>
        <label className="f" htmlFor="idle-min">Count me as away after</label>
        <select id="idle-min" className="input" value={cfg.minutes} disabled={!cfg.enabled} onChange={e => save({ ...cfg, minutes: Number(e.target.value) })}>
          {[5, 10, 15, 20, 30, 45, 60].map(m => <option key={m} value={m}>{m} minutes</option>)}
        </select>
        <label className="w-switch" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={cfg.system} disabled={!cfg.enabled || !supported} onChange={async e => {
            if (!e.target.checked) { save({ ...cfg, system: false }); return; }
            const ok = await requestSystemIdle();
            save({ ...cfg, system: ok });
            setNote(ok ? 'Done. EMS now notices when you leave the keyboard or lock the screen, even in other apps.' : 'Permission was not granted, so only sleep and closed lids are detected.');
          }} />
          <span>Also notice when I leave the keyboard or lock the screen{!supported && <small className="text-muted"> (Chrome and Edge only)</small>}</span>
        </label>
        <p className="text-muted" style={{ marginTop: 10, fontSize: 12.5, lineHeight: 1.5 }}>{note || 'Without this, EMS still notices when your computer sleeps or the lid is closed while the timer runs.'}</p>
        <div className="ftr"><button type="button" className="btn btn-primary" onClick={() => ref.current?.close()}>Done</button></div>
      </>}
    </dialog>
  </>;
}
