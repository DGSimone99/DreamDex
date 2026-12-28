import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ComponentProps } from 'react';
import { describe, expect, it } from 'vitest';
import type { TeamProblem } from '../../src/engine/problems';
import { t as text } from '../../src/i18n';
import { ProblemBar } from '../../src/ui/problems/ProblemBar';
import { problemLook } from '../../src/ui/problems/problemLook';
import { gholdengo, tusk } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const problems: TeamProblem[] = [{ id: 'defense:Fire', subject: 'Fire', serious: true }, { id: 'role:hazards', subject: 'hazards', serious: false }];
const looks = new Map(problems.map(p => [p.id, problemLook(p, [tusk, gholdengo], (key, values) => text('it', key, values), 'it')]));
type Props = ComponentProps<typeof ProblemBar>;
function Bar(over: Partial<Props>) {
  const [value, setValue] = useState<string | null>(null);
  return <ProblemBar problems={problems} looks={looks} value={value} onChange={setValue} counts={{ 'defense:Fire': 12 }} total={40} few={false} waiting={false} {...over} />;
}
const trigger = () => screen.getByRole('button', { name: /^Problemi: / });

describe('la barra Problemi della lista', () => {
  it('dice quanti problemi, poi quello scelto col perché; "Mostra tutti" torna indietro', async () => {
    const user = userEvent.setup();
    renderIt(<Bar />);
    expect(trigger()).toHaveAccessibleName('Problemi: 2 da risolvere');
    expect(screen.queryByRole('button', { name: 'Mostra tutti' })).toBeNull();
    await user.click(trigger());
    const options = within(screen.getByRole('listbox', { name: 'Problemi' })).getAllByRole('option');
    expect(options.map(o => o.querySelector('strong')!.textContent)).toEqual(['Tutti i candidati', 'Fire in difesa', looks.get('role:hazards')!.title]);
    expect(options[0]).toHaveTextContent('40');
    expect(options[1]).toHaveTextContent('12 Pokémon lo risolvono');
    expect(options[2]).toHaveTextContent('0 Pokémon lo risolvono');
    await user.click(options[1]);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger()).toHaveAccessibleName('Problemi: Fire in difesa');
    expect(trigger()).toHaveFocus();
    expect(document.querySelector('.prob-why')).toHaveTextContent('Gholdengo è debole e nessuno lo regge.');
    await user.click(screen.getByRole('button', { name: 'Mostra tutti' }));
    expect(trigger()).toHaveAccessibleName('Problemi: 2 da risolvere');
  });

  it('da tastiera: frecce fra i problemi, Esc chiude e torna sul pulsante', async () => {
    const user = userEvent.setup();
    renderIt(<Bar />);
    trigger().focus();
    await user.keyboard('{Enter}');
    expect(screen.getAllByRole('option')[0]).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getAllByRole('option')[1]).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('c\'è sempre, anche senza niente da scegliere: ferma, e dice perché', () => {
    for (const [over, name, why] of [
      [{ problems: [] }, 'Problemi: Nessun problema', 'Il team non ha problemi da risolvere.'],
      [{ problems: [], few: true }, 'Problemi: Da 4 Pokémon in su', 'Con almeno 4 Pokémon qui vedi cosa manca al team.'],
      [{ problems: [], waiting: true }, 'Problemi: Controllo il team…', ''],
    ] as const) {
      const { unmount } = renderIt(<Bar {...over as unknown as Partial<Props>} />);
      expect(trigger()).toHaveAccessibleName(name);
      expect(trigger()).toBeDisabled();
      expect(document.querySelector('.prob-why')!.textContent).toBe(why);
      unmount();
    }
  });

  it('finché si conta non dice zero', async () => {
    renderIt(<Bar counts={null} />);
    await userEvent.setup().click(trigger());
    expect(screen.getAllByRole('option')[1]).toHaveTextContent('sto contando chi lo risolve');
  });
});
