import { contradictorySet, screensFit, weatherMoves } from './coherence';
import { rulesOf } from './formatRules';
import { commonChoices } from './common';
import type { EngineData } from './data';
import { battleSpecies, getSpecies, toID } from './dex';
import { isLearnable, legalAbilities, legalMoves } from './learnsets';
import { rateTeam } from './rating';
import { defaultSet, ownDataOnly, presetsForSet, type TeamSet } from './sets';
import type { GameId } from './games';
import { LATEST_GEN } from './format';

/** Modifiche al massimo per membro: il set resta riconoscibile. */
export const MAX_TUNES = 2;
/** Mosse più usate provate in ogni slot (le prime per quota). */
export const TUNE_MOVES = 8;
/** Quota d'uso oltre la quale una mossa è quasi obbligatoria (Surging Strikes su Urshifu-Rapid-Strike): resta sempre nel set. */
export const CORE_MOVE_SHARE = 0.95;

export const family = (move: string) => (toID(move).startsWith('hiddenpower') ? 'hiddenpower' : toID(move));

/**
 * Le mosse quasi obbligatorie del Pokémon (quota d'uso almeno CORE_MOVE_SHARE), solo se legali (tranne con Custom Skillset).
 * `game` solo da chi propone i set nel gioco: moveFixes non lo passa, così resta uguale con e senza gioco.
 */
export function coreMoves(set: TeamSet, data: EngineData, genLimit: number, game: GameId | null = null): string[] {
  if (!data.stats) return [];
  const legal = set.customSkillset ? null : legalMoves(set.species, genLimit, game);
  return commonChoices(data, set).moves
    .filter(c => (c.share ?? 0) >= CORE_MOVE_SHARE && (!legal || isLearnable(legal, c.name)))
    .map(c => c.name);
}

/** Il voto di un team; null se non c'è (dati mancanti). */
type Vote = number | null;
/**
 * Una scelta fatta coi voti: a ogni passo chiede insieme i voti di una lista di team e li riceve nello stesso ordine. Così
 * la stessa scelta si fa qui, un voto dopo l'altro (`decide`), o coi voti divisi fra i calcoli in sottofondo (`improveWith`).
 */
export type Choosing<T> = Generator<TeamSet[][], T, Vote[]>;
function decide<T>(steps: Choosing<T>, data: EngineData): T {
  let next = steps.next();
  while (!next.done) next = steps.next(next.value.map(team => rateTeam(team, data, 'en')?.overall ?? null));
  return next.value;
}
const swapped = (team: TeamSet[], index: number, set: TeamSet) => team.map((s, j) => (j === index ? set : s));

/** Il set con le mosse quasi obbligatorie che gli mancano, ognuna al posto della mossa meno usata (o in uno slot vuoto). */
function withCoreMoves(set: TeamSet, data: EngineData, genLimit = LATEST_GEN): TeamSet {
  const core = coreMoves(set, data, genLimit, data.game ?? null);
  const missing = core.filter(move => !set.moves.some(m => family(m) === family(move)));
  if (!missing.length) return set;
  const share = new Map(commonChoices(data, set).moves.map(c => [family(c.name), c.share ?? 0]));
  const moves = [...set.moves];
  for (const move of missing) {
    const empty = moves.findIndex(m => !m);
    if (empty >= 0 || moves.length < 4) {
      if (empty >= 0) moves[empty] = move; else moves.push(move);
      continue;
    }
    // La mossa meno usata fra quelle non obbligatorie lascia il posto
    const free = moves.map((m, i) => ({ i, share: share.get(family(m)) ?? 0, core: core.some(c => family(c) === family(m)) })).filter(x => !x.core);
    if (!free.length) break;
    moves[free.reduce((a, b) => (b.share < a.share ? b : a)).i] = move;
  }
  return { ...set, moves };
}

/**
 * Il set di team[index] ritoccato: fino a MAX_TUNES sostituzioni di una mossa con una delle più usate del Pokémon,
 * o dell'abilità con una delle più usate, scegliendo ogni volta quella che alza di più il voto del team.
 * Solo mosse e abilità legali (tranne con Custom Skillset); senza statistiche il set resta com'è.
 */
export function tuneSet(team: TeamSet[], index: number, data: EngineData, genLimit = LATEST_GEN): TeamSet {
  return decide(tuneSteps(team, index, data, genLimit), data);
}

