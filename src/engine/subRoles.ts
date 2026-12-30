import { onForget } from './memory';
import { PROTECT_MOVES, REDIRECT_MOVES } from './clashRules';
import { battleAbility, battleSpecies, dex, getMove, getSpecies, hasPriorityAttack, isDefined, STAT_ABILITIES, toID } from './dex';
import { isOneType, rulesOf, type FormatRules } from './formatRules';
import { mostCommonSet, type TeamSet } from './sets';
import { statLines } from './statCalc';
import { attackStyle, PIVOT_MOVES, REMOVAL_MOVES, SPEED_ABILITIES } from './roles';
import type { EngineData } from './data';
import { usesMeta } from './analysis';
import { hitsMany, orbStatus, setKey, type FieldCondition } from './damage';
import { withUsableMoves } from './lockedMoves';
import { rolesMemberOffense } from './offense';
import { memberSpeed, priorityMoves } from './speedArea';
import { outspeedShare, poolSpecies, rivalsKey, speedPool, speedStat, statsKey, type SpeedRival } from './speed';
import { teamField } from './types';
import { conditionsOf } from './teamField';
import { memoBySet } from './memo';
import type { Archetype } from './archetype';

/** Le quattro famiglie (2026-11-01): Attaccanti, Difensori, Support (aiuta i tuoi) e Utility (disturba gli altri). */
export type Family = 'attack' | 'defense' | 'support' | 'utility';
export type SubRole = 'physicalSweeper' | 'specialSweeper' | 'physicalBreaker' | 'specialBreaker'
  | 'physicalWall' | 'specialWall' | 'recovery' | 'hazards' | 'removal' | 'pivot' | 'screens' | 'support' | 'speedControl'
  | 'dot' | 'disruptor' | 'phazer' | 'itemRemoval'
  | 'physicalAttacker' | 'specialAttacker'
  | 'protect' | 'fakeOut' | 'spread' | 'redirector' | 'firstStrike';

/** Le sotto-ruoli di ogni famiglia, nell'ordine della tabella della specifica. */
export const FAMILIES: Record<Family, SubRole[]> = {
  attack: ['physicalSweeper', 'specialSweeper', 'physicalBreaker', 'specialBreaker'],
  defense: ['physicalWall', 'specialWall', 'recovery'],
  // 'support' il sotto-ruolo è il Cleric (Wish, Healing Wish, Heal Bell…); 'support' la famiglia è tutto ciò che aiuta i compagni
  support: ['support', 'removal', 'screens', 'speedControl', 'phazer'],
  // Disruptor (2026-11-20, utente): paralisi, sonno, Yawn, Taunt ed Encore in una voce sola (prima Debuff, Taunt ed
  // Encore, ignorati in ogni tipo di team); il flinch no (dura un turno e chiede di essere più veloci)
  utility: ['hazards', 'pivot', 'dot', 'disruptor', 'itemRemoval'],
};

/**
 * Chi attacca seriamente da un lato senza essere sweeper né wallbreaker (Zapdos con Hurricane e Heat Wave): conta solo
 * per le voci "Attaccante fisico" e "Attaccante speciale" (GROUP_ROLES). Fuori dalle famiglie: niente righe proprie,
 * niente carte, filtri o famiglia principale; come secondario segue gli attaccanti (secondaryRoles).
 */
export const ATTACKER_ROLES: SubRole[] = ['physicalAttacker', 'specialAttacker'];

/**
 * I sotto-ruoli del doppio (2026-11-21): valgono 1 se il membro ha la mossa, e si calcolano solo nei formati col tipo
 * unico (isOneType). Scelti sulle partite vere di National Dex Doubles: Protect (o simili), Fake Out, un attacco che
 * colpisce più bersagli, la deviazione (solo Follow Me e Rage Powder) e chi colpisce per primo (Fake Out o un attacco
 * con priorità). Fuori dalle famiglie, come ATTACKER_ROLES, e mai famiglia principale; in doppio però sono loro i ruoli
 * mostrati di un membro (carte, filtri, somiglianza, "Porta / Toglie"): la lista è DOUBLES_LIST, vedi rolesListFor.
 */
export const DOUBLES_ROLES: SubRole[] = ['protect', 'fakeOut', 'spread', 'redirector', 'firstStrike'];
/** La mossa del set che dà il sotto-ruolo del doppio (la prima), o null. `priority`: gli attacchi con priorità del membro nel suo team; `field`: meteo e campi del team (Expanding Force colpisce tutti e due col Campo Psichico, come nel danno). */
function doublesSource(set: TeamSet, role: SubRole, priority: string[], field: FieldCondition[]): string | null {
  const moves = set.moves.map(getMove).filter(isDefined);
  const has = (list: Set<string>) => moves.find(m => list.has(m.id))?.name ?? null;
  if (role === 'protect') return has(PROTECT_MOVES);
  if (role === 'fakeOut') return has(new Set(['fakeout']));
  if (role === 'redirector') return has(REDIRECT_MOVES);
  if (role === 'spread') return moves.find(m => m.category !== 'Status' && hitsMany(set, m, field))?.name ?? null;
  if (role === 'firstStrike') return has(new Set(['fakeout'])) ?? priority[0] ?? null;
  return null;
}

/** Il membro ha Fake Out o una mossa di deviazione (Follow Me, Rage Powder): in doppio un supporto così non è un membro debole. */
export const hasDoublesRole = (set: TeamSet, role: 'fakeOut' | 'redirector'): boolean => doublesSource(set, role, [], []) !== null;


