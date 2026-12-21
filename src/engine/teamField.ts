import type { FieldCondition } from './damage';
import type { EngineData } from './data';
import { battleAbility, toID } from './dex';
import { hitRules } from './formatRules';
import type { TeamSet } from './sets';
import { enables } from './synergy';

/** I turni che giocano l'Offesa (offensePlan.ts) e la Difesa (defensePlan.ts): i primi tre. */
export const TURNS = 3;

/** Quanto passa del danno con lo schermo: metà in singolo, due terzi in doppio (2732/4096). */
export const SCREEN_CUT = { singles: 0.5, doubles: 2732 / 4096 };

/** Gli schermi che il membro mette davvero, uno a turno: [Reflect, Light Screen, Aurora Veil] (l'ultimo solo con la neve del team). */
function screenMoves(set: TeamSet, team: TeamSet[]): { reflect: boolean; light: boolean; veil: boolean } {
  const has = (id: string) => set.moves.some(m => toID(m) === id);
  const veil = has('auroraveil') && conditionsOf(set, team).all.includes('snow');
  return { reflect: !veil && has('reflect'), light: !veil && has('lightscreen'), veil };
}

/** Quanti dei tre turni il membro passa a mettere gli schermi: uno per schermo (Aurora Veil copre tutti e due i lati). */
export function screenTurns(set: TeamSet, team: TeamSet[]): number {
  const { reflect, light, veil } = screenMoves(set, team);
  return veil ? 1 : Number(reflect) + Number(light);
}

/** Gli schermi addosso al membro: per ogni ordine in cui si possono mettere, lato per lato (fisico, speciale) in quali turni ci sono. */
export type ScreenPlan = [physical: boolean[], special: boolean[]];

/**
 * Gli schermi del team nei tre turni del membro (2026-12-22, regola dell'utente). Quelli di un compagno sono già su quando
 * entra: valgono al primo turno, in tutti e tre con Light Clay (come il meteo con la roccia). Chi li mette ci passa i
 * primi turni, uno per schermo: il primo lo copre dal colpo dopo (con Prankster già da quello), il secondo un turno più tardi.
 * In doppio il compagno è in campo insieme e li mette mentre si gioca: valgono per lui come per chi li mette.
 * Con due schermi non si sa quale viene prima: tornano i due ordini. Vuoto senza schermi.
 */
export function screenPlans(set: TeamSet, team: TeamSet[], data: EngineData): ScreenPlan[] {
  const doubles = !!hitRules(data).doubles;
  const setters = team.map(member => ({ member, ...screenMoves(member, team) })).filter(s => s.reflect || s.light || s.veil);
  if (!setters.length) return [];
  const orders = setters.some(s => s.reflect && s.light) ? [0, 1] : [0];
  return orders.map(first => {
    const plan: ScreenPlan = [Array(TURNS).fill(false), Array(TURNS).fill(false)];
    for (const { member, reflect, light, veil } of setters) {
      const live = doubles || member === set;
      const start = toID(battleAbility(member)) === 'prankster' ? 0 : 1;
      [reflect || veil, light || veil].forEach((on, side) => {
        if (!on) return;
        const from = start + (reflect && light && side !== first ? 1 : 0);
        for (let turn = 0; turn < TURNS; turn++) {
          if (live ? turn >= from : turn === 0 || toID(member.item) === 'lightclay') plan[side][turn] = true;
        }
      });
    }
    return plan;
  });
}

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
