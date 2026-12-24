import { battleAbility, battleName, battleSpecies, dex, getMove, isDefined, toID } from './dex';
import type { TeamSet } from './sets';
import type { EngineData } from './data';
import { statsEntry } from './stats';
import type { SlowTest } from './trickRoom';
import { t, type Lang } from '../i18n';
import { anyGameName } from '../i18n/game';
import { attackingMoves, defensiveMultiplier, type TypeName } from './types';

export type Condition =
  | 'sun' | 'rain' | 'sand' | 'snow'
  | 'electricterrain' | 'psychicterrain' | 'grassyterrain' | 'mistyterrain'
  | 'trickroom';

/** Quello che manca a un membro: una condizione precisa, o un meteo o un campo qualunque (Weather Ball, Terrain Pulse). */
type MissingCondition = Condition | 'weather' | 'terrain';

/** Come la condizione compare nelle frasi: "il team non porta il sole". */
export const conditionLabel = (condition: MissingCondition, lang: Lang = 'it'): string => t(lang, `condition.${condition}`);

/** Nome della condizione nei menu: "Sole", "Campo Erboso". */
export const conditionName = (condition: Condition, lang: Lang = 'it'): string => t(lang, `conditionName.${condition}`);

interface Rule {
  enablerAbilities: string[];
  enablerMoves: string[];
  benefitAbilities: string[];
  benefitMoves: string[];
}

const RULES: Record<Condition, Rule> = {
  sun: {
    enablerAbilities: ['drought', 'orichalcumpulse', 'desolateland'],
    enablerMoves: ['sunnyday'],
    benefitAbilities: ['chlorophyll', 'solarpower', 'protosynthesis', 'flowergift', 'harvest'],
    benefitMoves: ['solarbeam', 'solarblade', 'weatherball', 'hydrosteam'],
  },
  rain: {
    enablerAbilities: ['drizzle', 'primordialsea'],
    enablerMoves: ['raindance'],
    benefitAbilities: ['swiftswim', 'raindish', 'dryskin', 'hydration'],
    benefitMoves: ['thunder', 'hurricane', 'weatherball', 'electroshot'],
  },
  sand: {
    enablerAbilities: ['sandstream'],
    enablerMoves: ['sandstorm'],
    benefitAbilities: ['sandrush', 'sandforce'],
    benefitMoves: ['weatherball'],
  },
  snow: {
    enablerAbilities: ['snowwarning'],
    enablerMoves: ['snowscape', 'chillyreception'],
    benefitAbilities: ['slushrush', 'icebody'],
    benefitMoves: ['blizzard', 'auroraveil', 'weatherball'],
  },
  electricterrain: {
    enablerAbilities: ['electricsurge', 'hadronengine'],
    enablerMoves: ['electricterrain'],
    benefitAbilities: ['quarkdrive', 'surgesurfer'],
    benefitMoves: ['risingvoltage', 'terrainpulse'],
  },
  psychicterrain: {
    enablerAbilities: ['psychicsurge'],
    enablerMoves: ['psychicterrain'],
    benefitAbilities: [],
    benefitMoves: ['expandingforce', 'terrainpulse'],
  },
  grassyterrain: {
    enablerAbilities: ['grassysurge'],
    enablerMoves: ['grassyterrain'],
    benefitAbilities: [],
    benefitMoves: ['grassyglide', 'terrainpulse'],
  },
  mistyterrain: {
    enablerAbilities: ['mistysurge'],
    enablerMoves: ['mistyterrain'],
    benefitAbilities: [],
    benefitMoves: ['mistyexplosion', 'terrainpulse'],
  },
  trickroom: {
    enablerAbilities: [],
    enablerMoves: ['trickroom'],
    benefitAbilities: [],
    benefitMoves: [],
  },
};

export const CONDITIONS = Object.keys(RULES) as Condition[];

/** Come si sfrutta Trick Room: chi è lento lo dice trickRoom.ts. */
const SLOW = 'Velocità bassa';

