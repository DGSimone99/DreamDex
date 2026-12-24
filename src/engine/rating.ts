import { usesMeta, type TeamAnalysis } from './analysis';
import type { EngineData } from './data';
import { battleAbility, battleName, battleSpecies, dex, getMove, isMega, toID } from './dex';
import { memberPower } from './power';
import { teamOffense, type TeamOffense } from './offense';
import { standingOn, teamDefense, type TeamDefense } from './defense';
import { teamBreakthrough, noAnswer, type TeamBreakthrough } from './breakthrough';
import { BALANCE_SPAN, resistPoints, typeSafety } from './typeSafety';

export { BALANCE_SPAN, resistPoints, typeSafety };
import { type Archetype } from './archetype';
import { isPassive } from './roles';
import { isOneType, metaIsSeparate, rulesOf, type FormatRules } from './formatRules';
import { teamNeeds, type TeamNeeds } from './needs';
import { FAMILIES, hasDoublesRole, type SubRoleValues } from './subRoles';
import { PIVOT_CHAIN_POINTS, PIVOT_POINTS, PIVOT_SLOW_BELOW, pivotLinks, usedPivotChain, type PivotChain, type PivotParts } from './pivotBonus';
import { ESSENTIAL_POINTS, IMPORTANT_POINTS, teamRolesArea, type TeamRoles } from './rolesArea';
import { teamSpeedArea, type MemberSpeed, type TeamSpeed } from './speedArea';
import type { TeamSet } from './sets';
import { lockedStatusMoves, lockName, withUsableMoves } from './lockedMoves';
import { t, type Lang } from '../i18n';
import { gameName, typeName } from '../i18n/game';
import { slowAttackers } from './trickRoom';
import { conditionConflicts, conditionLabel, enables, gainsFromCondition, needsCondition, teamEnabler, viaName, unmetBeneficiaries, wastedEnablers, sabotagedMembers, weakenedMoves, type Condition } from './synergy';
import { CONTROL_CORE_POINTS, doublesCores, SYNERGY_CORE_POINTS, SYNERGY_MIN_ATTACK, SYNERGY_MIN_DEFENSE, type ControlCore, type SynergyCore } from './doublesCores';
import { DEF_PAIR_MIN_HELD, DEF_TRIO_MIN_HELD, defensiveCore, heldByOf, OFF_CORE_COVER, offensiveCore, type DefensiveCore, type OffensiveCore } from './cores';
import { weaknessTable, type TypeName } from './types';

export { PIVOT_CHAIN_POINTS };
import { blockedReason, missingFormeItem, voteTeam } from './legalTeam';

/** Le aree che fanno il voto di base: le tre di sempre più il Meta, dove è un'area a sé. */
export type AreaKey = 'defense' | 'strength' | 'speed' | 'meta';
type BaseArea = Exclude<AreaKey, 'meta'>;
const VOTE_AREAS: AreaKey[] = ['defense', 'strength', 'speed', 'meta'];
/**
 * Il peso del Meta (Meta unico, 2026-11-27) viene da dove stava prima: la quota del meta dentro la Difesa (40%) e dentro
 * l'Offesa (50%). Con i pesi 25/50/25 di un Hyper Offense: Difesa 15, Offesa 25, Velocità 25, Meta 35. È il punto di
 * partenza neutro (lo stesso peso che il confronto col meta aveva già); i pesi veri si decidono alla fine.
 */
const META_FROM = { defense: 0.4, strength: 0.5 };
/** I pesi delle aree con il Meta a sé, dai pesi del tipo di team. */
export function withMetaWeight(table: Record<BaseArea, number>): Record<AreaKey, number> {
  return {
    defense: table.defense * (1 - META_FROM.defense), strength: table.strength * (1 - META_FROM.strength), speed: table.speed,
    meta: table.defense * META_FROM.defense + table.strength * META_FROM.strength,
  };
}

/**
 * Peso di ogni area secondo il tipo di team (somma 100): ognuno si giudica su quello con cui vince.
 * Un hyper offense su Offesa e Velocità, uno stall soprattutto sulla Difesa (i Ruoli non hanno peso: contano come malus e bonus);
 * il balance tiene tutto quasi alla pari.
 * Un team incompleto si giudica come balance. Trick Room è una condizione della Velocità (speedArea.ts).
 */
export const ARCHETYPE_WEIGHTS: Record<Archetype, Record<BaseArea, number>> = {
  // Tutti i formati tranne National Dex OU (NATDEX_OU_WEIGHTS).
  // L'Offesa ha preso il peso della vecchia Coverage offensiva, la Difesa quello di Coverage difensiva e Robustezza.
  // 2026-10-31: Difesa dimezzata in HO, BO e balance. Sul banco la Difesa dà lo stesso numero ai team da torneo e a
  // quelli medi (75 contro 76: distingue solo i brutti), mentre Offesa, Ruoli e Velocità li separano; col peso spostato
  // il distacco torneo − medio sale da 7,1 a 8,0 e le partite vere da 52,7% a 53,0%. Semi-stall e stall come prima.
  // 2026-11-02: i Ruoli diventano una lista (malus e bonus) e il loro peso si divide in proporzione fra le altre tre.
  // 2026-11-03 (test dei pesi): balance più difensivo (era 28/54/18: il tipo giudicato peggio, 16% di A fra i team da
  // torneo, perché giudicato per metà sull'Offesa dove fa 72); stall con meno Difesa e un po' di Velocità (era 76/24/0:
  // bastava essere uno stall per prendere A, anche sul ladder). HO, BO e semi-stall provati e lasciati.
  hyperOffense: { defense: 12, strength: 62, speed: 26 },
  bulkyOffense: { defense: 20, strength: 58, speed: 22 },
  balance: { defense: 40, strength: 45, speed: 15 },
  semiStall: { defense: 57, strength: 33, speed: 10 },
  stall: { defense: 65, strength: 25, speed: 10 },
  doubles: { defense: 1 / 3, strength: 1 / 3, speed: 1 / 3 },
};

export type AreaWeightTable = Record<Archetype, Record<BaseArea, number>>;

/**
 * National Dex OU (typeRule 'recoverySpeed', 2026-11-05), col tipo riconosciuto dal recupero e dalla velocità:
 * una scala regolare, perché due tipi vicini hanno pesi vicini e uno sbaglio di un passo costa poco (prima la Difesa
 * saltava da 20 a 40 fra BO e Balance). Sul banco fra torneo e ladder cambia solo la Difesa (68 contro 61, anche negli HO),
 * ma nelle partite vere vince più spesso chi ha più Offesa: una via di mezzo. Separazione torneo/ladder da 1,00 a 1,16,
 * dentro lo stesso tipo da 1,11 a 1,23, partite vere 54,4% → 54,5%; A o S fra i team da torneo HO 60%, BO 59%, Balance 68%.
 * 2026-11-13: HO 25/50/25, BO 30/50/20, Balance 40/40/20 (era 20/50/30, 30/45/25, 45/40/15), insieme alle nuove quote di
 * Offesa e Difesa, alla profondità 70/20/10 e senza il punto fisso per membro: su 710 team il livello resta quello di
 * prima (torneo 81,5 → 81,4, ladder 74,4 → 74,5), partite vere 52,7% → 53,2%.
 */
export const NATDEX_OU_WEIGHTS: AreaWeightTable = {
  hyperOffense: { defense: 25, strength: 50, speed: 25 },
  bulkyOffense: { defense: 30, strength: 50, speed: 20 },
  balance: { defense: 40, strength: 40, speed: 20 },
  // 2026-11-07: semi-stall come lo stall (era 55/35/10). Col 35 all'Offesa 5 team da torneo su 13 prendevano C; a 65/25
  // ne resta 1, il resto del banco non si muove e il salto fra stall e semi-stall si accorcia (stessi pesi, restano i
  // Ruoli diversi). Il 55% di vittorie nelle partite visto allora veniva da un solo team ripetuto (letto Semi-stall quando
  // vince, Stall quando perde): contando ogni team una volta il semi-stall vince circa il 50% (controllo 2026-11-08).
  semiStall: { defense: 65, strength: 25, speed: 10 },
  stall: { defense: 65, strength: 25, speed: 10 },
  doubles: { defense: 1 / 3, strength: 1 / 3, speed: 1 / 3 },
};

