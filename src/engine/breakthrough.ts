import { onForget } from './memory';
import { metaThreats } from './attackers';
import { setKey, type ClashCondition, type Hit } from './damage';
import type { EngineData } from './data';
import { battleSpecies } from './dex';
import { isOneType, rulesOf } from './formatRules';
import { isQuickMeta, teamPairBreakthrough, type PairRow } from './pairBreak';
import { singleBreakthrough, singleDuelLog, singleRoleFacts, singleRollRisk } from './singleBreak';
import { LOST_FOR_ZERO, LOST_FREE, type StatusKind } from './clashRules';
export { LOST_FOR_ZERO, LOST_FREE, STALL_COST } from './clashRules';
import type { TeamSet } from './sets';

/**
 * La prova di sfondamento (Meta unico, 2026-11-27). Ogni minaccia del meta entra contro il team: quanti membri porta via
 * prima di cadere? Il primo membro entra su un suo colpo (o mentre lei si potenzia), quelli dopo entrano gratis dopo un
 * KO; l'ordine lo sceglie il team (il migliore). Si contano i membri persi: i KO più la vita persa da chi la chiude.
 * È un modello, non una partita: l'avversario non cambia Pokémon e nessuno prevede le mosse dell'altro.
 */

/** Il punteggio contro una minaccia dai membri persi: 100 fino a LOST_FREE, 0 da `zero` (nel doppio DUO_LOST_FOR_ZERO), in mezzo in linea. */
export const breakScore = (lost: number, zero = LOST_FOR_ZERO): number => 100 * (1 - Math.min(1, Math.max(0, lost - LOST_FREE) / (zero - LOST_FREE)));
/**
 * Il voto contro una minaccia (le strade, 2026-12-01, utente): 70% la media delle giocate con ognuno dei membri già in
 * campo quando lei entra, 20% la seconda strada migliore, 10% la terza. Le altre strade premiano chi ha più risposte (un
 * team con tre strade vale più di uno con una sola). Misurato fuori dal motore (team-tornei/strade-prove.ts): media dei
 * controlli 75,2 → 77,7, meglio su ogni controllo.
 */
export const ROUTE_WEIGHTS = { front: 0.7, second: 0.2, third: 0.1 } as const;
export function routeScore(front: number[], routes: number[]): number {
  const avg = front.length ? front.reduce((acc, lost) => acc + breakScore(lost), 0) / front.length : 0;
  const others = routes.map(lost => breakScore(lost)).sort((a, b) => b - a);
  return ROUTE_WEIGHTS.front * avg + ROUTE_WEIGHTS.second * (others[1] ?? 0) + ROUTE_WEIGHTS.third * (others[2] ?? 0);
}
/** Chi agisce nel diario: il membro del team o la minaccia. */
export type DuelSide = 'me' | 'foe';
/**
 * Un evento del diario di uno scontro (solo per la scheda Meta, mai nel voto). `meHp`/`foeHp`: la vita (0–1) del membro
 * e della minaccia dopo l'evento; `side` di `move` è chi colpisce; i nomi delle mosse sono quelli inglesi dei set.
 */
export type DuelEvent =
  | { kind: 'enter'; rocks: number; meHp: number; foeHp: number }
  | { kind: 'turn'; n: number; first: DuelSide; why: 'speed' | 'priority' | 'prankster' | 'last'; meSpeed?: number; foeSpeed?: number }
  | { kind: 'move'; side: DuelSide; move: string; damage: number; meHp: number; foeHp: number; onEntry?: true; screened?: true } & HitRange
  | { kind: 'setup'; side: DuelSide; move: string }
  | { kind: 'field'; side: DuelSide; move: string }
  | { kind: 'status'; side: DuelSide; move: string; status: StatusKind }
  | { kind: 'heal'; side: DuelSide; move: string; meHp: number; foeHp: number }
  | { kind: 'protect' | 'taunt' | 'haze' | 'phaze' | 'knock'; side: DuelSide; move: string }
  | { kind: 'lock'; move: string }
  | { kind: 'touch'; source: string; foeHp: number }
  | { kind: 'end'; side: DuelSide; source: string; meHp: number; foeHp: number }
  | { kind: 'sleep'; side: DuelSide }
  | { kind: 'fail'; side: DuelSide; move: string }
  /** Destiny Bond (2026-12-03): usato (`both` assente) o andato a segno, i due cadono insieme (`both`). */
  | { kind: 'bond'; side: DuelSide; both?: true }
  /** Imposter (2026-12-03): il membro si trasforma nella minaccia entrando. */
  | { kind: 'transform'; species: string; boosts?: Partial<Record<'atk' | 'spa' | 'def' | 'spd' | 'spe', number>> }
  | { kind: 'out' };
