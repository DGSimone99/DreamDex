import { describe, expect, it } from 'vitest';
import { rateTeam } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import { OffenseGuide } from '../../src/ui/offense/OffenseGuide';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

describe('guida Offesa: il logoramento (2026-12-03)', () => {
  it('la guida dice che veleno, scottatura e danno fisso contano in 6 turni', () => {
    const blissey = { ...emptySet('Blissey'), item: 'Heavy-Duty Boots', ability: 'Natural Cure', moves: ['Soft-Boiled', 'Toxic', 'Seismic Toss'] };
    const rating = rateTeam([blissey], fixtureData, 'it')!;
    expect(renderIt(<OffenseGuide offense={rating.offense} formatId="ou" />).container).toHaveTextContent('Conta anche il logoramento');
  });
});
