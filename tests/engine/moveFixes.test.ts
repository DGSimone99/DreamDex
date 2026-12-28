import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { coreMoves } from '../../src/engine/bestPreset';
import { getMove } from '../../src/engine/dex';
import { DEFAULT_FORMAT, type Format } from '../../src/engine/format';
import { initBans } from '../../src/engine/formats';
import { illegalParts } from '../../src/engine/learnsets';
import { fitsAttackSide, fitsSet, keepMoveFixes, moveFixes, moveKey, moveSwaps, MOVE_FIXES_PER_MEMBER, ZERO_GAIN_TRIES, type MoveFix } from '../../src/engine/moveFixes';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { rankByTeamGain } from '../../src/engine/teamGain';
import { fixtureData, fixtureStats } from '../fixtures/data';

const format = DEFAULT_FORMAT;
const data = { ...fixtureData, formatId: format.formatId };
const mk = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs']): TeamSet => ({ ...emptySet(species), item, ability, moves, nature, evs });
// Un Balance completo senza hazard (Toxapex senza Toxic Spikes: col set comune ne avrebbe 0,75): il cambio ovvio è
// Stealth Rock su Great Tusk (tabella 2026-11-01: gli hazard sono importanti)
const six = [...['Great Tusk', 'Gholdengo'].map(n => mostCommonSet(fixtureStats, n)!),
  mk('Toxapex', 'Black Sludge', 'Regenerator', ['Recover', 'Toxic', 'Surf', 'Haze'], 'Bold', { hp: 252, def: 252, spd: 4 }),
  mk('Corviknight', 'Leftovers', 'Pressure', ['Roost', 'Brave Bird', 'Defog', 'U-turn'], 'Impish', { hp: 248, def: 168, spd: 92 }),
  mk('Dragonite', 'Heavy-Duty Boots', 'Multiscale', ['Dragon Dance', 'Extreme Speed', 'Earthquake', 'Roost'], 'Adamant', { atk: 252, spe: 252 }),
  mk('Kingambit', 'Black Glasses', 'Supreme Overlord', ['Swords Dance', 'Kowtow Cleave', 'Sucker Punch', 'Iron Head'], 'Adamant', { hp: 200, atk: 252, spe: 56 })];
const fixesOf = (team: TeamSet[], d = data, f: Format = format) => moveFixes(team, f, d, 'it');

