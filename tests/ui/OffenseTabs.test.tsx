import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { analyzeTeam } from '../../src/engine/analysis';
import { rateTeam } from '../../src/engine/rating';
import { emptySet, type TeamSet } from '../../src/engine/sets';
import { TYPES } from '../../src/engine/types';
import { LangProvider } from '../../src/i18n/react';
import { AreaView } from '../../src/ui/AreaView';
import { gameName, typeName } from '../../src/i18n/game';
import { offenseSlots } from '../../src/ui/offense/slots';
import { STRONG_CREDIT } from '../../src/engine/offense';
import { fixtureData } from '../fixtures/data';
import { renderIt } from '../helpers/italian';

const team = [
  { ...emptySet('Great Tusk'), ability: 'Protosynthesis', moves: ['Headlong Rush', 'Close Combat', 'Ice Spinner', 'Rapid Spin'], evs: { atk: 252, spe: 252 } },
  { ...emptySet('Gholdengo'), ability: 'Good as Gold', moves: ['Make It Rain', 'Shadow Ball', 'Nasty Plot', 'Recover'], evs: { spa: 252, spe: 252 } },
];
const analysis = analyzeTeam(team, fixtureData);
/**
 * Il meta dentro l'Offesa (Coverage meta, barra Meta): resta solo dove il Meta non è un'area a sé, cioè in doppio. Nel
 * singolo col meta l'Offesa ha solo i tipi (DefenseTabs.test.tsx, "Meta a sé").
 */
const metaIn = { ...fixtureData, formatId: 'natdexdoubles' as const };
const withMeta = () => rateTeam(team, metaIn, 'it')!;
const noMeta = () => rateTeam(team, { ...fixtureData, ignoreMeta: true }, 'it')!;
const names = () => screen.getAllByRole('tab').map(tab => tab.querySelector('span')!.textContent);

describe('Offesa: navigazione e guida', () => {
  it("l'Offesa si apre su Generale, senza spiegazioni sulla pagina", () => {
    renderIt(<AreaView rating={withMeta()} area="strength" team={team} analysis={analysis} problems={[]} />);
    expect(screen.getByRole('tab', { name: /^Generale/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector('.ad-how')).toBeNull();
  });

  it('il Wallbreaking e la Potenza non compaiono più, né nelle schede né nella guida', async () => {
    const user = userEvent.setup();
    renderIt(<AreaView rating={withMeta()} area="strength" team={team} analysis={analysis} problems={[]} />);
    expect(document.body.textContent).not.toMatch(/Wallbreaking|Muri sfondati|Potenza/);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    await user.click(screen.getByRole('button', { name: 'Come funziona Coverage tipi' }));
    expect(document.body.textContent).not.toMatch(/Wallbreaking|muri/i);
  });

  it.skip('in inglese', async () => {
    const user = userEvent.setup();
    render(<LangProvider lang="en"><AreaView rating={rateTeam(team, metaIn, 'en')!} area="strength" team={team} analysis={analysis} problems={[]} /></LangProvider>);
    expect(names()).toEqual(['General', 'Type coverage', 'Meta coverage']);
    expect(screen.getByRole('button', { name: 'How General works' })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /^Type coverage/ }));
    await user.click(screen.getByRole('button', { name: 'How Type coverage works' }));
    expect(screen.getByRole('dialog', { name: 'Guide: Offense' })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Wallbreaking|Power/);
  });
});

describe('Offesa: la velocità nella riga del membro è quella reale', () => {
  it('Victini con la Sciarpa mostra 492 e il segno Scarf, non 328', () => {
    const victini: TeamSet = { ...emptySet('Victini'), item: 'Choice Scarf', ability: 'Victory Star', nature: 'Jolly', evs: { atk: 252, spe: 252 }, moves: ['V-create', 'Bolt Strike', 'U-turn', 'Trick'] };
    const t = [victini];
    renderIt(<AreaView rating={rateTeam(t, metaIn, 'it')!} area="strength" team={t} analysis={analyzeTeam(t, fixtureData)} problems={[]} />);
    const stat = document.querySelector('.def-members .def-mon-stats')!;
    expect(stat).toHaveTextContent('492');
    expect(stat).not.toHaveTextContent('328');
    expect(stat).toHaveTextContent('Scarf');
  });
});

