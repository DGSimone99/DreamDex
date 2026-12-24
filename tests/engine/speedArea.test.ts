import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { teamSpeedArea, teamSpeedOf } from '../../src/engine/speedArea';
import { softScore } from '../../src/engine/scale';
import { fixtureData } from '../fixtures/data';

const set = (species: string, item: string, ability: string, moves: string[], nature = 'Jolly'): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { spe: 252 } });
const noMeta: EngineData = { stats: null, sets: null };
const dragapult = set('Dragapult', 'Choice Specs', 'Infiltrator', ['Draco Meteor', 'Shadow Ball', 'Flamethrower', 'U-turn'], 'Timid');
const valiant = set('Iron Valiant', 'Booster Energy', 'Quark Drive', ['Moonblast', 'Close Combat', 'Knock Off', 'Encore'], 'Timid');
const toxapex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Scald', 'Recover', 'Toxic', 'Haze'], 'Bold');

describe('area Velocità', () => {
  it("l'area è la Velocità più il plus del controllo; il controllo è in punti e non toglie mai", () => {
    const web = set('Ribombee', 'Focus Sash', 'Shield Dust', ['Sticky Web', 'Moonblast'], 'Timid');
    const team = [dragapult, valiant, toxapex, web];
    const area = teamSpeedArea(team, noMeta);
    expect(area.value).toBe(teamSpeedOf(area.members, m => m.total));
    expect(area.speed).toBe(teamSpeedOf(area.members, m => m.own));
    expect(area.control).toBe(area.value - area.speed);
    expect(area.control).toBeGreaterThan(0);
    expect(area.value).toBeLessThan(100);
    const none = teamSpeedArea([dragapult, valiant, toxapex], noMeta);
    expect(none.control).toBe(0);
    expect(none.sources).toEqual([]);
  });

  it('chi porta il controllo: la mossa e quanti punti aggiunge', () => {
    const whimsi = set('Whimsicott', 'Leftovers', 'Prankster', ['Tailwind', 'Moonblast'], 'Timid');
    const chomp = set('Garchomp', 'Rocky Helmet', 'Rough Skin', ['Earthquake'], 'Jolly');
    const area = teamSpeedArea([whimsi, chomp, toxapex], noMeta);
    const tail = area.sources.find(src => src.move === 'Tailwind')!;
    expect(tail).toMatchObject({ condition: 'tailwind', by: ['Whimsicott'] });
    expect(tail.plus).toBeGreaterThan(0);
    // Il guadagno di Garchomp dice da chi viene: non è lui ad avere Tailwind
    expect(area.members.find(m => m.species === 'Garchomp')!.gains.find(g => g.condition === 'tailwind')!.by).toEqual(['Whimsicott']);
  });

  it('paralisi e cali di Velocità non contano più (li gioca il Meta)', () => {
    const clef = set('Clefable', 'Leftovers', 'Magic Guard', ['Thunder Wave', 'Moonblast'], 'Bold');
    const area = teamSpeedArea([clef, dragapult, toxapex], noMeta);
    expect(area.sources).toEqual([]);
    expect(area.control).toBe(0);
  });

  it("nel voto: il valore dell'area è quello di teamSpeedArea", () => {
    const rating = rateTeam([dragapult, valiant, toxapex], fixtureData)!;
    expect(rating.areas.find(a => a.key === 'speed')!.value).toBe(teamSpeedArea([dragapult, valiant, toxapex], fixtureData).value);
    expect(rating.speed.members).toHaveLength(3);
  });

  it('anche chi non attacca conta (Toxapex lento abbassa la Velocità del team)', () => {
    expect(teamSpeedArea([dragapult, valiant, toxapex], noMeta).speed).toBeLessThan(teamSpeedArea([dragapult, valiant], noMeta).speed);
  });

  it('col meta e senza: due gruppi di confronto diversi', () => {
    const team = [dragapult, valiant, toxapex];
    const on = teamSpeedArea(team, fixtureData);
    const off = teamSpeedArea(team, { ...fixtureData, ignoreMeta: true });
    expect(on.members[2].raw).not.toBeCloseTo(off.members[2].raw, 5);
  });

  it('Trick Room è una condizione: la Velocità resta, e guadagna chi è adatto (i lenti), non chi è veloce', () => {
    const hatt = set('Hatterene', 'Life Orb', 'Magic Bounce', ['Trick Room', 'Psychic', 'Dazzling Gleam', 'Mystical Fire'], 'Quiet');
    const slowpex = { ...toxapex, evs: {}, nature: 'Relaxed' };
    const tr = [hatt, slowpex, dragapult];
    expect(rateTeam(tr, noMeta)!.areas.map(a => a.key)).toContain('speed');
    const area = teamSpeedArea(tr, noMeta);
    const room = (name: string) => area.members.find(m => m.species === name)!.gains.find(g => g.condition === 'trickroom');
    expect(room('Toxapex')!.source).toBe('Trick Room');
    // Trick Room di un compagno vale al turno 1: il guadagno massimo è un terzo
    expect(room('Toxapex')!.gain).toBeGreaterThan(0.15);
    expect(room('Toxapex')!.gain).toBeCloseTo(1 / 3);
    expect(room('Dragapult')).toBeUndefined();
    // Senza Trick Room la condizione non c'è
    expect(teamSpeedArea([slowpex, dragapult], noMeta).members.some(m => m.gains.some(g => g.condition === 'trickroom'))).toBe(false);
  });

  it('team vuoto o di sconosciuti: 0, niente NaN', () => {
    expect(teamSpeedArea([], noMeta).value).toBe(0);
    expect(teamSpeedArea([set('Fakemon', '', '', [])], noMeta).value).toBe(0);
  });
});

