import type { Lang } from '../i18n';
import { fitsArchetype, fitsTeamType, teamArchetype, type Archetype } from './archetype';
import { isPassive } from './roles';
import type { EngineData } from './data';
import { battleSpecies } from './dex';
import { isOneType, rulesOf, type FormatRules } from './formatRules';
import { MISSING_BELOW } from './needs';
import { rateTeam, type TeamRating, type AreaKey } from './rating';
import { isQuickMeta, setQuickMeta } from './pairBreak';
import { problemIds, solvedIds } from './problems';
import { rolesTally } from './rolesArea';
import type { TeamSet } from './sets';
import type { LevelKey } from './roleLevels';
import { HELPER_PENALTY, lostHelpers, lostResistances, type LostRole } from './swapGuard';
import type { TypeName } from './types';

/** Voto del team col candidato e quanto cambia rispetto a ora. */
export interface TeamGain {
  grade: string;
  overall: number;
  gain: number;
  /** Con un archetipo scelto: voci essenziali o importanti che il cambio fa perdere al team. */
  lost?: LostRole[];
  /** Quanto il cambio scende in classifica per le voci perse (solo l'ordine, non il voto). */
  penalty?: number;
  /** I ruoli d'aiuto che il voto non misura (Danno nel Tempo, Disruptor, Pivot…) e che il team perde col cambio (swapGuard.ts). */
  lostHelpers?: LevelKey[];
  /** Tipi a cui nessuno resiste più dopo il cambio. */
  lostResists?: TypeName[];
  /** I problemi del team che il cambio toglie (problems.ts); assente senza formato nei dati e nel conto veloce del doppio. */
  solves?: string[];
  /** I problemi nuovi che il cambio porta. */
  brings?: string[];
  /** Punti di voto per area: variazione dell'area per il suo peso nel voto (servono a pesare pro e contro). */
  areaPoints?: Partial<Record<ScoredArea, number>>;
  /**
   * Le aree che salgono col cambio, dalla più grande, come le righe del dettaglio ("Offesa +13"), e quanto cambiano
   * problemi e bonus: dicono cosa porta un candidato che migliora il voto senza una ragione da mostrare.
   */
  areaGains?: { label: string; change: number }[];
  /** Quanto cambia Bonus/Malus senza i ruoli, e quanto cambiano i punti dei Ruoli: due righe separate come nel voto. */
  extras?: number;
  roles?: number;
  /** Come cambia il voto tipo per tipo (Offesa e Difesa): le righe "Forte contro / Resiste a" restano solo se il voto è d'accordo. */
  typeShift?: TypeShift;
  /** I valori delle aree col cambio (Offesa, Difesa, Velocità, Bonus/Malus, Ruoli): i Consigli li mostrano come "da → a". */
  after?: AreaSnapshot;
  /** Il bonus "Pivot sfruttato" che il cambio fa guadagnare o perdere al team (assente se non cambia). */
  pivot?: 'gained' | 'lost';
  /** Dal conto veloce del doppio (pairBreak.ts), non ancora dal voto vero: una stima, in fondo alla lista finché non arriva quello vero. */
  rough?: true;
}

/** I core del voto: difensivo e offensivo in singolo, di sinergia e di controllo in doppio. */
type CoreKind = 'defense' | 'offense' | 'synergy' | 'control';

/**
 * I valori delle aree di un voto come li mostra l'app: Offesa, Difesa e Velocità (0–100, null senza valore), il netto di
 * Bonus/Malus senza i ruoli (come la scheda Bonus/Malus) e il conteggio dei Ruoli (coperti sul totale e i loro punti, come
 * "8/8 +2"). Per il "da → a" delle proposte dei Consigli: si legge dal voto già calcolato, non costa un voto in più.
 */
