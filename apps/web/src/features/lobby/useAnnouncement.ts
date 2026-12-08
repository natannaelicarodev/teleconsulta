import { useState } from 'react';

/**
 * Text for a polite live region, derived from changes of `view`.
 *
 * `describe(previous, next)` says what to announce when the view changes:
 * a message, '' to clear the region, or null to keep the current text. The
 * text changes only when the view's `key` changes, so a re-render never
 * announces anything again.
 */
export function useAnnouncement<T>(
  view: T,
  key: (view: T) => string,
  describe: (previous: T, next: T) => string | null,
): string {
  const [state, setState] = useState({ view, message: '' });
  if (key(state.view) !== key(view)) {
    // Adjusting state while rendering, React's pattern for "state derived
    // from a change": no effect, no extra commit with stale text.
    const message = describe(state.view, view);
    setState({ view, message: message ?? state.message });
  }
  return state.message;
}
