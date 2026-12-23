import type { EngineData } from './data';
import type { FormatId } from './format';

/** Regole del voto e del coach che cambiano col formato (National Dex OU, Ubers, UU e Gen 9; gli altri usano quelle di sempre). */
export interface FormatRules {
  /**
   * PS × difesa minimo perché un Pokémon con un set offensivo (3+ attacchi o un setup offensivo) sia un muro;
   * 0 = bastano le soglie normali. Un set difensivo usa sempre le soglie normali (Ferrothorn resta un muro).
   */
  offensiveWallBulk: number;
  /**
   * Formato con cui confrontare le statistiche dei membri (area Statistiche); null = tutti i Pokémon.
   * In UU i Pokémon sono più deboli di quelli di OU: confrontati con tutti, un ottimo team UU non arriverebbe mai ad S.
   */
  strengthPool: FormatId | null;
  /** Soglie dell'indice di muro (PS x Dif / PS x DifSp sulle statistiche reali): sotto non è un muro fisico/speciale. */
  wallIndex: { physical: number; special: number };
  /**
   * Come si riconosce il tipo di team e quali pesi delle aree usa (archetype.ts, rating.ts).
   * 'walls': la regola di sempre, dai muri passivi, dal recupero e dalla robustezza.
   * 'recoverySpeed': National Dex OU (2026-11-05), dai membri con una mossa di recupero e dalla velocità base media (la
   * Focus Sash tolta il 2026-11-09); tarata sui team del banco di cui l'autore ha scritto il tipo (dal 74% all'80% di giusti), coi suoi pesi.
   * 'oneType': il doppio (2026-11-21), un tipo solo ('doubles') per ogni team, anche incompleto, con un solo elenco di ruoli e
   * le tre aree alla pari; niente "vicino a". Sulle partite di doppio i cinque tipi del singolo erano solo fasce di velocità.
   */
  typeRule: 'walls' | 'recoverySpeed' | 'oneType';
}

export const DEFAULT_RULES: FormatRules = { offensiveWallBulk: 0, strengthPool: null, wallIndex: { physical: 100000, special: 95000 }, typeRule: 'walls' };

/** National Dex OU: il tipo di team dal recupero e dalla velocità, coi suoi pesi. Gli altri formati per ora no (in Ubers sono tutti molto robusti: serviranno soglie loro). */
export const NATDEX_OU_RULES: FormatRules = { ...DEFAULT_RULES, typeRule: 'recoverySpeed' };

/** Ubers: Zacian-Crowned con Swords Dance non è un muro, un HO resta HO (gli hazard li chiedono i Ruoli, come altrove). */
export const UBERS_RULES: FormatRules = { ...DEFAULT_RULES, offensiveWallBulk: 11000, wallIndex: { physical: 120000, special: 115000 } };

/** UU: statistiche confrontate coi Pokémon legali in UU. */
export const UU_RULES: FormatRules = { ...DEFAULT_RULES, strengthPool: 'uu' };

/** Gen 9: le regole di sempre (il bonus Tera è stato tolto il 2026-11-07). */
const GEN9_RULES: FormatRules = { ...DEFAULT_RULES };

/** Gen 9 Ubers e UU: le regole di National Dex Ubers e UU (UU confrontato coi Pokémon di Gen 9 UU). */
const GEN9_UBERS_RULES: FormatRules = { ...UBERS_RULES };
const GEN9_UU_RULES: FormatRules = { ...UU_RULES, strengthPool: 'gen9uu' };

/** Gen 9 AG: le soglie di muro di Ubers (Arceus e Kingambit hanno bulk naturale da muro senza esserlo); il resto come Gen 9. */
const GEN9_AG_RULES: FormatRules = { ...GEN9_RULES, wallIndex: UBERS_RULES.wallIndex };

/** Doppio: un tipo di team solo; il resto come le regole di sempre. */
export const DOUBLES_RULES: FormatRules = { ...DEFAULT_RULES, typeRule: 'oneType' };

/** Il formato ha un tipo di team solo (il doppio): niente riconoscimento dei tipi del singolo. */
export const isOneType = (rules: FormatRules): boolean => rules.typeRule === 'oneType';

/**
 * Il formato giudica i Ruoli (sezione Ruoli, riga nel voto, malus)? Solo il singolo, dove ogni tipo di team chiede i suoi.
 * In doppio no (utente, 2026-12-23): il tipo è uno solo e la lista era uguale per tutti; con due voci, che avevano il
 * 97–100% dei team veri e il 94–98% degli altri, il voto non distingueva di più. I ruoli restano per carte, filtri e Coaching.
 */
export const judgesRoles = (rules: FormatRules): boolean => !isOneType(rules);

const RULES: Partial<Record<FormatId, FormatRules>> = {
  ou: NATDEX_OU_RULES, ubers: UBERS_RULES, uu: UU_RULES,
  gen9ou: GEN9_RULES, gen9ubers: GEN9_UBERS_RULES, gen9uu: GEN9_UU_RULES, gen9ag: GEN9_AG_RULES,
  natdexdoubles: DOUBLES_RULES, gen9doublesou: DOUBLES_RULES,
};

export function formatRules(formatId: FormatId | undefined): FormatRules {
  return (formatId && RULES[formatId]) ?? DEFAULT_RULES;
}

/** Le regole del formato dei dati (impostato dall'app; senza, quelle di sempre). */
export const rulesOf = (data: EngineData): FormatRules => formatRules(data.formatId);

/**
 * Il Meta è un'area a sé (Meta unico, 2026-11-27): in ogni formato col meta. Allora Offesa e Difesa si giudicano solo sui
 * tipi e il confronto coi Pokémon del meta lo fa la prova di sfondamento (breakthrough.ts).
 * Dal 2026-12-05 (utente) anche in doppio, con la stessa prova del singolo (uno contro uno, le mosse a due bersagli al
 * 75%): la prova pensata per il due contro due è ancora da fare.
 */
export const metaIsSeparate = (data: EngineData): boolean => !!data.stats && !data.ignoreMeta;

/**
 * Le opzioni dei colpi che dipendono dal formato, da aggiungere a ogni `bestHit` del voto e del coach: in doppio le
 * mosse a più bersagli fanno meno danno (damage.ts SPREAD_SHARE). La Sfida non le usa.
 */
export const hitRules = (data: EngineData): { doubles?: boolean } => (isOneType(rulesOf(data)) ? { doubles: true } : {});
