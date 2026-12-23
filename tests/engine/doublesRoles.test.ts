import { describe, expect, it } from 'vitest';
import { DOUBLES_RULES, NATDEX_OU_RULES } from '../../src/engine/formatRules';
import { rateTeam } from '../../src/engine/rating';
import { rolesTally } from '../../src/engine/rolesArea';
import { levelOf, ROLE_LEVELS, setRolesCountMeasured } from '../../src/engine/roleLevels';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { DOUBLES_ROLES, hasDoublesRole, setSubRoles } from '../../src/engine/subRoles';
import { fixtureData } from '../fixtures/data';

const mk = (species: string, item: string, ability: string, moves: string[], nature = 'Adamant', evs: TeamSet['evs'] = { atk: 252, spe: 252, spd: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const special = { spa: 252, spe: 252, spd: 4 };
const bulky = { hp: 252, def: 252, spd: 4 };

// Copre tutte e otto le voci del doppio
const full: TeamSet[] = [
  mk('Incineroar', 'Sitrus Berry', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot'], 'Adamant', { hp: 252, atk: 252, spd: 4 }),
  mk('Amoonguss', 'Rocky Helmet', 'Regenerator', ['Rage Powder', 'Spore', 'Pollen Puff', 'Protect'], 'Bold', bulky),
  mk('Landorus-Therian', 'Life Orb', 'Intimidate', ['Earthquake', 'Rock Slide', 'Stealth Rock', 'Protect'], 'Jolly'),
  mk('Kingambit', 'Black Glasses', 'Defiant', ['Sucker Punch', 'Kowtow Cleave', 'Iron Head', 'Swords Dance']),
  mk('Flutter Mane', 'Choice Specs', 'Protosynthesis', ['Moonblast', 'Shadow Ball', 'Dazzling Gleam', 'Mystical Fire'], 'Timid', special),
  mk('Cresselia', 'Leftovers', 'Levitate', ['Psychic', 'Moonlight', 'Helping Hand', 'Icy Wind'], 'Bold', bulky),
];
/** Lo stesso team con le mosse di un membro cambiate. */
const swap = (species: string, moves: string[], team = full): TeamSet[] => team.map(set => (set.species === species ? { ...set, moves } : set));

const doublesData = { ...fixtureData, formatId: 'natdexdoubles' as const };
const ouData = { ...fixtureData, formatId: 'ou' as const };
const rating = (team: TeamSet[]) => rateTeam(team, doublesData)!;
const roles = (team: TeamSet[]) => rating(team).roles;
const row = (team: TeamSet[], key: string) => roles(team).rows.find(r => r.key === key)!;
/** Le voci minori coperte (dal 2026-11-21 senza punti: stanno solo nella lista). */
const minors = (team: TeamSet[]) => roles(team).rows.filter(r => r.level === 'minor' && r.value >= 0.5).map(r => r.key);

describe('i Ruoli del doppio', () => {
  it('le voci del doppio sono otto, tutte minori: nessun malus (2026-12-23)', () => {
    expect(roles(full).rows.map(r => r.key)).toEqual(['secondProtect', 'spread', 'fakeOut', 'support', 'redirector', 'hazards', 'pivot', 'secondFirstStrike']);
    expect(new Set(roles(full).rows.map(r => r.level))).toEqual(new Set(['minor']));
    expect(rolesTally(roles(full)).total).toBe(0);
  });

  it('il team base copre tutto: nessun malus dai ruoli e otto minori coperti, che non danno punti', () => {
    expect(roles(full).failures).toEqual([]);
    expect(minors(full)).toHaveLength(8);
    expect(rating(full).bonus.items.map(i => i.text).join(' ')).not.toMatch(/ruolo extra/);
    expect(rating(full).needs.essentialMissing).toEqual([]);
  });

  it('un solo membro con Protect: la voce manca, ma non costa punti', () => {
    const one = swap('Landorus-Therian', ['Earthquake', 'Rock Slide', 'Stealth Rock', 'U-turn']);
    expect(row(one, 'secondProtect').value).toBeLessThan(0.5);
    expect(roles(one).failures).toEqual([]);
    expect(rating(one).needs.missingRoles).toEqual([]);
  });

  it('Protect e Detect sullo stesso membro contano uno', () => {
    const same = swap('Amoonguss', ['Rage Powder', 'Spore', 'Pollen Puff', 'Stun Spore'], swap('Landorus-Therian', ['Earthquake', 'Detect', 'Stealth Rock', 'Protect']));
    expect(minors(same)).not.toContain('secondProtect');
    // Due membri diversi, uno con Detect e uno con Spiky Shield: coperto
    const two = swap('Amoonguss', ['Rage Powder', 'Spore', 'Pollen Puff', 'Spiky Shield'], swap('Landorus-Therian', ['Earthquake', 'Detect', 'Stealth Rock', 'Rock Slide']));
    expect(minors(two)).toContain('secondProtect');
  });

  it('senza mossa a più bersagli o senza muro nessun malus (2026-12-23)', () => {
    const noSpread = swap('Landorus-Therian', ['Stomping Tantrum', 'Stone Edge', 'Stealth Rock', 'Protect'],
      swap('Flutter Mane', ['Moonblast', 'Shadow Ball', 'Psyshock', 'Mystical Fire'], swap('Cresselia', ['Psychic', 'Moonlight', 'Helping Hand', 'Thunder Wave'])));
    expect(minors(noSpread)).not.toContain('spread');
    expect(roles(noSpread).failures).toEqual([]);
    const frail = (set: TeamSet): TeamSet => ({ ...set, nature: 'Timid', evs: special });
    // Cresselia regge anche senza EV: al suo posto un Pokémon fragile
    const noWall = full.map(set => (set.species === 'Cresselia' ? mk('Alakazam', 'Life Orb', 'Magic Guard', ['Psychic', 'Dazzling Gleam', 'Icy Wind', 'Helping Hand'], 'Timid', special)
      : ['Amoonguss', 'Incineroar'].includes(set.species) ? frail(set) : set));
    expect(roles(noWall).members.some(m => m.values.physicalWall || m.values.specialWall)).toBe(false);
    expect(roles(noWall).failures).toEqual([]);
  });

  it('Redirector è solo Follow Me o Rage Powder (Wide Guard no)', () => {
    expect(minors(full)).toContain('redirector');
    const wide = swap('Amoonguss', ['Wide Guard', 'Spore', 'Pollen Puff', 'Protect']);
    expect(minors(wide)).not.toContain('redirector');
    const follow = swap('Amoonguss', ['Follow Me', 'Spore', 'Pollen Puff', 'Protect']);
    expect(minors(follow)).toContain('redirector');
  });

  it('Priorità: Fake Out su un membro e Sucker Punch su un altro la coprono; tutti e due sullo stesso no', () => {
    expect(minors(full)).toContain('secondFirstStrike');
    const same = swap('Kingambit', ['Fake Out', 'Sucker Punch', 'Iron Head', 'Swords Dance'], swap('Incineroar', ['Protect', 'Flare Blitz', 'Knock Off', 'Parting Shot']));
    expect(row(same, 'secondFirstStrike').value).toBeLessThan(0.5);
    expect(minors(same)).not.toContain('secondFirstStrike');
  });

  it('Earthquake e Dazzling Gleam sono mosse a più bersagli, Moonblast no', () => {
    expect(row(full, 'spread').by.map(b => [b.species, b.source])).toEqual(expect.arrayContaining([['Landorus-Therian', 'Earthquake'], ['Flutter Mane', 'Dazzling Gleam']]));
    expect(row(full, 'spread').by.map(b => b.species)).not.toContain('Kingambit');
    expect(setSubRoles(mk('Charizard', '', 'Blaze', ['Heat Wave']), DOUBLES_RULES).spread).toBe(1);
    expect(setSubRoles(mk('Charizard', '', 'Blaze', ['Flamethrower']), DOUBLES_RULES).spread).toBeUndefined();
  });

  it('Cleric in doppio è anche chi cura il compagno (mosse o Hospitality); nel singolo no', () => {
    const healers = [mk('Sinistcha', '', 'Hospitality', ['Matcha Gotcha', 'Rage Powder']), mk('Diancie', '', 'Clear Body', ['Diamond Storm', 'Protect', 'Life Dew']), full[1]];
    for (const set of healers) {
      expect(setSubRoles(set, DOUBLES_RULES).support).toBe(1);
      expect(setSubRoles(set, NATDEX_OU_RULES).support).toBeUndefined();
    }
    const sources = roles(healers).members.map(member => member.reasons.find(r => r.role === 'support')?.source);
    expect(sources).toEqual(['Hospitality', 'Life Dew', 'Pollen Puff']);
    expect(setSubRoles(mk('Sinistcha', '', 'Heatproof', ['Matcha Gotcha', 'Rage Powder']), DOUBLES_RULES).support).toBeUndefined();
  });

  it('Expanding Force è a più bersagli solo col Campo Psichico (suo o di un compagno) e a terra', () => {
    const force = (species: string, ability: string) => mk(species, 'Life Orb', ability, ['Expanding Force', 'Protect'], 'Modest', special);
    const spreadOf = (set: TeamSet, mate: TeamSet) => roles([set, mate]).members[0].values.spread;
    const surge = mk('Indeedee-F', '', 'Psychic Surge', ['Follow Me', 'Protect'], 'Bold', bulky);
    expect(setSubRoles(force('Indeedee', 'Psychic Surge'), DOUBLES_RULES).spread).toBe(1);
    expect(setSubRoles(force('Armarouge', 'Flash Fire'), DOUBLES_RULES).spread).toBeUndefined();
    expect(spreadOf(force('Armarouge', 'Flash Fire'), surge)).toBe(1);
    expect(spreadOf(force('Armarouge', 'Flash Fire'), full[0])).toBeUndefined();
    expect(spreadOf(force('Latios', 'Levitate'), surge)).toBeUndefined();
  });

  it('nessuna voce di recupero, controllo hazard, schermi, sweeper, wallbreaker, attaccante fisico o speciale', () => {
    const keys = roles(full).rows.map(r => r.key);
    for (const gone of ['anyAttacker', 'anyWall', 'recovery', 'removal', 'screens', 'anySweeper', 'anyBreaker', 'sweeperOrBreaker', 'anyPhysical', 'anySpecial', 'physicalSweeper', 'physicalWall', 'specialWall', 'speedControl', 'phazer', 'dot', 'itemRemoval']) {
      expect(keys).not.toContain(gone);
    }
  });

  it('team di 5 in doppio: i ruoli mancanti non costano', () => {
    expect(roles(swap('Incineroar', ['Protect', 'Flare Blitz', 'Knock Off', 'Parting Shot']).slice(0, 5)).failures).toEqual([]);
  });

  it('una specie sconosciuta in doppio: il tipo resta Doppio, i ruoli mancanti non costano, nessun errore', () => {
    const typo = swap('Incineroar', ['Protect', 'Flare Blitz', 'Knock Off', 'Parting Shot']).map(set => (set.species === 'Cresselia' ? { ...set, species: 'Creselia' } : set));
    const r = rating(typo);
    expect(r.teamType).toBe('doubles');
    expect(r.provisional).toBe(true);
    expect(r.roles.failures).toEqual([]);
  });

  it('un team OU non ha nessuna voce del doppio, e i suoi membri nessun sotto-ruolo del doppio', () => {
    const r = rateTeam(full, ouData)!;
    const keys = r.roles.rows.map(row => row.key);
    for (const key of [...DOUBLES_ROLES, 'secondProtect', 'secondFirstStrike']) expect(keys).not.toContain(key);
    for (const member of r.roles.members) for (const role of DOUBLES_ROLES) expect(member.values[role]).toBeUndefined();
    for (const role of DOUBLES_ROLES) expect(setSubRoles(full[0], NATDEX_OU_RULES)[role]).toBeUndefined();
  });

  it("l'interruttore dei ruoli misurati non tocca la colonna del doppio, e nel singolo le chiavi nuove sono ignorate", () => {
    setRolesCountMeasured(true);
    try { expect(levelOf('doubles', 'spread')).toBe('minor'); } finally { setRolesCountMeasured(false); }
    expect(levelOf('doubles', 'spread')).toBe('minor');
    expect(Object.keys(ROLE_LEVELS.doubles)).toHaveLength(8);
    for (const type of ['hyperOffense', 'bulkyOffense', 'balance', 'semiStall', 'stall'] as const) {
      for (const key of ['spread', 'fakeOut', 'redirector', 'secondProtect', 'secondFirstStrike'] as const) expect(levelOf(type, key)).toBe('ignored');
    }
  });

  it('senza Fake Out nessun malus (2026-12-23), ma il ruolo resta riconosciuto', () => {
    const noFake = swap('Incineroar', ['Protect', 'Flare Blitz', 'Knock Off', 'Parting Shot']);
    expect(row(noFake, 'fakeOut').value).toBe(0);
    expect(rating(noFake).needs.missingRoles).not.toContain('fakeOut');
    expect(roles(noFake).failures).toEqual([]);
    expect(setSubRoles(mk('Rillaboom', 'Assault Vest', 'Grassy Surge', ['Fake Out', 'Grassy Glide', 'Wood Hammer', 'U-turn']), DOUBLES_RULES).fakeOut).toBe(1);
  });

  it('hasDoublesRole: Fake Out e le due mosse di deviazione', () => {
    expect(hasDoublesRole(full[0], 'fakeOut')).toBe(true);
    expect(hasDoublesRole(full[0], 'redirector')).toBe(false);
    expect(hasDoublesRole(full[1], 'redirector')).toBe(true);
    expect(hasDoublesRole(mk('Clefairy', 'Eviolite', 'Friend Guard', ['Follow Me']), 'redirector')).toBe(true);
    expect(hasDoublesRole(mk('Hitmontop', '', 'Intimidate', ['Wide Guard']), 'redirector')).toBe(false);
  });
});
