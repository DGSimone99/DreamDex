import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { duelLog, LOST_FREE, memberRoles, openingOf, type BreakRoute, type BreakRow, type BreakStep, type ThreatRoles } from '../../engine/breakthrough';
import type { EngineData } from '../../engine/data';
import { metaPairs } from '../../engine/metaPairs';
import { pairPick, pairPlayLog } from '../../engine/pairBreak';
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
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { TOUCH_QUERY } from '../TouchTips';
import { Icon } from '../icons';
import { shownOptions, useLine, type ShownKind } from './openings';
import { anonSacrifice, cap, joinNames, lostNames, low, roleHint, roleName, threatCost, threatLevel } from './roleText';
import { threatBand } from './metaBands';
import { PairBoard } from './PairBoard';
import { ThreatBanner } from './ThreatBanner';
import { RouteBoard, type RouteEntry, type RouteVariant } from './RouteBoard';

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
            <ThreatBody key={`${open.row.species}|${teamKeyOf(ctx.team)}`} row={open.row} roles={roles?.[open.index] ?? null} team={ctx.team} data={ctx.data} sheet onStop={ctx.stopThreat}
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

/** Il passo la chiude: la manda KO o la blocca. */
const closes = (step: BreakStep) => step.result === 'closes' || step.result === 'stops';
/** Il primo passo del piano è un membro qualsiasi (senza nome). */
const isAnon = (steps: BreakStep[], roles: ThreatRoles | null) => !!steps[0]?.anon || anonSacrifice(steps, roles?.roles ?? null);
/** La fascia della minaccia nel banner: la parola (anche "Gestibile") e il suo colore. */
const levelOf = (row: BreakRow, t: T) => {
  const band = threatBand(row);
  return { level: t(`meta.level.${band === 'easy' ? 'free' : band}`), levelTone: threatLevel(row, t).tone ?? 'plain' };
};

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
    if (!last || !closes(last)) return t('meta.banner.none');
    const names = lostNames(row.steps, isAnon(row.steps, roles), t);
    if (names.length) return t('tips.costWho', { names: joinNames(names, lang) });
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
  return (
    <div className={`rc-board${sheet ? ' in-sheet' : ''}`}>
      {sheet && <h5 className="visually-hidden">{rowName(row)}</h5>}
      <ThreatBanner row={row} sheet={sheet} lead={<div className="ma-top"><BannerMons row={row} data={data} hover={!touch} /></div>} score={<ThreatLine rating={rating} row={row} />}
        {...levelOf(row, t)}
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

/** La minaccia scelta (computer): il banner e le strade per fermarla. */
function ThreatDetail({ rating, row, roles, team, data, onStop, roomy = false, onCollapseTeam }: { rating: TeamRating; row: BreakRow; roles: ThreatRoles | null; team: TeamSet[]; data?: EngineData; onStop?: (species: string) => void; roomy?: boolean; onCollapseTeam?: () => void }) {
  const lang = useLang();
  const name = row.species;
  // Il set della minaccia: la sua carta dallo sprite (ThreatMon), per chi legge lo schermo in una riga
  const touch = useMediaQuery(TOUCH_QUERY);
  return (
    <section className="ma-detail" aria-label={name}>
      {/* La chiave: cambiando minaccia o team il membro scelto si azzera (è un posto nel team). Il set della minaccia sta
          nel fumetto del suo nome (2026-12-01, mockup piano E) */}
      <ThreatBody key={`${row.species}|${teamKeyOf(team)}`} row={row} roles={roles} team={team} data={data} onStop={onStop} roomy={roomy} onCollapseTeam={onCollapseTeam}
        lead={<div className="ma-top"><BannerMons row={row} data={data} hover={!touch} /><span className="ma-top-name visually-hidden">{name}</span><span className="visually-hidden ma-top-set">{setText(row, lang)}</span></div>}
        score={<ThreatLine rating={rating} row={row} />} />
    </section>
  );
}

/**
 * Come si ferma la minaccia: il banner e una scheda per ogni membro che la chiude, coi turni in una finestra (2026-12-05,
 * utente, mockup strade-lista), nel dettaglio del computer e nel foglio di telefono e tablet (`sheet`). Nel doppio il
 * compagno della minaccia e le due coppie del voto (2026-12-13, utente, mockup due-coppie-singolo E).
 */
function ThreatBody({ row, roles, team, data, lead, score, sheet = false, onStop, roomy = false, onCollapseTeam }: {
  row: BreakRow; roles: ThreatRoles | null; team: TeamSet[]; data?: EngineData; lead: ReactNode;
  /** Il punteggio della minaccia (col malus), grande nel banner. */
  score: ReactNode;
  sheet?: boolean;
  /** "Chi la ferma?" (2026-12-04): il pulsante delle minacce difficili o senza risposta. */
  onStop?: (species: string) => void;
  /** Team già ridotto (le schede delle strade vanno a pagine) e come ridurlo ("+N strade"). */
  roomy?: boolean;
  onCollapseTeam?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  // Doppio: il diario di una coppia per la finestra dei turni (stabile finché non cambiano team, dati o minaccia)
  const turnsOf = useCallback((partner: string | null, a: number, b: number) => (data ? pairPlayLog(team, data, row.species, partner, a, b) : null), [team, data, row.species]);
  const pairMode = !!row.pair;
  // Dove sta ogni membro nel team (la sprite col suo strumento: le mega)
  const setOf = useCallback((species: string) => {
    if (pairMode) return team.find(set => (battleSpecies(set)?.name ?? set.species) === species);
    const slot = roles?.roles.find(r => r.species === species)?.slot;
    return slot === undefined ? undefined : team[slot];
  }, [roles, team, pairMode]);
  const band = threatBand(row);
  const banner = {
    row, setOf, lead, score, sheet, ...levelOf(row, t),
    stop: onStop && (band === 'hard' || band === 'none') ? () => onStop(row.species) : undefined,
  };
  if (pairMode) {
    const names = team.flatMap(set => battleSpecies(set)?.name ?? []);
    return <PairBoard {...banner} names={names} turnsOf={data ? turnsOf : undefined} />;
  }
  // La strada di ogni membro, per posto nel team (`route.member` è il posto fra i membri conosciuti, come `roles.roles`)
  const routeOf = new Map<number, BreakRoute>();
  for (const route of row.routes) {
    const slot = roles?.roles[route.member]?.slot;
    if (slot !== undefined) routeOf.set(slot, route);
  }
  const anonOf = (list: BreakStep[]) => isAnon(list, roles);
  /** Il piano di una scheda (chi la chiude, null la giocata migliore) e le altre vie per far entrare chi la chiude. */
  const planOf = (pick: number | null, kind: ShownKind | null) => {
    const route = pick === null ? undefined : routeOf.get(pick);
    const baseSteps = route?.steps ?? row.steps;
    const closerName = baseSteps[baseSteps.length - 1]?.species;
    const closerRoute = route ?? row.routes.find(r => r.species === closerName && Math.abs(r.lost - row.lost) < 1e-6);
    const shown = roles && closerRoute?.options ? shownOptions(closerRoute.options, roles.roles) : [];
    const chosen = kind ? shown.find(o => o.kind === kind)?.option : undefined;
    const base = roles && baseSteps.length ? shownOptions([{ kind: openingOf(baseSteps), lost: route?.lost ?? row.lost, steps: baseSteps }], roles.roles)[0] : undefined;
    const steps = chosen?.steps ?? baseSteps;
    return { shown, baseKind: base?.kind, steps, anon: anonOf(steps), lost: chosen?.lost ?? route?.lost ?? row.lost };
  };
  const variantsOf = (pick: number | null): RouteVariant[] => {
    const { shown, baseKind, ...plan } = planOf(pick, null);
    const base: RouteVariant = { kind: null, ...plan };
    if (shown.length <= 1) return [base];
    const rest = shown.filter(o => o.kind !== baseKind).map(({ kind, option }): RouteVariant => ({ kind, steps: option.steps, anon: anonOf(option.steps), lost: option.lost }));
    return [base, ...rest].sort((a, b) => a.lost - b.lost);
  };
  // Il ruolo e la frase d'uso di ogni passo di un piano, sulla sua carta
  const chapterOf = (list: BreakStep[], anon: boolean) => (k: number) => {
    const member = anon && k === 0 ? undefined : roles?.roles.find(r => r.species === list[k].species);
    if (!member || !roles) return {};
    const use = useLine(member, list, roles.roles, duelLog, t);
    // Nel piano nessuno è "da non mandare": chi la chiude la finisce dopo gli altri (In coppia), chi cade si sacrifica
    const role = use.role !== 'avoid' ? use.role : closes(list[k]) ? 'inPlay' : 'any';
    return {
      use: use.role === 'avoid' && closes(list[k]) ? t('meta.use.inPlay') : use.text,
      tag: <span className={`ma-role role-${role}`} {...roleHint(role, t)}>{role === 'any' ? t('meta.opt.any') : roleName(role, t)}</span>,
    };
  };
  const last = row.steps[row.steps.length - 1];
  const entries: RouteEntry[] = !last || !closes(last) ? [] : [
    { key: 'best', pick: null, species: last.species, best: true },
    ...[...roles?.roles ?? []].sort((a, b) => a.slot - b.slot).filter(m => routeOf.has(m.slot) && m.species !== last.species)
      .sort((a, b) => routeOf.get(a.slot)!.lost - routeOf.get(b.slot)!.lost)
      .map(m => ({ key: `s${m.slot}`, pick: m.slot, species: m.species, best: false })),
  ];
  // Chi perdi con la migliore, per nome; senza nomi (solo vita persa) "non ti fa perdere nessuno"
  const bestNames = entries.length ? lostNames(row.steps, anonOf(row.steps), t) : [];
  const bestCost = !entries.length ? '' : bestNames.length
    ? t('meta.banner.best', { cost: low(t('meta.loseWho', { names: joinNames(bestNames, lang) })) })
    : t('meta.banner.bestFree');
  return <RouteBoard {...banner} entries={entries} planOf={planOf} variantsOf={variantsOf} chapterOf={chapterOf} sub={bestCost} roomy={roomy} onCollapseTeam={onCollapseTeam} />;
}
