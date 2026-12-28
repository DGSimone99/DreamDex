import { slowIn, type SlowTest } from './trickRoom';
import { analyzeTeam, type TeamAnalysis } from './analysis';
import { teamArchetype, type TeamArchetype } from './archetype';
import type { EngineData } from './data';
import { isOneType } from './formatRules';
import { battleName, battleSpecies, getSpecies, isMega, isSelectable, withinGen } from './dex';
import { bannedParts, formatLabel, illegalReason, isLegalIn, pokedexOf } from './formats';
import type { Format } from './format';
import type { Contribution, Diff } from './replace';
import type { ReasonSymbol } from './explain';
import { t, type Lang } from '../i18n';
import { gameName, typeName } from '../i18n/game';
import { illegalParts } from './learnsets';
import { roleLabel } from './roles';
import { keyRoles, needLabel } from './needs';
import { LEVEL_KEYS } from './roleLevels';
import { scoreCandidates, type Suggestion } from './scoring';
import { rateTeam, hazardDuplicates, weakenedMoveNotes, weatherClashes, type CatalogKey, type TeamRating } from './rating';
import { conditionLabel, viaName, enables, suppliesMissing, teamSynergies, unmetBeneficiaries, usesCondition, wastedEnablers } from './synergy';
import type { TeamSet } from './sets';
import { PIVOT_POINTS } from './pivotBonus';
import { type ScoredArea, type TeamGain, type TypeShift } from './teamGain';
import { teamOffense } from './offense';
import { noAnswer } from './breakthrough';
import { defensiveMultiplier, superEffectiveMove, type TypeName } from './types';
import { lockedStatusMoves, withUsableMoves } from './lockedMoves';
import { duplicateSpecies, missingFormeItem, voteTeam } from './legalTeam';
import { EV_TOTAL, evTotal } from './statCalc';

export const MIN_COVERAGE_WEIGHT = 0.05;
const STRONG_COVERAGE = 15;
/** Categorie dei problemi, nell'ordine in cui si mostrano. */
export const PROBLEM_CATEGORIES = ['rules', 'defense', 'coverage', 'roles', 'conditions', 'redundancy', 'meta'] as const;
export type ProblemCategory = typeof PROBLEM_CATEGORIES[number];

export interface CoachProblem {
  severity: 'serious' | 'minor';
  category: ProblemCategory;
  text: string;
  fixes: string[];
  /** Identifica il problema fra team diversi (niente conteggi): serve a vedere se uno scambio lo risolve */
  key: string;
  /** Quanto è grande (tipi scoperti, ruoli mancanti, pressione…): più basso con la stessa chiave = ridotto. */
  size?: number;
  /**
   * Di chi o di cosa parla, come dati non tradotti: il tipo per defense:, la specie per meta:,
   * il membro (nome in battaglia) per i problemi di regole di un membro, le voci per roles:essential / roles:important.
   */
  subjects?: string[];
  /** I membri di cui parla (nome in battaglia), il primo è quello da toccare: le schermate li mostrano. */
  members?: string[];
  /** Le mosse che lo causano (nome inglese). */
  moves?: string[];
  /** Solo per la difesa: quanti membri reggono del tutto il tipo (come nella Coverage tipi della Difesa), per le pillole corte. */
  counts?: { held: number };
  /** Solo per le minacce del meta (meta): l'uso del Pokémon nel meta (0..1), per il tooltip come nelle Minacce. */
  usage?: number;
}

export interface Coaching {
  verdict: string;
  /** Archetipo e stili del team completo (solo descrittivo: non cambia voto né consigli). */
  teamType: TeamArchetype | null;
  strengths: string[];
  problems: CoachProblem[];
}

const list = (items: string[]) => items.join(', ');

function fixesFor(candidates: Suggestion[], rank: (s: Suggestion) => number): string[] {
  return candidates
    .map(s => ({ s, hits: rank(s) }))
    .filter(x => x.hits > 0)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 2)
    .map(x => x.s.species);
}