export interface AreaSnapshot {
  strength: number | null;
  defense: number | null;
  speed: number | null;
  /** Il Meta (prova di sfondamento); null dove non è un'area a sé. */
  meta: number | null;
  bonusMalus: number;
  roles: { covered: number; total: number; points: number };
  /** I membri dei core che il voto conta, in ordine alfabetico; null se il core manca (o non è di questo formato). */
  cores: Record<CoreKind, string[] | null>;
  /** Le voci dei Ruoli coperte da qualcuno: i Consigli propongono un cambio per un ruolo solo se lo copre davvero. */
  coveredRoles: LevelKey[];
  /**
   * Le minacce del Meta (prova di sfondamento): punteggio e membri persi. "Chi la ferma?" legge qui il punteggio di una
   * minaccia dopo un cambio, senza rifare la prova (nel worker i voti si calcolano altrove). Assente senza Meta a sé.
   */
  threats?: Record<string, { score: number; lost: number }>;
}

const coreMembers = (core: { members: string[] } | null) => (core ? [...core.members].sort() : null);

export function areaSnapshot(rating: TeamRating): AreaSnapshot {
  const value = (key: ScoredArea) => rating.areas.find(a => a.key === key)?.value ?? null;
  const { covered, total, points } = rolesTally(rating.roles);
  const threats = rating.breakthrough ? Object.fromEntries(rating.breakthrough.rows.map(r => [r.species, { score: r.score, lost: r.lost }])) : null;
  return { strength: value('strength'), defense: value('defense'), speed: value('speed'), meta: value('meta'), bonusMalus: bonusMalusNet(rating), roles: { covered, total, points },
    cores: { defense: coreMembers(rating.coreDefense), offense: coreMembers(rating.coreOffense), synergy: coreMembers(rating.coreSynergy), control: coreMembers(rating.coreControl) },
    coveredRoles: rating.roles.rows.filter(r => r.value >= MISSING_BELOW).map(r => r.key),
    ...(threats && { threats }) };
}

/** Variazione per tipo delle righe di Offesa e Difesa del voto, e la Difesa dopo il cambio (per "Nessuno resiste più a X"). */
export interface TypeShift {
  offense: Record<string, number>;
  defense: Record<string, number>;
  /** Tipi che dopo il cambio nessuno regge (buco in Difesa). */
  weakAfter: string[];
}

function typeShiftOf(before: TeamRating, after: TeamRating): TypeShift {
  const delta = (was: { key: string; level: number }[], now: { key: string; level: number }[]) =>
    Object.fromEntries(now.map(row => [row.key, row.level - (was.find(r => r.key === row.key)?.level ?? row.level)]));
  const off = (r: TeamRating) => r.offense.types.rows.map(row => ({ key: row.label, level: row.level }));
  const def = (r: TeamRating) => r.defense.coverageTypes.rows.map(row => ({ key: row.type, level: row.level }));
  return {
    offense: delta(off(before), off(after)),
    defense: delta(def(before), def(after)),
    weakAfter: after.defense.coverageTypes.weak,
  };
}

export type ScoredArea = 'defense' | 'strength' | 'roles' | 'speed' | 'meta';
const SCORED_AREAS: ScoredArea[] = ['defense', 'strength', 'roles', 'speed', 'meta'];

/** Le voci dei ruoli fra bonus e malus del voto: hanno i loro punti nei Ruoli, non in Bonus/Malus. */
const ROLE_CATALOG = new Set(['essentialRole', 'importantRole']);
const notRole = (item: { catalog?: string }) => !item.catalog || !ROLE_CATALOG.has(item.catalog);

const hasPivotBonus = (rating: TeamRating) => rating.bonus.items.some(i => i.catalog === 'pivotLink');

/** Il netto di Bonus/Malus senza i ruoli, come la scheda Bonus/Malus e la carta del voto. */
const bonusMalusNet = (rating: TeamRating) =>
  rating.bonus.items.filter(notRole).reduce((n, i) => n + i.points, 0) - rating.penalty.items.filter(notRole).reduce((n, i) => n + i.points, 0);

