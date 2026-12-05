import { GRADES, type TeamRating } from '../engine/rating';
import { t as translate, type Lang } from '../i18n';

export type LowKey = 'strength' | 'defense' | 'speed';

/** Un'area del voto bassa (C o D) a team completo. `light`: nel tipo del team pesa meno della sua parte uguale del voto. */
export interface LowArea { key: LowKey; label: string; grade: 'C' | 'D'; light: boolean }

/**
 * Un'area pesa poco quando nel tipo del team vale meno della sua parte uguale del voto (un terzo; un quarto col Meta) (la Velocità in un Balance o in uno Stall,
 * la Difesa in un Hyper Offense): bassa lì non è un problema da sistemare, e lo si dice invece del semplice "in media".
 */
export const weighsLittle = (rating: TeamRating, key: LowKey): boolean => {
  // La parte uguale fra le aree che contano: un terzo, un quarto col Meta a sé
  const counted = Object.values(rating.weights).filter(w => (w ?? 0) > 0).length || 3;
  return (rating.weights[key] ?? 0) < 1 / counted - 1e-6;
};

/** Le aree basse (C, D) del voto a team completo, nell'ordine del voto; le aree che non contano (peso 0) no. */
export function lowAreas(rating: TeamRating | null, members: number): LowArea[] {
  if (!rating || members < 6) return [];
  const out: LowArea[] = [];
  for (const area of rating.areas) {
    if ((area.key !== 'strength' && area.key !== 'defense' && area.key !== 'speed') || area.value === null || area.inactive) continue;
    const grade = GRADES.find(g => area.value! >= g.min)?.grade;
    if (grade === 'C' || grade === 'D') out.push({ key: area.key, label: area.label, grade, light: weighsLittle(rating, area.key) });
  }
  return out;
}

/**
 * La riga corta che spiega le aree basse che non sono un problema: "Velocità bassa: in un Balance pesa poco" quando
 * tutte pesano poco nel tipo del team, se no "Velocità bassa in media". null senza aree basse.
 * `light`: la riga rassicura (tutte pesano poco) e va in tono neutro; se no chiede di alzare il voto e resta gialla.
 */
export function lowAreasLine(rating: TeamRating, lows: LowArea[], lang: Lang): { text: string; light: boolean } | null {
  if (!lows.length) return null;
  const list = lows.map(l => l.label).join(', ');
  const one = lows.length === 1;
  if (lows.every(l => l.light)) {
    return { text: translate(lang, one ? 'area.low.lightOne' : 'area.low.lightMany', { list, type: translate(lang, `archetype.${rating.teamType}`) }), light: true };
  }
  return { text: translate(lang, one ? 'area.low.averageOne' : 'area.low.averageMany', { list }), light: false };
}
