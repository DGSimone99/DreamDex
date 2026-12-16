import { describe, expect, it, vi } from 'vitest';
import {
  listsUpdatedAt, loadFormatMemory, loadLists, loadSavedTeams, loadTeamTombstones, mySetsUpdatedAt, onSyncedChange, saveFormatMemory, saveLists,
  saveMySets, saveTeams,
} from '../../src/storage';
import { DEFAULT_CHOICE, DEFAULT_MEMORY, remember } from '../../src/engine/formatChoice';
import { EMPTY_LISTS, effectiveLists, type UserLists } from '../../src/engine/lists';

const throwing = {
  getItem: () => { throw new Error('bloccato'); },
  setItem: () => { throw new Error('bloccato'); },
} as unknown as Storage;

// Archivio finto: ogni chiave non ancora scritta legge il valore iniziale
const memory = (initial: string | null) => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => (values.has(key) ? values.get(key)! : initial),
    setItem: (key: string, v: string) => { values.set(key, v); },
  } as unknown as Storage;
};

describe('storage', () => {
  it('storage che lancia errori: lista vuota, salvataggio fallito', () => {
    expect(loadSavedTeams(throwing)).toEqual([]);
    expect(saveTeams([{ name: 'a', text: 'x' }], throwing)).toBe(false);
  });

  it('JSON corrotto o di forma sbagliata: lista vuota', () => {
    expect(loadSavedTeams(memory('{non json'))).toEqual([]);
    expect(loadSavedTeams(memory('{"a":1}'))).toEqual([]);
  });

  it('round-trip', () => {
    const storage = memory(null);
    expect(saveTeams([{ name: 'Prova', text: 'Great Tusk' }], storage)).toBe(true);
    expect(loadSavedTeams(storage)).toMatchObject([{ name: 'Prova', text: 'Great Tusk' }]);
  });

  it('formato di un team salvato non valido: torna ai valori di default', () => {
    const saved = loadSavedTeams(memory(JSON.stringify([{ name: 'X', text: 'Great Tusk', choice: { family: 'zzz' } }])));
    expect(saved[0].choice).toEqual(DEFAULT_CHOICE);
  });

  it('memoria del formato per famiglia: round-trip, dati rotti → default', () => {
    const storage = memory(null);
    const next = remember(DEFAULT_MEMORY, { family: 'free', genLimit: 5, multipleMegas: true });
    expect(saveFormatMemory(next, storage)).toBe(true);
    expect(loadFormatMemory(storage)).toEqual(next);
    expect(loadFormatMemory(memory('{rotto'))).toEqual(DEFAULT_MEMORY);
    expect(loadFormatMemory(throwing)).toEqual(DEFAULT_MEMORY);
  });

  it('storage assente', () => {
    expect(loadSavedTeams(undefined)).toEqual([]);
  });

  it('liste: round-trip e JSON rotto', () => {
    const storage = memory(null);
    const lists: UserLists = {
      universal: { favorites: ['Garchomp'], bans: [] },
      byContext: { ou: { favorites: [], bans: ['Toxapex'] }, sv: { favorites: ['Meowscarada'], bans: [] } },
      custom: [{ id: 'c1', name: 'Pioggia', favorites: ['Pelipper'], bans: ['Ferrothorn'] }],
      active: { ou: 'c1' },
    };
    expect(saveLists(lists, storage)).toBe(true);
    expect(loadLists(storage)).toEqual(lists);
    expect(loadLists(memory('{non json'))).toEqual(EMPTY_LISTS);
    expect(loadLists(throwing)).toEqual(EMPTY_LISTS);
  });
});

describe('storage: liste salvate prima delle raccolte', () => {
  // Forma salvata fino al 2026-11-17: { universal, byFormat } (una coppia Preferiti/Bannati per formato)
  const legacy = {
    universal: { favorites: ['Garchomp', 'Leafeon'], bans: ['Smeargle'] },
    byFormat: {
      ou: { favorites: ['Great Tusk', 'Kingambit'], bans: ['Toxapex'] },
      gen9ou: { favorites: [], bans: ['Blissey'] },
      gen9ag: { favorites: ['Koraidon'], bans: ['Luvdisc'] },
    },
  };

  it("ogni lista per formato diventa la raccolta del formato, l'universale resta, niente si perde", () => {
    const lists = loadLists(memory(JSON.stringify(legacy)));
    expect(lists.universal).toEqual(legacy.universal);
    expect(lists.byContext.ou).toEqual(legacy.byFormat.ou);
    expect(lists.byContext.gen9ou).toEqual(legacy.byFormat.gen9ou);
    expect(lists.byContext.gen9ag).toEqual(legacy.byFormat.gen9ag);
    expect(lists.custom).toEqual([]);
    expect(lists.active).toEqual({});
  });

  it('la lista di Anything Goes vale ancora col gioco Scarlatto e Violetto (che impone quel formato)', () => {
    const lists = loadLists(memory(JSON.stringify(legacy)));
    expect(lists.byContext.sv).toEqual(legacy.byFormat.gen9ag);
    // Le liste che usano i suggerimenti sono le stesse di prima, nel formato e nel gioco
    expect([...effectiveLists(lists, 'sv').favorites].sort()).toEqual(['Garchomp', 'Koraidon', 'Leafeon']);
    expect([...effectiveLists(lists, 'ou').bans].sort()).toEqual(['Smeargle', 'Toxapex']);
  });

  it('salvata di nuovo, si rilegge uguale (la migrazione non si ripete)', () => {
    const storage = memory(JSON.stringify(legacy));
    const once = loadLists(storage);
    saveLists(once, storage);
    expect(loadLists(storage)).toEqual(once);
  });

  it("solo l'universale, o un formato sconosciuto: si tiene quello che vale", () => {
    expect(loadLists(memory(JSON.stringify({ universal: { favorites: ['Mew'], bans: [] } }))).universal.favorites).toEqual(['Mew']);
    const lists = loadLists(memory(JSON.stringify({ universal: {}, byFormat: { bogus: { favorites: ['Mew'], bans: [] }, ou: { favorites: ['Mew'] } } })));
    expect(lists.byContext).toEqual({ ou: { favorites: ['Mew'], bans: [] } });
  });

  it('raccolte nuove: personalizzate senza id o scelte inesistenti si scartano', () => {
    const lists = loadLists(memory(JSON.stringify({
      universal: { favorites: [], bans: [] }, byContext: {},
      custom: [{ id: 'c1', name: 'X', favorites: ['Mew'], bans: [] }, { name: 'senza id', favorites: [], bans: [] }],
      active: { ou: 'c1', gen9ou: 'c9', bogus: 'c1' },
    })));
    expect(lists.custom.map(c => c.id)).toEqual(['c1']);
    expect(lists.active).toEqual({ ou: 'c1' });
  });
});

