import { doublesStyles, fitsArchetype, teamArchetype, type Archetype, type FitArchetype, type TeamStyle } from './archetype';
import { alignMoves, coherentSteps, type Choosing } from './bestPreset';
import { coherenceGaps, contradictorySet, screensFit, type Gap } from './coherence';
import type { EngineData } from './data';
import { applyFavorites, isUserFavorite } from './lists';
import { battleAbility, battleName, battleSpecies, isMega, toID } from './dex';
import type { Format } from './format';
import { formatRules, isOneType, type FormatRules } from './formatRules';
import { pokedexOf } from './formats';
import { rateTeam, type RatingArea } from './rating';
import { detectRoles, isPassive } from './roles';
import { defensiveMultiplier, type TypeName } from './types';
import { scoreSets, suggest, type Suggestion } from './scoring';
import { slowIn } from './trickRoom';
import { asSetter, asUser, setsUp, setterOnly, stylePool, uses } from './styleSets';
import { presetsForSet, type TeamSet } from './sets';
import { benefits, enables, opposesWeather } from './synergy';

/**
 * Stili che si possono chiedere a Completa team (il "motore" del team): nel singolo meteo e Trick Room; in doppio anche
 * i quattro campi e Tailwind, gli stessi che l'etichetta di stile del doppio riconosce.
 */
export type FillStyle = TeamStyle;
export const FILL_STYLES: FillStyle[] = ['rain', 'sun', 'sand', 'snow', 'trickroom'];
/** In doppio: meteo, campi, Trick Room, Tailwind. */
export const DOUBLES_FILL_STYLES: FillStyle[] = ['rain', 'sun', 'sand', 'snow', 'grassyterrain', 'psychicterrain', 'electricterrain', 'mistyterrain', 'trickroom', 'tailwind'];
/** Gli stili che Completa team offre nel formato. */
export const fillStylesFor = (rules: FormatRules): FillStyle[] => (isOneType(rules) ? DOUBLES_FILL_STYLES : FILL_STYLES);

/**
 * Preferiti dell'utente tra i Pokémon nuovi: 'off' nessuna precedenza, 'priority' passano davanti a voto quasi pari,
 * 'only' i nuovi arrivano solo dai preferiti.
 */
export type FavoriteMode = 'off' | 'priority' | 'only';

/** Tipo e stile chiesti (null = qualsiasi), i preferiti e quali set dei membri attuali tenere. */
export interface FillChoice {
  archetype: Archetype | null;
  style: FillStyle | null;
  /** Senza, 'priority'. */
  favorites?: FavoriteMode;
  /** Uno per membro attuale, true = il set resta com'è; senza, si tengono tutti. */
  keepSets?: boolean[];
}

/** La scelta di partenza: il migliore, nessuna condizione, priorità ai preferiti, tutti i set tenuti. */
export const defaultChoice = (team: TeamSet[]): FillChoice =>
  ({ archetype: null, style: null, favorites: 'priority', keepSets: team.map(() => true) });

export interface Proposal {
  /** I Pokémon nuovi, nell'ordine in cui entrano. */
  added: TeamSet[];
  /** Il team attuale più i nuovi. */
  team: TeamSet[];
  overall: number;
  grade: string;
  archetype: Archetype;
  styles: TeamStyle[];
  /**
   * Cosa manca al team proposto (trappole, chi le toglie, tre deboli allo stesso tipo): [] se niente. Non vuoto solo
   * quando nessun completamento del giro ci riesce (di solito per colpa dei membri attuali).
   */
  gaps: Gap[];
  /** Posizioni dei membri attuali il cui set è cambiato (solo quelli senza "Tieni il set"). */
  changed: number[];
  /** Quanti dei nuovi sono preferiti dell'utente. */
  favorites: number;
  /** Le aree del voto del team proposto (per il "perché" della riga: cosa guadagna rispetto al team attuale). */
  areas: RatingArea[];
  /** Ruoli coperti sul totale nel team proposto. */
  roles: { covered: number; total: number };
}

export const PROPOSALS_PER_ROUND = 6;

/**
 * Come finisce un giro: 'complete' con PROPOSALS_PER_ROUND proposte; 'stopped' con meno, fermato dai tentativi a vuoto
 * (MAX_ATTEMPTS, o MAX_MISSES di fila) o da un buco che i candidati rimasti non chiudono: un altro giro, con più
 * esclusi e tentativi nuovi, può trovarne altre; 'exhausted' quando non c'è altro (nessun candidato per il primo posto, oppure nessuna proposta:
 * con gli stessi esclusi il giro dopo sarebbe identico).
 */
export type FillEnd = 'complete' | 'stopped' | 'exhausted';
/**
 * Voto minimo di una proposta: sotto non si mostra, e il motore cerca un'altra strada. 2026-11-21: da 70 a 68, quanto è
 * sceso in media il voto togliendo i punti dei ruoli minori (le stesse proposte di prima restano sopra la soglia).
 * 2026-11-29: 70 in National Dex OU finché il voto aveva tre punti fissi nella base; tolti il 2026-11-30, torna 68 per tutti.
 */
export const MIN_OVERALL = 68;
/** Candidati per slot, dopo le restrizioni di tipo, stile e Mega. */
const CANDIDATES = 25;
/** Candidati per slot fra cui si sceglie (in ordine di punteggio veloce); all'ultimo, quanti se ne votano al massimo. */
const RATE_TOP = 10;
/**
 * Le fasce del voto (2026-12-15, utente: "prima tutti gli S, poi gli A, poi i B"): si cerca il primo team che arriva alla
 * fascia, non il migliore. Dentro una fascia l'ordine non conta: il voto si calcola solo all'ultimo posto, un candidato
 * alla volta, e ci si ferma al primo che ci arriva. L'ultima fascia è il voto minimo (MIN_OVERALL o quello dato).
 */
