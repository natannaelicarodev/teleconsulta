import { useEffect, useRef, type RefObject } from 'react';

export interface RescueFocusOptions {
  /** Each change of this value is a new chance to rescue focus. */
  trigger?: unknown;
  /** Also on mount. Off for content that is there when the page opens. */
  onMount?: boolean;
  enabled?: boolean;
}

/**
 * When content replaces the control that had focus (the form after
 * "Entrar na sala de espera", the buttons after "Admitir"), the browser
 * drops focus to <body> and keyboard users start again from the top.
 *
 * This moves focus to `target`, but only if focus was lost: a user working
 * elsewhere on the page (the camera test, for example) keeps their place.
 */
export function useRescueFocus(
  target: RefObject<HTMLElement | null>,
  { trigger = null, onMount = true, enabled = true }: RescueFocusOptions = {},
): void {
  // The trigger at mount, compared by value so StrictMode's second run of
  // the effect does not count as a change.
  const previous = useRef(trigger);
  useEffect(() => {
    const changed = !Object.is(previous.current, trigger);
    previous.current = trigger;
    if (!enabled || (!changed && !onMount)) {
      return;
    }
    const active = document.activeElement;
    if (active === null || active === document.body) {
      target.current?.focus();
    }
  }, [target, trigger, onMount, enabled]);
}
