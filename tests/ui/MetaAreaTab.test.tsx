import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { gameName } from '../../src/i18n/game';
import { fixtureData } from '../fixtures/data';
import { chooseBattle } from '../helpers/format';
import { teamBreakthrough } from '../../src/engine/breakthrough';
import { importShowdown } from '../../src/engine/sets';

vi.setConfig({ testTimeout: 60000 });

const panel = () => document.getElementById('panel-analysis')!;
const views = () => within(panel()).getByRole('tablist', { name: 'Sezioni dell\'Analisi' });
const names = () => within(views()).getAllByRole('tab').map(tab => tab.querySelector('.tab-name')!.textContent);

const TEAM = [
  'Great Tusk @ Leftovers\nAbility: Protosynthesis\nEVs: 252 HP / 252 Atk / 4 SpD\nJolly Nature\n- Earthquake\n- Rapid Spin\n- Close Combat\n- Knock Off',
  'Gholdengo @ Choice Specs\nAbility: Good as Gold\nEVs: 252 SpA / 252 Spe\nTimid Nature\n- Make It Rain\n- Shadow Ball\n- Focus Blast\n- Trick',
].join('\n\n');

async function start(doubles = false) {
  const user = userEvent.setup();
  render(<App initialLang="it" data={fixtureData} loadSource={async () => fixtureData} />);
  if (doubles) await chooseBattle(user, 'doubles');
  await user.click(screen.getByLabelText('Testo Showdown'));
  await user.paste(TEAM);
  await user.click(screen.getByRole('button', { name: 'Importa' }));
  await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
  return user;
}

describe('area Meta nell\'Analisi', () => {
  it('c\'è la scheda Meta fra Velocità e Ruoli e Bonus, col voto', async () => {
    await start();
    expect(names()).toEqual(['Panoramica', 'Coaching', 'Offesa', 'Difesa', 'Velocità', 'Meta', 'Ruoli e Bonus']);
    expect(within(views()).getByRole('tab', { name: 'Meta' }).querySelector('.tab-score')).toHaveTextContent(/^\d+$/);
  });

  it('il clic sulla riga Meta della carta del voto apre la scheda Meta', async () => {
    const user = await start();
    await user.click(within(document.querySelector<HTMLElement>('.band')!).getByRole('button', { name: /^Meta \d+, apri il dettaglio/ }));
    expect(within(views()).getByRole('tab', { name: 'Meta' })).toHaveAttribute('aria-selected', 'true');
  });

  it('in doppio niente scheda Meta', async () => {
    await start(true);
    expect(names()).not.toContain('Meta');
  });

  it('passando al doppio con la scheda Meta aperta si torna alla Panoramica', async () => {
    const user = await start();
    await user.click(within(views()).getByRole('tab', { name: 'Meta' }));
    await chooseBattle(user, 'doubles');
    expect(names()).not.toContain('Meta');
    expect(within(views()).getByRole('tab', { name: 'Panoramica' })).toHaveAttribute('aria-selected', 'true');
  });
});

const TEAM3 = [TEAM, 'Garchomp @ Rocky Helmet\nAbility: Rough Skin\nEVs: 252 HP / 252 Def / 4 Spe\nImpish Nature\n- Earthquake\n- Stealth Rock\n- Dragon Tail\n- Spikes'].join('\n\n');
const SETS3 = importShowdown(TEAM3).sets;

