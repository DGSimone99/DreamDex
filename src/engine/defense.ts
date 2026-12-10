import { usesMeta } from './analysis';
import { metaThreats } from './attackers';
import { dexPool, ownConditions } from './coverage';
import { bestHit, FIRST_HIT_SHARE, hasZMove, FIRST_HIT_SHARE_RECOVERY, hitRange, orbStatus, setKey, standardHit, type FieldCondition, type Hit, type PctRange, type Target } from './damage';
import { hitRules, metaIsSeparate } from './formatRules';
import { conditionsOf, fieldCombos, ONE_USE_SHARE, rankWeighted } from './offense';
import { DEFAULT_FORMAT } from './format';
import { pokedexOf, teraAllowed } from './formats';
import { bestAttackMultiplier, effectiveness, moveAttackMultiplier, TYPES } from './types';
import type { EngineData } from './data';
import { battleAbility, battleSpecies, getMove, toID } from './dex';
import { REMOVAL_MOVES } from './roles';
import type { TeamSet } from './sets';
import { softScore } from './scale';

/** Recupero per turno delle mosse (la migliore del set). */
const RECOVERY_MOVES: Record<string, number> = {
  recover: 0.5, roost: 0.5, slackoff: 0.5, softboiled: 0.5, milkdrink: 0.5, moonlight: 0.5, synthesis: 0.5,
  morningsun: 0.5, shoreup: 0.5, strengthsap: 0.5, healorder: 0.5, wish: 0.25, rest: 0.33,
  leechseed: 0.125, painsplit: 0.25, junglehealing: 0.25, lunarblessing: 0.25, lifedew: 0.25,
};
/** Moonlight, Synthesis, Morning Sun: due terzi col sole del team, un quarto con pioggia, sabbia o neve (2026-11-10). */
const SUN_HEAL = new Set(['moonlight', 'synthesis', 'morningsun']);
/** Recupero di Moonlight & co. e di Shore Up col meteo del team; senza meteo (o con sole e un altro meteo insieme) metà. */
export function weatherRecovery(id: string, conditions: FieldCondition[]): number | null {
  if (SUN_HEAL.has(id)) {
    const sun = conditions.includes('sun');
    const other = conditions.some(c => c === 'rain' || c === 'sand' || c === 'snow');
    return sun && !other ? 2 / 3 : other && !sun ? 0.25 : 0.5;
  }
  if (id === 'shoreup') return conditions.includes('sand') ? 2 / 3 : 0.5;
  return null;
}
/**
 * Perdita per turno delle mosse che costano PS a chi le usa, per la quota degli attacchi del set che le hanno (2026-11-10):
 * il contraccolpo (1/3 del danno fatto, come Life Orb: −10%; 1/2 −15%; 1/4 −7,5%) e le mosse che tolgono metà dei PS
 * (Steel Beam, Mind Blown, Chloroblast: −50%). Rock Head toglie il contraccolpo, Magic Guard tutto.
 */
export const RECOIL_LOSS_PER_SHARE = 0.3;
export const HALF_HP_LOSS = 0.5;
const HALF_HP_MOVES = new Set(['steelbeam', 'mindblown', 'chloroblast']);
function selfDamage(set: TeamSet, ability: string): number {
  if (ability === 'magicguard') return 0;
  const attacks = set.moves.map(getMove).filter(m => !!m && m.category !== 'Status');
  if (!attacks.length) return 0;
  const cost = (m: NonNullable<ReturnType<typeof getMove>>) => {
    if (HALF_HP_MOVES.has(m.id) || m.mindBlownRecoil) return HALF_HP_LOSS;
    if (m.recoil && ability !== 'rockhead') return RECOIL_LOSS_PER_SHARE * m.recoil[0] / m.recoil[1];
    return 0;
  };
  return attacks.reduce((acc, m) => acc + cost(m!), 0) / attacks.length;
}
/** La mossa che costa PS al set (per la colonna delle perdite), o null. */
function selfDamageMove(set: TeamSet, ability: string): string | null {
  const found = set.moves.map(getMove).find(m => !!m && m.category !== 'Status' && (HALF_HP_MOVES.has(m.id) || !!m.mindBlownRecoil || (!!m.recoil && ability !== 'rockhead')));
  return found?.name ?? null;
}
/** Le mosse d'attacco che assorbono (Drain Punch, Giga Drain, Horn Leech, Draining Kiss…): circa un ottavo per turno. */
const DRAIN_RECOVERY = 0.125;
/**
 * Quanto costa a chi attacca usare QUESTA mossa, in quota di PS: il contraccolpo (o metà dei PS) meno la cura di una
 * mossa che assorbe. Per lo scambio del Meta, dove conta la mossa usata davvero e non la media del set.
 */