/** Valori 0-1 per sotto-ruolo; solo le voci > 0. */
export type SubRoleValues = Partial<Record<SubRole, number>>;

interface StatusSource {
  move: string;
  dot: number;
  disruptor: number;
  status: 'tox' | 'brn' | 'psn' | 'par' | 'slp' | 'yawn' | 'trap' | 'salt' | 'seed';
}

const ORDER: SubRole[] = (Object.values(FAMILIES) as SubRole[][]).flat();

/** I sotto-ruoli con valore almeno `min`, nell'ordine delle famiglie. */
export const rolesList = (v: SubRoleValues, min = 0.5): SubRole[] => ORDER.filter(r => (v[r] ?? 0) >= min);

/**
 * I ruoli di un membro in doppio, nell'ordine in cui si elencano: attacco, muri, poi le voci del voto del doppio (Fake
 * Out, Redirector, mossa a più bersagli, priorità, pivot, hazard), gli altri ruoli del singolo (controllo velocità,
 * rimozione, recupero, schermi...) e Protect per ultimo (lo ha quasi metà dei Pokémon). I ruoli ci sono sempre tutti
 * (utente, 2026-12-21): quelli che il voto del doppio non chiede non danno punti e non vanno nella scheda Ruoli.
 */
const DOUBLES_LIST: SubRole[] = [
  'physicalSweeper', 'specialSweeper', 'physicalBreaker', 'specialBreaker', 'physicalAttacker', 'specialAttacker',
  'physicalWall', 'specialWall', 'fakeOut', 'redirector', 'spread', 'firstStrike', 'pivot', 'hazards',
  'speedControl', 'removal', 'recovery', 'screens', 'support', 'disruptor', 'dot', 'phazer', 'itemRemoval', 'protect',
];

/**
 * La lista dei ruoli di un membro secondo il formato: nel singolo quella delle famiglie (rolesList), in doppio quella
 * del doppio (DOUBLES_LIST; gli attaccanti di un lato ci sono solo coi valori misurati nel team). L'unico punto che
 * sceglie fra le due: chi mostra o confronta i ruoli passa di qui.
 */
export const rolesListFor = (v: SubRoleValues, rules: FormatRules, min = 0.5): SubRole[] =>
  (isOneType(rules) ? DOUBLES_LIST.filter(r => (v[r] ?? 0) >= min) : rolesList(v, min));

/**
 * La soglia del muro speciale per chi investe nella Difesa Speciale (natura che la alza e almeno SPECIAL_WALL_EVS EV):
 * 88 mila invece di 95 mila in National Dex OU, la stessa proporzione negli altri formati. Il Gliscor difensivo speciale
 * (Careful, 170–230 EV) fa 89–94 mila ed è il muro speciale tipico del formato: restava fuori, e "Balance senza Muro
 * Speciale" colpiva team da torneo che lo avevano (2026-11-28). La soglia non scende per tutti: a 88 mila entrerebbero
 * attaccanti robusti di natura (Volcarona, Tapu Lele, Raging Bolt).
 */
const INVESTED_SPECIAL_WALL = 88 / 95;
const SPECIAL_WALL_EVS = 128;
/** La soglia del muro speciale per questo set: quella del formato, più bassa se investe nella Difesa Speciale. */
export function specialWallBar(set: TeamSet, rules: FormatRules): number {
  const invests = dex.natures.get(set.nature ?? '').plus === 'spd' && (set.evs?.spd ?? 0) >= SPECIAL_WALL_EVS;
  return rules.wallIndex.special * (invests ? INVESTED_SPECIAL_WALL : 1);
}

/** Indice di muro: PS x Dif e PS x DifSp sulle statistiche reali (livello 100), con i moltiplicatori di strumento e abilità. */
export function wallIndex(set: TeamSet): { physical: number; special: number } {
  const species = battleSpecies(set);
  if (!species) return { physical: 0, special: 0 };
  const lines = statLines(set);
  const value = (id: string) => lines.find(l => l.stat === id)?.value ?? 0;
  const item = toID(set.item);
  const ability = toID(battleAbility(set));
  let def = 1;
  let spd = 1;
  if (item === 'assaultvest') spd *= 1.5;
  // Eviolite conta solo su chi non è completamente evoluto
  if (item === 'eviolite' && (species.evos?.length ?? 0) > 0) { def *= 1.5; spd *= 1.5; }
  if (ability === 'furcoat') def *= 2;
  if (ability === 'icescales') spd *= 2;
  if (ability === 'marvelscale' && orbStatus(set)) def *= 1.5;
  return { physical: value('hp') * value('def') * def, special: value('hp') * value('spd') * spd };
}

/**
 * Valore di ogni stato: danno nel tempo e Disruptor, prima di probabilità e immunità. 2026-11-20 (utente): la scottatura
 * conta piena nel DoT (era 0,5 più 0,25 di debuff); paralisi, sonno e Yawn pieni nel Disruptor (erano 0,25, 1 e 0,5).
 */
const STATUS_TABLE: Record<StatusSource['status'], { dot: number; disruptor: number }> = {
  tox: { dot: 1, disruptor: 0 }, brn: { dot: 1, disruptor: 0 }, psn: { dot: 0.5, disruptor: 0 },
  par: { dot: 0, disruptor: 1 }, slp: { dot: 0, disruptor: 1 }, yawn: { dot: 0, disruptor: 1 },
  trap: { dot: 0.25, disruptor: 0 }, salt: { dot: 1, disruptor: 0 }, seed: { dot: 0.5, disruptor: 0 },
};

