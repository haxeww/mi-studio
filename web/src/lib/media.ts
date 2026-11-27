import { useSyncExternalStore } from 'react';

/** Phones in portrait: card lists instead of tables, bottom sheets instead of centred dialogs. */
export const PHONE = '(max-width: 640px)';
/** Up to small tablets: bottom tab bar instead of the sidebar. Keep in sync with layout.css. */
export const COMPACT = '(max-width: 760px)';
/** Finger rather than mouse: bigger targets, no hover-only controls. */
export const COARSE = '(pointer: coarse)';

const cache = new Map<string, MediaQueryList>();
function mql(query: string) {
  let m = cache.get(query);
  if (!m) cache.set(query, (m = window.matchMedia(query)));
  return m;
}

export function matchesMedia(query: string) {
  return mql(query).matches;
}

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (l) => {
      const m = mql(query);
      m.addEventListener('change', l);
      return () => m.removeEventListener('change', l);
    },
    () => mql(query).matches,
  );
}