/** I punti dei Ruoli: le mancanze di essenziali e importanti, come la sottoscheda Ruoli (mai sopra zero). */
const rolesNet = (rating: TeamRating) =>
  -rating.roles.failures.reduce((a, i) => a + i.points, 0);

/**
 * Quanto cambiano bonus e malus (problemi risolti o nuovi, meteo, Tera) SENZA i ruoli: la parte del voto che le aree non
 * spiegano, come la scheda Bonus/Malus. I punti dei ruoli sono a parte (rolesDelta).
 */
export const extrasDelta = (before: TeamRating, after: TeamRating): number => bonusMalusNet(after) - bonusMalusNet(before);

/** Quanto cambiano i punti dei Ruoli col cambio. */
export const rolesDelta = (before: TeamRating, after: TeamRating): number => rolesNet(after) - rolesNet(before);

/** Le aree che calano col cambio, dalla più grande. */
export function areaDrops(before: TeamRating, after: TeamRating): { key: string; label: string; change: number }[] {
  return areaChanges(before, after).filter(a => a.change < 0).sort((a, b) => a.change - b.change);
}

/** Le aree che salgono col cambio, dalla più grande (stessi conti delle righe del dettaglio). */
function areaGains(before: TeamRating, after: TeamRating): { label: string; change: number }[] {
  return areaChanges(before, after).filter(a => a.change > 0).sort((a, b) => b.change - a.change).map(({ label, change }) => ({ label, change }));
}

/** Quanto cambia ogni area col cambio. */
function areaChanges(before: TeamRating, after: TeamRating): { key: string; label: string; change: number }[] {
  return after.areas.flatMap(area => {
    const prev = before.areas.find(a => a.key === area.key);
    return !prev ? [] : [{ key: area.key, label: area.label, change: area.value - prev.value }];
  });
}

/** Variazione di ogni area per il suo peso nel voto (i pesi sommano a 1), arrotondata a un decimale; i Ruoli coi loro punti. */
export function areaPointsOf(before: TeamRating, after: TeamRating): Partial<Record<ScoredArea, number>> {
  const value = (rating: TeamRating, key: ScoredArea) => rating.areas.find(a => a.key === key)?.value ?? null;
  const points: Partial<Record<ScoredArea, number>> = {};
  for (const key of SCORED_AREAS) {
    const was = value(before, key);
    const now = value(after, key);
    if (was === null || now === null) continue;
    points[key] = Math.round((now - was) * (after.weights[key as AreaKey] ?? 0) * 10) / 10;
  }
  // I Ruoli non sono più un'area del voto: i loro punti sono i malus delle mancanze
  points.roles = rolesDelta(before, after);
  return points;
}

/**
 * Il voto vero di un cambio. Col tipo scelto `'excluded'` se il team col cambio non è di quel tipo
 * (a team incompleto: se il candidato non aiuta a costruirlo); `null` se non c'è un voto (dati mancanti).
 */