describe('Offesa: Generale', () => {
  const view = (t: TeamSet[] = team, rating = withMeta(), roomy = false) => renderIt(<AreaView rating={rating} area="strength" team={t} analysis={analyzeTeam(t, fixtureData)} problems={[]} roomy={roomy} />);
  /** Le righe dei membri, senza la riga che riempie lo spazio in fondo. */
  const memberRows = () => [...document.querySelectorAll<HTMLElement>('.def-members tbody tr:not(.og-fill)')];

  // I conti attesi, rifatti qui dalle fasce del motore; col setup chi sale di fascia
  type Rating = ReturnType<typeof withMeta>;
  type Band = 'ohko' | 'two';
  type Hit = { plain: Band | null; setup: Band | null };
  const rank = (b: Band | null) => (b === 'ohko' ? 2 : b === 'two' ? 1 : 0);
  const count = (hits: Hit[]) => {
    const out = { ohko: 0, two: 0, setupOhko: 0, setupTwo: 0 };
    for (const h of hits) {
      const base = h.plain;
      if (base) out[base]++;
      const up = h.setup;
      if (up && rank(up) > rank(base)) out[up === 'ohko' ? 'setupOhko' : 'setupTwo']++;
    }
    return out;
  };
  const typeHits = (rating: Rating, i: number): Hit[] => rating.offense.members[i].hits.map(h => ({ plain: h.ko.base, setup: h.ko.setup }));
  /** I due badge di una casella: numero, spento a zero, "+N" del setup e aria-label. */
  const expectBadges = (cell: Element, hits: Hit[]) => {
    const c = count(hits);
    for (const [b, n, extra, tag] of [['ohko', c.ohko, c.setupOhko, 'OHKO'], ['two', c.two, c.setupTwo, '2HKO']] as const) {
      const badge = cell.querySelector(`.kob.${b}`)!;
      // Un pezzo a zero non c'è, salvo che il setup ci porti qualcuno
      if (n === 0 && extra === 0) { expect(badge, `${tag} in ${cell.textContent}`).toBeNull(); continue; }
      expect(badge, `${tag} in ${cell.textContent}`).not.toBeNull();
      expect(badge.querySelector('b')).toHaveTextContent(new RegExp(`^${n}$`));
      expect(badge.classList.contains('zero')).toBe(n === 0);
      if (extra > 0) {
        // Nella tessera solo il triangolo del setup; quanti in più lo dice il tooltip (e il nome accessibile)
        expect(badge).toHaveClass('has-setup');
        expect(badge).not.toHaveTextContent('+');
        // Il migliore della colonna aggiunge ", il migliore della colonna" (la stella)
        expect(badge.getAttribute('aria-label')).toMatch(new RegExp(`^${tag} ${n}, altri ${extra} col Setup(, il migliore della colonna)?$`));
      } else {
        expect(badge).not.toHaveClass('has-setup');
        expect(badge.getAttribute('aria-label')).toMatch(new RegExp(`^${tag} ${n}(, il migliore della colonna)?$`));
      }
    }
    // In fondo, grigio, quelli che non manda KO in due colpi (niente pezzo se non ce ne sono): a vista una lineetta (nella
    // riga del team, in rosso, il numero degli scoperti), il conto nel nome per i lettori di schermo
    const rest = hits.filter(h => !h.plain).length;
    const restEl = cell.querySelector('.kob.rest');
    if (rest === 0) expect(restEl).toBeNull();
    else {
      expect(restEl!.querySelector('b')).toHaveTextContent(restEl!.classList.contains('bad') ? new RegExp(`^${rest}$`) : /^—$/);
      expect(restEl!.getAttribute('aria-label')).toMatch(new RegExp(` ${rest}$`));
    }
    return c;
  };
  const tipOf = async () => vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.kot'); if (!el) throw new Error('no tip'); return el; });

  it('niente tessere sotto la tabella', () => {
    view();
    expect(document.querySelector('.def-tile')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Coverage tipi|Coverage meta)/ })).toBeNull();
  });

  it('clic su una tessera dei Tipi: si apre Coverage tipi con la riga del membro e i tipi di quella fascia accesi; "Mostra tutti" li spegne', async () => {
    const user = userEvent.setup();
    const rating = noMeta();
    view(team, rating);
    const slots = offenseSlots(team, rating.offense.members);
    const slot = slots.findIndex(i => i !== null && count(typeHits(rating, i)).two > 0);
    const n = count(typeHits(rating, slots[slot]!)).two;
    const tile = memberRows()[slot].querySelectorAll('td')[0].querySelector<HTMLElement>('.kob.two')!;
    expect(tile).toHaveAttribute('role', 'button');
    // Il tooltip del pezzo finisce col piede che dice dove porta il clic, e la descrizione lo ripete
    await user.hover(tile);
    expect((await tipOf()).lastElementChild).toHaveClass('ftip-go');
    expect((await tipOf()).lastElementChild).toHaveTextContent('Clic: vai a Coverage tipi');
    expect(tile).toHaveAccessibleDescription(/Clic: vai a Coverage tipi$/);
    await user.click(tile);
    expect(screen.getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelectorAll('td.kf-hit')).toHaveLength(n);
    expect(document.querySelector('tr.kf-row')).not.toBeNull();
    expect(document.querySelector('.kf-note')).toHaveTextContent(/due colpi \(2HKO\)/);
    await user.click(screen.getByRole('button', { name: 'Mostra tutti' }));
    expect(document.querySelector('td.kf-hit')).toBeNull();
    expect(document.querySelector('.kf-note')).toBeNull();
  });

  it('clic sul pezzo grigio: Coverage tipi coi tipi che il membro non manda KO in due colpi accesi; un clic in qualunque punto li spegne', async () => {
    const user = userEvent.setup();
    const rating = noMeta();
    view(team, rating);
    const slots = offenseSlots(team, rating.offense.members);
    const slot = slots.findIndex(i => i !== null && typeHits(rating, i).some(h => !h.plain));
    const n = typeHits(rating, slots[slot]!).filter(h => !h.plain).length;
    const rest = memberRows()[slot].querySelectorAll('td')[0].querySelector<HTMLElement>('.kob.rest')!;
    expect(rest).toHaveAttribute('role', 'button');
    await user.click(rest);
    expect(screen.getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelectorAll('td.kf-hit')).toHaveLength(n);
    expect(document.querySelector('.kf-note')).toHaveTextContent(/non manda KO in due colpi/);
    // Un clic qualunque (qui sulla testata della tabella) spegne l'evidenziazione
    await user.click(document.querySelector<HTMLElement>('.ct-table thead th')!);
    expect(document.querySelector('td.kf-hit')).toBeNull();
    expect(document.querySelector('.kf-note')).toBeNull();
  });

  it('senza meta: solo i badge dei tipi e la barra Offesa', () => {
    const rating = noMeta();
    view(team, rating);
    memberRows().forEach((row, i) => {
      const cells = row.querySelectorAll('td');
      expect(cells).toHaveLength(2);
      expectBadges(cells[0], typeHits(rating, i));
      expect(cells[1]).toHaveTextContent(new RegExp(`^[+]${rating.offense.shares[i].points}$`));
    });
  });

  it('col setup che fa salire di fascia, il badge ha il triangolo e il tooltip la riga "<mossa> +N"', async () => {
    const user = userEvent.setup();
    const t = [{ ...emptySet('Kingambit'), ability: 'Supreme Overlord', item: 'Black Glasses', moves: ['Swords Dance', 'Kowtow Cleave', 'Sucker Punch', 'Iron Head'], evs: { hp: 252, atk: 252 }, teraType: 'Dark' }];
    const gen9 = { ...fixtureData, formatId: 'gen9ou' as const };
    const rating = rateTeam(t, gen9, 'it')!;
    renderIt(<AreaView rating={rating} area="strength" team={t} analysis={analyzeTeam(t, gen9)} problems={[]} />);
    expect(rating.offense.members[0].setupMove).toBe('Swords Dance');
    const types = memberRows()[0].querySelectorAll('td')[0];
    const c = expectBadges(types, typeHits(rating, 0));
    // Kingambit con Danza Spada manda KO qualche tipo in più: il test ha senso solo se succede
    expect(c.setupOhko + c.setupTwo).toBeGreaterThan(0);
    const band = c.setupOhko > 0 ? 'ohko' : 'two';
    await user.hover(types.querySelector(`.kob.${band}`)!);
    const tip = await tipOf();
    const move = gameName('move', 'Swords Dance', 'it');
    const extra = [...tip.querySelectorAll('.kot-extra')].find(e => e.textContent!.includes(move))!;
    const more = band === 'ohko' ? c.setupOhko : c.setupTwo;
    // Il nome della mossa a sinistra, a destra la fascia col totale: quelli senza setup più questi
    expect(extra.querySelector('.kot-extra-name')!.textContent).toBe(move);
    // In testata il conto "N/18" (il valore) con la fascia nella riga sotto il nome; la riga del setup la fascia col totale
    const plain = tip.querySelector('.tip-head .tip-num')!.textContent!.split('/')[0];
    expect(tip.querySelector('.tip-head .tip-num')).toHaveTextContent(`${plain}/18`);
    expect(tip.querySelector('.tip-sub .ko-badge')).toHaveTextContent(band === 'ohko' ? 'OHKO' : '2HKO');
    expect(extra.querySelector('.kot-extra-badge .ko-badge em')).toHaveTextContent(band === 'ohko' ? 'OHKO' : '2HKO');
    expect(extra.querySelector('.kot-extra-badge .ko-badge b')!.textContent).toBe(String(Number(plain) + more));
    expect(extra.querySelectorAll('.kot-type')).toHaveLength(more);
  });

  it.skip('membro che il motore non conosce: la riga resta con "—" e senza badge', () => {
    const t = [team[0], { ...emptySet('Notamon'), moves: ['Tackle'] }];
    view(t);
    const rows = memberRows();
    expect(rows).toHaveLength(2);
    expect([...rows[1].querySelectorAll('td')].map(c => c.textContent)).toEqual(['—', '—', '—']);
    expect(rows[1].querySelector('.kob')).toBeNull();
  });

  it.skip('un solo membro: la riga del team ha i suoi stessi badge, e la riga vuota tiene il team in fondo', () => {
    const rating = withMeta();
    view([team[0]], rating);
    expect(memberRows()).toHaveLength(1);
    const fill = document.querySelector('.def-members tbody tr.og-fill')!;
    expect(fill).toHaveAttribute('aria-hidden', 'true');
    expect(fill.querySelector('td')).toHaveAttribute('colspan', '4');
    expect(document.querySelector('.def-members tbody')!.lastElementChild).toBe(fill);
    // Senza la parte della stella: il membro unico è il migliore della colonna, il team non ha stelle
    const labels = (cell: Element) => [...cell.querySelectorAll('.kob.ohko, .kob.two')].map(b => b.getAttribute('aria-label')!.replace(', il migliore della colonna', ''));
    const row = memberRows()[0].querySelectorAll('td');
    const foot = document.querySelectorAll('.def-members tfoot td');
    expect(labels(foot[0])).toEqual(labels(row[0]));
    expect(labels(foot[1])).toEqual(labels(row[1]));
    expect(document.querySelector('.def-general')!.textContent).not.toContain('NaN');
  });

});

