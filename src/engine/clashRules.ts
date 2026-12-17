import { IF_ATTACKED, type FieldCondition, type Target } from './damage';
import type { EngineData } from './data';
import { statsEntry } from './stats';
import { effectiveness, MOLD_BREAKERS } from './types';
import { attackSelfLoss, sustainParts } from './defense';
import { battleAbility, battleSpecies, dex, getMove, toID } from './dex';
import type { TeamSet } from './sets';

/**
 * Le regole di battaglia comuni alle prove del Meta del singolo (breakthrough.ts) e del doppio (pairClash.ts), in un
 * posto solo (2026-12-09, utente: «per non ripeterlo due volte»): Focus Sash, cali di statistiche, Sucker Punch,
 * strumenti Scelta, Protect, Intimidate, Taunt, Prankster, mosse di stato e i loro effetti.
 */

/**
 * Focus Sash nelle prove del Meta, singolo e doppio (2026-12-09, utente): chi è a vita piena e prende un colpo che lo
 * manderebbe KO resta con 1 PS, una volta sola. Non vale contro le mosse a più colpi (la Sash ferma solo il primo) e
 * non vale più dopo Knock Off o dopo qualunque danno (rocce comprese): conta solo la vita piena al momento del colpo.
 */
export const SASH_LEFT = 1 / 300;

const EPS = 1e-9;

/** Membri persi che valgono zero contro una minaccia (scelta dell'utente, 2026-11-27: l'ordine è già il migliore). */
export const LOST_FOR_ZERO = 2;
/**
 * Lo stesso nel doppio, contro una coppia vera del meta (2026-12-17, utente: "bisogna perderne 3, la panchina a 1"): hai
 * tre Pokémon per buttarne giù due, i due in campo e una sola riserva. Perderne due per due non è un fallimento.
 */
export const DUO_LOST_FOR_ZERO = 3;
/**
 * La franchigia (2026-11-28): fino a un terzo di membro perso contro una minaccia non costa niente. Chi la ferma entra
 * sempre su un colpo e paga le rocce: è il prezzo normale di una risposta buona (anche il miglior team trovato perde zero
 * solo contro 11 minacce su 40). Senza, il Meta aveva il tetto a 86 mentre le altre aree arrivano a 98–100; così il
 * massimo raggiungibile è 95. L'ordine dei team non cambia. Dal 2026-12-13 vale anche per il doppio (pairBreak.ts).
 */
export const LOST_FREE = 1 / 3;
/**
 * Se a fine scambio nessuno dei due è caduto la minaccia è fermata, ma un membro che non le ha tolto niente non la ferma
 * davvero: costa mezzo membro, a scalare fino a zero se le ha tolto tutta la vita che aveva. Valore scelto a mano: sui
 * controlli zero, mezzo e uno danno lo stesso ordine; da rivedere col livello del voto.
 */
export const STALL_COST = 0.5;
/** Regenerator: chi esce recupera un terzo. */
export const REGENERATOR = 1 / 3;

export const holdsSash = (set: TeamSet): boolean => toID(set.item) === 'focussash';

/**
 * Le bacche nello scontro (2026-12-11, utente: tutte quelle usate, singolo e doppio). Ognuna si mangia una volta (poi lo
 * strumento non c'è più: Unburden raddoppia la velocità); Ripen ne raddoppia l'effetto, Gluttony anticipa a metà vita
 * quelle che scattano a un quarto, Cheek Pouch cura un terzo in più, Cud Chew la rimangia alla fine del turno dopo,
 * Harvest la ritrova (al sole sempre, altrimenti un turno sì e uno no).
 */
/** Le bacche di resistenza: dimezzano il primo colpo super efficace del loro tipo (Chilan Berry: ogni colpo Normale). */
export const RESIST_BERRIES: Record<string, string> = {
  occaberry: 'Fire', passhoberry: 'Water', wacanberry: 'Electric', rindoberry: 'Grass', yacheberry: 'Ice', chopleberry: 'Fighting',
  kebiaberry: 'Poison', shucaberry: 'Ground', cobaberry: 'Flying', payapaberry: 'Psychic', tangaberry: 'Bug', chartiberry: 'Rock',
  kasibberry: 'Ghost', habanberry: 'Dragon', colburberry: 'Dark', babiriberry: 'Steel', chilanberry: 'Normal', roseliberry: 'Fairy',
};
/** A un quarto di vita curano un terzo. */
export const PINCH_HEAL_BERRIES = new Set(['figyberry', 'wikiberry', 'magoberry', 'aguavberry', 'iapapaberry']);
/** A un quarto di vita +1 a una statistica. */
export const PINCH_BOOST_BERRIES: Record<string, 'atk' | 'def' | 'spa' | 'spd' | 'spe'> = {
  liechiberry: 'atk', ganlonberry: 'def', petayaberry: 'spa', apicotberry: 'spd', salacberry: 'spe',
};
/** Le bacche che lo scontro conosce (le altre restano uno strumento qualsiasi). */
export const isClashBerry = (item: string): boolean => item === 'sitrusberry' || item === 'lumberry' || item === 'custapberry' || item === 'keeberry'
  || item === 'marangaberry' || item in RESIST_BERRIES || PINCH_HEAL_BERRIES.has(item) || item in PINCH_BOOST_BERRIES;

