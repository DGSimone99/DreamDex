import { CALC_MAX_JOBS, type CalcRequest, type CalcResponse, type WireLists } from '../../shared/calc';
import type { Archetype } from './archetype';
import type { EffectiveLists } from './lists';
import type { GainValue, WorkerData } from './rankingProtocol';
import type { GainJob } from './teamGain';
import type { Lang } from '../i18n';

export { CALC_MAX_JOBS };

/**
 * Quante richieste al server insieme, oltre ai calcoli del browser, e quanti voti per richiesta. Il costo è il tempo di
 * calcolo totale, uguale con poche o tante richieste: tante insieme danno solo la risposta prima. Pezzi piccoli: se il
 * server è lento, i calcoli del browser non restano fermi ad aspettarlo.
 */
export const SERVER_LANES = 24;
export const SERVER_CHUNK = 2;
/** Una richiesta che non risponde entro tanto si lascia al browser. */
const TIMEOUT = 20_000;
/** Dopo un errore il server si lascia stare per un po' (429: limite raggiunto; rete: server giù). */
const PAUSE = { busy: 60_000, down: 30_000 };

/**
 * Il calcolo sul server è acceso? Per ora solo a mano (localStorage `dreamdex.serverCalc` = `on`), finché non si
 * decide di accenderlo per tutti.
 */
export function serverCalcEnabled(): boolean {
  try {
    return localStorage.getItem('dreamdex.serverCalc') === 'on';
  } catch {
    return false;
  }
}

/**
 * Per misurare (localStorage `dreamdex.calcTiming` = `on`): nella console, quanto ha messo ogni gruppo di voti e
 * quanti li ha fatti il server. Così si confronta lo stesso team con il server acceso e spento.
 */
export function logCalcTime(jobs: number, fromServer: number, ms: number, quick: boolean): void {
  try {
    if (localStorage.getItem('dreamdex.calcTiming') !== 'on') return;
  } catch {
    return;
  }
  console.info(`[calcolo] ${jobs} voti${quick ? ' (veloci)' : ''} in ${(ms / 1000).toFixed(2)} s, dal server ${fromServer}`);
}

const wireLists = (lists: EffectiveLists | null | undefined): WireLists | null =>
  lists
    ? {
      favorites: [...lists.favorites], bans: [...lists.bans], overridden: [...lists.overridden], universal: [...lists.universal],
      ...(lists.allow ? { allow: [...lists.allow] } : {}),
    }
    : null;

/** Il contesto di un pezzo di voti: lo stesso che riceve un calcolo del browser. */
export interface ServerContext {
  data: WorkerData;
  lists: EffectiveLists | null | undefined;
  lang: Lang;
  archetype?: Archetype;
  quick?: boolean;
}

/** Il server come "calcolo in più": chiede voti a pezzi; se qualcosa va storto lancia, e il pezzo lo fa il browser. */
export class ServerCalc {
  private pausedUntil = 0;
  private off = false;

  constructor(private readonly doFetch: typeof fetch = (...args) => fetch(...args), private readonly now = () => Date.now()) {}

  /** Si può chiedere adesso? (acceso, stessa versione, non in pausa) */
  available(): boolean {
    return !this.off && this.now() >= this.pausedUntil && serverCalcEnabled();
  }

  async gains(context: ServerContext, jobs: GainJob[]): Promise<GainValue[]> {
    const { data } = context;
    if (!data.formatId) throw new Error('formato mancante');
    const body: CalcRequest = {
      version: __CALC_VERSION__, formatId: data.formatId, game: data.game ?? null, ignoreMeta: data.ignoreMeta,
      allowMultipleMegas: data.allowMultipleMegas, lang: context.lang, archetype: context.archetype, quick: context.quick,
      lists: wireLists(context.lists), jobs: jobs.map(({ key, team, replaceIndex, set }) => ({ key, team, replaceIndex, set })),
    };
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), TIMEOUT);
    try {
      const response = await this.doFetch('/api/calc/gains', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: abort.signal,
      });
      // Versione diversa (409) o senza accesso (401: il calcolo sul server è solo per chi è entrato). Basta server.
      if (response.status === 409 || response.status === 401) this.off = true;
      if (response.status === 429) this.pausedUntil = this.now() + PAUSE.busy;
      if (!response.ok) throw new Error(`server ${response.status}`);
      const { values } = (await response.json()) as CalcResponse;
      if (!Array.isArray(values) || values.length !== jobs.length) throw new Error('risposta del server sbagliata');
      return values as GainValue[];
    } catch (error) {
      if (this.now() >= this.pausedUntil) this.pausedUntil = this.now() + PAUSE.down;
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}
