import type { EngineData } from './data';
import { battleAbility, battleSpecies, dex, getMove, movePriority, toID } from './dex';
import { hitRules } from './formatRules';
import type { TeamSet } from './sets';
import { paradoxSpeedBoost, type SpeedRival } from './speed';
import { TERRAIN_SOURCES, WEATHER_SOURCES } from './types';

/**
 * Velocità in tre turni (2026-12-21, regole dell'utente): la velocità del membro in ognuno dei primi tre turni, per ogni
 * modo in cui può arrivarci. Niente quote: una condizione conta nei turni in cui c'è davvero.
 */
export const SPEED_TURNS = 3;

/** Le condizioni che fanno muovere prima (la priorità d'attacco e la paralisi non ci sono più: le gioca il Meta). */
export type SpeedCondition = 'setup' | 'weather' | 'booster' | 'unburden' | 'web' | 'trickroom' | 'tailwind';

/** Le condizioni che porta il team (il controllo); le altre sono del membro stesso. */
export const CONTROL_CONDITIONS: SpeedCondition[] = ['web', 'trickroom', 'tailwind'];

export interface TurnState {
  /** Quanto è moltiplicata la velocità del membro in quel turno. */
  factor: number;
  /** Trick Room attivo: muove prima il più lento. */
  room: boolean;
  /** Muove dopo tutti (Trick Room usato in quel turno, Lagging Tail, Full Incense, Stall). */
  last: boolean;
}

export interface SpeedScenario {
  /** La condizione che dà di più in questo modo di giocare (null: nessuna). */
  condition: SpeedCondition | null;
  /** La mossa, l'abilità o lo strumento. */
  source: string | null;
  /** Per il controllo del team: chi porta la mossa. */
  by?: string[];
  turns: TurnState[];
  /** Sticky Web: quanto è moltiplicata la velocità di un rivale. */
  rivalFactor?: (rival: SpeedRival) => number;
}

/** Mosse che alzano la Velocità di uno stadio o di due (Geomancy solo con la Power Herb). */
export const SETUP_PLUS_ONE = new Set(['dragondance', 'quiverdance', 'victorydance', 'tidyup', 'trailblaze', 'flamecharge', 'rapidspin', 'aquastep', 'esperwing', 'scaleshot', 'clangoroussoul', 'noretreat']);
export const SETUP_PLUS_TWO = new Set(['shellsmash', 'agility', 'rockpolish', 'autotomize', 'shiftgear', 'geomancy', 'filletaway']);
/** Abilità che raddoppiano la velocità col meteo o il campo giusto. */
export const WEATHER_SPEED: Record<string, { weather?: string; terrain?: string }> = {
  swiftswim: { weather: 'rain' }, chlorophyll: { weather: 'sun' }, sandrush: { weather: 'sand' }, slushrush: { weather: 'snow' },
  surgesurfer: { terrain: 'electric' },
};
/** Protosynthesis e Quark Drive: Velocità ×1,5 quando è la statistica più alta. */
export const PARADOX_SPEED = 1.5;

/** Le rocce che allungano meteo e terreni (8 turni invece di 5). */
const ROCK: Record<string, string> = { sun: 'heatrock', rain: 'damprock', sand: 'smoothrock', snow: 'icyrock', electric: 'terrainextender', grassy: 'terrainextender', misty: 'terrainextender', psychic: 'terrainextender' };
/** I semi che si consumano entrando, col campo che li fa scattare. */
const SEED_TERRAIN: Record<string, string> = { electricseed: 'electric', grassyseed: 'grassy', mistyseed: 'misty', psychicseed: 'psychic' };
const LAST_ITEMS = new Set(['laggingtail', 'fullincense']);
/** Sticky Web non rallenta chi ne è immune (vedi isWebImmune). */
const WEB_SLOW = 2 / 3;

