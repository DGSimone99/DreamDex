import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import {
  CONDITION_USED_POINTS, FAST_MEMBER_POINTS,
  conditionUsedBonus, fastFinishers, fastMemberBonus, rateTeam, redundancies,
} from '../../src/engine/rating';
import { slowAttackers } from '../../src/engine/trickRoom';
import { teamSpeedArea } from '../../src/engine/speedArea';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, moves: string[] = [], ability?: string): TeamSet => ({ ...emptySet(species), moves, ...(ability ? { ability } : {}) });
const garchomp = mk('Garchomp', ['Earthquake'], 'Rough Skin');
const scizor = mk('Scizor', ['Bullet Punch'], 'Technician');
const valiant = mk('Iron Valiant', ['Moonblast'], 'Quark Drive');
/** `slow`: chi sfrutta Trick Room (slowAttackers). */
const used = (team: TeamSet[], slow: TeamSet[] = []) => conditionUsedBonus(team, new Set(slow));

describe('bonus condizione sfruttata', () => {
  const pelipper = mk('Pelipper', ['Hurricane', 'U-turn'], 'Drizzle');
  const barraskewda = mk('Barraskewda', ['Liquidation'], 'Swift Swim');
  const kingdra = mk('Kingdra', ['Hydro Pump'], 'Swift Swim');
  it('pioggia sfruttata da due compagni: +1, col nome del portatore', () => {
    const items = used([pelipper, barraskewda, kingdra, garchomp]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ points: CONDITION_USED_POINTS, catalog: 'conditionUsed' });
    expect(items[0].text).toContain('Pelipper');
    expect(items[0].text).toContain('Barraskewda');
  });
  it('uno che ne ha bisogno e un secondo che ci guadagna, anche chi la porta (2026-12-24)', () => {
    // Barraskewda ha bisogno della pioggia, Pelipper la porta e ci guadagna (Hurricane)
    const one = used([pelipper, barraskewda, garchomp]);
    expect(one).toHaveLength(1);
    expect(one[0].text).toContain('ne approfitta anche Barraskewda');
    // Se chi la porta non ci guadagna, Barraskewda da solo non basta
    const passive = mk('Pelipper', ['U-turn', 'Roost'], 'Drizzle');
    expect(used([passive, barraskewda, garchomp])).toEqual([]);
    // Con un secondo compagno che attacca con l'Acqua del suo tipo sì
    expect(used([passive, barraskewda, mk('Urshifu-Rapid-Strike', ['Surging Strikes'])])).toHaveLength(1);
  });
  it('nessuno che ne ha bisogno, o solo una mossa di un altro tipo: niente', () => {
    // Slowbro attacca con lo Psico ma non ha bisogno del campo
    const lele = mk('Tapu Lele', ['Psychic'], 'Psychic Surge');
    expect(used([lele, mk('Slowbro', ['Psychic'])])).toEqual([]);
    // Thunder Punch di Urshifu non è del suo tipo: non è il secondo
    const koko = mk('Tapu Koko', ['U-turn'], 'Electric Surge');
    const quark = mk('Iron Valiant', ['Moonblast'], 'Quark Drive');
    expect(used([koko, quark, mk('Urshifu-Rapid-Strike', ['Thunder Punch'])])).toEqual([]);
    expect(used([koko, quark, mk('Zapdos', ['Thunderbolt'])])).toEqual([]); // in volo: il campo non lo tocca
    expect(used([mk('Tapu Koko', ['Thunderbolt'], 'Electric Surge'), quark])).toHaveLength(1);
  });
  it('Trick Room con due attaccanti lenti conta come condizione (2026-12-24: la Velocità vera, non quella base)', () => {
    const room = mk('Dragapult', ['Trick Room', 'Shadow Ball']);
    const torkoal = mk('Torkoal', ['Lava Plume'], 'Drought');
    const hippowdon = mk('Hippowdon', ['Earthquake'], 'Sand Stream');
    const team = [room, torkoal, hippowdon, garchomp];
    expect(used(team, [torkoal, hippowdon]).some(i => i.text.includes('Dragapult'))).toBe(true);
    expect(used(team, [torkoal]).some(i => i.text.includes('Dragapult'))).toBe(false);
    expect(used(team)).toEqual([]);
  });
  it('lento: un attaccante che supera meno di metà dei rivali', () => {
    const team = [mk('Torkoal', ['Lava Plume']), mk('Garchomp', ['Earthquake']), mk('Blissey', ['Seismic Toss'])];
    const speed = (...raw: number[]) => ({ members: raw.map(r => ({ raw: r })) });
    expect([...slowAttackers(team, speed(0.49, 0.5, 0), [true, true, false])]).toEqual([team[0]]);
    expect(slowAttackers(team, speed(0), [true, true, false]).size).toBe(0);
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
  it('il più veloce supera almeno l\'85% dei rivali: +1, col suo nome', () => {
    expect(fastMemberBonus([m('Toxapex', 0.1), m('Zamazenta', 0.93), m('Garchomp', 0.7)])).toEqual([
      expect.objectContaining({ text: 'Zamazenta supera il 93% dei rivali', points: FAST_MEMBER_POINTS, catalog: 'fastMember', parts: { member: 'Zamazenta', pct: '93' } }),
    ]);
  });
  it('sotto l\'85% niente; due velocissimi valgono come uno', () => {
    expect(fastMemberBonus([m('Garchomp', 0.84), m('Toxapex', 0.1)])).toEqual([]);
    expect(fastMemberBonus([m('Cinderace', 0.85)])).toHaveLength(1);
    expect(fastMemberBonus([])).toEqual([]);
    expect(fastMemberBonus([m('Zamazenta', 0.93), m('Weavile', 0.95)])).toHaveLength(1);
  });
  it('contano gli attaccanti, con la velocità che hanno senza spendere un turno (2026-12-24)', () => {
    const fast = (species: string, ready: number) => ({ species, ready });
    expect(fastFinishers([fast('Zamazenta', 0.93), fast('Iron Treads', 0.8), fast('Weavile', 0.95)], ['wall', 'attack', 'attack']))
      .toEqual([{ species: 'Iron Treads', own: 0.8 }, { species: 'Weavile', own: 0.95 }]);
  });
  it('Rapid Spin alza la velocità del membro ma non quella pronta; la Booster sì', () => {
    const speedOf = (set: TeamSet) => teamSpeedArea([set], { ...fixtureData, formatId: 'ou' }).members[0];
    const treads = speedOf({ ...mk('Iron Treads', ['Rapid Spin', 'Earthquake']), evs: { ...emptySet('').evs, spe: 252 } });
    expect(treads.own).toBeGreaterThan(treads.ready);
    expect(treads.ready).toBeCloseTo(treads.raw);
    const valiant = speedOf({ ...mk('Iron Valiant', ['Moonblast'], 'Quark Drive'), item: 'Booster Energy', nature: 'Timid', evs: { ...emptySet('').evs, spe: 252 } });
    expect(valiant.ready).toBeCloseTo(valiant.own);
    expect(valiant.ready).toBeGreaterThanOrEqual(valiant.raw);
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
