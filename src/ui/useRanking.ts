import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { rankCandidates, type RankingParams, type RankingResult } from '../engine/candidateRanking';
import type { EngineData } from '../engine/data';
import type { AdviceParams, GainValue, WorkerData, WorkerProgress, WorkerRequest, WorkerResponse } from '../engine/rankingProtocol';
import { coachAdvice, type CoachAdvice } from '../engine/coach';
import { improveSets, type SetChange } from '../engine/bestPreset';
import { duelTips, type DuelTipsResult } from '../engine/duelTips';
import type { TeamSet } from '../engine/sets';
import { defaultChoice, fillProposals, formeId, type FillChoice, type FillEnd, type Proposal } from '../engine/fillProposals';
import type { Format } from '../engine/format';
import { exactFirst, EXACT_FIRST, type GainJob } from '../engine/teamGain';
import { currentGameNames, gameNamesVersion } from '../i18n/game';
import { pairMetaPending, pairMetaThreatCount, primePairMeta, type BreakRow } from '../engine/breakthrough';
import type { EffectiveLists } from '../engine/lists';
import { primeTeam } from '../engine/readyTeam';
import type { Lang } from '../i18n';
import { logCalcTime, SERVER_CHUNK, SERVER_LANES, ServerCalc } from '../engine/serverCalc';

/**
 * Quello che decide la lista: i parametri e i dati del formato. `source` è la parte che cambia col team (senza worker
 * si calcola dopo il resto della pagina), `query` ricerca, filtri e lingua (senza worker subito, come prima).
 */
interface RankingInput {
  source: Omit<RankingParams, 'applied' | 'filtering' | 'lang'> & { data: EngineData };
  query: Pick<RankingParams, 'applied' | 'filtering' | 'lang'>;
}

const paramsOf = ({ source: { data: _data, ...rest }, query }: RankingInput): RankingParams => ({ ...rest, ...query });
const rank = (input: RankingInput) => rankCandidates(paramsOf(input), input.source.data);

interface Ranking {
  result: RankingResult;
  /** La lista non è ancora quella dell'ultimo input (si sta calcolando): si mostra attenuata. */
  pending: boolean;
  /** L'input a cui corrisponde la lista mostrata. */
  input: RankingInput;
}

type Call = Exclude<WorkerRequest, { kind: 'parts' | 'names' }>;
type Answer<K extends Call['kind']> = Extract<WorkerResponse, { kind: K }>;

/** Una lista o dei consigli non più chiesti (il team è cambiato): i voti che mancavano non si calcolano. */
class Cancelled extends Error {}
/**
 * Quanti voti per messaggio a un calcolo (2026-12-15): a pezzi piccoli, così una richiesta vecchia si ferma al pezzo
 * dopo invece di tenere occupati i calcoli fino alla fine (nel doppio decine di secondi).
 */
const GAIN_CHUNK = 2;
/** Quanti voti già arrivati si tengono (RankingClient.saved). */
const SAVED_LIMIT = 5000;

/** Un calcolo in sottofondo (ranking.worker.ts), con le parti dei dati che ha già ricevuto. */
class EngineWorker {
  readonly sent = new Set<number>();
  namesSent = -1;
  private next = 0;
  private waiting = new Map<number, { resolve: (r: WorkerResponse) => void; reject: (e: unknown) => void; onItem?: (r: WorkerProgress) => void }>();
  constructor(private worker: Worker, onBroken: () => void) {
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const entry = this.waiting.get(event.data.id);
      if (!entry) return;
      // Una risposta intermedia (una proposta di Completa team): la richiesta resta aperta
      if (event.data.ok && event.data.kind === 'fillProposal') { entry.onItem?.(event.data); return; }
      this.waiting.delete(event.data.id);
      if (event.data.ok) entry.resolve(event.data);
      else entry.reject(new Error(event.data.error));
    };
    worker.onerror = () => {
      onBroken();
      for (const entry of this.waiting.values()) entry.reject(new Error('worker'));
      this.waiting.clear();
    };
  }
  post(message: WorkerRequest) {
    this.worker.postMessage(message);
  }
  call<K extends Call['kind']>(message: Omit<Extract<Call, { kind: K }>, 'id'>): Promise<Answer<K>> {
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (r: WorkerResponse) => void, reject });
      this.post({ ...message, id } as unknown as Call);
    });
  }
  /**
   * Come `call`, ma prima della risposta finale ne arrivano altre (stesso id), passate una alla volta a `onItem`.
   * `cancel` chiede al calcolo di fermarsi al passo dopo (la risposta finale arriva lo stesso).
   */
  stream(message: Omit<Extract<Call, { kind: 'fill' }>, 'id'>, onItem: (r: WorkerProgress) => void):
    { result: Promise<Extract<WorkerResponse, { kind: 'fillDone' }>>; cancel: () => void } {
    const id = ++this.next;
    const result = new Promise<Extract<WorkerResponse, { kind: 'fillDone' }>>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (r: WorkerResponse) => void, reject, onItem });
      this.post({ ...message, id });
    });
    return { result, cancel: () => { if (this.waiting.has(id)) this.post({ kind: 'cancel', id }); } };
  }
}

/**
 * I calcoli in sottofondo (`workerCount`: ognuno ha i suoi dati in memoria). Il primo decide quali voti servono
 * e fa la lista, i voti si dividono fra tutti; lo stesso candidato va sempre allo stesso calcolo, che lo ha già in
 * cache. Le parti grandi dei dati si mandano una volta (per identità), i nomi italiani quando cambiano. Senza worker
 * (test, browser vecchi) o se uno si rompe, il calcolo si fa qui come prima.
 */
