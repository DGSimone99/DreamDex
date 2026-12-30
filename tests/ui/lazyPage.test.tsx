import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { lazyPage } from '../../src/ui/lazyPage';
import { renderIt } from '../helpers/italian';

describe('pagina scaricata quando si apre', () => {
  it('prima la frase di attesa, poi la pagina', async () => {
    const Page = lazyPage<{ name: string }>(async () => ({ name }) => <h2>Ciao {name}</h2>, 'trainer.loading');
    renderIt(<Page name="Rosso" />);
    expect(document.querySelector('.tr-loading')).not.toBeNull();
    expect(await screen.findByRole('heading', { name: 'Ciao Rosso' })).toBeInTheDocument();
  });

  it('se non arriva lo dice lei, e il resto del sito resta in piedi', async () => {
    const Page = lazyPage<object>(() => Promise.reject(new Error('senza rete')), 'trainer.loading');
    renderIt(<><p>Il team</p><Page /></>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Questa pagina non si apre');
    expect(screen.getByRole('button', { name: 'Ricarica' })).toBeInTheDocument();
    expect(screen.getByText('Il team')).toBeInTheDocument();
  });
});
