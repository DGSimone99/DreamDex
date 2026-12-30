import { COMMUNITY_FORMATS, COMMUNITY_LIMITS, type CommunityFormat } from '../../shared/community';
import { battleName } from '../engine/dex';
import { DEFAULT_FORMAT } from '../engine/format';
import { DEFAULT_CHOICE, rulesOf } from '../engine/formatChoice';
import { monKey } from '../engine/monKey';
import { rulesIssues } from '../engine/rulesIssues';
import { exportShowdown, importShowdown, type TeamSet } from '../engine/sets';
import type { Lang, MessageKey } from '../i18n';
import type { SavedTeam } from '../storage';

export type Publishable =
  | { ok: true; sets: TeamSet[]; format: CommunityFormat }
  | { ok: false; reason: { key: MessageKey; values?: Record<string, string | number> } };

/**
 * Un team salvato si può pubblicare? Gli stessi controlli del server (backend/src/community/check.ts), qui solo per dire
 * subito cosa manca: formato della Community, sei Pokémon con almeno una mossa, tutto legale con le regole normali (ban
 * attivi, una Mega sola, niente Custom Skillset).
 */
export function publishable(team: SavedTeam, lang: Lang): Publishable {
  const no = (key: MessageKey, values?: Record<string, string | number>): Publishable => ({ ok: false, reason: { key, values } });
  const choice = team.choice ?? DEFAULT_CHOICE;
  const format = choice.family === 'competitive' ? COMMUNITY_FORMATS.find(id => id === rulesOf(choice).formatId) : undefined;
  if (!format) return no('community.no.format');
  const { sets, errors, missing } = importShowdown(team.text, lang);
  if (errors.length || sets.length !== 6) return no('community.no.size', { n: sets.length });
  const empty = sets.find(set => !set.moves.some(Boolean));
  if (empty) return no('community.no.moves', { name: battleName(empty) });
  if (missing.length) return no('community.no.unknown', { name: missing[0].name });
  const issue = rulesIssues(sets, { ...DEFAULT_FORMAT, formatId: format }, lang)[0];
  if (issue) return no('community.no.rules', { text: issue.text });
  if (exportShowdown(sets).length > COMMUNITY_LIMITS.teamText) return no('community.no.long');
  return { ok: true, sets, format };
}

/** Il team salvato nell'ordine già scelto: chi resta tiene il suo posto, i nuovi vanno in fondo. */
export function keepOrder(saved: TeamSet[], order: TeamSet[]): TeamSet[] {
  const left = [...saved];
  const kept = order.flatMap(old => {
    const at = left.findIndex(set => monKey(set) === monKey(old));
    return at < 0 ? [] : left.splice(at, 1);
  });
  return [...kept, ...left];
}
