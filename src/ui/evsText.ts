import { STAT_IDS, type TeamSet } from '../engine/sets';
import type { Lang } from '../i18n';
import { statShort } from '../i18n/game';

/** Gli EV di un set in una riga: "252 Att / 4 DifSp / 252 Vel". */
export const evsText = (set: TeamSet, lang: Lang): string =>
  STAT_IDS.filter(stat => (set.evs[stat] ?? 0) > 0).map(stat => `${set.evs[stat]} ${statShort(stat, lang)}`).join(' / ') || '—';