export class RankingClient {
  private workers: EngineWorker[];
  private broken = false;
  private ids = new WeakMap<object, number>();
  private values = new Map<number, unknown>();
  private nextPart = 0;
  private lists = 0;
  /** Completa team in corso sull'ultimo calcolo: intanto i voti della lista vanno agli altri. */
  private fills = 0;
  /** Lavori lunghi senza pause in corso sull'ultimo calcolo (i consigli della Sfida): un voto dato a lui li aspetterebbe fino alla fine. */
  private long = 0;
  /** L'ultimo calcolo è occupato: i voti vanno agli altri. Completa team fa pause, quindi con due calcoli aiuta ancora. */
  private get lastBusy(): boolean {
    return (this.long > 0 && this.workers.length > 1) || (this.fills > 0 && this.workers.length > 2);
  }
  /** Conta le liste chieste: una lista (e la sua correzione in sottofondo) si ferma appena ne arriva un'altra. */
  private run = 0;
  /** Lo stesso per i consigli del Coaching. */
  private adviceRun = 0;
  /**
   * I voti già arrivati, per chiave (veri e del conto veloce a parte): una richiesta fermata non butta quelli fatti, e la
   * richiesta dopo (lo stesso team con un filtro diverso, il Coaching riaperto) non li rifà.
   */
  private saved = [new Map<string, GainValue>(), new Map<string, GainValue>()];

  /** Liste in calcolo (con la loro correzione in sottofondo): Coaching e Migliora i set preparati in anticipo aspettano che finiscano. */
  private listsActive = 0;
  private listWaiters: (() => void)[] = [];
  private listDone() {
    if (--this.listsActive > 0) return;
    this.wakeWaiting();
  }
  /** Sveglia chi aspetta le liste (sono finite, o il Coaching o Migliora i set sono stati aperti e non aspettano più). */
  wakeWaiting(): void {
    const waiters = this.listWaiters;
    this.listWaiters = [];
    for (const wake of waiters) wake();
  }
  /** Prima di ogni lavoro preparato in anticipo (un pezzo di voti del Coaching, Migliora i set): se una lista si sta calcolando, o Migliora i set è aperto, aspetta. */
  private afterLists(background: () => boolean): Promise<void> {
    if (!background() || (this.listsActive === 0 && !this.improveOpen)) return Promise.resolve();
    return new Promise<void>(resolve => this.listWaiters.push(resolve)).then(() => this.afterLists(background));
  }
  /** I giri di Migliora i set in corso: ognuno dice se è solo preparato in anticipo. */
  private improves = new Set<() => boolean>();
  /** Migliora i set è aperto e aspetta i suoi voti (2026-12-17): la correzione della lista e il Coaching in anticipo lo lasciano passare. */
  private get improveOpen(): boolean { return [...this.improves].some(background => !background()); }
  private afterImprove(): Promise<void> {
    if (!this.improveOpen) return Promise.resolve();
    return new Promise<void>(resolve => this.listWaiters.push(resolve)).then(() => this.afterImprove());
  }
  /** Il primo calcolo sta facendo i consigli del Coaching (nel doppio anche 4 secondi senza pause). */
  private advising = 0;
  /** Il calcolo `i` è fermo su un lavoro lungo: quello che gli si dà aspetta la fine. Con due soli calcoli, mai tutti e due. */
  private stuck(i: number): boolean {
    const last = this.workers.length - 1;
    return (i === last && this.lastBusy) || (i === 0 && this.advising > 0 && last > 0 && !(last === 1 && this.lastBusy));
  }

  /** La lista in corso non serve più: si ferma al prossimo pezzo di voti (la sua richiesta dà null). */
  cancelList(): void { this.run++; }
  /** I consigli in corso non servono più (Coaching chiuso, team cambiato): si fermano al prossimo pezzo di voti. */
  cancelAdvice(): void { this.adviceRun++; }

  /** `server`: il calcolo sul server (spento finché serverCalcEnabled non dice di sì). */
  constructor(make: (role: 'lead' | 'gains') => Worker, count: number, private server = new ServerCalc()) {
    this.workers = Array.from({ length: count }, (_, i) => new EngineWorker(make(i === 0 ? 'lead' : 'gains'), () => { this.broken = true; }));
  }

  private idOf(value: object | null | undefined): number {
    if (!value) return 0;
    let id = this.ids.get(value);
    if (id === undefined) {
      id = ++this.nextPart;
      this.ids.set(value, id);
      this.values.set(id, value);
    }
    return id;
  }

  /** I dati come numeri; a ogni calcolo le parti che non ha ancora (e i nomi italiani nuovi). */
  private wire(data: EngineData): WorkerData {
    const wire: WorkerData = {
      stats: this.idOf(data.stats), sets: this.idOf(data.sets), fallback: this.idOf(data.fallback),
      presets: this.idOf(data.presets), fallbackPresets: this.idOf(data.fallbackPresets),
      fallbackStats: this.idOf(data.fallbackStats), tournamentTeams: this.idOf(data.tournamentTeams), userLists: this.idOf(data.userLists),
      ignoreMeta: data.ignoreMeta, allowMultipleMegas: data.allowMultipleMegas, formatId: data.formatId, game: data.game,
    };
    // Le liste dell'utente cambiano spesso (preferiti, bannati): quelle vecchie non servono più
    const drop = this.lists && this.lists !== wire.userLists ? [this.lists] : [];
    if (drop.length) this.values.delete(this.lists);
    this.lists = wire.userLists;
    const needed = [wire.stats, wire.sets, wire.fallback, wire.presets, wire.fallbackPresets, wire.fallbackStats, wire.tournamentTeams, wire.userLists].filter(Boolean);
    for (const worker of this.workers) {
      const parts = needed.filter(id => !worker.sent.has(id)).map(id => [id, this.values.get(id)] as [number, unknown]);
      for (const [id] of parts) worker.sent.add(id);
      for (const id of drop) worker.sent.delete(id);
      if (parts.length || drop.length) worker.post({ kind: 'parts', parts, drop });
      if (worker.namesSent !== gameNamesVersion()) {
        worker.namesSent = gameNamesVersion();
        worker.post({ kind: 'names', names: currentGameNames() });
      }
    }
    return wire;
  }

