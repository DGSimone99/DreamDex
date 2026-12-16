import { SYNC_LIMITS, type DocKind, type RejectReason, type SyncDoc, type SyncPull, type SyncPush, type SyncPushResult, type SyncTeam } from '../../shared/sync';
import { sanitizeChoice } from '../engine/formatChoice';
import { sanitizeLists, type UserLists } from '../engine/lists';
import {
  listsUpdatedAt, loadLists, loadMySets, loadSavedTeams, loadTeamTombstones, mySetsUpdatedAt, notifyLocalReplaced, onLocalChange, stampUndatedDocs, writeSyncedDoc,
  writeSyncedTeams, type MySets, type SavedTeam, type TeamTombstone,
} from '../storage';
import { mergeLists, mergeMySets, mergeTeams } from './merge';

/** off = nessun account; offline = niente rete (riparte da sola quando torna). */
type SyncStatus = 'off' | 'synced' | 'pending' | 'error' | 'offline';

export interface SyncHandle {
  readonly status: SyncStatus;
  /** Team o documenti che il server ha rifiutato all'ultimo invio (restano nel browser). */
  readonly rejected: { id: string; reason: RejectReason }[];
  /** Quando tutto era salvato online l'ultima volta (millisecondi, 0 = mai). */
  readonly syncedAt: number;
  subscribe(listener: () => void): () => void;
  /** Sincronizza subito (es. dopo l'accesso). */
  syncNow(): Promise<void>;
  /** Si risolve quando il giro in corso è finito. */
  idle(): Promise<void>;
  /** Ferma la sincronizzazione (uscita dall'account): i dati restano nel browser. */
  stop(): void;
}

interface SyncOptions {
  fetch?: typeof fetch;
  /** Entra un account diverso da quello a cui sono legati i dati del browser: true = copiarli nel nuovo. */
  onOtherAccount?: () => Promise<boolean>;
  /** Sono arrivati dati da un altro dispositivo: l'interfaccia li rilegge. */
  onRemoteChange?: () => void;
}

const DEBOUNCE = 1500;
const RETRY = 30_000;
const SEQ_KEY = 'dreamdex.sync.seq';
const BASE_KEY = 'dreamdex.sync.base';
const KNOWN_KEY = 'dreamdex.sync.known';
const OWNER_KEY = 'dreamdex.sync.owner';
const AT_KEY = 'dreamdex.sync.at';
/** Le chiavi dei dati sincronizzati (si mettono da parte se entra un altro account e non si copiano). */
const DATA_KEYS = ['dreamdex.savedTeams', 'dreamdex.savedTeams.deleted', 'dreamdex.lists', 'dreamdex.lists.updatedAt',
  'dreamdex.mySets', 'dreamdex.mySets.updatedAt'];
const SYNC_KEYS = [SEQ_KEY, BASE_KEY, KNOWN_KEY, AT_KEY];

type Base = Partial<Record<DocKind, SyncDoc>>;

const read = <T,>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
};
const write = (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value));

// Team salvato ↔ team della sincronizzazione (preferiti, personalizzati e formato viaggiano in `extra`)
const toSync = (t: SavedTeam): SyncTeam => ({
  id: t.id!, name: t.name, text: t.text, extra: JSON.stringify({ favorites: t.favorites, custom: t.custom, choice: t.choice }),
  updatedAt: t.updatedAt!, deletedAt: null,
});
const tombstoneToSync = (t: TeamTombstone): SyncTeam => ({ id: t.id, name: '', text: '', extra: '{}', updatedAt: t.deletedAt, deletedAt: t.deletedAt });
function fromSync(t: SyncTeam): SavedTeam {
  let extra: Record<string, unknown> = {};
  try { extra = { ...JSON.parse(t.extra) }; } catch { /* extra rotto: senza preferiti e formato */ }
  const numbers = (x: unknown) => (Array.isArray(x) ? x.filter((n): n is number => typeof n === 'number') : undefined);
  return {
    name: t.name, text: t.text, id: t.id, updatedAt: t.updatedAt,
    ...(numbers(extra.favorites) ? { favorites: numbers(extra.favorites) } : {}),
    ...(numbers(extra.custom) ? { custom: numbers(extra.custom) } : {}),
    ...(extra.choice ? { choice: sanitizeChoice(extra.choice) } : {}),
  };
}