async function openMeta() {
  const user = userEvent.setup();
  render(<App initialLang="it" data={fixtureData} loadSource={async () => fixtureData} />);
  await user.click(screen.getByLabelText('Testo Showdown'));
  await user.paste(TEAM3);
  await user.click(screen.getByRole('button', { name: 'Importa' }));
  await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
  await user.click(within(views()).getByRole('tab', { name: 'Meta' }));
  // Meta si apre sulla Generale: la lista delle minacce sta in "Matchup"
  await user.click(within(panel()).getByRole('tab', { name: /^Matchup/ }));
  return user;
}
const threatList = () => within(panel()).getByRole('listbox', { name: 'Minacce del meta' });
const options = () => within(threatList()).getAllByRole('option');
// "{nome}, {punteggio} su 100" (e il malus, se c'è, dopo)
const parse = (el: HTMLElement) => {
  const [, name, score] = /^(.+), (\d+) su 100/.exec(el.getAttribute('aria-label') ?? '')!;
  return { name, score: Number(score) };
};
const detail = (name: string) => within(panel()).getByRole('region', { name });
/** Le carte delle strade di una minaccia (2026-12-05: una per chi la chiude, dalla migliore). */
const routeList = (scope: HTMLElement, name: string) => within(scope).getByRole('list', { name: `Chi ferma ${name}` });
const routeCards = (scope: HTMLElement, name: string) => within(routeList(scope, name)).getAllByRole('listitem').map(li => li.querySelector<HTMLElement>('.rc')!);
/** Chi la chiude, carta per carta. */
const closersOf = (scope: HTMLElement, name: string) => routeCards(scope, name).map(card => card.querySelector('.rc-closer .rc-nm')!.textContent);
/** I nomi di chi gioca sulle carte (senza "Un membro qualsiasi" e "Nessuno prima"). */
const playersOf = (scope: HTMLElement) => [...scope.querySelectorAll('.rc-board .rc-nm')].map(el => el.textContent).filter(n => n !== 'Un membro qualsiasi' && n !== 'Nessuno prima');
/** Le carte col "+N" (altre vie per far entrare chi la chiude): si aprono con un clic. */
const ALTS = /(Un'altra strada|Altre \d+ strade) per far entrare \S/;
const altCards = (scope: HTMLElement) => within(scope).queryAllByRole('button', { name: ALTS });
const fan = () => screen.getByRole('dialog', { name: ALTS });
/** La prima minaccia della lista con una carta col "+N": scelta, la sua regione e quante carte prima di quella. */
async function pickWithAlts(user: ReturnType<typeof userEvent.setup>) {
  for (const option of options()) {
    await user.click(option);
    const name = parse(option).name;
    const region = detail(name);
    const card = altCards(region)[0];
    if (card) return { name, region, at: routeCards(region, name).findIndex(rc => rc.contains(card)) };
  }
  return null;
}
const cardAt = (region: HTMLElement, name: string, at: number) => routeCards(region, name)[at].querySelector<HTMLElement>('.rc-main')!;

describe('scheda Meta: lista e dettaglio', () => {
  it('la lista ha tutte le minacce della prova, dalla peggiore, e all\'apertura è scelta la prima', async () => {
    await openMeta();
    const rows = teamBreakthrough(SETS3, fixtureData)!.rows;
    const list = options();
    expect(list).toHaveLength(rows.length);
    const scores = list.map(el => parse(el).score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
    expect(list[0]).toHaveAttribute('aria-selected', 'true');
    const first = parse(list[0]).name;
    expect(detail(first).querySelector('.rc-banner .rc-name')).toHaveTextContent(first);
  });

  it('il clic su un\'altra minaccia la mostra nel dettaglio; le frecce cambiano la scelta', async () => {
    const user = await openMeta();
    const other = options()[3];
    const name = parse(other).name;
    await user.click(other);
    expect(other).toHaveAttribute('aria-selected', 'true');
    expect(detail(name).querySelector('.rc-banner .rc-name')).toHaveTextContent(name);
    await user.keyboard('{ArrowDown}');
    const next = options()[4];
    expect(next).toHaveAttribute('aria-selected', 'true');
    expect(detail(parse(next).name)).toBeInTheDocument();
  });

  it('una carta per ogni membro che la chiude: prima la migliore ("Migliore"), poi dalla più economica; niente "Da non mandare" (2026-12-05)', async () => {
    const user = await openMeta();
    const rows = teamBreakthrough(SETS3, fixtureData)!.rows;
    const closerOf = (row: (typeof rows)[number]) => row.steps.at(-1)?.species;
    const index = options().findIndex(el => { const row = rows.find(r => r.species === parse(el).name)!; return row.routes.some(r => r.species !== closerOf(row)); });
    expect(index).toBeGreaterThanOrEqual(0);
    const name = parse(options()[index]).name;
    const row = rows.find(r => r.species === name)!;
    await user.click(options()[index]);
    const region = detail(name);
    const others = [...new Set(row.routes.filter(r => r.species !== closerOf(row)).sort((a, b) => a.lost - b.lost).map(r => r.species))];
    expect(closersOf(region, name)).toEqual([closerOf(row), ...others]);
    const cards = routeCards(region, name);
    expect(cards[0]).toHaveClass('best');
    expect(cards[0].querySelector('.rc-flag')).toHaveTextContent('Migliore');
    for (const card of cards.slice(1)) expect(card.querySelector('.rc-flag')).toBeNull();
    // Il banner dice quante strade
    expect(region.querySelector('.rc-banner')).toHaveTextContent(`${cards.length} strade per fermarla`);
    // Ogni carta ha i suoi turni
    for (const n of closersOf(region, name)) expect(within(region).getByRole('button', { name: `Vedi i turni: come la ferma ${n}` })).toBeInTheDocument();
    // Niente più "Da non mandare" (2026-12-04, utente: lo spazio serve ai turni)
    expect(region.querySelector('.ma-others, .role-avoid')).toBeNull();
  });

  it('il "?" apre la guida schematica: una frase su come entra chi la ferma e I ruoli coi loro badge (2026-12-05)', async () => {
    const user = await openMeta();
    await user.click(within(panel()).getByRole('button', { name: 'Come funziona Matchup' }));
    const guide = screen.getByRole('dialog', { name: 'Guida: Meta' });
    expect([...guide.querySelectorAll('h4')].map(h => h.textContent)).toEqual(['I ruoli']);
    const rows = [...guide.querySelectorAll('.guide-rows > div')].map(row => [row.querySelector('dt')!.textContent, row.querySelector('dd')!.textContent]);
    expect(guide).toHaveTextContent('Chi la ferma non è mai già in campo');
    expect(guide).not.toHaveTextContent('La giocata');
    expect(rows.map(r => r[0])).toEqual(['Counter', 'Muro', 'Check', 'Revenge', 'In coppia', 'Logoramento', 'Non mandarlo']);
    // Ogni ruolo è il badge delle carte, col suo colore
    expect([...guide.querySelectorAll('dt .ma-role')].map(b => b.className)).toEqual(['counter', 'wall', 'check', 'revenge', 'inPlay', 'chip', 'avoid'].map(r => `ma-role role-${r}`));
    for (const [, dd] of rows) expect(dd!.length).toBeGreaterThan(10);
    expect(guide).not.toHaveTextContent('La Generale');
    expect(guide).not.toHaveTextContent('Il numero');
    expect(guide).not.toHaveTextContent('nessuno prevede le mosse');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Guida: Meta' })).toBeNull();
  });

  it('cambiando il team la lista si aggiorna e la minaccia scelta resta', async () => {
    const user = await openMeta();
    const other = options()[5];
    const name = parse(other).name;
    await user.click(other);
    await user.click(screen.getByRole('button', { name: 'Rimuovi Gholdengo' }));
    const region = detail(name);
    const known = new Set(playersOf(region));
    expect(known.has('Gholdengo')).toBe(false);
    expect(known.size).toBeGreaterThanOrEqual(1);
    expect(options().find(el => parse(el).name === name)).toHaveAttribute('aria-selected', 'true');
  });
});

describe('scheda Meta: "Altre strade", le altre vie per far entrare chi la chiude (2026-12-05)', () => {
  it('il clic su una carta col +N apre la tendina: in cima la via in uso, sotto le altre; il clic su un\'altra la mette sulla carta; Esc chiude', async () => {
    const user = await openMeta();
    const found = await pickWithAlts(user);
    expect(found).not.toBeNull();
    const { name, region, at } = found!;
    const card = cardAt(region, name, at);
    const label = card.getAttribute('aria-label')!;
    const n = Number(/Altre (\d+) strade/.exec(label)?.[1] ?? 1);
    expect(card.querySelector('.rc-bub')).toHaveTextContent(`+${n}`);
    await user.click(card);
    expect(card).toHaveAttribute('aria-expanded', 'true');
    const now = within(fan()).getByRole('button', { pressed: true });
    const others = within(fan()).getAllByRole('button', { pressed: false });
    expect(others).toHaveLength(n);
    expect(now.closest('.rc')).toHaveTextContent('In uso');
    for (const other of others) expect(other.closest('.rc')).toHaveTextContent('Altra strada');
    // La via in uso è quella della carta (senza il "+N" detto alla fine)
    expect(label.startsWith(now.getAttribute('aria-label')!)).toBe(true);
    expect(others[0]).toHaveFocus();
    const chosen = others[0].getAttribute('aria-label')!;
    await user.click(others[0]);
    expect(screen.queryByRole('dialog', { name: ALTS })).toBeNull();
    // La scheda resta al suo posto, con la via scelta
    expect(cardAt(region, name, at).getAttribute('aria-label')!.startsWith(chosen)).toBe(true);
    await user.click(cardAt(region, name, at));
    expect(within(fan()).getByRole('button', { pressed: true })).toHaveAccessibleName(chosen);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: ALTS })).toBeNull();
  });

  it('senza altre vie la carta non si apre: niente "+N"', async () => {
    const user = await openMeta();
    for (const option of options()) {
      await user.click(option);
      const name = parse(option).name;
      const region = detail(name);
      if (!region.querySelector('.rc-list')) continue;
      for (const card of routeCards(region, name)) {
        const main = card.querySelector<HTMLElement>('.rc-main')!;
        if (main.tagName === 'BUTTON') continue;
        expect(main).toHaveAttribute('role', 'group');
        expect(main.querySelector('.rc-bub')).toBeNull();
        expect(main).not.toHaveAccessibleName(ALTS);
      }
    }
  });

  it('scelta un\'altra via e cambiata minaccia, tornando si riparte dalla via del motore', async () => {
    const user = await openMeta();
    const { name, region, at } = (await pickWithAlts(user))!;
    const base = cardAt(region, name, at).getAttribute('aria-label');
    await user.click(cardAt(region, name, at));
    await user.click(within(fan()).getAllByRole('button', { pressed: false })[0]);
    expect(cardAt(region, name, at)).not.toHaveAccessibleName(base!);
    const other = options().find(el => parse(el).name !== name)!;
    await user.click(other);
    await user.click(options().find(el => parse(el).name === name)!);
    expect(cardAt(detail(name), name, at)).toHaveAccessibleName(base!);
  });
});

