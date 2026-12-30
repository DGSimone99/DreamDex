import { onForget } from './memory';
import { calculate, Field, Generations, Move as CalcMove, Pokemon } from '@smogon/calc';
import { battleAbility, battleSpecies, dex, getMove, toID } from './dex';
import type { TeamSet } from './sets';
import { grounded, type Condition } from './synergy';
import { installFastClone } from './fastCalc';
import { LATEST_GEN } from './format';

/** Tutti i formati dell'app sono di Scarlatto/Violetto: i dati di gen 9 della libreria hanno anche Mega e mosse Z (vedi LATEST_GEN). */
const gen = Generations.get(LATEST_GEN);
// Ogni colpo copia attaccante, difensore e mossa: la copia veloce dà lo stesso risultato in meno tempo
installFastClone();

/** Meteo e campi che entrano nel calcolo (Trick Room non cambia il danno). */
export type FieldCondition = Exclude<Condition, 'trickroom'>;
/** Quello che può esserci in campo in uno scontro: anche Gravity, solo nel Meta del doppio (2026-12-26). */
export type ClashCondition = FieldCondition | 'gravity';
/** Con Gravity le mosse sono più precise di due terzi. */
export const GRAVITY_ACCURACY = 5 / 3;

export interface HitOptions {
  conditions?: ClashCondition[];
  /** L'attaccante usa il Tera dichiarato nel set. */
  tera?: boolean;
  /** L'attaccante usa la mossa Z del suo cristallo (se è del tipo della mossa). */
  z?: boolean;
  boosts?: Partial<Record<'atk' | 'spa' | 'def' | 'spd' | 'spe', number>>;
  /** Aumenti di Difesa e Dif. Speciale del bersaglio (setup difensivo); un attaccante Unaware li ignora. */
  targetBoosts?: Partial<Record<'def' | 'spd', number>>;
  /** Tipo del colpo standard (`standardHit`); senza, un colpo senza tipo. */
  moveType?: string;
  /** Solo le mosse super efficaci sul bersaglio (la Coverage: il vantaggio di tipo, non il danno neutro). */
  superEffectiveOnly?: boolean;
  /** Il colpo lo riceve il team (le minacce del meta). Solo un'etichetta per chi legge: il danno è lo stesso. */
  incoming?: boolean;
  /**
   * Quanto conta l'effetto del primo colpo del difensore (Multiscale, Shadow Shield, Tera Shell): FIRST_HIT_SHARE,
   * o FIRST_HIT_SHARE_RECOVERY se il difensore torna a PS pieni (`firstHitShare` in defense.ts). Air Balloon sempre un quarto.
   */
  firstHitShare?: number;
  /**
   * Lotta in doppio: un attacco che colpisce i due avversari o tutti i vicini fa SPREAD_SHARE del danno su ciascuno
   * (il danno vero del doppio). Lo passa il voto nei formati di doppio (formatRules.ts hitRules); la Sfida no.
   */
  doubles?: boolean;
  /**
   * 2026-12-18 (Attacco turno per turno): il colpo com'è, senza le quote dei turni (due turni, ricarica, KO di chi
   * la usa) né lo STAB a metà di Protean/Libero, e senza la precisione (il danno quando colpisce; `accuracy` dice quanto
   * spesso): la giocata dei turni in offensePlan.ts conta cosa succede davvero. Le multicolpo tengono la loro media esatta.
   */
  turnByTurn?: boolean;
}

/** Bersagli di una mossa che in doppio colpisce i due avversari o tutti i vicini. */
export const SPREAD_TARGETS = new Set(['allAdjacentFoes', 'allAdjacent']);
/** In doppio la mossa colpisce più bersagli: sempre, o Expanding Force col Campo Psichico se chi la usa è a terra. */
export const hitsMany = (attacker: TeamSet, move: { id: string; target: string }, conditions: readonly ClashCondition[] = []): boolean =>
  SPREAD_TARGETS.has(move.target) || (move.id === 'expandingforce' && conditions.includes('psychicterrain') && grounded(attacker));
/**
 * In doppio una mossa a più bersagli fa il 75% del danno su ciascuno (2026-11-21, scelta dell'autore: il danno dev'essere
 * quello vero; il premio per averla è il ruolo "Mossa a più bersagli"). Contarla di più peggiorava il voto sulle partite.
 */
export const SPREAD_SHARE = 0.75;

/**
 * Effetti che valgono solo a PS pieni o fino al primo colpo: Multiscale e Shadow Shield dimezzano il danno, Tera Shell lo
 * rende poco efficace, Air Balloon dà l'immunità alla Terra finché non scoppia. Il voto misura colpi ripetuti: contano un
 * quarto del loro effetto, metà se il Pokémon si cura (torna a PS pieni e l'abilità si riaccende); Air Balloon non torna.
 * Scelta dell'utente 2026-11-06.
 */
export const FIRST_HIT_SHARE = 0.25;
export const FIRST_HIT_SHARE_RECOVERY = 0.5;
export const FIRST_HIT_ABILITIES = new Set(['multiscale', 'shadowshield', 'terashell']);

