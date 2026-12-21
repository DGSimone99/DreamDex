import type { EngineData } from './data';
import { battleAbility, battleSpecies, getMove, movePriority, toID } from './dex';
import { softScore } from './scale';
import { setKey, recordingHits } from './damage';
import { ownConditions } from './coverage';
import { usesMeta } from './analysis';
import type { TeamSet } from './sets';
import { isWebImmune, paradoxSpeedBoost, sameSelf, speedPool, speedStat, statsKey, type SpeedRival } from './speed';
import { ownField } from './types';
import {
  PARADOX_SPEED, speedDance, speedScenarios, unburdenIn, WEATHER_SPEED,
  type SpeedCondition, type SpeedScenario, type TurnState,
} from './speedTurns';

export { isWebImmune };
export { CONTROL_CONDITIONS, PARADOX_SPEED, SETUP_PLUS_ONE, SETUP_PLUS_TWO, WEATHER_SPEED, type SpeedCondition } from './speedTurns';

/**
 * Il controllo del team che la scheda Velocità mostra nel pezzo "Controllo del team" (2026-11-17, voce 2.2): Trick Room
 * no, perché inverte l'ordine invece di far passare avanti; ha il suo interruttore sopra la tabella, che mostra le barre
 * in Trick Room. Solo la vista: il voto conta Trick Room fra i controlli (`measure`: il migliore per il membro).
 */
export const SHOWN_CONTROL: SpeedCondition[] = ['web', 'tailwind'];

/** Il totale mostrato di un membro: la velocità sua più il controllo mostrato (senza Trick Room), al massimo 1. */
export const shownTotal = (m: MemberSpeed): number =>
  Math.min(1, m.own + m.gains.filter(g => SHOWN_CONTROL.includes(g.condition)).reduce((acc, g) => acc + g.gain, 0));

/**
 * In Trick Room: la quota del gruppo prima della quale il membro muove (i rivali più veloci; a pari velocità metà).
 * È il rovescio della velocità pura; spinte e setup lì non aiutano.
 */
export const roomShare = (m: MemberSpeed): number => (m.cells.some(c => c.weight > 0) ? 1 - m.raw : 0);

/** Una misura del team come il voto della Velocità: la media semplice dei membri, sulla scala 0-100. */
export const teamSpeedOf = (list: MemberSpeed[], pick: (m: MemberSpeed) => number): number => softScore(mean(list, pick));

/** Una mossa d'attacco che qui colpisce con priorità (Grassy Glide solo col campo erboso; Upper Hand non conta). */
const priorityHere = (set: TeamSet, move: NonNullable<ReturnType<typeof getMove>>, grassy: boolean) =>
  move.category !== 'Status' && move.id !== 'upperhand' && (movePriority(set, move) > 0 || (move.id === 'grassyglide' && grassy));

/**
 * Le mosse d'attacco con priorità del membro nel suo team: l'etichetta "priorità" accanto al nome nella scheda Velocità
 * e i ruoli. Nel voto della Velocità non contano (2026-12-21: le gioca il Meta).
 */
export function priorityMoves(set: TeamSet, team: TeamSet[]): string[] {
  const grassy = ownConditions(set).includes('grassyterrain') || [...team, set].some(s => ownField(s).terrain === 'grassy');
  return set.moves.map(m => getMove(m)).filter((d): d is NonNullable<typeof d> => !!d && priorityHere(set, d, grassy)).map(d => d.name);
}

interface SpeedGain {
  condition: SpeedCondition;
  /** La mossa o l'abilità che la dà ("Dragon Dance", "Swift Swim", "Sticky Web"…). */
  source: string;
  /** Quota dei rivali superati in più, come media dei tre turni (0–1). */
  gain: number;
  /** Per il controllo del team: i compagni che portano la mossa (chi guadagna può non averla). */
  by?: string[];
}

/** Un rivale del gruppo visto dal membro (la lista della finestra del membro). */
export interface SpeedCell {
  species: string;
  speed: number;
  scarf: boolean;
  booster: boolean;
  /** Sticky Web non lo rallenta (Volante, Levitate, Boots, Air Balloon). */
  webImmune: boolean;
  /** Per la versione con la Sciarpa o la Booster: la quota dei set che la usano. */
  itemShare?: number;
  /** Peso del rivale (0 per la propria specie, che non si confronta con sé). */
  weight: number;
}

