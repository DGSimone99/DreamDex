import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import {
  CORE_TRIO_POINTS, CONDITION_USED_POINTS, FAST_MEMBER_POINTS,
  coreTrioBonus, conditionUsedBonus, fastMemberBonus, rateTeam, redundancies,
} from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, moves: string[] = [], ability?: string): TeamSet => ({ ...emptySet(species), moves, ...(ability ? { ability } : {}) });
const garchomp = mk('Garchomp', ['Earthquake'], 'Rough Skin');
const scizor = mk('Scizor', ['Bullet Punch'], 'Technician');
const valiant = mk('Iron Valiant', ['Moonblast'], 'Quark Drive');
const toxapex = mk('Toxapex', ['Scald'], 'Regenerator');

describe('bonus core a tre', () => {
  it('un trio dell\'Analisi vale +2, con i tre nomi nel testo', () => {
    const items = coreTrioBonus([garchomp, scizor, valiant, toxapex]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ points: CORE_TRIO_POINTS, catalog: 'coreTrio' });
    for (const name of ['Garchomp', 'Scizor', 'Iron Valiant']) expect(items[0].text).toContain(name);
  });

  it('una coppia non dà punti', () => {
    // Garchomp e Scizor si coprono a vicenda ma sono solo due
    expect(coreTrioBonus([garchomp, scizor])).toEqual([]);
  });

  it('senza core niente bonus', () => {
    expect(coreTrioBonus([mk('Great Tusk'), mk('Landorus-Therian')])).toEqual([]);
  });
});

describe('bonus condizione sfruttata', () => {
  const pelipper = mk('Pelipper', ['Hurricane', 'U-turn'], 'Drizzle');
  const barraskewda = mk('Barraskewda', ['Liquidation'], 'Swift Swim');
  const kingdra = mk('Kingdra', ['Hydro Pump'], 'Swift Swim');
  it('pioggia sfruttata da due compagni: +1, col nome del portatore', () => {
    const items = conditionUsedBonus([pelipper, barraskewda, kingdra, garchomp]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ points: CONDITION_USED_POINTS, catalog: 'conditionUsed' });
    expect(items[0].text).toContain('Pelipper');
    expect(items[0].text).toContain('Barraskewda');
  });
  it('un solo compagno non basta; il portatore non si conta', () => {
    expect(conditionUsedBonus([pelipper, barraskewda, garchomp])).toEqual([]);
  });
  it('Trick Room con due lenti che attaccano conta come condizione', () => {
    const room = mk('Dragapult', ['Trick Room', 'Shadow Ball']);
    const torkoal = mk('Torkoal', ['Lava Plume'], 'Drought');
    const hippowdon = mk('Hippowdon', ['Earthquake'], 'Sand Stream');
    // Torkoal e Hippowdon sono lenti (≤ 50 di base) e attaccano
    const items = conditionUsedBonus([room, torkoal, hippowdon, garchomp]);
    expect(items.some(i => i.text.includes('Dragapult'))).toBe(true);
  });
});

describe('tolti il 2026-11-28: stesso tipo, debolezze coperte, tipi vari', () => {
  it('tre o quattro membri dello stesso tipo non costano più', () => {
    const team = ['Gholdengo', 'Kingambit', 'Corviknight', 'Heatran'].map(n => mk(n));
    expect(redundancies(team, analyzeTeam(team, fixtureData)).items.map(i => i.catalog as string)).not.toContain('sameType');
  });
  it('un team vario con ogni debolezza coperta non prende più i due +1', () => {
    const team = [garchomp, scizor, valiant, mk('Zapdos'), mk('Toxapex'), mk('Great Tusk')];
    const keys = rateTeam(team, fixtureData)!.bonus.items.map(i => i.catalog as string);
    expect(keys).not.toContain('weakCovered');
    expect(keys).not.toContain('typeVariety');
  });
});

describe('bonus Scheggia: un membro velocissimo', () => {
  const m = (species: string, own: number) => ({ species, own });
  it('il più veloce supera almeno il 90% dei rivali coi suoi potenziamenti: +1, col suo nome', () => {
    expect(fastMemberBonus([m('Toxapex', 0.1), m('Zamazenta', 0.93), m('Garchomp', 0.7)])).toEqual([
      expect.objectContaining({ text: 'Zamazenta supera il 93% dei rivali', points: FAST_MEMBER_POINTS, catalog: 'fastMember', parts: { member: 'Zamazenta', pct: '93' } }),
    ]);
  });
  it('sotto il 90% niente; due velocissimi valgono come uno', () => {
    expect(fastMemberBonus([m('Garchomp', 0.89), m('Toxapex', 0.1)])).toEqual([]);
    expect(fastMemberBonus([])).toEqual([]);
    expect(fastMemberBonus([m('Zamazenta', 0.93), m('Weavile', 0.95)])).toHaveLength(1);
  });
});

describe('niente tetti', () => {
  it('la penalità è la somma delle voci, senza tetto', () => {
    const team = [
      ...Array(5).fill(0).map(() => mk('Great Tusk', ['Stealth Rock', 'Rapid Spin'])),
      mk('Ninetales', ['Flamethrower'], 'Drought'),
      mk('Pelipper', ['Surf'], 'Drizzle'),
    ];
    const r = redundancies(team, analyzeTeam(team, fixtureData));
    const sum = r.items.reduce((n, i) => n + i.points, 0);
    expect(sum).toBeGreaterThan(8);
    expect(r.total).toBe(sum);
  });
  it('il bonus è la somma delle voci e il voto le somma tutte', () => {
    const team = [garchomp, scizor, valiant, mk('Zapdos'), mk('Toxapex'), mk('Great Tusk')];
    const r = rateTeam(team, fixtureData)!;
    expect(r.bonus.total).toBe(r.bonus.items.reduce((n, i) => n + i.points, 0));
    expect(r.penalty.total).toBe(r.penalty.items.reduce((n, i) => n + i.points, 0));
    expect(r.bonus.items.map(i => i.catalog)).toContain('coreDefense');
    expect(r.overall).toBe(Math.min(100, Math.max(0, r.base - r.penalty.total + r.bonus.total)));
  });
});
