import { Field, Move, Pokemon } from '@smogon/calc';

/**
 * La libreria dei danni più veloce, con gli stessi risultati. Il voto del team fa migliaia di colpi (e sul telefono
 * secondi di calcolo prima che la pagina si mostri): il tempo andava quasi tutto in due cose della libreria.
 *
 * 1. Le domande "ha questa abilità / questo strumento / è questa mossa?" (hasAbility('Aerilate', 'Galvanize', …)): la
 *    libreria ricopia ogni volta i nomi in una lista nuova prima di cercarci dentro, e le chiama migliaia di volte per
 *    colpo. Qui la stessa ricerca, sui nomi così come arrivano.
 * 2. La copia di attaccante, difensore e mossa prima di ogni colpo (il calcolo ne cambia statistiche, boost e flag):
 *    la libreria ricostruisce tutto da capo, con una copia profonda dei dati della specie. Qui la copia riusa i dati
 *    della specie (la libreria non li cambia mai: cambia solo i campi del Pokémon) e copia a parte gli oggetti che il
 *    calcolo cambia: boost, statistiche (Wonder Room scambia anche le difese grezze), IV, EV, mosse, tipi e i flag della
 *    mossa (Long Reach, Punching Glove).
 *
 * tests/engine/fastCalc.test.ts confronta danni e descrizioni con la libreria com'è, su tanti colpi.
 */
let installed = false;

/** `value` è fra gli argomenti (come `[...args].includes(value)`, senza la lista nuova). */
function among(args: IArguments, value: unknown): boolean {
  for (let i = 0; i < args.length; i++) if (args[i] === value) return true;
  return false;
}

type Copier<T> = new (from: T) => T;
const copyStats = (s: Record<string, number>) => ({ hp: s.hp, atk: s.atk, def: s.def, spa: s.spa, spd: s.spd, spe: s.spe });
/**
 * Le copie coi campi scritti uno per uno (2026-12-27): nascono tutte con la stessa forma e il browser ci legge i campi
 * molto più in fretta che dopo Object.assign. Se la libreria cambia i suoi campi si torna alla copia generica.
 */
const PokemonCopy = function (this: Record<string, unknown>, p: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  this.species = p.species; this.gen = p.gen; this.name = p.name; this.types = [...p.types]; this.level = p.level; this.gender = p.gender;
  this.ability = p.ability; this.abilityOn = p.abilityOn; this.isDynamaxed = p.isDynamaxed; this.dynamaxLevel = p.dynamaxLevel;
  this.weightkg = p.weightkg; this.alliesFainted = p.alliesFainted; this.boostedStat = p.boostedStat; this.teraType = p.teraType; this.item = p.item;
  this.nature = p.nature; this.ivs = copyStats(p.ivs); this.evs = copyStats(p.evs); this.boosts = copyStats(p.boosts);
  this.rawStats = copyStats(p.rawStats); this.stats = copyStats(p.stats); this.originalCurHP = p.originalCurHP; this.status = p.status;
  this.toxicCounter = p.toxicCounter; this.moves = p.moves.slice();
} as unknown as Copier<Pokemon>;
(PokemonCopy as unknown as { prototype: unknown }).prototype = Pokemon.prototype;
const MoveCopy = function (this: Record<string, unknown>, m: any) { // eslint-disable-line @typescript-eslint/no-explicit-any
  this.originalName = m.originalName; this.hits = m.hits; this.timesUsedWithMetronome = m.timesUsedWithMetronome; this.gen = m.gen;
  this.name = m.name; this.ability = m.ability; this.item = m.item; this.useZ = m.useZ; this.useMax = m.useMax; this.overrideMove = m.overrideMove;
  this.overrides = m.overrides; this.bp = m.bp; this.type = m.type; this.category = m.category; this.timesUsed = m.timesUsed;
  this.secondaries = m.secondaries; this.target = m.target; this.recoil = m.recoil; this.hasCrashDamage = m.hasCrashDamage;
  this.mindBlownRecoil = m.mindBlownRecoil; this.struggleRecoil = m.struggleRecoil; this.isCrit = m.isCrit;
  this.isStellarFirstUse = m.isStellarFirstUse; this.drain = m.drain; this.flags = { ...(m.flags as object) }; this.priority = m.priority;
  this.ignoreDefensive = m.ignoreDefensive; this.overrideOffensiveStat = m.overrideOffensiveStat;
  this.overrideDefensiveStat = m.overrideDefensiveStat; this.overrideOffensivePokemon = m.overrideOffensivePokemon;
  this.overrideDefensivePokemon = m.overrideDefensivePokemon; this.breaksProtect = m.breaksProtect; this.isZ = m.isZ; this.isMax = m.isMax;
  this.multiaccuracy = m.multiaccuracy;
  // L'unico campo che ha solo qualche mossa (Draco Meteor, Superpower…)
  if (m.dropsStats !== undefined) this.dropsStats = m.dropsStats;
} as unknown as Copier<Move>;
(MoveCopy as unknown as { prototype: unknown }).prototype = Move.prototype;
/** La copia scritta ha tutti i campi di `from`: si guarda una volta, sul primo oggetto copiato. */
const complete = <T extends object>(Copy: Copier<T>, from: T): boolean => {
  const copy = new Copy(from);
  return Object.keys(from).every(key => key in copy);
};
let pokemonFits: boolean | null = null, moveFits: boolean | null = null;