function findStrengths(team: TeamSet[], analysis: TeamAnalysis, rating: TeamRating | null, slow: SlowTest, lang: Lang): string[] {
  const strengths: string[] = [];
  // Tipi retti da almeno due membri (Coverage tipi della Difesa)
  const solid = (rating?.defense.coverageTypes.rows ?? []).filter(r => r.heldBy.length >= 2).map(r => r.type);
  if (solid.length) strengths.push(t(lang, 'coach.strength.handles', { types: list(solid.map(type => typeName(type, lang))) }));
  // Ruoli essenziali per l'archetipo del team, coperti
  const { levels, essentialMissing } = analysis.needs;
  const roles = LEVEL_KEYS.filter(key => levels[key] === 'essential' && !essentialMissing.includes(key)).map(need => needLabel(need, lang));
  if (roles.length) strengths.push(t(lang, 'coach.strength.roles', { roles: list(roles) }));
  const synergies = teamSynergies(team, slow, lang);
  if (synergies.length) strengths.push(t(lang, 'coach.strength.synergies', { list: synergies.join('; ') }));
  // Tipi coperti nel pacchetto dell'Offesa
  const covered = rating ? rating.offense.types.rows.length - rating.offense.types.holes.length : 0;
  if (covered >= STRONG_COVERAGE) strengths.push(t(lang, 'coach.strength.coverage', { n: covered }));
  return strengths;
}

/** Il tipo è scoperto in difesa: su un lato nessuno resta in piedi dopo due colpi (`weak` della Coverage tipi del voto). */
export const unheldType = (rating: TeamRating, type: string): boolean => rating.defense.coverageTypes.weak.includes(type);

