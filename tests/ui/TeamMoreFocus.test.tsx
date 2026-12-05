import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { TeamMoreMenu } from '../../src/ui/team/TeamHeadParts';
import { renderIt } from '../helpers/italian';

/** La testata vera (Importa nascosto a vista) e il menu "…" del telefono che lo preme. */
function Head() {
  const head = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={head}>
        <div className="team-io">
          <details className="popover">
            <summary>Importa</summary>
            <div className="import-panel"><textarea aria-label="Testo" /><button type="button">Annulla</button></div>
          </details>
        </div>
      </div>
      <TeamMoreMenu headRef={head} saved={false} io canClear={false} />
    </>
  );
}

describe('menu "…" del team: Importa', () => {
  it('il fuoco entra nel pannello aperto e, chiuso, torna al pulsante del menu', async () => {
    const user = userEvent.setup();
    renderIt(<Head />);
    const more = screen.getByRole('button', { name: 'Azioni del team' });
    await user.click(more);
    await user.click(screen.getByRole('menuitem', { name: 'Importa' }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Testo' })).toHaveFocus());
    const panel = document.querySelector('details')!;
    expect(panel.open).toBe(true);
    // Chiuso (Esc, Annulla o tocco fuori lo chiudono così): il fuoco non resta sul pannello nascosto
    act(() => { panel.open = false; });
    await waitFor(() => expect(more).toHaveFocus());
  });
});