export function attackSelfLoss(moveName: string, ability: string): number {
  const move = getMove(moveName);
  if (!move || move.category === 'Status') return 0;
  const recoil = ability === 'magicguard' ? 0
    : HALF_HP_MOVES.has(move.id) || move.mindBlownRecoil ? HALF_HP_LOSS
      : move.recoil && ability !== 'rockhead' ? RECOIL_LOSS_PER_SHARE * move.recoil[0] / move.recoil[1] : 0;
  return recoil - (move.drain ? DRAIN_RECOVERY : 0);
}
/** Abilità che curano solo col meteo del team: Rain Dish e Dry Skin con la pioggia, Ice Body con la neve. */
const WEATHER_HEAL: Record<string, { condition: FieldCondition; heal: number }> = {
  raindish: { condition: 'rain', heal: 0.0625 }, dryskin: { condition: 'rain', heal: 0.125 }, icebody: { condition: 'snow', heal: 0.0625 },
};
/** Cura di Grassy Terrain e danno della sabbia a turno. */
const FIELD_TICK = 0.0625;
/** Abilità che non prendono danno dalla sabbia. */
const SAND_PROOF = new Set(['sandveil', 'sandrush', 'sandforce', 'overcoat']);
/** Recupero dell'abilità e dello strumento. */
const RECOVERY_ABILITIES: Record<string, number> = { regenerator: 0.33, poisonheal: 0.125 };
const RECOVERY_ITEMS: Record<string, number> = { leftovers: 0.0625, blacksludge: 0.0625 };
/** Stealth Rock all'ingresso: 1/8 dei PS per l'efficacia della Roccia. */
const STEALTH_ROCK = 0.125;
/** Con chi toglie gli hazard nel team la Stealth Rock pesa metà: le rocce si prendono comunque prima della rimozione. */
const ROCKS_WITH_REMOVAL = 0.5;
/**
 * Quanto toglie lo strumento del membro, come quota dei PS: Life Orb a ogni attacco, il bruciore di Flame Orb a ogni turno,
 * il veleno grave di Toxic Orb come media dei primi tre turni (1/16, 2/16, 3/16), Sticky Barb, Black Sludge su chi non è Veleno.
 */
const ITEM_LOSSES: Record<string, number> = { lifeorb: 0.1, flameorb: 0.0625, toxicorb: 0.125, stickybarb: 0.0625, blacksludge: 0.125 };
/**
 * Il recupero vale metà se il membro regge meno del 35% dei 36 colpi di tipo (pieno 1, a metà 0,5): un Pokémon con
 * Recover non è un muro se non regge i colpi. Con l'attaccante forte i muri veri stanno sopra (Toxapex 64%, Slowbro 43%,
 * Blissey 51%), gli attaccanti sotto (Garchomp 22%, Alakazam 3%).
 */
export const RECOVERY_HOLD = 0.35;
/** Recupero netto per turno che vale 100 nella sottoscheda Recupero. */
export const SUSTAIN_FULL = 0.5;

/** Le voci del Recupero, per turno in quota dei PS: il recupero (già dimezzato se serve) e le perdite. */
export interface SustainParts {
  /** Mossa, abilità e strumento che curano (la mossa migliore sola). */
  sources: string[];
  recovery: number;
  /** Il recupero vale metà: il membro regge meno del 35% dei colpi di tipo. */
  halved: boolean;
  rocks: number;
  /** Chi toglie gli hazard nel team ("Defog (Corviknight)"): la Stealth Rock è già dimezzata. */
  rocksHalvedBy: string | null;
  /** Quanto toglie lo strumento (Life Orb, Flame Orb, Toxic Orb…) e quale. */
  itemLoss: number;
  itemLossFrom: string | null;
  /** Fonte per fonte (solo da mostrare): quanto cura ognuna (già ridotto se il recupero conta meno) e quanto toglie ognuna delle perdite che non sono Stealth Rock. */
  gains: { source: string; heal: number }[];
  losses: { source: string; loss: number }[];
}

/** Il primo membro del team con una mossa che toglie gli hazard, come "Defog (Corviknight)"; senza, chi ha Magic Bounce (li rimbalza). */
export function hazardRemover(team: TeamSet[]): string | null {
  for (const set of team) {
    const move = set.moves.find(m => REMOVAL_MOVES.has(toID(m)));
    if (move) return `${getMove(move)?.name ?? move} (${battleSpecies(set)?.name ?? set.species})`;
  }
  const bouncer = team.find(set => toID(battleAbility(set)) === 'magicbounce');
  return bouncer ? `${battleAbility(bouncer)} (${battleSpecies(bouncer)?.name ?? bouncer.species})` : null;
}

/**
 * Le voci del Recupero del membro. `holdShare` è la quota (0–1) dei 36 colpi di tipo che regge (pieno 1, a metà 0,5);
 * `conditions` il meteo che il team porta (per Rain Dish, Dry Skin, Ice Body, Moonlight & co., Shore Up).
 */
