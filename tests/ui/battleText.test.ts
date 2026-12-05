import { describe, expect, it } from 'vitest';
import type { BreakStep, DuelEvent, DuelLog } from '../../src/engine/breakthrough';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { t as translate, type Lang, type MessageKey } from '../../src/i18n';
import { gameName } from '../../src/i18n/game';
import { entryText, shotsOf } from '../../src/ui/meta/battleText';

const tt = (lang: Lang) => (key: MessageKey, values?: Record<string, string | number>) => translate(lang, key, values);
const step = (over: Partial<BreakStep> = {}): BreakStep => ({ species: 'Great Tusk', result: 'ko', hp: 0, cost: 1, entry: 'hit', ...over });
const log = (events: DuelEvent[], over: Partial<DuelLog> = {}): DuelLog => ({ events, conditions: [], meSpeed: 300, foeSpeed: 328, regen: 0, ...over });
const set = (species: string, ability = '', moves: string[] = []): TeamSet => ({ ...emptySet(species), ability, moves });
const ZARD = set('Charizard-Mega-Y', 'Drought', ['Solar Beam', 'Weather Ball', 'Scorching Sands', 'Roost']);
const names = (me: string[], anon: boolean[] = me.map(() => false), sets: (TeamSet | undefined)[] = me.map(n => set(n))) =>
  ({ me, foe: 'Charizard-Mega-Y', anon, sets, foeSet: ZARD });
const enter = (meHp = 1, foeHp = 1): DuelEvent => ({ kind: 'enter', rocks: 0, meHp, foeHp });
const it_ = (lang: Lang = 'it') => ({ t: tt(lang), lang });
const mv = (name: string, lang: Lang = 'it') => gameName('move', name, lang);

