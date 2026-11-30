"use client";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTimer, TimerClock } from './TimerProvider';
import CommandSearch from './CommandSearch';
import NotificationsPanel from '@/components/ui/NotificationsPanel';
import Icon, { PauseGlyph, PlayGlyph, StopGlyph } from '@/components/ui/Icon';

const TITLES: Record<string, string> = {
  '/': 'Home', '/tasks': 'My tasks', '/projects': 'Projects', '/workspaces': 'Workspaces', '/time': 'Timesheet',
  '/calendar': 'Calendar', '/messages': 'Messages', '/admin': 'Administration', '/analytics': 'Analytics',
  '/settings': 'Settings', '/profile': 'Profile', '/notifications': 'Inbox', '/task-templates': 'Templates',
};

export default function ShellTopbar({ onToggleNav, navOpen, unread, onNotificationsChange }: { onToggleNav: () => void; navOpen: boolean; unread: number; onNotificationsChange: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const title = TITLES[pathname === '/' ? '/' : '/' + pathname.split('/')[1]] || 'DreamShift';
  const { timer, ready, busy, error, act } = useTimer();
  const [showNotifications, setShowNotifications] = useState(false);
  const running = Boolean(timer?.runningSince);
  const bellRef = useRef<HTMLDivElement>(null);
  const closeNotifications = () => { setShowNotifications(false); onNotificationsChange(); };
  useEffect(() => {
    if (!showNotifications) return;
    const outside = (e: MouseEvent) => { if (!bellRef.current?.contains(e.target as Node)) { setShowNotifications(false); onNotificationsChange(); } };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setShowNotifications(false); onNotificationsChange(); } };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', outside); document.removeEventListener('keydown', esc); };
  }, [showNotifications, onNotificationsChange]);

  const newTask = () => {
    if (pathname === '/tasks') window.dispatchEvent(new Event('dreamshift:new-task'));
    else router.push('/tasks?new=1');
  };

  return (
    <header className="ds-tb">
      <button type="button" className="ds-ib ds-mb" aria-label="Open navigation" aria-expanded={navOpen} aria-controls="ems-navigation" onClick={onToggleNav}><Icon name="menu" /></button>
      <h1>{title}</h1>
      <div className="sp" />
      <CommandSearch />

      {timer ? (
        <div className={`ds-timer ${running ? 'on' : ''}`} title={error || timer.taskTitle}>
          <span className="rec" />
          <b><TimerClock /></b>
          <Link href={`/tasks/${timer.taskId}`} className="tt">{timer.taskTitle}</Link>
          <button type="button" className="ds-ib" style={{ width: 28, height: 28 }} disabled={!ready || busy}
            onClick={() => void act(running ? 'pause' : 'resume')} aria-label={running ? 'Pause timer' : 'Resume timer'}>
            {running ? <PauseGlyph size={13} /> : <PlayGlyph size={13} />}
          </button>
          <button type="button" className="go" disabled={!ready || busy} onClick={() => void act('stop')} aria-label="Stop and save timer"><StopGlyph size={12} /></button>
        </div>
      ) : (
        <Link href="/time" className="ds-timer" title="Start a timer from any task">
          <span className="rec" /><b>00:00:00</b><span className="tt">No timer running</span>
        </Link>
      )}

      <Link href="/calendar/meetings" className="btn ds-hide-s"><Icon name="video" size={16} />Meet</Link>
      <div style={{ position: 'relative' }} ref={bellRef}>
        <button type="button" className="ds-ib" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-expanded={showNotifications} onClick={() => setShowNotifications(v => !v)}>
          <Icon name="bell" />{unread > 0 && <span className="bdg" />}
        </button>
        {showNotifications && <NotificationsPanel onClose={closeNotifications} />}
      </div>
      <button type="button" className="btn btn-primary" onClick={newTask}><Icon name="plus" size={16} /><span>New task</span></button>
    </header>
  );
}
