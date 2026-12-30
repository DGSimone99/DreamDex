import { useEffect } from 'react';

/** I menu a tendina fatti con <details>: Formato, Importa, Team salvati, Filtri, Spread più usati. */
const MENUS = 'details.popover[open], details.filters[open], details.spread-panel[open]';

/**
 * I menu aperti si chiudono con un clic in qualunque altro punto della pagina, o con Esc (il fuoco torna al pulsante
 * del menu). Un clic dentro il menu lo lascia aperto; aprirne uno chiude gli altri. Un menu con `data-keep-open`
 * (Importa con del testo scritto) resta aperto al clic fuori, come il pannello del testo di un membro: si chiude con
 * Annulla, Esc, il suo pulsante o aprendo un altro menu. Con una finestra aperta da un menu (la conferma di Team salvati)
 * clic ed Esc sono della finestra: il menu sotto resta aperto.
 */
export function useDismissMenus(): void {
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      const modal = target instanceof Element ? target.closest('.help-backdrop') : null;
      const otherMenu = target instanceof Element && !!target.closest('details > summary');
      for (const menu of document.querySelectorAll<HTMLDetailsElement>(MENUS)) {
        // Sul telefono il menu ha uno sfondo scuro (il ::before del menu stesso): toccarlo chiude il menu
        if (target && target !== menu && menu.contains(target)) continue;
        if (modal && !modal.contains(menu)) continue;
        if (menu.dataset.keepOpen && !otherMenu) continue;
        menu.open = false;
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const modal = [...document.querySelectorAll('.help-backdrop:not([aria-hidden="true"], [aria-hidden="true"] *)')].at(-1);
      const open = [...document.querySelectorAll<HTMLDetailsElement>(MENUS)].filter(menu => !modal || modal.contains(menu));
      if (!open.length) return;
      // Esc chiude solo il menu, non anche l'editor o la finestra sotto
      event.stopPropagation();
      for (const menu of open) menu.open = false;
      const inside = open.find(menu => menu.contains(document.activeElement));
      inside?.querySelector<HTMLElement>(':scope > summary')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);
}
