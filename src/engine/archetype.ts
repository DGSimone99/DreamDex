import { battleAbility, battleSpecies, getMove, toID } from './dex';
import { orbStatus } from './damage';
import { memberPower } from './power';
import { detectRoles, hasSetup, isFast, isPassive, isStall, legacyRoles, RECOVERY_ABILITIES, shownRoles, type ShownRole } from './roles';
import { ATTACKER_ROLES, FAMILIES, primaryFamily, rolesListFor, setSubRoles, type SubRole, type SubRoleValues } from './subRoles';
import { isOneType, type FormatRules } from './formatRules';
import type { TeamSet } from './sets';
import { benefitsOf, enables, isWeather, usesCondition, type Condition } from './synergy';
import type { SlowTest } from './trickRoom';
import { isTank, TANK_BRAKE } from './tank';

/** Archetipi di Smogon, dal più offensivo al più difensivo; 'doubles' è il tipo unico del doppio (formatRules.ts, 'oneType'). */
export type Archetype = 'hyperOffense' | 'bulkyOffense' | 'balance' | 'semiStall' | 'stall' | 'doubles';
/** I cinque tipi del singolo: quelli che l'interfaccia elenca e fa scegliere. */
export type SinglesArchetype = Exclude<Archetype, 'doubles'>;
/**
 * Stili: meteo e Trick Room (Webs, Volt-turn e Screens tolti: non dicevano niente di più dei ruoli). I quattro campi e
 * Tailwind sono stili solo in doppio (doublesStyle).
 */
export type TeamStyle = 'rain' | 'sun' | 'sand' | 'snow' | 'trickroom'
  | 'grassyterrain' | 'psychicterrain' | 'electricterrain' | 'mistyterrain' | 'tailwind';

export interface TeamArchetype {
  archetype: Archetype;
  /** Al massimo MAX_STYLES stili (meteo, Trick Room); in doppio al massimo uno (anche un campo o Tailwind). */
  styles: TeamStyle[];
}

const MAX_STYLES = 2;
/** Robustezza media (percentile) sotto cui un team offensivo non è "bulky". */
const BULKY = 55;
/** …e sotto cui un team senza muri passivi è Hyper Offense. */
const FRAIL = 65;
/** Membri veloci (o con un setup che alza la velocità) da cui un team senza muri passivi è Hyper Offense anche se robusto (Ubers). */
const HO_FAST_MEMBERS = 5;

const HEAL_MOVES = new Set([
  'recover', 'roost', 'softboiled', 'slackoff', 'wish', 'rest', 'moonlight', 'synthesis', 'morningsun',
  'strengthsap', 'shoreup', 'milkdrink',
]);
const CONDITION_STYLES: [Condition, TeamStyle][] = [['rain', 'rain'], ['sun', 'sun'], ['sand', 'sand'], ['snow', 'snow'], ['trickroom', 'trickroom']];

const poisonHealer = (set: TeamSet) => toID(battleAbility(set)) === 'poisonheal' && orbStatus(set) === 'tox';
const heals = (set: TeamSet) => set.moves.some(m => HEAL_MOVES.has(toID(m))) || RECOVERY_ABILITIES.has(toID(battleAbility(set)));
/** Veloce di suo (statistica, Scarf, abilità) o con una mossa che gli alza la velocità (Dragon Dance, Quiver Dance…). */
const fastOrSpeedSetup = (set: TeamSet) => isFast(set)
  || set.moves.some(m => { const move = getMove(m); return move?.category === 'Status' && move.target === 'self' && (move.boosts?.spe ?? 0) > 0; });

/**
 * Soglie della regola di National Dex OU (typeRule 'recoverySpeed'), sul punteggio
 * membri con una mossa di recupero (o Poison Heal con Toxic Orb) − velocità base media / 15: sotto la prima Hyper Offense, poi Bulky Offense,
 * Balance e Semi-stall. Tarate il 2026-11-05 sui 102 team di National Dex OU del banco di cui l'autore ha scritto il tipo:
 * 83% di giusti (80% su team lasciati fuori dalla taratura), contro il 74% della regola dei muri. Il recupero spinge verso
 * la difesa; la velocità verso l'attacco. La robustezza media delle statistiche separava peggio di tutte:
 * Garchomp e Mega Gardevoir sono robusti di natura ma attaccano. La Scarf e il meteo provati: peggio.
 * Fra Balance e Semi-stall conta solo il recupero di chi non attacca: Dragonite con Dragon Dance e Roost o Gholdengo con
 * Recover non rendono un Balance un Semi-stall (sul banco gli stessi giusti; il Balance Tusk, Gholdengo, Toxapex,
 * Corviknight, Dragonite, Kingambit tornava Semi-stall). Per HO e BO conta tutto il recupero: tolto anche lì, peggio.
 */
