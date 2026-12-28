import type { Lang } from '../i18n';
import { analyzeTeam } from './analysis';
import { primePairMeta, teamBreakthrough, type BreakRow } from './breakthrough';
import { primeHits, recordHits, type HitEntry } from './damage';
import type { EngineData } from './data';
import { isOneType, rulesOf } from './formatRules';
import { withUsableMoves } from './lockedMoves';
import { forgetPieces } from './metaPieces';
import { teamDefense } from './defense';
import { teamOffense } from './offense';
import { rateTeam } from './rating';
import { teamSpeedArea } from './speedArea';
import type { TeamSet } from './sets';
import { originOf, setOrigin, type StepOrigin } from './singleBreak';
import { measuredEntry, primeMeasured, type MeasuredSubRoles } from './subRoles';

/**
 * Il primo voto della pagina preparato in sottofondo (2026-12-17): all'apertura il voto e l'analisi del team tenevano ferma
 * la pagina quasi 4 secondi su un telefono lento. Un calcolo in sottofondo li fa una volta e manda quello che costa (i
 * colpi, i ruoli misurati, il Meta del singolo); la pagina lo mette in memoria e rifà gli stessi conti trovandolo pronto.
 * Le regole restano in un posto solo e il risultato è lo stesso.
 */
export interface ReadyTeam {
  /** Il Meta del singolo; null nel doppio (arriva a parte, diviso fra i calcoli: RankingClient.pairMeta) o senza meta. */
  meta: { rows: BreakRow[]; value: number; origins: StepOrigin[] } | null;
  /** I ruoli misurati, un posto per membro. */
  roles: MeasuredSubRoles[];
  hits: HitEntry[];
}

/** Tutti i passi delle righe, sempre nello stesso ordine. */
const stepsOf = (rows: BreakRow[]) => rows.flatMap(row => [row.steps, ...row.routes.flatMap(r => [r.steps, ...r.options.map(o => o.steps)])].flat());

/** Nel calcolo in sottofondo: fa i conti del team e raccoglie quello che serve alla pagina per ritrovarli pronti. */
export function readyTeam(team: TeamSet[], data: EngineData, lang: Lang): ReadyTeam {
  const single = !isOneType(rulesOf(data));
  forgetPieces(team, data);
  const { value, hits } = recordHits(() => {
    analyzeTeam(team, data);
    // In doppio il Meta arriva a parte: qui solo le altre aree del voto
    if (single) rateTeam(team, data, lang);
    else { const usable = team.map(withUsableMoves); teamOffense(usable, data); teamDefense(usable, data); teamSpeedArea(usable, data); }
    const meta = single && !data.ignoreMeta ? teamBreakthrough(team, data) : null;
    return { meta: meta && { rows: meta.rows, value: meta.value, origins: stepsOf(meta.rows).map(originOf) }, roles: team.map(set => measuredEntry(set, team, data)) };
  });
  return { ...value, hits };
}

/** Nella pagina: mette in memoria quello che ha preparato il calcolo in sottofondo. */
export function primeTeam(team: TeamSet[], data: EngineData, ready: ReadyTeam): void {
  primeHits(ready.hits);
  team.forEach((set, i) => primeMeasured(set, team, data, ready.roles[i]));
  if (ready.meta) {
    const { rows, value, origins } = ready.meta;
    stepsOf(rows).forEach((step, i) => setOrigin(step, origins[i], data));
    primePairMeta(team, data, rows, value);
  }
}
