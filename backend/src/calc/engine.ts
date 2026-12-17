import { loadBans, loadGameDex, loadTiers, readSource } from '../../../src/data/load'
import type { EngineData } from '../../../src/engine/data'
import { initTiers } from '../../../src/engine/dex'
import { initBans } from '../../../src/engine/formats'
import { initGames } from '../../../src/engine/games'

// I dati dei formati, gli stessi del sito (cartella data/ del repository, scaricata prima della build), dentro il server.
// Le chiavi diventano come quelle del sito ("/data/<fonte>/<file>.json") così si usano le stesse funzioni di lettura.
const raw = import.meta.glob<unknown>('../../../data/*/*.json', { import: 'default' })
const files = Object.fromEntries(Object.entries(raw).map(([path, load]) => [path.replace(/^(\.\.\/)+/, '/'), load]))

let ready: Promise<void> | null = null
/** Tier, ban e giochi: una volta per copia del server. */
export const engineReady = () =>
  (ready ??= Promise.all([
    loadTiers(files).then(initTiers),
    loadBans(files).then(initBans),
    loadGameDex(files).then(initGames),
  ]).then(() => undefined))

const sources = new Map<string, Promise<EngineData>>()
/** I dati di una fonte (es. gen9nationaldex), letti una volta per copia del server. */
export function sourceData(source: string): Promise<EngineData> {
  let data = sources.get(source)
  if (!data) sources.set(source, (data = readSource(files, source)))
  return data
}
