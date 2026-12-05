import { describe, expect, it } from 'vitest';
import type { DefensiveCore, OffensiveCore } from '../../src/engine/cores';
import { DefenseCoreArt, GhostCore, OffenseCoreArt } from '../../src/ui/dashboard/CoreDrawings';
import { renderIt } from '../helpers/italian';

const trio = (sides: DefensiveCore['sides']): DefensiveCore => ({
  kind: 'trio', members: ['Heatran', 'Ferrothorn', 'Zapdos'], held: 15, parried: 1, weak: 7, covered: 7, sides,
});
const lines = (c: HTMLElement) => [...c.querySelectorAll('line')];
const heads = (line: Element) => ['marker-start', 'marker-end'].filter(a => line.hasAttribute(a)).length;

describe('il disegno del core difensivo', () => {
  it('un trio che si para a vicenda su ogni lato: tre frecce a due punte', () => {
    const all = trio([
      { from: 'Heatran', to: 'Ferrothorn', types: ['Fire'] }, { from: 'Ferrothorn', to: 'Heatran', types: ['Water'] },
      { from: 'Ferrothorn', to: 'Zapdos', types: ['Electric'] }, { from: 'Zapdos', to: 'Ferrothorn', types: ['Fighting'] },
      { from: 'Zapdos', to: 'Heatran', types: ['Ground'] }, { from: 'Heatran', to: 'Zapdos', types: ['Ice'] },
    ]);
    const { container } = renderIt(<DefenseCoreArt core={all} />);
    expect(lines(container)).toHaveLength(3);
    for (const line of lines(container)) expect(heads(line)).toBe(2);
  });

  it('un lato senza parate è tratteggiato, uno parato in un verso solo ha una punta', () => {
    const core = trio([{ from: 'Heatran', to: 'Ferrothorn', types: ['Fire'] }, { from: 'Zapdos', to: 'Heatran', types: ['Ground'] }]);
    const { container } = renderIt(<DefenseCoreArt core={core} />);
    const gone = lines(container).filter(l => l.classList.contains('gone'));
    expect(gone).toHaveLength(1);
    expect(heads(gone[0])).toBe(0);
    expect(lines(container).filter(l => !l.classList.contains('gone')).map(heads)).toEqual([1, 1]);
  });

  it('niente icona del tipo sui lati, e tutto decorativo', () => {
    const core = trio([{ from: 'Heatran', to: 'Ferrothorn', types: ['Fire'] }]);
    const { container } = renderIt(<DefenseCoreArt core={core} />);
    expect(container.querySelector('.sum-tri-badge')).toBeNull();
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('una coppia: due sprite e una freccia a due punte', () => {
    const pair: DefensiveCore = { kind: 'pair', members: ['Toxapex', 'Landorus-Therian'], held: 10, parried: 0.6, weak: 5, covered: 3,
      sides: [{ from: 'Toxapex', to: 'Landorus-Therian', types: ['Water'] }, { from: 'Landorus-Therian', to: 'Toxapex', types: ['Electric'] }] };
    const { container } = renderIt(<DefenseCoreArt core={pair} />);
    expect(lines(container)).toHaveLength(1);
    expect(heads(lines(container)[0])).toBe(2);
    expect(container.querySelectorAll('img')).toHaveLength(2);
  });
});

describe('il disegno del core offensivo', () => {
  const core: OffensiveCore = { members: ['Keldeo', 'Metagross-Mega'], cover: 0.6, ways: [
    { from: 'Keldeo', to: 'Metagross-Mega', stops: ['Fire', 'Ghost', 'Dark', 'Steel', 'Ground'], attacks: ['Fire', 'Dark', 'Steel', 'Ground'] },
    { from: 'Metagross-Mega', to: 'Keldeo', stops: ['Fairy', 'Psychic', 'Flying', 'Grass', 'Electric'], attacks: ['Fairy', 'Psychic', 'Flying'] },
  ] };

  it('due frecce curve, coi tipi attaccati su quelli che fermano il compagno', () => {
    const { container } = renderIt(<OffenseCoreArt core={core} />);
    expect(container.querySelectorAll('path.core-off-way')).toHaveLength(2);
    expect([...container.querySelectorAll('.core-off-n')].map(n => n.textContent)).toEqual(['4/5', '3/5']);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('i posti vuoti', () => {
  it('difensivo a triangolo, offensivo a coppia, tutti e due decorativi', () => {
    const def = renderIt(<GhostCore kind="defense" />).container;
    const off = renderIt(<GhostCore kind="offense" />).container;
    expect(def.querySelector('svg')).toHaveClass('core-ghost', 'defense');
    expect(off.querySelector('svg')).toHaveClass('core-ghost', 'offense');
    expect(def.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
