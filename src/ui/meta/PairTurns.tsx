import { useMemo, type ReactNode } from 'react';
import { PROTECT_MOVES } from '../../engine/clashRules';
import { getMove, toID } from '../../engine/dex';
import type { ClashResult, PairEvent, PairLog } from '../../engine/clashTypes';
import type { PairReplay } from '../../engine/pairBreak';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { Icon } from '../icons';
import { useMemberTip } from '../MemberCard';
import { MovePill } from '../MovePill';
import { FieldTags } from './Arena';
import { BattleField, BattleStrip, BeatRow, FieldMon, HpPlate, HpTrack, pct, Res, SpeedBadge, StripLabel, StripPlate, TurnBar, TurnBox, TurnEnd } from './BattleParts';
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery';
import { TurnsDialog } from './TurnsDialog';
import { useStepList } from './useStepList';

/**
 * I turni del doppio (2026-12-14, utente, mockup turni-doppio.html): la finestra "Come la ferma" del singolo con quattro in
 * campo. In alto la scena dell'azione scelta (i nostri due di spalle a sinistra, la minaccia e il compagno a destra, le
 * quattro vite, la mossa e il danno), sotto le linguette dei turni con ◀ ▶ e la lista delle azioni del turno. I numeri
 * vengono dal diario dello scontro (pairPlayLog), rigiocato coi piani del Meta: gli stessi del voto.
 */

const MOVED = 0.005;

/**
 * Un'azione della lista: l'evento, il turno, chi c'è in campo e la vita dei quattro prima e dopo.
 * 'start': i quattro che partono in campo, solo se il diario è vuoto (2026-12-15, utente: niente riga "In campo", la prima azione lo mostra già). `pre`: prima del turno 1.
 */
interface Beat { turn: number; pre: boolean; ev: Exclude<PairEvent, { kind: 'turn' }> | { kind: 'start' }; seats: string[]; before: number[]; after: number[]; was?: string; n?: number; field: readonly string[]; speeds?: number[]; room?: boolean }

export function beatsOf(log: PairLog): Beat[] {
  const seats = [...log.start];
  let hp: number[] = seats.map(s => (s ? 1 : 0));
  let turn = 0;
  // Il meteo e il terreno del turno (per lo sfondo): quelli del turno 1 valgono già prima del turno
  let field: readonly string[] = log.events.find(e => e.kind === 'turn')?.field ?? [];
  // La Velocità dei quattro a inizio turno (il badge sotto lo sprite)
  let speeds: number[] | undefined = log.events.find(e => e.kind === 'turn')?.speeds;
  let room = false;
  const first: Beat = { turn: 1, pre: true, ev: { kind: 'start' }, seats: [...seats], before: [...hp], after: [...hp], field };
  const out: Beat[] = [];
  for (const ev of log.events) {
    if (ev.kind === 'turn') { turn = ev.n; field = ev.field ?? []; speeds = ev.speeds; room = !!ev.room; continue; }
    if (ev.kind === 'enter') {
      const before = [...hp];
      const was = seats[ev.at];
      seats[ev.at] = ev.species;
      hp = [...hp]; hp[ev.at] = ev.hp;
      out.push({ turn: Math.max(1, turn), pre: turn === 0, ev, seats: [...seats], before, after: [...hp], was, field, speeds, room });
      continue;
    }
    const before = ev.kind === 'skip' ? [...hp] : ev.before;
    const after = ev.kind === 'skip' ? [...hp] : ev.after;
    hp = [...after];
    out.push({ turn: Math.max(1, turn), pre: turn === 0, ev, seats: [...seats], before, after, field, speeds, room });
  }
  if (!out.length) out.push(first);
  // Il numero d'ordine nel turno: solo le azioni (chi entra e il fine turno non contano)
  let last = -1, n = 0;
  for (const x of out) { if (x.turn !== last) { last = x.turn; n = 0; } if (x.ev.kind === 'act' || x.ev.kind === 'skip') x.n = ++n; }
  return out;
}

