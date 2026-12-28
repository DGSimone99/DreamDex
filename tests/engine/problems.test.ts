import { describe, expect, it } from 'vitest';
import { LOST_FOR_ZERO, teamBreakthrough } from '../../src/engine/breakthrough';
import { analyzeTeam } from '../../src/engine/analysis';
import { findProblems, type CoachProblem } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { hardThreats, problemIds, PROBLEMS_FROM, shownProblems, solvedIds, teamProblems, THREAT_FIXED } from '../../src/engine/problems';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, mostCommonSet, type TeamSet } from '../../src/engine/sets';
import { BAND_OK } from '../../src/ui/meta/metaBands';
import { fixtureData, fixtureStats } from '../fixtures/data';

const data = { ...fixtureData, formatId: DEFAULT_FORMAT.formatId, format: DEFAULT_FORMAT };
const mk = (species: string, item: string, ability: string, moves: string[], nature: string, evs: TeamSet['evs']): TeamSet => ({ ...emptySet(species), item, ability, moves, nature, evs });
const junk = (species: string): TeamSet => ({ ...emptySet(species), moves: ['Splash'] });
const six = [...['Great Tusk', 'Gholdengo', 'Toxapex', 'Corviknight'].map(n => mostCommonSet(fixtureStats, n)!), junk('Magikarp'), junk('Sunkern')];
/** Un team pieno di errori: mosse che non può avere, Choice con mosse di stato, meteo in conflitto, due Stealth Rock. */
const messy = [
  mk('Pelipper', 'Damp Rock', 'Drizzle', ['Hurricane', 'Surf', 'U-turn', 'Roost'], 'Bold', { hp: 248, def: 252, spd: 8 }),
  mk('Hippowdon', 'Choice Specs', 'Sand Stream', ['Trick Room', 'Calm Mind', 'Earth Power', 'Stealth Rock'], 'Quiet', { hp: 252, spa: 252, spd: 4 }),
  mk('Great Tusk', 'Leftovers', 'Protosynthesis', ['Earthquake', 'Close Combat', 'Stealth Rock', 'Rapid Spin'], 'Jolly', { atk: 252, spe: 252, hp: 4 }),
];
const problemsOf = (team: TeamSet[], lang: 'it' | 'en' = 'it') => findProblems(team, DEFAULT_FORMAT, data, analyzeTeam(team, data), [], lang);
const p = (key: string, over: Partial<CoachProblem> = {}): CoachProblem => ({ category: 'defense', key, severity: 'minor', text: key, fixes: [], ...over });

describe('i problemi da scegliere', () => {
  it('si mostrano da 4 Pokémon in su; prima solo quelli di regole (2026-12-27, utente)', () => {
    const all = [p('defense:Ice'), p('rules:x', { category: 'rules', severity: 'serious' })];
    expect(PROBLEMS_FROM).toBe(4);
    expect(shownProblems(all, 3).map(x => x.id)).toEqual(['rules:x']);
    expect(shownProblems(all, 4).map(x => x.id).sort()).toEqual(['defense:Ice', 'rules:x']);
  });

  it('un ruolo che manca è una cosa a sé; la debolezza in comune no (la dice già la Difesa)', () => {
    const list = teamProblems([p('defense:Ice', { severity: 'serious', subjects: ['Ice'] }), p('roles:important', { category: 'roles', subjects: ['hazards', 'pivot'] }), p('redundancy:sharedWeak:Ice')]);
    expect(list.map(x => [x.id, x.subject, x.serious])).toEqual([['defense:Ice', 'Ice', true], ['role:hazards', 'hazards', false], ['role:pivot', 'pivot', false]]);
  });

  it('le minacce difficili: sotto la fascia Gestibile ma con una risposta, le peggiori prima', () => {
    expect(THREAT_FIXED).toBe(BAND_OK);
    const rating = rateTeam(six, data, 'it')!;
    const hard = hardThreats(rating);
    const rows = teamBreakthrough(six, data)!.rows;
    const scores = hard.map(x => rows.find(r => r.species === x.subject)!.score);
    expect(hard.length).toBeGreaterThan(0);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    for (const x of hard) {
      const row = rows.find(r => r.species === x.subject)!;
      expect(row.score).toBeLessThan(THREAT_FIXED);
      expect(row.lost).toBeLessThan(LOST_FOR_ZERO);
    }
  });

  it('gli stessi in ogni lingua, e quelli di un team solo non ci sono', () => {
    const [it, en] = (['it', 'en'] as const).map(lang => problemIds(messy, data, rateTeam(messy, data, lang)!, lang));
    expect(it.length).toBeGreaterThan(3);
    expect(en).toEqual(it);
    expect(problemIds(messy.slice(0, 1), data, rateTeam(messy, data, 'it')!, 'it')).toEqual([]);
  });
});

