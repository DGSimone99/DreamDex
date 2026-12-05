import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import type { TeamRating } from '../../src/engine/rating';
import { MetaTab } from '../../src/ui/meta/MetaTab';
import { fixtureData, gholdengo, tusk } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

/** Un voto finto con le sole righe della Coverage meta (Difesa: chi regge; Offesa: chi manda KO in due). */
const held = (species: string, partial = false) => ({ species, move: 'x', pct: partial ? 60 : 30, partial, band: partial ? 'two' : 'four' });
const ko = (species: string) => ({ species, move: 'x', pct: 70, partial: false, credit: 0.7 });
const fakeRating = (defense: Record<string, ReturnType<typeof held>[]>, offense: Record<string, ReturnType<typeof ko>[]>) => ({
  defense: { coverageMeta: { value: 0, unanswered: [], rows: Object.entries(defense).map(([species, heldBy]) => ({ species, heldBy })) } },
  offense: { coverageMeta: { value: 0, holes: [], rows: Object.entries(offense).map(([species, coveredBy]) => ({ species, coveredBy })) } },
}) as unknown as TeamRating;

const profile = () => screen.getByRole('complementary', { name: 'Scheda' });
const block = () => within(profile()).getByRole('region', { name: /^Contro il tuo team/ });
const rows = () => within(block()).getAllByRole('listitem');

describe('scheda Meta: Contro il tuo team', () => {
  it('gestito: chi lo regge (senza chi va KO in due) e chi lo manda KO in due, coi conti', () => {
    const rating = fakeRating(
      { 'Great Tusk': [held('Kingambit'), held('Corviknight'), held('Toxapex', true)] },
      { 'Great Tusk': [ko('Gholdengo'), ko('Kingambit'), ko('Gholdengo')] },
    );
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onCoverage={vi.fn()} />);
    expect(block()).toHaveAccessibleName('Contro il tuo team: gestito');
    expect(within(block()).getByText('gestito')).toHaveClass('mvs-tag', 'held');
    const [def, off] = rows();
    expect(def).toHaveTextContent('Kingambit, Corviknight, lo reggono2');
    expect(def).not.toHaveTextContent('Toxapex');
    expect(def.querySelector('.mvs-count')).toHaveClass('held');
    expect(off).toHaveTextContent('Gholdengo, Kingambit, lo mandano KO in 22');
    expect(def.querySelectorAll('img.sprite')).toHaveLength(2);
  });

  it('senza check: "Nessuno lo regge"; uno solo lo manda KO (un solo check sul conto)', () => {
    const rating = fakeRating({ 'Great Tusk': [held('Toxapex', true)] }, { 'Great Tusk': [ko('Kingambit')] });
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onCoverage={vi.fn()} />);
    expect(within(block()).getByText('senza check')).toHaveClass('open');
    const [def, off] = rows();
    expect(def).toHaveTextContent('Nessunolo regge0');
    expect(def.querySelector('.mvs-count')).toHaveClass('open');
    expect(off).toHaveTextContent('Kingambit, lo manda KO in 21');
    expect(off.querySelector('.mvs-count')).toHaveClass('thin');
  });

  it('un solo check: un lato con un membro solo', () => {
    const rating = fakeRating({ 'Great Tusk': [held('Kingambit')] }, { 'Great Tusk': [ko('Gholdengo'), ko('Kingambit')] });
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onCoverage={vi.fn()} />);
    expect(within(block()).getByText('un solo check')).toHaveClass('thin');
  });

  it('un tuo membro: "nel tuo team" e i conti del resto del team (lui tolto)', () => {
    const rating = fakeRating(
      { 'Great Tusk': [held('Great Tusk'), held('Gholdengo')] },
      { 'Great Tusk': [ko('Great Tusk')] },
    );
    renderIt(<MetaTab team={[tusk, gholdengo]} data={fixtureData} rating={rating} onCoverage={vi.fn()} />);
    expect(within(block()).getByText('nel tuo team')).toHaveClass('own');
    expect(block()).toHaveTextContent('Il resto del team contro un Great Tusk avversario');
    const [def, off] = rows();
    expect(def).toHaveTextContent('Gholdengo, lo regge1');
    expect(off).toHaveTextContent('Nessunolo manda KO in 20');
  });

  it('solo i lati che hanno la riga; nessuna riga, nessun blocco', async () => {
    const user = userEvent.setup();
    const rating = fakeRating({ 'Great Tusk': [held('Kingambit')] }, {});
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onCoverage={vi.fn()} />);
    expect(rows()).toHaveLength(1);
    expect(within(block()).queryByRole('button', { name: /Offesa/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: /^2\.\s*Gholdengo$/ }));
    expect(within(profile()).queryByRole('region', { name: /^Contro il tuo team/ })).toBeNull();
  });

  it('senza voto o col meta spento il blocco non c\'è', () => {
    const { unmount } = renderIt(<MetaTab team={[]} data={fixtureData} onCoverage={vi.fn()} />);
    expect(within(profile()).queryByText('Contro il tuo team')).toBeNull();
    unmount();
    renderIt(<MetaTab team={[]} data={{ ...fixtureData, ignoreMeta: true }} rating={fakeRating({ 'Great Tusk': [] }, {})} onCoverage={vi.fn()} />);
    expect(screen.queryByText('Contro il tuo team')).toBeNull();
  });

  it('i due link chiedono la Coverage meta del lato giusto su questo Pokémon', async () => {
    const user = userEvent.setup();
    const onCoverage = vi.fn();
    const rating = fakeRating({ 'Great Tusk': [held('Kingambit')] }, { 'Great Tusk': [ko('Kingambit')] });
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onCoverage={onCoverage} />);
    const def = within(block()).getByRole('button', { name: 'Apri la Coverage meta della Difesa su Great Tusk' });
    expect(def).toHaveTextContent('Coverage meta in Difesa');
    await user.click(def);
    expect(onCoverage).toHaveBeenLastCalledWith('defense', 'Great Tusk');
    const off = within(block()).getByRole('button', { name: "Apri la Coverage meta dell'Offesa su Great Tusk" });
    expect(off).toHaveTextContent('in Offesa');
    await user.click(off);
    expect(onCoverage).toHaveBeenLastCalledWith('offense', 'Great Tusk');
  });
});

