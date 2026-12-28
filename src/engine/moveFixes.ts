import type { Lang } from '../i18n';
import { coreMoves, family, TUNE_MOVES } from './bestPreset';
import { screensFit } from './coherence';
import { rulesOf } from './formatRules';
import { commonChoices } from './common';
import type { EngineData } from './data';
import { CHOICE_ITEMS, choiceLocked, lockedStatusMoves, TRICK_MOVES } from './lockedMoves';
import { battleName, dex, getMove, toID } from './dex';
import { PIVOT_MOVES, REMOVAL_MOVES } from './roles';
import type { Format } from './format';
import { bannedParts, pokedexOf } from './formats';
import { illegalParts } from './learnsets';
import type { TeamSet } from './sets';
import type { LevelKey } from './roleLevels';
import { netGain, rankByTeamGain, type AreaSnapshot, type TeamGain } from './teamGain';

interface MoveSwap { slot: number; from: string; to: string }
/**
 * Un ritocco del set: una mossa, le altre cambiate insieme (`more`) e lo strumento, quando è quello a rendere inutili le mosse
 * (2026-12-27, utente). Solo lo strumento: `slot` −1.
 */
interface MoveChange extends MoveSwap { more?: MoveSwap[]; item?: { from: string; to: string } }
/** Tutte le mosse cambiate da una proposta (quasi sempre una). */
export const moveSwaps = ({ slot, from, to, more = [] }: MoveChange): MoveSwap[] => [{ slot, from, to }, ...more].filter(m => m.slot >= 0);
/** Le mosse nuove (e lo strumento) in una chiave sola. */
export const moveKey = (fix: MoveChange) => [...moveSwaps(fix).map(m => m.to), ...(fix.item ? [`@${fix.item.to}`] : [])].join('+');

/** Un cambio di mossa proposto dai Consigli: una mossa del set al posto di un'altra (o in uno slot vuoto). */
export interface MoveFix {
  /** Membro ritoccato: indice e nome in battaglia. */
  index: number;
  member: string;
  /** Slot cambiato (0–3), mossa tolta ('' se lo slot era vuoto) e mossa nuova. */
  slot: number;
  from: string;
  to: string;
  /** Le altre mosse cambiate insieme: solo per correggere un set con più mosse che non può avere. */
  more?: MoveSwap[];
  /** Lo strumento cambiato insieme (MoveChange). */
  item?: MoveChange['item'];
  set: TeamSet;
  /** Punti di voto in più, calcolati come il +N di Sostituisci. */
  gain: number;
  /** I problemi che il cambio toglie e quelli nuovi che porta (problems.ts). */
  solves: string[];
  brings: string[];
  /** I valori delle aree col cambio (assente senza voto): il "da → a" delle proposte. */
  after?: AreaSnapshot;
  /** Ruoli d'aiuto che il team perde col cambio e quanto il cambio scende in classifica per questo (swapGuard.ts). */
  lostHelpers?: LevelKey[];
  penalty?: number;
}

/** Si tengono (e si rianalizzano) solo i cambi di mossa più forti per membro. */
export const MOVE_FIXES_PER_MEMBER = 3;
/** Slot provati per ogni mossa: quelli con la mossa meno usata. */
const MOVE_SLOTS = 2;
/** Quante coppie (o terne) di mosse nuove si provano per correggere un set: ognuna costa un voto del team. */
const REPAIR_TRIES = 6;
/** Strumenti provati al posto di quello che blocca le mosse, e correzioni provate per ognuno. */
const ITEM_TRIES = 2;
const ITEM_REPAIRS = 3;
/** Cambi a pari voto rianalizzati al massimo per membro . */
export const ZERO_GAIN_TRIES = 3;

/**
 * Quali cambi di un membro tenere, da `ranked` (dal voto più alto): chi alza il voto, e chi a pari voto risolve
 * un problema senza portarne di nuovi. Il limite vale dopo il filtro: prima chi risolve qualcosa (le tappe usano
 * solo quelli), poi dal voto più alto.
 * Il voto in più conta senza un punto per ogni ruolo d'aiuto che il team perde (swapGuard.ts): togliere l'unico Toxic per
 * un +1 vale come un pari, e si propone solo se risolve qualcosa.
 */
export function keepMoveFixes<C extends { gain: number; penalty?: number; solves: string[]; brings: string[] }>(ranked: C[], limit: number): C[] {
  const kept: C[] = [];
  let zeroTries = 0;
  for (const c of ranked) {
    // Abbastanza cambi che risolvono, tutti con voto più alto di quelli che restano: inutile andare avanti
    if (kept.filter(k => k.solves.length).length >= limit) break;
    const net = netGain(c);
    if (net < 0) break;
    if (net === 0 && zeroTries++ >= ZERO_GAIN_TRIES) break;
    if (net > 0 || (c.solves.length > 0 && c.brings.length === 0)) kept.push(c);
  }
  return kept
    .sort((a, b) => Number(b.solves.length > 0) - Number(a.solves.length > 0) || netGain(b) - netGain(a))
    .slice(0, limit);
}

