import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { coachTeam } from '../../src/engine/coach';
import { DEFAULT_FORMAT } from '../../src/engine/format';
import { emptySet, exportShowdown, type TeamSet } from '../../src/engine/sets';
import { AnalysisTabs, HelpButton } from '../../src/ui/AnalysisTabs';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

// File lento (calcola le proposte o monta l'App intera): sotto il carico della suite completa supera i 15 s del default
vi.setConfig({ testTimeout: 60000 });

const panel = () => document.getElementById('panel-analysis')!;
const views = () => within(panel()).getByRole('tablist', { name: 'Sezioni dell\'Analisi' });

async function setup(names = ['Great Tusk', 'Gholdengo']) {
  const user = userEvent.setup();
  render(<App initialLang="it" data={fixtureData} />);
  for (const name of names) await user.type(screen.getByLabelText('Aggiungi Pokémon'), `${name}{Enter}`);
  await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
  return user;
}

describe('schede interne di Analisi', () => {
  it('schede interne con Panoramica di default', async () => {
    await setup();
    expect(within(views()).getAllByRole('tab').map(tab => tab.querySelector('.tab-name')!.textContent)).toEqual(['Panoramica', 'Coaching', 'Offesa', 'Difesa', 'Velocità', 'Meta', 'Ruoli e Bonus']);
    // I Ruoli non hanno più una scheda loro: stanno in Bonus/Malus, sottoscheda Ruoli
    expect(within(views()).queryByRole('tab', { name: 'Ruoli' })).toBeNull();
    // Il voto di ogni area nella sua scheda, non nella Panoramica
    expect(within(views()).getByRole('tab', { name: 'Difesa' }).querySelector('.tab-score')).toHaveTextContent(/^\d+$/);
    expect(within(views()).getByRole('tab', { name: 'Panoramica' }).querySelector('.tab-score')).toBeNull();
    expect(within(views()).getByRole('tab', { name: 'Panoramica' })).toHaveAttribute('aria-selected', 'true');
  });

  it('frecce e Home/End muovono la scheda', async () => {
    const user = await setup();
    within(views()).getByRole('tab', { name: 'Panoramica' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(within(views()).getByRole('tab', { name: 'Coaching' })).toHaveAttribute('aria-selected', 'true');
    expect(within(views()).getByRole('tab', { name: 'Coaching' })).toHaveFocus();
    await user.keyboard('{End}');
    expect(within(views()).getByRole('tab', { name: 'Ruoli e Bonus' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(within(views()).getByRole('tab', { name: 'Panoramica' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(within(views()).getByRole('tab', { name: 'Ruoli e Bonus' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Home}');
    expect(within(views()).getByRole('tab', { name: 'Panoramica' })).toHaveAttribute('aria-selected', 'true');
  });

  it('il ? accanto alla scheda aperta spiega quella scheda', async () => {
    const user = await setup();
    await user.click(within(views()).getByRole('tab', { name: 'Ruoli e Bonus' }));
    const help = within(panel()).getByRole('button', { name: 'Come funziona Bonus/Malus' });
    await user.click(help);
    expect(screen.getByRole('dialog', { name: /Ruoli e Bonus/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(help).toHaveFocus();
  });

  it("nessuna scheda ha un ? sopra la fila delle schede: ce l'hanno le sottoschede (con una sola, col nome dell'area)", async () => {
    const user = await setup();
    for (const name of ['Velocità', 'Difesa', 'Offesa', 'Ruoli e Bonus']) {
      await user.click(within(views()).getByRole('tab', { name }));
      expect(document.querySelector('.analysis-tabs .help-button')).toBeNull();
    }
    expect(within(panel()).getByRole('button', { name: 'Come funziona Bonus/Malus' })).toBeInTheDocument();
  });

  it('voto e problemi delle schede si leggono come descrizione, il nome resta quello della scheda', async () => {
    await setup();
    const defense = within(views()).getByRole('tab', { name: 'Difesa' });
    expect(defense).toHaveAccessibleDescription(/^Voto \d+$/);
    // Ruoli e Bonus non porta più un numero: niente valore sulla scheda né nella descrizione
    const roles = within(views()).getByRole('tab', { name: 'Ruoli e Bonus' });
    expect(roles.querySelector('.tab-score')).toBeNull();
    expect(roles).not.toHaveAccessibleDescription(/Sul voto|Voto/);
  });

  it('ogni area ricorda la sua sottoscheda: Difesa → Coverage tipi → Offesa → Difesa riapre Coverage tipi', async () => {
    const user = await setup();
    await user.click(within(views()).getByRole('tab', { name: 'Difesa' }));
    await user.click(within(panel()).getByRole('tab', { name: /^Coverage tipi/ }));
    await user.click(within(views()).getByRole('tab', { name: 'Offesa' }));
    expect(within(panel()).getByRole('tab', { name: /^Generale/ })).toHaveAttribute('aria-selected', 'true');
    await user.click(within(views()).getByRole('tab', { name: 'Difesa' }));
    expect(within(panel()).getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('la scheda resta aperta cambiando il team', async () => {
    const user = await setup();
    await user.click(within(views()).getByRole('tab', { name: 'Offesa' }));
    await user.click(screen.getByRole('tab', { name: /^Pokémon/ }));
    await user.type(screen.getByLabelText('Aggiungi Pokémon'), 'Kingambit{Enter}');
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    expect(within(views()).getByRole('tab', { name: 'Offesa' })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel()).getByRole('region', { name: 'Offesa' })).toBeInTheDocument();
  });

  it('Coaching: badge coi problemi del Coaching (lo stesso numero della barra laterale), grigio col team incompleto anche coi gravi; il nome resta "Coaching"', async () => {
    // Scoperti in difesa contro Fire, Water e Ground (nella Coverage tipi della Difesa): tre problemi gravi (in attacco nessun tipo scoperto)
    // (fino al 2026-12-09 anche una minaccia del Meta "Senza risposta": con Sucker Punch e Make It Rain giusti ora ha risposta)
    await setup(['Great Tusk', 'Gholdengo', 'Kingambit']);
    const tab = within(views()).getByRole('tab', { name: 'Coaching' });
    const badge = tab.querySelector('.tab-badge')!;
    expect(badge).toHaveAttribute('aria-hidden', 'true');
    // 3 di 6: un team a metà non è «rotto», il numero resta neutro come nella barra laterale
    expect(badge).toHaveClass('minor');
    const total = Number(badge.textContent);
    expect(screen.getByRole('tab', { name: 'Analisi' })).toHaveAccessibleDescription(new RegExp(`${total} problemi`));
    expect(tab.getAttribute('title')).toMatch(/^3 gravi( · \d+ minor[ei])?$/);
  });

  it('Coaching: badge e barra laterale non contano le debolezze in comune (non sono nella lista del Coaching)', async () => {
    const set = (species: string, item: string, ability: string, moves: string[]): TeamSet =>
      ({ ...emptySet(species), item, ability, moves, nature: 'Jolly', evs: { hp: 0, atk: 252, def: 0, spa: 0, spd: 4, spe: 252 } });
    // Tre deboli al Ghiaccio e nessuno che lo resiste (come in coachSharedWeak.test.ts)
    const team = [
      set('Garchomp', 'Life Orb', 'Rough Skin', ['Earthquake']), set('Landorus-Therian', 'Choice Band', 'Intimidate', ['Earthquake']),
      set('Dragapult', 'Choice Band', 'Infiltrator', ['Dragon Darts']), set('Tyranitar', 'Leftovers', 'Sand Stream', ['Stone Edge']),
      set('Rotom-Wash', 'Leftovers', 'Levitate', ['Hydro Pump']),
      { ...set('Clefable', 'Leftovers', 'Magic Guard', ['Moonblast']), nature: 'Bold', evs: { hp: 252, atk: 0, def: 128, spa: 0, spd: 128, spe: 0 } },
    ];
    const all = coachTeam(team, DEFAULT_FORMAT, fixtureData, 'it').problems;
    const counted = all.filter(p => !p.key.startsWith('redundancy:sharedWeak:'));
    expect(counted.length).toBeLessThan(all.length);
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} />);
    await user.click(screen.getByLabelText('Testo Showdown'));
    await user.paste(exportShowdown(team));
    await user.click(screen.getByRole('button', { name: 'Importa' }));
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    const badge = within(views()).getByRole('tab', { name: 'Coaching' }).querySelector('.tab-badge')!;
    expect(Number(badge.textContent)).toBe(counted.length);
    expect(screen.getByRole('tab', { name: 'Analisi' })).toHaveAccessibleDescription(new RegExp(`${counted.length} problemi`));
  });

  it('badge rosso coi gravi solo a team completo', () => {
    const badge = (neutral: boolean) => {
      const { unmount } = render(<AnalysisTabs view="overview" onView={() => {}} panelId="p" badges={{ coaching: { n: 3, serious: 2, minor: 1, neutral } }} />);
      const cls = screen.getByRole('tab', { name: 'Coaching' }).querySelector('.tab-badge')!.className;
      unmount();
      return cls;
    };
    expect(badge(false)).toBe('tab-badge');
    expect(badge(true)).toBe('tab-badge minor');
  });

  it('Coaching senza problemi gravi: badge dei minori, non rosso', async () => {
    // Nessun tipo scoperto che pesa, ogni tipo retto da qualcuno (con 4 membri nessuno reggeva Ghost: Kingambit lo regge)
    await setup(['Great Tusk', 'Gholdengo', 'Corviknight', 'Rotom-Wash', 'Toxapex', 'Kingambit']);
    const tab = within(views()).getByRole('tab', { name: 'Coaching' });
    const badge = tab.querySelector('.tab-badge');
    if (badge) {
      expect(badge).toHaveClass('minor');
      expect(tab.getAttribute('title')).toMatch(/^\d+ minor[ei]$/);
    }
  });

  it('la scheda Coaching mostra i problemi', async () => {
    const user = await setup();
    await user.click(within(views()).getByRole('tab', { name: 'Coaching' }));
    expect(within(views()).getByRole('tab', { name: 'Coaching' })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel()).getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'analysis-view-coaching');
    expect(within(panel()).getByRole('tabpanel')).toHaveTextContent(/In difesa: Scopert|Scopert[oi] in difesa contro/);
  });

  it('Bonus/Malus apre la scheda col catalogo', async () => {
    const user = await setup();
    await user.click(within(views()).getByRole('tab', { name: 'Ruoli e Bonus' }));
    expect(within(panel()).getByRole('region', { name: 'Ruoli e Bonus' })).toBeInTheDocument();
  });

  it('niente blocco Valutazione team', async () => {
    await setup();
    expect(screen.queryByRole('group', { name: 'Valutazione team' })).toBeNull();
  });
});

describe('telefono: Analisi senza Panoramica', () => {
  it('si apre sul Coaching, sei schede e il voto del team a destra (non è una scheda) che apre le aree', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 599px)' || query === '(max-width: 1099px)', media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      await setup();
      expect(within(views()).getAllByRole('tab').map(tab => tab.querySelector('.tab-name')!.textContent)).toEqual(['Coaching', 'Offesa', 'Difesa', 'Velocità', 'Meta', 'Ruoli e Bonus']);
      expect(within(views()).getByRole('tab', { name: 'Coaching' })).toHaveAttribute('aria-selected', 'true');
      const grade = within(panel()).getByRole('button', { name: /^Voto [SABCD], \d+ su 100/ });
      expect(grade.closest('.analysis-grade')).not.toBeNull();
      expect(grade.querySelector('.analysis-grade-overall')).toHaveTextContent(/^\d+$/);
      // Toccato: la tendina Voto delle aree; una riga apre la sua scheda e la tendina si chiude
      const user = userEvent.setup();
      await user.click(grade);
      expect(grade).toHaveAttribute('aria-expanded', 'true');
      const pop = within(panel()).getByRole('dialog', { name: 'Voto delle aree' });
      await user.click(within(pop).getByRole('button', { name: /^Difesa/ }));
      expect(within(views()).getByRole('tab', { name: 'Difesa' })).toHaveAttribute('aria-selected', 'true');
      expect(within(panel()).queryByRole('dialog', { name: 'Voto delle aree' })).toBeNull();
      // Niente link "Panoramica" nel Coaching
      expect(within(panel()).queryByRole('button', { name: /Panoramica/ })).toBeNull();
      // Team incompleto: in cima alla tendina niente tipo di team (sarebbe provvisorio)
      await user.click(grade);
      expect(within(panel()).getByRole('dialog', { name: 'Voto delle aree' })).not.toHaveTextContent(/Hyper Offense|Bulky Offense|Balance|Semi-stall|Stall/);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('team completo: in cima alla tendina del voto chi è il team (tipo di team, core, stili)', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 599px)' || query === '(max-width: 1099px)', media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      const user = await setup(['Great Tusk', 'Gholdengo', 'Kingambit', 'Toxapex', 'Corviknight', 'Iron Valiant']);
      await user.click(within(panel()).getByRole('button', { name: /^Voto [SABCD], \d+ su 100/ }));
      const pop = within(panel()).getByRole('dialog', { name: 'Voto delle aree' });
      expect(pop.querySelector('.grade-pop-id')).toHaveTextContent(/^(Hyper Offense|Bulky Offense|Balance|Semi-stall|Stall)( · .+)?$/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('il "?" (HelpButton)', () => {
  it('il fuoco sulla chiusura, il Tab (avanti e indietro) resta nella finestra; Esc chiude e torna sul "?"', async () => {
    const user = userEvent.setup();
    renderIt(<><button type="button">Prima</button><HelpButton title="Aiuto di prova"><p>Testo</p></HelpButton><button type="button">Dopo</button></>);
    const help = screen.getByRole('button', { name: 'Aiuto di prova' });
    await user.click(help);
    const dialog = screen.getByRole('dialog', { name: 'Aiuto di prova' });
    const close = within(dialog).getByRole('button', { name: 'Chiudi' });
    expect(close).toHaveFocus();
    for (const shift of [false, true, false]) {
      await user.tab({ shift });
      expect(close).toHaveFocus();
    }
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(help).toHaveFocus();
    // Chiusa la finestra il Tab torna normale
    await user.tab();
    expect(screen.getByRole('button', { name: 'Dopo' })).toHaveFocus();
  });
});
