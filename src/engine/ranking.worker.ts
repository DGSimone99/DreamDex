/// <reference lib="webworker" />
/**
 * Il calcolo della lista dei candidati in sottofondo (vedi candidateRanking.ts e ui/useRanking.ts). Ogni worker ha un
 * motore tutto suo, con le sue cache: tier, ban e learnset li carica da sé all'avvio, i dati del formato e i nomi
 * italiani arrivano dall'app. Le parti dei dati arrivano una volta sola (per numero) e i team uguali diventano lo
 * stesso oggetto: così le cache del motore (che guardano l'identità) valgono da una richiesta all'altra.
 */
import { loadBans, loadGameDex, loadTiers } from '../data/load';
import { initGames } from './games';
import { initGameNames, type GameNames } from '../i18n/game';
import { rankCandidates, type RankingParams } from './candidateRanking';
import type { EngineData } from './data';
import { initTiers } from './dex';
import { initBans } from './formats';
import { initLearnsets } from './learnsets';
import type { WorkerData, WorkerRequest, WorkerResponse } from './rankingProtocol';
import type { TeamSet } from './sets';
import { collectGainJobs, computeGains, primeGains } from './teamGain';
import { coachAdvice } from './coach';
import { rateTeam } from './rating';
import { improveWith } from './bestPreset';
import { duelTips } from './duelTips';
import { fillProposals } from './fillProposals';
import { readyTeam } from './readyTeam';
import { pairMetaRows, primePairMeta } from './breakthrough';

const ready = Promise.all([loadTiers().then(initTiers), loadBans().then(initBans), loadGameDex().then(initGames)]);
// I learnset (tanta memoria) servono solo a fare i set dei candidati, cioè a chi decide i voti e fa la lista: chi
// calcola solo voti non li carica (il voto non li usa: voti identici con e senza, controllato su 784 voti)
// Il primo calcolo ("lead", quello che fa la lista) li carica subito, così la prima lista non li aspetta
let learnsets: Promise<void> | null = self.name === 'lead' ? initLearnsets() : null;

const parts = new Map<number, unknown>();
const part = <T,>(id: number): T => (id ? (parts.get(id) as T) : null as T);

/** Gli stessi dati per le stesse parti: un solo oggetto (le cache guardano anche l'identità delle parti). */
const datas = new Map<string, EngineData>();
function engineData(d: WorkerData): EngineData {
  const key = JSON.stringify(d);
  let data = datas.get(key);
  if (!data) {
    data = {
      stats: part(d.stats), sets: part(d.sets), fallback: part(d.fallback), presets: part(d.presets),
      fallbackPresets: part(d.fallbackPresets), fallbackStats: part(d.fallbackStats), tournamentTeams: part(d.tournamentTeams), userLists: part(d.userLists) ?? undefined,
      ignoreMeta: d.ignoreMeta, allowMultipleMegas: d.allowMultipleMegas, formatId: d.formatId, game: d.game,
    };
    if (datas.size >= 20) datas.clear();
    datas.set(key, data);
  }
  return data;
}

/** Un team uguale a uno già visto è lo stesso oggetto (e anche i suoi membri). */
const teams = new Map<string, TeamSet[]>();
function sameTeam(team: TeamSet[]): TeamSet[] {
  const key = JSON.stringify(team);
  let known = teams.get(key);
  if (!known) {
    if (teams.size >= 50) teams.clear();
    teams.set(key, (known = team));
  }
  return known;
}
const withTeam = (params: RankingParams): RankingParams => ({ ...params, team: sameTeam(params.team) });

