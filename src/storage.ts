import { DEFAULT_MEMORY, sanitizeChoice, sanitizeMemory, type FormatChoice, type FormatMemory } from './engine/formatChoice';
import type { TeamSet } from './engine/sets';
import { isLang, type Lang } from './i18n';
import { EMPTY_LISTS, sanitizeLists, type UserLists } from './engine/lists';
import { createListeners } from './listeners';
import { PALETTES, type PaletteSetting } from './ui/theme';

export interface SavedTeam {
  name: string;
  text: string;
  /** Posizioni dei membri preferiti (il formato Showdown non li prevede). */
  favorites?: number[];
  /** Posizioni dei membri con Custom Skillset. */
  custom?: number[];
  /** Formato in cui il team è stato salvato. */
  choice?: FormatChoice;
  /** Identità del team, uguale su tutti i dispositivi (sincronizzazione). Assente solo in un team appena creato. */
  id?: string;
  /** Ultima modifica (millisecondi). Assente solo in un team appena creato. */
  updatedAt?: number;
}

/** Team cancellato: resta il segno finché la sincronizzazione non lo porta agli altri dispositivi. */
export interface TeamTombstone { id: string; deletedAt: number }

const KEY = 'dreamdex.savedTeams';
const TOMBSTONES_KEY = 'dreamdex.savedTeams.deleted';

const newId = () => crypto.randomUUID();

/** Chi vuole sapere quando i dati da sincronizzare cambiano qui (team, liste, set). */
const { subscribe, notify: localChanged } = createListeners();
export const onLocalChange = subscribe;
/** I dati del browser sono cambiati da fuori (un altro dispositivo, un'altra scheda, un altro account): l'interfaccia li rilegge. */
export const { subscribe: onSyncedChange, notify: notifyLocalReplaced } = createListeners();
/** Il contenuto di un team, per capire se è cambiato. */
const content = (t: SavedTeam) => JSON.stringify([t.name, t.text, t.favorites ?? [], t.custom ?? [], t.choice ?? null]);

/** localStorage del browser, se accessibile. */
export function defaultStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/** Una voce dell'archivio, o null se manca o l'archivio non è disponibile. */
function readText(storage: Storage | undefined, key: string): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}
/** Una voce JSON letta con `parse` (null se manca); dati rotti: `fallback`. */
function readJson<T>(storage: Storage | undefined, key: string, parse: (value: unknown) => T, fallback: T): T {
  try { return parse(JSON.parse(readText(storage, key) ?? 'null')); } catch { return fallback; }
}
/** Scrive una voce (null = la toglie). false = archivio non disponibile o pieno: la scelta vale solo per questa sessione. */
function writeText(storage: Storage | undefined, key: string, value: string | null): boolean {
  try {
    if (!storage) return false;
    if (value === null) storage.removeItem(key); else storage.setItem(key, value);
    return true;
  } catch { return false; }
}
const writeJson = (storage: Storage | undefined, key: string, value: unknown) => writeText(storage, key, JSON.stringify(value));

const isSavedTeam = (value: unknown): value is SavedTeam =>
  typeof value === 'object' && value !== null
  && typeof (value as SavedTeam).name === 'string' && typeof (value as SavedTeam).text === 'string'
  && ((value as SavedTeam).favorites === undefined || Array.isArray((value as SavedTeam).favorites));

const readTeams = (storage: Storage | undefined): SavedTeam[] => readJson(storage, KEY, parsed => (Array.isArray(parsed)
  ? parsed.filter(isSavedTeam).map(t => (t.choice === undefined ? t : { ...t, choice: sanitizeChoice(t.choice) }))
  : []), []);

/** I team salvati, ognuno con id e updatedAt (i team salvati prima li ricevono qui, una volta sola). */
export function loadSavedTeams(storage: Storage | undefined = defaultStorage()): SavedTeam[] {
  const teams = readTeams(storage);
  if (teams.every(t => t.id && t.updatedAt)) return teams;
  const now = Date.now();
  const fixed = teams.map(t => ({ ...t, id: t.id || newId(), updatedAt: t.updatedAt || now }));
  writeJson(storage, KEY, fixed); // se non riesce resta in memoria: si riprova al prossimo caricamento
  return fixed;
}

/** Le cancellazioni non ancora portate agli altri dispositivi. */
export const loadTeamTombstones = (storage: Storage | undefined = defaultStorage()): TeamTombstone[] =>
  readJson(storage, TOMBSTONES_KEY, parsed => (Array.isArray(parsed)
    ? parsed.filter((x): x is TeamTombstone => !!x && typeof x.id === 'string' && typeof x.deletedAt === 'number')
    : []), []);

