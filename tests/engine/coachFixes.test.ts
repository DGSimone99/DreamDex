import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { coachAdvice, coachTeam, findProblems } from '../../src/engine/coach';
import { teamOffense } from '../../src/engine/offense';
import { coachFixes, keepSwaps, ZERO_GAIN_SWAPS } from '../../src/engine/coachFixes';
import { buildSteps } from '../../src/engine/coachSteps';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { moveFixes } from '../../src/engine/moveFixes';
import { improveReplacements } from '../../src/engine/replace';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { rankByTeamGain, withCandidate } from '../../src/engine/teamGain';
import { fixtureData, fixtureStats } from '../fixtures/data';
import { adviceOf } from '../helpers/coach';

const format = DEFAULT_FORMAT;
const data = { ...fixtureData, formatId: format.formatId };
// Due membri deboli lasciano spazio ai sostituti delle statistiche di prova
const junk = (species: string): TeamSet => ({ ...emptySet(species), moves: ['Splash'] });
const six = [...['Great Tusk', 'Gholdengo', 'Toxapex', 'Corviknight'].map(n => mostCommonSet(fixtureStats, n)!), junk('Magikarp'), junk('Sunkern')];
const three = six.slice(0, 3);
const problemsOf = (team: TeamSet[]) => findProblems(team, format, data, analyzeTeam(team, data), [], 'it');
const fixesOf = (team: TeamSet[]) => coachFixes(team, format, data, problemsOf(team), 'it');