/**
 * Il DoT si somma come probabilità (2026-11-20, utente): "almeno una fonte riesce", 1 − (1 − a)(1 − b)…, dentro il
 * membro e fra i membri del team (needs.ts). Tre Scald coprono la voce, due no; Toxic basta da sola.
 */
export const combineChances = (values: number[]): number => 1 - values.reduce((miss, v) => miss * (1 - Math.min(1, Math.max(0, v))), 1);
const VOLATILE_STATUS: Record<string, StatusSource['status']> = {
  yawn: 'yawn', leechseed: 'seed', saltcure: 'salt', partiallytrapped: 'trap',
};

/**
 * Mosse con uno stato a caso fra tre (gestore personalizzato, senza `secondary.status`): ogni stato prende un terzo
 * della probabilità. Il congelamento di Tri Attack non è nella tabella.
 */
const RANDOM_STATUS: Record<string, StatusSource['status'][]> = { direclaw: ['psn', 'par', 'slp'], triattack: ['brn', 'par'] };

/** Fonti di stato del set, già x probabilità x precisione (solo il sonno), prima delle immunità. */
export function statusSources(set: TeamSet): StatusSource[] {
  const serene = toID(battleAbility(set)) === 'serenegrace';
  const out: StatusSource[] = [];
  const add = (move: string, status: StatusSource['status'] | undefined, chance: number, accuracy: number) => {
    if (!status || !STATUS_TABLE[status]) return;
    const k = chance * (status === 'slp' ? accuracy : 1);
    out.push({ move, status, dot: STATUS_TABLE[status].dot * k, disruptor: STATUS_TABLE[status].disruptor * k });
  };
  for (const m of set.moves.map(getMove).filter(isDefined)) {
    const accuracy = m.accuracy === true ? 1 : (m.accuracy ?? 100) / 100;
    const direct = (m.status as StatusSource['status'] | undefined) ?? VOLATILE_STATUS[m.volatileStatus ?? ''];
    add(m.name, direct, 1, accuracy);
    const secondaries = m.secondaries ?? (m.secondary ? [m.secondary] : []);
    for (const sec of secondaries) {
      const status = (sec.status as StatusSource['status'] | undefined) ?? VOLATILE_STATUS[sec.volatileStatus ?? ''];
      const chance = Math.min(1, ((sec.chance ?? 100) / 100) * (serene ? 2 : 1));
      if (status) add(m.name, status, chance, accuracy);
      else for (const random of RANDOM_STATUS[m.id] ?? []) add(m.name, random, chance / 3, accuracy);
    }
  }
  return out;
}

const RECOVERY: Record<string, number> = {
  recover: 1, roost: 1, slackoff: 1, softboiled: 1, milkdrink: 1, moonlight: 1, synthesis: 1, morningsun: 1,
  shoreup: 1, strengthsap: 1, wish: 1, rest: 0.5, painsplit: 0.5, leechseed: 0.25,
};
const HAZARDS: Record<string, number> = { stealthrock: 1, spikes: 1, stoneaxe: 1, ceaselessedge: 1, stickyweb: 1, toxicspikes: 0.75 };
const PHAZER = new Set(['haze', 'clearsmog', 'whirlwind', 'roar', 'dragontail', 'circlethrow']);
/** Supporto ai compagni: cure passate (Wish, Healing Wish, Lunar Dance, Revival Blessing) 1, cura degli stati (Heal Bell, Aromatherapy) 0,75. */
const SUPPORT: Record<string, number> = { wish: 1, healingwish: 1, lunardance: 1, revivalblessing: 1, healbell: 0.75, aromatherapy: 0.75 };
/**
 * In doppio (utente, 2026-12-23) è un Cleric anche chi cura il compagno in campo: queste mosse, o l'abilità Hospitality. Lo
 * fa il 44% dei 128 team certi di Gen 9 Doubles OU; Wish e Heal Bell quasi nessuno. Nel singolo il compagno non è in campo.
 */
const ALLY_HEAL = new Set(['pollenpuff', 'lifedew', 'healpulse', 'junglehealing', 'lunarblessing', 'floralhealing']);
/** Controllo velocità di gruppo (Sticky Web, Tailwind, Trick Room); le mosse su un solo bersaglio (T-Wave) le misura l'area Velocità. */
const SPEED_CONTROL = new Set(['stickyweb', 'tailwind', 'trickroom']);
/** Magic Bounce rimanda indietro gli hazard: vale metà controllo hazard quando il set non ha una mossa di rimozione. */
const BOUNCE_REMOVAL = 0.5;
const SNOW = new Set(['snowscape', 'chillyreception']);

/** Soglia di statistica reale (Att/AttSp o Vel) per contare come attaccante o veloce. */
const STAT_MIN = 300;

/**
 * Sotto-ruoli del solo set (senza meta): gli attaccanti sono un'approssimazione, i muri usano l'indice reale.
 * In cache per set (il voto dei candidati lo chiama per ogni team provato); il risultato è congelato.
 */
export const setSubRoles = memoBySet((set: TeamSet, rules: FormatRules): SubRoleValues => computeSetSubRoles(set, rules));

