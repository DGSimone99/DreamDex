import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Statistics } from 'smogon';
import type { EngineData } from '../src/engine/data';
import { normalizeTeams, type TournamentTeam } from '../src/engine/tournamentTeams';
import { buildFallbackSets, mergePresets, normalizeAnalysisPresets, normalizeAnalysisSets, type PresetsData, type SetsData } from '../src/engine/sets';
import { parseLeads, type LeadsData } from '../src/engine/leads';
import { buildFallbackStats, reduceChaos, reducePkmnStats, type ChaosFile, type PkmnStatsFile, type StatsMeta } from '../src/engine/stats';
import { DOUBLES_SOURCES, FALLBACK_SETS, FALLBACK_STATS, SOURCES } from './sources';
import { getJson, getText } from './download';
import { fetchItalianNames } from './pokeapi';
import { fetchGameDex } from './gameDex';
import { FORMATS_DATA_URL, parseTiers } from './showdown-tiers';
import { buildBans, FORMATS_URL, parseFormats, parseRulesets, RULESETS_URL } from './showdown-bans';

/** Scrive un file di `data/`, creando la cartella se manca. */
async function save(path: string, value: unknown, indent?: number) {
  const file = join('data', path);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value, null, indent));
}
const count = (record: object) => Object.keys(record).length;

/**
 * `--strict` (pubblicazione automatica): qualunque pezzo che non si scarica fa fallire tutto, così non va online un sito
 * con dati a metà (resta quello di prima). Senza, un errore salta solo quel pezzo (uso a mano).
 */
const STRICT = process.argv.includes('--strict');
const failures: string[] = [];
/** Scarica un pezzo; se non riesce lo segna fra i mancanti, avvisa (`without`: come va avanti il sito) e si continua. */
async function attempt(what: string, without: string, run: () => Promise<void>) {
  try {
    await run();
  } catch (error) {
    const { message } = error as Error;
    console.warn(`${what}: non disponibile (${message}): ${without}.`);
    failures.push(`${what}: ${message}`);
  }
}
/** Un pezzo di cui si può fare a meno anche con `--strict`: se non si scarica resta `fallback`. */
async function optional<T>(source: string, what: string, run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    console.warn(`[${source}] ${what} non disponibili (${(error as Error).message}): continuo senza.`);
    return fallback;
  }
}