export function sustainParts(set: TeamSet, holdShare: number, remover: string | null = null, conditions: FieldCondition[] = []): SustainParts {
  const ability = toID(battleAbility(set));
  const item = toID(set.item);
  const moveHeal = (m: string) => {
    const move = getMove(m);
    return weatherRecovery(toID(m), conditions) ?? RECOVERY_MOVES[toID(m)] ?? (move && move.category !== 'Status' && move.drain ? DRAIN_RECOVERY : 0);
  };
  const best = set.moves.reduce<string | null>((acc, m) => (moveHeal(m) > (acc ? moveHeal(acc) : 0) ? m : acc), null);
  // Poison Heal cura solo da avvelenato: lo garantisce Toxic Orb; Rain Dish, Dry Skin e Ice Body solo col loro meteo
  const status = orbStatus(set);
  const weather = WEATHER_HEAL[ability];
  const abilityHeal = ability === 'poisonheal' && status !== 'tox' ? 0
    : weather ? (conditions.includes(weather.condition) ? weather.heal : 0)
      : RECOVERY_ABILITIES[ability] ?? 0;
  const types: string[] = battleSpecies(set)?.types ?? [];
  // Black Sludge cura solo i Pokémon Veleno: agli altri toglie PS
  const itemHeal = item === 'blacksludge' && !types.includes('Poison') ? 0 : RECOVERY_ITEMS[item] ?? 0;
  const sources = [best, abilityHeal ? battleAbility(set) : null, itemHeal ? set.item : null]
    .filter((x): x is string => !!x);
  const gross = (best ? moveHeal(best) : 0) + abilityHeal + itemHeal;
  const halved = gross > 0 && holdShare < RECOVERY_HOLD;
  const magicGuard = ability === 'magicguard';
  const fullRocks = item === 'heavydutyboots' || magicGuard ? 0 : STEALTH_ROCK * effectiveness('Rock', types as never);
  const rocksHalvedBy = fullRocks > 0 ? remover : null;
  const rocks = rocksHalvedBy ? fullRocks * ROCKS_WITH_REMOVAL : fullRocks;
  // Sheer Force toglie il contraccolpo di Life Orb alle mosse con effetti secondari: la perdita è per la quota degli
  // attacchi senza effetti (con tutti gli attacchi coperti, nessuna perdita)
  const attacksList = set.moves.map(getMove).filter(m => !!m && m.category !== 'Status');
  const withEffect = attacksList.filter(m => !!(m!.secondary || m!.secondaries?.length)).length;
  const sheerShare = ability === 'sheerforce' && attacksList.length ? 1 - withEffect / attacksList.length : 1;
  const sheerForce = sheerShare === 0;
  // Niente danno con Magic Guard; niente stato per chi ne è immune (tipo o abilità, `orbStatus`), e Poison Heal trasforma
  // il veleno di Toxic Orb in cura; Heatproof dimezza il bruciore
  const orb = item === 'flameorb' || item === 'toxicorb';
  const immune = (orb && (!status || ability === 'poisonheal'))
    || (item === 'lifeorb' && sheerForce) || (item === 'blacksludge' && itemHeal > 0);
  const itemLoss = magicGuard || immune ? 0
    : (ITEM_LOSSES[item] ?? 0) * (status === 'brn' && ability === 'heatproof' ? 0.5 : 1) * (item === 'lifeorb' ? sheerShare : 1);
  // Il campo del team: Grassy Terrain cura chi tocca terra di 1/16, la sabbia toglie 1/16 a chi non è Roccia, Terra o
  // Acciaio (né ha un'abilità o gli Occhialini che la evitano)
  const grounded = !types.includes('Flying') && ability !== 'levitate' && item !== 'airballoon';
  const fieldHeal = conditions.includes('grassyterrain') && grounded ? FIELD_TICK : 0;
  const sandProof = ['Rock', 'Ground', 'Steel'].some(t => types.includes(t)) || SAND_PROOF.has(ability) || item === 'safetygoggles';
  const fieldLoss = conditions.includes('sand') && !sandProof && !magicGuard ? FIELD_TICK : 0;
  const total = gross + fieldHeal;
  // Contraccolpo e mosse che tolgono metà dei PS (nella stessa colonna degli strumenti)
  const moveLoss = selfDamage(set, ability);
  const cut = halved ? 0.5 : 1;
  const gains = [best ? { source: best, heal: moveHeal(best) } : null, abilityHeal ? { source: battleAbility(set), heal: abilityHeal } : null,
    itemHeal ? { source: set.item, heal: itemHeal } : null, fieldHeal ? { source: 'Grassy Terrain', heal: fieldHeal } : null]
    .filter((x): x is { source: string; heal: number } => !!x).map(g => ({ ...g, heal: g.heal * cut }));
  const losses = [itemLoss ? { source: set.item, loss: itemLoss } : null, fieldLoss ? { source: 'Sandstorm', loss: fieldLoss } : null,
    moveLoss ? { source: selfDamageMove(set, ability) ?? '', loss: moveLoss } : null].filter((x): x is { source: string; loss: number } => !!x);
  return {
    gains, losses,
    sources: fieldHeal ? [...sources, 'Grassy Terrain'] : sources, recovery: halved ? total / 2 : total, halved, rocks, rocksHalvedBy,
    itemLoss: itemLoss + fieldLoss + moveLoss,
    itemLossFrom: [itemLoss ? set.item : null, fieldLoss ? 'Sandstorm' : null, moveLoss ? selfDamageMove(set, ability) : null].filter(Boolean).join(' + ') || null,
  };
}

/**
 * Quanto conta l'effetto del primo colpo (Multiscale, Shadow Shield, Tera Shell) di chi lo subisce: metà se la sua
 * Recupero arriva a 50 (si cura e torna a PS pieni), altrimenti un quarto. Il Recupero qui non si dimezza per
 * chi regge pochi colpi (servirebbero i colpi, che dipendono da questa quota).
 */
export const FIRST_HIT_SUSTAIN = 50;
export function firstHitShare(set: TeamSet, team: TeamSet[] = [set]): number {
  const parts = sustainParts(set, 1, hazardRemover(team), teamConditions(team));
  const sustain = softScore(Math.max(0, parts.recovery - parts.rocks - parts.itemLoss) / SUSTAIN_FULL);
  return sustain >= FIRST_HIT_SUSTAIN ? FIRST_HIT_SHARE_RECOVERY : FIRST_HIT_SHARE;
}

