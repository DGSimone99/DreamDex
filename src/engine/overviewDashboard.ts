import { usesMeta, type TeamAnalysis } from './analysis';
import { unheldType, type CoachProblem } from './coach';
import { stands } from './defense';
import type { PctRange } from './damage';
import type { EngineData } from './data';
import { battleName } from './dex';
import { ownersOf } from './needs';
import type { KoBand } from './offense';
import { summarizeTeam } from './overviewSummary';
import type { TeamRating } from './rating';
import { LEVEL_KEYS, type LevelKey } from './roleLevels';
import { rolesTally, rolesValue } from './rolesArea';
import type { TeamSet } from './sets';
import { poolMedian, speedTier, type SpeedRival } from './speed';
import type { SpeedCondition } from './speedArea';
import { t, type Lang } from '../i18n';

/** Il conteggio dei Ruoli diviso: "7/8" e i punti (0 senza). */
const rolesCount = (roles: TeamRating['roles']) => {
  const { covered, total, points } = rolesTally(roles);
  return { count: `${covered}/${total}`, points };
};

export type CellState = 'ok' | 'minor' | 'bad';
/**
 * resist: quanti membri reggono del tutto il tipo (Coverage tipi della Difesa). Per il tooltip della casella:
 * offenseLevel e hits (i migliori colpi del team sul Pokémon di prova del tipo, come nella scheda Offesa), defenseLevel e
 * members (per membro in ordine di team il moltiplicatore del tipo e il danno % del colpo più forte, fisico o speciale,
 * come nella Coverage tipi della Difesa; null se il motore non conosce il membro). `range`: la forbice dei tiri del colpo
 * vero dietro il numero (da minimo a massimo, in % dei PS), null senza colpo (facoltativa: i dati scritti a mano dei test
 * non la portano) e quando il numero è una media pesata (si mostra il numero solo).
 */
export interface TypeCell {
  type: string; defense: Exclude<CellState, 'minor'>; offense: Exclude<CellState, 'minor'>; defenseNote: string; offenseNote: string; resist: number;
  offenseLevel: number; defenseLevel: number;
  hits: { species: string; move: string | null; pct: number; ko: KoBand | null; range?: PctRange | null }[];
  members: { species: string; mult: number; pct: number | null; range?: PctRange | null }[];
}
/** soft: una mancanza che non toglie punti (team con meno di 6 membri). I minori non si mostrano più (2026-11-22, utente). */
export interface RoleChip { need: LevelKey; level: 'essential' | 'important'; covered: boolean; owners: string[]; soft: boolean }
/** Un rivale vicino per velocità: specie, velocità effettiva e cosa la alza (Sciarpa o Booster), per il tooltip della barra. */
export interface SpeedNeighbour { species: string; speed: number; scarf: boolean; booster: boolean }
/** `near`: i rivali del meta (o del tier) appena più veloci e appena più lenti, dal più vicino, e quelli a pari velocità. */
export interface SpeedLane { species: string; speed: number; share: number; above: boolean; near: { faster: SpeedNeighbour[]; slower: SpeedNeighbour[]; ties: SpeedNeighbour[] } | null;
  /** Lo strumento del membro se gli alza la Velocità (Choice Scarf o Booster Energy): l'icona accanto al nome nel tooltip. */
  item?: string }

/** I vicini per il tooltip della barra: chi è appena sopra, appena sotto e a pari velocità (al massimo 3 pari). */
export function laneNear(near: { faster: SpeedRival[]; slower: SpeedRival[]; ties: SpeedRival[] }): NonNullable<SpeedLane['near']> {
  const list = (rivals: SpeedRival[]) => rivals.map(r => ({ species: r.species, speed: r.value, scarf: r.scarf || r.item === 'Choice Scarf', booster: !!r.booster }));
  return { faster: list(near.faster), slower: list(near.slower), ties: list(near.ties.slice(0, 3)) };
}

/** Lo strumento da mostrare accanto al membro: solo quelli che alzano la Velocità. */
export function speedItem(set: TeamSet): string | undefined {
  return set.item === 'Choice Scarf' || set.item === 'Booster Energy' ? set.item : undefined;
}
export interface DashboardData {
  coverage: { cells: TypeCell[]; defense: string; offense: string };
  /** members: i membri in ordine di team (le colonne della tabella dei ruoli), scritti come gli owners. */
  /** value: "7/8 −4"; count e points lo stesso diviso (la testata scrive i punti come punti: "7/8 −4 pt"). */
  roles: { chips: RoleChip[]; members: string[]; value: string; count?: string; points?: number };
  speed: { lanes: SpeedLane[]; median: number | null; vsMeta: boolean; control: { condition: SpeedCondition; move: string; by: string[] }[]; value: string };
}

