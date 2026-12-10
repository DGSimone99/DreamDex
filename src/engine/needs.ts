import { teamArchetype, type Archetype } from './archetype';
import { battleAbility, battleName, toID } from './dex';
import { roleLabel } from './roles';
import { isOneType, rulesOf, type FormatRules } from './formatRules';
import type { EngineData } from './data';
import type { TeamSet } from './sets';
import { combineChances, creditedValues, measuredSubRoles, primaryFamily, type PrimaryFamily, type SubRole, type SubRoleValues } from './subRoles';
import { GROUP_ROLES, isGroupKey, LEVEL_KEYS, levelFor, rolesTypeOf, SECOND_KEYS, type Level, type LevelKey } from './roleLevels';
import { t, type Lang } from '../i18n';

/**
 * Ciò di cui un team ha bisogno: una voce della tabella dei livelli (un sotto-ruolo, o "attacker" = un attaccante qualunque).
 * Priorità e controllo velocità non sono bisogni: li misura l'area Velocità.
 */
export type Need = LevelKey;

/** Pesi dei livelli per i candidati: essenziale, importante, minore. */
export const ESSENTIAL = 1;
export const USEFUL = 0.4;
/** Un ruolo minore conta poco: averlo aggiunge, non averlo toglie appena. */
export const NOT_REQUIRED = 0.15;
export const LEVEL_WEIGHT: Record<Level, number> = { essential: ESSENTIAL, important: USEFUL, minor: NOT_REQUIRED, ignored: 0 };

/** Sotto il valore di team 0,5 la voce manca (stessa soglia con cui un membro "ha" un sotto-ruolo, rolesList). */
export const MISSING_BELOW = 0.5;

export interface TeamNeeds {
  /** Archetipo con cui si giudicano i ruoli: quello del team completo, "balance" per un team incompleto. */
  archetype: Archetype;
  /** Livello di ogni voce per l'archetipo, con l'interruttore applicato. */
  levels: Record<LevelKey, Level>;
  /** Valore del team per voce: il migliore dei membri ("attacker": il miglior sotto-ruolo d'Attacco). */
  values: Record<LevelKey, number>;
  /** Voci essenziali e importanti che mancano (valore del team sotto MISSING_BELOW), nell'ordine della tabella. */
  essentialMissing: LevelKey[];
  importantMissing: LevelKey[];
  /** I sotto-ruoli che coprirebbero le voci mancanti (per il punteggio dei candidati). */
  missingRoles: SubRole[];
  /** Valori misurati di ogni membro, nell'ordine del team (grezzi, per la scheda). */
  members: SubRoleValues[];
  /** Famiglia principale di ogni membro fra Attacco e muri (null se non ha nessuna delle due). */
  primary: (PrimaryFamily | null)[];
  /** Valori di ogni membro col credito del secondario per l'archetipo: da questi vengono i valori di team. */
  credited: SubRoleValues[];
  /** Regole del formato con cui sono stati riconosciuti i ruoli (per giudicare allo stesso modo i candidati). */
  rules: FormatRules;
  /**
   * I membri che non soffrono le trappole, quando sono loro a coprire il Controllo Hazard (hazardProofCover): vuoto se
   * un membro le toglie già o se la regola non vale.
   */
  hazardProof: { species: string; source: string }[];
  /** Doppio: chi porta il Campo Psichico quando è lui a coprire Fake Out (psychicTerrainSetters); vuoto altrimenti. */
  psychicTerrain: { species: string; source: string }[];
}

/**
 * Controllo Hazard senza chi toglie le trappole (2026-11-28, utente): in un team di 6 la voce è coperta se almeno
 * HAZARD_PROOF_MEMBERS membri non le soffrono (Heavy-Duty Boots o Magic Guard). I team da torneo senza controllo ne
 * portano più degli altri (1,8 contro 1,3 a team): il malus scende dall'11% al 4% dei team da torneo, e resta al 20–25%
 * dei team peggiori (era 30%). Con 3 membri cambiava poco (8%).
 */
