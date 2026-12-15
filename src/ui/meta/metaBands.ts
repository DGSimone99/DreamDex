import { pairPick } from '../../engine/pairBreak';
import { LOST_FOR_ZERO, type BreakRow, type ThreatRoles } from '../../engine/breakthrough';
import { battleSpecies, toID } from '../../engine/dex';
import type { TeamSet } from '../../engine/sets';

/**
 * La scheda Generale di Meta (2026-12-03, utente): le minacce in fasce sul loro punteggio e, per ogni membro, contro quante
 * fa da Counter, Muro, Check o Revenge e quante ne chiude nel piano migliore. Solo un riassunto dei dati della scheda: il
 * voto non cambia. Le fasce sono anche le parole della lista e del verdetto (un solo vocabolario).
 */

/** Da qui in su la minaccia è facile; sotto BAND_OK è difficile; in mezzo gestibile. */
export const BAND_EASY = 90;
export const BAND_OK = 70;

export type ThreatBand = 'none' | 'hard' | 'ok' | 'easy';
/** L'ordine dei pezzi nella barra Team coverage: dalla migliore alla peggiore. */
export const BANDS: ThreatBand[] = ['easy', 'ok', 'hard', 'none'];

/** La fascia di una minaccia: "Senza risposta" con la regola del malus (anche a team incompleto), poi il punteggio. */
export function threatBand(row: Pick<BreakRow, 'score' | 'lost'>): ThreatBand {
  if (row.lost >= LOST_FOR_ZERO) return 'none';
  return row.score >= BAND_EASY ? 'easy' : row.score >= BAND_OK ? 'ok' : 'hard';
}

/** Le minacce divise per fascia, ognuna dalla peggiore (a pari punteggio l'ordine del meta). */
export function bandsOf(rows: BreakRow[]): Record<ThreatBand, BreakRow[]> {
  const out: Record<ThreatBand, BreakRow[]> = { easy: [], ok: [], hard: [], none: [] };
  for (const row of [...rows].sort((a, b) => a.score - b.score)) out[threatBand(row)].push(row);
  return out;
}

/** I ruoli che la barra di un membro conta, dal più solido al più debole (gli altri vanno nel pezzo grigio). */
export type MemberRoleKey = 'counter' | 'wall' | 'check' | 'revenge';
export const ROLE_KEYS: MemberRoleKey[] = ['counter', 'wall', 'check', 'revenge'];

export interface MemberSummary {
  slot: number;
  species: string;
  /** Le minacce (nomi) contro cui ha quel ruolo. */
  roles: Record<MemberRoleKey, string[]>;
  /** Quante minacce copre: la somma dei quattro ruoli. */
  covered: number;
  /** Le minacce che chiude (o ferma) lui nel piano migliore. */
  closes: string[];
}

/**
 * Un riassunto per ogni posto del team, in ordine. Il ruolo è quello del membro contro la minaccia (`memberRoles`), non
 * quello della carta di un piano. Chi la chiude: l'ultimo passo del piano migliore se la chiude o la ferma; con lo stesso
 * Pokémon due volte conta il primo posto. `roles` null (ancora da calcolare): solo le chiusure.
 */
/**
 * Doppio (critique 2026-12-15): le minacce contro cui il membro è nella coppia migliore (`first`) e nella seconda coppia
 * (`second`), contro il compagno più frequente della minaccia: le stesse due coppie delle carte della Matchup (pairPick).
 */
export function pairThreats(rows: BreakRow[], member: number): { first: string[]; second: string[] } {
  const first: string[] = [], second: string[] = [];
  for (const row of rows) {
    const plays = row.pairs?.[0]?.pairs;
    if (!plays?.length) continue;
    const pick = pairPick(plays);
    const has = (p: { a: number; b: number } | null) => !!p && (p.a === member || p.b === member);
    if (has(pick.first)) first.push(row.species);
    else if (has(pick.second)) second.push(row.species);
  }
  return { first, second };
}

export function memberSummaries(team: TeamSet[], rows: BreakRow[], roles: ThreatRoles[] | null): MemberSummary[] {
  const out: MemberSummary[] = team.map((set, slot) => ({ slot, species: set.species, roles: { counter: [], wall: [], check: [], revenge: [] }, covered: 0, closes: [] }));
  for (const row of rows) {
    const last = row.steps[row.steps.length - 1];
    if (!last || last.anon || (last.result !== 'closes' && last.result !== 'stops')) continue;
    // Il motore chiama il membro col nome della forma in battaglia (Charizard-Mega-X, Terapagos-Terastal…)
    const who = out.find((m, slot) => toID(battleSpecies(team[slot])?.name ?? m.species) === toID(last.species) || toID(m.species) === toID(last.species));
    who?.closes.push(row.species);
  }
  for (const threat of roles ?? []) {
    for (const member of threat.roles) {
      const summary = out[member.slot];
      if (!summary || !(ROLE_KEYS as string[]).includes(member.role)) continue;
      summary.roles[member.role as MemberRoleKey].push(threat.species);
      summary.covered++;
    }
  }
  return out;
}