describe('cambi di mossa', () => {
  let fixes: MoveFix[] = [];
  beforeAll(() => { fixes = fixesOf(six); });
  afterEach(() => initBans(null));

  it('solo cambi che alzano il voto (o a pari voto che risolvono), con una sola mossa diversa', () => {
    expect(fixes.length).toBeGreaterThan(0);
    for (const f of fixes) {
      expect(f.gain > 0 || (f.gain === 0 && f.solves.length > 0)).toBe(true);
      expect(f.set.moves[f.slot]).toBe(f.to);
      expect(f.from).toBe(six[f.index].moves[f.slot] ?? '');
      six[f.index].moves.forEach((m, i) => { if (i !== f.slot) expect(f.set.moves[i]).toBe(m); });
    }
  });

  it('niente mosse core tolte, niente doppioni', () => {
    for (const f of fixes) {
      expect(coreMoves(six[f.index], data, 9)).not.toContain(f.from);
      expect(six[f.index].moves).not.toContain(f.to);
    }
  });

  it('al massimo tre per membro', () => {
    six.forEach((_, index) => expect(fixes.filter(f => f.index === index).length).toBeLessThanOrEqual(MOVE_FIXES_PER_MEMBER));
  });

  it('stesso +N di Sostituisci', () => {
    for (const f of fixes) {
      expect(rankByTeamGain([{ set: f.set, score: 0 }], six, f.index, data, 'it')[0].teamGain!.gain).toBe(f.gain);
    }
  });

  it('mosse oltre la generazione del formato o vietate dal formato: mai proposte', () => {
    // Stealth Rock si propone a Great Tusk…
    expect(fixes.some(f => f.to === 'Stealth Rock')).toBe(true);
    // …ogni proposta rispetta il limite di generazione
    const gen3 = { ...format, genLimit: 3 };
    for (const f of fixesOf(six, data, gen3)) expect(getMove(f.to)!.gen).toBeLessThanOrEqual(3);
    expect(fixesOf(six, data, gen3).some(f => f.to === 'Stealth Rock')).toBe(false);
    // …né si propone se il formato la vieta, anche con Custom Skillset
    initBans({ ou: { moves: ['Stealth Rock'], abilities: [], items: [], species: [] } });
    expect(fixesOf(six).filter(f => f.to === 'Stealth Rock')).toEqual([]);
    expect(fixesOf(six.map(s => ({ ...s, customSkillset: true }))).filter(f => f.to === 'Stealth Rock')).toEqual([]);
  });

  describe('Sunkern con le mosse di Great Tusk', () => {
    // Statistiche di prova: Sunkern usa le mosse di Great Tusk, che non impara
    const tuskMoves = ['Headlong Rush', 'Rapid Spin', 'Close Combat', 'Ice Spinner', 'Stealth Rock'];
    const local = () => ({ ...data, stats: { ...fixtureStats, pokemon: { ...fixtureStats.pokemon, Sunkern: fixtureStats.pokemon['Great Tusk'] } } });
    // Lo stesso team con Sunkern (una mossa sola) al sesto posto
    const junk = (species: string): TeamSet => ({ ...emptySet(species), moves: ['Splash'] });
    const withSunkern = six.map((s, i) => (i === 5 ? junk('Sunkern') : s));
    const sunkernTo = (team: TeamSet[]) => fixesOf(team, local()).filter(f => f.index === 5);
    const custom = withSunkern.map((s, i) => (i === 5 ? { ...s, customSkillset: true } : s));

    it('un membro con una sola mossa riempie uno slot vuoto', () => {
      expect(sunkernTo(custom).some(f => f.slot >= 1 && f.from === '')).toBe(true);
    });

    it('mosse non legali solo con Custom Skillset', () => {
      expect(sunkernTo(withSunkern).filter(f => tuskMoves.includes(f.to))).toEqual([]);
      expect(sunkernTo(custom).filter(f => tuskMoves.includes(f.to)).length).toBeGreaterThan(0);
    });
  });

  it('senza statistiche o con un solo membro, niente', () => {
    expect(moveFixes(six, format, { ...data, stats: null }, 'it')).toEqual([]);
    expect(moveFixes(six.slice(0, 1), format, data, 'it')).toEqual([]);
  });
});

describe('keepMoveFixes', () => {
  type Delta = { solves: string[]; brings: string[] };
  const delta = (solves: string[] = [], brings: string[] = []): Delta => ({ solves, brings });
  const keep = (items: { to: string; gain: number; penalty?: number; d: Delta }[]) =>
    keepMoveFixes(items.map(({ d, ...c }) => ({ ...c, ...d })), MOVE_FIXES_PER_MEMBER).map(c => c.to);

  it('voto in più: sempre; a pari voto solo se risolve e non porta problemi nuovi; voto in meno: mai', () => {
    const kept = keep([
      { to: 'up', gain: 2, d: delta() },
      { to: 'zeroSolves', gain: 0, d: delta(['a']) },
      { to: 'zeroNothing', gain: 0, d: delta() },
      { to: 'zeroNew', gain: 0, d: delta(['a'], ['b']) },
      { to: 'down', gain: -1, d: delta(['a']) },
    ]);
    expect(kept).toEqual(['zeroSolves', 'up']);
  });

  it('un ruolo d\'aiuto perso toglie un punto al voto in più: il +1 vale come un pari, il +3 resta', () => {
    // Toxic → un attacco per +1: non si propone; Toxic → Defog per +3 (risolve il controllo hazard): sì, e col suo +3
    expect(keep([
      { to: 'defog', gain: 3, penalty: 1, d: delta(['removal']) },
      { to: 'attack', gain: 1, penalty: 1, d: delta() },
    ])).toEqual(['defog']);
    // A pari netto si propone solo se risolve qualcosa senza problemi nuovi
    expect(keep([{ to: 'solves', gain: 1, penalty: 1, d: delta(['a']) }])).toEqual(['solves']);
    // Chi non perde niente passa davanti a chi perde un ruolo a parità di voto vero
    expect(keep([{ to: 'keeps', gain: 2, d: delta() }, { to: 'loses', gain: 3, penalty: 2, d: delta() }])).toEqual(['keeps', 'loses']);
  });

  it('il limite per membro dopo il filtro: chi risolve prima di chi no, poi dal voto più alto', () => {
    const kept = keep([
      { to: 'p3', gain: 3, d: delta() }, { to: 'p2', gain: 2, d: delta() }, { to: 'p1', gain: 1, d: delta() },
      { to: 'zero', gain: 0, d: delta(['a']) },
    ]);
    expect(kept).toEqual(['zero', 'p3', 'p2']);
  });

  it(`a pari voto se ne guardano al massimo ${ZERO_GAIN_TRIES}; ci si ferma quando ce ne sono abbastanza che risolvono`, () => {
    const zeros = Array.from({ length: 6 }, (_, i) => ({ to: `z${i}`, gain: 0, d: delta(i === ZERO_GAIN_TRIES ? ['a'] : []) }));
    expect(keep(zeros)).toEqual([]);
    const solving = ['a', 'b', 'c', 'd'].map((to, i) => ({ to, gain: 5 - i, d: delta([to]) }));
    expect(keep([...solving, { to: 'z', gain: 0, d: delta(['x']) }])).toEqual(['a', 'b', 'c']);
  });
});

