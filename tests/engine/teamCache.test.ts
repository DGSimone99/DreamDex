import { expect, it } from 'vitest';
import { teamBreakthrough } from '../../src/engine/breakthrough';
import { fixtureData, gholdengo, tusk } from '../fixtures/data';

/** Lo stesso team con un set appena diverso: un'altra voce in memoria. */
const other = (n: number) => [{ ...tusk, evs: { ...tusk.evs, hp: n * 4 } }];

it('in singolo si tengono i team usati da poco e si lasciano i più vecchi (ognuno tiene vivi i suoi scontri, 1-2 MB)', () => {
  const data = { ...fixtureData, formatId: 'ou' as const };
  const old = [gholdengo], live = [tusk, gholdengo];
  const first = teamBreakthrough(old, data), kept = teamBreakthrough(live, data);
  expect(teamBreakthrough(old, data)).toBe(first);
  for (let n = 0; n < 60; n++) { teamBreakthrough(other(n), data); teamBreakthrough(live, data); }
  expect(teamBreakthrough(live, data)).toBe(kept);
  const again = teamBreakthrough(old, data);
  expect(again).not.toBe(first);
  expect(JSON.parse(JSON.stringify(again))).toEqual(JSON.parse(JSON.stringify(first)));
});
