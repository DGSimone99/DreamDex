import type { SyncTeam } from '../../shared/sync';
import { EMPTY_LISTS, type UserLists } from '../engine/lists';
import type { MySet, MySets } from '../storage';

/** Quale parte ha la modifica più recente (vince solo dove la stessa voce è cambiata in modo opposto). */
export type Newer = 'local' | 'remote';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Team del browser e dell'account insieme: per id vince l'updatedAt più recente (a parità, quello online). Un team
 * solo del browser identico (nome e testo) a uno dell'account non si aggiunge: niente doppioni al primo accesso.
 */
export function mergeTeams(local: SyncTeam[], remote: SyncTeam[]): SyncTeam[] {
  const byId = new Map(remote.map(t => [t.id, t]));
  const onlineLive = new Set(remote.filter(t => t.deletedAt === null).map(t => JSON.stringify([t.name, t.text])));
  for (const team of local) {
    const other = byId.get(team.id);
    if (other) {
      if (team.updatedAt > other.updatedAt) byId.set(team.id, team);
    } else if (!(team.deletedAt === null && onlineLive.has(JSON.stringify([team.name, team.text])))) {
      byId.set(team.id, team);
    }
  }
  return [...byId.values()];
}

/** Un valore a tre vie: se una parte non l'ha toccato vince l'altra; se tutte e due l'hanno cambiato, la più recente. */
function pick<T>(base: T | undefined, local: T, remote: T, newer: Newer): T {
  if (same(local, remote) || same(remote, base)) return local;
  if (same(local, base)) return remote;
  return newer === 'local' ? local : remote;
}

/**
 * Elenco a tre vie: una voce c'è se c'è da tutte e due le parti, o se l'ha aggiunta una parte (non era nella base).
 * Tolta da una parte (era nella base): tolta. Ordine: prima quelle del browser, poi le nuove dell'account.
 */
function mergeNames(base: readonly string[], local: readonly string[], remote: readonly string[]): string[] {
  const inBase = new Set(base), inLocal = new Set(local), inRemote = new Set(remote);
  const keep = (name: string) => (inLocal.has(name) && inRemote.has(name)) || !inBase.has(name);
  return [...new Set([...local, ...remote])].filter(keep);
}

type Pair = UserLists['universal'];

/** Preferiti e ban a tre vie; una voce finita in tutti e due gli elenchi resta dove l'ha messa la parte più recente. */
function mergePair(base: Pair | undefined, local: Pair | undefined, remote: Pair | undefined, newer: Newer): Pair {
  const b = base ?? { favorites: [], bans: [] };
  const l = local ?? { favorites: [], bans: [] };
  const r = remote ?? { favorites: [], bans: [] };
  const favorites = mergeNames(b.favorites, l.favorites, r.favorites);
  const bans = mergeNames(b.bans, l.bans, r.bans);
  const winner = newer === 'local' ? l : r;
  const both = favorites.filter(name => bans.includes(name));
  return {
    favorites: favorites.filter(name => !both.includes(name) || !winner.bans.includes(name)),
    bans: bans.filter(name => !both.includes(name) || winner.bans.includes(name)),
  };
}

/** Chiavi di due oggetti, a tre vie come le voci: una chiave tolta da una parte (e nella base) sparisce. */
function mergeKeys(base: object, local: object, remote: object): string[] {
  return mergeNames(Object.keys(base), Object.keys(local), Object.keys(remote));
}

/**
 * Liste del browser e dell'account, voce per voce rispetto all'ultima versione sincronizzata (`base`). Al primo
 * accesso (`base` null) è l'unione: niente si perde.
 */
export function mergeLists(base: UserLists | null, local: UserLists, remote: UserLists, newer: Newer): UserLists {
  const b = base ?? EMPTY_LISTS;
  const byContext: UserLists['byContext'] = {};
  for (const key of mergeKeys(b.byContext, local.byContext, remote.byContext)) {
    const k = key as keyof UserLists['byContext'];
    byContext[k] = mergePair(b.byContext[k], local.byContext[k], remote.byContext[k], newer);
  }
  const find = (lists: UserLists, id: string) => lists.custom.find(c => c.id === id);
  const custom = mergeNames(b.custom.map(c => c.id), local.custom.map(c => c.id), remote.custom.map(c => c.id)).map(id => {
    const [bc, lc, rc] = [find(b, id), find(local, id), find(remote, id)];
    const name = lc && rc ? pick(bc?.name, lc.name, rc.name, newer) : (lc ?? rc)!.name;
    return { id, name, ...mergePair(bc, lc, rc, newer) };
  });
  const ids = new Set(custom.map(c => c.id));
  const active: UserLists['active'] = {};
  for (const key of mergeKeys(b.active, local.active, remote.active)) {
    const k = key as keyof UserLists['active'];
    const value = local.active[k] !== undefined && remote.active[k] !== undefined
      ? pick(b.active[k], local.active[k], remote.active[k], newer)
      : (local.active[k] ?? remote.active[k]);
    if (value && ids.has(value)) active[k] = value;
  }
  return { universal: mergePair(b.universal, local.universal, remote.universal, newer), byContext, custom, active };
}

/**
 * Set salvati a tre vie per specie e per nome del set. Due set diversi con lo stesso nome aggiunti da tutte e due le
 * parti restano tutti e due: quello dell'account prende il nome "nome (2)". Niente si taglia: oltre MY_SETS_MAX la
 * specie resta piena finché non se ne elimina qualcuno (lo dice il menu dei set).
 */
export function mergeMySets(base: MySets | null, local: MySets, remote: MySets, newer: Newer): MySets {
  const b = base ?? {};
  const out: MySets = {};
  for (const species of mergeKeys(b, local, remote)) {
    const [bs, ls, rs] = [b[species] ?? [], local[species] ?? [], remote[species] ?? []];
    const find = (list: MySet[], name: string) => list.find(s => s.name === name);
    const merged: MySet[] = [];
    const twins: MySet[] = [];
    for (const name of mergeNames(bs.map(s => s.name), ls.map(s => s.name), rs.map(s => s.name))) {
      const [bset, lset, rset] = [find(bs, name), find(ls, name), find(rs, name)];
      if (lset && rset && !bset && !same(lset.set, rset.set)) {
        merged.push(lset);
        twins.push(rset);
      } else merged.push(lset && rset ? pick(bset, lset, rset, newer) : (lset ?? rset)!);
    }
    for (const twin of twins) {
      let n = 2;
      while (merged.some(s => s.name === `${twin.name} (${n})`)) n++;
      merged.push({ ...twin, name: `${twin.name} (${n})` });
    }
    if (merged.length) out[species] = merged;
  }
  return out;
}
