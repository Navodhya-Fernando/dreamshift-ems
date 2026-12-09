import { createHash } from 'node:crypto';

/** One ticket per message selection: the same messages always map to the same ITSM source_ref. */
export function messageSourceRef(messageIds: string[]) {
  const key = Array.from(new Set(messageIds.map(String))).sort().join(',');
  return 'ems-msg:' + createHash('sha256').update(key).digest('hex').slice(0, 32);
}
