import { describe, expect, it } from 'vitest';
import type { EngineData } from '../../src/engine/data';
import { softScore } from '../../src/engine/scale';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { outspeedShare, speedPool, speedStat } from '../../src/engine/speed';
import { memberSpeed, teamSpeedArea } from '../../src/engine/speedArea';

const set = (species: string, item: string, ability: string, moves: string[], nature = 'Jolly', spe = 252): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs: { spe } });
const noMeta: EngineData = { stats: null, sets: null };
const pool = speedPool(noMeta);
/** Quota del gruppo superata a `speed`, coi rivali moltiplicati per `opp` (Sticky Web: 2/3 per chi non è immune). */
const share = (speed: number, species: string, opp: (r: typeof pool[number]) => number = () => 1) =>
  outspeedShare(speed, pool.map(r => ({ ...r, value: Math.floor(r.value * opp(r)) })), species);

const smasher = set('Cloyster', 'Focus Sash', 'Skill Link', ['Shell Smash', 'Icicle Spear', 'Rock Blast'], 'Adamant');
const barra = set('Barraskewda', 'Choice Band', 'Swift Swim', ['Liquidation', 'Close Combat'], 'Adamant');
const pelipper = set('Pelipper', 'Damp Rock', 'Drizzle', ['Hurricane', 'U-turn'], 'Bold', 0);
const webber = set('Ribombee', 'Focus Sash', 'Shield Dust', ['Sticky Web', 'Moonblast', 'Stun Spore'], 'Timid');
const pex = set('Toxapex', 'Black Sludge', 'Regenerator', ['Scald', 'Recover'], 'Bold', 0);

describe('Velocità in tre turni: la media dei turni sui rivali', () => {
  it('la velocità pura: quota del gruppo superata (il pareggio vale metà), uguale nei tre turni', () => {
    const m = memberSpeed(pex, [pex], noMeta)!;
    expect(m.speed).toBe(speedStat(pex).value);
    expect(m.raw).toBeCloseTo(share(m.speed, 'Toxapex'));
    expect(m.gains).toEqual([]);
    expect(m.total).toBeCloseTo(m.raw);
  });

  it('Shell Smash: il turno 1 alla velocità normale, i turni 2 e 3 a +2', () => {
    const m = memberSpeed(smasher, [smasher], noMeta)!;
    expect(m.own).toBeCloseTo((m.raw + 2 * share(m.speed * 2, 'Cloyster')) / 3);
  });

  it('Swift Swim con la pioggia di Pelipper e la Damp Rock: tutti e tre i turni; senza roccia solo il turno 1', () => {
    const rock = memberSpeed(barra, [barra, pelipper], noMeta)!;
    const double = share(rock.speed * 2, 'Barraskewda');
    expect(rock.own).toBeCloseTo(double);
    const plain = memberSpeed(barra, [barra, { ...pelipper, item: 'Leftovers' }], noMeta)!;
    expect(plain.own).toBeCloseTo((double + 2 * plain.raw) / 3);
    expect(memberSpeed(barra, [barra], noMeta)!.gains).toEqual([]);
  });

  it('Sticky Web: tutti e tre i turni, i rivali a terra a due terzi; Stun Spore non conta', () => {
    const m = memberSpeed(pex, [pex, webber], noMeta)!;
    expect(m.total).toBeCloseTo(share(m.speed, 'Toxapex', r => (r.webImmune ? 1 : 2 / 3)));
    expect(m.gains.map(g => g.condition)).toEqual(['web']);
  });

  it('il team: la media semplice dei membri, poi la scala 0-100', () => {
    const team = [smasher, barra, pex];
    const area = teamSpeedArea(team, noMeta);
    expect(area.value).toBe(softScore(area.members.reduce((acc, m) => acc + m.total, 0) / 3));
  });
});
