import { describe, expect, it } from 'vitest';
import { parseLeads } from '../../src/engine/leads';

const SAMPLE = [
  ' Total leads: 833474',
  ' + ---- + ------------------ + --------- + ------ + ------- +',
  ' | Rank | Pokemon            | Usage %   | Raw    | %       |',
  ' + ---- + ------------------ + --------- + ------ + ------- +',
  ' | 1    | Landorus-Therian   |  6.13351% | 35603  |  4.272% |',
  ' | 11   | Urshifu-Rapid-Strike |  2.31828% | 12893  |  1.547% |',
  ' + ---- + ------------------ + --------- + ------ + ------- +',
].join('\n');

describe('statistiche dei lead', () => {
  it('legge la colonna "Usage %" come quota (0..1) e salta testata e bordi', () => {
    const leads = parseLeads(SAMPLE);
    expect(Object.keys(leads)).toEqual(['Landorus-Therian', 'Urshifu-Rapid-Strike']);
    expect(leads['Landorus-Therian']).toBeCloseTo(0.0613351, 7);
    expect(leads['Urshifu-Rapid-Strike']).toBeCloseTo(0.0231828, 7);
  });

  it('un testo senza tabella dà un elenco vuoto', () => {
    expect(parseLeads('<html>404</html>')).toEqual({});
  });
});
