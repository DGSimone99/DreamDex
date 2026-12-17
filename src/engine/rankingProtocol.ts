import type { Archetype } from './archetype';
import type { RankingParams, RankingResult } from './candidateRanking';
import type { FormatId } from './format';
import type { GameId } from './games';
import type { Lang } from '../i18n';
import type { GainJob, TeamGain } from './teamGain';
import type { CoachAdvice, CoachProblem } from './coach';
import type { Format } from './format';
import type { TeamSet } from './sets';
import type { ReadyTeam } from './readyTeam';
import type { ImproveAnswer } from './bestPreset';
import type { DuelTipsResult } from './duelTips';
import type { FillChoice, Proposal } from './fillProposals';
import type { BreakRow } from './breakthrough';

/** I consigli del Coaching (coachAdvice) per un team: si calcolano in sottofondo come la lista dei candidati. */
export interface AdviceParams { team: TeamSet[]; format: Format; problems: CoachProblem[]; lang: Lang }

/** I dati del formato per il calcolo in sottofondo: ogni parte grande è un numero (0 = assente), il resto com'è. */
export interface WorkerData {
  stats: number; sets: number; fallback: number; presets: number; fallbackPresets: number; fallbackStats: number; userLists: number; tournamentTeams: number;
  ignoreMeta?: boolean; allowMultipleMegas?: boolean; formatId?: FormatId; game?: GameId | null;
}

export type GainValue = TeamGain | 'excluded' | null;

/**
 * Le richieste a un calcolo in sottofondo. Una lista si fa in tre passi: `plan` (quali voti servono), `gains` (i voti,
 * divisi fra i calcoli in parallelo), `rank` (la lista coi voti già pronti). Con pochi voti basta `rank`.
 * `fill` (Completa team) risponde più volte con lo stesso id: una `fillProposal` per proposta trovata, poi `fillDone`
 * (anche dopo `cancel`, che lo ferma al passo dopo; con `max` si ferma dopo tante proposte), con `exhausted` true solo
 * se il giro è arrivato in fondo e i Pokémon nuovi sono finiti (vedi FillEnd). `shown` è la storia delle proposte già
 * mostrate (le forme dei nuovi di ognuna): `fillDone` la rimanda con quelle del giro.
 */
export type WorkerRequest =
  | { kind: 'parts'; parts: [number, unknown][]; drop: number[] }
  | { kind: 'names'; names: unknown }
  /** Prepara un calcolo sul team (il voto di partenza, coi suoi colpi in cache) mentre il primo decide quali voti servono. */
  | { kind: 'warm'; team: TeamSet[]; lang: Lang; data: WorkerData }
  | { kind: 'plan'; id: number; params: RankingParams; data: WorkerData }
  | { kind: 'gains'; id: number; jobs: GainJob[]; lang: Lang; archetype?: Archetype; data: WorkerData; quick?: boolean }
  | { kind: 'rank'; id: number; params: RankingParams; data: WorkerData; primed: [string, GainValue][] }
  | { kind: 'advicePlan'; id: number; params: AdviceParams; data: WorkerData }
  | { kind: 'advice'; id: number; params: AdviceParams; data: WorkerData; primed: [string, GainValue][] }
  /** Migliora i set coi voti già noti: dà i team da votare al passo dopo, o il risultato (bestPreset.ts, improveWith). */
  | { kind: 'improve'; id: number; team: TeamSet[]; genLimit: number; data: WorkerData; votes: [string, number | null][] }
  /** I voti di team interi (per Migliora i set). */
  | { kind: 'votes'; id: number; teams: TeamSet[][]; data: WorkerData }
  | { kind: 'duelTips'; id: number; team: TeamSet[]; index: number; opp: TeamSet; pool: string[]; data: WorkerData }
  | { kind: 'fill'; id: number; team: TeamSet[]; choice: FillChoice; shown: string[][]; format: Format; data: WorkerData; max?: number }
  /** Il Meta del doppio di alcune minacce (i loro numeri): la prova si divide fra i calcoli (2026-12-14). */
  | { kind: 'pairMeta'; id: number; team: TeamSet[]; only: number[]; data: WorkerData }
  /** Il Meta del doppio intero di un team, fatto dai calcoli insieme: da mettere in memoria (senza risposta). */
  | { kind: 'primePairMeta'; team: TeamSet[]; rows: BreakRow[]; data: WorkerData }
  /** Il primo voto della pagina, preparato qui (readyTeam.ts). */
  | { kind: 'ready'; id: number; team: TeamSet[]; lang: Lang; data: WorkerData }
  | { kind: 'cancel'; id: number };

/** Le risposte intermedie: arrivano prima di quella finale (con lo stesso id) e non la chiudono. */
export type WorkerProgress = { id: number; ok: true; kind: 'fillProposal'; proposal: Proposal };

export type WorkerResponse =
  | { id: number; ok: true; kind: 'plan'; jobs: GainJob[] }
  | { id: number; ok: true; kind: 'gains'; values: GainValue[] }
  | { id: number; ok: true; kind: 'rank'; result: RankingResult }
  | { id: number; ok: true; kind: 'advicePlan'; jobs: GainJob[] }
  | { id: number; ok: true; kind: 'advice'; advice: CoachAdvice }
  | { id: number; ok: true; kind: 'improve'; answer: ImproveAnswer }
  | { id: number; ok: true; kind: 'votes'; votes: (number | null)[] }
  | { id: number; ok: true; kind: 'duelTips'; result: DuelTipsResult }
  | { id: number; ok: true; kind: 'pairMeta'; rows: BreakRow[] }
  | { id: number; ok: true; kind: 'ready'; ready: ReadyTeam }
  | WorkerProgress
  | { id: number; ok: true; kind: 'fillDone'; shown: string[][]; exhausted: boolean }
  | { id: number; ok: false; error: string };