/** Come si attiva o si sfrutta una condizione, nella lingua data: abilità, mossa o "velocità bassa". */
export const viaName = (via: string, lang: Lang = 'it'): string => (via === SLOW ? t(lang, 'synergy.slow') : anyGameName(via, lang));

/** Mosse che sfruttano qualunque meteo o campo: non bastano da sole a dire "manca la condizione". */
const GENERIC_MOVES = new Set(['weatherball', 'terrainpulse']);
/** Abilità Paradox: il meteo/campo è un bonus, funzionano anche senza (Booster Energy o nessun boost). */
export const PARADOX = new Set(['protosynthesis', 'quarkdrive']);
/** Abilità passive che il meteo accende ma di cui il Pokémon non ha bisogno (Manaphy con Hydration): sinergia sì, dipendenza no. */
const PASSIVE_ABILITIES = new Set(['hydration', 'raindish', 'dryskin', 'icebody', 'harvest']);
/** Mosse a due turni che la Power Herb fa partire subito: con lo strumento non dipendono dal sole. */
const POWER_HERB_MOVES = new Set(['solarbeam', 'solarblade', 'meteorbeam', 'electroshot']);
/** Abilitatori che potenziano chi li ha (Attacco o Attacco Speciale col proprio meteo/campo): sfruttano da sé la condizione. */
const SELF_BOOST_ENABLERS = new Set(['orichalcumpulse', 'hadronengine']);
/** Mosse che il meteo o il campo migliorano ma che funzionano bene anche senza (precisione, carica, potenza): sinergia sì, dipendenza no. Misty Explosion fa 100 anche senza campo: si usa per sacrificarsi. */
const OPTIONAL_MOVES = new Set(['hurricane', 'thunder', 'electroshot', 'blizzard', 'mistyexplosion']);
/** Meteo che fa danno agli avversari a ogni turno: è sempre sfruttato. */
const CHIP: Condition[] = ['sand'];
/** Meteo primordiale: dura solo finché chi lo porta è in campo (non tocca i compagni, che entrano dopo). */
export const PRIMAL = new Set(['desolateland', 'primordialsea']);
/** Abilitatori "di passaggio": la condizione è un effetto secondario (Chilly Reception serve a cambiare). */
const INCIDENTAL = new Set(['chillyreception']);
const isPrimal = (link: ConditionLink) => PRIMAL.has(toID(link.via));
const isIncidental = (link: ConditionLink) => INCIDENTAL.has(toID(link.via));
/**
 * Campo portato da un'abilità (Misty Surge di Tapu Fini): non è una scelta e aiuta comunque tutto il team
 * (niente stati, niente priorità, cure, niente sonno), anche senza compagni che lo sfruttino.
 */
const isTerrainAbility = (link: ConditionLink) =>
  link.condition.endsWith('terrain') && dex.abilities.get(link.via).exists;

interface ConditionLink {
  condition: Condition;
  via: string;
}

const nameOf = (id: string) => getMove(id)?.name ?? id;

/** Abilità e mosse (id) che portano o sfruttano la condizione. */
export function conditionTools(condition: Condition): Rule {
  return RULES[condition];
}

// I set non si modificano mai (ogni cambio ne crea uno nuovo): il risultato si tiene per oggetto. Chi lo riceve non lo cambia
const enablesCache = new WeakMap<TeamSet, ConditionLink[]>();
export function enables(set: TeamSet): ConditionLink[] {
  let links = enablesCache.get(set);
  if (!links) { links = findEnables(set); enablesCache.set(set, links); }
  return links;
}

function findEnables(set: TeamSet): ConditionLink[] {
  const ability = battleAbility(set);
  const moveIds = set.moves.map(toID);
  const links: ConditionLink[] = [];
  for (const condition of CONDITIONS) {
    const rule = RULES[condition];
    if (rule.enablerAbilities.includes(toID(ability))) links.push({ condition, via: ability });
    else {
      const move = moveIds.find(id => rule.enablerMoves.includes(id));
      if (move) links.push({ condition, via: nameOf(move) });
    }
  }
  return links;
}

