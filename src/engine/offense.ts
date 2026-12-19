import { usesMeta } from './analysis';
import { teamFieldSources, type FieldSource } from './partner';
import { coverageTargets } from './coverage';
import { bestHit, hasZMove, hitRange, setKey, type FieldCondition, type Hit, type HitOptions, type PctRange, type Target, recordingHits } from './damage';
import type { EngineData } from './data';
import { defenderPanel, isDefensiveSet } from './defenders';
// Import circolare con defense.ts: si usano solo funzioni, chiamate dopo il caricamento
import { firstHitShare } from './defense';
import { attacksOf, battleAbility, battleSpecies, dex, getMove, toID } from './dex';
import { teraAllowedIn } from './formats';
import { hitRules, rulesOf } from './formatRules';
import { afterSwitch, better, EPS, PLAN_TURNS, planPlays, type Play, type Plays } from './offensePlan';
import { mostCommonSet, type TeamSet } from './sets';
import { setupBoosts } from './setupBoosts';
import { topThreats } from './stats';
import { softScore } from './scale';
import { enables } from './synergy';

/** Solo per i Ruoli: il riferimento di riserva della loro Potenza (bersagli della Coverage). */
const ROLES_POWER_FULL = 0.6;
/** Soglie del colpo migliore contro un difensore: 3HKO e 2HKO (il difensore non può entrare due volte). */
const THREE_HIT = 1 / 3;
const TWO_HIT = 0.5;
/** Valore di un difensore: 3HKO 0,5, 2HKO 1, OHKO sicuro 1,5. */
const STEP_3HKO = 0.5;
const STEP_2HKO = 1;
const STEP_OHKO = 1.5;
/** Riferimento di riserva: media dei valori che vale Wallbreaking 100 (misura dei Ruoli). */
const STEP_FULL = 1.25;
/** Il 100 dei Ruoli (Potenza e Wallbreaking della misura dei Ruoli): il 3° miglior attaccante fra i più usati del formato. */
const REFERENCE_RANK = 3;
/** Quanti Pokémon del meta, dal più usato, si scorrono per trovare gli attaccanti di riferimento dei Ruoli. */
const REFERENCE_SCAN = 40;
/** Band, Specs e Scarf: il membro resta sulla mossa che sceglie. */
const isChoiceItem = (item: string | undefined): boolean => toID(item ?? '').startsWith('choice');
/** Resta su una mossa: uno strumento Scelta o Gorilla Tactics. */
const isLocked = (set: TeamSet): boolean => isChoiceItem(set.item) || toID(battleAbility(set)) === 'gorillatactics';
/** Solo per i Ruoli (wallbreaker, sweeper): il vecchio valore del membro, Potenza e Wallbreaking 50 e 35. */
const ROLES_WEIGHTS = { power: 0.5, wallbreaking: 0.35 };

/**
 * Per ogni tipo, il 1°, 2° e 3° membro che lo colpisce meglio valgono 70, 20 e 10%
 * (2026-11-15, era 50/30/20): così più team da torneo arrivano alla S.
 */
export const OFFENSE_DEPTH = [0.7, 0.2, 0.1];
/**
 * La mossa Z si usa una volta a partita, contro uno dei sei avversari: vale su un sesto dei 18 tipi, i 3 dove il team ci
 * guadagna di più (2026-12-19, utente). La Tera resta attiva tutta la partita e vale su tutti.
 */
export const Z_TYPES = 3;
/** Un colpo è forte dai due terzi dei PS (le caselle verdi piene della Coverage tipi); sotto, se va KO in due colpi, è medio. */
export const STRONG_CREDIT = 2 / 3;
/** In quanti colpi va KO il bersaglio: uno, due, o null (di più). Lo dice `ko` della giocata (koCredit). */
export type KoBand = 'ohko' | 'two';
const koOf = (ko: number): KoBand | null => (ko >= 1 - EPS ? 'ohko' : ko > 0 ? 'two' : null);
/** Dopo una danza: in quanti colpi ancora (quanto può fare, il turno della danza non conta). Solo da mostrare. */
const koAfter = (x: number): KoBand | null => (x >= 1 ? 'ohko' : x >= TWO_HIT ? 'two' : null);
/** I Ruoli (wallbreaker, sweeper) tengono il setup a tre quarti: le loro soglie sono tarate su questo. */
export const ROLES_SETUP_SHARE = 0.75;
/**
 * Pesi per posizione per il Recupero della Difesa: tutti uguali, una media semplice (scelta dell'utente 2026-11-03).
 * L'Offesa non li usa più: il pacchetto pesa i membri per bersaglio (OFFENSE_DEPTH).
 */