/**
 * Il Recupero di un membro, con segno (−100..100): il netto (recupero meno perdite per turno) su SUSTAIN_FULL.
 * Sopra zero come prima (softScore); sotto zero lineare: chi perde metà PS a ogni entrata (Stealth Rock ×4) arriva a −100.
 * 2026-11-16: prima si fermava a 0, così le perdite contavano solo contro un recupero; ora abbassano la Difesa anche senza
 * (543 team NatDex OU: voto −0,4 in media, al massimo −2, 12 lettere su 543, distacco torneo-medi uguale).
 */
export const signedSustain = (net: number): number => (net >= 0 ? softScore(net / SUSTAIN_FULL) : -Math.round(100 * Math.min(1, -net / SUSTAIN_FULL)));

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

export interface MemberDefense {
  species: string;
  /** Mossa di setup difensivo e quanto alza il valore (tre quarti del guadagno, già dentro fisica, speciale e valore). */
  setupMove: string | null;
  setupGain: number;
  /** Quota (0–100) dei 18 colpi fisici e dei 18 speciali di tipo che regge: pieno 1, a metà 0,5. Solo informazione. */
  physical: number;
  special: number;
  /** Lo stesso sui 36 colpi: la colonna "Regge i tipi". */
  hold: number;
  /** Quota (0–100, pesata per uso) delle minacce del meta che regge: sotto metà PS pieno, sotto il KO a metà. Null senza meta. */
  metaHold: number | null;
  /** Recupero con segno, −100..100 (`signedSustain`): sotto zero se perde più di quanto recupera. */
  sustain: number;
  sustainParts: SustainParts;
  value: number;
}

/**
 * Credito di un membro su un colpo (danno atteso, al massimo 1), uguale per i colpi di tipo e per quelli delle minacce
 * del meta: pieno se regge 4 colpi o più (sotto un terzo dei PS), metà se ne regge 3 (sotto la metà), niente da lì in su.
 */
export const holdCredit = (x: number): number => (x < 1 / 3 ? 1 : x < 1 / 2 ? 0.5 : 0);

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
  const values = dexPool(format).filter(s => (s.types as string[]).includes(type)).map(s => s.baseStats[side]).sort((a, b) => b - a);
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

/** Un'abilità che non tocca i danni ricevuti: prende il posto di Tera Shell nei colpi della Difesa. */

/**
 * La danza difensiva (Iron Defense, Calm Mind, Bulk Up…) conta per tre quarti del guadagno: aiuta già dal primo turno,
 * a differenza del setup offensivo dell'Offesa (un terzo). Scelta dell'utente 2026-11-04.
 */
export const DEFENSE_SETUP_SHARE = 0.75;
/**
 * Gli schermi del team (2026-11-13): Reflect dimezza i colpi fisici, Light Screen gli speciali, Aurora Veil tutti e due
 * (solo se il team porta la neve). Durano 5 turni, 8 con Light Clay, e una partita National Dex OU ne dura in media 27
 * (games.json, 3000 partite): contano per quella quota, come il setup conta per la sua. Prima la Difesa li ignorava e un
 * team con gli schermi era giudicato come se non li avesse (in Ruoli valevano solo +1).
 */
export const SCREEN_SHARE = 5 / 27;
export const SCREEN_SHARE_CLAY = 8 / 27;
/** Quanto toglie uno schermo attivo al colpo: la metà. */
const SCREEN_CUT = 0.5;
const SNOW_MOVES = new Set(['snowscape', 'chillyreception']);
export interface TeamScreens { physical: number; special: number }
/** La quota di partita in cui i colpi fisici e speciali arrivano dimezzati: lo schermo migliore che il team porta. */
export function teamScreens(team: TeamSet[]): TeamScreens {
  const snow = team.some(set => toID(battleAbility(set)) === 'snowwarning' || set.moves.some(m => SNOW_MOVES.has(toID(m))));
  const out = { physical: 0, special: 0 };
  for (const set of team) {
    const ids = set.moves.map(toID);
    const share = toID(set.item) === 'lightclay' ? SCREEN_SHARE_CLAY : SCREEN_SHARE;
    const veil = snow && ids.includes('auroraveil');
    if (veil || ids.includes('reflect')) out.physical = Math.max(out.physical, share);
    if (veil || ids.includes('lightscreen')) out.special = Math.max(out.special, share);
  }
  return out;
}
/** Il fattore sul danno ricevuto: 1 senza schermi, meno con (la metà del danno per la quota di partita coperta). */
const screenFactor = (screens: TeamScreens, category: 'Physical' | 'Special' | string): number =>
  1 - SCREEN_CUT * (category === 'Physical' ? screens.physical : category === 'Special' ? screens.special : 0);
/**
 * Il danno sul campo del team: il meteo / terreno che il membro (o la minaccia) porta con l'abilità vale sempre; quello
 * dei compagni a metà, come in Offesa: metà senza, metà con (con più combinazioni possibili, la loro media).
 * Lo calcola la libreria: sole e pioggia su Fuoco e Acqua, Dif. Speciale ×1,5 alle Roccia con la sabbia, Difesa ×1,5
 * alle Ghiaccio con la neve, i terreni (Misty sul Drago, Grassy sul Terremoto), le difese dei Paradox.
 */