export interface MemberSpeed {
  species: string;
  speed: number;
  /** Quota del gruppo superata senza condizioni (pareggio a metà). */
  raw: number;
  /** Quanto aggiungono il meglio del membro (setup, meteo, Booster, Unburden) e il controllo del team che vince. */
  gains: SpeedGain[];
  /** La media dei tre turni col meglio del membro da solo. */
  own: number;
  /** Con anche il controllo del team (Web, Trick Room, Tailwind): il voto del membro. */
  total: number;
  /** L'effetto di ogni mossa di controllo da sola sopra il meglio del membro. */
  controlOptions: SpeedGain[];
  /** Un rivale per cella, nell'ordine del gruppo (speedPool). */
  cells: SpeedCell[];
}

const moveName = (set: TeamSet, ids: Set<string>) => set.moves.find(m => ids.has(toID(m))) ?? null;
const teamMove = (team: TeamSet[], ids: Set<string>) => {
  for (const member of team) { const found = moveName(member, ids); if (found) return getMove(found)?.name ?? found; }
  return null;
};
/** I membri che hanno la mossa (per nome di battaglia). */
const holders = (team: TeamSet[], move: string) =>
  team.filter(member => member.moves.some(m => toID(m) === toID(move))).map(member => battleSpecies(member)?.name ?? member.species);

/**
 * Una condizione che fa arrivare prima il membro: le sue (setup, meteo, Booster, Unburden) moltiplicano la sua velocità,
 * Sticky Web rallenta i rivali, Tailwind raddoppia il membro, Trick Room inverte l'ordine. Sono i check della finestra
 * del membro (una prova a mano, il voto non cambia) e i potenziamenti da subito delle prove del Meta (duel.ts).
 */
export interface SpeedOption {
  condition: SpeedCondition;
  /** La mossa, l'abilità o lo strumento. */
  source: string;
  /** Per il controllo del team: chi porta la mossa. */
  by?: string[];
  /** Quanto moltiplica la velocità del membro (1 se agisce sui rivali). */
  memberFactor: number;
  /** Unburden già attivo dal primo turno: il seme si consuma entrando col suo campo in squadra (2026-12-09). */
  atOnce?: boolean;
  /** Quanto moltiplica la velocità di un rivale (Web: 2/3 se non immune). */
  rivalFactor?: (rival: SpeedRival) => number;
  /** Trick Room: un rivale è "superato" se è più veloce. */
  trickRoom?: boolean;
}

/** Le condizioni di velocità di un membro nel suo team: prima le sue, poi quelle del team. */
export function speedOptions(set: TeamSet, team: TeamSet[]): SpeedOption[] {
  const options: SpeedOption[] = [];
  const fields = [...team, set].map(ownField);
  const weathers = fields.map(f => f.weather).filter(Boolean) as string[];
  const terrains = fields.map(f => f.terrain).filter(Boolean) as string[];
  const ability = toID(battleAbility(set));
  const dance = speedDance(set);
  if (dance) options.push({ condition: 'setup', source: dance.source, memberFactor: dance.stages === 2 ? 2 : 1.5 });
  else if (ability === 'speedboost') options.push({ condition: 'setup', source: battleAbility(set), memberFactor: 1.5 });
  const needs = WEATHER_SPEED[ability];
  if (needs && ((needs.weather && weathers.includes(needs.weather)) || (needs.terrain && terrains.includes(needs.terrain)))) {
    options.push({ condition: 'weather', source: battleAbility(set), memberFactor: 2 });
  }
  // Paradox: la Booster Energy (si consuma) o il sole / campo elettrico del team, se la Velocità è la statistica più alta
  if (paradoxSpeedBoost(set)) {
    const byItem = toID(set.item) === 'boosterenergy';
    const byField = (ability === 'protosynthesis' && weathers.includes('sun')) || (ability === 'quarkdrive' && terrains.includes('electric'));
    if (byItem || byField) options.push({ condition: 'booster', source: byItem ? 'Booster Energy' : battleAbility(set), memberFactor: PARADOX_SPEED });
  }
  // Solo se il membro consuma lo strumento per scelta sua (come nel voto); nelle prove del Meta solo se attivo da subito
  const unburden = unburdenIn(set, team);
  if (unburden) options.push({ condition: 'unburden', source: battleAbility(set), memberFactor: 2, ...(unburden.atOnce ? { atOnce: true } : {}) });
  const web = teamMove(team, new Set(['stickyweb']));
  if (web) options.push({ condition: 'web', source: web, by: holders(team, web), memberFactor: 1, rivalFactor: r => (r.webImmune ? 1 : 2 / 3) });
  const trickRoom = teamMove(team, new Set(['trickroom']));
  if (trickRoom) options.push({ condition: 'trickroom', source: trickRoom, by: holders(team, trickRoom), memberFactor: 1, trickRoom: true });
  const tailwind = teamMove(team, new Set(['tailwind']));
  if (tailwind) options.push({ condition: 'tailwind', source: tailwind, by: holders(team, tailwind), memberFactor: 2 });
  return options;
}

