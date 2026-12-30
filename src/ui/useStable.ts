import { useCallback, useRef } from 'react';

/** Una funzione che resta sempre la stessa (non ridisegna chi la riceve) ma chiama l'ultima versione di `fn`. */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const live = useRef(fn);
  live.current = fn;
  return useCallback((...args: A) => live.current(...args), []);
}