function computeSetSubRoles(set: TeamSet, rules: FormatRules): SubRoleValues {
  const species = battleSpecies(set);
  if (!species) return {};
  const moves = set.moves.map(getMove).filter(isDefined);
  const ids: string[] = moves.map(m => m.id);
  const item = toID(set.item);
  const ability = toID(battleAbility(set));
  const v: SubRoleValues = {};
  const put = (role: SubRole, value: number) => { if (value > (v[role] ?? 0)) v[role] = value; };

  // Attacco: statistica reale e stile d'attacco; lo sweeper deve anche muoversi per primo
  const lines = statLines(set);
  const stat = (id: string) => lines.find(l => l.stat === id)?.value ?? 0;
  const style = attackStyle(set);
  const selfBoost = (s: 'atk' | 'spa' | 'spe') => moves.some(m => m.category === 'Status' && m.target === 'self' && (m.boosts?.[s] ?? 0) > 0);
  const priority = moves.some(m => m.category !== 'Status' && m.priority > 0 && m.id !== 'upperhand');
  // Abilità che moltiplicano Att/AttSp (Huge Power, Pure Power…) e che raddoppiano la Velocità (Swift Swim, Sand Rush…), come la regola di prima
  const boost = STAT_ABILITIES[ability] ?? {};
  const attackStat = (id: 'atk' | 'spa') => stat(id) * (boost[id] ?? 1);
  const fast = stat('spe') >= STAT_MIN || item === 'choicescarf' || SPEED_ABILITIES.has(ability);
  // Attaccante misto: decide lo strumento Choice (Band fisico, Specs speciale, senza soglia: lo strumento dice già
  // da che lato attacca, Specs Dragapult Timid ha 299 di AttSp), altrimenti conta ogni lato con la statistica alta
  const choiceSide = item === 'choiceband' ? 'physical' : item === 'choicespecs' ? 'special' : null;
  const attacks = (side: 'physical' | 'special', id: 'atk' | 'spa') => {
    if (style === 'mixed' && choiceSide) return choiceSide === side;
    return (style === side || style === 'mixed') && attackStat(id) >= STAT_MIN;
  };
  if (attacks('physical', 'atk')) {
    put('physicalBreaker', 1);
    if (fast || selfBoost('spe') || (selfBoost('atk') && priority)) put('physicalSweeper', 1);
  }
  if (attacks('special', 'spa')) {
    put('specialBreaker', 1);
    if (fast || selfBoost('spe') || (selfBoost('spa') && priority)) put('specialSweeper', 1);
  }

  // Difesa
  const wall = wallIndex(set);
  if (wall.physical >= rules.wallIndex.physical) put('physicalWall', 1);
  if (wall.special >= specialWallBar(set, rules)) put('specialWall', 1);
  ids.forEach(id => put('recovery', RECOVERY[id] ?? 0));
  if (ability === 'regenerator') put('recovery', 1);
  // Poison Heal col veleno di Toxic Orb cura un ottavo a turno, sempre: un recupero vero (Gliscor)
  if (ability === 'poisonheal' && orbStatus(set) === 'tox') put('recovery', 1);

  // Campo
  ids.forEach(id => put('hazards', HAZARDS[id] ?? 0));
  if (ids.some(id => SPEED_CONTROL.has(id))) put('speedControl', 1);
  if (ids.some(id => REMOVAL_MOVES.has(id))) put('removal', 1);
  else if (ability === 'magicbounce') put('removal', BOUNCE_REMOVAL);
  if (ids.some(id => PIVOT_MOVES.has(id))) put('pivot', 1);
  ids.forEach(id => put('support', SUPPORT[id] ?? 0));
  const clay = item === 'lightclay' ? 1 : 0.75;
  const veil = ids.includes('auroraveil');
  const snow = ability === 'snowwarning' || ids.some(id => SNOW.has(id));
  const reflect = ids.includes('reflect');
  const lightScreen = ids.includes('lightscreen');
  // Aurora Veil vale 1 solo con la neve (qui solo se il set la porta da sé; la neve del team la vede il team)
  if ((reflect && lightScreen) || (veil && snow)) put('screens', clay);
  else if (reflect || lightScreen || veil) put('screens', 0.6 * clay);

  // Disturbo
  const sources = statusSources(set);
  put('dot', combineChances(sources.map(s => s.dot)));
  for (const s of sources) put('disruptor', Math.min(1, s.disruptor));
  if (ids.some(id => PHAZER.has(id)) || ability === 'unaware') put('phazer', 1);
  if (ids.includes('taunt') || ids.includes('encore')) put('disruptor', 1);
  if (ids.includes('knockoff')) put('itemRemoval', 1);
  if (ids.includes('trick') || ids.includes('switcheroo')) put('itemRemoval', item.startsWith('choice') ? 1 : 0.5);

  // Doppio: i sotto-ruoli da mossa (qui la priorità è quella del solo set; nel team la decide measureWith)
  if (isOneType(rules)) {
    const priority = moves.filter(m => m.category !== 'Status' && m.priority > 0 && m.id !== 'upperhand').map(m => m.name);
    if (ability === 'hospitality' || ids.some(id => ALLY_HEAL.has(id))) put('support', 1);
    const field = conditionsOf(set, [set]).all;
    for (const role of DOUBLES_ROLES) if (doublesSource(set, role, priority, field)) put(role, 1);
  }

  return v;
}

/**
 * Soglie del rilevatore misurato (Offesa, Wallbreaking e quota di Velocità del membro). Breaker 52 (era 55): conta anche chi rompe col setup; sweeper 40 di Offesa (era 50): basta la velocità o il setup a renderlo tale;
 * veloce = supera metà del gruppo (0.5, era 0.6). Un muro senza investimento in attacco non è un attaccante (uninvestedWall).
 */
const SWEEPER_OFFENSE = 40;
const SWEEPER_SPEED = 0.5;
const BREAKER_WALLBREAKING = 52;

