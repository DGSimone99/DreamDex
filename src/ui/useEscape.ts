import { useEffect, useRef } from 'react';

/**
 * Esc chiude: ascolta il tasto su tutta la pagina finché `active` (una finestra o una scheda aperta). Chiama sempre la
 * versione aggiornata di `onEscape`, così chi lo usa non deve tenerla stabile.
 * `stop`: il tasto non arriva oltre (una finestra dentro l'editor: Esc chiuderebbe anche quello); `prevent`: niente
 * effetto del browser. `capture`: ascolta prima degli altri e ferma il tasto (una finestra aperta sopra un'altra che
 * ascolta Esc: chiude solo quella di sopra).
 */
export function useEscape(onEscape: () => void, { active = true, stop = false, prevent = false, capture = false }: { active?: boolean; stop?: boolean; prevent?: boolean; capture?: boolean } = {}) {
  const latest = useRef(onEscape);
  latest.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (stop || capture) e.stopPropagation();
      if (prevent) e.preventDefault();
      latest.current();
    };
    const target: Window | Document = capture ? window : document;
    target.addEventListener('keydown', onKey as EventListener, capture);
    return () => target.removeEventListener('keydown', onKey as EventListener, capture);
  }, [active, stop, prevent, capture]);
}
