const PALETTE = ['#0a7cff', '#16a34a', '#9b51e0', '#e67e22', '#db2777', '#0891b2', '#65a30d', '#4f46e5', '#d97706', '#0f766e'];

export function initialsOf(name?: string | null) {
  return (name || 'U').split(/\s+/).filter(Boolean).map(part => part[0]).join('').toUpperCase().slice(0, 2);
}

export function colorFor(seed?: string | null) {
  let h = 0;
  for (const ch of seed || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}

export default function Avatar({ name, seed, size }: { name?: string | null; seed?: string | null; size?: 'md' }) {
  return <span className={`ds-av ${size === 'md' ? 'am' : ''}`} style={{ backgroundColor: colorFor(seed || name) }} title={name || undefined}>{initialsOf(name)}</span>;
}