/** Un rivale del gruppo con cui si misurano gli stati: tipi, abilità e strumento del suo set più comune. */
export interface StatusRival { species: string; types: string[]; ability: string; item: string; weight: number }

const statusPools = new Map<string, StatusRival[]>();

/** Col meta le specie delle statistiche del mese, col set più comune e l'uso come peso; senza meta quelle di speedPool, prima abilità e peso uguale. */
export function statusPool(data: EngineData): StatusRival[] {
  const key = `${data.formatId ?? 'ou'}|${usesMeta(data)}|${statsKey(data.stats)}`;
  let pool = statusPools.get(key);
  if (pool) return pool;
  const meta = usesMeta(data);
  const names = meta ? Object.entries(data.stats!.pokemon).sort((a, b) => b[1].usage - a[1].usage).map(([name]) => name) : poolSpecies(data);
  pool = names.flatMap(name => {
    const species = getSpecies(name);
    if (!species) return [];
    const common = meta ? mostCommonSet(data.stats, name) : null;
    const usage = meta ? data.stats!.pokemon[name]?.usage ?? 0 : 1;
    return [{
      species: name, types: [...species.types],
      ability: common?.ability || species.abilities[0] || '', item: common?.item ?? '', weight: usage > 0 ? usage : 0,
    }];
  });
  statusPools.set(key, pool);
  return pool;
}

const SLEEP_ABILITIES = ['insomnia', 'vitalspirit', 'sweetveil', 'comatose', 'purifyingsalt'];
/** Abilità che bloccano lo stato, per tipo di stato (oltre ai tipi e ai blocchi sulle mosse di stato). */
const BLOCKING_ABILITIES: Record<StatusSource['status'], string[]> = {
  tox: ['immunity', 'pastelveil', 'comatose', 'purifyingsalt'], psn: ['immunity', 'pastelveil', 'comatose', 'purifyingsalt'],
  brn: ['waterveil', 'waterbubble', 'thermalexchange', 'comatose', 'purifyingsalt'],
  par: ['limber', 'comatose', 'purifyingsalt'], slp: SLEEP_ABILITIES, yawn: SLEEP_ABILITIES,
  trap: [], salt: [], seed: [],
};
const IMMUNE_TYPE: Partial<Record<StatusSource['status'], string>> = { brn: 'Fire', par: 'Electric', seed: 'Grass' };

/**
 * Il rivale può subire lo stato di questa fonte? `corrosion`: chi avvelena ignora Acciaio e Veleno. `prankster`: le mosse
 * di stato con priorità di Prankster falliscono sui tipi Buio.
 */
function affects(src: StatusSource, rival: StatusRival, corrosion: boolean, prankster = false): boolean {
  const move = getMove(src.move);
  const ability = toID(rival.ability);
  const types = rival.types;
  const isStatusMove = move?.category === 'Status';
  if (prankster && isStatusMove && types.includes('Dark')) return false;
  if (BLOCKING_ABILITIES[src.status].includes(ability)) return false;
  if (isStatusMove && (ability === 'magicbounce' || ability === 'goodasgold')) return false;
  if (!isStatusMove && ability === 'shielddust' && src.status !== 'salt') return false;
  if (src.status === 'tox' || src.status === 'psn') {
    if (!corrosion && (types.includes('Steel') || types.includes('Poison'))) return false;
  } else {
    const t = IMMUNE_TYPE[src.status];
    if (t && types.includes(t)) return false;
  }
  if (src.status === 'par' && toID(src.move) === 'thunderwave' && types.includes('Ground')) return false;
  // Le polveri non toccano l'Erba, chi ha Overcoat o gli Occhialini Protettivi
  if (move?.flags?.powder && (types.includes('Grass') || ability === 'overcoat' || toID(rival.item) === 'safetygoggles')) return false;
  return true;
}

/**
 * Perché il membro ha il sotto-ruolo: la fonte (mossa, abilità, 'wall' per i muri), la quota del gruppo per Taunt,
 * Encore e stati, e per i muri l'indice reale con la soglia del formato.
 */
export interface SubRoleReason { role: SubRole; value: number; source: string; share?: number; index?: number; threshold?: number; prankster?: boolean }

const moveName = (id: string) => getMove(id)?.name ?? id;

/** La fonte di un sotto-ruolo del solo set: la mossa (o l'abilità) che vale di più. */
function setSource(role: SubRole, ids: string[], ability: string, item: string): string {
  const best = (table: Record<string, number>) => ids.reduce<string | null>((a, id) => ((table[id] ?? 0) > (a ? table[a] ?? 0 : 0) ? id : a), null);
  const first = (list: Set<string>) => ids.find(id => list.has(id));
  let id: string | null | undefined = null;
  if (role === 'recovery') {
    id = best(RECOVERY);
    // Regenerator vale 1: vince su Rest, Pain Split e Leech Seed
    if (ability === 'regenerator' && !(id && RECOVERY[id] === 1)) return 'Regenerator';
  }
  if (role === 'hazards') id = best(HAZARDS);
  if (role === 'removal') { id = first(REMOVAL_MOVES); if (!id && ability === 'magicbounce') return 'Magic Bounce'; }
  if (role === 'pivot') id = first(PIVOT_MOVES);
  // Le cure al compagno arrivano qui solo in doppio: nel singolo il valore resta 0
  if (role === 'support') { id = best(SUPPORT) ?? first(ALLY_HEAL); if (!id && ability === 'hospitality') return 'Hospitality'; }
  if (role === 'speedControl') id = first(SPEED_CONTROL);
  if (role === 'phazer') { id = first(PHAZER); if (!id && ability === 'unaware') return 'Unaware'; }
  if (role === 'itemRemoval') {
    if (ids.includes('knockoff')) id = 'knockoff';
    else { id = ids.find(m => m === 'trick' || m === 'switcheroo'); if (id && item.startsWith('choice')) return `${moveName(id)} + Choice`; }
  }
  return id ? moveName(id) : 'set';
}

