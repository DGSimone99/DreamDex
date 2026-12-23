import { distinctPool } from './coverage';
import { FIRST_HIT_ABILITIES, hitRange, recordingHits, setKey, standardHit, type FieldCondition, type Hit, type PctRange, type Target } from './damage';
import type { EngineData } from './data';
import { PINCH_HEAL_BERRIES, RESIST_BERRIES } from './clashRules';
import { holdPlay, type HoldInput } from './defensePlan';
import { depthOf, mean } from './depth';
import { battleAbility, battleSpecies, getMove, toID } from './dex';
import { DEFAULT_FORMAT } from './format';
import { hitRules } from './formatRules';
import { pokedexOf } from './formats';
import { choiceLocked } from './lockedMoves';
import { metaHoldOf } from './metaHold';
import { softScore } from './scale';
import type { TeamSet } from './sets';
import { healOf, passiveTick, regenOf, wishOf } from './sustain';
import { SCREEN_CUT, screenPlans, screenTurns, turnFields, type FieldPlan, type ScreenPlan } from './teamField';
import { TYPES } from './types';

/** Mosse di potenziamento difensivo e gli aumenti che i dati non descrivono (Stockpile, Curse). */
const DEFENSIVE_SETUP = new Set(['irondefense', 'acidarmor', 'barrier', 'cottonguard', 'cosmicpower', 'stockpile', 'defendorder', 'bulkup', 'coil', 'curse',
  'calmmind', 'amnesia', 'quiverdance', 'geomancy', 'shelter', 'victorydance', 'noretreat', 'clangoroussoul', 'takeheart'].map(toID));
const DEFENSIVE_EXTRA: Record<string, { def?: number; spd?: number }> = { stockpile: { def: 1, spd: 1 }, curse: { def: 1 } };

/** La mossa di potenziamento difensivo più forte del set (per Dif. + Dif. Speciale), dopo un uso. */
export function defensiveSetup(set: TeamSet): { move: string; boosts: { def: number; spd: number } } | null {
  const ghost = (battleSpecies(set)?.types as readonly string[] | undefined)?.includes('Ghost');
  let best: { move: string; boosts: { def: number; spd: number } } | null = null;
  let bestSum = 0;
  for (const name of set.moves) {
    const move = getMove(name);
    if (!move || move.category !== 'Status' || !DEFENSIVE_SETUP.has(move.id)) continue;
    if (move.id === 'curse' && ghost) continue;
    const own = DEFENSIVE_EXTRA[move.id] ?? (move.target === 'self' ? move.boosts : undefined);
    if (!own) continue;
    const boosts = { def: Math.max(0, own.def ?? 0), spd: Math.max(0, own.spd ?? 0) };
    const sum = boosts.def + boosts.spd;
    if (sum > bestSum) { best = { move: move.name, boosts }; bestSum = sum; }
  }
  return best;
}

/** Un membro, solo informazione: il voto è del team. */
interface MemberDefense {
  species: string;
  /** Quota (0–100) dei 36 colpi di tipo che regge: quattro colpi o più 1, tre a metà. */
  hold: number;
  /** Quota (0–100, pesata per uso) delle minacce del meta che regge, per il bonus pivot (metaHold.ts); null senza meta. */
  metaHold: number | null;
  /** La media dei 36 crediti (la vita che resta contro i colpi fisici e speciali), 0–100. */
  value: number;
}

const dummies = new Map<string, Target>();

/**
 * L'attaccante finto della Coverage di tipi: un attaccante forte del tipo del colpo, con l'Attacco (o l'Attacco Speciale)
 * medio del quarto più forte dei completamente evoluti di quel tipo nel Pokédex del formato; le altre statistiche 100, 252 EV e natura che lo alza,
 * nessuno strumento né abilità che conti, del tipo del colpo (STAB per tutti allo stesso modo).
 */