/**
 * Doppio (2026-11-21): un tipo solo, le tre aree a un terzo ciascuna (scelta dell'autore: in doppio i team puntano tutti
 * sull'equilibrio; sulle partite i tipi del singolo non separavano niente). Un set fisso: nessun riconoscimento di tipi,
 * nessuna miscela.
 */
const DOUBLES_THIRDS: Record<BaseArea, number> = ARCHETYPE_WEIGHTS.doubles;
let DOUBLES_WEIGHTS: AreaWeightTable = NATDEX_OU_WEIGHTS;
/**
 * National Dex OU col Meta a sé (Meta unico, 2026-11-28): il Meta pesa uguale per ogni tipo di team ("è il meta: se non reggi
 * quello non è un buon team"), il resto in multipli di 5. Da Hyper Offense a Stall la Difesa sale, l'Offesa scende.
 * 2026-12-22 (utente): Meta da 35 a 40 e Velocità più leggera (era 25 / 20 / 20 / 15), dopo le regole nuove di Offesa,
 * Difesa e Velocità. Velocità 15 e non 10 da Bulky Offense in giù: sui 205 team da torneo distingue un po' meglio i veri dai
 * peggiorati, e un team che cambia tipo si sposta di meno (in media meno di un punto per i soli pesi).
 */
export const NATDEX_OU_META_WEIGHTS: Record<Exclude<Archetype, 'doubles'>, Record<AreaKey, number>> = {
  hyperOffense: { defense: 10, strength: 30, speed: 20, meta: 40 },
  bulkyOffense: { defense: 20, strength: 25, speed: 15, meta: 40 },
  balance: { defense: 25, strength: 20, speed: 15, meta: 40 },
  semiStall: { defense: 35, strength: 10, speed: 15, meta: 40 },
  stall: { defense: 35, strength: 10, speed: 15, meta: 40 },
};

/**
 * Doppio col Meta a sé (2026-12-05, utente): il Meta pesa 35, il resto in parti uguali fra le tre aree
 * (il doppio ha un tipo di team solo).
 */
export const DOUBLES_META_WEIGHTS: Record<AreaKey, number> = { defense: 65 / 3, strength: 65 / 3, speed: 65 / 3, meta: 35 };

/** Per test e bench (confronto dei pesi del doppio): `null` rimette i terzi. Non va cambiato a runtime nell'interfaccia. */
export function setDoublesWeights(w: Record<BaseArea, number> | null): void {
  DOUBLES_WEIGHTS = { ...NATDEX_OU_WEIGHTS, doubles: w ?? DOUBLES_THIRDS };
}

/** I pesi delle aree del formato: quelli di National Dex OU con la sua regola dei tipi, il set fisso del doppio, altrimenti quelli di sempre. */
export const areaWeightTable = (rules: FormatRules): AreaWeightTable =>
  isOneType(rules) ? DOUBLES_WEIGHTS : rules.typeRule === 'recoverySpeed' ? NATDEX_OU_WEIGHTS : ARCHETYPE_WEIGHTS;

/**
 * Soglie tarate sul banco col meta (2026-10-31, scripts/bench): team da torneo mediana 80 (S il 5%, A il 57%),
 * team veri del ladder medio (rating 1100–1400) mediana 75 (B il 57%), team brutti tutti sotto 55.
 * S = tra i migliori team da torneo, A = livello torneo, B = il team tipico di un giocatore medio, C = buchi evidenti, D = debole.
 */
export const GRADES: { min: number; grade: 'S' | 'A' | 'B' | 'C' | 'D' }[] = [
  { min: 90, grade: 'S' },
  { min: 80, grade: 'A' },
  { min: 70, grade: 'B' },
  { min: 60, grade: 'C' },
  { min: 0, grade: 'D' },
];

export interface RatingArea {
  key: AreaKey;
  label: string;
  /** 0–100; un'area senza dati per calcolarla non c'è. */
  value: number;
}

/** Chiave della voce del catalogo bonus/malus a cui appartiene una voce del voto. */
export type CatalogKey = 'sharedWeak' | 'hazardDuplicate' | 'weatherClash' | 'unmetCondition' | 'unusedEnabler'
  | 'weakMember' | 'lockedStatus' | 'essentialRole' | 'importantRole' | 'trickRoomFast' | 'defenseHole' | 'unanswered' | 'extraZ'
  | 'coreDefense' | 'coreOffense' | 'coreSynergy' | 'coreControl' | 'pivotLink' | 'pivotChain' | 'fastMember' | 'conditionUsed' | 'weatherSabotage';

export interface Redundancy {
  text: string;
  points: number;
  /** Assente nelle voci solo-coach: non fanno parte del voto. */
  catalog?: CatalogKey;
  /** Identità della voce senza nomi né conteggi (chiave del problema nel coaching), dove il testo non basta. */
  key?: string;
  /**
   * I pezzi che cambiano nel testo (tipo, membro, mosse… già nella lingua scelta): servono alla scheda Bonus/Malus per
   * scrivere il caso corto, senza ripetizioni, quando quello lungo non sta nella medaglia (src/ui/bonusMalusShort.ts).
   */
  parts?: Record<string, string>;
}

interface Redundancies {
  total: number;
  items: Redundancy[];
}


export interface TeamRating {
  /** Voto pesato delle aree, prima della penalità. */
  base: number;
  penalty: Redundancies;
  bonus: Redundancies;
  overall: number;
  grade: string;
  label: string;
  /** Meno di 6 specie riconosciute: i ruoli mancanti non tolgono punti (si mostrano senza rosso). */
  provisional: boolean;
  /** Avviso "Voto provvisorio" (giallo): specie, mosse o strumenti sconosciuti, membri senza mosse. Il voto non cambia. */
  notes: string[];
  areas: RatingArea[];
  /** Tipo di team con cui si sono scelti i pesi delle aree (balance per un team incompleto). */
  teamType: Archetype;
  /** Il voto usa il meta (statistiche presenti e modalità senza meta non scelta). */
  meta: boolean;
  /** Peso di ogni area nel voto (somma 1); il Meta non pesa, è una penalità. */
  weights: Partial<Record<AreaKey, number>>;
  /** La tabella dei pesi per tipo usata dal formato (per la guida del voto). */
  weightTable: AreaWeightTable;
  /** Offesa: danno vero dei set contro i difensori del formato, con le sottostatistiche per membro. */
  offense: TeamOffense;
  /** Difesa: quanta vita resta al team sui 18 tipi nei primi tre turni, coi numeri di ogni membro. */
  defense: TeamDefense;
  /** Meta: la prova di sfondamento contro i Pokémon più usati (breakthrough.ts); null dove il Meta non è un'area a sé. */
  breakthrough: TeamBreakthrough | null;
  /** Velocità: ogni membro coi guadagni (setup, meteo, priorità) e il controllo velocità del team. */
  speed: TeamSpeed;
  /** Ruoli: voci importanti e minori dell'archetipo coi valori del team, e le mancanze essenziali (penalità). */
  roles: TeamRoles;
  /** Bisogni del team (tipo, livelli e valori dei Ruoli) con cui si è calcolato il voto. */
  needs: TeamNeeds;
  /** I core che il voto conta in singolo (uno difensivo, uno offensivo), coi dati per disegnarli; null in doppio o se mancano. */
  coreDefense: DefensiveCore | null;
  coreOffense: OffensiveCore | null;
  /** I core che il voto conta in doppio (doublesCores.ts): Core di sinergia e Core di controllo; null in singolo o se mancano. */
  coreSynergy: SynergyCore | null;
  coreControl: ControlCore | null;
}