function* tuneSteps(team: TeamSet[], index: number, data: EngineData, genLimit: number): Choosing<TeamSet> {
  let current = team[index];
  if (!data.stats) return current;
  const common = commonChoices(data, current);
  const custom = !!current.customSkillset;
  const legal = custom ? null : legalMoves(current.species, genLimit, data.game ?? null);
  const moves = common.moves.map(c => c.name).filter(move => !legal || isLearnable(legal, move)).slice(0, TUNE_MOVES);
  // Con la megapietra l'abilità è quella della Mega: non si tocca
  const forme = battleSpecies(current);
  const locked = !!forme && forme.name !== getSpecies(current.species)?.name;
  const allowed = custom ? null : legalAbilities(current.species, genLimit);
  const abilities = locked ? [] : common.abilities.map(c => c.name).filter(name => !allowed || allowed.includes(name));
  // Le mosse quasi obbligatorie non si toccano, anche se il voto preferirebbe altro (Surging Strikes col sole del team)
  const core = coreMoves(current, data, genLimit, data.game ?? null).map(family);
  const mates = team.filter((_, j) => j !== index), rules = rulesOf(data);
  let score: number | undefined;
  for (let step = 0; step < MAX_TUNES; step++) {
    const options: TeamSet[] = [];
    const slots = Math.max(current.moves.length, Math.min(4, current.moves.filter(Boolean).length + 1));
    for (const move of moves) {
      if (current.moves.some(m => family(m) === family(move))) continue;
      for (let slot = 0; slot < Math.min(4, slots); slot++) {
        if (current.moves[slot] && core.includes(family(current.moves[slot]))) continue;
        const next = [...current.moves];
        next[slot] = move;
        options.push({ ...current, moves: next });
      }
    }
    for (const ability of abilities) if (ability !== current.ability) options.push({ ...current, ability });
    // Mai un secondo meteo accanto a quello che il set mette già
    const fitting = options.filter(set => screensFit(set, mates, rules, current) && weatherMoves(set) <= Math.max(1, weatherMoves(current)));
    // Al primo passo anche il voto del set di partenza, insieme alle sue varianti
    const asked = score === undefined ? [current, ...fitting] : fitting;
    if (!asked.length) break;
    const votes = (yield asked.map(set => swapped(team, index, set))).map(vote => vote ?? -Infinity);
    if (score === undefined) score = votes.shift()!;
    let best: TeamSet | null = null;
    let bestScore: number = score;
    fitting.forEach((set, i) => { if (votes[i] > bestScore) { best = set; bestScore = votes[i]; } });
    if (!best) break;
    current = best;
    score = bestScore;
  }
  return current;
}

/** Il set del preset al posto del membro: specie, preferito, Custom Skillset e IV (i preset non li hanno) restano quelli del membro. */
export function presetSet(member: TeamSet, preset: TeamSet): TeamSet {
  return { ...preset, species: member.species, favorite: member.favorite, customSkillset: member.customSkillset,
    ...(member.ivs ? { ivs: member.ivs } : {}) };
}

interface BestPreset {
  /** Posizione del preset nella lista di presetsForSet (null se il membro non ne ha). */
  index: number | null;
  set: TeamSet;
  /** Voto del team con quel preset. */
  overall: number;
  /**
   * Doppio, membro con dati di doppio ma senza preset: il set viene dal set di riferimento del doppio (o resta quello
   * di adesso, se vale di più) e si ritocca lo stesso. `index` resta null: nel menu dei set non c'è niente da segnare.
   */
  reference?: boolean;
}

/** Il preset col voto del team più alto per il membro `index` (senza ritocco), resi legali fino a `genLimit`; a pari voto vince il primo in ordine. */
function pickPreset(team: TeamSet[], index: number, data: EngineData, genLimit: number): BestPreset {
  return decide(pickSteps(team, index, data, genLimit), data);
}

/** La stessa scelta un passo alla volta. Con `accept`, i preset scartati non si considerano (il migliore fra i rimasti è "il successivo"). */
function* pickSteps(team: TeamSet[], index: number, data: EngineData, genLimit: number, accept: (set: TeamSet) => boolean = () => true): Choosing<BestPreset> {
  const member = team[index];
  const mates = team.filter((_, j) => j !== index), rules = rulesOf(data);
  let best: BestPreset = { index: null, set: member, overall: -Infinity };
  const usable = presetsForSet(data, member, genLimit).map((preset, i) => ({ index: i, set: presetSet(member, preset.set) })).filter(p => accept(p.set));
  // I preset con gli schermi solo dove servono, a meno che il Pokémon non abbia altro
  const fitting = usable.filter(p => screensFit(p.set, mates, rules, member));
  const presets = fitting.length ? fitting : usable;
  if (presets.length) {
    const votes = yield presets.map(p => swapped(team, index, p.set));
    presets.forEach((p, i) => { const overall = votes[i] ?? -Infinity; if (overall > best.overall) best = { ...p, overall }; });
  }
  if (best.index !== null || !referenceOnly(data, member)) return best;
  // Niente preset del doppio (quelli del singolo lì non si usano): il set di adesso contro quello di riferimento del doppio
  const forme = battleSpecies(member);
  const options = [member, presetSet(member, defaultSet(data, forme && forme.name !== member.species && member.item ? forme.name : member.species, genLimit))].filter(accept);
  if (!options.length) return best;
  const votes = yield options.map(set => swapped(team, index, set));
  const rated = options.map((set, i) => ({ set, overall: votes[i] ?? -Infinity }));
  const top = rated.reduce((a, b) => (b.overall > a.overall ? b : a));
  return { index: null, set: top.set, overall: top.overall, reference: true };
}

