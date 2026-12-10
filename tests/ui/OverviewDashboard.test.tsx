import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardData, MetaThreat } from '../../src/engine/overviewDashboard';
import type { Core } from '../../src/engine/cores';
import type { TeamLink } from '../../src/engine/teamLinks';
import type { TeamSummary } from '../../src/engine/teamSummary';
import { TYPES } from '../../src/engine/types';
import { it as itText } from '../../src/i18n/it';
import { initGameNames } from '../../src/i18n/game';
import { LangProvider } from '../../src/i18n/react';
import { densityFor, OverviewDashboard, RICH_FROM, TIGHT_BELOW, type Density } from '../../src/ui/OverviewDashboard';
import { renderIt } from '../helpers/italian';

/** Sette minacce: tre senza check, quattro con un solo check (una dal lato dell'Offesa). */
const THREATS: MetaThreat[] = [
  { species: 'Raging Bolt', usage: 0.172, status: 'open', side: 'defense', reasons: [{ side: 'defense', by: [] }] },
  { species: 'Tapu Koko', usage: 0.114, status: 'open', side: 'defense', reasons: [{ side: 'defense', by: [] }] },
  { species: 'Diancie-Mega', usage: 0.089, status: 'open', side: 'defense', reasons: [{ side: 'defense', by: [] }] },
  { species: 'Zamazenta', usage: 0.148, status: 'thin', side: 'offense', reasons: [{ side: 'offense', by: ['Iron Valiant'] }] },
  { species: 'Ogerpon-Wellspring', usage: 0.093, status: 'thin', side: 'defense', reasons: [{ side: 'defense', by: ['Toxapex'] }] },
  { species: 'Latios-Mega', usage: 0.061, status: 'thin', side: 'defense', reasons: [{ side: 'defense', by: ['Kingambit'] }] },
  { species: 'Kyurem', usage: 0.05, status: 'thin', side: 'defense', reasons: [{ side: 'defense', by: ['Heatran'] }] },
];

/** Dati costruiti: Terra scoperta in difesa, Normale in offesa, un ruolo mancante, due corsie, tre minacce. */
function sample(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    coverage: {
      cells: TYPES.map(type => ({
        type,
        defense: type === 'Ground' ? 'bad' : type === 'Grass' ? 'minor' : 'ok',
        offense: type === 'Normal' ? 'bad' : 'ok',
        defenseNote: type === 'Ground' ? 'Scoperto' : 'Coperto da Corviknight, Toxapex',
        offenseNote: type === 'Normal' ? 'Nessuno lo colpisce forte' : 'Colpito forte da Great Tusk, Dragapult',
        resist: type === 'Ground' ? 0 : 2,
        offenseLevel: type === 'Normal' ? 0 : 90, defenseLevel: type === 'Ground' ? 10 : 85,
        hits: type === 'Normal' ? [] : [{ species: 'Great Tusk', move: 'Headlong Rush', pct: 86 }, { species: 'Dragapult', move: 'Shadow Ball', pct: 45 }],
        members: [{ species: 'Corviknight', mult: type === 'Ground' ? 0 : 1, pct: 30 }, { species: 'Toxapex', mult: type === 'Ground' ? 2 : 0.5, pct: 100 }],
      })),
      defense: '17/18', offense: '17/18',
    },
    roles: {
      chips: [
        { need: 'hazards', level: 'essential', covered: true, owners: ['Great Tusk'], soft: false },
        { need: 'removal', level: 'essential', covered: true, owners: ['Great Tusk', 'Corviknight', 'Toxapex'], soft: false },
        { need: 'pivot', level: 'important', covered: false, owners: [], soft: false },
      ],
      members: ['Great Tusk', 'Corviknight', 'Toxapex', 'Dragapult'],
      value: '2/3',
    },
    speed: {
      lanes: [
        { species: 'Dragapult', speed: 421, share: 0.9, above: true, near: {
          faster: [{ species: 'Iron Bundle', speed: 446, scarf: false, booster: true }, { species: 'Weavile', speed: 548, scarf: true, booster: false }],
          slower: [{ species: 'Iron Valiant', speed: 361, scarf: false, booster: false }],
          ties: [],
        } },
        { species: 'Toxapex', speed: 167, share: 0.1, above: false, near: null },
      ],
      median: 300, vsMeta: true, value: '1/2',
      control: [{ condition: 'slow', move: 'Thunder Wave', by: ['Toxapex'] }],
    },
    threats: {
      pods: [{ species: 'Great Tusk', usage: 0.23 }, { species: 'Kyurem', usage: 0.21 }, { species: 'Heatran', usage: 0.17 }],
      list: THREATS,
      total: 20, available: true, metaOff: false,
    },
    ...overrides,
  };
}

/** Il Riassunto costruito: Hyper Offense, due attaccanti, un muro, nessun meteo, Stealth Rock. */
function summaryOf(overrides: Partial<TeamSummary> = {}): TeamSummary {
  return {
    archetype: 'hyperOffense', typeRule: 'recoverySpeed', styles: [], coreDefense: null, coreOffense: null, coreSynergy: null, coreControl: null,
    typedTaken: { Toxapex: { Fire: 24, Ground: 100 }, Corviknight: { Grass: 20 }, Garchomp: { Electric: 0 } },
    attackers: ['Garchomp', 'Zapdos'], walls: ['Toxapex'],
    offenseOf: { Garchomp: 92, Zapdos: 86 },
    defenseOf: { Toxapex: 88 },
    conditions: [],
    hazards: [{ member: 'Garchomp', moves: ['Stealth Rock'] }],
    cores: [],
    links: [],
    ...overrides,
  };
}

/** Il core del team di prova: Garchomp para il Fuoco a Scizor, Scizor l'Acciaio a Iron Valiant, Iron Valiant il Drago a Garchomp. */
const trio: Core = {
  members: ['Garchomp', 'Scizor', 'Iron Valiant'],
  sides: [
    { from: 'Garchomp', to: 'Scizor', type: 'Fire', types: ['Fire'] },
    { from: 'Scizor', to: 'Iron Valiant', type: 'Steel', types: ['Steel'] },
    { from: 'Iron Valiant', to: 'Garchomp', type: 'Dragon', types: ['Dragon'] },
  ],
  names: [['Dragon'], ['Steel'], ['Fairy']],
  strength: 4,
};
/** Una coppia: Pelipper e Ferrothorn si parano a vicenda. */
const pair: Core = {
  members: ['Pelipper', 'Ferrothorn'],
  sides: [{ from: 'Pelipper', to: 'Ferrothorn', type: 'Fire', types: ['Fire', 'Fighting'] }, { from: 'Ferrothorn', to: 'Pelipper', type: 'Electric', types: ['Electric', 'Rock'] }],
  names: [['Water', 'Flying'], ['Grass', 'Steel']],
  strength: 3,
};
const pivotLink: TeamLink = { kind: 'pivot', from: ['Scizor', 'Landorus-Therian'], to: ['Iron Valiant'], move: 'U-turn' };
const wishLink: TeamLink = { kind: 'wish', from: ['Clefable'], to: [], move: 'Wish' };
/** Nomi italiani dei tipi, delle mosse e delle abilità usati nel Riassunto. */
const italianNames = () => initGameNames({
  moves: { uturn: { name: 'U-turn' }, wish: { name: 'Desiderio' } }, abilities: { swiftswim: { name: 'Nuotovelox' } }, items: {},
  types: { fire: 'Fuoco', steel: 'Acciaio', dragon: 'Drago', fairy: 'Folletto', water: 'Acqua', flying: 'Volante', grass: 'Erba', electric: 'Elettro', fighting: 'Lotta', rock: 'Roccia' },
  natures: {},
});

/** Le righe della tabella dei Ruoli (ampio, senza le intestazioni delle fasce). */
const roleRows = (roles: HTMLElement) => [...roles.querySelectorAll<HTMLElement>('tr.dash-role-row')];

/** La fascia di un livello dei Ruoli (la lista col suo titoletto). */
function roleBand(roles: HTMLElement, title: string) {
  return within(roles).getAllByRole('list').find(list => document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent === title)!;
}

/** Quattro essenziali e due importanti: per il "+N" per fascia. */
const manyRoles: DashboardData['roles'] = {
  chips: [
    ...(['hazards', 'removal', 'pivot', 'recovery'] as const).map(need => ({ need, level: 'essential' as const, covered: true, owners: ['Great Tusk'], soft: false })),
    ...(['screens', 'phazer'] as const).map(need => ({ need, level: 'important' as const, covered: false, owners: [], soft: false })),
  ],
  members: ['Great Tusk'],
  value: '4/6',
};

/** Solo i quattro essenziali coperti di manyRoles. */
const essentialsOnly: DashboardData['roles'] = { chips: manyRoles.chips.filter(c => c.level === 'essential'), members: ['Great Tusk'], value: '4/4' };

function mount({ density = 'normal' as Density, data = sample(), summary = summaryOf(), members = 6 } = {}) {
  const onView = vi.fn();
  const { unmount } = renderIt(<OverviewDashboard data={data} summary={summary} members={members} onView={onView} density={density} />);
  return { onView, unmount };
}