/** `rating`: il voto del team (null se non si può dare): difesa, minacce e Trick Room si leggono da lì. */
export function findProblems(team: TeamSet[], format: Format, data: EngineData, analysis: TeamAnalysis, candidates: Suggestion[], lang: Lang, rating: TeamRating | null = rateTeam(team, data, lang)): CoachProblem[] {
  const serious: CoachProblem[] = [];
  const minor: CoachProblem[] = [];
  const doubles = isOneType(analysis.needs.rules);
  // La chiave non dipende dalla lingua né dai conteggi (2026-12-27): un cambio che sposta solo un numero non "risolve" il problema
  const add = (category: ProblemCategory, isSerious: boolean, text: string, fixes: string[], key: string, size?: number, subjects?: string[], { counts, members, moves }: Pick<CoachProblem, 'counts' | 'members' | 'moves'> = {}) =>
    (isSerious ? serious : minor).push({ severity: isSerious ? 'serious' : 'minor', category, text, fixes, key, ...(size === undefined ? {} : { size }), ...(subjects ? { subjects } : {}), ...(counts ? { counts } : {}), ...(members ? { members } : {}), ...(moves ? { moves } : {}) });

  // Difesa: la Coverage tipi del voto (chi regge il colpo più forte di quel tipo, coi danni veri). Solo i tipi che nessuno
  // regge: "coperto poco" (pochi lo reggono) non è più un problema (scelta di Simone, 2026-11-24: ne trovava
  // troppi; sui team da torneo 1,5 a team). Il voto non cambia
  // In doppio è un problema minore (2026-12-24, utente): il Buco in Difesa lì non è un malus
  for (const row of rating?.defense.coverageTypes.rows ?? []) {
    if (!unheldType(rating!, row.type)) continue;
    const text = t(lang, 'coach.problem.notHeld', { type: typeName(row.type, lang) });
    const fixes = fixesFor(candidates, s => Number(defensiveMultiplier(row.type as TypeName, s.set) < 1));
    add('defense', !doubles, text, fixes, `defense:${row.type}`, 100 - row.level, [row.type], { counts: { held: row.heldBy.length } });
  }

  const repeated = duplicateSpecies(team, format.formatId);
  for (const [index, set] of team.entries()) {
    const species = getSpecies(set.species);
    if (!species) continue;
    const forme = battleSpecies(set) ?? species;
    // Problema di regole di questo membro
    const rule = (kind: string, text: string, size?: number, moves?: string[]) => add('rules', true, text, [], `rules:${kind}:${battleName(set)}`, size, [battleName(set)], { moves });
    // Cose che il voto non accetta così: EV oltre il massimo (voto bloccato), forma senza il suo strumento (contata base)
    if (evTotal(set.evs) > EV_TOTAL) rule('ev', t(lang, 'coach.problem.evOver', { name: battleName(set), n: evTotal(set.evs) }));
    if (repeated.includes(index)) rule('duplicate', t(lang, 'coach.problem.duplicateSpecies', { name: battleName(set) }));
    const missing = missingFormeItem(set);
    if (missing) rule('forme', t(lang, 'coach.problem.formeItem', { name: missing.forme.name, item: gameName('item', missing.item, lang), base: missing.base.name }));
    if (!isSelectable(species) || !isLegalIn(forme, format)) {
      // Col motivo, come sulla carta del membro: tier troppo alto, bannato per nome o fuori dal Pokédex del formato
      const reason = isSelectable(species) ? illegalReason(forme, format) : null;
      const key = reason?.kind === 'tier' ? 'coach.problem.illegalTier' : reason?.kind === 'banned' ? 'coach.problem.illegalBanned'
        : reason?.kind === 'notInPokedex' ? 'coach.problem.illegalPokedex' : 'coach.problem.illegal';
      rule('species', t(lang, key, { species: battleName(set), format: formatLabel(format, lang) }));
    }
    else if (!withinGen(species, format)) rule('gen', t(lang, 'coach.problem.gen', { species: battleName(set), gen: format.genLimit }));
    // Mosse e abilità che il Pokémon non può avere (senza Custom Skillset)
    const illegal = illegalParts(set, format.genLimit, pokedexOf(format));
    if (illegal.moves.length) {
      rule('moves', `${battleName(set)}: ${t(lang, 'team.illegalMoves', { list: illegal.moves.map(m => gameName('move', m, lang)).join(', ') })}`, illegal.moves.length, illegal.moves);
    }
    if (illegal.ability) rule('ability', `${battleName(set)}: ${t(lang, 'team.illegalAbility', { name: gameName('ability', illegal.ability, lang) })}`);
    // Mosse, abilità e strumenti vietati dal formato (Shed Tail, Moody, King's Rock…)
    for (const { kind, text, n } of bannedEntries(set, format, lang)) rule(kind, `${battleName(set)}: ${text}`, n, kind === 'bannedMoves' ? bannedParts(set, format).moves : undefined);
  }

  const megas = team.filter(set => !missingFormeItem(set) && isMega(set));
  if (!format.allowMultipleMegas && megas.length > 1) {
    add('rules', true, t(lang, 'coach.problem.megas', { list: list(megas.map(battleName)), first: battleName(megas[0]) }), [], 'rules:megas');
  }

  // Si chiedono solo le voci essenziali per l'archetipo del team (uno stall non ha bisogno di attaccanti)
  const missing = analysis.needs.essentialMissing;
  if (missing.length) {
    add('roles', false, t(lang, 'coach.problem.missingRoles', { roles: list(missing.map(need => needLabel(need, lang))) }),
      fixesFor(candidates, s => missing.filter(need => keyRoles(need).some(role => s.facts.roles.filled.includes(role))).length), 'roles:essential', missing.length, [...missing]);
  }
  // Le voci importanti mancanti: una riga a parte, dopo quella degli essenziali (abbassano il voto, non sono un requisito)
  const important = analysis.needs.importantMissing;
  if (important.length) {
    add('roles', false, t(lang, 'coach.problem.missingImportantRoles', { roles: list(important.map(need => needLabel(need, lang))) }),
      fixesFor(candidates, s => important.filter(need => keyRoles(need).some(role => s.facts.roles.filled.includes(role))).length), 'roles:important', important.length, [...important]);
  }

  // Lo stesso team del voto: le mosse che non si possono usare (Choice, Assault Vest) non contano (2026-11-08)
  /** Le voci di un malus del voto: i problemi ne riusano testo e punti. */
  const penalties = (key: CatalogKey) => rating?.penalty.items.filter(i => i.catalog === key) ?? [];
  const usable = voteTeam(team, data.allowMultipleMegas).map(withUsableMoves);
  for (const item of penalties('weakMember')) add('roles', false, item.text, [], `roles:member:${item.parts?.member}`, undefined, undefined, { members: item.parts?.member ? [item.parts.member] : undefined });
  // Choice o Assault Vest con mosse di stato, Cristalli Z in più: lo stesso testo e gli stessi punti del malus del voto
  for (const item of penalties('lockedStatus')) {
    const who = item.parts?.member;
    const set = team.find(s => battleName(s) === who);
    add('redundancy', false, item.text, [], `redundancy:lockedStatus:${who}`, item.points, undefined, { members: who ? [who] : undefined, moves: set && lockedStatusMoves(set) });
  }
  for (const item of penalties('extraZ')) add('redundancy', false, item.text, [], `redundancy:${item.key}`, item.points);
  // Debolezza comune (più membri deboli a un tipo che nessuno resiste, dalla tabella dei tipi): lo stesso testo e gli
  // stessi punti del malus del voto, anche quando coi danni veri qualcuno regge il tipo (2026-11-09, controllo 2 punto 3.9).
  // Rimedi: i candidati che resistono al tipo
  for (const item of penalties('sharedWeak')) {
    const type = item.key!.slice('sharedWeak:'.length) as TypeName;
    add('redundancy', false, item.text, fixesFor(candidates, s => Number(defensiveMultiplier(type, s.set) < 1)), `redundancy:${item.key}`, item.points);
  }
  // Squilibrio degli attaccanti: nel voto lo dicono le voci Attaccante fisico / speciale dei Ruoli, solo a team finito
  // I punti crescono col conteggio: meno doppioni, problema ridotto
  for (const item of hazardDuplicates(usable, lang)) add('redundancy', false, item.text, [], `redundancy:${item.key}`, item.points, undefined, { members: item.members });
  // Conflitti e mosse indebolite si riconoscono dalla condizione, non da chi la porta.
  // Doppio: il meteo contro è un malus del voto (weatherSabotage), solo col meteo di un'abilità: un problema per ogni
  // membro che il voto conta, con lo stesso testo e gli stessi punti, al posto della nota delle mosse indebolite.
  // Senza voto (bloccato, es. EV oltre il massimo) resta la nota di sempre
  const sabotage = doubles && !!rating;
  for (const item of [...weatherClashes(usable, lang), ...(sabotage ? [] : weakenedMoveNotes(usable, lang))]) add('conditions', false, item.text, [], `conditions:${item.key}`, undefined, undefined, { members: item.members });
  if (sabotage) for (const item of penalties('weatherSabotage')) add('conditions', false, item.text, [], `conditions:${item.key}`, item.points, undefined, { members: item.members });

  // Trick Room in un team veloce: lo stesso testo del malus del voto. In singolo la Trick Room la giudica solo lui, non è mai
  // "inutilizzata" (2026-12-24)
  for (const item of penalties('trickRoomFast')) add('conditions', false, item.text, [], 'conditions:trickRoomFast', item.points, undefined, { members: item.members, moves: ['Trick Room'] });
  for (const issue of wastedEnablers(usable)) {
    add('conditions', false, t(lang, 'coach.problem.unused', { via: viaName(issue.via, lang), member: issue.member }),
      fixesFor(candidates, s => Number(usesCondition(s.set, issue.condition))),
      `conditions:unused:${issue.member}:${issue.via}`, undefined, undefined, { members: [issue.member] });
  }
  for (const issue of unmetBeneficiaries(usable)) {
    add('conditions', false, t(lang, 'coach.problem.unmet', { member: issue.member, via: viaName(issue.via, lang), condition: conditionLabel(issue.condition, lang) }),
      fixesFor(candidates, s => Number(enables(s.set).some(e => suppliesMissing(e.condition, issue.condition)))),
      `conditions:unmet:${issue.member}:${issue.via}`, undefined, undefined, { members: [issue.member] });
  }

  // Coverage: un tipo è coperto se almeno uno lo manda KO in due colpi, altrimenti è scoperto (grave se il tipo pesa).
  // Rimedi: i candidati col proprio set che ha una mossa super efficace contro il tipo (un'approssimazione, senza calcolo dei danni).
  // Cosa si risolve davvero lo dicono i voti dei cambi (problems.ts).
  const coverage = teamOffense(team.map(withUsableMoves), data).types;
  for (const type of coverage.holes) {
    const text = t(lang, 'coach.problem.uncovered', { type: typeName(type, lang) });
    add('coverage', analysis.typeWeights[type as TypeName] >= MIN_COVERAGE_WEIGHT, text,
      fixesFor(candidates, s => Number(superEffectiveMove(s.set, type as TypeName) !== null)), `coverage:${type}`, 2, [type]);
  }

  // Col Meta a sé (prova di sfondamento, rating.breakthrough) vale la sua regola, una sola in tutta l'app (2026-12-04,
  // utente): è un problema grave ogni minaccia "Senza risposta" (per fermarla perdi LOST_FOR_ZERO membri o più, la stessa
  // regola del malus). Le difficili con una risposta no: ci si arriva da "Chi la ferma?" del Matchup. Senza meta niente
  if (rating?.breakthrough) {
    for (const row of rating.breakthrough.rows) {
      if (!noAnswer(row)) continue;
      add('meta', true, t(lang, 'coach.problem.threatNone', { species: row.species }), [], `meta:${row.species}`, undefined, [row.species]);
    }
  }

  return [...serious, ...minor];
}

