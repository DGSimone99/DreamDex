import { describe, expect, it } from 'vitest';
import { breakScore, chipHelps, memberRoles, roleOf, teamBreakthrough, type DuelFacts } from '../../src/engine/breakthrough';
import { singleBreakAgainst, singleRoutesAgainst } from '../../src/engine/singleBreak';
import { battleSpecies } from '../../src/engine/dex';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';
import { SAMPLE_TEAMS } from '../fixtures/sampleTeams';

const set = (species: string, item: string, ability: string, moves: string[], nature: string, evs: Partial<TeamSet['evs']>): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0, ...evs } });
const versus = (team: TeamSet[], threat: TeamSet) => singleBreakAgainst(team, threat);
const f = (dies: boolean, kills: boolean, hp: number, dealt = 0): DuelFacts => ({ dies, kills, hp, dealt });
const PLAYED = ['closes', 'stops', 'sets', 'pivot'];

describe('roleOf: la tabella dei ruoli', () => {
  it('Counter: sotto il colpo resta in piedi, la manda KO e gli resta almeno metà vita', () => {
    expect(roleOf(f(false, true, 0.94), f(false, true, 0.94), 0)).toBe('counter');
    expect(roleOf(f(false, true, 0.5), f(false, true, 0.5), 0)).toBe('counter');
    expect(roleOf(f(false, true, 0.49), f(false, true, 0.9), 0)).toBe('check');
  });
  it('Muro: la regge senza mandarla KO (anche il caso raro "solo entrando gratis")', () => {
    expect(roleOf(f(false, false, 0.98), f(false, false, 1), 0)).toBe('wall');
    expect(roleOf(f(true, false, 0), f(false, false, 1), 0)).toBe('wall');
  });
  it('Revenge Killer: sotto il colpo cade, gratis la manda KO senza farsi toccare (solo le rocce)', () => {
    expect(roleOf(f(true, false, 0), f(false, true, 0.875), 0.125)).toBe('revenge');
    expect(roleOf(f(true, false, 0), f(false, true, 0.6), 0.125)).toBe('check');
  });
  it('Sconsigliato: cade in tutti e due i modi', () => {
    expect(roleOf(f(true, false, 0), f(true, false, 0), 0)).toBe('avoid');
  });
});

describe('come entra ogni passo della giocata', () => {
  const gyarados = set('Gyarados', 'Leftovers', 'Intimidate', ['Waterfall'], 'Jolly', { atk: 252, spe: 252 });
  const garchomp = set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake'], 'Jolly', { atk: 252, spe: 252 });
  const koko = set('Tapu Koko', 'Choice Specs', 'Electric Surge', ['Thunderbolt', 'Dazzling Gleam'], 'Timid', { spa: 252, spe: 252 });
  it('il sacrificio è già in campo quando entra la minaccia, chi viene dopo un KO entra gratis', () => {
    const steps = versus([gyarados, garchomp], koko).steps;
    expect(steps.map(s => [s.result, s.entry])).toEqual([['ko', 'front'], ['closes', 'free']]);
  });
  it('chi porta il campo entra a portarlo; col pivot lento il compagno entra gratis', () => {
    const barraskewda = set('Barraskewda', 'Choice Band', 'Swift Swim', ['Liquidation', 'Close Combat'], 'Adamant', { atk: 252, spe: 252 });
    const pelipper = set('Pelipper', 'Heavy-Duty Boots', 'Drizzle', ['Scald', 'U-turn'], 'Bold', { hp: 252, def: 252 });
    const starmie = set('Starmie', 'Leftovers', 'Natural Cure', ['Psychic', 'Surf'], 'Timid', { hp: 252, spe: 252 });
    const team = [barraskewda, pelipper];
    const route = singleRoutesAgainst(team, starmie).routes.get(0)!;
    expect(route.steps[0]).toMatchObject({ species: 'Pelipper', result: 'sets', entry: 'field' });
    expect(route.steps[1]).toMatchObject({ species: 'Barraskewda', entry: 'free' });
  });
});