const RANK_WEIGHTS = [1, 1, 1, 1, 1, 1].map(w => w / 6);
/** Tera e mosse Z si usano una volta a partita: nel Meta e nei Ruoli entra un quarto di quello che aggiungono (l'Offesa li gioca nei tre turni). */
export const ONE_USE_SHARE = 0.25;
/** Il colpo di un membro su uno dei 18 Pokémon medi: danno del colpo semplice e credito della giocata migliore. */
export interface TargetHit {
  /** Il tipo del bersaglio. */
  label: string;
  /** Il colpo che apre la giocata del voto: la mossa (null se nessuna lo colpisce), il danno % arrotondato in basso, al massimo 100. */
  move: string | null;
  pct: number;
  /** 0–1: la giocata migliore nei primi tre turni (planCredit); con la mossa Z solo dove vale (`zCounts`). */
  credit: number;
  /** La mossa Z del membro vale nel voto su questo tipo (Z_TYPES). */
  zCounts: boolean;
  /**
   * In quanti colpi va KO: `vote` con la giocata del voto (danza, Tera/Z e campo dei compagni compresi), `base` senza danza né
   * Tera/Z, `plain` anche senza il campo dei compagni, `once` con Tera/Z, `setup` e `combo` contando i colpi dopo la danza.
   */
  ko: Record<'vote' | 'base' | 'plain' | 'once' | 'setup' | 'combo', KoBand | null>;
  /** La mossa del colpo semplice, e quella della giocata base (col campo dei compagni). */
  plainMove: string | null;
  baseMove: string | null;
  /** Danno % del colpo semplice (senza setup, Tera/Z né campo dei compagni), dopo una danza (null senza setup) e con Tera/Z (null senza). */
  plainPct: number;
  setupPct: number | null;
  oncePct: number | null;
  /** Il colpo intero col meteo o il campo del team (null se non fa di più) e chi lo porta: solo da mostrare. */
  teamPct: number | null;
  teamVia: FieldSource[] | null;
  /** La mossa del colpo col meteo o il campo del team. */
  teamMove: string | null;
  /** Dopo la danza e col meteo/campo del team insieme (null se manca l'uno o l'altro): danno % e mossa. */
  comboPct: number | null;
  comboMove: string | null;
  /**
   * La forbice dei tiri (da minimo a massimo, in % dei PS, anche oltre 100) del colpo vero dietro ogni numero: `range` di
   * `pct`, poi semplice, dopo una danza, con Tera/Z, col meteo/campo del team, e danza + meteo insieme. Null senza quel
   * colpo e quando il numero non è un colpo solo (precisione sotto 100, Multiscale, sconto di Band/Specs: hitRange): allora si mostra il numero solo. Il voto usa i danni medi.
   */
  range: PctRange | null;
  plainRange: PctRange | null;
  setupRange: PctRange | null;
  onceRange: PctRange | null;
  teamRange: PctRange | null;
  comboRange: PctRange | null;
}

/** Quello che serve ai core: per ogni membro, quali tipi manda KO con la giocata base. */
export interface TypeKos { members: { hits: { label: string; ko: Pick<TargetHit['ko'], 'base'> }[] }[] }

export interface MemberOffense {
  species: string;
  /** La mossa più spesso migliore contro i 18 Pokémon medi; null senza mosse d'attacco. */
  bestMove: string | null;
  /** La mossa di potenziamento del set (null se non ne ha). */
  setupMove: string | null;
  /** Tera o mossa Z del membro (una volta a partita), null se non ne ha. */
  oneUse: { kind: 'tera' | 'z'; name: string } | null;
  /** 0–100: la media dei crediti sui 18 Pokémon medi (la giocata migliore nei primi tre turni, setup e Tera/Z compresi). */
  value: number;
  /** I 18 bersagli, nell'ordine di `coverageTargets(data, 'types')`. */
  hits: TargetHit[];
}

/** Un tipo del pacchetto: il livello del team (0–100) e i tre membri che lo colpiscono meglio. */
interface TypeRow {
  label: string;
  level: number;
  /** `range`: la forbice dei tiri dietro `pct` (TargetHit.range). */
  best: { species: string; move: string | null; pct: number; credit: number; ko: KoBand | null; range: PctRange | null }[];
}

export interface TeamOffense {
  /** Il pacchetto dei tipi. */
  value: number;
  /** Il pacchetto dei tipi: valore, una riga per tipo, e i buchi (i tipi che nessuno manda KO in due colpi). */
  types: { value: number; rows: TypeRow[]; holes: string[] };
  members: MemberOffense[];
  /** Per ogni membro (ordine di `members`): quanto porta davvero al voto; i `points` sommati fanno `value`. */
  shares: MemberShare[];
}

/** Il membro nella Generale: i punti che porta. */
export interface MemberShare {
  species: string;
  /** Punti di Offesa che porta al team. */
  points: number;
}

/**
 * Quanto porta ogni membro su un bersaglio con la profondità: il 1° prende il primo peso, il 2° il secondo…; a pari credito
 * i membri si dividono i pesi dei loro posti (due set uguali portano uguale). Il totale è la profondità del bersaglio.
 */
export function depthShares(credits: number[], depth: number[]): number[] {
  const order = credits.map((c, k) => ({ c, k })).sort((a, b) => b.c - a.c);
  const out = credits.map(() => 0);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && order[j].c === order[i].c) j++;
    const weight = depth.slice(i, j).reduce((a, w) => a + w, 0) / (j - i);
    for (let k = i; k < j; k++) out[order[k].k] = weight * order[k].c;
    i = j;
  }
  return out;
}

/**
 * Arrotonda i punti in modo che la somma faccia esattamente `total` (si danno i punti mancanti ai resti più grandi).
 * Di base nessuno scende sotto zero togliendo i punti in più; `signed`: i valori possono essere negativi (Difesa).
 */