const RECOVERY_SPEED_CUTS = { hyperOffense: -5.11, bulkyOffense: -3.69, balance: -1.31 };
/** Dove il freno dei tank porta un team che sarebbe Hyper Offense: a metà della fascia Bulky Offense. */
const TANK_BRAKE_SCORE = (RECOVERY_SPEED_CUTS.hyperOffense + RECOVERY_SPEED_CUTS.bulkyOffense) / 2;
/** Il membro attacca (famiglia principale Attacco, o un sotto-ruolo d'attacco da almeno 0,5): il suo recupero non fa un muro. */
function attacks(set: TeamSet, rules: FormatRules): boolean {
  const values = setSubRoles(set, rules);
  if (primaryFamily(set, values) === 'attack') return true;
  return [...FAMILIES.attack, ...ATTACKER_ROLES].some(role => (values[role] ?? 0) >= 0.5);
}

/** Velocità base che vale un recupero nel punteggio. */
const RECOVERY_SPEED_SCALE = 15;


/**
 * I due punteggi della regola di National Dex OU: `score` (tutto il recupero) separa HO, BO e il resto; `wallScore` (solo
 * il recupero di chi non attacca) separa Balance e Semi-stall.
 * La Focus Sash non conta più (2026-11-09, controllo 2 punto 3.4): degli attaccanti valeva una mossa di recupero in meno,
 * ma sul banco riconosceva un solo team in più (118 contro 117 su 137) e cambiare uno strumento cambiava il tipo
 * (Metagross Choice Band → Focus Sash in un Semi-stall: 85 → 77, di cui 3 dal tipo); salti di 4+ punti scambiando
 * Sash e altri strumenti nei team da torneo 49 → 16.
 */
function recoverySpeedScores(team: TeamSet[], rules: FormatRules): { score: number; wallScore: number } {
  // Recupero: una mossa, o Poison Heal col veleno di Toxic Orb (Gliscor si cura ogni turno come con una mossa)
  const healing = team.filter(set => set.moves.some(m => HEAL_MOVES.has(toID(m))) || poisonHealer(set));
  const speed = team.reduce((acc, set) => acc + (battleSpecies(set)?.baseStats.spe ?? 0), 0) / team.length;
  const speedPart = speed / RECOVERY_SPEED_SCALE;
  const raw = healing.length - speedPart;
  // Freno dei tank: con almeno 2 tank il team non è Hyper Offense e va a metà della fascia Bulky Offense
  const score = team.filter(isTank).length >= TANK_BRAKE ? Math.max(raw, TANK_BRAKE_SCORE) : raw;
  return { score, wallScore: healing.filter(set => !attacks(set, rules)).length - speedPart };
}

function pickRecoverySpeed({ score, wallScore }: { score: number; wallScore: number }): Archetype {
  if (score < RECOVERY_SPEED_CUTS.hyperOffense) return 'hyperOffense';
  if (score < RECOVERY_SPEED_CUTS.bulkyOffense) return 'bulkyOffense';
  // Fra Balance e Semi-stall: solo il recupero di chi non attacca
  if (wallScore < RECOVERY_SPEED_CUTS.balance) return 'balance';
  return 'semiStall';
}

/**
 * National Dex OU: il tipo dal recupero e dalla velocità base media. Lo Stall è l'ultimo gradino della stessa scala
 * (2026-11-29, utente): tutti e 6 passivi E il punteggio dice Semi-stall. Prima bastavano i sei passivi, decisi prima
 * del punteggio: un team letto Bulky Offense o Balance (Kyurem, Ogerpon-Wellspring, Heatran, Zamazenta, Gholdengo con
 * due attacchi e un recupero) saltava a Stall e prendeva fino a 11 punti in più. Sui team da torneo non cambia niente.
 */
function recoverySpeedArchetype(team: TeamSet[], rules: FormatRules): Archetype {
  const pick = pickRecoverySpeed(recoverySpeedScores(team, rules));
  return pick === 'semiStall' && isStall(team, rules) ? 'stall' : pick;
}