/**
 * Il danno di un colpo da tiro minimo a tiro massimo (quota dei PS, come nella Matchup) quando colpisce, e la precisione
 * se è sotto 100 (2026-12-02, utente). Solo nel diario: il voto usa il danno medio, `damage`, che ha dentro la precisione.
 */
export interface HitRange { min?: number; max?: number; acc?: number }
/** Il colpo `raw` (calcolato da solo) riportato al danno medio dello scontro, `damage`: il suo tiro minimo e massimo. */
export function rangeFrom(raw: Hit | null, damage: number): HitRange {
  if (damage <= 0 || !raw || raw.expected <= 0 || raw.max <= 0) return {};
  return { min: damage * raw.min / raw.expected, max: damage * raw.max / raw.expected, ...(raw.accuracy ? { acc: raw.accuracy } : {}) };
}
/** Il diario di uno scontro: gli eventi, il campo acceso, le velocità dei due sotto quel campo, Regenerator del membro. */
export interface DuelLog { events: DuelEvent[]; conditions: ClashCondition[]; meSpeed: number; foeSpeed: number; regen: number }
/** Il diario dello scontro di un passo della giocata (solo per la scheda Meta, mai nel voto); null se il passo non ha uno scontro. */
export function duelLog(step: BreakStep): DuelLog | null {
  if (step.result === 'out') return { events: [{ kind: 'out' }], conditions: [], meSpeed: 0, foeSpeed: 0, regen: 0 };
  return singleDuelLog(step) ?? null;
}
/**
 * Se l'esito dello scontro di un passo dipende dai roll (2026-12-02, utente; solo da mostrare, il voto usa il danno
 * medio): lo stesso scontro coi roll sfortunati (il membro tira basso, la minaccia alto) e fortunati (il contrario).
 * `unlucky`: 'noKill' non la manda più KO, 'dies' cade; `lucky`: 'kills' la manda KO, 'survives' resta in piedi.
 * Null se non cambia niente o se il passo non ha uno scontro (chi porta il campo, chi esce).
 */
export interface RollRisk { unlucky?: 'noKill' | 'dies'; lucky?: 'kills' | 'survives' }
export function rollRisk(step: BreakStep): RollRisk | null {
  return singleRollRisk(step) ?? null;
}

