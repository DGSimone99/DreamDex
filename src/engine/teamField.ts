import type { FieldCondition } from './damage';
import type { EngineData } from './data';
import { battleAbility, toID } from './dex';
import { hitRules } from './formatRules';
import type { TeamSet } from './sets';
import { enables } from './synergy';

/** I turni che giocano l'Offesa (offensePlan.ts) e la Difesa (defensePlan.ts): i primi tre. */
export const TURNS = 3;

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
export function extendedField(team: TeamSet[]): FieldCondition[] {
  return (Object.keys(EXTENDER) as FieldCondition[]).filter(c => team.some(member => toID(member.item) === EXTENDER[c]
    && enables(member).some(l => l.condition === c)));
}
const WEATHERS: FieldCondition[] = ['sun', 'rain', 'sand', 'snow'];
export const isWeather = (c: FieldCondition) => WEATHERS.includes(c);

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

/**
 * Il campo di ogni turno, per ogni campo che il team può dare al membro. Regola dell'utente: il meteo o il terreno di un
 * compagno vale al primo turno, anche dopo se chi lo porta ha la roccia (Heat Rock…, Terrain Extender), perché prima
 * deve uscire. In doppio sono in campo insieme: vale in tutti i turni anche senza roccia. Quello del membro vale sempre.
 */
export function turnFields(set: TeamSet, team: TeamSet[], data: EngineData): FieldCondition[][][] {
  const { own, all } = conditionsOf(set, team);
  const extended = extendedField(team), doubles = !!hitRules(data).doubles;
  const lasting = (c: FieldCondition) => doubles || own.includes(c) || extended.includes(c);
  return activeFields(own, all).map(first => [first, ...Array<FieldCondition[]>(TURNS - 1).fill(first.filter(lasting))]);
}