describe('scheda Meta che non ci sta: il pulsante in fondo riduce il team', () => {
  const rating = () => fakeRating({ 'Great Tusk': [held('Kingambit')] }, { 'Great Tusk': [ko('Kingambit')] });
  /** La scheda è alta 600: col blocco il contenuto è 700 (esce), senza 560 (sta). */
  const overflow = () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('meta-profile') ? 600 : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('meta-profile') ? (this.querySelector('.meta-vs') ? 700 : 560) : 0;
    });
  };
  afterEach(() => vi.restoreAllMocks());

  it('al posto del blocco il pulsante "+ Contro il tuo team", che riduce il team', async () => {
    overflow();
    const user = userEvent.setup();
    const onCollapseTeam = vi.fn();
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating()} onCoverage={vi.fn()} onCollapseTeam={onCollapseTeam} />);
    expect(within(profile()).queryByRole('region', { name: /^Contro il tuo team/ })).toBeNull();
    expect(within(profile()).getByText('Spesso con')).toBeInTheDocument();
    const more = within(profile()).getByRole('button', { name: 'Riduci il team per vedere: Contro il tuo team' });
    expect(more).toHaveClass('sum-more-below');
    expect(more).toHaveTextContent('+ Contro il tuo team');
    await user.click(more);
    expect(onCollapseTeam).toHaveBeenCalledTimes(1);
  });

  it("col team già ridotto, o se ci sta, il blocco c'è e il pulsante no", () => {
    overflow();
    const { unmount } = renderIt(<MetaTab team={[]} data={fixtureData} rating={rating()} onCoverage={vi.fn()} onCollapseTeam={vi.fn()} teamCollapsed />);
    expect(block()).toBeInTheDocument();
    expect(within(profile()).queryByRole('button', { name: /^Riduci il team/ })).toBeNull();
    unmount();
    vi.restoreAllMocks();
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating()} onCoverage={vi.fn()} onCollapseTeam={vi.fn()} />);
    expect(block()).toBeInTheDocument();
    expect(within(profile()).queryByRole('button', { name: /^Riduci il team/ })).toBeNull();
  });
});