/**
 * Salva i team. Confrontando con quelli di prima: un team nuovo riceve id e updatedAt (se sostituisce un team tolto
 * con lo stesso nome, ne tiene l'id), uno cambiato un updatedAt nuovo, uno tolto lascia la lapide, uno rimesso la toglie.
 * `known` = i team da cui è partita la modifica (quelli mostrati): uno salvato che non c'era (aggiunto da un'altra scheda)
 * resta, non diventa una cancellazione. Senza `known`: tutti quelli salvati.
 */
export function saveTeams(teams: SavedTeam[], storage: Storage | undefined = defaultStorage(), known?: SavedTeam[]): boolean {
  try {
    if (!storage) return false;
    const now = Date.now();
    const before = new Map(readTeams(storage).filter(t => t.id).map(t => [t.id!, t]));
    const keptIds = new Set(teams.map(t => t.id).filter(Boolean));
    const knownIds = known && new Set(known.map(t => t.id));
    const names = new Set(teams.map(t => t.name));
    // Sconosciuti a chi salva: restano, salvo che un suo team ora abbia lo stesso nome (allora lo sostituisce)
    const unknown = [...before.values()].filter(t => knownIds && !knownIds.has(t.id) && !keptIds.has(t.id) && !names.has(t.name));
    const removed = [...before.values()].filter(t => !keptIds.has(t.id) && !unknown.includes(t));
    const next = [...teams.map(t => {
      const old = t.id ? before.get(t.id) : removed.find(r => r.name === t.name);
      const id = t.id ?? old?.id ?? newId();
      if (old && !t.id) removed.splice(removed.indexOf(old), 1);
      const updatedAt = old && content(old) === content(t) && old.updatedAt ? old.updatedAt : Math.max(now, (old?.updatedAt ?? 0) + 1);
      return { ...t, id, updatedAt };
    }), ...unknown];
    const nextIds = new Set(next.map(t => t.id));
    const tombstones = [
      ...loadTeamTombstones(storage).filter(x => !nextIds.has(x.id) && !removed.some(r => r.id === x.id)),
      ...removed.map(r => ({ id: r.id!, deletedAt: Math.max(now, (r.updatedAt ?? 0) + 1) })),
    ];
    storage.setItem(KEY, JSON.stringify(next));
    storage.setItem(TOMBSTONES_KEY, JSON.stringify(tombstones));
    localChanged();
    return true;
  } catch {
    return false;
  }
}

/** Un nome non ancora usato fra i team salvati: "Pioggia", se c'è già "Pioggia 2"… */
export function freeName(base: string, teams: SavedTeam[]): string {
  let name = base;
  for (let n = 2; teams.some(team => team.name === name); n++) name = `${base} ${n}`;
  return name;
}

/**
 * Aggiunge un team ai salvati, con un nome libero, e avvisa l'interfaccia: il nome dato e come toglierlo (Annulla).
 * null = non salvato (archivio non disponibile o pieno).
 */
export function addTeamCopy(team: SavedTeam, storage: Storage | undefined = defaultStorage()): { name: string; undo: () => void } | null {
  const list = loadSavedTeams(storage);
  const name = freeName(team.name, list);
  if (!saveTeams([...list, { ...team, name }], storage, list)) return null;
  notifyLocalReplaced();
  return {
    name,
    undo: () => {
      const now = loadSavedTeams(storage);
      if (saveTeams(now.filter(saved => saved.name !== name || saved.text !== team.text), storage, now)) notifyLocalReplaced();
    },
  };
}