describe('Cruscotto della Panoramica', () => {
  it('quattro sezioni coi loro titoli, senza "Cosa fare" e "Minacce non gestite"', () => {
    mount();
    for (const title of ['Riassunto', 'Copertura', 'Ruoli', 'Velocità']) {
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(screen.queryByRole('heading', { name: 'Cosa fare' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Minacce non gestite' })).toBeNull();
  });

  it('Copertura: 18 colonne, caselle col nome di tipo, riga e dettaglio', () => {
    mount();
    const table = screen.getByRole('table', { name: 'Copertura' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(18);
    expect(within(table).getByRole('cell', { name: /^(Terra|Ground), difesa: Scoperto$/i })).toHaveClass('bad');
    expect(within(table).getByRole('cell', { name: /^(Erba|Grass), difesa: Coperto da Corviknight, Toxapex$/i })).toHaveClass('minor');
    expect(within(table).getByRole('cell', { name: /^(Normale|Normal), offesa: Nessuno lo colpisce forte$/i })).toHaveClass('bad');
    expect(within(table).getByRole('rowheader', { name: 'Difesa' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'Offesa' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Copertura' }).querySelector('.dash-meta')).toHaveTextContent('17/18 offesa · 17/18 difesa');
    expect(screen.queryByText('Chi')).toBeNull();
  });

  it('Copertura: prima delle 36 caselle, per i lettori di schermo, i tipi scoperti di ogni riga', () => {
    mount();
    const table = screen.getByRole('table', { name: 'Copertura' });
    expect(table).toHaveAccessibleDescription(/^Scoperti: (Normale|Normal) in offesa; (Terra|Ground) in difesa$/);
  });

  it('Copertura: passando su una casella il tooltip DreamDex (nel body, solo a vista): in Offesa i colpi a podio, in Difesa i membri per moltiplicatore', async () => {
    mount();
    const user = userEvent.setup();
    const table = screen.getByRole('table', { name: 'Copertura' });
    // Nessun tooltip del browser sulle caselle: il dettaglio a parole resta nel nome
    expect(within(table).getByRole('cell', { name: /^(Fuoco|Fire), offesa:/ })).not.toHaveAttribute('title');
    await user.hover(within(table).getByRole('cell', { name: /^(Fuoco|Fire), offesa:/ }));
    const off = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.cov-tip.offense'); if (!el) throw new Error('no tip'); return el; });
    expect(off).toHaveAttribute('aria-hidden', 'true');
    expect(off.querySelector('.tip-title')).toHaveTextContent(/^(Fuoco|Fire)$/);
    expect(off.querySelector('.tip-head .tip-num')).toHaveTextContent(/^90%$/);
    const hits = off.querySelectorAll('.cov-hit');
    expect(hits).toHaveLength(2);
    expect(hits[0]).toHaveTextContent('Great Tusk');
    expect(hits[0].querySelector('.ko-badge')).toHaveTextContent('2HKO');
    // La riga di danno: il danno in Text (senza forbice qui: la casella non la porta, quindi è una stima, "≈"), la fascia in fondo a destra
    expect(hits[0].querySelector('.tip-dmg-pct')).toHaveTextContent(/^≈86%$/);
    expect(hits[0].querySelector('.tip-dmg > :last-child')).toHaveClass('ko-badge');
    expect(off.querySelector('.tip-head .tip-qual')).toHaveTextContent('copertura');
    expect(hits[1].querySelector('.ko-badge')).toHaveTextContent('3HKO');
    await user.unhover(within(table).getByRole('cell', { name: /^(Fuoco|Fire), offesa:/ }));
    // Il tooltip si lascia raggiungere col mouse: si chiude poco dopo (LEAVE_GRACE), non subito
    await vi.waitFor(() => expect(document.querySelector('.ftip')).toBeNull());

    await user.hover(within(table).getByRole('cell', { name: /^(Terra|Ground), difesa:/ }));
    const def = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.cov-tip.defense'); if (!el) throw new Error('no tip'); return el; });
    const groups = [...def.querySelectorAll('.cov-group')].map(g => g.querySelector('.tip-sec-label')!.textContent);
    expect(groups).toEqual(['Immuni ×0', 'Deboli ×2']);
    expect([...def.querySelectorAll('.cov-group')].at(-1)!.querySelector('.ko-badge')).toHaveTextContent('OHKO');
  });

  it('Copertura in inglese: righe Defense e Offense, anche in testata', () => {
    render(<LangProvider lang="en"><OverviewDashboard data={sample()} summary={summaryOf()} members={6} onView={vi.fn()} density="normal" /></LangProvider>);
    const table = screen.getByRole('table', { name: 'Coverage' });
    expect(within(table).getByRole('rowheader', { name: 'Defense' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'Offense' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Coverage' }).querySelector('.dash-meta')).toHaveTextContent('17/18 offense · 17/18 defense');
  });

  it('Copertura: in testata l\'icona ufficiale di ogni tipo, decorativa, col nome nel tooltip', () => {
    mount();
    const headers = within(screen.getByRole('table', { name: 'Copertura' })).getAllByRole('columnheader');
    headers.forEach((th, i) => {
      const img = th.querySelector('img');
      expect(img).not.toBeNull();
      expect(img!.getAttribute('src')).toMatch(new RegExp(`${TYPES[i].toLowerCase()}\\.png`));
      expect(img).toHaveAttribute('alt', '');
    });
    // Il nome nel fumetto dell'app, non nel tooltip del browser
    expect(headers[TYPES.indexOf('Ground')].getAttribute('data-hint')).toMatch(/^(Terra|Ground)$/);
    expect(headers[TYPES.indexOf('Ground')].getAttribute('title')).toBe('');
    expect(headers[TYPES.indexOf('Ground')]).toHaveAccessibleName(/^(Terra|Ground)$/);
  });

  it('i link aprono le schede', async () => {
    const user = userEvent.setup();
    const { onView } = mount();
    await user.click(screen.getByRole('button', { name: /^Difesa/ }));
    await user.click(screen.getByRole('button', { name: /^Offesa/ }));
    await user.click(screen.getByRole('button', { name: 'Apri i Ruoli nella scheda Ruoli e Bonus' }));
    await user.click(screen.getByRole('button', { name: 'Apri la scheda Velocità' }));
    expect(onView.mock.calls.map(c => c[0])).toEqual(['defense', 'strength', 'roles', 'speed']);
  });

  it('densityFor (team aperto): sotto TIGHT_BELOW stretto, poi normale a ogni altezza, mai ampio', () => {
    expect(densityFor(TIGHT_BELOW - 1)).toBe('tight');
    expect(densityFor(TIGHT_BELOW)).toBe('normal');
    expect(densityFor(700)).toBe('normal');
    expect(densityFor(2000)).toBe('normal');
  });

  it('Velocità: niente "supera" né "superato da" a nessuna densità', () => {
    for (const density of ['tight', 'normal', 'roomy'] as const) {
      const { unmount } = mount({ density });
      const speed = screen.getByRole('region', { name: 'Velocità' });
      expect(within(speed).queryByText(/supera/)).toBeNull();
      expect(speed.querySelector('.dash-near')).toBeNull();
      unmount();
    }
  });

  it('Ruoli: in testata i punti tolti si leggono come punti ("−4 pt", "−4 punti" ai lettori di schermo); senza punti solo il conto', () => {
    const { unmount } = mount({ data: sample({ roles: { ...sample().roles, value: '7/8 −4', count: '7/8', points: -4 } }) });
    const head = screen.getByRole('region', { name: 'Ruoli' }).querySelector('.dash-meta')!;
    expect(head.querySelector('.dash-pts')).toHaveClass('bad');
    expect([...head.querySelectorAll('b')].map(b => b.textContent)).toEqual(['7/8', '−4']);
    expect(head).toHaveTextContent('7/8 −4 pt punti');
    expect(head.querySelector('[aria-hidden="true"]')).toHaveTextContent('pt');
    unmount();
    mount({ data: sample({ roles: { ...sample().roles, value: '8/8', count: '8/8', points: 0 } }) });
    expect(screen.getByRole('region', { name: 'Ruoli' }).querySelector('.dash-meta')).toHaveTextContent(/^8\/8$/);
  });

  it('Velocità: la testata ha il fumetto con cosa conta il 3/6 (lo stesso testo ai lettori di schermo)', () => {
    mount();
    const head = screen.getByRole('region', { name: 'Velocità' }).querySelector('.dash-meta-hint')!;
    expect(head).toHaveAttribute('data-hint', itText['dash.speedHintMeta']);
    expect(head.querySelector('.visually-hidden')).toHaveTextContent(itText['dash.speedHintMeta']);
    expect(head).toHaveTextContent(/^1\/2 sopra metà del meta/);
  });

  it('Velocità: la media a vista è solo il numero, per intero ai lettori di schermo', () => {
    mount();
    const avg = screen.getByRole('region', { name: 'Velocità' }).querySelector('.dash-avg')!;
    expect(avg.querySelector('[aria-hidden="true"]')).toHaveTextContent(/^300$/);
    expect(avg.querySelector('.visually-hidden')).toHaveTextContent(/^metà del meta 300$/);
  });

  it('Velocità: senza controllo niente riga né tooltip; con il controllo solo quello che c\'è', () => {
    for (const density of ['tight', 'normal', 'roomy'] as const) {
      const { unmount } = mount({ density, data: sample({ speed: { ...sample().speed, control: [] } }) });
      const speed = screen.getByRole('region', { name: 'Velocità' });
      expect(speed.querySelector('.dash-ctrl')).toBeNull();
      expect(speed).not.toHaveTextContent(/Controllo/);
      expect(speed).not.toHaveAttribute('title');
      unmount();
    }
    mount({ density: 'roomy' });
    expect(screen.getByRole('region', { name: 'Velocità' }).querySelector('.dash-ctrl')).toHaveTextContent(/^Controllo: (Thunder Wave|Onda Tuono) \(Toxapex\)$/);
  });

  it('ampio: Ruoli come tabella ruoli × membri con tutti i livelli, un pallino sotto chi copre il ruolo', () => {
    mount({ density: 'roomy' });
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    const table = within(roles).getByRole('table', { name: 'Ruoli' });
    expect(within(table).getAllByRole('columnheader').map(th => th.textContent)).toEqual(['Great Tusk', 'Corviknight', 'Toxapex', 'Dragapult']);
    // Le fasce sono intestazioni tra le righe (i minori non ci sono più)
    expect([...table.querySelectorAll('.dash-role-sep')].map(x => x.textContent)).toEqual(['Essenziali', 'Importanti']);
    const rows = roleRows(roles);
    expect(rows.map(r => r.querySelector('th')!.textContent)).toEqual([
      'Hazard, coperto da Great Tusk', 'Controllo Hazard, coperto da Great Tusk, Corviknight, Toxapex', 'Pivot, mancante',
    ]);
    // Rimozione: pallini sotto Great Tusk, Corviknight, Toxapex, non sotto Dragapult
    expect([...rows[1].querySelectorAll('td')].map(td => !!td.querySelector('.dash-dot'))).toEqual([true, true, true, false]);
    // Importante mancante: riga rossa senza pallini
    expect(rows[2]).toHaveClass('bad');
    expect(rows[2].querySelector('.dash-dot')).toBeNull();
    // Niente chip nell'ampio
    expect(roles.querySelector('.dash-role')).toBeNull();
    // Chi copre il ruolo è nel tooltip della riga, il membro in quello della casella
    // Niente tooltip del browser su riga e caselle: al passaggio il tooltip DreamDex del ruolo
    expect(rows[1]).not.toHaveAttribute('title');
    expect(rows[1].querySelectorAll('td')[1]).not.toHaveAttribute('title');
  });

  it('Ruoli: due fasce una sotto l\'altra, Essenziali e Importanti, con l\'etichetta a sinistra', () => {
    for (const density of ['tight', 'normal'] as const) {
      const { unmount } = mount({ density });
      const roles = screen.getByRole('region', { name: 'Ruoli' });
      // Ogni fascia: l'etichetta del livello, poi i ruoli in fila
      const bands = [...roles.querySelectorAll('.dash-role-band')];
      expect(bands.map(band => band.firstElementChild?.textContent)).toEqual(['Essenziali', 'Importanti']);
      bands.forEach(band => expect(band.firstElementChild).toHaveClass('sum-sec-h'));
      expect(bands.map(band => band.lastElementChild?.tagName)).toEqual(['UL', 'UL']);
      const lists = within(roles).getAllByRole('list');
      expect(lists.map(list => document.getElementById(list.getAttribute('aria-labelledby') ?? '')?.textContent))
        .toEqual(['Essenziali', 'Importanti']);
      expect(lists.map(list => within(list).getAllByRole('listitem').length)).toEqual([2, 1]);
      // Mancante rosso pieno
      expect(within(lists[1]).getByRole('listitem')).toHaveClass('bad');
      unmount();
    }
  });

  it('Ruoli: una mancanza "soft" (team con meno di 6 membri) è tenue anche se essenziale o importante', () => {
    const chips: DashboardData['roles']['chips'] = [
      { need: 'hazards', level: 'essential', covered: false, owners: [], soft: true },
      { need: 'pivot', level: 'important', covered: false, owners: [], soft: true },
    ];
    for (const density of ['normal', 'roomy'] as const) {
      const { unmount } = mount({ density, data: sample({ roles: { chips, members: ['Great Tusk'], value: '0/2' } }) });
      const roles = screen.getByRole('region', { name: 'Ruoli' });
      const items = density === 'roomy' ? roleRows(roles) : within(roles).getAllByRole('listitem');
      expect(items).toHaveLength(2);
      for (const item of items) {
        expect(item).toHaveClass('soft');
        expect(item).not.toHaveClass('bad');
      }
      unmount();
    }
  });

  it('Ruoli: in ogni fascia prima i mancanti, così il "+N" non nasconde mai un problema', () => {
    stubLayout({ 'dash-roles': { box: 75, item: 30 } });
    const chips = [
      { need: 'hazards', level: 'essential', covered: true, owners: ['Great Tusk'], soft: false },
      { need: 'pivot', level: 'essential', covered: true, owners: ['Corviknight'], soft: false },
      { need: 'removal', level: 'essential', covered: false, owners: [], soft: false },
    ] as const;
    mount({ density: 'tight', data: sample({ roles: { chips: chips.map(c => ({ ...c, owners: [...c.owners] })), members: ['Great Tusk', 'Corviknight'], value: '2/3' } }) });
    const rows = within(roleBand(screen.getByRole('region', { name: 'Ruoli' }), 'Essenziali')).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveClass('bad');
    expect(rows[1]).toHaveTextContent('+2');
    vi.restoreAllMocks();
  });

  it('Ruoli: ogni riga si legge intera, coi nomi di chi la copre o "mancante"', () => {
    for (const density of ['tight', 'normal'] as const) {
      const { unmount } = mount({ density });
      const roles = screen.getByRole('region', { name: 'Ruoli' });
      const [hazards, removal] = within(roleBand(roles, 'Essenziali')).getAllByRole('listitem');
      expect(hazards.querySelector('.visually-hidden')).toHaveTextContent(/^, coperto da Great Tusk$/);
      expect(removal.querySelector('.visually-hidden')).toHaveTextContent(/^, coperto da Great Tusk, Corviknight, Toxapex$/);
      expect(within(roleBand(roles, 'Importanti')).getByRole('listitem').querySelector('.visually-hidden')).toHaveTextContent(/^, mancante$/);
      unmount();
    }
  });

  it('stretto: niente controllo visibile (resta nel tooltip), Ruoli senza icone dei membri', () => {
    mount({ density: 'tight' });
    const speed = screen.getByRole('region', { name: 'Velocità' });
    expect(speed.querySelector('.dash-ctrl')).toBeNull();
    // Il controllo in fondo al fumetto della testata e, per intero, ai lettori di schermo; niente tooltip del browser
    expect(speed).not.toHaveAttribute('title');
    expect(speed.querySelector('.dash-meta-hint')!.getAttribute('data-hint')).toMatch(/\nControllo: /);
    expect(speed.querySelector('p.visually-hidden')).toHaveTextContent(/^Controllo:/);
    // Ruoli: ogni chip ha solo il segno e il nome
    for (const chip of screen.getByRole('region', { name: 'Ruoli' }).querySelectorAll('.dash-role:not(.more)')) {
      expect([...chip.children].map(x => x.className)).toEqual(['dash-role-tag']);
    }
  });

  it('normale e stretto: Ruoli come chip in fila, senza i nomi scritti', () => {
    for (const density of ['normal', 'tight'] as const) {
      const { unmount } = mount({ density });
      const roles = screen.getByRole('region', { name: 'Ruoli' });
      expect(roles.querySelector('.dash-role.line')).toBeNull();
      expect(roles.querySelector('.dash-role-who')).toBeNull();
      unmount();
    }
  });

  it('normale: chip senza icone dei membri; chi copre il ruolo nel nome accessibile e, al passaggio, le sue sprite nel tooltip DreamDex', async () => {
    mount();
    const user = userEvent.setup();
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    for (const chip of roles.querySelectorAll('.dash-role:not(.more)')) expect([...chip.children].map(x => x.className)).toEqual(['dash-role-tag']);
    const removal = within(roleBand(roles, 'Essenziali')).getAllByRole('listitem')[1];
    expect(removal).toHaveTextContent(/^Controllo Hazard, coperto da Great Tusk, Corviknight, Toxapex$/);
    expect(removal).not.toHaveAttribute('title');
    await user.hover(removal);
    const tip = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.role'); if (!el) throw new Error('no tip'); return el; });
    expect(tip.querySelector('.tip-head')).toHaveTextContent(/Controllo Hazard\s*Essenziale/);
    expect(tip.querySelector('.tip-head .tip-num')).toHaveTextContent('3');
    // Solo le sprite coi nomi, niente percentuali
    expect([...tip.querySelectorAll('.role-tip-mon')].map(m => m.textContent)).toEqual(['Great Tusk', 'Corviknight', 'Toxapex']);
    expect(tip).not.toHaveTextContent('%');
  });

  it('ogni corsia della Velocità ha il nome del Pokémon per i lettori di schermo', () => {
    mount({ density: 'tight' });
    const lanes = screen.getByRole('region', { name: 'Velocità' }).querySelectorAll('.dash-lane');
    expect(lanes[0]).toHaveTextContent(/Dragapult.*421/);
    expect(lanes[1]).toHaveTextContent(/Toxapex.*167/);
    expect(lanes[0]).toHaveTextContent(/^Dragapult, 421$/);
  });

  it('normale: il controllo con chi lo porta', () => {
    mount();
    expect(screen.getByRole('region', { name: 'Velocità' }).querySelector('.dash-ctrl')).toHaveTextContent(/Controllo:.*\(Toxapex\)/);
  });

});

describe('Riassunto', () => {
  afterEach(() => initGameNames(null));
  const region = () => screen.getByRole('region', { name: 'Riassunto' });
  /** La sezione per titolo (l'intestazione e le sue righe). */
  const section = (title: string) => within(region()).getByRole('heading', { name: title }).closest<HTMLElement>('.sum-sec')!;

  it('eroe: il tipo di team, lo stile e il "?" che apre la guida ai tipi; senza tipo "Incompleto · 4/6" o "Misto"', async () => {
    const user = userEvent.setup();
    mount({ summary: summaryOf({ styles: ['rain'] }) });
    const arch = region().querySelector('.sum-arch')!;
    expect(arch).toHaveTextContent('Hyper Offense');
    // La nota del tipo nel suggerimento DreamDex (con chi rende il team tale), non nel tooltip del browser
    expect(arch.getAttribute('data-hint')).toContain('Tutto attacco');
    expect(region().querySelector('.sum-style')).toHaveTextContent('Pioggia');
    // Il tipo vicino non si mostra più ("quasi…" tolto il 2026-11-10)
    expect(region().querySelector('.sum-near')).toBeNull();
    await user.click(within(region()).getByRole('button', { name: 'Tipi di team: come si riconoscono' }));
    const dialog = screen.getByRole('dialog', { name: 'Tipi di team' });
    // La sezione "come si riconosce in National Dex OU" è stata tolta (2026-11-13): solo tipi, legenda e stili
    expect(within(dialog).queryByRole('heading', { name: 'Come si riconosce in National Dex OU' })).toBeNull();
    expect(dialog).not.toHaveTextContent('velocità base media');
    await user.keyboard('{Escape}');
    cleanup();
    mount({ summary: summaryOf({ archetype: null }) });
    expect(region().querySelector('.sum-arch')).toHaveTextContent('Misto');
    cleanup();
    mount({ summary: summaryOf({ archetype: null }), members: 4 });
    expect(region().querySelector('.sum-arch')).toHaveTextContent('Incompleto · 4/6');
  });

  it('eroe: il tipo di team prende il colore del voto (classe grade-X), senza voto nessuna classe', () => {
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} grade="C" onView={vi.fn()} density="normal" />);
    expect(region().querySelector('.sum-hero')).toHaveClass('grade-C');
    cleanup();
    mount();
    expect(region().querySelector('.sum-hero')!.className).toBe('sum-hero');
  });

  it("eroe: chi rende il team tale sta nel suggerimento del tipo di team (attaccanti con l'Offesa, poi muri con la Difesa), non in una riga di sprite", () => {
    mount();
    const arch = region().querySelector<HTMLElement>('.sum-arch')!;
    expect(arch.getAttribute('data-hint')).toContain('Attaccano: Garchomp 92, Zapdos 86 · Reggono: Toxapex 88');
    expect(region().querySelector('.sum-crew, .sum-mon')).toBeNull();
    expect(within(region()).getAllByRole('heading').map(h => h.textContent)).toEqual(['Riassunto', 'Meteo e campi', 'Trappole', 'Sinergie']);
  });

  it('Meteo e campi: chi lo porta, la condizione e chi ne approfitta; clic a Ruoli', async () => {
    const user = userEvent.setup();
    italianNames();
    const { onView } = mount({ summary: summaryOf({ conditions: [{ member: 'Pelipper', label: 'Pioggia', key: 'rain', users: [{ name: 'Barraskewda', via: 'Swift Swim' }, { name: 'Zapdos' }], via: 'Drizzle', item: 'Damp Rock' }] }) });
    const row = within(section('Meteo e campi')).getByRole('button');
    expect(row).toHaveTextContent('Pelipper');
    expect(row.querySelector('.sum-cond')).toHaveTextContent('Pioggia');
    const users = [...row.querySelectorAll<HTMLElement>('.sum-user')];
    // Niente tooltip del browser sulle sprite: al loro posto il tooltip DreamDex della riga
    expect(users.map(u => u.getAttribute('title'))).toEqual([null, null]);
    expect(users[0].querySelector('.sprite')).not.toBeNull();
    // I nomi letti anche dai lettori di schermo, con l'abilità o la mossa con cui la sfrutta, nella lingua dell'interfaccia
    expect(row).toHaveAccessibleName(/Pelipper.*Pioggia.*Barraskewda · Nuotovelox.*Zapdos/);
    // Passando sulla riga: la condizione, quanto dura, chi la porta, gli effetti per tutti e chi ne approfitta
    await user.hover(row);
    const tip = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.cond'); if (!el) throw new Error('no tip'); return el; });
    expect(tip).toHaveAttribute('aria-hidden', 'true');
    expect(tip.querySelector('.tip-head')).toHaveClass('k-rain');
    expect(tip.querySelector('.tip-title')).toHaveTextContent('Pioggia');
    expect(tip.querySelector('.tip-sub')).toHaveTextContent(/^8 turni grazie a (Rocciaumida|Damp Rock)$/);
    expect(tip.querySelector('.ctip-setter')).toHaveTextContent(/^(Piovischio|Drizzle)$/);
    // Gli effetti come le caselle della mossa: fascia col nome, il valore con la freccia nel tono, sotto per chi vale
    const cells = [...tip.querySelectorAll('.mtip-stats.ctip-cells > .ctip-cell')];
    expect(cells.map(c => c.className)).toEqual(['ctip-cell good', 'ctip-cell bad']);
    expect(cells.map(c => c.querySelector('small')?.textContent)).toEqual(['Mosse Acqua', 'Mosse Fuoco']);
    expect(cells.map(c => c.querySelector('.ctip-val')?.textContent)).toEqual(['50%', '50%']);
    expect(cells.map(c => c.querySelector('.ctip-val path')?.getAttribute('d')?.startsWith('M12 19'))).toEqual([true, false]);
    expect(cells.map(c => c.querySelector('.ctip-note')?.textContent)).toEqual(['per tutti', 'per tutti']);
    // Chi ne approfitta: sezione con l'etichetta, una riga a testa con la sprite
    expect(tip.querySelector('.ctip-users-sec .tip-sec-label')).toHaveTextContent('Chi ne approfitta');
    const rows = [...tip.querySelectorAll('.ctip-users > .ctip-user')];
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.ctip-mon .sprite')).not.toBeNull();
    expect(rows[0]).toHaveTextContent(/Barraskewda\s*Nuotovelox\s*Velocità ×2/);
    // Senza abilità né mossa: chi si potenzia (qui un utente senza via)
    expect(rows[1]).toHaveTextContent('Zapdos');
    await user.unhover(row);
    // Il tooltip si lascia raggiungere col mouse: si chiude poco dopo (LEAVE_GRACE), non subito
    await vi.waitFor(() => expect(document.querySelector('.ftip')).toBeNull());
    await user.click(row);
    expect(onView).toHaveBeenCalledWith('roles');
  });

  it('Meteo e campi vuoto: "Nessuno"', () => {
    mount();
    expect(section('Meteo e campi')).toHaveTextContent(/^Meteo e campiNessuno$/);
    expect(within(section('Meteo e campi')).queryByRole('button')).toBeNull();
  });

  it('Trappole: una chip per mossa, nella lingua dell\'interfaccia; vuoto: "Nessuna"', async () => {
    initGameNames({ moves: { stealthrock: { name: 'Levitoroccia' }, spikes: { name: 'Punte' } }, abilities: {}, items: {}, types: {}, natures: {} });
    const user = userEvent.setup();
    const { onView } = mount({ summary: summaryOf({ hazards: [{ member: 'Ferrothorn', moves: ['Stealth Rock', 'Spikes'] }] }) });
    const row = within(section('Trappole')).getByRole('button');
    expect(row).toHaveTextContent('Ferrothorn');
    // Le mosse come pillole: il nome tradotto, la potenza nella coda ("—" per le mosse di stato)
    expect([...row.querySelectorAll('.mvp .mvp-nm')].map(c => c.textContent)).toEqual(['Levitoroccia', 'Punte']);
    await user.click(row);
    expect(onView).toHaveBeenCalledWith('roles');
    cleanup();
    mount({ summary: summaryOf({ hazards: [] }) });
    expect(section('Trappole')).toHaveTextContent(/^TrappoleNessuna$/);
  });

  it('in inglese: Offense / Defense, Weather & fields, Hazards, None', () => {
    render(<LangProvider lang="en"><OverviewDashboard data={sample()} summary={summaryOf({ hazards: [] })} members={6} onView={vi.fn()} density="normal" /></LangProvider>);
    const summary = screen.getByRole('region', { name: 'Summary' });
    expect(summary.querySelector('.sum-arch')!.getAttribute('data-hint')).toContain('Attack: Garchomp 92, Zapdos 86 · Hold: Toxapex 88');
    expect(within(summary).getByRole('heading', { name: 'Weather & fields' }).closest('.sum-sec')).toHaveTextContent(/None$/);
    expect(within(summary).getByRole('heading', { name: 'Hazards' }).closest('.sum-sec')).toHaveTextContent(/None$/);
  });

  it('Sinergie in doppio (2026-12-05): i core che il voto conta, come in singolo, non i trii a giro', () => {
    italianNames();
    const coreDefense = { kind: 'trio' as const, members: ['Heatran', 'Ferrothorn', 'Zapdos'], held: 15, parried: 6 / 7, weak: 7, covered: 6,
      sides: [{ from: 'Heatran', to: 'Ferrothorn', types: ['Fire' as const] }, { from: 'Zapdos', to: 'Heatran', types: ['Ground' as const, 'Fighting' as const] }] };
    mount({ density: 'roomy', summary: summaryOf({ archetype: 'doubles', typeRule: 'oneType', cores: [trio], coreDefense }) });
    const rows = within(section('Sinergie')).getAllByRole('button');
    expect(rows.map(row => row.querySelector('.sum-syn-tag')!.textContent)).toEqual(['Core difensivo']);
    expect(rows[0].querySelector('.sum-tri-badge')).toBeNull();
  });

  it('Sinergie in singolo: prima il core difensivo del voto, poi quello offensivo; non i trii a giro', () => {
    italianNames();
    const coreDefense = { kind: 'trio' as const, members: ['Heatran', 'Ferrothorn', 'Zapdos'], held: 15, parried: 6 / 7, weak: 7, covered: 6,
      sides: [{ from: 'Heatran', to: 'Ferrothorn', types: ['Fire' as const] }, { from: 'Zapdos', to: 'Heatran', types: ['Ground' as const, 'Fighting' as const] }] };
    const coreOffense = { members: ['Keldeo', 'Metagross-Mega'], cover: 0.6, ways: [
      { from: 'Keldeo', to: 'Metagross-Mega', stops: ['Fire' as const, 'Ghost' as const], attacks: ['Fire' as const] },
      { from: 'Metagross-Mega', to: 'Keldeo', stops: ['Fairy' as const, 'Grass' as const], attacks: ['Fairy' as const] },
    ] as [never, never] };
    mount({ density: 'roomy', summary: summaryOf({ cores: [trio], coreDefense, coreOffense }) });
    const rows = within(section('Sinergie')).getAllByRole('button');
    expect(rows.map(row => row.querySelector('.sum-syn-tag')!.textContent)).toEqual(['Core difensivo', 'Core offensivo']);
    expect(rows[0].querySelector('.sum-syn-title')).toHaveTextContent('Heatran / Ferrothorn / Zapdos');
    expect(rows[0].querySelector('.core-def')).not.toBeNull();
    expect(rows[0].querySelector('.sum-tri-badge')).toBeNull();
    // Nel Riassunto la riga corta dei numeri; chi para cosa sta nella carta dei Core
    expect(rows[0].querySelector('.sum-syn-text')).toHaveTextContent(/^Reggono 15\/18 tipi · parano 6\/7 debolezze$/);
    expect(rows[1].querySelector('.core-off')).not.toBeNull();
    expect(rows[1].querySelector('.sum-syn-text')).toHaveTextContent(/^Insieme attaccano 17\/18 tipi$/);
    expect(section('Sinergie')).not.toHaveTextContent('Drago / Acciaio / Folletto');
    // Chi para e chi attacca cosa, e dove porta il clic: nella descrizione per i lettori di schermo
    expect(rows[0]).toHaveAccessibleDescription(/Heatran para Fuoco\. .*Clic: vai a Ruoli e Bonus/);
    expect(rows[1]).toHaveAccessibleDescription(/Keldeo attacca Fuoco\. .*Clic: vai a Ruoli e Bonus/);
  });

  it('Sinergie in singolo, Riassunto normale: i due core affiancati (disegno e nome), il dettaglio nella descrizione', () => {
    italianNames();
    const coreDefense = { kind: 'trio' as const, members: ['Heatran', 'Ferrothorn', 'Zapdos'], held: 15, parried: 6 / 7, weak: 7, covered: 6,
      sides: [{ from: 'Heatran', to: 'Ferrothorn', types: ['Fire' as const] }] };
    const coreOffense = { members: ['Keldeo', 'Metagross-Mega'], cover: 0.6, ways: [
      { from: 'Keldeo', to: 'Metagross-Mega', stops: ['Fire' as const], attacks: ['Fire' as const] },
      { from: 'Metagross-Mega', to: 'Keldeo', stops: ['Fairy' as const], attacks: ['Fairy' as const] },
    ] as [never, never] };
    mount({ summary: summaryOf({ coreDefense, coreOffense }) });
    const duo = section('Sinergie').querySelector<HTMLElement>('.sum-duo')!;
    const [def, off] = within(duo).getAllByRole('button');
    expect(def).toHaveAccessibleName('Core difensivo Heatran / Ferrothorn / Zapdos');
    expect(def.querySelector('.core-def')).not.toBeNull();
    expect(def).toHaveAccessibleDescription(/^Reggono 15\/18 tipi · parano 6\/7 debolezze\. Heatran para Fuoco.*Clic: vai a Ruoli e Bonus/);
    expect(off).toHaveAccessibleName('Core offensivo Keldeo / Metagross-Mega');
    expect(off.querySelector('.core-off')).not.toBeNull();
  });

  it.skip('Sinergie: il core da 3 è un triangolo (tre sprite, tre icone di tipo sui lati) col giro letto in parole', () => {
    italianNames();
    mount({ summary: summaryOf({ typeRule: 'oneType', cores: [trio] }) });
    const row = within(section('Sinergie')).getByRole('button');
    const tri = row.querySelector<HTMLElement>('.sum-tri')!;
    expect(tri.querySelectorAll('.sprite')).toHaveLength(3);
    expect(tri.querySelectorAll('.sum-tri-badge img')).toHaveLength(3);
    expect(row.querySelector('.sum-syn-title')).toHaveTextContent('Drago / Acciaio / Folletto');
    expect(row.querySelector('.sum-syn-tag')).toHaveTextContent('Core');
    expect([...row.querySelectorAll('.sum-cover > span')].map(l => l.textContent)).toEqual(['Garchomp para Fuoco', 'Scizor para Acciaio', 'Iron Valiant para Drago']);
    expect(row).toHaveAccessibleName('Core Drago / Acciaio / Folletto');
    expect(row).toHaveAccessibleDescription('Garchomp para Fuoco a Scizor, Scizor para Acciaio a Iron Valiant, Iron Valiant para Drago a Garchomp Clic: vai a Ruoli e Bonus');
  });

  it.skip('Sinergie: cruscotto basso su uno schermo basso, il core da 3 è una riga come quella da 2 (tre sprite e la catena); due core a tre non si affiancano', () => {
    italianNames();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('max-height: 759px'), media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      const second: Core = { ...trio, members: ['Pelipper', 'Ferrothorn', 'Heatran'] };
      mount({ density: 'tight', summary: summaryOf({ typeRule: 'oneType', cores: [trio, second] }) });
      const rows = within(section('Sinergie')).getAllByRole('button');
      expect(rows).toHaveLength(2);
      const [row] = rows;
      expect(section('Sinergie').querySelector('.sum-tri, .sum-duo')).toBeNull();
      expect(row).toHaveClass('trio-row');
      expect(row).not.toHaveClass('trio');
      expect(row.querySelectorAll('.sum-pair .sprite')).toHaveLength(3);
      expect(row.querySelectorAll('.sum-pair .sum-link')).toHaveLength(2);
      expect(row.querySelector('.sum-syn-tag')).toHaveTextContent('Core');
      expect(row.querySelector('.sum-syn-title')).toHaveTextContent('Drago / Acciaio / Folletto');
      // Chi para cosa: non a vista (è nel tooltip del core), ma letto ai lettori di schermo come col triangolo
      expect(row.querySelector('.sum-syn-text')).toBeNull();
      expect(row).toHaveAccessibleName('Core Drago / Acciaio / Folletto');
      expect(row).toHaveAccessibleDescription('Garchomp para Fuoco a Scizor, Scizor para Acciaio a Iron Valiant, Iron Valiant para Drago a Garchomp Clic: vai a Ruoli e Bonus');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.skip('Sinergie: due core a tre affiancati (solo triangolo e titolo); nel Riassunto ricco ognuno intero con chi para cosa', () => {
    italianNames();
    const second: Core = { ...trio, members: ['Pelipper', 'Ferrothorn', 'Heatran'] };
    mount({ summary: summaryOf({ typeRule: 'oneType', cores: [trio, second] }) });
    expect(section('Sinergie').querySelector('.sum-duo')).not.toBeNull();
    cleanup();
    mount({ density: 'roomy', summary: summaryOf({ typeRule: 'oneType', cores: [trio, second] }) });
    expect(section('Sinergie').querySelector('.sum-duo')).toBeNull();
    expect(section('Sinergie').querySelectorAll('.sum-tri-row.roomy .sum-cover')).toHaveLength(2);
  });

  it.skip('Sinergie: cruscotto basso su uno schermo alto, il triangolo resta', () => {
    italianNames();
    mount({ density: 'tight', summary: summaryOf({ typeRule: 'oneType', cores: [trio] }) });
    expect(within(section('Sinergie')).getByRole('button').querySelector('.sum-tri')).not.toBeNull();
  });

  it.skip('Sinergie: il core da 2 (senza core da 3) è una riga a due sprite con etichetta, titolo e frase; i pivot non compaiono', () => {
    italianNames();
    mount({ summary: summaryOf({ typeRule: 'oneType', cores: [pair], links: [pivotLink] }) });
    const rows = within(section('Sinergie')).getAllByRole('button');
    expect(rows).toHaveLength(1);
    const [core] = rows;
    expect(core.querySelector('.sum-syn-tag')).toHaveTextContent('Core');
    expect(core.querySelector('.sum-syn-title')).toHaveTextContent('Acqua-Volante / Erba-Acciaio');
    expect(core.querySelectorAll('.sum-pair .sprite')).toHaveLength(2);
    expect(core.querySelector('.sum-syn-text')).toHaveTextContent('Pelipper para Fuoco e Lotta, Ferrothorn para Elettro e Roccia');
    expect(section('Sinergie')).not.toHaveTextContent('Giro di U-turn');
  });

  it.skip('Sinergie: il core da 2 ha il tooltip del core come quello da 3 (chi para cosa), al passaggio e col fuoco da tastiera', async () => {
    italianNames();
    const user = userEvent.setup();
    mount({ summary: summaryOf({ typeRule: 'oneType', cores: [pair] }) });
    const core = within(section('Sinergie')).getByRole('button');
    // Niente tooltip del browser sulle sprite: il tooltip del core dice già chi è
    expect(core.querySelector('.sum-pair-mon')).not.toHaveAttribute('title');
    expect(core.querySelector('.sum-pair-mon')).not.toHaveAttribute('data-hint');
    expect(core).toHaveAccessibleDescription(/Pelipper para Fuoco e Lotta, Ferrothorn para Elettro e Roccia/);
    await user.hover(core);
    const tip = await screen.findByText('Acqua-Volante / Erba-Acciaio', { selector: '.tip-head .tip-title' });
    // Lo stesso tooltip del core a tre (CoreTip): larghezza L, una riga per lato (chi para, col suo nome)
    expect(tip.closest('.ftip')).toHaveClass('tip-w-l');
    expect([...new Set([...tip.closest('.ftip')!.querySelectorAll('.core-tip-rows .tip-row-title')].map(b => b.textContent))]).toEqual(['Pelipper', 'Ferrothorn']);
    expect(tip.closest('.ftip')!.querySelector('.ftip-go')).toHaveTextContent('Clic: vai a Ruoli e Bonus');
    await user.unhover(core);
    await user.tab();
    await act(async () => { core.focus(); });
    expect(await screen.findByText('Acqua-Volante / Erba-Acciaio', { selector: '.tip-head .tip-title' })).toBeInTheDocument();
  });

  it.skip('Sinergie: tutti i core, prima il triangolo e poi la coppia (riga piccola); poi i legami nel loro ordine, senza pivot; clic: core a Bonus/Malus, legami a Ruoli', async () => {
    italianNames();
    const user = userEvent.setup();
    const { onView } = mount({ summary: summaryOf({ typeRule: 'oneType', cores: [pair, trio], links: [pivotLink, wishLink] }) });
    const rows = within(section('Sinergie')).getAllByRole('button');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveClass('trio');
    expect(rows[1]).not.toHaveClass('trio');
    expect(rows[1].querySelector('.sum-syn-tag')).toHaveTextContent('Core');
    expect(rows[1].querySelectorAll('.sum-pair-mon')).toHaveLength(2);
    expect(rows[2].querySelector('.sum-syn-tag')).toHaveTextContent('Desiderio');
    for (const row of rows) await user.click(row);
    expect(onView.mock.calls.map(c => c[0])).toEqual(['bonusMalus', 'bonusMalus', 'roles']);
  });

  it('Sinergie vuote: una frase attenuata', () => {
    mount();
    expect(section('Sinergie')).toHaveTextContent(/^SinergieNessuna sinergia: ognuno lavora da solo$/);
    expect(within(section('Sinergie')).queryByRole('button')).toBeNull();
  });

  it.skip('Sinergie in inglese: nomi dei tipi e frasi', () => {
    render(<LangProvider lang="en"><OverviewDashboard data={sample()} summary={summaryOf({ typeRule: 'oneType', cores: [trio], links: [pivotLink] })} members={6} onView={vi.fn()} density="normal" /></LangProvider>);
    const syn = within(screen.getByRole('region', { name: 'Summary' })).getByRole('heading', { name: 'Synergies' }).closest<HTMLElement>('.sum-sec')!;
    const [core, ...rest] = within(syn).getAllByRole('button');
    expect(rest).toHaveLength(0);
    expect(core.querySelector('.sum-syn-title')).toHaveTextContent('Dragon / Steel / Fairy');
    expect(core).toHaveAccessibleDescription('Garchomp blocks Fire for Scizor, Scizor blocks Steel for Iron Valiant, Iron Valiant blocks Dragon for Garchomp Click: go to Roles & Bonus');
  });

  it('ricco (team ridotto): sprite più grandi nelle righe', () => {
    mount({ density: 'roomy' });
    expect(region().querySelector('.sum-line .sum-plinth .sprite')).toHaveAttribute('width', '44');
    cleanup();
    mount();
    expect(region().querySelector('.sum-line .sum-plinth .sprite')).toHaveAttribute('width', '34');
  });
});

/** ResizeObserver finto: si tengono le callback per lanciarle a mano. */
function stubObservers() {
  const callbacks: (() => void)[] = [];
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: () => void) { callbacks.push(cb); }
    observe() {}
    disconnect() {}
  });
  return () => act(() => { for (const cb of [...callbacks]) cb(); });
}

/** Altezza di ogni elemento (clientHeight) presa da una variabile. */
function stubHeight() {
  const size = { height: 0 };
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => size.height);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => (size.height ? 500 : 0));
  return size;
}

const rect = (top: number, height: number) =>
  ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON() {} }) as DOMRect;

/**
 * Layout finto: per sezione l'altezza del contenitore .dash-fit e quella di ogni voce [data-fit], una sotto l'altra;
 * il "+N" ([data-fit-more]) dopo l'ultima voce, o sulla sua stessa riga con `inline`.
 */
function stubLayout(sizes: Record<string, { box: number; item: number; inline?: boolean }>, visible = () => true) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    // Scheda nascosta (display: none): tutto a zero
    if (!visible()) return rect(0, 0);
    const box = this.closest('.dash-fit');
    const card = box?.closest('.dash-card');
    const size = card && Object.entries(sizes).find(([name]) => card.classList.contains(name))?.[1];
    if (!box || !size) return rect(0, 0);
    if (this === box) return rect(0, size.box);
    const items = [...box.querySelectorAll('[data-fit], [data-fit-more], [data-fit-sub]')];
    let index = items.indexOf(this);
    if (index > 0 && size.inline && this.hasAttribute('data-fit-more')) index--;
    return index < 0 ? rect(0, 0) : rect(0, (index + 1) * size.item);
  });
}

/**
 * Layout finto delle righe a misura del Riassunto (.sum-fit, alto 20px): le prime `fits(mostrate)` voci stanno nella riga,
 * le altre vanno a capo; il "+N" sta nella riga, o va a capo con `moreWraps` quando le voci mostrate sono già `fits`.
 */
function stubSumFit(fits: (shown: number) => number, moreWraps = false) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const box = this.closest('.sum-fit');
    if (!box) return rect(0, 0);
    if (this === box) return rect(0, 20);
    const items = [...box.querySelectorAll('[data-fit]')];
    const room = fits(items.length);
    if (this.hasAttribute('data-fit-more')) return rect(0, moreWraps && items.length >= room ? 40 : 20);
    const index = items.indexOf(this);
    return index < 0 ? rect(0, 0) : rect(0, index < room ? 20 : 40);
  });
}

