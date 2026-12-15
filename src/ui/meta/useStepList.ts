import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

/**
 * Il passo scelto in un racconto a passi (i turni del singolo e del doppio): ◀ ▶ (e ▲ ▼) passano al vicino, il passo
 * scelto (aria-current) resta in vista nella lista `list`.
 */
export function useStepList<E extends HTMLElement>(count: number) {
  const [sel, setSel] = useState(0);
  const list = useRef<E>(null);
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' }); }, [sel]);
  const at = Math.max(0, Math.min(sel, count - 1));
  const go = (k: number) => setSel(Math.max(0, Math.min(count - 1, k)));
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(at - 1); }
  };
  return { at, go, onKey, list };
}