  /**
   * La lista per l'input. Nel doppio, con tanti candidati (2026-12-15, utente): prima il conto veloce per tutti, poi il
   * voto vero dei primi EXACT_FIRST; la lista arriva così, con gli altri stimati in fondo, e `onUpdate` riceve la lista
   * di nuovo man mano che i voti veri degli altri arrivano in sottofondo (finché non si chiede un'altra lista).
   * null se nel frattempo è stata fermata (cancelList o un'altra lista).
   */
  async request(input: RankingInput, onUpdate?: (result: RankingResult) => void): Promise<RankingResult | null> {
    if (this.broken) return rank(input);
    const run = ++this.run;
    const live = () => run === this.run;
    this.listsActive++;
    let refining = false;
    try {
      const params = paramsOf(input);
      await this.pairMeta(params.team, input.source.data).catch(() => undefined);
      const data = this.wire(input.source.data);
      const [first] = this.workers;
      let primed: [string, GainValue][] = [];
      let later: GainJob[] = [];
      if (this.workers.length > 1) {
        this.warm(params.team, params.lang, data);
        const { jobs } = await first.call<'plan'>({ kind: 'plan', params, data });
        const candidates = new Set(jobs.map(job => JSON.stringify(job.set))).size;
        if (pairMetaThreatCount(input.source.data) > 0 && candidates > EXACT_FIRST) {
          const rough = await this.gains(jobs, params.lang, params.archetype, data, live, true);
          const pick = exactFirst(jobs, rough.map(([, value]) => value));
          const exact = await this.gains(pick.now.map(i => jobs[i]), params.lang, params.archetype, data, live);
          primed = [...pick.later.map(i => rough[i]), ...exact];
          later = pick.later.map(i => jobs[i]);
        } else {
          primed = await this.gains(jobs, params.lang, params.archetype, data, live);
        }
      }
      if (!live()) return null;
      const { result } = await first.call<'rank'>({ kind: 'rank', params, data, primed });
      if (later.length && onUpdate) {
        refining = true;
        void this.refine(run, later, params, data, onUpdate).finally(() => this.listDone());
      }
      return result;
    } catch (error) {
      if (error instanceof Cancelled) return null;
      this.broken = true;
      return rank(input);
    } finally {
      if (!refining) this.listDone();
    }
  }

  /**
   * I voti veri dei candidati stimati, pochi alla volta (uno per calcolo), dal migliore per il conto veloce: dopo ogni
   * giro la lista di nuovo. Si ferma se si chiede un'altra lista; un errore lascia le stime.
   */
  private async refine(run: number, jobs: GainJob[], params: RankingParams, data: WorkerData, onUpdate: (result: RankingResult) => void) {
    const [first] = this.workers;
    const step = this.workers.length;
    try {
      for (let at = 0; at < jobs.length && run === this.run; at += step) {
        await this.afterImprove();
        if (run !== this.run) return;
        const primed = await this.gains(jobs.slice(at, at + step), params.lang, params.archetype, data, () => run === this.run);
        if (run !== this.run) return;
        const { result } = await first.call<'rank'>({ kind: 'rank', params, data, primed });
        if (run === this.run) onUpdate(result);
      }
    } catch { /* restano le stime */ }
  }

  /**
   * Mentre il primo decide quali voti servono, gli altri calcolano già il voto di partenza del team: i suoi colpi restano
   * in cache e i voti dei candidati, quando arrivano, partono caldi (prima aspettavano fermi e partivano da zero).
   */
  private warm(team: TeamSet[], lang: RankingParams['lang'], data: WorkerData) {
    if (team.length === 0) return;
    for (const worker of this.workers.slice(1)) worker.post({ kind: 'warm', team, lang, data });
  }

  /**
   * I voti richiesti, divisi fra i calcoli in parallelo, come coppie chiave → voto da mettere in cache. Se l'ultimo
   * calcolo è occupato (`lastBusy`) i voti vanno agli altri, senza aspettare dietro di lui.
   */
  private async gains(jobs: GainJob[], lang: RankingParams['lang'], archetype: RankingParams['archetype'], data: WorkerData,
    live: () => boolean, quick = false, background?: () => boolean): Promise<[string, GainValue][]> {
    const saved = this.saved[quick ? 1 : 0];
    const last = this.workers.length - 1;
    const todo = jobs.filter(job => !saved.has(job.key));
    const started = performance.now();
    let fromServer = 0;
    const busy = this.lastBusy ? last : undefined;
    const groups = splitJobs(todo, this.workers.length, busy);
    // Ogni calcolo fa la sua parte a pezzi di GAIN_CHUNK: fra un pezzo e l'altro, se la richiesta non serve più, si ferma.
    // Chi finisce la sua parte prende i pezzi in fondo a quella di chi è più indietro (2026-12-15): un calcolo occupato
    // (Completa team in anticipo, un voto lento) non fa aspettare gli altri fermi
    const queues = groups.map(group => group.slice());
    const next = (i: number): GainJob[] => {
      if (queues[i].length) return queues[i].splice(0, GAIN_CHUNK);
      const from = queues.reduce((best, queue, k) => (queue.length > queues[best].length ? k : best), i);
      return queues[from].length > GAIN_CHUNK ? queues[from].splice(queues[from].length - GAIN_CHUNK, GAIN_CHUNK) : queues[from].splice(0, GAIN_CHUNK);
    };
    // Il server, se acceso, è un calcolo in più (SERVER_LANES richieste insieme): prende pezzi dalla coda più lunga,
    // dal fondo; se una richiesta non va, il suo pezzo torna in coda e lo fa il browser (2026-12-15, fase 2 backend)
    const lists = this.values.get(data.userLists) as EffectiveLists | undefined;
    const longest = () => queues.reduce((best, queue, k) => (queue.length > queues[best].length ? k : best), 0);
    // Prima i calcoli del browser (ognuno prende subito il suo primo pezzo), poi il server sul resto
    const local = this.workers.map(async (worker, i) => {
      if (i === busy) return;
      // Se intanto l'ultimo calcolo si occupa, lui smette di prendere pezzi: li fanno gli altri
      const free = () => !(i === last && this.lastBusy);
      for (let part = free() ? next(i) : []; part.length; part = free() ? next(i) : []) {
        if (background) await this.afterLists(background);
        if (!live()) throw new Cancelled();
        const answer = await worker.call<'gains'>({ kind: 'gains', jobs: part, lang, archetype, data, ...(quick ? { quick } : {}) });
        if (saved.size >= SAVED_LIMIT) saved.clear();
        part.forEach((job, j) => saved.set(job.key, answer.values[j]));
      }
    });
    const remote = Array.from({ length: this.server.available() ? SERVER_LANES : 0 }, async () => {
      while (this.server.available()) {
        if (background) await this.afterLists(background);
        if (!live()) return;
        const from = longest();
        const part = queues[from].splice(Math.max(0, queues[from].length - SERVER_CHUNK), SERVER_CHUNK);
        if (!part.length) return;
        try {
          const values = await this.server.gains({ data, lists, lang, archetype, quick }, part);
          fromServer += part.length;
          if (saved.size >= SAVED_LIMIT) saved.clear();
          part.forEach((job, j) => saved.set(job.key, values[j]));
        } catch {
          queues[from].push(...part);
          return;
        }
      }
    });
    await Promise.all([...local, ...remote]);
    if (todo.length) logCalcTime(todo.length, fromServer, performance.now() - started, quick);
    if (!live()) throw new Cancelled();
    // Un voto appena salvato può essere sparito solo svuotando la memoria piena: in quel caso si rifà
    const missing = jobs.filter(job => !saved.has(job.key));
    if (missing.length) return [...jobs.filter(job => saved.has(job.key)).map(job => [job.key, saved.get(job.key)!] as [string, GainValue]), ...await this.gains(missing, lang, archetype, data, live, quick, background)];
    return jobs.map(job => [job.key, saved.get(job.key)!] as [string, GainValue]);
  }

