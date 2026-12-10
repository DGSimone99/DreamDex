import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { duelLog, type BreakRow, type BreakStep } from '../../engine/breakthrough';
import { battleSpecies } from '../../engine/dex';
import type { TeamSet } from '../../engine/sets';
import { useT } from '../../i18n/react';
import { Icon } from '../icons';
import { AnalysisSheet } from '../AnalysisSheet';
import { ModalShell } from '../ModalShell';
import { MoreBelow } from '../MoreBelow';
import { hint } from '../MoveTip';
import { Sprite, TypeChip, typeColor } from '../Sprite';
import { useEscape } from '../useEscape';
import type { Change } from './BattleScreen';
import { TurnsStory } from './TurnsStory';
import type { ShownKind } from './openings';
import { cap, elide } from './roleText';

/** Un piano mostrabile: i passi, chi è anonimo, quanti membri costa. */
export interface RoutePlan { steps: BreakStep[]; anon: boolean; lost: number }
/** Una via per far entrare chi la chiude: `kind` null è quella che il motore sceglie da solo. */
export interface RouteVariant extends RoutePlan { kind: ShownKind | null }
/** Una scheda: chi la chiude (il posto nel team, null la giocata migliore) e la sua via di base. */
export interface RouteEntry { key: string; pick: number | null; species: string; best: boolean }
/** Il ruolo e la frase d'uso del passo k di un piano (come sulle carte del piano di prima). */
export type Chapter = (k: number) => { use?: string; role?: string; tag?: (change: Change | null) => ReactNode; note?: ReactNode };

/**
 * Misure delle schede, uguali al CSS (.rc: --rc-h, .rc-list gap): servono a contare quante schede stanno nello spazio.
 * Il "+N" sotto le schede (MoreBelow) e la riga delle pagine hanno la loro altezza.
 */
const CARD_H = 74;
const GAP = 6;
const MORE_H = 40;
const PAGER_H = 32;
/** Il vassoio della tendina: titolo e margini (meta-routes.css). */
const TRAY_HEAD = 30;
const TRAY_PAD = 14;
const FAN_GAP = 10;

const pct = (hp: number) => Math.round(Math.max(0, Math.min(1, hp)) * 100);
const low = (text: string) => (text ? text[0].toLocaleLowerCase() + text.slice(1) : text);

/**
 * La scheda Matchup del computer (2026-12-05, utente, mockup strade-lista 3/6/12): in alto il banner della minaccia (lastra
 * nei colori dei suoi tipi, VS, nome e tipi, quante strade, il punteggio con la fascia), sotto una scheda per ogni membro
 * che la chiude, dalla più economica. Ogni scheda: a sinistra chi entra prima (grigio, X se cade, cambio se esce), a destra
 * chi la chiude con la vita che gli resta. Il nodo al centro dice se ci sono altre vie per farlo entrare (+N, azzurro
 * smorzato; grigio se non ce ne sono): un clic sulla scheda apre la tendina con le vie complete. ≡ apre i turni.
 * Se le schede non ci stanno: "+N strade" riduce il team; col team già ridotto, le pagine.
 * `sheet` (2026-12-05, utente, mockup strade-telefono "B alta"): nel foglio della minaccia di telefono e tablet. Il foglio
 * scorre, quindi tutte le schede; "N strade" e "Chi la ferma?" in una riga sotto il banner; sul telefono le schede alte
 * (chi entra prima in una striscia sopra, chi la chiude sotto) e "Altre strade" in un foglio dal basso.
 */
