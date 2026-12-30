import { useSyncExternalStore } from 'react';

/** Nomi utente validi (come sul server): da 3 a 20 caratteri, lettere, numeri e _. */
const VALID_NAME = /^[A-Za-z0-9_]{3,20}$/;

/** Il Trainer dell'indirizzo `/trainer/<nome>` (null se l'indirizzo non è una scheda Trainer o il nome non è valido). */
export function trainerFromPath(pathname: string): string | null {
  const match = /^\/trainer\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  let name: string;
  try { name = decodeURIComponent(match[1]); } catch { return null; }
  return VALID_NAME.test(name) ? name : null;
}

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
/** L'indirizzo è cambiato, o si vuole saperlo: vale anche per i team della Community (community/route.ts). */
export const notifyRoute = notify;
export function onRoute(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
if (typeof window !== 'undefined') window.addEventListener('popstate', notify);

/** Apre la scheda di un Trainer (l'indirizzo cambia, Indietro torna dov'eri). */
export function openTrainer(name: string): void {
  if (trainerFromPath(location.pathname)?.toLowerCase() === name.toLowerCase()) return; // ci sei già
  history.pushState(null, '', `/trainer/${encodeURIComponent(name)}`);
  notify();
}

/** Nome utente cambiato: se è aperta la propria scheda col nome vecchio, la si riapre col nome nuovo (al posto della vecchia, che non esiste più). */
export function renameOpenTrainer(oldName: string, newName: string): void {
  if (trainerFromPath(location.pathname)?.toLowerCase() !== oldName.toLowerCase()) return;
  history.replaceState(null, '', `/trainer/${encodeURIComponent(newName)}`);
  notify();
}

/** Chiude la scheda: si torna al team builder (stesso indirizzo di base). */
export function closeTrainer(): void {
  history.pushState(null, '', '/' + location.search + location.hash);
  notify();
}

/** Il Trainer aperto ora (segue l'indirizzo, anche con Indietro e Avanti); `/trainer/` con un nome non valido = ''. */
export function useTrainerRoute(): string | null {
  return useSyncExternalStore(
    onRoute,
    () => (location.pathname.startsWith('/trainer/') ? trainerFromPath(location.pathname) ?? '' : null),
    () => null,
  );
}
