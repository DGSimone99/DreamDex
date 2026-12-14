import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { PROTECT_MOVES } from '../../engine/clashRules';
import { getMove, toID } from '../../engine/dex';
import type { ClashResult, PairEvent, PairLog } from '../../engine/pairClash';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { BackSprite } from '../BackSprite';
import { Icon } from '../icons';
import { ModalShell } from '../ModalShell';
import { MovePill } from '../MovePill';
import { PokemonIcon } from '../PokemonName';
import { Sprite } from '../Sprite';
import { useEscape } from '../useEscape';
import { elide } from './roleText';

/**
 * I turni del doppio (2026-12-14, utente, mockup turni-doppio.html): la finestra "Come la ferma" del singolo con quattro in
 * campo. In alto la scena dell'azione scelta (i nostri due di spalle a sinistra, la minaccia e il compagno a destra, le
 * quattro vite, la mossa e il danno), sotto le linguette dei turni con ◀ ▶ e la lista delle azioni del turno. I numeri
 * vengono dal diario dello scontro (pairPlayLog), rigiocato coi piani del Meta: gli stessi del voto.
 */

const pct = (hp: number) => Math.round(Math.max(0, Math.min(1, hp)) * 100);
const tone = (hp: number) => (pct(hp) >= 60 ? 'hi' : pct(hp) >= 30 ? 'mid' : 'lo');
const MOVED = 0.005;

/** Un'azione della lista: l'evento, il turno, chi c'è in campo e la vita dei quattro prima e dopo. */
/** 'start': i quattro che partono in campo (prima riga del turno 1: chi esce col cambio si vede almeno lì). */
interface Beat { turn: number; ev: Exclude<PairEvent, { kind: 'turn' }> | { kind: 'start' }; seats: string[]; before: number[]; after: number[]; was?: string; n?: number }

export function beatsOf(log: PairLog): Beat[] {
  const seats = [...log.start];
  let hp: number[] = seats.map(s => (s ? 1 : 0));
  let turn = 0;
  const out: Beat[] = [{ turn: 1, ev: { kind: 'start' }, seats: [...seats], before: [...hp], after: [...hp] }];
  for (const ev of log.events) {
    if (ev.kind === 'turn') { turn = ev.n; continue; }
    if (ev.kind === 'enter') {
      const before = [...hp];
      const was = seats[ev.at];
      seats[ev.at] = ev.species;
      hp = [...hp]; hp[ev.at] = ev.hp;
      out.push({ turn: Math.max(1, turn), ev, seats: [...seats], before, after: [...hp], was });
      continue;
    }
    const before = ev.kind === 'skip' ? [...hp] : ev.before;
    const after = ev.kind === 'skip' ? [...hp] : ev.after;
    hp = [...after];
    out.push({ turn: Math.max(1, turn), ev, seats: [...seats], before, after });
  }
  // Il numero d'ordine nel turno: solo le azioni (chi entra e il fine turno non contano)
  let last = -1, n = 0;
  for (const x of out) { if (x.turn !== last) { last = x.turn; n = 0; } if (x.ev.kind === 'act' || x.ev.kind === 'skip') x.n = ++n; }
  return out;
}