export function RouteBoard({ row, entries, planOf, variantsOf, chapterOf, setOf, lead, score, level, levelTone, sub, stop, back, roomy, onCollapseTeam, sheet = false, pairs = false, partner }: {
  row: BreakRow;
  entries: RouteEntry[];
  planOf: (pick: number | null, kind: ShownKind | null) => RoutePlan;
  variantsOf: (pick: number | null) => RouteVariant[];
  chapterOf: (steps: BreakStep[], anon: boolean) => Chapter;
  setOf: (species: string) => TeamSet | undefined;
  /** Lo sprite della minaccia (apre la carta del set). */
  lead: ReactNode;
  /** Il punteggio /100 col segno del malus. */
  score: ReactNode;
  level: string;
  levelTone: string;
  /** La seconda riga del banner sotto "N strade per fermarla" (es. "era 52"). */
  sub?: string;
  stop?: () => void;
  back?: { line: string };
  roomy: boolean;
  onCollapseTeam?: () => void;
  sheet?: boolean;
  /** Doppio (2026-12-06): le schede sono coppie (a sinistra il compagno, a destra chi la manda KO), senza finestra dei turni. */
  pairs?: boolean;
  /** Doppio: il compagno più frequente della minaccia, quello contro cui sono giocate le strade mostrate. */
  partner?: string;
}) {
  const t = useT();
  const name = row.species;
  // La via scelta per ogni scheda (null: quella del motore); resta al suo posto anche se costa di più
  const [kinds, setKinds] = useState<Record<string, ShownKind | null>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [turns, setTurns] = useState<{ species: string; plan: RoutePlan } | null>(null);
  const plans = entries.map(e => ({ entry: e, plan: planOf(e.pick, kinds[e.key] ?? null), alts: variantsOf(e.pick).length - 1 }));
  // Quante schede stanno: tutte, oppure "+N" che riduce il team, oppure le pagine (col team già ridotto)
  const wrap = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  const [page, setPage] = useState(0);
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setRoom(el.clientHeight || Infinity);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const fit = (h: number) => Math.max(1, Math.floor((h + GAP) / (CARD_H + GAP)));
  const n = plans.length;
  const all = sheet || n * CARD_H + (n - 1) * GAP <= room + 1;
  const canCollapse = !!onCollapseTeam && !roomy;
  const per = all ? n : canCollapse ? fit(room - MORE_H - GAP) : fit(room - PAGER_H - GAP);
  const pages = all || canCollapse ? 1 : Math.ceil(n / per);
  const pg = Math.min(page, pages - 1);
  const shown = all ? plans : canCollapse ? plans.slice(0, per) : plans.slice(pg * per, pg * per + per);
  const hidden = plans.slice(shown.length + (canCollapse ? 0 : pg * per));
  // Cambiato team o minaccia, si riparte dalla prima pagina
  useEffect(() => { setPage(0); }, [row]);

  const pick = (key: string, kind: ShownKind | null) => { setKinds(k => ({ ...k, [key]: kind })); setOpen(null); };
  const opened = plans.find(p => p.entry.key === open);
  const lines = useRef<HTMLUListElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const typeList = battleSpecies(row.set)?.types ?? [];
  const sumBox = (cls: string) => (
    <div className={cls}>
      <b>{n === 0 ? t('meta.banner.none') : n === 1 ? t('meta.banner.route') : t('meta.banner.routes', { n })}</b>
      {sub && <span>{sub}</span>}
    </div>
  );
  const stopBtn = stop && <button type="button" className="ma-stop" onClick={stop}>{t('meta.stop')}</button>;
  const plate = { '--t1': typeColor(typeList[0] ?? ''), '--t2': typeColor(typeList[1] ?? typeList[0] ?? '') } as CSSProperties;
  return (
    <div ref={board} className={`ma-part rc-board${sheet ? ' in-sheet' : ''}`}>
      {back && <p className="ma-back-line" role="status"><Icon name="check" />{back.line}</p>}
      <div className="rc-banner">
        <div className="rc-plate" style={plate}>{lead}<span className="rc-vs" aria-hidden="true">VS</span></div>
        <div className="rc-id">
          {/* Nel foglio il nome è già il titolo (nascosto) del foglio: qui solo per gli occhi, niente titolo saltato */}
          {sheet ? <p className="rc-name" aria-hidden="true">{name}</p> : <h5 className="rc-name">{name}</h5>}
          <span className="rc-types">{typeList.map(type => <TypeChip key={type} type={type} />)}</span>
          {partner && <span className="rc-partner">{t('meta.withPartner', { name: partner })}</span>}
        </div>
        {!sheet && sumBox('rc-sum')}
        <div className="rc-grade">{score}<span className={`rc-level tone-${levelTone}`}>{level}</span></div>
        {!sheet && stopBtn}
      </div>
      {sheet && <div className="rc-pline">{sumBox('rc-psum')}{stopBtn}</div>}
      <div ref={wrap} className="rc-wrap">
        {n === 0 ? <p className="ma-none">{t('meta.playNone')}</p> : (
          <ul ref={lines} className="rc-list" aria-label={t('meta.banner.list', { name })}>
            {shown.map(({ entry, plan, alts }) => (
              <li key={entry.key}>
                <RouteCard plan={plan} chapter={chapterOf(plan.steps, plan.anon)} setOf={setOf} best={entry.best} alts={alts}
                  closer={entry.species} expanded={open === entry.key} onOpen={() => setOpen(entry.key)}
                  onTurns={pairs ? undefined : () => setTurns({ species: entry.species, plan })} pairs={pairs} />
              </li>
            ))}
          </ul>
        )}
        {hidden.length > 0 && canCollapse && (
          <MoreBelow label={t('meta.banner.more', { n: hidden.length })} onClick={onCollapseTeam!}>
            <span className="rc-more-faces">{hidden.map(({ entry }) => <Sprite key={entry.key} species={setOf(entry.species)?.species ?? entry.species} item={setOf(entry.species)?.item} size={30} />)}</span>
            <span className="more-n">+{hidden.length}</span> {t(hidden.length === 1 ? 'meta.banner.moreWord1' : 'meta.banner.moreWord')}
          </MoreBelow>
        )}
        {pages > 1 && (
          <div className="rc-pager">
            <button type="button" className="bt-page" aria-label={t('battle.pagePrev')} disabled={pg === 0} onClick={() => setPage(pg - 1)}><span className="bt-chev prev" aria-hidden="true" /></button>
            <span className="bt-page-n" aria-live="polite" aria-label={t('battle.pageOf', { n: pg + 1, of: pages })}>{pg + 1}/{pages}</span>
            <button type="button" className="bt-page" aria-label={t('battle.pageNext')} disabled={pg === pages - 1} onClick={() => setPage(pg + 1)}><span className="bt-chev" aria-hidden="true" /></button>
          </div>
        )}
      </div>
      {opened && sheet && (
        <RouteSheet closer={opened.entry.species} variants={variantsOf(opened.entry.pick)} current={kinds[opened.entry.key] ?? null}
          chapterOf={chapterOf} setOf={setOf} best={opened.entry.best}
          onPick={kind => pick(opened.entry.key, kind)} onClose={() => setOpen(null)} />
      )}
      {opened && !sheet && (
        <RouteFan closer={opened.entry.species} variants={variantsOf(opened.entry.pick)} current={kinds[opened.entry.key] ?? null}
          chapterOf={chapterOf} setOf={setOf} best={opened.entry.best}
          top={(lines.current?.querySelectorAll<HTMLElement>(':scope > li')[shown.indexOf(opened)]?.offsetTop ?? 0) + (wrap.current?.offsetTop ?? 0)}
          boardH={board.current?.clientHeight ?? 0}
          onPick={kind => pick(opened.entry.key, kind)} onClose={() => setOpen(null)} />
      )}
      {turns && (
        <TurnsModal threat={row.set} threatName={name} species={turns.species} plan={turns.plan} chapter={chapterOf(turns.plan.steps, turns.plan.anon)}
          setOf={setOf} nested={sheet} onClose={() => setTurns(null)} />
      )}
    </div>
  );
}

