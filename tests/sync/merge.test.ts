import { describe, expect, it } from 'vitest';
import type { SyncTeam } from '../../shared/sync';
import { EMPTY_LISTS, type UserLists } from '../../src/engine/lists';
import type { MySets } from '../../src/storage';
import type { TeamSet } from '../../src/engine/sets';
import { mergeLists, mergeMySets, mergeTeams } from '../../src/sync/merge';

const team = (id: string, updatedAt: number, extra: Partial<SyncTeam> = {}): SyncTeam =>
  ({ id, name: `team ${id}`, text: 'Garchomp', extra: '{}', updatedAt, deletedAt: null, ...extra });

const lists = (favorites: string[], bans: string[] = [], rest: Partial<UserLists> = {}): UserLists =>
  ({ ...EMPTY_LISTS, universal: { favorites, bans }, ...rest });

const set = (species: string, item = ''): TeamSet => ({ species, item } as unknown as TeamSet);

describe('mergeTeams', () => {
  it('stesso id: vince il più recente', () => {
    expect(mergeTeams([team('a', 2, { name: 'locale' })], [team('a', 1, { name: 'online' })])).toEqual([team('a', 2, { name: 'locale' })]);
    expect(mergeTeams([team('a', 1, { name: 'locale' })], [team('a', 2, { name: 'online' })])).toEqual([team('a', 2, { name: 'online' })]);
  });

  it('lapide più recente cancella, più vecchia no', () => {
    expect(mergeTeams([team('a', 1)], [team('a', 2, { deletedAt: 2 })])).toEqual([team('a', 2, { deletedAt: 2 })]);
    expect(mergeTeams([team('a', 3)], [team('a', 2, { deletedAt: 2 })])).toEqual([team('a', 3)]);
  });

  it('doppioni con id diversi ma stesso nome e testo: uno solo', () => {
    const merged = mergeTeams([team('locale', 5, { name: 'X' })], [team('online', 1, { name: 'X' })]);
    expect(merged.map(t => t.id)).toEqual(['online']);
  });

  it('team diversi da tutte e due le parti: tutti', () => {
    expect(mergeTeams([team('a', 1)], [team('b', 1)]).map(t => t.id).sort()).toEqual(['a', 'b']);
  });
});

describe('mergeLists', () => {
  it('preferito aggiunto sul telefono e ban aggiunto sul PC: restano tutti e due', () => {
    const base = lists(['Garchomp']);
    const phone = lists(['Garchomp', 'Kingambit']);
    const pc = lists(['Garchomp'], ['Toxapex']);
    expect(mergeLists(base, phone, pc, 'local').universal).toEqual({ favorites: ['Garchomp', 'Kingambit'], bans: ['Toxapex'] });
  });

  it('voce tolta da una parte e non toccata dall\'altra: tolta', () => {
    const base = lists(['Garchomp', 'Kingambit']);
    expect(mergeLists(base, lists(['Garchomp']), base, 'remote').universal.favorites).toEqual(['Garchomp']);
  });

  it('stessa voce cambiata in modo opposto: vince la modifica più recente', () => {
    const base = lists([]);
    const local = lists(['Garchomp']);
    const remote = lists([], ['Garchomp']);
    expect(mergeLists(base, local, remote, 'local').universal).toEqual({ favorites: ['Garchomp'], bans: [] });
    expect(mergeLists(base, local, remote, 'remote').universal).toEqual({ favorites: [], bans: ['Garchomp'] });
  });

  it('primo accesso, tutti e due pieni: unione, niente perso', () => {
    const local = lists(['Garchomp'], [], { byContext: { ou: { favorites: [], bans: ['Toxapex'] } } });
    const remote = lists(['Kingambit'], [], { custom: [{ id: 'c1', name: 'Pioggia', favorites: ['Pelipper'], bans: [] }] });
    const merged = mergeLists(null, local, remote, 'local');
    expect(merged.universal.favorites).toEqual(['Garchomp', 'Kingambit']);
    expect(merged.byContext.ou).toEqual({ favorites: [], bans: ['Toxapex'] });
    expect(merged.custom.map(c => c.id)).toEqual(['c1']);
  });

  it('raccolta personalizzata tolta da una parte: tolta, e non più scelta', () => {
    const custom = [{ id: 'c1', name: 'Pioggia', favorites: [], bans: [] }];
    const base = lists([], [], { custom, active: { ou: 'c1' } });
    const local = lists([], [], { custom: [], active: {} });
    const merged = mergeLists(base, local, base, 'local');
    expect(merged.custom).toEqual([]);
    expect(merged.active).toEqual({});
  });

  it('nome della raccolta cambiato da una parte: si tiene il nome nuovo', () => {
    const base = lists([], [], { custom: [{ id: 'c1', name: 'Pioggia', favorites: [], bans: [] }] });
    const remote = lists([], [], { custom: [{ id: 'c1', name: 'Rain', favorites: [], bans: [] }] });
    expect(mergeLists(base, base, remote, 'local').custom[0].name).toBe('Rain');
  });
});

describe('mergeMySets', () => {
  it('set: unione per specie, senza tagliare oltre 5', () => {
    const local: MySets = { Garchomp: ['a', 'b', 'c'].map(name => ({ name, set: set('Garchomp') })) };
    const remote: MySets = {
      Garchomp: ['d', 'e', 'f'].map(name => ({ name, set: set('Garchomp') })),
      Kingambit: [{ name: 'x', set: set('Kingambit') }],
    };
    const merged = mergeMySets(null, local, remote, 'local');
    expect(merged.Garchomp.map(s => s.name)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(merged.Kingambit.map(s => s.name)).toEqual(['x']);
  });

  it('stesso nome, set diversi aggiunti da tutte e due le parti: restano tutti e due, quello online come "nome (2)"', () => {
    const local: MySets = { Garchomp: [{ name: 'a', set: set('Garchomp', 'Choice Scarf') }] };
    const remote: MySets = { Garchomp: [{ name: 'a', set: set('Garchomp') }] };
    expect(mergeMySets(null, local, remote, 'remote')).toEqual({
      Garchomp: [{ name: 'a', set: set('Garchomp', 'Choice Scarf') }, { name: 'a (2)', set: set('Garchomp') }],
    });
    // Uguali: uno solo
    expect(mergeMySets(null, remote, remote, 'remote')).toEqual(remote);
  });

  it('set cambiato da una parte, tolto dall\'altra parte un altro: tutte e due le modifiche', () => {
    const base: MySets = { Garchomp: [{ name: 'a', set: set('Garchomp') }, { name: 'b', set: set('Garchomp') }] };
    const local: MySets = { Garchomp: [{ name: 'a', set: set('Garchomp', 'Choice Scarf') }, { name: 'b', set: set('Garchomp') }] };
    const remote: MySets = { Garchomp: [{ name: 'a', set: set('Garchomp') }] };
    expect(mergeMySets(base, local, remote, 'remote')).toEqual({ Garchomp: [{ name: 'a', set: set('Garchomp', 'Choice Scarf') }] });
  });
});
