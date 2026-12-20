import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import { TYPES } from '../../src/engine/types';
import { typeName } from '../../src/i18n/game';
import { AreaView } from '../../src/ui/AreaView';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
const rating = () => rateTeam(team, fixtureData, 'it')!;
describe('Riga riassuntiva per i lettori di schermo prima delle griglie', () => {
  it('Coverage tipi dell\'Offesa: i tipi che nessuno manda KO in due colpi', async () => {
    const user = userEvent.setup();
    const r = rating();
    renderIt(<AreaView rating={r} area="strength" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    const holes = TYPES.filter(type => r.offense.types.holes.includes(type)).map(type => typeName(type, 'it'));
    expect(screen.getByRole('table', { name: 'Offesa: Coverage tipi' })).toHaveAccessibleDescription(
      holes.length ? `Non colpiti in due colpi: ${holes.join(', ')}` : 'Ogni tipo va KO in due colpi con almeno un membro');
  });

  it('Coverage tipi della Difesa: i tipi che nessuno regge', async () => {
    const user = userEvent.setup();
    const r = rating();
    renderIt(<AreaView rating={r} area="defense" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    const { rows, weak } = r.defense.coverageTypes;
    const names = rows.filter(row => weak.includes(row.type)).map(row => typeName(row.type, 'it'));
    expect(screen.getByRole('table', { name: 'Difesa: Coverage tipi' })).toHaveAccessibleDescription(
      new RegExp(`^${names.length ? `Non retti: ${names.join(', ')}` : 'Ogni tipo è retto da almeno un membro'}`));
  });
});
