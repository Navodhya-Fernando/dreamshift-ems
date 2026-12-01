/** Idle-detection preferences, kept per browser. */
export type IdleSettings = { enabled: boolean; minutes: number; system: boolean };
const KEY = 'ds-idle';
export const IDLE_DEFAULTS: IdleSettings = { enabled: true, minutes: 10, system: false };
export const IDLE_EVENT = 'dreamshift:idle-settings';

export function readIdleSettings(): IdleSettings {
  try { return { ...IDLE_DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return IDLE_DEFAULTS; }
}
export function writeIdleSettings(next: IdleSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: keep defaults */ }
  window.dispatchEvent(new Event(IDLE_EVENT));
}

type IdleDetectorLike = { userState: 'active' | 'idle' | null; screenState: 'locked' | 'unlocked' | null; addEventListener: (t: 'change', f: () => void) => void; start: (o: { threshold: number; signal: AbortSignal }) => Promise<void> };
type IdleDetectorCtor = { new(): IdleDetectorLike; requestPermission: () => Promise<'granted' | 'denied'> };
export const idleDetector = () => (typeof window !== 'undefined' && 'IdleDetector' in window ? (window as unknown as { IdleDetector: IdleDetectorCtor }).IdleDetector : null);

/** Asks the browser for system-wide idle detection (Chrome and Edge). Must be called from a click. */
export async function requestSystemIdle(): Promise<boolean> {
  const D = idleDetector();
  if (!D) return false;
  try { return (await D.requestPermission()) === 'granted'; } catch { return false; }
}
