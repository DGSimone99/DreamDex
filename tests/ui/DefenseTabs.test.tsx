import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { dmgText } from '../../src/ui/dmgText';

const HOLD = { ohko: 'OHKO', two: '2HKO', three: '3HKO', four: '4HKO+' } as const;
import { AreaView } from '../../src/ui/AreaView';
import { fixtureData } from '../fixtures/data';
import { visibleText } from '../helpers/visibleText';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
const withMeta = () => rateTeam(team, fixtureData, 'it')!;
const noMeta = () => rateTeam(team, { ...fixtureData, ignoreMeta: true }, 'it')!;

describe('Difesa: Generale e guida', () => {
  it('la Difesa si apre su Generale, senza spiegazioni sulla pagina', () => {
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(screen.getByRole('tab', { name: /^Generale/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector('.ad-how')).toBeNull();
    expect(screen.getByRole('tabpanel')).not.toHaveTextContent(/potenza 100/);
  });

  it('Generale: niente tessere sotto la tabella', () => {
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(document.querySelector('.def-tile')).toBeNull();
    expect(within(screen.getByRole('tabpanel')).queryByRole('button', { name: /^(Recupero|Coverage tipi|Coverage meta)/ })).toBeNull();
  });

  it('senza meta: nessuna sezione Coverage meta nella guida', async () => {
    const user = userEvent.setup();
    renderIt(<AreaView rating={noMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('button', { name: 'Come funziona Generale' }));
    expect(within(screen.getByRole('dialog')).queryByRole('tab', { name: 'Coverage meta' })).toBeNull();
  });

  it('il "?" di Coverage tipi apre la pagina unica "Come funziona" coi tre turni; Esc riporta il focus al "?"', async () => {
    const user = userEvent.setup();
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    const help = screen.getByRole('button', { name: 'Come funziona Coverage tipi' });
    await user.click(help);
    const dialog = screen.getByRole('dialog', { name: 'Guida: Difesa' });
    expect(dialog).toHaveTextContent('una volta per turno per tre turni');
    expect(dialog).toHaveTextContent('una mossa come Recover si usa dopo il colpo al primo e al secondo turno (una volta sola Riposo, o qualsiasi cura con uno strumento Choice)');
    expect(dialog).toHaveTextContent('contro i colpi fisici e contro quelli speciali, contati a parte: a vita piena prende 100');
    expect(dialog).toHaveTextContent('dimezzano il danno al primo turno, in tutti e tre con Light Clay');
    expect(dialog).toHaveTextContent('Team Coverage è il punteggio del team su quel tipo');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(help).toHaveFocus();
  });

  it('la scheda Recupero non c\'è più, né nella guida (2026-12-20)', async () => {
    const user = userEvent.setup();
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(screen.queryByRole('tab', { name: /^Recupero/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Come funziona Generale' }));
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Recupero');
  });
});

describe('Difesa: Coverage tipi', () => {
  const openTypes = async (t: TeamSet[] = team) => {
    const user = userEvent.setup();
    const rating = rateTeam(t, fixtureData, 'it')!;
    renderIt(<AreaView rating={rating} area="defense" team={t} analysis={analyzeTeam(t, fixtureData)} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    return { rating, table: within(screen.getByRole('tabpanel')).getByRole('table') };
  };
  const TAG = { ohko: 'OHKO', two: '2HKO', three: '3HKO', four: '4HKO+' } as const;
  const CLS = { ohko: 'hold-ohko', two: 'hold-2', three: 'hold-3', four: 'hold-4' } as const;

  it('Coverage tipi: membri × 18 tipi, in ogni casella il danno del colpo forte sul lato peggiore, colorato per quanti colpi regge', async () => {
    const { rating, table } = await openTypes();
    expect(within(table).getAllByRole('columnheader')).toHaveLength(19); // angolo + 18 tipi, niente colonna Regge
    const typed = rating.defense.typed;
    team.forEach((_, m) => {
      const row = within(table).getAllByRole('row')[m + 1];
      const cells = within(row).getAllByRole('cell');
      typed[m].cells.forEach((cell, i) => {
        // Il numero come nell'Offesa (corsivo, "%" piccolo); soglia e due lati per i lettori di schermo; niente title del browser
        expect(cells[i].querySelector('.ct-num')!.textContent).toBe(`${cell.band !== 'ohko' && cell.pct >= 100 ? 99 : cell.pct}%`);
        expect(cells[i]).toHaveClass(CLS[cell.band]);
        expect(cells[i].querySelector('.visually-hidden')!.textContent!.trim()).toBe(`${TAG[cell.band]} · fisico ${cell.physical}% · speciale ${cell.special}%`);
        expect(cells[i].getAttribute('title')).toBeNull();
      });
      expect(cells).toHaveLength(18);
    });
    // L'etichetta di efficacia in basso a sinistra (non più la seconda riga sotto il %): Great Tusk è debole all'Acqua;
    // Gholdengo resiste all'Erba e non prende Normale né Veleno; niente sui tipi neutri. Ai lettori di schermo per esteso
    const col = (type: string) => rating.defense.coverageTypes.rows.findIndex(r => r.type === type);
    const tusk = within(within(table).getByRole('row', { name: /^Great Tusk/ })).getAllByRole('cell');
    const ghold = within(within(table).getByRole('row', { name: /^Gholdengo/ })).getAllByRole('cell');
    expect(tusk[col('Water')].querySelector('.eff-tag')).toHaveTextContent('×2');
    expect(tusk[col('Water')]).toHaveTextContent('debole ×2');
    expect(ghold[col('Grass')].querySelector('.eff-tag')).toHaveTextContent('×½');
    expect(ghold[col('Grass')]).toHaveTextContent('resiste ×½');
    expect(ghold[col('Normal')].querySelector('.eff-tag')).toHaveTextContent(/^0$/);
    expect(ghold[col('Poison')]).toHaveTextContent('immune');
    expect(tusk[col('Normal')].querySelector('.eff-tag')).toBeNull();
    expect(table.querySelector('.ct-mult')).toBeNull();
    expect(document.querySelector('.ht-mult-note')).toBeNull();
  });

  it('in fondo, come nell\'Offesa: Team Coverage di ogni tipo e Il migliore (chi lo regge meglio); i buchi segnati in testata', async () => {
    const { rating, table } = await openTypes();
    const rows = rating.defense.coverageTypes.rows;
    const level = within(table).getByRole('row', { name: /^Team Coverage/ });
    expect(within(level).getAllByRole('cell').map(c => c.textContent)).toEqual(rows.map(r => `${r.level}%`));
    const best = within(table).getByRole('row', { name: /^Il migliore/ });
    const typed = rating.defense.typed;
    within(best).getAllByRole('cell').forEach((cell, i) => {
      // Il credito più alto fra chi lo regge davvero (3HKO o meglio); nessuno: il trattino
      const holders = typed.map((m, k) => ({ k, c: m.cells[i], credit: m.credits[2 * i] + m.credits[2 * i + 1] })).filter(x => x.c.band === 'three' || x.c.band === 'four');
      if (!holders.length) expect(cell.querySelector('.ct-best-mon')).toBeNull();
      else expect(cell).toHaveTextContent(typed[holders.reduce((a, b) => (b.credit > a.credit ? b : a)).k].species);
    });
    // Accanto ai colori cosa sono i due numeri: le caselle il danno, Team Coverage il punteggio
    expect(document.querySelector('.def-types .area-legend')).toHaveTextContent('Caselle: danno · Team Coverage: punteggio');
    expect(within(table).queryByRole('row', { name: /^Regge/ })).toBeNull();
    expect(within(table).queryByRole('row', { name: /^Deboli/ })).toBeNull();
    expect(within(table).queryByRole('row', { name: /^Resistono/ })).toBeNull();
    expect(table.querySelectorAll('thead th.sev-serious')).toHaveLength(rating.defense.coverageTypes.weak.length);
  });

  it('tooltip DreamDex: sulla casella i due lati del colpo, sul tipo in testata Att e AttSp dell\'attaccante', async () => {
    const { rating, table } = await openTypes();
    const user = userEvent.setup();
    const tipOf = (cls: string) => vi.waitFor(() => { const el = document.querySelector<HTMLElement>(`body > .ftip.${cls}`); if (!el) throw new Error('no tip'); return el; });
    const cell = within(within(table).getAllByRole('row')[1]).getAllByRole('cell')[0];
    await user.hover(cell);
    const hit = await tipOf('dht');
    const c = rating.defense.typed[0].cells[0];
    const r = rating.defense.typed[0].ranges[0];
    expect(hit).toHaveTextContent(rating.defense.typed[0].species);
    // Righe di danno: il lato, la forbice dei tiri, la fascia in fondo
    expect(r.physicalRange).not.toBeNull();
    expect(hit).toHaveTextContent(`Fisica${dmgText(c.physical, r.physicalRange)}%${HOLD[c.physicalBand]}`);
    expect(hit).toHaveTextContent(`Speciale${dmgText(c.special, r.specialRange)}%${HOLD[c.specialBand]}`);
    await user.unhover(cell);
    // Uscendo dalla casella il tooltip si chiude subito (non resta aperto per farsi raggiungere)
    expect(document.querySelector('.ftip:not(.hint)')).toBeNull();
    const head = within(table).getAllByRole('columnheader')[1];
    expect(head).toHaveTextContent(/Att \d+, AttSp \d+/);
    await user.hover(head);
    expect((await tipOf('tst')).querySelectorAll('.tst-stats span')).toHaveLength(2);
  });

  it('un buco: un team fragile ha tipi che nessuno regge, segnati in testata', async () => {
    const glass = [{ ...emptySet('Weavile'), item: 'Choice Band', ability: 'Pressure', moves: ['Triple Axel', 'Knock Off'], evs: { atk: 252, spe: 252 } }];
    const { rating, table } = await openTypes(glass);
    expect(rating.defense.coverageTypes.weak.length).toBeGreaterThan(0);
    expect(table.querySelectorAll('thead th.sev-serious')).toHaveLength(rating.defense.coverageTypes.weak.length);
  });

  it('un membro che il motore non conosce resta con "—"', async () => {
    const { table } = await openTypes([team[0], { ...emptySet('Notamon'), moves: ['Tackle'] }]);
    const row = within(table).getAllByRole('row')[2];
    const cells = within(row).getAllByRole('cell');
    expect(cells).toHaveLength(18);
    cells.forEach(td => expect(td).toHaveTextContent('—'));
  });

  it('"Solo superefficaci" spegne solo le caselle neutre (restano al loro posto)', async () => {
    const user = userEvent.setup();
    const { table } = await openTypes();
    const sw = screen.getByRole('switch', { name: 'Solo superefficaci' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    // Sta in alto nel pannello, non nella tabella né nella testata dell'area; la tabella ha di nuovo "Pokémon"
    expect(sw.closest('.area-panel .panel-switch')).not.toBeNull();
    expect(table).not.toContainElement(sw);
    expect(table.querySelector('thead th.def-mon-h')).toHaveTextContent(/^Pokémon$/);
    expect(document.querySelector('.area-head .eff-switch')).toBeNull();
    expect(table.querySelector('.eff-dim')).toBeNull();
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    const cells = Array.from(table.querySelectorAll('tbody tr:not(.ct-sum) td'));
    cells.forEach(td => {
      const tag = td.querySelector('.eff-tag')?.textContent ?? '';
      expect(td.classList.contains('eff-dim')).toBe(!['×4', '×2', '×½', '×¼', '0'].includes(tag));
    });
    expect(cells.filter(td => !td.classList.contains('eff-dim')).length).toBeGreaterThan(0);
  });

  it("col puntatore la colonna si accende; niente nome del tipo sotto l'icona né tooltip del browser", async () => {
    const user = userEvent.setup();
    const { table } = await openTypes();
    const fire = within(table).getByRole('columnheader', { name: /^Fire/ });
    await user.hover(fire);
    expect(fire.querySelector('.col-name')).toBeNull();
    expect(fire).not.toHaveAttribute('title');
    expect(fire).toHaveClass('x-col');
  });

});

describe('Difesa: ordine, barre e Generale a squadra chiusa', () => {
  const subTabs = () => within(screen.getByRole('tablist', { name: /Difesa/ })).getAllByRole('tab').map(tab => tab.querySelector('span')!.textContent);

  it('sottoschede Generale e Coverage tipi, col meta e senza', () => {
    for (const rating of [withMeta(), noMeta()]) {
      const { unmount } = renderIt(<AreaView rating={rating} area="defense" team={team} analysis={analysis} problems={[]} />);
      expect(subTabs()).toEqual(['Generale', 'Coverage tipi']);
      unmount();
    }
  });

  it('Tipi è una barra a pezzi (4HKO+, 3HKO, 2HKO, OHKO) col conto di quanti ne regge; Difesa come quanto porta ogni membro', () => {
    const rating = withMeta();
    renderIt(<AreaView rating={rating} area="defense" team={team} analysis={analysis} problems={[]} />);
    const rows = Array.from(document.querySelectorAll('.def-members tbody tr:not(.og-fill)'));
    rating.defense.members.forEach((_, i) => {
      const lines = rows[i].querySelectorAll('.hb-line');
      expect(lines).toHaveLength(1);
      // Il conto dei tipi: quelli dove resta in piedi dopo due colpi
      const held = rating.defense.typed[i].cells.filter(c => c.band === 'three' || c.band === 'four').length;
      expect(lines[0].querySelector('.kob-count-num')).toHaveTextContent(`${held}/18`);
      // I pezzi contano tutti i 18 tipi
      const sum = Array.from(lines[0].querySelectorAll('.kob-row > .kob.hb')).reduce((acc, el) => acc + Number(el.querySelector('.kob-num')!.textContent), 0);
      expect(sum).toBe(18);
    });
    // Nella colonna Difesa quanto porta ogni membro ("+12"): sommati fanno la Difesa del team
    const points = rows.map(r => Number(r.querySelector('.og-share-num')!.textContent!.replace('−', '-')));
    expect(points.reduce((a, b) => a + b, 0)).toBe(rating.defense.value);
    // Niente più anello debole
    expect(document.querySelector('.def-weak')).toBeNull();
  });

  it('testata Tipi con lo scudo e solo la parola (niente frase)', () => {
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    const head = screen.getByRole('columnheader', { name: /^Tipi$/ });
    // Lo scudo solo per gli occhi, il "?" resta accanto
    expect(head.querySelector('.bar-head-ic svg')).toHaveAttribute('aria-hidden', 'true');
    expect(head.querySelector('.guide-ask')).not.toBeNull();
  });

  it('il pezzo di mezzo (2HKO) è giallo come gli altri avvisi, non rosso', () => {
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    const two = document.querySelector('.def-members .kob.hb.hb-2');
    expect(two).not.toBeNull();
    expect(two).toHaveTextContent('2HKO');
  });

  it('colonna Difesa: solo il "+N", col tooltip (mouse e fuoco) che dice da dove vengono i punti, senza %', async () => {
    const rating = withMeta();
    renderIt(<AreaView rating={rating} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(document.querySelector('.def-general .def-bar')).toBeNull();
    expect(document.querySelector('.def-general .area-legend')).toBeNull();
    // Nella riga del team l'ultima casella è vuota (il voto sta nella testata dell'area)
    const foot = document.querySelectorAll('.def-members tfoot td');
    expect(foot[foot.length - 1]).toHaveTextContent(/^$/);
    // Gholdengo (Recover): col fuoco il tooltip coi pezzi
    const i = rating.defense.members.findIndex(m => m.species === 'Gholdengo');
    const row = document.querySelectorAll('.def-members tbody tr:not(.og-fill)')[i];
    const num = row.querySelector<HTMLElement>('.og-share')!;
    expect(num.closest('td')!.textContent).toMatch(/^[+−]?\d+$/);
    expect(num).toHaveAttribute('aria-label', expect.stringMatching(/^Porta [+−]?\d+ alla Difesa del team$/));
    // Lo screen reader ha le stesse cose del tooltip, nella descrizione
    const said = document.getElementById(num.getAttribute('aria-describedby')!)!.textContent!;
    expect(said).toMatch(/^Coverage tipi [+−]?\d+$/);
    expect(said).not.toContain('%');
    // Col fuoco da tastiera (l'ultimo gesto è un tasto)
    await userEvent.setup().keyboard('{Shift}');
    act(() => num.focus());
    const tip = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.dsh-tip'); if (!el) throw new Error('no tip'); return el; });
    expect(tip).toHaveTextContent('Coverage tipi');
    expect(tip).not.toHaveTextContent('Recupero');
    expect(tip.textContent).not.toContain('%');
  });

  it('a squadra chiusa sotto Tipi i tre colpi peggiori senza colonne in più; altrimenti niente pastiglie', () => {
    const rating = withMeta();
    const { unmount } = renderIt(<AreaView rating={rating} area="defense" team={team} analysis={analysis} problems={[]} roomy />);
    expect(screen.getAllByRole('columnheader').map(visibleText)).toEqual(['Pokémon', 'Tipi', 'Difesa punti nel voto']);
    const rows = Array.from(document.querySelectorAll('.def-members tbody tr:not(.og-fill)'));
    expect(rows).toHaveLength(team.length);
    rows.forEach(row => {
      const lists = row.querySelectorAll('.mcs.wh');
      expect(lists).toHaveLength(1);
      expect(lists[0].querySelectorAll('.mc')).toHaveLength(3);
      // Ogni pastiglia: il nome (si apre passando sopra) e il danno, KO o %
      for (const pill of lists[0].querySelectorAll('.mc')) {
        expect(pill.querySelector('.mc-name')!.textContent).not.toBe('');
        expect(pill.querySelector('b')).toHaveTextContent(/^(OHKO|\d+%)$/);
      }
    });
    unmount();
    renderIt(<AreaView rating={rating} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(document.querySelector('.mcs.wh')).toBeNull();
  });
});

describe('Difesa Generale: clic sui pezzi delle barre', () => {
  it('ogni pezzo ha la sua etichetta (4HKO+, 3HKO, 2HKO, OHKO); clic su un pezzo di Tipi: Coverage tipi con la riga del membro e quei tipi accesi, "Mostra tutti" li spegne', async () => {
    const user = userEvent.setup();
    renderIt(<AreaView rating={withMeta()} area="defense" team={team} analysis={analysis} problems={[]} />);
    const row = document.querySelectorAll('.def-members tbody tr:not(.og-fill)')[0];
    const pieces = Array.from(row.querySelectorAll('td')[0].querySelectorAll<HTMLElement>('.kob.hb'));
    for (const p of pieces) expect(p.querySelector('em')).toHaveTextContent(/^(4HKO\+|3HKO|2HKO|OHKO)$/);
    // Il conto "n/18" è quanti ne regge: i pezzi 4HKO+ e 3HKO insieme
    const held = pieces.filter(p => /^(4HKO\+|3HKO)$/.test(p.querySelector('em')!.textContent!)).reduce((s, p) => s + Number(p.querySelector('.kob-num')!.textContent), 0);
    expect(Number(row.querySelectorAll('td')[0].querySelector('.kob-count-num b')!.textContent)).toBe(held);
    const piece = pieces[0];
    const n = Number(piece.querySelector('.kob-num')!.textContent);
    expect(piece).toHaveAttribute('role', 'button');
    await user.click(piece);
    expect(screen.getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelectorAll('td.kf-hit')).toHaveLength(n);
    expect(document.querySelector('tr.kf-row')).not.toBeNull();
    expect(document.querySelector('.kf-note')).toHaveTextContent(/Evidenziati/);
    await user.click(screen.getByRole('button', { name: 'Mostra tutti' }));
    expect(document.querySelector('td.kf-hit')).toBeNull();
  });

});

describe('Difesa Generale: i colori solo sui conti del team, "· attacca" sugli attaccanti', () => {
  const corv: TeamSet = { ...emptySet('Corviknight'), item: 'Leftovers', ability: 'Pressure', nature: 'Impish', evs: { hp: 248, def: 168, spd: 92 }, moves: ['Roost', 'Brave Bird', 'Defog', 'U-turn'] };
  const mixed = [team[0], corv];
  it('il conto di ogni membro è neutro, chi attacca ha "· attacca"; la riga Team Coverage resta colorata', () => {
    const a = analyzeTeam(mixed, fixtureData);
    expect(a.needs.primary).toEqual(['attack', 'wall']);
    renderIt(<AreaView rating={rateTeam(mixed, { ...fixtureData, formatId: 'natdexdoubles' }, 'it')!} area="defense" team={mixed} analysis={a} problems={[]} />);
    const rows = [...document.querySelectorAll<HTMLElement>('.def-members tbody tr:not(.og-fill)')];
    const tones = (el: Element) => [...el.querySelectorAll('.kob-count')].map(c => [...c.classList].filter(k => k !== 'kob-count'));
    // Great Tusk (attaccante) e Corviknight (muro): conti neutri, senza classi di colore
    expect(tones(rows[0]).length).toBe(1);
    for (const row of rows.slice(0, 2)) for (const tone of tones(row)) expect(tone).toEqual([]);
    expect(rows[0].querySelector('th .role-note')).toHaveTextContent('· attacca');
    expect(rows[1].querySelector('th .role-note')).toBeNull();
    // Il testo per lo screen reader non cambia e non dice "muro"
    expect(rows[0].querySelector('.kob-count')!.getAttribute('aria-label')).toMatch(/^ne regge \d+ su \d+$/);
    expect(rows[0].querySelector('td')).not.toHaveTextContent(/muro/i);
    for (const tone of tones(document.querySelector('.def-members tfoot')!)) expect(tone.some(k => k === 'full' || k === 'warn' || k === 'bad')).toBe(true);
  });
});

// Il Meta è un'area a sé: Offesa e Difesa hanno solo i tipi, in singolo e in doppio
describe('Meta a sé: Offesa e Difesa senza le parti contro il meta', () => {
  const subTabs = () => screen.getAllByRole('tab').map(tab => tab.textContent!.trim());
  const heads = () => [...document.querySelectorAll('.def-members thead th')].map(th => visibleText(th as HTMLElement));
  const apart = () => rateTeam(team, fixtureData, 'it')!;
  const doubles = () => rateTeam(team, { ...fixtureData, formatId: 'natdexdoubles' }, 'it')!;

  it('Offesa: Generale e Coverage tipi; nella Generale niente colonna Meta', () => {
    expect(apart().breakthrough).not.toBeNull();
    renderIt(<AreaView rating={apart()} area="strength" team={team} analysis={analysis} problems={[]} />);
    expect(subTabs()).toEqual(['Generale', 'Coverage tipi']);
    expect(heads().some(h => /^Meta/.test(h))).toBe(false);
    expect(heads().some(h => /^Tipi/.test(h))).toBe(true);
  });

  it('Difesa: Generale e Coverage tipi; nella Generale niente colonna Meta', () => {
    renderIt(<AreaView rating={apart()} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(subTabs()).toEqual(['Generale', 'Coverage tipi']);
    expect(heads().some(h => /^Meta/.test(h))).toBe(false);
  });

  it('le guide di Offesa e Difesa non parlano dei Pokémon più usati', async () => {
    const user = userEvent.setup();
    const { unmount } = renderIt(<AreaView rating={apart()} area="strength" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('button', { name: 'Come funziona Generale' }));
    expect(screen.getByRole('dialog')).not.toHaveTextContent('più usati');
    unmount();
    renderIt(<AreaView rating={apart()} area="defense" team={team} analysis={analysis} problems={[]} />);
    await user.click(screen.getByRole('button', { name: 'Come funziona Generale' }));
    expect(screen.getByRole('dialog')).not.toHaveTextContent('più usati');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('delle minacce');
  });

  it('in doppio è uguale (2026-12-05)', () => {
    expect(doubles().breakthrough).not.toBeNull();
    const { unmount } = renderIt(<AreaView rating={doubles()} area="strength" team={team} analysis={analysis} problems={[]} />);
    expect(subTabs()).toEqual(['Generale', 'Coverage tipi']);
    expect(heads().some(h => /^Meta/.test(h))).toBe(false);
    unmount();
    renderIt(<AreaView rating={doubles()} area="defense" team={team} analysis={analysis} problems={[]} />);
    expect(subTabs()).toEqual(['Generale', 'Coverage tipi']);
    expect(heads().some(h => /^Meta/.test(h))).toBe(false);
  });
});
