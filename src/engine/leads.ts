/**
 * Le statistiche dei lead di Smogon (`stats/<mese>/leads/<formato>-<soglia>.txt`): per ogni Pokémon la quota delle
 * partite in cui apre (colonna "Usage %", pesata come l'uso; la somma fa 1). Divisa per la sua quota d'uso dice quanto
 * spesso apre quando è nel team avversario (Meta unico: il caso "apre lei", 2026-11-30).
 */
export type LeadsData = Record<string, number>;

/** Il testo della tabella dei lead → nome del Pokémon: quota dei lead (0..1). Righe che non si leggono: saltate. */
export function parseLeads(text: string): LeadsData {
  const leads: LeadsData = {};
  for (const line of text.split(/\r?\n/)) {
    // | 1    | Landorus-Therian   |  6.13351% | 35603  |  4.272% |
    const match = /^\s*\|\s*\d+\s*\|\s*(.+?)\s*\|\s*([\d.]+)%\s*\|/.exec(line);
    if (match) leads[match[1]] = Number(match[2]) / 100;
  }
  return leads;
}
