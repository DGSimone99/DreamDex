/**
 * Quanto contano i membri su un tipo, in Offesa e in Difesa: il migliore 70%, il secondo 20%, il terzo 10%.
 */
export const DEPTH = [0.7, 0.2, 0.1];

/** La media semplice, 0 senza valori. */
export const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** Il livello del team su un bersaglio: i crediti dei membri dal più alto, coi pesi 70/20/10. */
export const depthOf = (credits: number[]): number => [...credits].sort((a, b) => b - a).reduce((acc, c, i) => acc + (DEPTH[i] ?? 0) * c, 0);

/**
 * Quanto porta ogni membro su un bersaglio con la profondità: il 1° prende il primo peso, il 2° il secondo…; a pari credito
 * i membri si dividono i pesi dei loro posti (due set uguali portano uguale). Il totale è la profondità del bersaglio.
 */
export function depthShares(credits: number[]): number[] {
  const order = credits.map((c, k) => ({ c, k })).sort((a, b) => b.c - a.c);
  const out = credits.map(() => 0);
  for (let i = 0; i < order.length;) {
    let j = i;
    while (j < order.length && order[j].c === order[i].c) j++;
    const weight = DEPTH.slice(i, j).reduce((a, w) => a + w, 0) / (j - i);
    for (let k = i; k < j; k++) out[order[k].k] = weight * order[k].c;
    i = j;
  }
  return out;
}

/**
 * Arrotonda i punti in modo che la somma faccia esattamente `total` (si danno i punti mancanti ai resti più grandi).
 * Nessuno scende sotto zero togliendo i punti in più.
 */
export function roundToTotal(raw: number[], total: number): number[] {
  const floors = raw.map(Math.floor);
  let missing = total - floors.reduce((a, b) => a + b, 0);
  const byRest = raw.map((x, k) => ({ k, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest);
  const out = [...floors];
  // Di solito manca o avanza un punto; il giro si ripete solo se ne mancano più dei membri
  for (let n = 0; missing !== 0 && n < 10 * raw.length; n++) {
    const k = byRest[n % raw.length].k;
    if (missing > 0) { out[k]++; missing--; } else if (out[k] > 0) { out[k]--; missing++; }
  }
  return out;
}
