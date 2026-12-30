/** Mosse imparabili per specie (vite.config.ts, learnsetTable): specie → mossa → prima generazione + 16 × maschera delle generazioni giocate. */
declare module 'virtual:learnsets' {
  /** Il testo JSON della tabella (Record<specie, Record<mossa, numero>>). */
  const json: string;
  export default json;
}

/** Versione dell'app (da package.json, vite.config.ts): va nelle segnalazioni. */
declare const __APP_VERSION__: string;

