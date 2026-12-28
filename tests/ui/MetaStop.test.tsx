import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AreaContext, KoFocus } from '../../src/ui/AreaDetail';
import type { TeamRating } from '../../src/engine/rating';
import { MetaView } from '../../src/ui/meta/MetaView';
import { AnalysisPanel } from '../../src/ui/AnalysisPanel';
import { analyzeTeam } from '../../src/engine/analysis';
import { coachTeam } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { rateTeam } from '../../src/engine/rating';
import { LangProvider } from '../../src/i18n/react';
import { fixtureData, gholdengo, tusk } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const threat = (species: string, score: number, lost = 1) =>
  ({ species, score, lost, steps: [], set: { species, item: '', moves: [] }, weight: 1, front: [], routes: [] });
const fakeRating = (rows: ReturnType<typeof threat>[]) => ({ breakthrough: { value: 50, rows }, penalty: { items: [] }, overall: 70 }) as unknown as TeamRating;
const ctx = (species: string, stopThreat?: (s: string) => void) =>
  ({ team: [], analysis: {}, focus: { kind: 'metaThreat', species } as KoFocus, stopThreat }) as unknown as AreaContext;
const ROWS = [threat('Great Tusk', 20, 2), threat('Kingambit', 40), threat('Gholdengo', 92, 0.1)];
/** Il banner della minaccia in cima al Matchup (2026-12-05: al posto del verdetto). */
const banner = () => document.querySelector('.rc-banner') as HTMLElement;

describe('Matchup: "Chi la ferma?" (2026-12-04)', () => {
  it('su una minaccia difficile il pulsante è l\'ultima cosa del verdetto e chiama stopThreat', async () => {
    const stop = vi.fn();
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx('Kingambit', stop)} />);
    const button = within(banner()).getByRole('button', { name: 'Chi la ferma?' });
    expect(banner().lastElementChild).toBe(button);
    await userEvent.setup().click(button);
    expect(stop).toHaveBeenCalledWith('Kingambit');
  });

  it('anche su una senza risposta; non su una facile o gestibile', () => {
    const { unmount } = renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx('Great Tusk', vi.fn())} />);
    expect(within(banner()).getByRole('button', { name: 'Chi la ferma?' })).toBeInTheDocument();
    unmount();
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx('Gholdengo', vi.fn())} />);
    expect(within(banner()).queryByRole('button', { name: 'Chi la ferma?' })).toBeNull();
  });

  it('senza stopThreat niente pulsante', () => {
    renderIt(<MetaView rating={fakeRating(ROWS)} ctx={ctx('Kingambit')} />);
    expect(within(banner()).queryByRole('button', { name: 'Chi la ferma?' })).toBeNull();
  });

  it('in inglese "Who stops it?"', () => {
    render(<LangProvider lang="en"><MetaView rating={fakeRating(ROWS)} ctx={ctx('Kingambit', vi.fn())} /></LangProvider>);
    expect(within(banner()).getByRole('button', { name: 'Who stops it?' })).toBeInTheDocument();
  });

  it("nell'Analisi: si aprono i Consigli del Meta su quella minaccia", async () => {
    const team = [tusk, gholdengo, { ...tusk, species: 'Kingambit' }, { ...tusk, species: 'Garchomp' }];
    const rating = rateTeam(team, fixtureData, 'it')!;
    const hard = rating.breakthrough!.rows.filter(r => r.score < 70).sort((a, b) => a.score - b.score)[1];
    const onTips = vi.fn();
    renderIt(<AnalysisPanel team={team} analysis={analyzeTeam(team, fixtureData)} rating={rating} data={fixtureData} view="meta" onTips={onTips} onList={vi.fn()} onMove={vi.fn()}
      coaching={coachTeam(team, DEFAULT_FORMAT, fixtureData)} onView={vi.fn()} jump={{ view: 'meta', sub: 'meta', focus: { kind: 'metaThreat', species: hard.species }, nonce: 1 }} />);
    await userEvent.setup().click(within(banner()).getByRole('button', { name: 'Chi la ferma?' }));
    expect(screen.getByRole('tab', { name: 'Consigli' })).toHaveAttribute('aria-selected', 'true');
    const list = screen.getByRole('tablist', { name: 'Problemi' });
    expect(within(list).getAllByRole('tab', { selected: true })).toHaveLength(1);
    expect(within(list).getByRole('tab', { selected: true })).toHaveTextContent(hard.species);
    expect(screen.getByRole('heading', { name: hard.species })).toBeInTheDocument();
    expect(onTips).toHaveBeenLastCalledWith(true);
  });
});