describe('cosa risolve un cambio', () => {
  it('quello che sparisce; una minaccia difficile che resta senza risposta è peggiorata, non risolta', () => {
    expect(solvedIds(['defense:Ice', 'defense:Fire'], ['defense:Fire'])).toEqual(['defense:Ice']);
    expect(solvedIds(['threat:Zapdos'], ['meta:Zapdos'])).toEqual([]);
    expect(solvedIds(['meta:Zapdos'], ['threat:Zapdos'])).toEqual(['meta:Zapdos']);
  });
});

describe('le chiavi dei problemi', () => {
  it('dicono di quali membri e di quali mosse parlano', () => {
    const now = problemsOf(messy);
    expect(now.find(x => x.key.startsWith('redundancy:lockedStatus:Hippowdon'))).toMatchObject({ members: ['Hippowdon'], moves: ['Calm Mind'] });
    expect(now.find(x => x.key.startsWith('redundancy:setters:'))?.members).toEqual(['Hippowdon', 'Great Tusk']);
    expect(now.find(x => x.key.startsWith('conditions:conflict:'))?.members?.sort()).toEqual(['Hippowdon', 'Pelipper']);
    expect(now.find(x => x.key.startsWith('rules:') && x.subjects?.includes('Hippowdon'))?.moves).toEqual(expect.arrayContaining(['Trick Room']));
  });

  it('lo stesso problema tiene la stessa chiave su team diversi: cambiare solo il conteggio non lo risolve', () => {
    const set = (species: string, moves: string[]): TeamSet => ({ ...emptySet(species), moves });
    const base = [set('Great Tusk', ['Stealth Rock', 'Rapid Spin']), set('Garchomp', ['Stealth Rock', 'Earthquake']), set('Ting-Lu', ['Stealth Rock', 'Ruination'])];
    const rocks = (team: TeamSet[]) => problemsOf(team).filter(x => x.category === 'redundancy' && /Stealth Rock/.test(x.text));
    const before = rocks(base);
    expect(before).toHaveLength(1);
    const fewer = rocks([...base.slice(0, 2), set('Kingambit', ['Kowtow Cleave'])]);
    expect(fewer[0].text).not.toBe(before[0].text);
    expect(fewer[0].key).toBe(before[0].key);
    expect(problemsOf(base).every(x => !/\d/.test(x.key))).toBe(true);
  });

  it('il conflitto di meteo non nomina chi lo porta: un altro setter dello stesso meteo non lo risolve', () => {
    const set = (species: string, ability: string, moves: string[]): TeamSet => ({ ...emptySet(species), ability, moves });
    const pelipper = set('Pelipper', 'Drizzle', ['Hurricane']);
    const key = 'conditions:conflict:meteo';
    const [a, b] = [set('Ninetales', 'Drought', ['Flamethrower']), set('Torkoal', 'Drought', ['Lava Plume'])].map(sun => problemsOf([sun, pelipper, junk('Magikarp')]).find(x => x.key === key)!);
    expect(b.text).not.toBe(a.text);
  });
});