const BANDS = [90, 80, 70];
/** Tentativi a vuoto in una fascia prima di scendere alla successiva. */
const BAND_MISSES = 2;
/** Le pause in più di un giro per la ricerca delle fasce (un passo a vuoto per ogni fascia mancata), oltre ai tentativi. */
export const MAX_BAND_MISSES = BANDS.length * BAND_MISSES;
/**
 * I candidati si ordinano col punteggio veloce, non col voto: fra i primi i suoi scarti sono circa il doppio di quelli
 * del voto. Diviso per QUICK_SCALE torna in punti di voto, così precedenze e penalità (WEATHER_BONUS, COHERENCE_BONUS,
 * REPEAT_PENALTY, i preferiti) pesano come prima (2026-12-15: senza, le "Altre proposte" ripetevano 5 Pokémon su 6).
 */
const QUICK_SCALE = 2;
/**
 * Quanti candidati si votano al massimo all'ultimo posto per tentativo, per fascia (2026-12-15, utente): 5 per la S (rara,
 * non vale tanta attesa), 10 per la A, 20 per la B; nell'ultima (sotto i 70) RATE_TOP.
 */
const BAND_TRIES: Record<number, number> = { 90: 5, 80: 10, 70: 20 };
/** I candidati dell'ultimo posto fra cui si sceglie: tanti quanti la fascia che ne vota di più. */
const LAST_TOP = Math.max(RATE_TOP, ...Object.values(BAND_TRIES));
/** Si scende subito se il team migliore trovato nella fascia ne resta sotto di più. */
const BAND_FAR = 5;
/** Alternative provate al penultimo slot quando l'ultimo non trova un team del tipo chiesto. */
const BACKTRACK_ALTERNATIVES = 3;
/**
 * Tentativi a vuoto, in tutto il giro, prima di arrendersi: ogni tentativo scarta una strada e ne prova un'altra, così
 * un giro difficile (es. Hyper Offense da zero) arriva più spesso a PROPOSALS_PER_ROUND.
 */
export const MAX_ATTEMPTS = 32;
/** Tentativi a vuoto di fila, dall'ultima proposta: un giro che non trova più strade si ferma prima di MAX_ATTEMPTS. */
export const MAX_MISSES = 16;
/** Pokémon fuori dal meta valutati per slot quando serve chi porta o sfrutta lo stile. */
const STYLE_POOL = 20;
/** Membri che sfruttano il meteo, oltre a chi lo porta (se ce ne sono abbastanza). */
const WEATHER_USERS = 2;
/** Precedenza, in punti di voto, per chi sfrutta il meteo negli altri slot: vince con fino a 3 punti in meno, non oltre. */
const WEATHER_BONUS = 3;
/** Quanti tra chi sfrutta il meteo si aggiungono ai candidati valutati in uno slot libero. */
const WEATHER_EXTRA = 3;
/** Negli slot prima dell'ultimo, precedenza in punti di voto per chi porta un ruolo che manca (trappole, chi le toglie). */
const COHERENCE_BONUS = 3;
/** All'ultimo slot, quanti candidati senza buchi si controllano al massimo per tipo e stile prima di accettarne con buchi. */
const COHERENT_CHECKS = 50;
/** Con 'priority', una proposta con preferiti passa davanti a una senza che ha fino a 5 punti di voto in più. */
export const FILL_FAVORITE_MARGIN = 5;
/**
 * Dalla pagina 2, in ogni slot, chi è già comparso in una proposta mostrata parte con REPEAT_PENALTY punti di voto in
 * meno: chi non è ancora comparso vince a voto quasi pari, un già mostrato torna solo se fa un team chiaramente migliore.
 */
export const REPEAT_PENALTY = 3;
/** Dalla pagina 2, quanti già mostrati si valutano per slot oltre ai nuovi (i migliori per punteggio). */
const REPEAT_EXTRA = 4;
/**
 * Dalla pagina 2, quanti dei nuovi di una proposta possono essere gli stessi di una proposta già mostrata: al massimo
 * metà, per difetto (4 nuovi: 2; 5: 2; 1: nessuno). Chi porta lo stile non conta (può tornare).
 */
export const maxShared = (added: number) => Math.floor(added / 2);

/**
 * Ordine delle proposte: con 'priority' conta il voto più FILL_FAVORITE_MARGIN se c'è almeno un preferito (a pari
 * valore, più preferiti, poi il voto); negli altri modi solo il voto.
 */
export function proposalOrder(a: Proposal, b: Proposal, mode: FavoriteMode): number {
  if (mode !== 'priority') return b.overall - a.overall;
  const key = (p: Proposal) => p.overall + (p.favorites > 0 ? FILL_FAVORITE_MARGIN : 0);
  return key(b) - key(a) || b.favorites - a.favorites || b.overall - a.overall;
}

/**
 * Il team completo ha il tipo e lo stile chiesti (secondo teamArchetype). In doppio lo stile chiesto basta che sia fra
 * TUTTI gli stili del team (doublesStyles), non solo quello dell'etichetta, che ne mostra uno: un team di pioggia a
 * cui si chiede il Campo Erboso lo ha anche se l'etichetta resta "Pioggia". Per Tailwind e il Campo Nebbioso basta
 * chi lo porta (setterOnly).
 */
export function matchesChoice(team: TeamSet[], choice: FillChoice, format: Format, data: EngineData): boolean {
  const rules = formatRules(format.formatId);
  const slow = slowIn(team, data);
  const found = teamArchetype(team, rules, slow);
  if (!found) return false;
  // Col tipo unico (doppio) un tipo scelto, anche rimasto da prima, non conta
  if (isOneType(rules)) {
    const style = choice.style;
    return !style || (setterOnly(style) ? team.some(set => setsUp(set, style)) : doublesStyles(team, slow).includes(style));
  }
  if (choice.archetype && found.archetype !== choice.archetype) return false;
  return !choice.style || found.styles.includes(choice.style);
}