describe('candidati del Coaching dalla classifica di Sostituisci', () => {
  const fixesSix = fixesOf(six);
  const fixesThree = fixesOf(three);

  it('stesso voto in più di Sostituisci per membro', () => {
    for (const team of [six, three]) {
      const archetype = undefined;
      const swaps = (team === six ? fixesSix : fixesThree).filter(f => f.kind === 'swap');
      expect(swaps.length).toBeGreaterThan(0);
      for (const fix of swaps) {
        const ranked = rankByTeamGain(improveReplacements(team, fix.index!, format, data, 100, undefined, 'it', archetype), team, fix.index!, data, 'it', true, archetype);
        expect(ranked.find(r => r.species === fix.species)!.teamGain!.gain).toBe(fix.gain);
        expect(fix.member).not.toBeNull();
      }
    }
  });

  it('solo cambi che alzano il voto, o a pari voto che risolvono qualcosa', () => {
    for (const fix of [...fixesSix, ...fixesThree]) expect(fix.gain > 0 || (fix.gain === 0 && fix.solves.length > 0)).toBe(true);
  });

  it('risolve = il problema sparisce nel team col cambio', () => {
    for (const [team, fixes] of [[six, fixesSix], [three, fixesThree]] as const) {
      const now = problemsOf(team).map(p => p.key);
      for (const fix of fixes) {
        const after = new Set(problemsOf(withCandidate(team, fix.set, fix.index)).map(p => p.key));
        for (const key of fix.solves) expect(after.has(key)).toBe(false);
        for (const key of now) if (!after.has(key)) expect(fix.solves).toContain(key);
      }
    }
  });

  it('team incompleto: anche aggiunte', () => {
    const adds = fixesThree.filter(f => f.kind === 'add');
    expect(adds.length).toBeGreaterThan(0);
    for (const fix of adds) expect(fix).toMatchObject({ index: null, member: null });
    expect(fixesSix.some(f => f.kind === 'add')).toBe(false);
  });

  it('i preferiti non escono', () => {
    // Magikarp ha sostituti che alzano il voto: da preferito non esce
    expect(fixesSix.some(f => f.index === 4)).toBe(true);
    const team = six.map((m, i) => (i === 4 ? { ...m, favorite: true } : m));
    expect(fixesOf(team).some(f => f.index === 4)).toBe(false);
  });

  it('senza statistiche: nessun candidato', () => {
    const noStats = { ...data, stats: null };
    expect(coachFixes(six, format, noStats, problemsOf(six), 'it')).toEqual([]);
    expect(adviceOf(six, format, noStats).fixes).toEqual([]);
    expect(adviceOf(six, format, noStats).steps).toEqual([]);
    expect(adviceOf(six, format, noStats).steps.some(s => s.move)).toBe(false);
  });

  it('meta spento con le statistiche: candidati sì, problemi del meta no', () => {
    const noMeta = { ...data, ignoreMeta: true };
    const off = { ...format, meta: false };
    expect(coachTeam(six, off, noMeta).problems.some(p => p.key.startsWith('meta:'))).toBe(false);
    const { fixes } = adviceOf(six, off, noMeta);
    expect(fixes.length).toBeGreaterThan(0);
    expect(fixes.flatMap(f => [...f.solves, ...f.reduces]).some(key => key.startsWith('meta:'))).toBe(false);
  });

  it('riduce = il problema resta ma più piccolo, o da grave diventa minore', () => {
    for (const [team, fixes] of [[six, fixesSix], [three, fixesThree]] as const) {
      const now = new Map(problemsOf(team).map(p => [p.key, p]));
      for (const fix of fixes) {
        const after = new Map(problemsOf(withCandidate(team, fix.set, fix.index)).map(p => [p.key, p]));
        for (const key of fix.reduces) {
          expect(fix.solves).not.toContain(key);
          const was = now.get(key)!;
          const is = after.get(key)!;
          expect(is).toBeTruthy();
          expect((was.severity === 'serious' && is.severity === 'minor') || is.size! < was.size!).toBe(true);
        }
      }
    }
  });

  it('copertura: un problema per tipo; i candidati che lo risolvono o riducono coprono meglio quel tipo', () => {
    const level = (team: TeamSet[], type: string) => {
      return teamOffense(team, data).types.rows.find(r => r.label === type)!.level;
    };
    // Solo i buchi veri sono problemi (2026-11-24): Great Tusk con due Splash lascia Bug scoperto
    const holed = [six[0], junk('Magikarp'), junk('Sunkern')];
    const keys = problemsOf(holed).filter(p => p.category === 'coverage').map(p => p.key);
    expect(keys).toEqual(['coverage:Bug']);
    const list = fixesOf(holed).flatMap(f => [...f.solves, ...f.reduces].filter(key => keys.includes(key)).map(key => ({ f, type: key.slice('coverage:'.length) })));
    expect(list.length).toBeGreaterThan(0);
    for (const { f, type } of list) expect(level(withCandidate(holed, f.set, f.index), type)).toBeGreaterThan(level(holed, type));
  });

  it('difesa grave che il candidato alza senza risolverla: è fra quelli che la riducono, non fra quelli che la risolvono', () => {
    const key = 'defense:Ghost';
    const two = six.slice(0, 2);
    const was = problemsOf(two).find(p => p.key === key)!;
    expect(was.severity).toBe('serious');
    const fix = fixesOf(two).find(f => f.reduces.includes(key) && !f.solves.includes(key))!;
    expect(fix).toBeTruthy();
    // Il problema resta, ma col livello più alto nella Coverage tipi della Difesa (size = 100 − livello)
    const is = problemsOf(withCandidate(two, fix.set, fix.index)).find(p => p.key === key)!;
    expect(is).toBeTruthy();
    expect(is.size!).toBeLessThan(was.size!);
  });

  it('tempo ragionevole', () => {
    adviceOf(six, format, fixtureData);
    const start = performance.now();
    adviceOf(six, format, fixtureData);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});

describe('keepSwaps', () => {
  type Delta = { solves: string[]; reduces: string[]; introduces: string[] };
  const delta = (solves: string[] = [], introduces: string[] = []): Delta => ({ solves, reduces: [], introduces });
  const c = (species: string, gain: number, d: Delta): { species: string; teamGain: { gain: number; penalty?: number }; d: Delta } => ({ species, teamGain: { gain }, d });
  const keep = (items: ReturnType<typeof c>[], limit = 5) => {
    const asked: string[] = [];
    const kept = keepSwaps(items, x => { asked.push(x.species); return x.d; }, limit);
    return { kept: kept.map(k => k.species), asked, all: kept };
  };

  it('voto in più: i più forti fino al limite; a pari voto solo se risolve e non porta problemi nuovi; voto in meno mai', () => {
    const { kept, all } = keep([
      c('up2', 2, delta()), c('up5', 5, delta(['x'])),
      c('zeroSolves', 0, delta(['a'])), c('zeroNothing', 0, delta()), c('zeroNew', 0, delta(['a'], ['b'])),
      c('down', -1, delta(['a'])),
    ]);
    expect(kept).toEqual(['up5', 'up2', 'zeroSolves']);
    // I problemi del cambio, senza "introduces"
    expect(all[2]).toMatchObject({ solves: ['a'], reduces: [] });
    expect(all[2]).not.toHaveProperty('introduces');
    expect(keep([c('up3', 3, delta()), c('up2', 2, delta()), c('up1', 1, delta())], 2).kept).toEqual(['up3', 'up2']);
  });

  it('un ruolo d\'aiuto perso toglie un punto al voto in più: il +1 vale come un pari', () => {
    const lossy = (species: string, gain: number, penalty: number, d: Delta) => ({ species, teamGain: { gain, penalty }, d });
    // +1 che perde un ruolo: fuori (pari senza niente di risolto); +1 che perde un ruolo ma risolve: dentro; +3 che ne perde uno: dentro, dopo il +3 pulito
    expect(keep([lossy('plusOneLoses', 1, 1, delta()), c('up3', 3, delta()), lossy('up3Loses', 3, 1, delta()), lossy('plusOneSolves', 1, 1, delta(['a']))]).kept)
      .toEqual(['up3', 'up3Loses', 'plusOneSolves']);
  });

  it(`a pari voto se ne provano al massimo ${ZERO_GAIN_SWAPS} per membro`, () => {
    const zeros = Array.from({ length: 6 }, (_, i) => c(`z${i}`, 0, delta(i === 5 ? ['a'] : [])));
    const { kept, asked } = keep(zeros);
    expect(asked).toHaveLength(ZERO_GAIN_SWAPS);
    expect(kept).toEqual([]);
  });
});

describe('coachAdvice', () => {
  it('porta i candidati, i cambi di mossa e le tappe per i problemi di coachTeam', () => {
    const coaching = coachTeam(three, format, fixtureData);
    const advice = coachAdvice(three, format, fixtureData, coaching.problems, 'it');
    expect(advice.fixes).toEqual(fixesOf(three));
    expect(advice.moves).toEqual(moveFixes(three, format, { ...fixtureData, formatId: format.formatId }, coaching.problems, 'it'));
    expect(advice.steps).toEqual(buildSteps(coaching.problems, advice.fixes, advice.moves));
    expect(advice.steps.length).toBeGreaterThan(0);
    // Ogni cambio porta i valori delle aree col cambio (il "da → a" delle righe del Coaching)
    for (const fix of [...advice.fixes, ...advice.moves]) expect(fix.after).toEqual(expect.objectContaining({ bonusMalus: expect.any(Number) }));
    expect(coachAdvice([three[0]], format, fixtureData, [], 'it')).toEqual({ fixes: [], moves: [], steps: [], threats: {} });
  });
});

describe('chiavi senza conteggi', () => {
  const set = (species: string, moves: string[]): TeamSet => ({ ...emptySet(species), moves });
  const keys = (team: TeamSet[]) => problemsOf(team).map(p => p.key);

  it('lo stesso problema tiene la stessa chiave su team diversi', () => {
    const base = [set('Great Tusk', ['Stealth Rock', 'Rapid Spin']), set('Garchomp', ['Stealth Rock', 'Earthquake']), set('Ting-Lu', ['Stealth Rock', 'Ruination'])];
    const redundancy = (team: TeamSet[]) => problemsOf(team).filter(p => p.category === 'redundancy' && /Stealth Rock/.test(p.text));
    const before = redundancy(base);
    expect(before).toHaveLength(1);
    // Un membro estraneo cambiato: stessa chiave
    const other = redundancy([...base, set('Gholdengo', ['Make It Rain'])]);
    const swapped = redundancy([...base, set('Kingambit', ['Kowtow Cleave'])]);
    expect(other[0].key).toBe(swapped[0].key);
    // Cambia solo il conteggio (3 → 2 setter): resta lo stesso problema, non è risolto
    const fewer = redundancy([...base.slice(0, 2), set('Kingambit', ['Kowtow Cleave'])]);
    expect(fewer[0].text).not.toBe(before[0].text);
    expect(fewer[0].key).toBe(before[0].key);
    expect(keys(base).every(k => !/\d/.test(k))).toBe(true);
  });
});

describe('conflitto di meteo: chiave senza i setter', () => {
  const set = (species: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), ability, moves });
  const ninetales = set('Ninetales', 'Drought', ['Flamethrower']);
  const pelipper = set('Pelipper', 'Drizzle', ['Hurricane']);
  const torkoal = set('Torkoal', 'Drought', ['Lava Plume']);
  const team = [ninetales, pelipper, junk('Magikarp')];
  const sunData = {
    formatId: format.formatId,
    stats: {
      meta: { month: '2026-09', cutoff: 1630, battles: 1 },
      pokemon: { Torkoal: { usage: 0.04, count: 100, abilities: { drought: 1 }, items: {}, teraTypes: {}, spreads: {}, moves: { lavaplume: 1, stealthrock: 1 }, teammates: {}, checks: {} } },
    },
    sets: {},
  };
  const key = 'conditions:conflict:meteo';

  it('un setter cambiato con un altro della stessa condizione: stessa chiave, non risolto', () => {
    expect(problemsOf(team).map(p => p.key)).toContain(key);
    const swapped = [torkoal, pelipper, junk('Magikarp')];
    expect(problemsOf(swapped).find(p => p.key === key)!.text).not.toBe(problemsOf(team).find(p => p.key === key)!.text);
    // Senza il meta nel voto: qui conta la chiave del problema, e con un meta di un solo Pokémon il cambio non alza il voto
    const fixes = coachFixes(team, { ...format, minUsage: 0 }, { ...sunData, ignoreMeta: true }, problemsOf(team), 'it').filter(f => f.member !== 'Pelipper');
    expect(fixes.some(f => f.member === 'Ninetales' || f.member === 'Magikarp')).toBe(true);
    for (const fix of fixes) expect(fix.solves).not.toContain(key);
  });
});

