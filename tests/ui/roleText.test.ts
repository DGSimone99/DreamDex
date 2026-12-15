import { describe, expect, it } from 'vitest';
import { chipHelps, type BreakStep, type DuelFacts, type MemberRoleRow } from '../../src/engine/breakthrough';
import { t as translate, type MessageKey } from '../../src/i18n';
import { anonSacrifice, closerWho, lostWho, roleIn, roleName, threatCost, threatCostShort } from '../../src/ui/meta/roleText';

const t = (key: MessageKey, values?: Record<string, string | number>) => translate('it', key, values);
const en = (key: MessageKey, values?: Record<string, string | number>) => translate('en', key, values);

const duel = (over: Partial<DuelFacts> = {}): DuelFacts => ({ dies: true, kills: false, hp: 0, dealt: 0, ...over });
const step = (over: Partial<BreakStep> = {}): BreakStep => ({ species: 'Tornadus-Therian', result: 'closes', hp: 0.7, cost: 0.3, entry: 'free', ...over });
const row = (over: Partial<MemberRoleRow> & { onHit?: Partial<DuelFacts>; free?: Partial<DuelFacts>; faster?: boolean; priority?: boolean } = {}): MemberRoleRow => {
  const { onHit, free, faster = false, priority = false, ...rest } = over;
  return { species: 'Garchomp', slot: 0, role: 'avoid', after: [], facts: { onHit: duel(onHit), free: duel(free), faster, priority }, ...rest };
};

describe('anonSacrifice: chiunque può essere il sacrificio', () => {
  const fell = step({ species: 'Kingambit', result: 'ko', entry: 'hit', hp: 0, cost: 1 });
  const closer = step({ species: 'Great Tusk', result: 'closes', entry: 'free', hp: 1, cost: 0 });
  const tusk = (free: Partial<DuelFacts>) => row({ species: 'Great Tusk', role: 'revenge', free });
  const king = row({ species: 'Kingambit', role: 'check' });

  it('vero se il primo cade sotto il colpo e chi viene dopo la chiude anche contro la minaccia intatta', () => {
    expect(anonSacrifice([fell, closer], [king, tusk({ dies: false, kills: true, hp: 1 })])).toBe(true);
  });
  it('vero anche col sacrificio già in campo (dal 2026-12-01 il sacrificio non entra sotto il colpo)', () => {
    expect(anonSacrifice([{ ...fell, entry: 'front' }, closer], [king, tusk({ dies: false, kills: true, hp: 1 })])).toBe(true);
  });
  it('falso se chi viene dopo da solo non la chiude: serve proprio chi cade', () => {
    expect(anonSacrifice([fell, closer], [king, tusk({ dies: true, kills: false })])).toBe(false);
    expect(anonSacrifice([fell, closer], [king, tusk({ dies: false, kills: false, hp: 1 })])).toBe(false);
  });
  it('falso se il danno di chi cade fa finire chi viene dopo con più vita: è Chip damage, col nome (2026-12-01, utente)', () => {
    // Iron Crown contro Mega Latios: da solo la batte e resta al 18%, dopo il Brave Bird di Zapdos-Galar resta al 94%
    expect(anonSacrifice([fell, { ...closer, hp: 0.94 }], [king, tusk({ dies: false, kills: true, hp: 0.18 })])).toBe(false);
    // Meno di 5 punti di differenza: poteva cadere chiunque
    expect(anonSacrifice([fell, { ...closer, hp: 0.97 }], [king, tusk({ dies: false, kills: true, hp: 0.95 })])).toBe(true);
  });
  it('chipHelps: serve (chi viene dopo da solo non ce la fa) o migliora la vittoria di almeno 5 punti', () => {
    expect(chipHelps(fell, closer, tusk({ dies: true, kills: false }))).toBe(true);
    expect(chipHelps(fell, { ...closer, hp: 0.94 }, tusk({ dies: false, kills: true, hp: 0.18 }))).toBe(true);
    expect(chipHelps(fell, { ...closer, hp: 0.97 }, tusk({ dies: false, kills: true, hp: 0.95 }))).toBe(false);
    // Chi porta il campo o non cade non è chip damage
    expect(chipHelps({ ...fell, carrier: true }, closer, tusk({ dies: true, kills: false }))).toBe(false);
    expect(chipHelps({ ...fell, result: 'stops' }, closer, tusk({ dies: true, kills: false }))).toBe(false);
    // Rigenerazione: il confronto usa la vita dopo il recupero (freeAfter), se c'è
    expect(chipHelps(fell, { ...closer, hp: 0.6 }, { ...tusk({ dies: false, kills: true, hp: 0.3 }), freeAfter: 0.63 })).toBe(false);
  });
  it('roleIn: nella giocata mostrata (anche una strada) chi è da non mandare ma il suo danno serve è Chip damage', () => {
    const zapdos = row({ species: 'Kingambit', role: 'avoid' });
    const crown = tusk({ dies: false, kills: true, hp: 0.18 });
    expect(roleIn(zapdos, [fell, { ...closer, hp: 0.94 }], [zapdos, crown])).toBe('chip');
    // Il danno non cambia niente: resta da non mandare
    expect(roleIn(zapdos, [fell, { ...closer, hp: 0.2 }], [zapdos, crown])).toBe('avoid');
    // Fuori dalla giocata, o con un altro ruolo: il suo ruolo
    expect(roleIn(zapdos, [closer], [zapdos, crown])).toBe('avoid');
    expect(roleIn(king, [closer], [king, crown])).toBe('check');
    // Un Check che nel piano cade (2026-12-02, utente): lì è Chip damage se il suo danno serve, se no da non mandare
    expect(roleIn(king, [fell, { ...closer, hp: 0.94 }], [king, crown])).toBe('chip');
    expect(roleIn(king, [fell, { ...closer, hp: 0.2 }], [king, crown])).toBe('avoid');
  });
  it('il ruolo Chip damage ha il suo nome: Logoramento in italiano', () => {
    expect(roleName('chip', t)).toBe('Logoramento');
    expect(roleName('chip', en)).toBe('Chip damage');
  });

  it('falso se il primo porta il campo, o entra a portarlo', () => {
    const ok = [king, tusk({ dies: false, kills: true, hp: 1 })];
    expect(anonSacrifice([{ ...fell, carrier: true }, closer], ok)).toBe(false);
    expect(anonSacrifice([{ ...fell, entry: 'field' }, closer], ok)).toBe(false);
  });
  it('falso con zero o un passo, col primo che non cade, o senza ruoli', () => {
    const ok = [king, tusk({ dies: false, kills: true, hp: 1 })];
    expect(anonSacrifice([], ok)).toBe(false);
    expect(anonSacrifice([closer], ok)).toBe(false);
    expect(anonSacrifice([{ ...fell, result: 'stops' }, closer], ok)).toBe(false);
    expect(anonSacrifice([fell, closer], null)).toBe(false);
  });
});