function swapEvaluator(team: TeamSet[], data: EngineData, lang: Lang, archetype: Archetype | undefined) {
  // Il voto è sempre quello vero del team (lo stesso della card del voto): il tipo scelto decide solo chi compare
  const before = rateTeam(team, data, lang);
  const rules = rulesOf(data);
  // Cosa non va nel team di oggi: si guarda una volta sola, e solo se serve
  let wrong: string[] | null = null;
  const problemsAfter = (after: TeamSet[], rating: TeamRating) => {
    const was = wrong ??= problemIds(team, data, before!, lang);
    const now = problemIds(after, data, rating, lang);
    return { solves: solvedIds(was, now), brings: solvedIds(now, was) };
  };
  const already = !!archetype && team.length === 6 && teamArchetype(team, rules)?.archetype === archetype;
  /**
   * Col tipo scelto compare solo chi rende il team di quel tipo; a team incompleto, chi aiuta a costruirlo.
   * Nel team già di quel tipo anche chi entra deve esserne adatto: nello stall un muro, nel semi-stall un muro
   * al posto di un muro, negli offense un attaccante adatto (Kyurem al posto di Blissey lascerebbe lo stall solo sulla carta).
   */
  const fits = (after: TeamSet[], candidate: TeamSet | undefined, original: TeamSet | null): boolean => {
    if (!archetype) return true;
    if (after.length < 6) return !candidate || fitsTeamType(candidate, archetype, rules);
    if (teamArchetype(after, rules)?.archetype !== archetype) return false;
    if (!already || !candidate) return true;
    if (archetype === 'stall') return fitsArchetype(candidate, 'stall', rules);
    if (archetype === 'semiStall') return !original || !isPassive(original, rules) || isPassive(candidate, rules);
    if (archetype === 'hyperOffense' || archetype === 'bulkyOffense') return fitsArchetype(candidate, archetype, rules);
    return true;
  };
  const evaluate = (after: TeamSet[], candidate?: TeamSet, original: TeamSet | null = null): { rating: TeamRating; gain: TeamGain } | 'excluded' | null => {
    if (!before) return null;
    if (!fits(after, candidate, original)) return 'excluded';
    const rating = rateTeam(after, data, lang);
    if (!rating) return null;
    const pivot = hasPivotBonus(rating) !== hasPivotBonus(before) ? (hasPivotBonus(rating) ? 'gained' as const : 'lost' as const) : null;
    // Ruoli d'aiuto persi: il cambio scende in classifica. Il pivot che perde il suo bonus paga già un punto vero
    const helpers = lostHelpers(before, rating).filter(key => !(key === 'pivot' && pivot === 'lost'));
    return {
      rating,
      gain: {
        grade: rating.grade, overall: rating.overall, gain: rating.overall - before.overall,
        lostResists: lostResistances(team, after),
        areaPoints: areaPointsOf(before, rating),
        areaGains: areaGains(before, rating),
        extras: extrasDelta(before, rating),
        roles: rolesDelta(before, rating),
        typeShift: typeShiftOf(before, rating),
        after: areaSnapshot(rating),
        ...(data.format && !isQuickMeta() && team.length > 1 && problemsAfter(after, rating)),
        ...(pivot && { pivot }),
        ...(helpers.length > 0 && { lostHelpers: helpers, penalty: helpers.length * HELPER_PENALTY }),
      },
    };
  };
  return { before, evaluate };
}

const ids = new WeakMap<object, number>();
let lastId = 0;
/** Un numero per ogni oggetto (per identità): serve alle chiavi delle cache. */
export const idOf = (value: object | null | undefined) => {
  if (!value) return 0;
  let id = ids.get(value);
  if (id === undefined) ids.set(value, (id = ++lastId));
  return id;
};
/** Chiave dei dati per le cache: cambiano identità a ogni copia ({ ...data, formatId }), quindi contano le parti. */
export const dataKey = (data: EngineData) => [data.stats, data.sets, data.fallback, data.presets, data.fallbackPresets, data.fallbackStats, data.userLists]
  .map(idOf).join(',') + `|${data.formatId ?? ''}|${!!data.ignoreMeta}${data.format ? '|p' : ''}`;

/**
 * Voti dei singoli candidati già calcolati: i Consigli valutano i primi sostituti di un membro (swapsPerMember), la vista per membro
 * i primi 100; così la seconda valuta solo quelli in più. Chiave: team (per identità), membro, dati, lingua, tipo di
 * team, ordine e il set del candidato. Oltre il limite si svuota.
 */
const evaluations = new Map<string, TeamGain | 'excluded' | null>();
const EVALUATION_LIMIT = 5000;
let evaluationMisses = 0;
/** Quante valutazioni si sono calcolate davvero (per i test della cache). */
export const teamGainMisses = () => evaluationMisses;

type GainValue = TeamGain | 'excluded' | null;
const isRough = (value: GainValue | undefined): boolean => !!value && value !== 'excluded' && !!value.rough;

