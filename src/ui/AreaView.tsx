import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { PROBLEM_CATEGORIES, type CoachProblem } from '../engine/coach';
import type { TeamAnalysis } from '../engine/analysis';
import { gradeFor, type TeamRating } from '../engine/rating';
import type { EngineData } from '../engine/data';
import { judgesRoles } from '../engine/formatRules';
import type { FormatId } from '../engine/format';
import type { TeamSet } from '../engine/sets';
import { useLang, useT } from '../i18n/react';
import { areaTabs, type AreaKey, type DetailTab, type KoFocus } from './AreaDetail';
import { viewLabelKey } from './AnalysisTabs';
import { AreaGuide } from './AreaGuide';
import { EffSwitch, PanelSwitch } from './effTag';
import { Icon } from './icons';
import { TipsLink } from './problems/TipsLink';
import { tipProblems, TipsView, type TipsInfo } from './problems/TipsView';
import { TipsGuide } from './problems/TipsGuide';
import { isThreat, MoreProblems, problemEntries, ProblemChip, type ProblemEntry } from './ProblemPill';
import { useFitCount } from './useFit';
import { tabStep } from './tabStep';
import { weighsLittle } from './lowAreas';
import { threatBand } from './meta/metaBands';

/** La scelta dell'interruttore Trick Room nella sessione del browser ("0" spento); senza scelta, o senza memoria, acceso. */
const ROOM_KEY = 'dreamdex.speedTrickRoom';
function readRoomPick(): boolean {
  try { return sessionStorage.getItem(ROOM_KEY) !== '0'; } catch { return true; }
}
function writeRoomPick(on: boolean) {
  try { sessionStorage.setItem(ROOM_KEY, on ? '1' : '0'); } catch { /* senza memoria vale finché la vista resta aperta */ }
}

/**
 * Un'area del voto sulla pagina (scheda di Analisi). In alto una testata sola: a sinistra la lettera del voto dell'area e
 * la sua parola (Ruoli e Bonus non ha un voto solo: niente), poi i problemi dell'area come pillole in una riga (quelli che
 * non stanno nel "+N"), a destra il selettore delle sottoschede (solo i nomi; con una sottoscheda sola non c'è) e il "?".
 * Ogni pillola mostra il problema intero nel tooltip (mouse e fuoco) ed è un pulsante che porta a quello di cui parla
 * (vedi AreaProblems). Offesa, Difesa e Meta con almeno un problema hanno in fondo la sottoscheda Consigli. Sotto, il dettaglio della sottoscheda scelta a tutta larghezza.
 */
