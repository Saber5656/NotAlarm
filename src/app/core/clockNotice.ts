import type { Notice } from '../types';

/** An automatic retry of a pending transition is still the same warning.
 * Keep its identity so the user can finish reading the recovery instructions.
 * User-initiated actions publish their own notices independently. */
export function clockNotice(current: Notice | null, next: Notice | null): Notice | null {
  if (current && next && current.code === next.code &&
      current.tone === next.tone && current.text === next.text) {
    return current;
  }
  return next;
}