/** Archetipo dal numero di muri passivi (e dal recupero e dalla robustezza per distinguere i team offensivi). */
function archetypeOf(team: TeamSet[], rules: FormatRules): Archetype {
  if (isOneType(rules)) return 'doubles';
  if (rules.typeRule === 'recoverySpeed') return recoverySpeedArchetype(team, rules);
  if (isStall(team, rules)) return 'stall';
  const passive = team.filter(set => isPassive(set, rules)).length;
  if (passive === 4 || passive === 5) return 'semiStall';
  const healers = team.filter(heals).length;
  if (passive === 3 || (passive === 2 && healers >= 2)) return 'balance';
  const bulk = team.reduce((acc, set) => acc + (memberPower(set)?.bulk ?? 0), 0) / team.length;
  const sash = team.some(set => toID(set.item) === 'focussash');
  if (bulk < BULKY || (passive === 0 && (bulk < FRAIL || sash))) return 'hyperOffense';
  // Webs e lead con Focus Sash: con al massimo un passivo è Hyper Offense anche se gli altri sono robusti (Gen 9)
  if (passive <= 1 && (sash || team.some(set => set.moves.some(m => toID(m) === 'stickyweb')))) return 'hyperOffense';
  // In Ubers anche gli HO sono robusti: li distingue la velocità di quasi tutti i membri
  if (passive === 0 && team.filter(fastOrSpeedSetup).length >= HO_FAST_MEMBERS) return 'hyperOffense';
  return 'bulkyOffense';
}

/** Attaccanti lenti da cui Trick Room è uno stile. In singolo oltre a chi la porta. */
const ROOM_USERS_SINGLES = 2;
/** In doppio (2026-12-24, utente) in tutto, compreso chi la porta se è lento anche lui (Hatterene): con 2 usciva nel 30% dei team veri. */
const ROOM_SLOW_DOUBLES = 3;

/**
 * Quanti membri portano o sfruttano la condizione, se è uno stile; altrimenti 0. Meteo e Trick Room contano come stile
 * solo se qualcun altro li sfrutta (per Trick Room almeno ROOM_USERS_SINGLES lenti). `terrain`: chi sfrutta un campo è chi lo usa
 * davvero (usesCondition: anche chi attacca a terra col tipo che il campo potenzia).
 */
function styleMembers(team: TeamSet[], condition: Condition, slow: SlowTest, terrain = false): number {
  const setters = team.filter(set => enables(set).some(e => e.condition === condition && toID(e.via) !== 'chillyreception'));
  if (!setters.length) return 0;
  const users = team.filter(set => !setters.includes(set)
    && (terrain ? usesCondition(set, condition) : benefitsOf(set, slow, condition === 'trickroom').some(b => b.condition === condition && toID(b.via) !== 'weatherball')));
  return users.length >= (condition === 'trickroom' ? ROOM_USERS_SINGLES : 1) ? setters.length + users.length : 0;
}

function conditionStyles(team: TeamSet[], slow: SlowTest): TeamStyle[] {
  return CONDITION_STYLES.filter(([condition]) => styleMembers(team, condition, slow) > 0).map(([, style]) => style);
}

/** Gli stili del doppio nell'ordine che decide i pari merito: meteo, campi, Trick Room, Tailwind. */
const DOUBLES_STYLES: TeamStyle[] = ['sun', 'rain', 'sand', 'snow', 'grassyterrain', 'psychicterrain', 'electricterrain', 'mistyterrain', 'trickroom', 'tailwind'];

/**
 * Doppio (2026-11-21): una sola etichetta di stile, quella con più membri che la portano o la sfruttano; a pari merito
 * il meteo, poi il campo, poi Trick Room, poi Tailwind. Uno stile esiste con la regola di sempre (chi lo porta più
 * almeno un altro che lo sfrutta); Tailwind esiste appena un membro ha la mossa e conta solo chi la porta, così compare
 * quando non c'è altro.
 */
function doublesStyle(team: TeamSet[], slow: SlowTest): TeamStyle[] {
  const counts = doublesStyleCounts(team, slow);
  // Il primo col conto più alto: l'ordine della lista decide i pari merito
  const best = counts.reduce<{ style: TeamStyle; n: number } | null>((a, s) => (!a || s.n > a.n ? s : a), null);
  return best ? [best.style] : [];
}

/** Trick Room in doppio: chi la porta e gli attaccanti lenti, se i lenti sono almeno ROOM_SLOW_DOUBLES; altrimenti 0. */
function roomMembers(team: TeamSet[], slow: SlowTest): number {
  const setters = team.filter(set => enables(set).some(e => e.condition === 'trickroom'));
  if (!setters.length) return 0;
  const users = team.filter(slow);
  return users.length >= ROOM_SLOW_DOUBLES ? new Set([...setters, ...users]).size : 0;
}