/** Un passo dello sfondamento: chi è entrato e com'è finita. */
export interface BreakStep {
  species: string;
  /**
   * 'sets': è entrato per portare il campo (meteo, terreno, schermi) a un compagno ed è rimasto in piedi. 'pivot': ha preso
   * il colpo ed è uscito con U-turn, Flip Turn e simili (più lento), facendo entrare il compagno gratis (2026-12-01).
   * 'ally' (solo doppio): il compagno di coppia di chi la chiude, rimasto in piedi.
   */
  result: 'ko' | 'closes' | 'stops' | 'sets' | 'out' | 'pivot' | 'ally';
  /** Vita rimasta al membro (0–1) e quanto è costato lo scambio (in membri). */
  hp: number; cost: number;
  /** È entrato per portare il campo (se `result` è 'ko' è caduto facendolo). */
  carrier?: true;
  /** Come è entrato: sotto il colpo della minaccia, gratis (dopo un KO o col pivot lento), o a portare il campo. */
  entry: 'hit' | 'free' | 'field' | 'front';
  /** Un membro qualsiasi che cade senza fare niente (l'alternativa 'any' delle strade): non ha un nome né un diario. */
  anon?: true;
  /** Solo singolo, per chi cade in uno scontro: la vita tolta alla minaccia (0–1), per il Peso morto (rating.ts). */
  dealt?: number;
}
/** "Senza risposta": per fermarla si perdono LOST_FOR_ZERO membri o più. Una regola sola per malus, Consigli e schermate. */
export const noAnswer = (row: { lost: number }): boolean => row.lost >= LOST_FOR_ZERO;
export interface BreakRow {
  species: string;
  set: TeamSet;
  weight: number;
  /**
   * Membri persi contro la minaccia col gioco migliore del team (KO più la vita persa da chi la chiude). Nel doppio si
   * ricava dal voto, sulla stessa scala: LOST_FOR_ZERO vuol dire senza risposta (i membri veri sono in `routes` e `pair`).
   */
  lost: number;
  /** 0–100: fino a LOST_FREE membri persi 100, LOST_FOR_ZERO membri persi 0 (breakScore). */
  score: number;
  /** Com'è andata, membro per membro, nel caso peggiore fra i piani della minaccia. */
  steps: BreakStep[];
  /** Membri persi con ognuno dei membri conosciuti già in campo quando lei entra (resta o esce, il meglio dei due). */
  front: number[];
  /** Le strade: per ogni membro che la chiude (posto fra i membri conosciuti), il costo e la giocata; dalla più economica. */
  routes: BreakRoute[];
  /** Solo doppio: il compagno con cui gioca la minaccia, e i risultati delle coppie del team contro di loro. */
  pair?: PairRow;
}
/** `shown` (doppio): i membri persi davvero, da mostrare; `lost` è quello del voto (col costo del muro). */
export interface BreakRoute { member: number; species: string; lost: number; shown?: number; steps: BreakStep[]; options: RouteOption[] }
/**
 * Come entra chi la chiude (2026-12-01, utente: "chi c'era prima"): 'direct' nessuno prima (entra sotto il colpo o è già
 * in campo), 'pivot' dopo chi esce col pivot, 'field' dopo chi porta il campo, 'sacrifice' dopo chi cade (col suo danno),
 * 'any' dopo un membro qualsiasi che cade senza fare niente (solo da mostrare: non conta nel voto).
 */
export type OpeningKind = 'direct' | 'pivot' | 'field' | 'sacrifice' | 'any';
export interface RouteOption { kind: OpeningKind; lost: number; steps: BreakStep[] }
/** Il tipo di ingresso di una strada: dal passo subito prima di chi la chiude. */
export function openingOf(steps: BreakStep[]): OpeningKind {
  const prev = steps[steps.length - 2];
  if (!prev || prev.result === 'out') return 'direct';
  if (prev.anon) return 'any';
  if (prev.result === 'pivot') return 'pivot';
  if (prev.carrier) return 'field';
  return 'sacrifice';
}
export interface TeamBreakthrough {
  /** 0–100: la media dei punteggi delle minacce, tutte con lo stesso peso. */
  value: number;
  rows: BreakRow[];
}

const TEAM_LIMIT = 300;
/**
 * In singolo se ne tengono pochi (2026-12-17): ogni team tiene vivi i suoi scontri (1-2 MB, per rivedere i turni) e la
 * memoria cresceva a ogni modifica, fino a 300 MB per calcolo dopo sette liste.
 */
const SINGLE_TEAM_LIMIT = 30;
/** `light`: messo insieme da pezzi arrivati da altri calcoli (primeMeta): vale per il voto, ma senza le partite da rivedere. */
interface TeamEntry { threats: ReturnType<typeof metaThreats>; result: TeamBreakthrough; light?: true }
const teamCache = new Map<string, TeamEntry>();
onForget(() => { teamCache.clear(); roleCache.clear(); });
/** Mette (o rimette) in coda il team appena usato e lascia i più vecchi. */
function keepTeam(key: string, entry: TeamEntry, data: EngineData): TeamBreakthrough {
  teamCache.delete(key);
  teamCache.set(key, entry);
  const limit = isOneType(rulesOf(data)) ? TEAM_LIMIT : SINGLE_TEAM_LIMIT;
  for (const old of teamCache.keys()) { if (teamCache.size <= limit) break; teamCache.delete(old); }
  return entry.result;
}
/** La chiave di un team per le memorie (teamCache, roleCache): il formato e i set dei membri conosciuti. */
const teamKey = (known: TeamSet[], data: EngineData) => `${data.formatId ?? 'ou'}|${known.map(set => setKey(set)).join('|')}${isQuickMeta() ? '|quick' : ''}`;

