import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MetaGuide } from '../../src/ui/meta/MetaGuide';
import { RatingHelp } from '../../src/ui/RatingHelp';
import { renderIt } from '../helpers/italian';

/** I testi del doppio col Meta a sé (2026-12-05). */
describe('doppio: testi col Meta a sé', () => {
  it('Come funziona il voto in doppio: quattro aree, e Offesa, Difesa e Velocità contano uguale', () => {
    renderIt(<RatingHelp teamType="doubles" typeRule="oneType" metaApart />);
    fireEvent.click(screen.getByRole('button', { name: 'Come funziona il voto' }));
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('(Offesa, Difesa, Velocità e Meta)');
    expect(panel).toHaveTextContent('In doppio c\'è un solo tipo di team: Offesa, Difesa e Velocità contano uguale per tutti.');
    expect(panel).not.toHaveTextContent('Ruoli');
  });
});

describe('doppio: la guida del Meta (2026-12-17, stesso schema del singolo)', () => {
  it('in doppio una frase sul due contro due, poi i quattro esiti delle carte con la loro regola', () => {
    const { unmount } = renderIt(<MetaGuide doubles />);
    expect(document.body).toHaveTextContent('La minaccia gioca in coppia col compagno con cui si vede più spesso, contro due tuoi Pokémon più una riserva.');
    expect(document.body).toHaveTextContent('Il risultato');
    for (const label of ['2 coppie per fermarla', '1 coppia per fermarla', 'La ferma a malapena', 'Nessuna coppia la ferma']) expect(document.body).toHaveTextContent(label);
    expect(document.body).not.toHaveTextContent('I ruoli');
    expect(document.body).not.toHaveTextContent('Fake Out');
    unmount();
    renderIt(<MetaGuide />);
    expect(document.body).toHaveTextContent('entra sempre con un cambio');
    expect(document.body).toHaveTextContent('I ruoli');
  });
});