/** Quanti membri contano per ogni stile del doppio che il team ha (almeno uno), nell'ordine di DOUBLES_STYLES. */
function doublesStyleCounts(team: TeamSet[], slow: SlowTest): { style: TeamStyle; n: number }[] {
  const count = (style: TeamStyle): number =>
    style === 'tailwind' ? team.filter(set => set.moves.some(m => toID(m) === 'tailwind')).length
      : style === 'trickroom' ? roomMembers(team, slow) : styleMembers(team, style, slow, style.endsWith('terrain'));
  return DOUBLES_STYLES.map(style => ({ style, n: count(style) })).filter(s => s.n > 0);
}

/**
 * Doppio: TUTTI gli stili che il team ha, non solo quello dell'etichetta (un team di pioggia con Tailwind li ha tutti
 * e due). Lo usa Completa team per dire se il team ha lo stile chiesto; l'etichetta mostrata resta una (doublesStyle).
 */
export const doublesStyles = (team: TeamSet[], slow: SlowTest): TeamStyle[] => doublesStyleCounts(team, slow).map(s => s.style);

/** Archetipi per cui ha senso cercare un singolo Pokémon (Balance: ci rientrerebbero quasi tutti). */
export type FitArchetype = 'stall' | 'hyperOffense' | 'bulkyOffense';
/** Offesa (percentile) da cui un membro passivo è un attaccante (Kyurem con Roost), non un muro da stall. */
const STALL_MAX_OFFENSE = 85;
/** Offesa minima di un attaccante veloce da Hyper Offense. */
const FAST_ATTACKER_OFFENSE = 65;
/** Offesa e robustezza minime di un membro da Bulky Offense. */
const BULKY_MEMBER = 60;

/** Il Pokémon, col suo set, è adatto a un team dell'archetipo dato. */
export function fitsArchetype(set: TeamSet, archetype: FitArchetype, rules: FormatRules): boolean {
  const power = memberPower(set);
  if (!power) return false;
  // Ruoli legacy: l'adattamento a un archetipo non cambia coi sotto-ruoli
  const roles = legacyRoles(set, rules);
  const stall = isPassive(set, rules) && power.offense < STALL_MAX_OFFENSE;
  if (archetype === 'stall') return stall;
  if (stall) return false;
  if (archetype === 'bulkyOffense') return power.offense >= BULKY_MEMBER && power.bulk >= BULKY_MEMBER;
  const fast = (battleSpecies(set)?.baseStats.spe ?? 0) >= 100 || toID(set.item) === 'choicescarf';
  const sweeper = roles.includes('physicalSweeper') || roles.includes('specialSweeper');
  const lead = toID(set.item) === 'focussash' && roles.includes('hazards');
  return (sweeper && (fast || roles.includes('setup'))) || (power.offense >= FAST_ATTACKER_OFFENSE && fast) || lead;
}

/** Il Pokémon aiuta a costruire un team del tipo dato: semi-stall vuole muri passivi, il balance accetta tutti. */
export function fitsTeamType(set: TeamSet, archetype: Archetype, rules: FormatRules): boolean {
  if (archetype === 'balance' || archetype === 'doubles') return true;
  if (archetype === 'semiStall') return isPassive(set, rules);
  return fitsArchetype(set, archetype, rules);
}

/** Ruoli della carta del team: i ruoli mostrati (in doppio anche "Attaccante" e "Muro"), più il meteo e il setup, che compaiono solo lì. */
type CardRole = ShownRole | 'weather' | 'setup';

/** Il meteo che il membro porta, con abilità o mossa (non la neve di passaggio di Chilly Reception). */
export function weatherOf(set: TeamSet): { condition: Condition; via: string } | null {
  const link = enables(set).find(e => isWeather(e.condition) && toID(e.via) !== 'chillyreception');
  return link ? { condition: link.condition, via: link.via } : null;
}

/**
 * Ruoli da mostrare sulla carta del team (al massimo 2). Il principale: il primo della famiglia principale (Attacco o
 * muri, primaryFamily, la stessa decisione dei bisogni), altrimenti il primo di Campo e Disturbo; poi il meteo, gli altri supporti, il Recupero (mai
 * principale se c'è altro: lo hanno quasi tutti) e il setup, che si salta per uno sweeper, che lo implica.
 * `measured`: i sotto-ruoli misurati del membro nel team (gli stessi del voto); senza, quelli del solo set.
 * In doppio (doublesCardRoles): "Attaccante" o "Muro", poi le voci del doppio, con Protect per ultimo.
 */
