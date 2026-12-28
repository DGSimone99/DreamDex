import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { App } from '../../src/App';
import { fixtureData } from '../fixtures/data';

describe('analisi in inglese', () => {
  it('schede, Panoramica e Consigli', async () => {
    const user = userEvent.setup();
    render(<App data={fixtureData} initialLang="en" />);
    await user.click(document.querySelector<HTMLElement>('[data-hint="Paste a team written for Showdown"]')!);
    await user.click(screen.getByLabelText('Showdown text'));
    await user.paste('Salamence\n\nGarchomp\n\nDragonite\n\nHydreigon');
    await user.click(screen.getByRole('button', { name: 'Import' }));
    // Analisi e Meta si disegnano la prima volta che si aprono
    await user.click(screen.getByRole('tab', { name: /^Analysis/ }));
    const analysis = screen.getByRole('region', { name: 'Analysis' });
    for (const title of ['Overview', 'Defense', 'Offense', 'Roles', 'Speed']) {
      expect(within(analysis).getAllByText(title).length).toBeGreaterThan(0);
    }
    // La voce Usage (2026-12-05, era Meta): il tuo team e i Pokémon del meta
    await user.click(document.getElementById('tab-meta')!);
    const meta = screen.getByRole('region', { name: 'Usage' });
    for (const title of ['Your team', 'Meta Pokémon']) expect(within(meta).getAllByText(title).length).toBeGreaterThan(0);
    // In fondo alla Panoramica la riga dei problemi; nel Voto il tipo di team, ancora da riconoscere
    // I consigli si calcolano solo con l'Analisi aperta
    await user.click(screen.getByRole('tab', { name: /^Analysis/ }));
    const fix = await within(analysis).findByRole('region', { name: 'To fix' }, { timeout: 5000 });
    expect(within(fix).getByRole('button', { name: /Find who solves it$/ })).toBeInTheDocument();
    expect(document.querySelector('.grade-badge .grade-type')).toHaveTextContent(/^Incomplete · [1-5]\/6$/);
    // I Consigli della Difesa: i problemi, chi li risolve e i pulsanti in inglese
    await user.click(within(analysis).getByRole('tab', { name: 'Defense' }));
    await user.click(within(analysis).getByRole('tab', { name: 'Tips' }));
    expect(within(analysis).getByRole('heading', { name: /^Withstand / })).toBeInTheDocument();
    await waitFor(() => expect(within(analysis).getByRole('button', { name: /^See all \(\d+\)$/ })).toBeInTheDocument(), { timeout: 8000 });
  });
});