/** Doppio: il membro ha dati di doppio ma nessun preset (i preset del singolo non gli si danno, sets.ts ownDataOnly). */
const referenceOnly = (data: EngineData, member: TeamSet): boolean =>
  !member.customSkillset && ownDataOnly(data, battleSpecies(member)?.name ?? member.species) && !presetsForSet(data, member).length;

/** Solo quale preset dà al team il voto più alto (posizione in presetsForSet), senza completarlo né ritoccarlo: null se non ce ne sono. */
export function bestPresetIndex(team: TeamSet[], index: number, data: EngineData, genLimit = LATEST_GEN): number | null {
  return pickPreset(team, index, data, genLimit).index;
}

/** Il preset col voto del team più alto, poi ritoccato tra le mosse e le abilità più usate. */
export function bestPreset(team: TeamSet[], index: number, data: EngineData, genLimit = LATEST_GEN): BestPreset {
  const picked = pickPreset(team, index, data, genLimit);
  if (picked.index === null && !picked.reference) return picked;
  // Il preset scelto con le mosse quasi obbligatorie che gli mancano
  const complete = withCoreMoves(picked.set, data, genLimit);
  const best = complete === picked.set ? picked
    : { ...picked, set: complete, overall: rateTeam(swapped(team, index, complete), data, 'en')?.overall ?? picked.overall };
  // Poi il ritocco tra le mosse e le abilità più usate
  const tuned = tuneSet(swapped(team, index, best.set), index, data, genLimit);
  if (tuned === best.set) return best;
  return { ...best, set: tuned, overall: rateTeam(swapped(team, index, tuned), data, 'en')?.overall ?? best.overall };
}

/**
 * Come bestPreset, ma senza set contraddittori (Choice con mosse di stato, Gilet d'assalto con mosse di stato):
 * i preset contraddittori si saltano e si prova il successivo; se il completamento o il ritocco rendono il set
 * contraddittorio, si tiene il passo prima. Se nessun preset va bene, il membro resta com'è.
 */
export function bestCoherentPreset(team: TeamSet[], index: number, data: EngineData, genLimit = LATEST_GEN): TeamSet {
  return decide(coherentSteps(team, index, data, genLimit), data);
}

/** La stessa scelta un passo alla volta, coi voti chiesti a chi chiama (Completa team li divide fra i calcoli). */
export function* coherentSteps(team: TeamSet[], index: number, data: EngineData, genLimit = LATEST_GEN): Choosing<TeamSet> {
  const fine = (set: TeamSet) => !contradictorySet(set);
  const picked = yield* pickSteps(team, index, data, genLimit, fine);
  if (picked.index === null && !picked.reference) return team[index];
  const completed = withCoreMoves(picked.set, data, genLimit);
  const complete = fine(completed) ? completed : picked.set;
  const tuned = yield* tuneSteps(swapped(team, index, complete), index, data, genLimit);
  return fine(tuned) ? tuned : complete;
}

/**
 * Il preset migliore per ogni membro, uno dopo l'altro: ogni scelta tiene conto di quelle già fatte.
 * Un secondo giro corregge le scelte dei primi membri alla luce degli ultimi (si ferma se non cambia nulla).
 */
export function bestPresets(team: TeamSet[], data: EngineData, genLimit = LATEST_GEN): TeamSet[] {
  return decide(presetsSteps(team, data, genLimit), data);
}

function* presetsSteps(team: TeamSet[], data: EngineData, genLimit: number): Choosing<TeamSet[]> {
  let current = team;
  for (let round = 0; round < 2; round++) {
    let changed = false;
    for (let i = 0; i < current.length; i++) {
      const best = yield* pickSteps(current, i, data, genLimit);
      if ((best.index !== null || best.reference) && best.set !== current[i]) {
        const before = JSON.stringify(current[i]);
        current = current.map((s, j) => (j === i ? best.set : s));
        if (JSON.stringify(best.set) !== before) changed = true;
      }
    }
    if (!changed) break;
  }
  // Un solo ritocco per membro, alla fine, con i preset degli altri già scelti
  for (let i = 0; i < current.length; i++) {
    if (!presetsForSet(data, current[i]).length && !referenceOnly(data, current[i])) continue;
    const tuned = yield* tuneSteps(current, i, data, genLimit);
    if (tuned !== current[i]) current = swapped(current, i, tuned);
  }
  return current;
}

