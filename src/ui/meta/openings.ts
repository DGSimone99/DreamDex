import { chipHelps, type BreakStep, type DuelLog, type MemberRole, type MemberRoleRow, type RouteOption } from '../../engine/breakthrough';
import type { T } from '../AreaDetail';
import { elide, roleIn } from './roleText';

/**
 * "Chi c'è prima" di chi la chiude (2026-12-01, utente, mockup chiarezza A): le carte delle alternative per farlo entrare
 * (pivot, chip damage, un membro qualsiasi, chi porta il campo, nessuno) e la frase d'uso di ogni membro. I numeri vengono dalle strade del motore (route.options) e dai diari (duelLog).
 */
export type ShownKind = 'pivot' | 'chip' | 'any' | 'field' | 'direct';
interface ShownOption { kind: ShownKind; option: RouteOption }
type LogOf = (step: BreakStep) => DuelLog | null;
const pct = (fraction: number) => Math.round(Math.max(0, Math.min(1, fraction)) * 100);

/** Quanta vita le toglie il membro coi suoi attacchi nel passo. */
const dealtIn = (log: DuelLog | null) => (log?.events ?? []).reduce((n, e) => n + (e.kind === 'move' && e.side === 'me' && e.damage > 0 ? e.damage : 0), 0);

/** Le carte, dalla più economica: un sacrificio il cui danno non serve è un membro qualsiasi (una carta sola). */
export function shownOptions(options: RouteOption[], roles: MemberRoleRow[]): ShownOption[] {
  const shown: ShownOption[] = [];
  for (const option of [...options].sort((a, b) => a.lost - b.lost)) {
    const steps = option.steps;
    const closer = steps[steps.length - 1], prev = steps[steps.length - 2];
    if (!closer) continue;
    const kind: ShownKind = option.kind === 'sacrifice'
      ? (chipHelps(prev, closer, roles.find(r => r.species === closer.species)) ? 'chip' : 'any') : option.kind;
    if (shown.some(o => o.kind === kind)) continue;
    shown.push({ kind, option });
  }
  return shown;
}

/** Chi la chiude senza farsi toccare (nessun colpo della minaccia su di lui, rocce a parte). */
const untouched = (step: BreakStep, logOf: LogOf) => {
  const log = logOf(step);
  return !!log && !log.events.some(e => e.kind === 'move' && e.side === 'foe' && e.damage > 0);
};
/** Il ruolo mostrato sulla tessera: i ruoli del motore, più Pivot e il Check che nel piano lavora da Revenge (mostrato come Revenge: conta il ruolo in quel piano, 2026-12-02 utente). */
export type ShownRole = MemberRole | 'pivot' | 'checkRevenge';

/** La vita che resta a un Check da solo: sotto il colpo se lì la batte, se no entrando gratis. */
const checkHp = (m: MemberRoleRow) => (!m.facts.onHit.dies && m.facts.onHit.kills ? m.facts.onHit.hp : m.facts.free.hp);

/** La frase d'uso della tessera (al posto della riga corta), col ruolo nella giocata mostrata. */
export function useLine(member: MemberRoleRow, steps: BreakStep[], roles: MemberRoleRow[], logOf: LogOf, t: T): { role: ShownRole; text: string } {
  const at = steps.findIndex(s => s.species === member.species);
  const step = at >= 0 ? steps[at] : undefined;
  if (step?.result === 'pivot') return { role: 'pivot', text: t('meta.use.pivot') };
  const role = roleIn(member, steps, roles);
  // Chi cade nel piano: quanto le toglie lì (non da solo, dove magari entrava gratis e la batteva)
  const fell = step?.result === 'ko' ? dealtIn(logOf(step)) : null;
  if (role === 'chip' && step) {
    const dealt = fell ?? Math.max(member.facts.onHit.dealt, member.facts.free.dealt);
    return { role, text: elide(t('meta.use.chip', { dealt: pct(dealt) })) };
  }
  // Dopo il chip la finisce senza farsi toccare: da Check diventa Revenge
  if (member.role === 'check' && step?.result === 'closes' && steps[at - 1]?.result === 'ko' && untouched(step, logOf)) {
    return { role: 'checkRevenge', text: elide(t('meta.use.checkRevenge', { hp: pct(checkHp(member)) })) };
  }
  switch (role) {
    case 'check': return { role, text: elide(t('meta.use.check', { hp: pct(checkHp(member)) })) };
    case 'avoid': {
      const dealt = fell ?? Math.max(member.facts.onHit.dealt, member.facts.free.dealt);
      return { role, text: elide(dealt < 0.05 ? t('meta.use.avoid') : t('meta.use.avoidDealt', { dealt: pct(dealt) })) };
    }
    default: return { role, text: t(`meta.use.${role}`) };
  }
}