export function AreaView({ rating, area, problems, team, analysis, roomy = false, early = false, picked: remembered, onPick, formatId, data, tips, initialFocus = null, onArea, onCollapseTeam }: {
  rating: TeamRating;
  area: AreaKey;
  problems: CoachProblem[];
  team: TeamSet[];
  analysis: TeamAnalysis;
  /** Team appena iniziato: i problemi non si guardano ancora, la testata lo dice. */
  early?: boolean;
  /** Squadra chiusa: più spazio per il contenuto. */
  roomy?: boolean;
  /** La sottoscheda scelta, tenuta da chi contiene la vista (così resta cambiando area); senza, la tiene la vista. */
  picked?: string | null;
  onPick?: (key: string) => void;
  /** Formato scelto, per la guida dell'Offesa. */
  formatId?: FormatId;
  /** I dati del motore: la scheda Meta ci calcola i ruoli dei membri. */
  data?: EngineData;
  /** I problemi del team, chi li risolve e dove portano i clic; senza, niente Consigli e le pillole portano solo al dettaglio. */
  tips?: TipsInfo;
  /** Il dettaglio da accendere all'apertura (una minaccia scelta nella Panoramica); poi la vista lo tiene da sé. */
  initialFocus?: KoFocus | null;
  /** Apre un'altra area dell'Analisi col suo dettaglio acceso (una minaccia del meta → la scheda Meta); senza, quelle pillole non portano lì. */
  onArea?: (area: AreaKey, focus: KoFocus) => void;
  /** Riduce il team (Meta: le strade che non ci stanno). */
  onCollapseTeam?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const id = useId();
  const [own, setOwn] = useState<string | null>(null);
  const picked = remembered !== undefined ? remembered : own;
  const setPickedRaw = (key: string) => (onPick ? onPick(key) : setOwn(key));
  // Il dettaglio evidenziato da una tessera della Generale: si spegne appena si sceglie un'altra sottoscheda
  const [focus, setFocus] = useState<KoFocus | null>(initialFocus);
  const setPicked = (key: string) => { setFocus(null); setPickedRaw(key); };
  // Un nuovo dettaglio chiesto da fuori con l'area già aperta (un link della barra sulla scheda Meta): ogni salto è un
  // oggetto nuovo, quindi anche la stessa minaccia di nuovo si riaccende
  // Una minaccia di Meta chiesta da fuori si apre in "Matchup" (la sottoscheda 'meta'), non sulla Generale (2026-12-03)
  useEffect(() => {
    if (!initialFocus) return;
    setFocus(initialFocus);
    if (initialFocus.kind === 'metaThreat') setPickedRaw('meta');
  }, [initialFocus]); // eslint-disable-line react-hooks/exhaustive-deps
  // `open`: le tessere della scheda Generale aprono la sottoscheda e le passano il focus (il pannello che le ospitava sparisce)
  const focusKey = useRef<string | null>(null);
  const open = (key: string) => { focusKey.current = key; setPicked(key); };
  const openFocus = (key: string, next: KoFocus) => { focusKey.current = key; setPickedRaw(key); setFocus(next); };
  // Un clic in qualunque punto spegne l'evidenziazione (anche fuori da "Mostra tutti"); il clic che l'ha accesa è già passato.
  // Non un tooltip, la riga della legenda (lì c'è "Mostra tutti") e la barra di scorrimento di un riquadro
  useEffect(() => {
    if (!focus) return;
    // Sulla barra di scorrimento: il clic cade sul riquadro che scorre, fuori dalla sua parte interna
    const onBar = (e: MouseEvent, el: Element) => el instanceof HTMLElement && el.clientWidth > 0
      && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
      && (e.offsetX > el.clientWidth || e.offsetY > el.clientHeight);
    const clear = (e: MouseEvent) => {
      const el = e.target as Element | null;
      // (nemmeno una pillola della testata: ne accende un'altra, o la stessa di nuovo)
      if (el?.closest?.('.cm-pages, .ftip, .rob-legend, .area-chip-item, .more-probs-menu') || (el && onBar(e, el))) return;
      setFocus(null);
    };
    const timer = window.setTimeout(() => document.addEventListener('click', clear), 0);
    return () => { window.clearTimeout(timer); document.removeEventListener('click', clear); };
  }, [focus]);
  // Interruttore dell'efficacia: uno per area, per Coverage tipi (spento all'inizio)
  const [effOnly, setEffOnly] = useState<Partial<Record<AreaKey, boolean>>>({});
  // Interruttore Trick Room della Velocità (solo con Trick Room nel team): acceso all'inizio, poi resta com'è stato messo
  // per la sessione, anche cambiando area (la vista si rimonta a ogni area: la scelta sta nella sessione del browser)
  const [trickRoom, setTrickRoomState] = useState(readRoomPick);
  const setTrickRoom = (on: boolean) => { setTrickRoomState(on); writeRoomPick(on); };
  // La guida ha la sua sezione: cambiarla non sposta la sottoscheda dietro (null = chiusa)
  const [guide, setGuide] = useState<string | null>(null);
  // Chi ha aperto la guida (il "?" o un link nel pannello): alla chiusura il focus torna lì
  const opener = useRef<HTMLElement | null>(null);
  const openGuide = (key: string) => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; setGuide(key); };
  // I Consigli dell'area (solo coi suoi problemi) e come aprirli su uno: dai fogli di Coverage tipi e da "Chi la ferma?"
  const advised = tips && team.length > 1 ? tipProblems(tips.problems, area) : [];
  const openTips = (id: string) => { tips!.onPick(area, id); focusKey.current = 'tips'; setPicked('tips'); };
  const tipsOf = (subject: string) => {
    const found = advised.find(p => p.subject === subject);
    return found && (() => openTips(found.id));
  };
  const views: DetailTab[] = areaTabs(rating, area, t, lang, { team, analysis, data, open, roomy, formatId, effOnly: !!effOnly[area], trickRoom, guide: openGuide, focus, openFocus, clearFocus: () => setFocus(null), tipsOf, stopThreat: advised.length ? species => tipsOf(species)?.() : undefined, collapseTeam: onCollapseTeam });
  // I Consigli restano anche risolto l'ultimo problema con Applica, finché non si cambia sottoscheda
  const solvedHere = tips?.done?.area === area;
  const tabs: DetailTab[] = (advised.length || solvedHere) && tips ? [...views, { key: 'tips', label: t('tips.tab'), value: advised.length, help: <TipsGuide />,
    describe: t(advised.length === 1 ? 'area.problems.one' : 'area.problems.many', { n: advised.length }), panel: <TipsView area={area} team={team} info={tips} rating={rating} data={data} onMatchup={species => openFocus('meta', { kind: 'metaThreat', species, open: true })} /> }] : views;
  // Dove porta una pillola della testata: una minaccia del meta alla scheda Meta su di lei; un tipo a Coverage tipi; il resto (Ruoli e
  // Bonus) da nessuna parte (null)
  const jumpOf = (p: CoachProblem): Jump | null => {
    if (area !== 'defense' && area !== 'strength') return null;
    const subject = p.subjects?.[0];
    if (!subject) return null;
    const side = area === 'defense' ? 'defense' as const : 'offense' as const;
    const tab = (key: string) => tabs.find(x => x.key === key);
    if (isThreat(p)) {
      return rating.breakthrough && onArea ? { key: 'meta', area: 'meta', place: t(viewLabelKey('meta')), focus: { kind: 'metaThreat', species: subject, open: true } } : null;
    }
    if (p.category !== 'defense' && p.category !== 'coverage') return null;
    const types = tab(area === 'defense' ? 'coverageTypes' : 'types');
    return types ? { key: types.key, place: types.label, focus: { kind: 'type', side, type: subject, open: true } } : null;
  };
  // Si parte dalla prima scheda (Generale), anche se la sottoscheda ricordata non c'è più (es. meta spento)
  const index = Math.max(0, picked === null ? 0 : tabs.findIndex(tab => tab.key === picked));
  const current = tabs[index];
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const helpButton = useRef<HTMLButtonElement>(null);
  // Il nome della scheda di Analisi (Bonus/Malus si chiama "Ruoli e Bonus")
  const title = t(viewLabelKey(area, !judgesRoles(rating.needs.rules)));
  // Con una sottoscheda sola (Velocità) il selettore non c'è e il "?" spiega l'area intera: porta il suo nome
  const single = tabs.length === 1;
  const helpLabel = t('area.guide.button', { tab: single ? title : current.label });
  // Il voto dell'area come lettera e parola (Ruoli e Bonus non ha un voto solo)
  const areaInfo = rating.areas.find(a => a.key === area);
  const value = area === 'bonusMalus' ? null : areaInfo?.value ?? null;
  const grade = value === null ? null : gradeFor(value, lang);
  // Bassa ma nel tipo del team pesa poco (team completo): la pillola gialla dice il perché, "Velocità bassa: in un Balance pesa poco"
  const lightText = (area === 'strength' || area === 'defense' || area === 'speed') && team.length >= 6 && weighsLittle(rating, area)
    ? t('area.low.lightOne', { list: title, type: t(`archetype.${rating.teamType}`) }) : null;
  // Meta: un problema è solo una minaccia Senza risposta (per fermarla si perdono due membri o più). Le difficili (sotto
  // 70) hanno una risposta: senza problemi la pillola non è verde ma lo dice, "10 minacce difficili, ognuna con una risposta"
  const hardThreats = area === 'meta' ? (rating.breakthrough?.rows ?? []).filter(row => threatBand(row) === 'hard').length : 0;
  const noAnswers = area === 'meta' ? (rating.breakthrough?.rows ?? []).filter(row => threatBand(row) === 'none').length : 0;
  const metaText = noAnswers > 0 ? [t('area.problems.metaNone', { n: noAnswers }), hardThreats > 0 ? t(hardThreats === 1 ? 'area.problems.metaHardShortOne' : 'area.problems.metaHardShort', { n: hardThreats }) : ''].filter(Boolean).join(' · ')
    : hardThreats > 0 ? t(hardThreats === 1 ? 'area.problems.metaHardOne' : 'area.problems.metaHardMany', { n: hardThreats }) : null;

  // Telefono: la sottoscheda aperta si porta in vista nel selettore, che lì scorre col dito (sul desktop non scorre: niente)
  useLayoutEffect(() => {
    const tab = buttons.current[index];
    const strip = tab?.parentElement;
    if (!tab || !strip || strip.scrollWidth <= strip.clientWidth) return;
    if (tab.offsetLeft < strip.scrollLeft || tab.offsetLeft + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = Math.max(0, tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2);
    }
  }, [index]);

  // Alla chiusura della guida il focus torna a chi l'ha aperta (di solito il "?" della testata)
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && guide === null) (opener.current?.isConnected ? opener.current : helpButton.current)?.focus();
    wasOpen.current = guide !== null;
  }, [guide]);

  // Dopo un'apertura da tessera il focus va alla sottoscheda scelta
  useEffect(() => {
    if (focusKey.current === null) return;
    buttons.current[tabs.findIndex(tab => tab.key === focusKey.current)]?.focus();
    focusKey.current = null;
  });

  // Frecce destra/sinistra (con giro), Home e End fra le sottostatistiche
  const onKey = (e: KeyboardEvent, i: number) => {
    const next = tabStep(e.key, i, tabs.length);
    if (next === null) return;
    e.preventDefault();
    setPicked(tabs[next].key);
    buttons.current[next]?.focus();
  };

  // Una scheda con `guideKey` apre la sezione di un'altra: la sua non si ripete (le sue pagine in più sì: i bonus e i
  // malus della scheda Bonus/Malus)
  const sections = tabs.filter(tab => tab.help).flatMap(tab => [...(tab.guideKey ? [] : [{
    key: tab.key,
    label: tab.guideLabel ?? (tab.key === 'general' ? t('area.guide.general') : tab.label),
    content: tab.help,
  }]), ...(tab.guidePages ?? [])]);

  return (
    <section className={`area-view area-view-${area}`} aria-label={title}>
      {/* Titolo per i lettori di schermo: sotto "Analisi" (h2) l'area, poi i titoli delle parti (h4) */}
      <h3 className="visually-hidden">{title}</h3>
      <div className="area-head">
        {grade && (
          <p className={`area-grade grade-${grade.grade}`}>
            <span className="area-grade-letter">{grade.grade}</span> <span className="area-grade-word">{grade.label}</span>
          </p>
        )}
        <AreaProblems area={title} problems={problems} onList={tips?.onList} link={!advised.length} low={early || grade?.grade === 'C' || grade?.grade === 'D' || hardThreats > 0 || noAnswers > 0} lowSerious={noAnswers > 0} lowKey={area === 'strength' ? 'offense' : area === 'defense' || area === 'speed' ? area : null}
          lowText={early ? t('area.problems.early') : metaText ?? lightText}
          jumpOf={jumpOf} onJump={jump => (jump.area ? onArea?.(jump.area, jump.focus) : openFocus(jump.key, jump.focus))} />
        {!single && (
          <div className="area-subs" role="tablist" aria-orientation="horizontal" aria-label={t('area.subtabs', { area: title })}>
            {tabs.map((tab, i) => (
              <button key={tab.key} ref={el => { buttons.current[i] = el; }} type="button" role="tab" id={`${id}-${tab.key}`}
                aria-selected={tab === current} aria-controls={`${id}-panel`} tabIndex={tab === current ? 0 : -1}
                aria-describedby={`${id}-${tab.key}-desc`}
                onClick={() => setPicked(tab.key)} onKeyDown={e => onKey(e, i)}>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        )}
        {/* Il valore di ogni sottoscheda non si scrive (la testata resta corta): ai lettori di schermo nella descrizione */}
        {!single && tabs.map(tab => <span key={tab.key} id={`${id}-${tab.key}-desc`} hidden>{tab.describe ?? tab.value ?? 'n/d'}</span>)}
        {current.help && (
          <button ref={helpButton} type="button" className="help-button area-help" aria-label={helpLabel}
            title={helpLabel} onClick={() => openGuide(current.guideKey ?? current.key)}>
            <Icon name="help" />
          </button>
        )}
      </div>
      {guide !== null && sections.length > 0 && (
        <AreaGuide title={t('area.guide.title', { area: title })} sections={sections} current={guide}
          onCurrent={setGuide} onClose={() => setGuide(null)} className={`area-guide-${area}`} />
      )}
      <div className="area-panel ad-panel" role="tabpanel" id={`${id}-panel`}
        aria-labelledby={single ? undefined : `${id}-${current.key}`} aria-label={single ? title : undefined}>
        {/* L'interruttore dell'efficacia, in alto a sinistra sulla riga della legenda, solo sulle sottoschede con l'etichetta
            nelle caselle (a carte, telefono e tablet, in cima al pannello in ogni sottoscheda) */}
        {current.effSide && (
          <span className="panel-switch">
            <EffSwitch side={current.effSide} on={!!effOnly[area]} onChange={on => setEffOnly(s => ({ ...s, [area]: on }))} />
          </span>
        )}
        {/* Nello stesso posto, nella Velocità con Trick Room nel team: le barre in Trick Room (i lenti muovono prima) */}
        {!current.effSide && !!current.roomBy?.length && (
          <span className="panel-switch">
            <PanelSwitch tone="room" on={trickRoom} onChange={setTrickRoom}
              label={`${t('sdetail.room.switch')} · ${current.roomBy.join(', ')}`} title={t('sdetail.room.title')} />
          </span>
        )}
        {/* Offesa, Difesa, Velocità e Meta non hanno titoli nelle loro schede: per i lettori di schermo la sottoscheda aperta (h4),
            sotto l'area (h3); Ruoli e Bonus hanno già i loro (le fasce, Sul voto) */}
        {(area === 'strength' || area === 'defense' || area === 'speed' || area === 'meta') && <h4 className="visually-hidden">{current.label}</h4>}
        {current.panel}
      </div>
    </section>
  );
}

/** Dove porta una pillola: la sottoscheda (o un'altra area, `area`), il suo nome e il dettaglio da accendere. */
type Jump = { key: string; place: string; focus: KoFocus; area?: AreaKey };

/**
 * I problemi dell'area nella testata, come pillole in una riga sola: prima i
 * gravi, poi l'ordine delle categorie; quelli che non stanno nel "+N". Senza problemi una pillola verde "Nessun problema".
 * Una pillola porta a quello di cui parla (`jumpOf`: la scheda Meta sulla minaccia, Coverage tipi sul tipo); dove non
 * porta da nessuna parte (Ruoli e Bonus) apre la lista dei Pokémon che lo risolvono. Il "+N" apre la tendina delle pillole
 * nascoste, ognuna con lo stesso salto. Nelle aree senza Consigli, in fondo alla riga il link "Trova chi lo risolve".
 */
function AreaProblems({ area, problems, onList, link, low = false, lowSerious = false, lowKey = null, lowText = null, jumpOf, onJump }: {
  area: string; problems: CoachProblem[]; 
  /** Apre la lista dei Pokémon che risolvono un problema; `link`: anche col link in fondo alla riga (le aree senza Consigli). */
  onList?: (id: string) => void; link: boolean;
  /** Voto C o D: senza problemi la pillola non è verde (il voto è basso per la media, non per un buco). */
  low?: boolean;
  /** La pillola parla di minacce senza risposta: rossa. */
  lowSerious?: boolean;
  /** Le parole della pillola gialla per l'area (Offesa, Difesa, Velocità); le altre la frase comune. */
  lowKey?: 'offense' | 'defense' | 'speed' | null;
  /** Le parole della pillola gialla quando l'area pesa poco nel tipo del team (il perché, al posto di "in media"). */
  lowText?: string | null;
  jumpOf: (problem: CoachProblem) => Jump | null;
  onJump: (jump: Jump) => void;
}) {
  const t = useT();
  const lang = useLang();
  const sorted = [...problems].sort((a, b) => Number(b.severity === 'serious') - Number(a.severity === 'serious')
    || PROBLEM_CATEGORIES.indexOf(a.category) - PROBLEM_CATEGORIES.indexOf(b.category));
  const entries = problemEntries(sorted);
  const listRef = useRef<HTMLUListElement>(null);
  const fit = useFitCount(listRef, entries.length, `${lang}|${entries.map(e => `${e.problem.key}|${e.problem.text}|${e.role ?? ''}`).join('#')}`);
  const hidden = entries.slice(fit);
  // Il salto di ogni pillola; chi non parla di una scheda (Ruoli e Bonus) apre la lista di chi lo risolve
  const listOf = ({ problem, role }: ProblemEntry) => onList!(role ? `role:${role}` : problem.key);
  const actionOf = (entry: ProblemEntry): { run: () => void; place: string } | null => {
    const jump = jumpOf(entry.problem);
    if (jump) return { run: () => onJump(jump), place: jump.place };
    return onList ? { run: () => listOf(entry), place: t('prob.place') } : null;
  };
  return (
    <div className="area-probs">
      <ul ref={listRef} className="area-chips" aria-label={t('analysis.areaProblems', { area })}>
        {entries.length === 0 ? (
          low
            ? <li><span className={`area-chip low${lowSerious ? ' serious' : lowText ? ' calm' : ''}`}>{lowText ?? t(lowKey ? `area.problems.lowAverage.${lowKey}` : 'area.problems.lowAverage')}</span></li>
            : <li><span className="area-chip good"><Icon name="check" />{t('area.problems.clear')}</span></li>
        ) : entries.slice(0, fit).map(entry => {
          const action = actionOf(entry);
          return (
            <ProblemChip key={`${entry.problem.key}|${entry.role ?? ''}`} entry={entry}
              onOpen={action?.run} go={action?.place} />
          );
        })}
        {hidden.length > 0 && (
          <MoreProblems hidden={hidden} onPick={entry => actionOf(entry)?.run()} placeOf={entry => actionOf(entry)?.place ?? null} />
        )}
      </ul>
      {entries.length > 0 && onList && link && <TipsLink className="area-tips" label={t('tips.find')} onClick={() => listOf(entries[0])} />}
    </div>
  );
}
