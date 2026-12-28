import { metaThreats } from './attackers';
import { dropLightMeta, metaRows, primeLightMeta, type BreakRow } from './breakthrough';
import type { EngineData } from './data';
import { voteTeam } from './legalTeam';
import { withUsableMoves } from './lockedMoves';
import { setQuickMeta } from './pairBreak';
import type { TeamSet } from './sets';

/**
 * Il Meta di un voto diviso per minacce fra i calcoli in sottofondo (2026-12-27, velocità). Un calcolo fa sempre le stesse
 * minacce per tutti i team: gli scontri dei membri in comune li ha già in memoria e non li rifà nessun altro (prima ogni
 * calcolo faceva dei team interi, e gli stessi scontri si giocavano una volta per calcolo). I pezzi viaggiano come byte, che
 * la pagina passa da un calcolo all'altro senza copiarli né leggerli.
 */
export interface MetaPiece { only: number[]; bytes: Uint8Array<ArrayBuffer> }

/** Il team come lo legge il voto (rateTeam): una Mega sola e senza le mosse che lo strumento blocca. */
const voted = (team: TeamSet[], data: EngineData) => voteTeam(team, data.allowMultipleMegas).map(withUsableMoves);

function withQuick<T>(quick: boolean, run: () => T): T {
  if (!quick) return run();
  setQuickMeta(true);
  try { return run(); } finally { setQuickMeta(false); }
}

/** Quante minacce ha il Meta (0: il voto non ha un Meta da dividere). */
export const metaThreatCount = (data: EngineData): number => (data.ignoreMeta ? 0 : metaThreats(data).length);

/** Di ogni minaccia solo quello che legge il voto: strade, coppie e giocate con ognuno servono alla scheda Meta, che non passa di qui. */
type VoteRow = Pick<BreakRow, 'species' | 'weight' | 'lost' | 'score' | 'steps'> & { partner?: string | null };

/** Il Meta del team contro le minacce `only`. */
export function packMeta(team: TeamSet[], data: EngineData, only: number[], quick = false): MetaPiece {
  const rows = withQuick(quick, () => metaRows(voted(team, data), data, only)).map(({ species, weight, lost, score, steps, pair }): VoteRow =>
    ({ species, weight, lost, score, steps, ...(pair ? { partner: pair.partner } : {}) }));
  return { only, bytes: new TextEncoder().encode(JSON.stringify(rows)) };
}

/** Rimette insieme i pezzi di un team: il suo voto trova il Meta pronto. Se ne manca uno, il voto lo rifà da sé. */
export function primeMeta(team: TeamSet[], data: EngineData, pieces: MetaPiece[], quick = false): void {
  const rows: Omit<BreakRow, 'set'>[] = [];
  for (const { only, bytes } of pieces) {
    const part = JSON.parse(new TextDecoder().decode(bytes)) as VoteRow[];
    only.forEach((i, k) => {
      const { partner, ...row } = part[k];
      rows[i] = { ...row, front: [], routes: [], ...(partner !== undefined ? { pair: { partner, pairs: [] } } : {}) };
    });
  }
  withQuick(quick, () => primeLightMeta(voted(team, data), data, rows));
}

/** La pagina mostra anche le strade e le partite: un Meta rimesso insieme non le ha, e si toglie perché si rifaccia. */
export const forgetPieces = (team: TeamSet[], data: EngineData): void => dropLightMeta(voted(team, data), data);
