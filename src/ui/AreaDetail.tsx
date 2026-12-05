import type { ReactElement, ReactNode } from 'react';
import type { HoldPiece } from './defense/HoldBars';
import type { TeamAnalysis } from '../engine/analysis';
import type { EngineData } from '../engine/data';
import type { FormatId } from '../engine/format';
import type { TeamSet } from '../engine/sets';
import type { TeamRating } from '../engine/rating';
import { rolesValue as rolesValueOf } from '../engine/rolesArea';
import { BonusMalusView, bonusMalusTotals, CatalogueList } from './BonusMalusView';
import type { EffSide } from './effTag';
import { useT } from '../i18n/react';
import { signed, type Lang } from '../i18n';
import { defenseTabs } from './defense/defenseTabs';
import { offenseTabs } from './offense/offenseTabs';
import { rolesTab } from './roles/rolesTabs';
import { speedTabs } from './speed/speedTabs';
import { metaTabs } from './meta/metaTabs';

/** Una scheda del dettaglio: etichetta, valore (per lo screen reader) e contenuto. */
export type T = ReturnType<typeof useT>;

export interface DetailTab { key: string; label: string; value: number | string | null; panel: ReactElement; help?: ReactNode;
  /** Le schede con l'etichetta di efficacia nelle caselle: nel pannello l'interruttore "Solo superefficaci" (Offesa e Difesa). */
  effSide?: EffSide;
  /** La Velocità con Trick Room nel team: chi lo porta. Nel pannello l'interruttore "Trick Room · chi" (le barre in Trick Room). */
  roomBy?: string[];
  /**
   * Il valore detto a parole per lo screen reader (i Ruoli: coperti, mancanti e punti). Il valore non si scrive sul
   * selettore delle sottoschede: senza `describe` lo screen reader legge `value` nella descrizione della scheda.
   */
  describe?: string;
  /** La sezione della guida che apre il "?" quando la scheda la condivide con un'altra (l'Offesa: una guida per le due Coverage). */
  guideKey?: string;
  /** Il nome della sezione nella guida, se non è quello della scheda. */
  guideLabel?: string;
  /** Pagine in più della guida dopo quella della scheda (i Ruoli: tipi di team, come si ottiene un ruolo). */
  guidePages?: { key: string; label: string; content: ReactNode }[] }

/** Il contesto dell'area oltre al voto: il team e la sua analisi (lo ricevono la Difesa e l'Offesa). */
export interface AreaContext { team: TeamSet[]; analysis: TeamAnalysis; open?: (key: string) => void;
  /** I dati del motore (la scheda Meta ci calcola i ruoli dei membri contro ogni minaccia). */
  data?: EngineData;
  /** Squadra chiusa: più spazio, la scheda Generale della Difesa mostra più colonne. */
  roomy?: boolean;
  /** Formato scelto (la guida dell'Offesa mostra i bersagli del suo Pokédex, e Tera / mosse Z solo dove ci sono). */
  formatId?: FormatId;
  /**
   * Interruttore dell'efficacia ("Solo superefficaci" (Offesa e Difesa), in alto nel pannello della sottoscheda)
   * acceso: le caselle senza etichetta si spengono (restano al loro posto). Uno per area.
   */
  effOnly?: boolean;
  /**
   * Interruttore Trick Room della Velocità acceso (in alto nel pannello, solo se un membro ha Trick Room): le barre dicono
   * prima di quanti del meta muove ogni membro in Trick Room. Acceso all'inizio, poi resta per la sessione come lo mette l'utente.
   */
  trickRoom?: boolean;
  /**
   * Apre la guida dell'area su una sua sezione (Bonus/Malus: "Tutte le voci possibili" apre il catalogo; Ruoli: "Tabella
   * dei ruoli" apre la pagina Ruoli per tipo di team).
   */
  guide?: (key: string) => void;
  /**
   * Il dettaglio aperto da una tessera della Generale dell'Offesa: nella sottoscheda (Coverage tipi o meta) la riga del
   * membro e i bersagli che manda KO in quella fascia restano accesi, il resto si spegne. Null: niente evidenziato.
   */
  focus?: KoFocus | null;
  /** Apre la sottoscheda `key` col dettaglio `focus` (le tessere della Generale). */
  openFocus?: (key: string, focus: KoFocus) => void;
  /** Spegne il dettaglio evidenziato. */
  clearFocus?: () => void;
  /**
   * Il Coaching dei problemi dell'area: `keyOf` dice se un soggetto (una minaccia, un tipo) è un problema dell'area (la
   * sua chiave), `go` apre il Coaching su quel problema. Nei fogli dal basso il link "Sistemalo nel Coaching".
   */
  coach?: { keyOf: (subject: string) => string | undefined; go: (key?: string) => void };
  /** "Chi la ferma?" del Matchup (2026-12-04): apre il Coaching sui cambi che sistemano questa minaccia; senza, niente pulsante. */
  stopThreat?: (species: string) => void;
  /** Riduce il team (le strade della Meta che non ci stanno: "+N strade"). */
  collapseTeam?: () => void;
  /** Tornati dal Coaching dopo Applica su una minaccia: la riga verde sopra il suo verdetto. */
  returned?: ThreatReturn | null }

/** Il ritorno al Matchup dopo Applica: la minaccia, il suo punteggio e il voto di prima, il cambio fatto ("Garchomp al posto di Gholdengo"). */
export interface ThreatReturn { species: string; from: number; vote: number; change: string }