/** La mossa colpisce più volte (Bullet Seed, Dual Wingbeat, Surging Strikes…): la Sash non la ferma. */
export const multiHit = (move: string): boolean => !!getMove(move)?.multihit;

/** La vita dopo un colpo, con la Sash: `sash` vero se il bersaglio ha ancora la Sash e il colpo è di un colpo solo. */
export function afterHit(hp: number, damage: number, sash: boolean): number {
  const left = hp - damage;
  return sash && hp >= 1 - EPS && left <= EPS ? SASH_LEFT : left;
}

/**
 * Nelle prove del Meta (2026-12-09, utente) chi le ha sa cosa fa il bersaglio: le usa solo quando attacca, e allora
 * riescono sempre. Non si conta sull'errore dell'avversario.
 */
export const ifAttacked = (move: string): boolean => IF_ATTACKED.has(toID(move));

// ── Stadi delle statistiche ──

/** Il moltiplicatore di uno stadio (+1 = ×1,5; −1 = ×2/3). */
export const stage = (n: number): number => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));
export const clampStage = (n: number): number => Math.max(-6, Math.min(6, n));
/** Chi non prende i cali dagli avversari: abilità, Clear Amulet, e Covert Cloak o Shield Dust contro gli effetti secondari. */
const NO_FOE_DROP = new Set(['clearbody', 'whitesmoke', 'fullmetalbody', 'mirrorarmor', 'shielddust']);
export const dropImmune = (set: TeamSet): boolean => NO_FOE_DROP.has(toID(battleAbility(set))) || ['covertcloak', 'clearamulet'].includes(toID(set.item));

// ── Strumenti Scelta, Protect, Intimidate ──

/** Strumento Scelta o Gorilla Tactics: resta sul primo attacco che usa. */
export const holdsChoice = (set: TeamSet): boolean => ['choiceband', 'choicescarf', 'choicespecs'].includes(toID(set.item)) || toID(battleAbility(set)) === 'gorillatactics';
export const PROTECT_MOVES = new Set(['protect', 'detect', 'spikyshield', 'kingsshield', 'banefulbunker', 'silktrap', 'burningbulwark', 'obstruct']);
/** Abilità su cui Intimidate non fa effetto (o si ritorce: Defiant, Competitive e Contrary sono gestite a parte). */
export const NO_INTIMIDATE = new Set(['clearbody', 'whitesmoke', 'fullmetalbody', 'hypercutter', 'innerfocus', 'owntempo', 'oblivious', 'scrappy', 'guarddog', 'mirrorarmor']);

// ── Taunt e Prankster ──

const NO_TAUNT = new Set(['oblivious', 'aromaveil', 'goodasgold', 'magicbounce']);
/** Taunt non lo prende: Oblivious, Aroma Veil (sua o, in doppio, del compagno), Mental Herb, Good as Gold, Magic Bounce. */
export const tauntImmune = (set: TeamSet, ally?: TeamSet | null): boolean =>
  NO_TAUNT.has(toID(battleAbility(set))) || toID(set.item) === 'mentalherb' || (!!ally && toID(battleAbility(ally)) === 'aromaveil');
/** Una mossa di stato con Prankster fallisce sui tipi Buio e, sul Campo Psichico, su chi tocca terra. */
export const pranksterBlocked = (target: { types: string[]; grounded: boolean }, field: readonly FieldCondition[]): boolean =>
  target.types.includes('Dark') || (target.grounded && field.includes('psychicterrain'));