export interface Hit {
  move: string;
  /** Danno medio in quota dei PS del difensore, per la precisione della mossa (può superare 1). */
  expected: number;
  /** Danno minimo in quota dei PS, senza la precisione: ≥ 1 è un KO sicuro se colpisce. */
  min: number;
  /** Danno massimo in quota dei PS, senza la precisione: ≥ 1 è un KO possibile (la Difesa conta il caso peggiore). */
  max: number;
  /**
   * Vero quando il colpo è un colpo solo del calcolo, così com'è: `expected` è la media dei tiri e `min` / `max` sono i
   * tiri veri. Falso quando il numero è una stima o una media pesata (precisione sotto 100, Multiscale a quota, mosse a
   * due turni o con ricarica, lo sconto di Band/Specs, Supreme Overlord, Protean…): allora si mostra solo il numero.
   */
  exact?: boolean;
  /** La precisione della mossa (0–1) se è sotto 100 e si tira una volta sola: già dentro `expected`, qui per mostrarla. */
  accuracy?: number;
  /** Il tipo con cui la mossa colpisce davvero (Pixilate, Ivy Cudgel, Tera Blast…) e se è super efficace sul bersaglio (bacche di resistenza, Weakness Policy). */
  type?: string; superEffective?: boolean;
}

/** Il danno da tiro minimo a tiro massimo in % dei PS, come il calc di Showdown ("79–93%"): solo da mostrare. */
export type PctRange = readonly [number, number];

/**
 * La forbice dei tiri di un colpo in % dei PS, arrotondata come la carta della Sfida e senza tetto a 100 (oltre è un KO).
 * `cut` è il fattore già applicato al numero mostrato (gli schermi del team). Null senza colpo o se non fa danno.
 */
export function pctRange(hit: { min: number; max: number } | null | undefined, cut = 1): PctRange | null {
  if (!hit || hit.max <= 0) return null;
  // In basso come i numeri dei tooltip (Math.floor): un danno fra il minimo e il massimo resta dentro la forbice
  return [Math.floor(100 * hit.min * cut + 1e-9), Math.floor(100 * hit.max * cut + 1e-9)];
}

/**
 * La forbice dei tiri da mostrare accanto al numero di quel colpo: solo se il colpo è uno vero del calcolo (`exact`) e il
 * suo danno medio sta fra il minimo e il massimo. Con una stima o una media pesata null: si mostra solo il numero.
 */
export function hitRange(hit: Hit | null | undefined): PctRange | null {
  if (!hit?.exact || hit.max <= 0) return null;
  if (hit.expected < hit.min - 1e-9 || hit.expected > hit.max + 1e-9) return null;
  return pctRange(hit);
}