export function cardRoles(set: TeamSet, rules: FormatRules, measured?: SubRoleValues): CardRole[] {
  const roles = measured ? rolesListFor(measured, rules) : detectRoles(set, rules);
  if (isOneType(rules)) return doublesCardRoles(set, roles, measured ?? setSubRoles(set, rules), rules);
  // Liste costruite qui e non al caricamento: subRoles.ts e questo modulo si importano a vicenda
  const walls: SubRole[] = ['physicalWall', 'specialWall'];
  // Famiglia principale: la stessa decisione dei bisogni (primaryFamily: verdetto degli EV, poi il valore migliore)
  const values = measured ?? setSubRoles(set, rules);
  const primary = primaryFamily(set, values);
  const order = primary === 'wall' ? [...walls, ...FAMILIES.attack] : [...FAMILIES.attack, ...walls];
  // Il supporto sulla carta nell'ordine di sempre (hazard prima di tutto), non in quello delle famiglie Support e Utility
  const CARD_SUPPORT: SubRole[] = ['hazards', 'removal', 'pivot', 'screens', 'speedControl', 'support', 'dot', 'disruptor', 'phazer', 'itemRemoval'];
  const support = CARD_SUPPORT.filter(role => roles.includes(role));
  const main = order.find(role => roles.includes(role)) ?? support[0] ?? (roles.includes('recovery') ? 'recovery' : undefined);
  const sweeper = main === 'physicalSweeper' || main === 'specialSweeper';
  const weather: CardRole[] = weatherOf(set) ? ['weather'] : [];
  const setup: CardRole[] = hasSetup(set) && !sweeper ? ['setup'] : [];
  const supportMember = !order.includes(main as SubRole);
  const recovery: CardRole[] = supportMember && roles.includes('recovery') ? ['recovery'] : [];
  return [...(main ? [main] : []), ...weather, ...support, ...setup, ...recovery].filter((role, i, all) => all.indexOf(role) === i).slice(0, 2);
}

/**
 * La carta in doppio: il principale è "Attaccante" o "Muro" (la stessa decisione primaryFamily; se il membro non ha
 * quello, l'altro), poi nell'ordine Fake Out, Redirector, il meteo che porta, mossa a più bersagli, priorità (non per
 * chi mostra già Fake Out, che la implica), pivot, hazard, setup (non per uno sweeper) e Protect per ultimo: lo ha
 * quasi metà dei Pokémon, sulla carta dice poco.
 */
function doublesCardRoles(set: TeamSet, roles: SubRole[], values: SubRoleValues, rules: FormatRules): CardRole[] {
  const shown = shownRoles(roles, rules);
  const primary = primaryFamily(set, values);
  const mains: ShownRole[] = primary === 'wall' ? ['anyWall', 'anyAttacker'] : ['anyAttacker', 'anyWall'];
  const main = mains.find(role => shown.includes(role));
  const sweeper = roles.includes('physicalSweeper') || roles.includes('specialSweeper');
  const has = (role: SubRole) => roles.includes(role);
  const rest: CardRole[] = [
    ...(has('fakeOut') ? ['fakeOut' as const] : []),
    ...(has('redirector') ? ['redirector' as const] : []),
    ...(has('speedControl') ? ['speedControl' as const] : []),
    ...(weatherOf(set) ? ['weather' as const] : []),
    ...(has('spread') ? ['spread' as const] : []),
    ...(has('firstStrike') && !has('fakeOut') ? ['firstStrike' as const] : []),
    ...(has('pivot') ? ['pivot' as const] : []),
    ...(has('hazards') ? ['hazards' as const] : []),
    ...(['removal', 'screens', 'support', 'disruptor', 'itemRemoval', 'dot', 'phazer', 'recovery'] as const).filter(has),
    ...(hasSetup(set) && !sweeper ? ['setup' as const] : []),
    ...(has('protect') ? ['protect' as const] : []),
  ];
  return [...(main ? [main] : []), ...rest].slice(0, 2);
}

/**
 * Tipo di team con archetipo e stili, solo per un team completo; in doppio (tipo unico) per qualunque team non vuoto. `slow` (trickRoom.ts) serve solo
 * allo stile Trick Room: chi legge soltanto l'archetipo non lo passa.
 */
export function teamArchetype(team: TeamSet[], rules: FormatRules, slow: SlowTest = () => false): TeamArchetype | null {
  if (isOneType(rules)) return team.length ? { archetype: archetypeOf(team, rules), styles: doublesStyle(team, slow) } : null;
  if (team.length < 6 || team.some(set => !battleSpecies(set))) return null;
  return { archetype: archetypeOf(team, rules), styles: conditionStyles(team, slow).slice(0, MAX_STYLES) };
}