  /**
   * Migliora i set in sottofondo: l'ultimo calcolo decide quali voti servono a ogni passo (carica i learnset alla prima
   * richiesta: i ritocchi usano solo mosse legali; il primo può essere fermo sui consigli del Coaching, e decide solo se
   * l'ultimo è occupato), e i voti si dividono fra tutti (2026-12-17: nel doppio uno solo ci metteva 20 secondi).
   * Preparato in anticipo (`background`) lascia passare prima le liste, e si ferma se intanto il team è cambiato (`dropped`).
   */
  async improve(team: TeamSet[], genLimit: number, given: EngineData,
    { background = () => false, dropped = () => false }: { background?: () => boolean; dropped?: () => boolean } = {}): Promise<SetChange[]> {
    const turn = async () => {
      await this.afterLists(background);
      if (background() && dropped()) throw new Cancelled();
    };
    const known = new Map<string, number | null>();
    this.improves.add(background);
    try {
      while (true) {
        await turn();
        if (this.broken) return improveSets(team, given, genLimit);
        const data = this.wire(given);
        const planner = this.workers[this.lastBusy && !this.advising ? 0 : this.workers.length - 1];
        const { answer } = await planner.call<'improve'>({ kind: 'improve', team, genLimit, data, votes: [...known] });
        if ('changes' in answer) return answer.changes;
        await this.votes(answer.ask, data, known, turn);
      }
    } catch (error) {
      if (error instanceof Cancelled) throw error;
      this.broken = true;
      return improveSets(team, given, genLimit);
    } finally {
      this.improves.delete(background);
      this.wakeWaiting();
    }
  }

  /** I voti di questi team in `known` (per contenuto), uno alla volta al primo calcolo libero; `turn` prima di ognuno. */
  private async votes(teams: TeamSet[][], data: WorkerData, known: Map<string, number | null>, turn: () => Promise<void>): Promise<void> {
    const queue = teams.slice();
    await Promise.all(this.workers.map(async (worker, i) => {
      while (queue.length && !this.stuck(i)) {
        await turn();
        const team = queue.shift();
        if (!team) return;
        const { votes } = await worker.call<'votes'>({ kind: 'votes', teams: [team], data });
        known.set(JSON.stringify(team), votes[0]);
      }
    }));
  }

  /** I consigli della Sfida in sottofondo, sull'ultimo calcolo: non aspettano in coda dietro la lista (che fa il primo). */
  duelTips(team: TeamSet[], index: number, opp: TeamSet, pool: string[], given: EngineData): Promise<DuelTipsResult> {
    return this.onLast(async worker =>
      (await worker.call<'duelTips'>({ kind: 'duelTips', team, index, opp, pool, data: this.wire(given) })).result, () => duelTips(team, index, opp, pool, given));
  }

  /** Un lavoro lungo sull'ultimo calcolo, che intanto risulta occupato; senza calcoli o se si rompe, `here` lo fa sulla pagina. */
  private async onLast<T>(ask: (worker: EngineWorker) => Promise<T>, here: () => T): Promise<T> {
    if (this.broken) return here();
    this.long++;
    try {
      return await ask(this.workers[this.workers.length - 1]);
    } catch {
      this.broken = true;
      return here();
    } finally {
      this.long--;
    }
  }

  /** Le prove del Meta del doppio in corso o fatte, per team e dati (le ultime): ognuna si fa una volta sola. */
  private pairRuns = new Map<string, Promise<void>>();

  /**
   * Il Meta del doppio del team (2026-12-14): pesante, si divide fra i calcoli non fermi su un lavoro lungo (i voti della
   * lista arrivano a pezzi piccoli: passa fra un pezzo e l'altro, in un paio di decimi), poi il risultato intero va in memoria qui e in ogni calcolo. Così il voto della
   * pagina e i voti in sottofondo lo ritrovano senza rifarlo. Niente da fare nel singolo o se è già in memoria.
   */
  pairMeta(team: TeamSet[], given: EngineData): Promise<void> {
    const count = pairMetaThreatCount(given);
    if (!count || this.broken) return Promise.resolve();
    const data = this.wire(given);
    // Le liste dell'utente non contano nel Meta: il voto della pagina e la lista dei candidati fanno la stessa prova
    const key = JSON.stringify([team, { ...data, userLists: 0 }]);
    let run = this.pairRuns.get(key);
    if (run) return run;
    if (!pairMetaPending(team, given)) {
      // Già in memoria qui (calcolata sulla pagina): i calcoli in sottofondo la rifanno da sé se serve
      return Promise.resolve();
    }
    const pool = this.workers.filter((_, i) => !this.stuck(i));
    const groups = pool.map((_, w) => Array.from({ length: count }, (_, i) => i).filter(i => i % pool.length === w));
    run = Promise.all(groups.map((only, w) => (only.length
      ? pool[w].call<'pairMeta'>({ kind: 'pairMeta', team, only, data }).then(r => r.rows)
      : Promise.resolve([] as BreakRow[])))).then(parts => {
      const rows: BreakRow[] = new Array(count);
      groups.forEach((only, w) => only.forEach((i, k) => { rows[i] = parts[w][k]; }));
      primePairMeta(team, given, rows);
      for (const worker of this.workers) worker.post({ kind: 'primePairMeta', team, rows, data });
    });
    if (this.pairRuns.size >= 20) this.pairRuns.clear();
    this.pairRuns.set(key, run);
    // Un calcolo rotto: da qui in poi il voto lo fa la pagina, come prima
    run = run.catch(() => { this.broken = true; this.pairRuns.delete(key); });
    this.pairRuns.set(key, run);
    return run;
  }