function onField(own: FieldCondition[], combos: FieldCondition[][], damage: (conditions: FieldCondition[]) => number, share = 0.5): number {
  const off = damage(own);
  if (!combos.length) return off;
  // `share`: quanto conta il campo dei compagni; 1 quando è acceso davvero (prova di sfondamento, breakthrough.ts)
  return (1 - share) * off + share * combos.reduce((acc, c) => acc + damage(c), 0) / combos.length;
}

/**
 * `ranges`: per ognuno dei 36 colpi, la forbice dei tiri del colpo dietro `held` (solo da mostrare). Solo quando il numero
 * è un colpo solo: niente danza difensiva (tre quarti con, un quarto senza), niente meteo dei compagni (metà e metà),
 * niente schermi del team (a quota di partita), niente Multiscale a quota (hitRange); se no null e si mostra il numero.
 */
type TypedHits = { plain: number[]; held: number[]; ranges: (PctRange | null)[] };
const typedCache = new Map<string, TypedHits>();
const TYPED_LIMIT = 5000;

/**
 * I 36 colpi standard tipizzati sul membro (per ogni tipo, prima il fisico poi lo speciale): danno atteso, al massimo 1.
 * `plain` senza setup; `held` con la danza difensiva che conta per tre quarti (uguale a `plain` senza danza).
 * Il meteo e il terreno che il membro porta con la sua abilità valgono per lui; quelli dei compagni a metà (`onField`).
 */
export function typedHits(member: TeamSet, data: EngineData, team: TeamSet[] = [member]): TypedHits {
  const own = ownConditions(member);
  const combos = fieldCombos(own, conditionsOf(member, team).all);
  const firstHit = firstHitShare(member, team);
  const screens = teamScreens(team);
  const key = `${setKey(member)}|${data.formatId ?? 'ou'}|${JSON.stringify(combos)}|${firstHit}|${screens.physical}|${screens.special}`;
  const cachedHits = typedCache.get(key);
  if (cachedHits) return cachedHits;
  if (typedCache.size >= TYPED_LIMIT) typedCache.clear();
  const setup = defensiveSetup(member);
  const target = member;
  const ranges: (PctRange | null)[] = [];
  const hit = (type: string, category: 'Physical' | 'Special', boosted: boolean) => {
    const attacker = dummyAttacker(data, category === 'Physical' ? 'atk' : 'spa', type);
    const options = { moveType: type, targetBoosts: boosted ? setup?.boosts : undefined, firstHitShare: firstHit };
    const cut = screenFactor(screens, category);
    let range: PctRange | null = null;
    const x = onField(own, combos, conditions => {
      const found = standardHit(attacker, target, category, { ...options, conditions });
      if (!boosted && !setup && !combos.length && cut === 1) range = hitRange(found);
      return Math.min(1, cut * (found?.expected ?? 0));
    });
    if (!boosted) ranges.push(range);
    return x;
  };
  const plain = TYPES.flatMap(type => [hit(type, 'Physical', false), hit(type, 'Special', false)]);
  const held = setup
    ? TYPES.flatMap((type, i) => [hit(type, 'Physical', true), hit(type, 'Special', true)].map((boosted, k) => {
      const x = plain[2 * i + k];
      return x - DEFENSE_SETUP_SHARE * (x - boosted);
    }))
    : plain;
  const value = { plain, held, ranges };
  typedCache.set(key, value);
  return value;
}

/**
 * Difesa del team: Coverage tipi 40, Coverage meta 40, Recupero 20 (2026-11-13, era 40/30/30: più peso a cosa il
 * team regge davvero nel meta); senza meta Coverage tipi 80, Recupero 20 (2026-11-13, era 70/30).
 * 2026-11-03: Recupero da 20 a 30 (via di mezzo): reggere i colpi senza recupero vale poco (il giudice cieco ha
 * preferito il recupero 8 coppie a 0; gli Hyper Offense con molte resistenze prendevano più Difesa dei core con Regenerator).
 */
export const DEFENSE_SHARES = { types: 0.4, meta: 0.4, sustain: 0.2 };
export const DEFENSE_SHARES_NO_META = { types: 0.8, sustain: 0.2 };
/** Le quote della Difesa nel formato: senza meta, o col Meta a sé (formatRules.ts metaIsSeparate), tipi e Recupero. */
export const defenseSharesOf = (data: EngineData): { types: number; meta: number; sustain: number } =>
  (hitRules(data).doubles ? DEFENSE_SHARES_DOUBLES
    : metaThreats(data).length && !metaIsSeparate(data) ? DEFENSE_SHARES : { ...DEFENSE_SHARES_NO_META, meta: 0 });
/**
 * Doppio (2026-12-08, utente): la Difesa è solo la Coverage tipi, niente Recupero. Il Recupero ragiona come il singolo
 * (partite lunghe, tanti cambi, Stealth Rock a ogni entrata) e in doppio toglieva ~23 punti a tutti: sui banchi da torneo
 * non distingueva i team veri (0 / +0,3), ma teneva bassi i voti (Gen 9 Doubles OU: A da 23 a 52 su 126 senza).
 */
export const DEFENSE_SHARES_DOUBLES = { types: 1, meta: 0, sustain: 0 };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** Quota (0–1) dei colpi che il membro regge: pieno 1, a metà 0,5. `side` 0 i fisici, 1 gli speciali, assente tutti. */
const holdShare = (hits: number[], side?: 0 | 1) => mean(hits.filter((_, i) => side === undefined || i % 2 === side).map(holdCredit));

