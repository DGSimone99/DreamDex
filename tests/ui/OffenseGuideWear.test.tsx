import { describe, expect, it } from 'vitest';
import { OffenseGuide } from '../../src/ui/offense/OffenseGuide';
import { renderIt } from '../helpers/italian';

describe('guida Offesa: i tre turni', () => {
  it('la guida dice i tre turni, gli strumenti Scelta e il campo', () => {
    const text = renderIt(<OffenseGuide formatId="ou" />).container;
    expect(text).toHaveTextContent('in tre turni');
    expect(text).toHaveTextContent('Ogni mossa occupa un turno');
    expect(text).toHaveTextContent('le altre saltano il primo turno');
    expect(text).toHaveTextContent('un compagno dura 1 turno');
  });
  it('la mossa Z vale sui 3 tipi più utili: solo dove le mosse Z esistono', () => {
    expect(renderIt(<OffenseGuide formatId="ou" />).container).toHaveTextContent('conta solo sui 3 tipi');
    expect(renderIt(<OffenseGuide formatId="gen9ou" />).container).not.toHaveTextContent('conta solo sui 3 tipi');
  });
});