describe('memberRoles: il ruolo di ogni membro contro ogni minaccia', () => {
  const team = SAMPLE_TEAMS[0].team;
  const known = team.map((s, slot) => ({ s, slot })).filter(x => !!battleSpecies(x.s));
  const name = (s: TeamSet) => battleSpecies(s)?.name ?? s.species;

  it('la memoria tiene conto dei posti: tolto un membro sconosciuto davanti, i posti si spostano', () => {
    const [a, b] = team.filter(s => !!battleSpecies(s));
    const withUnknown = memberRoles([emptySet(''), a, b], fixtureData)!;
    expect(withUnknown[0].roles.map(r => r.slot)).toEqual([1, 2]);
    const without = memberRoles([a, b], fixtureData)!;
    expect(without[0].roles.map(r => r.slot)).toEqual([0, 1]);
  });

  it('una riga per minaccia, nello stesso ordine della prova; un ruolo per membro conosciuto, col suo posto', () => {
    const rows = teamBreakthrough(team, fixtureData)!.rows;
    const roles = memberRoles(team, fixtureData)!;
    expect(roles.map(r => r.species)).toEqual(rows.map(r => r.species));
    for (const row of roles) {
      expect(row.roles.map(r => r.slot)).toEqual(known.map(x => x.slot));
      expect(row.roles.map(r => r.species)).toEqual(known.map(x => name(x.s)));
    }
  });

  it('chi nella giocata la chiude, la ferma o porta il campo non è mai Sconsigliato; "Nella giocata" dice chi è entrato prima', () => {
    const rows = teamBreakthrough(team, fixtureData)!.rows;
    const roles = memberRoles(team, fixtureData)!;
    let inPlay = 0;
    roles.forEach((row, i) => {
      const steps = rows[i].steps;
      for (const member of row.roles) {
        const played = steps.some(s => s.species === member.species && PLAYED.includes(s.result));
        if (played) expect(member.role).not.toBe('avoid');
        if (member.role === 'inPlay') {
          inPlay++;
          expect(PLAYED).toContain(member.step?.result);
          const idx = steps.indexOf(member.step!);
          expect(idx).toBeGreaterThanOrEqual(0);
          expect(member.after).toEqual([...new Set(steps.slice(0, idx).map(s => s.species).filter(s => s !== member.species))]);
        }
        if (!steps.some(s => s.species === member.species)) expect(member.step).toBeUndefined();
      }
    });
    // Il caso c'è davvero nei team di prova (dal 2026-12-01, col pivot, non più nel primo: Corviknight esce col pivot)
    const all = inPlay + SAMPLE_TEAMS.slice(1).reduce((n, sample) => n + memberRoles(sample.team, fixtureData)!.reduce((m, row) => m + row.roles.filter(r => r.role === 'inPlay').length, 0), 0);
    expect(all).toBeGreaterThan(0);
  });

  it('senza meta niente prova e niente ruoli', () => {
    const noMeta = { stats: null, sets: null, formatId: 'ou' as const };
    expect(teamBreakthrough(team, noMeta)).toBeNull();
    expect(memberRoles(team, noMeta)).toBeNull();
  });

  it('un team di 3 membri: 3 ruoli per riga', () => {
    const roles = memberRoles(team.slice(0, 3), fixtureData)!;
    expect(roles.length).toBeGreaterThan(0);
    for (const row of roles) expect(row.roles).toHaveLength(3);
  });

  it('lo stesso team dà lo stesso risultato (in memoria)', () => {
    expect(memberRoles(team, fixtureData)).toBe(memberRoles(team, fixtureData));
  });
});

describe('la giocata migliore', () => {
  it('Chip damage: chi cade nella giocata e il suo danno serve a chi la manda KO dopo (2026-12-01, utente)', () => {
    let seen = 0;
    for (const sample of SAMPLE_TEAMS) {
      const rows = teamBreakthrough(sample.team, fixtureData)!.rows;
      const roles = memberRoles(sample.team, fixtureData)!;
      rows.forEach((row, i) => roles[i].roles.forEach(member => {
        if (member.role !== 'chip') return;
        seen++;
        // Cade nella giocata, subito prima di chi la chiude o la ferma, e il suo danno serve
        const at = row.steps.findIndex(s => s.species === member.species && s.result === 'ko' && !s.carrier);
        expect(at).toBeGreaterThanOrEqual(0);
        const next = row.steps[at + 1];
        expect(['closes', 'stops']).toContain(next.result);
        expect(chipHelps(row.steps[at], next, roles[i].roles.find(r => r.species === next.species)!)).toBe(true);
      }));
      // Chi esce col pivot nella giocata non è "non mandarlo"
      rows.forEach((_row, i) => roles[i].roles.forEach(member => { if (member.step?.result === 'pivot') expect(member.role).not.toBe('avoid'); }));
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('la giocata migliore non cambia (valori registrati; dal 2026-12-01 il voto usa le strade e il sacrificio è già in campo; dal 2026-12-02 il primo ingresso al buio; dal 2026-12-09 Unburden, cali di statistiche e Sucker Punch; dal 2026-12-10 il motore unico; dal 2026-12-15 le mosse pivot solo per uscire)', () => {
    const before = [76.86657260103831, 67.88788040469103, 86.33870088990503];
    const bestOnly = (k: number) => { const rows = teamBreakthrough(SAMPLE_TEAMS[k].team, fixtureData)!.rows; return rows.reduce((acc, row) => acc + breakScore(row.lost), 0) / rows.length; };
    before.forEach((value, k) => expect(bestOnly(k)).toBeCloseTo(value, 9));
  });
});

describe('memberRoles con Imposter (2026-12-03)', () => {
  it('i ruoli vedono Ditto trasformato: dove nella prova Ditto la chiude entrando gratis, non è mai Sconsigliato', () => {
    const ditto = set('Ditto', 'Choice Scarf', 'Imposter', ['Transform'], 'Relaxed', { hp: 248, def: 252 });
    const team = [...SAMPLE_TEAMS[0].team.filter(s => !!battleSpecies(s)).slice(0, 5), ditto];
    const rows = teamBreakthrough(team, fixtureData)!.rows;
    const roles = memberRoles(team, fixtureData)!;
    let seen = 0;
    rows.forEach((_row, i) => {
      const role = roles[i].roles.find(r => r.species === 'Ditto')!;
      // Lo scambio gratis di Ditto (trasformato) contro la minaccia intatta
      expect(role.facts.free.dealt).toBeGreaterThan(0);
      if (role.facts.free.kills && !role.facts.free.dies) { seen++; expect(role.role).not.toBe('avoid'); }
    });
    expect(seen).toBeGreaterThan(0);
  });
});