const name = (set: TeamSet) => battleSpecies(set)?.name ?? set.species;
const moveIds = (set: TeamSet) => set.moves.map(toID);
const has = (set: TeamSet, id: string) => moveIds(set).includes(id);
/** Una mossa di stato che parte prima (Prankster; Gale Wings per le mosse Volante). */
const fastStatus = (set: TeamSet, id: string) => {
  const move = getMove(id);
  if (!move) return false;
  return movePriority(set, move) > 0 || (toID(battleAbility(set)) === 'prankster' && move.category === 'Status');
};

/** Un meteo o terreno che il membro può avere: in quali turni c'è e se costa il suo turno 1. */
interface FieldTurns { field: string; on: boolean[]; ownMove: boolean; source: string }

/** I meteo e i terreni che il team può dare al membro, turno per turno (regole dell'utente 2026-12-21). */
function fieldOptions(set: TeamSet, team: TeamSet[], doubles: boolean): FieldTurns[] {
  const out: FieldTurns[] = [];
  const all = (on: boolean) => Array<boolean>(SPEED_TURNS).fill(on);
  const fieldOf = (id: string) => WEATHER_SOURCES[id] ?? TERRAIN_SOURCES[id] ?? null;
  const ability = toID(battleAbility(set));
  if (fieldOf(ability)) out.push({ field: fieldOf(ability)!, on: all(true), ownMove: false, source: battleAbility(set) });
  for (const id of moveIds(set)) if (fieldOf(id)) out.push({ field: fieldOf(id)!, on: [false, true, true], ownMove: true, source: getMove(id)?.name ?? id });
  for (const mate of team) {
    if (mate === set) continue;
    const rock = (field: string) => toID(mate.item) === ROCK[field];
    const mateAbility = toID(battleAbility(mate));
    const byAbility = fieldOf(mateAbility);
    if (byAbility) out.push({ field: byAbility, on: doubles || rock(byAbility) ? all(true) : [true, false, false], ownMove: false, source: battleAbility(mate) });
    for (const id of moveIds(mate)) {
      const field = fieldOf(id);
      if (!field) continue;
      const on = doubles ? (fastStatus(mate, id) ? all(true) : [false, true, true]) : rock(field) ? all(true) : [true, false, false];
      out.push({ field, on, ownMove: false, source: getMove(id)?.name ?? id });
    }
  }
  return out;
}

/**
 * Unburden nel team (per la scheda e le prove del Meta): null se lo strumento non si consuma per scelta del membro;
 * `atOnce` se vale già dal turno 1 (il seme col suo campo in squadra).
 */
export function unburdenIn(set: TeamSet, team: TeamSet[]): { atOnce: boolean } | null {
  const u = unburdenTurns(set, fieldOptions(set, team, false));
  return u && { atOnce: u.on[0] };
}

/** Unburden: lo strumento che il membro consuma per scelta sua, e da quale turno vale. */
function unburdenTurns(set: TeamSet, fields: FieldTurns[]): { on: boolean[]; viaSetup: boolean } | null {
  if (toID(battleAbility(set)) !== 'unburden') return null;
  const item = toID(set.item);
  const data = dex.items.get(set.item);
  const moves = set.moves.map(m => getMove(m)).filter((m): m is NonNullable<typeof m> => !!m);
  const seed = SEED_TERRAIN[item];
  if (seed) return fields.some(f => f.field === seed && f.on[0] && !f.ownMove) ? { on: [true, true, true], viaSetup: false } : null;
  const later = (viaSetup = false) => ({ on: [false, true, true], viaSetup });
  if (item === 'powerherb' && moves.some(m => m.flags.charge)) return later();
  if (item === 'whiteherb') {
    const drop = moves.find(m => Object.values(m.self?.boosts ?? m.boosts ?? {}).some(v => (v ?? 0) < 0) && (m.self?.boosts || m.target === 'self'));
    if (drop) return later(SETUP_PLUS_ONE.has(drop.id) || SETUP_PLUS_TWO.has(drop.id));
  }
  if (item === 'throatspray' && moves.some(m => m.flags.sound)) return later();
  if (data.exists && data.isGem && moves.some(m => m.category !== 'Status' && m.type === data.name.replace(/ Gem$/, ''))) return later();
  return null;
}

