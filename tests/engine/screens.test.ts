import { describe, expect, it } from 'vitest';
import { typedHits } from '../../src/engine/defense';
import { SCREEN_SHARE, SCREEN_SHARE_CLAY, teamScreens } from '../../src/engine/metaHold';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const set = (species: string, item: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), item, ability, moves });
const tusk = set('Great Tusk', 'Leftovers', 'Protosynthesis', ['Headlong Rush']);
const grimm = (item: string) => set('Grimmsnarl', item, 'Prankster', ['Reflect', 'Light Screen']);

describe('schermi in Difesa', () => {
  it('Reflect e Light Screen per la quota di partita: 5 turni, 8 con Light Clay', () => {
    expect(teamScreens([tusk])).toEqual({ physical: 0, special: 0 });
    expect(teamScreens([tusk, grimm('Leftovers')])).toEqual({ physical: SCREEN_SHARE, special: SCREEN_SHARE });
    expect(teamScreens([tusk, grimm('Light Clay')])).toEqual({ physical: SCREEN_SHARE_CLAY, special: SCREEN_SHARE_CLAY });
  });

  it('Aurora Veil conta solo con la neve del team', () => {
    const veil = set('Ninetales-Alola', 'Light Clay', 'Snow Cloak', ['Aurora Veil']);
    expect(teamScreens([veil])).toEqual({ physical: 0, special: 0 });
    const snow = { ...veil, ability: 'Snow Warning' };
    expect(teamScreens([snow])).toEqual({ physical: SCREEN_SHARE_CLAY, special: SCREEN_SHARE_CLAY });
  });

  it('gli schermi non contano nei colpi di tipo, in singolo e in doppio: li gioca il Meta', () => {
    for (const data of [fixtureData, { ...fixtureData, formatId: 'natdexdoubles' as const }]) {
      expect(typedHits(tusk, data, [tusk, grimm('Light Clay')]).credits).toEqual(typedHits(tusk, data, [tusk]).credits);
    }
  });
});