/**
 * Il Seme di ogni campo (2026-11-13): senza il suo campo non fa niente, col campo alza una difesa e accende Unburden
 * (Hawlucha con Psychic Seed). Chi lo tiene dipende dal campo come chi ha una mossa che lo sfrutta.
 */
const TERRAIN_SEEDS: Partial<Record<Condition, string>> = {
  electricterrain: 'electricseed', psychicterrain: 'psychicseed', grassyterrain: 'grassyseed', mistyterrain: 'mistyseed',
};

export function benefits(set: TeamSet): ConditionLink[] {
  const ability = battleAbility(set);
  const moveIds = set.moves.map(toID);
  const item = toID(set.item);
  const links: ConditionLink[] = [];
  for (const condition of CONDITIONS) {
    const rule = RULES[condition];
    if (rule.benefitAbilities.includes(toID(ability))) links.push({ condition, via: ability });
    else {
      const move = moveIds.find(id => rule.benefitMoves.includes(id));
      if (move) links.push({ condition, via: nameOf(move) });
      else if (item && TERRAIN_SEEDS[condition] === item) links.push({ condition, via: dex.items.get(item).name });
    }
  }
  return links;
}

/** Come `benefits`, più Trick Room per chi è un attaccante lento (`slow`: la regola di trickRoom.ts). */
export const benefitsOf = (set: TeamSet, slow: SlowTest): ConditionLink[] =>
  (slow(set) ? [...benefits(set), { condition: 'trickroom', via: SLOW }] : benefits(set));

interface MechanicalLink {
  text: string;
  /** "Abilita Venusaur", "Abilitato da Ninetales": la forma breve. */
  short: string;
  /** Per le caselle della lista: 🔗 + il membro legato. */
  symbol: { kind: 'link'; species: string };
}

/** Legami meccanici tra un candidato e i membri: chi lo abilita e chi abilita lui. */
export function mechanicalLinks(candidate: TeamSet, team: TeamSet[], slow: SlowTest, lang: Lang = 'it'): MechanicalLink[] {
  const links: MechanicalLink[] = [];
  // Weather Ball e Terrain Pulse funzionano con qualunque meteo/campo: non bastano per un legame
  const specific = (set: TeamSet) => benefitsOf(set, slow).filter(b => !GENERIC_MOVES.has(toID(b.via)));
  const candidateBenefits = specific(candidate);
  for (const member of team) {
    const enabler = enables(member).find(e => candidateBenefits.some(b => b.condition === e.condition));
    if (enabler) {
      const benefit = candidateBenefits.find(b => b.condition === enabler.condition)!;
      links.push({
        text: t(lang, 'synergy.enabledBy', { member: battleName(member), via: viaName(enabler.via, lang), benefit: viaName(benefit.via, lang) }),
        short: t(lang, 'synergy.enabledBy.short', { member: battleName(member) }),
        symbol: { kind: 'link', species: battleName(member) },
      });
    }
  }
  const candidateEnables = enables(candidate);
  for (const member of team) {
    const memberBenefits = specific(member);
    const enabler = candidateEnables.find(e => memberBenefits.some(b => b.condition === e.condition));
    if (enabler) {
      const benefit = memberBenefits.find(b => b.condition === enabler.condition)!;
      links.push({
        text: t(lang, 'synergy.enables', { member: battleName(member), via: viaName(enabler.via, lang), benefit: viaName(benefit.via, lang) }),
        short: t(lang, 'synergy.enables.short', { member: battleName(member) }),
        symbol: { kind: 'link', species: battleName(member) },
      });
    }
  }
  return links;
}

interface TeamConditionIssue {
  member: string;
  condition: Condition;
  via: string;
}

/** Tipo di mossa potenziato dalla condizione (il sole potenzia Fire, la pioggia Water…). */
const BOOSTED_TYPE: Partial<Record<Condition, TypeName>> = {
  sun: 'Fire', rain: 'Water', electricterrain: 'Electric', psychicterrain: 'Psychic', grassyterrain: 'Grass',
};

