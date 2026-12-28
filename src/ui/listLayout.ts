// Calcolo puro del layout della lista candidati a "Box" (le carte Pedana).
// Gli input sono altezze/larghezze in px; valori non validi (0, negativi, NaN) sono portati a 0 così nulla diventa
// NaN/Infinity.

const num = (n: number): number => (Number.isFinite(n) && n > 0 ? n : 0);
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

interface CardsLayout {
  columns: number;
  rows: number;
  perPage: number;
  tileHeight: number;
  reasons: number;
  /** Larghezza fissa della lista (bordo compreso): il dettaglio prende il resto. */
  listWidth: number;
}

/** Spazio fra le carte e margine interno della griglia (CSS .suggestions.cards): lo spazio per la carta che si alza. */
const CARDS_GAP = 8;
const CARDS_PAD = 14;
/** Carta più alta: oltre, le carte non si allungano (la griglia parte dall'alto). */
const CARDS_MAX_TILE = 232;
const CARDS_MAX_ROWS = 4;
/** La quarta fila (schermi alti, team nascosto) solo se le carte restano almeno così alte: niente carte schiacciate. */
const CARDS_FOURTH_ROW_TILE = 196;
/** Larghezza della carta: 150 px sugli schermi normali, 140 su quelli compatti, 181 su quelli larghi. */
const CARDS_WIDE_W = 150;
const CARDS_NARROW_W = 140;
const CARDS_LARGE_W = 181;
/** Schermi larghi (1920 in su): 5 carte più larghe nello spazio di 6 (2026-12-27, utente: 6 per riga erano troppe). */
const LARGE_PICKER = 1600;

/** Spazio fra la lista e il dettaglio (CSS .picker.has-detail) e larghezza minima del dettaglio: sotto, Perché e Set
 *  non stanno più affiancati e il dettaglio finisce a linguette. Una colonna di carte in meno piuttosto che un dettaglio
 *  stretto (1280: 3 colonne anche col team nascosto). */
const DETAIL_GAP = 16;
const DETAIL_MIN_W = 500;

/** Carta bassa senza motivi (solo nome e sprite da 64 px): per avere 2 file dove ne entrerebbe una sola. */
const CARDS_SHORT_TILE = 120;

/** Motivi sotto il nome delle carte: 2 col team aperto, 3 col team nascosto (0 sulle carte basse, vedi cardsLayout). */
export const cardsReasons = (teamCollapsed: boolean): number => (teamCollapsed ? 3 : 2);

/** Altezza minima di una carta: 18 sopra + sprite 72 + pedana 16 + nome 20 + 8 sotto, più 16 per motivo. */
export const cardsMinTile = (reasons: number): number => 134 + 16 * reasons;

/** Colonne dalla larghezza della scheda (lista + dettaglio): 3 sotto 1000 px, 4 fino a 1500, poi 5
 *  (anche senza misura 4). Da 1600 sono le carte ad allargarsi: il dettaglio resta sui 650-800 px (come a 1440) invece di
 *  una scheda larga e vuota. */
export function cardsColumns(pickerWidth: number): number {
  const w = num(pickerWidth);
  if (!w) return 4;
  return w < 1000 ? 3 : w < 1500 ? 4 : 5;
}

/** Larghezza di una carta: 181 da 1600 px di scheda, 150 da 1150, sennò 140. */
export const cardsWidth = (pickerWidth: number): number => {
  const w = num(pickerWidth);
  return w >= LARGE_PICKER ? CARDS_LARGE_W : w >= 1150 ? CARDS_WIDE_W : CARDS_NARROW_W;
};

/** Larghezza della lista: le colonne, gli spazi, il margine interno e il bordo di 1 px per lato. */
export function cardsListWidth(pickerWidth: number, cols = cardsColumns(pickerWidth)): number {
  return cols * cardsWidth(pickerWidth) + (cols - 1) * CARDS_GAP + 2 * CARDS_PAD + 2;
}

/** Da 1 a 4 file che riempiono l'altezza della lista (la quarta solo con carte da 196 px in su); le carte fino a 232 px.
 *  Se entra una fila sola ma ne entrano 2 di carte basse (120 px), carte senza motivi su 2 file da 3.
 *  Senza misura 2 file e l'altezza al CSS. */
export function cardsLayout(height: number, teamCollapsed: boolean, pickerWidth = 0): CardsLayout {
  const h = num(height);
  let columns = cardsColumns(pickerWidth);
  const fit = (tile: number) => Math.floor((h - 2 * CARDS_PAD + CARDS_GAP) / (tile + CARDS_GAP));
  let reasons = cardsReasons(teamCollapsed);
  let rows = h ? (fit(CARDS_FOURTH_ROW_TILE) >= 4 ? CARDS_MAX_ROWS : clamp(fit(cardsMinTile(reasons)), 1, 3)) : 2;
  // Schermi bassi col team aperto: con i motivi entrerebbe una fila sola; senza, le carte si abbassano e le file sono 2,
  // da 3 carte al massimo: il dettaglio accanto (stretto su questi schermi) prende la larghezza della quarta colonna
  if (h && rows === 1 && fit(CARDS_SHORT_TILE) >= 2) { reasons = 0; rows = 2; columns = Math.min(columns, 3); }
  // Il dettaglio accanto almeno largo DETAIL_MIN_W, col team aperto o nascosto: mai meno spazio chiudendo il team
  const w = num(pickerWidth);
  while (w && columns > 3 && w - cardsListWidth(w, columns) - DETAIL_GAP < DETAIL_MIN_W) columns--;
  const tileHeight = h ? clamp(Math.floor((h - 2 * CARDS_PAD - (rows - 1) * CARDS_GAP) / rows), 0, CARDS_MAX_TILE) : 0;
  return { columns, rows, perPage: columns * rows, tileHeight, reasons, listWidth: cardsListWidth(pickerWidth, columns) };
}