/** Meteo che i membri del team portano con l'abilità: Rain Dish, Dry Skin e Ice Body curano solo con loro. */
const teamConditions = (team: TeamSet[]): FieldCondition[] => [...new Set(team.flatMap(member => ownConditions(member)))];

/**
 * Difesa di un membro, solo informazione (il voto è del team): quanti dei 36 colpi di tipo regge per lato, la
 * Recupero, e il valore 40/40/20 (senza meta 80/20). La danza difensiva conta per tre quarti (DEFENSE_SETUP_SHARE); `setupGain` è quanto alza il valore.
 */
export function memberDefense(set: TeamSet, team: TeamSet[], data: EngineData): MemberDefense | null {
  const species = battleSpecies(set);
  if (!species) return null;
  const { plain, held } = typedHits(set, data, team);
  const parts = sustainParts(set, holdShare(held), hazardRemover(team), teamConditions(team));
  const sustain = signedSustain(parts.recovery - parts.rocks - parts.itemLoss);
  // Le minacce del meta: chi regge il colpo migliore vero, pesato per uso
  const threats = metaThreats(data);
  const threatHits = threats.length ? threatHitsOf(set, data, team) : [];
  const metaHold = threats.length
    ? Math.round(100 * threats.reduce((acc, { weight }, i) => {
      const x = Math.min(1, threatHits[i]?.expected ?? 0);
      return acc + weight * holdCredit(x);
    }, 0))
    : null;
  // Il valore del membro coi pesi della squadra: 40/40/20, senza meta 80/20
  const valueOf = (hits: number[]) => {
    // Dai numeri mostrati nelle colonne, così il conto si rifà a mano
    const hold = Math.round(100 * holdShare(hits));
    const shares = defenseSharesOf(data);
    return Math.max(0, Math.round(shares.types * hold + shares.meta * (metaHold ?? 0) + shares.sustain * sustain));
  };
  const value = valueOf(held);
  const setup = defensiveSetup(set);
  return {
    species: species.name, setupMove: setup?.move ?? null, setupGain: value - valueOf(plain),
    physical: Math.round(100 * holdShare(held, 0)), special: Math.round(100 * holdShare(held, 1)), hold: Math.round(100 * holdShare(held)),
    metaHold, sustain, sustainParts: parts, value,
  };
}

/**
 * Una minaccia è retta se toglie meno di metà PS (per i malus e il Coaching); `partial` se manda KO in due colpi. Il
 * credito nel voto è quello dei colpi di tipo (holdCredit): pieno sotto un terzo, metà sotto la metà.
 */
const HOLD_FULL = 0.5;

export interface ThreatRow {
  species: string;
  /** Il set della minaccia (il più usato): per la carta del Pokémon sulla sprite in testata e il tipo della sua mossa. */
  set: TeamSet;
  weight: number;
  /** Quanto è retta: 0–100, coi crediti dei membri (holdCredit) pesati 70/20/10. */
  level: number;
  /** Chi non va KO in un colpo: `band` è la fascia del colpo (4HKO+, 3HKO, 2HKO), come nei colpi di tipo. */
  /**
   * `range`: la forbice dei tiri (da minimo a massimo, in % dei PS) del colpo migliore della minaccia; null quando il numero
   * è una media pesata (meteo dei compagni, Tera/Z a un quarto, schermi, precisione sotto 100: threatHit, hitRange).
   */
  heldBy: { species: string; move: string; pct: number; partial: boolean; band: HoldBand; range: PctRange | null }[];
  /**
   * Per ogni membro conosciuto (ordine di `members`): il moltiplicatore di tipo della mossa della minaccia che gli fa più
   * danno (la stessa del % nella casella), per l'etichetta della casella.
   */
  mults: number[];
  /**
   * Per ogni membro conosciuto (ordine di `members`): la mossa della minaccia che gli fa più danno e il danno % (anche
   * oltre 100, quando lo manda KO in un colpo). Solo per i tooltip: il voto usa `heldBy`.
   */
  hits?: { move: string; pct: number; range: PctRange | null }[];
}

/** Quanti colpi regge sul lato peggiore: KO, 2HKO, 3HKO, 4 o più. */
export type HoldBand = 'ohko' | 'two' | 'three' | 'four';
export const holdBand = (x: number): HoldBand => (x >= 1 ? 'ohko' : x >= 1 / 2 ? 'two' : x >= 1 / 3 ? 'three' : 'four');

export interface TypeHoldRow {
  type: string;
  /** Copertura del tipo (0–100): la media delle profondità dei due lati. */
  level: number;
  /** Profondità (0–100) dei crediti sul colpo fisico e su quello speciale. */
  physical: number;
  special: number;
  /** Chi regge del tutto il lato peggiore. */
  heldBy: string[];
}