/** Un voto da calcolare: il team, il membro sostituito (null: aggiunta) e il candidato; `key` è la sua chiave in cache. */
export interface GainJob {
  key: string;
  team: TeamSet[];
  replaceIndex: number | null;
  set: TeamSet;
}

/**
 * Raccolta dei voti da calcolare (per dividerli fra più calcoli in parallelo, rankingPool.ts): mentre è attiva le
 * classifiche girano senza calcolare i voti dei candidati (ne segnano solo la richiesta) e senza salvare niente in
 * cache; dopo si calcolano i voti altrove, si mettono in cache con `primeGains` e la classifica vera li trova tutti.
 */
let recording: GainJob[] | null = null;
export const isCollectingGains = () => recording !== null;
export function collectGainJobs(run: () => void): GainJob[] {
  const jobs: GainJob[] = [];
  recording = jobs;
  try {
    run();
  } finally {
    recording = null;
  }
  // Lo stesso voto chiesto due volte si calcola una volta
  return [...new Map(jobs.map(job => [job.key, job])).values()];
}

const storeGain = (key: string, value: GainValue) => {
  if (evaluations.size >= EVALUATION_LIMIT) evaluations.clear();
  evaluations.set(key, value);
};

/** Un voto già in cache (undefined: mai calcolato). */
export const knownGain = (key: string): GainValue | undefined => evaluations.get(key);

/** I voti calcolati altrove, nella cache: la classifica che li chiede non li ricalcola. */
export function primeGains(results: [string, GainValue][]): void {
  for (const [key, value] of results) storeGain(key, value);
}

/**
 * I voti di una lista di richieste (lo stesso calcolo della classifica), nell'ordine. `quick`: col conto veloce del
 * doppio, segnati come stima (`rough`).
 */
export function computeGains(jobs: GainJob[], data: EngineData, lang: Lang, archetype: Archetype | undefined, quick = false): GainValue[] {
  if (!quick) return gainsOf(jobs, data, lang, archetype);
  setQuickMeta(true);
  try {
    return gainsOf(jobs, data, lang, archetype).map(value => (value && value !== 'excluded' ? { ...value, rough: true } : value));
  } finally {
    setQuickMeta(false);
  }
}

/** Quanti candidati di una lista del doppio si contano col voto vero prima di mostrarla (2026-12-15, utente). */
export const EXACT_FIRST = 20;

/**
 * Quali richieste rifare col voto vero, dopo il conto veloce (`values`, nello stesso ordine): quelle dei primi `count`
 * candidati nell'ordine della lista (prima chi arriva al tipo scelto, poi il voto più alto; a pari, l'ordine di oggi).
 * Le altre restano nell'ordine del conto veloce, per correggerle dopo. Nel Sostituto un candidato ha più richieste
 * (una per membro): contano tutte le sue fra le prime, finché i candidati diversi sono `count`.
 */
export function exactFirst(jobs: GainJob[], values: GainValue[], count = EXACT_FIRST): { now: number[]; later: number[] } {
  const value = (i: number) => (values[i] && values[i] !== 'excluded' ? values[i] as TeamGain : undefined);
  const order = jobs.map((_, i) => i).sort((a, b) => compareGains(value(a), value(b)) || a - b);
  const seen = new Set<string>();
  const now: number[] = [], later: number[] = [];
  for (const i of order) {
    const id = JSON.stringify(jobs[i].set);
    if (!seen.has(id) && seen.size >= count) { later.push(i); continue; }
    seen.add(id);
    now.push(i);
  }
  return { now, later };
}

/**
 * Gli ultimi team di partenza con il loro voto, per dati (2026-12-15): i voti arrivano a pezzi piccoli (per poterli
 * fermare, vedi useRanking.ts) e il voto di partenza non si rifà a ogni pezzo. Il conto veloce ha i suoi.
 */
