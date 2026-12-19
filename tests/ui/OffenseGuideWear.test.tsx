import { describe, expect, it } from 'vitest';
import { OffenseGuide } from '../../src/ui/offense/OffenseGuide';
import { renderIt } from '../helpers/italian';

describe('guida Offesa: i tre turni', () => {
  it('la guida dice i primi tre turni, quanto vale un colpo, precisione e danno a fine turno', () => {
    const text = renderIt(<OffenseGuide formatId="ou" />).container;
    expect(text).toHaveTextContent('nei primi tre turni');
    expect(text).toHaveTextContent('un KO in un colpo 100');
    expect(text).toHaveTextContent('la precisione, il danno a fine turno');
    expect(text).not.toHaveTextContent('6 turni');
  });
  it('la mossa Z vale sui 3 tipi più utili: solo dove le mosse Z esistono', () => {
    expect(renderIt(<OffenseGuide formatId="ou" />).container).toHaveTextContent('vale solo sui 3 tipi');
    expect(renderIt(<OffenseGuide formatId="gen9ou" />).container).not.toHaveTextContent('vale solo sui 3 tipi');
  });
});