function slowPokemon(p: Pokemon): Pokemon {
  const copy: Pokemon = Object.assign(Object.create(Pokemon.prototype) as Pokemon, p);
  copy.types = [...p.types] as Pokemon['types'];
  copy.ivs = { ...p.ivs };
  copy.evs = { ...p.evs };
  copy.boosts = { ...p.boosts };
  copy.rawStats = { ...p.rawStats };
  copy.stats = { ...p.stats };
  copy.moves = p.moves.slice();
  return copy;
}
function slowMove(m: Move): Move {
  const copy: Move = Object.assign(Object.create(Move.prototype) as Move, m);
  copy.flags = { ...m.flags };
  return copy;
}

type Names = (...names: string[]) => boolean;

export function installFastClone(): void {
  if (installed) return;
  installed = true;
  const pokemon = Pokemon.prototype as unknown as Record<string, unknown>;
  pokemon.hasAbility = function hasAbility(this: Pokemon) { return !!this.ability && among(arguments, this.ability); } as Names;
  pokemon.hasItem = function hasItem(this: Pokemon) { return !!this.item && among(arguments, this.item); } as Names;
  pokemon.hasStatus = function hasStatus(this: Pokemon) { return !!this.status && among(arguments, this.status); } as Names;
  pokemon.named = function named(this: Pokemon) { return among(arguments, this.name); } as Names;
  pokemon.hasType = function hasType(this: Pokemon) {
    const tera = this.teraType && this.teraType !== 'Stellar' ? this.teraType : null;
    for (let i = 0; i < arguments.length; i++) {
      if (tera ? tera === arguments[i] : (this.types as string[]).includes(arguments[i])) return true;
    }
    return false;
  } as Names;
  pokemon.hasOriginalType = function hasOriginalType(this: Pokemon) {
    for (let i = 0; i < arguments.length; i++) if ((this.types as string[]).includes(arguments[i])) return true;
    return false;
  } as Names;
  const move = Move.prototype as unknown as Record<string, unknown>;
  move.named = function named(this: Move) { return among(arguments, this.name); } as Names;
  move.hasType = function hasType(this: Move) { return among(arguments, this.type); } as Names;
  const field = Field.prototype as unknown as Record<string, unknown>;
  field.hasWeather = function hasWeather(this: Field) { return !!this.weather && among(arguments, this.weather); } as Names;
  field.hasTerrain = function hasTerrain(this: Field) { return !!this.terrain && among(arguments, this.terrain); } as Names;

  Pokemon.prototype.clone = function clone(this: Pokemon): Pokemon {
    return (pokemonFits ??= complete(PokemonCopy, this)) ? new PokemonCopy(this) : slowPokemon(this);
  };
  Move.prototype.clone = function clone(this: Move): Move {
    return (moveFits ??= complete(MoveCopy, this)) ? new MoveCopy(this) : slowMove(this);
  };
}

/** Le funzioni della libreria com'è, per il confronto nei test. */
const KEYS = {
  pokemon: ['hasAbility', 'hasItem', 'hasStatus', 'named', 'hasType', 'hasOriginalType', 'clone'],
  move: ['named', 'hasType', 'clone'],
  field: ['hasWeather', 'hasTerrain'],
} as const;
const protos = { pokemon: Pokemon.prototype, move: Move.prototype, field: Field.prototype } as unknown as Record<keyof typeof KEYS, Record<string, unknown>>;
const original = Object.fromEntries(Object.entries(KEYS).map(([k, keys]) => [k, Object.fromEntries(keys.map(key => [key, protos[k as keyof typeof KEYS][key]]))]));

/** Rimette la libreria com'è (solo per i test: confronto prima/dopo). */
export function uninstallFastClone(): void {
  for (const [k, fns] of Object.entries(original)) Object.assign(protos[k as keyof typeof KEYS], fns);
  installed = false;
}