/** Il set porta o sfrutta un meteo diverso da quello chiesto (campi, Trick Room e Tailwind non si escludono con niente). */
const opposes = (set: TeamSet, style: FillStyle) => style !== 'tailwind' && opposesWeather(set, style);
const FIT: Partial<Record<Archetype, FitArchetype>> = { stall: 'stall', semiStall: 'stall', hyperOffense: 'hyperOffense', bulkyOffense: 'bulkyOffense' };

/**
 * Muri passivi da raggiungere per tipo (come li conta la regola dei muri di teamArchetype): Stall 6, Semi-Stall 4–5,
 * Balance 3, Offense nessuno. In National Dex OU il tipo si riconosce dal recupero e dalla velocità: la quota resta la
 * strada per costruire, e matchesChoice controlla il tipo con la regola del formato.
 */
const PASSIVE_QUOTA: Record<Archetype, number> = { stall: 6, semiStall: 4, balance: 3, hyperOffense: 0, bulkyOffense: 0, doubles: 0 };
/** Un Pokémon si distingue per forma in battaglia: Charizard, Charizard-Mega-X e Charizard-Mega-Y sono tre Pokémon. */
export const formeId = (set: TeamSet) => toID(battleName(set));
const sameGap = (a: Gap, b: Gap) => a.kind === b.kind && (a.kind !== 'weakness' || (b.kind === 'weakness' && a.type === b.type));
const ROLE_GAPS = ['hazards', 'removal'] as const;
const sameSet = (a: TeamSet, b: TeamSet) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Completamenti del team del tipo (e dello stile) chiesti, uno alla volta, al massimo PROPOSALS_PER_ROUND.
 * `shown` è la storia delle proposte già mostrate (per ognuna, le forme dei nuovi) e cresce con ogni proposta. Al primo
 * giro (`shown` vuoto) nessun Pokémon nuovo si ripete. Dalla pagina 2 i già mostrati possono tornare, ma ogni proposta
 * ha in comune con ognuna delle precedenti al massimo `maxShared` dei nuovi, e chi non è ancora comparso ha la
 * precedenza (REPEAT_PENALTY). Chi porta lo stile fa eccezione: torna solo quando non ce n'è uno nuovo, e non conta
 * fra quelli in comune. Se il formato ammette le Mega, ogni proposta ne ha
 * una (mai una seconda). I nuovi non hanno mai set contraddittori. Trappole, chi le toglie e debolezze in comune
 * (`coherenceGaps`) sono rigide: una proposta con un buco esce solo se nessun candidato del giro lo può chiudere (es.
 * cinque membri e nessuno che toglie le trappole), oppure, se nessuna proposta del giro ci riesce, le migliori con la
 * nota (`gaps`). I preferiti seguono `choice.favorites`; i membri con `keepSets[i] === false` prendono il preset
 * migliore e sensato (`changed`).
 * Dopo ogni tentativo a vuoto produce `null`: chi consuma il generatore può rendere il controllo. Alla fine restituisce
 * come è finito il giro (`FillEnd`).
 */
export function* fillProposals(
  team: TeamSet[], choice: FillChoice, shown: string[][], format: Format, data: EngineData, minOverall?: number,
): Generator<Proposal | null, FillEnd, undefined> {
  const steps = fillSteps(team, choice, shown, format, data, minOverall);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    if (!next.value || !('soon' in next.value)) yield next.value;
  }
}

/** I team che si stanno per votare: chi ha altri calcoli liberi può preparare intanto il loro Meta (ranking.worker.ts). */
interface FillSoon {
  soon: TeamSet[][];
  /** Di questi serve solo il voto: chi li calcola altrove può rendere i voti a `next`, nello stesso ordine. */
  vote?: true;
}
/** I voti di un annuncio con `vote`; senza, li fa chi li ha chiesti. */
export type SoonVotes = (number | null)[] | undefined;
/** All'ultimo posto: quanti team si annunciano insieme, il primo giro e i dopo. Spesso basta il primo; oltre, di solito ne servono tanti. */
const SOON_FIRST = 1, SOON_NEXT = 3;