describe('Contro il tuo team col Meta a sé: un link alla scheda Meta', () => {
  it('al posto dei due link della Coverage meta uno solo, che chiede la scheda Meta su questo Pokémon', async () => {
    const user = userEvent.setup();
    const onCoverage = vi.fn();
    const onMetaThreat = vi.fn();
    const rating = { ...fakeRating({ 'Great Tusk': [held('Kingambit')] }, { 'Great Tusk': [ko('Kingambit')] }), breakthrough: { rows: [{ species: 'Great Tusk', score: 50, lost: 1, steps: [], set: { species: 'Great Tusk', item: '', moves: [] }, weight: 1 }] } } as unknown as TeamRating;
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onCoverage={onCoverage} onMetaThreat={onMetaThreat} />);
    expect(within(block()).queryByRole('button', { name: /Coverage meta/ })).toBeNull();
    const go = within(block()).getByRole('button', { name: "Apri Great Tusk nella scheda Meta dell'Analisi" });
    await user.click(go);
    expect(onMetaThreat).toHaveBeenLastCalledWith('Great Tusk');
    expect(onCoverage).not.toHaveBeenCalled();
  });
});

describe("App: dalla scheda Meta della barra alla scheda Meta dell'Analisi", () => {
  const setup = async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} />);
    for (const name of ['Great Tusk', 'Gholdengo']) await user.type(screen.getByLabelText('Aggiungi Pokémon'), `${name}{Enter}`);
    return user;
  };

  it('il link apre Analisi sulla scheda Meta con la minaccia scelta', async () => {
    const user = await setup();
    await user.click(document.getElementById('tab-meta')!);
    await user.click(within(document.getElementById('panel-meta')!).getByRole('button', { name: /^3\.\s*Kingambit$/ }));
    await user.click(within(block()).getByRole('button', { name: "Apri Kingambit nella scheda Meta dell'Analisi" }));
    const analysis = within(document.getElementById('panel-analysis')!);
    expect(analysis.getByRole('tab', { name: 'Meta' })).toHaveAttribute('aria-selected', 'true');
    const list = analysis.getByRole('listbox', { name: 'Minacce del meta' });
    expect(within(list).getByRole('option', { selected: true })).toHaveAccessibleName(/^Kingambit, /);
    expect(analysis.getByRole('region', { name: 'Kingambit' })).toBeInTheDocument();
  });

  it("col Meta dell'Analisi già aperto su un'altra minaccia il link sceglie la sua; di nuovo anche dopo una scelta a mano", async () => {
    const user = await setup();
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    const analysis = within(document.getElementById('panel-analysis')!);
    await user.click(analysis.getByRole('tab', { name: 'Meta' }));
    await user.click(analysis.getByRole('tab', { name: /^Matchup/ }));
    const list = () => analysis.getByRole('listbox', { name: 'Minacce del meta' });
    const selected = () => within(list()).getByRole('option', { selected: true });
    const other = () => within(list()).getAllByRole('option').find(o => !/^Kingambit, /.test(o.getAttribute('aria-label')!))!;
    await user.click(other());
    expect(selected()).not.toHaveAccessibleName(/^Kingambit, /);
    await user.click(document.getElementById('tab-meta')!);
    await user.click(within(document.getElementById('panel-meta')!).getByRole('button', { name: /^3\.\s*Kingambit$/ }));
    const go = () => within(block()).getByRole('button', { name: "Apri Kingambit nella scheda Meta dell'Analisi" });
    await user.click(go());
    expect(selected()).toHaveAccessibleName(/^Kingambit, /);
    expect(analysis.getByRole('region', { name: 'Kingambit' })).toBeInTheDocument();
    // Scelta a mano un'altra con le frecce (il clic spegnerebbe il focus), lo stesso link riporta su Kingambit
    selected().focus();
    await user.keyboard('{Home}');
    expect(selected()).not.toHaveAccessibleName(/^Kingambit, /);
    await user.click(go());
    expect(selected()).toHaveAccessibleName(/^Kingambit, /);
  });
});

