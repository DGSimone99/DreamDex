/** Mosse imparabili per specie (vite.config.ts, learnsetTable): specie → mossa → prima generazione + 16 × maschera delle generazioni giocate. */
declare module 'virtual:learnsets' {
  const table: Record<string, Record<string, number>>;
  export default table;
}

/** Versione dell'app (da package.json, vite.config.ts): va nelle segnalazioni. */
declare const __APP_VERSION__: string;
/** Versione del calcolo dei voti (scripts/enginePlugins.ts calcVersion): uguale nel sito e nel server. */
declare const __CALC_VERSION__: string;