  /** Il primo voto della pagina preparato in sottofondo (readyTeam.ts): finito questo, i conti sulla pagina sono quasi gratis. */
  async ready(team: TeamSet[], given: EngineData, lang: Lang): Promise<void> {
    if (this.broken) return;
    try {
      const worker = this.workers.filter((_, i) => !this.stuck(i)).pop()!;
      const { ready } = await worker.call<'ready'>({ kind: 'ready', team, lang, data: this.wire(given) });
      primeTeam(team, given, ready);
    } catch {
      this.broken = true;
    }
  }

  /** Un calcolo si è rotto (errore del worker): da qui in poi tutto si fa sulla pagina. */
  get isBroken(): boolean { return this.broken; }

  /**
   * Completa team in sottofondo, sull'ultimo calcolo (come i consigli della Sfida; anche i controlli "questo tipo ha proposte?":
   * sugli altri caricherebbero i learnset, tanta memoria). Il worker fa un passo per volta, quindi le richieste in coda
   * non aspettano la fine. Le proposte arrivano una alla volta a `onProposal`; `max` lo ferma dopo tante proposte,
   * `cancel` al passo dopo; `done` dice se i Pokémon nuovi sono finiti. Un errore del calcolo (risposta non ok) non rompe
   * il worker: passa a chi chiama.
   */
  fill(team: TeamSet[], choice: FillChoice, shown: string[][], format: Format, given: EngineData, max: number | undefined,
    onProposal: (p: Proposal) => void): { done: Promise<boolean>; cancel: () => void } {
    const { result, cancel } = this.workers[this.workers.length - 1].stream(
      { kind: 'fill', team, choice, shown, format, data: this.wire(given), max }, item => onProposal(item.proposal));
    this.fills++;
    const settle = () => { this.fills--; };
    result.then(settle, settle);
    return { done: result.then(r => r.exhausted), cancel };
  }

  /**
   * I consigli del Coaching in sottofondo: stessi tre passi della lista (voti raccolti, in parallelo, poi i consigli).
   * null se nel frattempo sono stati fermati (cancelAdvice o altri consigli chiesti).
   */
  async advise(params: AdviceParams, given: EngineData, background?: () => boolean): Promise<CoachAdvice | null> {
    // I dati col formato scelto (come fa coachAdvice): così i voti calcolati a parte usano le stesse regole del formato
    const engine = given.formatId === params.format.formatId ? given : { ...given, formatId: params.format.formatId };
    const direct = () => coachAdvice(params.team, params.format, engine, params.problems, params.lang);
    if (this.broken) return direct();
    const run = ++this.adviceRun;
    const live = () => run === this.adviceRun;
    try {
      await this.pairMeta(params.team, engine).catch(() => undefined);
      const data = this.wire(engine);
      const [first] = this.workers;
      let primed: [string, GainValue][] = [];
      if (this.workers.length > 1) {
        this.warm(params.team, params.lang, data);
        const { jobs } = await first.call<'advicePlan'>({ kind: 'advicePlan', params, data });
        primed = await this.gains(jobs, params.lang, undefined, data, live, false, background);
      }
      if (background) await this.afterLists(background);
      if (!live()) return null;
      this.advising++;
      try {
        return (await first.call<'advice'>({ kind: 'advice', params, data, primed })).advice;
      } finally {
        this.advising--;
      }
    } catch (error) {
      if (error instanceof Cancelled) return null;
      this.broken = true;
      return direct();
    }
  }
}

/**
 * I voti divisi fra i calcoli: i voti dello stesso candidato insieme, di solito al calcolo "suo" (che lo ha già in
 * cache dalle liste precedenti); se quello è già pieno, al calcolo più scarico. Così nessuno resta indietro.
 * `busy` è un calcolo occupato (Completa team): non riceve niente, la sua parte va ai più scarichi.
 */
export function splitJobs(jobs: GainJob[], count: number, busy?: number): GainJob[][] {
  const bySpecies = new Map<string, GainJob[]>();
  for (const job of jobs) {
    const list = bySpecies.get(job.set.species);
    if (list) list.push(job);
    else bySpecies.set(job.set.species, [job]);
  }
  const groups = Array.from({ length: count }, () => [] as GainJob[]);
  const free = busy === undefined ? count : count - 1;
  const share = Math.ceil(jobs.length / Math.max(1, free));
  const start = busy === 0 && count > 1 ? 1 : 0;
  for (const [species, list] of [...bySpecies].sort((a, b) => b[1].length - a[1].length)) {
    const own = affinity(species) % count;
    const target = own !== busy && groups[own].length + list.length <= share ? own
      : groups.reduce((best, group, i) => (i !== busy && group.length < groups[best].length ? i : best), start);
    groups[target].push(...list);
  }
  return groups;
}

