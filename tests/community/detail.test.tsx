import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommunityTab } from '../../src/community/CommunityTab';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { exportShowdown } from '../../src/engine/sets';
import { LangProvider } from '../../src/i18n/react';
import { loadMySets, loadSavedTeams } from '../../src/storage';
import { resetMySetsCache } from '../../src/ui/mySets';
import { spyClipboard } from '../helpers/clipboard';
import { communityData, SOLE, stubPhone } from '../helpers/community';

beforeEach(() => { localStorage.clear(); resetMySetsCache(); stubPhone(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function show() {
  // Server spento: si apre Torneo
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('spento'); }));
  const onUse = vi.fn(), onNote = vi.fn();
  render(<LangProvider lang="it"><CommunityTab active team={[]} format={DEFAULT_FORMAT} data={communityData} onUse={onUse} onNote={onNote} onSignIn={vi.fn()} inUse={() => null} onBuild={vi.fn()} wanted={null} onWanted={vi.fn()} /></LangProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  fireEvent.click(document.querySelector('.com-open')!);
  return { onUse, onNote, detail: () => document.querySelector<HTMLElement>('.com-detail')! };
}
/** I posti dei sei Pokémon nella scena della carta aperta, nell'ordine del team. */
const places = () => [...document.querySelectorAll('.com-card:first-child .hall-mon')].map(el => Number(el.getAttribute('data-place')));
const centre = () => places().indexOf(0);
const pick = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
/** Chi passa dal centro finché la scena si ferma. */
function path() {
  const seen: number[] = [];
  for (let i = 0; i < 8; i++) { wait(i ? 200 : 0); if (centre() !== seen.at(-1)) seen.push(centre()); }
  return seen;
}

describe('Community: dettaglio (telefono e tablet)', () => {
  it('un clic su un Pokémon mostra il suo set', async () => {
    const { detail } = await show();
    expect(within(detail()).getByRole('heading', { level: 3 })).toHaveTextContent('Garchomp');
    pick('Zapdos');
    const panel = within(detail()).getByRole('tabpanel');
    expect(panel).toHaveTextContent('Zapdos');
    expect(panel).toHaveTextContent('252 PS / 4 Vel');
    expect(panel).toHaveTextContent('Discharge');
  });

  it('la scena scorre un posto alla volta per la via più corta', async () => {
    await show();
    expect(places()).toEqual([0, 1, 2, 3, 4, 5]);
    pick('Gholdengo');
    expect(path()).toEqual([1, 2]);
    pick('Corviknight');
    expect(path()).toEqual([3, 4, 5]);
    pick('Zapdos');
    expect(path()).toEqual([0, 1]);
  });

  it('un clic mentre gira: vince l\'ultimo', async () => {
    await show();
    pick('Toxapex');
    wait(0);
    expect(centre()).toBe(1);
    pick('Corviknight');
    expect(path().at(-1)).toBe(5);
    expect(screen.getByRole('tab', { name: 'Corviknight' })).toHaveAttribute('aria-selected', 'true');
  });

  it('animazioni ridotte: arriva subito', async () => {
    stubPhone(true);
    await show();
    pick('Toxapex');
    expect(centre()).toBe(3);
  });

  it('le frecce passano da un Pokémon all\'altro', async () => {
    await show();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Garchomp' }), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { name: 'Corviknight' })).toHaveFocus();
  });

  it('Salva set, Salva team, Copia e Usa col team aperto', async () => {
    const { onUse, onNote, detail } = await show();
    const copied = spyClipboard();
    fireEvent.click(screen.getByRole('button', { name: 'Sole' }));
    const button = (name: string) => within(detail()).getByRole('button', { name });
    fireEvent.click(button('Salva set'));
    expect(loadMySets().Charizard).toMatchObject([{ name: 'Sole', set: { species: 'Charizard', item: 'Charizardite Y' } }]);
    expect(button('Set salvato')).toBeDisabled();
    fireEvent.click(button('Salva team'));
    expect(loadSavedTeams()).toMatchObject([{ name: 'Sole', text: exportShowdown(SOLE), choice: { family: 'competitive', gen: 'natdex' } }]);
    // Due volte non lo salva doppio
    fireEvent.click(button('Salva team'));
    expect(loadSavedTeams()).toHaveLength(1);
    expect(onNote).toHaveBeenLastCalledWith('community.alreadySaved', false);
    await act(async () => { fireEvent.click(button('Copia per Showdown')); });
    expect(copied()).toBe(exportShowdown(SOLE));
    fireEvent.click(button('Usa questo team'));
    expect(onUse.mock.calls[0][0]).toMatchObject({ name: 'Sole', choice: { gen: 'natdex', battle: 'singles', tier: 'OU' } });
  });

  it('senza voto: niente aree, dice che sta arrivando', async () => {
    const { detail } = await show();
    expect(detail().querySelectorAll('.grade-area')).toHaveLength(4);
    fireEvent.click(screen.getByRole('button', { name: 'Team di Carla' }));
    expect(detail().querySelectorAll('.grade-area')).toHaveLength(0);
    expect(detail()).toHaveTextContent('Il voto di questo team sta arrivando.');
  });
});