/** Mosse, abilità e strumento del set vietati dal formato, come testi. */
export const bannedTexts = (set: TeamSet, format: Format, lang: Lang = 'it'): string[] => bannedEntries(set, format, lang).map(x => x.text);
function bannedEntries(set: TeamSet, format: Format, lang: Lang): { kind: string; text: string; n?: number }[] {
  const banned = bannedParts(set, format);
  const where = formatLabel(format, lang);
  return [
    banned.moves.length ? { kind: 'bannedMoves', n: banned.moves.length, text: t(lang, 'team.bannedMoves', { list: banned.moves.map(m => gameName('move', m, lang)).join(', '), format: where }) } : null,
    banned.ability ? { kind: 'bannedAbility', text: t(lang, 'team.bannedAbility', { name: gameName('ability', banned.ability, lang), format: where }) } : null,
    banned.item ? { kind: 'bannedItem', text: t(lang, 'team.bannedItem', { name: gameName('item', banned.item, lang), format: where }) } : null,
  ].filter(x => x !== null);
}

/** Giudizio breve sul team, coerente col voto; un problema di regole lo porta sempre a "da rivedere". */
export function verdictFor(team: TeamSet[], problems: CoachProblem[], grade: string, lang: Lang): string {
  if (team.length < 6) return t(lang, 'coach.verdict.incomplete');
  if (problems.some(p => p.category === 'rules')) return t(lang, 'coach.verdict.review');
  return t(lang, grade === 'S' || grade === 'A' ? 'coach.verdict.solid' : grade === 'B' ? 'coach.verdict.good' : 'coach.verdict.review');
}