/** Come fillProposals, che è questa senza gli annunci (`FillSoon`). Chi la consuma può ignorarli: le proposte sono le stesse. */
export function* fillSteps(
  team: TeamSet[], choice: FillChoice, shown: string[][], format: Format, data: EngineData, minOverall?: number,
): Generator<Proposal | FillSoon | null, FillEnd, SoonVotes> {
  if (!data.stats || team.length >= 6) return 'exhausted';
  const rules = formatRules(format.formatId);
  // Col tipo unico (doppio) non c'è un tipo da scegliere: una scelta rimasta da prima si ignora
  if (isOneType(rules) && choice.archetype) choice = { ...choice, archetype: null };
  // I ruoli di coerenza da garantire: in doppio nessuno (le trappole lì non sono un bisogno del team)
  const roleGaps: readonly (typeof ROLE_GAPS)[number][] = isOneType(rules) ? [] : ROLE_GAPS;
  // Primo giro: nessuna proposta mostrata, nessun Pokémon nuovo si ripete
  const strict = shown.length === 0;
  const minimum = minOverall ?? MIN_OVERALL;
  // Tutti i Pokémon nuovi già mostrati (anche in questo giro)
  const exclude = new Set(shown.flat());
  // Chi non può proprio entrare: al primo giro i già mostrati, dopo nessuno (decide la regola della metà)
  const hard = strict ? exclude : new Set<string>();
  const history = shown.map(ids => new Set(ids));
  const limit = maxShared(6 - team.length);
  const megasAllowed = pokedexOf(format) === 'natdex';
  const passive = (set: TeamSet) => isPassive(set, rules);
  const favoriteMode = choice.favorites ?? 'priority';
  const favorite = (set: TeamSet) => isUserFavorite(set, data.userLists);
  // Con 'only' i nuovi arrivano solo dai preferiti
  const allowed = (set: TeamSet) => favoriteMode !== 'only' || favorite(set);
  // Chi porta lo stile non conta fra i già mostrati: ha la sua eccezione
  const counts = (set: TeamSet) => !(choice.style && setsUp(set, choice.style));
  const repeated = (set: TeamSet) => counts(set) && exclude.has(formeId(set));
  const before = history.length;
  /**
   * Gli stessi Pokémon nuovi di una proposta già fatta, cioè lo stesso team: mai (2026-12-15). Senza, con un meteo e due
   * posti liberi (chi lo porta non conta per la metà) tornava identico a ogni giro.
   */
  const same = (added: TeamSet[], ids: Set<string>) => added.length === ids.size && added.every(s => ids.has(formeId(s)));
  /**
   * I nuovi `added` hanno in comune con ognuna delle proposte già mostrate al massimo `limit` Pokémon; con quelle di
   * questo giro anche chi porta lo stile conta (con le fasce si prende il primo team che ci arriva: senza, il tentativo
   * dopo rifaceva la stessa strada e cambiava solo l'ultimo posto).
   */
  const differs = (added: TeamSet[]) => history.every((ids, k) => !same(added, ids) && ((strict && k < before)
    || added.filter(s => (k >= before || counts(s)) && ids.has(formeId(s))).length <= limit));
  /** Dalla pagina 2: i primi `size` mai mostrati, più i migliori già mostrati (almeno REPEAT_EXTRA, o fino a `size`). */
  const preferFresh = (sets: TeamSet[], size: number) => {
    if (strict) return sets.slice(0, size);
    const fresh = sets.filter(s => !repeated(s)).slice(0, size);
    return [...fresh, ...sets.filter(repeated).slice(0, Math.max(REPEAT_EXTRA, size - fresh.length))];
  };
  /** Una proposta mostrata entra nella storia. */
  const record = (added: TeamSet[]) => {
    const ids = added.map(formeId);
    for (const id of ids) exclude.add(id);
    shown.push(ids);
    history.push(new Set(ids));
  };
  /**
   * Il set (dopo `adapt`, se c'è) se non è contraddittorio e i suoi schermi servono ai compagni `mates`; se lo è, il primo preset dello stesso Pokémon (stessa
   * forma) che non lo è; se nessuno va, null e il Pokémon si scarta.
   */
  const sensible = (set: TeamSet, mates: TeamSet[], adapt: (set: TeamSet) => TeamSet | null = s => s): TeamSet | null => {
    const fine = (s: TeamSet) => !contradictorySet(s) && screensFit(s, mates, rules);
    const first = adapt(set);
    if (first && fine(first)) return first;
    for (const preset of presetsForSet(data, set, format.genLimit)) {
      if (formeId(preset.set) !== formeId(set)) continue;
      const next = adapt(preset.set);
      if (next && fine(next)) return next;
    }
    return null;
  };
  const sensibleAll = (source: Suggestion[], mates: TeamSet[], adapt?: (set: TeamSet) => TeamSet | null) =>
    source.map(s => { const set = sensible(s.set, mates, adapt); return set ? (set === s.set ? s : { ...s, set }) : null; })
      .filter((s): s is Suggestion => !!s);
  // Ruoli per set (gli stessi set tornano a ogni slot)
  const roleSets = new Map<TeamSet, string[]>();
  const rolesOf = (set: TeamSet) => {
    let roles = roleSets.get(set);
    if (!roles) roleSets.set(set, (roles = detectRoles(set, rules) as string[]));
    return roles;
  };
  // Strade che non hanno portato a nulla: si saltano nei tentativi successivi del giro (non diventano esclusioni mostrate)
  const deadEnds = new Set<string>();
  // Primi Pokémon già provati nella fascia di adesso senza arrivarci: si salta solo finché si cerca lei
  const bandSkip = new Set<string>();
  // Portatori dello stile già usati in questo giro: tornando, si alternano invece di ripetere sempre il primo
  const setterUses = new Map<string, number>();
  const byRotation = (source: Suggestion[]) => {
    const uses = (s: Suggestion) => setterUses.get(formeId(s.set)) ?? 0;
    const least = Math.min(...source.map(uses));
    return source.filter(s => uses(s) === least);
  };
  // Voto del team per forma e strumento (le Mega dello stesso Pokémon hanno voti diversi)
  const memo = new Map<string, number>();
  // Lo stesso Pokémon può arrivare con set diversi (del meta o adattati allo stile)
  const teamId = (sets: TeamSet[]) => sets.map(s => `${formeId(s)}@${toID(s.item)}@${toID(s.ability)}@${s.moves.map(toID).join('.')}`).join('|');
  const overallOf = (sets: TeamSet[]) => {
    const key = teamId(sets);
    let value = memo.get(key);
    if (value === undefined) {
      value = rateTeam(sets, data, 'en')?.overall ?? -Infinity;
      memo.set(key, value);
    }
    return value;
  };

  /** Una scelta coi voti (bestPreset.ts): li chiede con un annuncio, e fa qui quelli che non arrivano. */
  function* votedElsewhere<T>(steps: Choosing<T>): Generator<FillSoon, T, SoonVotes> {
    let next = steps.next();
    while (!next.done) {
      const asked = next.value;
      const given = yield { soon: asked, vote: true };
      next = steps.next(asked.map((t, i) => (given && given[i] !== undefined ? given[i] : rateTeam(t, data, 'en')?.overall ?? null)));
    }
    return next.value;
  }

  /** I candidati per il prossimo slot, già ristretti e ordinati per voto del team (a pari voto, per punteggio). */
  const candidates = (current: TeamSet[], taken: Set<string>, last: boolean): TeamSet[] => {
    // Con un meteo, fuori chi ne porta un altro o ne dipende (Swampert-Mega con Swift Swim in un team neve)
    const style = choice.style;
    // Mai un set contraddittorio: si passa al preset successivo del Pokémon, o lo si scarta
    // Dalla pagina 2, solo chi lascia la proposta abbastanza diversa da ognuna delle già mostrate
    const added = current.slice(team.length);
    const all: Suggestion[] = sensibleAll(suggest(current, { ...format, allowMultipleMegas: true }, data, Infinity, 'en')
      .filter(s => !taken.has(formeId(s.set)) && !deadEnds.has(formeId(s.set)) && !bandSkip.has(formeId(s.set)) && !(style && opposes(s.set, style)) && allowed(s.set)
        && differs([...added, s.set])), current);
    const pool = all.filter(s => !hard.has(formeId(s.set)));
    const narrow = (list: Suggestion[], keep: (set: TeamSet) => boolean) => {
      const kept = list.filter(s => keep(s.set));
      return kept.length ? kept : list;
    };
    /** Muri fino alla quota del tipo, poi solo non-muri (e per gli Offense chi è adatto); con `fallback`, se nessuno va, la lista com'è. */
    const byType = (source: Suggestion[], fallback: boolean): Suggestion[] => {
      if (!choice.archetype) return source;
      const quota = PASSIVE_QUOTA[choice.archetype];
      const walls = current.filter(passive).length;
      const kept = source.filter(s => (walls < quota ? passive(s.set) : !passive(s.set)));
      let result = kept.length || !fallback ? kept : source;
      const fit = FIT[choice.archetype];
      // Chi porta un ruolo di coerenza che manca (trappole, chi le toglie) resta anche se da solo non "sembra" del tipo:
      // il tipo lo decide il team intero (matchesChoice all'ultimo posto). Senza, finiti Great Tusk e Iron Treads un
      // Bulky Offense non trovava più chi toglie le trappole e il giro si fermava a 2 proposte
      const lacking = roleGaps.filter(role => !current.some(member => rolesOf(member).includes(role)));
      if (fit && quota === 0 && result.length) result = narrow(result, set => fitsArchetype(set, fit, rules) || lacking.some(role => rolesOf(set).includes(role)));
      return result;
    };
    // Mai una seconda Mega; all'ultimo slot, una Mega se non c'è ancora
    const hasMega = current.some(isMega);
    const noSecondMega = (list: Suggestion[]) => (hasMega ? list.filter(s => !isMega(s.set)) : list);
    let list = noSecondMega(pool);
    if (choice.style) {
      const style = choice.style;
      const needSetter = !current.some(s => setsUp(s, style));
      // Trick Room: dopo chi la porta, tutti lenti; meteo: almeno WEATHER_USERS che lo sfruttino
      // Tailwind e Campo Nebbioso: basta chi lo porta
      const needUsers = !needSetter && !setterOnly(style) && (style === 'trickroom' || current.filter(s => !setsUp(s, style) && uses(s, style, data)).length < WEATHER_USERS);
      // Slot libero di un team meteo: chi lo sfrutta (anche fuori dal meta) entra tra i candidati, senza restringere la lista
      const freeWeatherSlot = !needSetter && !needUsers && style !== 'trickroom' && !setterOnly(style);
      if (needSetter || needUsers || freeWeatherSlot) {
        // Oltre al meta, tutto il Pokédex: chi può portare o sfruttare lo stile, col set adattato
        const adapt = needSetter ? asSetter : asUser;
        // Prima di valutarli: solo chi serve a questo slot, non è nel meta e non è già preso, al massimo STYLE_POOL
        // (per chi lo porta, a parte, anche quelli già mostrati, che possono tornare)
        const inMeta = new Set(all.map(s => formeId(s.set)));
        const usable = stylePool(current, style, format, data)
          .filter(set => !inMeta.has(formeId(set)) && !taken.has(formeId(set)) && !deadEnds.has(formeId(set)) && !bandSkip.has(formeId(set))
            && !opposes(set, style) && allowed(set) && differs([...added, set]) && adapt(set, style, format.genLimit, data) !== null);
        const seen = (set: TeamSet) => exclude.has(formeId(set));
        // Per sfruttarlo, dalla pagina 2 anche i già mostrati, dopo i mai mostrati
        const wanted = [
          ...[...usable.filter(set => !seen(set)), ...(needSetter || strict ? [] : usable.filter(seen))].slice(0, freeWeatherSlot ? 2 * WEATHER_EXTRA : STYLE_POOL),
          ...(needSetter ? usable.filter(seen).slice(0, STYLE_POOL) : []),
        ];
        const extras = scoreSets(current, { ...format, allowMultipleMegas: true }, data, wanted, 'en');
        const adapted = (source: Suggestion[]) => {
          const seen = new Set<string>();
          return sensibleAll(source, current, set => adapt(set, style, format.genLimit, data))
            .filter(s => !seen.has(formeId(s.set)) && !!seen.add(formeId(s.set)))
            .sort((a, b) => b.score - a.score);
        };
        // Chi porta lo stile: solo i mai mostrati (gli altri tornano dopo, a rotazione); chi lo sfrutta: come negli altri slot
        const unseen = (s: Suggestion) => !(needSetter ? exclude : hard).has(formeId(s.set));
        const fresh = noSecondMega(adapted([...pool.filter(unseen), ...extras.filter(unseen)]));
        // Chi porta lo stile può tornare (con meno priorità) quando non ce n'è uno nuovo; gli altri no
        const again = needSetter ? noSecondMega(adapted([...all, ...extras])) : [];
        // Per portarlo: prima per abilità (Snow Warning, Drizzle…), nuovo o già mostrato, poi con una mossa
        // (e così per sfruttarlo: prima Slush Rush, Swift Swim…, poi una mossa; per Trick Room conta la lentezza)
        const links = needSetter ? enables : benefits;
        const byAbility = (source: Suggestion[]) => source.filter(s => links(s.set).some(e => e.condition === style && toID(e.via) === toID(battleAbility(s.set))));
        // Trick Room: chi la porta è lento anche lui, se si può
        const slow = (source: Suggestion[]) => source.filter(s => uses(s.set, 'trickroom', data));
        // I già mostrati si alternano dentro il loro gruppo (per abilità, lenti, con la mossa)
        const order = needSetter && style === 'trickroom' ? [slow(fresh), byRotation(slow(again)), fresh, byRotation(again)]
          : needSetter ? [byAbility(fresh), byRotation(byAbility(again)), fresh, byRotation(again)]
          : style === 'trickroom' ? [fresh] : [byAbility(fresh), fresh];
        // La prima opzione che ha anche qualcuno adatto al tipo chiesto (es. un muro lento per Stall + Trick Room)
        if (freeWeatherSlot) {
          const known = new Set(list.map(s => formeId(s.set)));
          list = [...list, ...fresh.filter(s => !known.has(formeId(s.set)))];
        } else {
          list = order.find(option => option.length && byType(option, false).length) ?? order.find(option => option.length) ?? list;
        }
      }
    }
    list = byType(list, true);
    // Trappole e chi le toglie: se i ruoli che mancano sono tanti quanti i posti liberi, questo posto ne porta uno
    const missing = roleGaps.filter(role => !current.some(s => rolesOf(s).includes(role)));
    const brings = (set: TeamSet) => missing.some(role => rolesOf(set).includes(role));
    if (!last && missing.length >= 6 - current.length) list = narrow(list, s => brings(s));
    let top = preferFresh(list.map(s => s.set), last ? CANDIDATES : RATE_TOP);
    // Negli slot liberi si valutano anche i migliori tra chi sfrutta il meteo, così la precedenza può contare
    if (style && style !== 'trickroom') {
      const shown = new Set(top.map(formeId));
      top = [...top, ...list.filter(s => !shown.has(formeId(s.set)) && !setsUp(s.set, style) && uses(s.set, style, data)).slice(0, WEATHER_EXTRA).map(s => s.set)];
    }
    if (last) {
      // Ultimo slot: solo chi completa il tipo e lo stile chiesti, e tra questi chi lascia meno buchi di coerenza (prima
      // chi non ne lascia nessuno, cercato in tutta la lista: il controllo dei buchi è veloce, quello del tipo meno);
      // tra quelli scelti una Mega, se non c'è ancora e ce n'è una che va bene
      const fits = (set: TeamSet) => matchesChoice([...current, set], choice, format, data);
      const gapCount = (set: TeamSet) => coherenceGaps([...current, set], rules).length;
      // Dalla pagina 2 prima i mai mostrati, poi gli altri
      const ordered = strict ? list : [...list.filter(s => !repeated(s.set)), ...list.filter(s => repeated(s.set))];
      const counted = ordered.map(s => ({ set: s.set, gaps: gapCount(s.set) }));
      const fewest = Math.min(...counted.map(c => c.gaps));
      let chosen = counted.filter(c => c.gaps === fewest).slice(0, COHERENT_CHECKS).map(c => c.set).filter(fits);
      // Nessuno dei migliori per buchi completa il tipo: come prima i primi candidati, e tra loro chi lascia meno buchi
      if (!chosen.length) {
        const fitting = [...new Set([...top, ...list.filter(s => isMega(s.set)).slice(0, CANDIDATES).map(s => s.set)])].filter(fits);
        const least = Math.min(...fitting.map(gapCount));
        chosen = fitting.filter(set => gapCount(set) === least);
      }
      const megas = !hasMega && megasAllowed ? chosen.filter(isMega) : [];
      top = preferFresh(megas.length ? megas : chosen, LAST_TOP);
    }
    // Negli slot liberi chi sfrutta il meteo ha una piccola precedenza (vale WEATHER_BONUS punti di voto): coverage ed equilibrio restano prima
    const bonus = (set: TeamSet) => (style && style !== 'trickroom' && !setsUp(set, style) && uses(set, style, data) ? WEATHER_BONUS : 0);
    // Allo stesso modo, negli slot prima dell'ultimo, chi porta un ruolo che manca (COHERENCE_BONUS); all'ultimo i buchi
    // hanno già deciso chi resta
    const coherence = (set: TeamSet) => (!last && brings(set) ? COHERENCE_BONUS : 0);
    // Dalla pagina 2 chi è già comparso parte con REPEAT_PENALTY punti in meno
    const penalty = (set: TeamSet) => (!strict && repeated(set) ? REPEAT_PENALTY : 0);
    // Il punteggio veloce del candidato col team di adesso (suggest), non il voto: il voto si fa solo a team completo
    const quick = new Map(list.map(s => [s.set, s.score]));
    const scored = top.map((set, i) => ({ set, i, rank: (quick.get(set) ?? 0) / QUICK_SCALE + bonus(set) + coherence(set) - penalty(set) }))
      .sort((a, b) => b.rank - a.rank || a.i - b.i);
    // Con 'priority', a voto quasi pari (FAVORITE_MARGIN) i preferiti dell'utente passano davanti
    return (favoriteMode === 'priority' ? applyFavorites(scored, s => favorite(s.set), s => s.rank) : scored).map(s => s.set);
  };

  // Candidati del giro, per capire se un buco si poteva chiudere: calcolati la prima volta che servono (al primo giro
  // nessuno è già mostrato; dopo, i già mostrati possono tornare)
  let pool: TeamSet[] | null = null;
  const roundPool = () => (pool ??= sensibleAll(suggest(team, { ...format, allowMultipleMegas: true }, data, Infinity, 'en')
    .filter(s => !(choice.style && opposes(s.set, choice.style)) && allowed(s.set)), team)
    .map(s => s.set));
  const resists = (set: TeamSet, type: TypeName) => defensiveMultiplier(type, set) < 1;
  /**
   * Un buco che i membri attuali rendono inevitabile: nessun candidato del giro porta il ruolo che manca o resiste al
   * tipo; con un solo posto libero, nessun candidato lo chiude da solo.
   */
  const forced = (gap: Gap): boolean => {
    const source = roundPool();
    if (team.length === 5) return !source.some(set => !coherenceGaps([...team, set], rules).some(other => sameGap(gap, other)));
    if (gap.kind !== 'weakness') return !source.some(set => rolesOf(set).includes(gap.kind));
    const weakNow = team.filter(s => defensiveMultiplier(gap.type, s) > 1).length;
    return weakNow >= 3 && !team.some(s => resists(s, gap.type)) && !source.some(set => resists(set, gap.type));
  };
  /** Con un solo posto libero: il minimo di buchi che un candidato del giro può lasciare (sotto non si scende). */
  let leastGaps: number | undefined;
  const fewestPossible = () => (leastGaps ??= Math.min(...roundPool().map(set => coherenceGaps([...team, set], rules).length)));
  /** I buchi del team che si potevano chiudere (vuoto: la proposta si può mostrare). */
  const avoidable = (full: TeamSet[]): Gap[] => {
    const gaps = coherenceGaps(full, rules);
    if (!gaps.length || (team.length === 5 && gaps.length <= fewestPossible())) return [];
    return gaps.filter(gap => !forced(gap));
  };

  /**
   * Riempie gli slot che mancano; al penultimo slot prova qualche alternativa se l'ultimo non quadra o lascia buchi
   * che si potevano chiudere (tra i team con buchi, quello con meno).
   */
  /**
   * All'ultimo posto i candidati si votano uno alla volta: il primo team che arriva a `need` è quello; gli altri votati
   * (sopra il voto minimo) restano da parte per le fasce sotto (`reserve`), e `missed` dice che la fascia non si è raggiunta.
   */
  const reserve: { full: TeamSet[]; value: number }[] = [];
  let missed = false;
  let bandBest = -Infinity;
  function* build(current: TeamSet[], taken: Set<string>, first: TeamSet[], need: number, tries: number): Generator<FillSoon, TeamSet[] | null, SoonVotes> {
    const left = 6 - current.length;
    const options = current.length === team.length ? first : candidates(current, taken, left === 1);
    if (left === 1) {
      const tried = options.slice(0, tries).map(set => [...current, set]);
      let announced = 0;
      for (const [n, full] of tried.entries()) {
        if (n === announced) {
          announced += n ? SOON_NEXT : SOON_FIRST;
          yield { soon: tried.slice(n, announced).filter(t => !memo.has(teamId(t))) };
        }
        const value = overallOf(full);
        if (value >= need) return full;
        bandBest = Math.max(bandBest, value);
        if (value >= minimum) reserve.push({ full, value });
      }
      if (options.length) missed = true;
      return null;
    }
    const paths = left === 2 ? 1 + BACKTRACK_ALTERNATIVES : 1;
    let best: TeamSet[] | null = null;
    for (const set of options.slice(0, paths)) {
      const done = yield* build([...current, set], new Set([...taken, formeId(set)]), first, need, tries);
      // Le alternative servono a chiudere un buco, non a cercare la fascia: mancata la fascia, si prova un'altra strada
      if (!done) { if (missed) break; continue; }
      if (!avoidable(done).length) return done;
      if (!best || coherenceGaps(done, rules).length < coherenceGaps(best, rules).length) best = done;
    }
    return best;
  }
  /** Un team da parte che arriva a `need` e si può ancora proporre (i nuovi non già mostrati, la regola della metà). */
  const fromReserve = (need: number): TeamSet[] | null => {
    for (let k = 0; k < reserve.length; k++) {
      const { full, value } = reserve[k];
      if (value < need) continue;
      const added = full.slice(team.length);
      if ((strict && added.some(s => exclude.has(formeId(s)))) || !differs(added) || added.some(s => deadEnds.has(formeId(s)))) continue;
      reserve.splice(k, 1);
      return full;
    }
    return null;
  };

  /** Il membro nuovo da saltare nei tentativi dopo: il più debole (statistiche base) tra `among`, mai chi porta lo stile. */
  const weakestOf = (among: TeamSet[], added: TeamSet[]) =>
    [...among].filter(s => !(choice.style && setsUp(s, choice.style)))
      .sort((a, b) => (battleSpecies(a)?.bst ?? 0) - (battleSpecies(b)?.bst ?? 0))[0] ?? added[added.length - 1];
  // Proposte con buchi che si potevano chiudere: si mostrano solo se nessuna proposta del giro ci riesce
  const held: Proposal[] = [];
  let produced = 0;
  let attempts = 0;
  // Tentativi a vuoto dall'ultima proposta
  let misses = 0;
  // Nessun candidato per il primo posto senza strade scartate in questo giro: i Pokémon nuovi sono davvero finiti
  let empty = false;
  // La fascia cercata (indice in `levels`) e i tentativi a vuoto in lei
  const levels = [...BANDS.filter(b => b > minimum), minimum];
  let band = 0, bandMisses = 0;
  /** Si scende di fascia: i team da parte che ci arrivano diventano proposte per primi. */
  const lower = () => { band++; bandMisses = 0; bandBest = -Infinity; bandSkip.clear(); };
  while (produced < PROPOSALS_PER_ROUND && misses < MAX_MISSES && attempts < MAX_ATTEMPTS) {
    const need = levels[band];
    const kept = fromReserve(need);
    const first = kept ? [] : candidates(team, new Set(), team.length === 5);
    if (!kept && !first.length) {
      // Finiti i primi Pokémon da provare per questa fascia: si scende
      if (bandSkip.size && band < levels.length - 1) { lower(); continue; }
      empty = !deadEnds.size;
      break;
    }
    missed = false;
    const full = kept ?? (yield* build(team, new Set(), first, need, BAND_TRIES[need] ?? RATE_TOP));
    if (!full) {
      // Fascia mancata: dopo BAND_MISSES (o se il migliore trovato ne è lontano) si scende, senza scartare nessuno
      if (missed && band < levels.length - 1) {
        if (++bandMisses >= BAND_MISSES || bandBest < need - BAND_FAR) lower();
        else bandSkip.add(formeId(first[0]));
        yield null;
        continue;
      }
      // Strada chiusa sopra l'ultima fascia (2026-12-20): si scende senza scartare nessuno. Scartato qui, il Pokémon mancava
      // anche alle fasce sotto, e con pochi candidati il giro finiva senza proposte (i voti vicini alla S lo facevano succedere)
      if (band < levels.length - 1) { lower(); yield null; continue; }
      // Cambia strada: il primo candidato di questo giro non porta a un team valido
      deadEnds.add(formeId(first[0]));
      attempts++;
      misses++;
      yield null;
      continue;
    }
    // Membri senza "Tieni il set": il preset migliore e sensato, uno dopo l'altro, solo se alza il voto del team e mai
    // a costo del tipo o dello stile chiesti né di un buco di coerenza nuovo (es. Garchomp che perde Stealth Rock)
    const changed: number[] = [];
    let final = full;
    for (const [i, member] of team.entries()) {
      if (choice.keepSets?.[i] !== false) continue;
      const next = yield* votedElsewhere(coherentSteps(final, i, data, format.genLimit));
      if (next === member) continue;
      const aligned = { ...next, moves: alignMoves(member.moves, next.moves) };
      if (sameSet(aligned, member)) continue;
      const trial = final.map((s, j) => (j === i ? aligned : s));
      if (!memo.has(teamId(trial))) yield { soon: [trial] };
      if (overallOf(trial) <= overallOf(final)) continue;
      if (!matchesChoice(trial, choice, format, data)) continue;
      const before = coherenceGaps(final, rules);
      if (coherenceGaps(trial, rules).some(gap => !before.some(other => sameGap(gap, other)))) continue;
      final = trial;
      changed.push(i);
    }
    const added = final.slice(team.length);
    const rating = rateTeam(final, data, 'en');
    const found = teamArchetype(final, rules, slowIn(final, data));
    if (!rating || !found || rating.overall < minimum) {
      // Sotto il voto minimo non si mostra: si scarta il membro più debole e si riprova
      deadEnds.add(formeId(weakestOf(added, added)));
      attempts++;
      misses++;
      yield null;
      continue;
    }
    const proposal: Proposal = { added, team: final, overall: rating.overall, grade: rating.grade, archetype: found.archetype,
      styles: found.styles, gaps: coherenceGaps(final, rules), changed, favorites: added.filter(favorite).length,
      areas: rating.areas, roles: { covered: rating.roles.covered, total: rating.roles.total } };
    const open = avoidable(final);
    if (open.length) {
      // Un buco che un altro candidato poteva chiudere: la proposta resta da parte e si cambia strada; se tra i
      // candidati rimasti nessuno lo chiude più, il giro finisce qui
      held.push(proposal);
      // Una Mega che chiuderebbe il buco non entra se il team ne ha già una
      const megaIn = final.some(isMega);
      const left = roundPool().filter(set => !hard.has(formeId(set)) && !deadEnds.has(formeId(set)) && !(megaIn && isMega(set)));
      const closable = open.some(gap => (gap.kind === 'weakness' ? left.some(set => resists(set, gap.type))
        : left.some(set => rolesOf(set).includes(gap.kind))));
      if (!closable) break;
      const weak = open.flatMap(gap => (gap.kind === 'weakness' ? added.filter(s => defensiveMultiplier(gap.type, s) > 1) : []));
      deadEnds.add(formeId(weakestOf(weak.length ? weak : added, added)));
      attempts++;
      misses++;
      yield null;
      continue;
    }
    record(added);
    if (choice.style) for (const set of added) if (setsUp(set, choice.style)) setterUses.set(formeId(set), (setterUses.get(formeId(set)) ?? 0) + 1);
    produced++;
    misses = 0;
    yield proposal;
  }
  const end = (): FillEnd => (produced >= PROPOSALS_PER_ROUND ? 'complete' : empty || !produced ? 'exhausted' : 'stopped');
  if (produced) return end();
  // Nessuna proposta senza buchi evitabili: le migliori con la nota, con la stessa regola sui Pokémon nuovi in comune
  // (al primo giro nessuno; chi porta lo stile può tornare)
  for (const proposal of held.sort((a, b) => b.overall - a.overall)) {
    if (produced >= PROPOSALS_PER_ROUND) break;
    if (strict ? proposal.added.some(repeated) : !differs(proposal.added)) continue;
    record(proposal.added);
    produced++;
    yield proposal;
  }
  return end();
}