/** Sabbia e neve rinforzano le difese dei tipi Roccia (Dif. Sp.) e Ghiaccio (Dif.). */
const DEFENDED_TYPE: Partial<Record<Condition, string>> = { sand: 'Rock', snow: 'Ice' };

/** L'abilitatore sfrutta da sé la condizione (mosse potenziate, difese, Weather Ball, Solar Beam). */
function boostsItself(set: TeamSet, condition: Condition): boolean {
  if (benefits(set).some(b => b.condition === condition)) return true;
  if (SELF_BOOST_ENABLERS.has(toID(battleAbility(set)))) return true;
  const defended = DEFENDED_TYPE[condition];
  if (defended && ((battleSpecies(set)?.types ?? []) as readonly string[]).includes(defended)) return true;
  const boosted = BOOSTED_TYPE[condition];
  return !!boosted && attackingMoves(set).some(m => m.type === boosted);
}

/**
 * Chi sfrutta davvero una condizione, per il malus "non usata". Il bonus "usata" dal 2026-12-24 è più stretto
 * (needsCondition e gainsFromCondition), quindi i due non scattano mai insieme (2026-11-08: prima il
 * bonus contava anche Weather Ball e le abilità Paradox, e i due potevano scattare insieme sullo stesso meteo). Non contano
 * Weather Ball e Terrain Pulse (vanno con qualunque meteo o campo) né un Paradox con la Booster Energy (non gli serve).
 * 2026-11-13: nei campi conta anche chi attacca a terra col tipo che il campo potenzia (Psico nel Campo Psichico, ×1,3):
 * prima il Campo Psichico aveva solo Expanding Force e un team costruito sul campo non prendeva il bonus. Solo qui, non
 * in `benefits`: un attaccante Psico senza il campo non ne dipende (niente malus "condizione mancante").
 */
export function usesCondition(set: TeamSet, condition: Condition): boolean {
  if (needsCondition(set, condition)) return true;
  const boosted = condition.endsWith('terrain') ? BOOSTED_TYPE[condition] : undefined;
  return !!boosted && grounded(set) && attackingMoves(set).some(m => m.type === boosted);
}

/** Ha bisogno della condizione: un'abilità, una mossa o il Seme del campo (non Weather Ball e Terrain Pulse); per Trick Room vedi trickRoom.ts. */
export function needsCondition(set: TeamSet, condition: Condition): boolean {
  // Con la Booster l'abilità Paradox non conta, le mosse sì (Walking Wake con Hydro Steam sfrutta il sole)
  const booster = toID(set.item) === 'boosterenergy' && PARADOX.has(toID(battleAbility(set)));
  return benefits(booster ? { ...set, ability: '' } : set).some(b => b.condition === condition && !GENERIC_MOVES.has(toID(b.via)));
}

/** Ci guadagna: ne ha bisogno, o attacca con una mossa del suo tipo che la condizione potenzia (a terra, nei campi). */
export function gainsFromCondition(set: TeamSet, condition: Condition): boolean {
  if (needsCondition(set, condition)) return true;
  const boosted = BOOSTED_TYPE[condition];
  if (!boosted || !((battleSpecies(set)?.types ?? []) as readonly string[]).includes(boosted)) return false;
  return (!condition.endsWith('terrain') || grounded(set)) && attackingMoves(set).some(m => m.type === boosted);
}

/** A terra per i campi: niente tipo Volante, Levitate o Air Balloon. */
export function grounded(set: TeamSet): boolean {
  const types = (battleSpecies(set)?.types ?? []) as readonly string[];
  return !types.includes('Flying') && toID(battleAbility(set)) !== 'levitate' && toID(set.item) !== 'airballoon';
}

/** Il membro porta la condizione per il team (non Chilly Reception, che serve a cambiare, né un meteo primordiale). */
export const teamEnabler = (link: ConditionLink): boolean => !isPrimal(link) && !isIncidental(link);