export function PairTurns({ log, result, foes, setOf: ownSet }: { log: PairLog; result: ClashResult; foes?: PairReplay['foes']; setOf: (species: string) => TeamSet | undefined }) {
  const t = useT();
  const lang = useLang();
  /** Il set di chi sta al posto `q`: dei nostri dal team, del meta dallo scontro (lo stesso Pokémon può stare da tutte e due le parti). */
  const setAt = (q: number) => (species: string) => (q < 2 ? ownSet(species) : foes?.[q - 2] ?? undefined);
  const beats = useMemo(() => beatsOf(log), [log]);
  // Chi è passato da ogni posto (2026-12-15, utente: i pallini del singolo, solo sul posto che cambia): i nomi in ordine, se
  // è uscito KO, e per ogni azione chi c'era in quel momento
  const runs = useMemo(() => {
    const list = log.start.map(s => (s ? [{ s, ko: false }] : []));
    const at = beats.map(x => {
      if (x.ev.kind === 'enter') {
        const run = list[x.ev.at];
        if (run.length) run[run.length - 1].ko = x.ev.why === 'ko';
        run.push({ s: x.ev.species, ko: false });
      }
      return list.map(run => run.length - 1);
    });
    return { list, at };
  }, [log, beats]);
  const { at, go, onKey, list } = useStepList<HTMLDivElement>(beats.length);
  // Il tooltip del set passando su uno sprite, nel campo e nelle righe (2026-12-15, utente)
  const setTip = useMemberTip(undefined, '.bf-img, .ts-who, .bs-mon');
  const phone = useMediaQuery(PHONE_QUERY);
  if (!beats.length) return null;
  const b = beats[at];
  // L'entrata ha la sua linguetta come nel singolo, ma solo se qualcuno entra già ferito (trappole e simili, 2026-12-15,
  // utente); se no l'inizio sta nel turno 1. `tab` 0 è l'entrata.
  const hasEntry = beats.some(x => x.pre && x.ev.kind === 'enter' && x.ev.hp < 1);
  const tab = (x: Beat) => (hasEntry && x.pre ? 0 : x.turn);
  const turns = [...new Set(beats.map(tab))];
  const inTurn = beats.map((x, i) => ({ x, i })).filter(r => tab(r.x) === tab(b));
  const mine = (q: number) => q < 2;

  /** Chi ha cambiato vita in un'azione, coi numeri. */
  const changes = (x: Beat) => x.seats.map((s, q) => ({ q, s, from: x.before[q], to: x.after[q] }))
    .filter(c => c.s && Math.abs(c.to - c.from) > MOVED && !(x.ev.kind === 'enter' && c.q === x.ev.at));
  const amount = (c: { from: number; to: number }) => (c.to <= 0 && c.from > 0 ? 'KO' : `${c.to > c.from ? '+' : '−'}${Math.abs(pct(c.to) - pct(c.from)) || 1}%`);
  const actor = (x: Beat) => ('at' in x.ev ? x.ev.at : -1);
  const isProtect = (move: string) => PROTECT_MOVES.has(toID(move));

  // ===== La riga di un'azione: chi, la mossa, cosa succede, quanto =====
  const say = (x: Beat): { who: string; side: number; pill?: string; line: string; out: ReactNode; tone: string; track: ReactNode; label: string } => {
    const ev = x.ev;
    const ch = changes(x);
    // Come nel singolo: verde quello che fai al meta e le cure, rosso quello che subiamo
    const toneOf = (c: { q: number; from: number; to: number }) => (c.to > c.from || !mine(c.q) ? 'good' : 'bad');
    const outOf = (): { out: ReactNode; tone: string } | null => {
      if (!ch.length) return null;
      const kos = ch.some(c => c.to <= 0 && c.from > 0);
      // Chi ha preso il colpo: non chi lo usa (contraccolpo, Life Orb: è solo una barra sotto, 2026-12-15)
      const hit = ev.kind === 'act' ? ch.filter(c => c.q !== actor(x) && c.to < c.from) : ch;
      const one = hit.length === 1 ? hit[0] : ch.length === 1 ? ch[0] : null;
      if (one) return { out: kos ? <Res tone="ko">KO</Res> : amount(one), tone: kos ? '' : toneOf(one) };
      // Più bersagli (mossa ad area, fine turno): sotto c'è una barra per ognuno, qui solo il KO se qualcuno cade (critique
      // 2026-12-15: "2 colpiti" lo dicevano già le barre)
      return { out: kos ? <Res tone="ko">KO</Res> : null, tone: '' };
    };
    // Sotto la riga la vita di ognuno che cambia (2026-12-15, utente, bozza A: nostri e del meta, cure comprese)
    const track = ch.length > 0 && <>{ch.map(c => <HpTrack key={c.q} name={c.s} side={mine(c.q) ? 'me' : 'foe'} before={c.from} now={c.to} />)}</>;
    const tag = (text: string, kind: 'good' | 'warn' | '' = '') => <Res tone={kind}>{text}</Res>;
    const chText = ch.map(c => `${c.s} ${amount(c)}`).join(', ');
    if (ev.kind === 'start') {
      const vs = (a: string, b: string) => [a, b].filter(Boolean).join(` ${t('pt.and')} `);
      const line = t('pt.startLine', { mine: vs(x.seats[0], x.seats[1]), foe: vs(x.seats[2], x.seats[3]) });
      return { who: t('pt.start'), side: -1, line, out: null, tone: '', track: null, label: `${t('pt.start')}: ${line}` };
    }
    if (ev.kind === 'enter') {
      const from = ev.why === 'switch' ? t('pt.switch') : mine(ev.at) ? t('pt.bench') : t('pt.reserve');
      const line = `${t('pt.enterFor', { name: x.was ?? '' })} · ${from}`;
      return { who: t('pt.enter', { name: ev.species }), side: ev.at, line, out: tag(`${pct(ev.hp)}%`), tone: '', track: null, label: `${t('pt.enter', { name: ev.species })}, ${line}, ${pct(ev.hp)}%` };
    }
    if (ev.kind === 'end') {
      const line = ch.map(c => `${c.s} ${pct(c.from)}% → ${pct(c.to)}%`).join(', ');
      return { who: t('pt.end'), side: -1, line, ...(outOf() ?? { out: null, tone: '' }), track, label: `${t('pt.end')}: ${line}` };
    }
    if (ev.kind === 'skip') {
      const line = t(ev.why === 'sleep' ? 'pt.sleep' : 'pt.flinch');
      return { who: x.seats[ev.at], side: ev.at, line, out: tag(t(ev.why === 'sleep' ? 'pt.sleep' : 'pt.flinchShort'), 'warn'), tone: '', track: null, label: `${x.seats[ev.at]}: ${line}` };
    }
    const target = typeof ev.to === 'number' ? x.seats[ev.to] : '';
    const parts: string[] = [];
    if (!ev.move) parts.push(t('pt.noMove'));
    else if (isProtect(ev.move) && ev.to === null) parts.push(t('pt.protects'));
    else if (ev.to === 'spread') parts.push(t('pt.spread'));
    else if (target && ev.blocked?.includes(ev.to as number)) parts.push(t('pt.onBlocked', { name: target }));
    // "su X" solo se X non ha la sua barra sotto (2026-12-15, utente: "c'è già la barra sotto che fa capire")
    else if (target && !ch.some(c => c.q === ev.to)) parts.push(t('pt.on', { name: target }));
    if (ev.to === 'spread') for (const q of ev.blocked ?? []) parts.push(t('pt.blocked', { name: x.seats[q] }));
    // A vuoto: lo dice il calcolo, o un attacco a bersaglio singolo che non ha tolto niente (immune, mancato)
    const hits = ev.move && getMove(ev.move)?.category !== 'Status';
    const missed = !!ev.move && (!!ev.fail || (!!hits && typeof ev.to === 'number' && !ev.blocked?.length && Math.abs(x.after[ev.to] - x.before[ev.to]) <= MOVED));
    if (missed) parts.push(t('pt.miss'));
    const line = parts.join(' · ');
    const got = outOf() ?? { out: isProtect(ev.move) && ev.to === null ? tag(t('pt.guarded'), 'good') : missed || ev.blocked ? tag(ev.blocked ? t('pt.guarded') : t('pt.miss'), ev.blocked ? 'good' : '') : null, tone: '' };
    return { who: x.seats[ev.at], side: ev.at, pill: ev.move || undefined, line, ...got, track, label: [x.seats[ev.at], ev.move, line, chText].filter(Boolean).join(', ') };
  };

  // ===== La scena =====
  const act = actor(b);
  const ch = changes(b);
  const blocked = b.ev.kind === 'act' ? b.ev.blocked ?? [] : [];
  const pop = (q: number) => {
    const c = ch.find(x => x.q === q);
    // Il KO come nella riga: l'etichetta rossa (critique 2026-12-15: verde sul campo, rossa nella riga)
    if (c && amount(c) === 'KO') return <span key={`${at}-${q}`} className="pt-pop pt-ko"><Res tone="ko">KO</Res></span>;
    if (c) return <span key={`${at}-${q}`} className={`bf-pop pt-pop ${c.to > c.from ? 'good' : mine(q) ? 'bad' : 'good'}`}>{amount(c)}</span>;
    if (blocked.includes(q)) return <span key={`${at}-${q}`} className="pt-pop shield">{t('pt.guarded')}</span>;
    if (b.ev.kind === 'enter' && b.ev.at === q) return <span key={`${at}-${q}`} className="pt-pop in">{t('pt.in')}</span>;
    return null;
  };
  const moveTag = b.ev.kind === 'act' && b.ev.move ? <span key={`m${at}`} className="pt-move"><MovePill name={b.ev.move} size="sm" /></span>
    : b.ev.kind === 'skip' ? <span key={`m${at}`} className="pt-move"><span className="ts-chip">{t(b.ev.why === 'sleep' ? 'pt.sleep' : 'pt.flinchShort')}</span></span> : null;
  // Il badge della Velocità sotto lo sprite (come nella Matchup, 2026-12-15, utente): il posto in cui muove davvero nel
  // turno (Primo... Quarto, Trick Room e priorità comprese) e la sua Velocità a inizio turno
  const PLACES = ['editor.duelSpeedFirst', 'editor.duelSpeedSecond', 'pt.place3', 'pt.place4'] as const;
  const movers = [...new Set(inTurn.filter(r => !r.x.pre && (r.x.ev.kind === 'act' || r.x.ev.kind === 'skip')).map(r => (r.x.ev as { at: number }).at))];
  const speedBadge = (q: number) => {
    const rank = movers.indexOf(q), value = b.speeds?.[q] ?? 0;
    if (rank < 0 || value <= 0) return null;
    const tone = rank === 0 ? 'first' : rank === movers.length - 1 ? 'second' : '';
    // Il perché nel tooltip (critique 2026-12-15): la priorità della sua mossa, se ne ha
    const mv = inTurn.find(r => !r.x.pre && r.x.ev.kind === 'act' && r.x.ev.at === q)?.x.ev as { move?: string | null } | undefined;
    const prio = mv?.move ? getMove(mv.move)?.priority ?? 0 : 0;
    // Come nel singolo: anche Burla (mossa di stato) e Trick Room
    const prankster = !!mv?.move && getMove(mv.move)?.category === 'Status' && toID(setAt(q)(b.seats[q])?.ability ?? '') === 'prankster';
    const why = [prio > 0 ? t('pt.spd.prio', { move: mv!.move!, n: prio }) : prio < 0 ? t('pt.spd.last', { move: mv!.move! }) : '',
      prankster ? t('pt.spd.prankster', { move: mv!.move! }) : '', b.room ? t('pt.spd.room') : ''].filter(Boolean).join(' · ');
    return <SpeedBadge place={t(PLACES[rank])} tone={tone} value={value} tip={`${t(`pt.spd.${rank + 1}` as 'pt.spd.1', { n: value })}${why ? ` · ${why}` : ''}`} />;
  };
  const seat = (q: number) => {
    const s = b.seats[q];
    if (!s) return null;
    const down = b.after[q] <= 0;
    return (
      <span key={q} className={`bf-mon${mine(q) ? '' : ' foe'} pt-s${q}${down ? ' down' : ''}${q === act ? ' act' : ''}`}>
        <span className="bf-img">
          <FieldMon species={s} setOf={setAt(q)} back={mine(q)} size={mine(q) ? 168 : 118} tip={setTip.bind} />
          {q === act && moveTag}
          {speedBadge(q)}
          {pop(q)}
        </span>
      </span>
    );
  };
  // Telefono: la piastra della striscia (2026-12-15, utente), col numero sopra chi cambia vita
  const stripPlate = (q: number) => {
    const sp = b.seats[q];
    if (!sp) return <span key={q} />;
    const c = ch.find(x => x.q === q);
    const pop = c ? { text: amount(c), tone: amount(c) === 'KO' ? 'ko' : c.to > c.from ? 'good' : mine(q) ? 'bad' : 'good' } : blocked.includes(q) ? { text: t('pt.guarded'), tone: 'shield' } : null;
    return <StripPlate key={q} side={mine(q) ? 'me' : 'foe'} mon={<FieldMon species={sp} setOf={setAt(q)} size={40} tip={setTip.bind} />} name={sp}
      before={b.before[q]} now={b.after[q]} act={q === act} pop={pop} speed={speedBadge(q)} />;
  };
  const plate = (q: number) => {
    const s = b.seats[q];
    if (!s) return null;
    const run = runs.list[q], cur = runs.at[at][q];
    const dots = run.length > 1 && (
      <span className="ts-left">{run.map((r, k) => <i key={k} className={k === cur ? 'on' : k < cur && r.ko ? 'out' : undefined} />)}</span>
    );
    return <HpPlate key={q} name={s} before={b.before[q]} now={b.after[q]} act={q === act} extra={dots} />;
  };

  // ===== La fine =====
  const closer = result.closer === null ? null : beats[beats.length - 1].seats[result.closer];
  // Prima chi dei tuoi cade in quello che hai appena visto, coi nomi; il totale dei membri persi (vita compresa) solo se
  // dice qualcosa in più (critique 2026-12-15: "perdi 0,44 membri" dopo una partita senza KO non si capiva)
  const lostN = result.shownLost;
  const fallen = [...new Set(beats.flatMap(x => [0, 1].filter(q => x.seats[q] && x.before[q] > 0 && x.after[q] <= 0).map(q => x.seats[q])))];
  const members = (n: number) => (Math.abs(n - 1) < 0.005 ? t('pt.member1') : t('pt.members', { n: new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(n) }));
  const falls = fallen.length ? t(fallen.length > 1 ? 'pt.fallMany' : 'pt.falls', { names: fallen.join(` ${t('pt.and')} `) }) : t('pt.noneFalls');
  const extra = lostN - fallen.length > 0.005 ? t(fallen.length ? 'pt.lostTotal' : 'pt.lostHp', { m: members(lostN) }) : '';
  const lostLine = [falls, extra].filter(Boolean).join(' · ');
  const fin = result.stopped && result.threatHp <= 0
    ? { head: t('pt.stopped', { n: result.turns }), line: `${closer ? `${t('pt.closes', { name: closer })} · ` : ''}${lostLine}`, tone: 'good' as const }
    : result.stopped ? { head: t('pt.held'), line: lostLine, tone: 'warn' as const }
      : { head: t('pt.notStopped'), line: lostLine, tone: 'bad' as const };

  // La riga come nel singolo (2026-12-15, utente: "la presentazione dei turni del singolo")
  const row = (x: Beat, i: number) => {
    const r = say(x);
    const species = r.side >= 0 ? x.seats[r.side] : null;
    const who = species ? <FieldMon species={species} setOf={setAt(r.side)} size={40} tip={setTip.bind} /> : x.ev.kind === 'start' ? <Icon name="play" /> : null;
    return (
      <BeatRow key={i} on={i === at} onClick={() => go(i)} who={who} side={r.side >= 0 ? (mine(r.side) ? 'me' : 'foe') : undefined} name={r.who} typeOf={species} move={r.pill}
        small={r.line} out={r.out} outTone={r.tone} extra={r.track} label={r.side >= 0 ? `${t(mine(r.side) ? 'pt.stripMe' : 'pt.stripFoe')}, ${r.label}` : r.label} />
    );
  };
  const cur = tab(b);
  const lastTab = turns[turns.length - 1];
  const n = inTurn.findIndex(r => r.i === at) + 1;

  return (
    <div className="ts pt" onKeyDown={onKey}>
      {phone ? (
        <BattleStrip label={t('pt.field', { a: b.seats[0], b: b.seats[1], c: b.seats[2], d: b.seats[3] || '—' })}>
          <StripLabel left={t('pt.stripFoe')} right={<FieldTags field={b.field} />} />
          {stripPlate(2)}{stripPlate(3)}
          <StripLabel left={t('pt.stripMe')} />
          {stripPlate(0)}{stripPlate(1)}
        </BattleStrip>
      ) : (
        <BattleField field={b.field} className="pt-field" label={t('pt.field', { a: b.seats[0], b: b.seats[1], c: b.seats[2], d: b.seats[3] || '—' })}>
          <span className="pt-plates foe"><span className="pt-plates-in" aria-hidden="true">{plate(2)}{plate(3)}</span><FieldTags field={b.field} /></span>
          <span className="pt-mons" aria-hidden="true">{seat(2)}{seat(3)}{seat(0)}{seat(1)}</span>
          <span className="pt-plates mine" aria-hidden="true">{plate(0)}{plate(1)}</span>
        </BattleField>
      )}
      <TurnBar at={at} count={beats.length} go={go} turn={cur || null} n={n} of={inTurn.length}
        tabs={turns.length > 1 && (
          <span className="ts-seg">
            {turns.map(k => (
              <button key={k} type="button" className={`ts-pg${k === cur ? ' on' : ''}`} aria-current={k === cur ? 'step' : undefined} onClick={() => go(beats.findIndex(x => tab(x) === k))}>
                {k ? t('battle.turn', { n: k }) : t('battle.entryShort')}
              </button>
            ))}
          </span>
        )} />
      <div ref={list} className="ts-story">
        <TurnBox entry={!cur} head={cur ? t('battle.turnName', { n: cur }) : undefined}>
          {inTurn.map(({ x, i }) => row(x, i))}
        </TurnBox>
        {cur === lastTab && <TurnEnd tone={fin.tone} head={fin.head} line={fin.line} />}
      </div>
      {setTip.tip}
    </div>
  );
}

/** La finestra dei turni del doppio (come quella del singolo). Il diario si calcola quando si apre. */
export function PairTurnsModal({ title, play, setOf, nested = false, onClose }: {
  title: string; play: () => PairReplay | null;
  setOf: (species: string) => TeamSet | undefined; nested?: boolean; onClose: () => void;
}) {
  const t = useT();
  return (
    <TurnsDialog title={title} nested={nested} onClose={onClose} wait={<p className="pt-wait" role="status">{t('pt.wait')}</p>}>
      <PairTurnsPlayed play={play} setOf={setOf} />
    </TurnsDialog>
  );
}

/** Lo scontro rigiocato (una volta sola, quando la finestra è aperta). */
function PairTurnsPlayed({ play, setOf }: { play: () => PairReplay | null; setOf: (species: string) => TeamSet | undefined }) {
  const t = useT();
  const got = useMemo(play, [play]);
  return got ? <PairTurns log={got.log} result={got.result} foes={got.foes} setOf={setOf} /> : <p className="ma-none">{t('meta.playNone')}</p>;
}