describe('classifiche condivise con Sostituisci', () => {
  it('una seconda chiamata sullo stesso team riusa le classifiche', async () => {
    const { rankingMisses } = await import('../../src/engine/coachFixes');
    const team = [...three];
    adviceOf(team, format, fixtureData);
    const after = rankingMisses();
    adviceOf(team, format, fixtureData);
    expect(rankingMisses()).toBe(after);
    // Un team nuovo invece si calcola
    adviceOf([...three], format, fixtureData);
    expect(rankingMisses()).toBeGreaterThan(after);
  });

  it('la vista per membro dopo il Coaching riusa i voti dei candidati già valutati, con lo stesso risultato', async () => {
    const { rankedReplacements } = await import('../../src/engine/coachFixes');
    const { teamGainMisses } = await import('../../src/engine/teamGain');
    const team = [...six];
    const archetype = undefined;
    adviceOf(team, format, data);
    const before = teamGainMisses();
    // Le statistiche di prova hanno pochi Pokémon: i 15 del Coaching sono già tutti i candidati
    const ranked = rankedReplacements(team, 4, format, data, 100, 'it', archetype);
    expect(teamGainMisses()).toBe(before);
    // Stesso ordine e stesso +N di un calcolo da zero (un altro team, quindi niente memoria)
    const fresh = [...six];
    const expected = rankByTeamGain(improveReplacements(fresh, 4, format, data, 100, undefined, 'it', archetype), fresh, 4, data, 'it', true, archetype);
    expect(teamGainMisses()).toBeGreaterThan(before);
    expect(ranked.map(c => [c.species, c.teamGain?.gain, c.teamGain?.penalty])).toEqual(expected.map(c => [c.species, c.teamGain?.gain, c.teamGain?.penalty]));
  });

  it('stesso risultato con e senza cache, e il conteggio degli esclusi si ripete', async () => {
    const { rankedReplacements } = await import('../../src/engine/coachFixes');
    const archetype = 'stall' as const;
    const direct = { excluded: 0 };
    const expected = rankByTeamGain(improveReplacements(six, 4, format, data, 100, undefined, 'it', archetype), six, 4, data, 'it', true, archetype, direct);
    const first = { excluded: 0 };
    const second = { excluded: 0 };
    expect(rankedReplacements(six, 4, format, data, 100, 'it', archetype, first).map(c => [c.species, c.teamGain?.gain]))
      .toEqual(expected.map(c => [c.species, c.teamGain?.gain]));
    rankedReplacements(six, 4, format, data, 100, 'it', archetype, second);
    expect(first.excluded).toBe(direct.excluded);
    expect(second.excluded).toBe(direct.excluded);
  });
});
