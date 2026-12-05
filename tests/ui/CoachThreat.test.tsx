import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoachAdvice, Coaching, CoachProblem } from '../../src/engine/coach';
import type { CoachFix } from '../../src/engine/coachFixes';
import type { ThreatAdvice, ThreatFix } from '../../src/engine/coachThreats';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { areaSnapshot } from '../../src/engine/teamGain';
import { LangProvider } from '../../src/i18n/react';
import { CoachingView } from '../../src/ui/CoachingView';
import { fixtureData, fixtureStats } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const junk = (species: string): TeamSet => ({ ...emptySet(species), moves: ['Splash'] });
const six = [...['Great Tusk', 'Gholdengo', 'Toxapex', 'Corviknight'].map(n => mostCommonSet(fixtureStats, n)!), junk('Magikarp'), junk('Sunkern')];
const data = { ...fixtureData, formatId: DEFAULT_FORMAT.formatId };
const rating = rateTeam(six, data, 'it')!;
const before = areaSnapshot(rating);
const coachingOf = (problems: CoachProblem[]): Coaching => ({ verdict: 'x', teamType: null, strengths: [], threatFixes: {}, problems });
const swap = (species: string, index: number, gain: number): CoachFix => ({
  kind: 'swap', species, set: mostCommonSet(fixtureStats, species) ?? emptySet(species), index, member: six[index].species, gain, solves: [], reduces: [], after: before,
});
const tf = (fix: CoachFix, score: number, also: ThreatFix['also'] = []): ThreatFix => ({ proposal: { kind: 'fix', fix }, score, also });
const ZAP = 'Zapdos';
const threats = (a: Partial<ThreatAdvice>): Record<string, ThreatAdvice> => ({ [ZAP]: { species: ZAP, from: 52, fixes: [], best: null, ...a } });
const adviceOf = (t: Record<string, ThreatAdvice>): CoachAdvice => ({ fixes: [], moves: [], steps: [], threats: t });
const FIXES = [tf(swap('Garchomp', 1, 2), 79, [{ species: 'Kingambit', from: 60, to: 75, none: false }]), tf(swap('Tyranitar', 3, 0), 85)];

const view = (advice: CoachAdvice | null, problems: CoachProblem[] = []) => {
  const h = { onFix: vi.fn(), onMoveFix: vi.fn(), onApplyFix: vi.fn(), onApplyMove: vi.fn(), onBack: vi.fn(), onClearThreat: vi.fn() };
  renderIt(<CoachingView coaching={coachingOf(problems)} advice={advice} members={6} rating={rating} threat={{ species: ZAP, from: 52 }} {...h} />);
  return h;
};
const rail = () => screen.getByRole('complementary', { name: /Chi ferma Zapdos/ });

