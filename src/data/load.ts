import type { EngineData } from '../engine/data';
import type { TierOverrides } from '../engine/dex';
import { DEFAULT_FORMAT, type FormatId } from '../engine/format';
import { dataSource, type FormatBans } from '../engine/formats';
import { normalizeTeams, withVotes } from '../engine/tournamentTeams';
import type { PresetsData, SetsData } from '../engine/sets';
import type { FallbackStats, SpeciesStats, StatsData, StatsMeta } from '../engine/stats';
import type { GameNames } from '../i18n/game';
import { GAME_IDS, type GameDexFile, type GameId } from '../engine/games';

type Loaders = Record<string, () => Promise<unknown>>;

const files: Loaders = import.meta.glob<unknown>('/data/*/*.json', { import: 'default' });

const EMPTY: EngineData = { stats: null, sets: null, fallback: null, presets: null, fallbackPresets: null, fallbackStats: null };

/** Cartella dei set di riserva comuni a tutti i formati. */
const FALLBACK_DIR = '_fallback';

/** Legge i dati di una fonte (`data/<fonte>/`). Fonte assente o file corrotto: statistiche nulle. */
export async function readSource(loaders: Loaders, source: string): Promise<EngineData> {
  const read = async <T,>(dir: string, name: string): Promise<T | null> => {
    const loader = loaders[`/data/${dir}/${name}.json`];
    return loader ? ((await loader()) as T) : null;
  };
  try {
    const [pokemon, meta, sets, fallback, presets, fallbackPresets, fallbackStats, teams, votes] = await Promise.all([
      read<Record<string, SpeciesStats>>(source, 'stats'),
      read<StatsMeta>(source, 'meta'),
      read<SetsData>(source, 'sets'),
      read<SetsData>(FALLBACK_DIR, 'sets').catch(() => null),
      read<PresetsData>(source, 'presets').catch(() => null),
      read<PresetsData>(FALLBACK_DIR, 'presets').catch(() => null),
      read<FallbackStats>(FALLBACK_DIR, 'stats').catch(() => null),
      read<unknown>(source, 'teams').catch(() => null),
      read<unknown>(source, 'teamVotes').catch(() => null),
    ]);
    const stats: StatsData | null = pokemon && meta ? { meta, pokemon } : null;
    return { ...(stats || sets ? { stats, sets } : { stats: null, sets: null }), fallback, presets, fallbackPresets, fallbackStats, tournamentTeams: teams ? withVotes(normalizeTeams(teams), votes) : null };
  } catch (error) {
    console.error(`Dati Smogon di ${source} non leggibili, rilancia npm run fetch-data:`, error);
    return EMPTY;
  }
}

export const loadSource = (source: string): Promise<EngineData> => readSource(files, source);

/** Fonte iniziale (National Dex OU). */
export const loadDataOrEmpty = (): Promise<EngineData> => loadSource(dataSource(DEFAULT_FORMAT));

/** Tier di Showdown, National Dex e Gen 9 (`data/_tiers/tiers.json`), o null se non scaricati. */
export async function loadTiers(loaders: Loaders = files): Promise<TierOverrides | null> {
  const loader = loaders['/data/_tiers/tiers.json'];
  if (!loader) return null;
  try {
    return (await loader()) as TierOverrides;
  } catch {
    return null;
  }
}

/** Ban per formato di Showdown (`data/_rules/bans.json`), o null se non scaricati. */
export async function loadBans(loaders: Loaders = files): Promise<Partial<Record<FormatId, FormatBans>> | null> {
  const loader = loaders['/data/_rules/bans.json'];
  if (!loader) return null;
  try {
    return (await loader()) as Partial<Record<FormatId, FormatBans>>;
  } catch {
    return null;
  }
}

/** Nomi italiani del gioco (`data/_i18n/it.json`), o null se non scaricati. */
export async function loadItalianNames(loaders: Loaders = files): Promise<GameNames | null> {
  const loader = loaders['/data/_i18n/it.json'];
  if (!loader) return null;
  try {
    return (await loader()) as GameNames;
  } catch {
    return null;
  }
}

/** Pokédex dei giochi (`data/_games/<gioco>.json`), o null se non ce n'è nessuno. */
export async function loadGameDex(loaders: Loaders = files): Promise<Partial<Record<GameId, GameDexFile>> | null> {
  const loaded: Partial<Record<GameId, GameDexFile>> = {};
  for (const game of GAME_IDS) {
    const loader = loaders[`/data/_games/${game}.json`];
    if (!loader) continue;
    try {
      loaded[game] = (await loader()) as GameDexFile;
    } catch {
      // File corrotto: il gioco resta senza dati
    }
  }
  return Object.keys(loaded).length ? loaded : null;
}