/** La prova di sfondamento del team contro le minacce del meta; null senza meta o senza membri conosciuti. */
export function teamBreakthrough(team: TeamSet[], data: EngineData): TeamBreakthrough | null {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return null;
  // Lo stesso team si vota più volte di fila (tipi vicini, Consigli, schermate): il risultato si tiene
  const key = teamKey(known, data);
  const cached = teamCache.get(key);
  if (cached && cached.threats === threats) return keepTeam(key, cached, data);
  // Tutte le minacce valgono uguale (2026-11-29, utente): il meta sarà una lista che si può cambiare, senza dati d'uso.
  // Sui controlli l'ordine dei team non cambia (il Meta scende di mezzo punto a tutti)
  const weight = 1 / threats.length;
  // Doppio: la prova è due contro due (pairBreak.ts), con la stessa forma del risultato. Singolo: la regia del singolo
  // vecchio, ogni scontro giocato da pairClash (motore unico, 2026-12-10)
  const single = isOneType(rulesOf(data)) ? null : singleBreakthrough(known, data);
  const result = isOneType(rulesOf(data)) ? teamPairBreakthrough(known, data)
    : single && { value: single.value, rows: single.rows.map(r => ({ ...r, weight })) };
  if (!result) return null;
  return keepTeam(key, { threats, result }, data);
}

/**
 * Il Meta del doppio è pesante (scontri due contro due): si calcola in sottofondo, diviso fra più calcoli, e il risultato
 * si mette qui in memoria; poi il voto del team lo ritrova senza rifarlo (2026-12-14). `pairMetaPending` dice se serve.
 */
export const pairMetaPending = (team: TeamSet[], data: EngineData): boolean => isOneType(rulesOf(data)) && ratingPending(team, data);
/** Il voto di questo team ha ancora la sua parte pesante da fare (il Meta, singolo o doppio). */
export function ratingPending(team: TeamSet[], data: EngineData): boolean {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!threats.length || !known.length) return false;
  const cached = teamCache.get(teamKey(known, data));
  return !cached || cached.threats !== threats;
}
/** Quante minacce ha la prova del doppio (0 se non serve): per dividerla. */
export function pairMetaThreatCount(data: EngineData): number {
  return isOneType(rulesOf(data)) ? metaThreats(data).length : 0;
}
/** Le righe di alcune minacce (`only`, i loro numeri), calcolate in sottofondo. */
export function pairMetaRows(team: TeamSet[], data: EngineData, only: readonly number[]): BreakRow[] {
  const known = team.filter(set => !!battleSpecies(set));
  return teamPairBreakthrough(known, data, only)?.rows ?? [];
}
/** Lo stesso per i due formati: le righe del Meta di alcune minacce, per dividere un voto fra i calcoli in sottofondo. */
export function metaRows(team: TeamSet[], data: EngineData, only: readonly number[]): BreakRow[] {
  if (isOneType(rulesOf(data))) return pairMetaRows(team, data, only);
  const known = team.filter(set => !!battleSpecies(set));
  const weight = 1 / metaThreats(data).length;
  return (singleBreakthrough(known, data, only)?.rows ?? []).map(r => ({ ...r, weight }));
}
/** Mette in memoria il Meta messo insieme dai pezzi degli altri calcoli (metaPieces.ts): `rows` una per minaccia, senza le partite da rivedere. */
export function primeLightMeta(team: TeamSet[], data: EngineData, rows: Omit<BreakRow, 'set'>[]): void {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  const whole = threats.map(({ set }, i) => rows[i] && { ...rows[i], set });
  if (!known.length || !whole.length || whole.some(row => !row)) return;
  // La media coi conti nello stesso ordine delle due prove (singleBreak.ts, pairBreak.ts): identica all'ultima cifra
  const value = isOneType(rulesOf(data)) ? whole.reduce((acc, row) => acc + row.score, 0) / whole.length
    : whole.reduce((acc, row) => acc + row.score / whole.length, 0);
  const key = teamKey(known, data);
  // Uno intero già in memoria vale di più
  if (teamCache.get(key)?.threats !== threats) keepTeam(key, { threats, result: { value, rows: whole }, light: true }, data);
}
/** La pagina vuole anche le partite da rivedere: un Meta messo insieme dai pezzi si rifà. */
export function dropLightMeta(team: TeamSet[], data: EngineData): void {
  const key = teamKey(team.filter(set => !!battleSpecies(set)), data);
  if (teamCache.get(key)?.light) teamCache.delete(key);
}