/**
 * La famiglia principale del membro al posto `slot` ('attack', 'wall' o null), la stessa regola dei Ruoli. La usano le
 * Generali: nella Velocità i muri restano grigi, nell'Offesa il conto dei muri è neutro, nella Difesa quello degli attaccanti.
 */
export const familyAt = (ctx: AreaContext, slot: number) => ctx.analysis.needs.primary[slot] ?? null;

/** Il dettaglio di una tessera: che tabella, quale membro (posto nel team) e quale fascia (KO in un colpo o in due). */
/** `band`: OHKO, 2HKO o 'rest' (quelli che il membro non manda KO in due colpi). */
/** Nella Difesa (kind 'dtypes' / 'dmeta') `band` è il pezzo della barra: la fascia (4HKO+, 3HKO, 2HKO o OHKO). */
/** `threat` (dalla carta Minacce del meta della Panoramica): in Coverage meta della Difesa o dell'Offesa la colonna di quella minaccia, prima nell'ordine e accesa. */
/** `type` (da una pillola di problema della testata): in Coverage tipi la colonna di quel tipo accesa. */
/** `open` (pillola della testata): sulle carte (sotto i 1100 px) si apre anche il foglio dal basso della minaccia o del tipo. */
export type KoFocus = { kind: 'types' | 'meta'; slot: number; band: 'ohko' | 'two' | 'rest' }
  | { kind: 'dtypes' | 'dmeta'; slot: number; band: HoldPiece }
  | { kind: 'threat'; side: 'defense' | 'offense'; species: string; open?: boolean }
  | { kind: 'type'; side: 'defense' | 'offense'; type: string; open?: boolean }
  /** Scheda Meta: la minaccia della prova di sfondamento da accendere (`open`: anche il suo dettaglio). */
  | { kind: 'metaThreat'; species: string; open?: boolean };

/**
 * Dettaglio di un'area (Offesa o Difesa): una scheda generale e una per sottostatistica, ognuna con come si calcola
 * e il valore di ogni membro. Stesso guscio del modale "Come funziona il voto", con le schede a sinistra.
 */
export type AreaKey = 'strength' | 'defense' | 'speed' | 'meta' | 'bonusMalus';
/**
 * Le aree che si possono aprire da un link (voto accanto al team, Panoramica, Coaching): quelle con una scheda in Analisi
 * e i Ruoli, che non hanno più una scheda loro ma stanno in Bonus/Malus, nella sottoscheda Ruoli.
 */
export type DetailArea = AreaKey | 'roles';
/** La sottoscheda di Bonus/Malus coi Ruoli. */
export const ROLES_SUB = 'roles';


/** Le schede di un'area (sottostatistiche col loro valore e contenuto): le usano la finestra e la vista in Analisi. */
export function areaTabs(rating: TeamRating, area: AreaKey, t: T, lang: Lang, ctx: AreaContext): DetailTab[] {
  if (area === 'bonusMalus') return catalogueTabs(rating, t, lang, ctx);
  if (area === 'meta') return metaTabs(rating, t, ctx);
  return area === 'strength' ? offenseTabs(rating, t, ctx)
    // Col Meta a sé (la scheda Meta) la Difesa non ha più le parti contro il meta
    : area === 'defense' ? defenseTabs(rating.defense, !!rating.meta && !rating.breakthrough, t, ctx)
    : speedTabs(rating.speed, !!rating.meta, t, ctx);
}

/** I Ruoli non hanno un valore 0–100: essenziali e importanti coperte sul totale e i punti ("8/8 +2"), come ovunque. */
export const rolesValue = (rating: TeamRating): string => rolesValueOf(rating.roles);

/**
 * Bonus e malus: la sottoscheda Generale col netto sul voto, le voci che valgono adesso e i core a tre (BonusMalusView). Il
 * catalogo con tutte le voci possibili sta nella guida della scheda (il "?" e il link "Tutte le voci possibili"): due
 * pagine, i bonus e i malus, con quando scattano e quanto valgono. Le voci dei ruoli non ci sono (né voci né totali): il
 * catalogo le elenca, ma i loro punti stanno nella sottoscheda Ruoli.
 * Poi la sottoscheda Ruoli (coperti/totale): i Ruoli non hanno un peso nel voto, contano solo coi loro bonus e malus.
 */
function catalogueTabs(rating: TeamRating, t: T, lang: Lang, ctx: AreaContext): DetailTab[] {
  return [{
    // La scheda si chiama "Ruoli e Bonus": la sottoscheda dei bonus e malus porta il loro nome, Bonus/Malus
    // Senza i punti dei ruoli, come la scheda: quelli stanno nella sottoscheda Ruoli
    key: 'all', label: t('area.bonusMalus'), value: signed(bonusMalusTotals(rating).net),
    panel: <BonusMalusView rating={rating} lang={lang} t={t} onCatalogue={ctx.guide && (() => ctx.guide!('bonus'))} />,
    // Il "?" della scheda sta qui, nella testata dell'area, come nelle altre aree (non più sulla scheda di Analisi, dove copriva "Malus")
    // Niente pagina di spiegazione (2026-12-03, utente: "non serve"): il "?" apre subito tutti i bonus
    help: true, guideKey: 'bonus',
    guidePages: [
      { key: 'bonus', label: t('catalogue.allBonus'), content: <CatalogueList lang={lang} kind="bonus" rules={rating.needs.rules} /> },
      { key: 'malus', label: t('catalogue.allMalus'), content: <CatalogueList lang={lang} kind="malus" rules={rating.needs.rules} /> },
    ],
  }, rolesTab(rating, t, ctx)];
}