export const HAZARD_PROOF_MEMBERS = 2;
/** Perché il membro non soffre le trappole (lo strumento o l'abilità), o null. */
export const hazardProofSource = (set: TeamSet): string | null =>
  (toID(set.item) === 'heavydutyboots' ? 'Heavy-Duty Boots' : toID(battleAbility(set)) === 'magicguard' ? 'Magic Guard' : null);
/** I membri che coprono il Controllo Hazard al posto di chi toglie le trappole: solo team di 6 con almeno HAZARD_PROOF_MEMBERS. */
/**
 * Doppio (2026-12-08, utente): il Campo Psichico blocca le mosse con priorità sui Pokémon a terra, Fake Out compreso.
 * Chi lo porta (Psychic Surge o la mossa Psychic Terrain) copre la voce Fake Out: sul banco Gen 9 Doubles OU +0,2,
 * su National Dex Doubles +0,5 (Indeedee-F, Tapu Lele, Hatterene in Trick Room non usano Fake Out).
 */
export function psychicTerrainSetters(team: TeamSet[]): TeamNeeds['psychicTerrain'] {
  return team.flatMap(set => {
    const source = toID(battleAbility(set)) === 'psychicsurge' ? 'Psychic Surge' : set.moves.some(m => toID(m) === 'psychicterrain') ? 'Psychic Terrain' : null;
    return source ? [{ species: battleName(set), source }] : [];
  });
}
function hazardProofCover(team: TeamSet[]): TeamNeeds['hazardProof'] {
  if (team.length !== 6) return [];
  const proof = team.flatMap(set => { const source = hazardProofSource(set); return source ? [{ species: battleName(set), source }] : []; });
  return proof.length >= HAZARD_PROOF_MEMBERS ? proof : [];
}

/** Archetipo con cui giudicare i ruoli del team. */
export function needsArchetype(team: TeamSet[], rules: FormatRules): Archetype {
  return teamArchetype(team, rules)?.archetype ?? 'balance';
}

/** I sotto-ruoli dietro una voce: i gruppi degli attaccanti (almeno uno Sweeper, un Wallbreaker, un fisico, uno speciale) o il sotto-ruolo stesso. */
export const keyRoles = (key: LevelKey): SubRole[] => (isGroupKey(key) ? GROUP_ROLES[key] : [key]);

/** Valore di una voce per un membro (o un candidato): il miglior sotto-ruolo dietro la voce. */
export const keyValue = (v: SubRoleValues, key: LevelKey): number => Math.max(0, ...keyRoles(key).map(r => v[r] ?? 0));

/** Le voci che si sommano fra i membri come probabilità invece di prendere il migliore: solo il DoT (2026-11-20, utente). */
export const isSummedKey = (key: LevelKey): boolean => key === 'dot';

/**
 * Chi copre una voce: i membri col valore misurato (col credito del secondario) almeno MISSING_BELOW, come i bisogni.
 * Per il DoT, se nessuno basta da solo ma la somma copre la voce, tutti quelli che ci contribuiscono (insieme).
 */
export const ownersOf = (team: TeamSet[], needs: Pick<TeamNeeds, 'credited' | 'members'> & Partial<Pick<TeamNeeds, 'hazardProof' | 'psychicTerrain'>>, need: Need): string[] => {
  const value = (i: number) => keyValue(needs.credited[i] ?? needs.members[i] ?? {}, need);
  let owners = team.filter((_, i) => value(i) >= MISSING_BELOW).map(set => battleName(set));
  if (!owners.length && isSummedKey(need) && combineChances(team.map((_, i) => value(i))) >= MISSING_BELOW) {
    owners = team.filter((_, i) => value(i) > 0).map(set => battleName(set));
  }
  // Controllo Hazard coperto da chi non soffre le trappole (hazardProofCover)
  if (!owners.length && need === 'removal' && needs.hazardProof?.length) owners = needs.hazardProof.map(p => p.species);
  // Fake Out coperto dal Campo Psichico (doppio)
  if (!owners.length && need === 'fakeOut' && needs.psychicTerrain?.length) owners = needs.psychicTerrain.map(p => p.species);
  // Il secondo attaccante (e in doppio i due con Protect o con la priorità) c'è solo con almeno due membri
  return SECOND_KEYS.has(need) && owners.length < 2 ? [] : owners;
};