const members = new Map<string, MemberSpeed | null>();
const MEMBER_LIMIT = 5000;

/**
 * Velocità di un membro (2026-12-21, tre turni): per ogni rivale e ogni turno, se muove prima (1), pareggio (½) o dopo (0),
 * con le condizioni nei turni in cui ci sono davvero (speedTurns.ts). Il voto è la media dei tre turni sui rivali.
 */
export function memberSpeed(set: TeamSet, team: TeamSet[], data: EngineData): MemberSpeed | null {
  const key = `${setKey(set)}|${team.map(setKey).sort().join('/')}|${data.formatId ?? 'ou'}|${usesMeta(data)}|${statsKey(data.stats)}`;
  if (members.has(key) && !recordingHits()) return members.get(key)!;
  if (members.size >= MEMBER_LIMIT) members.clear();
  const value = measure(set, team, data);
  members.set(key, value);
  return value;
}

/** Chi muove prima in un turno: con Trick Room il più lento; chi muove per ultimo (Lagging Tail, Trick Room usato) mai. */
const firstAt = (mine: number, theirs: number, turn: TurnState): number =>
  (turn.last ? 0 : mine === theirs ? 0.5 : (turn.room ? mine < theirs : mine > theirs) ? 1 : 0);

function measure(set: TeamSet, team: TeamSet[], data: EngineData): MemberSpeed | null {
  const species = battleSpecies(set);
  if (!species) return null;
  const pool = speedPool(data);
  const speed = speedStat(set).value;
  // Ogni rivale del gruppo: la propria specie pesa 0 (non si confronta con sé); le versioni di una specie pesano per la loro quota
  const weights = pool.map(r => (sameSelf(r.species, set.species) ? 0 : r.weight));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const wmean = (values: number[]) => (totalWeight ? values.reduce((acc, v, i) => acc + weights[i] * v, 0) / totalWeight : 0);
  const plainTurn: TurnState = { factor: 1, room: false, last: false };
  const bases = pool.map((r, i) => (weights[i] ? firstAt(speed, r.value, plainTurn) : 0));
  const raw = wmean(bases);
  /** Il credito su ogni rivale: la media dei tre turni. */
  const creditsOf = (sc: SpeedScenario) => pool.map((r, i) => {
    if (!weights[i]) return 0;
    const theirs = Math.floor(r.value * (sc.rivalFactor?.(r) ?? 1));
    return sc.turns.reduce((acc, t) => acc + firstAt(Math.floor(speed * t.factor), theirs, t), 0) / sc.turns.length;
  });
  const scored = (list: SpeedScenario[]) => list.map(sc => ({ sc, value: wmean(creditsOf(sc)) }));
  const { own: ownList, control: controlList } = speedScenarios(set, team, data);
  const owns = scored(ownList);
  const bestOwn = owns.reduce((a, b) => (b.value > a.value ? b : a));
  const controls = scored(controlList);
  const bestTotal = controls.reduce((a, b) => (b.value > a.value ? b : a), bestOwn);
  const gains: SpeedGain[] = [];
  if (bestOwn.value > raw && bestOwn.sc.condition) gains.push({ condition: bestOwn.sc.condition, source: bestOwn.sc.source ?? '', gain: bestOwn.value - raw });
  if (bestTotal !== bestOwn && bestTotal.sc.condition) gains.push({ condition: bestTotal.sc.condition, source: bestTotal.sc.source ?? '', gain: bestTotal.value - bestOwn.value, ...(bestTotal.sc.by ? { by: bestTotal.sc.by } : {}) });
  // Ogni controllo da solo sopra il meglio del membro (anche quelli che non vincono), per la scheda
  const controlOptions: SpeedGain[] = [];
  for (const c of controls) {
    const gain = c.value - bestOwn.value;
    if (gain <= 0 || !c.sc.condition) continue;
    const found = controlOptions.find(o => o.condition === c.sc.condition && o.source === c.sc.source);
    if (found) found.gain = Math.max(found.gain, gain);
    else controlOptions.push({ condition: c.sc.condition, source: c.sc.source ?? '', gain, ...(c.sc.by ? { by: c.sc.by } : {}) });
  }
  const cells: SpeedCell[] = pool.map((r, i) => ({
    species: r.species, speed: r.value, scarf: r.scarf, booster: !!r.booster, webImmune: !!r.webImmune, itemShare: r.itemShare, weight: weights[i],
  }));
  return { species: species.name, speed, raw, gains, own: bestOwn.value, total: bestTotal.value, controlOptions, cells };
}