/** Un numero per specie (sempre lo stesso): decide quale calcolo fa i voti di quel candidato. */
function affinity(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/**
 * Quanti calcoli in sottofondo (2026-12-17, misurato nel doppio con un PC a 16 thread): con quattro la prima lista arriva
 * come con dieci (8 secondi) e la memoria scende da 2,7 a 1,8 GB; con tre ci mette un secondo e mezzo in più con altri 300 MB
 * in meno, giusto per telefoni e PC piccoli. Almeno due: con uno solo il voto aspetterebbe la lista.
 */
export const workerCount = (cores: number): number => (cores >= 12 ? 4 : cores >= 4 ? 3 : 2);

let client: RankingClient | null | undefined;
function rankingClient(): RankingClient | null {
  if (client !== undefined) return client;
  try {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
    client = typeof Worker === 'undefined' ? null
      : new RankingClient(role => new Worker(new URL('../engine/ranking.worker.ts', import.meta.url), { type: 'module', name: role }),
        workerCount(cores));
  } catch {
    client = null;
  }
  return client;
}

/** In sottofondo: la lista resta quella vecchia (attenuata) finché la nuova non è pronta; l'app non si blocca mai. */
function useWorkerRanking(input: RankingInput): Ranking {
  const worker = rankingClient()!;
  const [shown, setShown] = useState<{ input: RankingInput; result: RankingResult } | null>(null);
  // Una richiesta alla volta: mentre il worker calcola, conta solo l'ultimo input (quelli in mezzo si saltano)
  const busy = useRef(false);
  const latest = useRef(input);
  latest.current = input;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    // Mentre si calcola una lista vecchia: la si ferma (i voti già fatti restano), poi parte l'ultima
    if (busy.current) { worker.cancelList(); return; }
    const run = (next: RankingInput) => {
      busy.current = true;
      // Le correzioni in sottofondo (doppio): solo se nel frattempo non si è chiesta un'altra lista
      const update = (result: RankingResult) => { if (alive.current && latest.current === next) setShown({ input: next, result }); };
      void worker.request(next, update).then(result => {
        busy.current = false;
        if (!alive.current) return;
        if (result) setShown({ input: next, result });
        if (!result || latest.current !== next) run(latest.current);
      });
    };
    run(input);
  }, [input, worker]);
  if (!shown) return { result: { items: [], excluded: 0 }, pending: true, input };
  return { result: shown.result, pending: shown.input !== input, input: shown.input };
}

/** Senza worker: il calcolo qui, dopo il resto della pagina (come prima del worker). */
function useSyncRanking(input: RankingInput): Ranking {
  const source = useDeferredValue(input.source);
  const shown = useMemo(() => ({ source, query: input.query }), [source, input.query]);
  const result = useMemo(() => rank(shown), [shown]);
  return { result, pending: source !== input.source, input: shown };
}

export const useRanking: (input: RankingInput) => Ranking = rankingClient() ? useWorkerRanking : useSyncRanking;

/** Cosa decide i consigli del Coaching: il team (col formato e i dati) e i suoi problemi. */
interface AdviceInput { source: { team: AdviceParams['team']; format: AdviceParams['format']; data: EngineData; lang: AdviceParams['lang'] }; problems: AdviceParams['problems'] }

/**
 * I consigli del Coaching per l'input dato (null: Coaching chiuso). Col worker si calcolano in sottofondo e finché non
 * arrivano si mostra null ("si stanno calcolando"); senza, come prima, dopo il resto della pagina.
 */
function useWorkerAdvice(input: AdviceInput | null, background = false): CoachAdvice | null {
  const worker = rankingClient()!;
  const [shown, setShown] = useState<{ input: AdviceInput; advice: CoachAdvice } | null>(null);
  // Preparato in anticipo (Coaching chiuso): i voti aspettano le liste; aperto, non aspetta più
  const behind = useRef(background);
  behind.current = background;
  useEffect(() => { if (!background) worker.wakeWaiting(); }, [background, worker]);
  useEffect(() => {
    if (!input) return;
    let live = true;
    const { source, problems } = input;
    void worker.advise({ team: source.team, format: source.format, problems, lang: source.lang }, source.data, () => behind.current).then(advice => {
      if (live && advice) setShown({ input, advice });
    });
    // Coaching chiuso o team cambiato: i consigli vecchi si fermano (i voti già fatti restano)
    return () => { live = false; worker.cancelAdvice(); };
  }, [input, worker]);
  return shown && shown.input === input ? shown.advice : null;
}

function useSyncAdvice(input: AdviceInput | null): CoachAdvice | null {
  const deferred = useDeferredValue(input);
  const advice = useMemo(() => deferred && coachAdvice(deferred.source.team, deferred.source.format, deferred.source.data, deferred.problems, deferred.source.lang), [deferred]);
  return deferred === input ? advice : null;
}

export const useAdvice: (input: AdviceInput | null, background?: boolean) => CoachAdvice | null = rankingClient() ? useWorkerAdvice : useSyncAdvice;

/**
 * Migliora i set senza fermare la pagina: col worker in sottofondo; senza (test, browser vecchi) qui, dopo un attimo,
 * così la finestra fa in tempo a disegnarsi. `ahead`: solo preparato, aspetta che la lista dei candidati sia finita.
 */
export function improveSetsLater(team: TeamSet[], data: EngineData, genLimit: number, ahead = false): Promise<SetChange[]> {
  // L'ultimo calcolo resta pronto: passando sul pulsante parte prima del clic, e riaprendo la finestra non si rifà
  const key = JSON.stringify([team, genLimit]);
  const worker = rankingClient();
  if (lastImprove && lastImprove.key === key && lastImprove.data === data) {
    lastImprove.dropped = false;
    if (!ahead && lastImprove.ahead) { lastImprove.ahead = false; worker?.wakeWaiting(); }
    return lastImprove.result;
  }
  const run: ImproveRun = { key, data, ahead, dropped: false, result: Promise.resolve([]) };
  run.result = worker ? worker.improve(team, genLimit, data, { background: () => run.ahead, dropped: () => run.dropped })
    : new Promise<SetChange[]>(resolve => setTimeout(() => resolve(improveSets(team, data, genLimit)), 30));
  lastImprove = run;
  run.result.catch(() => { if (lastImprove === run) lastImprove = null; });
  return run.result;
}
/** Un giro di Migliora i set: `ahead` finché è solo preparato, `dropped` se il team è cambiato prima che partisse. */
interface ImproveRun { key: string; data: EngineData; ahead: boolean; dropped: boolean; result: Promise<SetChange[]> }
let lastImprove: ImproveRun | null = null;

/** Prepara Migliora i set in anticipo, solo se c'è il calcolo in sottofondo (senza, fermerebbe la pagina a ogni modifica). */
export function prepareImproveSets(team: TeamSet[], data: EngineData, genLimit: number): void {
  if (rankingClient()) void improveSetsLater(team, data, genLimit, true).catch(() => undefined);
}
/** Il team è cambiato: la preparazione che non è ancora partita non serve più. */
export function dropPreparedImprove(): void {
  if (lastImprove) lastImprove.dropped = true;
}