/** La danza che alza la Velocità del membro: +2 se ne ha una (Geomancy solo con la Power Herb), se no +1. */
export function speedDance(set: TeamSet): { stages: 1 | 2; source: string } | null {
  const powerHerb = toID(set.item) === 'powerherb';
  const plusTwo = set.moves.find(m => SETUP_PLUS_TWO.has(toID(m)) && (toID(m) !== 'geomancy' || powerHerb));
  const plusOne = set.moves.find(m => SETUP_PLUS_ONE.has(toID(m)));
  const pick = plusTwo ?? plusOne;
  return pick ? { stages: plusTwo ? 2 : 1, source: getMove(pick)?.name ?? pick } : null;
}

/**
 * I modi in cui il membro arriva nei tre turni. `own`: da solo (sempre almeno uno: quello senza scelte); `control`: col
 * controllo del team (Tailwind, Trick Room, Sticky Web) sopra ognuno dei suoi. Il voto prende il migliore.
 */
export function speedScenarios(set: TeamSet, team: TeamSet[], data: EngineData): { own: SpeedScenario[]; control: SpeedScenario[] } {
  const doubles = !!hitRules(data).doubles;
  const ability = toID(battleAbility(set));
  const item = toID(set.item);
  const fields = fieldOptions(set, team, doubles);
  const ones = () => Array<number>(SPEED_TURNS).fill(1);

  // Ciò che il membro ha sempre: Speed Boost, Booster, meteo/campo che non costa un turno, Unburden col seme, Iron Ball, Slow Start
  const stages = ones().map((_, t) => (ability === 'speedboost' ? t : 0));
  const base = ones();
  const lastAlways = LAST_ITEMS.has(item) || ability === 'stall';
  if (item === 'ironball') base.forEach((_, t) => (base[t] *= 0.5));
  if (ability === 'slowstart') base.forEach((_, t) => (base[t] *= 0.5));

  /** Il meglio che un meteo/campo dà nei turni (fra quelli che non costano il turno, o anche il proprio Rain Dance). */
  const fieldOn = (need: string, withOwnMove: boolean) => {
    const list = fields.filter(f => f.field === need && (withOwnMove || !f.ownMove));
    const on = [0, 1, 2].map(t => list.some(f => f.on[t]));
    const source = list.find(f => !f.ownMove)?.source ?? list[0]?.source ?? null;
    return { on, source, any: on.some(Boolean) };
  };
  const needs = WEATHER_SPEED[ability];
  const needField = needs ? (needs.weather ?? needs.terrain)! : null;
  const boosterItem = item === 'boosterenergy' && paradoxSpeedBoost(set);
  const paradoxField = !boosterItem && paradoxSpeedBoost(set) ? (ability === 'protosynthesis' ? 'sun' : ability === 'quarkdrive' ? 'electric' : null) : null;
  const unburden = unburdenTurns(set, fields);

  const dance = speedDance(set);

  /** Un modo di giocare da solo: con la danza al turno 1, col proprio meteo da mossa al turno 1, o nessuna scelta. */
  const play = (choice: 'none' | 'dance' | 'ownField' | 'unburden'): SpeedScenario | null => {
    const factor = [...base];
    const st = [...stages];
    const gains: [SpeedCondition, string, number][] = [];
    const mark = (condition: SpeedCondition, source: string, before: number[]) => {
      const added = factor.reduce((acc, f, t) => acc + f - before[t], 0);
      if (added > 0) gains.push([condition, source, added]);
    };
    if (ability === 'speedboost') gains.push(['setup', battleAbility(set), 1]);
    if (choice === 'dance' || (choice === 'unburden' && unburden?.viaSetup)) { if (!dance) return null; for (let t = 1; t < SPEED_TURNS; t++) st[t] += dance.stages; }
    st.forEach((s, t) => (factor[t] *= (2 + Math.min(6, s)) / 2));
    if (choice === 'dance') gains.push(['setup', dance!.source, 1]);
    const withOwn = choice === 'ownField';
    if (needField) {
      const f = fieldOn(needField, withOwn);
      const before = [...factor];
      f.on.forEach((on, t) => { if (on) factor[t] *= 2; });
      mark('weather', battleAbility(set), before);
    }
    if (boosterItem) { const before = [...factor]; factor.forEach((_, t) => (factor[t] *= PARADOX_SPEED)); mark('booster', 'Booster Energy', before); }
    if (paradoxField) {
      const f = fieldOn(paradoxField, withOwn);
      const before = [...factor];
      f.on.forEach((on, t) => { if (on) factor[t] *= PARADOX_SPEED; });
      mark('booster', battleAbility(set), before);
    }
    if (unburden && (unburden.on[0] || choice === 'unburden')) {
      const before = [...factor];
      unburden.on.forEach((on, t) => { if (on) factor[t] *= 2; });
      mark('unburden', battleAbility(set), before);
    }
    if (withOwn && !gains.some(g => g[0] === 'weather' || g[0] === 'booster')) return null;
    const top = [...gains].sort((a, b) => b[2] - a[2])[0];
    const condition = choice === 'dance' ? 'setup' : choice === 'unburden' ? 'unburden' : withOwn ? 'weather' : top?.[0] ?? null;
    const source = choice === 'dance' ? dance!.source : condition ? gains.find(g => g[0] === condition)?.[1] ?? null : null;
    return { condition, source, turns: factor.map(f => ({ factor: f, room: false, last: lastAlways })) };
  };
  const ownList: (SpeedScenario & { busy?: boolean })[] = [];
  const none = play('none')!;
  ownList.push(none);
  const danced = dance ? play('dance') : null;
  if (danced) ownList.push({ ...danced, busy: true });
  if ((needField && fields.some(f => f.ownMove && f.field === needField)) || (paradoxField && fields.some(f => f.ownMove && f.field === paradoxField))) {
    const own = play('ownField');
    if (own) ownList.push({ ...own, busy: true });
  }
  if (unburden && !unburden.on[0]) { const u = play('unburden'); if (u) ownList.push({ ...u, busy: true }); }

  // Il controllo del team sopra ogni modo del membro: Tailwind, Trick Room, Sticky Web (anche insieme a uno dei primi due)
  const holders = (id: string) => team.filter(m => has(m, id));
  const control: SpeedScenario[] = [];
  const webBy = holders('stickyweb');
  const web = webBy.length ? (r: SpeedRival) => (r.webImmune ? 1 : WEB_SLOW) : undefined;
  const label = (id: string) => getMove(id)?.name ?? id;
  for (const o of ownList) {
    const variants: SpeedScenario[] = [];
    for (const mate of holders('tailwind')) {
      const self = mate === set;
      if (self && o.busy) continue;
      const on = self ? [false, true, true] : doubles ? (fastStatus(mate, 'tailwind') ? [true, true, true] : [false, true, true]) : [true, false, false];
      variants.push({ condition: 'tailwind', source: label('tailwind'), by: holders('tailwind').map(name), turns: o.turns.map((t, i) => ({ ...t, factor: t.factor * (on[i] ? 2 : 1) })) });
    }
    for (const mate of holders('trickroom')) {
      const self = mate === set;
      if (self && o.busy) continue;
      const room = self || doubles ? [false, true, true] : [true, false, false];
      variants.push({ condition: 'trickroom', source: label('trickroom'), by: holders('trickroom').map(name), turns: o.turns.map((t, i) => ({ ...t, room: room[i], last: t.last || (self && i === 0) })) });
    }
    for (const v of variants) {
      control.push(v);
      if (web) control.push({ ...v, rivalFactor: web });
    }
    if (web) control.push({ ...o, condition: 'web', source: label('stickyweb'), by: webBy.map(name), rivalFactor: web });
  }
  return { own: ownList.map(({ busy: _, ...s }) => s), control };
}
