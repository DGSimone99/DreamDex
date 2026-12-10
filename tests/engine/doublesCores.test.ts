import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { CONTROL_CORE_POINTS, controlPairs, SYNERGY_CORE_POINTS } from '../../src/engine/doublesCores';
import { rateTeam } from '../../src/engine/rating';
import { teamNeeds } from '../../src/engine/needs';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature: 'Modest', evs: { spa: 252, spe: 252, hp: 4 } });
const doublesData: EngineData = { ...fixtureData, formatId: 'gen9doublesou' };
const ouData: EngineData = { ...fixtureData, formatId: 'ou' };

const torkoal = mk('Torkoal', 'Drought', ['Eruption', 'Earth Power', 'Protect']);
const venusaur = mk('Venusaur', 'Chlorophyll', ['Sludge Bomb', 'Energy Ball', 'Protect']);
const incineroar = mk('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot']);
const tornadus = mk('Tornadus', 'Prankster', ['Tailwind', 'Bleakwind Storm', 'Protect', 'Taunt']);
const amoonguss = mk('Amoonguss', 'Regenerator', ['Rage Powder', 'Spore', 'Pollen Puff', 'Protect']);
const hatterene = mk('Hatterene', 'Magic Bounce', ['Trick Room', 'Dazzling Gleam', 'Psychic', 'Protect']);
const indeedee = mk('Indeedee-F', 'Psychic Surge', ['Follow Me', 'Psychic', 'Helping Hand', 'Protect']);

describe('Core di controllo (doppio, 2026-12-08)', () => {
  it('meteo con chi lo sfrutta, Fake Out con Tailwind, Follow Me / Rage Powder con Trick Room', () => {
    expect(controlPairs([torkoal, venusaur]).map(c => [c.kind, ...c.members])).toContainEqual(['condition', 'Torkoal', 'Venusaur']);
    expect(controlPairs([incineroar, tornadus]).map(c => [c.kind, ...c.members, c.via, c.uses])).toContainEqual(['fakeOut', 'Incineroar', 'Tornadus', 'Fake Out', 'Tailwind']);
    expect(controlPairs([amoonguss, hatterene]).map(c => [c.kind, ...c.members, c.uses])).toContainEqual(['redirect', 'Amoonguss', 'Hatterene', 'Trick Room']);
    expect(controlPairs([incineroar, venusaur])).toEqual([]);
  });

  it('nel voto solo in doppio, +2 ciascuno; in singolo restano i core del singolo', () => {
    const team = [incineroar, tornadus, torkoal, venusaur, amoonguss, hatterene];
    const d = rateTeam(team, doublesData)!;
    expect(d.coreControl).not.toBeNull();
    const control = d.bonus.items.find(i => i.catalog === 'coreControl');
    expect(control?.points).toBe(CONTROL_CORE_POINTS);
    if (d.coreSynergy) expect(d.bonus.items.find(i => i.catalog === 'coreSynergy')?.points).toBe(SYNERGY_CORE_POINTS);
    const s = rateTeam(team, ouData)!;
    expect(s.coreSynergy).toBeNull();
    expect(s.coreControl).toBeNull();
    expect(s.bonus.items.some(i => i.catalog === 'coreControl' || i.catalog === 'coreSynergy')).toBe(false);
  });
});

describe('Campo Psichico al posto di Fake Out (doppio, 2026-12-08)', () => {
  it('chi porta il Campo Psichico copre Fake Out: chi lo usa contro di noi non lo può fare', () => {
    const needs = teamNeeds([indeedee, hatterene, venusaur], doublesData);
    expect(needs.psychicTerrain).toEqual([{ species: 'Indeedee-F', source: 'Psychic Surge' }]);
    expect(needs.values.fakeOut).toBe(1);
  });
});

describe('malus rivisti in doppio (2026-12-09)', () => {
  const fastRoom = [hatterene, mk('Dragapult', 'Clear Body', ['Draco Meteor', 'Shadow Ball', 'Protect']), mk('Iron Bundle', 'Quark Drive', ['Hydro Pump', 'Freeze-Dry', 'Protect']),
    mk('Chien-Pao', 'Sword of Ruin', ['Icicle Crash', 'Sucker Punch', 'Protect']), tornadus, incineroar];
  const keys = (team: TeamSet[], data: EngineData) => rateTeam(team, data)!.penalty.items.map(i => i.catalog);

  it('Trick Room in un team veloce: niente malus in doppio (né "Troppo veloci" né "Setter a vuoto"), resta in singolo', () => {
    expect(keys(fastRoom, doublesData)).not.toContain('trickRoomFast');
    expect(rateTeam(fastRoom, doublesData)!.penalty.items.some(i => i.catalog === 'unusedEnabler' && /Trick|Distort/i.test(i.text))).toBe(false);
    expect(keys(fastRoom, ouData)).toContain('trickRoomFast');
  });

  it('debolezza condivisa: in doppio da 3 membri (−1 con 3), in singolo da 2', () => {
    const water = (s: string, moves: string[]) => mk(s, 'Swift Swim', moves);
    const two = [water('Pelipper', ['Hurricane', 'Hydro Pump', 'Protect']), water('Barraskewda', ['Liquidation', 'Close Combat', 'Protect'])];
    const shared = (team: TeamSet[], data: EngineData) => rateTeam(team, data)!.penalty.items.filter(i => i.catalog === 'sharedWeak');
    expect(shared([...two, incineroar], doublesData).filter(i => i.key === 'sharedWeak:Electric')).toEqual([]);
    expect(shared([...two, incineroar], ouData).some(i => i.key === 'sharedWeak:Electric')).toBe(true);
    const three = [...two, water('Basculegion', ['Wave Crash', 'Last Respects', 'Protect'])];
    expect(shared(three, doublesData).find(i => i.key === 'sharedWeak:Electric')?.points).toBe(1);
  });
});
