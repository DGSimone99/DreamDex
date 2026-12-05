import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam } from '../../src/engine/rating';
import { emptySet } from '../../src/engine/sets';
import { AreaView } from '../../src/ui/AreaView';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
const rating = rateTeam(team, fixtureData, 'it')!;
const view = () => renderIt(<AreaView rating={rating} area="meta" team={team} analysis={analysis} problems={[]} data={fixtureData} />);

// Telefono e tablet (sotto i 1100 px): la Generale di Meta come quella della Difesa
describe('Meta Generale sullo schermo stretto', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: ['(max-width: 767px)', '(max-width: 599px)', '(max-width: 1099px)'].includes(query), media: query, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('Team coverage in alto, una carta per membro con "Chiude N"', () => {
    view();
    const hero = screen.getByRole('region', { name: 'Team Coverage' });
    expect(hero.querySelector('.kob.mg-none')).not.toBeNull();
    const cards = document.querySelectorAll('.mg-general .og-cards > .og-card');
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card.querySelector('.mg-card-tag')).toHaveTextContent(/^Chiude \d+$/);
  });

  it('toccando un pezzo si apre il foglio con le sue minacce; toccandone una si apre il suo dettaglio', async () => {
    const user = userEvent.setup();
    view();
    const piece = document.querySelector<HTMLElement>('.mg-general .og-hero .kob.pick')!;
    await user.click(piece);
    const sheet = screen.getByRole('dialog');
    const first = within(sheet).getAllByRole('button').find(b => b.classList.contains('mg-sheet-mon'))!;
    const name = first.querySelector('span')!.textContent!;
    await user.click(first);
    expect(screen.getByRole('tab', { name: /^Matchup/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('dialog', { name: name })).toBeInTheDocument();
  });
});