const WEATHER: Partial<Record<ClashCondition, 'Sun' | 'Rain' | 'Sand' | 'Snow'>> = { sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow' };
const TERRAIN: Partial<Record<ClashCondition, 'Electric' | 'Psychic' | 'Grassy' | 'Misty'>> = {
  electricterrain: 'Electric', psychicterrain: 'Psychic', grassyterrain: 'Grassy', mistyterrain: 'Misty',
};

/** Il colpo è super efficace sui tipi del bersaglio; Freeze-Dry lo è sempre sull'Acqua. */
function superEffective(type: string, moveId: string, types: string[]): boolean {
  if (!dex.getImmunity(type, types)) return false;
  const water = moveId === 'freezedry' && types.includes('Water');
  return water || dex.getEffectiveness(type, types) > 0;
}

/** La mossa a due turni parte subito: Solar Beam/Blade al sole, Electro Shot con la pioggia, o con la Power Herb. */
export function instantCharge(id: string, conditions: ClashCondition[], item: string): boolean {
  if (toID(item) === 'powerherb') return true;
  if ((id === 'solarbeam' || id === 'solarblade') && conditions.includes('sun')) return true;
  return id === 'electroshot' && conditions.includes('rain');
}

/**
 * Un bersaglio può avere tipi e difese base sovrascritti: il manichino della Coverage di tipi e della Potenza è un
 * Pokémon di un solo tipo con le difese medie di quel tipo.
 */
export type Target = TeamSet & {
  types?: string[]; baseStats?: Partial<Record<'hp' | 'atk' | 'def' | 'spa' | 'spd', number>>;
  /** Il peso del manichino (il peso tipico del tipo): Low Kick, Grass Knot, Heavy Slam e Heat Crash dipendono da questo. */
  weightkg?: number;
  /** Il difensore senza gli effetti del primo colpo (abilità neutra, niente Air Balloon): per la quota di `firstHitShare`. */
  noFirstHit?: boolean;
};

/** Chiave del set per il contenuto: le proposte creano set sempre nuovi, uguali a quelli già calcolati. */
// I set non si modificano mai (ogni cambio ne crea uno nuovo): la chiave si calcola una volta per oggetto
const setKeys = new WeakMap<object, string>();
export const setKey = (set: Target): string => {
  let key = setKeys.get(set);
  if (key === undefined) {
    key = JSON.stringify([set.species, set.item, set.ability, set.moves, set.nature, set.evs, set.ivs ?? null, set.teraType ?? null, set.types ?? null, set.baseStats ?? null, set.weightkg ?? null, !!set.noFirstHit]);
    setKeys.set(set, key);
  }
  return key;
};

/**
 * Un numero per ogni set (dal suo contenuto, setKey): le chiavi delle memorie dei calcoli restano corte. Ogni chiamata
 * dà una numerazione a sé; oltre `cap` set l'elenco si svuota, ma i numeri non si riusano mai, così le memorie già
 * piene non si confondono.
 */
export function setNumbering(cap: number): (set: Target) => number {
  const ids = new Map<string, number>();
  onForget(() => ids.clear());
  let next = 0;
  return set => {
    const key = setKey(set);
    let id = ids.get(key);
    if (id === undefined) { if (ids.size >= cap) ids.clear(); id = next++; ids.set(key, id); }
    return id;
  };
}

/** Cache limitate: oltre il limite si svuotano (i Pokémon e le mosse della libreria si riusano, il calcolo li copia). */
const LIMIT = 20000;
function cached<V>(cache: Map<string, V>, key: string, make: () => V): V {
  if (cache.has(key)) return cache.get(key)!;
  if (cache.size >= LIMIT) cache.clear();
  const value = make();
  cache.set(key, value);
  return value;
}
const pokemon = new Map<string, Pokemon | null>();
const moves = new Map<string, CalcMove | null>();
const fields = new Map<string, Field>();
/**
 * Colpi già calcolati (attaccante, difensore e opzioni per contenuto): i voti dei candidati rifanno quasi tutti gli stessi
 * colpi fra i membri del team, le minacce del meta e i manichini, e cambiano solo quelli del candidato. Stesso risultato,
 * calcolato una volta.
 */
const hits = new Map<string, Hit | null>();
export type HitEntry = [string, Hit | null];
/** I colpi usati da quando si registra (recordHits), calcolati ora o già in memoria. */
let used: Map<string, Hit | null> | null = null;
function keptHit(key: string, make: () => Hit | null): Hit | null {
  const hit = cached(hits, key, make);
  used?.set(key, hit);
  return hit;
}
/** Fa `run` e dà anche i colpi che ha usato: si mandano a un altro motore (primeHits), che non li rifà (readyTeam.ts). */
export function recordHits<T>(run: () => T): { value: T; hits: HitEntry[] } {
  const outer = used;
  const mine = (used = new Map<string, Hit | null>());
  try {
    return { value: run(), hits: [...mine] };
  } finally {
    used = outer;
  }
}
/**
 * Si stanno registrando i colpi: le memorie sopra i colpi (copertura, danni, difesa) non rispondono, o i colpi dietro un
 * risultato già pronto mancherebbero dall'elenco. Rifarli costa poco: i colpi sono già in memoria.
 */
export const recordingHits = (): boolean => used !== null;
/** Mette in memoria i colpi calcolati da un altro motore con gli stessi dati. */
export function primeHits(entries: HitEntry[]): void {
  for (const [key, hit] of entries) hits.set(key, hit);
}

/** Abilità che impediscono lo stato dello strumento: bruciore (Water Veil, Water Bubble, Thermal Exchange) o tutti e due. */
const NO_BURN = new Set(['waterveil', 'waterbubble', 'thermalexchange']);
const NO_POISON = new Set(['immunity', 'pastelveil']);
const NO_STATUS = new Set(['comatose', 'purifyingsalt']);

/**
 * Lo stato che il membro si dà da solo con lo strumento: Flame Orb scotta, Toxic Orb avvelena gravemente. Null se non ha
 * l'Orb o ne è immune (Fuoco col bruciore, Veleno e Acciaio col veleno, o l'abilità). Vale per il danno (Guts, Facade,
 * Toxic Boost, Marvel Scale, il bruciore che dimezza l'Attacco) e per il Recupero (la perdita, Poison Heal).
 */
export function orbStatus(set: Target): 'brn' | 'tox' | null {
  const item = toID(set.item);
  if (item !== 'flameorb' && item !== 'toxicorb') return null;
  const ability = toID(battleAbility(set));
  const types: string[] = set.types ?? battleSpecies(set)?.types ?? [];
  if (NO_STATUS.has(ability)) return null;
  if (item === 'flameorb') return types.includes('Fire') || NO_BURN.has(ability) ? null : 'brn';
  return types.includes('Poison') || types.includes('Steel') || NO_POISON.has(ability) ? null : 'tox';
}

/** Il Pokémon della libreria dal set: forma in battaglia (la Mega), abilità, strumento, natura, EV e IV. */
function toPokemon(set: Target, options: HitOptions = {}, role: 'attacker' | 'defender' = 'attacker'): Pokemon | null {
  const tail = `|${JSON.stringify(options.boosts ?? null)}|${!!options.tera}|${role}`;
  return cached(pokemon, setKey(set) + tail, () => cached(pokemon, bodyKey(set) + tail, () => buildPokemon(set, options, role)));
}
/** Il set senza le mosse, che alla libreria non servono: due set che cambiano solo lì sono lo stesso Pokémon. */
const bodyKeys = new WeakMap<object, string>();
const bodyKey = (set: Target): string => {
  let key = bodyKeys.get(set);
  // Le mosse vuote come segno: nessun set vero ha la stessa chiave con un Pokémon diverso
  if (key === undefined) { key = set.moves.length ? setKey({ ...set, moves: [] }) : setKey(set); bodyKeys.set(set, key); }
  return key;
};

/**
 * Nomi che la libreria conosce: Aegislash attacca in forma Blade e difende in Shield;
 * le forme solo estetiche (Gastrodon-East, Vivillon-Polar…) sono la specie base.
 */
function calcNames(name: string, baseSpecies: string, role: 'attacker' | 'defender'): string[] {
  if (baseSpecies === 'Aegislash') return [role === 'attacker' ? 'Aegislash-Blade' : 'Aegislash-Shield'];
  return name === baseSpecies ? [name] : [name, baseSpecies];
}

function buildPokemon(set: Target, options: HitOptions, role: 'attacker' | 'defender'): Pokemon | null {
  const species = battleSpecies(set);
  if (!species) return null;
  for (const name of calcNames(species.name, species.baseSpecies, role)) {
    const built = tryPokemon(name, set, options);
    if (built) return built;
  }
  return null;
}

/** L'abilità per la libreria; senza gli effetti del primo colpo (`noFirstHit`) una neutra al posto di Multiscale & co. */
function calcAbility(set: Target): string | undefined {
  const ability = battleAbility(set);
  return set.noFirstHit && FIRST_HIT_ABILITIES.has(toID(ability)) ? 'Pressure' : ability || undefined;
}

/** La quota dell'effetto del primo colpo del difensore, o null se non ne ha. Air Balloon sempre un quarto. */
function firstHitOf(defender: Target, options: HitOptions): number | null {
  if (defender.noFirstHit) return null;
  if (toID(defender.item) === 'airballoon') return FIRST_HIT_SHARE;
  return FIRST_HIT_ABILITIES.has(toID(battleAbility(defender))) ? options.firstHitShare ?? FIRST_HIT_SHARE : null;
}

/** Il colpo col difensore con e senza l'effetto del primo colpo, mescolati secondo la quota. */
function withFirstHit(defender: Target, options: HitOptions, hit: (target: Target) => Hit | null): Hit | null {
  const share = firstHitOf(defender, options);
  if (share === null) return hit(defender);
  const on = hit(defender);
  const off = hit({ ...defender, noFirstHit: true });
  if (!on || !off) return on ?? off;
  const mix = (a: number, b: number) => b + share * (a - b);
  // Una media pesata di due colpi: niente forbice
  return { move: off.move, expected: mix(on.expected, off.expected), min: mix(on.min, off.min), max: mix(on.max, off.max), exact: false };
}

/** Il nome dello strumento come lo vuole la libreria ("choice band" → "Choice Band"); niente se sconosciuto. */
function knownItem(item: string): string | undefined {
  const found = item ? dex.items.get(item) : null;
  return found?.exists ? found.name : undefined;
}

/**
 * Abilità che alzano una statistica quando il Pokémon entra (2026-11-30): Dauntless Shield la Difesa, Intrepid Sword
 * l'Attacco. La libreria non lo fa da sola: senza, Zamazenta prendeva i colpi fisici con la Difesa nuda.
 */
const ENTRY_BOOST: Record<string, 'atk' | 'def'> = { dauntlessshield: 'def', intrepidsword: 'atk' };
function withEntryBoost(set: Target, boosts: HitOptions['boosts']): HitOptions['boosts'] {
  const stat = ENTRY_BOOST[toID(battleAbility(set as TeamSet))];
  return stat ? { ...boosts, [stat]: Math.min(6, (boosts?.[stat] ?? 0) + 1) } : boosts;
}

function tryPokemon(name: string, set: Target, options: HitOptions): Pokemon | null {
  try {
    return new Pokemon(gen, name, {
      ability: calcAbility(set),
      // Strumento e natura sconosciuti non fanno fallire il calcolo (il Pokémon sparirebbe): niente strumento, natura neutra
      item: set.noFirstHit && toID(set.item) === 'airballoon' ? undefined : knownItem(set.item),
      nature: set.nature && dex.natures.get(set.nature).exists ? dex.natures.get(set.nature).name : undefined,
      evs: set.evs,
      ivs: set.ivs,
      boosts: withEntryBoost(set, options.boosts),
      // Protosynthesis / Quark Drive: la libreria li accende solo con questo campo. Statistica più alta ×1,3 (×1,5 la Velocità) con la
      // Booster Energy o col sole / campo elettrico del calcolo (il campo dei compagni: vedi offense.ts)
      boostedStat: 'auto',
      status: orbStatus(set) ?? undefined,
      teraType: options.tera && set.teraType ? set.teraType as Pokemon['teraType'] : undefined,
      overrides: set.types || set.baseStats || set.weightkg ? {
        ...(set.weightkg ? { weightkg: set.weightkg } : {}),
        ...(set.types ? { types: set.types as [Pokemon['types'][0]] } : {}),
        // Il manichino: le difese medie del tipo, il resto 100 (non conta per chi riceve il colpo)
        ...(set.baseStats ? { baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100, ...set.baseStats } } : {}),
      } : undefined,
    });
  } catch {
    return null;
  }
}