describe('Cruscotto: misure', () => {
  afterEach(() => {
    initGameNames(null);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("team aperto: densità dall'altezza (ampia e ricca da RICH_FROM, come 1920×1080); una misura a 0 (scheda nascosta) non la cambia", () => {
    const fire = stubObservers();
    const size = stubHeight();
    size.height = 700;
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} onView={vi.fn()} />);
    const dash = document.querySelector('.dash')!;
    expect(dash).toHaveAttribute('data-density', 'roomy');
    expect(dash).toHaveClass('rich');
    size.height = RICH_FROM - 1;
    fire();
    expect(dash).toHaveAttribute('data-density', 'normal');
    size.height = 300;
    fire();
    expect(dash).toHaveAttribute('data-density', 'tight');
    size.height = 0;
    fire();
    expect(dash).toHaveAttribute('data-density', 'tight');
  });

  it('team ridotto: sempre ampio, a ogni altezza', () => {
    const fire = stubObservers();
    const size = stubHeight();
    size.height = 300;
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} onView={vi.fn()} teamCollapsed />);
    const dash = document.querySelector('.dash')!;
    expect(dash).toHaveAttribute('data-density', 'roomy');
    size.height = 1500;
    fire();
    expect(dash).toHaveAttribute('data-density', 'roomy');
  });

  it('Riassunto ricco solo se abbastanza alto (RICH_FROM), altrimenti compatto', () => {
    const fire = stubObservers();
    const size = stubHeight();
    size.height = RICH_FROM;
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} onView={vi.fn()} teamCollapsed />);
    const dash = document.querySelector('.dash')!;
    expect(dash).toHaveClass('rich');
    expect(dash.querySelector('.sum-line .sum-plinth .sprite')).toHaveAttribute('width', '44');
    size.height = RICH_FROM - 1;
    fire();
    expect(dash).not.toHaveClass('rich');
    expect(dash).toHaveAttribute('data-density', 'roomy');
    expect(dash.querySelector('.sum-line .sum-plinth .sprite')).toHaveAttribute('width', '34');
    cleanup();
    // Team aperto: ricco solo da RICH_FROM
    size.height = RICH_FROM - 1;
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} onView={vi.fn()} />);
    expect(document.querySelector('.dash')).not.toHaveClass('rich');
  });

  it('una misura a 0×0 non rimette tutte le voci: resta l\'ultimo "+N"', () => {
    const fire = stubObservers();
    const size = stubHeight();
    size.height = 400;
    stubLayout({ 'dash-roles': { box: 75, item: 30 } }, () => size.height > 0);
    mount({ density: 'tight', data: sample({ roles: essentialsOnly }) });
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    expect(within(roles).getByText('+3')).toBeInTheDocument();
    size.height = 0;
    fire();
    expect(within(roles).getByText('+3')).toBeInTheDocument();
  });

  it('Ruoli: i ruoli che non stanno vanno nel "+N" a fine fascia', () => {
    stubLayout({ 'dash-roles': { box: 75, item: 30 } });
    mount({ density: 'tight', data: sample({ roles: essentialsOnly }) });
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    // Ne stanno 2 su 4, ma il "+N" vuole il suo posto: 1 ruolo e "+3" in fondo
    const essential = within(roleBand(roles, 'Essenziali')).getAllByRole('listitem');
    expect(essential).toHaveLength(2);
    expect(essential[1]).toHaveTextContent('+3');
    expect(essential[1]).toHaveClass('more');
    // I ruoli nascosti per nome nel fumetto dell'app e ai lettori di schermo
    expect(essential[1].getAttribute('data-hint')).toMatch(/^Altri 3 ruoli: /);
    expect(essential[1].querySelector('.visually-hidden')).toHaveTextContent(/^Altri 3 ruoli: .+\(coperto da Great Tusk\)$/);
    expect(essential[1].querySelector('[aria-hidden="true"]')).toHaveTextContent(/^[+]3$/);
    expect(roles.querySelectorAll('.more')).toHaveLength(1);
  });

  it('Ruoli (regressione 2K): si misura tutta la card, una fascia piena non taglia mentre le altre hanno spazio', () => {
    // Una voce essenziale e otto importanti: 9 righe in una card da 9 righe stanno tutte.
    // Con le fasce alte uguali la fascia piena finiva in un "+N" accanto a una fascia quasi vuota.
    stubLayout({ 'dash-roles': { box: 270, item: 30 } });
    const many = (['screens', 'dot', 'disruptor', 'phazer', 'support', 'speedControl', 'itemRemoval'] as const).map(need => ({ need, level: 'important' as const, covered: false, owners: [], soft: false }));
    const chips: DashboardData['roles']['chips'] = [
      { need: 'hazards', level: 'essential', covered: true, owners: ['Great Tusk'], soft: false },
      { need: 'pivot', level: 'important', covered: true, owners: ['Corviknight'], soft: false },
      ...many,
    ];
    mount({ density: 'normal', data: sample({ roles: { chips, members: ['Great Tusk', 'Corviknight'], value: '2/9' } }) });
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    expect(roles.querySelector('.more')).toBeNull();
    expect(within(roleBand(roles, 'Importanti')).getAllByRole('listitem')).toHaveLength(8);
  });

  it('Ruoli: se manca spazio cedono prima le ultime fasce, ognuna col suo "+N" ma sempre col suo primo ruolo', () => {
    stubLayout({ 'dash-roles': { box: 150, item: 30 } });
    mount({ density: 'tight', data: sample({ roles: manyRoles }) });
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    // 5 posti: il primo ruolo di ogni fascia è garantito (mai il "+N" da solo), poi gli essenziali
    const essential = within(roleBand(roles, 'Essenziali')).getAllByRole('listitem');
    expect(essential).toHaveLength(3);
    expect(essential[2].querySelector('.more-n')).toHaveTextContent('+2', { normalizeWhitespace: true });
    const important = within(roleBand(roles, 'Importanti')).getAllByRole('listitem');
    expect(important).toHaveLength(2);
    // Il primo è la pillola normale del ruolo (un mancante), poi il "+1" sulla stessa riga
    expect(important[0]).toHaveClass('dash-role', 'bad');
    expect(important[0].closest('ul')).toHaveClass('one');
    expect(important[1].querySelector('.more-n')).toHaveTextContent('+1', { normalizeWhitespace: true });
    // I nomi nel fumetto e ai lettori di schermo; si raggiunge con le frecce
    expect(important[1].getAttribute('data-hint')).toMatch(/^Un altro ruolo: .+ \(mancante\)$/);
    expect(important[1]).toHaveAttribute('data-nav');
  });

  it('Ruoli: fascia senza posto con ruoli coperti: un ruolo e "+N", coperti e mancanti nel fumetto', () => {
    stubLayout({ 'dash-roles': { box: 150, item: 30 } });
    const roles = { ...manyRoles, chips: [...manyRoles.chips, { need: 'speedControl' as const, level: 'important' as const, covered: true, owners: ['Great Tusk'], soft: false }]
      .map(c => (c.level === 'important' && c.need !== 'speedControl' ? { ...c, soft: true } : c)) };
    mount({ density: 'tight', data: sample({ roles }) });
    const important = within(roleBand(screen.getByRole('region', { name: 'Ruoli' }), 'Importanti')).getAllByRole('listitem');
    expect(important).toHaveLength(2);
    expect(important[1].querySelector('.more-n')).toHaveTextContent('+2', { normalizeWhitespace: true });
    expect(important[1].getAttribute('data-hint')).toMatch(/coperto da Great Tusk/);
    expect(important[1].getAttribute('data-hint')).toMatch(/\(mancante\)/);
  });

  it('Ruoli: un contenitore che si stringe dopo il taglio non fa rimostrare tutto (niente rimbalzi)', () => {
    const fire = stubObservers();
    const size = stubHeight();
    size.height = 400;
    stubLayout({ 'dash-roles': { box: 75, item: 30 } });
    mount({ density: 'tight', data: sample({ roles: essentialsOnly }) });
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    expect(within(roles).getByText('+3')).toBeInTheDocument();
    // Il ResizeObserver vero misura appena osserva
    fire();
    expect(within(roles).getByText('+3')).toBeInTheDocument();
    // Fasce alte quanto il contenuto: dopo il taglio si stringono. Non si devono rimettere tutte le voci per rimisurare
    const added: Node[] = [];
    const watch = new MutationObserver(records => records.forEach(r => added.push(...r.addedNodes)));
    watch.observe(roles, { childList: true, subtree: true });
    size.height = 300;
    fire();
    watch.takeRecords().forEach(r => added.push(...r.addedNodes));
    watch.disconnect();
    expect(added.filter(n => n instanceof HTMLElement && n.matches('[data-fit]'))).toHaveLength(0);
    expect(within(roles).getByText('+3')).toBeInTheDocument();
    // Se cresce, si rimisura da capo
    size.height = 500;
    fire();
    expect(within(roles).getByText('+3')).toBeInTheDocument();
  });

  it('Riassunto: il nome di una riga a pezzi separati da virgole (niente "PelipperPioggia" né freccia)', () => {
    mount({ summary: summaryOf({ conditions: [
      { member: 'Pelipper', label: 'Pioggia', key: 'rain', users: [{ name: 'Barraskewda', via: 'Swift Swim' }], via: 'Drizzle', item: '' },
    ] }) });
    const region = screen.getByRole('region', { name: 'Riassunto' });
    expect(within(region).getByRole('button', { name: /^Pelipper, Pioggia, aiuta Barraskewda · / })).toBeInTheDocument();
  });

  it('Riassunto: le righe di una sezione che non stanno vanno nel "+N" (al singolare per una)', () => {
    stubSumFit(() => 1);
    mount({ summary: summaryOf({ conditions: [
      { member: 'Pelipper', label: 'Pioggia', key: 'rain', users: [], via: 'Drizzle', item: '' },
      { member: 'Indeedee', label: 'Campo Psichico', key: 'psychicterrain', users: [], via: 'Psychic Surge', item: '' },
    ] }) });
    const weather = within(screen.getByRole('region', { name: 'Riassunto' })).getByRole('heading', { name: 'Meteo e campi' }).closest<HTMLElement>('.sum-sec')!;
    expect(within(weather).getAllByRole('button')).toHaveLength(1);
    expect(weather.querySelector('.sum-more .visually-hidden')).toHaveTextContent(/^Un altro che prepara il campo$/);
  });

  it.skip('Riassunto: le sinergie che non stanno vanno nel "+N" verde, col tooltip DreamDex che le mostra', async () => {
    const user = userEvent.setup();
    italianNames();
    stubSumFit(() => 2);
    const links: TeamLink[] = [
      pivotLink, wishLink,
      { kind: 'batonpass', from: ['Hatterene'], to: ['Iron Valiant'], move: 'Baton Pass' },
      { kind: 'phazer', from: ['Landorus-Therian'], to: ['Skarmory'], move: 'Whirlwind' },
    ];
    mount({ summary: summaryOf({ typeRule: 'oneType', cores: [trio, pair], links }) });
    const syn = within(screen.getByRole('region', { name: 'Riassunto' })).getByRole('heading', { name: 'Sinergie' }).closest<HTMLElement>('.sum-sec')!;
    expect(within(syn).getAllByRole('button')).toHaveLength(2);
    const more = syn.querySelector('.sum-more')!;
    // Il core da 3 e la coppia in riga (niente pivot), Desiderio, Baton Pass e le trappole nel "+N"
    expect(more).toHaveTextContent('+3');
    expect(more.querySelector('.visually-hidden')!.textContent).toMatch(/^Altre 3 sinergie: .*Baton Pass Passaggio con Baton Pass: Hatterene fa entrare Iron Valiant senza perdere i vantaggi; /);
    // Dopo la lista nell'ordine di lettura; niente tooltip del browser, quello DreamDex al passaggio
    expect(syn.querySelector('.sum-lines')!.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(more).not.toHaveAttribute('title');
    expect(syn.querySelector('.sum-sec-more')).toHaveClass('tipped');
    await user.hover(syn.querySelector('.sum-sec-more')!);
    const tip = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.syn-more'); if (!el) throw new Error('no tip'); return el; });
    expect(tip).toHaveTextContent('Altre 3 sinergie');
    // Una sezione per sinergia, etichettata col genere e il titolo; righe con la sprite da 40, mai la catena di sprite
    // piccole, la frase sotto il primo membro (non un paragrafo)
    expect(tip.querySelectorAll('.tip-sec')).toHaveLength(3);
    expect(tip.querySelectorAll('.tip-sec-label')[1]).toHaveTextContent(/^Baton Pass · /);
    expect(tip.querySelectorAll('.tip-row .sprite').length).toBeGreaterThanOrEqual(3);
    tip.querySelectorAll('.tip-row .sprite').forEach(s => expect(s).toHaveAttribute('width', '40'));
    expect(tip.querySelector('.sum-link, p')).toBeNull();
    expect(tip).toHaveTextContent('Hatterene fa entrare Iron Valiant');
  });

  it('Ruoli: le fasce non si stirano (CSS): compatte in alto, alte quanto il contenuto', () => {
    const css = readFileSync(resolve(__dirname, '../../src/styles/analysis.css'), 'utf8');
    const rule = (selector: string) => css.split(/\r?\n/).find(line => line.startsWith(selector + ' {')) ?? '';
    expect(rule('.dash-role-band')).toMatch(/flex: none/);
    expect(rule('.dash-role-bands, .dash-role-bands.dash-fit')).toMatch(/flex: 0 1 auto/);
  });

  it('tablet (CSS): le Sinergie alte quanto il contenuto, nessuna nascosta (niente altezza fissa della lista)', () => {
    const css = readFileSync(resolve(__dirname, '../../src/styles/phone-analysis.css'), 'utf8');
    const block = css.slice(css.indexOf('Tablet: la pagina scorre, il Riassunto'));
    expect(block).toMatch(/@media \(min-width: 600px\) and \(max-width: 1099px\) \{\s*\.dash-summary \.sum-syn-sec \.sum-lines, [^{]+\{ height: auto; container-type: normal; \}/);
  });

  it('Ruoli: se il "+N" sta sulla stessa riga non si toglie nessun ruolo', () => {
    stubLayout({ 'dash-roles': { box: 75, item: 30, inline: true } });
    mount({ density: 'tight', data: sample({ roles: essentialsOnly }) });
    const essential = within(roleBand(screen.getByRole('region', { name: 'Ruoli' }), 'Essenziali')).getAllByRole('listitem');
    expect(essential).toHaveLength(3);
    expect(essential[2]).toHaveTextContent('+2');
  });

});

describe('Copertura › schede Tipi e Meta', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const cov = () => screen.getByRole('region', { name: 'Copertura' });
  const toMeta = async (user: ReturnType<typeof userEvent.setup>) => user.click(within(cov()).getByRole('tab', { name: /^Meta/ }));
  const tiles = () => [...cov().querySelectorAll<HTMLElement>('.cov-tile:not(.more)')];
  const tile = (name: RegExp) => tiles().find(el => name.test(el.getAttribute('aria-label')!))!;

  it('si apre su Tipi; Meta ha il numero delle minacce senza check; niente carta a parte', async () => {
    const user = userEvent.setup();
    mount();
    expect(within(cov()).getByRole('tab', { name: 'Tipi' })).toHaveAttribute('aria-selected', 'true');
    expect(within(cov()).getByRole('tab', { name: /^Meta/ })).toHaveTextContent('Meta3');
    // Per i lettori di schermo numero e parola separati: niente "Meta3"
    expect(within(cov()).getByRole('tab', { name: 'Meta, 3 minacce senza check' })).toBeInTheDocument();
    expect(cov().querySelectorAll('thead .dash-type')).toHaveLength(18);
    expect(screen.queryByRole('region', { name: 'Minacce del meta' })).toBeNull();
    await toMeta(user);
    expect(within(cov()).getByRole('tab', { name: /^Meta/ })).toHaveAttribute('aria-selected', 'true');
    expect(cov()).toHaveTextContent('3 senza check · 4 con un solo check');
  });

  it('col dito un tocco apre il tooltip (data-tap-tip) di ciò che al clic non fa niente: caselle della Copertura, barre e sprite della Velocità, pillole dei Ruoli', () => {
    const { container } = renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} onView={vi.fn()} density="normal" />);
    for (const sel of ['td.dash-cell', '.dash-lane', '.dash-lane-sprite', 'li.dash-role:not(.more)']) {
      const els = container.querySelectorAll(sel);
      expect(els.length, sel).toBeGreaterThan(0);
      els.forEach(el => expect(el, sel).toHaveAttribute('data-tap-tip'));
    }
  });

  it('cruscotto alto (ricco): Tipi e Meta insieme, senza schede; in testata i numeri di tutti e due; i link aprono la Coverage tipi', async () => {
    const user = userEvent.setup();
    const { onView } = mount({ density: 'roomy' });
    await user.click(within(cov()).getByRole('button', { name: 'Difesa' }));
    expect(onView).toHaveBeenLastCalledWith('defense', 'coverageTypes');
    await user.click(within(cov()).getByRole('button', { name: 'Offesa' }));
    expect(onView).toHaveBeenLastCalledWith('strength', 'types');
    expect(within(cov()).queryByRole('tablist')).toBeNull();
    expect(within(cov()).getByRole('table')).toBeInTheDocument();
    expect(tiles().length).toBeGreaterThan(0);
    expect(cov()).toHaveTextContent(/offesa · .* difesa · 3 senza check · 4 con un solo check/);
  });

  it('team con meno di 6: il numero senza check in testata è neutro come quello della scheda Meta; con 6 è rosso', async () => {
    const user = userEvent.setup();
    const head = () => [...cov().querySelectorAll('b')].find(b => b.textContent === '3')!;
    mount({ members: 5 });
    await toMeta(user);
    expect(head()).not.toHaveClass('bad');
    expect(cov().querySelector('.dash-tab-n')).toHaveClass('minor');
    cleanup();
    mount();
    await toMeta(user);
    expect(head()).toHaveClass('bad');
  });

  it('una sola minaccia senza check: "1 minaccia" al singolare; sul portatile stretto la testata dice "con 1 check"', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1100px) and (max-width: 1279px)', media: query, addEventListener() {}, removeEventListener() {} }));
    try {
      mount({ data: sample({ threats: { pods: [], list: THREATS.slice(2), total: 20, available: true, metaOff: false } }) });
      expect(within(cov()).getByRole('tab', { name: 'Meta, 1 minaccia senza check' })).toBeInTheDocument();
      await toMeta(user);
      expect(cov()).toHaveTextContent('1 senza check · 4 con 1 check');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('tipi tutti verdi (Offesa e Difesa) e il meta: si apre su Meta; dopo un clic resta la scelta del giocatore', async () => {
    const user = userEvent.setup();
    const green = sample();
    green.coverage = { ...green.coverage, cells: green.coverage.cells.map(cell => ({ ...cell, offense: 'ok' as const, defense: 'ok' as const })) };
    mount({ data: green });
    expect(within(cov()).getByRole('tab', { name: /^Meta/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(cov()).queryByRole('table')).toBeNull();
    await user.click(within(cov()).getByRole('tab', { name: 'Tipi' }));
    expect(within(cov()).getByRole('tab', { name: 'Tipi' })).toHaveAttribute('aria-selected', 'true');
    // Tutti verdi: una riga sola al posto delle 36 caselle; la griglia a richiesta
    expect(within(cov()).queryByRole('table')).toBeNull();
    expect(cov()).toHaveTextContent('Tutti i 18 tipi coperti in attacco e in difesa');
    await user.click(within(cov()).getByRole('button', { name: 'Mostra la griglia' }));
    expect(cov().querySelectorAll('thead .dash-type')).toHaveLength(18);
    cleanup();
    // Tipi tutti verdi ma senza meta: niente schede, la riga sola (la tabella col pulsante)
    mount({ data: { ...green, threats: { pods: [], list: [], total: 0, available: false, metaOff: true } } });
    expect(within(cov()).queryByRole('table')).toBeNull();
    await user.click(within(cov()).getByRole('button', { name: 'Mostra la griglia' }));
    expect(within(cov()).getByRole('table')).toBeInTheDocument();
  });

  it('Meta: solo le minacce problematiche come piastrelle, rosse senza check e gialle con un solo check; scudo e spada nel colore del lato', async () => {
    const user = userEvent.setup();
    mount();
    await toMeta(user);
    expect(within(cov()).queryByRole('table')).toBeNull();
    // Il nome come sulle carte: la specie e accanto la forma piccola (Ogerpon WELLSPRING) o il segno della Mega
    expect(tiles().map(el => el.querySelector('.cov-name')!.textContent)).toEqual(['Raging Bolt', 'Tapu Koko', 'Diancie', 'Zamazenta', 'OgerponWellspring', 'Latios', 'Kyurem']);
    expect(tile(/^Diancie-Mega/).querySelector('.cov-name .mega-mark')).not.toBeNull();
    expect(tile(/^Ogerpon-Wellspring/).querySelector('.cov-name .pick-forme')).toHaveTextContent('Wellspring');
    // L'uso nel meta nell'angolo, solo a vista (il nome accessibile lo dice già)
    expect(tile(/^Raging Bolt/).querySelector('.cov-pct')).toHaveTextContent('17%');
    expect(tile(/^Raging Bolt/).querySelector('.cov-pct')).toHaveAttribute('aria-hidden', 'true');
    expect(tile(/^Raging Bolt/)).toHaveClass('open');
    expect(tile(/^Zamazenta/)).toHaveClass('thin');
    expect([...tile(/^Raging Bolt/).querySelectorAll('.cov-side')].map(el => el.className)).toEqual(['cov-side bad', 'cov-side ok']);
    expect([...tile(/^Zamazenta/).querySelectorAll('.cov-side')].map(el => el.className)).toEqual(['cov-side ok', 'cov-side minor']);
    expect(tile(/^Zamazenta/)).toHaveAttribute('aria-label', 'Zamazenta, un solo check: Difesa: Lo gestiscono 2 o più membri. Offesa: Lo manda KO solo Iron Valiant. 14,8% nel meta');
  });

  it('più minacce di quante ne stanno (7 senza misura): le prime 6 e "+N"', async () => {
    const user = userEvent.setup();
    const list = Array.from({ length: 10 }, (_, i) => ({ species: `Mon${i}`, usage: 0.1, status: 'thin' as const, side: 'defense' as const, reasons: [{ side: 'defense' as const, by: ['Toxapex'] }] }));
    mount({ data: sample({ threats: { pods: [], list, total: 20, available: true, metaOff: false } }) });
    await toMeta(user);
    expect(tiles()).toHaveLength(6);
    const more = cov().querySelector<HTMLElement>('.cov-tile.more')!;
    expect(more).toHaveTextContent('+4');
    expect(more).toHaveAttribute('aria-label', 'Altre 4 minacce: Mon6 (un solo check), Mon7 (un solo check), Mon8 (un solo check), Mon9 (un solo check)');
  });

  it('tooltip col fuoco: i due lati (prima quello che il clic apre) e dove porta il clic', async () => {
    const user = userEvent.setup();
    mount();
    await toMeta(user);
    const zama = tile(/^Zamazenta/);
    await user.tab();
    await act(async () => { zama.focus(); });
    const tip = await screen.findByText(/Lo manda KO solo Iron Valiant/, { selector: '.thr-tip li' }, { timeout: 1000 });
    const ftip = tip.closest('.ftip')!;
    // Lo stesso tooltip di ogni minaccia (ThreatTip): la sprite e il nome in testata, sotto lo stato, larghezza M
    expect(ftip).toHaveClass('tip-w-m');
    expect(ftip.querySelector('.tip-head.has-sprite')).toHaveTextContent('Zamazenta');
    expect(ftip.querySelector('.tip-sub')).toHaveTextContent('Minaccia con un solo check');
    // I due lati, prima quello che il clic apre, ognuno con lo scudo o la spada
    expect([...tip.closest('ul')!.querySelectorAll('li')].map(li => li.textContent)).toEqual(['Offesa Lo manda KO solo Iron Valiant', 'Difesa Lo gestiscono 2 o più membri']);
    expect([...tip.closest('ul')!.querySelectorAll('li')].map(li => li.className)).toEqual(['thin', 'ok']);
    expect(tip.querySelector('.icon')).not.toBeNull();
    // L'uso nel meta a destra della testata: il numero, sotto la parola che lo spiega
    expect(ftip.querySelector('.tip-num')).toHaveTextContent('14,8%');
    expect(ftip.querySelector('.tip-qual')).toHaveTextContent('nel meta');
    // In fondo dove porta il clic sulla piastrella (TipGo)
    expect(ftip.querySelector('.ftip-go')).toHaveTextContent('Clic: vai a Offesa › Coverage meta');
    expect(tile(/^Raging Bolt/)).toHaveAccessibleDescription('Clic: vai a Difesa › Coverage meta');
  });

  it('clic: la Coverage meta del lato non coperto (Difesa se lo sono tutti e due) con la minaccia accesa; i link vanno alla Coverage meta', async () => {
    const user = userEvent.setup();
    const both = { species: 'Darkrai', usage: 0.12, status: 'open' as const, side: 'offense' as const, reasons: [{ side: 'offense' as const, by: [] }, { side: 'defense' as const, by: ['Toxapex'] }] };
    const { onView } = mount({ data: sample({ threats: { pods: [], list: [both, ...THREATS], total: 20, available: true, metaOff: false } }) });
    await user.click(within(cov()).getByRole('button', { name: 'Difesa' }));
    expect(onView).toHaveBeenLastCalledWith('defense', 'coverageTypes');
    await toMeta(user);
    await user.click(tile(/^Raging Bolt/));
    expect(onView).toHaveBeenLastCalledWith('defense', 'coverageMeta', { kind: 'threat', side: 'defense', species: 'Raging Bolt' });
    await user.click(tile(/^Zamazenta/));
    expect(onView).toHaveBeenLastCalledWith('strength', 'coverageMeta', { kind: 'threat', side: 'offense', species: 'Zamazenta' });
    await user.click(tile(/^Darkrai/));
    expect(onView).toHaveBeenLastCalledWith('defense', 'coverageMeta', { kind: 'threat', side: 'defense', species: 'Darkrai' });
    await user.click(within(cov()).getByRole('button', { name: 'Offesa' }));
    expect(onView).toHaveBeenLastCalledWith('strength', 'coverageMeta');
  });

  it('nessuna minaccia: Meta mostra il segno verde, senza numero; meta spento o senza statistiche: niente schede', async () => {
    const user = userEvent.setup();
    const { unmount } = mount({ data: sample({ threats: { pods: [], list: [], total: 20, available: true, metaOff: false } }) });
    expect(within(cov()).getByRole('tab', { name: 'Meta' })).toHaveTextContent(/^Meta$/);
    await toMeta(user);
    expect(cov()).toHaveTextContent('Nessuna minaccia del meta senza check');
    expect(tiles()).toHaveLength(0);
    unmount();
    mount({ data: sample({ threats: { pods: [], list: [], total: 0, available: false, metaOff: true } }) });
    expect(within(cov()).queryByRole('tab')).toBeNull();
  });
});

describe('Riassunto: la riga Bonus/Malus', () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const bonusMalus = { net: 6, pieces: [
    { key: 'coreTrio', name: '2 core', points: 6, kind: 'bonus' as const },
    { key: 'weakMember', name: 'Peso morto', points: -1, kind: 'malus' as const },
    { key: 'conditionUsed', name: 'Clima sfruttato', points: 1, kind: 'bonus' as const },
  ] };
  /** Layout finto: il corpo del Riassunto alto `body`, ogni contenuto finisce a `content` px; la riga delle voci alta 18. */
  function stubSummary(body: number, content: number) {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('sum-body')) return rect(0, body);
      if (this.classList.contains('sum-bm-list') || this.closest('.sum-bm-list')) return rect(0, 18);
      if (this.closest('.sum-body')) return rect(0, content);
      return rect(0, 0);
    });
  }
  const mountBm = () => renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} bonusMalus={bonusMalus} onView={vi.fn()} density="normal" />);

  it('a vista bonus e malus alternati dal più pesante; il malus già in pillola non si ripete nella riga (resta per i lettori di schermo)', () => {
    const pieces = [
      { key: 'coreTrio', name: '2 core', points: 6, kind: 'bonus' as const },
      { key: 'weatherClash', name: 'Scontro di climi', points: -6, kind: 'malus' as const },
      { key: 'conditionUsed', name: 'Clima sfruttato', points: 1, kind: 'bonus' as const },
      { key: 'noAnswer', name: 'Senza risposta', points: -2, kind: 'malus' as const },
    ];
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} bonusMalus={{ net: -1, pieces }} onView={vi.fn()} density="normal" />);
    expect([...document.querySelectorAll('.sum-bm-item')].map(e => e.textContent)).toEqual(['2 core +6', 'Senza risposta −2', 'Clima sfruttato +1']);
    expect(screen.getByRole('button', { name: /^Bonus\/Malus −1/ })).toHaveAccessibleName(/Scontro di climi −6/);
  });

  it('malus pesanti (−4 e oltre) a team completo: una pillola rossa sotto il tipo di team che apre Bonus/Malus; sotto i 6 no', async () => {
    const user = userEvent.setup();
    const onView = vi.fn();
    const heavy = { net: -4, pieces: [{ key: 'weatherClash', name: 'Scontro di climi', points: -6, kind: 'malus' as const }, ...bonusMalus.pieces] };
    const { unmount } = renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} bonusMalus={heavy} onView={onView} density="normal" />);
    const pills = document.querySelectorAll('.sum-alert');
    expect([...pills].map(p => p.textContent)).toEqual(['Scontro di climi−6']);
    await user.click(pills[0] as HTMLElement);
    expect(onView).toHaveBeenCalledWith('bonusMalus');
    unmount();
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={5} bonusMalus={heavy} onView={vi.fn()} density="normal" />);
    expect(document.querySelector('.sum-alert')).toBeNull();
  });

  it('aree deboli a team completo: i loro numeri nelle testate di Copertura e Velocità nel colore del voto (C giallo, D rosso)', () => {
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} weak={{ defense: 'C', speed: 'D' }} onView={vi.fn()} density="normal" />);
    const cov = screen.getByRole('region', { name: 'Copertura' });
    const [off, def] = [...cov.querySelectorAll('.dash-meta b')];
    expect(off).not.toHaveClass('weak-C', 'weak-D');
    expect(def).toHaveClass('weak-C');
    expect(screen.getByRole('region', { name: 'Velocità' }).querySelector('.dash-meta b')).toHaveClass('weak-D');
  });

  it('con posto sotto i core: la riga c\'è, col netto e le voci, e apre Bonus/Malus', async () => {
    stubSummary(400, 300);
    const user = userEvent.setup();
    const onView = vi.fn();
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} bonusMalus={bonusMalus} onView={onView} density="normal" />);
    const row = screen.getByRole('button', { name: 'Bonus/Malus +6: 2 core +6, Peso morto −1, Clima sfruttato +1' });
    expect(row).toHaveTextContent('Bonus/Malus+62 core +6Peso morto −1Clima sfruttato +1');
    await user.click(row);
    expect(onView).toHaveBeenCalledWith('bonusMalus');
  });

  it('anche coi core fino in fondo la riga c\'è (le Sinergie le cedono il posto col loro +N)', () => {
    stubSummary(400, 380);
    mountBm();
    expect(screen.getByRole('button', { name: /^Bonus\/Malus \+6/ })).toBeInTheDocument();
  });

  it('le voci che non stanno: "+N altre" con la parola (non un +N che sembra punti), le voci nascoste nel fumetto', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('sum-body')) return rect(0, 400);
      if (this.classList.contains('sum-bm-list')) return rect(0, 18);
      // Solo la prima voce sta sulla riga; il "+N" ci sta
      if (this.classList.contains('sum-bm-item')) return this === this.parentElement!.firstElementChild ? rect(0, 18) : rect(20, 18);
      if (this.classList.contains('sum-bm-more')) return rect(0, 18);
      if (this.closest('.sum-body')) return rect(0, 300);
      return rect(0, 0);
    });
    mountBm();
    const more = document.querySelector('.sum-bm-more')!;
    // Fra le nascoste c'è un malus: il suo totale in rosso accanto
    expect(more).toHaveTextContent(/^\+2 altre · −1$/);
    expect(more.querySelector('b.bad')).toHaveTextContent('−1');
    expect(more).toHaveClass('more-n');
    expect(more).toHaveAttribute('data-hint', 'Peso morto −1 · Clima sfruttato +1');
    expect(screen.getByRole('button', { name: 'Bonus/Malus +6: 2 core +6, Peso morto −1, Clima sfruttato +1' })).toBeInTheDocument();
  });

  it('senza layout (altezza 0) la riga c\'è lo stesso; senza voci né netto non c\'è', () => {
    mountBm();
    expect(document.querySelector('.sum-bm')).not.toBeNull();
    cleanup();
    renderIt(<OverviewDashboard data={sample()} summary={summaryOf()} members={6} bonusMalus={{ net: 0, pieces: [] }} onView={vi.fn()} density="normal" />);
    expect(document.querySelector('.sum-bm')).toBeNull();
  });
});