/** Membri che portano un meteo o un campo che nessuno sfrutta, nemmeno loro stessi. Trick Room no: la giudica "Troppo veloci per la Room". */
export function unusedEnablers(team: TeamSet[]): TeamConditionIssue[] {
  return team.flatMap(member => {
    const usedByOthers = new Set(CONDITIONS.filter(c => team.some(o => o !== member && usesCondition(o, c))));
    return enables(member)
      .filter(e => e.condition !== 'trickroom' && teamEnabler(e) && !isTerrainAbility(e))
      .filter(e => !usedByOthers.has(e.condition) && !CHIP.includes(e.condition) && !boostsItself(member, e.condition))
      .map(e => ({ member: battleName(member), ...e }));
  });
}

/**
 * Gli attivatori a vuoto da segnalare. In singolo (2026-12-24, utente) non quelli il cui meteo (o campo) è già in uno
 * Scontro di climi: il problema è uno solo e si paga una volta
 * (Pelipper con Barraskewda, e Sunny Day su un compagno).
 */
export function wastedEnablers(team: TeamSet[], doubles: boolean): TeamConditionIssue[] {
  const unused = unusedEnablers(team);
  if (doubles || !unused.length) return unused;
  const clashes = new Set(conditionConflicts(team).map(c => c.kind));
  return unused.filter(({ condition }) => !(isWeather(condition) && clashes.has('meteo')) && !(TERRAINS.includes(condition) && clashes.has('campi')));
}

interface UnmetIssue {
  member: string;
  condition: MissingCondition;
  via: string;
}

/** La condizione portata è quella che manca, o una qualunque del genere che manca. */
export const suppliesMissing = (condition: Condition, missing: MissingCondition): boolean =>
  missing === 'weather' ? WEATHERS.includes(condition) : missing === 'terrain' ? TERRAINS.includes(condition) : condition === missing;

/**
 * Membri che dipendono da una condizione che nessuno nel team porta.
 * 2026-12-24 (utente), solo in singolo:
 * - una Mega con Sand Force non dipende dalla sabbia (Garchomp, Steelix): l'abilità arriva con la Mega, non si sceglie, e
 *   alza solo il danno. In ladder Mega Garchomp senza sabbia vince quanto ci si aspetta. Mega Swampert (Swift Swim) resta;
 * - Weather Ball senza nessun meteo nel team, e Terrain Pulse senza nessun campo, sono mosse Normali da 50: contano, se il
 *   membro non ha già un'altra condizione mancante (Venusaur con Chlorophyll e Weather Ball: un malus solo).
 */
export function unmetBeneficiaries(team: TeamSet[], doubles = false): UnmetIssue[] {
  const available = new Set(team.flatMap(enables).map(e => e.condition));
  return team.flatMap(member => {
    const unmet = unmetNeeds(member, available)
      .filter(b => doubles || !(toID(b.via) === 'sandforce' && battleSpecies(member)?.isMega));
    const missing = unmet.length || doubles ? unmet : uselessGenericMoves(member, available);
    return missing.map(b => ({ member: battleName(member), ...b }));
  });
}

/** Weather Ball senza nessun meteo nel team, Terrain Pulse senza nessun campo. */
function uselessGenericMoves(member: TeamSet, available: Set<Condition>): { condition: MissingCondition; via: string }[] {
  const ids = member.moves.map(toID);
  return ([['weatherball', 'weather'], ['terrainpulse', 'terrain']] as const)
    .filter(([id, missing]) => ids.includes(id) && ![...available].some(c => suppliesMissing(c, missing)))
    .map(([id, missing]) => ({ condition: missing, via: nameOf(id) }));
}