/** Quando un documento (liste, set) è cambiato l'ultima volta: 0 = mai. */
function readUpdatedAt(storage: Storage | undefined, key: string): number {
  const value = Number(readText(storage, key + '.updatedAt'));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** Salva un documento e, se è cambiato, la sua data di modifica (un documento mai salvato vale come vuoto). */
function saveDoc(storage: Storage, key: string, value: unknown, empty: unknown) {
  const json = JSON.stringify(value);
  if ((storage.getItem(key) ?? JSON.stringify(empty)) === json) return;
  storage.setItem(key, json);
  storage.setItem(key + '.updatedAt', String(Math.max(Date.now(), readUpdatedAt(storage, key) + 1)));
  localChanged();
}

/** Liste e set salvati prima degli account non hanno data: ricevono quella di adesso (per la sincronizzazione contano come cambiati). */
export function stampUndatedDocs(storage: Storage | undefined = defaultStorage()) {
  try {
    for (const key of [LISTS_KEY, MY_SETS_KEY]) {
      if (storage?.getItem(key) !== null && storage?.getItem(key + '.updatedAt') === null) storage?.setItem(key + '.updatedAt', String(Date.now()));
    }
  } catch { /* niente archivio */ }
}

/** Team arrivati dalla sincronizzazione: si scrivono così come sono (id e date compresi), senza farli ripartire. */
export function writeSyncedTeams(teams: SavedTeam[], tombstones: TeamTombstone[], storage: Storage | undefined = defaultStorage()) {
  const changed = storage?.getItem(KEY) !== JSON.stringify(teams);
  storage?.setItem(KEY, JSON.stringify(teams));
  storage?.setItem(TOMBSTONES_KEY, JSON.stringify(tombstones));
  if (changed) notifyLocalReplaced();
}

/** Documento arrivato dalla sincronizzazione: valore e data così come sono, senza farlo ripartire. */
export function writeSyncedDoc(kind: 'lists' | 'mySets', value: unknown, updatedAt: number, storage: Storage | undefined = defaultStorage()) {
  const key = kind === 'lists' ? LISTS_KEY : MY_SETS_KEY;
  const changed = storage?.getItem(key) !== JSON.stringify(value);
  storage?.setItem(key, JSON.stringify(value));
  storage?.setItem(key + '.updatedAt', String(updatedAt));
  if (changed) notifyLocalReplaced();
}

const LISTS_KEY = 'dreamdex.lists';

/** Liste personali (preferiti e bannati); dati assenti o rotti: liste vuote. */
export const loadLists = (storage: Storage | undefined = defaultStorage()): UserLists => readJson(storage, LISTS_KEY, sanitizeLists, EMPTY_LISTS);

export function saveLists(lists: UserLists, storage: Storage | undefined = defaultStorage()): boolean {
  try {
    if (!storage) return false;
    saveDoc(storage, LISTS_KEY, lists, EMPTY_LISTS);
    return true;
  } catch {
    return false;
  }
}

export interface Session {
  team: TeamSet[];
  choice: FormatChoice;
}

const SESSION_KEY = 'dreamdex.session';
const FORMAT_MEMORY_KEY = 'dreamdex.formatMemory';

/** L'ultima scelta di ogni famiglia del formato; dati assenti o rotti: quelle di base. */
export const loadFormatMemory = (storage: Storage | undefined = defaultStorage()): FormatMemory => readJson(storage, FORMAT_MEMORY_KEY, sanitizeMemory, DEFAULT_MEMORY);
export const saveFormatMemory = (memory: FormatMemory, storage: Storage | undefined = defaultStorage()): boolean => writeJson(storage, FORMAT_MEMORY_KEY, memory);

export const isTeamSet = (value: unknown): value is TeamSet =>
  typeof value === 'object' && value !== null && typeof (value as TeamSet).species === 'string'
  && Array.isArray((value as TeamSet).moves);

/** Team e formato dell'ultima sessione, o null se assenti o non validi. */
export const loadSession = (storage: Storage | undefined = defaultStorage()): Session | null => readJson(storage, SESSION_KEY, value => {
  const { team, choice } = value as { team?: unknown; choice?: unknown };
  return Array.isArray(team) && team.every(isTeamSet) ? { team: team.slice(0, 6), choice: sanitizeChoice(choice) } : null;
}, null);
export const saveSession = (session: Session, storage: Storage | undefined = defaultStorage()): boolean => writeJson(storage, SESSION_KEY, session);

const LANG_KEY = 'dreamdex.lang';

/** Lingua salvata, o null se assente o non valida. */
export const loadLang = (storage: Storage | undefined = defaultStorage()): Lang | null => readJson(storage, LANG_KEY, value => (isLang(value) ? value : null), null);
export function saveLang(lang: Lang, storage: Storage | undefined = defaultStorage()): void { writeJson(storage, LANG_KEY, lang); }

const TAB_KEY = 'dreamdex.tab';
const TABS = ['pokemon', 'analysis', 'meta', 'lists', 'community'] as const;
type SavedTab = typeof TABS[number];

/** Ultima scheda aperta, o null. */
export const loadTab = (storage: Storage | undefined = defaultStorage()): SavedTab | null => TABS.find(tab => tab === readText(storage, TAB_KEY)) ?? null;
export function saveTab(tab: SavedTab, storage: Storage | undefined = defaultStorage()): void { writeText(storage, TAB_KEY, tab); }

const PALETTE_KEY = 'dreamdex.palette';
const PALETTE_SETTINGS: readonly PaletteSetting[] = ['auto', ...PALETTES];

/** Palette scelta nelle impostazioni (segue il gioco o fissa), o null. */
export const loadPalette = (storage: Storage | undefined = defaultStorage()): PaletteSetting | null =>
  readJson(storage, PALETTE_KEY, value => PALETTE_SETTINGS.find(setting => setting === value) ?? null, null);
export function savePalette(setting: PaletteSetting, storage: Storage | undefined = defaultStorage()): void { writeJson(storage, PALETTE_KEY, setting); }

const COLLAPSED_KEY = 'dreamdex.teamCollapsed';

/** Team compresso in una barra sottile (scelta dell'utente), o null se mai scelto. */
export const loadTeamCollapsed = (storage: Storage | undefined = defaultStorage()): boolean | null =>
  readJson(storage, COLLAPSED_KEY, value => (typeof value === 'boolean' ? value : null), null);
export function saveTeamCollapsed(collapsed: boolean, storage: Storage | undefined = defaultStorage()): void { writeJson(storage, COLLAPSED_KEY, collapsed); }

const BORROWED_KEY = 'dreamdex.borrowedTeam';
/** Il testo dell'ultimo team preso dalla Community o da un Trainer (null se nessuno): finché il team attivo è uguale non è lavoro proprio. */
export const loadBorrowedTeam = (storage: Storage | undefined = defaultStorage()): string | null => readText(storage, BORROWED_KEY);
export function saveBorrowedTeam(text: string | null, storage: Storage | undefined = defaultStorage()): void { writeText(storage, BORROWED_KEY, text); }

const TEAM_CARDS_KEY = 'dreamdex.teamCards';
/** Community: carte grandi (la Sala d'Onore) o piccole (i sei Pokémon coi nomi). */
export type TeamCards = 'big' | 'small';

/** Dove si scelgono le carte: la Community e la pagina di un Trainer ricordano ognuna la sua. */
export type CardsPlace = 'community' | 'trainer';
const cardsKey = (place: CardsPlace) => (place === 'community' ? TEAM_CARDS_KEY : `${TEAM_CARDS_KEY}.${place}`);

/** Le carte scelte; grandi se mai scelte. */
export const loadTeamCards = (place: CardsPlace = 'community', storage: Storage | undefined = defaultStorage()): TeamCards =>
  (readText(storage, cardsKey(place)) === 'small' ? 'small' : 'big');
export function saveTeamCards(cards: TeamCards, place: CardsPlace = 'community', storage: Storage | undefined = defaultStorage()): void { writeText(storage, cardsKey(place), cards); }

const MY_SETS_KEY = 'dreamdex.mySets';
/** Set salvati dall'utente, per specie (al massimo MY_SETS_MAX ciascuna se ne aggiungono; dopo un'unione fra dispositivi possono essere di più). */
export interface MySet { name: string; set: TeamSet }
export type MySets = Record<string, MySet[]>;
export const MY_SETS_MAX = 5;

export const loadMySets = (storage: Storage | undefined = defaultStorage()): MySets => readJson(storage, MY_SETS_KEY, parsed => {
  const out: MySets = {};
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return out;
  for (const [species, list] of Object.entries(parsed as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const valid = list.filter((x): x is MySet => !!x && typeof x === 'object' && typeof (x as MySet).name === 'string' && isTeamSet((x as MySet).set));
    if (valid.length) out[species] = valid;
  }
  return out;
}, {});

export function saveMySets(sets: MySets, storage: Storage | undefined = defaultStorage()): boolean {
  try {
    if (!storage) return false;
    saveDoc(storage, MY_SETS_KEY, sets, {});
    return true;
  } catch {
    return false;
  }
}

/** Ultima modifica delle liste (0 = mai). */
export const listsUpdatedAt = (storage: Storage | undefined = defaultStorage()) => readUpdatedAt(storage, LISTS_KEY);
/** Ultima modifica dei set salvati (0 = mai). */
export const mySetsUpdatedAt = (storage: Storage | undefined = defaultStorage()) => readUpdatedAt(storage, MY_SETS_KEY);

// Un'altra scheda ha cambiato team, liste o set: qui si rileggono, come i dati arrivati dalla sincronizzazione
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === null || [KEY, LISTS_KEY, MY_SETS_KEY].includes(event.key)) notifyLocalReplaced();
  });
}