export interface TeamDefense {
  /** Le quote con cui `value` è fatto (tipi, meta, Recupero): col Meta a sé o senza meta il meta vale 0. */
  shares: { types: number; meta: number; sustain: number };
  /** Coverage tipi 40 + Coverage meta 40 + Recupero 20 (senza meta 80 + 20). */
  value: number;
  /** Recupero del team, con segno (media pesata per posizione di quelle dei membri). */
  sustain: number;
  /** `weak`: i tipi dove nessuno ha credito sul lato peggiore. */
  coverageTypes: { value: number; weak: string[]; rows: TypeHoldRow[] };
  coverageMeta: { value: number; unanswered: string[]; rows: ThreatRow[] } | null;
  members: MemberDefense[];
  /**
   * Per ogni membro (ordine di `members`) e tipo (ordine di TYPES): danno % del lato peggiore e dei due lati.
   * `ranges`, casella per casella come `cells` (a parte, così le caselle restano quelle di prima): la forbice dei tiri
   * (in % dei PS) del colpo dietro il numero; `range` è quella del lato del `pct`. Null senza colpo (immune) e quando il
   * numero è una media pesata (danza difensiva, meteo dei compagni, schermi, Multiscale: typedHits).
   */
  typed: { species: string; cells: { pct: number; physical: number; special: number; band: HoldBand }[];
    ranges: { range: PctRange | null; physicalRange: PctRange | null; specialRange: PctRange | null }[] }[];
}

/** Danno del colpo migliore vero di una minaccia su un membro; Tera e mossa Z della minaccia a un quarto. */
function threatHit(threat: TeamSet, member: TeamSet, data: EngineData, teamField: FieldCondition[] = [], firstHit = FIRST_HIT_SHARE, fieldShare = 0.5, fieldWins = false): Hit | null {
  // Il meteo della minaccia è sempre il suo; quello del team, dove la minaccia non ne porta uno, a metà.
  // `fieldWins` (prova di sfondamento): il campo del team è acceso davvero ed è arrivato dopo, quindi prende il posto di
  // quello della minaccia dello stesso genere (un meteo e un terreno alla volta)
  const weather = (c: FieldCondition) => c === 'sun' || c === 'rain' || c === 'sand' || c === 'snow';
  const own = ownConditions(threat).filter(c => !fieldWins || !teamField.some(f => weather(f) === weather(c)));
  const conditions = own;
  const incoming = { incoming: true, firstHitShare: firstHit, ...hitRules(data) };
  const base = bestHit(threat, member, { conditions, ...incoming });
  const teraOk = teraAllowed({ ...DEFAULT_FORMAT, formatId: data.formatId ?? 'ou' }) && !!threat.teraType;
  const zOk = hasZMove(threat);
  const once = [teraOk && bestHit(threat, member, { conditions, tera: true, ...incoming }), zOk && bestHit(threat, member, { conditions, z: true, ...incoming })]
    .filter((h): h is Hit => !!h);
  // Tera e mossa Z: il guadagno sul campo della minaccia, uguale anche col meteo del team (un calcolo in meno per campo)
  const oneUse = base && once.length ? ONE_USE_SHARE * Math.max(0, Math.max(...once.map(h => h.expected)) - base.expected) : 0;
  if (!base) return base;
  const combos = fieldCombos(own, teamField);
  const expected = onField(own, combos, field => (field === own ? base : bestHit(threat, member, { conditions: field, ...incoming }))?.expected ?? 0, fieldShare);
  // Col meteo dei compagni (metà e metà) o Tera/Z a un quarto il numero è una media pesata: niente forbice (hitRange)
  return { ...base, expected: expected + oneUse, exact: !!base.exact && !combos.length && oneUse === 0 };
}

/**
 * I colpi migliori di tutte le minacce del meta su un membro; per contenuto del set, formato e meta. Le mosse del
 * membro non contano (subisce il colpo): un set che cambia solo le mosse riusa i calcoli (cambi di mossa del Coaching).
 */
const threatCache = new Map<string, (Hit | null)[]>();
/** `fieldShare`: quanto conta il campo dei compagni (metà; 1 = acceso davvero); `screens: false`: senza gli schermi a quota di partita. */
export interface ThreatHitOptions { fieldShare?: number; screens?: boolean; fieldWins?: boolean }
export function threatHitsOf(member: TeamSet, data: EngineData, team: TeamSet[] = [member], options: ThreatHitOptions = {}): (Hit | null)[] {
  const teamField = conditionsOf(member, team).all;
  // Le mosse non contano, salvo per la quota del primo colpo (con un recupero metà invece di un quarto)
  const firstHit = firstHitShare(member, team);
  const screens = options.screens === false ? { physical: 0, special: 0 } : teamScreens(team);
  const fieldShare = options.fieldShare ?? 0.5;
  const key = `${setKey({ ...member, moves: [] })}|${data.formatId ?? 'ou'}|${usesMeta(data)}|${!!data.stats}|${teamField.join(',')}|${firstHit}|${screens.physical}|${screens.special}|${fieldShare}|${!!options.fieldWins}`;
  let hits = threatCache.get(key);
  if (hits) return hits;
  if (threatCache.size >= TYPED_LIMIT) threatCache.clear();
  const target = member;
  // Gli schermi del team tolgono la loro parte al colpo migliore della minaccia, dal lato della sua mossa
  hits = metaThreats(data).map(({ set }) => {
    const hit = threatHit(set, target, data, teamField, firstHit, fieldShare, !!options.fieldWins);
    if (!hit) return hit;
    const cut = screenFactor(screens, getMove(hit.move)?.category ?? 'Status');
    // Gli schermi a quota di partita: una media pesata, niente forbice
    return cut === 1 ? hit : { ...hit, expected: cut * hit.expected, min: cut * hit.min, max: cut * hit.max, exact: false };
  });
  threatCache.set(key, hits);
  return hits;
}