/** Quanto toglie alla minaccia il passo k (dal suo diario) e quanta vita resta dopo. */
function foeAfter(steps: BreakStep[]): number[] {
  const out: number[] = [];
  steps.forEach((step, k) => {
    const before = k === 0 ? 1 : out[k - 1];
    const events = duelLog(step)?.events ?? [];
    const last = [...events].reverse().find(e => 'foeHp' in e) as { foeHp: number } | undefined;
    out.push(last ? last.foeHp : before);
  });
  return out;
}

/**
 * Una scheda: chi entra prima (a sinistra, più scura: il prezzo) e chi la chiude (a destra). `alts` > 0: il nodo col +N e
 * la scheda intera apre la tendina; senza, il nodo resta grigio e la scheda non si apre. `tag` sostituisce MIGLIORE
 * (nella tendina: "In uso", "Altra via").
 */
function RouteCard({ plan, chapter, setOf, best, alts, closer, expanded = false, onOpen, onTurns, tag, current = false, onChoose, nodeOpen = false, pairs = false }: {
  plan: RoutePlan; chapter: Chapter; setOf: (species: string) => TeamSet | undefined; best: boolean; alts: number; closer: string;
  expanded?: boolean; onOpen?: () => void; onTurns?: () => void;
  tag?: string; current?: boolean; onChoose?: () => void; nodeOpen?: boolean; pairs?: boolean;
}) {
  const t = useT();
  const { steps, anon } = plan;
  const foe = useMemo(() => foeAfter(steps), [steps]);
  const end = steps[steps.length - 1];
  const pre = steps.slice(0, -1);
  const lead = pre.length - 1;
  const nameless = (k: number) => anon && k === 0;
  const dealt = (k: number) => pct((k === 0 ? 1 : foe[k - 1]) - foe[k]);
  // La frase di chi entra prima: quanto le toglie e come finisce (cade, esce)
  const firstText = (k: number) => {
    const st = steps[k];
    if (nameless(k)) return t('meta.card.anyUse');
    const d = dealt(k), lost = 100 - pct(st.hp);
    // Doppio: il compagno di coppia, in campo insieme a chi la manda KO
    if (pairs) return st.result === 'ko' ? cap(t('meta.result.ko')) : t('meta.route.ally', { hp: pct(st.hp) });
    if (st.result === 'ko') return d > 0 ? t('meta.card.koDealt', { dealt: d }) : t('meta.use.avoid');
    if (st.result === 'out' || st.result === 'pivot') {
      const head = d > 0 ? t('meta.card.outDealt', { dealt: d }) : t('meta.card.out');
      return lost > 0 ? t('meta.card.outLost', { head, lost }) : head;
    }
    return chapter(k).use ?? cap(t(`meta.result.${st.result}`));
  };
  const mark = (st: BreakStep) => (st.result === 'ko' || st.hp <= 0 ? <span className="rc-mark ko"><Icon name="close" /></span>
    : st.result === 'out' || st.result === 'pivot' ? <span className="rc-mark out"><Icon name="swap" /></span> : null);
  const mon = (species: string, size: number) => <Sprite species={setOf(species)?.species ?? species} item={setOf(species)?.item} size={size} />;
  const closes = end && (end.result === 'closes' || end.result === 'stops');
  const left = closes ? (end.result === 'closes' && end.hp <= 0 ? t('battle.fallsWith') : t('battle.left', { hp: pct(end.hp) })) : '';
  const hpTone = !closes ? 'lo' : pct(end.hp) >= 60 ? 'hi' : pct(end.hp) >= 30 ? 'mid' : 'lo';
  const endChapter = chapter(steps.length - 1);
  const firstName = pre.length === 0 ? t('meta.card.none') : nameless(lead) ? t('meta.sacrifice') : pre[lead].species;
  const firstSay = pre.length === 0 ? cap(t('meta.opt.directName')) : firstText(lead);
  const label = [`${firstName}: ${firstSay}`, end ? `${closer}: ${cap(t(`meta.result.${end.result}`))}${left ? `, ${low(left)}` : ''}` : '',
    alts > 0 ? t(alts === 1 ? 'meta.card.alt1' : 'meta.card.alts', { n: alts, name: closer }) : ''].filter(Boolean).join('. ');
  const body = (
    <>
      <span className="rc-first">
        <span className="rc-mons">
          {pre.length === 0 ? <span className="rc-ghost"><Icon name="shield" /></span>
            : pre.map((st, k) => (
              <span key={k} className="rc-mon">{nameless(k) ? <span className="bt-anon" aria-hidden="true">?</span> : mon(st.species, 48)}{mark(st)}</span>
            ))}
        </span>
        <span className="rc-who">
          <span className="rc-top"><b className="rc-nm">{firstName}</b>{pre.length > 0 && !nameless(lead) && chapter(lead).tag?.(null)}</span>
          <span className="rc-say">{firstSay}</span>
        </span>
      </span>
      <span className={`rc-node${alts > 0 || nodeOpen ? ' on' : ''}${nodeOpen ? ' open' : ''}`} aria-hidden="true">
        <Icon name="next" />{alts > 0 && <span className="rc-bub">+{alts}</span>}
      </span>
      <span className="rc-closer">
        <span className="rc-mon rc-mon-end">{end && mon(end.species, 56)}</span>
        <span className="rc-who">
          <span className="rc-top"><b className="rc-nm">{closer}</b>{endChapter.tag?.(null)}</span>
          {end && (
            <span className="rc-end">
              <span className={`rc-res r-${end.result}`}>{cap(t(`meta.result.${end.result}`))}</span>
              {closes && <span className={`rc-hp ${hpTone}`}><span className="rc-bar"><i style={{ width: `${Math.max(2, pct(end.hp))}%` }} /></span><span className="rc-left">{left}</span></span>}
            </span>
          )}
        </span>
      </span>
    </>
  );
  const flag = tag ?? (best ? t('meta.card.best') : null);
  return (
    <div className={`rc${best ? ' best' : ''}${alts > 0 ? ' has-alt' : ''}${current ? ' cur' : ''}${tag && !current ? ' other' : ''}`}>
      {onChoose ? <button type="button" className="rc-main" aria-pressed={current} aria-label={label} onClick={onChoose}>{body}</button>
        : alts > 0 ? <button type="button" className="rc-main" aria-haspopup="dialog" aria-expanded={expanded} aria-label={label} onClick={onOpen}
          {...hint(t(alts === 1 ? 'meta.card.alt1' : 'meta.card.alts', { n: alts, name: closer }))}>{body}</button>
        : <div className="rc-main" role="group" aria-label={label}>{body}</div>}
      {flag && <span className="rc-flag" aria-hidden="true">{flag}</span>}
      {onTurns && (
        <button type="button" className="rc-turns" aria-label={t('meta.card.turns', { name: closer })} {...hint(t('meta.card.turnsShort'))} onClick={onTurns}>
          {/* "Guarda" i turni (2026-12-05, critique 3): il ≡ sembrava un menu */}
          <Icon name="play" />
          <span className="rc-turns-t" aria-hidden="true">{t('meta.card.turnsWord')}</span>
        </button>
      )}
    </div>
  );
}