describe('Contro il tuo team col Meta a sé: la prova di sfondamento, non la Coverage meta', () => {
  type Step = { species: string; result: 'ko' | 'closes' | 'stops' | 'sets'; hp: number; entry: 'hit' | 'free' | 'field' };
  const step = (species: string, result: Step['result'], hp: number, entry: Step['entry'] = 'free') => ({ species, result, hp, cost: 0, entry });
  /** Un voto finto col Meta a sé: le righe della prova (punteggio, membri persi, giocata) e, accanto, una Coverage meta che direbbe altro. */
  const breakRating = (row: { species: string; score: number; lost: number; steps: Step[] } | null) => ({
    ...fakeRating({ 'Great Tusk': [held('Kingambit')] }, { 'Great Tusk': [ko('Kingambit')] }),
    breakthrough: { value: 50, rows: row ? [{ ...row, set: { species: row.species, item: '', moves: [] }, weight: 1 }] : [] },
  }) as unknown as TeamRating;

  it('il punteggio col colore del voto, quanto ti costa e la giocata coi membri e il loro esito', () => {
    const rating = breakRating({ species: 'Great Tusk', score: 34.4, lost: 1.3, steps: [step('Kingambit', 'ko', 0, 'hit'), step('Gholdengo', 'closes', 0.62)] });
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onMetaThreat={vi.fn()} />);
    expect(block()).toHaveAccessibleName('Contro il tuo team: 34 su 100, Per fermarla perdi 1,3 membri');
    expect(block().querySelector('.mvs-score')).toHaveClass('grade-D');
    expect(block().querySelector('.mvs-score')).toHaveTextContent('34/100');
    expect(within(block()).getByText('Per fermarla perdi 1,3 membri')).toBeInTheDocument();
    const play = within(block()).getByRole('list', { name: 'Come la fermi' });
    const steps = within(play).getAllByRole('listitem');
    expect(steps.map(s => s.textContent)).toEqual(['Kingambit: cade', 'Gholdengo: la manda KO']);
    expect(steps[0].querySelector('.mvs-res')).toHaveClass('r-ko');
    expect(steps[1].querySelector('.mvs-res')).toHaveClass('r-closes');
    expect(play.querySelectorAll('img.sprite')).toHaveLength(2);
    // Niente della regola vecchia: né la targhetta né le righe di chi lo regge o lo manda KO in due
    expect(block()).not.toHaveTextContent(/lo regge|lo manda KO|senza check|un solo check|gestito/);
    expect(block().querySelector('.mvs-tag')).toBeNull();
  });

  it('non ti costa niente: punteggio pieno, verde del voto S; la ferma e porta il campo', () => {
    const rating = breakRating({ species: 'Great Tusk', score: 100, lost: 0.2, steps: [step('Pelipper', 'sets', 0.8, 'field'), step('Gholdengo', 'stops', 0.4, 'hit')] });
    renderIt(<MetaTab team={[]} data={fixtureData} rating={rating} onMetaThreat={vi.fn()} />);
    expect(block()).toHaveAccessibleName('Contro il tuo team: 100 su 100, Non perdi nessuno');
    expect(block().querySelector('.mvs-score')).toHaveClass('grade-S');
    const steps = within(within(block()).getByRole('list', { name: 'Come la fermi' })).getAllByRole('listitem');
    expect(steps.map(s => s.textContent)).toEqual(['Pelipper: prepara il campo', 'Gholdengo: la blocca']);
  });

  it('nessuna giocata: lo dice; il link alla scheda Meta resta', async () => {
    const user = userEvent.setup();
    const onMetaThreat = vi.fn();
    renderIt(<MetaTab team={[]} data={fixtureData} rating={breakRating({ species: 'Great Tusk', score: 0, lost: 3, steps: [] })} onMetaThreat={onMetaThreat} />);
    expect(within(block()).getByText('Nessuna giocata: nessun membro la ferma')).toBeInTheDocument();
    await user.click(within(block()).getByRole('button', { name: "Apri Great Tusk nella scheda Meta dell'Analisi" }));
    expect(onMetaThreat).toHaveBeenLastCalledWith('Great Tusk');
  });

  it('un Pokémon che non è fra le minacce della prova: niente blocco', () => {
    renderIt(<MetaTab team={[]} data={fixtureData} rating={breakRating(null)} onMetaThreat={vi.fn()} />);
    expect(within(profile()).queryByRole('region', { name: /^Contro il tuo team/ })).toBeNull();
  });
});
