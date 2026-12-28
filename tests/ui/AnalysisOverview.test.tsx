import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../../src/App';
import { fixtureData } from '../fixtures/data';
import type { TeamProblem } from '../../src/engine/problems';
import { FixRow } from '../../src/ui/dashboard/FixRow';
import { LangProvider } from '../../src/i18n/react';

// File lento (calcola le proposte o monta l'App intera): sotto il carico della suite completa supera i 15 s del default
vi.setConfig({ testTimeout: 60000 });

const panel = () => document.getElementById('panel-analysis')!;
const views = () => within(panel()).getByRole('tablist', { name: 'Sezioni dell\'Analisi' });

async function setup(names: string[] = ['Great Tusk', 'Gholdengo']) {
  const user = userEvent.setup();
  render(<App initialLang="it" data={fixtureData} />);
  for (const name of names) await user.type(screen.getByLabelText('Aggiungi Pokémon'), `${name}{Enter}`);
  await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
  return user;
}

async function importTeam(text: string) {
  const user = userEvent.setup();
  render(<App initialLang="it" data={fixtureData} />);
  await user.click(screen.getByLabelText('Testo Showdown'));
  await user.paste(text);
  await user.click(screen.getByRole('button', { name: 'Importa' }));
  await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
  return user;
}

describe('Panoramica di Analisi', () => {
  it('il cruscotto: quattro sezioni coi titoli, senza "Cosa fare" e "Minacce non gestite"', async () => {
    await setup();
    for (const title of ['Riassunto', 'Copertura', 'Ruoli', 'Velocità']) {
      expect(within(panel()).getByRole('heading', { name: title })).toBeInTheDocument();
    }
    expect(within(panel()).queryByRole('heading', { name: 'Cosa fare' })).toBeNull();
    expect(within(panel()).queryByRole('heading', { name: 'Minacce non gestite' })).toBeNull();
    expect(within(panel()).getByRole('table', { name: 'Copertura' })).toBeInTheDocument();
  });

  it('il cruscotto è ampio solo col team ridotto', async () => {
    const user = await setup();
    const dash = () => panel().querySelector('.dash')!;
    expect(dash()).not.toHaveAttribute('data-density', 'roomy');
    await user.click(screen.getByRole('button', { name: 'Comprimi team' }));
    expect(dash()).toHaveAttribute('data-density', 'roomy');
    await user.click(screen.getByRole('button', { name: 'Espandi team' }));
    expect(dash()).not.toHaveAttribute('data-density', 'roomy');
  });

  it('un link apre la sua linguetta', async () => {
    const user = await setup();
    await user.click(within(panel()).getByRole('button', { name: /^Offesa/ }));
    expect(within(views()).getByRole('tab', { name: 'Offesa' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Copertura: Offesa e Difesa aprono la loro Coverage tipi', async () => {
    const user = await setup();
    await user.click(within(panel()).getByRole('button', { name: /^Offesa/ }));
    expect(within(panel()).getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
    await user.click(within(views()).getByRole('tab', { name: 'Panoramica' }));
    await user.click(within(panel()).getByRole('button', { name: /^Difesa/ }));
    expect(within(views()).getByRole('tab', { name: 'Difesa' })).toHaveAttribute('aria-selected', 'true');
    expect(within(panel()).getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
  });

  it("Ruoli e Velocità: tutta la barra del titolo è un link (i Ruoli a Bonus/Malus, sottoscheda Ruoli)", async () => {
    const user = await setup();
    for (const [name, link, tab] of [['Ruoli', 'Apri i Ruoli nella scheda Ruoli e Bonus', 'Ruoli e Bonus'], ['Velocità', 'Apri la scheda Velocità', 'Velocità']] as const) {
      const head = within(panel()).getByRole('region', { name }).querySelector('.dash-head')!;
      expect(head).toHaveClass('is-link');
      await user.click(within(head as HTMLElement).getByRole('button', { name: link }));
      expect(within(views()).getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      if (name === 'Ruoli') expect(within(panel()).getByRole('tab', { name: 'Ruoli' })).toHaveAttribute('aria-selected', 'true');
      await user.click(within(views()).getByRole('tab', { name: 'Panoramica' }));
    }
    // Copertura ha due link: la barra non è un link
    expect(within(panel()).getByRole('region', { name: 'Copertura' }).querySelector('.dash-head')).not.toHaveClass('is-link');
  });

  it('un membro solo: niente "nessun problema", l\'invito ad aggiungerne', async () => {
    await setup(['Great Tusk']);
    // In fondo, nella striscia neutra del team incompleto (non un titolo grande in cima)
    const strip = within(panel()).getByRole('region', { name: 'Da sistemare' });
    expect(strip).toHaveClass('fix-row', 'building');
    expect(strip).toHaveTextContent(/^1 di 6 nel teamAggiungi un altro Pokémon/);
    expect(within(panel()).queryByText('Nessun problema da sistemare')).toBeNull();
    expect(within(panel()).getByText('Le sinergie arrivano col secondo Pokémon')).toBeInTheDocument();
  });

  it('team vuoto: l\'invito con un pulsante e le quattro carte della Panoramica vuote con cosa mostreranno', async () => {
    render(<App initialLang="it" data={fixtureData} />);
    await userEvent.setup().click(screen.getByRole('tab', { name: /^Analisi/ }));
    expect(within(panel()).getAllByRole('button', { name: 'Aggiungi un Pokémon' })).toHaveLength(1);
    expect([...panel().querySelectorAll('.dash.ghost > section')].map(r => r.getAttribute('aria-label'))).toEqual(['Riassunto', 'Copertura', 'Ruoli', 'Velocità']);
    expect(within(panel()).getByRole('region', { name: 'Ruoli' })).toHaveTextContent('I ruoli che servono al team e chi li copre');
  });

  it('meta spento: "Meta spento" e metà del tier', async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={{ ...fixtureData, ignoreMeta: true }} />);
    await user.type(screen.getByLabelText('Aggiungi Pokémon'), 'Great Tusk{Enter}');
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    // Meta spento: nel Riassunto niente Minacce
    expect(within(within(panel()).getByRole('region', { name: 'Riassunto' })).queryByText('Minacce')).toBeNull();
    expect(within(panel()).getByRole('region', { name: 'Velocità' })).toHaveTextContent(/metà del formato/);
  });

  it("team di 3 senza statistiche: il Riassunto c'è, nessun crash, niente Minacce", async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={{ ...fixtureData, stats: null, sets: null }} />);
    for (const name of ['Great Tusk', 'Gholdengo', 'Dragapult']) await user.type(screen.getByLabelText('Aggiungi Pokémon'), `${name}{Enter}`);
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    const summary = within(panel()).getByRole('region', { name: 'Riassunto' });
    expect(within(summary).getByRole('heading', { name: 'Meteo e campi' })).toBeInTheDocument();
    expect(within(summary).getByRole('heading', { name: 'Trappole' })).toBeInTheDocument();
    expect(within(summary).queryByText('Minacce')).toBeNull();
  });

  it('niente più tessera Bonus/Malus; "Trova chi lo risolve" solo nella riga Da sistemare', async () => {
    await setup(['Great Tusk', 'Dragapult']);
    // Le linguette dell'Analisi hanno "Bonus/Malus": si guarda solo la Panoramica, dove c'è solo la riga in fondo al Riassunto
    const overview = panel().querySelector<HTMLElement>('.overview')!;
    for (const el of overview.querySelectorAll('.dash-card')) if (!el.classList.contains('dash-summary')) expect(el).not.toHaveTextContent(/Bonus\/Malus/);
    for (const button of within(panel()).queryAllByRole('button', { name: /Trova chi lo risolve/ })) expect(button.closest('.fix-row')).not.toBeNull();
    expect(panel().querySelector('.summary-tile, .summary-strip')).toBeNull();
  });

  it('niente più numeri chiave, colonne Problemi/Soluzioni o blocco Bonus/Malus', async () => {
    await setup(['Great Tusk', 'Dragapult']);
    expect(within(panel()).queryByRole('group', { name: 'Numeri chiave' })).toBeNull();
    expect(within(panel()).queryByRole('group', { name: /^Bonus\/Malus/ })).toBeNull();
    expect(panel().querySelector('.problem-group')).toBeNull();
  });

  it('niente segno con le note sul voto nella Panoramica (meta e stall)', async () => {
    await setup();
    expect(within(panel()).queryByText(/Col meta del formato/)).toBeNull();
    expect(panel().querySelector('.overview-headline .alert-mark')).toBeNull();
  });

  it('team stall: niente più la nota "valutato come stall"', async () => {
    await importTeam([
      'Dondozo @ Leftovers\nAbility: Unaware\nEVs: 252 HP / 252 Def / 4 SpD\nImpish Nature\n- Body Press\n- Liquidation\n- Rest\n- Sleep Talk',
      'Blissey @ Leftovers\nAbility: Natural Cure\nEVs: 4 HP / 252 Def / 252 SpD\nBold Nature\n- Protect\n- Seismic Toss\n- Toxic\n- Wish',
      'Clodsire @ Leftovers\nAbility: Unaware\nEVs: 252 HP / 4 Def / 252 SpD\nCareful Nature\n- Amnesia\n- Poison Jab\n- Recover\n- Spikes',
      'Corviknight @ Leftovers\nAbility: Pressure\nEVs: 252 HP / 168 Def / 88 SpD\nImpish Nature\n- Body Press\n- Defog\n- Iron Defense\n- Roost',
      'Gliscor @ Toxic Orb\nAbility: Poison Heal\nEVs: 244 HP / 248 Def / 16 Spe\nImpish Nature\n- Earthquake\n- Protect\n- Stealth Rock\n- Toxic',
      'Toxapex @ Rocky Helmet\nAbility: Regenerator\nEVs: 252 HP / 252 Def / 4 SpD\nBold Nature\n- Knock Off\n- Recover\n- Scald\n- Toxic Spikes',
    ].join('\n\n'));
    expect(within(panel()).queryByText(/Valutato come stall/)).toBeNull();
  });

  // Riga Membri messa da parte: il test torna quando trova posto
  it.skip('membro uno alla volta, con frecce e ritorno', async () => {
    const user = await setup();
    const members = within(panel()).getByRole('region', { name: 'Membri' });
    await user.click(within(members).getByRole('button', { name: /^Great Tusk/ }));
    const profile = within(panel()).getByRole('region', { name: 'Great Tusk' });
    await user.click(within(profile).getByRole('button', { name: 'Successivo: Gholdengo' }));
    expect(within(panel()).getByRole('region', { name: 'Gholdengo' })).toBeInTheDocument();
    await user.click(within(panel()).getByRole('button', { name: 'Torna alla Panoramica' }));
    expect(within(panel()).getByRole('region', { name: 'Membri' })).toBeInTheDocument();
  });

  // Riga Membri messa da parte: il test torna quando trova posto
  it.skip('membro rimosso: si torna alla Panoramica', async () => {
    const user = await setup();
    await user.click(within(within(panel()).getByRole('region', { name: 'Membri' })).getByRole('button', { name: /^Gholdengo/ }));
    expect(within(panel()).getByRole('region', { name: 'Gholdengo' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Rimuovi Gholdengo' }));
    expect(within(panel()).queryByRole('region', { name: 'Gholdengo' })).toBeNull();
    expect(within(panel()).getByRole('region', { name: 'Membri' })).toBeInTheDocument();
  });

  it('niente riga Membri nella Panoramica', async () => {
    await setup();
    expect(within(panel()).queryByRole('region', { name: 'Membri' })).toBeNull();
  });

  it('team vuoto: invito ad aggiungere Pokémon', async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} />);
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    expect(within(panel()).getByText(/Aggiungi un Pokémon per vedere/)).toBeInTheDocument();
  });
});

describe('Panoramica: rifinitura', () => {
  // Riga Membri messa da parte: il test torna quando trova posto
  it.skip('un posto libero porta a scegliere un Pokémon', async () => {
    const user = await setup();
    await user.click(within(within(panel()).getByRole('region', { name: 'Membri' })).getAllByRole('button', { name: 'Posto libero: aggiungi un Pokémon' })[0]);
    expect(screen.getByRole('tab', { name: /^Pokémon/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('niente giudizio in cima; il tipo di team sta in cima al Riassunto', async () => {
    await setup(['Great Tusk', 'Gholdengo', 'Kingambit', 'Dragapult', 'Corviknight', 'Toxapex']);
    expect(panel().querySelector('.overview-headline')).toBeNull();
    const summary = within(panel()).getByRole('region', { name: 'Riassunto' });
    expect(summary.querySelector('.sum-arch')).not.toBeNull();
    expect(summary.querySelector('.sum-arch')).not.toHaveTextContent('—');
  });

  it('il "?" accanto al tipo di team apre la guida ai tipi; la scheda Panoramica non ha "?"', async () => {
    const user = userEvent.setup();
    await setup(['Great Tusk', 'Gholdengo', 'Kingambit', 'Dragapult', 'Corviknight', 'Toxapex']);
    expect(within(panel()).queryByRole('button', { name: /^Come funziona/ })).toBeNull();
    const help = within(within(panel()).getByRole('region', { name: 'Riassunto' })).getByRole('button', { name: 'Tipi di team: come si riconoscono' });
    await user.click(help);
    const dialog = screen.getByRole('dialog', { name: 'Tipi di team' });
    // Ogni tipo coi suoi sei posti, letti come frase corta
    expect(within(dialog).getAllByRole('img').map(img => img.getAttribute('aria-label'))).toEqual([
      '6 attaccanti', '4–6 attaccanti robusti, max 2 muri', 'Mix di attaccanti e muri', 'Quasi tutti muri, 1–2 attaccanti', '6 muri',
    ]);
    expect(dialog.querySelectorAll('.tt-pips')[0].querySelectorAll('.tt-pip.a')).toHaveLength(6);
    expect(dialog).toHaveTextContent(/Meteo.*Chi lo porta.*1\+ che lo sfruttano.*Distortozona.*Chi la porta.*2\+ Pokémon lenti/);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(help).toHaveFocus();
  });
});

describe('Panoramica: correzioni della revisione', () => {
  // Riga Membri messa da parte: il test torna quando trova posto
  it.skip('membro aperto poi tolto: aggiungendo un altro Pokémon si torna alla Panoramica, non al suo profilo', async () => {
    const user = await setup();
    await user.click(within(within(panel()).getByRole('region', { name: 'Membri' })).getByRole('button', { name: /^Gholdengo/ }));
    await user.click(screen.getByRole('button', { name: 'Rimuovi Gholdengo' }));
    await user.click(screen.getByRole('tab', { name: /^Pokémon/ }));
    await user.type(screen.getByLabelText('Aggiungi Pokémon'), 'Kingambit{Enter}');
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    expect(within(panel()).queryByRole('region', { name: 'Kingambit' })).toBeNull();
    expect(within(panel()).getByRole('region', { name: 'Membri' })).toBeInTheDocument();
  });

  it('team vuoto: le schede d\'area non si aprono a vuoto e poi non saltano', async () => {
    const user = userEvent.setup();
    render(<App initialLang="it" data={fixtureData} />);
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    const defense = within(views()).getByRole('tab', { name: 'Difesa' });
    expect(defense).toHaveAttribute('aria-disabled', 'true');
    await user.click(defense);
    await user.click(screen.getByRole('tab', { name: /^Pokémon/ }));
    await user.type(screen.getByLabelText('Aggiungi Pokémon'), 'Great Tusk{Enter}');
    await user.click(screen.getByRole('tab', { name: /^Analisi/ }));
    expect(within(views()).getByRole('tab', { name: 'Panoramica' })).toHaveAttribute('aria-selected', 'true');
  });

});

describe('Panoramica: Copertura › scheda Meta', () => {
  it('col Meta a sé (singolo col meta) la Copertura ha solo i tipi: niente scheda Meta, i link vanno alle Coverage tipi', async () => {
    const user = await setup(['Great Tusk', 'Gholdengo', 'Kingambit']);
    const card = panel().querySelector<HTMLElement>('.dash-coverage')!;
    expect(within(card).queryByRole('tab', { name: /^Meta/ })).toBeNull();
    expect(card.querySelector('.cov-tile')).toBeNull();
    expect(within(card).getByRole('table', { name: 'Copertura' })).toBeInTheDocument();
    // La scheda Meta dell'Analisi c'è: le minacce stanno lì
    expect(within(views()).getByRole('tab', { name: 'Meta' })).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: /^Difesa/ }));
    expect(within(panel()).getByRole('tab', { name: /^Coverage tipi/ })).toHaveAttribute('aria-selected', 'true');
  });

});

describe('Panoramica: la riga dei problemi', () => {
  const problem = (id: string, serious = false): TeamProblem => ({ id, serious });

  it('nel team vero: quanti problemi e il più serio; il pulsante apre la lista con quello scelto, e si torna', async () => {
    const user = await setup(['Dragapult', 'Garchomp', 'Dragonite', 'Hydreigon']);
    const row = await within(panel()).findByRole('region', { name: 'Da sistemare' }, { timeout: 5000 });
    expect(row).toHaveTextContent(/\d+ problemi/);
    const name = row.textContent!.match(/il più serio: (.+?)Trova/)![1];
    await user.click(within(row).getByRole('button', { name: /Trova chi lo risolve$/ }));
    expect(screen.getByRole('tab', { name: /^Pokémon/ })).toHaveAttribute('aria-selected', 'true');
    expect(await screen.findByRole('button', { name: `Problemi: ${name}` })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Torna all'Analisi" }));
    expect(screen.getByRole('tab', { name: /^Analisi/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('con 2 o più membri niente titolo in cima', async () => {
    await setup();
    expect(panel().querySelector('.overview-headline')).toBeNull();
  });

  it('senza problemi la striscia resta, verde e ferma: "Nessun problema da sistemare", niente link', async () => {
    const user = userEvent.setup();
    const onList = vi.fn();
    render(<LangProvider lang="it"><FixRow problems={[]} first="" onList={onList} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    expect(row).toHaveClass('is-clear');
    expect(row).not.toHaveClass('is-link');
    expect(row).toHaveTextContent('Nessun problema da sistemare');
    expect(within(row).queryByRole('button')).toBeNull();
    await user.click(within(row).getByText('Nessun problema da sistemare'));
    expect(onList).not.toHaveBeenCalled();
  });

  it('senza problemi ma con un’area bassa (C, D): niente "Nessun problema" accanto al voto rosso, gialla e ferma', () => {
    render(<LangProvider lang="it"><FixRow problems={[]} first="" weak={['Velocità']} onList={() => {}} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    expect(row).toHaveClass('minor');
    expect(row).not.toHaveClass('is-link');
    expect(row).toHaveTextContent('Nessun buco grosso: Velocità bassa in media');
  });

  it('l’area bassa pesa poco nel tipo del team: la striscia dice il perché', () => {
    render(<LangProvider lang="it"><FixRow problems={[]} first="" weak={['Velocità']} lightType="Balance" onList={() => {}} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    // Rassicura: tono neutro, non giallo d'avviso
    expect(row).toHaveClass('calm');
    expect(row).not.toHaveClass('minor');
    expect(row).toHaveTextContent('Nessun buco grosso: Velocità bassa, ma in un Balance pesa poco');
  });

  it('"N problemi · il più serio", tutta la riga apre la lista su quello', async () => {
    const user = userEvent.setup();
    const onList = vi.fn();
    render(<LangProvider lang="it"><FixRow problems={[problem('defense:Ice', true), problem('role:pivot')]} first="Ghiaccio in difesa" onList={onList} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    expect(row).toHaveClass('is-link', 'serious');
    expect(row.querySelector('.fix-label')).toHaveTextContent(/^2 problemi$/);
    expect(row.querySelector('.fix-items')).toHaveTextContent(/^il più serio: Ghiaccio in difesa$/);
    expect(within(row).getByRole('button', { name: '2 problemi, il più serio: Ghiaccio in difesa: Trova chi lo risolve' })).toBeInTheDocument();
    await user.click(within(row).getByText('2 problemi'));
    expect(onList).toHaveBeenCalledWith('defense:Ice');
  });

  it('un problema solo: il suo nome e basta; coi soli minori la riga è gialla', () => {
    render(<LangProvider lang="it"><FixRow problems={[problem('role:pivot')]} first="Pivot" onList={() => {}} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    expect(row).toHaveClass('minor');
    expect(row).toHaveTextContent(/^1 problemaPivotTrova chi lo risolve$/);
  });

  it('in inglese', () => {
    render(<LangProvider lang="en"><FixRow problems={[problem('role:pivot')]} first="Pivot" onList={() => {}} /></LangProvider>);
    expect(screen.getByRole('region', { name: 'To fix' })).toHaveTextContent('1 problemPivotFind who solves it');
  });

  it('nessun problema col team incompleto: neutra "5 di 6 nel team · Nessun problema finora", verde solo a team completo', () => {
    const { unmount } = render(<LangProvider lang="it"><FixRow problems={[]} first="" members={5} onList={() => {}} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    expect(row).toHaveClass('building');
    expect(row).not.toHaveClass('is-clear');
    expect(row).toHaveTextContent(/^5 di 6 nel teamNessun problema finora$/);
    unmount();
    render(<LangProvider lang="it"><FixRow problems={[]} first="" members={6} onList={() => {}} /></LangProvider>);
    expect(screen.getByRole('region', { name: 'Da sistemare' })).toHaveClass('is-clear');
  });

  it('team incompleto: striscia neutra "4 di 6 nel team", i problemi nel testo, niente rosso', () => {
    render(<LangProvider lang="it"><FixRow problems={[problem('defense:Ice', true), problem('role:pivot')]} first="Ghiaccio in difesa" members={4} onList={() => {}} /></LangProvider>);
    const row = screen.getByRole('region', { name: 'Da sistemare' });
    expect(row).toHaveClass('is-link', 'building');
    expect(row).not.toHaveClass('serious');
    expect(row.querySelector('.fix-label')).toHaveTextContent(/^4 di 6 nel team$/);
    expect(row.querySelector('.fix-items')).toHaveTextContent(/^2 problemi · il più serio: Ghiaccio in difesa$/);
  });
});