/** Mette in memoria la prova fatta in sottofondo: `rows` tutte le righe, nell'ordine delle minacce; `value` il suo voto (la media, se non c'è). */
export function primePairMeta(team: TeamSet[], data: EngineData, rows: BreakRow[], value = rows.reduce((acc, row) => acc + row.score, 0) / rows.length): void {
  const known = team.filter(set => !!battleSpecies(set));
  const threats = metaThreats(data);
  if (!known.length || rows.length !== threats.length) return;
  // Il set della minaccia torna lo stesso oggetto di qui (dal calcolo in sottofondo arriva una copia)
  const own = rows.map((row, i) => ({ ...row, set: threats[i].set }));
  const result: TeamBreakthrough = { value, rows: own };
  keepTeam(teamKey(known, data), { threats, result }, data);
}

/**
 * I ruoli dei membri contro le minacce (scheda Meta, 2026-11-30). Ogni membro gioca da solo, col suo campo e basta, in due
 * modi: entrando sotto il colpo (s) ed entrando gratis dopo un KO (g, la minaccia fresca: solo gli hazard del team).
 * - counter: s resta in piedi, la manda KO e gli resta almeno metà vita;
 * - wall: s resta in piedi senza mandarla KO né cadere; oppure (raro) s cade, ma g la regge senza mandarla KO;
 * - revenge: s cade, g la manda KO senza farsi toccare (la vita finale è la vita meno le rocce);
 * - check: la batte in uno dei due modi, in tutti gli altri casi;
 * - avoid: cade in tutti e due i modi;
 * - inPlay (solo memberRoles): da solo sarebbe avoid, ma nella giocata la chiude, la ferma o porta il campo.
 */
export type MemberRole = 'counter' | 'wall' | 'revenge' | 'check' | 'avoid' | 'inPlay' | 'chip';
/** Come finisce uno scambio da solo: cade, la manda KO, vita rimasta al membro (0–1), vita tolta alla minaccia coi colpi. */
export interface DuelFacts { dies: boolean; kills: boolean; hp: number; dealt: number }
/** I due scambi del ruolo (s = sotto il colpo, g = gratis), e se il membro è più veloce o ha la priorità. */
interface RoleFacts { onHit: DuelFacts; free: DuelFacts; faster: boolean; priority: boolean }
export interface MemberRoleRow {
  species: string;
  /** Il posto del membro nel team. */
  slot: number;
  role: MemberRole;
  facts: RoleFacts;
  /** Il passo della giocata in cui il membro compare (undefined se non c'è). */
  step?: BreakStep;
  /** Per 'inPlay' e per chi nella giocata cade: chi è entrato prima di lui nella giocata (vuoto se non c'è). */
  after: string[];
  /** La vita che gli resta entrando gratis contro la minaccia intatta, dopo Regenerator (per chipHelps). */
  freeAfter?: number;
}

/** Sotto questa vita in più per chi viene dopo, il danno di chi cade non conta: poteva cadere chiunque. */
const CHIP_MIN = 0.05;
/**
 * Chip damage (2026-12-01, utente): il danno di chi cade (`step`) serve a chi viene subito dopo (`next`, che la chiude o
 * la ferma): da solo, entrando gratis contro la minaccia intatta, non ce la farebbe, o ce la fa ma ne esce con almeno
 * CHIP_MIN di vita in meno. `closer`: il ruolo di chi viene dopo. Chi porta il campo non è chip damage.
 */
export function chipHelps(step: BreakStep, next: BreakStep | undefined, closer: MemberRoleRow | undefined): boolean {
  if (step.result !== 'ko' || step.carrier || !next || !closer || (next.result !== 'closes' && next.result !== 'stops')) return false;
  const free = closer.facts.free;
  // Chi viene dopo e la porta giù con Destiny Bond ce la fa anche da solo: il chip serve solo se grazie a lui resta in piedi
  if (free.dies && free.kills) return next.hp > 0;
  if (free.dies || (next.result === 'closes' && !free.kills)) return true;
  return next.hp - (closer.freeAfter ?? free.hp) >= CHIP_MIN;
}
export interface ThreatRoles { species: string; roles: MemberRoleRow[] }