/** Mosse che usano la statistica d'attacco più alta (fisica o speciale) del Pokémon. */
const HIGHER_STAT_MOVES = new Set(['photongeyser', 'lightthatburnsthesky', 'shellsidearm']);

/** Lato dell'attacco: la categoria della mossa, o la statistica più alta per Photon Geyser e simili; null per le mosse di stato. */
export function attackSide(set: TeamSet, move: string): 'physical' | 'special' | null {
  const m = getMove(move);
  if (!m || m.category === 'Status') return null;
  if (HIGHER_STAT_MOVES.has(m.id)) {
    const lines = statLines(set);
    const stat = (id: string) => lines.find(l => l.stat === id)?.value ?? 0;
    return stat('atk') > stat('spa') ? 'physical' : 'special';
  }
  return m.category === 'Physical' ? 'physical' : 'special';
}

/** Mosse che non usano l'attacco del Pokémon: Body Press usa la Difesa, Foul Play l'attacco del bersaglio. */
const NOT_OWN_ATTACK = new Set(['bodypress', 'foulplay']);

/**
 * Un muro che non investe nella statistica d'attacco (niente EV, natura o setup che la alzi) non è un attaccante:
 * i suoi danni vengono dal bulk o dalla debolezza dei bersagli, non da un set offensivo. Senza EV dichiarati non vale.
 */
export function uninvestedWall(set: TeamSet, side: 'physical' | 'special', bestMove: string, setupMove: string | null, values: SubRoleValues): boolean {
  if (!values.physicalWall && !values.specialWall) return false;
  if (NOT_OWN_ATTACK.has(toID(bestMove))) return false;
  const lines = statLines(set);
  if (!lines.some(l => l.ev > 0)) return false;
  const stat = side === 'physical' ? 'atk' : 'spa';
  const line = lines.find(l => l.stat === stat);
  if (line && (line.ev >= 100 || line.nature === 'up')) return false;
  // Curse (non Spettro) alza l'Attacco con un gestore suo, senza `boosts` nei dati
  const boosts = toID(setupMove ?? '') === 'curse' ? { atk: 1 } : getMove(setupMove ?? '')?.boosts;
  if (setupMove && ((boosts as Partial<Record<string, number>> | undefined)?.[stat] ?? 0) > 0) return false;
  return true;
}

/** Mosse d'attacco che servono solo a cambiare: non contano fra i due attacchi di "Attaccante fisico/speciale". */
export const PIVOT_ATTACKS = new Set(['uturn', 'voltswitch', 'flipturn']);
/** Attacchi di un lato (senza i pivot) che fanno di un membro un "Attaccante fisico/speciale", con Offesa almeno SWEEPER_OFFENSE. */
const ATTACKER_MOVES = 2;

