import { describe, expect, it } from 'vitest';
import type { BreakRow, BreakStep, MemberRole, MemberRoleRow, ThreatRoles } from '../../src/engine/breakthrough';
import type { TeamSet } from '../../src/engine/sets';
import { t as translate, type MessageKey } from '../../src/i18n';
import { bandsOf, memberSummaries, threatBand } from '../../src/ui/meta/metaBands';
import { threatLevel } from '../../src/ui/meta/roleText';

const t = (key: MessageKey, values?: Record<string, string | number>) => translate('it', key, values);

const step = (species: string, result: BreakStep['result'], over: Partial<BreakStep> = {}): BreakStep =>
  ({ species, result, hp: result === 'ko' ? 0 : 0.6, cost: 0.4, entry: 'free', ...over });
const brow = (species: string, score: number, lost: number, steps: BreakStep[] = []): BreakRow =>
  ({ species, set: { species } as TeamSet, weight: 1, lost, score, steps, front: [], routes: [] });
const role = (species: string, slot: number, r: MemberRole): MemberRoleRow =>
  ({ species, slot, role: r, after: [], facts: { onHit: { dies: false, kills: false, hp: 1, dealt: 0 }, free: { dies: false, kills: false, hp: 1, dealt: 0 }, faster: false, priority: false } });
const team = (...names: string[]) => names.map(species => ({ species }) as TeamSet);

describe('threatBand', () => {
  it('fasce sul punteggio, senza arrotondare; Senza risposta dalla regola del malus', () => {
    expect(threatBand({ score: 90, lost: 0 })).toBe('easy');
    expect(threatBand({ score: 89.6, lost: 0.5 })).toBe('ok');
    expect(threatBand({ score: 70, lost: 1 })).toBe('ok');
    expect(threatBand({ score: 69.9, lost: 1 })).toBe('hard');
    expect(threatBand({ score: 95, lost: 2 })).toBe('none');
    expect(threatBand({ score: 10, lost: 1.99 })).toBe('hard');
  });
});

describe('bandsOf', () => {
  it('ogni fascia dalla peggiore, Senza risposta tolta dalle altre', () => {
    const rows = [brow('A', 93, 0.2), brow('B', 56, 1), brow('C', 75, 0.8), brow('D', 61, 1), brow('E', 80, 2)];
    const bands = bandsOf(rows);
    expect(bands.easy.map(r => r.species)).toEqual(['A']);
    expect(bands.ok.map(r => r.species)).toEqual(['C']);
    expect(bands.hard.map(r => r.species)).toEqual(['B', 'D']);
    expect(bands.none.map(r => r.species)).toEqual(['E']);
  });
});

describe('memberSummaries', () => {
  const rows = [
    brow('Raging Bolt', 64, 1, [step('Kingambit', 'ko'), step('Great Tusk', 'closes')]),
    brow('Toxapex', 88, 0.4, [step('Great Tusk', 'stops')]),
    brow('Gholdengo', 70, 1, [step('Great Tusk', 'ko', { anon: true }), step('Kingambit', 'ko')]),
  ];
  const roles: ThreatRoles[] = [
    { species: 'Raging Bolt', roles: [role('Great Tusk', 0, 'counter'), role('Kingambit', 1, 'chip')] },
    { species: 'Toxapex', roles: [role('Great Tusk', 0, 'wall'), role('Kingambit', 1, 'inPlay')] },
    { species: 'Gholdengo', roles: [role('Great Tusk', 0, 'avoid'), role('Kingambit', 1, 'revenge')] },
  ];

  it('ruoli per membro (In coppia, Logoramento e Da non mandare fuori) e chi la chiude nel piano migliore', () => {
    const [tusk, gambit] = memberSummaries(team('Great Tusk', 'Kingambit'), rows, roles);
    expect(tusk.roles).toEqual({ counter: ['Raging Bolt'], wall: ['Toxapex'], check: [], revenge: [] });
    expect(tusk.covered).toBe(2);
    expect(tusk.closes).toEqual(['Raging Bolt', 'Toxapex']);
    expect(gambit.roles.revenge).toEqual(['Gholdengo']);
    expect(gambit.covered).toBe(1);
    expect(gambit.closes).toEqual([]);
  });

  it('stesso Pokémon due volte: la chiusura va al primo posto; senza ruoli restano le chiusure', () => {
    const [first, second] = memberSummaries(team('Great Tusk', 'Great Tusk'), rows, null);
    expect(first.closes).toEqual(['Raging Bolt', 'Toxapex']);
    expect(second.closes).toEqual([]);
    expect(first.covered).toBe(0);
    expect(first.roles.counter).toEqual([]);
  });

  it('una Mega (o una forma da strumento) prende la sua chiusura: il motore la chiama col nome della forma', () => {
    const mega = [brow('Toxapex', 80, 0.5, [step('Charizard-Mega-X', 'closes')])];
    const [zard] = memberSummaries([{ species: 'Charizard', item: 'Charizardite X' } as TeamSet], mega, null);
    expect(zard.closes).toEqual(['Toxapex']);
  });

  it('un posto senza riga dei ruoli non rompe niente', () => {
    const out = memberSummaries(team('Great Tusk', 'Kingambit', 'Zapdos'), rows, roles);
    expect(out[2]).toMatchObject({ slot: 2, species: 'Zapdos', covered: 0, closes: [] });
  });
});

describe('threatLevel sulle fasce', () => {
  it('Facile, Difficile, Senza risposta; Gestibile senza parola', () => {
    expect(threatLevel({ score: 95, lost: 0.2 }, t, 'it')).toEqual({ text: 'Facile', tone: 'good' });
    expect(threatLevel({ score: 60, lost: 1 }, t, 'it')).toEqual({ text: 'Difficile', tone: 'warn' });
    expect(threatLevel({ score: 0, lost: 2 }, t, 'it')).toEqual({ text: 'Senza risposta', tone: 'bad' });
    expect(threatLevel({ score: 80, lost: 0.6 }, t, 'it')).toEqual({ text: '', tone: null });
  });
});
