import { useEffect, type RefObject } from 'react';
import { shortcutBlocked } from './shortcutGuard';

/** "/" (fuori da un campo di testo e senza finestre aperte) porta il cursore nella ricerca, come in molti siti. `box` = il campo, o chi lo contiene. */
export function useSearchKey(box: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || shortcutBlocked(event)) return;
      const input = box.current instanceof HTMLInputElement ? box.current : box.current?.querySelector('input');
      if (!input || input.closest('[hidden], [inert], .main.tr-on > :not(.tr-page)')) return;
      event.preventDefault();
      input.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [box]);
}
