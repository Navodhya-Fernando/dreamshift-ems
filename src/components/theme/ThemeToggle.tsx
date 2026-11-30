"use client";
import { useSyncExternalStore } from 'react';
import Icon from '@/components/ui/Icon';
import { applyTheme, readTheme, type ThemeChoice } from './theme';

const OPTIONS: Array<{ value: ThemeChoice; label: string; icon: 'sun' | 'moon' | 'auto' }> = [
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
  { value: 'auto', label: 'Match system', icon: 'auto' },
];
const subscribe = (notify: () => void) => { window.addEventListener('dreamshift:theme', notify); return () => window.removeEventListener('dreamshift:theme', notify); };

export default function ThemeToggle({ showLabels = false }: { showLabels?: boolean }) {
  const choice = useSyncExternalStore(subscribe, readTheme, () => 'auto' as ThemeChoice);
  return (
    <div className="ds-seg" role="group" aria-label="Appearance">
      {OPTIONS.map(o => (
        <button key={o.value} type="button" aria-pressed={choice === o.value} aria-label={o.label} title={o.label} onClick={() => applyTheme(o.value)}>
          <Icon name={o.icon} size={15} />{showLabels && o.label}
        </button>
      ))}
    </div>
  );
}
