import { describe, expect, it } from 'vitest';
import { OffenseGuide } from '../../src/ui/offense/OffenseGuide';
import { renderIt } from '../helpers/italian';

describe('guida Offesa: i due turni (2026-12-18)', () => {
  it('la guida dice giocata nei primi due turni, precisione e danno a fine turno', () => {
    const text = renderIt(<OffenseGuide formatId="ou" />).container;
    expect(text).toHaveTextContent('nei primi due turni');
    expect(text).toHaveTextContent('la precisione, il danno a fine turno');
    expect(text).not.toHaveTextContent('6 turni');
  });
});
