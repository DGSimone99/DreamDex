import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CHOICE, DEFAULT_MEMORY, type FormatChoice, showAllFormats } from '../../src/engine/formatChoice';
import { initGames } from '../../src/engine/games';
import { t as translate, type MessageKey } from '../../src/i18n';
import { LangProvider } from '../../src/i18n/react';
import { FormatDialog } from '../../src/ui/FormatDialog';
import { choiceName, choiceSummary } from '../../src/ui/formatName';

// Questi test coprono anche i tier nascosti e i Giochi: tutti i formati visibili come prima del 2026-12-05
beforeAll(() => showAllFormats(true));
afterAll(() => showAllFormats(false));

afterEach(() => initGames(null));

const open = (choice: FormatChoice = DEFAULT_CHOICE, family = choice.family) => {
  const onPick = vi.fn();
  const onClose = vi.fn();
  render(<LangProvider lang="it"><FormatDialog choice={choice} memory={DEFAULT_MEMORY} family={family} onPick={onPick} onClose={onClose} /></LangProvider>);
  return { onPick, onClose, dialog: screen.getByRole('dialog', { name: 'Scegli il formato' }) };
};
const radio = (name: string, value: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!;

describe('finestra Scegli il formato', () => {
  it('cambiare linguetta non cambia il formato; Conferma prende la scelta della linguetta aperta e chiude', async () => {
    const user = userEvent.setup();
    const { onPick, onClose } = open();
    await user.click(radio('format-family', 'free'));
    expect(onPick).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Usa / }));
    expect(onPick).toHaveBeenCalledWith(DEFAULT_MEMORY.free);
    expect(onClose).toHaveBeenCalled();
  });

  it('il pulsante di conferma dice quale formato userà', async () => {
    const user = userEvent.setup();
    open();
    // Senza modifiche il pulsante chiude e basta
    expect(screen.getByRole('button', { name: 'Chiudi senza cambiare il formato' })).toBeInTheDocument();
    await user.click(radio('format-tier', 'ubers'));
    expect(screen.getByRole('button', { name: 'Usa National Dex Ubers' })).toBeInTheDocument();
    await user.click(radio('format-family', 'free'));
    expect(screen.getByRole('button', { name: 'Usa No Format' })).toBeInTheDocument();
  });

  it('una scheda con modifiche non confermate ha il segno', async () => {
    const user = userEvent.setup();
    open();
    const tab = () => radio('format-family', 'competitive').closest('label')!;
    expect(tab()).not.toHaveTextContent('modifiche non confermate');
    await user.click(radio('format-tier', 'uu'));
    expect(tab()).toHaveTextContent('modifiche non confermate');
    expect(radio('format-family', 'free').closest('label')!).not.toHaveTextContent('modifiche non confermate');
  });

  it('Lotta e Tier vengono subito dopo la generazione, prima delle opzioni avanzate', () => {
    open();
    const tier = radio('format-tier', 'ou');
    const battle = radio('format-battle', 'singles');
    const advanced = screen.getByRole('checkbox', { name: 'Ignora ban' });
    const natdex = radio('format-gen', 'natdex');
    expect(natdex.compareDocumentPosition(battle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(battle.compareDocumentPosition(tier) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tier.compareDocumentPosition(advanced) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('il Tab resta dentro la finestra', async () => {
    const user = userEvent.setup();
    const { dialog } = open();
    for (let i = 0; i < 40; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
  });

  it('Annulla chiude senza cambiare il formato', async () => {
    const user = userEvent.setup();
    const { onPick, onClose } = open();
    await user.click(radio('format-tier', 'ubers'));
    await user.click(screen.getByRole('button', { name: 'Annulla' }));
    expect(onPick).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('le scelte di una linguetta restano passando a un\'altra e tornando', async () => {
    const user = userEvent.setup();
    const { onPick } = open();
    await user.click(radio('format-tier', 'uu'));
    await user.click(radio('format-family', 'free'));
    await user.click(radio('format-family', 'competitive'));
    await user.click(screen.getByRole('button', { name: /^Usa / }));
    expect(onPick).toHaveBeenCalledWith({ ...DEFAULT_CHOICE, tier: 'UU' });
  });

  it('il tier cambia il formato', async () => {
    const user = userEvent.setup();
    const { onPick } = open();
    await user.click(radio('format-tier', 'ubers'));
    expect(onPick).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Usa / }));
    expect(onPick).toHaveBeenCalledWith({ ...DEFAULT_CHOICE, tier: 'Ubers' });
  });

  it('passando a Gen 9 dal Doppio si resta in Doppio (Gen 9 Doubles OU)', async () => {
    const user = userEvent.setup();
    const { onPick } = open({ ...DEFAULT_CHOICE, battle: 'doubles' });
    await user.click(radio('format-gen', '9'));
    await user.click(screen.getByRole('button', { name: /^Usa / }));
    expect(onPick).toHaveBeenCalledWith({ ...DEFAULT_CHOICE, gen: 9, battle: 'doubles' });
  });

  it('VGC e Champions si vedono ma sono spente; niente generazioni passate', () => {
    const { dialog } = open();
    expect(within(dialog).getByRole('radio', { name: /VGC/ })).toBeDisabled();
    expect(within(dialog).getByRole('radio', { name: /Champions/ })).toBeDisabled();
    expect(within(dialog).queryByRole('radio', { name: /Gen 7/ })).toBeNull();
  });

  it('niente pulsante del meta e niente limite di generazione su Smogon', () => {
    const { dialog } = open();
    expect(within(dialog).queryByRole('button', { name: /meta/i })).toBeNull();
    expect(document.querySelector('input[name="format-genlimit"]')).toBeNull();
  });

  it('senza dati dei giochi la linguetta Giochi è spenta; con i dati si sceglie e mostra le opzioni', async () => {
    open();
    expect(radio('format-family', 'game')).toBeDisabled();
  });

  it('Giochi: opzioni del gioco e logo', async () => {
    initGames({ sv: { dex: ['sprigatito'] } });
    const user = userEvent.setup();
    const game: FormatChoice = DEFAULT_MEMORY.game;
    const { onPick, dialog } = open(game);
    expect(within(dialog).getByRole('img', { name: 'Pokémon Scarlatto' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Tutto il Pokédex' }));
    await user.click(within(dialog).getByRole('button', { name: /^Usa / }));
    expect(onPick).toHaveBeenCalledWith({ ...game, allPokedex: true });
  });

  it('No Format: limite di generazione e Più Mega, niente testo sulle hackrom', async () => {
    const user = userEvent.setup();
    const free: FormatChoice = DEFAULT_MEMORY.free;
    const { onPick, dialog } = open(free);
    expect(dialog).toHaveTextContent('Tutto ammesso: niente tier, niente ban, niente meta.');
    expect(dialog).not.toHaveTextContent(/hackrom/i);
    await user.click(radio('format-genlimit', '7'));
    await user.click(within(dialog).getByRole('button', { name: /^Usa / }));
    expect(onPick).toHaveBeenCalledWith({ ...free, genLimit: 7 });
  });

  it('Esc e × chiudono', async () => {
    const user = userEvent.setup();
    const { onClose, dialog } = open();
    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Chiudi' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('nome e riassunto del formato', () => {
  const t = (key: MessageKey, values?: Record<string, string | number>) => translate('it', key, values);
  it('competitivo, gioco, No Format', () => {
    expect(choiceName({ ...DEFAULT_CHOICE, gen: 9, tier: 'Anything Goes' }, t)).toBe('Gen 9 Anything Goes');
    expect(choiceSummary({ ...DEFAULT_CHOICE, battle: 'doubles', ignoreBans: true }, t)).toEqual(['Smogon', 'Doppio', 'Ban ignorati']);
    expect(choiceName(DEFAULT_MEMORY.game, t)).toBe('Scarlatto e Violetto');
    expect(choiceSummary({ ...DEFAULT_MEMORY.game, allPokedex: true, legendaries: true }, t)).toEqual(['Gen 9', 'Tutto il Pokédex', 'Leggendari']);
    expect(choiceName(DEFAULT_MEMORY.free, t)).toBe('No Format');
    expect(choiceSummary({ family: 'free', genLimit: 7, multipleMegas: true }, t)).toEqual(['Fino alla Gen 7', 'Più Mega']);
  });
});

describe('sul sito solo OU e Giochi in arrivo', () => {
  beforeAll(() => showAllFormats(false));
  afterAll(() => showAllFormats(true));

  it('i tier sono solo OU, con la voce spenta degli altri formati', async () => {
    const user = userEvent.setup();
    const { dialog } = open();
    const tiers = () => [...document.querySelectorAll<HTMLInputElement>('input[name="format-tier"]')].map(x => x.value);
    expect(tiers()).toEqual(['ou']);
    expect(within(dialog).getByText('Altri formati in arrivo')).toBeInTheDocument();
    await user.click(radio('format-gen', '9'));
    expect(tiers()).toEqual(['gen9ou']);
  });

  it('Giochi viene dopo No Format, spento e con la targhetta in arrivo', () => {
    initGames({ sv: { dex: ['sprigatito'] } });
    open();
    const game = radio('format-family', 'game');
    expect(game).toBeDisabled();
    expect(game.closest('label')!).toHaveTextContent('in arrivo');
    expect(radio('format-family', 'free').compareDocumentPosition(game) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