describe('scheda Meta: le strade dopo un cambio di team', () => {
  it('scelta un\'altra via e tolto un membro dal team, nessuna via resta scelta', async () => {
    const user = await openMeta();
    const { name, region, at } = (await pickWithAlts(user))!;
    const closer = closersOf(region, name)[at];
    await user.click(cardAt(region, name, at));
    await user.click(within(fan()).getAllByRole('button', { pressed: false })[0]);
    const other = ['Great Tusk', 'Gholdengo', 'Garchomp'].find(n => n !== closer)!;
    await user.click(screen.getByRole('button', { name: `Rimuovi ${other}` }));
    // Le carte col team nuovo, senza scelte: come dopo un giro su un'altra minaccia (che le azzera sempre)
    const labels = () => routeCards(detail(name), name).map(card => card.querySelector('.rc-main')!.getAttribute('aria-label'));
    const after = labels();
    await user.click(options().find(el => parse(el).name !== name)!);
    await user.click(options().find(el => parse(el).name === name)!);
    expect(labels()).toEqual(after);
  });
});

describe('scheda Meta sul tablet: il foglio della minaccia', () => {
  afterEach(() => vi.unstubAllGlobals());
  const tablet = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 1099px)', media: query, addEventListener() {}, removeEventListener() {} }));
  const threats = () => within(panel()).getAllByRole('button', { name: / su 100/ });

  it('nel foglio il tocco su una carta col +N apre "Altre strade" in un foglio sopra; il tocco su un\'altra via la mette sulla carta', async () => {
    tablet();
    const user = await openMeta();
    let sheet: HTMLElement | null = null;
    for (let i = 0; i < threats().length && !sheet; i++) {
      await user.click(threats()[i]);
      const open = screen.getByRole('dialog');
      if (altCards(open).length) sheet = open;
      else await user.keyboard('{Escape}');
    }
    expect(sheet).not.toBeNull();
    const card = altCards(sheet!)[0];
    const name = sheet!.querySelector('.an-sheet-head h3')!.textContent!;
    const at = routeCards(sheet!, name).findIndex(rc => rc.contains(card));
    await user.click(card);
    const alts = fan();
    expect(alts).toHaveClass('an-sheet');
    const options = within(alts).getAllByRole('button', { pressed: false });
    const chosen = options[0].getAttribute('aria-label')!;
    // In cima la via in uso
    expect(within(alts).getAllByRole('button', { pressed: true })).toHaveLength(1);
    await user.click(options[0]);
    expect(screen.queryByRole('dialog', { name: ALTS })).toBeNull();
    expect(screen.getByRole('dialog', { name })).toBeInTheDocument();
    expect(cardAt(sheet!, name, at).getAttribute('aria-label')!.startsWith(chosen)).toBe(true);
  });

  it('nel foglio il banner e le carte; "Turni" apre i turni sopra il foglio; ‹ › passa alla minaccia vicina', async () => {
    tablet();
    const user = await openMeta();
    await user.click(threats()[0]);
    const sheet = screen.getByRole('dialog');
    expect(sheet.querySelector('.rc-banner')).not.toBeNull();
    expect(sheet.querySelector('.rc-pline .rc-psum')).toHaveTextContent(/strad/);
    expect(sheet.querySelector('.bt')).toBeNull();
    // In cima "Torna alle minacce" al posto della ×, e ‹ › per la minaccia vicina
    expect(within(sheet).getByRole('button', { name: 'Torna alle minacce' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Minaccia precedente' })).toBeDisabled();
    const turns = within(sheet).queryAllByRole('button', { name: /^Vedi i turni: / })[0];
    if (turns) {
      const title = turns.getAttribute('aria-label')!.replace(/^Vedi i turni: c/, 'C');
      await user.click(turns);
      expect(screen.getByRole('dialog', { name: title })).toBeInTheDocument();
      // Esc chiude solo i turni
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: title })).toBeNull();
      expect(sheet).toBeInTheDocument();
    }
    // ‹ › passa alla minaccia successiva senza chiudere la pagina
    const before = sheet.querySelector('.an-sheet-head h3')!.textContent;
    await user.click(within(sheet).getByRole('button', { name: 'Minaccia successiva' }));
    expect(screen.getByRole('dialog').querySelector('.an-sheet-head h3')!.textContent).not.toBe(before);
  });
});