describe('mosse che non può avere (2026-12-27): si correggono prima di cambiare Pokémon', () => {
  const broken = (moves: string[]) => six.map((s, i) => (i === 3 ? { ...s, moves } : s));

  it('due mosse non legali: un cambio solo le corregge tutte e due, anche se il voto non sale', () => {
    const team = broken(['Roost', 'Trick Room', 'Calm Mind', 'U-turn']);
    const repair = fixesOf(team).find(f => f.index === 3 && f.more?.length);
    expect(repair).toBeDefined();
    expect(moveSwaps(repair!).map(m => m.from).sort()).toEqual(['Calm Mind', 'Trick Room']);
    expect(illegalParts(repair!.set, 9).moves).toEqual([]);
    expect(new Set(repair!.set.moves).size).toBe(4);
    expect(repair!.solves.some(key => key.startsWith('rules:'))).toBe(true);
    expect(repair!.brings ?? []).not.toContainEqual(expect.stringMatching(/^rules:/));
  });

  it('una sola: c\'è sempre almeno un cambio che la toglie', () => {
    const fixes = fixesOf(broken(['Roost', 'Trick Room', 'Defog', 'U-turn']));
    expect(fixes.some(f => f.index === 3 && f.from === 'Trick Room' && f.solves.some(key => key.startsWith('rules:')))).toBe(true);
  });
});

