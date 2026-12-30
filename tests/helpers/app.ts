import { afterEach, beforeEach, vi } from 'vitest';
import { resetAccount } from '../../src/account/store';

/** Ogni test parte da zero: niente nel browser, nessuno entrato, pagina iniziale. */
export function freshApp() {
  const home = () => { resetAccount(); history.replaceState(null, '', '/'); };
  beforeEach(() => { localStorage.clear(); home(); });
  afterEach(() => { home(); vi.unstubAllGlobals(); });
}