/** Voci del diff raggruppate per tipo: ruoli, "Forte contro X, Y", "Resistente a X, Y". */
/** I tipi in elenco; in italiano con la preposizione davanti ("a Fuoco", "ad Acqua"), in inglese senza. */
function typeList(list: string[], lang: Lang): { types: string } {
  const types = list.map(type => typeName(type, lang)).join(', ');
  return { types: lang === 'it' ? `${/^[aeiouàèéìòù]/i.test(types) ? 'ad' : 'a'} ${types}` : types };
}

function groupChanges(change: Contribution, gain: boolean, lang: Lang): string[] {
  return [
    ...change.roles.map(role => roleLabel(role, lang)),
    change.covers.length ? t(lang, gain ? 'diff.strong' : 'diff.notStrong', { types: change.covers.map(type => typeName(type, lang)).join(', ') }) : '',
    change.resists.length ? t(lang, gain ? 'diff.resists' : 'diff.notResists', typeList(change.resists, lang)) : '',
  ].filter(Boolean);
}

/** Cosa porta il sostituto e cosa perde il team, raggruppato per tipo. */
export const describeDiff = (diff: Diff, lang: Lang = 'it') => ({
  pros: groupChanges(diff.gains, true, lang),
  cons: [
    ...groupChanges(diff.losses, false, lang),
    ...(diff.lostResists.length ? [t(lang, 'diff.nobodyResists', typeList(diff.lostResists, lang))] : []),
  ],
});