/** Il ruolo da solo dai due scambi; `rocks`: la vita che il membro perde entrando (Stealth Rock). */
export function roleOf(onHit: DuelFacts, free: DuelFacts, rocks: number): Exclude<MemberRole, 'inPlay' | 'chip'> {
  if (!onHit.dies && onHit.kills && onHit.hp >= 0.5) return 'counter';
  if ((!onHit.dies && !onHit.kills) || (onHit.dies && !free.dies && !free.kills)) return 'wall';
  if (onHit.dies && !free.dies && free.kills && free.hp >= 1 - rocks - 0.01) return 'revenge';
  // Anche chi la porta giù cadendo con lei (Destiny Bond, 2026-12-03)
  if (onHit.kills || free.kills) return 'check';
  return 'avoid';
}
const PLAYED: BreakStep['result'][] = ['closes', 'stops', 'sets', 'pivot'];

const roleCache = new Map<string, { threats: ReturnType<typeof metaThreats>; result: ThreatRoles[] }>();
/**
 * Il ruolo di ogni membro contro ogni minaccia, nello stesso ordine di teamBreakthrough(...).rows; null dove la prova è
 * null. Solo per la scheda Meta, mai dentro il voto (ogni membro gioca due scambi per piano contro ogni minaccia). Si
 * tiene per team, come teamCache.
 */
export function memberRoles(team: TeamSet[], data: EngineData): ThreatRoles[] | null {
  // Doppio: i ruoli vengono dal modello uno contro uno con l'ingresso, che lì non c'è
  if (isOneType(rulesOf(data))) return null;
  const proof = teamBreakthrough(team, data);
  if (!proof) return null;
  const threats = metaThreats(data);
  const slots = team.map((set, slot) => ({ set, slot })).filter(x => !!battleSpecies(x.set));
  const known = slots.map(x => x.set);
  // Anche i posti nella chiave: tolto un membro sconosciuto, gli stessi set conosciuti stanno in altri posti (le sprite delle tessere)
  const key = `${teamKey(known, data)}|${slots.map(x => x.slot).join(',')}`;
  const cached = roleCache.get(key);
  if (cached && cached.threats === threats) return cached.result;
  // Col motore unico (singleBreak.ts): ogni membro col solo campo suo, sotto il colpo e gratis
  const solo = singleRoleFacts(known, data);
  if (!solo) return null;
  const result = threats.map(({ set }, i): ThreatRoles => {
    const steps = proof.rows[i].steps;
    const roles = known.map((m, k): MemberRoleRow => {
      const { role, onHit, free, faster, priority, freeAfter } = solo[i][k];
      const species = battleSpecies(m)?.name ?? m.species;
      // Il suo passo nella giocata: l'ultimo in cui la chiude, la ferma o porta il campo, altrimenti l'ultimo
      const mine = steps.filter(st => st.species === species);
      const step = mine.filter(st => PLAYED.includes(st.result)).pop() ?? mine[mine.length - 1];
      const after = step ? [...new Set(steps.slice(0, steps.indexOf(step)).map(st => st.species).filter(name => name !== species))] : [];
      // Nella giocata (2026-11-30, utente): chi la chiude, la ferma o porta il campo non è mai Sconsigliato
      const played = role === 'avoid' && !!step && PLAYED.includes(step.result);
      return {
        species, slot: slots[k].slot, role: played ? 'inPlay' : role, step, after,
        facts: { onHit, free, faster, priority },
        freeAfter,
      };
    });
    // Chip damage: chi da solo è da non mandare, ma nella giocata cade e il suo danno serve a chi viene dopo
    steps.forEach((st, at) => {
      const fell = roles.find(r => r.species === st.species);
      if (fell?.role === 'avoid' && chipHelps(st, steps[at + 1], roles.find(r => r.species === steps[at + 1]?.species))) fell.role = 'chip';
    });
    return { species: set.species, roles };
  });
  if (roleCache.size >= TEAM_LIMIT) roleCache.clear();
  roleCache.set(key, { threats, result });
  return result;
}