describe('rivali senza meta', () => {
  it('i Pokémon del tier del formato: in Ubers giocano anche gli OU', async () => {
    const { tierSpecies } = await import('../../src/engine/speed');
    expect(tierSpecies('ou').length).toBeGreaterThan(0);
    expect(tierSpecies('ubers').length).toBeGreaterThan(tierSpecies('ou').length);
  });
});

describe('malus: Trick Room in un team veloce', () => {
  const fast = (species: string) => set(species, 'Life Orb', '', ['Thunderbolt'], 'Timid');
  const hatt = set('Hatterene', 'Focus Sash', 'Magic Bounce', ['Trick Room', 'Psychic'], 'Quiet');

  it('−1 per ogni membro veloce (supera almeno metà del meta), al massimo −3', () => {
    const team = [hatt, fast('Regieleki'), fast('Dragapult'), fast('Iron Bundle'), fast('Electrode-Hisui'), fast('Meowscarada')];
    const rating = rateTeam(team, fixtureData)!;
    const item = rating.penalty.items.find(i => i.text.startsWith('Distortozona di Hatterene rallenta'))!;
    expect(item.points).toBe(3);
    const two = rateTeam([hatt, fast('Regieleki'), fast('Dragapult'), toxapex], fixtureData)!;
    expect(two.penalty.items.find(i => i.text.startsWith('Distortozona'))!.points).toBe(2);
  });

  it('conta solo se almeno metà del team è veloce; la Trick Room non è mai un "Setter a vuoto" (2026-12-24)', () => {
    const slow = (species: string) => set(species, 'Leftovers', '', ['Body Slam'], 'Brave');
    const keys = (team: TeamSet[]) => rateTeam(team, fixtureData)!.penalty.items.map(i => i.catalog);
    const slows = [slow('Ursaluna'), slow('Torkoal')];
    expect(keys([hatt, ...slows, fast('Regieleki'), fast('Dragapult')])).not.toContain('trickRoomFast');
    expect(keys([hatt, ...slows, fast('Regieleki'), fast('Dragapult'), fast('Iron Bundle')])).toContain('trickRoomFast');
    expect(keys([hatt, toxapex, fast('Regieleki')])).not.toContain('unusedEnabler');
  });

  it('vale la Velocità vera del set, non quella base: Garchomp lento coi suoi EV e la natura non è veloce', () => {
    const chomp = (nature: string, spe: number): TeamSet => ({ ...set('Garchomp', 'Leftovers', 'Rough Skin', ['Earthquake'], nature), evs: { hp: 252 - spe, atk: 0, def: 0, spa: 0, spd: 0, spe }, ivs: spe ? undefined : { spe: 0 } } as TeamSet);
    const has = (g: TeamSet) => rateTeam([hatt, g], fixtureData)!.penalty.items.some(i => i.catalog === 'trickRoomFast');
    expect(has(chomp('Jolly', 252))).toBe(true);
    expect(has(chomp('Brave', 0))).toBe(false);
  });

  it('un vero team Trick Room (tutti lenti) non perde niente; senza Trick Room nemmeno', () => {
    const slow = (species: string) => set(species, 'Leftovers', '', ['Body Slam'], 'Brave');
    const team = [hatt, { ...toxapex, nature: 'Relaxed', evs: {} }, slow('Ursaluna'), slow('Torkoal')].map(s => ({ ...s, evs: {} }));
    expect(rateTeam(team, fixtureData)!.penalty.items.some(i => i.text.startsWith('Distortozona'))).toBe(false);
    expect(rateTeam([fast('Regieleki'), fast('Dragapult')], fixtureData)!.penalty.items.some(i => i.text.startsWith('Distortozona'))).toBe(false);
  });
});