export function dummyAttacker(data: EngineData, side: 'atk' | 'spa', type: string): Target {
  const format = { ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' };
  const key = `${pokedexOf(format)}|${side}|${type}`;
  let dummy = dummies.get(key);
  if (dummy) return dummy;
  const values = distinctPool(format).filter(s => (s.types as string[]).includes(type)).map(s => s.baseStats[side]).sort((a, b) => b - a);
  const top = values.slice(0, Math.max(1, Math.ceil(values.length / 4)));
  const stat = Math.round(top.reduce((a, b) => a + b, 0) / top.length);
  dummy = {
    species: 'Mew', item: '', ability: 'Synchronize', moves: [], nature: side === 'atk' ? 'Adamant' : 'Modest',
    evs: { [side]: 252 }, types: [type], baseStats: { [side]: stat },
  };
  dummies.set(key, dummy);
  return dummy;
}

/** L'Attacco e l'Attacco Speciale base dell'attaccante finto di un tipo nel formato: quelli di `dummyAttacker` (per la guida). */
export function dummyStats(formatId: EngineData['formatId'], type: string): { atk: number; spa: number } {
  const data: EngineData = { stats: null, sets: null, formatId };
  return { atk: dummyAttacker(data, 'atk', type).baseStats?.atk ?? 0, spa: dummyAttacker(data, 'spa', type).baseStats?.spa ?? 0 };
}

/** Quanti colpi regge: KO, 2HKO, 3HKO, 4 o più. */
export type HoldBand = 'ohko' | 'two' | 'three' | 'four';
/** Le fasce dalla peggiore; la prima è di chi cade al primo colpo (HoldPlay.ko 1), l'ultima di chi resta in piedi. */
const BANDS: HoldBand[] = ['ohko', 'two', 'three', 'four'];
/** La fascia da un danno solo, senza giocare i turni. */
export const holdBand = (x: number): HoldBand => (x >= 1 ? 'ohko' : x >= 1 / 2 ? 'two' : x >= 1 / 3 ? 'three' : 'four');
/** Regge: resta in piedi dopo due colpi. */
export const stands = (band: HoldBand | undefined): boolean => band === 'three' || band === 'four';
/** Quanto vale ogni fascia nella quota dei colpi retti (MemberDefense.hold). */
const BAND_SHARE: Record<HoldBand, number> = { ohko: 0, two: 0, three: 0.5, four: 1 };

/**
 * I colpi di tipo sul membro, 36 voci: per ogni tipo prima il colpo fisico poi lo speciale. `credits` i crediti del voto (la
 * vita che resta in media, con gli schermi del team); senza schermi `held` il danno del primo colpo da mostrare, al massimo 1; `bands` in
 * quanti colpi cade nei tre turni; `ranges` la forbice dei tiri dietro `held` (hitRange: null se non è un colpo solo).
 */
interface TypedHits { held: number[]; credits: number[]; bands: HoldBand[]; ranges: (PctRange | null)[] }
const typedCache = new Map<string, TypedHits>();
const TYPED_LIMIT = 5000;

/** I colpi di tipo sul membro nel team; in memoria per contenuto del set, formato e campo che il team gli porta. */
export function typedHits(member: TeamSet, data: EngineData, team: TeamSet[] = [member]): TypedHits {
  const fields = turnFields(member, team, data);
  const screens = screenPlans(member, team, data), busy = screenTurns(member, team);
  const key = `${setKey(member)}|${data.formatId ?? 'ou'}|${JSON.stringify([fields, screens, busy])}`;
  const found = typedCache.get(key);
  if (found && !recordingHits()) return found;
  if (typedCache.size >= TYPED_LIMIT) typedCache.clear();
  const value = playHits(member, data, fields, screens, busy);
  typedCache.set(key, value);
  return value;
}

/** Quanto cura la bacca sotto metà PS: Sitrus un quarto, quelle da un terzo solo con Gluttony (senza, scattano a un quarto). */
const berryOf = (item: string, ability: string): number =>
  (item === 'sitrusberry' ? 0.25 : PINCH_HEAL_BERRIES.has(item) && ability === 'gluttony' ? 1 / 3 : 0);
/** Alzano la statistica più alta contando gli aumenti: una danza su una difesa può spostarle sull'altra. */
const HIGHEST_STAT = new Set(['protosynthesis', 'quarkdrive']);

/**
 * Ogni colpo si gioca su tre turni (defensePlan.ts), sul campo di ogni turno (turnFields) e con gli schermi del team
 * (screenPlans; `busy`: i turni che il membro passa a metterli). Le fasce e i danni mostrati restano senza schermi.
 * Multiscale vale solo a PS pieni, bacca che dimezza e Air Balloon solo al primo colpo.
 */
function playHits(member: TeamSet, data: EngineData, fields: FieldPlan[], screens: ScreenPlan[], busy: number): TypedHits {
  const dance = defensiveSetup(member)?.boosts ?? null;
  const ability = toID(battleAbility(member)), item = toID(member.item);
  const balloon = item === 'airballoon', multiscale = FIRST_HIT_ABILITIES.has(ability);
  const berry = berryOf(item, ability);
  // Rest una volta sola: dopo dorme. Con la Choice anche le altre: resta bloccato sulla cura e deve uscire
  const healUses = choiceLocked(member) || member.moves.some(m => toID(m) === 'rest') ? 1 : 2;
  const wish = wishOf(member), regen = regenOf(member);
  // Il membro a PS pieni e ferito, con lo strumento e senza: pronti una volta sola per tutti i colpi
  const states = (set: Target) => ({ full: set, hurt: multiscale ? { ...set, noFirstHit: true } : set });
  const kept = states(member), bare = states({ ...member, item: '' });
  const cut = hitRules(data).doubles ? SCREEN_CUT.doubles : SCREEN_CUT.singles;
  // Chi mette il meteo con una mossa ci passa il primo turno: niente cura né danza
  const plans = fields.map(({ turns, sets }) => turns.map((now, k) => ({ field: now, heal: healOf(member, now), tick: passiveTick(member, now), busy: sets && k === 0 })));
  // Gli schermi prendono già i primi turni: con quelli il meteo non lo mette
  const screenable = busy ? plans.filter((_, i) => !fields[i].sets) : plans;
  const out: TypedHits = { held: [], credits: [], bands: [], ranges: [] };
  for (const type of TYPES) {
    const oneUse = RESIST_BERRIES[item] === type;
    const sides = (['Physical', 'Special'] as const).map(category => {
      const physical = category === 'Physical';
      const attacker = dummyAttacker(data, physical ? 'atk' : 'spa', type);
      const seen = new Map<string, Hit | null>();
      const hitOn = (field: FieldCondition[], dances: number, full: boolean, first: boolean): Hit | null => {
        if (balloon && first && type === 'Ground') return null;
        const key = `${field.join()}|${dances}|${full && multiscale}|${first && oneUse}`;
        let hit = seen.get(key);
        if (hit === undefined) {
          const targetBoosts = dances && dance ? { def: Math.min(6, dances * dance.def), spd: Math.min(6, dances * dance.spd) } : undefined;
          const target = (balloon || (oneUse && !first) ? bare : kept)[full ? 'full' : 'hurt'];
          hit = standardHit(attacker, target, category, { moveType: type, targetBoosts, conditions: field, firstHitShare: 1 });
          seen.set(key, hit);
        }
        return hit;
      };
      // La danza si prova solo dal lato che alza
      const hasDance = !!dance && (dance[physical ? 'def' : 'spd'] > 0 || HIGHEST_STAT.has(ability));
      const damageOf: HoldInput['hit'] = (now, dances, full, first) => hitOn(now, dances, full, first)?.expected ?? 0;
      const plays = plans.map(turns => ({
        turns, ...holdPlay({ turns, hasDance, berry, healUses, wish, regen, hit: damageOf }),
      }));
      const best = plays.reduce((a, b) => (b.credit > a.credit ? b : a));
      // Con gli schermi il credito si gioca di nuovo; con due ordini possibili la media
      const screened = screens.map(plan => Math.max(...screenable.map(turns => holdPlay({
        turns: turns.map((now, k) => ({ ...now, cut: plan[physical ? 0 : 1][k] ? cut : 1, busy: now.busy || k < busy })), hasDance, berry, healUses, wish, regen, hit: damageOf,
      }).credit)));
      // Da mostrare il primo colpo; col Palloncino la Terra a palloncino scoppiato (il primo fa sempre 0)
      const shown = hitOn(best.turns[0].field, 0, true, !(balloon && type === 'Ground'));
      return { credit: screened.length ? mean(screened) : best.credit, ko: Math.max(...plays.map(p => p.ko)), held: Math.min(1, shown?.expected ?? 0), range: hitRange(shown) };
    });
    for (const { credit, held, ko, range } of sides) { out.credits.push(credit); out.held.push(held); out.bands.push(BANDS[ko - 1]); out.ranges.push(range); }
  }
  return out;
}

interface TypeHoldRow {
  type: string;
  /** Copertura del tipo (0–100): i crediti dei membri coi pesi 70/20/10, media dei due lati. */
  level: number;
  /** Chi regge del tutto i due lati: resta in piedi dopo tre colpi. */
  heldBy: string[];
}

/** La casella di un membro su un tipo: il danno % dei due lati e del peggiore, e in quanti colpi cade. */
export interface TypeCell { pct: number; physical: number; special: number; band: HoldBand; physicalBand: HoldBand; specialBand: HoldBand }

export interface TeamDefense {
  /** La Coverage tipi. Il confronto coi Pokémon del meta è l'area Meta. */
  value: number;
  /** `weak`: i tipi scoperti, dove su un lato (fisico o speciale) nessuno resta in piedi dopo due colpi. */
  coverageTypes: { value: number; weak: string[]; rows: TypeHoldRow[] };
  members: MemberDefense[];
  /**
   * Per ogni membro (ordine di `members`) e tipo (ordine di TYPES): danno % del lato peggiore e dei due lati; `credits` i 36
   * crediti del voto (per ogni tipo fisico e speciale). `ranges`, casella per casella come `cells`: la forbice dei tiri (in % dei PS) del colpo dietro il
   * numero; `range` è quella del lato del `pct`. Null senza colpo (immune) o quando non è un colpo solo.
   */
  typed: { species: string; cells: TypeCell[]; credits: number[];
    ranges: { range: PctRange | null; physicalRange: PctRange | null; specialRange: PctRange | null }[] }[];
}

/** Le caselle di un membro, tipo per tipo. */
function cellsOf(species: string, { held, bands, ranges, credits }: TypedHits): TeamDefense['typed'][number] {
  const sides = TYPES.map((_, i) => ({ p: held[2 * i], s: held[2 * i + 1], at: 2 * i }));
  return {
    species, credits,
    cells: sides.map(({ p, s, at }) => {
      const [physicalBand, specialBand] = [bands[at], bands[at + 1]];
      const band = BANDS[Math.min(BANDS.indexOf(physicalBand), BANDS.indexOf(specialBand))];
      return { pct: Math.floor(100 * Math.max(p, s)), physical: Math.floor(100 * p), special: Math.floor(100 * s), band, physicalBand, specialBand };
    }),
    ranges: sides.map(({ p, s, at }) => ({ range: ranges[p >= s ? at : at + 1], physicalRange: ranges[at], specialRange: ranges[at + 1] })),
  };
}

/**
 * Difesa del team: per ognuno dei 18 tipi, separati il lato fisico e lo speciale (2026-12-22: il muro fisico e quello speciale
 * si completano), il credito dei membri (la vita che resta nei tre turni) coi pesi 70/20/10 dal migliore, poi la media.
 */
export function teamDefense(team: TeamSet[], data: EngineData): TeamDefense {
  const known = team.flatMap(set => {
    const species = battleSpecies(set)?.name;
    return species ? [{ set, species, hits: typedHits(set, data, team) }] : [];
  });
  const levels = TYPES.map((_, i) => mean([0, 1].map(side => depthOf(known.map(m => m.hits.credits[2 * i + side])))));
  const value = known.length ? softScore(mean(levels)) : 0;
  return {
    value,
    coverageTypes: {
      value,
      weak: TYPES.filter((_, i) => [0, 1].some(side => !known.some(m => stands(m.hits.bands[2 * i + side])))),
      rows: TYPES.map((type, i) => ({
        type, level: Math.round(100 * levels[i]),
        heldBy: known.filter(m => [0, 1].every(side => m.hits.bands[2 * i + side] === 'four')).map(m => m.species),
      })),
    },
    members: known.map(({ set, species, hits }) => ({
      species, hold: Math.round(100 * mean(hits.bands.map(b => BAND_SHARE[b]))), metaHold: metaHoldOf(set, data, team), value: Math.round(100 * mean(hits.credits)),
    })),
    typed: known.map(m => cellsOf(m.species, m.hits)),
  };
}
