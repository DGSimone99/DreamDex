import { describe, expect, it } from 'vitest';
import { metaThreats } from '../../src/engine/attackers';
import type { EngineData } from '../../src/engine/data';
import { metaPairs } from '../../src/engine/metaPairs';
import type { SpeciesStats } from '../../src/engine/stats';

const mon = (usage: number, moves: string[], teammates: Record<string, number>, ability = 'pressure'): SpeciesStats => ({
  usage, count: 1000, abilities: { [ability]: 1 }, items: { leftovers: 1 }, moves: Object.fromEntries(moves.map((m, i) => [m, 1 - i * 0.1])),
  teraTypes: {}, spreads: { 'Adamant:0/252/0/0/4/252': 1 }, teammates, checks: {},
});
const A = ['earthquake', 'rockslide', 'protect', 'swordsdance'];
const make = (pokemon: Record<string, SpeciesStats>, formatId: EngineData['formatId'] = 'natdexdoubles'): EngineData => ({ stats: { meta: { month: '2026-10', cutoff: 1630, battles: 1000 }, pokemon }, sets: {}, formatId });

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

  it('una coppia per minaccia, nello stesso ordine di metaThreats', () => {
    expect(pairs.map(p => p.threat.species)).toEqual(metaThreats(data).map(t => t.set.species));
  });

  it('la più usata gioca col suo compagno più frequente; se la coppia c\'è già, si passa al compagno dopo', () => {
    expect(of('Garchomp').partner?.species).toBe('Rillaboom');
    // Rillaboom + Garchomp c'è già: tocca a Bronzong, fuori dalla lista delle minacce (entra solo come compagno)
    expect(of('Rillaboom').partner?.species).toBe('Bronzong');
  });

  it('nessuna coppia si ripete', () => {
    const keys = pairs.filter(p => p.partner).map(p => [p.threat.species, p.partner!.species].sort().join('+'));
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('un compagno senza set utilizzabile si salta, e la minaccia non è mai compagna di se stessa', () => {
    expect(of('Incineroar').partner?.species).toBe('Garchomp');
    expect(of('Heatran').partner?.species).toBe('Garchomp');
  });

  it('senza nessun compagno utilizzabile gioca da sola', () => {
    expect(of('Tornadus').partner).toBeNull();
  });

  it('se tutte le sue coppie ci sono già resta col più frequente: nessuna minaccia sparisce', () => {
    const two = metaPairs(make({ Garchomp: mon(0.3, A, { Rillaboom: 0.6 }), Rillaboom: mon(0.25, ['woodhammer', 'fakeout', 'grassyglide', 'uturn'], { Garchomp: 0.5 }) }, 'gen9doublesou'));
    expect(two.map(p => [p.threat.species, p.partner?.species])).toEqual([['Garchomp', 'Rillaboom'], ['Rillaboom', 'Garchomp']]);
  });

  it('gli stessi dati danno la stessa lista (tenuta in memoria)', () => {
    expect(metaPairs(data)).toBe(pairs);
  });
});
