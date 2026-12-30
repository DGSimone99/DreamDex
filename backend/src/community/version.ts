/**
 * Versione di regole e dati con cui si vota: se cambia, i voti salvati si rifanno. Sta a parte dal motore (engine.ts), che
 * pesa: quello si carica solo quando c'è da controllare o votare un team, non a ogni richiesta.
 */
export const VOTE_VERSION: string = __CALC_VERSION__
