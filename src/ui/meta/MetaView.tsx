import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { duelLog, LOST_FREE, memberRoles, openingOf, type BreakRoute, type BreakRow, type BreakStep, type ThreatRoles } from '../../engine/breakthrough';
import type { EngineData } from '../../engine/data';
import { metaPairs } from '../../engine/metaPairs';
import { pairPlayLog } from '../../engine/pairBreak';
import { battleAbility, battleSpecies, getMove, toID } from '../../engine/dex';
import type { TeamRating } from '../../engine/rating';
import type { TeamSet } from '../../engine/sets';
import { signed, type Lang } from '../../i18n';
import { gameName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import { AnalysisSheet } from '../AnalysisSheet';
import type { AreaContext, T } from '../AreaDetail';
import { useMemberTip } from '../MemberCard';
import { hint } from '../MoveTip';
import { Sprite } from '../Sprite';
import { BattleScreen, type Change, type PlanBefore } from './BattleScreen';
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { TOUCH_QUERY } from '../TouchTips';
import { Icon } from '../icons';
import { shownOptions, useLine, type ShownKind } from './openings';
import { PlanList, PlanPlus, plusId, type PlanItem } from './PlanMenu';
import { anonSacrifice, cap, closerWho, elide, lostNames, lostWho, roleHint, roleName, threatCost, threatLevel } from './roleText';
import { threatBand } from './metaBands';
import { pairPick } from '../../engine/pairBreak';
import { PairBoard } from './PairBoard';
import { ThreatBanner } from './ThreatBanner';
import { RouteBoard, type RouteEntry, type RouteVariant } from './RouteBoard';
import { watchSize } from '../watchSize';

/**
 * I ruoli dei membri contro ogni minaccia (stesso ordine di `rating.breakthrough.rows`): calcolati solo qui, quando si
 * apre la scheda Meta, mai dentro il voto; il motore li tiene in memoria per team.
 */
export function useMemberRoles(team: TeamSet[], data: EngineData | undefined): ThreatRoles[] | null {
  return useMemo(() => (data ? memberRoles(team, data) : null), [team, data]);
}

/** I membri del team in fila, per la chiave della parte giocata: cambiato il team, il membro scelto si azzera. */
const teamKeyOf = (team: TeamSet[]) => team.map(set => set.species).join(',');

/** Il segno del malus "Senza risposta" di una minaccia (i punti persi, es. 4), o null se non lo dà. */
const malusOf = (rating: TeamRating, species: string) =>
  rating.penalty.items.find(item => item.key === `unanswered:meta:${species}`)?.points ?? null;

/**
 * La scheda Meta (bozza B): a sinistra le minacce della prova di sfondamento dalla peggiore (a pari punteggio l'ordine del
 * meta), a destra la minaccia scelta: testata, la giocata migliore passo per passo e i membri del team col loro ruolo.
 * La lista si usa con le frecce (la scelta segue il fuoco; useRoving no: qui è una colonna sola e le frecce scelgono); all'apertura è scelta la prima, o quella di `ctx.focus`.
 */
export function MetaView({ rating, ctx }: { rating: TeamRating; ctx: AreaContext }) {
  const t = useT();
  const rows = rating.breakthrough?.rows ?? [];
  const roles = useMemberRoles(ctx.team, ctx.data);
  // Dalla peggiore; a pari punteggio l'ordine del meta (sort stabile)
  const sorted = useMemo(() => rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.score - b.row.score), [rows]);
  const asked = ctx.focus?.kind === 'metaThreat' ? ctx.focus.species : null;
  const [picked, setPicked] = useState<string | null>(asked);
  // Si segue l'oggetto del focus, non il nome: la stessa minaccia chiesta di nuovo dopo una scelta a mano torna scelta
  useEffect(() => { if (asked) setPicked(asked); }, [ctx.focus]); // eslint-disable-line react-hooks/exhaustive-deps
  // Telefono e tablet (sotto i 1100 px): solo la lista, il dettaglio in una pagina (tutto schermo sul telefono, da destra
  // sul tablet, come il profilo Meta). Anche il tablet in orizzontale (2026-12-04, utente: "renderei telefono e tablet
  // simili"): accanto alla colonna del team lista e dettaglio affiancati erano troppo stretti, il verdetto andava a pezzi
  const narrow = useMediaQuery(FLIP_TABLES_QUERY);
  // La carta del set della minaccia passando sulla sua riga (2026-12-02, utente): di lato, così non copre la lista
  const setTip = useMemberTip(500, '.ma-item', true);
  const [sheet, setSheet] = useState<string | null>(null);
  // Una minaccia aperta da un link con `open`: sullo schermo stretto si apre anche il suo foglio
  useEffect(() => {
    if (narrow && ctx.focus?.kind === 'metaThreat' && ctx.focus.open) setSheet(ctx.focus.species);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  // La minaccia scelta resta anche quando il team cambia (si cerca per nome, come id: come la barra); se non c'è più, la prima
  const same = (a: string, b: string | null) => b !== null && toID(a) === toID(b);
  const current = sorted.find(x => same(x.row.species, picked)) ?? sorted[0];
  const list = useRef<HTMLDivElement>(null);
  const narrowList = useRef<HTMLUListElement>(null);
  // La scelta resta in vista nella lista (anche aperta da un link su una minaccia in fondo)
  useLayoutEffect(() => {
    const el = list.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [current?.row.species, list]);
  // Lista a una colonna (pattern listbox): frecce su e giù, Home e End spostano la scelta e il fuoco; un posto solo nel Tab
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!current || e.altKey || e.ctrlKey || e.metaKey) return;
    const at = sorted.indexOf(current);
    const next = e.key === 'ArrowDown' ? Math.min(sorted.length - 1, at + 1) : e.key === 'ArrowUp' ? Math.max(0, at - 1)
      : e.key === 'Home' ? 0 : e.key === 'End' ? sorted.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    setPicked(sorted[next].row.species);
    list.current?.querySelectorAll<HTMLElement>('[role="option"]')[next]?.focus();
  };
  if (!current) return <p className="ma-empty">{t('meta.off')}</p>;
  const label = (row: BreakRow) => threatLabel(rating, row, t);
  const itemBody = (row: BreakRow) => <ThreatItem rating={rating} row={row} data={ctx.data} bind={narrow ? undefined : setTip.bind} />;

  if (narrow) {
    const openAt = sheet === null ? -1 : sorted.findIndex(x => same(x.row.species, sheet));
    const open = openAt < 0 ? null : sorted[openAt];
    // ‹ › nella barra: la minaccia vicina senza chiudere la pagina
    const step = (d: number) => { const next = sorted[openAt + d]; if (next) { setPicked(next.row.species); setSheet(next.row.species); } };
    const nav = (
      <span className="an-sheet-nav">
        <button type="button" aria-label={t('meta.prevThreat')} aria-disabled={openAt <= 0 || undefined} onClick={() => step(-1)}><Icon name="prev" /></button>
        <button type="button" aria-label={t('meta.nextThreat')} aria-disabled={openAt >= sorted.length - 1 || undefined} onClick={() => step(1)}><Icon name="next" /></button>
      </span>
    );
    // Chiuso il foglio, il fuoco torna alla riga che l'ha aperto
    const close = () => {
      const at = sorted.findIndex(x => same(x.row.species, sheet));
      setSheet(null);
      narrowList.current?.querySelectorAll<HTMLElement>('button.ma-item')[at]?.focus();
    };
    return (
      <div className="ma-narrow">
        <div className="ma-list-head" aria-hidden="true"><span>{t('meta.listHeadN', { n: sorted.length })}</span><span>{t('meta.listScore')}</span></div>
        <ul ref={narrowList} className="ma-list ma-list-narrow" aria-label={t('meta.threats')}>
          {sorted.map(({ row }) => (
            <li key={row.species}>
              <button type="button" className="ma-item" aria-haspopup="dialog" aria-label={label(row)}
                onClick={() => { setPicked(row.species); setSheet(row.species); }}>
                {itemBody(row)}
              </button>
            </li>
          ))}
        </ul>
        {open && (
          <AnalysisSheet title={rowName(open.row)} onClose={close} className="ma-sheet" back={t('meta.backThreats')} nav={nav}>
            <ThreatBody key={`${open.row.species}|${teamKeyOf(ctx.team)}`} row={open.row} roles={roles?.[open.index] ?? null} team={ctx.team} data={ctx.data} heading="h4" stacked sheet onStop={ctx.stopThreat}
              lead={<div className="ma-top"><BannerMons row={open.row} data={ctx.data} /></div>} score={<ThreatLine rating={rating} row={open.row} />} />
          </AnalysisSheet>
        )}
      </div>
    );
  }

  return (
    <div className={`ma-frame${sorted.some(x => x.row.pair?.partner) ? ' pairs' : ''}`}>
      {/* Sopra la lista cosa vuol dire il numero (2026-12-03, critique: un 52 rosso senza spiegazione) */}
      <div className="ma-side">
      <div className="ma-list-head" aria-hidden="true"><span>{t('meta.listHeadN', { n: sorted.length })}</span><span>{t('meta.listScore')}</span></div>
      <div ref={list} className="ma-list" role="listbox" aria-label={t('meta.threats')} onKeyDown={onKey}>
        {sorted.map(({ row }) => {
          const on = row === current.row;
          return (
            <div key={row.species} role="option" aria-selected={on} tabIndex={on ? 0 : -1} className={`ma-item${on ? ' on' : ''}`}
              aria-label={label(row)} onClick={() => setPicked(row.species)} onFocus={() => setPicked(row.species)}
              onMouseEnter={setTip.bind(row.set).onMouseEnter} onMouseLeave={setTip.close}>
              {itemBody(row)}
            </div>
          );
        })}
      </div>
      </div>
      <ThreatDetail rating={rating} row={current.row} roles={roles?.[current.index] ?? null} team={ctx.team} data={ctx.data} onStop={ctx.stopThreat}
        roomy={!!ctx.roomy} onCollapseTeam={ctx.collapseTeam} />
      {setTip.tip}
    </div>
  );
}

/** Il nome della riga per i lettori di schermo: nome, punteggio e il malus se c'è. */
export function threatLabel(rating: TeamRating, row: BreakRow, t: ReturnType<typeof useT>): string {
  const malus = malusOf(rating, row.species);
  return [t('meta.threatName', { name: rowName(row), score: Math.round(row.score) }), threatLevel(row, t).text,
    malus !== null ? t('meta.malus', { name: t('catalog.unanswered.name'), points: signed(-malus) }) : ''].filter(Boolean).join(', ');
}

/**
 * Il contenuto di una riga della lista (Matchup e Consigli del Meta): sprite, nome, malus, punteggio col colore della sua
 * fascia. `bind`: passando sul Pokémon si apre la carta del suo set.
 */
export function ThreatItem({ rating, row, data, bind, note }: { note?: string; rating: TeamRating; row: BreakRow; data?: EngineData; bind?: ReturnType<typeof useMemberTip>['bind'] }) {
  const t = useT();
  const malus = malusOf(rating, row.species);
  const level = threatLevel(row, t);
  // Doppio (2026-12-26, utente): la coppia, coi nomi uno sotto l'altro; passando su uno dei due si apre il suo set
  const mate = mateOf(row, data);
  const tipOn = (set?: TeamSet | null) => (set && bind ? { onMouseEnter: bind(set).onMouseEnter } : {});
  const own = tipOn(row.set), his = tipOn(mate?.set);
  return (
    <>
      {mate ? <>
        <span className="ma-duo">
          <span {...own}><Sprite species={row.set.species} item={row.set.item} size={40} /></span>
          <span {...his}><Sprite species={mate.set?.species ?? mate.species} item={mate.set?.item} size={40} /></span>
        </span>
        <span className="ma-duo-names"><span className="ma-item-name" {...own}>{row.species}</span><span className="ma-item-name" {...his}>{mate.species}</span>{note && <small className="ma-item-note">{note}</small>}</span>
      </> : <>
        <Sprite species={row.set.species} item={row.set.item} size={40} />
        <span className="ma-item-name">{row.species}{note && <small className="ma-item-note">{note}</small>}</span>
      </>}
      {malus !== null && <span className="ma-malus" aria-hidden="true">{signed(-malus)}</span>}
      <span className={`ma-score tone-${scoreTone(malus !== null, level.tone)}`} aria-hidden="true">{Math.round(row.score)}</span>
    </>
  );
}

/**
 * Quanto costa fermarla, detto come in Matchup (2026-12-28, critique: per Kingambit una diceva "perdi Garchomp", l'altra "più
 * di 1 membro"): nel singolo i nomi di chi cade nella strada migliore. Nel doppio, dove i nomi non ci stanno, il numero a
 * parole intere: "più di 1 membro", mai "1,3 membri".
 */
function tipCost(row: BreakRow, roles: ThreatRoles | null, t: T, lang: Lang): string {
  if (row.pair) {
    if (!pairPick(row.pair.pairs).first) return t('meta.pairs.none');
  } else {
    const last = row.steps[row.steps.length - 1];
    if (last?.result !== 'closes' && last?.result !== 'stops') return t('meta.banner.none');
    const names = lostNames(row.steps, !!row.steps[0].anon || anonSacrifice(row.steps, roles?.roles ?? null), t);
    if (names.length) return t('tips.costWho', { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(names) });
    return t(row.lost <= LOST_FREE ? 'meta.free' : 'tips.costHp');
  }
  const lost = Math.round(row.lost * 10) / 10, whole = Math.floor(lost);
  return lost > whole && row.lost > LOST_FREE ? (whole < 1 ? t('tips.costPart') : t(whole === 1 ? 'tips.costOverOne' : 'tips.costOver', { n: whole })) : cap(threatCost(row, t, lang));
}

/**
 * Il banner di Matchup da solo, per i Consigli del Meta: stesso posto e stesse misure (2026-12-28, utente). Cambia solo
 * quello che dice accanto al nome (quanto costa fermarla) e il pulsante, che riporta a Matchup sulla stessa minaccia.
 */
export function ThreatHead({ rating, row, team, data, onMatchup }: { rating: TeamRating; row: BreakRow; team: TeamSet[]; data?: EngineData; onMatchup?: (species: string) => void }) {
  const t = useT();
  const lang = useLang();
  const touch = useMediaQuery(TOUCH_QUERY);
  // La versione del foglio dove anche Matchup si apre in un foglio
  const sheet = useMediaQuery(FLIP_TABLES_QUERY);
  const roles = useMemberRoles(team, data)?.[rating.breakthrough?.rows.indexOf(row) ?? -1] ?? null;
  const cost = tipCost(row, roles, t, lang);
  const band = threatBand(row);
  return (
    <div className={`rc-board${sheet ? ' in-sheet' : ''}`}>
      {sheet && <h5 className="visually-hidden">{rowName(row)}</h5>}
      <ThreatBanner row={row} sheet={sheet} lead={<div className="ma-top"><BannerMons row={row} data={data} hover={!touch} /></div>} score={<ThreatLine rating={rating} row={row} />}
        level={t(`meta.level.${band === 'easy' ? 'free' : band}`)} levelTone={band === 'none' ? 'bad' : threatLevel(row, t).tone ?? 'plain'}
        sum={cls => <div className={cls}><b>{cost}</b></div>}
        stop={onMatchup && (() => onMatchup(row.species))} stopLabel={t('tips.matchup')} />
      {/* Computer stretto: nel banner la frase non ci sta (come in Matchup), va sotto */}
      {!sheet && <p className="tips-cost">{cost}</p>}
    </div>
  );
}

/**
 * Il colore del punteggio di una minaccia: la sua fascia (2026-12-04, utente: nella lista solo i colori ai numeri, niente
 * parole). Verde Facile, giallo Difficile, rosso Senza risposta, neutro Gestibile.
 */
function scoreTone(unanswered: boolean, level: 'good' | 'warn' | 'bad' | null): 'bad' | 'good' | 'warn' | 'plain' {
  return unanswered || level === 'bad' ? 'bad' : level ?? 'plain';
}

/** La riga del punteggio: /100 e il segno del malus. Quanto costa fermarla lo dice il piano accanto. */
function ThreatLine({ rating, row }: { rating: TeamRating; row: BreakRow }) {
  const t = useT();
  const malus = malusOf(rating, row.species);
  const malusText = malus === null ? '' : t('meta.malus', { name: t('catalog.unanswered.name'), points: signed(-malus) });
  const score = Math.round(row.score);
  const tone = scoreTone(malus !== null, threatLevel(row, t).tone);
  return (
    <span className="ma-top-line">
      <span className={`ma-score ma-top-score tone-${tone}`}>{score}<span className="ma-of">/100</span></span>
      {malus !== null && (
        <span className="ma-malus" {...hint(malusText)}>
          <span aria-hidden="true">{t('meta.malusShort', { points: signed(-malus) })}</span><span className="visually-hidden">{malusText}</span>
        </span>
      )}
    </span>
  );
}

/** Il compagno con cui gioca la minaccia (doppio) e il suo set; null nel singolo o se gioca da sola. */
interface Mate { species: string; set: TeamSet | null }
function mateOf(row: BreakRow, data?: EngineData): Mate | null {
  const species = row.pair?.partner;
  if (!species) return null;
  return { species, set: (data && metaPairs(data).find(p => p.threat.species === row.set.species)?.partner) ?? null };
}
/** Il nome della riga: la minaccia, in doppio la coppia. */
const rowName = (row: BreakRow) => (row.pair?.partner ? `${row.species} + ${row.pair.partner}` : row.species);

/** Gli sprite del banner: la minaccia e, in doppio, il compagno sopra in basso a destra (2026-12-26, utente). */
function BannerMons({ row, data, hover }: { row: BreakRow; data?: EngineData; hover?: boolean }) {
  const mate = mateOf(row, data);
  const first = <ThreatMon species={row.species} set={row.set} size={64} hover={hover} />;
  if (!mate) return first;
  return (
    <span className="ma-duo">
      {first}
      {mate.set ? <ThreatMon species={mate.species} set={mate.set} size={64} hover={hover} /> : <Sprite species={mate.species} size={64} />}
    </span>
  );
}

/**
 * Lo sprite della minaccia che, toccato o cliccato, apre di lato la carta del suo set (2026-12-04, utente: la riga del set
 * nella pagina schiacciava tutto). Col mouse la carta si apre anche passando sopra (`hover`). Si chiude toccando fuori,
 * con Esc o toccando di nuovo lo sprite.
 */
function ThreatMon({ species, set, size, hover = false }: { species: string; set: TeamSet; size: number; hover?: boolean }) {
  const t = useT();
  const tip = useMemberTip(hover ? 300 : 0, undefined, true);
  const btn = useRef<HTMLButtonElement>(null);
  const open = !!tip.tip;
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!btn.current?.contains(e.target as Node) && !(e.target as Element).closest?.('.ftip')) tip.close(); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); tip.close(); } };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
  }, [open, tip]);
  const bound = tip.bind(set);
  return (
    <>
      <button ref={btn} type="button" className="ma-top-mon" aria-expanded={open} aria-label={t('meta.setOf', { name: species })}
        {...(hover ? { onMouseEnter: bound.onMouseEnter, onMouseLeave: bound.onMouseLeave } : {})}
        onClick={e => (open ? tip.close() : bound.onMouseEnter(e))}>
        <Sprite species={set.species} item={set.item} size={size} />
      </button>
      {tip.tip}
    </>
  );
}

