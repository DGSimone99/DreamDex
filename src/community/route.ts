import { useSyncExternalStore } from 'react';
import { notifyRoute, onRoute } from '../trainer/route';

/** Il codice di un team pubblicato (come lo crea il server). */
const VALID_CODE = /^[a-z0-9]{8}$/;

/** Il team dell'indirizzo `/team/<codice>`; '' se il codice non è valido, null se l'indirizzo non è di un team. */
export function teamFromPath(pathname: string): string | null {
  const match = /^\/team\/([^/]*)\/?$/.exec(pathname);
  return match ? (VALID_CODE.test(match[1]) ? match[1] : '') : null;
}

export const teamLink = (code: string): string => `${location.origin}/team/${code}`;

/** Apre un team pubblicato nella Community (l'indirizzo cambia, Indietro torna dov'eri). */
export function openTeamLink(code: string): void {
  history.pushState(null, '', `/team/${code}`);
  notifyRoute();
}

/** Come openTeamLink, da una finestra che si chiude: su telefono e tablet il team prende il posto del suo passo nella cronologia. */
export function openTeamFromWindow(code: string): void {
  if (!(history.state as { dreamdexSheet?: number } | null)?.dreamdexSheet) { openTeamLink(code); return; }
  history.replaceState(null, '', `/team/${code}`);
  notifyRoute();
}

/** Toglie il team dall'indirizzo senza cambiare pagina (si apre un altro team, o un'altra sezione). */
export function closeTeamLink(): void {
  if (teamFromPath(location.pathname) === null) return;
  history.pushState(null, '', '/' + location.search + location.hash);
  notifyRoute();
}

/** Il team aperto ora dall'indirizzo (segue anche Indietro e Avanti). */
export const useTeamRoute = (): string | null => useSyncExternalStore(onRoute, () => teamFromPath(location.pathname), () => null);