/**
 * La tendina di una scheda (mockup v6, poi 2026-12-05 utente: "la differenza fra aperta e chiusa è così piccola che sembra
 * si spostino"): la scheda cliccata resta ferma al suo posto (In uso, nodo aperto) e le si apre attaccato un vassoio di
 * un'altra materia, con la freccia che parte dal nodo, il titolo e le altre vie complete. Sotto se c'è spazio, se no sopra.
 * Il resto si scurisce. Un clic sceglie e chiude; Esc o un clic fuori chiudono.
 */
function RouteFan({ closer, variants, current, chapterOf, setOf, best, top, boardH, onPick, onClose }: {
  closer: string; variants: RouteVariant[]; current: ShownKind | null; chapterOf: (steps: BreakStep[], anon: boolean) => Chapter;
  setOf: (species: string) => TeamSet | undefined; best: boolean; top: number; boardH: number; onPick: (kind: ShownKind | null) => void; onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  // Il fuoco va sulla prima altra via; chiudendo torna alla scheda
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('.rc-tray button.rc-main')?.focus();
    return () => back?.focus?.();
  }, []);
  const now = variants.find(v => v.kind === current) ?? variants[0];
  const others = variants.filter(v => v !== now);
  // Il vassoio: titolo + una scheda per via; se sotto non ci sta, si apre sopra
  const trayH = TRAY_HEAD + others.length * (CARD_H + GAP) + TRAY_PAD;
  // Sotto se ci sta; se no sopra; se non ci sta da nessuna parte (schermi bassi) sotto, tirando su il tutto quanto basta
  const fitsBelow = !boardH || top + CARD_H + FAN_GAP + trayH <= boardH;
  const up = !fitsBelow && top - FAN_GAP - trayH >= 0;
  const at = fitsBelow || up ? top : Math.max(0, boardH - CARD_H - FAN_GAP - trayH);
  const card = (v: RouteVariant, on: boolean) => (
    <RouteCard plan={v} chapter={chapterOf(v.steps, v.anon)} setOf={setOf} best={best && on} alts={0} closer={closer} nodeOpen={on}
      tag={on ? t('meta.card.inUse') : t('meta.card.other')} current={on} onChoose={() => (on ? onClose() : onPick(v.kind))} />
  );
  return (
    <>
      <div className="rc-dim" onClick={onClose} aria-hidden="true" />
      <div ref={box} className={`rc-fan${up ? ' up' : ''}`} style={up ? { bottom: boardH - top - CARD_H } : { top: at }} role="dialog" aria-labelledby={`${id}-t`}>
        <div className="rc-fan-now">{card(now, true)}</div>
        <div className="rc-tray">
          <p id={`${id}-t`} className="rc-fan-t">{t(others.length === 1 ? 'meta.card.alt1' : 'meta.card.alts', { n: others.length, name: closer })}</p>
          <ul className="rc-list">{others.map(v => <li key={v.kind ?? 'base'}>{card(v, false)}</li>)}</ul>
        </div>
      </div>
    </>
  );
}