/** Le mosse di stato delle prove del Meta, in singolo e in doppio (spostate qui da breakthrough il 2026-12-09). */
export type StatusKind = 'brn' | 'par' | 'tox' | 'slp' | 'seed';
export const STATUS_MOVES: Record<string, { kind: StatusKind; accuracy: number }> = {
  willowisp: { kind: 'brn', accuracy: 0.85 }, thunderwave: { kind: 'par', accuracy: 0.9 }, glare: { kind: 'par', accuracy: 1 },
  nuzzle: { kind: 'par', accuracy: 1 }, stunspore: { kind: 'par', accuracy: 0.75 }, toxic: { kind: 'tox', accuracy: 0.9 },
  spore: { kind: 'slp', accuracy: 1 }, sleeppowder: { kind: 'slp', accuracy: 0.75 }, hypnosis: { kind: 'slp', accuracy: 0.6 }, yawn: { kind: 'slp', accuracy: 1 },
  leechseed: { kind: 'seed', accuracy: 0.9 },
};
/** Abilità che non prendono stati (o che li sfruttano: Guts, Quick Feet, Marvel Scale). */
/** Follow Me e Rage Powder: chi le usa attira i colpi (doppio). */
export const REDIRECT_MOVES = new Set(['followme', 'ragepowder']);
export const NO_STATUS = new Set(['goodasgold', 'magicbounce', 'purifyingsalt', 'comatose', 'guts', 'quickfeet', 'marvelscale', 'poisonheal', 'naturalcure', 'shedskin']);

/** Chi riceve uno stato: tipi, abilità, strumento, e se è immune agli stati in blocco. */
interface StatusTarget { types: string[]; ability: string; item: string; noStatus: boolean; earth: boolean }
/** Con che forza attecchisce lo stato sul bersaglio (0 = immune; sotto 1 la precisione della mossa). */
export function statusLands(target: StatusTarget, moveId: string, kind: StatusKind, userTypes: string[], field: FieldCondition[] = []): number {
  const types = target.types;
  // I terreni proteggono chi tocca terra: Misty da ogni stato, Electric dal sonno
  if (target.earth && kind !== 'seed' && (field.includes('mistyterrain') || (kind === 'slp' && field.includes('electricterrain')))) return 0;
  if (kind === 'seed') return types.includes('Grass') || target.ability === 'magicbounce' || target.ability === 'goodasgold' ? 0 : STATUS_MOVES[moveId].accuracy;
  if (target.noStatus) return 0;
  if (kind === 'brn' && (types.includes('Fire') || ['waterveil', 'waterbubble', 'thermalexchange'].includes(target.ability))) return 0;
  if (kind === 'par' && (types.includes('Electric') || target.ability === 'limber')) return 0;
  if ((moveId === 'thunderwave' || moveId === 'nuzzle') && (types.includes('Ground') || ['voltabsorb', 'lightningrod', 'motordrive'].includes(target.ability))) return 0;
  if (kind === 'tox' && (types.includes('Poison') || types.includes('Steel') || target.ability === 'immunity')) return 0;
  if (kind === 'slp' && ['insomnia', 'vitalspirit', 'sweetveil'].includes(target.ability)) return 0;
  if (['spore', 'sleeppowder', 'stunspore'].includes(moveId) && (types.includes('Grass') || target.ability === 'overcoat' || target.item === 'safetygoggles')) return 0;
  return moveId === 'toxic' && userTypes.includes('Poison') ? 1 : STATUS_MOVES[moveId].accuracy;
}

// ── Effetti degli stati, a valore atteso (scottatura e paralisi quanto attecchiscono, 0–1) ──

/** Turni di sonno: 2 se attecchisce quasi sempre, 1 altrimenti. */
export const sleepTurns = (lands: number): number => (lands >= 0.9 ? 2 : 1);
/** Quanto restano dei colpi: scottato i fisici a metà (non con Guts), paralizzato un turno su quattro perso. */
export const statusCut = (physical: boolean, guts: boolean, brn: number, par: number): number => (physical && !guts ? 1 - 0.5 * brn : 1) * (1 - 0.25 * par);
/** La velocità con la paralisi: a metà se attecchisce quasi sempre. */
export const parSpeed = (par: number): number => (par >= 0.85 ? 0.5 : 1);

/**
 * Cure e perdite di chi combatte, per turno in quota dei PS (2026-12-09, dal singolo): la mossa di recupero (quanto ridà),
 * quello che recupera o perde a fine turno (Leftovers, Black Sludge, Grassy Terrain, sabbia, Flame Orb…), quanto costa
 * ogni attacco (Life Orb) e quanto ridà lo strumento (perso con Knock Off). `conditions`: il meteo e il campo accesi.
 */
