/** Calcolo dei voti sul server (POST /api/calc/gains): forme uguali per il sito e per il server. */

/** Voti al massimo per richiesta: pezzi piccoli, così il lavoro si divide fra tante richieste in parallelo. */
export const CALC_MAX_JOBS = 4

/** Le liste dell'utente che valgono (EffectiveLists del sito) in forma JSON. */
export interface WireLists {
  favorites: string[]
  bans: string[]
  overridden: [string, 'favorites' | 'bans'][]
  universal: string[]
  allow?: string[]
}

/** Una richiesta: il contesto del calcolo e i voti da fare (GainJob del motore). */
export interface CalcRequest {
  /** Versione del calcolo del sito: se è diversa da quella del server, risposta 409 e il sito calcola da sé. */
  version: string
  formatId: string
  game?: string | null
  ignoreMeta?: boolean
  allowMultipleMegas?: boolean
  lang: 'it' | 'en'
  archetype?: string
  quick?: boolean
  lists?: WireLists | null
  jobs: { key: string; team: unknown[]; replaceIndex: number | null; set: unknown }[]
}

export interface CalcResponse {
  /** Un valore per voto, nell'ordine (TeamGain, 'excluded' o null). */
  values: unknown[]
  /** Quanti voti erano già in cache. */
  cached: number
}
