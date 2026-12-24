import { describe, expect, it } from 'vitest';
import { coachTeam } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { DOUBLES_RULES } from '../../src/engine/formatRules';
import { bonusMalusCatalog, rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { shortCase } from '../../src/ui/bonusMalusShort';
import { fixtureData } from '../fixtures/data';

const set = (species: string, item: string, moves: string[]): TeamSet => ({ ...emptySet(species), item, moves });
const zapdos = set('Zapdos', 'Flyinium Z', ['Hurricane']);
const garchomp = set('Garchomp', 'Dragonium Z', ['Outrage']);
const lele = set('Tapu Lele', 'Psychium Z', ['Psychic']);
const tusk = set('Great Tusk', 'Leftovers', ['Earthquake']);
const items = (team: TeamSet[], data = fixtureData) => rateTeam(team, data)!.penalty.items.filter(i => i.catalog === 'extraZ');

describe('Cristallo Z in più', () => {
  it('un cristallo solo non costa niente, ognuno oltre il primo costa 2', () => {
    expect(items([zapdos, tusk])).toEqual([]);
    expect(items([zapdos, garchomp, tusk])).toMatchObject([{ points: 2, text: '2 cristalli Z (Zapdos, Garchomp): se ne usa uno solo a partita' }]);
    expect(items([zapdos, garchomp, lele])).toMatchObject([{ points: 4 }]);
  });

  it('anche in doppio, nel voto e nel catalogo', () => {
    expect(items([zapdos, garchomp], { ...fixtureData, formatId: 'natdexdoubles' })).toMatchObject([{ points: 2 }]);
    expect(bonusMalusCatalog('it', DOUBLES_RULES).some(e => e.key === 'extraZ')).toBe(true);
    expect(bonusMalusCatalog('it').find(e => e.key === 'extraZ')?.points).toBe('−2 per ogni cristallo oltre il primo');
  });

  it('il Coaching lo segnala con gli stessi punti, la medaglia ha il testo corto', () => {
    const problem = coachTeam([zapdos, garchomp, tusk], DEFAULT_FORMAT, fixtureData).problems.find(p => p.key === 'redundancy:extraZ');
    expect(problem).toMatchObject({ text: '2 cristalli Z (Zapdos, Garchomp): se ne usa uno solo a partita', size: 2 });
    const [item] = items([zapdos, garchomp]);
    expect(shortCase('extraZ', [item], 'it', item.text)).toBe('2 cristalli Z: Zapdos, Garchomp');
  });
});