/**
 * "Altre strade" su telefono e tablet (mockup strade-telefono, B alta): un foglio dal basso sopra quello della minaccia,
 * con la strada in uso in cima e le altre vie sotto. Un tocco sceglie e chiude.
 */
function RouteSheet({ closer, variants, current, chapterOf, setOf, best, onPick, onClose }: {
  closer: string; variants: RouteVariant[]; current: ShownKind | null; chapterOf: (steps: BreakStep[], anon: boolean) => Chapter;
  setOf: (species: string) => TeamSet | undefined; best: boolean; onPick: (kind: ShownKind | null) => void; onClose: () => void;
}) {
  const t = useT();
  const now = variants.find(v => v.kind === current) ?? variants[0];
  const ordered = [now, ...variants.filter(v => v !== now)];
  return (
    <AnalysisSheet title={t(ordered.length - 1 === 1 ? 'meta.card.alt1' : 'meta.card.alts', { n: ordered.length - 1, name: closer })} className="rc-sheet" nested onClose={onClose}>
      <ul className="rc-list rc-zone">
        {ordered.map(v => {
          const on = v === now;
          return (
            <li key={v.kind ?? 'base'}>
              <RouteCard plan={v} chapter={chapterOf(v.steps, v.anon)} setOf={setOf} best={best && on} alts={0} closer={closer}
                tag={on ? t('meta.card.inUse') : t('meta.card.other')} current={on} onChoose={() => (on ? onClose() : onPick(v.kind))} />
            </li>
          );
        })}
      </ul>
    </AnalysisSheet>
  );
}

/** I turni di una strada in una finestra: il campo del colpo scelto e il racconto (TurnsStory). */
function TurnsModal({ threat, threatName, species, plan, chapter, setOf, nested = false, onClose }: {
  threat: TeamSet; threatName: string; species: string; plan: RoutePlan; chapter: Chapter;
  setOf: (species: string) => TeamSet | undefined; nested?: boolean; onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const close = useRef<HTMLButtonElement>(null);
  useEscape(onClose, { capture: nested });
  // I turni si contano quando la finestra ha già la sua altezza (al primo giro è ancora vuota): un fotogramma dopo
  const [ready, setReady] = useState(false);
  useEffect(() => { close.current?.focus(); const id = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(id); }, []);
  const title = t('meta.route', { name: species });
  return (
    <ModalShell className="ma-turns-dialog" titleId={`${id}-title`} title={elide(title)} closeLabel={t('help.close')} onClose={onClose} closeRef={close} contained>
      <div className="ma-turns">
        {ready && <TurnsStory steps={plan.steps} threat={threat} threatName={threatName} setOf={setOf} anon={plan.anon} chapter={chapter} />}
      </div>
    </ModalShell>
  );
}
