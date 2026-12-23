import { describe, expect, it } from 'vitest';
import { rolesPointsLabel, rolesValue } from '../../src/engine/rolesArea';
import { analyzeTeam } from '../../src/engine/analysis';
import { unheldType } from '../../src/engine/coach';
import { dashboardData } from '../../src/engine/overviewDashboard';
import { rateTeam } from '../../src/engine/rating';
import { LEVEL_KEYS } from '../../src/engine/roleLevels';
import { mostCommonSet } from '../../src/engine/sets';
import { fixtureData, fixtureStats } from '../fixtures/data';

const team = ['Great Tusk', 'Gholdengo', 'Kingambit', 'Corviknight', 'Toxapex', 'Rotom-Wash'].map(n => mostCommonSet(fixtureStats, n)!);
const build = (data = fixtureData) => {
  const analysis = analyzeTeam(team, data);
  const rating = rateTeam(team, data)!;
  return { analysis, rating, dash: dashboardData(team, analysis, rating, data, 'it') };
};

describe('dashboardData', () => {
  it('18 tipi in ordine, stati dal voto (come il coach) e i loro conti', () => {
    const { analysis, rating, dash } = build();
    const { cells } = dash.coverage;
    expect(cells.length).toBe(18);
    expect(cells.map(c => c.type)).toEqual(analysis.weakness.map(r => r.type));
    // Difesa: bad i tipi scoperti, gli altri ok
    const rows = rating.defense.coverageTypes.rows;
    expect(cells.filter(c => c.defense === 'bad').map(c => c.type)).toEqual(rows.filter(r => unheldType(rating, r.type)).map(r => r.type));
    expect(cells.every(c => c.defense === 'bad' || c.defense === 'ok')).toBe(true);
    // Offesa: bad i tipi scoperti, gli altri ok
    const offense = rating.offense.types;
    expect(cells.filter(c => c.offense === 'bad').map(c => c.type)).toEqual(offense.holes);
    expect(cells.every(c => c.offense === 'bad' || c.offense === 'ok')).toBe(true);
    // Quanti membri reggono del tutto ogni tipo (la vista ampia del Riassunto segna "nessuno lo regge")
    expect(cells.map(c => c.resist)).toEqual(rows.map(r => r.heldBy.length));
    for (const c of cells) {
      const held = rows.find(r => r.type === c.type)!.heldBy;
      if (c.defense === 'bad') expect(c.defenseNote).toBe('Scoperto');
      else expect(c.defenseNote).toMatch(held.length ? new RegExp(`^Coperto da ${held.join(', ')}$`) : /^Coperto da ./);
    }
    expect(dash.coverage.defense).toBe(`${18 - rating.defense.coverageTypes.weak.length}/18`);
    expect(dash.coverage.offense).toBe(`${18 - offense.holes.length}/18`);
  });

  it('ruoli: essenziali e importanti (i minori non si mostrano), coperti con i loro membri', () => {
    const { analysis, dash } = build();
    const expected = LEVEL_KEYS.filter(k => analysis.needs.levels[k] === 'essential' || analysis.needs.levels[k] === 'important');
    expect(dash.roles.chips.map(c => c.need)).toEqual(expected);
    for (const chip of dash.roles.chips) expect(chip.covered).toBe(chip.owners.length > 0);
    // Il team ha voci minori, ma la lista non le porta
    expect(LEVEL_KEYS.some(k => analysis.needs.levels[k] === 'minor')).toBe(true);
    expect(dash.roles.chips.every(c => c.level === 'essential' || c.level === 'important')).toBe(true);
    // Il numero della carta: voci coperte sul totale, come il pannello del voto
    const rating = rateTeam(team, fixtureData)!;
    expect([dash.roles.count, rolesPointsLabel(dash.roles.points)].filter(Boolean).join(' ')).toBe(rolesValue(rating.roles));
    // Le colonne della tabella: i membri in ordine, scritti come chi copre i ruoli
    expect(dash.roles.members).toHaveLength(team.length);
    for (const chip of dash.roles.chips) for (const owner of chip.owners) expect(dash.roles.members).toContain(owner);
    // soft: con 6 membri nessuna voce (ogni mancanza toglie punti)
    for (const chip of dash.roles.chips) expect(chip.soft).toBe(false);
  });

  it('ruoli con meno di 6 membri: ogni voce è soft (il voto è provvisorio, le mancanze non tolgono punti)', () => {
    const two = team.slice(0, 2);
    const analysis = analyzeTeam(two, fixtureData);
    const rating = rateTeam(two, fixtureData)!;
    expect(rating.provisional).toBe(true);
    const { coverage, roles: { chips } } = dashboardData(two, analysis, rating, fixtureData, 'it');
    // Due membri lasciano tipi scoperti: il conto della Difesa scende
    expect(rating.defense.coverageTypes.weak.length).toBeGreaterThan(0);
    expect(coverage.defense).toBe(`${18 - rating.defense.coverageTypes.weak.length}/18`);
    expect(chips.some(c => !c.covered)).toBe(true);
    expect(chips.every(c => c.soft)).toBe(true);
  });

  it('velocità: corsie dal più veloce, above = share > 0.5', () => {
    const { dash, rating } = build();
    const { lanes } = dash.speed;
    expect(lanes.length).toBeGreaterThan(0);
    for (let i = 1; i < lanes.length; i++) expect(lanes[i - 1].speed).toBeGreaterThanOrEqual(lanes[i].speed);
    for (const l of lanes) expect(l.above).toBe(l.share > 0.5);
    expect(dash.speed.vsMeta).toBe(true);
    expect(dash.speed.value).toBe(`${rating.speed.members.filter(m => m.raw > 0.5).length}/${rating.speed.members.length}`);
  });

  it('meta spento: velocità vsMeta false', () => {
    expect(build({ ...fixtureData, ignoreMeta: true }).dash.speed.vsMeta).toBe(false);
  });
});
