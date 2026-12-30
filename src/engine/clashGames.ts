import { onForget } from './memory';
import type { ClashCondition } from './damage';
import type { ClashSetup } from './clashTypes';
import { type Fighter, type Arena, fourKey, wonderId, arenaFor } from './clashArena';

/**
 * Le partite salvate fra gli stessi quattro (pairClash.ts): cambiata solo la panchina, si riusano se chi entra è lo stesso.
 */

/** Sotto questa soglia due numeri sono uguali. */
const EPS = 1e-9;
/**
 * Com'era la lotta quando uno dei nostri è caduto e si è scelto chi entra (2026-12-17, velocità): quello che serve a
 * `entryCost` per dire quanto costerebbe far entrare un altro, e il costo di chi è entrato (`top`).
 */
export interface EntryScene {
  /** Il numero dell'avversario contro cui si sceglie, la sua vita, i suoi potenziamenti e la sua velocità. */
  foe: number; hp: number; ups: number; speed: number;
  /** Il meteo e il terreno; Tailwind dalla nostra parte; Trick Room dal turno dopo. */
  field: ClashCondition[]; wind: boolean; room: boolean;
  /** Le sue difese, i suoi cali e i suoi stati, sui colpi fisici e speciali. */
  guardP: number; guardS: number; weakP: number; weakS: number; cutP: number; cutS: number;
  top: number;
}
/** Quanto costa far entrare `b` (con la vita `life`) in quella scena: la vita persa per mandare KO l'avversario; se non ce la fa, 1 più la vita che gli lascia. */
export function entryCost(arena: Arena, b: Fighter, life: number, c: EntryScene): number {
  const out = arena.pick(b.id, c.foe, false, false);
  const dealt = out ? arena.dmg(b.id, out.idx, c.foe, false) / (b.unaware ? 1 : out.physical ? c.guardP : c.guardS) : 0;
  const back = arena.pick(c.foe, b.id, false, false, c.ups);
  const taken = back ? arena.dmg(c.foe, back.idx, b.id, false, c.ups) * (back.physical ? c.weakP : c.weakS) * (back.physical ? c.cutP : c.cutS) : 0;
  const tk = dealt > EPS ? Math.ceil(c.hp / dealt) : Infinity, tb = taken > EPS ? Math.ceil(life / taken) : Infinity;
  const s = b.speed * (c.wind ? 2 : 1);
  const first = c.room ? s < c.speed : s > c.speed;
  const wins = first ? tk <= tb : tk < tb;
  return wins ? taken * (first ? tk - 1 : tk) : 1 + (tb === Infinity ? c.hp : Math.max(0, c.hp - dealt * (first ? tb : tb - 1)));
}

/**
 * Le partite già giocate fra gli stessi quattro (2026-12-17, velocità). Nelle liste e nei Consigli cambia un membro alla
 * volta: 10 coppie su 15 sono sempre le stesse e cambia solo chi sta in panchina. Se chi è cambiato non è entrato, e non
 * sarebbe entrato nemmeno il nuovo, la partita è la stessa e il suo valore si riusa. Il controllo è esatto
 * (`sameGame`): nel dubbio si rigioca.
 */
