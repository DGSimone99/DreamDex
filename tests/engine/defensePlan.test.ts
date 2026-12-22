import { describe, expect, it } from 'vitest';
import { holdPlay, type HoldInput } from '../../src/engine/defensePlan';
import { TURNS } from '../../src/engine/teamField';

/** Un membro che prende sempre lo stesso colpo, senza cure né danze. */
const member = (damage: number, { heal = 0, tick = 0, ...extra }: Partial<HoldInput> & { heal?: number; tick?: number } = {}): HoldInput => ({
  turns: Array.from({ length: TURNS }, () => ({ field: [], heal, tick })), hasDance: false, hit: () => damage, berry: 0, healUses: 2, ...extra,
});

describe('holdPlay: la vita che resta in media nei tre turni della Difesa', () => {
  it('senza cure: la media della vita a fine turno, 0 da KO', () => {
    expect(TURNS).toBe(3);
    expect(holdPlay(member(1))).toEqual({ credit: 0, ko: 1 });
    expect(holdPlay(member(0))).toEqual({ credit: 1, ko: 4 });
    expect(holdPlay(member(0.2)).credit).toBeCloseTo((0.8 + 0.6 + 0.4) / 3, 9);
    expect(holdPlay(member(0.4)).credit).toBeCloseTo((0.6 + 0.2) / 3, 9);
    expect(holdPlay(member(0.5)).credit).toBeCloseTo(0.5 / 3, 9);
    expect([0.2, 0.4, 0.5, 1].map(d => holdPlay(member(d)).ko)).toEqual([4, 3, 2, 1]);
  });

  it('la mossa di cura dopo il colpo, al primo e al secondo turno', () => {
    const heal = 0.5;
    // 0,6 + 0,5 = 1 → 0,6 + 0,5 = 1 → 0,6
    expect(holdPlay(member(0.4, { heal })).credit).toBeCloseTo((1 + 1 + 0.6) / 3, 9);
    // Rest una volta: meglio al secondo turno (1 → 0,6)
    expect(holdPlay(member(0.4, { heal: 1, healUses: 1 })).credit).toBeCloseTo((0.6 + 1 + 0.6) / 3, 9);
    // Le perdite di fine turno dopo la cura: 0,6 + 0,5 − 0,1 = 0,9 → 0,5 + 0,5 − 0,1 = 0,9 → 0,4
    expect(holdPlay(member(0.4, { heal, tick: -0.1 })).credit).toBeCloseTo((0.9 + 0.9 + 0.4) / 3, 9);
    // Chi cadrebbe in due colpi si salva curandosi subito
    expect(holdPlay(member(0.5, { heal })).credit).toBeCloseTo((1 + 1 + 0.5) / 3, 9);
    // La fascia è quella senza cure
    expect(holdPlay(member(0.4, { heal })).ko).toBe(3);
  });

  it('Wish si usa al primo turno e cura alla fine del secondo', () => {
    // 0,6 → 0,2 + 0,5 = 0,7 → 0,3
    expect(holdPlay(member(0.4, { wish: 0.5 })).credit).toBeCloseTo((0.6 + 0.7 + 0.3) / 3, 9);
    // Chi cade prima non la riceve; la fascia resta quella senza cure
    expect(holdPlay(member(0.5, { wish: 0.5 })).credit).toBeCloseTo(0.5 / 3, 9);
    expect(holdPlay(member(0.4, { wish: 0.5 })).ko).toBe(3);
    // Il primo turno speso per uno schermo non lascia spazio a Wish
    const busy = member(0.4, { wish: 0.5 });
    busy.turns[0].busy = true;
    expect(holdPlay(busy).credit).toBeCloseTo((0.6 + 0.2) / 3, 9);
  });

  it('Regenerator cura alla fine del terzo turno, solo chi è ancora in piedi', () => {
    expect(holdPlay(member(0.3, { regen: 1 / 3 })).credit).toBeCloseTo((0.7 + 0.4 + 0.1 + 1 / 3) / 3, 9);
    expect(holdPlay(member(0.4, { regen: 1 / 3 })).credit).toBeCloseTo((0.6 + 0.2) / 3, 9);
    expect(holdPlay(member(0, { regen: 1 / 3 })).credit).toBe(1);
  });

  it('cure e perdite a fine turno, mai sopra i PS pieni', () => {
    expect(holdPlay(member(0.2, { tick: 0.1 })).credit).toBeCloseTo((0.9 + 0.8 + 0.7) / 3, 9);
    expect(holdPlay(member(0, { tick: 0.1 })).credit).toBe(1);
    expect(holdPlay(member(0.2, { tick: -0.1 })).credit).toBeCloseTo((0.7 + 0.4 + 0.1) / 3, 9);
  });

  it('la bacca una volta sola, sotto metà PS', () => {
    // 0,6 → 0,2 + 0,25 = 0,45 → 0,05
    expect(holdPlay(member(0.4, { berry: 0.25 })).credit).toBeCloseTo((0.6 + 0.45 + 0.05) / 3, 9);
  });

  it('la danza si usa solo quando conviene, al posto della cura', () => {
    const hit: HoldInput['hit'] = (_, dances) => 0.4 / (1 + dances);
    expect(holdPlay(member(0.4, { hit, hasDance: true })).credit).toBeCloseTo((0.6 + 0.4 + (0.4 - 0.4 / 3)) / 3, 9);
  });

  it('PS pieni e primo turno arrivano al colpo (Multiscale, Palloncino)', () => {
    const seen: string[] = [];
    holdPlay(member(0.2, { hit: (_, dances, full, first) => { seen.push(`${dances}${full}${first}`); return 0.2; } }));
    expect(seen).toEqual(['0truetrue', '0falsefalse', '0falsefalse']);
  });
});
