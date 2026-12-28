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
import { addTuned, estimate, setJobs } from './candidateSets';
import type { EngineData } from './data';
import { initTiers } from './dex';
import { initBans } from './formats';
import { initLearnsets } from './learnsets';
import type { WorkerData, WorkerRequest, WorkerResponse } from './rankingProtocol';
import type { TeamSet } from './sets';
import { collectGainJobs, computeGains, primeGains, withCandidate } from './teamGain';
import { teamTips } from './teamTips';
import { rateTeam } from './rating';
import { improveWith } from './bestPreset';
import { duelTips } from './duelTips';
import { fillSteps, type SoonVotes } from './fillProposals';
import { readyTeam } from './readyTeam';
import { pairMetaRows, primePairMeta } from './breakthrough';
import { packMeta, primeMeta, type MetaPiece } from './metaPieces';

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
      ignoreMeta: d.ignoreMeta, allowMultipleMegas: d.allowMultipleMegas, formatId: d.formatId, format: d.format, game: d.game,
    };
    if (datas.size >= 20) datas.clear();
    datas.set(key, data);
  }
  return data;
}

/**
 * Un team uguale a uno già visto è lo stesso oggetto (e anche i suoi membri). Solo per i team chiesti dalla pagina: le tante
 * varianti da votare ('meta', 'votes') non passano di qui, o farebbero dimenticare il team della lista e i suoi voti.
 */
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

function handle(message: Exclude<WorkerRequest, { kind: 'parts' | 'names' | 'warm' | 'fill' | 'fillMeta' | 'cancel' | 'primePairMeta' | 'primeMeta' }>): WorkerResponse {
  if (message.kind === 'plan') {
    const params = withTeam(message.params);
    const data = engineData(message.data);
    const jobs = collectGainJobs(() => rankCandidates(params, data));
    return { id: message.id, ok: true, kind: 'plan', jobs };
  }
  // Il Meta di più team contro poche minacce, sempre le stesse per questo calcolo
  if (message.kind === 'meta') {
    const data = engineData(message.data);
    return { id: message.id, ok: true, kind: 'meta', pieces: message.teams.map(team => packMeta(team, data, message.only, message.quick)) };
  }
  if (message.kind === 'gains') {
    message.meta?.forEach((pieces, i) => {
      const { team, set, replaceIndex } = message.jobs[i];
      primeMeta(withCandidate(team, set, replaceIndex), engineData(message.data), pieces, message.quick);
    });
    return { id: message.id, ok: true, kind: 'gains', values: computeGains(message.jobs, engineData(message.data), message.lang, message.archetype, message.quick) };
  }
  // Il set migliore dei candidati: quali altri set votare, e le stime per scegliere i più promettenti
  if (message.kind === 'setsPlan') {
    const params = withTeam(message.params), data = engineData(message.data);
    return { id: message.id, ok: true, kind: 'setsPlan', groups: message.tuned ? message.items.map(item => [addTuned(item, params, data)]) : setJobs(message.items, params, data) };
  }
  if (message.kind === 'estimates') {
    const data = engineData(message.data);
    return { id: message.id, ok: true, kind: 'estimates', values: message.jobs.map(job => estimate(withCandidate(sameTeam(job.team), job.set, job.replaceIndex), data)) };
  }
  if (message.kind === 'tipsPlan' || message.kind === 'tips') {
    // I Consigli: stesso schema della lista (voti raccolti, calcolati in parallelo, messi in cache)
    const { team, format, lang } = message.params;
    const run = () => teamTips(sameTeam(team), format, engineData(message.data), lang, message.first);
    if (message.kind === 'tipsPlan') return { id: message.id, ok: true, kind: 'tipsPlan', jobs: collectGainJobs(() => { run(); }) };
    primeGains(message.primed);
    return { id: message.id, ok: true, kind: 'tips', tips: run() };
  }
  // Migliora i set: un passo alla volta, i voti li fanno tutti i calcoli ('votes')
  if (message.kind === 'improve') return { id: message.id, ok: true, kind: 'improve', answer: improveWith(message.team, engineData(message.data), message.genLimit, new Map(message.votes), message.only) };
  if (message.kind === 'votes') message.meta?.forEach((pieces, i) => primeMeta(message.teams[i], engineData(message.data), pieces));
  if (message.kind === 'votes') return { id: message.id, ok: true, kind: 'votes', votes: message.teams.map(team => rateTeam(team, engineData(message.data), 'en')?.overall ?? null) };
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
/** Completa team fermo ad aspettare il Meta dei team annunciati. */
interface FillAnswer { meta: MetaPiece[][]; votes?: SoonVotes }
const awaited = new Map<number, (answer: FillAnswer) => void>();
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
  const data = engineData(message.data);
  const steps = fillSteps(sameTeam(message.team), message.choice, shown, message.format, data);
  let found = 0;
  let exhausted = false;
  let votes: SoonVotes;
  while (!cancelled.has(message.id)) {
    const next = steps.next(votes);
    votes = undefined;
    if (next.done) { exhausted = next.value === 'exhausted'; break; }
    if (next.value && 'soon' in next.value) {
      const { soon, vote } = next.value;
      if (!soon.length) continue;
      // Mentre aspetta i pezzi fa anche la sua parte: i messaggi 'meta' passano di qui come agli altri
      const answer = await new Promise<FillAnswer>(resolve => {
        awaited.set(message.id, resolve);
        self.postMessage({ id: message.id, ok: true, kind: 'fillSoon', teams: soon, ...(vote && { vote }) } satisfies WorkerResponse);
      });
      awaited.delete(message.id);
      votes = answer.votes;
      answer.meta.forEach((pieces, i) => primeMeta(soon[i], data, pieces));
      continue;
    }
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
    awaited.get(message.id)?.({ meta: [] });
    return;
  }
  if (message.kind === 'fillMeta') {
    awaited.get(message.id)?.(message);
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
  if (message.kind === 'primeMeta') {
    primeMeta(sameTeam(message.team), engineData(message.data), message.pieces);
    return;
  }
  // Il voto di partenza del team: i voti che arrivano dopo trovano i colpi del team già in cache (senza risposta)
  if (message.kind === 'warm') {
    try { rateTeam(sameTeam(message.team), engineData(message.data), message.lang); } catch { /* lo rifarà il voto vero */ }
    return;
  }
  if (message.kind !== 'gains' && message.kind !== 'meta' && message.kind !== 'estimates' && message.kind !== 'votes' && message.kind !== 'pairMeta' && message.kind !== 'ready') await (learnsets ??= initLearnsets());
  let response: WorkerResponse;
  try {
    response = message.kind === 'fill' ? await fill(message) : handle(message);
  } catch (error) {
    response = { id: message.id, ok: false, error: String(error) };
  }
  if (message.kind === 'fill') { fills.delete(message.id); cancelled.delete(message.id); }
  self.postMessage(response, response.ok && response.kind === 'meta' ? response.pieces.map(piece => piece.bytes.buffer) : []);
};