/** Le condizioni precise di cui il membro ha bisogno e che mancano. */
const unmetNeeds = (member: TeamSet, available: Set<Condition>): ConditionLink[] =>
  benefits(member)
    .filter(b => !available.has(b.condition))
    .filter(b => !GENERIC_MOVES.has(toID(b.via)))
    .filter(b => !PARADOX.has(toID(b.via)) && !OPTIONAL_MOVES.has(toID(b.via)) && !PASSIVE_ABILITIES.has(toID(b.via)))
    .filter(b => !(POWER_HERB_MOVES.has(toID(b.via)) && toID(member.item) === 'powerherb'))
    // Col cristallo Z del suo tipo la mossa a due turni parte subito (Heatran con Grassium Z e Solar Beam: Bloom Doom)
    .filter(b => !(POWER_HERB_MOVES.has(toID(b.via)) && !!getMove(b.via) && dex.items.get(member.item).zMoveType === getMove(b.via)!.type));

/** Sinergie già attive nel team, una riga per abilitatore: "Ninetales (Drought) → Leafeon (Chlorophyll)". */
export function teamSynergies(team: TeamSet[], slow: SlowTest, lang: Lang = 'it'): string[] {
  const lines: string[] = [];
  for (const member of team) {
    for (const enabler of enables(member)) {
      const beneficiaries = team
        .filter(other => other !== member)
        .map(other => ({
          other,
          benefit: benefitsOf(other, slow).find(b => b.condition === enabler.condition && !GENERIC_MOVES.has(toID(b.via))),
        }))
        .filter(x => x.benefit)
        .map(x => `${battleName(x.other)} (${viaName(x.benefit!.via, lang)})`);
      if (beneficiaries.length) lines.push(`${battleName(member)} (${viaName(enabler.via, lang)}) → ${beneficiaries.join(', ')}`);
    }
  }
  return lines;
}

/** Condizioni che dimezzano i danni di un tipo: il sole Water, la pioggia Fire, i campi su chi tocca terra. */
const MITIGATIONS: Partial<Record<Condition, { type: TypeName; groundedOnly: boolean }>> = {
  sun: { type: 'Water', groundedOnly: false },
  rain: { type: 'Fire', groundedOnly: false },
  grassyterrain: { type: 'Ground', groundedOnly: true },
  mistyterrain: { type: 'Dragon', groundedOnly: true },
};

export interface WeatherMitigation {
  condition: Condition;
  /** Chi porta la condizione, es. "Ninetales (Drought)". */
  source: string;
  type: TypeName;
  members: { species: string; from: number; to: number }[];
}

/** Debolezze del team smorzate dal meteo o dal campo che il team stesso porta. */
export function weatherMitigations(team: TeamSet[]): WeatherMitigation[] {
  const seen = new Set<Condition>();
  return team.flatMap(enabler => enables(enabler).map(e => {
    const effect = MITIGATIONS[e.condition];
    if (!effect || seen.has(e.condition)) return null;
    seen.add(e.condition);
    const members = team
      .filter(m => !isPrimal(e) || m === enabler)
      .filter(m => !effect.groundedOnly || grounded(m))
      .map(m => ({ species: battleName(m), from: defensiveMultiplier(effect.type, m) }))
      .filter(m => m.from > 1)
      .map(m => ({ ...m, to: m.from / 2 }));
    return members.length ? { condition: e.condition, source: `${battleName(enabler)} (${e.via})`, type: effect.type, members } : null;
  })).filter(isDefined);
}

export const WEATHERS: Condition[] = ['sun', 'rain', 'sand', 'snow'];
export const isWeather = (c: Condition): boolean => WEATHERS.includes(c);
const TERRAINS: Condition[] = ['electricterrain', 'psychicterrain', 'grassyterrain', 'mistyterrain'];

interface ConditionConflict {
  kind: 'meteo' | 'campi';
  /** Chi porta le condizioni in conflitto, es. "Ninetales (Drought)". */
  setters: string[];
}

/**
 * Meteo (o campi) diversi nello stesso team si sovrascrivono a vicenda. È un conflitto solo se qualcuno nel team
 * sfrutta una delle condizioni (Swift Swim, Hurricane, Solar Beam…): due meteo automatici che si annullano senza
 * nessuno che ne dipenda (Kyogre + Koraidon) sono una scelta normale, non un errore (2026-10-30).
 */