export function PairTurns({ log, result, setOf }: { log: PairLog; result: ClashResult; setOf: (species: string) => TeamSet | undefined }) {
  const t = useT();
  const lang = useLang();
  const beats = useMemo(() => beatsOf(log), [log]);
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' }); }, [sel]);
  if (!beats.length) return null;
  const at = Math.min(sel, beats.length - 1);
  const go = (k: number) => setSel(Math.max(0, Math.min(beats.length - 1, k)));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(at - 1); }
  };
  const b = beats[at];
  const turns = [...new Set(beats.map(x => x.turn))];
  const inTurn = beats.map((x, i) => ({ x, i })).filter(r => r.x.turn === b.turn);
  const mon = (species: string, size: number) => <Sprite species={setOf(species)?.species ?? species} item={setOf(species)?.item} size={size} />;
  const mine = (q: number) => q < 2;

  /** Chi ha cambiato vita in un'azione, coi numeri. */
  const changes = (x: Beat) => x.seats.map((s, q) => ({ q, s, from: x.before[q], to: x.after[q] }))
    .filter(c => c.s && Math.abs(c.to - c.from) > MOVED && !(x.ev.kind === 'enter' && c.q === x.ev.at));
  const amount = (c: { from: number; to: number }) => (c.to <= 0 && c.from > 0 ? 'KO' : `${c.to > c.from ? '+' : '−'}${Math.abs(pct(c.to) - pct(c.from)) || 1}%`);
  const actor = (x: Beat) => ('at' in x.ev ? x.ev.at : -1);
  const isProtect = (move: string) => PROTECT_MOVES.has(toID(move));

  // ===== La riga di un'azione: chi, la mossa, cosa succede, quanto =====
  const say = (x: Beat): { who: string; side: number; pill?: string; line: string; out: ReactNode; label: string } => {
    const ev = x.ev;
    const ch = changes(x);
    const outOf = (): ReactNode => {
      if (!ch.length) return null;
      if (ch.length === 1) {
        const c = ch[0];
        const good = c.to > c.from;
        return <><span className={`pt-v${good ? ' heal' : ''}${c.to <= 0 ? ' ko' : ''}`}>{amount(c)}</span><span className="pt-on">{c.q === actor(x) ? t('battle.toSelf') : t('battle.toWho', { name: c.s })}</span></>;
      }
      return <span className="pt-multi">{ch.map(c => <span key={c.q}>{c.s}<b className={c.to > c.from ? 'heal' : undefined}>{amount(c)}</b></span>)}</span>;
    };
    const chText = ch.map(c => `${c.s} ${amount(c)}`).join(', ');
    if (ev.kind === 'start') {
      const vs = (a: string, b: string) => [a, b].filter(Boolean).join(` ${t('pt.and')} `);
      const line = t('pt.startLine', { mine: vs(x.seats[0], x.seats[1]), foe: vs(x.seats[2], x.seats[3]) });
      return { who: t('pt.start'), side: -1, line, out: null, label: `${t('pt.start')}: ${line}` };
    }
    if (ev.kind === 'enter') {
      const from = ev.why === 'switch' ? t('pt.switch') : mine(ev.at) ? t('pt.bench') : t('pt.reserve');
      const line = `${t('pt.enterFor', { name: x.was ?? '' })} · ${from}`;
      return { who: t('pt.enter', { name: ev.species }), side: ev.at, line, out: <span className="pt-tag">{pct(ev.hp)}%</span>, label: `${t('pt.enter', { name: ev.species })}, ${line}, ${pct(ev.hp)}%` };
    }
    if (ev.kind === 'end') {
      const line = ch.map(c => `${c.s} ${pct(c.from)}% → ${pct(c.to)}%`).join(', ');
      return { who: t('pt.end'), side: -1, line, out: outOf(), label: `${t('pt.end')}: ${line}` };
    }
    if (ev.kind === 'skip') {
      const line = t(ev.why === 'sleep' ? 'pt.sleep' : 'pt.flinch');
      return { who: x.seats[ev.at], side: ev.at, line, out: null, label: `${x.seats[ev.at]}: ${line}` };
    }
    const target = typeof ev.to === 'number' ? x.seats[ev.to] : '';
    const parts: string[] = [];
    if (!ev.move) parts.push(t('pt.noMove'));
    else if (isProtect(ev.move) && ev.to === null) parts.push(t('pt.protects'));
    else if (ev.to === 'spread') parts.push(t('pt.spread'));
    else if (target && ev.blocked?.includes(ev.to as number)) parts.push(t('pt.onBlocked', { name: target }));
    else if (target) parts.push(t('pt.on', { name: target }));
    if (ev.to === 'spread') for (const q of ev.blocked ?? []) parts.push(t('pt.blocked', { name: x.seats[q] }));
    // A vuoto: lo dice il calcolo, o un attacco a bersaglio singolo che non ha tolto niente (immune, mancato)
    const hits = ev.move && getMove(ev.move)?.category !== 'Status';
    const missed = !!ev.move && (!!ev.fail || (!!hits && typeof ev.to === 'number' && !ev.blocked?.length && Math.abs(x.after[ev.to] - x.before[ev.to]) <= MOVED));
    if (missed) parts.push(t('pt.miss'));
    const line = parts.join(' · ');
    const out = outOf() ?? (missed || ev.blocked ? <span className="pt-tag">{ev.blocked ? t('pt.guarded') : t('pt.miss')}</span> : null);
    return { who: x.seats[ev.at], side: ev.at, pill: ev.move || undefined, line, out, label: [x.seats[ev.at], ev.move, line, chText].filter(Boolean).join(', ') };
  };

  // ===== La scena =====
  const act = actor(b);
  const ch = changes(b);
  const blocked = b.ev.kind === 'act' ? b.ev.blocked ?? [] : [];
  const pop = (q: number) => {
    const c = ch.find(x => x.q === q);
    if (c) return <span key={`${at}-${q}`} className={`pt-pop ${c.to > c.from ? 'good' : mine(q) ? 'bad' : 'good'}`}>{amount(c)}</span>;
    if (blocked.includes(q)) return <span key={`${at}-${q}`} className="pt-pop shield">{t('pt.guarded')}</span>;
    if (b.ev.kind === 'enter' && b.ev.at === q) return <span key={`${at}-${q}`} className="pt-pop in">{t('pt.in')}</span>;
    return null;
  };
  const moveTag = b.ev.kind === 'act' && b.ev.move ? <span key={`m${at}`} className="pt-move"><MovePill name={b.ev.move} size="sm" tip={false} /></span>
    : b.ev.kind === 'skip' ? <span key={`m${at}`} className="pt-move"><span className="ts-chip">{t(b.ev.why === 'sleep' ? 'pt.sleep' : 'pt.flinchShort')}</span></span> : null;
  const seat = (q: number) => {
    const s = b.seats[q];
    if (!s) return null;
    const down = b.after[q] <= 0;
    return (
      <span key={q} className={`pt-mon pt-s${q}${down ? ' down' : ''}${q === act ? ' act' : ''}`}>
        <span className="pt-img">
          {mine(q) ? <BackSprite species={setOf(s)?.species ?? s} item={setOf(s)?.item} size={140} /> : mon(s, 96)}
          {q === act && moveTag}
          {pop(q)}
        </span>
      </span>
    );
  };
  const plate = (q: number) => {
    const s = b.seats[q];
    if (!s) return null;
    return (
      <span key={q} className={`pt-plate${q === act ? ' act' : ''}${b.after[q] <= 0 ? ' down' : ''}`}>
        <span className="pt-plate-top"><b>{s}</b><span className="pt-hp-n">{pct(b.after[q])}<small>%</small></span></span>
        <span className="ts-bar" aria-hidden="true"><i className="ghost" style={{ width: `${pct(Math.max(b.before[q], b.after[q]))}%` }} /><i className={`now ${tone(b.after[q])}`} style={{ width: `${pct(b.after[q])}%` }} /></span>
      </span>
    );
  };

  // ===== La fine =====
  const closer = result.closer === null ? null : beats[beats.length - 1].seats[result.closer];
  const lost = new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(result.lost);
  const lastTurn = turns[turns.length - 1];
  const fin = result.stopped && result.threatHp <= 0
    ? { head: t('pt.stopped', { n: result.turns }), line: `${closer ? `${t('pt.closes', { name: closer })} · ` : ''}${t('pt.lost', { n: lost })}`, tone: 'good' }
    : result.stopped ? { head: t('pt.held'), line: t('pt.lost', { n: lost }), tone: 'warn' }
      : { head: t('pt.notStopped'), line: t('pt.lost', { n: lost }), tone: 'bad' };

  const row = (x: Beat, i: number) => {
    const r = say(x);
    const kind = x.ev.kind;
    const who = r.side >= 0 ? x.seats[r.side] : '';
    return (
      <li key={i}>
        <button type="button" className={`pt-row k-${kind}${i === at ? ' on' : ''}`} aria-current={i === at} onClick={() => go(i)}>
          <span className="pt-n" aria-hidden="true">{kind === 'enter' ? <Icon name="swap" /> : kind === 'start' ? <Icon name="play" /> : kind === 'end' ? '·' : x.n}</span>
          <span className="pt-ico" aria-hidden="true">{kind === 'enter' ? <PokemonIcon name={(x.ev as { species: string }).species} /> : who ? <PokemonIcon name={who} /> : null}</span>
          <span className="pt-what" aria-hidden="true">
            <span className="pt-l1">{r.side >= 0 && <span className={`pt-side ${mine(r.side) ? 'm' : 'f'}`} />}<b className="pt-who">{r.who}</b>{r.pill && <MovePill name={r.pill} size="sm" />}</span>
            {r.line && <span className="pt-l2">{r.line}</span>}
          </span>
          <span className="pt-out" aria-hidden="true">{r.out}</span>
          <span className="visually-hidden">{r.label}</span>
        </button>
      </li>
    );
  };

  return (
    <div className="ts pt" onKeyDown={onKey}>
      <div className="pt-field" role="group" aria-label={t('pt.field', { a: b.seats[0], b: b.seats[1], c: b.seats[2], d: b.seats[3] || '—' })}>
        <span className="pt-plates foe" aria-hidden="true">{plate(2)}{plate(3)}</span>
        <span className="pt-mons" aria-hidden="true">{seat(2)}{seat(3)}{seat(0)}{seat(1)}</span>
        <span className="pt-plates mine" aria-hidden="true">{plate(0)}{plate(1)}</span>
      </div>
      <div className="pt-bar">
        <nav className="ts-seg" aria-label={t('pt.turns')}>
          {turns.map(n => (
            <button key={n} type="button" className={`ts-pg${n === b.turn ? ' on' : ''}`} aria-current={n === b.turn ? 'step' : undefined} onClick={() => go(beats.findIndex(x => x.turn === n))}>
              {t('battle.turn', { n })}
            </button>
          ))}
        </nav>
        <div className="pt-ctl">
          <button type="button" className="ts-arrow" aria-label={t('pt.prev')} disabled={at === 0} onClick={() => go(at - 1)}><Icon name="prev" /></button>
          <span className="pt-where" aria-live="polite">{t('pt.step', { turn: b.turn, n: inTurn.findIndex(r => r.i === at) + 1, of: inTurn.length })}</span>
          <button type="button" className="ts-arrow" aria-label={t('pt.next')} disabled={at === beats.length - 1} onClick={() => go(at + 1)}><Icon name="next" /></button>
        </div>
      </div>
      <ol ref={list} className="pt-list">
        {inTurn.map(({ x, i }) => row(x, i))}
        {b.turn === lastTurn && (
          <li className={`pt-fin t-${fin.tone}`}>
            <span className="pt-n" aria-hidden="true"><Icon name={fin.tone === 'good' ? 'check' : 'close'} /></span>
            <span className="pt-what"><b className="pt-who">{fin.head}</b><span className="pt-l2">{fin.line}</span></span>
          </li>
        )}
      </ol>
    </div>
  );
}

