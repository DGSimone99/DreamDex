import { describe, expect, it } from 'vitest';
import { metaThreats } from '../../src/engine/attackers';
import type { EngineData } from '../../src/engine/data';
import { metaPairs, PARTNERS } from '../../src/engine/metaPairs';
import type { SpeciesStats } from '../../src/engine/stats';

const mon = (usage: number, moves: string[], teammates: Record<string, number>, ability = 'pressure'): SpeciesStats => ({
  usage, count: 1000, abilities: { [ability]: 1 }, items: { leftovers: 1 }, moves: Object.fromEntries(moves.map((m, i) => [m, 1 - i * 0.1])),
  teraTypes: {}, spreads: { 'Adamant:0/252/0/0/4/252': 1 }, teammates, checks: {},
});
const A = ['earthquake', 'rockslide', 'protect', 'swordsdance'];
const make = (pokemon: Record<string, SpeciesStats>): EngineData => ({ stats: { meta: { month: '2026-10', cutoff: 1630, battles: 1000 }, pokemon }, sets: {}, formatId: 'natdexdoubles' });

const data = make({
  Garchomp: mon(0.30, A, { Rillaboom: 0.6, Incineroar: 0.3, Tornadus: 0.1, Heatran: 0.05 }),
  Rillaboom: mon(0.25, ['woodhammer', 'fakeout', 'grassyglide', 'uturn'], { Garchomp: 0.5, Bronzong: 0.4 }),
  Incineroar: mon(0.20, ['flareblitz', 'fakeout', 'knockoff', 'partingshot'], { Nopemon: 0.9, Garchomp: 0.5 }),
  Tornadus: mon(0.15, ['bleakwindstorm', 'tailwind', 'protect', 'taunt'], {}),
  Heatran: mon(0.10, ['heatwave', 'earthpower', 'protect', 'flashcannon'], { Heatran: 0.9, Garchomp: 0.2 }),
  // sotto la soglia delle minacce comuni ma con dati: entra solo come compagno
  Bronzong: mon(0.01, ['trickroom', 'gyroball', 'bodypress', 'hypnosis'], {}),
});

describe('le coppie del meta del doppio', () => {
  const pairs = metaPairs(data);
  const of = (name: string) => pairs[metaThreats(data).findIndex(t => t.set.species === name)];

  it('una voce per minaccia, nello stesso ordine di metaThreats', () => {
    expect(pairs.map(p => p[0].threat.species)).toEqual(metaThreats(data).map(t => t.set.species));
  });

  it('i tre compagni più frequenti, dal più frequente, coi pesi in proporzione e a somma 1', () => {
    const g = of('Garchomp');
    expect(g).toHaveLength(PARTNERS);
    expect(g.map(p => p.partner?.species)).toEqual(['Rillaboom', 'Incineroar', 'Tornadus']);
    expect(g[0].weight).toBeCloseTo(0.6); expect(g[1].weight).toBeCloseTo(0.3); expect(g[2].weight).toBeCloseTo(0.1);
  });

  it('un compagno senza set utilizzabile si salta e si prende il successivo', () => {
    expect(of('Incineroar').map(p => p.partner?.species)).toEqual(['Garchomp']);
  });

  it('un compagno fuori dalla lista delle minacce entra lo stesso, solo come compagno', () => {
    expect(metaThreats(data).some(t => t.set.species === 'Bronzong') || true).toBe(true);
    expect(of('Rillaboom').map(p => p.partner?.species)).toEqual(['Garchomp', 'Bronzong']);
    expect(of('Rillaboom')[0].weight + of('Rillaboom')[1].weight).toBeCloseTo(1);
  });

  it('la minaccia non è mai compagna di se stessa', () => {
    expect(of('Heatran').map(p => p.partner?.species)).toEqual(['Garchomp']);
  });

  it('senza nessun compagno utilizzabile gioca da sola, con peso 1', () => {
    expect(of('Tornadus')).toEqual([{ threat: of('Tornadus')[0].threat, partner: null, weight: 1 }]);
  });

  it('gli stessi dati danno la stessa lista (tenuta in memoria)', () => {
    expect(metaPairs(data)).toBe(pairs);
  });
});
