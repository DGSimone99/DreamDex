import { useEffect, useRef } from 'react';
import { mediaMatches } from './useMediaQuery';

/** Telefono e tablet: la scheda del candidato si apre toccando la carta (a tutto schermo sul telefono, da destra sul tablet). */
export const DETAIL_SHEET = '(max-width: 1099px)';
/** Telefono e tablet: l'editor del membro copre tutto lo schermo. */
export const SMALL = '(max-width: 1099px)';


/** Ogni passo aggiunto ha il suo numero: così si sa se nella cronologia si è proprio lì (sopra può esserci stata un'altra pagina). */
let lastStep = typeof history === 'undefined' ? 0 : (history.state as { dreamdexSheet?: number } | null)?.dreamdexSheet ?? 0;
const isOn = (step: number) => step > 0 && (history.state as { dreamdexSheet?: number } | null)?.dreamdexSheet === step;

/** I passi aggiunti e non ancora tolti, dal più vecchio; `dead`: chi l'ha aggiunto si è già chiuso. */
const steps: { step: number; dead: boolean }[] = [];
const forget = (step: number) => { const at = steps.findIndex(s => s.step === step); if (at >= 0) steps.splice(at, 1); };

/** Un passo nuovo; se al suo posto c'è quello di una finestra chiusa in questo momento (una porta all'altra) si riusa. */
function addStep(): number {
  const top = steps.at(-1);
  if (top?.dead && isOn(top.step)) { top.dead = false; return top.step; }
  history.pushState({ ...(history.state ?? {}), dreamdexSheet: ++lastStep }, '');
  steps.push({ step: lastStep, dead: false });
  return lastStep;
}

/** Toglie il passo di chi si è chiuso, appena finito l'aggiornamento della pagina: con lui quelli chiusi insieme (finestra e scheda sotto). */
function dropStep(step: number): void {
  const mine = steps.find(s => s.step === step);
  if (!mine) return;
  mine.dead = true;
  setTimeout(() => {
    const here = isOn(steps.at(-1)?.step ?? 0);
    let n = 0;
    while (steps.at(-1)?.dead) { steps.pop(); n++; }
    if (here && n) history.go(-n);
  }, 0);
}

/**
 * Una pagina a tutto schermo (scheda del candidato, editor del membro) si chiude anche col tasto o il gesto
 * "indietro" del telefono: aprendola si aggiunge un passo alla cronologia, tornare indietro la chiude.
 * Solo quando `query` vale (sul PC la pagina non copre niente e la cronologia resta com'è).
 * Restituisce la funzione per chiuderla da un pulsante: torna indietro di un passo, se è ancora sul suo.
 */
export function useBackClose(open: boolean, close: () => void, query: string): () => void {
  const pushed = useRef(0);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open || !mediaMatches(query)) return;
    pushed.current = addStep();
    const onPop = () => {
      // Tornati qui da una pagina aperta sopra: la scheda resta
      if (isOn(pushed.current)) return;
      forget(pushed.current);
      pushed.current = 0;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      // Chiusa in un altro modo (azione, Esc): il passo aggiunto si toglie, così "indietro" non trova una pagina vuota
      dropStep(pushed.current);
      pushed.current = 0;
    };
  }, [open, query]);
  return () => {
    if (isOn(pushed.current)) history.back();
    else close();
  };
}