/** I consigli della Sfida senza fermare la pagina: col worker in sottofondo; senza (test, browser vecchi) qui, dopo un attimo. */
export function duelTipsLater(team: TeamSet[], index: number, opp: TeamSet, pool: string[], data: EngineData): Promise<DuelTipsResult> {
  const worker = rankingClient();
  return worker ? worker.duelTips(team, index, opp, pool, data)
    : new Promise<DuelTipsResult>(resolve => setTimeout(() => resolve(duelTips(team, index, opp, pool, data)), 30));
}

/**
 * Il Meta del doppio del team in sottofondo, diviso fra i calcoli (vedi RankingClient.pairMeta): null se non serve
 * (singolo, già in memoria) o se non ci sono calcoli in sottofondo (test, browser vecchi: il voto lo fa la pagina).
 */
/** C'è chi calcola il Meta del doppio in sottofondo (altrimenti lo fa la pagina, come prima). */
export function pairMetaInBackground(): boolean {
  const worker = rankingClient();
  return !!worker && !worker.isBroken;
}

/** Il primo voto della pagina in sottofondo (RankingClient.ready); subito finito se non ci sono calcoli. */
export function readyLater(team: TeamSet[], data: EngineData, lang: Lang): Promise<void> {
  return rankingClient()?.ready(team, data, lang) ?? Promise.resolve();
}

/** Tutto quello che pesa nel voto di un team, in sottofondo: il Meta del doppio diviso fra i calcoli, il resto in uno solo. */
export async function ratingLater(team: TeamSet[], data: EngineData, lang: Lang): Promise<void> {
  await Promise.all([pairMetaLater(team, data), readyLater(team, data, lang)]);
}

export function pairMetaLater(team: TeamSet[], data: EngineData): Promise<void> | null {
  const worker = rankingClient();
  if (!worker || worker.isBroken || !pairMetaPending(team, data)) return null;
  return worker.pairMeta(team, data);
}

/** Come è finita una richiesta di Completa team. */
interface FillDone {
  /** La storia delle proposte mostrate (le forme dei nuovi di ognuna), con quelle consegnate: per "Altre proposte". */
  shown: string[][];
  /** true se il calcolo si è rotto (errore, già scritto in console): "nessuna proposta" non vuol dire "tipo vuoto". */
  failed: boolean;
  /**
   * true solo se il giro è arrivato in fondo e i Pokémon nuovi sono finiti: "Altre proposte" non troverebbe niente. Un
   * giro più corto fermato dai tentativi, da `max` o da `cancel` dice false.
   */
  exhausted: boolean;
}

/** Chi aspetta le proposte di un calcolo: una alla volta, poi la fine (rotto o no). */
interface FillListener { push: (p: Proposal) => void; end: (failed: boolean, exhausted: boolean) => void }

/** Un calcolo di proposte in corso: quelle già arrivate e chi le aspetta. */
interface FillRun {
  proposals: Proposal[];
  listeners: Set<FillListener>;
  ended: boolean;
  /** Arrivato in fondo con i Pokémon nuovi finiti. */
  exhausted: boolean;
  /** Ferma il calcolo (col worker al passo dopo): quando non lo aspetta più nessuno. */
  stop: () => void;
}

/** Quante richieste finite (del primo giro) restano pronte da ripetere. */
const FILL_CACHE = 8;
/** Le proposte di una richiesta finita e se dopo di loro i Pokémon nuovi erano finiti. */
const fillCache = new Map<string, { proposals: Proposal[]; exhausted: boolean }>();
/** Le richieste del primo giro ancora in corso (senza `max`): una seconda uguale si aggancia invece di ripartire. */
const fillLive = new Map<string, FillRun>();
const dataIds = new WeakMap<EngineData, number>();
let nextDataId = 0;

/** Tutto quello che cambia le proposte: dati (per identità), team, scelta completa (coi valori di partenza), formato. */
function fillKey(team: TeamSet[], choice: FillChoice, format: Format, data: EngineData): string {
  let dataId = dataIds.get(data);
  if (dataId === undefined) dataIds.set(data, (dataId = ++nextDataId));
  const full = {
    archetype: choice.archetype, style: choice.style, favorites: choice.favorites ?? 'priority',
    keepSets: team.map((_, i) => choice.keepSets?.[i] ?? true),
  };
  return `${dataId}|${JSON.stringify([team, full, format])}`;
}

/** La storia dopo queste proposte: quella di partenza più i nuovi di ognuna (come fa fillProposals). */
function shownAfter(start: string[][], proposals: Proposal[]): string[][] {
  return [...start, ...proposals.map(proposal => proposal.added.map(formeId))];
}

/** Un errore di chi riceve le proposte non deve fermare il calcolo né gli altri che aspettano. */
function safely(onProposal: (p: Proposal) => void, proposal: Proposal) {
  try { onProposal(proposal); } catch (error) { console.error(error); }
}

/**
 * Fa partire il calcolo (`max` 0 = tutte): col worker in sottofondo; senza, o se il worker si rompe, qui un passo per
 * volta (setTimeout). `onEnd` dice se è arrivato in fondo (finito, non fermato né rotto); `run.exhausted` se lì i
 * Pokémon nuovi erano finiti.
 */