/** Un pro o un contro con i punti di voto che vale (negativi per i contro). */
interface WeightedChange {
  text: string;
  points: number;
  /** L'area del voto che la voce muove. */
  area: ScoredArea;
  /** Solo fra i pro: la forma a segni per le caselle della lista (⚔️ tipi colpiti, 🛡️ tipi retti). */
  symbol?: ReasonSymbol;
  /** Una voce di Bonus/Malus (il pivot sfruttato) coi suoi punti fissi: non prende una quota dei punti dell'area. */
  bonus?: true;
}

/**
 * Pro e contro di un cambio, ognuno coi punti della sua area (ruoli → Ruoli, "Forte contro" → Offesa, resistenze → Difesa)
 * divisi fra le voci di quell'area dallo stesso lato; un pro in un'area che scende vale 0 (e un contro in una che sale).
 * Ordinati dal più pesante; a parità resta l'ordine di describeDiff.
 */
/** Di quanto deve muoversi la riga di un tipo nel voto perché "Forte contro X" o "Resiste a X" restino fra pro e contro. */
const TYPE_LINE_MIN = 5;

/**
 * Le voci di tipo del cambio (dalla tabella dei tipi) che il voto conferma coi danni veri: "Forte contro X" se l'Offesa
 * su X sale di almeno TYPE_LINE_MIN (scende, fra i contro), "Resiste a X" lo stesso con la Difesa, "Nessuno resiste più
 * a X" se dopo il cambio il voto dice che X non è retto. Senza voto le voci restano tutte (2026-11-09, controllo 2 punto 3.10).
 */
export function voteDiff(diff: Diff, shift: TypeShift | undefined): Diff {
  if (!shift) return diff;
  const up = (map: Record<string, number>) => (type: string) => (map[type] ?? 0) >= TYPE_LINE_MIN;
  const down = (map: Record<string, number>) => (type: string) => (map[type] ?? 0) <= -TYPE_LINE_MIN;
  const unheld = (type: string) => shift.weakAfter.includes(type);
  return {
    gains: { ...diff.gains, covers: diff.gains.covers.filter(up(shift.offense)), resists: diff.gains.resists.filter(up(shift.defense)) },
    losses: { ...diff.losses, covers: diff.losses.covers.filter(down(shift.offense)), resists: diff.losses.resists.filter(down(shift.defense)) },
    lostResists: diff.lostResists.filter(unheld),
  };
}