export function conditionConflicts(team: TeamSet[], lang: Lang = 'it'): ConditionConflict[] {
  const groups: [ConditionConflict['kind'], Condition[]][] = [['meteo', WEATHERS], ['campi', TERRAINS]];
  const used = new Set(team.flatMap(benefits).filter(b => !GENERIC_MOVES.has(toID(b.via))).map(b => b.condition));
  return groups.flatMap(([kind, group]) => {
    const setters = team.flatMap(member =>
      enables(member)
        .filter(e => group.includes(e.condition) && !isIncidental(e))
        .map(e => ({ condition: e.condition, primal: isPrimal(e), label: `${battleName(member)} (${viaName(e.via, lang)})` })));
    // Due meteo primordiali non si incontrano mai (ognuno sparisce quando esce chi lo porta)
    const clash = setters.some(a => setters.some(b => a.condition !== b.condition && !(a.primal && b.primal)));
    const dependent = setters.some(s => used.has(s.condition));
    return clash && dependent ? [{ kind, setters: setters.map(s => s.label) }] : [];
  });
}

/** Il sole dimezza le mosse Water, la pioggia le Fire (Hydro Steam fa eccezione). */
const WEAKENED_TYPE: Partial<Record<Condition, TypeName>> = { sun: 'Water', rain: 'Fire' };

interface WeakenedMove {
  condition: Condition;
  setter: string;
  member: string;
  type: TypeName;
  /** Vero se le mosse indebolite sono del tipo del membro (STAB). */
  stab: boolean;
  /** Solo da `sabotagedMembers`: il set non ha la mossa, ma è fra le più usate di quel Pokémon. */
  usual?: boolean;
}

/**
 * Membri le cui mosse sono indebolite dal meteo portato dal team stesso. Chi porta un altro meteo (Groudon con
 * Kyogre nel team) non conta: quando è in campo ha il suo.
 */
export function weakenedMoves(team: TeamSet[]): WeakenedMove[] {
  return weakenedBy(team, (member, type) => attackingMoves(member).some(m => m.type === type && toID(m.name) !== 'hydrosteam'));
}

/** Quota d'uso da cui una mossa è "fra le più usate" di un Pokémon nel formato (scelta di taratura, 2026-11-21). */
export const SABOTAGE_USAGE = 0.3;

/**
 * Doppio: i membri sabotati dal meteo del team (malus del voto, rating.ts). Come `weakenedMoves`, più chi non ha la
 * mossa nel set ma ha, fra le mosse usate da almeno SABOTAGE_USAGE nelle statistiche del formato, un attacco del tipo
 * indebolito (non Hydro Steam): togliere la mossa dal set non deve togliere il malus. Un membro una volta sola.
 * Senza statistiche (o col meta spento) vale solo la mossa nel set.
 */
export function sabotagedMembers(team: TeamSet[], data: EngineData): WeakenedMove[] {
  const stats = data.stats && !data.ignoreMeta ? data.stats : null;
  const usual = (member: TeamSet, type: TypeName): boolean => {
    const entry = statsEntry(stats, battleName(member)) ?? statsEntry(stats, member.species);
    return Object.entries(entry?.moves ?? {}).some(([name, share]) => {
      const move = getMove(name);
      return share >= SABOTAGE_USAGE && !!move && move.category !== 'Status' && move.type === type && move.id !== 'hydrosteam';
    });
  };
  const own = (member: TeamSet, type: TypeName) => attackingMoves(member).some(m => m.type === type && toID(m.name) !== 'hydrosteam');
  const seen = new Set<string>();
  const byName = new Map(team.map(member => [battleName(member), member]));
  return weakenedBy(team, (member, type) => own(member, type) || usual(member, type))
    .filter(w => (seen.has(w.member) ? false : (seen.add(w.member), true)))
    .map(w => { const member = byName.get(w.member); return member && !own(member, w.type) ? { ...w, usual: true } : w; });
}