function handle(message: Exclude<WorkerRequest, { kind: 'parts' | 'names' | 'warm' | 'fill' | 'cancel' | 'primePairMeta' }>): WorkerResponse {
  if (message.kind === 'plan') {
    const params = withTeam(message.params);
    const data = engineData(message.data);
    const jobs = collectGainJobs(() => rankCandidates(params, data));
    return { id: message.id, ok: true, kind: 'plan', jobs };
  }
  if (message.kind === 'gains') {
    return { id: message.id, ok: true, kind: 'gains', values: computeGains(message.jobs, engineData(message.data), message.lang, message.archetype, message.quick) };
  }
  if (message.kind === 'advicePlan' || message.kind === 'advice') {
    // I consigli del Coaching: stesso schema della lista (voti raccolti, calcolati in parallelo, messi in cache)
    const { team, format, problems, lang } = message.params;
    const run = () => coachAdvice(sameTeam(team), format, engineData(message.data), problems, lang);
    if (message.kind === 'advicePlan') return { id: message.id, ok: true, kind: 'advicePlan', jobs: collectGainJobs(() => { run(); }) };
    primeGains(message.primed);
    return { id: message.id, ok: true, kind: 'advice', advice: run() };
  }
  // Migliora i set: un passo alla volta, i voti li fanno tutti i calcoli ('votes')
  if (message.kind === 'improve') return { id: message.id, ok: true, kind: 'improve', answer: improveWith(message.team, engineData(message.data), message.genLimit, new Map(message.votes)) };
  if (message.kind === 'votes') return { id: message.id, ok: true, kind: 'votes', votes: message.teams.map(team => rateTeam(sameTeam(team), engineData(message.data), 'en')?.overall ?? null) };
  // I consigli della Sfida dell'editor: varianti, voti del team ed effetti sul meta
  // Il Meta del doppio: solo le minacce chieste (le altre le fanno gli altri calcoli)
  if (message.kind === 'pairMeta') return { id: message.id, ok: true, kind: 'pairMeta', rows: pairMetaRows(sameTeam(message.team), engineData(message.data), message.only) };
  if (message.kind === 'ready') return { id: message.id, ok: true, kind: 'ready', ready: readyTeam(sameTeam(message.team), engineData(message.data), message.lang) };
  if (message.kind === 'duelTips') return { id: message.id, ok: true, kind: 'duelTips', result: duelTips(message.team, message.index, message.opp, message.pool, engineData(message.data)) };
  primeGains(message.primed);
  return { id: message.id, ok: true, kind: 'rank', result: rankCandidates(withTeam(message.params), engineData(message.data)) };
}

/** Le richieste di Completa team arrivate e non ancora finite, e quelle fra loro da fermare. */
const fills = new Set<number>();
const cancelled = new Set<number>();
/** Un attimo di pausa (MessageChannel: più rapido di setTimeout), così fra un passo e l'altro passano le altre richieste. */
const pause = () => new Promise<void>(resolve => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
  channel.port2.postMessage(null);
});

/**
 * Completa team un passo per volta: ogni proposta parte appena trovata; fra un passo e l'altro una pausa, così le altre
 * richieste (voti della lista, di Migliora i set) non aspettano la fine e `cancel` può fermarla. Alla fine la storia delle proposte
 * e se i Pokémon nuovi sono finiti (solo arrivando in fondo: fermata da `cancel` o da `max` non lo sa).
 */
async function fill(message: Extract<WorkerRequest, { kind: 'fill' }>): Promise<WorkerResponse> {
  const shown = message.shown.map(ids => [...ids]);
  const steps = fillProposals(sameTeam(message.team), message.choice, shown, message.format, engineData(message.data));
  let found = 0;
  let exhausted = false;
  while (!cancelled.has(message.id)) {
    const next = steps.next();
    if (next.done) { exhausted = next.value === 'exhausted'; break; }
    if (next.value) {
      self.postMessage({ id: message.id, ok: true, kind: 'fillProposal', proposal: next.value } satisfies WorkerResponse);
      if (message.max && ++found >= message.max) break;
    }
    await pause();
  }
  return { id: message.id, ok: true, kind: 'fillDone', shown, exhausted };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.kind === 'cancel') {
    if (fills.has(message.id)) cancelled.add(message.id);
    return;
  }
  if (message.kind === 'fill') fills.add(message.id);
  if (message.kind === 'parts') {
    for (const [id, value] of message.parts) parts.set(id, value);
    for (const id of message.drop) parts.delete(id);
    return;
  }
  if (message.kind === 'names') {
    initGameNames(message.names as GameNames | null);
    return;
  }
  await ready;
  if (message.kind === 'primePairMeta') {
    primePairMeta(sameTeam(message.team), engineData(message.data), message.rows);
    return;
  }
  // Il voto di partenza del team: i voti che arrivano dopo trovano i colpi del team già in cache (senza risposta)
  if (message.kind === 'warm') {
    try { rateTeam(sameTeam(message.team), engineData(message.data), message.lang); } catch { /* lo rifarà il voto vero */ }
    return;
  }
  if (message.kind !== 'gains' && message.kind !== 'votes' && message.kind !== 'pairMeta' && message.kind !== 'ready') await (learnsets ??= initLearnsets());
  let response: WorkerResponse;
  try {
    response = message.kind === 'fill' ? await fill(message) : handle(message);
  } catch (error) {
    response = { id: message.id, ok: false, error: String(error) };
  }
  if (message.kind === 'fill') { fills.delete(message.id); cancelled.delete(message.id); }
  self.postMessage(response);
};