/**
 * Quanto vale chi regge un colpo o una minaccia, dal primo al terzo: 70/20/10 (2026-11-13, era 50/30/20), come la Coverage
 * meta dell'Offesa. Il 50/30/20 serviva quando il punto fisso per membro portava metà dei team forti fra 95 e 100.
 */
export const DEFENSE_DEPTH = [0.7, 0.2, 0.1];
const depthOf = (credits: number[]) => [...credits].sort((a, b) => b - a).reduce((acc, c, i) => acc + (DEFENSE_DEPTH[i] ?? 0) * c, 0);

/**
 * Difesa del team. Coverage di tipi: per ognuno dei 36 colpi di tipo (18 tipi × fisico e speciale) i crediti dei
 * membri con la profondità 70/20/10, poi la media. Coverage meta: chi regge il colpo migliore vero di ogni minaccia.
 * Recupero: media pesata per posizione. Col meta 40/40/20, senza 80/20.
 */
export function teamDefense(team: TeamSet[], data: EngineData): TeamDefense {
  const known = team.filter(set => !!battleSpecies(set));
  const members = known.map(set => memberDefense(set, team, data)!);
  const sustain = rankWeighted(members.map(m => m.sustain));

  // Coverage di tipi sui colpi
  const typedAll = known.map(set => typedHits(set, data, team));
  const hits = typedAll.map(t => t.held);
  const columnDepth = (c: number) => depthOf(hits.map(h => holdCredit(h[c])));
  const depths = Array.from({ length: 2 * TYPES.length }, (_, c) => columnDepth(c));
  const typeValue = known.length ? softScore(mean(depths)) : 0;
  const names = members.map(m => m.species);
  const rows = TYPES.map((type, i) => {
    const [p, s] = [depths[2 * i], depths[2 * i + 1]];
    // Il lato peggiore del tipo: quello dove i membri reggono meno
    const worse = p <= s ? 2 * i : 2 * i + 1;
    return {
      type, level: Math.round(100 * (p + s) / 2), physical: Math.round(100 * p), special: Math.round(100 * s),
      heldBy: names.filter((_, m) => holdCredit(hits[m][worse]) === 1),
    };
  });
  const weak = rows.filter(row => Math.min(row.physical, row.special) === 0).map(row => row.type);
  const typed = known.map((_, m) => ({
    species: names[m],
    cells: TYPES.map((_, i) => {
      const [p, s] = [hits[m][2 * i], hits[m][2 * i + 1]];
      return { pct: Math.floor(100 * Math.max(p, s)), physical: Math.floor(100 * p), special: Math.floor(100 * s), band: holdBand(Math.max(p, s)) };
    }),
    ranges: TYPES.map((_, i) => {
      const [physicalRange, specialRange] = [typedAll[m].ranges[2 * i] ?? null, typedAll[m].ranges[2 * i + 1] ?? null];
      return { range: hits[m][2 * i] >= hits[m][2 * i + 1] ? physicalRange : specialRange, physicalRange, specialRange };
    }),
  }));

  // Coverage meta: per ogni minaccia, chi regge il suo colpo migliore vero
  const threats = metaThreats(data);
  let coverageMeta: TeamDefense['coverageMeta'] = null;
  if (threats.length && known.length) {
    let total = 0;
    const memberHits = known.map(member => threatHitsOf(member, data, team));
    const threatRows = threats.map(({ set: threat, weight }, i) => {
      const heldBy = known.flatMap((member, m) => {
        const hit = memberHits[m][i];
        const x = Math.min(1, hit?.expected ?? 0);
        if (x >= 1) return [];
        return [{ species: battleSpecies(member)?.name ?? member.species, move: hit?.move ?? '', pct: Math.floor(100 * x), partial: x >= HOLD_FULL, band: holdBand(x), range: hitRange(hit) }];
      });
      // Il credito di ogni membro come nei colpi di tipo (pieno sotto un terzo dei PS, metà sotto la metà)
      const level = depthOf(known.map((_, m) => holdCredit(Math.min(1, memberHits[m][i]?.expected ?? 0))));
      total += weight * level;
      // L'efficacia della mossa che fa più danno al membro (la stessa del % nella casella); senza colpo nessuna mossa lo tocca
      const mults = known.map((member, m) => {
        const types = battleSpecies(member)?.types ?? [];
        const move = memberHits[m][i]?.move;
        if (!move) return bestAttackMultiplier(threat, types, battleAbility(member)) ?? 1;
        return moveAttackMultiplier(threat, move, types, battleAbility(member)) ?? 1;
      });
      const hits = known.map((_, m) => ({ move: memberHits[m][i]?.move ?? '', pct: Math.floor(100 * (memberHits[m][i]?.expected ?? 0)), range: hitRange(memberHits[m][i]) }));
      return { species: threat.species, set: threat, weight, level: Math.round(100 * level), heldBy, mults, hits };
    });
    coverageMeta = { value: softScore(total), unanswered: threatRows.filter(r => !r.heldBy.some(h => !h.partial)).map(r => r.species), rows: threatRows };
  }

  const shares = defenseSharesOf(data);
  const value = !known.length ? 0 : Math.max(0, Math.round(shares.types * typeValue + shares.meta * (coverageMeta?.value ?? 0) + shares.sustain * sustain));
  return { value, shares, sustain, coverageTypes: { value: typeValue, weak, rows }, coverageMeta, members, typed };
}