describe('threatCost e i nomi dei ruoli: le parole corte delle tessere e della testata', () => {
  it('i ruoli coi nomi nuovi', () => {
    expect(roleName('revenge', t)).toBe('Revenge');
    expect(roleName('avoid', t)).toBe('Non mandarlo');
    expect(roleName('inPlay', t)).toBe('In coppia');
  });
  it('quanti membri perdi per fermarla', () => {
    expect(threatCost({ lost: 0 }, t, 'it')).toBe('Non perdi nessuno');
    expect(threatCost({ lost: 1 }, t, 'it')).toBe('Per fermarla perdi 1 membro');
    expect(threatCost({ lost: 2 }, t, 'it')).toBe('Per fermarla perdi 2 membri');
    expect(threatCost({ lost: 1.34 }, t, 'it')).toBe('Per fermarla perdi 1,3 membri');
    expect(threatCost({ lost: 2 }, en, 'en')).toBe('To stop it you lose 2 members');
  });
  it('la versione corta per la riga del piano', () => {
    expect(threatCostShort({ lost: 0 }, t, 'it')).toBe('Non perdi nessuno');
    expect(threatCostShort({ lost: 1 }, t, 'it')).toBe('Perdi 1 membro');
    expect(threatCostShort({ lost: 1.06 }, t, 'it')).toBe('Perdi 1,1 membri');
  });
});

describe('lostWho e closerWho: chi perdi e chi la chiude, coi nomi (2026-12-03)', () => {
  const st = (species: string, result: 'ko' | 'closes' | 'stops', hp = 0, anon = false) => ({ species, result, hp, ...(anon ? { anon: true as const } : {}) });
  it('chi cade per nome; più nomi con la "e"; il membro qualsiasi', () => {
    expect(lostWho([st('Kingambit', 'ko'), st('Iron Valiant', 'closes', 0.97)], 1, false, t, 'it')).toBe('Perdi Kingambit');
    expect(lostWho([st('Toxapex', 'ko'), st('Kingambit', 'ko'), st('Iron Valiant', 'closes', 0.5)], 2, false, t, 'it')).toBe('Perdi Toxapex e Kingambit');
    expect(lostWho([st('', 'ko', 0, true), st('Iron Valiant', 'closes', 0.5)], 1, false, t, 'it')).toBe('Perdi un membro qualsiasi');
    expect(lostWho([st('Iron Valiant', 'closes', 0.5)], 0, false, t, 'it')).toBe('Non perdi nessuno');
  });
  it('chi la chiude o la ferma, con la vita', () => {
    expect(closerWho(st('Iron Valiant', 'closes', 0.97), t)).toBe('Iron Valiant la chiude e resta al 97%');
    expect(closerWho(st('Toxapex', 'stops', 0.4), t)).toBe('Toxapex la ferma e resta al 40%');
    expect(closerWho(st('Kingambit', 'ko'), t)).toBe('');
  });
});

describe('Destiny Bond nei testi (2026-12-03)', () => {
  const st = (species: string, result: 'ko' | 'closes' | 'stops', hp = 0) => ({ species, result, hp });
  const bond = { dies: true, kills: true, hp: 0, dealt: 1 };
  it('chi la porta giù cadendo: è fra chi perdi, e non "resta allo 0%"', () => {
    expect(lostWho([st('Banette-Mega', 'closes', 0)], 1, false, t, 'it')).toBe('Perdi Banette-Mega');
    expect(closerWho(st('Banette-Mega', 'closes', 0), t)).toBe('Banette-Mega la porta giù cadendo con lei');
  });
  it('chipHelps: chi viene dopo la porta giù con Destiny Bond anche da solo: chi cade prima non è chip damage', () => {
    const fell: BreakStep = { species: 'Kingambit', result: 'ko', hp: 0, cost: 1, entry: 'front' };
    const closer: BreakStep = { species: 'Banette-Mega', result: 'closes', hp: 0, cost: 1, entry: 'free' };
    expect(chipHelps(fell, closer, row({ species: 'Banette-Mega', role: 'check', onHit: bond, free: bond }))).toBe(false);
  });
});