describe('storage: dati pronti per la sincronizzazione', () => {
  const store = () => memory(null);

  it('vecchi team ricevono id e updatedAt una volta sola', () => {
    const storage = memory(JSON.stringify([{ name: 'Vecchio', text: 'Great Tusk' }]));
    const first = loadSavedTeams(storage);
    expect(first[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(first[0].updatedAt).toBeGreaterThan(0);
    expect(loadSavedTeams(storage)).toEqual(first);
  });

  it('salvare un team nuovo gli dà id e updatedAt; uno non cambiato li tiene', () => {
    const storage = store();
    saveTeams([{ name: 'A', text: 'x' }], storage);
    const [a] = loadSavedTeams(storage);
    saveTeams([a, { name: 'B', text: 'y' }], storage);
    const [a2, b] = loadSavedTeams(storage);
    expect(a2).toEqual(a);
    expect(b.id).toBeTruthy();
    expect(b.id).not.toBe(a.id);
  });

  it('un team modificato riceve un updatedAt nuovo', () => {
    const storage = store();
    saveTeams([{ name: 'A', text: 'x', id: 'id-a', updatedAt: 1 }], storage);
    saveTeams([{ name: 'A', text: 'cambiato', id: 'id-a', updatedAt: 1 }], storage);
    expect(loadSavedTeams(storage)[0].updatedAt).toBeGreaterThan(1);
  });

  it('cancellare lascia la lapide; rimetterlo (Annulla) la toglie', () => {
    const storage = store();
    saveTeams([{ name: 'A', text: 'x' }], storage);
    const [a] = loadSavedTeams(storage);
    saveTeams([], storage);
    expect(loadTeamTombstones(storage)).toEqual([{ id: a.id, deletedAt: expect.any(Number) }]);
    saveTeams([a], storage);
    expect(loadTeamTombstones(storage)).toEqual([]);
  });

  it('un team aggiunto da un\'altra scheda (non mostrato qui) non si cancella salvando', () => {
    const storage = store();
    saveTeams([{ name: 'A', text: 'x' }], storage);
    const shown = loadSavedTeams(storage);
    saveTeams([...shown, { name: 'B', text: 'y' }], storage);
    // Questa scheda mostra ancora solo A e lo cancella
    saveTeams([], storage, shown);
    expect(loadSavedTeams(storage).map(t => t.name)).toEqual(['B']);
    expect(loadTeamTombstones(storage)).toEqual([{ id: shown[0].id, deletedAt: expect.any(Number) }]);
  });

  it('un\'altra scheda cambia i team: chi li mostra viene avvisato', () => {
    const changed = vi.fn();
    const off = onSyncedChange(changed);
    window.dispatchEvent(new StorageEvent('storage', { key: 'dreamdex.savedTeams' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'dreamdex.tab' }));
    off();
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it('sostituire un team con lo stesso nome tiene il suo id', () => {
    const storage = store();
    saveTeams([{ name: 'A', text: 'x' }], storage);
    const [a] = loadSavedTeams(storage);
    saveTeams([{ name: 'A', text: 'nuovo' }], storage);
    expect(loadSavedTeams(storage)[0].id).toBe(a.id);
    expect(loadTeamTombstones(storage)).toEqual([]);
  });

  it('saveLists e saveMySets aggiornano updatedAt solo se cambia qualcosa', () => {
    const storage = store();
    expect(listsUpdatedAt(storage)).toBe(0);
    saveLists({ ...EMPTY_LISTS, universal: { favorites: ['Garchomp'], bans: [] } }, storage);
    const at = listsUpdatedAt(storage);
    expect(at).toBeGreaterThan(0);
    saveLists({ ...EMPTY_LISTS, universal: { favorites: ['Garchomp'], bans: [] } }, storage);
    expect(listsUpdatedAt(storage)).toBe(at);
    expect(mySetsUpdatedAt(storage)).toBe(0);
    saveMySets({}, storage);
    expect(mySetsUpdatedAt(storage)).toBe(0);
  });
});
