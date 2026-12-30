import { COMMUNITY_FORMATS, type CommunityFormat, type PublishedTeam, type TeamVote } from '../../shared/community';
import { DEFAULT_CHOICE, tiersFor, type CompetitiveChoice, type FormatChoice } from '../engine/formatChoice';
import type { FormatId } from '../engine/format';
import { monKey } from '../engine/monKey';
import { exportShowdown, importShowdown, type TeamSet } from '../engine/sets';
import type { TournamentTeam } from '../engine/tournamentTeams';
import type { MessageKey } from '../i18n';
import { plainText } from '../ui/plainText';

type T = (key: MessageKey, values?: Record<string, string | number>) => string;

/** Un team della Community: da torneo (`cup`, dai dati del sito) o pubblicato da un Trainer. */
export interface Entry {
  id: string;
  name: string;
  author: string;
  team: TeamSet[];
  text: string;
  /** Il formato, come lo si sceglie nella barra laterale (senza = non si sa). */
  choice?: FormatChoice;
  /** null = si sta ancora calcolando; senza = non ne ha uno (team preferiti di un profilo). */
  vote?: TeamVote | null;
  published?: PublishedTeam;
}

/** I team da torneo della fonte, nell'ordine di Smogon. */
export const cupEntries = (teams: TournamentTeam[], format: CommunityFormat): Entry[] =>
  teams.map(({ name, author, team, vote }, i) => ({ id: `cup-${format}-${i}`, name, author, team, text: exportShowdown(team), choice: choiceFor(format), vote: vote ?? null }));

const entries = new WeakMap<PublishedTeam, Entry>();
/** Un team pubblicato (il testo si legge una volta sola). */
export function trainerEntry(published: PublishedTeam): Entry {
  let entry = entries.get(published);
  if (!entry) {
    const { code, name, trainer, text, format, vote } = published;
    entry = { id: code, name, author: trainer.name, team: importShowdown(text).sets.slice(0, 6), text, choice: choiceFor(format), vote, published };
    entries.set(published, entry);
  }
  return entry;
}

/** Il nome da mostrare: molti team da torneo non ne hanno uno. */
export const entryName = (entry: Pick<Entry, 'name' | 'author'>, t: T): string =>
  entry.name || (entry.author ? t('fill.teamBy', { author: entry.author }) : t('community.cupUnnamed'));

/** Il team ha tutti questi Pokémon (chiavi di `monKey`)? */
export function hasMons(team: TeamSet[], keys: string[]): boolean {
  const own = new Set(team.map(monKey));
  return keys.every(key => own.has(key));
}

/** Il nome del team contiene questo pezzo (senza badare a maiuscole e accenti)? */
export const hasName = (name: string, part: string): boolean => plainText(name).includes(plainText(part.trim()));

/** Il formato da cui parte la Community: quello in uso, se ci si pubblica; se no il primo. */
export const communityFormat = (formatId: FormatId): CommunityFormat =>
  COMMUNITY_FORMATS.find(id => id === formatId) ?? COMMUNITY_FORMATS[0];

const CHOICES: Record<CommunityFormat, Pick<CompetitiveChoice, 'gen' | 'battle'>> = {
  ou: { gen: 'natdex', battle: 'singles' },
  natdexdoubles: { gen: 'natdex', battle: 'doubles' },
  gen9ou: { gen: 9, battle: 'singles' },
  gen9doublesou: { gen: 9, battle: 'doubles' },
};
/** La scelta del formato (barra laterale) che corrisponde a un formato della Community. */
export const choiceFor = (format: CommunityFormat): CompetitiveChoice => {
  const { gen, battle } = CHOICES[format];
  const tier = tiersFor(gen, battle).find(x => x.formatId === format)?.tier ?? DEFAULT_CHOICE.tier;
  return { ...DEFAULT_CHOICE, gen, battle, tier };
};
