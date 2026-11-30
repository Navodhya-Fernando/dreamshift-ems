export type ThemeChoice = 'light' | 'dark' | 'auto';
export const THEME_KEY = 'ds-theme';

/** Runs before first paint (inlined in <head>) so the saved theme never flashes. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;}catch(e){}})();`;

export function readTheme(): ThemeChoice {
  if (typeof document === 'undefined') return 'auto';
  const t = document.documentElement.dataset.theme;
  return t === 'light' || t === 'dark' ? t : 'auto';
}

export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'auto') delete root.dataset.theme; else root.dataset.theme = choice;
  try { if (choice === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, choice); } catch { /* storage may be unavailable */ }
  window.dispatchEvent(new CustomEvent('dreamshift:theme', { detail: choice }));
}
