import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { findProblems } from '../../src/engine/coach';
import { DEFAULT_CHOICE, rulesOf } from '../../src/engine/formatChoice';
import { rulesIssues } from '../../src/engine/rulesIssues';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { fixtureData } from '../fixtures/data';

const format = rulesOf(DEFAULT_CHOICE);
const set = (species: string, extra: Partial<TeamSet> = {}): TeamSet => ({ ...emptySet(species), ...extra });
const legal = [set('Great Tusk', { moves: ['Earthquake'] }), set('Gholdengo', { moves: ['Shadow Ball'] })];
const TEAMS: Record<string, [TeamSet[], string]> = {
  'troppi EV': [[set('Garchomp', { evs: { hp: 252, atk: 252, spe: 252 } })], 'rules:ev:Garchomp'],
  'specie doppia': [[set('Rotom-Wash'), set('Rotom-Heat')], 'rules:duplicate:Rotom-Heat'],
  'due Mega': [[set('Scizor', { item: 'Scizorite' }), set('Lopunny', { item: 'Lopunnite' })], 'rules:megas'],
  'Pokémon bannato': [[set('Koraidon')], 'rules:species:Koraidon'],
  'mossa impossibile': [[set('Garchomp', { moves: ['Spore'] })], 'rules:moves:Garchomp'],
};

describe('rulesIssues', () => {
  it('team legale: niente', () => { expect(rulesIssues(legal, format, 'it')).toEqual([]); });

  it.each(Object.entries(TEAMS))('%s: gli stessi problemi di findProblems', (_name, [team, key]) => {
    const found = rulesIssues(team, format, 'it');
    expect(found.map(p => p.key)).toContain(key);
    const all = findProblems(team, format, fixtureData, analyzeTeam(team, fixtureData), [], 'it');
    expect(found).toEqual(all.filter(p => p.category === 'rules'));
  });
});
