/**
 * Chiama `measure` subito e poi ogni volta che `el` cambia misura; senza ResizeObserver (jsdom, browser vecchi) solo
 * subito. Restituisce la funzione che smette di guardare (da restituire dall'effetto).
 */
export function watchSize(el: Element, measure: () => void): () => void {
  measure();
  if (typeof ResizeObserver === 'undefined') return () => {};
  const watch = new ResizeObserver(() => measure());
  watch.observe(el);
  return () => watch.disconnect();
}
