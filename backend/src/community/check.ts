import type { CommunityFormat } from '../../../shared/community'
import { DEFAULT_FORMAT } from '../../../src/engine/format'
import { monKey } from '../../../src/engine/monKey'
import { rulesIssues } from '../../../src/engine/rulesIssues'
import { exportShowdown, importShowdown } from '../../../src/engine/sets'
import { engineReady } from './engine'

/** Un team che si può pubblicare: il testo riscritto da noi (solo i set, niente soprannomi) e i Pokémon per la ricerca. */
export interface CheckedTeam { text: string; mons: string[] }
export type TeamProblem = { error: 'size' | 'moves' | 'rules'; keys?: string[] }

/**
 * Il team mandato dal sito si ricontrolla da capo con le regole del sito: sei Pokémon, ognuno con almeno una mossa, tutto
 * legale nel formato (specie, mosse, abilità, strumenti, EV, una Mega sola). Le scelte che tolgono i ban non valgono.
 */
export async function checkTeam(text: string, formatId: CommunityFormat): Promise<CheckedTeam | TeamProblem> {
  await engineReady()
  const { sets, errors, missing } = importShowdown(text, 'en')
  if (errors.length || sets.length !== 6) return { error: 'size' }
  if (sets.some((set) => !set.moves.some(Boolean))) return { error: 'moves' }
  if (missing.length) return { error: 'rules', keys: missing.map((m) => `missing:${m.part}`) }
  const issues = rulesIssues(sets, { ...DEFAULT_FORMAT, formatId }, 'en')
  if (issues.length) return { error: 'rules', keys: issues.map((issue) => issue.key) }
  return { text: exportShowdown(sets.map((set) => ({ ...set, name: undefined }))), mons: [...new Set(sets.map(monKey))] }
}