function startFill(
  team: TeamSet[], choice: FillChoice, shown: string[][], format: Format, data: EngineData, max: number,
  onEnd: (complete: boolean) => void,
): FillRun {
  const run: FillRun = { proposals: [], listeners: new Set(), ended: false, exhausted: false, stop: () => undefined };
  const emit = (proposal: Proposal) => {
    if (run.ended) return;
    run.proposals.push(proposal);
    for (const listener of [...run.listeners]) listener.push(proposal);
  };
  const end = (complete: boolean, failed: boolean, exhausted = false) => {
    if (run.ended) return;
    run.ended = true;
    run.exhausted = exhausted;
    onEnd(complete);
    for (const listener of [...run.listeners]) listener.end(failed, exhausted);
    run.listeners.clear();
  };
  // Qui, saltando le proposte già consegnate dal worker (il calcolo dà sempre le stesse, nello stesso ordine)
  const local = (skip: number) => {
    const steps = fillProposals(team, choice, shown.map(ids => [...ids]), format, data);
    let found = 0;
    let timer: ReturnType<typeof setTimeout>;
    const step = () => {
      if (run.ended) return;
      let next: IteratorResult<Proposal | null, FillEnd>;
      try { next = steps.next(); } catch (error) { console.error(error); end(false, true); return; }
      if (next.done) { end(true, false, next.value === 'exhausted'); return; }
      if (next.value) {
        if (++found > skip) emit(next.value);
        if (max && found >= max) { end(true, false); return; }
      }
      timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    run.stop = () => { clearTimeout(timer); end(false, false); };
  };
  const client = rankingClient();
  if (!client || client.isBroken) { local(0); return run; }
  const call = client.fill(team, choice, shown, format, data, max || undefined, emit);
  run.stop = () => { call.cancel(); end(false, false); };
  call.done.then(exhausted => end(true, false, exhausted), error => {
    if (run.ended) return;
    // Il worker si è rotto: si continua qui; un errore del calcolo invece si ripeterebbe uguale
    if (client.isBroken) local(run.proposals.length);
    else { console.error(error); end(false, true); }
  });
  return run;
}

/** Chi chiama riceve le proposte del calcolo (anche quelle già arrivate, subito) fino a `max`, poi `done`. */
function subscribe(run: FillRun, start: string[][], max: number, onProposal: (p: Proposal) => void) {
  const delivered: Proposal[] = [];
  let resolve!: (done: FillDone) => void;
  const done = new Promise<FillDone>(r => { resolve = r; });
  let open = true;
  const close = (failed: boolean, exhausted = false) => {
    if (!open) return;
    open = false;
    run.listeners.delete(listener);
    resolve({ shown: shownAfter(start, delivered), failed, exhausted });
    // Nessuno aspetta più: il calcolo si ferma (e non resta in cache)
    if (!run.ended && !run.listeners.size) run.stop();
  };
  const listener: FillListener = {
    push: proposal => {
      if (!open) return;
      delivered.push(proposal);
      safely(onProposal, proposal);
      if (delivered.length >= max) close(false);
    },
    end: close,
  };
  run.listeners.add(listener);
  for (const proposal of [...run.proposals]) listener.push(proposal);
  return { done, cancel: () => close(false) };
}

/**
 * Le proposte di Completa team una alla volta, senza fermare la pagina: col worker sull'ultimo calcolo; senza, qui un
 * passo per volta. `options.max` si ferma dopo tante proposte (il controllo "questo tipo ha proposte?" usa `max: 1`).
 * `done` dà la storia dopo le proposte consegnate (per "Altre proposte": `shown` resta com'è), `failed`
 * se il calcolo si è rotto ed `exhausted` se i Pokémon nuovi sono finiti (anche ripetendo dalla cache o agganciandosi).
 * Dopo `cancel` non arriva più niente e `done` si chiude; se non aspetta più nessuno, il calcolo si ferma. Il primo giro (`shown` vuoto, senza `max`) delle ultime FILL_CACHE richieste finite resta
 * pronto: la stessa richiesta consegna le proposte già durante la chiamata, e se è ancora in corso ci si aggancia
 * (anche con `max`). Le richieste con `max` non vanno mai in cache.
 */
export function streamFill(
  team: TeamSet[], choice: FillChoice, shown: string[][], format: Format, data: EngineData,
  onProposal: (p: Proposal) => void, options: { max?: number } = {},
): { done: Promise<FillDone>; cancel: () => void } {
  const max = options.max && options.max > 0 ? options.max : 0;
  const key = shown.length === 0 ? fillKey(team, choice, format, data) : null;
  const cached = key ? fillCache.get(key) : undefined;
  if (key && cached) {
    // In fondo alla fila: è la più recente
    fillCache.delete(key);
    fillCache.set(key, cached);
    const given = max ? cached.proposals.slice(0, max) : cached.proposals;
    for (const proposal of given) safely(onProposal, proposal);
    // Con max più corto della cache restano proposte: non finiti
    const exhausted = cached.exhausted && given.length === cached.proposals.length;
    return { done: Promise.resolve({ shown: shownAfter(shown, given), failed: false, exhausted }), cancel: () => undefined };
  }
  let run = key ? fillLive.get(key) : undefined;
  if (!run) {
    const shared = key !== null && !max;
    const started: FillRun = startFill(team, choice, shown, format, data, max, complete => {
      if (!shared || fillLive.get(key) !== started) return;
      fillLive.delete(key);
      if (!complete) return;
      fillCache.set(key, { proposals: started.proposals, exhausted: started.exhausted });
      if (fillCache.size > FILL_CACHE) fillCache.delete(fillCache.keys().next().value!);
    });
    if (shared) fillLive.set(key, started);
    run = started;
  }
  return subscribe(run, shown, max || Infinity, onProposal);
}

/**
 * L'ultima preparazione in anticipo, finché è in corso: una sola alla volta, quella vecchia (di un team già cambiato)
 * si ferma. Finita (o rotta) non conta più: se le proposte escono dalla cache, o il calcolo si è rotto, si rifà.
 */
let prefetch: { key: string; cancel: () => void } | null = null;

/** Prepara le proposte di partenza di Completa team, solo col calcolo in sottofondo (come prepareImproveSets). */
export function prepareFill(team: TeamSet[], format: Format, data: EngineData): void {
  const client = rankingClient();
  if (!client || client.isBroken || team.length >= 6 || !data.stats) return;
  const choice = defaultChoice(team);
  const key = fillKey(team, choice, format, data);
  if (prefetch?.key === key || fillCache.has(key)) return;
  cancelPrepareFill();
  const call = streamFill(team, choice, [], format, data, () => undefined);
  const entry = { key, cancel: call.cancel };
  prefetch = entry;
  void call.done.then(() => { if (prefetch === entry) prefetch = null; });
}

/**
 * Ferma subito la preparazione in corso (il team è cambiato): non occupa il calcolo mentre la lista dei candidati
 * aspetta. Se il pannello è aperto sulle stesse proposte, il calcolo continua per lui.
 */
export function cancelPrepareFill(): void {
  prefetch?.cancel();
  prefetch = null;
}
