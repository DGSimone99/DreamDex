import { render, screen, within } from '@testing-library/react';
import { useMemo, useState } from 'react';
import { act } from '@testing-library/react';
import { mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { withCandidate } from '../../src/engine/teamGain';
import type { CoachFix } from '../../src/engine/coachFixes';
import type { AnalysisView } from '../../src/ui/analysisView';
import type { CoachAdvice } from '../../src/engine/coach';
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
import { fixtureData, fixtureStats, gholdengo, tusk } from '../fixtures/data';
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

  it('nell\'Analisi il clic apre il Coaching', async () => {
    const team = [tusk, gholdengo];
    const rating = rateTeam(team, fixtureData, 'it')!;
    const hard = rating.breakthrough!.rows.filter(r => r.score < 70).sort((a, b) => a.score - b.score)[0];
    const onView = vi.fn();
    renderIt(<AnalysisPanel team={team} analysis={analyzeTeam(team, fixtureData)} rating={rating} data={fixtureData} view="meta"
      coaching={coachTeam(team, DEFAULT_FORMAT, fixtureData)} onView={onView} jump={{ view: 'meta', focus: { kind: 'metaThreat', species: hard.species }, nonce: 1 }} />);
    await userEvent.setup().click(within(banner()).getByRole('button', { name: 'Chi la ferma?' }));
    expect(onView).toHaveBeenLastCalledWith('coaching');
  });

  it("nell'Analisi: il Coaching si apre sulla minaccia e 'Torna al Matchup' riporta lì", async () => {
    const user = userEvent.setup();
    const team = [tusk, gholdengo];
    const rating = rateTeam(team, fixtureData, 'it')!;
    const hard = rating.breakthrough!.rows.filter(r => r.score < 70).sort((a, b) => a.score - b.score)[0];
    const advice: CoachAdvice = { fixes: [], moves: [], steps: [], threats: { [hard.species]: { species: hard.species, from: hard.score, fixes: [], best: null } } };
    function Shell() {
      const [view, setView] = useState<AnalysisView>('meta');
      return <AnalysisPanel team={team} analysis={analyzeTeam(team, fixtureData)} rating={rating} data={fixtureData} view={view} onView={setView} advice={advice}
        coaching={coachTeam(team, DEFAULT_FORMAT, fixtureData)} jump={{ view: 'meta', sub: 'meta', focus: { kind: 'metaThreat', species: hard.species }, nonce: 1 }} />;
    }
    renderIt(<Shell />);
    await user.click(within(banner()).getByRole('button', { name: 'Chi la ferma?' }));
    expect(screen.getByRole('heading', { name: 'Nessun cambio la sistema' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Torna al Matchup/ }));
    expect(screen.getByRole('region', { name: hard.species })).toBeInTheDocument();
  });

  describe('Applica dal Coaching sulla minaccia torna al Matchup (2026-12-04)', () => {
    const start = [tusk, gholdengo];
    const startRating = rateTeam(start, fixtureData, 'it')!;
    const hard = startRating.breakthrough!.rows.filter(r => r.score < 70).sort((a, b) => a.score - b.score)[0];
    const garchomp = mostCommonSet(fixtureStats, 'Garchomp')!;
    const fix: CoachFix = { kind: 'swap', species: 'Garchomp', set: garchomp, index: 1, member: 'Gholdengo', gain: 1, solves: [], reduces: [] };
    let change: (t: TeamSet[]) => void = () => {};
    function Shell({ withThreat = true }: { withThreat?: boolean }) {
      const [view, setView] = useState<AnalysisView>('meta');
      const [team, setTeam] = useState<TeamSet[]>(start);
      change = setTeam;
      const rating = useMemo(() => rateTeam(team, fixtureData, 'it')!, [team]);
      const advice: CoachAdvice = { fixes: [], moves: [], steps: [],
        threats: withThreat ? { [hard.species]: { species: hard.species, from: hard.score, fixes: [{ proposal: { kind: 'fix', fix }, score: 80, also: [] }], best: null } } : {} };
      return <AnalysisPanel team={team} analysis={analyzeTeam(team, fixtureData)} rating={rating} data={fixtureData} view={view} onView={setView} advice={advice}
        coaching={coachTeam(team, DEFAULT_FORMAT, fixtureData)} onApplyFix={f => setTeam(withCandidate(team, f.set, f.index))}
        jump={{ view: 'meta', sub: 'meta', focus: { kind: 'metaThreat', species: hard.species }, nonce: 1 }} />;
    }
    const backLine = () => document.querySelector('.ma-back-line');

    it('si torna sulla minaccia con la riga verde: il cambio, il punteggio di ora e di prima, il voto', async () => {
      const user = userEvent.setup();
      renderIt(<Shell />);
      await user.click(within(banner()).getByRole('button', { name: 'Chi la ferma?' }));
      await user.click(screen.getByRole('button', { name: /^Applica/ }));
      expect(screen.getByRole('region', { name: hard.species })).toBeInTheDocument();
      const after = rateTeam(withCandidate(start, garchomp, 1), fixtureData, 'it')!;
      const now = Math.round(after.breakthrough!.rows.find(r => r.species === hard.species)!.score);
      const d = after.overall - startRating.overall;
      expect(backLine()).toHaveTextContent(`Garchomp al posto di Gholdengo · ${hard.species} ora ${now} (era ${Math.round(hard.score)}) · voto ${after.overall} (${d > 0 ? `+${d}` : d < 0 ? `−${-d}` : '±0'})`);
      expect(banner()).toHaveTextContent(`era ${Math.round(hard.score)}`);
      // Un altro cambio del team: la riga sparisce
      act(() => change(start));
      expect(backLine()).toBeNull();
    });

    it('Applica dal Coaching di sempre resta nel Coaching', async () => {
      const user = userEvent.setup();
      renderIt(<AnalysisPanel team={start} analysis={analyzeTeam(start, fixtureData)} rating={startRating} data={fixtureData} view="coaching" onView={vi.fn()}
        advice={{ fixes: [{ ...fix, solves: ['defense:Fire'] }], moves: [], steps: [], threats: {} }}
        coaching={{ verdict: 'x', teamType: null, strengths: [], threatFixes: {}, problems: [{ severity: 'serious', category: 'defense', text: 'Fuoco', fixes: [], key: 'defense:Fire', subjects: ['Fire'] }] }}
        onApplyFix={vi.fn()} />);
      await user.click(screen.getByRole('button', { name: /^Applica/ }));
      expect(document.querySelector('.coach-cure')).not.toBeNull();
      expect(backLine()).toBeNull();
    });
  });
});
