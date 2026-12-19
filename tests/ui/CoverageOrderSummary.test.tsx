import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam } from '../../src/engine/rating';
import { byThreat } from '../../src/engine/overviewDashboard';
import { emptySet } from '../../src/engine/sets';
import { TYPES } from '../../src/engine/types';
import { typeName } from '../../src/i18n/game';
import { AreaView } from '../../src/ui/AreaView';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
// Il meta dentro Offesa e Difesa (Coverage meta) resta solo dove il Meta non è un'area a sé, cioè in doppio
const rating = () => rateTeam(team, { ...fixtureData, formatId: 'natdexdoubles' }, 'it')!;
const heads = () => [...within(screen.getByRole('tabpanel')).getByRole('table').querySelectorAll('thead th[aria-label]')].map(th => th.getAttribute('aria-label'));
const byUsage = <R extends { species: string; weight: number }>(rows: R[]) => [...rows].sort((a, b) => b.weight - a.weight || a.species.localeCompare(b.species));

async function openMeta(area: 'defense') {
  const user = userEvent.setup();
  const r = rating();
  renderIt(<AreaView rating={r} area={area} team={team} analysis={analysis} problems={[]} />);
  await user.click(screen.getByRole('tab', { name: /^Coverage meta/ }));
  return { r };
}

describe('Coverage meta: un ordine solo, prima le minacce coperte peggio', () => {
  it.skip("Difesa: niente scelta dell'ordine; la prima pagina parte dalle meno coperte", async () => {
    const { r } = await openMeta('defense');
    expect(screen.queryByRole('group', { name: 'Ordine' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Uso' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Minaccia' })).toBeNull();
    const rows = r.defense.coverageMeta!.rows;
    expect(heads()).toEqual(byThreat(rows, row => row.heldBy.filter(h => !h.partial).length).slice(0, 8).map(row => row.species));
  });
});

describe('Riga riassuntiva per i lettori di schermo prima delle griglie', () => {
  it('Coverage tipi dell\'Offesa: i tipi che nessuno manda KO in due colpi', async () => {
    const user = userEvent.setup();
    const r = rating();
    renderIt(<AreaView rating={r} area="strength" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    const holes = TYPES.filter(type => r.offense.types.holes.includes(type)).map(type => typeName(type, 'it'));
    expect(screen.getByRole('table', { name: 'Offesa: Coverage tipi' })).toHaveAccessibleDescription(
      holes.length ? `Non colpiti in due colpi: ${holes.join(', ')}` : 'Ogni tipo va KO in due colpi con almeno un membro');
  });

  it('Coverage tipi della Difesa: i tipi che nessuno regge', async () => {
    const user = userEvent.setup();
    const r = rating();
    renderIt(<AreaView rating={r} area="defense" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    const { rows, weak } = r.defense.coverageTypes;
    const names = rows.filter(row => weak.includes(row.type)).map(row => typeName(row.type, 'it'));
    expect(screen.getByRole('table', { name: 'Difesa: Coverage tipi' })).toHaveAccessibleDescription(
      new RegExp(`^${names.length ? `Non retti: ${names.join(', ')}` : 'Ogni tipo è retto da almeno un membro'}`));
  });

  it.skip('Coverage meta della Difesa: chi nessuno regge, di tutte le pagine', async () => {
    const r = rating();
    const list = (rows: { species: string; weight: number }[]) => byUsage(rows).map(row => row.species).join(', ');
    renderIt(<AreaView rating={r} area="defense" team={team} analysis={analysis} problems={[]} picked="coverageMeta" />);
    const defOpen = r.defense.coverageMeta!.rows.filter(row => !row.heldBy.some(h => !h.partial));
    expect(defOpen.length).toBeGreaterThan(0);
    expect(screen.getByRole('table', { name: 'Difesa: Coverage meta' })).toHaveAccessibleDescription(`Nessuno li regge: ${list(defOpen)}`);
  });
});
