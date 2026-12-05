import { chipHelps, duelLog, type BreakStep, type DuelLog, type MemberRole, type MemberRoleRow, type RouteOption } from '../../engine/breakthrough';
import type { T } from '../AreaDetail';
import { elide, roleIn } from './roleText';

/**
 * "Chi c'è prima" di chi la chiude (2026-12-01, utente, mockup chiarezza A): le carte delle alternative per farlo entrare
 * (pivot, chip damage, un membro qualsiasi, chi porta il campo, nessuno), la frase "Cosa fare" della carta scelta e la
 * frase d'uso delle tessere. I numeri vengono dalle strade del motore (route.options) e dai diari (duelLog).
 */
export type ShownKind = 'pivot' | 'chip' | 'any' | 'field' | 'direct';
export interface ShownOption {
  kind: ShownKind; option: RouteOption;
  /** La più economica fra quelle vere (il membro qualsiasi non conta nel voto): scelta all'apertura. */
  best: boolean;
  /** Chi c'è prima (null: nessuno, o un membro qualsiasi) e chi la chiude. */
  by: string | null; closer: string;
  /** Quanti membri vanno KO; la vita che resta a chi la chiude. */
  kos: number; hp: number;
  /** La mossa di chi c'è prima (il pivot, o l'attacco del chip) e quanta vita le toglie. */
  move: string | null; dealt: number;
}
type LogOf = (step: BreakStep) => DuelLog | null;
const pct = (fraction: number) => Math.round(Math.max(0, Math.min(1, fraction)) * 100);

/** La mossa e il danno di chi c'è prima: il pivot (la mossa con cui esce) o i suoi attacchi. */
function moveOf(step: BreakStep, log: DuelLog | null): { move: string | null; dealt: number } {
  const events = log?.events ?? [];
  const mine = events.filter(e => e.kind === 'move' && e.side === 'me' && e.damage > 0);
  const dealt = mine.reduce((n, e) => n + (e.kind === 'move' ? e.damage : 0), 0);
  if (step.result === 'pivot') {
    const out = [...events].reverse().find(e => e.kind === 'field' && e.side === 'me');
    return { move: out && out.kind === 'field' ? out.move || null : null, dealt };
  }
  const last = mine[mine.length - 1];
  return { move: last && last.kind === 'move' ? last.move : null, dealt };
}

/** Le carte, dalla più economica: un sacrificio il cui danno non serve è un membro qualsiasi (una carta sola). */
export function shownOptions(options: RouteOption[], roles: MemberRoleRow[], logOf: LogOf = duelLog): ShownOption[] {
  const shown: ShownOption[] = [];
  for (const option of [...options].sort((a, b) => a.lost - b.lost)) {
    const steps = option.steps;
    const closer = steps[steps.length - 1], prev = steps[steps.length - 2];
    if (!closer) continue;
    const kind: ShownKind = option.kind === 'sacrifice'
      ? (chipHelps(prev, closer, roles.find(r => r.species === closer.species)) ? 'chip' : 'any') : option.kind;
    if (shown.some(o => o.kind === kind)) continue;
    const named = kind !== 'any' && kind !== 'direct' && !!prev;
    const { move, dealt } = named ? moveOf(prev, logOf(prev)) : { move: null, dealt: 0 };
    shown.push({ kind, option, best: false, by: named ? prev.species : null, closer: closer.species, kos: steps.filter(s => s.result === 'ko').length, hp: closer.hp, move, dealt });
  }
  const best = shown.find(o => o.kind !== 'any');
  if (best) best.best = true;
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
  const fell = step?.result === 'ko' ? moveOf(step, logOf(step)).dealt : null;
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