/** Calcolo con i gruppi dati (i test li passano a mano); restituisce valori e motivi per la scheda. */
export function measureWith(set: TeamSet, team: TeamSet[], data: EngineData, pool: StatusRival[], speeds: SpeedRival[]): { values: SubRoleValues; reasons: SubRoleReason[] } {
  const values: SubRoleValues = {};
  const reasons: SubRoleReason[] = [];
  if (!battleSpecies(set)) return { values, reasons };
  const base = setSubRoles(set, rulesOf(data));
  const put = (role: SubRole, value: number, source: string, share?: number) => {
    if (!(value > 0) || value <= (values[role] ?? 0)) return;
    values[role] = value;
    const reason: SubRoleReason = share === undefined ? { role, value, source } : { role, value, source, share };
    const i = reasons.findIndex(r => r.role === role);
    if (i >= 0) reasons[i] = reason; else reasons.push(reason);
  };
  const ids: string[] = set.moves.map(getMove).filter(isDefined).map(m => m.id);
  const ability = toID(battleAbility(set));

  // Difesa e campo come nel rilevatore del set; Aurora Veil conta con la neve del team
  const keep: SubRole[] = ['recovery', 'hazards', 'removal', 'pivot', 'support', 'speedControl', 'phazer', 'itemRemoval'];
  for (const role of keep) if (base[role]) put(role, base[role]!, setSource(role, ids, ability, toID(set.item)));
  // I muri con l'indice reale e la soglia, per il motivo nella scheda
  const rules = rulesOf(data);
  // Doppio: i sotto-ruoli da mossa, con la priorità come la conta la Velocità (Grassy Glide col campo erboso del team)
  if (isOneType(rules)) {
    const priority = priorityMoves(set, team);
    const field = conditionsOf(set, team).all;
    for (const role of DOUBLES_ROLES) { const source = doublesSource(set, role, priority, field); if (source) put(role, 1, source); }
  }
  const wall = wallIndex(set);
  if (base.physicalWall) put('physicalWall', base.physicalWall, 'wall');
  if (base.specialWall) put('specialWall', base.specialWall, 'wall');
  for (const r of reasons) {
    if (r.role === 'physicalWall') { r.index = wall.physical; r.threshold = rules.wallIndex.physical; }
    if (r.role === 'specialWall') { r.index = wall.special; r.threshold = specialWallBar(set, rules); }
  }
  const clay = toID(set.item) === 'lightclay' ? 1 : 0.75;
  const snow = teamField(team).weather === 'snow';
  const reflect = ids.includes('reflect');
  const lightScreen = ids.includes('lightscreen');
  const veil = ids.includes('auroraveil');
  // La fonte degli schermi: le mosse del set (Light Clay a parte, già nel valore)
  const screenMoves = [reflect && 'Reflect', lightScreen && 'Light Screen', veil && snow && 'Aurora Veil'].filter(Boolean).join(' + ');
  // Senza la neve del team Aurora Veil fallisce: conta solo Reflect o Light Screen (il rilevatore del set la tiene a 0,6)
  const veilWorks = veil && snow;
  if ((reflect && lightScreen) || veilWorks) put('screens', clay, screenMoves);
  else if (reflect || lightScreen) put('screens', 0.6 * clay, screenMoves);

  // Attacco dai numeri dell'Offesa e della Velocità
  const offense = rolesMemberOffense(set, team, data);
  const side = offense?.bestMove ? attackSide(set, offense.bestMove) : null;
  if (offense && side && !uninvestedWall(set, side, offense.bestMove!, offense.setupMove, values)) {
    if (offense.wallbreaking + offense.wallbreakingGain >= BREAKER_WALLBREAKING) put(`${side}Breaker`, 1, offense.bestMove!);
    if (offense.value >= SWEEPER_OFFENSE) {
      const speed = memberSpeed(set, team, data);
      const fast = !!speed && speed.total >= SWEEPER_SPEED;
      const setupSpeed = !!speed?.gains.some(g => g.condition === 'setup');
      if (fast || setupSpeed || (offense.setupMove && hasPriorityAttack(set))) put(`${side}Sweeper`, 1, offense.bestMove!);
    }
  }
  // Attaccante di un lato: almeno 2 attacchi di quel lato (U-turn, Volt Switch e Flip Turn non contano) e Offesa
  // almeno SWEEPER_OFFENSE; la regola del muro senza investimento non vale (un muro con Hurricane e Heat Wave attacca)
  if (offense && offense.value >= SWEEPER_OFFENSE) {
    for (const s of ['physical', 'special'] as const) {
      const hits = set.moves.map(getMove).filter(isDefined).filter(m => !PIVOT_ATTACKS.has(m.id) && attackSide(set, m.name) === s);
      if (hits.length < ATTACKER_MOVES) continue;
      // La fonte: la mossa migliore dell'Offesa se è di questo lato, altrimenti l'attacco più potente del lato
      const best = offense.bestMove && hits.some(m => m.name === offense.bestMove)
        ? offense.bestMove
        : hits.reduce((a, m) => ((m.basePower ?? 0) > (a.basePower ?? 0) ? m : a)).name;
      put(`${s}Attacker`, 1, best);
    }
  }

  // Taunt ed Encore: quota del gruppo superata; Prankster: 1 meno la quota Dark
  const total = pool.reduce((a, r) => a + r.weight, 0);
  const share = (pred: (r: StatusRival) => boolean) => (total > 0 ? pool.filter(pred).reduce((a, r) => a + r.weight, 0) / total : 0);
  const stoppers = ['taunt', 'encore'].filter(id => ids.includes(id));
  if (stoppers.length) {
    const open = ability === 'prankster'
      ? 1 - share(r => r.types.includes('Dark'))
      : outspeedShare(speedStat(set).value, speeds, set.species);
    for (const id of stoppers) put('disruptor', open, moveName(id), open);
  }
  if (ability === 'prankster') for (const r of reasons) if (r.role === 'disruptor') r.prankster = true;

  // Stati: valore x quota del gruppo che li può subire; il DoT somma le fonti come probabilità, la fonte è la migliore
  const corrosion = ability === 'corrosion';
  const dots: { move: string; value: number; share: number }[] = [];
  for (const src of statusSources(set)) {
    const s = share(r => affects(src, r, corrosion, ability === 'prankster'));
    if (src.dot > 0) dots.push({ move: src.move, value: Math.min(1, src.dot * s), share: s });
    // Uno stato che batte Taunt o Encore prende il posto del loro motivo (senza la nota di Prankster)
    put('disruptor', Math.min(1, src.disruptor * s), src.move, s);
  }
  const best = dots.reduce<(typeof dots)[number] | null>((a, d) => (!a || d.value > a.value ? d : a), null);
  if (best) put('dot', combineChances(dots.map(d => d.value)), best.move, best.share);
  return { values, reasons };
}

const CACHE_LIMIT = 500;
/** I ruoli misurati di un membro nel suo team, coi motivi. */
export interface MeasuredSubRoles { values: SubRoleValues; reasons: SubRoleReason[] }
const cache = new Map<string, MeasuredSubRoles>();
onForget(() => cache.clear());

function measured(input: TeamSet, inputTeam: TeamSet[], data: EngineData, given?: MeasuredSubRoles): MeasuredSubRoles {
  // Le mosse di stato che la Choice o l'Assault Vest non lasciano usare non danno ruoli (lockedMoves.ts)
  const set = withUsableMoves(input);
  const team = inputTeam.map(withUsableMoves);
  const key = `${setKey(set)}|${team.map(setKey).join(',')}|${data.formatId ?? 'ou'}|${usesMeta(data)}|${rivalsKey(data)}`;
  let hit = cache.get(key);
  if (hit) return hit;
  if (cache.size >= CACHE_LIMIT) cache.clear();
  hit = given ?? measureWith(set, team, data, statusPool(data), speedPool(data));
  // Voci congelate: chi le modificasse sporcherebbe la cache condivisa
  hit.reasons.forEach(r => Object.freeze(r));
  Object.freeze(hit.values);
  Object.freeze(hit.reasons);
  Object.freeze(hit);
  cache.set(key, hit);
  return hit;
}
/** I ruoli misurati da mandare a un altro motore, e da mettere in memoria là (readyTeam.ts). */
export const measuredEntry = (set: TeamSet, team: TeamSet[], data: EngineData): MeasuredSubRoles => measured(set, team, data);
export const primeMeasured = (set: TeamSet, team: TeamSet[], data: EngineData, entry: MeasuredSubRoles): void => { measured(set, team, data, entry); };