const evaluatorCache = new WeakMap<EngineData, Map<string, ReturnType<typeof swapEvaluator>>>();
const EVALUATOR_LIMIT = 8;
function evaluatorFor(team: TeamSet[], data: EngineData, lang: Lang, archetype: Archetype | undefined) {
  let byTeam = evaluatorCache.get(data);
  if (!byTeam) evaluatorCache.set(data, (byTeam = new Map()));
  const key = `${isQuickMeta() ? 'quick|' : ''}${lang}|${archetype ?? ''}|${JSON.stringify(team)}`;
  let evaluator = byTeam.get(key);
  if (!evaluator) {
    if (byTeam.size >= EVALUATOR_LIMIT) byTeam.clear();
    byTeam.set(key, (evaluator = swapEvaluator(team, data, lang, archetype)));
  }
  return evaluator;
}

function gainsOf(jobs: GainJob[], data: EngineData, lang: Lang, archetype: Archetype | undefined): GainValue[] {
  return jobs.map(job => {
    // Team vuoto: il voto del Pokémon da solo (aloneGains)
    if (job.team.length === 0 && job.replaceIndex === null) return aloneGain(job.set, data, lang);
    const evaluator = evaluatorFor(job.team, data, lang, archetype);
    const result = evaluator.evaluate(withCandidate(job.team, job.set, job.replaceIndex), job.set, job.replaceIndex === null ? null : job.team[job.replaceIndex]);
    return result && result !== 'excluded' ? result.gain : result;
  });
}

/** Conta i cambi esclusi dal tipo di team scelto (per dire all'utente perché la lista è vuota). */
export interface SwapReport {
  excluded: number;
  /** Se c'è, ci finiscono tutti i cambi votati (anche due posti per lo stesso Pokémon): chi risolve un problema si cerca qui. */
  rated?: RatedSwap[];
}
/** Un cambio votato: `replaces` assente quando il membro che esce lo dice già la lista. */
type RatedSwap = { species: string; set: TeamSet; score: number; teamGain: TeamGain; replaces?: number }

/** I punti in più di un cambio per chi decide se proporlo: quelli veri meno la penalità per i ruoli d'aiuto persi. */
export const netGain = (change: { gain: number; penalty?: number } | undefined): number => (change ? change.gain - (change.penalty ?? 0) : 0);

/** Chiave dell'ordine: il voto dopo il cambio, meno la penalità per le voci perse. */
export const rankKey = (gain: TeamGain | undefined) => (gain ? gain.overall - (gain.penalty ?? 0) : -1);

/** Ordine fra due cambi: prima i voti veri, poi la chiave d'ordine più alta. */
export const compareGains = (a: TeamGain | undefined, b: TeamGain | undefined): number =>
  Number(!!a?.rough) - Number(!!b?.rough) || rankKey(b) - rankKey(a);

/** Il team col candidato: aggiunto in fondo, o al posto del membro `replaceIndex`. */
export function withCandidate(team: TeamSet[], set: TeamSet, replaceIndex: number | null): TeamSet[] {
  return replaceIndex === null ? [...team, set] : team.map((member, i) => (i === replaceIndex ? set : member));
}

/**
 * Candidati con il voto che darebbero al team. Senza nessun altro membro da valutare (primo Pokémon,
 * o sostituzione dell'unico membro) non c'è un voto da confrontare: restano come sono, senza `teamGain`.
 * `sort`: dal voto più alto (a parità, dal punteggio più alto); senza, si mantiene l'ordine (Sostituto simile).
 */
/** Il voto del team col solo Pokémon, come "+N" da zero (il primo Pokémon "mette" N punti). */
function aloneGain(set: TeamSet, data: EngineData, lang: Lang): TeamGain | null {
  const rating = rateTeam([set], data, lang);
  return rating ? { grade: rating.grade, overall: rating.overall, gain: rating.overall } : null;
}

/**
 * A team vuoto, il voto che ogni candidato darebbe da solo (per la scelta del primo Pokémon nel gioco). Stessa cache e
 * stessa raccolta dei voti della classifica, così si dividono fra i calcoli in parallelo; l'ordine resta quello dato.
 */