/** Apre i turni di una carta e aspetta il campo (la finestra li conta un fotogramma dopo). */
async function openTurns(user: ReturnType<typeof userEvent.setup>, region: HTMLElement, closer: string) {
  await user.click(within(region).getByRole('button', { name: `Vedi i turni: come la ferma ${closer}` }));
  const dialog = screen.getByRole('dialog', { name: `Come la ferma ${closer}` });
  await waitFor(() => expect(within(dialog).getByRole('group', { name: /^Campo di lotta: / })).toBeInTheDocument());
  return dialog;
}
const field = (dialog: HTMLElement) => within(dialog).getByRole('group', { name: /^Campo di lotta: / });
/** La prima carta della lista con qualcuno che entra prima di chi la chiude (almeno due passi), scelta. */
async function pickLong(user: Awaited<ReturnType<typeof openMeta>>) {
  for (const option of options()) {
    await user.click(option);
    const name = parse(option).name;
    const region = detail(name);
    if (!region.querySelector('.rc-list')) continue;
    const at = routeCards(region, name).findIndex(card => !!card.querySelector('.rc-first .rc-mon img'));
    if (at >= 0) return { name, region, closer: closersOf(region, name)[at]!, first: routeCards(region, name)[at].querySelector('.rc-first .rc-nm')!.textContent! };
  }
  return null;
}

