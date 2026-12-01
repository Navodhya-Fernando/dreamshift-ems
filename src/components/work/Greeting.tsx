"use client";
import { useSyncExternalStore } from 'react';

const noop = () => () => {};

/** Greeting and date in the viewer's own time zone (the server may be in another). */
export default function Greeting({ name, summary }: { name: string; summary: string }) {
  const hour = useSyncExternalStore(noop, () => new Date().getHours(), () => -1);
  const date = useSyncExternalStore(noop, () => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), () => '');
  const part = hour < 0 ? 'Hello' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return (
    <div style={{ minWidth: 0 }}>
      <h1>{part}, {name}</h1>
      <p>{date ? `${date} · ` : ''}{summary}</p>
    </div>
  );
}