/** Valore di team di una voce: il migliore dei membri; per le voci da due membri (SECOND_KEYS) il secondo migliore; il DoT sommato. */
export const teamValue = (credited: SubRoleValues[], key: LevelKey): number => {
  const all = credited.map(m => keyValue(m, key)).sort((a, b) => b - a);
  if (isSummedKey(key)) return combineChances(all);
  return Math.max(0, (SECOND_KEYS.has(key) ? all[1] : all[0]) ?? 0);
};

/** Valore della voce col candidato in più (per i punteggi): il migliore dei due, o la somma per il DoT. */
export const withCandidateValue = (key: LevelKey, current: number, candidate: number): number =>
  (isSummedKey(key) ? combineChances([current, candidate]) : Math.max(current, candidate));

/** `forced`: livelli e credito dei ruoli secondo quel tipo di team invece di quello riconosciuto. */
export function teamNeeds(team: TeamSet[], data: EngineData, members?: SubRoleValues[], forced?: Archetype): TeamNeeds {
  const rules = rulesOf(data);
  const archetype = forced ?? needsArchetype(team, rules);
  const measured = members ?? team.map(set => measuredSubRoles(set, team, data));
  // I ruoli chiesti: in National Dex OU lo Stall chiede quelli del Semi-stall (rolesTypeOf), tranne gli attaccanti (levelFor)
  const judged = rolesTypeOf(archetype, rules.typeRule);
  const levels = Object.fromEntries(LEVEL_KEYS.map(k => [k, levelFor(archetype, k, rules.typeRule)])) as Record<LevelKey, Level>;
  // Il secondario conta secondo l'archetipo (stall 0, semi-stall metà, altrimenti pieno); i grezzi restano in `members`
  const primary = team.map((set, i) => primaryFamily(set, measured[i] ?? {}));
  const credited = team.map((_, i) => creditedValues(measured[i] ?? {}, primary[i], judged));
  const values = Object.fromEntries(LEVEL_KEYS.map(k => [k, teamValue(credited, k)])) as Record<LevelKey, number>;
  // Senza chi toglie le trappole, il Controllo Hazard lo coprono i membri che non le soffrono
  const hazardProof = values.removal < MISSING_BELOW ? hazardProofCover(team) : [];
  if (hazardProof.length) values.removal = 1;
  // Doppio: senza Fake Out, chi porta il Campo Psichico copre la voce (psychicTerrainSetters)
  const psychicTerrain = isOneType(rules) && values.fakeOut < MISSING_BELOW ? psychicTerrainSetters(team) : [];
  if (psychicTerrain.length) values.fakeOut = 1;
  const missing = (level: Level) => LEVEL_KEYS.filter(k => levels[k] === level && values[k] < MISSING_BELOW);
  const essentialMissing = missing('essential');
  const importantMissing = missing('important');
  // Lo squilibrio fra attaccanti fisici e speciali lo dicono le righe "Attaccante fisico" e "Attaccante speciale", col
  // livello del tipo di team (2026-11-05: tolto il malus a parte "un solo stile", che contava due volte la stessa mancanza)
  return {
    archetype, levels, values, essentialMissing, importantMissing,
    missingRoles: [...new Set([...essentialMissing, ...importantMissing].flatMap(keyRoles))],
    members: measured, primary, credited,
    rules, hazardProof, psychicTerrain,
  };
}

/** Nome del bisogno: i sotto-ruoli col loro nome, "Sweeper", "Wallbreaker", "Attaccante fisico" / "Attaccante speciale" per i gruppi. */
export function needLabel(need: Need, lang: Lang = 'it'): string {
  return isGroupKey(need) ? t(lang, `need.${need}`) : roleLabel(need, lang);
}

/** Cosa fa un ruolo o un gruppo in una frase ("Attacca e cambia: il compagno entra al sicuro"), per i fumetti accanto al nome. */
export function needBrief(need: Need, lang: Lang = 'it'): string {
  return t(lang, `roleBrief.${need}`);
}
