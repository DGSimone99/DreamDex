import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../ui/useMediaQuery';

/** Quanto dura il passaggio da un posto all'altro (come la transizione in community.css). */
const SPIN_MS = 200;

/**
 * Chi sta al centro della Sala d'Onore: segue `target` un posto alla volta, per la via più corta (a pari distanza verso
 * destra). Se `target` cambia mentre gira si va verso l'ultimo scelto. Cambiando team (`key`), e con le animazioni ridotte,
 * si arriva subito.
 */
export function useSpin(target: number, count: number, key: string | undefined): number {
  const [state, setState] = useState({ key, at: target });
  const last = useRef(-SPIN_MS);
  let { at } = state;
  if (state.key !== key || at >= count) {
    at = target;
    setState({ key, at });
  }
  useEffect(() => {
    if (at === target) return;
    if (reducedMotion()) { setState({ key, at: target }); return; }
    const timer = setTimeout(() => {
      last.current = performance.now();
      const ahead = (target - at + count) % count;
      setState({ key, at: (at + (ahead <= count / 2 ? 1 : count - 1)) % count });
    }, Math.max(0, last.current + SPIN_MS - performance.now()));
    return () => clearTimeout(timer);
  }, [at, target, count, key]);
  return at;
}
