import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { analyzeTeam } from './engine/analysis';
import { coachTeam, type Coaching } from './engine/coach';
import type { RankedCandidate } from './engine/candidateRanking';
import { shownProblems } from './engine/problems';
import { rateTeam } from './engine/rating';
import type { EngineData } from './engine/data';
import { DEFAULT_MEMORY, readChoice, withMultipleMegas } from './engine/formatChoice';
import { battleName } from './engine/dex';
import { exportShowdown, importShowdown } from './engine/sets';
import { formatLabel, teraAllowed } from './engine/formats';
import { DoneToast, UndoToast } from './ui/UndoToast';
import { takeSharedTeam } from './share';
import { AnalysisPanel } from './ui/AnalysisPanel';
import { MetaTab } from './ui/meta/MetaTab';
import { GradeBadge } from './ui/RatingPanel';
import { blockedReason } from './engine/legalTeam';
import type { AnalysisView } from './ui/analysisView';
import type { KoFocus } from './ui/AreaDetail';
import { clearCurrentSaved, currentSavedName, SavedPlateName, SavedTeams } from './ui/SavedTeams';
import { ShowdownPanel } from './ui/ShowdownPanel';
import { SuggestionsPanel, type CandidateFocus } from './ui/SuggestionsPanel';
import { ListsPanel } from './ui/ListsPanel';
import { TeamPanel } from './ui/TeamPanel';
import { Rail } from './ui/Rail';
import { Icon } from './ui/icons';
import { TabPanel, Tabs, type TabId } from './ui/Tabs';
import { freeName, loadBorrowedTeam, loadSavedTeams, loadSession, loadTab, notifyLocalReplaced, saveBorrowedTeam, saveTab, saveTeams, type SavedTeam } from './storage';
import { SettingsDialog } from './ui/SettingsDialog';
import { AuthDialog, type AuthView } from './account/AuthDialog';
import type { SignIn } from './account/AuthDialog';
import { forgetBack, rememberBack, takeBack, type Wanted } from './account/back';
import { OtherAccountDialog } from './account/OtherAccountDialog';
import { takeAccountLink } from './account/link';
import { initAccount, onAccountDeleted, resendEmail, useAccount } from './account/store';
import { CreditsDialog } from './ui/CreditsDialog';
import { FeedbackDialog } from './ui/FeedbackDialog';
import { t, type Lang, type MessageKey } from './i18n';
import { metaBoard } from './engine/metaBoard';
import { LangProvider } from './i18n/react';
import { RulesContext } from './ui/rulesContext';
import { formatRules } from './engine/formatRules';
import { useDismissMenus } from './ui/useDismissMenus';
import { TouchTips } from './ui/TouchTips';
import { TipHost } from './ui/MoveTip';
import { useTips } from './ui/useRanking';
import { DETAIL_SHEET } from './ui/useBackClose';
import { useMediaQuery } from './ui/useMediaQuery';
import { usePairMeta } from './app/usePairMeta';
import { EeveeMoment } from './ui/EeveeMoment';
import { AutoBand } from './ui/AutoBand';
import { useFormatChoice, useLang, usePalette } from './app/useSettings';
import { useBooted, useLists, useSourceData } from './app/useEngineData';
import { useTeamLayout, useWorkspaceHeight } from './app/useTeamLayout';
import { teamEdits, useTeamState } from './app/teamEdits';
import { railTabs } from './app/railTabs';
import { lazyPage } from './ui/lazyPage';
import { closeTrainer, notifyRoute, useTrainerRoute } from './trainer/route';
import { choiceFor, entryName, type Entry } from './community/entries';
import type { CommunityRequest } from './community/CommunityTab';
import type { Note } from './community/teamActions';
import { closeTeamLink, teamFromPath, useTeamRoute } from './community/route';
import { monKey } from './engine/monKey';
import { NoticesDialog } from './notices/NoticesDialog';
import { useNotices } from './notices/useNotices';

/** Si scarica la prima volta che la si apre: non pesa sull'avvio. */
const CommunityTab = lazyPage(() => import('./community/CommunityTab').then(m => m.CommunityTab), 'community.loading');
const TrainerPage = lazyPage(() => import('./trainer/TrainerPage').then(m => m.TrainerPage), 'trainer.loading');

