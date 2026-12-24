import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { CONTROL_CORE_POINTS, controlPairs, doublesCores, SYNERGY_CORE_POINTS } from '../../src/engine/doublesCores';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { TYPES, type TypeName } from '../../src/engine/types';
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

describe('Core di controllo (doppio, 2026-12-08)', () => {
  /** Per ogni membro: attaccante?, quanti rivali supera, mossa di potenziamento. */
  const pairs = (team: TeamSet[], members: [boolean, number, string?][] = team.map(() => [false, 1])) =>
    controlPairs(team, members.map(([attacker, speed, setup]) => ({ attacker, speed, setup: setup ?? null })));

  it('meteo con chi lo sfrutta, Fake Out con Tailwind, Follow Me / Rage Powder con Trick Room', () => {
    expect(pairs([torkoal, venusaur]).map(c => [c.kind, ...c.members])).toEqual([['condition', 'Torkoal', 'Venusaur']]);
    expect(pairs([incineroar, tornadus]).map(c => [c.kind, ...c.members, c.via, c.uses])).toEqual([['fakeOut', 'Incineroar', 'Tornadus', 'Fake Out', 'Tailwind']]);
    expect(pairs([amoonguss, hatterene]).map(c => [c.kind, ...c.members, c.uses])).toEqual([['redirect', 'Amoonguss', 'Hatterene', 'Trick Room']]);
    expect(pairs([incineroar, venusaur])).toEqual([]);
  });

  it('nei campi non basta un attacco del tipo potenziato: serve una mossa, un\'abilità o il Seme', () => {
    const indeedee = mk('Indeedee-F', 'Psychic Surge', ['Protect']);
    expect(pairs([indeedee, mk('Latios', 'Levitate', ['Psychic'])])).toEqual([]);
    expect(pairs([indeedee, mk('Gallade', 'Sharpness', ['Psycho Cut'])])).toEqual([]);
    expect(pairs([indeedee, mk('Armarouge', 'Flash Fire', ['Expanding Force'])]).map(c => c.condition)).toEqual(['psychicterrain']);
  });

  it('Trick Room con un attaccante che supera meno di metà dei rivali', () => {
    const ursaluna = mk('Ursaluna', 'Guts', ['Facade', 'Protect']);
    expect(pairs([hatterene, ursaluna], [[false, 0], [true, 0.49]]).map(c => [c.kind, c.condition, ...c.members])).toEqual([['condition', 'trickroom', 'Hatterene', 'Ursaluna']]);
    expect(pairs([hatterene, ursaluna], [[false, 0], [true, 0.5]])).toEqual([]);
    expect(pairs([hatterene, ursaluna], [[false, 0], [false, 0.1]])).toEqual([]);
  });

  it('chi attira i colpi con un attaccante che si potenzia; Fake Out no', () => {
    const kingambit = mk('Kingambit', 'Defiant', ['Swords Dance', 'Kowtow Cleave', 'Protect']);
    expect(pairs([amoonguss, kingambit], [[false, 0], [true, 0.6, 'Swords Dance']]).map(c => [c.kind, ...c.members, c.uses])).toEqual([['redirect', 'Amoonguss', 'Kingambit', 'Swords Dance']]);
    expect(pairs([amoonguss, kingambit], [[false, 0], [false, 0.6, 'Swords Dance']])).toEqual([]);
    expect(pairs([incineroar, kingambit], [[false, 0], [true, 0.6, 'Swords Dance']])).toEqual([]);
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

describe('Core di sinergia (doppio, 2026-12-24)', () => {
  // Debolezze: Incineroar Water, Fighting, Ground, Rock; Venusaur Fire, Ice, Flying, Psychic
  const pair = [incineroar, venusaur];
  const offense = (kos: TypeName[][], credit = 0.33) => ({
    members: kos.map(list => ({ setupMove: null, hits: TYPES.map(label => ({ label, credit, ko: { base: list.includes(label) ? 'two' as const : null } })) })),
  });
  const defense = (worst = 0.05) => ({ typed: pair.map(() => ({ credits: TYPES.flatMap((_, i) => [i === 0 ? worst : 1, 1]) })) });
  /** Ognuno batte due delle quattro debolezze dell'altro. */
  const good: TypeName[][] = [['Ice', 'Psychic', 'Grass'], ['Water', 'Ground']];
  const synergy = (off = offense(good), def = defense(), team = pair) => doublesCores(team, off, def, { members: pair.map(() => ({ raw: 1 })) }, [true, true]).synergy;

  it('la coppia in cui ognuno batte un terzo delle minacce dell\'altro, e quali tipi', () => {
    expect(synergy()).toEqual({
      members: ['Incineroar', 'Venusaur'], attacked: 5,
      sides: [{ from: 'Incineroar', to: 'Venusaur', types: ['Ice', 'Psychic'] }, { from: 'Venusaur', to: 'Incineroar', types: ['Water', 'Ground'] }],
    });
  });

  it('serve nei due versi, almeno un terzo', () => {
    expect(synergy(offense([['Ice', 'Psychic'], ['Water']]))).toBeNull();
    expect(synergy(offense([['Ice', 'Psychic'], []]))).toBeNull();
  });

  it('chi è debole a un tipo non lo batte per il compagno', () => {
    const cinderace = mk('Cinderace', 'Blaze', ['Pyro Ball', 'Protect']);
    // Cinderace è debole ad Acqua, Terra e Roccia come Incineroar: anche mandandole KO non lo aiuta
    expect(synergy(offense([['Water', 'Ground', 'Rock'], ['Water', 'Ground', 'Rock']]), defense(), [incineroar, cinderace])).toBeNull();
  });

  it('nessun tipo sotto 33 di Attacco o sotto 5 di Difesa', () => {
    expect(synergy(offense(good, 0.32))).toBeNull();
    expect(synergy(offense(good), defense(0.04))).toBeNull();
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