interface SavedGames {
  /** Per partita (nostro piano × 32 + piano del meta), dove inizia in `pool`. */
  at: Map<number, number>;
  /**
   * Le partite come numeri in fila (gli oggetti occupavano troppa memoria): il valore, chi è entrato dalla panchina, quale
   * panchina era (`benches`), quante scelte di chi far entrare, poi SCENE_SIZE numeri per scelta.
   */
  pool: Float64Array; used: number;
  benches: number[][];
}
const GAME_HEAD = 4, SCENE_SIZE = 14;
/** I campi (meteo e terreno) delle scene, ognuno col suo numero. */
const skies: ClashCondition[][] = [];
const skyIds = new Map<string, number>();
function skyId(field: ClashCondition[]): number {
  const key = field.join(',');
  let id = skyIds.get(key);
  if (id === undefined) { id = skies.push(field) - 1; skyIds.set(key, id); }
  return id;
}
/** Salva la partita `id` appena giocata, al posto di quella di prima se ci sta. */
export function saveGame(games: SavedGames, id: number, value: number, called: number, scenes: EntryScene[] | null, bench: number) {
  const n = scenes?.length ?? 0, old = games.at.get(id);
  let at = old !== undefined && games.pool[old + 3] >= n ? old : games.used;
  if (at === games.used) {
    games.used += GAME_HEAD + n * SCENE_SIZE;
    if (games.used > games.pool.length) { const bigger = new Float64Array(Math.max(games.used, games.pool.length * 1.5 | 0)); bigger.set(games.pool); games.pool = bigger; }
    games.at.set(id, at);
  }
  const P = games.pool;
  P[at++] = value; P[at++] = called; P[at++] = bench; P[at++] = n;
  if (scenes) for (const c of scenes) {
    P[at++] = c.foe; P[at++] = c.hp; P[at++] = c.ups; P[at++] = c.speed; P[at++] = skyId(c.field); P[at++] = c.wind ? 1 : 0; P[at++] = c.room ? 1 : 0;
    P[at++] = c.guardP; P[at++] = c.guardS; P[at++] = c.weakP; P[at++] = c.weakS; P[at++] = c.cutP; P[at++] = c.cutS; P[at++] = c.top;
  }
}
/** La scena salvata da `at` (sempre lo stesso oggetto, riempito ogni volta). */
const sceneRead: EntryScene = { foe: 0, hp: 0.5, ups: 0, speed: 0.5, field: [], wind: false, room: false, guardP: 0.5, guardS: 0.5, weakP: 0.5, weakS: 0.5, cutP: 0.5, cutS: 0.5, top: 0.5 };
function sceneAt(P: Float64Array, at: number): EntryScene {
  const c = sceneRead;
  c.foe = P[at]; c.hp = P[at + 1]; c.ups = P[at + 2]; c.speed = P[at + 3]; c.field = skies[P[at + 4]]; c.wind = P[at + 5] === 1; c.room = P[at + 6] === 1;
  c.guardP = P[at + 7]; c.guardS = P[at + 8]; c.weakP = P[at + 9]; c.weakS = P[at + 10]; c.cutP = P[at + 11]; c.cutS = P[at + 12]; c.top = P[at + 13];
  return c;
}
/**
 * In due metà, per non occupare troppa memoria: piena quella di adesso diventa quella vecchia (e la vecchia si butta). Chi
 * serve ancora torna in quella di adesso. La prima volta si segna solo che quei quattro si sono visti (null): le partite si
 * salvano dalla seconda, perché le coppie col candidato di solito non si rivedono.
 */
let gamesNow = new Map<string, SavedGames | null>(), gamesOld = new Map<string, SavedGames | null>();
const GAMES_LIMIT = 1800;
onForget(() => { gamesNow = new Map(); gamesOld = new Map(); });
export function savedGames(setup: ClashSetup): SavedGames | null {
  const key = `${fourKey(setup)}|${setup.bench!.length}|${setup.helps ? 1 : 0}${setup.tera ? 1 : 0}${setup.entry ? 1 : 0}${setup.free ? 1 : 0}${setup.rocks ? 1 : 0}|${setup.duo ? 1 : 0}|${setup.turns ?? ''}|${setup.remover ?? ''}|${wonderId(setup.wonder)}`;
  let games = gamesNow.get(key);
  if (!games) {
    const seen = games === null || gamesOld.has(key);
    games = gamesOld.get(key) ?? (seen ? { at: new Map<number, number>(), pool: new Float64Array(192), used: 0, benches: [] } : null);
    if (gamesNow.size >= GAMES_LIMIT) { gamesOld = gamesNow; gamesNow = new Map(); }
    gamesNow.set(key, games);
  }
  return games;
}
/** Con la panchina `bench` (i set come numeri) la partita salvata da `at` andrebbe allo stesso modo. */
export function sameGame(games: SavedGames, at: number, setup: ClashSetup, bench: number[]): boolean {
  const P = games.pool, called = P[at + 1], n = P[at + 3];
  // La panchina non è mai servita
  if (!called && !n) return true;
  const was = games.benches[P[at + 2]];
  for (let k = 0; k < bench.length; k++) {
    if (bench[k] === was[k]) continue;
    if (called & (1 << k)) return false;
    // Il nuovo a ogni scelta: deve costare più di chi è entrato (a pari conta l'ordine: si rigioca)
    for (let s = 0; s < n; s++) {
      const scene = sceneAt(P, at + GAME_HEAD + s * SCENE_SIZE);
      const arena = arenaFor(setup).variant(scene.field);
      if (!(entryCost(arena, arena.fighters[4 + k]!, 1, scene) > scene.top)) return false;
    }
  }
  return true;
}
