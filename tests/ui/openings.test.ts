import { describe, expect, it } from 'vitest';
import type { BreakStep, DuelFacts, DuelLog, MemberRoleRow, RouteOption } from '../../src/engine/breakthrough';
import { t as translate, type Lang, type MessageKey } from '../../src/i18n';
import { shownOptions, useLine } from '../../src/ui/meta/openings';

const tt = (lang: Lang) => (key: MessageKey, values?: Record<string, string | number>) => translate(lang, key, values);
const t = tt('it');
const step = (over: Partial<BreakStep>): BreakStep => ({ species: 'Iron Crown', result: 'closes', hp: 1, cost: 0, entry: 'free', ...over });
const duel = (over: Partial<DuelFacts> = {}): DuelFacts => ({ dies: true, kills: false, hp: 0, dealt: 0, ...over });
const row = (species: string, role: MemberRoleRow['role'], free: Partial<DuelFacts> = {}, onHit: Partial<DuelFacts> = {}): MemberRoleRow =>
  ({ species, slot: 0, role, after: [], facts: { onHit: duel(onHit), free: duel(free), faster: false, priority: false } });

// Il caso dell'utente: Iron Crown contro Mega Latios
const crownFree = row('Iron Crown', 'check', { dies: false, kills: true, hp: 0.18 });
const roles = [crownFree, row('Zapdos-Galar', 'avoid', { dealt: 0.69 }), row('Alomomola', 'avoid'), row('Garchomp', 'avoid')];
const crownAfterChip = step({ hp: 0.94, cost: 0.06 });
const crownFresh = step({ hp: 0.18, cost: 0.82 });
const pivot: RouteOption = { kind: 'pivot', lost: 1.13, steps: [step({ species: 'Alomomola', result: 'pivot', hp: 0.69, cost: 0.31, entry: 'front', carrier: true }), crownFresh] };
const chip: RouteOption = { kind: 'sacrifice', lost: 1.06, steps: [step({ species: 'Zapdos-Galar', result: 'ko', hp: 0, cost: 1, entry: 'front' }), crownAfterChip] };
const any: RouteOption = { kind: 'any', lost: 1.82, steps: [step({ species: '', anon: true, result: 'ko', hp: 0, cost: 1, entry: 'front' }), crownFresh] };
const logs = new Map<BreakStep, DuelLog>([
  [chip.steps[0], { events: [{ kind: 'move', side: 'me', move: 'Brave Bird', damage: 0.69, meHp: 0.87, foeHp: 0.31 }], conditions: [], meSpeed: 492, foeSpeed: 350, regen: 0 }],
  [pivot.steps[0], { events: [{ kind: 'field', side: 'me', move: 'Flip Turn' }], conditions: [], meSpeed: 149, foeSpeed: 350, regen: 0.33 }],
  [crownAfterChip, { events: [{ kind: 'move', side: 'me', move: 'Tachyon Cutter', damage: 0.46, meHp: 0.94, foeHp: 0 }], conditions: [], meSpeed: 486, foeSpeed: 350, regen: 0 }],
  [crownFresh, { events: [{ kind: 'move', side: 'foe', move: 'Mystical Fire', damage: 0.38, meHp: 0.56, foeHp: 1 }], conditions: [], meSpeed: 486, foeSpeed: 350, regen: 0 }],
]);
const logOf = (s: BreakStep) => logs.get(s) ?? null;

describe('shownOptions: le carte "chi c\'è prima"', () => {
  it('pivot, chip damage e un membro qualsiasi, dalla più economica; consigliata la più economica vera', () => {
    const shown = shownOptions([chip, pivot, any], roles, logOf);
    expect(shown.map(o => o.kind)).toEqual(['chip', 'pivot', 'any']);
    expect(shown[0].best).toBe(true);
    expect(shown.filter(o => o.best)).toHaveLength(1);
    expect(shown[0]).toMatchObject({ by: 'Zapdos-Galar', closer: 'Iron Crown', kos: 1, hp: 0.94, move: 'Brave Bird', dealt: 0.69 });
    expect(shown[1]).toMatchObject({ by: 'Alomomola', kos: 0, hp: 0.18, move: 'Flip Turn' });
    expect(shown[2]).toMatchObject({ by: null, kos: 1, hp: 0.18 });
  });

  it('un sacrificio che non aiuta (meno di 5 punti) è un membro qualsiasi: niente doppioni', () => {
    const useless: RouteOption = { kind: 'sacrifice', lost: 1.8, steps: [step({ species: 'Garchomp', result: 'ko', hp: 0, cost: 1, entry: 'front' }), step({ hp: 0.2, cost: 0.8 })] };
    expect(shownOptions([useless, any], roles, logOf).map(o => o.kind)).toEqual(['any']);
    // Senza l'alternativa qualsiasi, resta come sacrificio senza nome
    expect(shownOptions([useless], roles, logOf).map(o => [o.kind, o.by])).toEqual([['any', null]]);
  });
});

describe('useLine: la frase d\'uso sulla tessera', () => {
  it('nella giocata mostrata: chip damage, pivot, Check che diventa Revenge', () => {
    expect(useLine(roles[1], chip.steps, roles, logOf, t)).toEqual({ role: 'chip', text: 'Le toglie il 69%' });
    expect(useLine(roles[2], pivot.steps, roles, logOf, t)).toEqual({ role: 'pivot', text: 'Incassa e fa entrare chi la batte' });
    expect(useLine(crownFree, chip.steps, roles, logOf, t)).toEqual({ role: 'checkRevenge', text: 'Dopo il chip la finisce' });
  });
  it('fuori dalla giocata: la frase del suo ruolo', () => {
    expect(useLine(crownFree, pivot.steps, roles, logOf, t)).toEqual({ role: 'check', text: 'Vince da solo' });
    expect(useLine(roles[3], chip.steps, roles, logOf, t)).toEqual({ role: 'avoid', text: 'Cade senza ferirla' });
    expect(useLine(row('Corviknight', 'counter', {}, { dies: false, kills: true, hp: 0.7 }), chip.steps, roles, logOf, t).text).toBe('La regge e la manda KO');
  });
});
