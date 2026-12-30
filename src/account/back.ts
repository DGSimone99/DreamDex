import { teamFromPath } from '../community/route';
import { trainerFromPath } from '../trainer/route';
import type { TabId } from '../ui/Tabs';

/** Cosa si voleva fare quando è servito l'accesso: una volta entrati riparte da lì. */
export type Wanted = { kind: 'publish' } | { kind: 'like' | 'report' | 'edit'; code: string };

/** Dov'era chi esce dal sito per entrare (Google, Discord, il link nell'email). */
interface Back { path: string; tab: TabId; wanted: Wanted | null; at: number }

const KEY = 'dreamdex.account.back';
/** Il link dell'email può essere aperto molto dopo: passato un giorno si ricomincia dalla pagina normale. */
const MAX_AGE = 24 * 60 * 60 * 1000;

/** Prima di andare via (nella memoria del browser: il link dell'email si apre in un'altra scheda). */
export function rememberBack(back: Omit<Back, 'at'>): void {
  try { localStorage.setItem(KEY, JSON.stringify({ ...back, at: Date.now() })); } catch { /* niente archivio: si torna alla pagina iniziale */ }
}

export function forgetBack(): void {
  try { localStorage.removeItem(KEY); } catch { /* niente archivio */ }
}

/** Al ritorno: dov'era, una volta sola. L'indirizzo vale solo se è di un Trainer o di un team pubblicato. */
export function takeBack(): Back | null {
  try {
    const back = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Back | null;
    forgetBack();
    if (!back || typeof back.path !== 'string' || Date.now() - back.at > MAX_AGE) return null;
    return { ...back, path: trainerFromPath(back.path) || teamFromPath(back.path) ? back.path : '/' };
  } catch {
    return null;
  }
}