describe('le mosse proposte vanno col set (2026-12-27)', () => {
  const hippo = mk('Hippowdon', 'Choice Specs', 'Sand Stream', ['Trick Room', 'Calm Mind', 'Earth Power', 'Stealth Rock'], 'Quiet', { hp: 252, spa: 252, spd: 4 });
  const tusk = mk('Great Tusk', 'Leftovers', 'Protosynthesis', ['Earthquake', 'Close Combat', 'Stealth Rock', 'Rapid Spin'], 'Jolly', { atk: 252, spe: 252, hp: 4 });
  const chomp = mk('Garchomp', 'Choice Band', 'Rough Skin', ['Earthquake', 'Outrage', 'Stone Edge', 'Swords Dance'], 'Jolly', { atk: 252, spe: 252, hp: 4 });
  const pelipper = mk('Pelipper', 'Damp Rock', 'Drizzle', ['Hurricane', 'Surf', 'U-turn', 'Roost'], 'Bold', { hp: 248, def: 252, spd: 8 });
  // I dati finti non li hanno: le mosse e gli strumenti più usati, in piccolo
  const used = (moves: string[], items: string[]) => ({ usage: 0.1, count: 100, abilities: {}, teraTypes: {}, spreads: {}, teammates: {}, checks: {}, items: Object.fromEntries(items.map((x, i) => [x, 1 - i / 10])), moves: Object.fromEntries(moves.map((x, i) => [x, 1 - i / 10])) });
  const rich = { ...data, stats: { ...fixtureStats, pokemon: { ...fixtureStats.pokemon,
    Hippowdon: used(['Earthquake', 'Slack Off', 'Stealth Rock', 'Whirlwind', 'Toxic', 'Ice Beam'], ['Leftovers', 'Smooth Rock']),
    Garchomp: used(['Earthquake', 'Outrage', 'Stone Edge', 'Swords Dance', 'Stealth Rock'], ['Choice Band', 'Life Orb']),
  } } } as unknown as typeof data;

  it('niente attacchi fisici su un attaccante speciale, e viceversa; le mosse utili sì', () => {
    expect(fitsAttackSide(hippo, 'Ice Fang')).toBe(false);
    expect(fitsAttackSide(hippo, 'Earth Power')).toBe(true);
    expect(fitsAttackSide(tusk, 'Ice Beam')).toBe(false);
    expect(fitsAttackSide(tusk, 'Ice Spinner')).toBe(true);
    for (const move of ['Slack Off', 'U-turn', 'Knock Off', 'Rapid Spin', 'Seismic Toss', 'Foul Play', 'Body Press']) expect(fitsAttackSide(hippo, move)).toBe(true);
    // Un muro senza punti in attacco può avere tutte e due
    expect(['Ice Beam', 'Brave Bird'].map(m => fitsAttackSide(mk('Pelipper', 'Leftovers', 'Drizzle', [], 'Calm', { hp: 252, spd: 252 }), m))).toEqual([true, true]);
  });

  it('con uno strumento Scelta non si aggiungono altre mosse di stato', () => {
    expect(fitsSet({ ...hippo, moves: ['Body Slam', 'Whirlwind', 'Earth Power', 'Stealth Rock'] }, 'Whirlwind')).toBe(false);
    expect(fitsSet({ ...hippo, moves: ['Ice Beam', 'Flash Cannon', 'Earth Power', 'Stealth Rock'] }, 'Ice Beam')).toBe(true);
    // Una sola (Defog con la Choice Scarf si gioca) va bene, e Trick passa lo strumento
    for (const moves of [['Hydro Pump', 'Volt Switch', 'Thunderbolt', 'Defog'], ['Trick', 'Volt Switch', 'Will-O-Wisp', 'Defog']]) expect(fitsSet(mk('Rotom-Wash', 'Choice Scarf', 'Levitate', moves, 'Timid', { spa: 252 }), 'Defog')).toBe(true);
    expect(fitsSet({ ...hippo, item: 'Assault Vest', moves: ['Whirlwind'] }, 'Whirlwind')).toBe(false);
    expect(fitsSet({ ...hippo, item: 'Leftovers', moves: ['Whirlwind', 'Slack Off', 'Toxic', 'Stealth Rock'] }, 'Toxic')).toBe(true);
  });

  it('un set sbagliato si corregge in uno che si può giocare', () => {
    const fixes = fixesOf([pelipper, hippo, tusk], rich).filter(f => f.member === 'Hippowdon' && f.solves.some(k => k.startsWith('rules:')));
    expect(fixes.length).toBeGreaterThan(0);
    for (const f of fixes) {
      for (const m of moveSwaps(f)) expect(fitsAttackSide(hippo, m.to), m.to).toBe(true);
      if (/^Choice /.test(f.set.item)) expect(f.set.moves.filter(m => getMove(m)?.category === 'Status').length).toBeLessThanOrEqual(1);
    }
  });

  it('se è lo strumento a rendere inutili le mosse, si cambia anche quello', () => {
    const team = [pelipper, chomp, tusk];
    const fixes = fixesOf(team, rich).filter(f => f.item);
    expect(fixes.some(f => f.member === 'Garchomp')).toBe(true);
    for (const f of fixes) {
      expect(f.set.item).toBe(f.item!.to);
      expect(f.item!.from).toBe(team[f.index].item);
      expect(f.item!.to).not.toMatch(/^Choice /);
      expect(moveKey(f)).toContain(f.item!.to);
      for (const m of moveSwaps(f)) expect(f.set.moves[m.slot]).toBe(m.to);
    }
    expect(moveSwaps({ slot: -1, from: '', to: '', item: { from: 'Choice Band', to: 'Life Orb' } })).toEqual([]);
  });
});