export function rankedChanges(given: Diff, gain: TeamGain | undefined, lang: Lang = 'it'): { pros: WeightedChange[]; cons: WeightedChange[] } {
  const diff = voteDiff(given, gain?.typeShift);
  const areaPoints = gain?.areaPoints;
  const side = (change: Contribution, gain: boolean, extra: { text: string; area: ScoredArea; fixed?: number }[] = []) => {
    const items: { text: string; area: ScoredArea; symbol?: ReasonSymbol; fixed?: number }[] = [
      ...change.roles.map(role => ({ text: roleLabel(role, lang), area: 'roles' as const })),
      ...(change.covers.length ? [{
        text: groupChanges({ roles: [], covers: change.covers, resists: [] }, gain, lang)[0], area: 'strength' as const,
        ...(gain && { symbol: { kind: 'coverage' as const, types: change.covers } }),
      }] : []),
      ...(change.resists.length ? [{
        text: groupChanges({ roles: [], covers: [], resists: change.resists }, gain, lang)[0], area: 'defense' as const,
        ...(gain && { symbol: { kind: 'defense' as const, immune: [], resists: change.resists } }),
      }] : []),
      ...extra,
    ];
    const count = (area: ScoredArea) => items.filter(i => i.area === area && i.fixed === undefined).length;
    return items
      .map(item => {
        if (item.fixed !== undefined) return { text: item.text, points: item.fixed, area: item.area, bonus: true as const };
        const total = areaPoints?.[item.area] ?? 0;
        const share = (gain ? Math.max(0, total) : Math.min(0, total)) / count(item.area);
        return { text: item.text, points: Math.round(share * 10) / 10 + 0, area: item.area, ...(item.symbol && { symbol: item.symbol }) };
      })
      .map((item, i) => ({ item, i }))
      .sort((a, b) => Math.abs(b.item.points) - Math.abs(a.item.points) || a.i - b.i)
      .map(({ item }) => item);
  };
  // Il bonus "Pivot sfruttato" guadagnato o perso col cambio: una voce col suo punto, fra i pro o fra i contro
  const pivot = (kind: 'gained' | 'lost') => (gain?.pivot === kind
    ? [{ text: t(lang, kind === 'gained' ? 'diff.pivotGained' : 'diff.pivotLost'), area: 'roles' as const, fixed: kind === 'gained' ? PIVOT_POINTS : -PIVOT_POINTS }]
    : []);
  return {
    pros: side(diff.gains, true, pivot('gained')),
    cons: side(diff.losses, false, [
      ...(diff.lostResists.length ? [{ text: t(lang, 'diff.nobodyResists', typeList(diff.lostResists, lang)), area: 'defense' as const }] : []),
      ...pivot('lost'),
      // I ruoli d'aiuto che il team perde: il voto non li misura (0 punti), ma il cambio scende in classifica (swapGuard.ts)
      ...(gain?.lostHelpers ?? []).map(key => ({ text: t(lang, 'diff.teamWithout', { role: needLabel(key, lang) }), area: 'roles' as const, fixed: 0 })),
    ]),
  };
}

export function coachTeam(team: TeamSet[], format: Format, data: EngineData, lang: Lang = 'it'): Coaching {
  if (team.length < 2) {
    return { verdict: t(lang, 'coach.addTwo'), teamType: null, strengths: [], problems: [] };
  }
  // Le regole del formato vengono dai dati: allineati al formato scelto
  if (data.formatId !== format.formatId) data = { ...data, formatId: format.formatId };
  const analysis = analyzeTeam(team, data);
  const rating = rateTeam(team, data, lang);
  const candidates = data.stats ? scoreCandidates(team, format, data) : [];
  const problems = findProblems(team, format, data, analysis, candidates, lang, rating);
  const slow = slowIn(team, data);
  return {
    verdict: verdictFor(team, problems.filter(p => p.category !== 'meta'), rating?.grade ?? 'D', lang),
    teamType: teamArchetype(team, analysis.needs.rules, slow),
    strengths: findStrengths(team, analysis, rating, slow, lang),
    problems,
  };
}
