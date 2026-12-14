import { useEffect, useId, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { BreakRow } from '../../engine/breakthrough';
import { battleSpecies } from '../../engine/dex';
import { closerSeat, pairPick, pairScore, seatsOf, type PairPlay, type PairSeat } from '../../engine/pairBreak';
import type { ClashResult, PairLog } from '../../engine/pairClash';
import type { TeamSet } from '../../engine/sets';
import { useT } from '../../i18n/react';
import { Icon } from '../icons';
import { hint } from '../MoveTip';
import { Sprite, TypeChip, typeColor } from '../Sprite';
import { PokemonIcon } from '../PokemonName';
import { BAND_OK } from './metaBands';
import { PairTurnsModal } from './PairTurns';

const pct = (hp: number) => Math.round(Math.max(0, Math.min(1, hp)) * 100);
const cap = (text: string) => text.replace(/^./, c => c.toLocaleUpperCase());
/** Il colore di un voto: come le fasce della scheda (sotto BAND_OK difficile, sotto 50 male). */
const toneOf = (score: number) => (score >= BAND_OK ? 'good' : score >= 50 ? 'warn' : 'bad');

/**
 * La scheda Matchup del doppio (2026-12-13, utente, mockup due-coppie-singolo E): il banner del singolo, sotto una
 * linguetta per ogni compagno della minaccia (quanto pesa e il voto contro di lui), poi le due coppie che fanno quel
 * voto (la prima, MIGLIORE, e la seconda senza membri in comune). Ogni coppia è una carta su due righe, una per posto in
 * campo: chi la manda KO (chiara) e il compagno (più scura, come la metà sinistra delle carte del singolo).
 */
/** Sotto questo voto (su 100) la coppia migliore la ferma solo "a malapena" (2026-12-14). */
const BARELY = 15;

export function PairBoard({ row, names, setOf, lead, score, level, levelTone, stop, back, was, sheet = false, turnsOf }: {
  row: BreakRow;
  /** I membri conosciuti del team, nell'ordine dei posti delle coppie (`a`, `b`). */
  names: string[];
  setOf: (species: string) => TeamSet | undefined;
  lead: ReactNode;
  score: ReactNode;
  level: string;
  levelTone: string;
  stop?: () => void;
  back?: { line: string };
  /** Dopo un cambio del Coaching: "era 52", in testa alla seconda riga del riassunto. */
  was?: string;
  sheet?: boolean;
  /** Il diario di una coppia contro la minaccia e il compagno (per la finestra dei turni); senza, niente "Turni". */
  turnsOf?: (partner: string | null, a: number, b: number) => { log: PairLog; result: ClashResult } | null;
}) {
  const t = useT();
  const id = useId();
  const mates = row.pairs ?? [];
  const [sel, setSel] = useState(0);
  // Cambiata minaccia o team, si riparte dal compagno più frequente
  useEffect(() => { setSel(0); }, [row]);
  // La coppia di cui si guardano i turni (col compagno della minaccia di quel momento)
  const [turns, setTurns] = useState<{ play: PairPlay; partner: string | null } | null>(null);
  const playTurns = useMemo(() => (turns && turnsOf ? () => turnsOf(turns.partner, turns.play.a, turns.play.b) : null), [turns, turnsOf]);
  const mate = mates[Math.min(sel, mates.length - 1)];
  const pick = mate ? pairPick(mate.pairs) : { first: null, second: null, score: 0 };
  const found = [pick.first, pick.second].filter((p): p is PairPlay => !!p);
  // La coppia migliore la ferma, ma perdendo quasi tutto (voto sotto BARELY): "1 coppia" farebbe pensare a una risposta vera
  const barely = !!pick.first && pairScore(pick.first.lost) < BARELY;
  const typeList = battleSpecies(row.set)?.types ?? [];
  const plate = { '--t1': typeColor(typeList[0] ?? ''), '--t2': typeColor(typeList[1] ?? typeList[0] ?? '') } as CSSProperties;
  // I due posti in campo: quello di chi la manda KO prima (riga chiara), l'altro sotto. I nomi della coppia sono di chi parte
  const rowsOf = (p: PairPlay): [PairSeat, PairSeat] => { const seats = seatsOf(p), at = closerSeat(p); return [seats[at], seats[1 - at]]; };
  const firstOf = (p: PairPlay) => names[rowsOf(p)[0].start];
  const secondOf = (p: PairPlay) => names[rowsOf(p)[1].start];
  const sum = (
    <div className={sheet ? 'rc-psum' : 'rc-sum'}>
      <b>{found.length === 0 ? t('meta.pairs.none') : barely ? t('meta.pairs.barely') : found.length === 1 ? t('meta.pairs.one') : t('meta.pairs.two')}</b>
      {(was || pick.first) && <span>{[was, pick.first ? t('meta.banner.bestPair', { a: firstOf(pick.first), b: secondOf(pick.first) }) : ''].filter(Boolean).join(' · ')}</span>}
    </div>
  );
  const stopBtn = stop && <button type="button" className="ma-stop" onClick={stop}>{t('meta.stop')}</button>;
  const mon = (species: string, size: number) => <Sprite species={setOf(species)?.species ?? species} item={setOf(species)?.item} size={size} />;
  /** Come finisce chi è nel posto alla fine: la manda KO (con la vita che gli resta), cade, o resta in campo. */
  const outcome = (seat: PairSeat, closes: boolean) => {
    const hp = pct(seat.hp);
    const tone = hp >= 60 ? 'hi' : hp >= 30 ? 'mid' : 'lo';
    return closes ? <>
      <span className="rc-res r-closes">{cap(t('meta.result.closes'))}</span>
      <span className={`rc-hp ${tone}`}><span className="rc-bar"><i style={{ width: `${Math.max(2, hp)}%` }} /></span><span className="rc-left">{hp > 0 ? t('battle.left', { hp }) : t('battle.fallsWith')}</span></span>
    </> : hp <= 0 ? <span className="pb-fall">{cap(t('meta.result.ko'))}</span>
      : <span className="pb-stay">{t('meta.route.ally', { hp })}</span>;
  };
  const outcomeText = (seat: PairSeat, closes: boolean) => (closes ? `${t('meta.result.closes')}, ${t('battle.left', { hp: pct(seat.hp) }).toLocaleLowerCase()}`
    : pct(seat.hp) > 0 ? t('meta.route.ally', { hp: pct(seat.hp) }) : t('meta.result.ko'));
  /** Chi era partito ed è caduto o uscito: quando. */
  const leftText = (seat: PairSeat) => t(seat.enter!.ko ? 'meta.pairs.fellTurn' : 'meta.pairs.outTurn', { n: seat.enter!.out });
  /**
   * Una riga della carta, un posto in campo. Se dalla panchina è entrato qualcuno, come il cambio del singolo: a sinistra
   * chi era partito (grigio, col segno di come è uscito), la freccia sul taglio, a destra chi è entrato e come finisce.
   */
  const slot = (seat: PairSeat, closes: boolean) => {
    const swapped = !!seat.enter && seat.end !== seat.start;
    if (!swapped) {
      return (
        <span className={`pb-slot${closes ? ' closes' : ''}`}>
          <span className={`pb-start${pct(seat.hp) <= 0 ? ' pb-gone' : ''}`}>
            <span className="rc-mon">{mon(names[seat.start], 48)}{!closes && pct(seat.hp) <= 0 && <span className="rc-mark ko"><Icon name="close" /></span>}</span>
            <span className="rc-who"><b className="rc-nm">{names[seat.start]}</b><span className="rc-say">{t('meta.pairs.start')}</span></span>
          </span>
          <span className="pb-end">{outcome(seat, closes)}</span>
        </span>
      );
    }
    return (
      <span className={`pb-slot swapped${closes ? ' closes' : ''}`}>
        <span className={`pb-start${seat.enter!.ko ? ' pb-gone' : ''}`}>
          <span className="rc-mon">{mon(names[seat.start], 48)}
            {seat.enter!.ko ? <span className="rc-mark ko"><Icon name="close" /></span> : <span className="rc-mark out"><Icon name="swap" /></span>}</span>
          <span className="rc-who"><b className="rc-nm">{names[seat.start]}</b><span className="pb-left">{leftText(seat)}</span></span>
        </span>
        <span className="pb-node" aria-hidden="true"><Icon name="next" /></span>
        <span className="pb-end">
          <span className={`rc-mon${pct(seat.hp) <= 0 ? ' pb-gone' : ''}`}>{mon(names[seat.end], 48)}</span>
          <span className="rc-who"><b className="rc-nm">{names[seat.end]}</b><span className="rc-say">{t('meta.pairs.inTurn', { n: seat.enter!.turn })}</span></span>
          <span className="pb-out">{outcome(seat, closes)}</span>
        </span>
      </span>
    );
  };
  const seatText = (seat: PairSeat, closes: boolean) => (seat.enter && seat.end !== seat.start
    ? `${names[seat.start]}: ${leftText(seat).toLocaleLowerCase()}; ${names[seat.end]}: ${t('meta.pairs.inTurn', { n: seat.enter.turn }).toLocaleLowerCase()}, ${outcomeText(seat, closes)}`
    : `${names[seat.start]}: ${outcomeText(seat, closes)}`);
  const card = (p: PairPlay, k: number) => {
    const [top, other] = rowsOf(p);
    const label = [seatText(top, true), seatText(other, false)].join('. ');
    return (
      <li key={k}>
        <div className={`rc pb-card${k === 0 ? ' best' : ''}`} role="group" aria-label={`${k === 0 ? t('meta.card.best') : t('meta.pairs.second')}. ${label}`}>
          {slot(top, true)}
          {slot(other, false)}
          {turnsOf && (
            <button type="button" className="rc-turns pb-turns" aria-label={t('meta.pairs.turns', { a: names[top.start], b: names[other.start] })} {...hint(t('meta.card.turnsShort'))}
              onClick={() => setTurns({ play: p, partner: mate?.partner ?? null })}>
              <Icon name="play" />
              <span className="rc-turns-t" aria-hidden="true">{t('meta.card.turnsWord')}</span>
            </button>
          )}
          <span className={`rc-flag${k === 0 ? '' : ' pb-flag2'}`} aria-hidden="true">{k === 0 ? t('meta.card.best') : t('meta.pairs.second')}</span>
        </div>
      </li>
    );
  };
  return (
    <div className={`ma-part rc-board pb-board${sheet ? ' in-sheet' : ''}`}>
      {back && <p className="ma-back-line" role="status"><Icon name="check" />{back.line}</p>}
      <div className="rc-banner">
        <div className="rc-plate" style={plate}>{lead}<span className="rc-vs" aria-hidden="true">VS</span></div>
        <div className="rc-id">
          {sheet ? <p className="rc-name" aria-hidden="true">{row.species}</p> : <h5 className="rc-name">{row.species}</h5>}
          <span className="rc-types">{typeList.map(type => <TypeChip key={type} type={type} />)}</span>
        </div>
        {!sheet && sum}
        <div className="rc-grade">{score}<span className={`rc-level tone-${levelTone}`}>{level}</span></div>
        {!sheet && stopBtn}
      </div>
      {sheet && <div className="rc-pline">{sum}{stopBtn}</div>}
      {mates.length > 0 && (
        <div className="pb-mates">
          <span className="pb-mates-t" id={id}>{t('meta.pairs.with')}</span>
          <div className="pb-seg" role="group" aria-labelledby={id}>
            {mates.map((m, k) => (
              <button key={m.partner ?? k} type="button" aria-pressed={k === sel} onClick={() => setSel(k)}
                aria-label={t('meta.pairs.tab', { name: m.partner ?? '', w: Math.round(m.weight * 100), score: Math.round(m.score) })}>
                {m.partner && <span className="pb-ico"><PokemonIcon name={m.partner} /></span>}
                <span className="pb-nm">{m.partner}</span>
                <span className="pb-w">{Math.round(m.weight * 100)}%</span>
                <span className={`pb-v tone-${toneOf(m.score)}`}>{Math.round(m.score)}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="rc-wrap">
        {!pick.first ? <p className="ma-none">{t('meta.playNone')}</p> : (
          <ul className="rc-list pb-list" aria-label={t('meta.banner.list', { name: row.species })}>
            {found.map(card)}
            {!pick.second && (
              <li className="pb-empty">
                <Icon name="ban" />
                <span><b>{t('meta.pairs.noSecond')}</b>{t('meta.pairs.noSecondWhy', { a: firstOf(pick.first), b: secondOf(pick.first) })}</span>
              </li>
            )}
          </ul>
        )}
      </div>
      {turns && playTurns && (
        <PairTurnsModal title={t('pt.title', { a: firstOf(turns.play), b: secondOf(turns.play) })} play={playTurns} setOf={setOf} nested={sheet} onClose={() => setTurns(null)} />
      )}
    </div>
  );
}