/** Il set della minaccia in una riga di testo (il fumetto del suo nome): strumento, abilità, mosse. */
function setText(row: BreakRow, lang: Lang): string {
  const ability = battleAbility(row.set) || row.set.ability;
  const moves = row.set.moves.filter(Boolean).map(m => gameName('move', getMove(m)?.name ?? m, lang));
  return [row.set.item ? gameName('item', row.set.item, lang) : '', ability ? gameName('ability', ability, lang) : '', moves.join(', ')].filter(Boolean).join(' · ');
}

/** Sotto questa larghezza il dettaglio mostra i passi in fila (come il telefono) invece delle carte affiancate. */
const STACK_UNDER = 640;

/** La minaccia scelta (desktop): testata, il piano coi turni al centro, gli altri membri. */
function ThreatDetail({ rating, row, roles, team, data, onStop, roomy = false, onCollapseTeam }: { rating: TeamRating; row: BreakRow; roles: ThreatRoles | null; team: TeamSet[]; data?: EngineData; onStop?: (species: string) => void; roomy?: boolean; onCollapseTeam?: () => void }) {
  const lang = useLang();
  const name = row.species;
  // Il set della minaccia: la sua carta dallo sprite (ThreatMon), per chi legge lo schermo in una riga
  const touch = useMediaQuery(TOUCH_QUERY);
  // Dettaglio stretto (tablet in orizzontale, 2026-12-02): i passi in fila, ognuno coi suoi turni, come sul telefono
  const box = useRef<HTMLElement>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setStacked(el.clientWidth > 0 && el.clientWidth < STACK_UNDER);
    return watchSize(el, measure);
  }, []);
  return (
    <section ref={box} className={`ma-detail${stacked ? ' stacked' : ''}`} aria-label={name}>
      {/* La chiave: cambiando minaccia o team il membro scelto si azzera (è un posto nel team). Il set della minaccia sta
          nel fumetto del suo nome (2026-12-01, mockup piano E) */}
      <ThreatBody key={`${row.species}|${teamKeyOf(team)}`} row={row} roles={roles} team={team} data={data} heading="h6" stacked={stacked} onStop={onStop} roomy={roomy} onCollapseTeam={onCollapseTeam}
        lead={<div className="ma-top"><BannerMons row={row} data={data} hover={!touch} /><span className="ma-top-name visually-hidden">{name}</span><span className="visually-hidden ma-top-set">{setText(row, lang)}</span></div>}
        score={<ThreatLine rating={rating} row={row} />} />
    </section>
  );
}