/** Colpi che si portano per l'effetto, o che non usano l'attacco del Pokémon: vanno bene su ogni set. */
const ANY_SIDE = new Set(['knockoff', 'foulplay', 'bodypress', 'terablast', 'photongeyser', 'stoneaxe', 'ceaselessedge', 'nuzzle', 'fakeout', 'saltcure', 'circlethrow', 'dragontail']);
const anySide = (move: string) => { const m = getMove(move); return !m || m.category === 'Status' || !m.basePower || ANY_SIDE.has(m.id) || PIVOT_MOVES.has(m.id) || REMOVAL_MOVES.has(m.id); };

/**
 * La mossa va con l'attacco del set (2026-12-27): niente colpi fisici su chi è fatto per gli speciali, e viceversa. Lo dicono
 * lo strumento Choice o gli EV; chi non ha un lato, o ha già un colpo dell'altro, può avere tutto.
 */
export function fitsAttackSide(set: TeamSet, move: string): boolean {
  if (anySide(move)) return true;
  const { atk = 0, spa = 0 } = set.evs;
  const side = toID(set.item) === 'choicespecs' ? 'Special' : toID(set.item) === 'choiceband' ? 'Physical' : atk === spa ? null : atk > spa ? 'Physical' : 'Special';
  const category = getMove(move)!.category;
  return !side || category === side || set.moves.some(m => !anySide(m) && getMove(m)!.category === category);
}

const isStatus = (move: string) => getMove(move)?.category === 'Status' && !TRICK_MOVES.has(toID(move));
/** Bloccato da uno strumento Scelta con due o più mosse di stato: non si gioca. */
const tooManyStatus = (set: TeamSet) => choiceLocked(set) && set.moves.filter(isStatus).length > 1;

/** La mossa nuova sta bene nel set (con lei dentro): va col suo attacco e non resta inutile per via dello strumento. */
export const fitsSet = (set: TeamSet, move: string): boolean =>
  fitsAttackSide(set, move) && !lockedStatusMoves(set).includes(move) && !(isStatus(move) && tooManyStatus(set));

/** I gruppi di `n` mosse, da quelle più usate. */
function pick(moves: string[], n: number): string[][] {
  if (n === 0) return [[]];
  return moves.flatMap((move, i) => pick(moves.slice(i + 1), n - 1).map(rest => [move, ...rest]));
}

/** Quello che una proposta tiene del voto del cambio. */
type Vote = Pick<MoveFix, 'gain' | 'solves' | 'brings' | 'after' | 'lostHelpers' | 'penalty'>;
const voteOf = (gain: TeamGain | undefined): Vote => ({ gain: gain?.gain ?? 0, solves: gain?.solves ?? [], brings: gain?.brings ?? [],
  ...(gain?.after && { after: gain.after }), ...(gain?.lostHelpers && { lostHelpers: gain.lostHelpers, penalty: gain.penalty }) });

/**
 * I cambi di una mossa che alzano il voto del team (o a pari voto risolvono un problema), per membro: le mosse più
 * usate del Pokémon (legali nel formato, tranne con Custom Skillset, e mai vietate dal formato) in uno slot vuoto o al
 * posto di una mossa non obbligatoria. Per ogni mossa si tiene lo slot migliore.
 */