/** Quanto deve restare fermo il team prima che i Consigli si preparino da chiusi (solo sul computer). */
const TIPS_EARLY_MS = 3000;
/** Mentre il voto si calcola: niente problemi (la riga Da sistemare resta vuota un attimo). */
const COACHING_WAIT: Coaching = { verdict: '', teamType: null, strengths: [], problems: [] };

interface AppProps {
  /** Dati della fonte iniziale (National Dex OU). */
  data: EngineData;
  /** Carica i dati di un'altra fonte quando si cambia formato. */
  loadSource?: (source: string) => Promise<EngineData>;
  /** Dove salvare la sessione (team e formato). Senza, si parte sempre da zero. */
  storage?: Storage;
  /** Lingua iniziale; senza, quella salvata o l'inglese. */
  initialLang?: Lang;
  /** Carica i nomi italiani del gioco: chiamato solo passando all'italiano, una volta. */
  loadNames?: () => Promise<void>;
}

/** Il salto alla colonna principale per chi usa la tastiera: prende il fuoco solo per il salto. */
function skipToMain(main: HTMLElement | null) {
  // Non resta focalizzabile: un clic nel vuoto chiuderebbe l'editor
  if (!main) return;
  main.tabIndex = -1;
  main.focus();
  main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
}

export function App({ data: initialData, loadSource, storage, initialLang, loadNames }: AppProps) {
  const [lang, changeLang] = useLang(storage, initialLang, loadNames);
  // I menu a tendina aperti si chiudono con un clic fuori o con Esc
  useDismissMenus();
  const [session] = useState(() => (storage ? loadSession(storage) : null));
  // Un link con un team (#t=...) vince sulla sessione salvata; quella resta recuperabile con Annulla
  const [shared] = useState(takeSharedTeam);
  const { choice, setChoice, format, memory } = useFormatChoice(storage, shared?.choice ?? session?.choice ?? DEFAULT_MEMORY.competitive);
  const [palette, changePalette] = usePalette(storage, format);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // L'account: la finestra Accedi | Registrati (e cosa mostra), e la domanda sui dati di un altro account
  const [authView, setAuthView] = useState<AuthView | null>(null);
  const { askOther } = useAccount();
  // Cosa si voleva fare quando si è chiesto l'accesso, e cosa riprendere adesso che si è entrati (lo fa la pagina aperta)
  const asked = useRef<Wanted | null>(null);
  const [wanted, setWanted] = useState<Wanted | null>(null);
  const wantedTaken = useCallback(() => setWanted(null), []);
  const closeAuth = useCallback(() => setAuthView(null), []);
  const notices = useNotices();
  const [noticesOpen, setNoticesOpen] = useState(false);
  const closeNotices = useCallback(() => {
    setNoticesOpen(false);
    document.querySelector<HTMLElement>('.rail-bell')?.focus();
  }, []);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const closeCredits = useCallback(() => setCreditsOpen(false), []);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const closeFeedback = useCallback(() => setFeedbackOpen(false), []);
  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    document.querySelector<HTMLElement>('.rail-settings')?.focus();
  }, []);
  const { loaded, loading } = useSourceData(initialData, format, loadSource);
  const { lists, userLists, changeLists, listUndo, setListUndo, undoLists } = useLists(storage, format);
  // Le schede Analisi, Meta e Liste si montano la prima volta che le si apre, poi restano (nascoste non si disegnano
  // all'avvio, e prima di aprirle non si ridisegnano a ogni modifica del team)
  const [listsOpened, setListsOpened] = useState(false);
  const [analysisOpened, setAnalysisOpened] = useState(false);
  const [metaOpened, setMetaOpened] = useState(false);
  const [communityOpened, setCommunityOpened] = useState(false);
  const booted = useBooted();
  // Senza meta (single player): voto, analisi, coach e suggerimenti ignorano l'uso nel formato
  // Il formato scelto entra nei dati: alcune regole del voto cambiano col formato (Ubers)
  // Il voto e l'analisi non dipendono dalle liste: cambiandole non si ricalcolano (solo i suggerimenti le usano)
  const rated = useMemo(() => ({ ...loaded, formatId: format.formatId, format, ...(format.meta ? {} : { ignoreMeta: true }),
    ...(format.allowMultipleMegas ? { allowMultipleMegas: true } : {}), ...(format.game ? { game: format.game } : {}) }),
    [loaded, format]);
  const data = useMemo(() => ({ ...rated, userLists }), [rated, userLists]);
  const teamState = useTeamState(storage, choice, shared, session);
  const { teamLoad, initialTeam, team, replaceIndex, setReplaceIndex, undo, setUndo, done, setDone } = teamState;
  // All'avvio: l'account (solo se qui qualcuno era entrato, o se si torna da un link dell'email, da Google o Discord)
  useEffect(() => {
    if (!storage) return;
    const link = takeAccountLink();
    initAccount(link !== null);
    // Di nuovo dov'era prima di andare a entrare, e a quello che stava per fare
    const back = link?.back ? takeBack() : null;
    if (back) {
      setTabState(back.tab);
      if (back.path !== '/') { history.replaceState(history.state, '', back.path); notifyRoute(); }
      asked.current = back.wanted;
      if (!link?.view) setWanted(back.wanted);
    }
    if (link?.view) setAuthView(link.view.kind === 'signIn' ? { ...link.view, why: back?.wanted?.kind } : link.view);
    if (link?.toast) setDone({ id: Date.now(), kind: 'account', text: link.toast.text, ok: link.toast.ok });
  }, [storage, setDone]);
  // Cosa mostra Analisi: la Panoramica o un'area del voto (il riquadro Voto apre le aree)
  const [analysisView, setAnalysisView] = useState<AnalysisView>('overview');
  // Dalla scheda Meta all'Analisi: la sua scheda Meta su quella minaccia;
  // `nonce` ripete anche la stessa richiesta
  const [analysisJump, setAnalysisJump] = useState<{ view: AnalysisView; sub?: string; focus: KoFocus; nonce: number } | null>(null);
  // Scheda aperta sotto il team: col team vuoto si parte dai Pokémon, poi vale l'ultima scelta
  const [tab, setTabState] = useState<TabId>(() => (teamFromPath(location.pathname) !== null ? 'community' : null) ?? (initialTeam.length && storage ? loadTab(storage) : null) ?? 'pokemon');
  const setTab = (next: TabId) => {
    setTabState(next);
    if (storage) saveTab(next, storage);
  };
  // Il membro aperto nell'editor: l'editor prende il posto della sezione finché resta aperto
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const editingOpen = editingIndex !== null;
  // Telefono e tablet piccolo: niente tasto, il team si riduce scorrendo la pagina e torna grande in cima (useAutoCollapse)
  const bandControl = useRef<(() => void) | null>(null);
  // Senza meta la scheda Meta è spenta: si resta sull'Analisi
  const metaOn = !data.ignoreMeta && !!data.stats;
  const shownTab: TabId = tab === 'meta' && !metaOn ? 'analysis' : tab;
  const { collapsed, sectionsCollapsed, toggleCollapsed, autoBand, phone, tabletSide, tabletUpright } = useTeamLayout(storage, shownTab, editingOpen);
  const collapseTeam = () => { if (!collapsed) toggleCollapsed(); };
  const [closeSignal, setCloseSignal] = useState(0);
  // Completa team aperto: il magenta della pagina si spegne, resta solo quello del pannello (un'azione principale per volta)
  const [fillOpen, setFillOpen] = useState(false);
  // La pagina non scorre: aprire una sezione basta a mostrarla (e chiude l'editor)
  // La scheda Pokémon aperta dall'Analisi su un problema: c'è il ritorno, finché non si va altrove
  const [fromTips, setFromTips] = useState(false);
  const openTab = (next: TabId) => { if (next !== 'community') closeTeamLink(); setTab(next); setCloseSignal(n => n + 1); setFromTips(false); };
  // Dalla barra delle sezioni (e dal voto): sul telefono la sezione si apre dall'inizio, col team ridotto
  // La scheda Trainer aperta (/trainer/<nome>): null = nessuna
  const trainer = useTrainerRoute();
  // Una sezione della barra chiude anche la scheda Trainer, se aperta
  const navTo = (next: TabId) => { closeTrainer(); bandControl.current?.(); openTab(next); };
  // Un team pubblicato aperto dal suo indirizzo (/team/<codice>), anche con Indietro: si va nella Community
  const teamCode = useTeamRoute();
  const openTabRef = useRef(openTab);
  openTabRef.current = openTab;
  useEffect(() => { if (teamCode !== null) openTabRef.current('community'); }, [teamCode]);
  // Da Completa team: la Community coi team da torneo che hanno questi Pokémon
  const [communityRequest, setCommunityRequest] = useState<CommunityRequest | null>(null);
  const openCommunity = (section: CommunityRequest['section'], mons: string[]) => {
    closeTeamLink();
    setCommunityRequest(now => ({ section, mons, nonce: (now?.nonce ?? 0) + 1 }));
    openTab('community');
  };
  // Account eliminato: la sua scheda Trainer non c'è più, si torna alla scheda Pokémon
  const navToRef = useRef(navTo);
  navToRef.current = navTo;
  useEffect(() => onAccountDeleted(() => navToRef.current('pokemon')), []);
  const mainRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  useWorkspaceHeight(mainRef, workspaceRef);
  // Slot vuoto cliccato: scheda Pokémon in modalità Aggiungi, con il cursore nella ricerca
  const [searchRequest, setSearchRequest] = useState(0);
  const startAdd = () => {
    setReplaceIndex(null);
    setSearchRequest(n => n + 1);
    openTab('pokemon');
  };
  /** Scegliere chi sostituire (dal coach o da una carta) porta alla scheda Pokémon, dove ci sono i candidati. */
  const startReplace = (index: number | null) => {
    setReplaceIndex(index);
    if (index !== null) openTab('pokemon');
  };
  // Un problema scelto nell'Analisi: la lista tiene chi lo risolve, sul candidato cliccato se c'è. Col team incompleto prima
  // le aggiunte; se nessuna lo risolve, i cambi
  const [candidateFocus, setCandidateFocus] = useState<CandidateFocus | undefined>(undefined);
  // Tornando all'Analisi il fuoco va sulla riga da cui si era partiti
  const tipsFrom = useRef<HTMLElement | null>(null);
  const openProblem = (problem: string, candidate?: RankedCandidate) => {
    const adds = team.length < 6 && (!tips || !!(tips.adds ? tips.adds[problem] : tips.solvers[problem]?.some(item => item.replaces === undefined)));
    const mode = (candidate ? candidate.replaces === undefined : adds) ? 'add' : 'all';
    tipsFrom.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setReplaceIndex(null);
    openTab('pokemon');
    setCandidateFocus(current => ({ species: candidate ? battleName(candidate.set) : null, mode, problem, nonce: (current?.nonce ?? 0) + 1 }));
    setFromTips(true);
  };
  const backToTips = () => {
    setReplaceIndex(null);
    openTab('analysis');
    requestAnimationFrame(() => (tipsFrom.current?.isConnected ? tipsFrom.current : document.getElementById('tips-main'))?.focus({ preventScroll: true }));
  };
  // Il Meta del doppio e il primo voto in sottofondo: finché non arrivano, il voto aspetta (la pagina non si ferma)
  const pairMeta = usePairMeta(team, rated, lang, booted);
  const analysis = useMemo(() => (booted && !pairMeta.first ? analyzeTeam(team, rated) : null), [booted, pairMeta.first, team, rated]);
  const ratingWaits = pairMeta.waiting(team, rated);
  // pairMeta.tick: è arrivato quello che si aspettava, il voto si rifà
  const rating = useMemo(() => (booted && !ratingWaits ? rateTeam(team, rated, lang) : null), [booted, ratingWaits, team, rated, lang, pairMeta.tick]);
  /** Il voto del team non c'è ancora: si sta calcolando (al primo disegno, vedi useBooted, e col Meta del doppio in sottofondo). */
  const grading = (!booted && team.length > 0) || ratingWaits;
  // Il coach prova gli scambi per ogni membro (un decimo di secondo): si aggiorna subito dopo il team, senza bloccarlo
  const coachInput = useMemo(() => ({ team, format, data, lang }), [team, format, data, lang]);
  const coachSource = useDeferredValue(coachInput);
  // Team vuoto: niente aree da mostrare, Analisi torna alla Panoramica
  useEffect(() => { if (team.length === 0) setAnalysisView('overview'); }, [team.length]);
  const coachWaits = pairMeta.waiting(coachSource.team, coachSource.data);
  const coaching = useMemo(() => (booted && !coachWaits ? coachTeam(coachSource.team, coachSource.format, coachSource.data, coachSource.lang) : COACHING_WAIT), [booted, coachWaits, coachSource, pairMeta.tick]);

  // Contatori delle schede: i problemi del coach; sotto Meta l'uso medio del team (la scheda è solo informativa)
  const listProblems = useMemo(() => (coaching === COACHING_WAIT ? null : shownProblems(coaching.problems, coachSource.team.length)), [coaching, coachSource]);
  const ruleProblems = coaching.problems.filter(p => p.category === 'rules');
  const metaAverage = metaOn ? metaBoard(data.stats, team).average : null;
  if (shownTab === 'lists' && !listsOpened) setListsOpened(true);
  if (shownTab === 'analysis' && !analysisOpened) setAnalysisOpened(true);
  if (shownTab === 'meta' && !metaOpened) setMetaOpened(true);
  if (shownTab === 'community' && !communityOpened) setCommunityOpened(true);
  // I Consigli sono lenti: solo con la loro sottoscheda aperta, dopo che si è disegnata
  const [tipsShown, setTipsShown] = useState(false);
  const tipsOpen = shownTab === 'analysis' && tipsShown;
  // Sul computer (mouse) si preparano anche da chiusi (2026-12-15, utente): col team fermo da TIPS_EARLY_MS, coi voti in coda
  // dietro la lista dei candidati (sono in gran parte gli stessi); aprendoli sono già pronti. Sul telefono no (batteria)
  const desktop = useMediaQuery('(hover: hover) and (pointer: fine)');
  const [stillSource, setStillSource] = useState<typeof coachSource | null>(null);
  useEffect(() => {
    if (!desktop || !booted) return;
    const timer = setTimeout(() => setStillSource(coachSource), TIPS_EARLY_MS);
    return () => clearTimeout(timer);
  }, [desktop, booted, coachSource]);
  const tipsEarly = desktop && stillSource === coachSource && !!listProblems?.length;
  const tipsOn = booted && !coachWaits && coachSource.team.length >= 2 && (tipsOpen || tipsEarly);
  // Consigli di un team precedente: non si mostrano, si dice che si stanno calcolando
  const tips = useTips(tipsOn ? coachSource : null, !tipsOpen);

  const edits = teamEdits(teamState, { format, data, lang, rating, choice, setChoice });
  const { changeTeam } = teamState;
  const { addSet, replaceAt } = edits;
  const blocked = blockedReason(team, format.formatId);
  /**
   * "Usa questo team" dalla scheda di un Trainer o dalla Community (`note`: l'avviso). Il team attivo va prima in Team salvati
   * ("<nome> (prima di <Trainer>)") solo se è lavoro proprio: non se è già salvato, né se è un team preso da qui e mai toccato.
   * Annulla riporta tutto com'era, copia compresa.
   */
  const useTrainerTeam = (text: string, rawChoice: unknown, trainerName: string, note: MessageKey = 'trainer.used') => {
    const next = importShowdown(text, lang).sets.slice(0, 6);
    if (!next.length) return;
    const before = exportShowdown(team);
    const borrowed = loadBorrowedTeam(storage);
    const list = loadSavedTeams(storage);
    let copy: string | null = null;
    if (team.length && before !== borrowed && !list.some(saved => saved.text === before)) {
      const name = freeName(t(lang, 'trainer.usedName', { team: currentSavedName() ?? 'Team', name: trainerName }), list);
      if (saveTeams([...list, { name, text: before, choice }], storage, list)) { copy = name; notifyLocalReplaced(); }
    }
    const restoreName = clearCurrentSaved();
    saveBorrowedTeam(exportShowdown(next), storage);
    edits.loadTeam(next, {
      kind: 'loadSaved', from: trainerName, say: note, more: copy ? 'trainer.usedSaved' : undefined,
      onUndo: () => {
        restoreName();
        saveBorrowedTeam(borrowed, storage);
        const now = loadSavedTeams(storage);
        if (copy && saveTeams(now.filter(saved => saved.name !== copy || saved.text !== before), storage, now)) notifyLocalReplaced();
      },
    }, readChoice(rawChoice));
    if (trainer !== null) closeTrainer();
    // A team vuoto non c'è niente da riavere: solo l'avviso
    if (!team.length) setDone({ id: Date.now(), kind: 'account', text: note, values: { name: trainerName }, ok: true });
    else setDone(null);
  };
  const askSignIn: SignIn = next => { asked.current = next ?? null; setWanted(null); setAuthView({ kind: 'signIn', why: next?.kind }); };
  /** Quello che si può fare subito quando qualcosa non va: rimandare l'email da confermare, rientrare. */
  const fixOf = (text: MessageKey): { label: MessageKey; run: () => void } | undefined => {
    if (text === 'account.err.signedOut') return { label: 'account.tabSignIn', run: () => askSignIn() };
    if (text === 'community.unverified') return { label: 'account.resend', run: () => void resendEmail().then(() => showNote('account.confirmSent', true), () => showNote('community.failed', false)) };
    return undefined;
  };
  /** L'avviso delle pagine Trainer e Community. */
  const showNote: Note = (text, ok, values, undo) => setDone({ id: Date.now(), kind: 'account', text, ok, values, undo, action: fixOf(text) });
  const small = useMediaQuery(DETAIL_SHEET);
  const useCommunityTeam = (entry: Entry) => {
    useTrainerTeam(entry.text, entry.choice, entryName(entry, (key, values) => t(lang, key, values)), 'community.used');
    // Su telefono e tablet nella Community il team non si vede: si va a vederlo
    if (small) openTab('pokemon');
  };
  /** Il team che si sta usando, per pubblicarlo anche se non è salvato (il nome: quello del team salvato da cui viene). */
  const inUse = (): SavedTeam | null => (team.length ? { name: currentSavedName() ?? t(lang, 'community.inUseName'), text: exportShowdown(team), choice } : null);
  // Le regole del formato per la carta del tooltip (la lista dei ruoli del set)
  const shownRules = useMemo(() => formatRules(data.formatId), [data.formatId]);
  const tabs = railTabs({ lang, team, replaceIndex, problems: listProblems ?? [], rating, grading, metaOn, metaAverage, userLists,
    editing: editingIndex !== null ? team[editingIndex] : undefined, shownTab });
  return (
    <LangProvider lang={lang}>
    <RulesContext.Provider value={shownRules}>
    <div className="app">
      {/* Per chi usa la tastiera: il primo Tab mostra questo link, che salta la barra laterale */}
      <a className="skip-link" href="#main-content" onClick={e => { e.preventDefault(); skipToMain(mainRef.current); }}>{t(lang, 'app.skipToContent')}</a>
      <Rail choice={choice} memory={memory} onPick={setChoice} team={team} meta={data.stats?.meta ?? null} lang={lang}
        onSettings={() => setSettingsOpen(true)}
        onSignIn={() => askSignIn()}
        notices={{ unread: notices.unread + notices.unreadNews, onOpen: () => setNoticesOpen(true) }}
        onCredits={() => setCreditsOpen(true)}
        onFeedback={() => setFeedbackOpen(true)}
        tabs={<Tabs orientation="vertical" active={trainer === null ? shownTab : null} onChange={navTo} tabs={tabs} />} />
      {/* Con la scheda Trainer aperta il resto della .main resta montato ma nascosto (trainer.css): tornando, tutto è come prima */}
      <div className={`main${trainer !== null ? ' tr-on' : ''}`} ref={mainRef} id="main-content">
      {trainer !== null && <TrainerPage key={trainer} name={trainer} onUseTeam={useTrainerTeam} onSignIn={askSignIn} onNote={showNote} data={initialData} loadSource={loadSource} inUse={inUse} onBuild={() => navTo('pokemon')} wanted={wanted} onWanted={wantedTaken} />}
      {loading && <p className="banner info">{t(lang, 'app.loading')}</p>}
      {!loading && !data.stats && (
        <div className="banner with-eevee" role="alert">
          <EeveeMoment pose="down" />
          <p>{t(lang, 'app.noData', { format: formatLabel(format, lang) })} <code>npm run fetch-data</code> {t(lang, 'app.noDataAfter')}</p>
        </div>
      )}
      {/* Tablet in verticale: in Meta e Liste il team non c'è (Meta ha già "Il tuo team", Liste non lo usa).
          Telefono: il team si vede solo nella scheda Pokémon (in Analisi, Meta e Liste i membri sono già nelle loro tabelle e il
          voto nella barra in basso); resta montato e torna quando si apre l'editor o Completa team */}
      <AutoBand phone={autoBand} collapsed={collapsed} control={bandControl} off={!editingOpen && !fillOpen && ((phone && shownTab !== 'pokemon') || (tabletUpright && (shownTab === 'meta' || shownTab === 'lists' || shownTab === 'community')))}>{collapsed => (<>
        <TeamPanel team={team} format={format} data={data}
          grade={rating && !blocked ? { letter: rating.grade, overall: rating.overall, illegal: ruleProblems.length > 0 } : null}
          io={<ShowdownPanel team={team} format={format} choice={choice} tera={teraAllowed(format)} onExport={edits.exportTeam} onImport={(next, again) => edits.loadTeam(next, { kind: 'import', from: '' }, undefined, again)} />}
          saved={<SavedTeams team={team} choice={choice} onLoad={(saved, savedChoice, name) => edits.loadTeam(saved, { kind: 'loadSaved', from: name }, savedChoice)} />}
          plateName={<SavedPlateName team={team} />}
          onChange={changeTeam} onAdd={addSet} onReplace={startReplace} onRemove={edits.removeAt} onDropSet={(i, set) => (i === null ? addSet(set) : replaceAt(i, set))} onPaste={edits.pasteAt} onSetChange={edits.setChangeAt} onTipApply={edits.applyTip} onBulk={edits.bulk} onAddClick={startAdd}
          onOpenChange={setEditingIndex} closeSignal={closeSignal} collapsed={collapsed} onFillOpenChange={setFillOpen} onFindTeams={() => openCommunity('cup', [...new Set(team.map(monKey))])}
          onAllowMultipleMegas={() => setChoice(withMultipleMegas)} />
        <GradeBadge rating={rating} grading={grading} blocked={blocked} ruleIssues={ruleProblems.map(p => p.text)}
          illegalCount={new Set(ruleProblems.map(p => p.subjects?.[0] ?? p.key)).size}
          illegalNames={[...new Set(ruleProblems.flatMap(p => p.subjects ?? []))]} formatName={formatLabel(format, lang)}
          incomplete={team.length < 6} members={team.length} teamType={coaching.teamType?.archetype ?? null} collapsed={collapsed} foldReset={`${tab}|${analysisView}`} onOpen={area => { navTo('analysis'); setAnalysisView(area); }} />
        {/* Niente freccia mentre l'editor è aperto: lì il team ha una posizione fissa */}
        {!editingOpen && !autoBand && !tabletSide && <button type="button" className="band-toggle" aria-expanded={!collapsed} onClick={toggleCollapsed}
          aria-label={t(lang, collapsed ? 'team.expand' : 'team.collapse')} title={t(lang, collapsed ? 'team.expand' : 'team.collapse')}>
          <Icon name={collapsed ? 'next' : 'prev'} />
        </button>}
      </>)}</AutoBand>
      <div className={`workspace${editingOpen ? ' editing' : ''}${fillOpen ? ' fill-open' : ''}`} ref={workspaceRef}>
      <main className="tab-body">
        <TabPanel id="pokemon" active={shownTab}>
          <SuggestionsPanel
            team={team}
            format={format}
            data={data}
            rating={rating}
            replaceIndex={replaceIndex}
            onAdd={addSet}
            onReplaceWith={replaceAt}
            onCancelReplace={() => setReplaceIndex(null)}
            focus={candidateFocus}
            problems={listProblems}
            onBackToTips={fromTips ? backToTips : undefined}
            onTarget={setReplaceIndex}
            focusSearch={searchRequest}
            teamCollapsed={sectionsCollapsed}
          />
        </TabPanel>
        <TabPanel id="analysis" active={shownTab}>
          {analysisOpened && analysis && <AnalysisPanel team={team} analysis={analysis} data={data} rating={rating} coaching={coaching} tips={tips} onTips={setTipsShown} onList={openProblem} onMove={edits.applyMove} view={analysisView} onView={setAnalysisView}
            jump={analysisJump}
            teamLoad={teamLoad} ready={coachSource === coachInput && !coachWaits} waiting={ratingWaits} onAdd={startAdd}
            onCollapseTeam={collapseTeam} teamCollapsed={sectionsCollapsed} />}
        </TabPanel>
        <TabPanel id="meta" active={shownTab}>
          {metaOpened && booted && <MetaTab team={team} data={rated} rating={rating}
            onMetaThreat={species => {
              setAnalysisJump(j => ({ view: 'meta', focus: { kind: 'metaThreat', species, open: true }, nonce: (j?.nonce ?? 0) + 1 }));
              setTab('analysis');
            }}
            onCollapseTeam={collapseTeam} teamCollapsed={sectionsCollapsed} />}
        </TabPanel>
        <TabPanel id="lists" active={shownTab}>
          {listsOpened && <ListsPanel lists={lists} format={format} data={data} onChange={changeLists} />}
        </TabPanel>
        <TabPanel id="community" active={shownTab}>
          {communityOpened && <CommunityTab active={shownTab === 'community'} team={team} format={format} data={initialData} loadSource={loadSource} request={communityRequest} onUse={useCommunityTeam}
            inUse={inUse} onBuild={() => navTo('pokemon')} wanted={trainer === null ? wanted : null} onWanted={wantedTaken}
            onSignIn={askSignIn}
            onNote={showNote} />}
        </TabPanel>
      </main>
      </div>
      </div>
      {settingsOpen && <SettingsDialog palette={palette} onPaletteChange={changePalette} lang={lang} onLangChange={changeLang}
        onSignIn={() => { setSettingsOpen(false); askSignIn(); }}
        onCredits={() => { setSettingsOpen(false); setCreditsOpen(true); }}
        onFeedback={() => { setSettingsOpen(false); setFeedbackOpen(true); }} onClose={closeSettings} />}
      {authView && <AuthDialog initial={authView} onClose={closeAuth} onSignedIn={() => { forgetBack(); setWanted(asked.current); }}
        onLeave={() => rememberBack({ path: location.pathname, tab: shownTab, wanted: asked.current })} onPrivacy={() => window.open('/privacy', '_blank', 'noopener')} />}
      {askOther && <OtherAccountDialog />}
      {noticesOpen && <NoticesDialog box={notices} onSignIn={() => { setNoticesOpen(false); askSignIn(); }} onClose={closeNotices} />}
      {creditsOpen && <CreditsDialog onClose={closeCredits} />}
      {feedbackOpen && <FeedbackDialog team={team} choice={choice} onClose={closeFeedback} />}
      <TouchTips />
      {/* Il tooltip delle mosse: uno per tutta l'app, su ogni pillola o campo con data-move-tip */}
      <TipHost />
      {/* Il team copiato per Showdown: sta dove sta l'avviso di Annulla, che intanto aspetta (torna quando questo si chiude) */}
      {done && <DoneToast note={done} onClose={() => setDone(null)} />}
      {!done && listUndo && listUndo.after === lists && (
        <UndoToast action={{ id: listUndo.id, ...listUndo.undo }} onClose={() => setListUndo(null)} onUndo={undoLists} />
      )}
      {!done && undo && undo.after === team && (
        <UndoToast action={undo} docked={editingOpen} onClose={() => setUndo(null)} onUndo={edits.undoTeam} />
      )}
    </div>
    </RulesContext.Provider>
    </LangProvider>
  );
}
