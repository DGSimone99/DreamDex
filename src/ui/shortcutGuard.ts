/** Dove si scrive: lì le lettere e i numeri sono testo, non scorciatoie. */
const TYPING = 'input, textarea, select, [role="combobox"], [role="textbox"], [contenteditable]';
/** Finestre, menu e tendine: con uno aperto le scorciatoie della pagina tacciono (i `<details>` del sito sono tutti menu). */
const OVERLAY = '[aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], details[open], dialog[open]';

/**
 * Le scorciatoie da tastiera del sito (F il formato, 1-6 i membri, / la ricerca) valgono solo fuori dai campi di testo e
 * senza finestre o menu aperti. La copia ferma di una finestra che si sta chiudendo (nascosta ai lettori di schermo) non
 * conta. I tasti con Ctrl/Alt/Cmd li controlla chi chiama (alcune scorciatoie guardano anche Maiusc).
 */
export function shortcutBlocked(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.isComposing) return true;
  const target = e.target instanceof HTMLElement ? e.target : null;
  if (target && (target.isContentEditable || target.closest(TYPING))) return true;
  return [...document.querySelectorAll(OVERLAY)].some(el => !el.closest('[aria-hidden="true"]'));
}