/** Sotto-ruoli del membro con i numeri veri: Offesa, Velocità e gruppo del meta (o del tier). */
export function measuredSubRoles(set: TeamSet, team: TeamSet[], data: EngineData): SubRoleValues {
  return measured(set, team, data).values;
}

/** Perché il membro ha ogni sotto-ruolo (per la scheda). */
export function subRoleReasons(set: TeamSet, team: TeamSet[], data: EngineData): SubRoleReason[] {
  return measured(set, team, data).reasons;
}

/** Famiglia principale del membro fra Attacco e muri: l'altra è secondaria. */
export type PrimaryFamily = 'attack' | 'wall';

const WALL_ROLES: SubRole[] = ['physicalWall', 'specialWall'];
const familyRoles = (f: PrimaryFamily): SubRole[] => (f === 'attack' ? FAMILIES.attack : WALL_ROLES);
const familyBest = (v: SubRoleValues, f: PrimaryFamily) => Math.max(0, ...familyRoles(f).map(r => v[r] ?? 0));
/** EV in attacco (≥ 100 in Att o AttSp, o natura che la alza) e difensivi (PS + Dif + DifSp) da cui il set decide. */
const ATTACK_EVS = 100;
const ATTACK_MOVES = 3;
const DEFENSE_EVS = 252;

/**
 * Il verdetto del solo set, dagli EV: attacco con EV offensivi e almeno 3 attacchi, muro con EV difensivi e recupero
 * o un'utilità (Campo o Disturbo ≥ 0,5). Null se il set non ha EV o non decide.
 */
function setPrimary(set: TeamSet, values: SubRoleValues): PrimaryFamily | null {
  const lines = statLines(set);
  if (!lines.some(l => l.ev > 0)) return null;
  const line = (id: string) => lines.find(l => l.stat === id);
  const invested = (id: 'atk' | 'spa') => { const l = line(id); return !!l && (l.ev >= ATTACK_EVS || l.nature === 'up'); };
  const attacks = set.moves.map(getMove).filter(isDefined).filter(m => m.category !== 'Status').length;
  if ((invested('atk') || invested('spa')) && attacks >= ATTACK_MOVES) return 'attack';
  const bulk = (['hp', 'def', 'spd'] as const).reduce((a, id) => a + (line(id)?.ev ?? 0), 0);
  const utility = [...FAMILIES.support, ...FAMILIES.utility].some(r => (values[r] ?? 0) >= 0.5);
  if (bulk >= DEFENSE_EVS && ((values.recovery ?? 0) >= 0.5 || utility)) return 'wall';
  return null;
}

/**
 * Famiglia principale (specifica, "Primary and secondary roles"): il verdetto degli EV, altrimenti la famiglia col
 * valore migliore (pari: attacco). Null senza sotto-ruoli d'Attacco né muri. Se il verdetto indica una famiglia che
 * il membro non ha, vale l'altra: non c'è nulla da rendere secondario.
 */
export function primaryFamily(set: TeamSet, values: SubRoleValues): PrimaryFamily | null {
  const attack = familyBest(values, 'attack');
  const wall = familyBest(values, 'wall');
  if (!(attack > 0) && !(wall > 0)) return null;
  if (!(wall > 0)) return 'attack';
  if (!(attack > 0)) return 'wall';
  return setPrimary(set, values) ?? (wall > attack ? 'wall' : 'attack');
}

/** Quanto conta un sotto-ruolo secondario nel valore di team, per archetipo (approvato dall'utente). */
export const SECONDARY_CREDIT: Record<Archetype, number> = { hyperOffense: 1, bulkyOffense: 1, balance: 1, semiStall: 0.5, stall: 0, doubles: 1 };

/** Ruoli secondari del membro: i sotto-ruoli d'Attacco (con gli attaccanti di un lato) o dei muri della famiglia non principale. */
export const secondaryRoles = (primary: PrimaryFamily | null): SubRole[] =>
  (primary === 'wall' ? [...FAMILIES.attack, ...ATTACKER_ROLES] : primary ? familyRoles('wall') : []);

/**
 * Valori col credito del secondario: la famiglia non principale x il credito dell'archetipo; Campo, Disturbo e
 * Recupero non cambiano. Restituisce un oggetto nuovo (i valori in cache sono congelati), lo stesso se nulla cambia.
 */
export function creditedValues(values: SubRoleValues, primary: PrimaryFamily | null, archetype: Archetype): SubRoleValues {
  const credit = SECONDARY_CREDIT[archetype];
  const secondary = secondaryRoles(primary).filter(r => values[r]);
  if (credit === 1 || !secondary.length) return values;
  const out: SubRoleValues = { ...values };
  for (const r of secondary) {
    const x = (values[r] ?? 0) * credit;
    if (x > 0) out[r] = x; else delete out[r];
  }
  return out;
}