/** Media semplice dei membri (2026-12-21: anche i tank contano come gli altri). */
function mean(list: MemberSpeed[], pick: (m: MemberSpeed) => number): number {
  return list.length ? list.reduce((acc, m) => acc + pick(m), 0) / list.length : 0;
}

/** La condizione di controllo che dà una mossa (null se non ne dà). */
function controlConditionOf(id: string): SpeedCondition | null {
  if (id === 'stickyweb') return 'web';
  if (id === 'trickroom') return 'trickroom';
  if (id === 'tailwind') return 'tailwind';
  return null;
}

export interface TeamSpeed {
  /** L'area: la media dei membri col controllo del team. */
  value: number;
  /** Velocità: ogni membro da solo (pura, setup, meteo, Booster, Unburden). */
  speed: number;
  /** Controllo velocità: i punti che Web, Trick Room e Tailwind aggiungono alla Velocità (l'area meno la Velocità). */
  control: number;
  /** Chi porta il controllo: la mossa, quanti compagni aiuta e quanti punti aggiunge da sola. */
  sources: ControlSource[];
  members: MemberSpeed[];
}

interface ControlSource {
  condition: SpeedCondition;
  move: string;
  by: string[];
  helped: number;
  plus: number;
}

/** Velocità del team: quanti Pokémon supera ogni membro da solo, e quanti in più grazie al controllo del team. */
export function teamSpeedArea(team: TeamSet[], data: EngineData): TeamSpeed {
  const list = team.map(set => memberSpeed(set, team, data)).filter((m): m is MemberSpeed => m !== null);
  if (!list.length) return { value: 0, speed: 0, control: 0, sources: [], members: [] };
  const value = teamSpeedOf(list, m => m.total);
  const speed = teamSpeedOf(list, m => m.own);
  // Ogni mossa di controllo che il team porta, anche se non aiuta nessuno (Trick Room in un team veloce):
  // quanti compagni ne guadagnano e quanti punti aggiunge da sola alla Velocità
  const moves = new Map<string, { condition: SpeedCondition; move: string; by: string[] }>();
  for (const member of team) {
    for (const name of member.moves) {
      const move = getMove(name);
      const condition = move && controlConditionOf(move.id);
      if (!move || !condition) continue;
      const key = `${condition}|${move.name}`;
      const holder = battleSpecies(member)?.name ?? member.species;
      const entry = moves.get(key);
      if (entry) { if (!entry.by.includes(holder)) entry.by.push(holder); } else moves.set(key, { condition, move: move.name, by: [holder] });
    }
  }
  const sources = [...moves.values()].map(src => {
    const gainOf = (m: MemberSpeed) => m.controlOptions.find(g => g.condition === src.condition && g.source === src.move)?.gain ?? 0;
    return {
      ...src,
      helped: list.filter(m => gainOf(m) > 0).length,
      plus: teamSpeedOf(list, m => Math.min(1, m.own + gainOf(m))) - speed,
    };
  }).sort((a, b) => b.plus - a.plus);
  return { value, speed, control: value - speed, sources, members: list };
}
