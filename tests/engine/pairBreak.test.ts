import { describe, expect, it } from 'vitest';
import { duelLog, LOST_FOR_ZERO, memberRoles, pairMetaPending, pairMetaRows, pairMetaThreatCount, primePairMeta, teamBreakthrough } from '../../src/engine/breakthrough';
import type { EngineData } from '../../src/engine/data';
import { PAIR_LOST_FREE, pairPick, pairRoutes, pairRouteScore, pairScore, shownPair, type PairPlay, type PairRow } from '../../src/engine/pairBreak';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature: 'Adamant', evs: { atk: 252, spe: 252, hp: 4 } });
const doublesData: EngineData = { ...fixtureData, formatId: 'natdexdoubles' };
const team: TeamSet[] = [
  mk('Torkoal', 'Drought', ['Eruption', 'Earth Power', 'Protect']),
  mk('Venusaur', 'Chlorophyll', ['Sludge Bomb', 'Energy Ball', 'Protect']),
  mk('Garchomp', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Protect']),
  mk('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot']),
  mk('Rillaboom', 'Grassy Surge', ['Fake Out', 'Grassy Glide', 'Wood Hammer', 'U-turn']),
  mk('Amoonguss', 'Regenerator', ['Rage Powder', 'Spore', 'Pollen Puff', 'Protect']),
];
/** Sei Pokémon che non fanno danno a nessuno: nessuna coppia ferma niente. */
const harmless: TeamSet[] = ['Blissey', 'Chansey', 'Toxapex', 'Cresselia', 'Porygon2', 'Clefable'].map(s => mk(s, '', ['Protect']));

describe('il punteggio della prova del doppio', () => {
  it('pairScore: pieno fino alla franchigia (un terzo, come il singolo), zero da due', () => {
    expect(PAIR_LOST_FREE).toBeCloseTo(1 / 3);
    expect(pairScore(0)).toBe(100); expect(pairScore(PAIR_LOST_FREE)).toBe(100);
    expect(pairScore(1)).toBeCloseTo(60); expect(pairScore(2)).toBe(0); expect(pairScore(3)).toBe(0);
  });

  it('pairRouteScore: 70% la prima coppia, 30% una seconda senza membri in comune', () => {
    // La seconda migliore (0+2) ha un membro in comune con la prima: conta la migliore separata (2+3)
    expect(pairRouteScore([{ a: 0, b: 1, lost: 0 }, { a: 0, b: 2, lost: 0 }, { a: 2, b: 3, lost: 1 }])).toBeCloseTo(88);
    // Meglio due coppie separate discrete che una ottima senza una seconda separata
    expect(pairRouteScore([{ a: 0, b: 1, lost: 0 }, { a: 0, b: 2, lost: 0.8 }, { a: 1, b: 3, lost: 0.8 }, { a: 2, b: 3, lost: 2 }])).toBeCloseTo(72);
    // Una sola coppia (team di 2 o 3 membri): solo il 70%
    expect(pairRouteScore([{ a: 0, b: 1, lost: 0 }, { a: 0, b: 2, lost: 1 }, { a: 1, b: 2, lost: 2 }])).toBeCloseTo(70);
    expect(pairRouteScore([])).toBe(0);
  });

  it('pairPick: le due coppie del voto (quelle della scheda)', () => {
    const plays = [{ a: 0, b: 1, lost: 0 }, { a: 0, b: 2, lost: 0 }, { a: 2, b: 3, lost: 1 }];
    const pick = pairPick(plays);
    expect([pick.first, pick.second]).toEqual([plays[0], plays[2]]);
    expect(pick.score).toBeCloseTo(88);
    // Nessun'altra coppia separata la ferma: niente seconda
    expect(pairPick([{ a: 0, b: 1, lost: 0 }, { a: 2, b: 3, lost: 2 }]).second).toBeNull();
    // Nessuna coppia la ferma
    expect(pairPick([{ a: 0, b: 1, lost: 2 }])).toEqual({ first: null, second: null, score: 0 });
  });
});