/** Il mese dato e i due precedenti ("2026-09" → 2026-09, 2026-08, 2026-07). */
function recentMonths(latest: string): string[] {
  const [year, month] = latest.split('-').map(Number);
  return [0, 1, 2].map(back => {
    const date = new Date(Date.UTC(year, month - 1 - back, 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

/** Statistiche "chaos" del formato: la soglia la sceglie la libreria (1695 per Gen 9 OU, 1630 per gli altri). */
async function fetchStats(source: string, months: string[]): Promise<{ meta: StatsMeta; chaos: ChaosFile }> {
  for (const month of months) {
    const url = Statistics.url(month, source);
    const response = await fetch(url);
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`HTTP ${response.status} per ${url}`);
    console.log(`[${source}] Scarico ${url.slice(Statistics.URL.length)}…`);
    const chaos = Statistics.process(await response.text()) as unknown as ChaosFile;
    return { meta: { month, cutoff: chaos.info.cutoff, battles: chaos.info['number of battles'] }, chaos };
  }
  throw new Error(`Nessuna statistica per ${source} negli ultimi 3 mesi`);
}

/** Set delle analisi: il primo per Pokémon (set di riferimento) e tutti quelli con nome (preset). */
const fetchSets = (source: string) => optional<{ sets: SetsData; presets: PresetsData }>(source, 'Set delle analisi', async () => {
  const raw = await getJson(`https://data.pkmn.cc/sets/${source}.json`);
  return { sets: normalizeAnalysisSets(raw), presets: mergePresets([normalizeAnalysisPresets(raw, source)]) };
}, { sets: {}, presets: {} });

/** Squadre da torneo della fonte: se non si scaricano, niente file (l'app funziona senza). */
const fetchTeams = (source: string) => optional<TournamentTeam[] | null>(source, 'Squadre da torneo',
  async () => normalizeTeams(await getJson(`https://data.pkmn.cc/teams/${source}.json`)), null);

/**
 * I lead del formato, nello stesso mese e con la stessa soglia delle statistiche (Meta unico: il caso "apre lei"). Se
 * mancano (formati in doppio, mese senza file) niente file: il motore usa 1/6.
 */
const fetchLeads = (source: string, meta: StatsMeta) => optional<LeadsData | null>(source, 'Lead', async () => {
  const leads = parseLeads(await getText(`${Statistics.URL}${meta.month}/leads/${source}-${meta.cutoff}.txt`));
  return count(leads) ? leads : null;
}, null);

async function fetchSource(source: string, months: string[]): Promise<EngineData> {
  const [{ meta, chaos }, { sets, presets }, teams] = await Promise.all([fetchStats(source, months), fetchSets(source), fetchTeams(source)]);
  const leads = await fetchLeads(source, meta);
  const pokemon = reduceChaos(chaos);
  await Promise.all([
    save(`${source}/stats.json`, pokemon),
    save(`${source}/meta.json`, meta, 2),
    save(`${source}/sets.json`, sets),
    save(`${source}/presets.json`, presets),
    teams && save(`${source}/teams.json`, teams),
    leads && save(`${source}/leads.json`, leads),
  ]);
  console.log(
    `[${source}] Fatto: ${count(pokemon)} Pokémon, ${count(sets)} set, ${teams?.length ?? 0} squadre da torneo, ` +
      `${count(leads ?? {})} lead, ` +
      `${meta.battles} battaglie (${meta.month}, rating ${meta.cutoff}+).`,
  );
  return { stats: { meta, pokemon }, sets, presets, tournamentTeams: teams };
}

/** Ban di mosse, abilità, strumenti e Pokémon per formato (Shed Tail, Moody, King's Rock…), da Showdown. */
const updateBans = () => attempt('ban di Showdown', 'si controllano solo i Pokémon vietati', async () => {
  const bans = buildBans([...parseFormats(await getText(FORMATS_URL)), ...parseRulesets(await getText(RULESETS_URL))]);
  await save('_rules/bans.json', bans);
  console.log(`Ban per formato da Showdown: ${Object.entries(bans).map(([id, b]) => `${id} ${b.moves.length + b.abilities.length + b.items.length + b.species.length}`).join(', ')}.`);
});

type Stats = NonNullable<EngineData['stats']>;

/** Dati di riserva per i Pokémon senza dati nel formato scelto (es. i vietati), dai formati scaricati e da altri. */
async function buildFallback(downloaded: { format: string; data: EngineData }[]) {
  // Per ogni Pokémon, il set del formato in cui è in più squadre (anche fuori dal National Dex)
  const others: { format: string; stats: Stats }[] = [];
  for (const format of FALLBACK_STATS) {
    await attempt(`riserva ${format}`, 'si usano gli altri formati', async () => {
      const file: PkmnStatsFile = await getJson(`https://data.pkmn.cc/stats/${format}.json`);
      const pokemon = reducePkmnStats(file);
      others.push({ format, stats: { meta: { month: '', cutoff: 0, battles: file.battles }, pokemon } });
      console.log(`[riserva] ${format}: ${count(pokemon)} Pokémon`);
    });
  }
  const analyses: SetsData[] = [];
  // Prima i National Dex, poi le generazioni dalla più recente
  const presets = downloaded.map(d => d.data.presets);
  for (const format of FALLBACK_SETS) {
    try {
      const raw = await getJson(`https://data.pkmn.cc/sets/${format}.json`);
      analyses.push(normalizeAnalysisSets(raw));
      presets.push(normalizeAnalysisPresets(raw, format));
    } catch {
      // Non tutti i formati hanno analisi: si salta
    }
  }
  const fallbackSets = buildFallbackSets([...downloaded.map(d => d.data), ...others.map(({ stats }) => ({ stats, sets: null }))], analyses);
  const fallbackPresets = mergePresets(presets);
  // I "Più usati": prima i National Dex (stesse regole: Mega, Z), poi le altre generazioni per chi lì non è mai giocato
  const fallbackStats = buildFallbackStats(downloaded.flatMap(({ format, data }) => (data.stats ? [{ format, stats: data.stats }] : [])), others);
  await save('_fallback/sets.json', fallbackSets);
  await save('_fallback/presets.json', fallbackPresets);
  await save('_fallback/stats.json', fallbackStats);
  console.log(`Di riserva: ${count(fallbackSets)} Pokémon coi set, ${count(fallbackPresets)} coi preset Smogon, ${count(fallbackStats)} con le statistiche.`);
}

async function main() {
  const months = recentMonths(Statistics.latest(await getText(Statistics.URL)));
  // `npm run fetch-data -- gen9ou`: scarica solo le fonti indicate, senza ricostruire i dati di riserva
  const only = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
  if (only.length) {
    for (const source of only) await fetchSource(source, months);
    // `-- --bans gen9nationaldexdoubles`: rifà anche i ban di tutti i formati (servono per un formato nuovo)
    if (process.argv.includes('--bans')) await updateBans();
    return;
  }
  const downloaded: { format: string; data: EngineData }[] = [];
  // Una fonte che fallisce non blocca le altre
  for (const format of SOURCES) {
    await attempt(format, 'si va avanti con le altre fonti', async () => { downloaded.push({ format, data: await fetchSource(format, months) }); });
  }
  if (downloaded.length === 0) process.exit(1);
  // Il doppio: scaricato a parte e mai usato per i dati di riserva del singolo; un errore non blocca niente
  for (const source of DOUBLES_SOURCES) {
    try {
      await fetchSource(source, months);
    } catch (error) {
      console.warn(`[${source}] Doppio non scaricato (${(error as Error).message}): il singolo non ne risente.`);
    }
  }
  await buildFallback(downloaded);
  // Nomi e descrizioni italiane: mosse, abilità, strumenti, tipi, nature
  await attempt('nomi italiani', "l'italiano userà i nomi inglesi", async () => {
    const italian = await fetchItalianNames();
    await save('_i18n/it.json', italian);
    console.log(`Nomi italiani: ${count(italian.moves)} mosse, ${count(italian.abilities)} abilità, ${count(italian.items)} strumenti.`);
  });
  // Pokédex regionali di PokeAPI
  await attempt('Pokédex dei giochi', 'la scelta del gioco resta spenta', async () => {
    const sv = await fetchGameDex();
    await save('_games/sv.json', sv);
    console.log(`Pokédex di Scarlatto e Violetto: ${sv.dex.length} specie.`);
  });
  await attempt('tier di Showdown', 'restano quelli della libreria', async () => {
    const tiers = parseTiers(await getText(FORMATS_DATA_URL));
    await save('_tiers/tiers.json', tiers);
    console.log(`Tier da Showdown: ${count(tiers.natdex)} specie National Dex, ${count(tiers.gen9)} di Gen 9.`);
  });
  await updateBans();
  if (STRICT && failures.length) {
    console.error(`Modalità --strict: ${failures.length} pezzi non scaricati, niente pubblicazione.`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
}

// I voti dei team da torneo coi dati nuovi (nella pubblicazione li fa il passo dopo, a ogni giro)
main().then(async () => { if (!STRICT) await import('./team-votes'); }).catch(error => {
  console.error(error);
  process.exit(1);
});