/**
 * Il piano contro la minaccia (2026-12-01, mockup piano E): nel dettaglio del desktop (titoli h6) e nel foglio del
 * telefono (h4). Dall'alto: quanto costa e con quanta vita resta chi la chiude, le carte del piano e i turni; in fondo chi
 * non mandare. Le alternative (2026-12-02, utente, mockup B) stanno nel "+N" sulle carte: sulla prima chi entra prima
 * (pivot, chip damage, un membro qualsiasi…), sull'ultima chi la chiude (la strada di un altro membro, quella che conta
 * nel voto). Passandoci sopra il piano si vede subito, e quello che cambia si colora: verde se va meglio, rosso se peggio.
 */
function ThreatBody({ row, roles, team, data, heading: H, lead, score, stacked = false, sheet = false, onStop, roomy = false, onCollapseTeam }: {
  row: BreakRow; roles: ThreatRoles | null; team: TeamSet[]; data?: EngineData; heading: 'h4' | 'h6'; lead?: ReactNode;
  /** Il punteggio della minaccia (col malus), grande nel riquadro del verdetto. */
  score?: ReactNode;
  /** I passi in fila, ognuno coi suoi turni sotto (pagina del telefono e del tablet, dettaglio stretto). */
  stacked?: boolean;
  /** Nel foglio della minaccia (telefono e tablet): le schede delle strade come sul computer, versione foglio. */
  sheet?: boolean;
  /** Il set della minaccia in chip sotto il titolo (sulla pagina e col dito; col mouse sta nel fumetto del nome). */
  /** "Chi la ferma?" (2026-12-04): il pulsante in fondo al verdetto delle minacce difficili o senza risposta. */
  onStop?: (species: string) => void;
  /** Team già ridotto (le schede delle strade vanno a pagine) e come ridurlo ("+N strade"). */
  roomy?: boolean;
  onCollapseTeam?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const name = row.species;
  // Il piano scelto: il posto nel team di chi la chiude (null: la giocata migliore) e chi entra prima
  const [choice, setChoice] = useState<Choice>({ pick: null, kind: null });
  // Il piano guardato nella tendina (anteprima) e la tendina aperta
  const [peek, setPeek] = useState<Choice | null>(null);
  const [menu, setMenu] = useState<'open' | 'close' | null>(null);
  const baseId = useId();
  // Il piano di prima, dopo una scelta: i cambi restano colorati finché non si riapre una tendina
  const [prev, setPrev] = useState<Choice | null>(null);
  const [said, setSaid] = useState('');
  // Doppio: il diario di una coppia per la finestra dei turni (stabile finché non cambiano team, dati o minaccia)
  const turnsOf = useCallback((partner: string | null, a: number, b: number) => (data ? pairPlayLog(team, data, row.species, partner, a, b) : null), [team, data, row.species]);
  // La carta del set di chi non mandare (2026-12-02, utente: a tutti i Pokémon presenti)
  // La strada di ogni membro, per posto nel team (`route.member` è il posto fra i membri conosciuti, come `roles.roles`)
  const routeOf = new Map<number, BreakRoute>();
  // Doppio (2026-12-06): due contro due, senza ruoli; `route.member` è il posto fra i membri conosciuti
  const pairMode = !!row.pair;
  const knownSlots = pairMode ? team.flatMap((set, slot) => (battleSpecies(set) ? [slot] : [])) : [];
  for (const route of row.routes) {
    const slot = pairMode ? knownSlots[route.member] : roles?.roles[route.member]?.slot;
    if (slot !== undefined) routeOf.set(slot, route);
  }
  /** Il piano di una scelta: i passi, quanti membri perdi, chi entra prima (le alternative di chi la chiude). */
  const planOf = (c: Choice) => {
    // Doppio: il voto della riga mescola due nostre coppie: il costo è quello della coppia mostrata
    const route = c.pick === null ? (pairMode ? row.routes[0] : undefined) : routeOf.get(c.pick);
    const baseSteps = route?.steps ?? row.steps;
    const closerName = baseSteps[baseSteps.length - 1]?.species;
    const closerRoute = route ?? row.routes.find(r => r.species === closerName && Math.abs(r.lost - row.lost) < 1e-6);
    const shown = roles && closerRoute?.options ? shownOptions(closerRoute.options, roles.roles) : [];
    const chosen = c.kind ? shown.find(o => o.kind === c.kind) : undefined;
    const base = roles && baseSteps.length ? shownOptions([{ kind: openingOf(baseSteps), lost: route?.lost ?? row.lost, steps: baseSteps }], roles.roles)[0] : undefined;
    const steps = chosen?.option.steps ?? baseSteps;
    const anon = !!steps[0]?.anon || anonSacrifice(steps, roles?.roles ?? null);
    return { route, shown, current: chosen ?? base, steps, anon, lost: chosen?.option.lost ?? route?.lost ?? row.lost };
  };
  const plan = planOf(choice);
  const look = peek ? planOf(peek) : plan;
  const before = peek ? plan : prev ? planOf(prev) : null;
  const { steps, anon, lost } = look;
  // Dove sta ogni membro nel team (la sprite col suo strumento: le mega)
  const setOf = useCallback((species: string) => {
    if (pairMode) return team.find(set => (battleSpecies(set)?.name ?? set.species) === species);
    const slot = roles?.roles.find(r => r.species === species)?.slot;
    return slot === undefined ? undefined : team[slot];
  }, [roles, team, pairMode]);
  const title = look.route ? t('meta.route', { name: look.route.species }) : t('meta.play');
  const roleRow = (species: string) => roles?.roles.find(r => r.species === species);
  // Il ruolo e la frase d'uso di ogni passo di un piano, sulla sua carta
  const chapterOf = (list: BreakStep[], isAnon: boolean) => (k: number) => {
    const member = isAnon && k === 0 ? undefined : roleRow(list[k].species);
    if (!member || !roles) return {};
    const use = useLine(member, list, roles.roles, duelLog, t);
    // Nel piano nessuno è "da non mandare": chi la chiude la finisce dopo gli altri (In coppia), chi cade si sacrifica
    const closes = list[k].result === 'closes' || list[k].result === 'stops';
    const role = use.role === 'avoid' ? (closes ? 'inPlay' : 'any') : use.role;
    const text = use.role === 'avoid' && closes ? t('meta.use.inPlay') : use.text;
    const label = role === 'any' ? t('meta.opt.any') : roleName(role, t);
    // Chi nel piano cade ma da solo la batte (2026-12-02, utente): "Check possibile", e nel fumetto quando
    const { onHit, free } = member.facts;
    const could = list[k].result === 'ko' && (member.role === 'check' || member.role === 'counter' || member.role === 'revenge')
      && ((!onHit.dies && onHit.kills) || (!free.dies && free.kills));
    const maybe = could ? (
      <span className="ma-role ma-maybe" {...hint(elide(!onHit.dies && onHit.kills
        ? t('meta.maybe.hit', { hp: Math.round(onHit.hp * 100) }) : t('meta.maybe.free', { hp: Math.round(free.hp * 100) })))}>
        {t('meta.maybe', { role: roleName(member.role, t) })}
      </span>
    ) : null;
    return {
      use: text, role, note: maybe,
      tag: (change: Change | null) => <span className={`ma-role role-${role}${change ? ` chg ${change}` : ''}`} {...roleHint(role, t)}>{label}</span>,
    };
  };
  const chapter = chapterOf(steps, anon);
  // Chi la chiude e con quanta vita
  const closerOf = (list: BreakStep[]) => {
    const last = list[list.length - 1];
    return last && (last.result === 'closes' || last.result === 'stops') ? last : undefined;
  };
  const last = closerOf(steps);
  // Il piano guardato rispetto a quello di prima: meno membri persi è meglio; a pari membri, più vita a chi la chiude
  const lostChange = (a: number, b: number): Change | null => (Math.abs(a - b) < 0.05 ? null : a < b ? 'better' : 'worse');
  const hpChange = (a?: BreakStep, b?: BreakStep): Change | null => {
    const x = Math.round((a?.hp ?? 0) * 100), y = Math.round((b?.hp ?? 0) * 100);
    return x === y ? null : x > y ? 'better' : 'worse';
  };
  const wasLast = before ? closerOf(before.steps) : undefined;
  const costChange = before ? lostChange(lost, before.lost) : null;
  const leftChange = before ? hpChange(last, wasLast) : null;
  const was: PlanBefore | null = before && before.steps !== steps
    ? { steps: before.steps, chapter: chapterOf(before.steps, before.anon), tone: costChange ?? leftChange ?? 'same' } : null;
  const chg = (c: Change | null) => (was && c ? `chg ${c}` : undefined);
  const costLine = lostWho(steps, lost, anon, t, lang);
  const leftLine = last ? elide(closerWho(last, t)) : '';
  // Il verdetto (2026-12-03, utente): il punteggio, la frase del piano coi nomi colorati (chi perdi in rosso, chi la chiude
  // in verde, i colori delle carte), la fascia della Generale e le altre strade. Sul computer una riga sola accanto al nome
  // (2026-12-03, utente: il riquadro grande schiacciava i turni), nella pagina un riquadro basso
  const lostList = lost > LOST_FREE ? lostNames(steps, anon, t) : [];
  const [loseHead, loseTail] = t('meta.loseWho', { names: '\u0000' }).split('\u0000');
  const listParts = new Intl.ListFormat(lang, { type: 'conjunction' }).formatToParts(lostList);
  const closerName = last && leftLine.startsWith(last.species) ? last.species : '';
  const band = threatBand(row);
  const others = row.routes.length - 1;
  // "Chi la ferma?" (2026-12-04, utente, mockup 1 e 1b): l'ultima cosa del verdetto, dopo gli sprite del piano; dove frase,
  // sprite e pulsante non stanno in una riga gli sprite si nascondono (restano nelle carte sotto), il pulsante mai
  const stop = onStop && (band === 'hard' || band === 'none');
  const verdictBox = useRef<HTMLDivElement>(null);
  const [tight, setTight] = useState(false);
  useLayoutEffect(() => {
    const el = verdictBox.current;
    if (!el || !stop) { setTight(false); return; }
    const measure = () => {
      const say = el.querySelector<HTMLElement>('.ma-v-say');
      if (!say || !el.clientWidth) return;
      // Con gli sprite al loro posto, la frase su una riga sola ci sta?
      el.classList.remove('tight');
      const wrap = say.style.whiteSpace;
      say.style.whiteSpace = 'nowrap';
      const over = say.scrollWidth > say.clientWidth + 1;
      say.style.whiteSpace = wrap;
      el.classList.toggle('tight', over);
      setTight(over);
    };
    return watchSize(el, measure);
  }, [stop, row]);
  const verdict = (
    <div ref={verdictBox} className={`ma-verdict${lead ? ' has-lead' : ''}${stop ? ' has-stop' : ''}${tight ? ' tight' : ''}`}>
      {lead}
      {score && <span className="ma-v-score">{score}</span>}
      <p className="ma-v-say">
        <span className={chg(costChange)}>
          {lostList.length ? <>{loseHead}{listParts.map((part, i) => (part.type === 'element' ? <span key={i} className="ma-v-lost">{part.value}</span> : part.value))}{loseTail}</> : costLine}
        </span>
        {last && <>{' · '}<span className={chg(leftChange)}>{closerName ? <><span className="ma-v-closer">{closerName}</span>{leftLine.slice(closerName.length)}</> : leftLine}</span></>}
      </p>
      <p className="ma-v-sub">{[t(`meta.level.${band === 'easy' ? 'free' : band}`), others > 1 ? t('meta.verdict.routes', { n: others }) : others === 1 ? t('meta.verdict.route') : ''].filter(Boolean).join(' · ')}</p>
      {/* Chi la manda fuori (2026-12-04, utente): gli sprite dei membri del piano, chi cade in grigio */}
      {steps.some(st => !st.anon) && (
        <span className="ma-v-mini" aria-hidden="true">
          {steps.map((st, k) => (anon && k === 0) || st.anon ? null : (
            <span key={k} className={st.result === 'ko' || (st.result === 'closes' && st.hp <= 0) ? 'ma-v-fell' : undefined}>
              <Sprite species={setOf(st.species)?.species ?? st.species} item={setOf(st.species)?.item} size={k === steps.length - 1 ? 56 : 48} />
            </span>
          ))}
        </span>
      )}
      {stop && <button type="button" className="ma-stop" onClick={() => onStop(row.species)}>{t('meta.stop')}</button>}
    </div>
  );
  // Le tendine: sulla prima carta chi entra prima di chi la chiude; sull'ultima chi la chiude (la giocata migliore e le
  // strade degli altri membri)
  const keyOf = (c: Choice) => `${c.pick ?? 'best'}|${c.kind ?? ''}`;
  const choices = new Map<string, Choice>();
  const who = (species: string | null, label: string) => {
    const set = species ? setOf(species) : undefined;
    return (
      <>
        {species ? <Sprite species={set?.species ?? species} item={set?.item} size={30} /> : <span className="bt-opt-anon" aria-hidden="true">?</span>}
        <b>{label}</b>
      </>
    );
  };
  const anonOf = (list: BreakStep[]) => !!list[0]?.anon || anonSacrifice(list, roles?.roles ?? null);
  const costText = (list: BreakStep[], n: number) => lostWho(list, n, anonOf(list), t, lang);
  const leftOf = (list: BreakStep[]) => { const end = closerOf(list); return end ? t('battle.left', { hp: Math.round(end.hp * 100) }) : ''; };
  // Chi cambia passo rispetto al piano mostrato (2026-12-03, critique: scegliere un'alternativa spostava gli altri senza
  // dirlo): "Toxapex al passo 1"; `own` è chi si sceglie
  const movedOf = (list: BreakStep[], own: string | null) => {
    const isAnon = anonOf(list);
    return list.flatMap((s, k) => ((isAnon && k === 0) || s.anon || s.species === own || (plan.steps[k]?.species === s.species && !(plan.anon && k === 0))
      ? [] : [t('meta.opt.moved', { name: s.species, n: k + 1 })])).join(', ');
  };
  // Chi entra prima nel piano di chi la chiude, senza averlo cambiato: sceglierlo torna lì
  const baseKind = planOf({ pick: choice.pick, kind: null }).current?.kind;
  const openers: PlanItem[] = plan.shown.length > 1 ? plan.shown.map(o => {
    const c: Choice = { pick: choice.pick, kind: o.kind === baseKind ? null : o.kind };
    const key = `o:${keyOf(c)}`;
    choices.set(key, c);
    const label = o.kind === 'any' ? t('meta.opt.anyName') : o.by ?? t(`meta.opt.${o.kind}`);
    const cost = costText(o.option.steps, o.option.lost);
    const moved = movedOf(o.option.steps, o.by ?? null);
    return {
      key, current: o.kind === plan.current?.kind, best: o.best, cost, moved, left: leftOf(o.option.steps),
      who: who(o.kind === 'any' ? null : o.by, label),
      tag: <span className={`ma-role role-${o.kind === 'any' ? 'any' : o.kind}`} {...roleHint(o.kind, t)}>{t(`meta.opt.${o.kind}`)}</span>,
      label: [label, t(`meta.opt.${o.kind}`), cost, moved, o.best ? t('meta.opt.best') : ''].filter(Boolean).join(', '),
    };
  }) : [];
  const bestCloser = row.steps[row.steps.length - 1]?.species;
  const bySlot = roles ? [...roles.roles].sort((a, b) => a.slot - b.slot) : [];
  const closerItem = (c: Choice, species: string, list: BreakStep[], n: number, best: boolean, current: boolean): PlanItem => {
    const key = `c:${keyOf(c)}`;
    choices.set(key, c);
    const member = roleRow(species);
    const role = member && roles ? (r => (r === 'avoid' ? 'inPlay' : r))(useLine(member, list, roles.roles, duelLog, t).role) : null;
    const cost = costText(list, n);
    const moved = movedOf(list, species);
    return {
      key, current, best, cost, moved, left: leftOf(list), who: who(species, species),
      tag: role ? <span className={`ma-role role-${role}`} {...roleHint(role, t)}>{roleName(role, t)}</span> : null,
      label: [species, role ? roleName(role, t) : '', cost, moved, best ? t('meta.opt.best') : ''].filter(Boolean).join(', '),
    };
  };
  const closers: PlanItem[] = !roles || !bestCloser ? [] : [
    closerItem({ pick: null, kind: null }, bestCloser, row.steps, row.lost, true, choice.pick === null),
    ...bySlot.filter(m => routeOf.has(m.slot) && m.species !== bestCloser)
      .map(m => closerItem({ pick: m.slot, kind: null }, m.species, routeOf.get(m.slot)!.steps, routeOf.get(m.slot)!.lost, false, choice.pick === m.slot)),
  ];
  const peekKey = peek && menu ? `${menu === 'open' ? 'o' : 'c'}:${keyOf(peek)}` : null;
  const firstName = plan.current?.closer ?? last?.species ?? '';
  const menus = {
    open: { items: openers, title: t('meta.drop.before', { name: firstName }) },
    close: { items: closers, title: t('meta.drop.closer') },
  };
  const toggle = (which: 'open' | 'close') => { if (menu === which) { setMenu(null); setPeek(null); } else { setMenu(which); setPeek(null); setPrev(null); } };
  const extra = (k: number) => {
    const first = k === 0 && openers.length > 1 && steps.length > 1;
    const end = k === steps.length - 1 && closers.length > 1;
    const which = first ? 'open' : end ? 'close' : null;
    if (!which) return null;
    const m = menus[which];
    return <PlanPlus id={plusId(baseId, which)} n={m.items.length - 1} title={m.title} open={menu === which} onToggle={() => toggle(which)} wide={stacked} />;
  };
  const list = menu && (
    <PlanList key={menu} plus={plusId(baseId, menu)} items={menus[menu].items} title={menus[menu].title} peek={peekKey}
      onClose={() => setMenu(null)} onPeek={key => setPeek(key ? choices.get(key) ?? null : null)}
      onPick={key => {
        const c = choices.get(key);
        if (c && keyOf(c) !== keyOf(choice)) {
          setPrev(choice); setChoice(c);
          // Chi legge lo schermo sente chi ha cambiato passo
          const moved = menus[menu].items.find(it => it.key === key)?.moved;
          setSaid(moved ? t('meta.planChanged', { what: moved }) : '');
        }
        setPeek(null);
      }} />
  );
  // Sul computer (2026-12-05, utente, mockup strade-lista): il banner della minaccia e una scheda per ogni membro che la
  // chiude; i turni in una finestra. Dal 2026-12-05 anche nel foglio di telefono e tablet (`sheet`); solo il dettaglio
  // stretto del computer resta col piano a carte e i turni sotto
  // Doppio (2026-12-13, utente, mockup due-coppie-singolo E): il compagno della minaccia e le due coppie del voto
  if (pairMode) {
    const lvl = threatLevel(row, t);
    return (
      <PairBoard row={row} names={knownSlots.map(slot => battleSpecies(team[slot])?.name ?? team[slot].species)} setOf={setOf} lead={lead} score={score}
        level={t(`meta.level.${band === 'easy' ? 'free' : band}`)} levelTone={band === 'none' ? 'bad' : lvl.tone ?? 'plain'}
        stop={stop ? () => onStop(row.species) : undefined} sheet={sheet}
        turnsOf={data ? turnsOf : undefined} />
    );
  }
  if (!stacked || sheet) {
    const closesEnd = (list: BreakStep[]) => !!closerOf(list);
    const entries: RouteEntry[] = !bestCloser || !closesEnd(row.steps) ? [] : [
      { key: 'best', pick: null, species: bestCloser, best: true },
      ...bySlot.filter(m => routeOf.has(m.slot) && m.species !== bestCloser)
        .sort((a, b) => routeOf.get(a.slot)!.lost - routeOf.get(b.slot)!.lost)
        .map(m => ({ key: `s${m.slot}`, pick: m.slot, species: m.species, best: false })),
    ];
    const planAt = (pick: number | null, kind: ShownKind | null) => { const p = planOf({ pick, kind }); return { steps: p.steps, anon: p.anon, lost: p.lost }; };
    const variantsOf = (pick: number | null): RouteVariant[] => {
      const p = planOf({ pick, kind: null });
      const base: RouteVariant = { kind: null, steps: p.steps, anon: p.anon, lost: p.lost };
      const baseKind = p.current?.kind;
      if (p.shown.length <= 1) return [base];
      const rest = p.shown.filter(o => o.kind !== baseKind).map((o): RouteVariant => ({ kind: o.kind, steps: o.option.steps, anon: anonOf(o.option.steps), lost: o.option.lost }));
      return [base, ...rest].sort((a, b) => a.lost - b.lost);
    };
    const lvl = threatLevel(row, t);
    const levelTone = band === 'none' ? 'bad' : lvl.tone ?? 'plain';
    // Chi perdi con la migliore, per nome; senza nomi (solo vita persa) "non ti fa perdere nessuno"
    const bestNames = entries.length ? lostNames(row.steps, anonOf(row.steps), t) : [];
    const bestCost = !entries.length ? '' : bestNames.length
      ? t('meta.banner.best', { cost: t('meta.loseWho', { names: new Intl.ListFormat(lang, { type: 'conjunction' }).format(bestNames) }).replace(/^./, c => c.toLocaleLowerCase()) })
      : t('meta.banner.bestFree');
    
    return (
      <RouteBoard row={row} entries={entries} planOf={planAt} variantsOf={variantsOf} chapterOf={chapterOf} setOf={setOf}
        lead={lead} score={score} level={t(`meta.level.${band === 'easy' ? 'free' : band}`)} levelTone={levelTone} sub={bestCost}
        stop={stop ? () => onStop(row.species) : undefined} roomy={roomy} onCollapseTeam={onCollapseTeam} sheet={sheet} />
    );
  }
  return (
    <>
      <div className="ma-part ma-play">
        <div className="ma-play-head">
          {verdict}
          <H className="ma-sec visually-hidden">{title}</H>
        </div>
        {steps.length ? (
          <BattleScreen steps={steps} threat={row.set} threatName={name} setOf={setOf} anon={anon} title={title} stacked={stacked}
            chapter={chapter} was={was} flash={!peek} extra={extra} />
        ) : <p className="ma-none">{t('meta.playNone')}</p>}
        {list}
        <p className="visually-hidden" aria-live="polite">{said}</p>
      </div>
      {/* Niente più "Da non mandare" (2026-12-04, utente: lo spazio serve ai turni) */}
    </>
  );
}


/** Una scelta del piano: chi la chiude (il posto nel team; null: la giocata migliore) e chi entra prima. */
interface Choice { pick: number | null; kind: ShownKind | null }
