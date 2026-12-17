import { describe, expect, it } from 'vitest';
import { plansOf } from '../../src/engine/clashPlans';
import type { ClashResult, ClashSetup } from '../../src/engine/clashTypes';
import { clash, playClash } from '../../src/engine/pairClash';
import type { TeamSet } from '../../src/engine/sets';

const mk = (species: string, ability: string, moves: string[], item = ''): TeamSet => ({ species, ability, moves, item, nature: 'Serious', evs: {} });
const worth = (r: ClashResult) => (r.stopped ? r.lost : r.lost + r.threatHp);
/** Il valore giusto senza memorie: ogni nostro piano contro ogni piano del meta. */
const full = (setup: ClashSetup) => Math.min(...plansOf(setup, 0).map(m => Math.max(...plansOf(setup, 1).map(f => worth(playClash(setup, m, f))))));

const incineroar = mk('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot'], 'Sitrus Berry');
const rillaboom = mk('Rillaboom', 'Grassy Surge', ['Fake Out', 'Grassy Glide', 'Wood Hammer', 'U-turn'], 'Assault Vest');
const pao = mk('Chien-Pao', 'Sword of Ruin', ['Icicle Crash', 'Sucker Punch', 'Sacred Sword', 'Protect'], 'Focus Sash');
const landorus = mk('Landorus', 'Sheer Force', ['Earth Power', 'Sludge Bomb', 'Protect'], 'Life Orb');
const bench = [
  mk('Magikarp', 'Swift Swim', ['Tackle']),
  mk('Flutter Mane', 'Protosynthesis', ['Moonblast', 'Shadow Ball', 'Protect'], 'Choice Specs'),
  mk('Urshifu-Rapid-Strike', 'Unseen Fist', ['Surging Strikes', 'Close Combat', 'Aqua Jet'], 'Mystic Water'),
  mk('Pelipper', 'Drizzle', ['Hurricane', 'Tailwind', 'Protect'], 'Damp Rock'),
  mk('Blissey', 'Natural Cure', ['Seismic Toss', 'Soft-Boiled'], 'Leftovers'),
];

describe('partite riusate quando cambia solo la panchina', () => {
  it('ogni panchina dà lo stesso valore del calcolo completo, in qualunque ordine arrivi', () => {
    const setup = (...members: TeamSet[]): ClashSetup => ({ mine: [incineroar, rillaboom], foes: [pao, landorus], helps: true, duo: true, bench: members });
    for (const round of [bench, [...bench].reverse()]) {
      for (const candidate of round) {
        for (const s of [setup(bench[0], candidate), setup(candidate, bench[0])]) expect(worth(clash(s))).toBe(full(s));
      }
    }
  });
});
