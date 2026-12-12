// Run IDs: `${Eastern YYYY-MM-DD}_${ULID}` (schemas/common.ts RunId). Server-generated only.
import { randomBytes } from 'node:crypto';
import { easternDate } from '../console-store.ts';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ulid(now = Date.now(), rand: Uint8Array = randomBytes(16)): string {
  let t = now; let time = '';
  for (let i = 0; i < 10; i++) { time = CROCKFORD[t % 32] + time; t = Math.floor(t / 32); }
  let r = '';
  for (let i = 0; i < 16; i++) r += CROCKFORD[rand[i]! % 32];
  return time + r;
}

export function newRunId(now: Date = new Date()): string {
  return `${easternDate(now).day}_${ulid(now.getTime())}`;
}