export function moveFixes(team: TeamSet[], format: Format, given: EngineData, lang: Lang): MoveFix[] {
  if (!given.stats || team.length < 2) return [];
  // Col formato nei dati ogni voto dice anche cosa il cambio risolve e cosa porta
  const data = given.format ? given : { ...given, format };
  const pokedex = pokedexOf(format);
  const fixes: MoveFix[] = [];
  /** Il cambio toglie i problemi di regole del membro senza lasciarne altri. */
  const cleans = (f: MoveFix) => f.solves.some(key => key.startsWith('rules:')) && !f.brings.some(key => key.startsWith('rules:'));
  team.forEach((member, index) => {
    const push = (c: { set: TeamSet; slot: number; to: string; more?: MoveSwap[]; item?: MoveChange['item'] } & Vote) =>
      fixes.push({ ...c, index, member: battleName(member), from: member.moves[c.slot] ?? '' });
    const core = coreMoves(member, data, format.genLimit).map(family);
    const { moves: choices, items: usedItems } = commonChoices(data, member);
    const pool = choices.map(c => c.name);
    // Come il coach: niente mosse illegali nel formato (generazione, Pokédex) né vietate
    const probe = { ...member, moves: pool };
    const illegal = new Set(illegalParts(probe, format.genLimit, pokedex).moves);
    const banned = new Set(bannedParts(probe, format).moves);
    const legal = pool.filter(move => !illegal.has(move) && !banned.has(move));
    const moves = legal.filter(move => fitsAttackSide(member, move)).slice(0, TUNE_MOVES);
    // Uno slot vuoto (il primo), altrimenti i due slot non obbligatori con la mossa meno usata (ogni prova costa un voto del team)
    const empty = [0, 1, 2, 3].find(i => !member.moves[i]);
    const share = (move: string) => choices.find(c => family(c.name) === family(move))?.share ?? 0;
    const slots = empty !== undefined ? [empty] : [0, 1, 2, 3]
      .filter(i => !core.includes(family(member.moves[i])))
      .sort((a, b) => share(member.moves[a]) - share(member.moves[b]) || a - b)
      .slice(0, MOVE_SLOTS);
    const candidates = moves.filter(move => !member.moves.some(m => family(m) === family(move))).flatMap(move => slots.map(slot => {
      const next = Array.from({ length: Math.max(member.moves.length, slot + 1) }, (_, k) => (k === slot ? move : member.moves[k] ?? ''));
      return { set: { ...member, moves: next }, score: 0, slot, to: move };
    })).filter(c => fitsSet(c.set, c.to) && screensFit(c.set, team.filter((_, i) => i !== index), rulesOf(data), member));
    // Per ogni mossa lo slot migliore (la classifica è dal voto più alto)
    const best = new Map<string, { set: TeamSet; slot: number; to: string } & Vote>();
    for (const c of rankByTeamGain(candidates, team, index, data, lang, true)) {
      if (c.teamGain && !best.has(c.to)) best.set(c.to, { set: c.set, slot: c.slot, to: c.to, ...voteOf(c.teamGain) });
    }
    for (const c of keepMoveFixes([...best.values()], MOVE_FIXES_PER_MEMBER)) push(c);
    // Mosse che non può avere, o vietate: il set si corregge tutto insieme, anche se il voto non sale (2026-12-27)
    const isWrong = new Set([...illegalParts(member, format.genLimit, pokedex).moves, ...bannedParts(member, format).moves]);
    const wrong = [0, 1, 2, 3].filter(i => isWrong.has(member.moves[i]));
    // Lo strumento rende inutili le mosse (Choice, Assault Vest): si può cambiare lui, da solo o insieme alle mosse sbagliate
    const useless = lockedStatusMoves(member).length > 0 || tooManyStatus(member);
    const items = !useless ? [] : usedItems.map(c => c.name).filter(item => {
      const own = dex.items.get(item);
      const next = { ...member, item };
      return own.exists && !own.megaStone && !own.zMove && !CHOICE_ITEMS.has(own.id) && !bannedParts(next, format).item && battleName(next) === battleName(member) && !lockedStatusMoves(next).length;
    }).slice(0, ITEM_TRIES);
    if (!wrong.length) {
      const swaps = items.map(item => ({ set: { ...member, item }, score: 0, slot: -1, to: '', item: { from: member.item, to: item } }));
      const rated = rankByTeamGain(swaps, team, index, data, lang, true)
        .flatMap(c => (c.teamGain ? [{ set: c.set, slot: c.slot, to: c.to, item: c.item, ...voteOf(c.teamGain) }] : []));
      for (const c of keepMoveFixes(rated, 1)) push(c);
      return;
    }
    if (fixes.some(f => f.index === index && cleans(f) && !tooManyStatus(f.set))) return;
    const repairsOf = (item: string | null, tries: number) => {
      const base = item ? { ...member, item } : member;
      const fresh = legal.filter(move => fitsAttackSide(base, move) && !member.moves.some(m => family(m) === family(move))).slice(0, TUNE_MOVES);
      return pick(fresh, wrong.length).map(news => ({ news, item, set: { ...base, moves: [0, 1, 2, 3].map(i => (wrong.includes(i) ? news[wrong.indexOf(i)] : member.moves[i] ?? '')) }, score: 0 }))
        .filter(r => r.news.every(move => fitsSet(r.set, move))).slice(0, tries);
    };
    const repairs = [...repairsOf(null, REPAIR_TRIES), ...items.flatMap(item => repairsOf(item, ITEM_REPAIRS))];
    const [top] = rankByTeamGain(repairs, team, index, data, lang, true);
    if (!top) return;
    const [first, ...more] = wrong.map((slot, i) => ({ slot, from: member.moves[slot], to: top.news[i] }));
    push({ set: top.set, slot: first.slot, to: first.to, ...(more.length && { more }), ...(top.item && { item: { from: member.item, to: top.item } }), ...voteOf(top.teamGain) });
  });
  return fixes.sort((a, b) => netGain(b) - netGain(a));
}
