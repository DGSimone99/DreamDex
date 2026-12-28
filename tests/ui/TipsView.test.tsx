import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RankedCandidate } from '../../src/engine/candidateRanking';
import type { MoveFix } from '../../src/engine/moveFixes';
import type { TeamProblem } from '../../src/engine/problems';
import { emptySet } from '../../src/engine/sets';
import type { TeamTips } from '../../src/engine/teamTips';
import { t as text } from '../../src/i18n';
import { problemLook } from '../../src/ui/problems/problemLook';
import { TipsView, tipProblems } from '../../src/ui/problems/TipsView';
import { SMALL } from '../../src/ui/useBackClose';
import { PHONE_QUERY } from '../../src/ui/useMediaQuery';
import { gholdengo, tusk } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [tusk, gholdengo];
const problems: TeamProblem[] = [
  { id: 'defense:Fire', subject: 'Fire', serious: true }, { id: 'defense:Ghost', subject: 'Ghost', serious: true },
  { id: 'coverage:Steel', subject: 'Steel', serious: false }, { id: 'role:hazards', subject: 'hazards', serious: false }, { id: 'threat:Zapdos', subject: 'Zapdos', serious: false },
];
const looks = new Map(problems.map(p => [p.id, problemLook(p, team, (key, values) => text('it', key, values), 'it')]));
const mon = (species: string, gain: number, solves: string[], replaces?: number) =>
  ({ species, set: emptySet(species), score: 0, reasons: [], teamGain: { gain, solves }, ...(replaces !== undefined && { replaces }) }) as unknown as RankedCandidate;
const heatran = mon('Heatran', 9, ['defense:Fire', 'coverage:Steel', 'threat:Zapdos'], 1);
const toxapex = mon('Toxapex', 4, ['defense:Fire']);
const surf: MoveFix = { index: 0, member: 'Great Tusk', slot: 1, from: tusk.moves[1], to: 'Stealth Rock', set: tusk, gain: 3, solves: ['defense:Fire', 'role:hazards'], brings: [] };
const all: TeamTips = { solvers: { 'defense:Fire': [heatran, toxapex] }, moves: [surf] };

function setup(tips: TeamTips | null) {
  const onList = vi.fn(), onMove = vi.fn();
  function Shell() {
    const [picked, setPicked] = useState({});
    return <TipsView area="defense" team={team} info={{ problems, looks, tips, picked, onPick: (area, id) => setPicked({ [area]: id }), onList, onMove }} />;
  }
  renderIt(<Shell />);
  return { user: userEvent.setup(), onList, onMove };
}
const main = () => screen.getByRole('tabpanel');

