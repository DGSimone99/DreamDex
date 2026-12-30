import { useEffect, useRef, type ReactNode } from 'react';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import type { useCommunity } from './useCommunity';

/** In fondo a una lista: quando si vede (o manca poco) si chiede la pagina dopo; se non arriva lo dice, con Riprova. `list` null = niente. */
export function useMore(list: Pick<ReturnType<typeof useCommunity>, 'hasMore' | 'more' | 'rest' | 'retryMore'> | null): ReactNode {
  const t = useT();
  const end = useRef<HTMLLIElement>(null);
  const ask = useRef(list?.more);
  ask.current = list?.more;
  const on = !!list?.hasMore;
  // A ogni disegno: dopo una pagina arrivata il segno può essere ancora in vista, e l'osservatore nuovo lo dice di nuovo
  useEffect(() => {
    const el = end.current;
    if (!on || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) ask.current?.(); }, { rootMargin: '600px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  });
  if (!on) return null;
  const down = list.rest !== 'ok';
  return (
    <li key="more" ref={end} className="com-more">
      <span role="status">{t(list.rest === 'down' ? 'community.moreFailed' : 'community.moreLoading')}</span>
      {down && <button type="button" className="tr-btn" aria-busy={list.rest === 'again' || undefined} onClick={() => { if (list.rest === 'down') list.retryMore(); }}><Icon name="sync" />{t('trainer.retry')}</button>}
    </li>
  );
}
