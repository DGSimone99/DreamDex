import type { CommunityFormat, TeamVote } from '../../../shared/community'
import { loadBans, loadGameDex, loadTiers, readSource } from '../../../src/data/load'
import type { EngineData } from '../../../src/engine/data'
import { initTiers } from '../../../src/engine/dex'
import { DEFAULT_FORMAT } from '../../../src/engine/format'
import { dataSource, initBans } from '../../../src/engine/formats'
import { initGames } from '../../../src/engine/games'
import { initLearnsets } from '../../../src/engine/learnsets'
import { forgetWork } from '../../../src/engine/memory'
import { importShowdown } from '../../../src/engine/sets'
import { teamVote, votingData } from '../../../src/engine/teamVote'

// Il voto lo dà lo stesso motore del sito, con gli stessi dati (cartella data/ del repository, scaricata prima della build).
// I file entrano come testo e si leggono solo quando servono: il server ha 128 MB, così i dati di un formato si liberano
// quando si passa a un altro (come moduli resterebbero in memoria per sempre).
const raw = import.meta.glob<string>(
  [
    '../../../data/_{fallback,games,rules,tiers}/*.json',
    '../../../data/gen9{nationaldex,nationaldexdoubles,ou,doublesou}/{stats,meta,sets,presets}.json',
  ],
  { query: '?raw', import: 'default' },
)
/** I numeri a 6 cifre come nel sito pubblicato, così i voti sono identici. */
const parse = (text: string): unknown =>
  JSON.parse(text, (_key, value: unknown) => (typeof value === 'number' && !Number.isInteger(value) ? Number(value.toPrecision(6)) : value))
// Le chiavi diventano come quelle del sito ("/data/<fonte>/<file>.json") così si usano le stesse funzioni di lettura
const files = Object.fromEntries(Object.entries(raw).map(([path, load]) => [path.replace(/^(\.\.\/)+/, '/'), () => load().then(parse)]))

let ready: Promise<void> | null = null
/** Tier, ban, giochi e mosse imparabili: una volta per copia del server. Se non riesce si riprova la volta dopo. */
export const engineReady = (): Promise<void> =>
  (ready ??= Promise.all([
    loadTiers(files).then(initTiers),
    loadBans(files).then(initBans),
    loadGameDex(files).then(initGames),
    initLearnsets(),
  ]).then(() => undefined, (error: unknown) => {
    ready = null
    throw error
  }))

/** I dati dell'ultimo formato votato: uno solo alla volta. */
let current: { source: string; data: Promise<EngineData> } | null = null
function sourceData(source: string): Promise<EngineData> {
  if (current?.source !== source) current = { source, data: readSource(files, source) }
  return current.data
}

/** Il voto di un team nel formato; null se non si può dare (testo illeggibile, dati mancanti, specie doppia). */
export async function voteOnServer(text: string, format: CommunityFormat): Promise<TeamVote | null> {
  const { sets, errors } = importShowdown(text, 'en')
  if (!sets.length || errors.length) return null
  await engineReady()
  const data = await sourceData(dataSource({ ...DEFAULT_FORMAT, formatId: format }))
  // Senza statistiche il voto sarebbe un altro voto: meglio nessuno, si riprova
  if (!data.stats) {
    current = null
    return null
  }
  try {
    return teamVote(sets, votingData(data, format))
  } finally {
    forgetWork()
  }
}