/** La finestra dei turni del doppio (come TurnsModal del singolo). Il diario si calcola quando si apre. */
export function PairTurnsModal({ title, play, setOf, nested = false, onClose }: {
  title: string; play: () => { log: PairLog; result: ClashResult } | null;
  setOf: (species: string) => TeamSet | undefined; nested?: boolean; onClose: () => void;
}) {
  const t = useT();
  const id = useId();
  const close = useRef<HTMLButtonElement>(null);
  useEscape(onClose, { capture: nested });
  // Lo scontro si rigioca dopo il primo fotogramma: la finestra si apre subito
  const [got, setGot] = useState<{ log: PairLog; result: ClashResult } | null | undefined>(undefined);
  useEffect(() => { close.current?.focus(); const raf = requestAnimationFrame(() => setGot(play())); return () => cancelAnimationFrame(raf); }, [play]);
  return (
    <ModalShell className="ma-turns-dialog" titleId={`${id}-title`} title={elide(title)} closeLabel={t('help.close')} onClose={onClose} closeRef={close} contained>
      <div className="ma-turns">
        {got === undefined ? <p className="pt-wait" role="status">{t('pt.wait')}</p>
          : got ? <PairTurns log={got.log} result={got.result} setOf={setOf} />
            : <p className="ma-none">{t('meta.playNone')}</p>}
      </div>
    </ModalShell>
  );
}
