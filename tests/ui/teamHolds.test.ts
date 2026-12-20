import { describe, expect, it } from 'vitest';
import type { HoldBand } from '../../src/engine/defense';
import { teamHolds } from '../../src/ui/defense/HoldBars';

const cell = (physicalBand: HoldBand, specialBand: HoldBand) => [{ physicalBand, specialBand }];

describe('teamHolds: la barra del team in Generale', () => {
  it('un tipo è retto anche se i due lati li reggono due membri diversi', () => {
    expect(teamHolds([cell('four', 'two'), cell('ohko', 'three')])[0].band).toBe('three');
  });
  it('con un lato che nessuno regge il tipo è scoperto', () => {
    expect(teamHolds([cell('four', 'two'), cell('four', 'ohko')])[0].band).toBe('two');
  });
  it('senza membri non c\'è niente', () => {
    expect(teamHolds([])).toEqual([]);
  });
});
