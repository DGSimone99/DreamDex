import { coachTeam } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { DEFENSE_HOLE_POINTS, UNANSWERED_META_POINTS, rateTeam, redundancies } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { LOST_FOR_ZERO } from '../../src/engine/breakthrough';
import type { EngineData } from '../../src/engine/data';
import { fixtureData } from '../fixtures/data';

const doublesData: EngineData = { ...fixtureData, formatId: 'gen9doublesou' };

const set = (species: string, item: string, ability: string, moves: string[], nature = 'Jolly'): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { hp: 0, atk: 252, def: 0, spa: 0, spd: 4, spe: 252 } });
// Sei attaccanti fragili: qualche tipo che nessuno regge c'è di sicuro
const glass = [
  set('Regieleki', 'Choice Specs', 'Transistor', ['Thunderbolt']), set('Dragapult', 'Choice Band', 'Infiltrator', ['Dragon Darts']),
  set('Iron Bundle', 'Booster Energy', 'Quark Drive', ['Hydro Pump']), set('Electrode-Hisui', 'Life Orb', 'Static', ['Leaf Storm']),
  set('Meowscarada', 'Choice Scarf', 'Protean', ['Flower Trick']), set('Weavile', 'Life Orb', 'Pressure', ['Ice Shard']),
];

describe('Buco in Difesa', () => {
  it('un malus per ogni tipo che nessuno regge: 2 punti, o quelli della debolezza condivisa se sono di più (2026-12-24)', () => {
    const r = rateTeam(glass, fixtureData)!;
    const holes = r.penalty.items.filter(i => i.catalog === 'defenseHole');
    expect(r.defense.coverageTypes.weak.length).toBeGreaterThan(0);
    expect(holes).toHaveLength(r.defense.coverageTypes.weak.length);
    const shared = redundancies(glass, analyzeTeam(glass, fixtureData)).items;
    for (const hole of holes) {
      const same = shared.find(i => i.key === `sharedWeak:${hole.key!.split(':')[1]}`);
      expect(hole.points).toBe(Math.max(DEFENSE_HOLE_POINTS, same?.points ?? 0));
    }
    expect(new Set(holes.map(i => i.key)).size).toBe(holes.length);
  });

  it('sullo stesso tipo conta solo il buco, non anche la debolezza condivisa', () => {
    const r = rateTeam(glass, fixtureData)!;
    const holeTypes = r.defense.coverageTypes.weak;
    const shared = r.penalty.items.filter(i => i.catalog === 'sharedWeak').map(i => i.key!.split(':')[1]);
    expect(holeTypes.length).toBeGreaterThan(0);
    expect(shared.filter(type => holeTypes.includes(type))).toEqual([]);
    expect(r.penalty.total).toBe(r.penalty.items.reduce((a, i) => a + i.points, 0));
  });
  it('solo nei team di 6: con meno membri non conta', () => {
    const r = rateTeam(glass.slice(0, 5), fixtureData)!;
    expect(r.defense.coverageTypes.weak.length).toBeGreaterThan(0);
    expect(r.penalty.items.some(i => i.catalog === 'defenseHole' || i.catalog === 'unanswered')).toBe(false);
  });
});

describe('Buco in Difesa con tanti deboli', () => {
  it('quattro deboli e nessuno che regge costano 3 come la debolezza condivisa, non 2', () => {
    // Sei Drago fragili: al Ghiaccio e al Folletto sono deboli in tanti e nessuno resiste
    const dragons = ['Dragapult', 'Roaring Moon', 'Garchomp', 'Salamence', 'Haxorus', 'Weavile'].map(n => set(n, 'Life Orb', '', ['Outrage']));
    const r = rateTeam(dragons, fixtureData)!;
    const fairy = r.penalty.items.find(i => i.key === 'defenseHole:Fairy');
    expect(fairy).toBeDefined();
    expect(fairy!.points).toBe(5);
    expect(r.penalty.items.some(i => i.key === 'sharedWeak:Fairy')).toBe(false);
  });
});

describe('Senza risposta', () => {
  it('i tipi né retti né battuti contano solo come Buco in Difesa, e solo in singolo (2026-12-24)', () => {
    for (const data of [fixtureData, doublesData]) {
      const r = rateTeam(glass, data)!;
      const open = r.defense.coverageTypes.weak.filter(type => r.offense.types.holes.includes(type));
      expect(open.length).toBeGreaterThan(0);
      expect(r.penalty.items.some(i => i.key?.startsWith('unanswered:type:'))).toBe(false);
      for (const type of open) expect(r.penalty.items.some(i => i.key === `defenseHole:${type}`)).toBe(data === fixtureData);
    }
  });

  it('un Pokémon del meta senza risposta: col Meta a sé è quello che porta via due membri', () => {
    const r = rateTeam(glass, fixtureData)!;
    // Il malus lo dà la prova di sfondamento (zero contro la minaccia)
    const swept = r.breakthrough!.rows.filter(row => row.lost >= LOST_FOR_ZERO).map(row => `unanswered:meta:${row.species}`);
    const items = r.penalty.items.filter(i => i.key?.startsWith('unanswered:meta:'));
    expect(items.map(i => i.key).sort()).toEqual([...swept].sort());
    for (const i of items) expect(i.points).toBe(UNANSWERED_META_POINTS);
    // Tutte le minacce valgono uguale nel Meta
    for (const row of r.breakthrough!.rows) expect(row.weight).toBeCloseTo(1 / r.breakthrough!.rows.length, 9);
    expect(UNANSWERED_META_POINTS).toBe(2);
  });
});

describe('Coaching: un tipo che nessuno regge', () => {
  it('è un problema grave in singolo e minore in doppio (2026-12-24)', () => {
    for (const [data, severity] of [[fixtureData, 'serious'], [doublesData, 'minor']] as const) {
      const found = coachTeam(glass, { ...DEFAULT_FORMAT, formatId: data.formatId ?? DEFAULT_FORMAT.formatId }, data).problems.filter(p => p.key.startsWith('defense:'));
      expect(found.length).toBeGreaterThan(0);
      expect(new Set(found.map(p => p.severity))).toEqual(new Set([severity]));
    }
  });
});
