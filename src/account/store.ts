import { useSyncExternalStore } from 'react';
import { startSync, type SyncHandle } from '../sync/client';
import { resetOwnImage } from '../trainer/ownImage';
import { forgetDrafts } from '../community/drafts';
import { api, whenSignedOut, type AccountUser } from './api';

/**
 * Lo stato dell'account per tutto il sito: chi è entrato e come va il salvataggio online. Uno solo (come mySets):
 * la barra, le Impostazioni e le finestre lo leggono con useAccount.
 */

/** Come mostrare il salvataggio: ok, in corso, errore (riprova da solo), in parte (limite), senza rete. */
export type SaveState = 'ok' | 'busy' | 'err' | 'partial' | 'off';

interface AccountState {
  /** loading = si sta chiedendo al server; out = nessuno; in = entrato. */
  phase: 'loading' | 'out' | 'in';
  user: AccountUser | null;
  save: SaveState;
  /** Quanti team il server ha rifiutato perché oltre il massimo. */
  overLimit: number;
  /** Ultima volta che tutto era salvato online (0 = mai). */
  syncedAt: number;
  /** Il browser ha dati di un altro account: si aspetta la scelta (vedi answerOther). */
  askOther: boolean;
}

/** Un segno nel browser che qui qualcuno è entrato: senza, all'avvio non si chiede niente al server. */
const HINT_KEY = 'dreamdex.account.hint';

let state: AccountState = { phase: 'out', user: null, save: 'ok', overLimit: 0, syncedAt: 0, askOther: false };
const listeners = new Set<() => void>();
let sync: SyncHandle | null = null;
let unsubscribe: (() => void) | null = null;
let otherAnswer: ((copy: boolean) => void) | null = null;

function set(next: Partial<AccountState>) {
  state = { ...state, ...next };
  listeners.forEach(listener => listener());
}

const hint = (on: boolean) => {
  try {
    if (on) localStorage.setItem(HINT_KEY, '1');
    else { localStorage.removeItem(HINT_KEY); localStorage.removeItem(WHO_KEY); }
  } catch { /* niente archivio */ }
};
/** Chi è entrato qui (solo id e nome, niente email): se all'avvio il server non risponde si sa di chi è la pagina. */
const WHO_KEY = 'dreamdex.account.who';
function remember({ id, name, username, displayUsername }: AccountUser) {
  try { localStorage.setItem(WHO_KEY, JSON.stringify({ id, name, username, displayUsername })); } catch { /* niente archivio */ }
}
function remembered(): AccountUser | null {
  try {
    const who = JSON.parse(localStorage.getItem(WHO_KEY) ?? 'null') as AccountUser | null;
    return who?.id && who.name ? { ...who, email: '', emailVerified: false } : null;
  } catch { return null; }
}
/** L'utente a schermo è quello ricordato: il server non ha ancora risposto. */
let guessed = false;
let guessedAt = 0;
const enter = (user: AccountUser) => { hint(true); remember(user); guessed = false; set({ phase: 'in', user }); startSaving(); };
const hinted = () => {
  try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; }
};

/** Lo stato della sincronizzazione in parole per l'interfaccia. */
function readSync() {
  if (!sync) return;
  const overLimit = sync.rejected.filter(r => r.reason === 'tooMany').length;
  const save: SaveState = sync.status === 'synced' ? 'ok'
    : sync.status === 'pending' ? 'busy'
      : sync.status === 'offline' ? 'off'
        : overLimit ? 'partial' : 'err';
  set({ save, overLimit, syncedAt: sync.syncedAt });
  // La sessione è finita (scaduta, uscito da un altro dispositivo): si torna fuori
  if (sync.status === 'off' && state.phase === 'in') void refresh();
  // Il server è tornato: si chiede chi è entrato davvero
  if (guessed && sync.status !== 'off' && save !== 'busy' && sync.syncedAt > guessedAt) { guessed = false; void refresh(); }
}

function startSaving() {
  if (sync) { void sync.syncNow(); return; }
  sync = startSync({
    onOtherAccount: () => new Promise<boolean>(resolve => {
      otherAnswer = resolve;
      set({ askOther: true });
    }),
  });
  unsubscribe = sync.subscribe(readSync);
  readSync();
}