describe('Coaching su una minaccia del Meta ("Chi la ferma?", 2026-12-04)', () => {
  it('la lista ha solo i cambi che la sistemano, nell\'ordine, ognuno col punteggio prima → dopo', () => {
    view(adviceOf(threats({ fixes: FIXES })));
    const rows = within(rail()).getAllByRole('button', { name: /^Apri / });
    expect(rows.map(r => r.textContent)).toEqual([expect.stringMatching(/Garchomp.*52 → 79/), expect.stringMatching(/Tyranitar.*52 → 85/)]);
    expect(within(rail()).getByText('Proposte 2')).toBeInTheDocument();
  });

  it('anche senza problemi (niente "Il team è a posto")', () => {
    view(adviceOf(threats({ fixes: FIXES })));
    expect(screen.queryByText('Il team è a posto')).toBeNull();
  });

  it('nella carta, in Risolve, prima la minaccia poi le altre difficili che il cambio sistema', () => {
    view(adviceOf(threats({ fixes: FIXES })));
    const solves = screen.getByRole('region', { name: 'Risolve' });
    const items = within(solves).getAllByRole('listitem').map(li => li.textContent);
    expect(items[0]).toBe('Zapdos · da Difficile a Gestibile 52 → 79');
    expect(items[1]).toBe('Kingambit · da Difficile a Gestibile 60 → 75');
  });

  it('una riga aperta va nella carta', async () => {
    view(adviceOf(threats({ fixes: FIXES })));
    await userEvent.setup().click(within(rail()).getByRole('button', { name: /Tyranitar/ }));
    expect(within(screen.getByRole('region', { name: 'Risolve' })).getAllByRole('listitem')[0]).toHaveTextContent('52 → 85');
  });

  it('una minaccia "Senza risposta" (il problema meta:<specie>): la parte da quella fascia, il problema non si ripete in Risolve', () => {
    const none: CoachProblem = { severity: 'serious', category: 'meta', text: 'Zapdos: senza risposta', fixes: [], key: `meta:${ZAP}`, subjects: [ZAP] };
    const fix = { ...swap('Garchomp', 1, 2), solves: [none.key] };
    view(adviceOf(threats({ fixes: [tf(fix, 79)] })), [none]);
    const items = within(screen.getByRole('region', { name: 'Risolve' })).getAllByRole('listitem').map(li => li.textContent);
    expect(items).toEqual(['Zapdos · da Senza risposta a Gestibile 52 → 79']);
  });

  it('"Tutte" e "Torna al Matchup"', async () => {
    const user = userEvent.setup();
    const h = view(adviceOf(threats({ fixes: FIXES })));
    await user.click(within(rail()).getByRole('button', { name: /Tutte/ }));
    expect(h.onClearThreat).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Torna al Matchup/ }));
    expect(h.onBack).toHaveBeenCalled();
  });

  it('nessun cambio la sistema: lo dice, col migliore che c\'è; o che nessuno la migliora', () => {
    const { unmount } = renderIt(<CoachingView coaching={coachingOf([])} advice={adviceOf(threats({ best: tf(swap('Garchomp', 1, 1), 64) }))} members={6} rating={rating}
      threat={{ species: ZAP, from: 52 }} onFix={vi.fn()} onMoveFix={vi.fn()} onApplyFix={vi.fn()} onApplyMove={vi.fn()} onBack={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Nessun cambio la sistema' })).toBeInTheDocument();
    expect(screen.getByText('Il cambio migliore la porta a 64: Garchomp al posto di Gholdengo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Torna al Matchup/ })).toBeInTheDocument();
    unmount();
    view(adviceOf(threats({})));
    expect(screen.getByText('Nessun cambio la migliora')).toBeInTheDocument();
  });

  it('coi consigli che si calcolano, lo scheletro', () => {
    view(null);
    expect(screen.getByRole('status')).toHaveTextContent('Calcolo dei consigli…');
    expect(screen.queryByText('Il team è a posto')).toBeNull();
  });

  it('una minaccia che non è più difficile (nessun consiglio per lei): il Coaching di sempre', () => {
    view(adviceOf({}));
    expect(screen.queryByRole('complementary', { name: /Chi ferma/ })).toBeNull();
  });

  it('in inglese', () => {
    render(<LangProvider lang="en"><CoachingView coaching={coachingOf([])} advice={adviceOf(threats({ fixes: FIXES }))} members={6} rating={rating}
      threat={{ species: ZAP, from: 52 }} onFix={vi.fn()} onMoveFix={vi.fn()} onApplyFix={vi.fn()} onApplyMove={vi.fn()} onBack={vi.fn()} /></LangProvider>);
    expect(screen.getByRole('complementary', { name: /Who stops Zapdos/ })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Fixes' })).getAllByRole('listitem')[0]).toHaveTextContent('Zapdos · from Hard to Manageable 52 → 79');
  });

  describe('revisione 2026-12-04', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('telefono e tablet: la carta viene prima della lista (si vede il cambio scelto)', () => {
      vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 599px)' || query === '(max-width: 1099px)', media: query, addEventListener() {}, removeEventListener() {} }));
      view(adviceOf(threats({ fixes: FIXES })));
      const hero = document.querySelector('.coach-hero')!;
      const list = document.querySelector('.coach-diag')!;
      expect(hero.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("un'altra difficile Senza risposta si dice da Senza risposta", () => {
      view(adviceOf(threats({ fixes: [tf(swap('Garchomp', 1, 2), 79, [{ species: 'Kingambit', from: 75, to: 80, none: true }])] })));
      const items = within(screen.getByRole('region', { name: 'Risolve' })).getAllByRole('listitem').map(li => li.textContent);
      expect(items[1]).toBe('Kingambit · da Senza risposta a Gestibile 75 → 80');
    });

    it('"Tutte" su una Senza risposta: il Coaching di sempre senza filtro', async () => {
      const none: CoachProblem = { severity: 'serious', category: 'meta', text: 'Zapdos: senza risposta', fixes: [], key: `meta:${ZAP}`, subjects: [ZAP] };
      const other: CoachProblem = { severity: 'serious', category: 'defense', text: 'Fuoco', fixes: [], key: 'defense:Fire', subjects: ['Fire'] };
      const fix = { ...swap('Garchomp', 1, 2), solves: [none.key] };
      const fire = { ...swap('Tyranitar', 3, 1), solves: [other.key] };
      const advice: CoachAdvice = { fixes: [fix, fire], moves: [], steps: [], threats: threats({ fixes: [tf(fix, 79)] }) };
      const props = { coaching: coachingOf([none, other]), advice, members: 6, rating, onFix: vi.fn(), onMoveFix: vi.fn(), onApplyFix: vi.fn(), onApplyMove: vi.fn() };
      const { rerender } = renderIt(<CoachingView {...props} threat={{ species: ZAP, from: 52 }} focus={{ key: none.key, nonce: 1 }} />);
      rerender(<CoachingView {...props} threat={null} focus={{ key: none.key, nonce: 1 }} />);
      expect(screen.getAllByRole('button', { name: /Apri nella carta/ })).toHaveLength(2);
    });
  });
});