interface Sustain { heal: number; healMove: string; passive: number; passiveSources: string[]; attackLoss: number; itemHeal: number }
export function sustainOf(set: TeamSet, conditions: FieldCondition[]): Sustain {
  const parts = sustainParts(set, 1, null, conditions);
  let heal = 0, passive = 0, attackLoss = 0, healMove = '';
  const passiveSources: string[] = [];
  for (const gain of parts.gains) {
    const move = set.moves.includes(gain.source) ? getMove(gain.source) : null;
    if (move && move.category === 'Status') { heal = gain.heal; healMove = move.name; }
    else if (!move && toID(gain.source) !== 'regenerator') { passive += gain.heal; passiveSources.push(gain.source); }
  }
  // Life Orb costa a ogni attacco; contraccolpo e mosse che assorbono contano solo con la mossa usata (attackSelfLoss)
  for (const loss of parts.losses) {
    const id = toID(loss.source);
    if (id === 'lifeorb') attackLoss += loss.loss; else if (!set.moves.some(m => toID(m) === id)) { passive -= loss.loss; passiveSources.push(loss.source); }
  }
  const item = toID(set.item);
  return { heal, healMove, passive, passiveSources, attackLoss, itemHeal: item === 'leftovers' || item === 'blacksludge' ? 0.0625 : 0 };
}
/** Quanto costa a chi attacca usare la mossa (contraccolpo; negativo per le mosse che assorbono): vedi defense.attackSelfLoss. */
export const moveSelfLoss = attackSelfLoss;
/** Knock Off toglie lo strumento: non megapietre, cristalli Z e strumenti legati al Pokémon, né con Sticky Hold. */
export function removableItem(set: TeamSet): boolean {
  const item = toID(set.item);
  const data = dex.items.get(item);
  return !!item && toID(battleAbility(set)) !== 'stickyhold' && !data.megaStone && !data.zMove && !data.forcedForme && !data.itemUser?.length && !data.onPlate && !data.onMemory && !data.onDrive;
}
/** Quanto toglie a chi lo colpisce con un contatto: Rocky Helmet 1/6, Rough Skin e Iron Barbs 1/8. */
export function touchOf(set: TeamSet): number {
  const ability = toID(battleAbility(set));
  return (toID(set.item) === 'rockyhelmet' ? 1 / 6 : 0) + (ability === 'roughskin' || ability === 'ironbarbs' ? 1 / 8 : 0);
}
/** Chi attacca a contatto non prende Rocky Helmet e Rough Skin: Magic Guard, Protective Pads, Long Reach, Punching Glove sui pugni. */
export const touchProof = (set: TeamSet, punch: boolean): boolean => {
  const ability = toID(battleAbility(set)), item = toID(set.item);
  return ability === 'magicguard' || ability === 'longreach' || item === 'protectivepads' || (punch && item === 'punchingglove');
};
/** Lo strumento perso con Knock Off cambia i colpi: chi attacca senza Choice Band, Choice Specs, Life Orb; chi difende senza Eviolite, Assault Vest. */
export const knockedAttack = (item: string, physical: boolean): number => (item === 'choiceband' && physical ? 1.5 : item === 'choicespecs' && !physical ? 1.5 : item === 'lifeorb' ? 1.3 : 1);
export const knockedDefense = (item: string, physical: boolean): number => (item === 'eviolite' ? 1.5 : item === 'assaultvest' && !physical ? 1.5 : 1);
/** Il veleno grave toglie 1/16 in più a ogni turno (fino a 15/16); Leech Seed 1/8 a chi lo ha messo. */
export const toxicTick = (turns: number): number => Math.min(15, turns) / 16;
export const SEED_TICK = 1 / 8;
/**
 * Il recupero dei nostri dentro lo scambio: solo se mettono pressione (2026-11-28), cioè tolgono alla minaccia almeno un
 * quarto a colpo o le hanno messo scottatura o veleno. Un muro del tutto passivo non ferma niente.
 */
export const RECOVERY_PRESSURE = 0.25;
/** Le mosse che azzerano gli aumenti: Haze per tutti, Whirlwind & co. su chi le prende (Clear Smog non sull'Acciaio). */
export const PHAZE_MOVES = ['whirlwind', 'roar', 'dragontail', 'circlethrow'];
export const phazeFails = (move: string, types: string[]): boolean =>
  (move === 'clearsmog' && types.includes('Steel')) || (move === 'dragontail' && types.includes('Fairy')) || (move === 'circlethrow' && types.includes('Ghost'));
/** Quanti colpi dà la mossa: 3 per quelle da 2 a 5, il numero fisso per le altre (2 per Dual Wingbeat…), 1 per le normali. */
export const hitsOf = (move: string): number => { const multi = getMove(move)?.multihit; return Array.isArray(multi) ? 3 : multi ?? 1; };

