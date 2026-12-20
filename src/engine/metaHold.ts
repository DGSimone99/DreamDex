import { metaThreats } from './attackers';
import { usesMeta } from './analysis';
import { ownConditions } from './coverage';
import { bestHit, FIRST_HIT_ABILITIES, FIRST_HIT_SHARE, hasZMove, recordingHits, setKey, type FieldCondition } from './damage';
import type { EngineData } from './data';
import { battleAbility, getMove, toID } from './dex';
import { hitRules } from './formatRules';
import { teraAllowedIn } from './formats';
import { ONE_USE_SHARE } from './offense';
import type { TeamSet } from './sets';
import { firstHitShare } from './sustain';
import { conditionsOf, fieldCombos } from './teamField';

/**
 * Quanto un membro regge i colpi veri del meta. Non entra nel voto della Difesa (lì contano i tipi, defense.ts): serve al
 * bonus dei legami pivot (pivotBonus.ts), per dire chi è robusto e chi è fragile.
 */

/** Il credito su un colpo: pieno se regge 4 colpi o più (sotto un terzo dei PS), metà se ne regge 3 (sotto la metà). */
export const holdCredit = (x: number): number => (x < 1 / 3 ? 1 : x < 1 / 2 ? 0.5 : 0);

/**
 * Gli schermi del team (2026-11-13): Reflect dimezza i colpi fisici, Light Screen gli speciali, Aurora Veil tutti e due
 * (solo se il team porta la neve). Durano 5 turni, 8 con Light Clay, e una partita National Dex OU ne dura in media 27
 * (games.json, 3000 partite): contano per quella quota, come il setup conta per la sua. Prima la Difesa li ignorava e un
 * team con gli schermi era giudicato come se non li avesse (in Ruoli valevano solo +1).
 */
export const SCREEN_SHARE = 5 / 27;
export const SCREEN_SHARE_CLAY = 8 / 27;
/** Quanto toglie uno schermo attivo al colpo: la metà. */
const SCREEN_CUT = 0.5;
const SNOW_MOVES = new Set(['snowscape', 'chillyreception']);
interface TeamScreens { physical: number; special: number }
/** La quota di partita in cui i colpi fisici e speciali arrivano dimezzati: lo schermo migliore che il team porta. */
export function teamScreens(team: TeamSet[]): TeamScreens {
  const snow = team.some(set => toID(battleAbility(set)) === 'snowwarning' || set.moves.some(m => SNOW_MOVES.has(toID(m))));
  const out = { physical: 0, special: 0 };
  for (const set of team) {
    const ids = set.moves.map(toID);
    const share = toID(set.item) === 'lightclay' ? SCREEN_SHARE_CLAY : SCREEN_SHARE;
    const veil = snow && ids.includes('auroraveil');
    if (veil || ids.includes('reflect')) out.physical = Math.max(out.physical, share);
    if (veil || ids.includes('lightscreen')) out.special = Math.max(out.special, share);
  }
  return out;
}
/** Il fattore sul danno ricevuto: 1 senza schermi, meno con (la metà del danno per la quota di partita coperta). */
const screenFactor = (screens: TeamScreens, category: 'Physical' | 'Special' | string): number =>
  1 - SCREEN_CUT * (category === 'Physical' ? screens.physical : category === 'Special' ? screens.special : 0);

/**
 * Il danno atteso del colpo migliore di una minaccia su un membro. Il meteo della minaccia è sempre il suo; quello del
 * team, dove la minaccia non ne porta uno, vale metà (con più combinazioni possibili, la loro media). Tera e mossa Z della
 * minaccia a un quarto, gli schermi del team dal lato della mossa.
 */
function threatDamage(threat: TeamSet, member: TeamSet, data: EngineData, teamField: FieldCondition[], firstHit: number, screens: TeamScreens): number {
  const own = ownConditions(threat);
  const incoming = { incoming: true, firstHitShare: firstHit, ...hitRules(data) };
  const on = (conditions: FieldCondition[], oneUse: { tera?: boolean; z?: boolean } = {}) => bestHit(threat, member, { conditions, ...oneUse, ...incoming });
  const base = on(own);
  if (!base) return 0;
  const once = [teraAllowedIn(data.formatId) && threat.teraType ? on(own, { tera: true }) : null, hasZMove(threat) ? on(own, { z: true }) : null];
  // Tera e mossa Z: il guadagno sul campo della minaccia, uguale anche col meteo del team (un calcolo in meno per campo)
  const oneUse = ONE_USE_SHARE * Math.max(0, ...once.map(h => (h ? h.expected - base.expected : 0)));
  const combos = fieldCombos(own, teamField);
  const expected = combos.length
    ? 0.5 * base.expected + 0.5 * combos.reduce((acc, c) => acc + (on(c)?.expected ?? 0), 0) / combos.length
    : base.expected;
  return screenFactor(screens, getMove(base.move)?.category ?? 'Status') * (expected + oneUse);
}

const cache = new Map<string, number>();
const LIMIT = 5000;

/**
 * Quota (0–100, pesata per uso) delle minacce del meta che il membro regge; null senza meta. Per contenuto del set, formato e
 * meta: le mosse contano solo per la quota del primo colpo, un set che cambia solo le mosse riusa i calcoli.
 */
export function metaHoldOf(member: TeamSet, data: EngineData, team: TeamSet[] = [member]): number | null {
  const threats = metaThreats(data);
  if (!threats.length) return null;
  const teamField = conditionsOf(member, team).all;
  const firstHit = FIRST_HIT_ABILITIES.has(toID(battleAbility(member))) ? firstHitShare(member, team) : FIRST_HIT_SHARE;
  const screens = teamScreens(team);
  const key = `${setKey({ ...member, moves: [] })}|${data.formatId ?? 'ou'}|${usesMeta(data)}|${teamField.join()}|${firstHit}|${screens.physical}|${screens.special}`;
  const found = cache.get(key);
  if (found !== undefined && !recordingHits()) return found;
  if (cache.size >= LIMIT) cache.clear();
  const value = Math.round(100 * threats.reduce((acc, { set, weight }) =>
    acc + weight * holdCredit(Math.min(1, threatDamage(set, member, data, teamField, firstHit, screens))), 0));
  cache.set(key, value);
  return value;
}
