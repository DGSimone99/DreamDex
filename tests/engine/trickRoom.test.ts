import { describe, expect, it } from 'vitest';
import { teamArchetype } from '../../src/engine/archetype';
import { DOUBLES_RULES } from '../../src/engine/formatRules';
import { emptySet, parseSpread, type TeamSet } from '../../src/engine/sets';
import { slowIn } from '../../src/engine/trickRoom';
import { fillData } from '../fixtures/fillData';

const data = { ...fillData, formatId: 'natdexdoubles' as const };
const mk = (species: string, ability: string, moves: string[], spread: string, item = ''): TeamSet => ({ ...emptySet(species), ability, moves, item, ...parseSpread(spread) });
const ursaluna = mk('Ursaluna', 'Guts', ['Facade', 'Headlong Rush', 'Earthquake', 'Protect'], 'Brave:252/252/0/0/4/0', 'Flame Orb');
const dragapult = mk('Dragapult', 'Infiltrator', ['Shadow Ball', 'Draco Meteor', 'Flamethrower', 'U-turn'], 'Timid:0/0/0/252/4/252');
const blissey = mk('Blissey', 'Natural Cure', ['Soft-Boiled', 'Seismic Toss', 'Toxic', 'Protect'], 'Calm:252/0/252/0/4/0');

describe('chi sfrutta Trick Room', () => {
  it('un attaccante che supera meno di metà dei rivali; non uno veloce, non un muro lento', () => {
    const slow = slowIn([], data);
    expect([ursaluna, dragapult, blissey].map(slow)).toEqual([true, false, false]);
  });

  it('conta la Velocità vera, non quella base: Magnezone (60 di base) è lento, con la Choice Scarf no', () => {
    const magnezone = (spread: string, item = '') => mk('Magnezone', 'Analytic', ['Thunderbolt', 'Flash Cannon', 'Volt Switch', 'Body Press'], spread, item);
    const slow = slowIn([], data);
    expect(slow(magnezone('Quiet:252/0/0/252/4/0'))).toBe(true);
    expect(slow(magnezone('Timid:0/0/0/252/4/252', 'Choice Scarf'))).toBe(false);
  });

  it('lo stile Trick Room chiede la stessa regola', () => {
    const cresselia = mk('Cresselia', 'Levitate', ['Trick Room', 'Moonblast'], 'Bold:252/0/252/0/4/0');
    const styles = (team: TeamSet[]) => teamArchetype(team, DOUBLES_RULES, slowIn(team, data))!.styles;
    const hands = mk('Iron Hands', 'Quark Drive', ['Drain Punch', 'Wild Charge', 'Ice Punch', 'Fake Out'], 'Brave:252/252/0/0/4/0');
    const magnezone = mk('Magnezone', 'Analytic', ['Thunderbolt', 'Flash Cannon', 'Volt Switch', 'Body Press'], 'Quiet:252/0/0/252/4/0');
    expect(styles([cresselia, ursaluna, hands, magnezone])).toEqual(['trickroom']);
    expect(styles([cresselia, ursaluna, hands])).toEqual([]);
    expect(styles([cresselia, dragapult, blissey])).toEqual([]);
  });
});
