import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { EngineData } from '../engine/data';
import { slowIn } from '../engine/trickRoom';
import type { Format } from '../engine/format';
import type { Archetype } from '../engine/archetype';
import { formatRules, isOneType } from '../engine/formatRules';
import { ActiveFilters } from './ActiveFilters';
import type { TeamSet } from '../engine/sets';
import type { TeamRating } from '../engine/rating';
import { rankKey } from '../engine/teamGain';
import { MAX } from '../engine/candidateRanking';
import { useRanking } from './useRanking';
import { DETAIL_SHEET, useBackClose } from './useBackClose';
import { useMediaQuery } from './useMediaQuery';
import { hint } from './MoveTip';
import { useLeavingSheet, useSheet } from './useSheet';
import { battleName } from '../engine/dex';
import { statsEntry } from '../engine/stats';
import { getSpecies } from '../engine/dex';
import { applyFavorites, isUserBanned, isUserFavorite } from '../engine/lists';
import { bannedNames } from '../engine/scoring';
import { EMPTY_FILTERS, filtersFor, isFiltering, searchPool, type CandidateFilters } from '../engine/filters';
import { defaultSet } from '../engine/sets';
import { FilterBar } from './FilterBar';
import { TeamTypePicker } from './TeamTypePicker';
import { conditionLabel, neededConditions, providesAll, viaName } from '../engine/synergy';
import { Sprite } from './Sprite';
import { Icon } from './icons';
import { Pager } from './Pager';
import { EeveeMoment } from './EeveeMoment';
import { SuggestionDetail, type DetailTab } from './SuggestionDetail';
import { CandidateCard } from './CandidateCard';
import { BanMark, ExclusiveMark, SymbolLegend, memberLabel, reasonsOf, type CandidateProps, type Item } from './candidateParts';
import { useLang, useT } from '../i18n/react';
import { PAGE, usePerPage } from './usePerPage';

import { hardThreats, PROBLEMS_FROM, type TeamProblem } from '../engine/problems';
import { ProblemBar } from './problems/ProblemBar';
import { AlsoSolves, alsoText, problemLook } from './problems/problemLook';
import { useFitCount } from './useFit';
import { ModeSwitch } from './ModeSwitch';
import { shortcutBlocked } from './shortcutGuard';


/** Candidati in tutto: MAX (candidateRanking.ts). Per pagina: misurato (PAGE senza misura). */
export { MAX };

/** Cosa mostra la lista: aggiunte, scambi liberi con tutto il team, o sostituti di un membro. */
type View = 'add' | 'all' | 'member';


interface Props {
  team: TeamSet[];
  format: Format;
  data: EngineData;
  replaceIndex: number | null;
  onAdd: (set: TeamSet) => void;
  onReplaceWith: (index: number, set: TeamSet) => void;
  onCancelReplace: () => void;
  /** Voto del team attuale, per mostrare come cambia col candidato. */
  rating?: TeamRating | null;
  /** Sceglie il membro da sostituire (null: nessuno). */
  onTarget?: (index: number | null) => void;
  /** Cambia a ogni clic su uno slot vuoto: si torna ad Aggiungi con il cursore nella ricerca. */
  focusSearch?: number;
  /** Candidato da mostrare (dai Consigli): a ogni `nonce` nuovo si va alla sua pagina e lo si apre nel dettaglio. */
  focus?: CandidateFocus;
  /** I problemi del team, dal più grave (problems.ts); null mentre si calcolano. */
  problems?: TeamProblem[] | null;
  /** Arrivati dai Consigli ("Vedi la scheda"): il ritorno. */
  onBackToTips?: () => void;
  /** Team nascosto: la lista ha più spazio, il numero per pagina resta quello a team aperto. */
  teamCollapsed?: boolean;
}

/** Un candidato scelto nei Consigli: in modalità Aggiungi o fra i sostituti del membro. */
export interface CandidateFocus {
  /** null: nessuno in particolare, solo la lista (col problema scelto). */
  species: string | null;
  mode: 'add' | 'member' | 'all';
  /** Il problema da scegliere nella barra. */
  problem?: string;
  nonce: number;
}

/** Il valore si aggiorna solo dopo `delay` ms senza modifiche (per non ricalcolare a ogni lettera). */
function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

const SEARCH_DELAY = 200;
const NO_ITEMS: Item[] = [];

/** I tipi di team che si possono scegliere per giudicare i cambi, dopo Nessuno. */
const TEAM_TYPES: Archetype[] = ['hyperOffense', 'bulkyOffense', 'balance', 'semiStall', 'stall'];

/** Telefono: la lista senza pagine, che si scorre; le carte arrivano a gruppi di SCROLL_STEP. */
const PHONE_LIST = '(max-width: 599px)';
const SCROLL_STEP = 12;