const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Niente tetti (2026-11-01, scelta dell'utente): penalità e bonus sono la somma delle loro voci.

const HAZARDS: Record<string, string> = {
  stealthrock: 'Stealth Rock', stoneaxe: 'Stealth Rock',
  spikes: 'Spikes', ceaselessedge: 'Spikes',
  toxicspikes: 'Toxic Spikes',
  stickyweb: 'Sticky Web',
};

/** Un setter in più dello stesso hazard costa 1 punto. */
const HAZARD_DUPLICATE = 1;
/** Meteo o campi in conflitto costano 2 punti (2026-12-24, utente; prima 3): funzionano finché non entra l'altro, a differenza di Senza setter. */
export const WEATHER_CLASH_POINTS = 2;
/** Un attivatore (meteo, campo, Trick Room) che nessun compagno usa costa 2 punti. */
export const UNUSED_ENABLER_POINTS = 2;
/**
 * Setter doppi dello stesso hazard. Le rimozioni doppie non costano più (2026-11-08): chi le ha vince come gli altri, e
 * togliere la seconda alzava il voto. I 3+ membri dello stesso tipo non costano più (2026-11-28, utente): tre membri
 * dello stesso tipo non sono un male in sé, il danno vero sono le debolezze in comune, già contate.
 */
export function roleAndTypeRedundancies(team: TeamSet[], lang: Lang = 'it'): Redundancy[] {
  const items: Redundancy[] = [];
  const setters = new Map<string, number>();
  for (const set of team) {
    for (const hazard of new Set(set.moves.map(m => HAZARDS[toID(m)]).filter(Boolean))) {
      setters.set(hazard, (setters.get(hazard) ?? 0) + 1);
    }
  }
  for (const [hazard, n] of setters) if (n > 1) items.push({ text: t(lang, 'rating.redundancy.setters', { n, hazard: gameName('move', hazard, lang) }), points: HAZARD_DUPLICATE * (n - 1), catalog: 'hazardDuplicate', parts: { n: String(n), hazard: gameName('move', hazard, lang) } });
  return items;
}

/** Meteo/campi in conflitto (WEATHER_CLASH_POINTS). */
export function weatherClashes(team: TeamSet[], lang: Lang = 'it'): Redundancy[] {
  return conditionConflicts(team, lang).map(c => ({
    text: t(lang, 'rating.redundancy.conflict', { kind: t(lang, `conflict.${c.kind}`), list: c.setters.join(', ') }), points: WEATHER_CLASH_POINTS,
    catalog: 'weatherClash' as const, key: `conflict:${c.kind}`, parts: { kind: t(lang, `conflict.${c.kind}`), list: c.setters.join(', ') },
  }));
}

/**
 * Mosse indebolite dal meteo del team (il sole sull'Acqua): solo un avviso del coach, senza punti. L'Offesa conta già il
 * danno col meteo del team (a metà); un malus in più contava due volte e premiava chi toglieva la mossa STAB (2026-11-06).
 */
export function weakenedMoveNotes(team: TeamSet[], lang: Lang = 'it'): Redundancy[] {
  return weakenedMoves(team).map(w => ({
    text: t(lang, 'rating.redundancy.weakens', { condition: capitalize(conditionLabel(w.condition, lang)), setter: w.setter, type: typeName(w.type, lang), member: w.member }),
    points: 0,
    key: `weakens:${w.condition}:${w.member}:${w.type}`,
  }));
}

/**
 * Doppio (2026-11-21): −2 per ogni membro con una mossa dimezzata dal meteo di un'abilità del team (il sole sull'Acqua,
 * la pioggia sul Fuoco; synergy.ts sabotagedMembers). Sulle partite di doppio
 * questi team vincono meno (41% contro 51%) e i giocatori forti li portano meno. In singolo resta solo l'avviso del coach.
 */
export const SABOTAGE_POINTS = 2;

export function weatherSabotage(team: TeamSet[], lang: Lang = 'it'): Redundancy[] {
  return sabotagedMembers(team).map(w => {
    const parts = { condition: conditionLabel(w.condition, lang), setter: w.setter, type: typeName(w.type, lang), member: w.member };
    return {
      text: capitalize(t(lang, 'rating.redundancy.sabotage', parts)), points: SABOTAGE_POINTS, catalog: 'weatherSabotage' as const,
      key: `sabotage:${w.member}`, parts,
    };
  });
}

/** Trick Room rallenta un membro che supera da solo più di questa quota dei rivali (la percentuale della scheda Velocità); il malus si ferma a −3. */
const TRICK_ROOM_FAST = 0.5;
/** Ogni membro veloce sotto Trick Room costa 1 punto. */
export const TRICK_ROOM_FAST_POINTS = 1;
const TRICK_ROOM_MAX = 3;

/** Forza sotto cui un membro senza utilità chiave è considerato debole (doppio, e singolo senza dati del meta). */
const WEAK_POWER = 30;
/** Valore minimo di un sotto-ruolo di Campo o Disturbo perché un Pokémon debole porti un'utilità chiave. */
const UTILITY_MIN = 0.5;
// Il Pivot da solo non salva un membro debole (Raticate con solo Teleport): cambia ma non porta niente al team
const UTILITY_ROLES = [...FAMILIES.support, ...FAMILIES.utility].filter(role => role !== 'pivot');

/**
 * Il membro porta un'utilità chiave: un sotto-ruolo di Campo o Disturbo giudicato davvero (Delibird con Spikes; Sticky Web e
 * Trick Room sono Controllo velocità pieno), o il meteo o il campo dalla sua abilità (Pelipper con Drizzle).
 * 2026-11-08: una mossa da sola non basta più (Raticate con Thunder Wave o Sunny Day saliva sopra il team con Corviknight):
 * Thunder Wave, Electroweb, Tailwind o una mossa meteo contano solo se fanno un sotto-ruolo.
 */
function bringsUtility(set: TeamSet, values: SubRoleValues): boolean {
  const ability = toID(battleAbility(set));
  return UTILITY_ROLES.some(role => (values[role] ?? 0) >= UTILITY_MIN) || enables(set).some(link => toID(link.via) === ability);
}

/**
 * Ogni membro debole senza utilità chiave costa 4 punti, fino a un massimo di 12 (2026-11-03: era −2; con −2 mettere
 * Raticate al posto di un muro poteva alzare il voto, perché le aree quasi non lo notano. Nessun team da torneo ne ha uno).
 */
const WEAK_MEMBER_POINTS = 4;
const WEAK_MEMBER_MAX = 12;

/** Le voci del Peso morto: oltre il tetto i membri restano elencati ma senza punti. */
const weakItems = (members: TeamSet[], text: 'rating.redundancy.weakMember' | 'rating.redundancy.deadWeight', lang: Lang): Redundancy[] =>
  members.map((set, i) => {
    const parts = { member: battleName(set) };
    return { text: t(lang, text, parts), points: Math.min(WEAK_MEMBER_POINTS, Math.max(0, WEAK_MEMBER_MAX - i * WEAK_MEMBER_POINTS)), catalog: 'weakMember', parts };
  });
/** Ditto con Imposter copia l'avversario: né le sue statistiche base né le sue mosse dicono qualcosa. */
const copiesFoe = (set: TeamSet): boolean => toID(battleAbility(set)) === 'imposter';

/**
 * Doppio, e singolo senza dati del meta: membri deboli senza utilità chiave (−4 ciascuno, al massimo −12; non dipende dal meta: Pelipper che porta la pioggia è esente).
 * Ditto con Imposter è esente (copiesFoe).
 * In doppio un membro con Fake Out, Follow Me o Rage Powder non è mai debole: è un supporto vero (Clefairy, Hitmontop).
 * Lo squilibrio degli attaccanti si vede nei Ruoli: le voci Attaccante fisico e Attaccante speciale (rolesArea.ts).
 */
export function memberIssues(team: TeamSet[], lang: Lang, needs: TeamNeeds): Redundancy[] {
  const { rules } = needs;
  const weak = team.filter((set, i) => {
    if (copiesFoe(set)) return false;
    if (isOneType(rules) && (hasDoublesRole(set, 'fakeOut') || hasDoublesRole(set, 'redirector'))) return false;
    const power = memberPower(set);
    // Un muro passivo si giudica dalla sua robustezza (Mega Sableye), gli altri dalla forza complessiva
    return !!power && (isPassive(set, rules) ? power.bulk : power.power) < WEAK_POWER && !bringsUtility(set, needs.members[i] ?? {});
  });
  return weakItems(weak, 'rating.redundancy.weakMember', lang);
}

/** Peso morto in singolo: cadendo toglie alla minaccia meno di questa vita, e regge al massimo questi tipi. */
const DEAD_WEIGHT_DEALT = 0.5;
const DEAD_WEIGHT_HELD = 3;

/**
 * Peso morto in singolo (2026-12-24, utente): non la forza del Pokémon, ma quello che fa in questo team. Solo team di 6 e
 * solo col Meta. −4 ciascuno (al massimo −12) a chi, tutte insieme:
 * - nelle giocate del Meta non fa niente di utile: ogni volta che entra cade togliendo meno di metà vita, o non entra mai.
 *   Chi la chiude, la ferma, esce col pivot o porta il campo è utile;
 * - regge al massimo 3 tipi nella Coverage di tipi della Difesa;
 * - non porta un'utilità chiave (bringsUtility; il ruolo Pivot da solo non basta).
 * Esenti Ditto con Imposter e le Mega oltre la prima: combattono senza pietra, quindi portano già poco per quello.
 * Nessun team da torneo di National Dex OU ne ha uno. Prima bastava una forza sotto 30: colpiva Comfey, e in ladder i team con
 * un membro fra 20 e 29 non vincono meno.
 */
function deadWeights(team: TeamSet[], lang: Lang, needs: TeamNeeds, defense: TeamDefense, breakthrough: TeamBreakthrough, exempt: (i: number) => boolean): Redundancy[] {
  const useful = new Set(breakthrough.rows.flatMap(row => row.steps)
    .filter(step => step.result !== 'ko' || step.carrier || (step.dealt ?? 0) >= DEAD_WEIGHT_DEALT).map(step => step.species));
  return weakItems(team.filter((set, i) => {
    const species = battleSpecies(set)?.name;
    return !!species && !exempt(i) && !useful.has(species) && !copiesFoe(set)
      && defense.coverageTypes.rows.filter(row => row.heldBy.includes(species)).length <= DEAD_WEIGHT_HELD
      && !bringsUtility(set, needs.members[i] ?? {});
  }), 'rating.redundancy.deadWeight', lang);
}

/**
 * Choice, Gorilla Tactics o Assault Vest con mosse di stato che non servono (lockedMoves.ts): −2 per membro. Le mosse valgono già come
 * se non ci fossero; il malus segnala la combinazione che non ha senso (scelta dell'utente 2026-11-05).
 */
export const LOCKED_STATUS_POINTS = 2;

function lockedStatusIssues(team: TeamSet[], lang: Lang): Redundancy[] {
  return team.flatMap(set => {
    const locked = lockedStatusMoves(set);
    if (!locked.length) return [];
    const moves = locked.map(m => gameName('move', m, lang)).join(', ');
    const parts = { member: battleName(set), item: lockName(set, lang), moves };
    return [{ text: t(lang, 'rating.redundancy.lockedStatus', parts), points: LOCKED_STATUS_POINTS, catalog: 'lockedStatus' as const, parts }];
  });
}

/**
 * Cristalli Z oltre il primo (2026-12-24, utente), in singolo e in doppio: −2 l'uno, perché in una partita si usa una mossa Z sola.
 * Dei 205 team da torneo di National Dex OU 156 ne hanno uno, 49 nessuno, nessuno ne ha due; fra i mescolati il 17%.
 * Nessuno dei 106 team veri di National Dex Doubles ne ha due.
 */
const EXTRA_Z_POINTS = 2;

function extraZIssues(team: TeamSet[], lang: Lang): Redundancy[] {
  const holders = team.filter(set => battleSpecies(set) && dex.items.get(set.item).zMove).map(battleName);
  if (holders.length < 2) return [];
  const parts = { n: String(holders.length), list: holders.join(', ') };
  return [{ text: t(lang, 'rating.redundancy.extraZ', parts), points: EXTRA_Z_POINTS * (holders.length - 1), catalog: 'extraZ', key: 'extraZ', parts }];
}

/**
 * Debolezze condivise: 1 punto per ogni membro debole oltre il primo, solo sui tipi a cui nessuno nel team resiste:
 * un membro che resiste è il cambio normale su quella debolezza (2026-10-30: "3 deboli, 1 resiste" colpiva metà dei
 * team da torneo). Tolte e poi rimesse dall'utente il 2026-10-25 dopo il bench: portano il distacco tra torneo e medi.
 * 2026-11-04: da 2 a 1 punto. A 2 allargavano le differenze fra team dello stesso tipo senza seguire torneo/ladder
 * (separazione nello stesso tipo 1,31 → 1,38).
 */
const SHARED_WEAK_POINTS = 1;
/**
 * In doppio la debolezza condivisa conta da 3 membri: due dello stesso tipo sono spesso voluti (pioggia con due Acqua).
 * 2026-12-24 (utente): conta solo se al massimo un membro regge due colpi del tipo (sul lato peggiore, gli stessi danni
 * della Difesa): i team veri hanno spesso membri robusti che reggono anche senza resistere. In cambio un solo membro che
 * resiste non basta più con 4 deboli: chi resiste ne toglie uno dal conto. La prendevano il 19% dei team veri Gen 9 Doubles
 * OU e il 15% di National Dex Doubles, ora l'8% in tutti e due (i mescolati dal 42% e 28% al 26% e 19%).
 */
const SHARED_WEAK_FROM_DOUBLES = 3;
const SHARED_WEAK_MAX_RESIST_DOUBLES = 1;
const SHARED_WEAK_MAX_STANDING = 1;
/**
 * In singolo (2026-12-24, utente) la debolezza condivisa conta da 2 membri, da 3 per Spettro e Drago: a loro resistono solo
 * due tipi. Nel 37% dei team da torneo di National Dex OU nessuno resiste a Spettro, come negli altri team (37–41%): due
 * deboli non sono un difetto. Il malus scende dal 15% all'8% dei team da torneo e resta al 38–58% degli altri. Tre deboli
 * costano sempre 2 punti.
 */
const SHARED_WEAK_FROM = 2;
const SHARED_WEAK_FROM_RARE = 3;
const RARELY_RESISTED: readonly TypeName[] = ['Ghost', 'Dragon'];
/**
 * Buco in Difesa (2026-11-07): −2 per ogni tipo che nessun membro regge nella Coverage di tipi (sul lato peggiore tutti
 * perdono metà vita o più), solo nei team di 6. Sui dati delle partite National Dex è la parte della Difesa che indovina
 * di più chi vince (55%); il 35% dei team ladder ha almeno un buco, contro il 14% dei team da torneo.
 * Resta accanto a "Debolezza condivisa" (tabella dei tipi): provato al suo posto, prevede peggio. Ma sullo stesso tipo non
 * si pagano tutti e due (2026-11-13): col buco la debolezza condivisa di quel tipo non conta, era lo stesso problema due
 * volte (un Hyper Offense con 5 buchi perdeva circa 19 punti).
 * 2026-12-24 (utente): il buco non costa mai meno della debolezza condivisa che sostituisce (4 deboli e
 * nessuno che regge: 3 punti, non 2).
 * Solo in singolo (2026-12-24, utente): in 2 contro 2 un tipo che nessuno regge si gestisce mandando KO chi lo usa, con
 * Protect o col compagno. In Gen 9 Doubles OU lo prendevano il 6% dei team veri e il 6% dei mescolati.
 */
export const DEFENSE_HOLE_POINTS = 2;
/**
 * Senza risposta (2026-11-17, utente), senza tetto, solo team di 6: −2 per ogni Pokémon (o coppia) del meta che nessuno
 * ferma nella prova di sfondamento (breakthrough.ts, `noAnswer`). I tipi che nessuno regge né batte non contano più, dal
 * 2026-12-24 (utente) neanche in doppio: nessun team da torneo ne aveva.
 */
export const UNANSWERED_META_POINTS = 2;

/** Un membro che ha bisogno di una condizione (meteo, campo, Trick Room) che il team non porta: −3. */
const UNMET_POINTS = 3;
/**
 * `standing`: chi regge due colpi di un tipo (standingOn), per la debolezza condivisa del doppio.
 * La Trick Room non è mai un attivatore inutilizzato. In doppio (2026-12-09) in un team veloce è una seconda modalità o serve
 * a ribaltare quella avversaria. In singolo (2026-12-24, utente) la giudica solo "Troppo veloci per la Room", con la Velocità
 * vera dei membri: se non scatta, più di metà del team è lenta e la sfrutta.
 */
export function redundancies(team: TeamSet[], analysis: Pick<TeamAnalysis, 'weakness' | 'needs'> & { standing?: (type: TypeName) => string[] }, lang: Lang = 'it'): Redundancies {
  const doubles = isOneType(analysis.needs.rules);
  // Le debolezze si contano su tutti i 18 tipi, senza il meta; in doppio da 3 membri deboli (il primo malus a −1)
  const from = (type: TypeName) => doubles ? SHARED_WEAK_FROM_DOUBLES : RARELY_RESISTED.includes(type) ? SHARED_WEAK_FROM_RARE : SHARED_WEAK_FROM;
  // I membri deboli che non costano: in singolo sempre il primo, anche per Spettro e Drago
  const free = doubles ? SHARED_WEAK_FROM_DOUBLES - 1 : 1;
  const counted = analysis.weakness.flatMap(row => {
    // In doppio chi resiste toglie un debole dal conto; in singolo basta lui
    const weak = doubles ? row.weak - row.resist : row.weak;
    if (row.resist > (doubles ? SHARED_WEAK_MAX_RESIST_DOUBLES : 0) || weak < from(row.type)) return [];
    const standing = doubles ? analysis.standing?.(row.type) ?? [] : null;
    return standing && standing.length > SHARED_WEAK_MAX_STANDING ? [] : [{ row, weak, standing }];
  });
  const weaknesses = counted.map(({ row, weak, standing }) => {
    const parts = { n: String(row.weak), type: typeName(row.type, lang) };
    const rest = !standing ? t(lang, 'rating.redundancy.noneResist')
      : standing.length ? t(lang, 'rating.redundancy.oneStands', { member: standing[0] }) : t(lang, 'rating.redundancy.noneStands');
    return {
      text: t(lang, 'rating.redundancy.sharedWeak', { ...parts, resistText: rest }),
      points: (weak - free) * SHARED_WEAK_POINTS,
      catalog: 'sharedWeak' as const,
      key: `sharedWeak:${row.type}`,
      parts: standing ? { ...parts, standing: String(standing.length) } : parts,
    };
  });
  const dependencies = [
    ...unmetBeneficiaries(team).map(i => {
      const parts = { member: i.member, via: viaName(i.via, lang), condition: conditionLabel(i.condition, lang) };
      return { text: t(lang, 'rating.redundancy.unmet', parts), points: UNMET_POINTS, catalog: 'unmetCondition' as const, parts };
    }),
    ...wastedEnablers(team).map(i => {
      const parts = { via: viaName(i.via, lang), member: i.member };
      return { text: t(lang, 'rating.redundancy.unused', parts), points: UNUSED_ENABLER_POINTS, catalog: 'unusedEnabler' as const, parts };
    }),
  ];
  const items = [
    ...weaknesses, ...roleAndTypeRedundancies(team, lang), ...dependencies, ...weatherClashes(team, lang),
  ];
  return { total: sum(items.map(i => i.points)), items };
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Un core a tre dell'Analisi (tre membri che si parano le debolezze a giro) vale 3 punti (era 2 quando bastava la tabella
 * dei tipi; ora chi para deve reggere davvero: 2026-11-10); le coppie non danno punti.
 */
export const CORE_TRIO_POINTS = 3;

/**
 * I core del singolo (2026-11-30, utente): un core difensivo e uno offensivo sono la base di un team, uno per tipo e non
 * di più (il secondo trio difensivo premiava come capitavano divisi i tre membri rimasti). Lo stesso Pokémon può stare
 * in tutti e due. Difensivo: trio +3, altrimenti coppia +2 (cores.ts). Offensivo: una coppia, +2.
 * Fra i team da torneo di National Dex OU (2026-12-24): difensivo 98%, offensivo 95%, nessuno dei due mai.
 */
export const CORE_PAIR_POINTS = 2;
export const OFFENSIVE_CORE_POINTS = 2;

export function defensiveCoreBonus(core: DefensiveCore | null, lang: Lang = 'it'): Redundancy[] {
  if (!core) return [];
  const parts = { list: core.members.join(', '), n: String(core.held) };
  const trio = core.kind === 'trio';
  return [{ text: t(lang, trio ? 'rating.bonus.coreDefenseTrio' : 'rating.bonus.coreDefensePair', parts), points: trio ? CORE_TRIO_POINTS : CORE_PAIR_POINTS, catalog: 'coreDefense', parts }];
}

export function offensiveCoreBonus(core: OffensiveCore | null, lang: Lang = 'it'): Redundancy[] {
  if (!core) return [];
  const parts = { list: core.members.join(', ') };
  return [{ text: t(lang, 'rating.bonus.coreOffense', parts), points: OFFENSIVE_CORE_POINTS, catalog: 'coreOffense', parts }];
}

function synergyCoreBonus(core: SynergyCore | null, lang: Lang = 'it'): Redundancy[] {
  if (!core) return [];
  const parts = { list: core.members.join(', '), n: String(core.attacked) };
  return [{ text: t(lang, 'rating.bonus.coreSynergy', parts), points: SYNERGY_CORE_POINTS, catalog: 'coreSynergy', parts }];
}

function controlCoreBonus(core: ControlCore | null, lang: Lang = 'it'): Redundancy[] {
  if (!core) return [];
  const [opener, user] = core.members;
  const parts = { opener, user, via: core.via, uses: core.uses, condition: core.condition ? conditionLabel(core.condition, lang) : '' };
  const key = core.kind === 'condition' ? 'rating.bonus.coreControlCondition' : core.kind === 'fakeOut' ? 'rating.bonus.coreControlFakeOut' : 'rating.bonus.coreControlRedirect';
  return [{ text: t(lang, key, parts), points: CONTROL_CORE_POINTS, catalog: 'coreControl', parts }];
}

/** +1 se due pivot lavorano insieme (pivotBonus.ts), in più a "Pivot sfruttato". Solo in singolo. */
export function pivotChainBonus(chain: PivotChain | null, lang: Lang = 'it'): Redundancy[] {
  if (!chain) return [];
  const parts = { list: chain.members.join(', ') };
  return [{ text: t(lang, 'rating.bonus.pivotChain', parts), points: PIVOT_CHAIN_POINTS, catalog: 'pivotChain', parts }];
}

/**
 * +1 (una volta sola, anche con più pivot) se una mossa pivot è sfruttata dal team (pivotBonus.ts): un pivot lento che
 * regge il colpo e fa entrare un attaccante forte, o un pivot non lento con chi para ogni sua debolezza.
 */
export function pivotBonus(team: TeamSet[], parts: PivotParts, lang: Lang = 'it'): Redundancy[] {
  const link = pivotLinks(team, parts)[0];
  if (!link) return [];
  const values = { pivot: link.pivot, move: link.move, list: link.partners.join(', ') };
  const text = link.kind === 'slow' ? 'rating.bonus.pivotSlow' : link.partners.length === 1 ? 'rating.bonus.pivotCoverOne' : 'rating.bonus.pivotCover';
  return [{ text: t(lang, text, values), points: PIVOT_POINTS, catalog: 'pivotLink', key: 'pivotLink', parts: { ...values, kind: link.kind, count: String(link.partners.length) } }];
}

/** Quota dei rivali che il membro più veloce deve superare perché valga il bonus. */
/** 2026-12-24 (utente): 85%; col 90 restavano fuori per poco Tapu Koko, Weavile, Tornadus e Cinderace. */
const FAST_MEMBER_MIN = 0.85;
export const FAST_MEMBER_POINTS = 1;

/** I membri che contano per Scheggia: gli attaccanti, con la Velocità che hanno senza spendere un turno. */
export const fastFinishers = (members: Pick<MemberSpeed, 'species' | 'ready'>[], primary: TeamNeeds['primary']) =>
  members.filter((_, i) => primary[i] === 'attack').map(m => ({ species: m.species, own: m.ready }));

/**
 * +1 se un membro, coi suoi potenziamenti (setup, meteo, Scarf: `own` della Velocità), supera quasi tutti i rivali
 * (2026-11-28, utente): chi finisce un avversario indebolito. È la forma dei team da torneo, uno velocissimo e il resto
 * robusto (85% dei team da torneo, 63% degli stessi set mescolati a caso); un secondo velocissimo non dà altro (lo hanno
 * più i team mescolati). Una volta sola, col più veloce.
 * 2026-12-24 (utente), in singolo e in doppio: deve essere un attaccante e arrivarci senza spendere un turno (fastFinishers):
 * chi ha bisogno di Rapid Spin o Trailblaze non è pronto a finire nessuno, e un muro veloce nemmeno.
 */
export function fastMemberBonus(members: Pick<MemberSpeed, 'species' | 'own'>[], lang: Lang = 'it'): Redundancy[] {
  const best = members.reduce<Pick<MemberSpeed, 'species' | 'own'> | null>((a, m) => (!a || m.own > a.own ? m : a), null);
  if (!best || best.own < FAST_MEMBER_MIN) return [];
  const parts = { member: best.species, pct: String(Math.round(100 * best.own)) };
  return [{ text: t(lang, 'rating.bonus.fastMember', parts), points: FAST_MEMBER_POINTS, catalog: 'fastMember', parts }];
}

export const CONDITION_USED_POINTS = 1;

/**
 * +1 per ogni condizione (meteo, campo, Trick Room) che il team sfrutta davvero: lo specchio di "attivatore inutilizzato".
 * 2026-12-24 (utente): un compagno che ne ha bisogno (needsCondition) e un secondo membro che ci guadagna
 * (gainsFromCondition), anche chi la porta. Prima servivano due compagni con qualunque mossa potenziata: valeva Thunder
 * Punch nel Campo Elettrico e non il Fuoco col sole. Fra i team da torneo con una condizione lo prende il 30% (era il 20),
 * fra gli altri il 5-21%. Non scatta mai insieme al malus: chi ne ha bisogno è già uno che la usa (usesCondition).
 * Dal 2026-12-24 (utente) anche in doppio, dove con la regola vecchia era spento: lo prende il 50% dei team da torneo e il
 * 19-26% degli stessi set mescolati.
 */
export function conditionUsedBonus(team: TeamSet[], slow: ReadonlySet<TeamSet>, lang: Lang = 'it'): Redundancy[] {
  const items: Redundancy[] = [];
  const seen = new Set<Condition>();
  const needs = (set: TeamSet, c: Condition) => (c === 'trickroom' ? slow.has(set) : needsCondition(set, c));
  const gains = (set: TeamSet, c: Condition) => (c === 'trickroom' ? slow.has(set) : gainsFromCondition(set, c));
  for (const set of team) {
    for (const link of enables(set).filter(teamEnabler)) {
      if (seen.has(link.condition)) continue;
      const mates = team.filter(other => other !== set);
      if (!mates.some(other => needs(other, link.condition))) continue;
      const users = mates.filter(other => gains(other, link.condition));
      if (users.length < 2 && !gains(set, link.condition)) continue;
      seen.add(link.condition);
      const parts = { condition: capitalize(conditionLabel(link.condition, lang)), setter: battleName(set), list: users.map(battleName).join(', ') };
      items.push({ text: t(lang, users.length === 1 ? 'rating.bonus.conditionUsedOne' : 'rating.bonus.conditionUsed', parts), points: CONDITION_USED_POINTS, catalog: 'conditionUsed', parts });
    }
  }
  return items;
}

/**
 * Cosa rende il voto provvisorio in un team di 6: una specie che non si riconosce, un membro senza mosse, mosse o strumento
 * sconosciuti (es. un errore di battitura nell'import). Il voto non cambia: lo si dice soltanto (scelta dell'utente 2026-11-09).
 */
export function provisionalNotes(team: TeamSet[], lang: Lang = 'it'): string[] {
  return team.flatMap(set => {
    if (!set.species) return [];
    if (!battleSpecies(set)) return [t(lang, 'rating.note.species', { name: set.species })];
    const name = set.name || battleName(set);
    const moves = set.moves.filter(Boolean);
    const unknown = moves.filter(m => !getMove(m));
    const notes: string[] = [];
    if (moves.length === unknown.length) notes.push(t(lang, 'rating.note.noMoves', { name }));
    if (unknown.length) notes.push(t(lang, unknown.length === 1 ? 'rating.note.move' : 'rating.note.moves', { name, list: unknown.join(', ') }));
    if (set.item && !dex.items.get(set.item)?.exists) notes.push(t(lang, 'rating.note.item', { name, item: set.item }));
    return notes;
  });
}

export function gradeFor(score: number, lang: Lang = 'it'): { grade: string; label: string } {
  const { grade } = GRADES.find(g => score >= g.min)!;
  return { grade, label: t(lang, `grade.${grade}`) };
}

/** Opzioni del voto: `archetype` giudica il team come quel tipo (pesi, livelli dei ruoli, modalità stall), anche se è riconosciuto come un altro. */
interface RateOptions {
  archetype?: Archetype;
}

/**
 * Il voto del team, giudicato col suo tipo di team (o con `opts.archetype`, il tipo scelto a mano). Fino al 2026-11-29
 * vicino a una soglia fra due tipi era una miscela col voto dei tipi accanto: tolta (utente). Su 3.195 piccoli cambi ai
 * team da torneo il voto si muoveva di 4 punti o più 640 volte invece di 618, e i salti grandi fra un tipo e l'altro
 * (verso Semi-stall e Stall) la miscela non li copriva comunque.
 */
export function rateTeam(given: TeamSet[], data: EngineData, lang: Lang = 'it', opts: RateOptions = {}): TeamRating | null {
  // Con EV oltre il massimo o una specie doppia niente voto (l'app lo dice); il resto si giudica come in partita (legalTeam.ts)
  if (blockedReason(given, data.formatId)) return null;
  const input = voteTeam(given, data.allowMultipleMegas);
  // Col tipo unico (doppio) un tipo scelto a mano non ha senso: si ignora
  if (isOneType(rulesOf(data))) opts = {};
  // Le Mega oltre la prima, che voteTeam fa combattere senza pietra
  const extraMegas = new Set(input.filter((set, i) => isMega(given[i]) && !missingFormeItem(given[i]) && !isMega(set)));
  return rateTeamAs(input, data, lang, opts, extraMegas);
}

/** Il voto col tipo di team riconosciuto, o con `opts.archetype`. */
function rateTeamAs(input: TeamSet[], data: EngineData, lang: Lang, opts: RateOptions, extraMegas: ReadonlySet<TeamSet>): TeamRating | null {
  if (input.length === 0) return null;
  // Le mosse di stato che con la Choice o l'Assault Vest non servono valgono come se non ci fossero (lockedMoves.ts)
  const team = input.map(withUsableMoves);
  const needs = teamNeeds(team, data, undefined, opts.archetype);
  const type = needs.archetype;
  const rules = rulesOf(data);
  const oneType = isOneType(rules);

  // Ruoli: la lista delle voci del tipo di team, coi malus delle mancanze (rolesArea.ts)
  const roles = teamRolesArea(team, data, lang, needs);
  const offense = teamOffense(team, data);
  const defense = teamDefense(team, data);
  // I pesi dal tipo di team (un team incompleto si giudica come balance)
  const weightTable = areaWeightTable(rules);
  const table = weightTable[type];
  // Trick Room non azzera più la Velocità: è una sua condizione (speedArea.ts), che premia i membri lenti
  // Col Meta a sé (singolo col meta) la prova di sfondamento è la quarta area
  const breakthrough = metaIsSeparate(data) ? teamBreakthrough(team, data) : null;
  const effective: Record<AreaKey, number> = !breakthrough ? { ...table, meta: 0 }
    : type === 'doubles' ? DOUBLES_META_WEIGHTS
    : weightTable === NATDEX_OU_WEIGHTS ? NATDEX_OU_META_WEIGHTS[type] : withMetaWeight(table);
  // Velocità: ogni membro coi guadagni suoi e del controllo del team (speedArea.ts); col meta contro i più usati
  const speed = teamSpeedArea(team, data);

  // Offesa e Difesa dal danno vero (offense.ts, defense.ts)
  const attack = offense.members.length ? offense.value / 100 : null;
  const raw: Record<AreaKey, number | null> = {
    defense: defense.members.length ? defense.value / 100 : null, strength: attack,
    speed: speed.members.length ? speed.value / 100 : null,
    meta: breakthrough ? Math.round(breakthrough.value) / 100 : null,
  };
  const available = VOTE_AREAS.filter(key => raw[key] !== null && effective[key] > 0);
  const totalWeight = sum(available.map(key => effective[key]));
  const areaWeights = Object.fromEntries(available.map(key => [key, effective[key] / totalWeight])) as Partial<Record<AreaKey, number>>;
  const score = sum(available.map(key => areaWeights[key]! * raw[key]!));
  const areas = (Object.keys(raw) as (keyof typeof raw)[])
    // Senza dati l'area non c'è
    .filter(key => raw[key] !== null)
    .map(key => ({
      key,
      label: t(lang, `area.${key}`),
      value: Math.round(100 * raw[key]!),
    }));
  // Le aree sono numeri interi: il piccolo margine evita che un ,5 esatto (56,4999… per i calcoli in virgola) scenda
  // di un punto rispetto al conto fatto a mano con le aree mostrate
  // 2026-11-30 (utente): via i tre punti fissi nascosti che National Dex OU aveva nella base dal 2026-11-29
  const base = Math.round(100 * score + 1e-9);
  // Trick Room in un team veloce: −1 per ogni membro che supera da solo più di metà dei rivali (sotto Trick Room perde), fino a −3
  // Solo in singolo (2026-12-09, utente): in doppio la Trick Room in un team veloce è una seconda modalità normale
  const roomSetter = oneType ? undefined : team.find(set => set.moves.some(move => toID(move) === 'trickroom'));
  // 2026-12-24 (utente): solo se almeno metà del team è veloce, con la Velocità vera (EV, natura, strumento). Un veloce fra
  // cinque lenti è normale: in ladder i team con Trick Room e da uno a tre veloci non vincono meno
  const fast = roomSetter ? speed.members.filter(m => m.raw > TRICK_ROOM_FAST) : [];
  const fastMembers = 2 * fast.length >= speed.members.length ? fast : [];
  const redundant = redundancies(team, { weakness: weaknessTable(team), needs, standing: type => standingOn(defense, type) }, lang);
  const roomItems = fastMembers.length
    ? [{ text: t(lang, fastMembers.length === 1 ? 'rating.redundancy.trickRoomFastOne' : 'rating.redundancy.trickRoomFast', { setter: battleName(roomSetter!), n: fastMembers.length, list: fastMembers.map(m => m.species).join(', ') }), points: Math.min(TRICK_ROOM_MAX, fastMembers.length * TRICK_ROOM_FAST_POINTS), catalog: 'trickRoomFast' as const, parts: { list: fastMembers.map(m => m.species).join(', ') } }]
    : [];
  // Le mancanze dei Ruoli (essenziali e importanti, solo team di 6) si sommano alle altre penalità
  const complete = team.filter(set => !!battleSpecies(set)).length >= 6;
  // Il Buco in Difesa c'è solo in singolo (DEFENSE_HOLE_POINTS)
  const holes = complete && !oneType ? defense.coverageTypes.weak : [];
  // Un tipo che nessuno regge paga solo il buco, non anche la debolezza condivisa dello stesso tipo
  const holeKeys = new Set(holes.map(hole => `sharedWeak:${hole}`));
  const redundantItems = redundant.items.filter(i => !i.key || !holeKeys.has(i.key));
  const sharedPoints = (type: string) => redundant.items.find(i => i.key === `sharedWeak:${type}`)?.points ?? 0;
  const holePoints = (type: string) => Math.max(DEFENSE_HOLE_POINTS, sharedPoints(type));
  const unansweredItems = [
    // Col Meta a sé (2026-11-29, utente): un Pokémon del meta che porta via almeno due membri (zero nella prova di
    // sfondamento) è senza risposta. Nel Meta da solo valeva meno di un punto: troppo poco per un team che non lo ferma.
    // Con le strade (2026-12-01) il voto della minaccia mescola altre giocate: il malus guarda la giocata migliore
    ...(complete && breakthrough ? breakthrough.rows.filter(noAnswer) : []).map(row => ({
      text: row.pair ? t(lang, 'rating.redundancy.unansweredPair', { species: row.species, partner: row.pair.partner ?? '' }) : t(lang, 'rating.redundancy.unansweredBreak', { species: row.species }),
      points: UNANSWERED_META_POINTS, catalog: 'unanswered' as const, key: `unanswered:meta:${row.species}`,
    })),
  ];
  const shownHoles = holes.map(hole => {
    const parts = { type: typeName(hole, lang) };
    return { text: t(lang, 'rating.redundancy.defenseHole', parts), points: holePoints(hole), catalog: 'defenseHole' as const, key: `defenseHole:${hole}`, parts };
  });
  // Doppio: il sabotaggio del meteo è un malus
  const sabotageItems = oneType ? weatherSabotage(team, lang) : [];
  // Peso morto: in singolo da quello che il membro fa nel team; in doppio, o senza dati del meta, dalla sua forza
  const deadItems = oneType || !breakthrough ? memberIssues(team, lang, needs) : complete ? deadWeights(team, lang, needs, defense, breakthrough, i => extraMegas.has(input[i])) : [];
  const extraItems = [...deadItems, ...unansweredItems, ...roles.failures, ...roomItems, ...shownHoles, ...lockedStatusIssues(input, lang), ...extraZIssues(team, lang), ...sabotageItems];
  const allItems = [...redundantItems, ...extraItems];
  const penalty = { total: sum(allItems.map(i => i.points)), items: allItems };
  // Bonus: le cose fatte bene, senza tetto (core a tre, condizione sfruttata, meteo, pivot sfruttato).
  // 2026-11-28 (utente): tolti "debolezze coperte" e "tipi vari" (+1 l'uno): premiavano l'assenza di un difetto sulla tabella dei tipi
  // 2026-11-07: tolto il bonus Tera (+1 per debolezza coperta da un Tera, fino a +3): lo prendevano quasi tutti allo
  // stesso modo (torneo 2,1, ladder 2,2) e il Tera si usa una volta sola, scelto in partita: troppe variabili
  const held = heldByOf(defense.coverageTypes.rows);
  // Un core difensivo e uno offensivo (dal 2026-12-05 anche in doppio), tenuti anche nel risultato per disegnarli (carta dei Core, Riassunto)
  // In doppio (2026-12-08) al loro posto il Core di sinergia e il Core di controllo (doublesCores.ts)
  const attackers = needs.primary.map(family => family === 'attack');
  const slow = slowAttackers(team, speed, attackers);
  const coreDefense = oneType ? null : defensiveCore(team, held);
  const coreOffense = oneType ? null : offensiveCore(team, offense, attackers);
  const doubled = oneType ? doublesCores(team, offense, defense, attackers, slow) : { synergy: null, control: null };
  const coreItems = [...defensiveCoreBonus(coreDefense, lang), ...offensiveCoreBonus(coreOffense, lang), ...synergyCoreBonus(doubled.synergy, lang), ...controlCoreBonus(doubled.control, lang)];
  const bonusItems = [
    ...coreItems, ...conditionUsedBonus(team, slow, lang),
    // 2026-11-28 (utente): tolto "Scudo del clima" (+1 se il meteo del team toglieva una debolezza a un compagno): quasi
    // sempre un doppione di "Clima sfruttato", e l'effetto è già nella Difesa sui tipi e nel Meta
    ...pivotBonus(team, { offense, defense, speed, roles }, lang),
    ...(oneType ? [] : pivotChainBonus(usedPivotChain(team, pivotLinks(team, { offense, defense, speed, roles }), held), lang)),
    ...fastMemberBonus(fastFinishers(speed.members, needs.primary.filter((_, i) => battleSpecies(team[i]))), lang),
  ];
  const bonus = { total: sum(bonusItems.map(i => i.points)), items: bonusItems };
  // 2026-11-13: via il punto fisso per membro (+6 a un team completo, non mostrato). Lo sostituiscono le quote di Offesa e
  // Difesa, la profondità 70/20/10 e i pesi nuovi: stesso livello di voto, con regole che si spiegano.
  const overall = Math.min(100, Math.max(0, base - penalty.total + bonus.total));
  // Sulle mosse scritte (input), non su quelle usabili: una Choice con sole mosse di stato ha già il suo avviso
  const notes = provisionalNotes(input, lang);
  return {
    base, penalty, bonus, overall, ...gradeFor(overall, lang), provisional: !complete, notes, areas, meta: usesMeta(data),
    teamType: type, needs,
    weights: areaWeights, weightTable, offense, defense, breakthrough, speed, roles, coreDefense, coreOffense,
    coreSynergy: doubled.synergy, coreControl: doubled.control,
  };
}


export interface CatalogEntry {
  key: CatalogKey;
  kind: 'malus' | 'bonus';
  name: string;
  when: string;
  points: string;
}

const CATALOG_ORDER: { key: CatalogKey; kind: 'malus' | 'bonus' }[] = [
  ...(['sharedWeak', 'hazardDuplicate', 'weatherClash', 'weatherSabotage', 'unmetCondition', 'unusedEnabler', 'weakMember', 'lockedStatus', 'extraZ', 'essentialRole', 'importantRole', 'trickRoomFast', 'defenseHole', 'unanswered'] as const)
    .map(key => ({ key, kind: 'malus' as const })),
  ...(['coreDefense', 'coreOffense', 'coreSynergy', 'coreControl', 'conditionUsed', 'pivotLink', 'pivotChain', 'fastMember'] as const).map(key => ({ key, kind: 'bonus' as const })),
];

/** Voci che esistono solo in doppio, e voci del singolo che in doppio non ci sono. */
const DOUBLES_ONLY = new Set<CatalogKey>(['weatherSabotage', 'coreSynergy', 'coreControl']);
// I ruoli mancanti: in doppio non sono giudicati (judgesRoles, 2026-12-23)
const SINGLES_ONLY = new Set<CatalogKey>(['defenseHole', 'essentialRole', 'importantRole', 'pivotChain', 'coreDefense', 'coreOffense', 'trickRoomFast']);

/** Voci che in doppio hanno una regola loro, quindi un testo loro (`whenDoubles`). */
const DOUBLES_WHEN = ['sharedWeak', 'weakMember', 'unanswered'] as const;
const whenKey = (key: CatalogKey, doubles: boolean) => {
  const own = doubles ? DOUBLES_WHEN.find(k => k === key) : undefined;
  return own ? `catalog.${own}.whenDoubles` as const : `catalog.${key}.when` as const;
};
/** Voci che in doppio hanno punti loro (`pointsDoubles`). */
const DOUBLES_POINTS = ['sharedWeak', 'unanswered'] as const;
const pointsKey = (key: CatalogKey, doubles: boolean) => {
  const own = doubles ? DOUBLES_POINTS.find(k => k === key) : undefined;
  return own ? `catalog.${own}.pointsDoubles` as const : `catalog.${key}.points` as const;
};

/**
 * Tutti i bonus e malus possibili nel formato (`rules`; senza, quelli del singolo), con il testo per il modale; i punti
 * nei testi vengono dalle costanti.
 */
export function bonusMalusCatalog(lang: Lang, rules?: FormatRules): CatalogEntry[] {
  const doubles = !!rules && isOneType(rules);
  const values = {
    shared: SHARED_WEAK_POINTS, sharedFrom: doubles ? SHARED_WEAK_FROM_DOUBLES : SHARED_WEAK_FROM, sharedRare: SHARED_WEAK_FROM_RARE, hole: DEFENSE_HOLE_POINTS, unansweredMeta: UNANSWERED_META_POINTS, unmet: UNMET_POINTS, hazard: HAZARD_DUPLICATE, deadDealt: Math.round(100 * DEAD_WEIGHT_DEALT), deadHeld: DEAD_WEIGHT_HELD, member: WEAK_MEMBER_POINTS, memberMax: WEAK_MEMBER_MAX, locked: LOCKED_STATUS_POINTS, extraZ: EXTRA_Z_POINTS,
    essential: ESSENTIAL_POINTS, important: IMPORTANT_POINTS, room: TRICK_ROOM_MAX, roomEach: TRICK_ROOM_FAST_POINTS, roomFast: Math.round(100 * TRICK_ROOM_FAST), clash: WEATHER_CLASH_POINTS, unused: UNUSED_ENABLER_POINTS,
    trio: CORE_TRIO_POINTS, pair: CORE_PAIR_POINTS, offCore: OFFENSIVE_CORE_POINTS, chain: PIVOT_CHAIN_POINTS,
    trioHeld: DEF_TRIO_MIN_HELD, pairHeld: DEF_PAIR_MIN_HELD, fast: FAST_MEMBER_POINTS, fastMin: Math.round(100 * FAST_MEMBER_MIN),
    pivot: PIVOT_POINTS, pivotFast: Math.round(100 * PIVOT_SLOW_BELOW), used: CONDITION_USED_POINTS, sabotage: SABOTAGE_POINTS,
    synergy: SYNERGY_CORE_POINTS, control: CONTROL_CORE_POINTS, attackMin: Math.round(100 * SYNERGY_MIN_ATTACK), defenseMin: Math.round(100 * SYNERGY_MIN_DEFENSE), offCover: Math.round(100 * OFF_CORE_COVER),
    gorilla: gameName('ability', 'Gorilla Tactics', lang), sandForce: gameName('ability', 'Sand Force', lang), weatherBall: gameName('move', 'Weather Ball', lang), terrainPulse: gameName('move', 'Terrain Pulse', lang),
  };
  return CATALOG_ORDER.filter(({ key }) => !(doubles ? SINGLES_ONLY : DOUBLES_ONLY).has(key)).map(({ key, kind }) => ({
    key, kind,
    name: t(lang, `catalog.${key}.name`, values),
    when: t(lang, whenKey(key, doubles), values),
    points: t(lang, pointsKey(key, doubles), values),
  }));
}
