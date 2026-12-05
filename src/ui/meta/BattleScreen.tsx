import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { duelLog, rollRisk, type BreakStep } from '../../engine/breakthrough';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { useMemberTip } from '../MemberCard';
import { MovePill } from '../MovePill';
import { hint } from '../MoveTip';
import { Sprite } from '../Sprite';
import { StatIcon } from '../StatIcon';
import { entryText, shotsOf, type Shot, type ShotTurn } from './battleText';
import { cap, elide } from './roleText';

const pct = (hp: number) => Math.round(Math.max(0, Math.min(1, hp)) * 100);

/** Cambiato rispetto al piano di prima: meglio (verde), peggio (rosso), o solo diverso. */
export type Change = 'better' | 'worse' | 'same';
/** Il piano con cui confrontare quello mostrato (2026-12-02, utente: anteprima della tendina, i cambi colorati). */
export interface PlanBefore {
  steps: BreakStep[];
  /** Il ruolo e la frase d'uso di ogni suo passo. */
  chapter: (k: number) => { use?: string; role?: string };
  /** Com'è nell'insieme il piano mostrato rispetto a questo: il colore di ruolo, frase ed esito cambiati. */
  tone: Change;
}
/** La vita sotto l'esito della carta: quella della minaccia dopo un KO, o quella di chi la ferma. */
interface CardSub { kind: 'foe' | 'me'; hp: number }
function subsOf(steps: BreakStep[], shots: Shot[]): (CardSub | null)[] {
  return steps.map((st, k) => {
    if (st.result === 'ko') {
      const before = k === 0 ? 1 : [...shots].reverse().find(s => s.step < k)?.foeHp ?? 1;
      return { kind: 'foe', hp: [...shots].reverse().find(s => s.step === k)?.foeHp ?? before };
    }
    if (st.result === 'closes' || st.result === 'stops') return { kind: 'me', hp: [...shots].reverse().find(s => s.step === k)?.meHp ?? st.hp };
    return null;
  });
}
/** Il minimo di righe in una pagina di turni, anche se lo spazio è poco. */
const PAGE_MIN = 2;

/**
 * Le pagine dei turni di un passo (2026-12-04, utente: niente più "Mostra altri turni", tutto deve rientrare; al più delle
 * pagine). Al più `per` righe a pagina, senza mai spezzare un turno; un turno più lungo di `per` sta da solo (diviso in
 * pezzi da `per` solo se non c'è altro modo).
 */
export function pagesOf<T extends { turn: unknown }>(rows: T[], per = Infinity): T[][] {
  const chunks: T[][] = [];
  for (const r of rows) (r.turn || !chunks.length ? chunks.push([r]) : chunks[chunks.length - 1].push(r));
  const pages: T[][] = [];
  for (const c of chunks) {
    const last = pages[pages.length - 1];
    if (last && last.length + c.length <= per) { last.push(...c); continue; }
    if (c.length <= per) { pages.push([...c]); continue; }
    for (let k = 0; k < c.length; k += per) pages.push(c.slice(k, k + per));
  }
  return pages.length ? pages : [[]];
}

/**
 * Il piano e la sua prova (scheda Meta, 2026-12-02, critique + mockup chiaro.html A): in alto le carte del piano, una
 * per passo (numero, chi, cosa fa, come finisce), che sono l'unico comando; sotto i turni del passo scelto, una riga per
 * azione (turno, chi, mossa, su chi e perché, danno), tutti in vista: oltre FOLD_OVER righe quelle di mezzo si chiudono
 * in "+N turni". In cima ai turni la vita della minaccia che scende in quel passo. I numeri vengono dal diario del motore
 * (duelLog), gli stessi del voto. Cambiata la giocata si riparte dal passo 1.
 */