export function SuggestionsPanel({ team, format, data, replaceIndex, onAdd, onReplaceWith, onCancelReplace, rating = null, onTarget, focusSearch, focus, problems: givenProblems = null, onBackToTips, teamCollapsed = false }: Props) {
  const tr = useT();
  const lang = useLang();
  const [pageState, setPage] = useState(0);
  // Quanti per pagina: dallo spazio della lista, come se il team fosse aperto
  const listRef = useRef<HTMLOListElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  // Linguetta del dettaglio a linguette (schermi bassi): resta cambiando candidato
  const [detailTab, setDetailTab] = useState<DetailTab>('brings');
  const { perPage: pagePerPage, columns, tileHeight, reasons, listWidth } = usePerPage(listRef, pickerRef, teamCollapsed);
  // Telefono: niente pagine, la lista si scorre; le carte arrivano a gruppi mentre si scende (SCROLL_STEP alla volta)
  const scrollList = useMediaQuery(PHONE_LIST);
  const [shown, setShown] = useState(SCROLL_STEP);
  const perPage = scrollList ? Math.max(shown, PAGE) : pagePerPage;
  const moreRef = useRef<HTMLLIElement>(null);
  const [chosenFilters, setFilters] = useState<CandidateFilters>(EMPTY_FILTERS);
  // I ruoli scelti in un formato che questo non offre (singolo → doppio) qui non valgono: né accesi né contati
  const filterRules = useMemo(() => formatRules(format.formatId), [format.formatId]);
  const filters = useMemo(() => filtersFor(chosenFilters, filterRules), [chosenFilters, filterRules]);
  // La lista si ricalcola sui filtri "stabili"; l'input mostra subito quello che scrivi
  const applied = useDebounced(filters, SEARCH_DELAY);
  const filtering = isFiltering(applied);
  const replacing = replaceIndex !== null && replaceIndex < team.length;
  // Aggiungere o migliorare il team con scambi liberi; a team completo si migliora
  const [scope, setScope] = useState<'add' | 'all'>('add');
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focusSearch) return;
    setScope('add');
    // Dopo il cambio di scheda: lo scorrimento lo fa già la barra delle schede
    requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
  }, [focusSearch]);
  // "/" (fuori da un campo di testo e senza finestre aperte) porta il cursore nella ricerca, come in molti siti
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || shortcutBlocked(event)) return;
      const input = searchRef.current;
      if (!input || input.closest('[hidden], [inert]')) return;
      event.preventDefault();
      input.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const view: View = replacing ? 'member' : team.length >= 2 && (scope === 'all' || team.length >= 6) ? 'all' : 'add';
  // Tipo di team per giudicare i cambi: Qualunque (il voto vero del team) finché non lo scegli a mano
  const [pickedType, setPickedType] = useState<Archetype | null>(null);
  // Doppio: un tipo di team solo, la scelta non c'è (e un tipo scelto prima di cambiare formato non conta)
  const oneType = isOneType(formatRules(format.formatId));
  const typeChoice = oneType ? null : pickedType;
  const narrowPhone = useMediaQuery('(max-width: 599px)');
  const typePicker = <TeamTypePicker types={TEAM_TYPES} value={typeChoice ?? null} onChange={setPickedType} />;
  // Vale in tutte le modalità: aggiungendo cerca chi aiuta a costruire quel tipo, migliorando chi lo raggiunge o lo mantiene
  const archetype = typeChoice ?? undefined;
  /** Il team contro cui si valutano i candidati è vuoto: niente adattamento da mostrare. */
  const emptyTeam = (replacing ? team.length - 1 : team.length) === 0;

  // Bannati dall'utente: fuori dalla lista, tranne quello cercato col nome esatto e, con "mostra", tutti
  const [revealed, setRevealed] = useState(false);
  // Quanti erano nascosti quando si sono mostrati: il pulsante ⊘ resta acceso con quel numero e li rinasconde
  const [revealedCount, setRevealedCount] = useState(0);
  useEffect(() => setRevealed(false), [team, format.formatId]);
  const exactQuery = getSpecies(applied.query.trim())?.name ?? null;
  const ranking = useMemo(() => {
    const lists = data.userLists;
    if (!lists?.bans.size) return data;
    const allow = new Set<string>([...(exactQuery ? [exactQuery] : []), ...(revealed ? lists.bans : [])]);
    // Nessuno ammesso: gli stessi dati dei Consigli (le classifiche già calcolate si riusano)
    if (!allow.size) return data;
    return { ...data, userLists: { ...lists, allow } };
  }, [data, exactQuery, revealed]);

  // Il voto del team per ogni candidato richiede un attimo: la lista si calcola in sottofondo (useRanking), così il
  // team si aggiorna subito e la lista resta attenuata finché non è pronta
  const source = useMemo(() => ({ team, replaceIndex, format, data: ranking, scope, archetype }), [team, replaceIndex, format, ranking, scope, archetype]);
  const listQuery = useMemo(() => ({ applied, filtering, lang }), [applied, filtering, lang]);
  const rankingInput = useMemo(() => ({ source, query: listQuery }), [source, listQuery]);
  const { result: rankingResult, pending: stale, input: shownInput, tune, bestSetOf } = useRanking(rankingInput, !scrollList);
  // Gli input della lista mostrata (con la lista ancora in calcolo, quelli di prima)
  const deferred = shownInput.source;
  // Quanti cambi ha escluso il tipo di team scelto nell'ultimo calcolo della lista
  const report = { excluded: rankingResult.excluded };
  // Il problema scelto nella barra: la lista tiene solo chi lo risolve, sempre dal voto più alto. Mentre i problemi si
  // rifanno (team cambiato) restano quelli di prima, così la barra non lampeggia
  const [problemId, setProblemId] = useState<string | null>(null);
  const lastProblems = useRef<TeamProblem[] | null>(givenProblems);
  if (givenProblems) lastProblems.current = givenProblems;
  const teamList = team.length < 2 ? null : lastProblems.current;
  const problems = useMemo(() => {
    const list = teamList ?? [];
    // Una minaccia difficile arriva dai Consigli del Meta: non è un problema del voto, sta nella tendina solo se scelta
    const extra = problemId?.startsWith('threat:') && rating ? hardThreats(rating).filter(p => p.id === problemId) : [];
    return [...list, ...extra];
  }, [teamList, problemId, rating]);
  const problem = problems.some(p => p.id === problemId) ? problemId : null;
  // Risolto (o team cambiato): la lista torna intera
  useEffect(() => { if (problemId && !problem && givenProblems) setProblemId(null); }, [problemId, problem, givenProblems]);
  const looks = useMemo(() => new Map(problems.map(p => [p.id, problemLook(p, team, tr, lang)])), [problems, team, tr, lang]);
  const solvers = rankingResult.solvers;
  const counts = useMemo(() => (stale ? null : Object.fromEntries(problems.map(p => [p.id, solvers[p.id]?.length ?? 0]))), [stale, problems, solvers]);
  const ranked: Item[] = problem ? solvers[problem] ?? NO_ITEMS : rankingResult.items;
  // Preferiti dell'utente: a voto quasi pari passano davanti
  const items: Item[] = useMemo(() => {
    const lists = deferred.data.userLists;
    if (!lists?.favorites.size) return ranked;
    // Col tipo scelto la penalità per le voci perse vale anche qui: un preferito penalizzato non risale
    const value = (item: Item) => (item.teamGain ? rankKey(item.teamGain) : 100 * (statsEntry(deferred.data.stats, item.species)?.usage ?? 0));
    return applyFavorites(ranked, item => isUserFavorite(item.set, lists), value);
  }, [ranked, deferred]);
  // Quanti bannati restano fuori (non contano quelli ammessi), contro il team per cui si cercano i candidati:
  // aggiungendo il team intero, sostituendo un membro gli altri cinque, negli scambi liberi ognuno dei sei
  const hiddenCount = useMemo(() => {
    if (revealed || !ranking.userLists?.bans.size) return 0;
    const banned = (rest: TeamSet[]) => (filtering
      ? searchPool(rest, format, ranking, applied).filter(set => isUserBanned(set, ranking.userLists)).map(set => battleName(set))
      : bannedNames(rest, format, ranking));
    if (view === 'add') return banned(team).length;
    if (view === 'member') return banned(team.filter((_, i) => i !== replaceIndex)).length;
    return new Set(team.flatMap((_, i) => banned(team.filter((_, j) => j !== i)))).size;
  }, [revealed, ranking, view, filtering, team, format, applied, replaceIndex]);

  const query = filters.query.trim();
  // I risultati valgono solo se la lista è già aggiornata su quello che hai scritto
  const fresh = !!query && applied.query.trim() === query;
  const exact = getSpecies(query);
  // Riga scelta con le frecce; null: il nome esatto se c'è, altrimenti il primo risultato
  const [cursor, setCursor] = useState<number | null>(null);
  // Riga aperta nel dettaglio col clic; null: quella scelta dalla ricerca o la prima della pagina
  const [selectedName, setSelectedName] = useState<string | null>(null);
  // Una lista nuova riparte dalla prima pagina; il candidato aperto resta finché c'è ancora. La stessa lista rimessa in
  // ordine (voti veri del doppio, set migliori) resta dov'è: la pagina segue il candidato aperto
  const listed = useRef<{ input: unknown; problem: string | null; items: Item[] }>({ input: null, problem: null, items: [] });
  useEffect(() => {
    const before = listed.current;
    listed.current = { input: shownInput, problem, items };
    if (before.input === shownInput && before.problem === problem && before.items.length) {
      const placeOf = (name: string | undefined | null) => (name ? items.findIndex(item => item.species === name) : -1);
      const at = placeOf(selectedName);
      if (selectedName && at < 0) setSelectedName(null);
      if (cursor !== null) { const next = placeOf(before.items[cursor]?.species); setCursor(next < 0 ? null : next); }
      if (at >= 0) { setPage(Math.floor(at / perPage)); if (scrollList) setShown(n => Math.max(n, at + 1)); }
      return;
    }
    setCursor(null);
    setPage(0);
    setShown(SCROLL_STEP);
    setSelectedName(name => (name && items.some(item => item.species === name) ? name : null));
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  // Candidato dai Consigli: dopo l'effetto qui sopra, appena la lista aggiornata lo contiene (o non lo contiene più)
  const [focusing, setFocusing] = useState<string | null>(null);
  useEffect(() => {
    if (!focus) return;
    if (focus.mode === 'add') setScope('add');
    if (focus.mode === 'all') setScope('all');
    setProblemId(focus.problem ?? null);
    // Impostazioni predefinite, come i Consigli: niente ricerca né filtri, tipo di team riconosciuto (stesso +N)
    setFilters(EMPTY_FILTERS);
    setPickedType(null);
    setFocusing(focus.species);
    // Dai Consigli con la tastiera: il fuoco era sulla riga cliccata, che non c'è più; riparte dal ritorno
    // (il browser lo toglie un attimo dopo aver nascosto l'Analisi: si guarda al disegno dopo)
    const timer = window.setTimeout(() => {
      const at = document.activeElement;
      if (!at || at === document.body || at.closest('.tips')) document.querySelector<HTMLElement>('.tips-back')?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focus?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Aspetta che la ricerca azzerata arrivi alla lista (dopo il ritardo) e che la lista sia aggiornata
    if (!focusing || stale || filtering) return;
    const index = items.findIndex(item => item.species === focusing);
    // Non c'è (filtri attivi): resta la lista com'è
    if (index >= 0) {
      if (scrollList) setShown(n => Math.max(n, index + 1));
      setPage(Math.floor(index / perPage));
      setCursor(null);
      setSelectedName(focusing);
    }
    setFocusing(null);
  }, [focusing, items, stale, filtering, perPage]);
  // Cambia il numero per pagina (prima misura, Carte↔Menu, finestra): si resta sulla pagina del candidato
  // aperto, o della riga scelta con le frecce, o del primo che si vedeva
  const shownPerPage = useRef(perPage);
  useLayoutEffect(() => {
    const before = shownPerPage.current;
    if (before === perPage) return;
    shownPerPage.current = perPage;
    const open = selectedName ? items.findIndex(item => item.species === selectedName) : -1;
    const anchor = open >= 0 ? open : cursor ?? Math.min(pageState * before, Math.max(0, items.length - 1));
    setPage(Math.floor(anchor / perPage));
  }, [perPage]); // eslint-disable-line react-hooks/exhaustive-deps
  const pages = Math.ceil(items.length / perPage);
  // Il numero per pagina può cambiare (finestra): la pagina resta fra quelle che ci sono
  const page = scrollList ? 0 : Math.max(0, Math.min(pageState, pages - 1));
  // Telefono: in fondo alla lista arrivano le carte successive
  const more = scrollList && shown < items.length;
  useEffect(() => {
    const el = moreRef.current;
    if (!more || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setShown(n => n + SCROLL_STEP);
    }, { rootMargin: '600px 0px' });
    observer.observe(el);
    return () => observer.disconnect();
  }, [more, shown]);
  const pageItems = items.slice(page * perPage, (page + 1) * perPage);
  // Fascia "Candidati": la pagina è sempre un numero ("3/9"); se titolo, suggerimento e paginazione non entrano su una riga
  // si toglie il suggerimento del doppio clic (1 = tutto, 0 = senza suggerimento)
  const headRef = useRef<HTMLDivElement>(null);
  const pickerListRef = useRef<HTMLDivElement>(null);
  const headFit = useFitCount(headRef, 1, `${lang}|${view}|${pages}|${hiddenCount > 0 || revealed}`, pickerListRef, true);
  const chosen = fresh && cursor !== null ? items[cursor] : undefined;
  const fallback = fresh ? items[0] : undefined;
  const pickedIndex = !fresh ? -1
    : cursor ?? (exact ? items.findIndex(item => item.species === exact.name) : 0);
  /** Invio: la riga scelta con le frecce, altrimenti il nome esatto, altrimenti il primo risultato. */
  const pickFromSearch = () => {
    if (view === 'all') {
      // Negli scambi liberi serve sapere chi esce: si usa la riga della lista
      const item = chosen ?? (exact ? items.find(i => i.species === exact.name) : undefined) ?? fallback;
      if (!item) return;
      act(item);
    } else {
      const set = chosen?.set ?? (exact ? items.find(i => i.species === exact.name)?.set ?? defaultSet(data, exact.name, format.genLimit) : fallback?.set);
      if (!set) return;
      if (replacing) onReplaceWith(replaceIndex, set);
      else onAdd(set);
    }
    setFilters({ ...filters, query: '' });
  };
  const target = chosen?.species ?? exact?.name ?? fallback?.species;
  /** Frecce: passa al risultato successivo o precedente, nell'ordine della lista; oltre la pagina, a quella accanto. */
  const moveCursor = (delta: number) => {
    if (!fresh || !items.length) return;
    const first = page * perPage;
    const from = pickedIndex >= first && pickedIndex < first + perPage ? pickedIndex : first;
    const next = Math.min(items.length - 1, Math.max(0, from + delta));
    setCursor(next);
    setSelectedName(null);
    if (scrollList) setShown(n => Math.max(n, next + 1));
    setPage(Math.floor(next / perPage));
  };
  const goToPage = (next: number) => {
    setPage(next);
    setCursor(null);
    setSelectedName(null);
  };
  // Un candidato scelto nei Consigli sta arrivando con la lista nuova: intanto niente scheda, quella di prima è di un altro
  const arriving = focusing !== null && (stale || filtering);
  const selected = arriving ? undefined : pageItems.find(item => item.species === selectedName)
    ?? (pickedIndex >= page * perPage && pickedIndex < (page + 1) * perPage ? items[pickedIndex] : undefined)
    ?? pageItems[0];
  const selectedRank = selected ? items.indexOf(selected) + 1 : 0;
  // Nel gioco l'uso nel meta competitivo non dice niente: le schede a team vuoto non lo mostrano
  const usageOf = (species: string) => (format.game ? null : statsEntry(data.stats, species)?.usage ?? null);
  const act = (item: Item) => {
    if (item.replaces !== undefined) onReplaceWith(item.replaces, item.set);
    else if (replacing) onReplaceWith(replaceIndex, item.set);
    else onAdd(item.set);
    sheet.drop();
    // Il nome cercato ha fatto il suo lavoro: la ricerca riparte vuota (i filtri restano)
    setFilters(f => ({ ...f, query: '' }));
  };
  /** Chi uscirebbe col candidato, o null se si aggiunge. */
  const outOf = (item: Item) => (item.replaces !== undefined ? item.replaces : replacing ? replaceIndex : null);
  // Il nome dal team per cui la lista è stata calcolata: per un attimo può essere quello di prima (es. team appena svuotato)
  const memberName = (index: number) => { const member = deferred.team[index] ?? team[index]; return member ? battleName(member) : ''; };
  // Nel pulsante il nome come sulla carta del team (Garchomp, non Garchomp-Mega)
  const memberText = (index: number) => { const member = deferred.team[index] ?? team[index]; return member ? memberLabel(member) : ''; };
  const actionLabelOf = (item: Item) => (item.replaces !== undefined
    ? tr('suggest.swapAction', { member: memberText(item.replaces) })
    : tr(replacing ? 'suggest.replaceWith' : 'suggest.add'));
  /** Modalità: aggiungere o migliorare (tutto il team o un membro). */
  const chooseMode = (next: 'add' | 'improve') => {
    if (next === 'add') {
      setScope('add');
      onCancelReplace();
      return;
    }
    if (view === 'add') setScope('all');
  };
  // Telefono e tablet: la scheda si apre solo toccando un candidato (a tutto schermo sul telefono, da destra sul tablet);
  // Indietro (o il gesto, o un tocco fuori sul tablet) la chiude
  // Chiudendo, la scheda esce com'è entrata (verso destra sul tablet, verso il basso sul telefono), poi sparisce
  const sheet = useLeavingSheet<true>();
  const sheetOpen = sheet.value !== null, sheetClosing = sheet.closing;
  const closeSheet = useBackClose(sheetOpen, sheet.close, DETAIL_SHEET);
  /** Apre il candidato nel dettaglio. */
  const select = (item: Item) => { setSelectedName(item.species); sheet.open(true); if (scrollList) bestSetOf?.(item); };
  // Sul telefono e sul tablet la scheda è una finestra: il fuoco ci entra, Esc la chiude, la lista sotto non si raggiunge
  const phone = useMediaQuery(DETAIL_SHEET);

  // Sostituendo un setter di cui altri membri hanno bisogno, si mostrano solo setter della stessa condizione
  let setterNote: string | null = null;
  if (replacing) {
    const needed = neededConditions(team, replaceIndex, slowIn(team, data));
    if (needed.length) {
      const labels = needed.map(n => conditionLabel(n.condition, lang)).join(` ${tr('suggest.and')} `);
      const who = [...new Set(needed.flatMap(n => n.beneficiaries.map(b => b.species)))].join(', ');
      // Chi porta la condizione sta in cima, gli altri seguono per voto
      setterNote = items.some(item => providesAll(item.set, needed))
        ? tr('suggest.setterOnly', { conditions: labels, who })
        : tr('suggest.setterNone', {
          conditions: labels,
          species: team[replaceIndex].species,
          losses: needed.flatMap(n => n.beneficiaries.map(b => tr('suggest.loses', { species: b.species, via: viaName(b.via, lang) }))).join(', '),
        });
    }
  }

  const full = view === 'add' && team.length >= 6;
  const sheetModal = phone && sheetOpen && !!selected && !full;
  useSheet(sheetModal, pickerRef, '.sheet-back, .detail, .sheet-scrim', closeSheet);
  const search = full ? null : (
    <>
      <div className="search">
        <span className={`search-field${target ? ' has-hint' : ''}`}>
          <Icon name="search" />
          <input
            ref={searchRef}
            aria-label={tr('suggest.search')}
            aria-keyshortcuts="/"
            aria-describedby={target ? 'search-hint' : undefined}
            // Telefono e tablet: niente tasto / da ricordare (si tocca il campo), il testo resta corto
            placeholder={tr(phone ? 'suggest.searchPlaceholderTouch' : 'suggest.searchPlaceholder')}
            value={filters.query}
            onChange={e => { setFilters({ ...filters, query: e.target.value }); setSelectedName(null); }}
            onKeyDown={e => {
              if (e.key === 'Enter') pickFromSearch();
              else if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1); }
              else if (e.key === 'Escape') setFilters({ ...filters, query: '' });
            }}
          />
          {target && (
            // Dentro il campo, a destra: comparendo non sposta il resto
            <span id="search-hint" className="search-hint">
              <kbd>{tr('suggest.enter')}</kbd> {tr(replacing ? 'suggest.enterReplaces' : 'suggest.enterAdds')} <strong>{target}</strong>
            </span>
          )}
          {filters.query && (
            <button type="button" className="clear" aria-label={tr('suggest.clear')} onClick={() => setFilters({ ...filters, query: '' })}>
              <Icon name="close" />
            </button>
          )}
        </span>
      </div>
      {/* Tipo di team: un'impostazione, non un filtro (niente chip, Azzera non lo tocca). Sul telefono sta dentro Filtri,
          in cima: la barra perde una riga e la prima carta sale */}
      {!oneType && !narrowPhone && typePicker}
      <FilterBar filters={filters} onChange={setFilters} game={!!format.game} rules={filterRules} resultCount={stale ? undefined : items.length}
        extra={!oneType && narrowPhone ? { label: tr('suggest.teamType'), summary: typeChoice ? tr(`archetype.${typeChoice}`) : tr('suggest.anyType'), on: !!typeChoice, node: typePicker } : undefined} />
    </>
  );

  const listVars = {
    '--cols': columns,
    '--tile-h': tileHeight !== undefined ? `${tileHeight}px` : undefined,
    '--reasons': reasons,
  } as CSSProperties;

  // Il numero di risultati, sopra la lista quando si cerca o si filtra
  const countText = `${items.length === 1 ? tr('suggest.resultsOne') : tr('suggest.resultsMany', { n: items.length })}${items.length === MAX ? tr('suggest.best') : ''}`;

  // La lista è vuota perché il tipo scelto ha escluso tutti i cambi: si propone Nessuno o un altro tipo
  const typeEmpty = !!deferred.archetype && report.excluded > 0 && items.length === 0 && !stale
    ? <p className="note type-empty">{tr(view === 'add' ? 'suggest.typeEmptyAdd' : 'suggest.typeEmpty', { type: tr(`archetype.${deferred.archetype}`) })}</p>
    : null;
  // Per i lettori di schermo, sempre nella pagina (un annuncio parte solo se la zona c'era già): quanti risultati, o nessuno
  const resultsText = full || !filtering ? '' : items.length === 0 ? tr('suggest.resultsNone') : tr('suggest.resultsAria', { text: countText });
  // Le frecce nella ricerca cambiano chi aggiunge Invio: si dice chi è
  const cursorText = cursor !== null && target ? `${tr('suggest.enter')} ${tr(replacing ? 'suggest.enterReplaces' : 'suggest.enterAdds')} ${target}` : '';
  /** Gli altri problemi che il candidato risolve, oltre a quello scelto, nell'ordine della barra. */
  const alsoOf = (item: Item) => {
    const ids = problems.map(p => p.id).filter(id => id !== problem && item.teamGain?.solves?.includes(id));
    const text = alsoText(ids, looks, tr);
    return (
      <small {...hint(ids.length ? text : null)}>
        <span className="visually-hidden">{text}</span>
        <span className="reason plain" aria-hidden="true">{tr(ids.length ? 'prob.also' : 'prob.onlyThis')}</span>
        {ids.length > 0 && <span className="reason plain"><AlsoSolves ids={ids} looks={looks} max={3} /></span>}
      </small>
    );
  };
  // Note sopra (a tutta larghezza); sotto, lista e dettaglio partono alla stessa altezza
  let notes = null;
  let body;
  if (full) {
    body = <p>{tr('suggest.full')}</p>;
  } else if (!data.stats && !filtering) {
    body = <p>{tr('suggest.needData')}</p>;
  } else if (filtering && items.length === 0) {
    body = (
      <div className="list-empty">
        <EeveeMoment pose="thinking" />
        {/* Senza filtri il colpevole è la ricerca: lo si dice (niente "ai filtri" se non ce ne sono) */}
        <p>{tr(isFiltering({ ...filters, query: '' }) ? 'suggest.noMatch' : 'suggest.noMatchSearch')}</p>
        {typeEmpty}
        {filters.query && <button type="button" onClick={() => setFilters({ ...filters, query: '' })}>{tr('suggest.clear')}</button>}
        {/* Vuota per colpa dei filtri: si azzerano da qui (la ricerca resta) */}
        {isFiltering({ ...filters, query: '' }) && <button type="button" onClick={() => setFilters({ ...EMPTY_FILTERS, query: filters.query })}>{tr('filters.reset')}</button>}
      </div>
    );
  } else if (problem && items.length === 0) {
    body = (
      <div className="list-empty">
        <EeveeMoment pose="thinking" />
        <p>{tr(stale ? 'prob.emptyWait' : 'prob.empty')}</p>
        <button type="button" onClick={() => setProblemId(null)}>{tr('prob.showAll')}</button>
      </div>
    );
  } else {
    notes = (
      <>
        {setterNote && <p className="note">{setterNote}</p>}
        {typeEmpty}
        {/* Il numero dei risultati si vede una volta sola, nella fascia "Candidati (N)"; qui solo per i lettori di schermo */}
      </>
    );
    body = (
      <>
        {/* Le misure per le carte: colonne e altezza */}
        <ol className={`suggestions cards${stale ? ' stale' : ''}`} ref={listRef} aria-busy={stale || undefined} style={listVars}>
          {pageItems.map((item, i) => {
            const usage = emptyTeam ? usageOf(item.species) : null;
            const out = item.replaces !== undefined ? memberName(item.replaces) : undefined;
            const candidate: CandidateProps = {
              rank: page * perPage + i + 1,
              item,
              reasons: reasonsOf(item, reasons, usage, format, lang),
              sprite: animated => <Sprite species={item.species} item={item.set.item} size={96} animated={animated} />,
              usage,
              out,
              picked: page * perPage + i === pickedIndex,
              selected: item === selected && (!phone || sheetOpen),
              onSelect: () => select(item),
              actionLabel: actionLabelOf(item),
              onAction: () => act(item),
              format,
              lists: data.userLists,
              also: problem ? alsoOf(item) : undefined,
            };
            return <CandidateCard key={item.species} {...candidate} />;
          })}
          {/* Prima lista in calcolo: le sagome delle carte al loro posto (la griglia vera), non un riquadro vuoto */}
          {more && <li ref={moreRef} className="list-more" aria-hidden="true" />}
          {stale && pageItems.length === 0 && Array.from({ length: perPage }, (_, i) => (
            <li key={`skel-${i}`} className="card card-skel" aria-hidden="true">
              <span className="card-skel-art" />
              <span className="card-skel-plate"><span className="card-skel-line" /><span className="card-skel-line short" /></span>
            </li>
          ))}
        </ol>
      </>
    );
  }

  // Paginazione nella fascia "Candidati (N)", su una riga: ‹ un trattino per pagina ›
  const pager = pages > 1 && !scrollList && (
    <Pager look="step" page={page} pages={pages} onPage={goToPage}
      label={tr('suggest.pages')} prev={tr('suggest.prev')} next={tr('suggest.next')} pageText={tr('suggest.page', { n: page + 1, total: pages })} />
  );

  // Bannati nascosti: un pulsante ⊘ col numero nella fascia "Candidati (N)" (una riga sopra la lista spostava tutto);
  // il fumetto dice cosa fa: premuto li mostra e resta acceso, ripremuto li nasconde di nuovo
  const banCount = revealed ? revealedCount : hiddenCount;
  const banLabel = banCount > 0
    ? tr(revealed ? (banCount === 1 ? 'lists.shownOne' : 'lists.shown') : (banCount === 1 ? 'lists.hiddenOne' : 'lists.hidden'), { n: banCount })
    : '';
  const banPill = banCount > 0 && (
    <button type="button" className="ban-pill" aria-pressed={revealed} aria-label={banLabel} {...hint(banLabel)}
      onClick={() => { if (!revealed) setRevealedCount(hiddenCount); setRevealed(!revealed); }}>
      <Icon name="ban" /><span aria-hidden="true">{banCount}</span>
    </button>
  );

  return (
    <section aria-label={tr('suggest.title')} className="suggestions-panel">
      {onBackToTips && <button type="button" className="tips-back" onClick={onBackToTips}><Icon name="prev" />{tr('tips.back')}</button>}
      <div className="toolbar">
        <ModeSwitch team={team} view={view} replacing={replacing} replaceIndex={replaceIndex}
          addDisabled={team.length >= 6} improveDisabled={team.length < 2 && !replacing}
          onAdd={() => chooseMode('add')} onImprove={() => chooseMode('improve')}
          onAll={() => { setScope('all'); onCancelReplace(); }} onTarget={index => onTarget?.(index)} />
        {search}
      </div>
      {!full && <ProblemBar problems={problems} looks={looks} value={problem} onChange={id => { setProblemId(id); setSelectedName(null); }} counts={counts}
        total={rankingResult.items.length} few={team.length < PROBLEMS_FROM} waiting={team.length >= 2 && !teamList} />}
      <p className="visually-hidden" aria-live="polite">{resultsText || (problem && counts ? tr(items.length === 1 ? 'prob.solversOne' : 'prob.solvers', { n: items.length }) : '')}</p>
      <p className="visually-hidden" aria-live="polite">{cursorText}</p>
      {!full && <ActiveFilters filters={filters} onChange={setFilters} />}
      {notes}
      <div className={`picker${!full ? ' has-detail' : ''}${sheetOpen && selected ? ' sheet-open' : ''}${sheetClosing ? ' sheet-closing' : ''}`} ref={pickerRef}
        style={listWidth ? { '--list-w': `${listWidth}px` } as CSSProperties : undefined}>
        <div className="picker-list" ref={pickerListRef}>
          {!full && items.length > 0 && (
            <div className="list-head" ref={headRef}>
              <h2 className="box-head">{tr('suggest.listHead', { n: items.length })}</h2>
              <SymbolLegend />
              {headFit > 0 && <span className="dbl-hint" {...hint(tr('suggest.keyHint'))}>{tr(view === 'add' ? 'suggest.dblHint.add' : 'suggest.dblHint.replace')}</span>}
              {banPill}
              {pager}
            </div>
          )}
          {body}
        </div>
        {/* Il dettaglio mostra sempre un candidato (quello aperto, se no il primo della pagina: il n°1 appena la lista
            c'è). Senza candidati resta lo scheletro: la pagina non si accorcia e non salta in alto; mentre la prima lista
            si calcola dice che arriva, non "scegli dalla lista" (la lista non c'è ancora) */}
        {!selected && !full && (
          <aside className={`detail detail-empty${stale || arriving ? ' is-loading' : ''}`} aria-hidden="true">
            <Icon name="search" />
            {/* Lista vuota per una ricerca o per i filtri: niente "scegli dalla lista", il rimedio sta nella lista */}
            <p>{tr(stale || arriving ? 'suggest.detailLoading' : filtering && items.length === 0 ? (isFiltering({ ...filters, query: '' }) ? 'suggest.detailNoMatch' : 'suggest.detailNoMatchSearch') : 'suggest.detailEmpty')}</p>
          </aside>
        )}
        {/* Tablet: il velo scuro sulla lista; toccarlo chiude la scheda (il CSS lo mostra solo lì) */}
        {selected && !full && sheetOpen && <div className="sheet-scrim" aria-hidden="true" onClick={closeSheet} />}
        {selected && !full && sheetOpen && (
          // Solo sul telefono e sul tablet (il CSS la nasconde altrove): torna alla lista
          <button type="button" className="sheet-back" onClick={onBackToTips ?? closeSheet}>
            <Icon name="prev" /> {tr(onBackToTips ? 'tips.back' : 'suggest.backToList')}
          </button>
        )}
        {selected && !full && (
          <SuggestionDetail
            key={selected.species}
            item={selected}
            rank={selectedRank}
            // Il team per cui il suggerimento è stato calcolato (gli indici dei membri si riferiscono a quello)
            team={deferred.team}
            replaceIndex={outOf(selected)}
            data={data}
            format={format}
            rating={rating}
            usage={emptyTeam ? usageOf(selected.species) : null}
            banMark={<><BanMark species={selected.species} format={format} /><ExclusiveMark species={battleName(selected.set)} format={format} /></>}
            actionLabel={actionLabelOf(selected)}
            onAction={() => act(selected)}
            onTune={tune && !stale && selected.teamGain && !selected.teamGain.rough ? () => { setSelectedName(selected.species); return tune(selected); } : undefined}
            teamCollapsed={teamCollapsed}
            tab={detailTab}
            onTab={setDetailTab}
            sheet={sheetModal}
          />
        )}
      </div>
    </section>
  );
}