function toField(conditions: ClashCondition[] = []): Field {
  return cached(fields, conditions.join(','), () => {
    const weather = conditions.map(c => WEATHER[c]).find(Boolean);
    const terrain = conditions.map(c => TERRAIN[c]).find(Boolean);
    return new Field({ weather, terrain, isGravity: conditions.includes('gravity') });
  });
}

/**
 * La mossa per la libreria. L'abilità decide quanti colpi fa una multicolpo (Skill Link 5); `hits` li fissa a mano
 * (Loaded Dice, che la libreria ignora: vedi `diceHits`).
 */
function toMove(name: string, useZ: boolean, ability: string, item: string, hits?: number): CalcMove | null {
  return cached(moves, `${name}|${useZ}|${ability}|${item}|${hits ?? ''}`, () => {
    try {
      return new CalcMove(gen, name, { useZ, ability: (ability || undefined) as CalcMove['ability'], item: (item || undefined) as CalcMove['item'], ...(hits ? { hits } : {}) });
    } catch {
      return null;
    }
  });
}

/**
 * Quanti colpi fa una multicolpo con Loaded Dice: 4 o 5 per quelle da 2-5 colpi; Population Bomb da 4 a 10 (come su
 * Showdown, con la precisione tirata una volta sola; 2026-11-08: prima restava ai 10 della libreria, +43%).
 * Senza Loaded Dice, con Skill Link (già 5 colpi) o per le altre mosse, quelli che decide la libreria (un solo calcolo).
 */