describe('Trick Room non si punisce due volte', () => {
  const fast = (species: string, moves = ['Thunderbolt']) => set(species, 'Life Orb', '', moves, 'Timid');
  it('con "Trick Room in team veloce" la stessa Trick Room non è anche attivatore inutilizzato; la pioggia inutilizzata resta', () => {
    const pelipper = set('Pelipper', 'Damp Rock', 'Drizzle', ['U-turn', 'Roost'], 'Bold');
    const team = [fast('Dragapult', ['Trick Room', 'Shadow Ball']), fast('Regieleki'), fast('Iron Bundle'), pelipper];
    const items = rateTeam(team, fixtureData)!.penalty.items;
    expect(items.some(i => i.catalog === 'trickRoomFast')).toBe(true);
    const unused = items.filter(i => i.catalog === 'unusedEnabler');
    expect(unused.map(i => i.text)).toEqual([expect.stringContaining('Pelipper')]);
  });
});

describe('controllo e malus: casi limite', () => {
  const fast = (species: string) => set(species, 'Life Orb', '', ['Thunderbolt'], 'Timid');

  it('una mossa di controllo che non aiuta nessuno compare comunque, con +0', () => {
    const roomPult = set('Dragapult', 'Choice Specs', 'Infiltrator', ['Trick Room', 'Shadow Ball'], 'Timid');
    const area = teamSpeedArea([roomPult, fast('Iron Valiant')], fixtureData);
    const room = area.sources.find(src => src.move === 'Trick Room')!;
    expect(room).toMatchObject({ by: ['Dragapult'], plus: 0 });
  });

  it('un solo membro veloce: il testo è al singolare', () => {
    const hatt = set('Hatterene', 'Focus Sash', 'Magic Bounce', ['Trick Room', 'Psychic'], 'Quiet');
    const rating = rateTeam([hatt, fast('Regieleki')], fixtureData)!;
    const item = rating.penalty.items.find(i => i.text.startsWith('Distortozona'))!;
    expect(item.text).toBe('Distortozona di Hatterene rallenta 1 membro veloce (Regieleki)');
    expect(item.points).toBe(1);
  });

  it('il malus resta dentro il tetto delle penalità', () => {
    const hatt = set('Hatterene', 'Focus Sash', 'Magic Bounce', ['Trick Room', 'Psychic'], 'Quiet');
    const team = [hatt, fast('Regieleki'), fast('Dragapult'), fast('Iron Bundle'), fast('Electrode-Hisui'), fast('Meowscarada')];
    // Senza i buchi in Difesa, i Senza risposta e i Pesi morti (un team di soli attaccanti veloci ne ha), che non dipendono dalla Trick Room
    const items = rateTeam(team, fixtureData)!.penalty.items.filter(i => !['defenseHole', 'unanswered', 'weakMember'].includes(i.catalog ?? ''));
    expect(items.reduce((acc, i) => acc + i.points, 0)).toBeLessThanOrEqual(15);
  });
});


describe('i tank contano come gli altri nella Velocità', () => {
  it('un Toxapex con 350+ EV difensivi pesa come gli altri: la media è semplice', () => {
    const tankApex: TeamSet = { ...toxapex, evs: { hp: 252, def: 252, spd: 4 } };
    const area = teamSpeedArea([dragapult, valiant, tankApex], noMeta);
    expect(area.value).toBe(softScore(area.members.reduce((a, m) => a + m.total, 0) / 3));
  });
});
