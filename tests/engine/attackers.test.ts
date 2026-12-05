import { describe, expect, it } from 'vitest';
import { COMMON_USAGE, metaThreats, threatCount, THREATS_MAX, THREATS_MIN } from '../../src/engine/attackers';
import { getMove } from '../../src/engine/dex';
import { fixtureData } from '../fixtures/data';


describe('metaThreats: le minacce del meta', () => {
  it('i più usati con almeno una mossa d\'attacco, pesati per uso', () => {
    const threats = metaThreats(fixtureData);
    expect(threats.length).toBeGreaterThan(0);
    expect(threats.reduce((a, t) => a + t.weight, 0)).toBeCloseTo(1);
    for (const t of threats) expect(t.set.moves.some(m => (getMove(m)?.category ?? 'Status') !== 'Status')).toBe(true);
  });

  it('senza meta nessuna minaccia', () => {
    expect(metaThreats({ ...fixtureData, ignoreMeta: true })).toEqual([]);
  });
});

describe('quante minacce conta il formato', () => {
  const statsWith = (usages: number[]) => ({ pokemon: Object.fromEntries(usages.map((usage, i) => [`P${i}`, { usage }])) }) as never;
  const many = (n: number, usage: number) => Array.from({ length: n }, () => usage);

  it('prende i Pokémon comuni: uso di almeno il 4,52%', () => {
    expect(threatCount(statsWith([...many(42, 0.05), ...many(100, 0.04)]))).toBe(42);
    expect(threatCount(statsWith([...many(35, COMMON_USAGE), ...many(100, 0.0451)]))).toBe(35);
  });

  it('mai meno di 30 e mai più di 50', () => {
    expect(threatCount(statsWith([...many(12, 0.2), ...many(100, 0.01)]))).toBe(THREATS_MIN);
    expect(threatCount(statsWith(many(80, 0.06)))).toBe(THREATS_MAX);
    expect(threatCount(null)).toBe(THREATS_MIN);
  });
});