function diceHits(move: NonNullable<ReturnType<typeof getMove>>, item: string, ability: string): (number | undefined)[] {
  if (toID(item) !== 'loadeddice' || toID(ability) === 'skilllink') return [undefined];
  const range = move.multihit;
  if (Array.isArray(range) && range[0] === 2 && range[1] === 5) return [4, 5];
  if (range === 10 && move.multiaccuracy) return [4, 5, 6, 7, 8, 9, 10];
  return [undefined];
}

/** Mosse che con la pioggia non mancano mai (Thunder e Hurricane col sole scendono al 50%). */
const RAIN_SURE = new Set(['thunder', 'hurricane', 'bleakwindstorm', 'wildboltstorm', 'sandsearstorm']);
const SUN_HALF = new Set(['thunder', 'hurricane']);

/**
 * La precisione della mossa col meteo (2026-11-08): con la pioggia Thunder, Hurricane e le tempeste di Enamorus,
 * Thundurus e Landorus non mancano, col sole Thunder e Hurricane fanno 50%, con la neve Blizzard non manca.
 * Come in partita, per pioggia e sole conta il meteo del bersaglio: con l'Utility Umbrella resta la precisione normale.
 */
function weatherAccuracy(moveId: string, base: number, conditions: ClashCondition[], defenderItem = ''): number {
  if (conditions.includes('snow') && moveId === 'blizzard') return 1;
  const umbrella = toID(defenderItem) === 'utilityumbrella';
  if (conditions.includes('rain') && RAIN_SURE.has(moveId) && !umbrella) return 1;
  if (conditions.includes('sun') && SUN_HALF.has(moveId) && !umbrella) return 0.5;
  return base;
}

/**
 * La precisione con abilità e strumenti (2026-11-08): No Guard (di chi attacca o di chi difende) non fa mancare,
 * Compound Eyes ×1,3, Victory Star ×1,1, Wide Lens ×1,1, Hustle ×0,8 sulle mosse fisiche; mai sopra il 100%.
 */
function modifiedAccuracy(accuracy: number, attacker: TeamSet, defender: TeamSet, category: string): number {
  const ability = toID(battleAbility(attacker));
  if (ability === 'noguard' || toID(battleAbility(defender)) === 'noguard') return 1;
  let mult = ability === 'compoundeyes' ? 1.3 : ability === 'victorystar' ? 1.1 : 1;
  if (toID(attacker.item) === 'widelens') mult *= 1.1;
  if (ability === 'hustle' && category === 'Physical') mult *= 0.8;
  return Math.min(1, accuracy * mult);
}

/**
 * La mossa diventa una mossa Z col cristallo del set: un cristallo di tipo (Firium Z) per le mosse d'attacco di quel tipo,
 * o un cristallo unico (Kommonium Z) per la sua mossa (Clanging Scales) sul suo Pokémon (Kommo-o). La libreria non
 * controlla il cristallo: lo fa questa funzione.
 */
function zPowered(set: TeamSet, move: NonNullable<ReturnType<typeof getMove>>): boolean {
  if (move.category === 'Status') return false;
  const item = dex.items.get(set.item ?? '');
  if (!item.exists) return false;
  if (item.zMoveType) return item.zMoveType === move.type;
  if (!item.zMove || !item.zMoveFrom || toID(item.zMoveFrom) !== move.id) return false;
  const species = battleSpecies(set);
  return !!species && (item.itemUser ?? []).some(user => user === species.name || user === species.baseSpecies);
}

/** Il set ha una mossa Z (come contano Tera e mossa Z: offensePlan.ts, defense.ts). */
export const hasZMove = (set: TeamSet): boolean => set.moves.some(name => {
  const move = getMove(name);
  return !!move && zPowered(set, move);
});

/**
 * Le opzioni nella chiave dei colpi già calcolati, scritte in un modo solo: un'opzione spenta o assente è la stessa cosa,
 * `incoming` non cambia il danno, e la quota del primo colpo conta solo se il difensore ha quell'effetto. Così Offesa,
 * Difesa e prova di sfondamento riusano lo stesso colpo anche quando lo chiedono con opzioni scritte diversamente.
 */
function optionsKey(defender: Target, o: HitOptions): string {
  const some = (boosts?: Partial<Record<string, number>>) => (boosts && Object.values(boosts).some(Boolean) ? JSON.stringify(boosts) : '');
  return [
    o.conditions?.join(',') ?? '', o.tera ? 1 : 0, o.z ? 1 : 0, some(o.boosts), some(o.targetBoosts), o.moveType ?? '',
    o.superEffectiveOnly ? 1 : 0, firstHitOf(defender, o) ?? '', o.doubles ? 1 : 0, o.turnByTurn ? 1 : 0,
  ].join(';');
}

/** Come bestHit, ma senza tenerlo in memoria: per chi ha già le sue tabelle (clashArena.ts). */
export const freshHit = (attacker: TeamSet, defender: Target, options: HitOptions = {}): Hit | null =>
  withFirstHit(defender, options, target => bestHitOn(attacker, target, options));