export function aloneGains<T extends { set: TeamSet }>(items: T[], data: EngineData, lang: Lang): (T & { teamGain?: TeamGain })[] {
  const prefix = `alone|${dataKey(data)}|${lang}|`;
  return items.map(item => {
    const key = prefix + JSON.stringify(item.set);
    let value: GainValue | undefined = evaluations.get(key);
    if (value === undefined && !evaluations.has(key)) {
      if (recording) {
        recording.push({ key, team: [], replaceIndex: null, set: item.set });
        return item;
      }
      evaluationMisses += 1;
      value = aloneGain(item.set, data, lang);
      storeGain(key, value);
    }
    return value && value !== 'excluded' ? { ...item, teamGain: value } : item;
  });
}

export function rankByTeamGain<T extends { set: TeamSet; score: number }>(
  items: T[], team: TeamSet[], replaceIndex: number | null, data: EngineData, lang: Lang, sort = true, archetype?: Archetype, report?: SwapReport,
): (T & { teamGain?: TeamGain })[] {
  const others = replaceIndex === null ? team.length : team.length - 1;
  if (others === 0) {
    // Primo Pokémon: niente voto da confrontare, ma il tipo scelto dice comunque chi aiuta a costruire il team
    if (!archetype || replaceIndex !== null) return items;
    const rules = rulesOf(data);
    const kept = items.filter(item => fitsTeamType(item.set, archetype, rules));
    if (report) report.excluded += items.length - kept.length;
    return kept;
  }
  const { before, evaluate } = swapEvaluator(team, data, lang, archetype);
  if (!before) return items;
  const prefix = `${idOf(team)}|${replaceIndex}|${dataKey(data)}|${lang}|${archetype ?? ''}|${sort}|`;
  const gainOf = (set: TeamSet) => {
    const key = prefix + JSON.stringify(set);
    // Una stima del conto veloce: si usa, ma raccogliendo i voti si chiede di nuovo quello vero
    if (evaluations.has(key) && !(recording && isRough(evaluations.get(key)))) return evaluations.get(key)!;
    if (recording) {
      recording.push({ key, team, replaceIndex, set });
      return evaluations.get(key) ?? null;
    }
    evaluationMisses += 1;
    const result = evaluate(withCandidate(team, set, replaceIndex), set, replaceIndex === null ? null : team[replaceIndex]);
    const value = result && result !== 'excluded' ? result.gain : result;
    storeGain(key, value);
    return value;
  };
  const rated: (T & { teamGain?: TeamGain })[] = items.flatMap(item => {
    const gain = gainOf(item.set);
    // Escluso dall'archetipo scelto: non si propone; senza voto (dati mancanti) resta com'è
    if (gain === 'excluded') {
      if (report) report.excluded += 1;
      return [];
    }
    return gain ? [{ ...item, teamGain: gain }] : [item];
  });

  if (!sort) return rated;
  return rated.sort((a, b) => compareGains(a.teamGain, b.teamGain) || b.score - a.score);
}

/** Un altro membro che il candidato potrebbe sostituire, e quanto cambierebbe il voto. */
export interface SwapOption {
  index: number;
  gain: number;
}

/** Candidati per membro su cui si calcola il voto: i migliori per punteggio. */
export const SWAPS_PER_MEMBER = 15;
/**
 * In doppio se ne valutano di più: il punteggio veloce che li ordina è tarato sul singolo, e su 40 team veri di doppio
 * il migliore per voto restava fuori dai primi 15 più di una volta su tre (2026-11-21). Con 30 si perdeva molto meno
 * ma l'attesa della lista quasi raddoppiava: 20 è la via di mezzo scelta dall'utente.
 */
export const DOUBLES_SWAPS_PER_MEMBER = 20;
/** Quanti sostituti per membro si valutano col voto nel formato. */
export const swapsPerMember = (rules: FormatRules): number => (isOneType(rules) ? DOUBLES_SWAPS_PER_MEMBER : SWAPS_PER_MEMBER);

