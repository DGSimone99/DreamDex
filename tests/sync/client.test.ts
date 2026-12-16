import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncDoc, SyncPull, SyncPushResult, SyncTeam } from '../../shared/sync';
import { EMPTY_LISTS } from '../../src/engine/lists';
import { SYNC_LIMITS } from '../../shared/sync';
import { listsUpdatedAt, loadLists, loadMySets, loadSavedTeams, loadTeamTombstones, onSyncedChange, saveLists, saveMySets, saveTeams } from '../../src/storage';
import { startSync, type SyncHandle } from '../../src/sync/client';

/** Server finto: le stesse regole di quello vero (vince il più recente, contatore per i "dopo N"). */
class FakeServer {
  seq = 0;
  teams = new Map<string, SyncTeam & { seq: number }>();
  docs = new Map<string, SyncDoc & { seq: number }>();
  user: string | null = 'user-1';
  down = false;
  pushes = 0;
  tooBig = new Set<string>();
  /** Team per invio, uno per invio. */
  sizes: number[] = [];
  /** Chiamata mentre l'invio è "in viaggio" (prima che il server risponda). */
  duringPush: (() => void) | null = null;

  fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new TypeError('Failed to fetch');
    const url = new URL(String(input), 'https://dreamdex.dev');
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/api/auth/get-session') return json(this.user ? { user: { id: this.user } } : null);
    if (!this.user) return json({ error: 'unauthorized' }, 401);
    if (url.pathname === '/api/sync' && (init?.method ?? 'GET') === 'GET') {
      const since = Number(url.searchParams.get('since'));
      const strip = <T extends { seq: number }>({ seq: _, ...rest }: T) => rest;
      const pull: SyncPull = {
        seq: this.seq,
        teams: [...this.teams.values()].filter(t => t.seq > since).map(strip),
        docs: [...this.docs.values()].filter(d => d.seq > since).map(strip),
      };
      return json(pull);
    }
    if (url.pathname === '/api/sync') {
      this.pushes++;
      const body = JSON.parse(String(init!.body)) as { teams: SyncTeam[]; docs: SyncDoc[] };
      this.sizes.push(body.teams.length);
      this.duringPush?.();
      const result: SyncPushResult = { seq: 0, teams: [], docs: [], rejected: [] };
      this.seq++;
      for (const team of body.teams) {
        if (this.tooBig.has(team.id)) { result.rejected.push({ id: team.id, reason: 'tooBig' }); continue; }
        const old = this.teams.get(team.id);
        if (old && old.updatedAt >= team.updatedAt) { const { seq: _, ...rest } = old; result.teams.push(rest); continue; }
        this.teams.set(team.id, { ...team, seq: this.seq });
        result.teams.push(team);
      }
      for (const doc of body.docs) {
        const old = this.docs.get(doc.kind);
        if (old && old.updatedAt >= doc.updatedAt) { const { seq: _, ...rest } = old; result.docs.push(rest); continue; }
        this.docs.set(doc.kind, { ...doc, seq: this.seq });
        result.docs.push(doc);
      }
      result.seq = this.seq;
      return json(result);
    }
    return json({}, 404);
  });

  /** Una modifica fatta da un altro dispositivo. */
  put(team: SyncTeam) {
    this.teams.set(team.id, { ...team, seq: ++this.seq });
  }
}

const team = (id: string, updatedAt: number, extra: Partial<SyncTeam> = {}): SyncTeam =>
  ({ id, name: id, text: 'Garchomp', extra: '{}', updatedAt, deletedAt: null, ...extra });

let server: FakeServer;
let handle: SyncHandle | null;

const start = (options: Partial<Parameters<typeof startSync>[0]> = {}) =>
  (handle = startSync({ fetch: server.fetch as unknown as typeof fetch, ...options }));
/** Aspetta che il sincronizzatore abbia finito il giro in corso. */
const settle = async () => { await vi.advanceTimersByTimeAsync(0); await handle!.idle(); };

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  server = new FakeServer();
  handle = null;
});
afterEach(() => {
  handle?.stop();
  vi.useRealTimers();
});

