import { describe, expect, it } from 'vitest';
import type { PairLog, SidePlan } from '../../src/engine/clashTypes';
import { clash, clashPlans, playClash } from '../../src/engine/pairClash';
import { emptySet, type TeamSet } from '../../src/engine/sets';

type Evs = TeamSet['evs'];
const mk = (species: string, ability: string, moves: string[], item = '', nature = 'Adamant', evs: Evs = { atk: 252, spe: 252, hp: 4 }): TeamSet =>
  ({ ...emptySet(species), item, ability, moves, nature, evs });
const P = (more: Partial<SidePlan> = {}): SidePlan => ({ target: 'first', allyHit: 'avoid', ...more });

describe('chi entra dalla panchina, per la scheda (2026-12-14)', () => {
  const foe = mk('Ting-Lu', 'Vessel of Ruin', ['Stone Edge', 'Throat Chop'], 'Leftovers', 'Adamant', { hp: 252, spd: 252, spe: 4 });
  const foeMate = mk('Amoonguss', 'Regenerator', ['Pollen Puff', 'Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
  const hitter = mk('Iron Hands', 'Quark Drive', ['Close Combat'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
  const filler = mk('Indeedee-F', 'Psychic Surge', ['Psychic', 'Dazzling Gleam', 'Teleport'], '', 'Sassy', { hp: 252, def: 252, spe: 4 });
  const sub = mk('Sinistcha', 'Heatproof', ['Matcha Gotcha', 'Rage Powder'], 'Sitrus Berry', 'Bold', { hp: 252, def: 252, spe: 4 });

  it('un cambio del piano: il posto dice chi è entrato, quando, e che chi c’era è uscito', () => {
    const r = playClash({ mine: [hitter, filler], foes: [foe, foeMate], helps: true, bench: [sub] }, P({ swap: { slot: 1, to: 0, turn: 1 } }), P());
    expect(r.enter?.[0]).toBeNull();
    expect(r.enter?.[1]).toMatchObject({ set: sub, turn: 1, ko: false, out: 1 });
  });

  it('senza nessuno che entra non c’è niente da dire', () => {
    const r = playClash({ mine: [hitter, filler], foes: [foe, foeMate], helps: true, bench: [sub] }, P(), P());
    if (r.enter) expect(r.enter.every(e => e === null || e.ko)).toBe(true);
    const alone = playClash({ mine: [hitter, filler], foes: [foe, foeMate], helps: true }, P(), P());
    expect(alone.enter).toBeUndefined();
  });

  it('chi cade viene sostituito a fine turno: entra il turno dopo', () => {
    // Pikachu cade subito sotto i colpi di tutti e due: entra Sinistcha al suo posto
    const frail = mk('Pikachu', 'Static', ['Thunderbolt'], '', 'Timid', { spa: 252, spe: 252, hp: 4 });
    const r = playClash({ mine: [frail, hitter], foes: [foe, foeMate], helps: true, bench: [sub] }, P(), P());
    const e = r.enter?.[0];
    expect(e).toBeTruthy();
    expect(e).toMatchObject({ set: sub, ko: true });
    expect(e!.turn).toBe(e!.out + 1);
  });
});

describe('il diario a quattro del doppio (2026-12-14)', () => {
  const foe = mk('Ting-Lu', 'Vessel of Ruin', ['Stone Edge', 'Throat Chop'], 'Leftovers', 'Adamant', { hp: 252, spd: 252, spe: 4 });
  const foeMate = mk('Amoonguss', 'Regenerator', ['Pollen Puff', 'Spore'], 'Rocky Helmet', 'Calm', { hp: 252, def: 252, spe: 4 });
  const hitter = mk('Iron Hands', 'Quark Drive', ['Close Combat', 'Fake Out'], 'Assault Vest', 'Adamant', { hp: 252, atk: 252, spe: 4 });
  const frail = mk('Pikachu', 'Static', ['Thunderbolt'], '', 'Timid', { spa: 252, spe: 252, hp: 4 });
  const sub = mk('Sinistcha', 'Heatproof', ['Matcha Gotcha', 'Rage Powder'], 'Sitrus Berry', 'Bold', { hp: 252, def: 252, spe: 4 });
  const setup = { mine: [frail, hitter] as [TeamSet, TeamSet], foes: [foe, foeMate] as [TeamSet, TeamSet], helps: true, bench: [sub] };

  it('scriverlo non cambia lo scontro', () => {
    const log: PairLog = { events: [], start: [] };
    const plain = playClash(setup, P(), P()), logged = playClash(setup, P(), P(), { pairLog: log });
    expect(logged).toEqual(plain);
    expect(log.start).toEqual(['Pikachu', 'Iron Hands', 'Ting-Lu', 'Amoonguss']);
  });

  it('turni, azioni con la vita prima e dopo, e chi entra dalla panchina', () => {
    const log: PairLog = { events: [], start: [] };
    playClash(setup, P(), P(), { pairLog: log });
    const ev = log.events;
    expect(ev[0]).toMatchObject({ kind: 'turn', n: 1 });
    expect((ev[0] as { speeds?: number[] }).speeds?.every(v => v > 0)).toBe(true);
    const acts = ev.filter(e => e.kind === 'act');
    expect(acts.length).toBeGreaterThan(2);
    for (const a of acts) { expect(a.before).toHaveLength(4); expect(a.after).toHaveLength(4); if (!a.move) expect(a.fail).toBe(true); }
    // Pikachu non ha colpi utili contro Ting-Lu (Terra): a vuoto
    expect(acts.find(a => a.at === 0)).toMatchObject({ move: '', fail: true });
    // Close Combat di Iron Hands sulla minaccia: le toglie vita
    const cc = acts.find(a => a.at === 1 && a.move === 'Close Combat')!;
    expect(cc.to).toBe(2);
    expect(cc.after[2]).toBeLessThan(cc.before[2]);
    const entry = ev.find(e => e.kind === 'enter');
    expect(entry).toMatchObject({ at: 0, species: 'Sinistcha', why: 'ko' });
  });

  it('il Meta sceglie i piani e il diario li rigioca uguali', () => {
    const r = clash(setup);
    const plans = clashPlans(r)!;
    expect(plans).toBeTruthy();
    expect(playClash(setup, plans[0], plans[1])).toEqual(r);
  });
});