export function roundToTotal(raw: number[], total: number, signed = false): number[] {
  const floors = raw.map(Math.floor);
  let missing = total - floors.reduce((a, b) => a + b, 0);
  const byRest = raw.map((x, k) => ({ k, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest);
  const out = [...floors];
  // Di solito manca o avanza un punto; il giro si ripete solo se ne mancano più dei membri
  for (let n = 0; missing !== 0 && n < 10 * raw.length; n++) {
    const k = byRest[n % raw.length].k;
    if (missing > 0) { out[k]++; missing--; } else if (signed || out[k] > 0) { out[k]--; missing++; }
  }
  return out;
}

/** Valore del colpo migliore contro un difensore: 0, 0,5 (3HKO), 1 (2HKO) o 1,5 (OHKO sicuro; mai per le mosse OHKO, che possono mancare). */
export function stepValue(hit: Hit | null): number {
  if (!hit) return 0;
  if (hit.min >= 1 && !getMove(hit.move)?.ohko) return STEP_OHKO;
  return hit.expected >= TWO_HIT ? STEP_2HKO : hit.expected >= THREE_HIT ? STEP_3HKO : 0;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** Dal rapporto col riferimento al punteggio: lineare, il riferimento vale 100 (solo misura dei Ruoli). */
const toScore = (x: number, full: number) => softScore(x / full);

/** Condizioni di campo (meteo, terreni) che il team porta; quelle che il set porta con la sua abilità sono sempre attive per lui. */
export function conditionsOf(set: TeamSet, team: TeamSet[]) {
  const field = (links: ReturnType<typeof enables>) => links.map(l => l.condition).filter((c): c is FieldCondition => c !== 'trickroom');
  const own = field(enables(set).filter(l => toID(l.via) === toID(battleAbility(set))));
  const all = [...new Set([...own, ...team.flatMap(member => field(enables(member)))])].sort();
  // Quelle che nel team arrivano solo da una mossa (Sunny Day, Rain Dance…): costano un turno, valgono meno (MOVE_FIELD_SHARE)
  const fromAbility = new Set(team.flatMap(member => field(enables(member).filter(l => toID(l.via) === toID(battleAbility(member))))));
  return { own: [...new Set(own)], all, moveOnly: all.filter(c => !fromAbility.has(c)) };
}

/** Gli strumenti che allungano meteo e terreni (8 turni invece di 5). */
const EXTENDER: Partial<Record<FieldCondition, string>> = {
  sun: 'heatrock', rain: 'damprock', sand: 'smoothrock', snow: 'icyrock',
  electricterrain: 'terrainextender', grassyterrain: 'terrainextender', psychicterrain: 'terrainextender', mistyterrain: 'terrainextender',
};
/** Meteo e terreni che nel team qualcuno allunga con la roccia (o il Terrain Extender): durano anche al secondo turno. */
function extendedField(team: TeamSet[]): FieldCondition[] {
  return (Object.keys(EXTENDER) as FieldCondition[]).filter(c => team.some(member => toID(member.item) === EXTENDER[c]
    && enables(member).some(l => l.condition === c)));
}
const WEATHERS: FieldCondition[] = ['sun', 'rain', 'sand', 'snow'];
const isWeather = (c: FieldCondition) => WEATHERS.includes(c);

/** Solo per i Ruoli (il voto gioca il campo turno per turno): il meteo o il campo del team vale metà del colpo (non è sempre attivo); il resto è il colpo senza. */
const FIELD_SHARE = 0.5;
/**
 * Un quarto se nel team arriva solo da una mossa (Sunny Day, Rain Dance, Electric Terrain…): costa un turno e dura
 * poco. Prima valeva metà come quello da abilità e una mossa meteo alzava l'Offesa di 1–4 punti (2026-11-09, controllo 2 punto 3.1).
 */
const MOVE_FIELD_SHARE = 0.25;

/**
 * Le combinazioni di campo che il team può dare al membro, oltre alle sue: un meteo e un terreno alla volta
 * (due meteo non stanno insieme). Quelli che il membro porta con la sua abilità restano sempre.
 */
export function fieldCombos(own: FieldCondition[], all: FieldCondition[]): FieldCondition[][] {
  const options = (pick: (c: FieldCondition) => boolean) => {
    const mine = own.filter(pick);
    return mine.length ? [mine] : [[], ...all.filter(pick).map(c => [c])];
  };
  const combos = options(isWeather).flatMap(w => options(c => !isWeather(c)).map(t => [...w, ...t]));
  return combos.filter(c => c.length > own.length);
}

/**
 * I campi che il membro può avere addosso quando il team ne porta: il suo meteo, se no uno di quelli dei compagni (due non
 * stanno insieme), e lo stesso per il terreno.
 */
function activeFields(own: FieldCondition[], all: FieldCondition[]): FieldCondition[][] {
  const pick = (test: (c: FieldCondition) => boolean): FieldCondition[][] => {
    const mine = own.filter(test);
    const theirs = all.filter(test);
    return mine.length || !theirs.length ? [mine] : theirs.map(c => [c]);
  };
  return pick(isWeather).flatMap(w => pick(c => !isWeather(c)).map(t => [...w, ...t]));
}

/** Un colpo da mostrare: la mossa, il danno (al massimo 1) e la forbice dei tiri se è un colpo vero. */
interface Shown { move: string | null; expected: number; range: PctRange | null }

/** Per ognuno dei 18 bersagli del pacchetto: danno senza niente, dopo una danza e con Tera/Z (al massimo 1), e la mossa migliore. */
interface PerTarget { plain: number[]; danced: number[] | null; once: number[] | null; moves: (string | null)[];
  /** Le giocate migliori (offensePlan.ts) e il KO in due turni di quella base senza il campo dei compagni. */
  plays: Plays[]; alone: number[];
  /** Il colpo che apre la giocata del voto, con e senza Tera/Z. */
  vote: Shown[]; voteNoOne: Shown[];
  /** Le forbici dei tiri dei colpi veri dietro `plain`, `danced`, `once`, `team` e `combo` (solo da mostrare). */
  ranges: { plain: (PctRange | null)[]; danced: (PctRange | null)[] | null; once: (PctRange | null)[] | null; team: (PctRange | null)[]; combo: (PctRange | null)[] | null };
  /** Il colpo intero col meteo o il campo del team che fa di più (null se non ce n'è) e quali condizioni lo danno. */
  team: (number | null)[]; teamConditions: (FieldCondition[] | null)[]; teamMoves: (string | null)[];
  /** Setup e meteo/campo del team insieme: il colpo intero e la mossa (null senza setup o senza meteo del team). */
  combo: (number | null)[] | null; comboMoves: (string | null)[] | null }

/**
 * Misure grezze del set. Pacchetto (`power`): danno contro i 18 Pokémon medi dei tipi, bersaglio per bersaglio.
 * Ruoli (`roles`): danno medio contro i bersagli della Coverage e valore del colpo migliore contro ogni muro del formato.
 */
interface Raw {
  species: string; expected: number; setupMove: string | null; bestMove: string | null;
  /** Con Tera o mossa Z (null se il set non ne ha): danno medio e valore dei colpi contro ogni muro. */
  oneUse: { kind: 'tera' | 'z'; name: string; expected: number; steps: number[] } | null;
  /** Per ogni muro: valore del colpo migliore, senza e con il setup. */
  steps: number[]; setupSteps: number[] | null;
  /** Solo nel pacchetto: i 18 bersagli uno per uno. */
  perTarget: PerTarget | null;
}

/**
 * Su cosa si misura il set. `power`: il pacchetto del voto, contro i 18 Pokémon medi dei tipi (con e senza meta), senza muri.
 * `roles`: la vecchia misura che usano solo i Ruoli: danno contro i bersagli della Coverage e colpi contro i muri del formato.
 */
type Measure = 'power' | 'roles';

function measureSet(set: TeamSet, team: TeamSet[], data: EngineData, measure: Measure): Raw | null {
  const species = battleSpecies(set);
  if (!species) return null;
  const attackMoves = attacksOf(set);
  const attacks = attackMoves.length > 0;
  // Il set con una mossa sola
  const single = new Map(attackMoves.map((m): [string, TeamSet] => [m, { ...set, moves: [m] }]));
  const withMove = (m: string): TeamSet => single.get(m)!;
  const conditions = conditionsOf(set, team);
  const { own, all } = conditions;
  const combos = fieldCombos(own, all);
  const moveOnly = new Set(conditions.moveOnly);
  // Poteri da una volta a partita (Tera, mossa Z): il valore base è senza, a parte la variante con
  const teraOk = teraAllowedIn(data.formatId) && !!set.teraType;
  const zItem = dex.items.get(set.item);
  const zOk = hasZMove(set);
  const oneUseVariants = [...(teraOk ? [{ tera: true, z: false }] : []), ...(zOk ? [{ tera: false, z: true }] : [])];
  let known = false;
  // Contro un bersaglio, il colpo migliore di `attacker`. Con `field` il campo è quello (la giocata dei turni). Senza, il
  // colpo è senza il campo dei compagni, che sta a parte (`team`); nei Ruoli vale metà, un quarto se arriva solo da una mossa.
  // `oneUse` prova Tera/Z e tiene il meglio
  type Against = { boosts?: HitOptions['boosts']; oneUse?: boolean | 'tera' | 'z'; attacker?: TeamSet; field?: FieldCondition[] };
  const against = (target: Target, { boosts, oneUse = false, attacker = set, field }: Against = {}) => {
    let best: { expected: number; step: number; range: PctRange | null; acc: number } | null = null;
    let move: string | null = null;
    let team: { expected: number; conditions: FieldCondition[]; move: string | null; range: PctRange | null } | null = null;
    const firstHit = firstHitShare(target);
    const variants = oneUse === true ? oneUseVariants : oneUse ? oneUseVariants.filter(v => v[oneUse]) : [{ tera: false, z: false }];
    for (const variant of variants) {
      const base = { ...variant, boosts, firstHitShare: firstHit, ...hitRules(data), ...(measure === 'power' ? { turnByTurn: true } : {}) };
      const off = bestHit(attacker, target, { ...base, conditions: field ?? own });
      // Un KO è un KO: oltre il 100% dei PS il danno non conta di più
      const mix = (hit: Hit | null, share: number) => ({
        expected: (1 - share) * Math.min(1, off?.expected ?? 0) + share * Math.min(1, hit?.expected ?? 0),
        step: (1 - share) * stepValue(off) + share * stepValue(hit),
        acc: (1 - share) * (off?.accuracy ?? 1) + share * (hit?.accuracy ?? 1),
      });
      // La forbice dei tiri (solo da mostrare) c'è se il numero è un colpo vero, non la media col meteo di un compagno
      let pick = { ...mix(off, 0), range: hitRange(off) };
      let on: Hit | null = null;
      // Ogni combinazione possibile (un meteo e un terreno alla volta), quella che conviene di più
      for (const conditions of field ? [] : combos) {
        const hit = bestHit(attacker, target, { ...base, conditions });
        if ((hit?.expected ?? 0) > (on?.expected ?? 0)) on = hit;
        if ((hit?.expected ?? 0) > Math.max(off?.expected ?? 0, team?.expected ?? 0)) team = { expected: hit!.expected, conditions: conditions.filter(c => !own.includes(c)), move: hit!.move ?? null, range: hitRange(hit) };
        // Il voto gioca il campo turno per turno: la media serve solo ai Ruoli
        if (measure === 'power') continue;
        const value = mix(hit, conditions.some(c => moveOnly.has(c)) ? MOVE_FIELD_SHARE : FIELD_SHARE);
        if (value.expected > pick.expected) pick = { ...value, range: null };
      }
      if (off || on) known = true;
      move ??= off?.move ?? on?.move ?? null;
      if (!best || pick.expected > best.expected) best = pick;
    }
    return { expected: 0, step: 0, range: null, acc: 1, ...best, move, team };
  };

  const targets = measure === 'power' ? coverageTargets(data, 'types') : coverageTargets(data);
  const setup = attacks ? setupBoosts(set) : null;
  const withOneUse = attacks && oneUseVariants.length > 0;
  // Bersaglio per bersaglio: senza niente, dopo una danza, con Tera/Z (mai sotto il danno senza)
  // Strumento Scelta (2026-11-28, utente): il membro resta sulla mossa che sceglie. La principale (la migliore in media
  // sui bersagli) vale piena; per usarne un'altra deve uscire e rientrare, un turno in più: il danno x vale x / (1 + x).
  const perMove = isLocked(set) && attackMoves.length > 1 ? attackMoves.map(m => targets.map(target => against(target.set, { attacker: withMove(m) }))) : null;
  const lockedHits = (perMove: ReturnType<typeof against>[][], main: number) => targets.map((_, i) => perMove.reduce((best, hits, k) => {
    if (k === main) return best;
    const x = afterSwitch(hits[i].expected);
    // Il numero non è più un colpo vero: niente forbice dei tiri, e il passo dei Ruoli scende con lui
    return x > best.expected ? { ...hits[i], expected: x, step: hits[i].expected > 0 ? hits[i].step * x / hits[i].expected : 0, range: null, team: null } : best;
  }, perMove[main][i]));
  const average = perMove?.map(hits => targets.reduce((acc, target, i) => acc + target.weight * Math.min(1, hits[i].expected), 0));
  // Il danno mostrato resta la media con la precisione, come prima (2026-12-18): turno per turno il colpo arriva
  // senza, e la precisione la gioca la giocata dei turni
  const shown = <H extends { expected: number; acc: number }>(h: H): H => (measure === 'power' && h.acc < 1 ? { ...h, expected: h.expected * h.acc } : h);
  let plainHits = (perMove && average ? lockedHits(perMove, average.indexOf(Math.max(...average))) : targets.map(target => against(target.set))).map(shown);
  const dancedHits = setup ? targets.map(target => shown(against(target.set, { boosts: setup.boosts }))) : null;
  const danced = dancedHits ? dancedHits.map(h => h.expected) : null;
  const onceHits = withOneUse ? targets.map(target => shown(against(target.set, { oneUse: true }))) : null;
  const weighted = (xs: number[]) => targets.reduce((acc, target, i) => acc + target.weight * xs[i], 0);
  // Meteo e terreno dei compagni (regola dell'utente): attivi al primo turno, anche dopo se chi li porta ha la roccia
  // (Heat Rock…, Terrain Extender), perché prima deve uscire. In doppio sono in campo insieme: attivi in tutti i turni anche
  // senza roccia. Quelli del membro valgono sempre. Il campo è attivo: vale anche quando fa male (Fuoco nella pioggia)
  const teamField = all.some(c => !own.includes(c));
  const extended = extendedField(team);
  const lasting = (c: FieldCondition) => own.includes(c) || !!hitRules(data).doubles || extended.includes(c);
  const ownField = Array<FieldCondition[]>(PLAN_TURNS).fill(own);
  const input: Parameters<typeof planPlays>[0] = {
    set, targets, own, teamField, locked: isLocked(set), setup: setup?.boosts ?? null,
    fields: teamField ? activeFields(own, all).map(f => [f, ...Array<FieldCondition[]>(PLAN_TURNS - 1).fill(f.filter(lasting))]) : [ownField],
    plain: plainHits.map(h => h.expected), danced,
    z: zOk && attacks ? (i, field) => against(targets[i].set, { oneUse: 'z', field }).expected : null,
    tera: teraOk && attacks ? targets.map(target => against(target.set, { oneUse: 'tera' }).expected) : null,
    hit: (m, i, { boosts, tera, noItem, field }) => {
      const target = noItem ? { ...targets[i].set, item: '' } : targets[i].set;
      const { expected, acc } = against(target, { boosts, oneUse: tera ? 'tera' : false, attacker: withMove(m), field });
      return { d: expected, acc: Math.min(1, acc) };
    },
  };
  const plays = measure === 'power' ? planPlays(input) : [];
  // Senza il campo dei compagni: il colpo semplice delle schede
  const alone = !teamField ? plays : measure === 'power' ? planPlays({ ...input, teamField: false, fields: [ownField], setup: null, danced: null, z: null, tera: null }) : [];
  // Strumento Scelta: la mossa principale è quella del voto, anche nei colpi che il voto non conta
  const main = alone.find(p => p.base.ko && p.base.move && !p.base.switched)?.base.move;
  if (perMove && main) plainHits = lockedHits(perMove, attackMoves.indexOf(main)).map(shown);
  const plain = plainHits.map(h => h.expected);
  const once = onceHits ? onceHits.map((h, i) => Math.max(plain[i], h.expected)) : null;
  // Il colpo che apre una giocata, col danno medio (precisione compresa); senza KO in due turni il colpo che fa più danno
  const opening = ({ mode, move, field, switched }: Play, i: number): Shown => {
    const hit = against(targets[i].set, {
      field, attacker: move ? withMove(move) : set, boosts: mode === 'dance' ? setup?.boosts : undefined, oneUse: mode === 'z' || mode === 'tera' ? mode : false,
    });
    return shown(switched ? { ...hit, expected: afterSwitch(hit.expected), range: null } : hit);
  };
  // Il colpo semplice è quello della giocata base; se non manda KO in due turni resta il colpo che fa più danno
  const plainShown: Shown[] = plainHits.map((hit, i) => (alone[i]?.base.ko && alone[i].base.move ? opening(alone[i].base, i) : hit));
  // Il colpo da mostrare per la giocata del voto, con e senza Tera/Z (la mossa Z vale solo su alcuni tipi)
  const shownFor = (withOne: boolean): Shown[] => plays.map((x, i) => {
    const p = better(withOne ? better(x.base, x.one) : x.base, x.dance)!;
    return !p.ko || (p.mode === 'none' && !teamField) ? plainShown[i] : opening(p, i);
  });
  const vote = shownFor(true);
  const voteNoOne = withOneUse ? shownFor(false) : vote;
  // Quale mossa è più spesso la migliore (per le schede)
  const byMove = new Map<string, number>();
  plainHits.forEach((hit, i) => { if (hit.move) byMove.set(hit.move, (byMove.get(hit.move) ?? 0) + targets[i].weight); });
  const bestMove = [...byMove].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const defenders = measure === 'roles' ? defenderPanel(data) : [];
  const plainWalls = defenders.map(defender => against(defender));
  // Ha mosse d'attacco ma la libreria non sa calcolarne nessuna: Pokémon sconosciuto, non conta
  if (attacks && !known) return null;
  const boosted = setup ? defenders.map(defender => against(defender, { boosts: setup.boosts })) : null;
  const oneUse = withOneUse ? {
    kind: teraOk ? 'tera' as const : 'z' as const,
    name: teraOk ? set.teraType! : zItem.name,
    expected: weighted(once!),
    steps: defenders.map((defender, d) => Math.max(plainWalls[d].step, against(defender, { oneUse: true }).step)),
  } : null;
  return {
    species: species.name, expected: weighted(plain), setupMove: setup?.move ?? null, bestMove, oneUse,
    steps: plainWalls.map(r => r.step),
    setupSteps: boosted?.map(r => r.step) ?? null,
    perTarget: measure === 'power' ? {
      plain: plainShown.map(h => h.expected), danced, once, moves: plainShown.map(h => h.move), plays, alone: alone.map(p => p.base.ko), vote, voteNoOne,
      ranges: {
        plain: plainShown.map(h => h.range),
        danced: dancedHits ? dancedHits.map(h => h.range) : null,
        // Con Tera/Z solo se fa di più del colpo semplice (come `once`), altrimenti il colpo semplice
        once: onceHits ? onceHits.map((h, i) => (h.expected > plain[i] ? h.range : plainHits[i].range)) : null,
        team: plainHits.map(h => h.team?.range ?? null),
        combo: dancedHits ? dancedHits.map(h => h.team?.range ?? null) : null,
      },
      team: plainHits.map(h => (h.team ? Math.min(1, h.team.expected) : null)), teamConditions: plainHits.map(h => h.team?.conditions ?? null), teamMoves: plainHits.map(h => h.team?.move ?? null),
      combo: dancedHits ? dancedHits.map(h => (h.team ? Math.min(1, h.team.expected) : null)) : null,
      comboMoves: dancedHits ? dancedHits.map(h => h.team?.move ?? null) : null,
    } : null,
  };
}

/** Per misura, contenuto del set, formato, meta e condizioni del team: le proposte rifanno set uguali con oggetti nuovi. */
const raws = new Map<string, Raw | null>();
/** Le condizioni del team, segnando con * quelle che arrivano solo da una mossa (valgono un quarto, non metà). */
const conditionKey = ({ all, moveOnly }: ReturnType<typeof conditionsOf>) => all.map(c => (moveOnly.includes(c) ? `${c}*` : c)).join(',');
const RAW_LIMIT = 5000;

function rawOf(set: TeamSet, team: TeamSet[], data: EngineData, measure: Measure = 'power'): Raw | null {
  const key = `${measure}|${setKey(set)}|${data.formatId ?? 'ou'}|${usesMeta(data)}|${conditionKey(conditionsOf(set, team))}|${extendedField(team).join(',')}`;
  if (raws.has(key) && !recordingHits()) return raws.get(key)!;
  if (raws.size >= RAW_LIMIT) raws.clear();
  const value = measureSet(set, team, data, measure);
  raws.set(key, value);
  return value;
}

/** Dove vale la Tera o la mossa Z del membro, bersaglio per bersaglio. */
type OnceAt = (i: number) => boolean;
const NEVER: OnceAt = () => false, ALWAYS: OnceAt = () => true;
/** Il valore di ogni bersaglio: la giocata migliore (offensePlan.ts), con la danza se vale di più e con Tera/Z dove contano. */
const bestOf = (p: PerTarget, of: 'credit' | 'ko', onceAt: OnceAt) =>
  p.plays.map((x, i) => Math.max(x.base[of], x.dance?.[of] ?? 0, onceAt(i) ? x.one?.[of] ?? 0 : 0));
/** Il danno in % da mostrare: arrotondato in basso, al massimo 100. */
const pctOf = (x: number) => Math.floor(100 * Math.min(1, x));

interface OffenseReference {
  /** Solo per i Ruoli: danno medio contro i bersagli della Coverage e valore medio dei colpi sui muri che valgono 100. */
  rolesPower: number;
  step: number;
}

const references = new Map<string, OffenseReference>();

/**
 * Il 100 della misura dei Ruoli: il 3° miglior attaccante fra i più usati del formato (set più comune), per danno medio
 * e per Wallbreaking. Senza statistiche: i valori fissi di riserva. Il voto dell'Offesa non usa riferimenti.
 */
function offenseReference(data: EngineData): OffenseReference {
  // Anche senza meta il riferimento usa le statistiche, se ci sono: mentre si caricano non devono restare quelle di riserva
  const key = `${data.formatId ?? 'ou'}|${usesMeta(data)}|${!!data.stats}`;
  let reference = references.get(key);
  if (reference) return reference;
  const rules = rulesOf(data);
  const sets = topThreats(data.stats, REFERENCE_SCAN, [])
    .map(name => mostCommonSet(data.stats, name))
    .filter((set): set is TeamSet => !!set
      && attacksOf(set).length >= 2 && !isDefensiveSet(set, rules));
  const forRoles = sets.map(set => rawOf(set, [set], data, 'roles'))
    .filter((raw): raw is Raw => raw !== null)
    .map(raw => ({ expected: raw.expected, step: mean(raw.steps) }));
  const nth = (values: number[]) => values.sort((a, b) => b - a)[Math.min(REFERENCE_RANK, values.length) - 1];
  const rolesPower = forRoles.length ? nth(forRoles.map(r => r.expected)) : 0;
  const step = forRoles.length ? nth(forRoles.map(r => r.step)) : 0;
  reference = {
    rolesPower: rolesPower > 0 ? rolesPower : ROLES_POWER_FULL,
    step: step > 0 ? step : STEP_FULL,
  };
  references.set(key, reference);
  return reference;
}

/**
 * Offesa di un membro: per ognuno dei 18 Pokémon medi la giocata migliore nei primi tre turni (setup, Tera/Z, meteo dei
 * compagni, precisione e mosse speciali turno per turno), poi il credito (planCredit) e la media.
 * Null se la libreria non conosce il Pokémon.
 */
export function memberOffense(set: TeamSet, team: TeamSet[], data: EngineData): MemberOffense | null {
  const raw = rawOf(set, team, data, 'power');
  return raw?.perTarget ? memberOf(raw, raw.perTarget, zPlaces([raw])[0], set, team, data) : null;
}

/**
 * Dove vale Tera/Z di ogni membro: la Tera su tutti i tipi, la mossa Z sui Z_TYPES tipi dove il livello del team sale di più
 * (una Z a partita: i tipi sono in tutto, e su ognuno la usa il membro che lo alza di più).
 */
function zPlaces(raws: Raw[]): OnceAt[] {
  const isZ = raws.map(raw => raw.oneUse?.kind === 'z');
  if (!isZ.includes(true)) return raws.map(() => ALWAYS);
  const plain = raws.map((raw, k) => bestOf(raw.perTarget!, 'credit', isZ[k] ? NEVER : ALWAYS));
  const withZ = raws.map((raw, k) => (isZ[k] ? bestOf(raw.perTarget!, 'credit', ALWAYS) : null));
  const gains = plain[0].map((_, i) => {
    const column = plain.map(c => c[i]);
    const before = depthOf(column);
    let best = { i, k: -1, gain: 0 };
    withZ.forEach((credits, k) => {
      if (!credits || credits[i] <= column[k] + EPS) return;
      const gain = depthOf(column.map((x, q) => (q === k ? credits[i] : x))) - before;
      if (gain > best.gain + EPS) best = { i, k, gain };
    });
    return best;
  }).filter(g => g.k >= 0).sort((a, b) => b.gain - a.gain).slice(0, Z_TYPES);
  return raws.map((_, k) => (isZ[k] ? i => gains.some(g => g.k === k && g.i === i) : ALWAYS));
}

function memberOf(raw: Raw, p: PerTarget, onceAt: OnceAt, set: TeamSet, team: TeamSet[], data: EngineData): MemberOffense {
  const credits = bestOf(p, 'credit', onceAt);
  const kos = bestOf(p, 'ko', onceAt);
  const vote = p.plays.map((_, i) => (onceAt(i) ? p.vote[i] : p.voteNoOne[i]));
  const value = Math.round(100 * mean(credits));
  const labels = coverageTargets(data, 'types').map(t => t.label);
  const sources = teamFieldSources(set, team);
  return {
    species: raw.species, bestMove: raw.bestMove, setupMove: raw.setupMove,
    oneUse: raw.oneUse && { kind: raw.oneUse.kind, name: raw.oneUse.name },
    value,
    hits: labels.map((label, i) => ({
      label, move: vote[i].move, pct: pctOf(vote[i].expected), credit: credits[i], zCounts: raw.oneUse?.kind === 'z' && onceAt(i),
      ko: {
        vote: koOf(kos[i]), base: koOf(p.plays[i].base.ko), plain: koOf(p.alone[i]), once: koOf(p.plays[i].one?.ko ?? 0),
        setup: p.danced && koAfter(p.danced[i]), combo: p.combo?.[i] == null ? null : koAfter(p.combo[i]!),
      },
      plainMove: p.moves[i], baseMove: p.plays[i].base.move ?? p.moves[i],
      plainPct: pctOf(p.plain[i]),
      setupPct: p.danced ? pctOf(p.danced[i]) : null,
      oncePct: p.once ? pctOf(p.once[i]) : null,
      teamPct: p.team[i] === null ? null : pctOf(p.team[i]!),
      teamVia: p.teamConditions[i] ? sources.filter(s => p.teamConditions[i]!.includes(s.condition)) : null,
      teamMove: p.teamMoves[i],
      comboPct: p.combo?.[i] == null ? null : pctOf(p.combo[i]!),
      comboMove: p.comboMoves?.[i] ?? null,
      range: vote[i].range,
      plainRange: p.ranges.plain[i],
      setupRange: p.ranges.danced?.[i] ?? null,
      onceRange: p.ranges.once?.[i] ?? null,
      teamRange: p.team[i] === null ? null : p.ranges.team[i],
      comboRange: p.combo?.[i] == null ? null : p.ranges.combo?.[i] ?? null,
    })),
  };
}

/** La vecchia Offesa del membro, solo per i Ruoli (wallbreaker e sweeper): non entra nel voto e non si mostra. */
interface RolesMemberOffense {
  wallbreaking: number;
  wallbreakingGain: number;
  value: number;
  bestMove: string | null;
  setupMove: string | null;
}

/**
 * La misura dei Ruoli, com'era prima della revisione: Potenza contro i bersagli della Coverage e Wallbreaking contro
 * i muri del formato (pesi 50 e 35), setup a tre quarti del guadagno di Wallbreaking, Tera/Z a un quarto.
 */
export function rolesMemberOffense(set: TeamSet, team: TeamSet[], data: EngineData): RolesMemberOffense | null {
  const raw = rawOf(set, team, data, 'roles');
  if (!raw) return null;
  const ref = offenseReference(data);
  const power = toScore(raw.expected, ref.rolesPower);
  const wallbreaking = toScore(mean(raw.steps), ref.step);
  const withSetup = raw.setupSteps ? toScore(mean(raw.steps.map((x, d) => Math.max(x, raw.setupSteps![d]))), ref.step) : wallbreaking;
  const wallbreakingGain = Math.round(ROLES_SETUP_SHARE * (withSetup - wallbreaking));
  const one = raw.oneUse;
  const powerInGrade = one ? power + ONE_USE_SHARE * (toScore(one.expected, ref.rolesPower) - power) : power;
  const wallOneUse = one ? ONE_USE_SHARE * (toScore(mean(one.steps), ref.step) - wallbreaking) : 0;
  const w = ROLES_WEIGHTS;
  const value = Math.round((w.power * powerInGrade + w.wallbreaking * (wallbreaking + wallbreakingGain + wallOneUse)) / (w.power + w.wallbreaking));
  return { wallbreaking, wallbreakingGain, value, bestMove: raw.bestMove, setupMove: raw.setupMove };
}

/** Media coi pesi per posizione (oggi uguali): valori dal più alto al più basso, pesi rinormalizzati se sono meno di sei. */
export function rankWeighted(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => b - a);
  const weights = sorted.map((_, i) => RANK_WEIGHTS[Math.min(i, RANK_WEIGHTS.length - 1)]);
  const total = weights.reduce((a, b) => a + b, 0);
  return Math.round(sorted.reduce((acc, v, i) => acc + v * weights[i], 0) / total);
}

/** Per ogni bersaglio, i crediti dei membri dal più alto, coi pesi 70/20/10. */
const depthOf = (credits: number[]) => [...credits].sort((a, b) => b - a).reduce((acc, c, i) => acc + (OFFENSE_DEPTH[i] ?? 0) * c, 0);
/** Il pacchetto: per ogni bersaglio la profondità dei crediti dei membri, poi la media ×100 (0 senza membri). */
const packOf = (lists: number[][], targets: number) =>
  lists.length ? Math.round(100 * mean(Array.from({ length: targets }, (_, i) => depthOf(lists.map(c => c[i]))))) : 0;

/**
 * Offesa del team: il pacchetto dei tipi (per ognuno dei 18 Pokémon medi i crediti dei membri con la profondità 70/20/10,
 * poi la media). Il meta è l'area Meta a sé. Un membro che non attacca non porta crediti ma non abbassa il team.
 */
export function teamOffense(team: TeamSet[], data: EngineData): TeamOffense {
  const labels = coverageTargets(data, 'types').map(t => t.label);
  const known = team.map(set => ({ set, raw: rawOf(set, team, data, 'power') })).filter((x): x is { set: TeamSet; raw: Raw } => !!x.raw?.perTarget);
  const places = zPlaces(known.map(x => x.raw));
  const members = known.map(({ set, raw }, k) => memberOf(raw, raw.perTarget!, places[k], set, team, data));
  const value = packOf(members.map(m => m.hits.map(h => h.credit)), labels.length);
  const rows = labels.map((label, i) => {
    const best = members
      .map(m => ({ species: m.species, move: m.hits[i].move, pct: m.hits[i].pct, credit: m.hits[i].credit, ko: m.hits[i].ko.vote, range: m.hits[i].range }))
      .filter(b => b.credit > 0)
      .sort((a, b) => b.credit - a.credit)
      .slice(0, OFFENSE_DEPTH.length);
    return { label, level: Math.round(100 * depthOf(members.map(m => m.hits[i].credit))), best };
  });
  return {
    value,
    types: { value, rows, holes: labels.filter((_, i) => !members.some(m => m.hits[i].ko.vote)) },
    members,
    shares: memberShares(members, labels.length, value),
  };
}

/**
 * Quanto porta ogni membro: per ogni bersaglio la sua parte della profondità 70/20/10, poi la media.
 * I punti sommati fanno l'Offesa del team.
 */
function memberShares(members: MemberOffense[], targets: number, value: number): MemberShare[] {
  const typePart = members.map(() => 0);
  for (let i = 0; i < targets; i++) depthShares(members.map(m => m.hits[i].credit), OFFENSE_DEPTH).forEach((x, k) => { typePart[k] += (100 * x) / targets; });
  const points = roundToTotal(typePart, value);
  return members.map((m, k) => ({ species: m.species, points: points[k] }));
}