/** Il colpo migliore del set contro il difensore (mai terastallizzato); null senza mosse d'attacco o se la libreria non conosce i Pokémon. */
export function bestHit(attacker: TeamSet, defender: Target, options: HitOptions = {}): Hit | null {
  return keptHit(`best|${setKey(attacker)}|${setKey(defender)}|${optionsKey(defender, options)}`,
    () => freshHit(attacker, defender, options));
}

/** Quello che si legge di un calcolo della libreria: il danno dei tiri (null se non c'è), quello di ogni colpo di una mossa che tira la precisione a ogni colpo, il tipo con cui colpisce. */
interface Damage { sums: ReturnType<typeof rollSums>; hits: number[] | null; type: string }
/**
 * I calcoli della libreria già fatti, per attaccante, difensore, mossa e campo (2026-12-27, velocità): `hits` tiene il colpo
 * migliore di un set intero, ma chi prova una mossa diversa (Migliora i set) o un altro set pronto dello stesso Pokémon rifaceva
 * anche le altre tre. Gli oggetti della libreria sono in memoria (`cached`): ognuno col suo numero.
 */
const damages = new Map<number, Map<number, Damage | null>>();
let damageCount = 0;
const DAMAGE_LIMIT = 150_000;
onForget(() => { for (const cache of [pokemon, moves, fields, hits, damages]) cache.clear(); damageCount = 0; });
const partIds = new WeakMap<object, number>();
let lastPart = 0;
const partId = (part: object): number => {
  let id = partIds.get(part);
  if (id === undefined) partIds.set(part, (id = ++lastPart));
  return id;
};
/** Il danno della mossa; un errore della libreria si ripete uguale (chi chiama salta la mossa). */
function damageOf(own: Pokemon, target: Pokemon, move: CalcMove, field: Field): Damage {
  // Fino a 2^26 oggetti per lato: i due numeri insieme restano esatti
  const pair = partId(own) * 0x4000000 + partId(target), kind = partId(move) * 0x4000000 + partId(field);
  let known = damages.get(pair);
  if (!known) { known = new Map(); damages.set(pair, known); }
  let found = known.get(kind);
  if (found === undefined) {
    try {
      const { damage, move: used } = calculate(gen, own, target, move, field);
      found = { sums: rollSums(damage), hits: move.multiaccuracy ? hitAverages(damage) : null, type: used.type };
    } catch {
      found = null;
    }
    if (++damageCount > DAMAGE_LIMIT) { damages.clear(); damageCount = 0; }
    known.set(kind, found);
  }
  if (!found) throw new Error('danno');
  return found;
}