function stopSaving() {
  // Prima si smette di ascoltare: fermarsi porta lo stato a "off", che non deve far richiedere la sessione
  unsubscribe?.();
  unsubscribe = null;
  sync?.stop();
  sync = null;
  // Domanda "altro account" ancora aperta: si chiude (la sincronizzazione ferma non sposta niente)
  otherAnswer?.(false);
  otherAnswer = null;
  if (state.askOther) set({ askOther: false });
}

/** Chiede al server chi è entrato e accende (o spegne) il salvataggio online. */
async function refresh(): Promise<void> {
  if (state.phase !== 'in') set({ phase: 'loading' });
  try {
    const session = await api.session();
    if (session?.user) {
      enter(session.user);
      return;
    }
    hint(false);
  } catch {
    // Server spento: chi era entrato resta sé stesso, e il salvataggio riprova da solo; se no si resta fuori
    const user = state.phase === 'in' ? state.user : hinted() ? remembered() : null;
    if (user) { guessed = true; guessedAt = Date.now(); set({ phase: 'in', user }); startSaving(); return; }
  }
  stopSaving();
  set({ phase: 'out', user: null });
}

/** All'avvio: si chiede al server solo se qui qualcuno era entrato, o se si torna da un link o da Google/Discord. */
export function initAccount(fromLink: boolean): void {
  if (fromLink || hinted()) void refresh();
}

/** Chiede di nuovo chi è entrato (l'email può essere stata confermata in un'altra scheda, o la sessione finita). */
export const recheckAccount = (): void => { if (state.phase === 'in') void refresh(); };
whenSignedOut(recheckAccount);
/** Rimanda l'email per confermare l'indirizzo. */
export const resendEmail = async (): Promise<void> => { if (state.user) await api.sendVerification(state.user.email); };

/** Appena entrato (o iscritto): si salva subito. */
export function signedIn(user: AccountUser): void {
  enter(user);
}

/** Prima di andare da Google o Discord: al ritorno si chiede chi è entrato. */
export const leavingForProvider = () => hint(true);

/** Esci da questo dispositivo: i dati restano nel browser. */
export async function signOut(): Promise<void> {
  try { await api.signOut(); } catch { /* fuori comunque */ }
  hint(false);
  forgetDrafts();
  resetOwnImage();
  stopSaving();
  set({ phase: 'out', user: null, save: 'ok', overLimit: 0 });
}

/** Account eliminato: come uscire (i dati restano nel browser; se poi entra un altro account, si chiede). */
/** Chi vuole sapere che l'account è stato eliminato (l'app torna alla scheda Pokémon). */
const deletedListeners = new Set<() => void>();
export function onAccountDeleted(listener: () => void): () => void {
  deletedListeners.add(listener);
  return () => { deletedListeners.delete(listener); };
}

export function accountDeleted(): void {
  hint(false);
  forgetDrafts();
  resetOwnImage();
  deletedListeners.forEach(listener => listener());
  stopSaving();
  set({ phase: 'out', user: null, save: 'ok', overLimit: 0 });
}

/** Nome utente cambiato: lo si mostra subito. */
export function renamed(username: string): void {
  if (!state.user) return;
  const user = { ...state.user, username: username.toLowerCase(), displayUsername: username };
  remember(user);
  set({ user });
}

/** Salva ora (Impostazioni). */
export const saveNow = () => sync?.syncNow();

/** La risposta alla domanda "dati di un altro account": true = aggiungerli a questo. */
export function answerOther(copy: boolean): void {
  otherAnswer?.(copy);
  otherAnswer = null;
  set({ askOther: false });
}

export function useAccount(): AccountState {
  return useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => state,
    () => state,
  );
}

/** Solo per i test: si riparte da zero. */
export function resetAccount(): void {
  resetOwnImage();
  stopSaving();
  otherAnswer = null;
  state = { phase: 'out', user: null, save: 'ok', overLimit: 0, syncedAt: 0, askOther: false };
}