describe('la prova del Meta in doppio', () => {
  const proof = teamBreakthrough(team, doublesData)!;

  it('una riga per minaccia, voti fra 0 e 100, il valore è la loro media', () => {
    expect(proof.rows.length).toBeGreaterThan(0);
    for (const row of proof.rows) { expect(row.score).toBeGreaterThanOrEqual(0); expect(row.score).toBeLessThanOrEqual(100); }
    expect(proof.value).toBeCloseTo(proof.rows.reduce((acc, r) => acc + r.score, 0) / proof.rows.length);
  });

  it('i membri persi vengono dal voto, e ogni riga porta i risultati contro i compagni della minaccia', () => {
    for (const row of proof.rows) {
      expect(row.lost).toBeCloseTo(LOST_FOR_ZERO * (1 - row.score / 100));
      expect(row.pairs!.length).toBeGreaterThan(0);
      expect(row.pairs!.reduce((acc, p) => acc + p.weight, 0)).toBeCloseTo(1);
      expect(row.pairs![0].pairs).toHaveLength(15);
      expect(row.front).toEqual([]);
    }
  });

  it('ogni strada ha due passi: il compagno di coppia e chi la manda KO; nessun diario dei turni', () => {
    const routes = proof.rows.flatMap(r => r.routes);
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      expect(route.steps).toHaveLength(2);
      expect(['ally', 'ko']).toContain(route.steps[0].result);
      expect(route.steps[1].result).toBe('closes');
      expect(route.steps[1].species).toBe(route.species);
      expect(route.lost).toBeLessThan(LOST_FOR_ZERO);
      expect(duelLog(route.steps[0])).toBeNull(); expect(duelLog(route.steps[1])).toBeNull();
    }
  });

  it('in doppio i ruoli per membro non ci sono', () => {
    expect(memberRoles(team, doublesData)).toBeNull();
  });

  it('un team che non fa danno non ferma nessuna minaccia: 2 membri persi e il malus "senza risposta"', () => {
    const none = teamBreakthrough(harmless, doublesData)!;
    expect(none.value).toBe(0);
    for (const row of none.rows) { expect(row.lost).toBe(LOST_FOR_ZERO); expect(row.routes).toEqual([]); expect(row.steps).toEqual([]); }
    const rating = rateTeam(harmless, doublesData)!;
    expect(rating.penalty.items.some(i => i.key?.startsWith('unanswered:'))).toBe(true);
  });

  it('con un solo membro conosciuto non ci sono coppie: voto zero, nessun errore', () => {
    const one = teamBreakthrough([team[0]], doublesData)!;
    expect(one.rows.every(r => r.score === 0 && r.lost === LOST_FOR_ZERO)).toBe(true);
  });

  it('senza membri conosciuti o senza meta: null, come nel singolo', () => {
    expect(teamBreakthrough([], doublesData)).toBeNull();
    expect(teamBreakthrough(team, { stats: null, sets: {}, formatId: 'natdexdoubles' })).toBeNull();
  });

  it('il singolo non passa di qui: le sue righe non hanno compagni né coppie', () => {
    const singles = teamBreakthrough(team, fixtureData)!;
    expect(singles.rows.every(r => r.partner === undefined && r.pairs === undefined && r.front.length === team.length)).toBe(true);
  });
});

describe('le strade mostrate in doppio', () => {
  const play = (a: number, b: number, lost: number, closer: number | null): PairPlay => ({ a, b, lost, closer, hp: [0.5, 0.5] });
  const pr = (partner: string, plays: PairPlay[]): PairRow => ({ partner, weight: 1 / 3, score: 0, pairs: plays });
  const names = ['A', 'B', 'C'];

  it('si mostra il primo compagno contro cui almeno una coppia la ferma', () => {
    const rows = [pr('X', [play(0, 1, 2, null)]), pr('Y', [play(0, 1, 0.4, 1)]), pr('Z', [play(0, 1, 0.1, 0)])];
    expect(shownPair(rows)?.partner).toBe('Y');
    expect(shownPair([pr('X', [play(0, 1, 2, null)])])).toBeUndefined();
  });

  it('una coppia che la ferma senza darle il colpo finale (cade per il Terremoto del suo compagno) è una strada lo stesso', () => {
    const routes = pairRoutes(pr('X', [play(0, 1, 0.6, null), play(1, 2, 0.9, 2), play(0, 2, 2, null)]), names);
    expect(routes.map(r => [r.species, r.lost])).toEqual([['A', 0.6], ['C', 0.9]]);
    expect(routes[0].steps.map(s => s.species)).toEqual(['B', 'A']);
  });
});

describe('la riga in doppio parla della coppia mostrata', () => {
  it('se ha strade, il compagno indicato è quello contro cui sono giocate, e la prima strada è la coppia migliore contro di lui', () => {
    const proof = teamBreakthrough(team, doublesData)!;
    for (const row of proof.rows) {
      if (!row.routes.length) { expect(row.pairs!.every(p => (p.pairs[0]?.lost ?? 2) >= LOST_FOR_ZERO)).toBe(true); continue; }
      const shown = row.pairs!.find(p => p.partner === (row.partner ?? null))!;
      expect(row.routes[0].lost).toBeCloseTo(shown.pairs[0].lost);
    }
  });
});

describe('la prova del doppio divisa fra i calcoli in sottofondo', () => {
  it('le righe fatte a pezzi e rimesse insieme sono la prova intera', () => {
    const whole = teamBreakthrough(team, doublesData)!;
    const count = pairMetaThreatCount(doublesData);
    expect(count).toBe(whole.rows.length);
    const even = Array.from({ length: count }, (_, i) => i).filter(i => i % 2 === 0);
    const odd = Array.from({ length: count }, (_, i) => i).filter(i => i % 2 === 1);
    const rows = new Array(count);
    pairMetaRows(team, doublesData, even).forEach((row, k) => { rows[even[k]] = row; });
    pairMetaRows(team, doublesData, odd).forEach((row, k) => { rows[odd[k]] = row; });
    expect(rows).toEqual(whole.rows);
  });

  it('il risultato arrivato da fuori (una copia) va in memoria e il voto lo ritrova', () => {
    const five = team.slice(0, 5);
    expect(pairMetaPending(five, doublesData)).toBe(true);
    const count = pairMetaThreatCount(doublesData);
    const rows = JSON.parse(JSON.stringify(pairMetaRows(five, doublesData, Array.from({ length: count }, (_, i) => i))));
    primePairMeta(five, doublesData, rows);
    expect(pairMetaPending(five, doublesData)).toBe(false);
    const proof = teamBreakthrough(five, doublesData)!;
    // Il set della minaccia è di nuovo quello del motore, non la copia
    expect(proof.rows[0].set).not.toBe(rows[0].set);
    expect(proof.rows.map(r => r.score)).toEqual(rows.map((r: { score: number }) => r.score));
    // Nel singolo non serve
    expect(pairMetaPending(team, fixtureData)).toBe(false);
    expect(pairMetaThreatCount(fixtureData)).toBe(0);
  });
});