/** I membri che il meteo del team indebolisce, secondo `hit` (il membro ha un attacco del tipo dimezzato). */
function weakenedBy(team: TeamSet[], hit: (member: TeamSet, type: TypeName) => boolean): WeakenedMove[] {
  const seen = new Set<Condition>();
  const result: WeakenedMove[] = [];
  for (const setter of team) {
    for (const e of enables(setter)) {
      const type = WEAKENED_TYPE[e.condition];
      if (!type || seen.has(e.condition)) continue;
      seen.add(e.condition);
      for (const member of team) {
        if (isPrimal(e) && member !== setter) continue;
        if (enables(member).some(own => WEATHERS.includes(own.condition) && own.condition !== e.condition)) continue;
        if (!hit(member, type)) continue;
        const stab = ((battleSpecies(member)?.types ?? []) as readonly string[]).includes(type);
        result.push({ condition: e.condition, setter: battleName(setter), member: battleName(member), type, stab });
      }
    }
  }
  return result;
}

interface NeededCondition {
  condition: Condition;
  beneficiaries: { species: string; via: string }[];
}

/**
 * Condizioni portate da team[index] di cui altri membri hanno davvero bisogno
 * (es. il sole di Ninetales per il Chlorophyll di Leafeon). Weather Ball, Terrain Pulse
 * e i Paradox non contano: funzionano anche senza.
 */
export function neededConditions(team: TeamSet[], index: number, slow: SlowTest): NeededCondition[] {
  const others = team.filter((_, i) => i !== index);
  // Se un altro membro porta già la condizione (anche chi ne beneficia, come Charizard Mega Y con Drought), non dipende da questo
  const kept = new Set(others.flatMap(member => enables(member).map(e => e.condition)));
  return enables(team[index])
    .filter(e => !kept.has(e.condition))
    .map(e => ({
      condition: e.condition,
      beneficiaries: others.flatMap(member => {
        const benefit = benefitsOf(member, slow).find(b =>
          b.condition === e.condition && !GENERIC_MOVES.has(toID(b.via)) && !PARADOX.has(toID(b.via)));
        return benefit ? [{ species: battleName(member), via: benefit.via }] : [];
      }),
    }))
    .filter(n => n.beneficiaries.length > 0);
}

/** Vero se il set porta tutte le condizioni richieste. */
export function providesAll(set: TeamSet, needed: NeededCondition[]): boolean {
  const provided = new Set(enables(set).map(e => e.condition));
  return needed.every(n => provided.has(n.condition));
}

/**
 * Il set va contro il meteo `weather`: ne porta un altro, o ha un'abilità che dipende da un altro meteo
 * (Swift Swim in un team neve). Protosynthesis e Quark Drive no: funzionano con la Booster Energy.
 */
export function opposesWeather(set: TeamSet, weather: Condition): boolean {
  if (!WEATHERS.includes(weather)) return false;
  const ability = toID(battleAbility(set));
  return enables(set).some(e => WEATHERS.includes(e.condition) && e.condition !== weather)
    || benefits(set).some(b => WEATHERS.includes(b.condition) && b.condition !== weather && toID(b.via) === ability && !PARADOX.has(ability));
}

/** Setter del team il cui meteo (o campo) è diverso da quello che porterebbe il candidato. */
export function clashesWith(candidate: TeamSet, team: TeamSet[], lang: Lang = 'it'): string[] {
  const groups = [WEATHERS, TERRAINS];
  const result: string[] = [];
  for (const own of enables(candidate)) {
    const group = groups.find(g => g.includes(own.condition));
    if (!group) continue;
    for (const member of team) {
      for (const other of enables(member)) {
        if (group.includes(other.condition) && other.condition !== own.condition) {
          result.push(`${battleName(member)} (${viaName(other.via, lang)})`);
        }
      }
    }
  }
  return [...new Set(result)];
}