function bestHitOn(attacker: TeamSet, defender: Target, options: HitOptions): Hit | null {
  const own = toPokemon(attacker, options);
  const target = toPokemon(defender, {}, 'defender');
  if (!own || !target) return null;
  const field = toField(options.conditions);
  // Lo sconto di Band e Specs si applica come PS del difensore più alti di un nono: danno ×0,9 su tutte le misure
  // (solo quando attacca un membro del team: chi riceve il colpo prende il danno pieno)
  const hp = target.maxHP();
  const types = target.types as string[];
  let best: Hit | null = null;
  for (const name of attacker.moves) {
    const data = getMove(name);
    if (!data || data.category === 'Status' || IF_TARGET_PRIORITY.has(data.id)) continue;
    // Con Gravity non si usano le mosse che si staccano da terra (Fly, High Jump Kick…)
    const gravity = !!options.conditions?.includes('gravity');
    if (gravity && data.flags.gravity) continue;
    // Una mossa Z non manca mai (2026-11-08: prima teneva la precisione della mossa di base)
    const useZ = !!options.z && !data.ohko && zPowered(attacker, data);
    // Doppio: una mossa a più bersagli fa meno danno su ciascuno (la mossa Z che ne nasce colpisce un bersaglio solo)
    const spread = options.doubles && !useZ && hitsMany(attacker, data, options.conditions) ? SPREAD_SHARE : 1;
    const accuracy = useZ || data.accuracy === true ? 1 : data.ohko
      ? (toID(battleAbility(attacker)) === 'noguard' ? 1 : data.accuracy / 100)
      : modifiedAccuracy(weatherAccuracy(data.id, data.accuracy / 100, options.conditions ?? [], defender.item) * (gravity ? GRAVITY_ACCURACY : 1), attacker, defender, data.category);
    // Mosse OHKO (Sheer Cold, Fissure): la libreria non le calcola; KO se colpiscono, salvo immunità
    if (data.ohko) {
      if (options.superEffectiveOnly && !superEffective(data.type, data.id, types)) continue;
      const immune = !dex.getImmunity(data.type, types) || (data.ohko === 'Ice' && types.includes('Ice'));
      // Turno per turno la precisione la gioca offensePlan.ts (colpisce o manca): qui il colpo quando colpisce
      const hit: Hit = { move: data.name, expected: immune ? 0 : options.turnByTurn ? 1 : accuracy, min: immune ? 0 : 1, max: immune ? 0 : 1, exact: accuracy === 1, ...(accuracy < 1 ? { accuracy } : {}) };
      if (!best || hit.expected > best.expected) best = hit;
      continue;
    }
    // Loaded Dice: la media dei colpi possibili, ognuno col suo calcolo (la libreria ne conterebbe sempre quelli di base)
    const hitCounts = useZ ? [undefined] : diceHits(data, attacker.item, battleAbility(attacker));
    const calcMoves = hitCounts.map(hits => toMove(data.name, useZ, battleAbility(attacker), knownItem(attacker.item) ?? '', hits));
    if (calcMoves.some(m => !m)) continue;
    try {
      const results = calcMoves.map(m => damageOf(own, target, m!, field));
      // La Coverage vuole il vantaggio di tipo: si guarda il tipo con cui la mossa colpisce davvero (Pixilate, Ivy Cudgel, Tera Blast…)
      if (options.superEffectiveOnly && !superEffective(results[0].type, data.id, types)) continue;
      const all = results.map(r => r.sums);
      if (all.some(x => !x)) continue;
      // Triple Axel, Population Bomb…: ogni colpo tira la precisione e la mossa si ferma al primo che manca (salvo Loaded
      // Dice o Skill Link, che la tirano una volta sola): il colpo k vale con probabilità precisione^k
      const perHit = data.multiaccuracy && accuracy < 1 && !diceOrLink(attacker) ? results[0].hits : null;
      const avg = perHit
        ? perHit.reduce((acc, x, k) => acc + x * accuracy ** k, 0)
        : all.reduce((acc, x) => acc + x!.avg, 0) / all.length;
      const low = Math.min(...all.map(x => x!.low));
      const high = Math.max(...all.map(x => x!.high));
      // Mosse a due turni (Solar Blade, Meteor Beam…): un colpo ogni due turni, salvo sole/pioggia giusti o Power Herb
      const twoTurn = data.flags.charge && !instantCharge(data.id, options.conditions ?? [], attacker.item) ? 0.5 : 1;
      // Ricarica (Hyper Beam, Giga Impact): un colpo ogni due turni, metà. KO di chi la usa (Explosion, Final Gambit):
      // una volta a partita, un quarto come Tera e mosse Z
      // La mossa Z non carica, non ricarica e non manda KO chi la usa (Bloom Doom da Solar Beam, Breakneck Blitz da Explosion)
      const charge = useZ || options.turnByTurn ? 1 : twoTurn * (data.flags.recharge ? RECHARGE_SHARE : 1) * (data.selfdestruct ? SELF_KO_SHARE : 1);
      // Eruption, Water Spout, Dragon Energy: piene solo a PS pieni (la libreria le calcola così); il massimo resta pieno
      const hpScaled = !useZ && HP_SCALED.has(data.id) ? HP_SCALED_SHARE : 1;
      // Supreme Overlord a metà partita, Protean/Libero con lo STAB in più a metà (vedi OVERLORD_SHARE, PROTEAN_STAB)
      const ability = overlordScale(attacker) * (options.turnByTurn ? 1 : proteanScale(attacker, results[0].type, !!options.tera && !!attacker.teraType));
      // Un colpo vero del calcolo (la forbice si può mostrare) solo senza stime sopra: precisione, turni, PS, abilità, sconto di Band/Specs
      const exact = !perHit && accuracy === 1 && charge === 1 && hpScaled === 1 && ability === 1 && hp === target.maxHP();
      const hitRate = options.turnByTurn && !perHit ? 1 : accuracy;
      const hit: Hit = { move: data.name, expected: (avg / hp) * hitRate * charge * hpScaled * ability * spread, min: (low / hp) * charge * hpScaled * ability * spread, max: (high / hp) * charge * ability * spread, exact, ...(accuracy < 1 && !perHit ? { accuracy } : {}), type: results[0].type, superEffective: superEffective(results[0].type, data.id, types) };
      if (!best || hit.expected > best.expected) best = hit;
    } catch {
      // Una mossa che la libreria non sa calcolare non conta
    }
  }
  return best;
}

/** Mosse con ricarica: metà (un colpo ogni due turni, come le mosse a due turni). */
export const RECHARGE_SHARE = 0.5;
/** Mosse che mandano KO chi le usa: un quarto (una volta a partita, come Tera e mosse Z). */
export const SELF_KO_SHARE = 0.25;
/**
 * Mosse che perdono potenza coi PS di chi le usa (Eruption, Water Spout, Dragon Energy: 150 a PS pieni, 75 a metà).
 * Come gli effetti del primo colpo (FIRST_HIT_SHARE): piene per un quarto, a metà potenza per il resto, ×0,625 sul danno
 * medio e sul minimo (2026-11-09, controllo 2 punto 3.5: prima contavano sempre 150, e la salita sceglieva Heatran con
 * Eruption). Il massimo resta pieno: la Difesa guarda il caso peggiore, un colpo a PS pieni.
 */
const HP_SCALED = new Set(['eruption', 'waterspout', 'dragonenergy']);
const HP_SCALED_SHARE = FIRST_HIT_SHARE + (1 - FIRST_HIT_SHARE) * 0.5;
/**
 * Supreme Overlord: +10% per ogni compagno KO (fino a 5, ×1,5). Il calcolo partirebbe sempre da 0 KO: si conta il danno
 * di mezzo, ×1,25 (scelta dell'utente 2026-11-10, controllo 2 punto 3.13).
 */
export const OVERLORD_SHARE = 1.25;
/**
 * Protean e Libero: in Gen 9 (e in National Dex, con le stesse meccaniche) il tipo cambia solo alla prima mossa dopo
 * ogni entrata; la libreria dà lo STAB a ogni mossa. Lo STAB in più si conta a metà: ×1,25 invece di ×1,5 (2026-11-10).
 */
