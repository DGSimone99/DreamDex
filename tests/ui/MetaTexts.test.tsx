import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { RatingHelp } from '../../src/ui/RatingHelp';
import { fixtureData } from '../fixtures/data';
import { chooseBattle } from '../helpers/format';
import { renderIt } from '../helpers/italian';

vi.setConfig({ testTimeout: 60000 });

/** I testi dell'app col Meta a sé: il Meta è la quarta area, non sta dentro Offesa o Difesa. */
describe('testi: il Meta è un\'area a sé', () => {
  const general = (metaApart?: boolean) => {
    renderIt(<RatingHelp teamType="balance" metaApart={metaApart} />);
    fireEvent.click(screen.getByRole('button', { name: 'Come funziona il voto' }));
    return screen.getByRole('tabpanel');
  };

  it('Come funziona il voto: col Meta a sé le aree sono quattro e il Meta ha la sua scheda', () => {
    const panel = general(true);
    expect(panel).toHaveTextContent('Il voto mette insieme le aree del team (Offesa, Difesa, Velocità e Meta)');
    expect(panel).toHaveTextContent("Il Meta dice come il team ferma i Pokémon più usati del formato: ha la sua scheda nell'Analisi.");
  });

  it('Come funziona il voto: senza Meta a sé le aree restano tre', () => {
    const panel = general(false);
    expect(panel).toHaveTextContent('Il voto mette insieme le aree del team (Offesa, Difesa, Velocità), i punti dei Ruoli');
    expect(panel).not.toHaveTextContent(/Meta/);
  });

  it('Panoramica vuota: la Copertura promette solo i tipi', async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} />);
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    const card = within(document.getElementById('panel-analysis')!).getByRole('region', { name: 'Copertura' });
    expect(card).toHaveTextContent('I tipi che il team regge e colpisce');
    expect(card).not.toHaveTextContent(/meta/i);
  });

  it('Panoramica vuota in doppio: la Copertura parla ancora delle minacce del meta', async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} />);
    await chooseBattle(user, 'doubles');
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    const card = within(document.getElementById('panel-analysis')!).getByRole('region', { name: 'Copertura' });
    expect(card).toHaveTextContent('I tipi e le minacce del meta che il team regge');
  });
});