describe('sincronizzazione', () => {
  it('al primo accesso i team del browser vanno online e quelli online arrivano', async () => {
    saveTeams([{ name: 'Mio', text: 'Kingambit' }]);
    server.put(team('online', 5));
    start();
    await settle();
    expect(loadSavedTeams().map(t => t.name).sort()).toEqual(['Mio', 'online']);
    expect([...server.teams.values()].map(t => t.name).sort()).toEqual(['Mio', 'online']);
    expect(handle!.status).toBe('synced');
  });

  it('modifiche ravvicinate partono insieme dopo 1,5 s', async () => {
    start();
    await settle();
    const before = server.pushes;
    saveTeams([{ name: 'A', text: 'x' }]);
    saveTeams([{ name: 'A', text: 'x' }, { name: 'B', text: 'y' }]);
    expect(handle!.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(1400);
    expect(server.pushes).toBe(before);
    await vi.advanceTimersByTimeAsync(200);
    await settle();
    expect(server.pushes).toBe(before + 1);
    expect(server.teams.size).toBe(2);
  });

  it('server giù: la modifica resta e parte al prossimo tentativo', async () => {
    start();
    await settle();
    server.down = true;
    saveTeams([{ name: 'A', text: 'x' }]);
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(handle!.status).toBe('error');
    expect(loadSavedTeams()).toHaveLength(1);
    server.down = false;
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(server.teams.size).toBe(1);
    expect(handle!.status).toBe('synced');
  });

  it('401: niente cancellato, stato off', async () => {
    start();
    await settle();
    server.user = null;
    saveTeams([{ name: 'A', text: 'x' }]);
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(handle!.status).toBe('off');
    expect(loadSavedTeams()).toHaveLength(1);
  });

  it('team rifiutato (tooBig): resta in locale, stato error con il motivo', async () => {
    saveTeams([{ name: 'Grande', text: 'x' }]);
    server.tooBig.add(loadSavedTeams()[0].id!);
    start();
    await settle();
    expect(loadSavedTeams()).toHaveLength(1);
    expect(handle!.status).toBe('error');
    expect(handle!.rejected).toEqual([{ id: loadSavedTeams()[0].id, reason: 'tooBig' }]);
  });

  it('pagina di nuovo visibile: arrivano le modifiche degli altri dispositivi', async () => {
    start();
    await settle();
    server.put(team('dal-telefono', 10));
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(loadSavedTeams().map(t => t.name)).toEqual(['dal-telefono']);
  });

  it('cancellato su un altro dispositivo: sparisce anche qui', async () => {
    saveTeams([{ name: 'A', text: 'x' }]);
    start();
    await settle();
    const id = loadSavedTeams()[0].id!;
    server.put(team(id, Date.now() + 10, { deletedAt: Date.now() + 10 }));
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(loadSavedTeams()).toEqual([]);
  });

  it('cancellato qui: la lapide va online e poi si toglie', async () => {
    saveTeams([{ name: 'A', text: 'x' }]);
    start();
    await settle();
    saveTeams([]);
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect([...server.teams.values()][0].deletedAt).not.toBeNull();
    expect(loadTeamTombstones()).toEqual([]);
  });

  it('liste: preferito qui e ban sull\'altro dispositivo restano tutti e due', async () => {
    start();
    await settle();
    // L'altro dispositivo ha mandato un ban
    const other = { ...EMPTY_LISTS, universal: { favorites: [], bans: ['Toxapex'] } };
    server.docs.set('lists', { kind: 'lists', data: JSON.stringify(other), updatedAt: Date.now() + 5, seq: ++server.seq });
    saveLists({ ...EMPTY_LISTS, universal: { favorites: ['Garchomp'], bans: [] } });
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(loadLists().universal).toEqual({ favorites: ['Garchomp'], bans: ['Toxapex'] });
    expect(JSON.parse(server.docs.get('lists')!.data).universal).toEqual({ favorites: ['Garchomp'], bans: ['Toxapex'] });
    expect(listsUpdatedAt()).toBe(server.docs.get('lists')!.updatedAt);
  });

  it('account diverso: si chiede prima di copiare; "no" mette da parte i dati dell\'altro', async () => {
    saveTeams([{ name: 'Del primo', text: 'x' }]);
    start();
    await settle();
    handle!.stop();
    server = new FakeServer();
    server.user = 'user-2';
    server.put(team('del-secondo', 1));
    const ask = vi.fn(async () => false);
    start({ onOtherAccount: ask });
    await settle();
    expect(ask).toHaveBeenCalledOnce();
    expect(loadSavedTeams().map(t => t.name)).toEqual(['del-secondo']);
    expect(localStorage.getItem('dreamdex.sync.aside.user-1')).toContain('Del primo');
  });

  it('dati messi da parte: rientra il primo account e tornano al loro posto (quelli del secondo vanno da parte)', async () => {
    saveTeams([{ name: 'Del primo', text: 'x' }]);
    start();
    await settle();
    handle!.stop();
    const first = server;
    server = new FakeServer();
    server.user = 'user-2';
    server.put(team('del-secondo', 1));
    start({ onOtherAccount: async () => false });
    await settle();
    handle!.stop();
    server = first;
    const changed = vi.fn();
    const off = onSyncedChange(changed);
    start({ onOtherAccount: async () => false });
    await settle();
    off();
    expect(loadSavedTeams().map(t => t.name)).toEqual(['Del primo']);
    expect(localStorage.getItem('dreamdex.sync.aside.user-1')).toBeNull();
    expect(localStorage.getItem('dreamdex.sync.aside.user-2')).toContain('del-secondo');
    expect(changed).toHaveBeenCalled();
  });

  it('team arrivato da un altro dispositivo: avvisa chi mostra i dati', async () => {
    start();
    await settle();
    const changed = vi.fn();
    const off = onSyncedChange(changed);
    server.put(team('altro', 9));
    await handle!.syncNow();
    off();
    expect(changed).toHaveBeenCalled();
    expect(handle!.syncedAt).toBeGreaterThan(0);
  });

  it('account diverso e "sì": i team del browser vanno nel nuovo account', async () => {
    saveTeams([{ name: 'Del primo', text: 'x' }]);
    start();
    await settle();
    handle!.stop();
    server = new FakeServer();
    server.user = 'user-2';
    start({ onOtherAccount: async () => true });
    await settle();
    expect([...server.teams.values()].map(t => t.name)).toEqual(['Del primo']);
  });

  it('uscire dall\'account: i dati restano nel browser, la sincronizzazione si ferma', async () => {
    saveTeams([{ name: 'A', text: 'x' }]);
    start();
    await settle();
    handle!.stop();
    expect(handle!.status).toBe('off');
    const pushes = server.pushes;
    saveTeams([{ name: 'A', text: 'x' }, { name: 'B', text: 'y' }]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(server.pushes).toBe(pushes);
    expect(loadSavedTeams()).toHaveLength(2);
  });

  it('senza account: stato off, niente chiamate oltre alla sessione', async () => {
    server.user = null;
    start();
    await settle();
    expect(handle!.status).toBe('off');
    expect(server.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('sincronizzazione: casi difficili', () => {
  const garchomp = (item: string) => ({ species: 'Garchomp', item, ability: '', moves: [] }) as never;

  it('liste salvate prima degli account (senza data): vanno online e si uniscono, non si perdono', async () => {
    localStorage.setItem('dreamdex.lists', JSON.stringify({ ...EMPTY_LISTS, universal: { favorites: ['Garchomp'], bans: [] } }));
    const other = { ...EMPTY_LISTS, universal: { favorites: [], bans: ['Toxapex'] } };
    server.docs.set('lists', { kind: 'lists', data: JSON.stringify(other), updatedAt: 5, seq: ++server.seq });
    start();
    await settle();
    expect(loadLists().universal).toEqual({ favorites: ['Garchomp'], bans: ['Toxapex'] });
    expect(JSON.parse(server.docs.get('lists')!.data).universal).toEqual({ favorites: ['Garchomp'], bans: ['Toxapex'] });
  });

  it('set salvati prima degli account (senza data), account vuoto: vanno online', async () => {
    localStorage.setItem('dreamdex.mySets', JSON.stringify({ Garchomp: [{ name: 'Set 1', set: garchomp('Choice Scarf') }] }));
    start();
    await settle();
    expect(JSON.parse(server.docs.get('mySets')!.data).Garchomp[0].name).toBe('Set 1');
  });

  it('preferito tolto mentre l\'invio è in viaggio: non torna', async () => {
    start();
    await settle();
    saveLists({ ...EMPTY_LISTS, universal: { favorites: ['Garchomp'], bans: [] } });
    server.duringPush = () => { server.duringPush = null; saveLists(EMPTY_LISTS); };
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(loadLists().universal.favorites).toEqual([]);
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(JSON.parse(server.docs.get('lists')!.data).universal.favorites).toEqual([]);
  });

  it('set cambiato mentre l\'invio è in viaggio: niente doppione "(2)"', async () => {
    start();
    await settle();
    saveMySets({ Garchomp: [{ name: 'Set 1', set: garchomp('Choice Scarf') }] });
    server.duringPush = () => { server.duringPush = null; saveMySets({ Garchomp: [{ name: 'Set 1', set: garchomp('Life Orb') }] }); };
    await vi.advanceTimersByTimeAsync(1600);
    await settle();
    expect(loadMySets().Garchomp.map(s => s.name)).toEqual(['Set 1']);
    expect(loadMySets().Garchomp[0].set.item).toBe('Life Orb');
  });

  it('tanti team al primo accesso: partono a pezzi, tutti', async () => {
    saveTeams(Array.from({ length: 60 }, (_, i) => ({ name: `T${i}`, text: `x${i}` })));
    server.tooBig.add(loadSavedTeams()[0].id!);
    start();
    // Ogni pezzo parte con un timer da 0 (per i timer finti vale 1 ms)
    for (let i = 0; i < 10; i++) { await vi.advanceTimersByTimeAsync(10); await handle!.idle(); }
    expect(server.teams.size).toBe(59);
    expect(Math.max(...server.sizes)).toBeLessThanOrEqual(SYNC_LIMITS.pushTeams);
    expect(handle!.status).toBe('error');
    expect(handle!.rejected).toEqual([{ id: loadSavedTeams()[0].id, reason: 'tooBig' }]);
  });

  it('rete giù alla prima domanda: riprova da sola, senza ricaricare', async () => {
    server.down = true;
    saveTeams([{ name: 'A', text: 'x' }]);
    start();
    await settle();
    expect(handle!.status).toBe('error');
    server.down = false;
    await vi.advanceTimersByTimeAsync(30_000);
    await settle();
    expect(handle!.status).toBe('synced');
    expect(server.teams.size).toBe(1);
  });

  it('uscito mentre si chiede "altro account": nessun dato spostato', async () => {
    saveTeams([{ name: 'Del primo', text: 'x' }]);
    start();
    await settle();
    handle!.stop();
    server = new FakeServer();
    server.user = 'user-2';
    let answer: (copy: boolean) => void = () => {};
    start({ onOtherAccount: () => new Promise<boolean>(resolve => { answer = resolve; }) });
    await vi.advanceTimersByTimeAsync(0);
    handle!.stop();
    answer(false);
    await settle();
    expect(loadSavedTeams().map(t => t.name)).toEqual(['Del primo']);
    expect(localStorage.getItem('dreamdex.sync.aside.user-1')).toBeNull();
    expect(localStorage.getItem('dreamdex.sync.owner')).toBe('user-1');
  });

  it('due schede rispondono "no": la seconda non sovrascrive i dati messi da parte dalla prima', async () => {
    saveTeams([{ name: 'Del primo', text: 'x' }]);
    start();
    await settle();
    handle!.stop();
    server = new FakeServer();
    server.user = 'user-2';
    let answer: (copy: boolean) => void = () => {};
    start({ onOtherAccount: () => new Promise<boolean>(resolve => { answer = resolve; }) });
    await vi.advanceTimersByTimeAsync(0);
    // L'altra scheda ha già risposto: dati del primo da parte, ora il padrone è il secondo
    localStorage.setItem('dreamdex.sync.aside.user-1', 'messi da parte prima');
    localStorage.setItem('dreamdex.sync.owner', 'user-2');
    localStorage.removeItem('dreamdex.savedTeams');
    answer(false);
    await settle();
    expect(localStorage.getItem('dreamdex.sync.aside.user-1')).toBe('messi da parte prima');
  });
});
