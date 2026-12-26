import { ownConditions } from './coverage';
import { FIRST_HIT_SHARE, FIRST_HIT_SHARE_RECOVERY, orbStatus, type ClashCondition, type FieldCondition } from './damage';
import { battleAbility, battleSpecies, getMove, isDefined, toID } from './dex';
import { REMOVAL_MOVES } from './roles';
import { softScore } from './scale';
import type { TeamSet } from './sets';
import { grounded } from './synergy';
import { effectiveness } from './types';

/** Recupero per turno delle mosse (la migliore del set). */
const RECOVERY_MOVES: Record<string, number> = {
  recover: 0.5, roost: 0.5, slackoff: 0.5, softboiled: 0.5, milkdrink: 0.5, moonlight: 0.5, synthesis: 0.5,
  morningsun: 0.5, shoreup: 0.5, strengthsap: 0.5, healorder: 0.5, wish: 0.25, rest: 0.33,
  leechseed: 0.125, painsplit: 0.25, junglehealing: 0.25, lunarblessing: 0.25, lifedew: 0.25,
};
/** Moonlight, Synthesis, Morning Sun: due terzi col sole del team, un quarto con pioggia, sabbia o neve (2026-11-10). */
const SUN_HEAL = new Set(['moonlight', 'synthesis', 'morningsun']);
/** Recupero di Moonlight & co. e di Shore Up col meteo del team; senza meteo (o con sole e un altro meteo insieme) metà. */
export function weatherRecovery(id: string, conditions: ClashCondition[]): number | null {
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
const RECOIL_LOSS_PER_SHARE = 0.3;
const HALF_HP_LOSS = 0.5;
const HALF_HP_MOVES = new Set(['steelbeam', 'mindblown', 'chloroblast']);
/** Quanto costa usare la mossa a chi non ha Magic Guard. */
function moveCost(move: NonNullable<ReturnType<typeof getMove>>, ability: string): number {
  if (HALF_HP_MOVES.has(move.id) || move.mindBlownRecoil) return HALF_HP_LOSS;
  return move.recoil && ability !== 'rockhead' ? RECOIL_LOSS_PER_SHARE * move.recoil[0] / move.recoil[1] : 0;
}
/** Quanto perde in media il set coi suoi attacchi, e la prima mossa che costa (per la colonna delle perdite); null se niente. */
function selfDamage(set: TeamSet, ability: string): { source: string; loss: number } | null {
  if (ability === 'magicguard') return null;
  const attacks = set.moves.map(getMove).filter(isDefined).filter(m => m.category !== 'Status');
  const source = attacks.find(m => moveCost(m, ability) > 0)?.name;
  return source ? { source, loss: attacks.reduce((acc, m) => acc + moveCost(m, ability), 0) / attacks.length } : null;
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
  return (ability === 'magicguard' ? 0 : moveCost(move, ability)) - (move.drain ? DRAIN_RECOVERY : 0);
}
/** Quanto cura una mossa in un turno, col meteo acceso; 0 se non cura. */
function moveHeal(name: string, conditions: ClashCondition[]): number {
  const move = getMove(name), id = toID(name);
  return weatherRecovery(id, conditions) ?? RECOVERY_MOVES[id] ?? (move && move.category !== 'Status' && move.drain ? DRAIN_RECOVERY : 0);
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
/** Recupero netto per turno che vale 100 (firstHitShare). */
const SUSTAIN_FULL = 0.5;

/** Le cure e le perdite di un membro, per turno in quota dei PS. */
interface SustainParts {
  recovery: number;
  rocks: number;
  /** Quanto tolgono lo strumento (Life Orb, Flame Orb, Toxic Orb…), la sabbia e il contraccolpo. */
  itemLoss: number;
  /** Fonte per fonte (solo da mostrare): quanto cura ognuna e quanto toglie ognuna delle perdite che non sono Stealth Rock. */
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
 * Quanto cura e quanto perde il membro, voce per voce; `conditions` il meteo che il team porta (per Rain Dish, Dry Skin, Ice Body, Moonlight & co., Shore Up).
 */
export function sustainParts(set: TeamSet, remover: string | null = null, conditions: ClashCondition[] = []): SustainParts {
  const ability = toID(battleAbility(set));
  const item = toID(set.item);
  const best = set.moves.reduce<string | null>((acc, m) => (moveHeal(m, conditions) > (acc ? moveHeal(acc, conditions) : 0) ? m : acc), null);
  // Poison Heal cura solo da avvelenato: lo garantisce Toxic Orb; Rain Dish, Dry Skin e Ice Body solo col loro meteo
  const status = orbStatus(set);
  const weather = WEATHER_HEAL[ability];
  const abilityHeal = ability === 'poisonheal' && status !== 'tox' ? 0
    : weather ? (conditions.includes(weather.condition) ? weather.heal : 0)
      : RECOVERY_ABILITIES[ability] ?? 0;
  const types: string[] = battleSpecies(set)?.types ?? [];
  // Black Sludge cura solo i Pokémon Veleno: agli altri toglie PS
  const itemHeal = item === 'blacksludge' && !types.includes('Poison') ? 0 : RECOVERY_ITEMS[item] ?? 0;
  const gross = (best ? moveHeal(best, conditions) : 0) + abilityHeal + itemHeal;
  const magicGuard = ability === 'magicguard';
  const fullRocks = item === 'heavydutyboots' || magicGuard ? 0 : STEALTH_ROCK * effectiveness('Rock', types as never);
  const rocks = remover ? fullRocks * ROCKS_WITH_REMOVAL : fullRocks;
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
  const fieldHeal = conditions.includes('grassyterrain') && grounded(set) ? FIELD_TICK : 0;
  const sandProof = ['Rock', 'Ground', 'Steel'].some(t => types.includes(t)) || SAND_PROOF.has(ability) || item === 'safetygoggles';
  const fieldLoss = conditions.includes('sand') && !sandProof && !magicGuard ? FIELD_TICK : 0;
  // Contraccolpo e mosse che tolgono metà dei PS (nella stessa colonna degli strumenti)
  const moveLoss = selfDamage(set, ability);
  const gains = [best ? { source: best, heal: moveHeal(best, conditions) } : null, abilityHeal ? { source: battleAbility(set), heal: abilityHeal } : null,
    itemHeal ? { source: set.item, heal: itemHeal } : null, fieldHeal ? { source: 'Grassy Terrain', heal: fieldHeal } : null]
    .filter((x): x is { source: string; heal: number } => !!x);
  const losses = [itemLoss ? { source: set.item, loss: itemLoss } : null, fieldLoss ? { source: 'Sandstorm', loss: fieldLoss } : null,
    moveLoss].filter((x): x is { source: string; loss: number } => !!x);
  return {
    gains, losses, recovery: gross + fieldHeal, rocks, itemLoss: itemLoss + fieldLoss + (moveLoss?.loss ?? 0),
  };
}

/** Meteo che i membri del team portano con l'abilità: Rain Dish, Dry Skin e Ice Body curano solo con loro. */
const teamConditions = (team: TeamSet[]): FieldCondition[] => [...new Set(team.flatMap(member => ownConditions(member)))];

/**
 * Quanto conta l'effetto del primo colpo (Multiscale, Shadow Shield, Tera Shell) di chi lo subisce: metà se la sua
 * Recupero arriva a 50 (si cura e torna a PS pieni), altrimenti un quarto.
 */
const FIRST_HIT_SUSTAIN = 50;
export function firstHitShare(set: TeamSet, team: TeamSet[] = [set]): number {
  const parts = sustainParts(set, hazardRemover(team), teamConditions(team));
  const sustain = softScore(Math.max(0, parts.recovery - parts.rocks - parts.itemLoss) / SUSTAIN_FULL);
  return sustain >= FIRST_HIT_SUSTAIN ? FIRST_HIT_SHARE_RECOVERY : FIRST_HIT_SHARE;
}

/** Le cure e le perdite a fine turno senza fare niente (Leftovers, Poison Heal, sabbia, Flame Orb…), in quota dei PS. */
const PASSIVE_LOSSES = new Set(['sandstorm', 'flameorb', 'toxicorb', 'stickybarb', 'blacksludge']);
export function passiveTick(member: TeamSet, field: FieldCondition[]): number {
  const parts = sustainParts(member, null, field);
  const moves = new Set(member.moves.map(toID));
  return parts.gains.reduce((acc, g) => (moves.has(toID(g.source)) || toID(g.source) === 'regenerator' ? acc : acc + g.heal), 0)
    - parts.losses.reduce((acc, l) => (PASSIVE_LOSSES.has(toID(l.source)) ? acc + l.loss : acc), 0);
}
/** Quanto cura la mossa di recupero (Difesa: dopo il colpo al primo e al secondo turno). Wish è a parte (wishOf), Rest rimette tutti i PS. */
export const healOf = (member: TeamSet, field: FieldCondition[]): number =>
  Math.max(0, ...member.moves.map(name => ({ wish: 0, rest: 1 } as Record<string, number>)[toID(name)] ?? moveHeal(name, field)));

/** Quanto cura Wish (Difesa: usata al primo turno, arriva alla fine del secondo). */
export const wishOf = (member: TeamSet): number => (member.moves.some(name => toID(name) === 'wish') ? 0.5 : 0);

/** Quanto cura Regenerator uscendo (Difesa: alla fine del terzo turno, se il membro è ancora in piedi). */
export const regenOf = (member: TeamSet): number => (toID(battleAbility(member)) === 'regenerator' ? 1 / 3 : 0);
