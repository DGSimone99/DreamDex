import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam, type TeamRating } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import { AreaView } from '../../src/ui/AreaView';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
const base = rateTeam(team, fixtureData, 'it')!;
/** Il voto con le minacce a quei punteggi: `hard` difficili con una risposta (sotto 70, meno di 2 membri persi), le altre facili. */
const withThreats = (hard: number): TeamRating => ({ ...base, areas: base.areas.map(a => (a.key === 'meta' ? { ...a, value: 85 } : a)), breakthrough: { ...base.breakthrough!,
  rows: base.breakthrough!.rows.map((row, i) => (i < hard ? { ...row, score: 52, lost: 1.5 } : { ...row, score: 95, lost: 0 })) } });
const chips = () => within(screen.getByRole('list', { name: /^Problemi in / }));

describe('testata del Meta: niente "Nessun problema" accanto a minacce difficili', () => {
  it('minacce difficili ma tutte con una risposta: una pillola gialla lo dice', () => {
    expect(base.breakthrough?.rows.length).toBeGreaterThan(3);
    const { unmount } = renderIt(<AreaView rating={withThreats(3)} area="meta" team={team} analysis={analysis} problems={[]} data={fixtureData} />);
    const chip = chips().getByText('3 minacce difficili, ognuna con una risposta');
    expect(chip).toHaveClass('area-chip', 'low');
    unmount();
    renderIt(<AreaView rating={withThreats(1)} area="meta" team={team} analysis={analysis} problems={[]} data={fixtureData} />);
    expect(chips().getByText('1 minaccia difficile, ma ha una risposta')).toBeInTheDocument();
  });

  it('una senza risposta: rossa, e non dice mai che ognuna ha una risposta', () => {
    const rating = withThreats(3);
    rating.breakthrough!.rows[0] = { ...rating.breakthrough!.rows[0], score: 0, lost: 2 };
    renderIt(<AreaView rating={rating} area="meta" team={team} analysis={analysis} problems={[]} data={fixtureData} />);
    expect(chips().getByText('1 senza risposta · 2 difficili')).toHaveClass('serious');
  });

  it('nessuna difficile: "Nessun problema", verde', () => {
    renderIt(<AreaView rating={withThreats(0)} area="meta" team={team} analysis={analysis} problems={[]} data={fixtureData} />);
    expect(chips().getByText('Nessun problema').closest('.area-chip')).toHaveClass('good');
  });
});