/** Un membro in Migliora i set: il set di adesso, quello proposto e quanto sale il voto del team cambiando solo lui. */
export interface SetChange {
  before: TeamSet;
  after: TeamSet;
  /** Il set proposto è diverso da quello di adesso. */
  changed: boolean;
  /** Voto del team con solo questo cambio, meno il voto di adesso (0 se non cambia o senza voto). */
  gain: number;
}

/** Due set scritti uguali (sets.ts sameSet guarda solo se si giocano uguale). */
export const sameSet = (a: TeamSet, b: TeamSet) => JSON.stringify(a) === JSON.stringify(b);

/** Le mosse di `after` nell'ordine di `before`: chi resta tiene il suo posto, le nuove prendono i posti liberati. */
export function alignMoves(before: string[], after: string[]): string[] {
  const left = after.filter(Boolean);
  const out: string[] = before.map(move => {
    const i = move ? left.findIndex(m => family(m) === family(move)) : -1;
    return i >= 0 ? left.splice(i, 1)[0] : '';
  });
  for (let i = 0; i < out.length && left.length; i++) if (!out[i]) out[i] = left.shift()!;
  return [...out, ...left].filter(Boolean);
}

/**
 * Migliora i set: i set proposti per tutto il team (bestPresets) e, per ogni membro, il suo cambio da solo.
 * I guadagni dei singoli possono non sommarsi al totale: i set lavorano insieme.
 */
export function improveSets(team: TeamSet[], data: EngineData, genLimit = LATEST_GEN): SetChange[] {
  return decide(improveSteps(team, data, genLimit), data);
}

function* improveSteps(team: TeamSet[], data: EngineData, genLimit: number): Choosing<SetChange[]> {
  const after = yield* presetsSteps(team, data, genLimit);
  const changes = team.map((before, i) => {
    const proposed = after[i] ?? before;
    const next = { ...proposed, moves: alignMoves(before.moves, proposed.moves) };
    return { before, after: next, changed: !sameSet(before, next), gain: 0 };
  });
  const changed = changes.flatMap((c, i) => (c.changed ? [i] : []));
  const [base, ...votes] = yield [team, ...changed.map(i => swapped(team, i, changes[i].after))];
  if (base !== null) changed.forEach((i, k) => { changes[i].gain = (votes[k] ?? base) - base; });
  return changes;
}

/** Solo il ritocco (mosse e abilità) di un membro: "Migliora questo set" nel dettaglio di un candidato. */
function* tuneOne(team: TeamSet[], index: number, data: EngineData, genLimit: number): Choosing<SetChange[]> {
  const before = team[index];
  const tuned = yield* tuneSteps(team, index, data, genLimit);
  const after = contradictorySet(tuned) && !contradictorySet(before) ? before : { ...tuned, moves: alignMoves(before.moves, tuned.moves) };
  return [{ before, after, changed: !sameSet(before, after), gain: 0 }];
}

/** Migliora i set a metà strada: i team di cui serve il voto (`ask`), o il risultato. */
export type ImproveAnswer = { ask: TeamSet[][] } | { changes: SetChange[] };

/**
 * Migliora i set coi voti calcolati altrove (2026-12-17, velocità: nel doppio sono 100-150 voti, un calcolo solo ci metteva
 * 20 secondi). Riparte da capo coi voti già noti (per contenuto del team) e si ferma al primo passo in cui ne mancano: chi
 * chiama li calcola, li aggiunge e richiama. Le scelte sono le stesse di improveSets. `only`: solo il ritocco di quel membro.
 */
export function improveWith(team: TeamSet[], data: EngineData, genLimit: number, votes: ReadonlyMap<string, Vote>, only?: number): ImproveAnswer {
  const steps = only === undefined ? improveSteps(team, data, genLimit) : tuneOne(team, only, data, genLimit);
  let next = steps.next();
  while (!next.done) {
    const keys = next.value.map(asked => JSON.stringify(asked));
    const ask = next.value.filter((_, i) => !votes.has(keys[i]) && keys.indexOf(keys[i]) === i);
    if (ask.length) return { ask };
    next = steps.next(keys.map(key => votes.get(key)!));
  }
  return { changes: next.value };
}