// I due documenti: come si leggono, si confrontano e si uniscono
const DOCS = {
  lists: {
    load: (): unknown => loadLists(),
    at: () => listsUpdatedAt(),
    parse: (data: string): unknown => sanitizeLists(JSON.parse(data)),
    merge: (base: unknown, local: unknown, remote: unknown, newer: 'local' | 'remote') =>
      mergeLists(base as UserLists | null, local as UserLists, remote as UserLists, newer),
  },
  mySets: {
    load: (): unknown => loadMySets(),
    at: () => mySetsUpdatedAt(),
    parse: (data: string): unknown => loadMySets({ getItem: () => data } as unknown as Storage),
    merge: (base: unknown, local: unknown, remote: unknown, newer: 'local' | 'remote') =>
      mergeMySets(base as MySets | null, local as MySets, remote as MySets, newer),
  },
} as const;

/**
 * Sincronizza team salvati, liste e set con l'account. Il browser resta il padrone dei dati: salva in locale come
 * sempre, e qui le modifiche partono poco dopo (1,5 s); all'avvio e quando la pagina torna visibile arrivano quelle
 * degli altri dispositivi. Cosa manca online si capisce confrontando con l'ultima versione confermata dal server
 * (`known` per i team, `base` per i documenti): niente coda da perdere, sopravvive al ricaricamento.
 */