describe('scheda Meta: la minaccia e i turni', () => {
  it('passando sullo sprite della minaccia (nel banner) si apre la carta del suo set (scritto per intero per chi legge)', async () => {
    const user = await openMeta();
    const rows = teamBreakthrough(SETS3, fixtureData)!.rows;
    const name = parse(options()[0]).name;
    const row = rows.find(r => r.species === name)!;
    const region = detail(name);
    const said = region.querySelector('.ma-top-set')!.textContent!;
    if (row.set.item) expect(said).toContain(gameName('item', row.set.item, 'it'));
    expect(said.split(',').length).toBe(row.set.moves.filter(Boolean).length);
    await user.hover(region.querySelector('.rc-banner .ma-top-mon')!);
    await waitFor(() => expect(document.querySelector('.ftip.member')).toBeInTheDocument());
    expect(region.querySelector('.rc-banner .ma-top-score')).toHaveTextContent(`${Math.round(row.score)}/100`);
  });

  it('toccando lo sprite della minaccia la carta del suo set si apre di lato; niente riga del set nella pagina (2026-12-04)', async () => {
    const user = await openMeta();
    const region = detail(parse(options()[0]).name);
    expect(region.querySelector('.ma-kit')).toBeNull();
    const mon = within(region).getByRole('button', { name: /^Il set di / });
    await user.click(mon);
    await waitFor(() => expect(mon).toHaveAttribute('aria-expanded', 'true'));
    expect(document.querySelector('.ftip.member')).toBeInTheDocument();
    await user.click(mon);
    expect(mon).toHaveAttribute('aria-expanded', 'false');
  });

  it('la finestra dei turni parte dal primo colpo di chi entra prima; ◀ ▶ e le linguette dei turni cambiano colpo', async () => {
    const user = await openMeta();
    const long = await pickLong(user);
    expect(long).not.toBeNull();
    const { name, region, closer, first } = long!;
    const dialog = await openTurns(user, region, closer);
    expect(field(dialog)).toHaveAccessibleName(`Campo di lotta: ${first} contro ${name}`);
    expect(within(dialog).getByRole('button', { name: 'Colpo prima' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Colpo dopo' }));
    expect(within(dialog).getByRole('button', { name: 'Colpo prima' })).toBeEnabled();
    // L'ultima linguetta: il turno di chi la chiude
    const tabs = within(within(dialog).getByRole('navigation', { name: /^I colpi/ })).getAllByRole('button');
    await user.click(tabs[tabs.length - 1]);
    expect(tabs[tabs.length - 1]).toHaveAttribute('aria-current', 'step');
    expect(field(dialog)).toHaveAccessibleName(`Campo di lotta: ${closer} contro ${name}`);
  });

  it('i turni: una riga per colpo, detta per intero; il tocco la porta nel campo', async () => {
    const user = await openMeta();
    const { region, closer } = (await pickLong(user))!;
    const dialog = await openTurns(user, region, closer);
    const beats = within(dialog.querySelector<HTMLElement>('.ts-beats')!).getAllByRole('button');
    expect(beats.length).toBeGreaterThan(0);
    for (const beat of beats) expect(beat.textContent!.length).toBeGreaterThan(0);
    expect(beats[0]).toHaveAttribute('aria-current', 'true');
    if (beats.length > 1) {
      await user.click(beats[1]);
      expect(beats[1]).toHaveAttribute('aria-current', 'true');
      expect(within(dialog).getByRole('button', { name: 'Colpo prima' })).toBeEnabled();
    }
  });

  it('cambiando via la finestra dei turni riparte dal primo colpo', async () => {
    const user = await openMeta();
    const { name, region, at } = (await pickWithAlts(user))!;
    const closer = closersOf(region, name)[at]!;
    let dialog = await openTurns(user, region, closer);
    await user.click(within(dialog).getByRole('button', { name: 'Colpo dopo' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: `Come la ferma ${closer}` })).toBeNull();
    await user.click(cardAt(region, name, at));
    await user.click(within(fan()).getAllByRole('button', { pressed: false })[0]);
    dialog = await openTurns(user, region, closer);
    expect(within(dialog).getByRole('button', { name: 'Colpo prima' })).toBeDisabled();
  });
});

describe('scheda Meta: Generale', () => {
  async function openGeneral() {
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} loadSource={async () => fixtureData} />);
    await user.click(screen.getByLabelText('Testo Showdown'));
    await user.paste(TEAM3);
    await user.click(screen.getByRole('button', { name: 'Importa' }));
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    await user.click(within(views()).getByRole('tab', { name: 'Meta' }));
    return user;
  }
  const general = () => within(panel()).getByRole('table', { name: 'Meta: Generale' });
  const rows = () => teamBreakthrough(SETS3, fixtureData)!.rows;

  it('due sottoschede, si parte da Generale', async () => {
    await openGeneral();
    const tabs = within(panel()).getAllByRole('tab').filter(tab => ['Generale', 'Matchup'].includes(tab.textContent ?? ''));
    expect(tabs.map(tab => tab.textContent)).toEqual(['Generale', 'Matchup']);
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  });

  it('una riga per membro col conto /N e "la chiude"; la somma delle chiusure torna', async () => {
    await openGeneral();
    const n = rows().length;
    const members = within(general()).getAllByRole('row').filter(row => row.classList.contains('mg-member'));
    expect(members).toHaveLength(3);
    for (const row of members) expect(row.querySelector('.kob-count-num')).toHaveTextContent(new RegExp(`/${n}$`));
    const closes = members.reduce((sum, row) => sum + Number(row.querySelector('.mg-closes')!.textContent), 0);
    const closed = rows().filter(r => { const last = r.steps[r.steps.length - 1]; return last && !last.anon && (last.result === 'closes' || last.result === 'stops'); }).length;
    expect(closes).toBe(closed);
  });

  it('Team coverage: le fasce, "Senza risposta" sempre presente', async () => {
    await openGeneral();
    const team = general().querySelector('.og-total')!;
    expect(team.querySelector('.mg-none')).not.toBeNull();
    const total = [...team.querySelectorAll('.kob:not(.rest) .kob-num b')].reduce((sum, b) => sum + Number(b.textContent), 0);
    expect(total).toBe(rows().length);
  });

  it('passando su un pezzo si vedono le minacce; il clic apre Matchup sulla peggiore del pezzo', async () => {
    const user = await openGeneral();
    const piece = general().querySelector<HTMLElement>('.og-total .kob.pick')!;
    await user.hover(piece);
    await waitFor(() => expect(document.querySelector('.kot.mg-tip')).not.toBeNull());
    const first = document.querySelector('.kot.mg-tip .mg-tip-mon')!.getAttribute('data-species')!;
    await user.click(piece);
    expect(within(panel()).getByRole('tab', { name: /^Matchup/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(threatList()).getByRole('option', { selected: true })).toHaveAccessibleName(new RegExp(`^${first}, `));
  });
});