describe('Offesa: Coverage tipi (il pacchetto dei tipi)', () => {
  const open = async (t: TeamSet[] = team, rating = withMeta()) => {
    const user = userEvent.setup();
    renderIt(<AreaView rating={rating} area="strength" team={t} analysis={analyzeTeam(t, fixtureData)} problems={[]} />);
    await user.click(screen.getByRole('tab', { name: /^Coverage tipi/ }));
    return rating;
  };

  it('una tabella membri × 18 tipi con la riga Team Coverage e la riga Il migliore (chi colpisce più forte ogni tipo)', async () => {
    const rating = await open();
    expect(screen.getAllByRole('table')).toHaveLength(1);
    expect(screen.getAllByRole('columnheader')).toHaveLength(19);
    const rows = screen.getAllByRole('row');
    const sum = rows[rows.length - 2];
    expect(within(sum).getByRole('rowheader')).toHaveTextContent('Team Coverage');
    const cells = within(sum).getAllByRole('cell');
    expect(cells).toHaveLength(18);
    cells.forEach(c => expect(c.textContent).toMatch(/\d+%/));
    const bestRow = rows[rows.length - 1];
    expect(within(bestRow).getByRole('rowheader')).toHaveTextContent('Il migliore');
    const slots = offenseSlots(team, rating.offense.members);
    within(bestRow).getAllByRole('cell').forEach((cell, i) => {
      // Il migliore è fra chi lo manda KO in due colpi
      const credits = team.map((_, slot) => { const h = rating.offense.members[slots[slot]!].hits.find(x => x.label === TYPES[i])!; return h.ko.vote ? h.credit : 0; });
      const top = Math.max(...credits);
      if (!top) expect(cell.querySelector('.ct-best-mon')).toBeNull();
      else expect(cell).toHaveTextContent(rating.offense.members[slots[credits.indexOf(top)]!].species);
    });
  });

  it('sul tipo in testata il tooltip con PS, Dif e DifSp medi del bersaglio (anche a parole per i lettori di schermo)', async () => {
    await open();
    const user = userEvent.setup();
    const water = screen.getAllByRole('columnheader')[1 + TYPES.indexOf('Water')];
    expect(water).toHaveTextContent(/PS \d+, Dif \d+, DifSp \d+/);
    await user.hover(water);
    const tip = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.tst'); if (!el) throw new Error('no tip'); return el; });
    expect(tip).toHaveTextContent(typeName('Water', 'it'));
    expect(tip.querySelectorAll('.tst-stats span')).toHaveLength(3);
    expect(tip.querySelector('.tip-sub')).toHaveTextContent('Le statistiche del Pokémon medio');
    await user.unhover(water);
    // Uscendo dalla casella il tooltip si chiude subito (non resta aperto per farsi raggiungere)
    expect(document.querySelector('.ftip.tst')).toBeNull();
  });

  it('il triangolo del setup sulla casella solo se la danza fa salire di fascia (fino al 2HKO o all’OHKO)', async () => {
    const rating = await open();
    const rows = document.querySelectorAll('.ct-table tbody tr');
    const slots = offenseSlots(team, rating.offense.members);
    const rank = (b: string | null) => (b === 'ohko' ? 2 : b === 'two' ? 1 : 0);
    let lifted = 0;
    team.forEach((_, slot) => {
      const m = rating.offense.members[slots[slot]!];
      const cells = rows[slot].querySelectorAll('td');
      TYPES.forEach((type, i) => {
        const hit = m.hits.find(h => h.label === type)!;
        const up = rank(hit.ko.setup) > rank(hit.ko.base);
        if (up) lifted++;
        expect(cells[i].classList.contains('has-setup')).toBe(up);
      });
    });
    expect(lifted).toBeGreaterThan(0);
  });

  it('sulla casella il tooltip DreamDex: tipo, badge dei colpi, membro, mossa e danno %; nessun tooltip del browser', async () => {
    const user = userEvent.setup();
    const rating = await open();
    const cell = document.querySelector<HTMLElement>('.ct-table tbody tr td.ok-full')!;
    expect(cell).not.toHaveAttribute('title');
    // Nemmeno in testata: il nome del tipo compare sotto l'icona col puntatore
    document.querySelectorAll('.ct-table thead th').forEach(th => expect(th).not.toHaveAttribute('title'));
    await user.hover(cell);
    const tip = await vi.waitFor(() => { const el = document.querySelector<HTMLElement>('body > .ftip.tht'); if (!el) throw new Error('no tip'); return el; });
    expect(tip.querySelector('.tip-head .ko-badge.off')!.textContent).toMatch(/^(OHKO|2HKO|3HKO|4HKO\+)$/);
    // La riga di danno: il danno in forbice dei tiri ("79–93%"), poi la fascia in fondo a destra
    expect(tip.querySelector('.tht-row .tip-dmg-pct')!.textContent).toMatch(/^[0-9]+–[0-9]+%$/);
    expect(tip.querySelector('.tht-row .tip-dmg > :last-child')).toHaveClass('ko-badge');
    expect(rating.offense.members.map(m => m.species)).toContain(tip.querySelector('.tht-row .tip-row-title')!.textContent);
    // Uscendo dalla casella (anche verso il nome del membro, dentro la tabella) il tooltip si chiude
    await user.hover(document.querySelector<HTMLElement>('.ct-table tbody th')!);
    expect(document.querySelector('body > .ftip.tht')).toBeNull();
    // ...e la colonna si spegne: resta accesa solo la riga del membro
    expect(document.querySelector('.ct-table .x-col')).toBeNull();
    expect(document.querySelector('.ct-table tr.x-row')).not.toBeNull();
  });

  it('ogni casella è il danno del membro: verde acceso al 100% (OHKO), verde da 66%, gialla dal 50% (KO in due colpi), grigia col numero dal 34%, vuota sotto', async () => {
    const rating = await open();
    const rows = document.querySelectorAll('.ct-table tbody tr');
    const slots = offenseSlots(team, rating.offense.members);
    team.forEach((_, slot) => {
      const m = rating.offense.members[slots[slot]!];
      const cells = rows[slot].querySelectorAll('td');
      TYPES.forEach((type, i) => {
        const hit = m.hits.find(h => h.label === type)!;
        const cell = cells[i];
        if (!hit.ko.vote && hit.pct >= 34) {
          // Dal 34%, senza KO in due colpi: il danno in una casella grigia, col ×2 / ×4 se la mossa è superefficace
          expect(cell).toHaveClass('ok-low');
          expect(cell.textContent).toMatch(new RegExp(`^${hit.pct}%(×[24] superefficace ×[24])?$`));
        } else if (!hit.ko.vote) {
          // Vuota sotto il 34%: niente numero e niente ×2 / ×4
          expect(cell.textContent).toBe('');
        } else {
          expect(cell).toHaveTextContent(`${hit.pct}%`);
          expect(cell).toHaveClass(hit.credit >= STRONG_CREDIT ? 'ok-full' : 'ok-half');
          // Il 100% ha il suo verde (OHKO); poi forte e medio
          expect(cell.classList.contains('ok-ohko')).toBe(hit.ko.vote === 'ohko');
          expect(cell).toHaveTextContent(hit.ko.vote === 'ohko' ? 'OHKO' : hit.credit >= STRONG_CREDIT ? 'forte' : 'medio');
        }
      });
    });
  });

  it('i tipi che nessuno colpisce oltre il 33% sono segnati anche a parole', async () => {
    const weak = [{ ...emptySet('Blissey'), moves: ['Seismic Toss'] }];
    const rating = await open(weak, rateTeam(weak, metaIn, 'it')!);
    const heads = screen.getAllByRole('columnheader').slice(1);
    const holes = rating.offense.types.holes;
    expect(holes.length).toBeGreaterThan(0);
    expect(heads.filter(h => h.textContent!.includes('scoperto'))).toHaveLength(holes.length);
  });

  it("×2 solo se è superefficace la mossa che fa il danno della casella (non un'altra mossa del set)", async () => {
    const weakSe = [{ ...emptySet('Blissey'), ability: 'Natural Cure', moves: ['Seismic Toss', 'Ember'] }];
    const rating = await open(weakSe, rateTeam(weakSe, metaIn, 'it')!);
    const cells = document.querySelectorAll('.ct-table tbody tr')[0].querySelectorAll('td');
    const grass = TYPES.indexOf('Grass');
    // Su Erba il danno viene da Seismic Toss (neutro): Ember superefficace non basta per l'etichetta
    expect(rating.offense.members[0].hits[grass].move).toBe('Seismic Toss');
    expect(cells[grass].querySelector('.eff-tag')).toBeNull();
    expect(cells[TYPES.indexOf('Water')].querySelector('.eff-tag')).toBeNull();
  });

  it('"Solo superefficaci" spegne le altre caselle, che restano al loro posto', async () => {
    const user = userEvent.setup();
    await open();
    const sw = screen.getByRole('switch', { name: 'Solo superefficaci' });
    await user.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    const cells = [...document.querySelectorAll('.ct-table tbody tr:not(.ct-sum) td')];
    expect(cells).toHaveLength(team.length * 18);
    cells.forEach(td => expect(td.classList.contains('eff-dim')).toBe(!td.querySelector('.eff-tag')));
  });

  it('la legenda: Forte e Conta', async () => {
    await open();
    expect(document.querySelector('.area-legend')).toHaveTextContent('OHKOForteMedio');
  });
});