/** I dati del cruscotto dell'Analisi; gli stati vengono da summarizeTeam e dalla gravità delle debolezze. */
export function dashboardData(team: TeamSet[], analysis: TeamAnalysis, rating: TeamRating, problems: CoachProblem[], data: EngineData, lang: Lang): DashboardData {
  const tiles = summarizeTeam(analysis, rating, problems, data);
  const tile = (key: string) => tiles.find(x => x.key === key)!;

  // Copertura: una cella per tipo, coi conti del voto (Coverage tipi della Difesa, pacchetto dell'Offesa) come il coach
  const offense = rating.offense.types;
  const weakness = new Map(analysis.weakness.map(row => [row.type as string, row.multipliers]));
  const cells: TypeCell[] = rating.defense.coverageTypes.rows.map((row, k) => {
    const off = offense.rows.find(r => r.label === row.type);
    const hole = offense.holes.includes(row.type);
    const bare = unheldType(rating, row.type);
    // Chi regge tre colpi; se non c'è, chi ne regge due almeno da un lato
    const holders = row.heldBy.length ? row.heldBy
      : rating.defense.typed.filter(m => stands(m.cells[k]?.physicalBand) || stands(m.cells[k]?.specialBand)).map(m => m.species);
    const hitters = (off?.best ?? []).filter(b => b.ko).map(b => b.species);
    return {
      type: row.type,
      defense: bare ? 'bad' : 'ok',
      offense: hole ? 'bad' : 'ok',
      defenseNote: bare || !holders.length ? t(lang, 'dash.heldNone') : t(lang, 'dash.heldBy', { list: holders.join(', ') }),
      offenseNote: hole || !hitters.length ? t(lang, 'dash.offenseNone') : t(lang, 'dash.offenseBy', { list: hitters.join(', ') }),
      resist: row.heldBy.length,
      offenseLevel: off?.level ?? 0,
      defenseLevel: row.level,
      hits: (off?.best ?? []).map(b => ({ species: b.species, move: b.move, pct: b.pct, ko: b.ko, range: b.range })),
      members: team.map((set, m) => {
        const species = battleName(set);
        const typed = rating.defense.typed.find(x => x.species === species);
        return { species, mult: weakness.get(row.type)?.[m] ?? 1, pct: typed?.cells[k]?.pct ?? null, range: typed?.ranges[k]?.range ?? null };
      }),
    };
  });

  // Ruoli: essenziali e importanti (i minori non danno e non tolgono punti: non stanno nella lista)
  const chips: RoleChip[] = [];
  for (const need of LEVEL_KEYS) {
    const level = analysis.needs.levels[need];
    if (level === 'ignored' || level === 'minor') continue;
    const owners = ownersOf(team, analysis.needs, need);
    chips.push({ need, level, covered: owners.length > 0, owners, soft: rating.provisional });
  }

  // Velocità: corsie dal più veloce
  const lanes: SpeedLane[] = rating.speed.members
    .map(m => {
      const set = team.find(s => battleName(s) === m.species);
      const tier = set ? speedTier(set, data) : null;
      return {
        species: m.species, speed: m.speed, share: m.raw, above: m.raw > 0.5,
        near: tier ? laneNear(tier) : null, item: set ? speedItem(set) : undefined,
      };
    })
    .sort((a, b) => b.speed - a.speed);

  return {
    coverage: { cells, defense: tile('defense').value, offense: tile('strength').value },
    // Ruoli: lo stesso conteggio di ovunque (essenziali e importanti coperte sul totale, poi i punti: "8/8 +2")
    roles: { chips, members: team.map(set => battleName(set)), value: rolesValue(rating.roles), ...rolesCount(rating.roles) },
    speed: {
      lanes, median: poolMedian(data), vsMeta: usesMeta(data),
      control: rating.speed.sources.map(s => ({ condition: s.condition, move: s.move, by: s.by })),
      value: tile('speed').value,
    },
  };
}