export function startSync(options: SyncOptions = {}): SyncHandle {
  const doFetch = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const listeners = new Set<() => void>();
  let status: SyncStatus = 'pending';
  let rejected: { id: string; reason: RejectReason }[] = [];
  let stopped = false;
  let userReady: Promise<boolean> | null = null;
  let running: Promise<void> = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Dati del browser cambiati per il cambio di account: l'interfaccia li rilegge
  let restored = false;
  // Voci rifiutate dal server (chiave id:updatedAt): non si rimandano finché non cambiano, così le altre partono.
  // Si svuota a ogni giro nuovo (non a quelli che continuano l'invio a pezzi): es. dopo una cancellazione, tooMany riprova
  const refused = new Map<string, { id: string; reason: RejectReason }>();
  let continuing = false;

  const setStatus = (next: SyncStatus) => {
    if (next === status) return;
    status = next;
    listeners.forEach(listener => listener());
  };

  class Unauthorized extends Error {}
  const call = async <T,>(path: string, init?: RequestInit): Promise<T> => {
    const response = await doFetch(path, { credentials: 'include', ...init, headers: { 'content-type': 'application/json', ...init?.headers } });
    if (response.status === 401) throw new Unauthorized();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()) as T;
  };

  /** Chi è entrato, e a chi sono legati i dati del browser. false = nessun account. */
  async function prepareUser(): Promise<boolean> {
    const session = await call<{ user: { id: string } } | null>('/api/auth/get-session');
    const userId = session?.user.id;
    if (!userId) return false;
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner !== userId) {
      const copy = owner === null || (await (options.onOtherAccount?.() ?? Promise.resolve(false)));
      // Durante la domanda: uscito dall'account (niente da fare), o un'altra scheda ha già risposto (il padrone è cambiato)
      if (stopped) return false;
      const now = localStorage.getItem(OWNER_KEY);
      if (now === userId) return true;
      if (!copy && now !== null) {
        // I dati dell'altro account restano da parte, non si cancellano; se questo account ne aveva messi da parte
        // in questo browser, tornano al loro posto
        const aside = Object.fromEntries(DATA_KEYS.map(key => [key, localStorage.getItem(key)]));
        localStorage.setItem(`dreamdex.sync.aside.${now}`, JSON.stringify(aside));
        DATA_KEYS.forEach(key => localStorage.removeItem(key));
        const mine = read<Record<string, string | null> | null>(`dreamdex.sync.aside.${userId}`, null);
        if (mine) {
          for (const key of DATA_KEYS) if (typeof mine[key] === 'string') localStorage.setItem(key, mine[key]);
          localStorage.removeItem(`dreamdex.sync.aside.${userId}`);
        }
        restored = true;
      }
      // Nuovo legame: si riparte da capo e si unisce (base vuota = unione, niente si perde)
      SYNC_KEYS.forEach(key => localStorage.removeItem(key));
      localStorage.setItem(OWNER_KEY, userId);
    }
    return true;
  }

  /** Team arrivati dal server (pull o risposta all'invio) uniti a quelli del browser. */
  function applyTeams(remote: SyncTeam[]): boolean {
    if (!remote.length) return false;
    const known = read<Record<string, number>>(KNOWN_KEY, {});
    const saved = loadSavedTeams();
    const tombstones = loadTeamTombstones();
    const merged = mergeTeams([...saved.map(toSync), ...tombstones.map(tombstoneToSync)], remote);
    for (const team of remote) if (merged.find(t => t.id === team.id) === team) known[team.id] = team.updatedAt;
    const live = new Map(merged.filter(t => t.deletedAt === null).map(t => [t.id, t]));
    const order = [...saved.map(t => t.id!).filter(id => live.has(id)), ...[...live.keys()].filter(id => !saved.some(t => t.id === id))];
    const nextTeams = order.map(id => {
      const team = live.get(id)!;
      return saved.find(t => t.id === id && t.updatedAt === team.updatedAt) ?? fromSync(team);
    });
    const nextTombstones = merged.filter(t => t.deletedAt !== null && known[t.id] !== t.updatedAt).map(t => ({ id: t.id, deletedAt: t.deletedAt! }));
    write(KNOWN_KEY, known);
    const changed = JSON.stringify(nextTeams) !== JSON.stringify(saved);
    writeSyncedTeams(nextTeams, nextTombstones);
    return changed;
  }

  /**
   * Un documento arrivato dal server unito a quello del browser (tre vie, rispetto alla base). `sent` = i documenti
   * appena inviati: se torna il nostro (o la base stessa) online non c'è niente di nuovo e il browser resta com'è
   * (unirlo con la base vecchia farebbe tornare le voci tolte nel frattempo).
   */
  function applyDoc(doc: SyncDoc, sent: SyncDoc[] = []): boolean {
    const spec = DOCS[doc.kind];
    const base = read<Base>(BASE_KEY, {});
    const old = base[doc.kind];
    const localAt = spec.at();
    const remoteValue = spec.parse(doc.data);
    base[doc.kind] = doc;
    write(BASE_KEY, base);
    const same = (d: SyncDoc | undefined) => !!d && d.kind === doc.kind && d.updatedAt === doc.updatedAt && d.data === doc.data;
    if (localAt === doc.updatedAt || same(old) || sent.some(same)) return false;
    const localChanged = localAt > (old?.updatedAt ?? 0);
    if (!localChanged) {
      writeSyncedDoc(doc.kind, remoteValue, doc.updatedAt);
      return true;
    }
    const merged = spec.merge(old ? spec.parse(old.data) : null, spec.load(), remoteValue, localAt > doc.updatedAt ? 'local' : 'remote');
    // Il risultato unito va rimandato: data dopo quella del server
    writeSyncedDoc(doc.kind, merged, Math.max(Date.now(), doc.updatedAt + 1));
    return true;
  }

  const refusedKey = (id: string, updatedAt: number) => `${id}:${updatedAt}`;

  /** Cosa manca online: team cambiati, cancellazioni, documenti cambiati dopo la base (senza quelli già rifiutati). */
  function pending(): { teams: SyncTeam[]; docs: SyncDoc[] } {
    const known = read<Record<string, number>>(KNOWN_KEY, {});
    const base = read<Base>(BASE_KEY, {});
    const teams = [
      ...loadSavedTeams().filter(t => known[t.id!] !== t.updatedAt).map(toSync),
      ...loadTeamTombstones().filter(t => known[t.id] !== t.deletedAt).map(tombstoneToSync),
    ].filter(t => !refused.has(refusedKey(t.id, t.updatedAt)));
    const docs = (Object.keys(DOCS) as DocKind[])
      .filter(kind => DOCS[kind].at() > (base[kind]?.updatedAt ?? 0) && !refused.has(refusedKey(kind, DOCS[kind].at())))
      .map(kind => ({ kind, data: JSON.stringify(DOCS[kind].load()), updatedAt: DOCS[kind].at() }));
    return { teams, docs };
  }

  async function round() {
    if (stopped) return;
    clearTimeout(timer);
    if (!continuing) refused.clear();
    continuing = false;
    try {
      // Fallita (es. niente rete): si richiede al prossimo giro
      userReady ??= prepareUser().catch((error: unknown) => { userReady = null; throw error; });
      if (!(await userReady)) { userReady = null; setStatus('off'); return; }
      if (restored) { restored = false; notifyLocalReplaced(); }
      // Liste e set salvati prima degli account (senza data): contano come cambiati, così vanno online e si uniscono
      stampUndatedDocs();
      const since = read<number>(SEQ_KEY, 0);
      const pulled = await call<SyncPull>(`/api/sync?since=${since}`);
      let remoteChanged = applyTeams(pulled.teams);
      for (const doc of pulled.docs) remoteChanged = applyDoc(doc) || remoteChanged;
      // Il contatore si prende dal pull, non dall'invio: le modifiche di altri dispositivi arrivate nel frattempo
      // si vedranno al prossimo giro (le nostre tornano indietro, innocue)
      write(SEQ_KEY, pulled.seq);
      // A pezzi: il server accetta pochi team per invio; il resto parte subito dopo
      const all = pending();
      const out: SyncPush = { teams: all.teams.slice(0, SYNC_LIMITS.pushTeams), docs: all.docs };
      if (out.teams.length || out.docs.length) {
        const result = await call<SyncPushResult>('/api/sync', { method: 'POST', body: JSON.stringify(out) });
        remoteChanged = applyTeams(result.teams) || remoteChanged;
        for (const doc of result.docs) remoteChanged = applyDoc(doc, out.docs) || remoteChanged;
        for (const r of result.rejected) {
          const item = out.teams.find(t => t.id === r.id) ?? out.docs.find(d => d.kind === r.id);
          if (item) refused.set(refusedKey(r.id, item.updatedAt), r);
        }
      }
      // Rifiutate e non ancora cambiate: restano nel browser, lo stato lo dice
      const known = read<Record<string, number>>(KNOWN_KEY, {});
      const stillThere = new Set([
        ...loadSavedTeams().filter(t => known[t.id!] !== t.updatedAt).map(t => refusedKey(t.id!, t.updatedAt!)),
        ...loadTeamTombstones().map(t => refusedKey(t.id, t.deletedAt)),
        ...(Object.keys(DOCS) as DocKind[]).map(kind => refusedKey(kind, DOCS[kind].at())),
      ]);
      rejected = [...refused].filter(([key]) => stillThere.has(key)).map(([, r]) => r);
      if (remoteChanged) options.onRemoteChange?.();
      if (stopped) return;
      const left = pending();
      if (left.teams.length || left.docs.length) { continuing = true; schedule(0); }
      else if (rejected.length) setStatus('error');
      else { write(AT_KEY, Date.now()); setStatus('synced'); }
      listeners.forEach(listener => listener());
    } catch (error) {
      if (stopped) return;
      if (error instanceof Unauthorized) { userReady = null; setStatus('off'); return; }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) { setStatus('offline'); return; }
      setStatus('error');
      timer = setTimeout(() => void syncNow(), RETRY);
    }
  }

  function syncNow(): Promise<void> {
    running = running.then(round);
    return running;
  }

  function schedule(delay = DEBOUNCE) {
    if (stopped) return;
    if (status !== 'off') setStatus('pending');
    clearTimeout(timer);
    timer = setTimeout(() => void syncNow(), delay);
  }

  const offLocal = onLocalChange(() => schedule());
  const onVisible = () => { if (document.visibilityState !== 'hidden') void syncNow(); };
  document.addEventListener('visibilitychange', onVisible);
  // Torna la rete: si riprova subito
  const onOnline = () => void syncNow();
  window.addEventListener('online', onOnline);
  void syncNow();

  return {
    get status() { return status; },
    get rejected() { return rejected; },
    get syncedAt() { return read<number>(AT_KEY, 0); },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    syncNow,
    idle: () => running,
    stop() {
      stopped = true;
      clearTimeout(timer);
      offLocal();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      setStatus('off');
    },
  };
}
