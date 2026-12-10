import { configure } from '@testing-library/react';

/**
 * How long findBy* and waitFor keep trying before they fail.
 *
 * The default is 1 s. A cold first render in a spec file (the page, its
 * queries and the fake server answers) took up to 280 ms here with every
 * CPU core busy, and each role query costs up to 120 ms in jsdom while it
 * blocks the event loop. Under `nx run-many` (Vite build, Playwright
 * browsers and other Vitest workers at once) that was once not enough
 * (issue #24). 3 s leaves room for a busy CPU and stays under Vitest's 5 s
 * test timeout, so a real failure still reports the Testing Library error
 * with the DOM.
 *
 * A test with several findBy* in a row can still reach Vitest's 5 s before
 * one of them fails: raise that test's timeout then, not this one.
 */
const ASYNC_UTIL_TIMEOUT_MS = 3_000;

configure({ asyncUtilTimeout: ASYNC_UTIL_TIMEOUT_MS });
