import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MetaGuide } from '../../src/ui/meta/MetaGuide';
import { RatingHelp } from '../../src/ui/RatingHelp';
import { renderIt } from '../helpers/italian';

/** I testi del doppio col Meta a sé (2026-12-05). */
describe('doppio: testi col Meta a sé', () => {
  it('la guida del Meta in doppio dice che le mosse a più bersagli fanno meno danno; in singolo no', () => {
    const { unmount } = renderIt(<MetaGuide doubles />);
    expect(document.body).toHaveTextContent('In doppio una mossa che colpisce più bersagli fa meno danno su ciascuno.');
    unmount();
    renderIt(<MetaGuide />);
    expect(document.body).not.toHaveTextContent('In doppio');
  });

  it('Come funziona il voto in doppio: quattro aree, e Offesa, Difesa e Velocità contano uguale', () => {
    renderIt(<RatingHelp teamType="doubles" typeRule="oneType" metaApart />);
    fireEvent.click(screen.getByRole('button', { name: 'Come funziona il voto' }));
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveTextContent('(Offesa, Difesa, Velocità e Meta)');
    expect(panel).toHaveTextContent('In doppio c\'è un solo tipo di team: Offesa, Difesa e Velocità contano uguale e i ruoli che servono sono gli stessi per tutti.');
  });
});

describe('doppio: la guida del Meta a coppie (2026-12-06)', () => {
  it('in doppio spiega il due contro due e non i ruoli né l\'ingresso; in singolo resta com\'era', () => {
    const { unmount } = renderIt(<MetaGuide doubles />);
    expect(document.body).toHaveTextContent('In doppio la prova è due contro due');
    expect(document.body).not.toHaveTextContent('entra sempre con un cambio');
    expect(document.body).not.toHaveTextContent('I ruoli');
    unmount();
    renderIt(<MetaGuide />);
    expect(document.body).toHaveTextContent('entra sempre con un cambio');
    expect(document.body).toHaveTextContent('I ruoli');
  });
});