export const PROTEAN_STAB = 1.25;
export const isProtean = (set: Target) => ['protean', 'libero'].includes(toID(battleAbility(set)));
/** Quanto togliere al danno della libreria per Protean e Libero: il tipo della mossa non è del Pokémon e non c'è Tera. */
function proteanScale(attacker: Target, moveType: string, tera: boolean): number {
  if (!isProtean(attacker) || tera) return 1;
  const types: string[] = attacker.types ?? battleSpecies(attacker)?.types ?? [];
  if (types.includes(moveType)) return 1;
  // Il colpo senza tipo della Difesa non ha mai STAB
  return moveType === '???' ? 1 / 1.5 : PROTEAN_STAB / 1.5;
}
const overlordScale = (attacker: Target) => (toID(battleAbility(attacker)) === 'supremeoverlord' ? OVERLORD_SHARE : 1);
/** Mosse che funzionano solo se l'avversario usa una mossa con priorità (Upper Hand): non si contano. */
const IF_TARGET_PRIORITY = new Set(['upperhand']);
/** Mosse prioritarie che funzionano solo al primo turno in campo: qui valgono metà, nella giocata dell'Offesa falliscono dopo. */
export const FIRST_TURN = new Set(['fakeout', 'firstimpression']);
/** Mosse prioritarie che falliscono se l'avversario non attacca (setup, mosse di stato): tre quarti. */
export const IF_ATTACKED = new Set(['suckerpunch', 'thunderclap']);

/** Loaded Dice o Skill Link: le mosse che tirano la precisione a ogni colpo la tirano una volta sola. */
const diceOrLink = (set: TeamSet) => toID(set.item) === 'loadeddice' || toID(battleAbility(set)) === 'skilllink';

/** Il danno medio di ogni colpo di una multicolpo, in ordine. */
function hitAverages(result: unknown): number[] {
  const damage = result as number | number[] | number[][];
  const hits = (Array.isArray(damage) ? (Array.isArray(damage[0]) ? damage : [damage]) : [[damage]]) as number[][];
  return hits.map(rolls => rolls.reduce((a, b) => a + b, 0) / rolls.length);
}

/** Mosse multicolpo e Parental Bond: la libreria dà un elenco di tiri per ogni colpo, da sommare. */
function rollSums(result: unknown): { avg: number; low: number; high: number } | null {
  const damage = result as number | number[] | number[][];
  const hits = (Array.isArray(damage) ? (Array.isArray(damage[0]) ? damage : [damage]) : [[damage]]) as number[][];
  if (!hits.length || !hits[0].length) return null;
  return {
    avg: hits.reduce((acc, rolls) => acc + rolls.reduce((a, b) => a + b, 0) / rolls.length, 0),
    low: hits.reduce((acc, rolls) => acc + Math.min(...rolls), 0),
    high: hits.reduce((acc, rolls) => acc + Math.max(...rolls), 0),
  };
}

/**
 * Potenza del colpo standard. 100 dal 2026-12-26 (scelta dell'utente, prima 85), insieme all'attaccante medio di
 * `dummyAttacker` (defense.ts): prima era il quarto più forte di ogni tipo. I voti dei team da torneo si muovono di 0,4 in media.
 */
export const STANDARD_POWER = 100;

/**
 * Colpo standard per la Difesa: potenza STANDARD_POWER, senza tipo (niente debolezze, resistenze, immunità né STAB),
 * con statistiche, EV, natura, strumento e abilità veri dell'attaccante contro il set vero del difensore.
 * Misura solo quanto il difensore regge, indipendentemente dalle mosse che l'attaccante porta.
 */
export function standardHit(attacker: Target, defender: Target, category: 'Physical' | 'Special', options: HitOptions = {}): Hit | null {
  return keptHit(`standard|${category}|${setKey(attacker)}|${setKey(defender)}|${optionsKey(defender, options)}`,
    () => withFirstHit(defender, options, target => standardHitOn(attacker, target, category, options)));
}

function standardHitOn(attacker: Target, defender: Target, category: 'Physical' | 'Special', options: HitOptions): Hit | null {
  const own = toPokemon(attacker, options);
  // Unaware ignora gli aumenti del bersaglio; la chiave della cache li contiene
  const targetBoosts = toID(battleAbility(attacker)) === 'unaware' ? undefined : options.targetBoosts;
  const target = toPokemon(defender, { boosts: targetBoosts }, 'defender');
  if (!own || !target) return null;
  // Il colpo tipizzato lo calcola la libreria (Wonder Guard ferma i non super efficaci); senza tipo vale un OHKO
  if (!options.moveType && toID(battleAbility(defender as TeamSet)) === 'wonderguard') return { move: category, expected: 1, min: 1, max: 1, exact: true };
  // Il colpo fisico è di contatto (come quasi tutte le mosse fisiche: Fluffy, Tough Claws), lo speciale no
  const type = options.moveType ?? '???';
  const move = cached(moves, `standard|${category}|${type}`, () => new CalcMove(gen, 'Tackle', {
    overrides: { type: type as never, basePower: STANDARD_POWER, category, flags: { contact: category === 'Physical' ? 1 : 0 } },
  }));
  if (!move) return null;
  const hp = target.maxHP();
  try {
    const { sums } = damageOf(own, target, move, toField(options.conditions));
    if (!sums) return null;
    const ability = overlordScale(attacker) * proteanScale(attacker, type, !!options.tera && !!attacker.teraType);
    return { move: category, expected: sums.avg / hp * ability, min: sums.low / hp * ability, max: sums.high / hp * ability, exact: ability === 1 && hp === target.maxHP() };
  } catch {
    return null;
  }
}
