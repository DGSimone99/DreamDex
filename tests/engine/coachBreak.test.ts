import { describe, expect, it } from 'vitest';
import { coachTeam } from '../../src/engine/coach';
import { LOST_FOR_ZERO } from '../../src/engine/breakthrough';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { rateTeam } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import { fixtureData, gholdengo, tusk } from '../fixtures/data';

describe('Coaching col Meta a sé (prova di sfondamento): "Senza risposta" è un problema (2026-12-04)', () => {
  const weak = [emptySet('Snorlax'), emptySet('Tyranitar')];

  it('ogni minaccia senza risposta è un problema grave meta:<specie>; le altre no; niente regola vecchia', () => {
    const rating = rateTeam(weak, fixtureData, 'it')!;
    expect(rating.breakthrough).toBeTruthy();
    const none = rating.breakthrough!.rows.filter(r => r.lost >= LOST_FOR_ZERO).map(r => r.species);
    expect(none.length).toBeGreaterThan(0);
    const { problems } = coachTeam(weak, DEFAULT_FORMAT, fixtureData);
    const meta = problems.filter(p => p.category === 'meta');
    expect(meta.map(p => p.key)).toEqual(none.map(s => `meta:${s}`));
    for (const p of meta) expect(p).toMatchObject({ severity: 'serious', subjects: [p.key.slice(5)], text: `${p.key.slice(5)}: senza risposta` });
    expect(problems.some(p => p.category === 'metaHit')).toBe(false);
  });

  it('una minaccia difficile ma con risposta non è un problema', () => {
    const team = [tusk, gholdengo];
    const rating = rateTeam(team, fixtureData, 'it')!;
    const hardOnly = rating.breakthrough!.rows.filter(r => r.lost < LOST_FOR_ZERO && r.score < 70).map(r => `meta:${r.species}`);
    const keys = coachTeam(team, DEFAULT_FORMAT, fixtureData).problems.map(p => p.key);
    expect(hardOnly.length).toBeGreaterThan(0);
    for (const k of hardOnly) expect(keys).not.toContain(k);
  });

  it('in inglese', () => {
    const p = coachTeam(weak, DEFAULT_FORMAT, fixtureData, 'en').problems.find(x => x.category === 'meta')!;
    expect(p.text).toBe(`${p.subjects![0]}: no answer`);
  });
});