/**
 * Gli aumenti veri di una mossa di potenziamento, su tutte le statistiche (2026-12-09, utente: "i potenziamenti devono
 * contare su tutte le categorie"): Calm Mind alza anche la Difesa Speciale, Bulk Up la Difesa, Curse toglie Velocità.
 */
export function trueBoosts(move: string): { atk: number; spa: number; def: number; spd: number; spe: number } {
  const data = getMove(move);
  const b = (data?.id === 'bellydrum' ? { atk: 6 } : data?.id === 'curse' ? { atk: 1, def: 1, spe: -1 } : data?.id === 'tidyup' ? { atk: 1, spe: 1 } : data?.boosts ?? {}) as Partial<Record<'atk' | 'spa' | 'def' | 'spd' | 'spe', number>>;
  return { atk: b.atk ?? 0, spa: b.spa ?? 0, def: b.def ?? 0, spd: b.spd ?? 0, spe: b.spe ?? 0 };
}

/** Le rocce che allungano il meteo a 8 turni; Terrain Extender allunga i terreni. */
const WEATHER_ROCKS: Partial<Record<FieldCondition, string>> = { sun: 'heatrock', rain: 'damprock', sand: 'smoothrock', snow: 'icyrock' };
/** Quanti turni dura il meteo o il terreno messo da `set` (con l'abilità o con la mossa): 5, 8 con la roccia o Terrain Extender. */
export function fieldTurns(set: TeamSet, condition: FieldCondition): number {
  const item = toID(set.item), ability = toID(battleAbility(set));
  // Il meteo dei Primal (Desolate Land, Primordial Sea) resta finché lui è in campo
  if ((ability === 'desolateland' && condition === 'sun') || (ability === 'primordialsea' && condition === 'rain')) return Infinity;
  return condition.endsWith('terrain') ? (item === 'terrainextender' ? 8 : 5) : item === WEATHER_ROCKS[condition] ? 8 : 5;
}

/**
 * Ditto con Imposter (2026-12-03): entrando diventa la minaccia (specie in battaglia, abilità, mosse, natura, EV,
 * statistiche) e tiene il suo strumento e i suoi PS base. Le statistiche base vanno date tutte: il calcolo mette 100 a
 * quelle che mancano.
 */
export function transformedSet(ditto: TeamSet, threat: TeamSet): Target {
  const into = battleSpecies(threat);
  const hp = battleSpecies(ditto)?.baseStats.hp ?? 48;
  if (!into) return ditto;
  const { hp: _, ...rest } = into.baseStats;
  return { ...threat, species: into.name, ability: battleAbility(threat), item: ditto.item, baseStats: { hp, ...rest } };
}

/** Abilità che ignorano Wonder Guard, e il meteo che fa danno a ogni turno. */
/**
 * Wonder Guard (Shedinja) contro una minaccia: il set più usato spesso non ha la mossa che lo tocca, ma altri set sì
 * (Knock Off su Great Tusk, Shadow Ball su Tapu Lele). Il colpo vale la quota di set della minaccia che hanno almeno una
 * mossa che gli fa danno: superefficace, o uno stato che logora, o un'abilità che ignora la sua. Si prende la mossa più
 * usata fra quelle (stima prudente). Senza, in un solo confronto fermava da solo 16 minacce su 40.
 */
/** Wonder Guard negli scontri: una funzione per dati (la stessa fra i team, così le memorie la riconoscono). */
const wonders = new WeakMap<EngineData, (threat: TeamSet, member: TeamSet) => number>();
export const wonderOf = (data: EngineData) => {
  let w = wonders.get(data);
  if (!w) { w = (threat, member) => wonderReach(threat, [...(battleSpecies(member)?.types ?? [])] as string[], data); wonders.set(data, w); }
  return w;
};

export function wonderReach(threatSet: TeamSet, memberTypes: string[], data: EngineData): number {
  const ability = toID(battleAbility(threatSet));
  if (MOLD_BREAKERS.has(ability) || ability === 'sandstream') return 1;
  const moves = statsEntry(data.stats ?? null, threatSet.species)?.moves ?? {};
  let reach = 0;
  for (const [id, usage] of Object.entries(moves) as [string, number][]) {
    const move = getMove(id);
    if (!move) continue;
    const hurts = move.category === 'Status'
      ? ['toxic', 'willowisp', 'leechseed'].includes(toID(id)) && !(toID(id) === 'toxic' && (memberTypes.includes('Poison') || memberTypes.includes('Steel')))
      : effectiveness(move.type as Parameters<typeof effectiveness>[0], memberTypes) > 1;
    if (hurts) reach = Math.max(reach, usage);
  }
  return Math.min(1, reach);
}