describe('Un membro solo: niente allarmi', () => {
  const cov = () => screen.getByRole('region', { name: 'Copertura' });
  it('caselle scoperte e minacce grigie tratteggiate, niente numero rosso; ruoli mancanti tenui; Copertura tenue fino a 3, da 4 come sempre', async () => {
    const user = userEvent.setup();
    const strict = sample({ roles: { ...sample().roles, chips: sample().roles.chips.map(c => ({ ...c, soft: false })) } });
    const { unmount } = mount({ members: 1, data: strict });
    expect(cov().querySelectorAll('.dash-cell.bad, .dash-cell.minor')).toHaveLength(0);
    expect(cov().querySelectorAll('.dash-cell.soft')).toHaveLength(3);
    // Il nome della casella resta quello di sempre (il dettaglio a parole)
    expect(within(cov()).getByRole('cell', { name: /^(Terra|Ground), difesa: scoperto/i })).toHaveClass('soft');
    expect(cov().querySelector('.dash-tab-n')).toBeNull();
    await user.click(within(cov()).getByRole('tab', { name: /^Meta/ }));
    expect(cov().querySelectorAll('.cov-tile.soft:not(.more)')).toHaveLength(THREATS.length);
    expect(cov().querySelectorAll('.cov-side.bad, .cov-side.minor')).toHaveLength(0);
    expect(cov().querySelector('.dash-meta b.bad')).toBeNull();
    const roles = screen.getByRole('region', { name: 'Ruoli' });
    expect(roles.querySelectorAll('.dash-role.bad, .dash-role-row.bad')).toHaveLength(0);
    unmount();
    // Con 2 e 3 membri la Copertura resta tenue, i Ruoli tornano come sempre
    for (const members of [2, 3]) {
      const { unmount: unmountN } = mount({ members, data: strict });
      expect(cov().querySelectorAll('.dash-cell.bad, .dash-cell.minor')).toHaveLength(0);
      expect(cov().querySelector('.dash-tab-n')).toBeNull();
      expect(screen.getByRole('region', { name: 'Ruoli' }).querySelectorAll('.dash-role-row.bad, .dash-role.bad').length).toBeGreaterThan(0);
      unmountN();
    }
    const { unmount: unmount2 } = mount({ members: 4, data: strict });
    expect(cov().querySelectorAll('.dash-cell.bad')).toHaveLength(2);
    expect(cov().querySelector('.dash-tab-n')).toHaveTextContent('3');
    // Sotto i 6 il numero della scheda Meta è neutro (grigio); a team completo rosso
    expect(cov().querySelector('.dash-tab-n')).toHaveClass('minor');
    expect(screen.getByRole('region', { name: 'Ruoli' }).querySelectorAll('.dash-role-row.bad, .dash-role.bad').length).toBeGreaterThan(0);
    unmount2();
    mount({ members: 6, data: strict });
    expect(cov().querySelector('.dash-tab-n')).not.toHaveClass('minor');
    expect(within(cov()).getByRole('tab', { name: /^Meta, 3 minacce/ })).toBeInTheDocument();
  });
});
