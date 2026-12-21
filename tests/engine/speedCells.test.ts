import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { outspeedShare, speedPool } from '../../src/engine/speed';
import { memberSpeed, teamSpeedArea } from '../../src/engine/speedArea';

const set = (species: string, item: string, ability: string, moves: string[], nature = 'Jolly', spe = 252): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { spe } });
const noMeta: EngineData = { stats: null, sets: null };

const dnite = set('Dragonite', 'Heavy-Duty Boots', 'Multiscale', ['Dragon Dance', 'Extreme Speed', 'Earthquake', 'Roost'], 'Adamant');
const webber = set('Ribombee', 'Focus Sash', 'Shield Dust', ['Sticky Web', 'Moonblast', 'Stun Spore'], 'Timid');
const room = set('Hatterene', 'Leftovers', 'Magic Bounce', ['Trick Room', 'Psychic', 'Draining Kiss', 'Mystical Fire'], 'Quiet', 0);
const pex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Scald', 'Recover', 'Haze', 'Toxic'], 'Bold', 0);
const team = [dnite, webber, room, pex];

describe('Velocità in tre turni: il membro nel suo team', () => {
  const members = team.map(s => memberSpeed(s, team, noMeta)!);
  const pool = speedPool(noMeta);

  it('una cella per ogni rivale del gruppo, nello stesso ordine; la propria specie pesa 0', () => {
    for (const m of members) {
      expect(m.cells.map(c => c.species)).toEqual(pool.map(r => r.species));
      expect(m.cells.filter(c => c.species === m.species).every(c => c.weight === 0)).toBe(true);
    }
  });

  it('Dragon Dance conta ai turni 2 e 3: due terzi dei rivali superati in più a +1', () => {
    const alone = memberSpeed(dnite, [dnite], noMeta)!;
    const share = (speed: number) => outspeedShare(speed, pool, 'Dragonite');
    expect(alone.raw).toBeCloseTo(share(alone.speed));
    expect(alone.own).toBeCloseTo((alone.raw + 2 * share(Math.floor(alone.speed * 1.5))) / 3);
    expect(alone.gains).toEqual([expect.objectContaining({ condition: 'setup', source: 'Dragon Dance' })]);
  });

  it('la priorità non conta: Extreme Speed non aggiunge niente', () => {
    expect(members[0].gains.some(g => g.source === 'Extreme Speed')).toBe(false);
  });

  it('Trick Room di Hatterene: per lei turni 2 e 3, il turno 1 la usa e muove per ultima', () => {
    const hatt = members[2];
    expect(hatt.gains.find(g => g.condition === 'trickroom')!.gain).toBeCloseTo(2 * (1 - hatt.raw) / 3 - hatt.raw, 5);
  });

  it('il controllo non toglie mai: il totale è almeno la velocità del membro', () => {
    for (const m of members) expect(m.total).toBeGreaterThanOrEqual(m.own);
    expect(teamSpeedArea(team, noMeta).control).toBeGreaterThanOrEqual(0);
  });
});
