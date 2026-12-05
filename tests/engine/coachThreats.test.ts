import { describe, expect, it } from 'vitest';
import { LOST_FOR_ZERO, teamBreakthrough } from '../../src/engine/breakthrough';
import { coachAdvice } from '../../src/engine/coach';
import { THREAT_FIXED, threatAdvice } from '../../src/engine/coachThreats';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { areaSnapshot, collectGainJobs, netGain, withCandidate } from '../../src/engine/teamGain';
import { rateTeam } from '../../src/engine/rating';
import { BAND_OK } from '../../src/ui/meta/metaBands';
import { fixtureData, fixtureStats } from '../fixtures/data';

const format = DEFAULT_FORMAT;
const data = { ...fixtureData, formatId: format.formatId };
const junk = (species: string): TeamSet => ({ ...emptySet(species), moves: ['Splash'] });
const six = [...['Great Tusk', 'Gholdengo', 'Toxapex', 'Corviknight'].map(n => mostCommonSet(fixtureStats, n)!), junk('Magikarp'), junk('Sunkern')];

describe('"Chi la ferma?": i cambi che portano una minaccia del Meta sopra la soglia (2026-12-04)', () => {
  const rows = teamBreakthrough(six, data)!.rows;
  const advice = threatAdvice(six, format, data, 'it', []);

  it('la soglia è quella delle fasce (Gestibile da 70)', () => {
    expect(THREAT_FIXED).toBe(BAND_OK);
  });

  it('solo le minacce difficili o senza risposta, ognuna col punteggio di partenza', () => {
    const hard = rows.filter(r => r.score < THREAT_FIXED || r.lost >= LOST_FOR_ZERO).map(r => r.species).sort();
    expect(hard.length).toBeGreaterThan(0);
    expect(Object.keys(advice).sort()).toEqual(hard);
    for (const species of hard) expect(advice[species]).toMatchObject({ species, from: rows.find(r => r.species === species)!.score });
  });

  it('ogni cambio la porta sopra la soglia davvero, una specie una volta, dal voto più alto', () => {
    const withFixes = Object.values(advice).filter(a => a.fixes.length > 0);
    expect(withFixes.length).toBeGreaterThan(0);
    for (const a of withFixes) {
      const names = a.fixes.map(f => (f.proposal.kind === 'fix' ? f.proposal.fix.species : f.proposal.fix.member));
      expect(new Set(names).size).toBe(names.length);
      for (const f of a.fixes) {
        expect(f.score).toBeGreaterThanOrEqual(THREAT_FIXED);
        const fix = f.proposal.fix;
        const after = withCandidate(six, fix.set, fix.index);
        expect(teamBreakthrough(after, data)!.rows.find(r => r.species === a.species)!.score).toBeCloseTo(f.score, 9);
      }
      for (let i = 1; i < a.fixes.length; i++) {
        const [p, q] = [a.fixes[i - 1], a.fixes[i]];
        expect(netGain(p.proposal.fix) > netGain(q.proposal.fix) || (netGain(p.proposal.fix) === netGain(q.proposal.fix) && p.score >= q.score)).toBe(true);
      }
    }
  });

  it("il migliore sotto la soglia, per quando nessun cambio basta; 'anche' solo per le altre difficili che passano la soglia", () => {
    for (const a of Object.values(advice)) {
      if (a.best) expect(a.best.score).toBeLessThan(THREAT_FIXED);
      for (const f of a.fixes) for (const also of f.also) {
        expect(also.species).not.toBe(a.species);
        expect(advice[also.species]).toBeDefined();
        expect(also.to).toBeGreaterThanOrEqual(THREAT_FIXED);
        expect(also.from).toBe(advice[also.species].from);
      }
    }
  });

  it('coachAdvice li porta con sé (vuoti sotto i due membri)', () => {
    expect(coachAdvice(six.slice(0, 1), format, data, [], 'it').threats).toEqual({});
  });

  it('sistemata vuol dire fuori dalle Difficili E dalle Senza risposta (perdi meno di LOST_FOR_ZERO membri) (revisione 2026-12-04)', () => {
    for (const a of Object.values(advice)) for (const f of a.fixes) {
      const row = teamBreakthrough(withCandidate(six, f.proposal.fix.set, f.proposal.fix.index), data)!.rows.find(r => r.species === a.species)!;
      expect(row.lost).toBeLessThan(LOST_FOR_ZERO);
    }
    for (const a of Object.values(advice)) for (const f of a.fixes) for (const also of f.also) expect(typeof also.none).toBe('boolean');
  });

  it('il voto di un cambio porta con sé punteggio e membri persi di ogni minaccia (areaSnapshot), così non si rifà la prova', () => {
    const rating = rateTeam(six, data, 'it')!;
    const snap = areaSnapshot(rating);
    for (const row of rating.breakthrough!.rows) expect(snap.threats![row.species]).toEqual({ score: row.score, lost: row.lost });
  });

  it('mentre si raccolgono i voti (prima fase del worker) non calcola niente', () => {
    let out: unknown = null;
    collectGainJobs(() => { out = threatAdvice(six, format, data, 'it', []); });
    expect(out).toEqual({});
  });
});