describe('la sottoscheda Consigli', () => {
  it('ogni area ha i suoi problemi; Velocità, Ruoli e Bonus nessuno', () => {
    const ids = (area: Parameters<typeof tipProblems>[1]) => tipProblems(problems, area).map(p => p.id);
    expect(ids('defense')).toEqual(['defense:Fire', 'defense:Ghost']);
    expect(ids('strength')).toEqual(['coverage:Steel']);
    expect(ids('meta')).toEqual(['threat:Zapdos']);
    expect([...ids('speed'), ...ids('bonusMalus')]).toEqual([]);
  });

  it('il primo problema è aperto: chi lo risolve dal voto più alto, col posto e cosa risolve ancora', async () => {
    const { user, onList } = setup(all);
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('FireNessuno lo regge');
    expect(within(main()).getByRole('heading', { name: 'Reggere Fire' })).toBeInTheDocument();
    const rows = within(within(main()).getByRole('region', { name: 'Aggiungi o cambia un Pokémon' })).getAllByRole('listitem').map(li => within(li).getByRole('button'));
    // Una minaccia difficile, fuori dal Meta, non si conta
    expect(rows.map(b => b.getAttribute('aria-label'))).toEqual(['Heatran al posto di Gholdengo, voto +9. Risolve anche: Steel in attacco', 'Aggiungi Toxapex, voto +4']);
    await user.click(rows[0]);
    expect(onList).toHaveBeenLastCalledWith('defense:Fire', heatran);
    await user.click(within(main()).getByRole('button', { name: 'Vedi tutti (2)' }));
    expect(onList).toHaveBeenLastCalledWith('defense:Fire');
  });

  it('Applica manda il cambio di mossa', async () => {
    const { user, onMove } = setup(all);
    await user.click(within(main()).getByRole('button', { name: 'Applica: Stealth Rock su Great Tusk, voto +3' }));
    expect(onMove).toHaveBeenCalledWith(surf);
  });

  it('un cambio che porta un problema nuovo lo dice', () => {
    setup({ ...all, moves: [{ ...surf, brings: ['coverage:Steel'] }] });
    expect(within(main()).getByText('Ma porta: Steel in attacco')).toBeInTheDocument();
  });

  it('con le frecce si passa al problema dopo; se niente lo risolve lo dice', async () => {
    const { user } = setup(all);
    screen.getByRole('tab', { selected: true }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('GhostNessuno lo regge');
    expect(screen.getByRole('tab', { selected: true })).toHaveFocus();
    expect(within(main()).getByText(/^Nessun cambio da solo lo risolve/)).toBeInTheDocument();
    expect(within(main()).queryByText('Cambia una mossa')).toBeNull();
  });

  it('basta una mossa: niente Pokémon ma non dice che è impossibile', () => {
    setup({ solvers: {}, moves: [surf] });
    expect(within(main()).getByText(/qui basta una mossa/)).toBeInTheDocument();
  });

  it('mentre si cerca non dice mai che non c\'è niente', () => {
    for (const tips of [null, { solvers: {}, moves: [], partial: true, few: true }] as (TeamTips | null)[]) {
      setup(tips);
      expect(within(main()).getByRole('status')).toHaveTextContent('Sto cercando chi lo risolve…');
      expect(within(main()).queryByText(/^Nessun/)).toBeNull();
      document.body.innerHTML = '';
    }
  });
});

describe('Consigli sul telefono (2026-12-28, utente)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const onPhone = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE_QUERY || query === SMALL, media: query, addEventListener() {}, removeEventListener() {} }));
  const box = (name: string) => screen.getByRole('region', { name });

  it('un riquadro solo: ‹ › passano al problema vicino e si fermano ai capi', async () => {
    onPhone();
    const { user } = setup(all);
    expect(screen.queryByRole('tab')).toBeNull();
    expect(within(box('Reggere Fire')).getByRole('button', { name: '1 di 2 problemi' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Problema precedente' })).toHaveAttribute('aria-disabled', 'true');
    await user.click(screen.getByRole('button', { name: 'Problema successivo' }));
    expect(box('Reggere Ghost')).toBeInTheDocument();
    // Al capo resta col fuoco (spento davvero lo perderebbe) e non fa niente
    const next = screen.getByRole('button', { name: 'Problema successivo' });
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveFocus();
    await user.click(next);
    expect(box('Reggere Ghost')).toBeInTheDocument();
  });

  it("l'elenco intero sta in un foglio: si sceglie e si chiude", async () => {
    onPhone();
    const { user } = setup(all);
    await user.click(screen.getByRole('button', { name: '1 di 2 problemi' }));
    const sheet = screen.getByRole('dialog', { name: 'Problemi' });
    const rows = within(sheet).getAllByRole('listitem').map(li => within(li).getByRole('button'));
    expect(rows.map(b => b.getAttribute('aria-current'))).toEqual(['true', null]);
    await user.click(rows[1]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(box('Reggere Ghost')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '2 di 2 problemi' })).toHaveFocus();
  });

  it('"Vedi tutti" in fondo, uno solo', async () => {
    onPhone();
    const { user, onList } = setup(all);
    await user.click(screen.getByRole('button', { name: 'Vedi tutti (2)' }));
    expect(onList).toHaveBeenLastCalledWith('defense:Fire');
  });
});

it('se niente risolve il problema, un pulsante porta al prossimo che si risolve', async () => {
  const { user } = setup(all);
  await user.click(screen.getByRole('tab', { name: /^Ghost/ }));
  await user.click(screen.getByRole('button', { name: 'Il prossimo che si risolve: Fire' }));
  expect(screen.getByRole('tab', { selected: true })).toHaveTextContent('Fire');
  expect(screen.queryByRole('button', { name: /^Il prossimo/ })).toBeNull();
});

describe('correzioni del critique (2026-12-28)', () => {
  const fire = problems.filter(p => p.id === 'defense:Fire');
  const show = (over: Partial<Parameters<typeof TipsView>[0]['info']>) => {
    const onMove = vi.fn(), onPick = vi.fn(), onDone = vi.fn();
    renderIt(<TipsView area="defense" team={team} info={{ problems: fire, looks, tips: all, picked: {}, onPick, onList: vi.fn(), onMove, onDone, ...over }} />);
    return { user: userEvent.setup(), onMove, onPick, onDone };
  };

  it('i numeri scendono sempre, anche se il motore ne mette uno più basso prima', () => {
    show({ tips: { moves: [], solvers: { 'defense:Fire': [mon('Heatran', 6, ['defense:Fire'], 1), mon('Toxapex', 7, ['defense:Fire']), mon('Rotom', 6, ['defense:Fire'])] } } });
    expect([...document.querySelectorAll('.tips-mons .tips-gain')].map(x => x.textContent)).toEqual(['+7', '+6', '+6']);
  });

  it('dice a parole chi esce o che usa un posto libero', () => {
    show({});
    expect(screen.getByText('Esce Gholdengo')).toBeInTheDocument();
    expect(screen.getByText('Nuovo membro')).toBeInTheDocument();
  });

  it('un cambio che non alza il voto lo dice a parole', () => {
    show({ tips: { ...all, moves: [{ ...surf, gain: 0 }] } });
    expect(screen.getByText('Stesso voto')).toBeInTheDocument();
  });

  it('un problema solo: niente colonna', () => {
    show({});
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByRole('region', { name: 'Reggere Fire' })).toBeInTheDocument();
  });

  it("risolto l'ultimo problema si resta qui: Risolto, col fuoco, e Annulla rimette la mossa", async () => {
    const { user, onMove, onPick } = show({ problems: [], done: { area: 'defense', id: 'defense:Fire', title: 'Fire in difesa', fix: surf } });
    const note = screen.getByText(/^Risolto: Fire in difesa/).closest('.tips-done')!;
    expect(note).toHaveFocus();
    expect(screen.getByText('Qui non ci sono altri problemi.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Annulla' }));
    expect(onPick).toHaveBeenCalledWith('defense', 'defense:Fire');
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ slot: 1, from: 'Stealth Rock', to: tusk.moves[1] }));
  });

  it("finita l'area, il pulsante porta al primo problema di un'altra (mai una minaccia solo difficile)", async () => {
    const onGo = vi.fn();
    const { user } = show({ problems: problems.filter(p => /^(coverage|threat|role)/.test(p.id)), done: { area: 'defense', id: 'defense:Fire', title: 'Fire in difesa', fix: surf }, onGo });
    expect(screen.getByText(/^Great Tusk: .+ → Stealth Rock$/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Prossimo problema: Steel in attacco' }));
    expect(onGo).toHaveBeenCalledWith('strength', 'coverage:Steel');
  });

  it('nessun problema scelto: si parte dal primo che ha un cambio; uno scelto a mano resta', () => {
    const two = problems.filter(p => p.id.startsWith('defense:')), tips = { moves: [], solvers: { 'defense:Ghost': [toxapex] } };
    expect(show({ problems: two, tips }).onPick).toHaveBeenCalledWith('defense', 'defense:Ghost');
    expect(show({ problems: two, tips, picked: { defense: 'defense:Fire' } }).onPick).not.toHaveBeenCalled();
  });

  it('"Vedi tutti" conta la lista che apre: col posto libero le aggiunte', () => {
    show({ tips: { ...all, adds: { 'defense:Fire': 1 } } });
    expect(screen.getByRole('button', { name: 'Vedi tutti (1)' })).toBeInTheDocument();
  });

  it('mentre cerca le mosse non dice che niente lo risolve', () => {
    show({ tips: { solvers: {}, moves: [], partial: true } });
    expect(screen.queryByText(/^Nessun cambio/)).toBeNull();
  });

  it('finché la lista cerca i set migliori lo dice, e "Vedi tutti" non dà ancora un numero', () => {
    show({ tips: { ...all, more: true } });
    expect(screen.getAllByText('Sto ancora cercando…').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Vedi tutti' })).toBeInTheDocument();
  });

  it('il nome del pulsante dice "stesso voto", come la riga', () => {
    show({ tips: { ...all, moves: [{ ...surf, gain: 0 }] } });
    expect(screen.getByRole('button', { name: 'Applica: Stealth Rock su Great Tusk, stesso voto' })).toBeInTheDocument();
  });
});