/**
 * Raccomandazioni libere: per ogni membro (tranne i preferiti) i migliori sostituti per punteggio, valutati col voto
 * del team. Ogni candidato compare una volta, col membro che conviene di più sostituire (`replaces`); gli altri
 * membri possibili restano in `alternatives`, dal guadagno più alto.
 * Niente doppioni: un candidato della stessa specie di un altro membro, o lo stesso Pokémon del membro, si salta.
 * `candidatesFor(index)`: i sostituti del membro, già ordinati per punteggio.
 */
/**
 * Chi può prendere il posto del membro `index` senza doppioni: non la specie di un altro membro, non lo stesso Pokémon
 * di chi esce. null se il membro è un preferito (i preferiti non si propongono da sostituire).
 */
function freshFor(team: TeamSet[], index: number): ((set: TeamSet) => boolean) | null {
  const member = team[index];
  if (member.favorite) return null;
  const base = (set: TeamSet) => battleSpecies(set)?.baseSpecies ?? set.species;
  const forme = (set: TeamSet) => battleSpecies(set)?.name ?? set.species;
  const others = new Set(team.filter((_, i) => i !== index).map(base));
  return set => !others.has(base(set)) && forme(set) !== forme(member);
}

export function bestSwaps<T extends { species: string; set: TeamSet; score: number }>(
  team: TeamSet[], data: EngineData, lang: Lang, candidatesFor: (index: number) => T[],
  { archetype, report, perMember }: { archetype?: Archetype; report?: SwapReport; perMember?: number } = {},
): (T & { teamGain: TeamGain; replaces: number; alternatives: SwapOption[] })[] {
  const { before, evaluate } = swapEvaluator(team, data, lang, archetype);
  if (!before || team.length < 2) return [];
  const best = new Map<string, T & { teamGain: TeamGain; replaces: number; alternatives: SwapOption[] }>();
  // Lo stesso voto di rankByTeamGain (stessa chiave): così si può calcolare in parallelo e riusare
  const prefix = `${idOf(team)}|${dataKey(data)}|${lang}|${archetype ?? ''}|swap|`;
  const gainOf = (index: number, set: TeamSet): GainValue | undefined => {
    const key = `${prefix}${index}|${JSON.stringify(set)}`;
    if (evaluations.has(key) && !(recording && isRough(evaluations.get(key)))) return evaluations.get(key)!;
    if (recording) {
      recording.push({ key, team, replaceIndex: index, set });
      return evaluations.get(key) ?? undefined;
    }
    const result = evaluate(withCandidate(team, set, index), set, team[index]);
    const value = result && result !== 'excluded' ? result.gain : result;
    storeGain(key, value);
    return value;
  };
  team.forEach((_member, index) => {
    const fresh = freshFor(team, index);
    if (!fresh) return;
    const candidates = candidatesFor(index)
      .filter(c => fresh(c.set))
      .slice(0, perMember ?? swapsPerMember(rulesOf(data)));
    for (const candidate of candidates) {
      const gain = gainOf(index, candidate.set);
      if (gain === 'excluded' && report) report.excluded += 1;
      if (!gain || gain === 'excluded') continue;
      report?.rated?.push({ ...candidate, teamGain: gain, replaces: index });
      const option = { index, gain: gain.gain };
      const current = best.get(candidate.species);
      // Fra gli slot possibili vince quello con la chiave d'ordine più alta (voto meno penalità)
      if (!current || compareGains(gain, current.teamGain) < 0) {
        const alternatives = current ? [{ index: current.replaces, gain: current.teamGain.gain }, ...current.alternatives] : [];
        best.set(candidate.species, { ...candidate, teamGain: gain, replaces: index, alternatives });
      } else {
        current.alternatives.push(option);
      }
    }
  });
  return [...best.values()]
    .map(swap => ({ ...swap, alternatives: [...swap.alternatives].sort((a, b) => b.gain - a.gain) }))
    .sort((a, b) => compareGains(a.teamGain, b.teamGain) || b.score - a.score);
}