export function BattleScreen({ steps, threat, threatName, setOf, anon, title, stacked = false, onStep, chapter, was, flash = false, extra }: {
  steps: BreakStep[]; threat: TeamSet; threatName: string; setOf: (species: string) => TeamSet | undefined; anon: boolean; title: string;
  /**
   * I passi in fila (pagina del telefono e del tablet, dettaglio stretto; 2026-12-02, utente): ogni carta coi suoi turni
   * subito sotto, niente carta scelta e niente "+N turni" (si scorre).
   */
  stacked?: boolean;
  /** Dopo una scelta (non mentre si guarda): le carte con un altro membro lampeggiano un attimo. */
  flash?: boolean;
  /** Il membro del passo scelto (null: il membro qualsiasi). */
  onStep?: (species: string | null) => void;
  /** Per il passo k: la frase d'uso (sulla carta), il ruolo (la sua chiave) e l'etichetta del ruolo. */
  chapter?: (k: number) => { use?: string; role?: string; tag?: (change: Change | null) => ReactNode; note?: ReactNode };
  /** Il piano di prima: sulle carte si colora quello che cambia. */
  was?: PlanBefore | null;
  /** Quello che sta accanto alla carta k (il "+N" con la sua tendina). */
  extra?: (k: number) => ReactNode;
}) {
  const t = useT();
  const lang = useLang();
  const logs = useMemo(() => steps.map(step => duelLog(step)), [steps]);
  const sets = useMemo(() => steps.map(step => setOf(step.species)), [steps, setOf]);
  // Se l'esito di un passo cambia coi roll (2026-12-02, utente): lo dice la testa dei suoi turni
  const risks = useMemo(() => steps.map(step => rollRisk(step)), [steps]);
  const shots = useMemo(() => shotsOf(steps, logs, {
    me: steps.map(step => step.species), foe: threatName, anon: steps.map((_, i) => anon && i === 0), sets, foeSet: threat,
  }, t, lang), [steps, logs, threatName, anon, sets, threat, t, lang]);
  // Il piano di prima, per colorare i cambi: le sue vite sotto l'esito
  const wasSubs = useMemo(() => {
    if (!was) return null;
    const wasShots = shotsOf(was.steps, was.steps.map(step => duelLog(step)), {
      me: was.steps.map(step => step.species), foe: threatName, anon: was.steps.map(() => false), sets: was.steps.map(step => setOf(step.species)), foeSet: threat,
    }, t, lang);
    return subsOf(was.steps, wasShots);
  }, [was, threatName, setOf, threat, t, lang]);
  const subs = useMemo(() => subsOf(steps, shots), [steps, shots]);
  // La carta di prima allo stesso posto, contando dalla fine (chi la chiude con chi la chiudeva)
  const changeOf = (k: number) => {
    if (!was || !wasSubs) return null;
    const j = was.steps.length - (steps.length - k);
    const none = { role: null, use: null, res: null, sub: null };
    if (j < 0) return none;
    const prev = was.steps[j], now = steps[k];
    const a = chapter?.(k) ?? {}, b = was.chapter(j);
    const s0 = wasSubs[j], s1 = subs[k];
    const sub: Change | null = !s1 || !s0 ? (s1 || s0 ? was.tone : null)
      : s1.kind !== s0.kind ? was.tone
      : pct(s1.hp) === pct(s0.hp) ? null
      : (s1.kind === 'me' ? s1.hp > s0.hp : s1.hp < s0.hp) ? 'better' : 'worse';
    return {
      role: a.role !== b.role ? was.tone : null,
      use: a.use !== b.use && prev.species === now.species ? was.tone : null,
      res: prev.result !== now.result ? was.tone : null,
      sub,
    };
  };
  const chg = (c: Change | null | undefined) => (c ? ` chg ${c}` : '');
  // La carta del set della minaccia passando sul suo nome (2026-12-02, utente)
  const foeTip = useMemberTip(400);
  // La carta del set dei tuoi membri: sulla carta del piano (aperta sotto la carta intera) e sul nome nei turni
  const cardTip = useMemberTip(400, '.bt-step-btn');
  const [sel, setSel] = useState(0);
  // Quante righe stanno nello spazio dei turni: si parte da tutte e si scende finché non straborda (mai righe tagliate
  // in fondo); quelle che non ci stanno vanno nella pagina dopo. Si rimisura quando cambia lo spazio
  const [per, setPer] = useState(Infinity);
  const [page, setPage] = useState(0);
  const lines = useRef<HTMLOListElement>(null);
  // Il passo scelto cambia solo a mano: l'annuncio per chi legge lo schermo non parte all'apertura
  const [moved, setMoved] = useState(0);
  // Il lampo dopo una scelta: acceso un attimo, poi la classe va via
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    if (!flash || !was) { setFlashing(false); return; }
    setFlashing(true);
    const id = setTimeout(() => setFlashing(false), 1300);
    return () => clearTimeout(id);
  }, [flash, was?.steps]); // eslint-disable-line react-hooks/exhaustive-deps
  // Un'altra giocata (stesse specie ma set cambiati: i passi sono nuovi) riparte dal passo 1
  const [shownFor, setShownFor] = useState(steps);
  if (shownFor !== steps) { setShownFor(steps); setSel(0); setMoved(0); setPer(Infinity); setPage(0); }
  useLayoutEffect(() => {
    const el = lines.current;
    if (!el || stacked) return;
    const shown = el.children.length;
    if (el.scrollHeight > el.clientHeight + 1 && shown > PAGE_MIN) { setPer(shown - 1); setPage(0); }
  });
  useEffect(() => {
    const el = lines.current?.parentElement;
    if (!el || stacked || typeof ResizeObserver === 'undefined') return;
    let first = true;
    const watch = new ResizeObserver(() => { if (first) { first = false; return; } setPer(Infinity); setPage(0); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [stacked]);
  const at = Math.min(sel, Math.max(0, steps.length - 1));
  const nameless = (k: number) => anon && k === 0;
  const nameOf = (k: number) => (nameless(k) ? t('meta.sacrifice') : steps[k].species);
  useEffect(() => { onStep?.(steps.length && !nameless(at) ? steps[at].species : null); }, [at, steps]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!steps.length) return null;
  const rowsOf = (k: number) => shots.filter(s => s.step === k);
  // La vita della minaccia prima e dopo il passo k (all'inizio piena: la minaccia non prende le tue rocce)
  const foeAt = (k: number) => {
    const before = k === 0 ? 1 : [...shots].reverse().find(s => s.step < k)?.foeHp ?? 1;
    const after = [...shots].reverse().find(s => s.step === k)?.foeHp ?? before;
    return { before, after };
  };
  const meEnd = (k: number) => [...shots].reverse().find(s => s.step === k)?.meHp ?? steps[k].hp;
  const go = (k: number) => { if (k === at) return; setSel(k); setPer(Infinity); setPage(0); setMoved(n => n + 1); };
  // Le frecce sinistra e destra passano da una carta all'altra
  const onKey = (e: KeyboardEvent<HTMLOListElement>) => {
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? at - 1 : null;
    if (next === null || next < 0 || next >= steps.length) return;
    e.preventDefault();
    go(next);
    (e.currentTarget.querySelectorAll<HTMLElement>('.bt-step-btn')[next])?.focus();
  };
  // Sotto l'esito della carta: con quanta vita resta chi la ferma (chi cade niente: 2026-12-02, utente)
  const subOf = (k: number) => {
    const st = steps[k];
    // Chi la chiude con Destiny Bond cade con lei (2026-12-03)
    if (st.result === 'closes' && st.hp <= 0) return elide(t('battle.fallsWith'));
    if (st.result === 'closes' || st.result === 'stops') return elide(t('battle.left', { hp: pct(meEnd(k)) }));
    return '';
  };
  const rows = rowsOf(at);
  const pages = pagesOf(rows, per);
  const pg = Math.min(page, pages.length - 1);
  const before = pages.slice(0, pg).reduce((n, p) => n + p.length, 0);
  // I turni divisi (2026-12-02, utente): il turno di ogni riga (l'ingresso prima del turno 1 ha 0), per il riquadro a
  // fondo alterno; la prima riga di un turno lo apre
  const turnOf = new Map<Shot, number>();
  rows.reduce((n, s) => { const k = s.turn ? s.turn.n : n; turnOf.set(s, k); return k; }, 0);
  /**
   * Chi muove prima nel turno, come la Velocità della Matchup dell'editor: il simbolo della Velocità, "Primo" (o "Pari",
   * "Priorità", "Burla") e il numero; verde se muovi prima tu, rosso se muove prima lei. La frase intera nel fumetto.
   */
  const speedChip = (turn: ShotTurn) => {
    const label = turn.why === 'priority' ? t('battle.chip.priority') : turn.why === 'prankster' ? t('battle.chip.prankster')
      : turn.why === 'speed' && turn.a === turn.b ? t('battle.chip.tie') : t('battle.chip.first');
    const tone = turn.why === 'speed' && turn.a === turn.b ? 'tie' : turn.first === 'me' ? 'first' : 'second';
    return (
      <span className={`duel-speed bt-speed ${tone}`} {...hint(turn.text)}>
        <StatIcon stat="spe" /><b>{label}</b>{turn.why === 'speed' && turn.a > 0 && <span>{turn.a}</span>}
        <span className="visually-hidden">: {turn.text}</span>
      </span>
    );
  };
  const foeBind = foeTip.bind(threat);
  const turnBadge = (s: Shot) => (s.turn ? <b aria-label={t('battle.turnName', { n: s.turn.n })}>{t('battle.turn', { n: s.turn.n })}</b> : null);
  const row = (s: Shot, i: number) => {
    const n = turnOf.get(s) ?? 0;
    return (
      <li key={i} className={`bt-row ${s.actor}${s.turn ? ' tstart' : ''} ${n === 0 ? 'tentry' : n % 2 ? 'todd' : 'teven'}`}>
        {!stacked && <span className="bt-t" aria-hidden="true">{turnBadge(s)}</span>}
        <span className="bt-whocell" aria-hidden="true">
          {stacked && s.turn && <span className="bt-t">{turnBadge(s)}</span>}
          <span className="bt-who" data-tap-tip="" {...(s.actor === 'foe' ? foeBind : !nameless(s.step) && sets[s.step] ? foeTip.bind(sets[s.step]!) : {})}>{s.who}</span>
          {s.turn && s.turn.text && s.actor === s.turn.first && speedChip(s.turn)}
        </span>
        {s.move ? <span className="bt-mv" aria-hidden="true"><MovePill name={s.move} size="sm" /></span> : s.chip ? <span className="bt-chip" aria-hidden="true">{s.chip}</span> : <span className="bt-nomove" />}
        {/* Senza mossa né causa la frase sta da sola: maiuscola (2026-12-02, utente) */}
        <span className="bt-rest" aria-hidden="true">{(text => (s.move || s.chip ? text : cap(text)))([stacked && s.onlyTarget ? '' : s.rest, s.turn && s.actor !== s.turn.first ? s.turn.text : '', ...s.why].filter(Boolean).join(' · '))}</span>
        <span aria-hidden="true" className={`bt-n${s.hit?.text === 'KO' ? (s.hit.side === 'foe' ? ' ko-foe' : ' ko') : s.hit?.text.startsWith('+') ? ' up' : ''}`}>
          {s.hit?.dmg && <span className="bt-n-dmg">{s.hit.dmg}</span>}{s.hit?.text ?? ''}
        </span>
        <span className="visually-hidden">{s.turn ? `${t('battle.turnName', { n: s.turn.n })}: ` : ''}{s.line}</span>
      </li>
    );
  };

  // Il contenuto di una carta del piano (numero, sprite, nome e ruolo, frase d'uso, esito)
  const cardBody = (k: number, closer: boolean, withResult = true) => {
    const st = steps[k];
    const { use, tag, note } = chapter?.(k) ?? {};
    const sub = subOf(k);
    const c = changeOf(k);
    const tap = stacked ? { 'data-tap-tip': '' } : {};
    return (
      <>
        <span className="bt-step-n">{k + 1}</span>
        {nameless(k) ? <span className="bt-anon" aria-hidden="true">?</span> : (
          <span className="bt-mon" {...(sets[k] ? cardTip.bind(sets[k]!) : {})}><Sprite species={sets[k]?.species ?? st.species} item={sets[k]?.item} size={closer ? 60 : 48} /></span>
        )}
        <span className="bt-step-top">
          <b className="bt-step-name" {...tap} {...(!nameless(k) && sets[k] ? cardTip.bind(sets[k]!) : {})}>{nameOf(k)}</b>
          {tag?.(c?.role ?? null)}
        </span>
        <span className="bt-step-use"><span className={chg(c?.use).trim() || undefined}>{use ?? entryText(st, t)}</span>{note}</span>
        {withResult && (
          <span className={`bt-step-r r-${st.result}`} {...hint(st.result === 'ko' ? t('meta.hint.ko') : null)}>
            <span className={chg(c?.res).trim() || undefined}>{cap(t(`meta.result.${st.result}`))}</span>
            {sub && <small><span className={chg(c?.sub).trim() || undefined}>{sub}</span></small>}
          </span>
        )}
      </>
    );
  };
  // Nei passi in fila l'esito chiude il passo, sotto i turni, come il registro di una lotta ("Kingambit cade";
  // 2026-12-03, utente: in fondo, soprattutto sul telefono)
  const stepEnd = (k: number) => {
    const st = steps[k];
    const sub = subOf(k);
    const c = changeOf(k);
    return (
      <p className={`bt-step-end r-${st.result}`} {...hint(st.result === 'ko' ? t('meta.hint.ko') : null)}>
        <span className="bt-step-end-who">{nameOf(k)}</span>{' '}
        <b className={chg(c?.res).trim() || undefined}>{t(`meta.result.${st.result}`)}</b>
        {sub && <small><span className={chg(c?.sub).trim() || undefined}>{sub}</span></small>}
      </p>
    );
  };
  // Dopo una scelta: la carta con un altro membro rispetto a prima lampeggia (2026-12-03, critique)
  const flashed = (k: number) => flashing && !!was && was.steps[k]?.species !== steps[k].species;
  // Chi la chiude (2026-12-02, utente: "è quello importante"): la carta più larga e in risalto
  const isCloser = (k: number) => k === steps.length - 1 && (steps[k].result === 'closes' || steps[k].result === 'stops');
  // La vita della minaccia nel passo k: nome, barra, prima→dopo
  const foeHp = (k: number) => {
    const v = foeAt(k);
    return (
      <span className="bt-foe-hp">
        <span className="visually-hidden">{t('battle.foeHp', { name: threatName, from: pct(v.before), to: pct(v.after) })}</span>
        <span className="bt-foe-name" aria-hidden="true" data-tap-tip="" {...foeBind}>{threatName}</span>
        <span className="bt-bar" aria-hidden="true">
          <i style={{ width: `${pct(v.after)}%` }} />
          <s style={{ left: `${pct(v.after)}%`, width: `${Math.max(0, pct(v.before) - pct(v.after))}%` }} />
        </span>
        <span aria-hidden="true">{`${pct(v.before)}→${pct(v.after)}%`}</span>
      </span>
    );
  };
  // Se l'esito del passo k cambia coi roll
  const riskLine = (k: number) => {
    const r = risks[k];
    return r ? (
      <span className="bt-head-risk">
        <b>{t('battle.risk')}</b>{': '}
        {[r.unlucky && t(`battle.risk.unlucky.${r.unlucky}`), r.lucky && t(`battle.risk.lucky.${r.lucky}`)].filter(Boolean).join('; ')}
      </span>
    ) : null;
  };

  // I passi in fila: ogni carta coi suoi turni sotto, tutti in vista (la pagina scorre)
  if (stacked) {
    return (
      <div className="bt bt-story bt-stack">
        <ol className="bt-steps" aria-label={t('battle.strip')}>
          {steps.map((_, k) => {
            const closer = isCloser(k);
            const mine = rowsOf(k);
            mine.reduce((n, s) => { const m = s.turn ? s.turn.n : n; turnOf.set(s, m); return m; }, 0);
            return (
              <li key={k} className={`bt-step${closer ? ' closer' : ''}${flashed(k) ? ' bt-flash' : ''}`}>
                <div className={`bt-step-btn bt-card${closer ? ' closer' : ''}`}>{cardBody(k, closer, false)}</div>
                {mine.length > 0 && (
                  <div className="bt-log">
                    <div className="bt-log-head">{foeHp(k)}{riskLine(k)}</div>
                    <ol className="bt-lines" aria-label={t('battle.stepTitle', { n: k + 1, name: nameOf(k) })}>
                      {mine.map(row)}
                    </ol>
                  </div>
                )}
                {stepEnd(k)}
                {extra?.(k)}
              </li>
            );
          })}
        </ol>
        {foeTip.tip}
        {cardTip.tip}
      </div>
    );
  }

  return (
    <div className="bt bt-story">
      {/* Le carte del piano: l'unico comando (2026-12-02) */}
      <ol className="bt-steps" aria-label={t('battle.strip')} onKeyDown={onKey}>
        {steps.map((_, k) => {
          const { use } = chapter?.(k) ?? {};
          const closer = isCloser(k);
          return (
            <li key={k} className={`bt-step${closer ? ' closer' : ''}${flashed(k) ? ' bt-flash' : ''}`}>
              <button type="button" className={`bt-step-btn${k === at ? ' on' : ''}${closer ? ' closer' : ''}`} aria-current={k === at ? 'step' : undefined} tabIndex={k === at ? 0 : -1} onClick={() => go(k)}
                {...(use ? hint(use) : {})}>
                {cardBody(k, closer)}
              </button>
              {extra?.(k)}
            </li>
          );
        })}
      </ol>
      {/* La prova del passo scelto: una riga per azione, tutte in vista */}
      <div className="bt-log">
        <div className="bt-log-head">
          <span className="bt-log-title">
            <b>{t('battle.stepTitle', { n: at + 1, name: nameOf(at) })}</b> {entryText(steps[at], t)}
            {riskLine(at)}
          </span>
          {foeHp(at)}
          {pages.length > 1 && (
            <span className="bt-pager">
              <button type="button" className="bt-page" aria-label={t('battle.pagePrev')} disabled={pg === 0} onClick={() => setPage(pg - 1)}><span className="bt-chev prev" aria-hidden="true" /></button>
              <span className="bt-page-n" aria-live="polite" aria-label={t('battle.pageOf', { n: pg + 1, of: pages.length })}>{pg + 1}/{pages.length}</span>
              <button type="button" className="bt-page" aria-label={t('battle.pageNext')} disabled={pg === pages.length - 1} onClick={() => setPage(pg + 1)}><span className="bt-chev" aria-hidden="true" /></button>
            </span>
          )}
        </div>
        <ol ref={lines} className="bt-lines" aria-label={title}>
          {pages[pg].map((s, i) => row(s, before + i))}
        </ol>
      </div>
      {foeTip.tip}
      {cardTip.tip}
      <p className="visually-hidden" aria-live="polite">{moved > 0 ? rows.map(s => s.line).join(' ') : ''}</p>
    </div>
  );
}
