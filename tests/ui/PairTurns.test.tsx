import { act, fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { emptySet } from '../../src/engine/sets';
import type { ClashResult, PairLog } from '../../src/engine/clashTypes';
import { beatsOf, PairTurns } from '../../src/ui/meta/PairTurns';
import { renderIt } from '../helpers/italian';

// Il caso vero (2026-12-14): Charizard-Mega-Y e Flutter Mane contro Iron Valiant e Rillaboom, Iron Treads in panchina
const LOG: PairLog = {
  start: ['Iron Valiant', 'Rillaboom', 'Charizard-Mega-Y', 'Flutter Mane'],
  events: [
    { kind: 'turn', n: 1 },
    { kind: 'act', at: 3, move: 'Protect', to: null, before: [1, 1, 1, 1], after: [1, 1, 1, 1] },
    { kind: 'act', at: 1, move: 'Fake Out', to: 3, blocked: [3], before: [1, 1, 1, 1], after: [1, 1, 1, 1] },
    { kind: 'act', at: 0, move: 'Thunderbolt', to: 2, before: [1, 1, 1, 1], after: [1, 1, 0.1, 1] },
    { kind: 'act', at: 2, move: 'Heat Wave', to: 'spread', before: [1, 1, 0.1, 1], after: [0, 0.17, 0.1, 1] },
    { kind: 'end', before: [0, 0.17, 0.1, 1], after: [0, 0.23, 0.1, 1] },
    { kind: 'enter', at: 0, species: 'Iron Treads', hp: 1, why: 'ko' },
    { kind: 'turn', n: 2 },
    { kind: 'act', at: 1, move: 'Grassy Glide', to: 2, before: [1, 0.23, 0.1, 1], after: [1, 0.23, 0, 1] },
  ],
};
const RESULT = { stopped: true, turns: 2, closer: 1, threatHp: 0, lost: 1.95, shownLost: 1.95, hp: [0.45, 0.29] } as unknown as ClashResult;
const open = () => renderIt(<PairTurns log={LOG} result={RESULT} setOf={() => undefined} />);

describe('PairTurns: i turni del doppio', () => {
  it('le azioni in fila: il numero nel turno, chi entra e il fine turno senza numero (niente riga "In campo")', () => {
    const beats = beatsOf(LOG);
    expect(beats.map(b => [b.turn, b.n ?? null])).toEqual([[1, 1], [1, 2], [1, 3], [1, 4], [1, null], [1, null], [2, 1]]);
    expect(beatsOf({ start: LOG.start, events: [] }).map(b => b.ev.kind)).toEqual(['start']);
    expect(beats[5]).toMatchObject({ was: 'Iron Valiant', seats: ['Iron Treads', 'Rillaboom', 'Charizard-Mega-Y', 'Flutter Mane'] });
  });

  it('il turno 1: chi si protegge, il colpo a vuoto, il danno ad area su due, il fine turno e chi entra', () => {
    open();
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows.map(r => r.textContent)).toEqual([
      expect.stringContaining('si protegge'),
      expect.stringContaining('su Flutter Mane, che si protegge'),
      expect.stringContaining('Charizard-Mega-Y100 → 10%'),
      expect.stringMatching(/ad area.*Iron Valiant.*KO.*Rillaboom.*−83%/),
      expect.stringMatching(/Fine turno.*Rillaboom 17% → 23%/),
      expect.stringMatching(/Entra Iron Treads.*Al posto di Iron Valiant · dalla panchina/),
    ]);
    expect(screen.getByText('Turno 1 · azione 1 di 6')).toBeInTheDocument();
  });

  it('il turno 2 e la fine: chi la manda KO e i membri persi', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'T2' }));
    expect(screen.getByText('Turno 2 · azione 1 di 1')).toBeInTheDocument();
    expect(screen.getByText('Fermata al turno 2')).toBeInTheDocument();
    expect(screen.getByText(/^Rillaboom la manda KO · Cade .+ · in tutto perdi 1,95 membri$/)).toBeInTheDocument();
  });

  it('i pallini sulla piastra solo del posto che cambia: chi è caduto grigio, chi c\'è pieno', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'T2' }));
    const plates = [...document.querySelectorAll('.pt-plate')];
    const withDots = plates.filter(p => p.querySelector('.ts-left'));
    expect(withDots).toHaveLength(1);
    expect(withDots[0]).toHaveTextContent('Iron Treads');
    expect([...withDots[0].querySelectorAll('.ts-left i')].map(i => i.className)).toEqual(['out', 'on']);
  });

  it('le frecce scorrono le azioni', () => {
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Azione dopo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Azione dopo' }));
    expect(screen.getByText('Turno 1 · azione 3 di 6')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Azione prima' })).toBeEnabled();
  });

  it('il compagno che esce subito (Raging Bolt per la riserva): la prima riga è il cambio e lo nomina', () => {
    const log: PairLog = { start: ['Iron Valiant', 'Rillaboom', 'Charizard-Mega-Y', 'Raging Bolt'],
      events: [{ kind: 'turn', n: 1 }, { kind: 'enter', at: 3, species: 'Flutter Mane', hp: 1, why: 'switch' }] };
    renderIt(<PairTurns log={log} result={RESULT} setOf={() => undefined} />);
    const rows = within(screen.getByRole('list')).getAllByRole('button');
    expect(rows[0]).toHaveTextContent('Entra Flutter ManeAl posto di Raging Bolt · con un cambio');
  });

  it('il riquadro del set si apre anche sugli avversari, col loro set (2026-12-26)', () => {
    const foe = { ...emptySet('Charizard-Mega-Y'), ability: 'Drought', moves: ['Heat Wave', 'Protect'] };
    renderIt(<PairTurns log={LOG} result={RESULT} foes={[foe, null]} setOf={() => undefined} />);
    const tips = document.querySelectorAll('.pt-s2 .bf-tip');
    expect(tips).toHaveLength(1);
    expect(document.querySelectorAll('.pt-s0 .bf-tip')).toHaveLength(0);
    vi.useFakeTimers();
    fireEvent.mouseEnter(tips[0]);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(document.querySelector('.mcard, .member')?.textContent).toContain('Heat Wave');
    vi.useRealTimers();
  });
});