describe('Offesa Generale: i colori solo sui conti del team, "· muro" sui muri', () => {
  const corv: TeamSet = { ...emptySet('Corviknight'), item: 'Leftovers', ability: 'Pressure', nature: 'Impish', evs: { hp: 248, def: 168, spd: 92 }, moves: ['Roost', 'Brave Bird', 'Defog', 'U-turn'] };
  const mixed = [team[0], corv];
  it.skip('il conto di ogni membro è neutro, il muro ha "· muro"; la riga Team Coverage resta colorata', () => {
    const a = analyzeTeam(mixed, fixtureData);
    expect(a.needs.primary).toEqual(['attack', 'wall']);
    renderIt(<AreaView rating={rateTeam(mixed, metaIn, 'it')!} area="strength" team={mixed} analysis={a} problems={[]} />);
    const rows = [...document.querySelectorAll<HTMLElement>('.def-members tbody tr:not(.og-fill)')];
    const tones = (el: Element) => [...el.querySelectorAll('.kob-count')].map(c => [...c.classList].filter(k => k !== 'kob-count'));
    // Great Tusk (attaccante) e Corviknight (muro): conti neutri, senza classi di colore
    expect(tones(rows[1]).length).toBe(2);
    for (const row of rows.slice(0, 2)) for (const tone of tones(row)) expect(tone).toEqual([]);
    expect(rows[1].querySelector('th .role-note')).toHaveTextContent('· muro');
    expect(rows[0].querySelector('th .role-note')).toBeNull();
    // Il testo per lo screen reader non cambia e non dice "muro"
    expect(rows[1].querySelector('.kob-count')!.getAttribute('aria-label')).toMatch(/^\d+ su \d+ KO in due colpi o meglio$/);
    expect(rows[1].querySelector('td')).not.toHaveTextContent(/muro/i);
    for (const tone of tones(document.querySelector('.def-members tfoot')!)) expect(tone.some(k => k === 'full' || k === 'warn' || k === 'bad')).toBe(true);
  });
});