describe('shotsOf: le frasi della cronaca', () => {
  it('un attacco', () => {
    const shots = shotsOf([step({ result: 'stops', hp: 0.34 })], [log([enter(), { kind: 'move', side: 'foe', move: 'Solar Beam', damage: 0.66, meHp: 0.34, foeHp: 1 }])], names(['Great Tusk']), it_().t, 'it');
    expect(shots).toHaveLength(1);
    expect(shots[0].line).toBe(`Charizard-Mega-Y usa ${mv('Solar Beam')}: Great Tusk −66%`);
    expect(shots[0].hit).toEqual({ side: 'me', text: '−66%' });
    expect(shots[0]).toMatchObject({ meHp: 0.34, foeHp: 1, step: 0 });
    // La riga a pezzi: chi, la mossa (pillola), su chi
    expect(shots[0]).toMatchObject({ actor: 'foe', who: 'Charizard-Mega-Y', move: 'Solar Beam', chip: null, rest: 'su Great Tusk', why: [] });
  });

  it('KO', () => {
    const shots = shotsOf([step()], [log([enter(0.34), { kind: 'move', side: 'foe', move: 'Solar Beam', damage: 0.66, meHp: 0, foeHp: 1 }])], names(['Great Tusk']), it_().t, 'it');
    expect(shots[0].line).toBe(`Charizard-Mega-Y usa ${mv('Solar Beam')}: Great Tusk va KO`);
    expect(shots[0].hit).toEqual({ side: 'me', text: 'KO', dmg: '−66%' });
  });

  it('turno con velocità e con priorità', () => {
    const fast = shotsOf([step({ species: 'Iron Valiant', entry: 'free', result: 'ko' })],
      [log([enter(), { kind: 'turn', n: 1, first: 'me', why: 'speed' }, { kind: 'move', side: 'me', move: 'Moonblast', damage: 0.52, meHp: 1, foeHp: 0.48 }], { meSpeed: 364, foeSpeed: 328 })],
      names(['Iron Valiant']), it_().t, 'it');
    expect(fast[0].turn).toMatchObject({ n: 1, text: 'Iron Valiant muove prima · più veloce, 364 contro 328' });
    const prio = shotsOf([step({ species: 'Kingambit', entry: 'free', result: 'closes', hp: 1 })],
      [log([enter(1, 0.48), { kind: 'turn', n: 1, first: 'me', why: 'priority' }, { kind: 'move', side: 'me', move: 'Sucker Punch', damage: 0.5, meHp: 1, foeHp: 0 }])],
      names(['Kingambit']), it_().t, 'it');
    // Niente riga delle tue rocce sulla minaccia (dal 2026-12-01 è già dentro): il turno è la prima riga
    expect(prio[0].turn).toMatchObject({ n: 1, text: 'Kingambit muove prima · con la priorità' });
    expect(prio[0].hit).toEqual({ side: 'foe', text: 'KO', dmg: '−50%' });
  });

  it('lo stato si scrive come successo, senza probabilità', () => {
    const shots = shotsOf([step({ result: 'stops', hp: 0.5 })], [log([enter(), { kind: 'status', side: 'foe', move: 'Will-O-Wisp', status: 'brn' }])], names(['Great Tusk']), it_().t, 'it');
    expect(shots[0].line).toBe(`Charizard-Mega-Y usa ${mv('Will-O-Wisp')}: Great Tusk è scottato`);
    expect(shots[0].line).not.toMatch(/%/);
  });

  it('parentesi: il meteo', () => {
    const run = (move: string, conditions: DuelLog['conditions']) => shotsOf([step({ result: 'stops', hp: 0.5 })],
      [log([enter(), { kind: 'move', side: 'foe', move, damage: 0.5, meHp: 0.5, foeHp: 1 }], { conditions })], names(['Great Tusk']), it_().t, 'it')[0].line;
    expect(run('Weather Ball', ['sun'])).toMatch(/\(Fuoco col sole\)$/);
    expect(run('Flamethrower', ['sun'])).toMatch(/\(potenziata dal sole\)$/);
    expect(run('Surf', ['sun'])).toMatch(/\(indebolita dal sole\)$/);
    expect(run('Surf', ['rain'])).toMatch(/\(potenziata dalla pioggia\)$/);
    expect(run('Flamethrower', ['rain'])).toMatch(/\(indebolita dalla pioggia\)$/);
    expect(run('Thunderbolt', ['electricterrain'])).toMatch(/\(potenziata dal Campo Elettrico\)$/);
    expect(run('Draco Meteor', ['mistyterrain'])).toMatch(/\(indebolita dal Campo Nebbioso\)$/);
    expect(run('Earthquake', ['sun'])).not.toMatch(/\(/);
    // Il perché sta anche a parte, per la riga piccola sotto
    const ball = shotsOf([step({ result: 'stops', hp: 0.5 })], [log([enter(), { kind: 'move', side: 'foe', move: 'Weather Ball', damage: 0.5, meHp: 0.5, foeHp: 1 }], { conditions: ['sun'] })], names(['Great Tusk']), it_().t, 'it')[0];
    expect(ball.why).toEqual(['Fuoco col sole']);
  });

  it('parentesi: Generale Supremo, entrata, schermo', () => {
    const king = set('Kingambit', 'Supreme Overlord', ['Kowtow Cleave']);
    const overlord = shotsOf([step({ species: 'Kingambit', entry: 'free', result: 'closes', hp: 1 })],
      [log([enter(), { kind: 'move', side: 'me', move: 'Kowtow Cleave', damage: 0.4, meHp: 1, foeHp: 0.6 }])], names(['Kingambit'], [false], [king]), it_().t, 'it');
    expect(overlord[0].line).toMatch(/\(Generale Supremo\)$/);
    const entry = shotsOf([step()], [log([enter(), { kind: 'move', side: 'foe', move: 'Solar Beam', damage: 0.5, meHp: 0.5, foeHp: 1, onEntry: true, screened: true }])], names(['Great Tusk']), it_().t, 'it');
    expect(entry[0].line).toMatch(/\(colpisce chi entra, dimezzata dallo schermo\)$/);
    // Niente più intestazione "Entrata": l'ingresso lo dice la riga del membro
    expect(entry[0].turn).toBeNull();
  });

  it('la Choice bloccata si legge anche sui colpi dopo, col membro che entra dopo (2026-12-03), finché non perde lo strumento', () => {
    const cc = (meHp: number, foeHp = 1): DuelEvent => ({ kind: 'move', side: 'foe', move: 'Close Combat', damage: 0.4, meHp, foeHp });
    const shots = shotsOf([step({ species: 'Iron Treads' }), step({ species: 'Iron Valiant', entry: 'free', result: 'closes', hp: 0.2 })], [
      log([enter(), cc(0), { kind: 'lock', move: 'Close Combat' }]),
      log([enter(), cc(0.6), cc(0.2), { kind: 'move', side: 'me', move: 'Knock Off', damage: 0.2, meHp: 0.2, foeHp: 0.8 }, { kind: 'knock', side: 'me', move: 'Knock Off' }, cc(0.1, 0.8)]),
    ], names(['Iron Treads', 'Iron Valiant']), it_().t, 'it');
    const foe = shots.filter(s => s.event.kind === 'move' && s.event.side === 'foe');
    expect(foe.map(s => s.why.includes('bloccata dalla Choice'))).toEqual([true, true, true, false]);
  });

  it('contatto, Choice bloccata, Knock Off', () => {
    const shots = shotsOf([step({ result: 'stops', hp: 0.5 })], [log([enter(),
      { kind: 'move', side: 'foe', move: 'Flare Blitz', damage: 0.5, meHp: 0.5, foeHp: 1 },
      { kind: 'touch', source: 'Rocky Helmet', foeHp: 0.83 },
      { kind: 'lock', move: 'Flare Blitz' },
      { kind: 'move', side: 'me', move: 'Knock Off', damage: 0.2, meHp: 0.5, foeHp: 0.63 },
      { kind: 'knock', side: 'me', move: 'Knock Off' },
    ])], names(['Great Tusk']), it_().t, 'it');
    expect(shots[0].line).toMatch(/\(bloccata dalla Choice\)$/);
    expect(shots[1].line).toBe(`Charizard-Mega-Y perde il 17% (${gameName('item', 'Rocky Helmet', 'it')})`);
    expect(shots[1].hit).toEqual({ side: 'foe', text: '−17%' });
    expect(shots[1]).toMatchObject({ actor: 'foe', chip: gameName('item', 'Rocky Helmet', 'it'), rest: 'al contatto' });
    expect(shots[3]).toMatchObject({ actor: 'foe', move: null, rest: 'perde lo strumento' });
    expect(shots[3].line).toBe('Charizard-Mega-Y perde lo strumento');
  });

  it('sacrificio senza nome', () => {
    const shots = shotsOf([step()], [log([enter(), { kind: 'move', side: 'foe', move: 'Solar Beam', damage: 1, meHp: 0, foeHp: 1 }])], names(['Great Tusk'], [true]), it_().t, 'it');
    expect(shots[0].line).toBe(`Charizard-Mega-Y usa ${mv('Solar Beam')}: Un membro qualsiasi va KO`);
  });

  it('esce', () => {
    const shots = shotsOf([step({ result: 'out', hp: 1, cost: 0, entry: 'front' })], [log([{ kind: 'out' }])], names(['Great Tusk']), it_().t, 'it');
    expect(shots[0].line).toBe('Great Tusk esce: torna dopo, intatto');
  });

  it('ogni passo ha almeno un colpo, e la vita della minaccia passa da un passo all\'altro', () => {
    const shots = shotsOf([step(), step({ species: 'Garchomp', entry: 'free', result: 'closes', hp: 1 })], [
      log([enter(), { kind: 'move', side: 'me', move: 'Earthquake', damage: 0.3, meHp: 1, foeHp: 0.7 }, { kind: 'move', side: 'foe', move: 'Solar Beam', damage: 1, meHp: 0, foeHp: 0.7 }]),
      log([enter(1, 0.7), { kind: 'turn', n: 1, first: 'me', why: 'speed' }, { kind: 'move', side: 'me', move: 'Outrage', damage: 0.7, meHp: 1, foeHp: 0 }], { meSpeed: 333, foeSpeed: 300 }),
    ], names(['Great Tusk', 'Garchomp']), it_().t, 'it');
    expect(shots.map(s => s.step)).toEqual([0, 0, 1]);
    expect(shots[2].foeHp).toBe(0);
  });

  it('in inglese', () => {
    const shots = shotsOf([step({ species: 'Iron Valiant', entry: 'free', result: 'ko' })],
      [log([enter(), { kind: 'turn', n: 1, first: 'me', why: 'speed' }, { kind: 'move', side: 'me', move: 'Moonblast', damage: 0.52, meHp: 1, foeHp: 0.48 }], { meSpeed: 364, foeSpeed: 328 })],
      names(['Iron Valiant']), it_('en').t, 'en');
    expect(shots[0].turn).toMatchObject({ n: 1, text: 'Iron Valiant moves first · faster, 364 vs 328' });
    expect(shots[0].line).toBe(`Iron Valiant uses ${mv('Moonblast', 'en')}: Charizard-Mega-Y −52%`);
  });

  it('Rigenerazione: chi resta in piedi recupera alla fine, e il campo lo mostra', () => {
    const shots = shotsOf([step({ species: 'Toxapex', result: 'stops', hp: 0.83 })],
      [log([enter(), { kind: 'move', side: 'foe', move: 'Earthquake', damage: 0.5, meHp: 0.5, foeHp: 1 }], { regen: 1 / 3 })],
      names(['Toxapex']), it_().t, 'it');
    const last = shots.at(-1)!;
    expect(last.line).toBe(`Toxapex recupera il 33% (${gameName('ability', 'Regenerator', 'it')})`);
    expect(last.meHp).toBeCloseTo(0.8333, 3);
    expect(last.hit).toEqual({ side: 'me', text: '+33%' });
  });

  it('la riga del turno usa la velocità vera del turno, e dice la parità', () => {
    const run = (e: DuelEvent) => shotsOf([step({ species: 'Dragonite', entry: 'free', result: 'ko' })],
      [log([enter(), e, { kind: 'move', side: 'me', move: 'Extreme Speed', damage: 0.2, meHp: 1, foeHp: 0.8 }], { meSpeed: 284, foeSpeed: 300 })],
      names(['Dragonite']), it_().t, 'it')[0].turn;
    expect(run({ kind: 'turn', n: 2, first: 'me', why: 'speed', meSpeed: 426, foeSpeed: 300 })).toEqual({ n: 2, text: 'Dragonite muove prima · più veloce, 426 contro 300', first: 'me', why: 'speed', a: 426, b: 300 });
    expect(run({ kind: 'turn', n: 1, first: 'foe', why: 'speed', meSpeed: 300, foeSpeed: 300 })).toEqual({ n: 1, text: 'Charizard-Mega-Y muove prima · pari velocità, 300', first: 'foe', why: 'speed', a: 300, b: 300 });
  });

  it('le mosse che assorbono vita non sono contraccolpo', () => {
    const shots = shotsOf([step({ result: 'stops', hp: 0.5 })], [log([enter(1, 0.7),
      { kind: 'move', side: 'foe', move: 'Drain Punch', damage: 0.5, meHp: 0.5, foeHp: 0.7 },
      { kind: 'end', side: 'foe', source: 'drain', meHp: 0.5, foeHp: 0.76 },
    ])], names(['Great Tusk']), it_().t, 'it');
    expect(shots[1].line).toBe('Charizard-Mega-Y recupera il 6% (assorbimento)');
  });

  it('un turno dove la minaccia dorme e lo stato non attecchisce ha comunque le sue righe', () => {
    const shots = shotsOf([step({ result: 'stops', hp: 1 })], [log([enter(),
      { kind: 'turn', n: 1, first: 'me', why: 'speed', meSpeed: 330, foeSpeed: 300 },
      { kind: 'fail', side: 'me', move: 'Will-O-Wisp' },
      { kind: 'sleep', side: 'foe' },
    ])], names(['Great Tusk']), it_().t, 'it');
    expect(shots.map(s => s.line)).toEqual([`Great Tusk usa ${mv('Will-O-Wisp')}: non ha effetto`, 'Charizard-Mega-Y dorme']);
    expect(shots[0].turn).toMatchObject({ n: 1, text: 'Great Tusk muove prima · più veloce, 330 contro 300' });
  });

  it('chi porta il campo senza una mossa nota: la riga non resta senza nome', () => {
    const shots = shotsOf([step({ result: 'sets', hp: 0.5, entry: 'field', carrier: true })], [log([enter(), { kind: 'field', side: 'me', move: '' }])], names(['Pelipper']), it_().t, 'it');
    expect(shots[0].line).toBe('Pelipper prepara il campo');
  });
});

describe('entryText: la riga col nome di chi entra', () => {
  const t = tt('it');
  it('"entra" e basta (2026-12-01, utente); il sacrificio già in campo lo dice', () => {
    expect(entryText(step({ entry: 'hit' }), t)).toBe('entra');
    expect(entryText(step({ entry: 'free' }), t)).toBe('entra');
    expect(entryText(step({ entry: 'field' }), t)).toBe('entra');
    expect(entryText(step({ entry: 'front' }), t)).toBe('è già in campo');
    expect(entryText(step({ entry: 'hit' }), tt('en'))).toBe('switches in');
  });
});

describe('le rocce sul tuo membro', () => {
  it('le rocce: una frase, senza chip', () => {
    const shots = shotsOf([step({ result: 'stops', hp: 0.5 })], [log([{ kind: 'enter', rocks: 0.06, meHp: 0.94, foeHp: 1 }])], names(['Great Tusk']), it_().t, 'it');
    expect(shots[0]).toMatchObject({ actor: 'me', who: 'Great Tusk', move: null, chip: null, rest: "Rocce all'ingresso", hit: { side: 'me', text: '−6%' } });
    const en = shotsOf([step({ result: 'stops', hp: 0.5 })], [log([{ kind: 'enter', rocks: 0.06, meHp: 0.94, foeHp: 1 }])], names(['Great Tusk']), it_('en').t, 'en');
    expect(en[0].rest).toBe('Rocks on entry');
  });
});

describe("il membro qualsiasi (l'alternativa senza nome)", () => {
  it('una riga sola: va KO senza fare niente', () => {
    const shots = shotsOf([step({ species: '', anon: true, entry: 'front' }), step({ species: 'Iron Crown', result: 'closes', hp: 0.2, entry: 'free' })], [null, null], names(['', 'Iron Crown'], [true, false]), it_().t, 'it');
    expect(shots[0]).toMatchObject({ step: 0, actor: 'me', who: 'Un membro qualsiasi', rest: 'va KO senza fare niente', hit: { side: 'me', text: 'KO' }, meHp: 0 });
  });
});

describe('shotsOf: Destiny Bond (2026-12-03)', () => {
  it('usato, poi cadono insieme', () => {
    const shots = shotsOf([step({ species: 'Banette-Mega', result: 'closes', hp: 0 })], [log([enter(),
      { kind: 'bond', side: 'me' },
      { kind: 'move', side: 'foe', move: 'Solar Beam', damage: 1, meHp: 0, foeHp: 1 },
      { kind: 'bond', side: 'me', both: true }])], names(['Banette-Mega']), it_().t, 'it');
    expect(shots[0].line).toContain('Banette-Mega usa Destiny Bond: se cade, porta giù anche Charizard-Mega-Y');
    const last = shots[shots.length - 1];
    expect(last.line).toContain('Banette-Mega cade e porta giù anche Charizard-Mega-Y');
    expect(last.hit).toEqual({ side: 'foe', text: 'KO' });
    expect(last.foeHp).toBe(0);
  });
});

describe('shotsOf: Imposter (2026-12-03)', () => {
  it('Ditto si trasforma, con e senza aumenti', () => {
    const plainShots = shotsOf([step({ species: 'Ditto', entry: 'free', result: 'closes', hp: 0.5 })], [log([enter(), { kind: 'transform', species: 'Charizard-Mega-Y' }])], names(['Ditto']), it_().t, 'it');
    expect(plainShots.some(s => s.line === 'Ditto si trasforma in Charizard-Mega-Y')).toBe(true);
    const boosted = shotsOf([step({ species: 'Ditto', entry: 'free', result: 'closes', hp: 0.5 })], [log([enter(), { kind: 'transform', species: 'Charizard-Mega-Y', boosts: { atk: 0, spa: 1, def: 0, spd: 1, spe: 1 } }])], names(['Ditto']), it_('en').t, 'en');
    expect(boosted.some(s => s.line === 'Ditto transforms into Charizard-Mega-Y and copies its boosts')).toBe(true);
  });
});
