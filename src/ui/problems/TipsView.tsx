import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import type { RankedCandidate } from '../../engine/candidateRanking';
import { battleName, getSpecies } from '../../engine/dex';
import { moveKey, moveSwaps, type MoveFix } from '../../engine/moveFixes';
import type { EngineData } from '../../engine/data';
import { isThreatId, type TeamProblem } from '../../engine/problems';
import type { TeamRating } from '../../engine/rating';
import type { TeamSet } from '../../engine/sets';
import type { TeamTips } from '../../engine/teamTips';
import { gameName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import type { AreaKey } from '../AreaDetail';
import { AnalysisSheet } from '../AnalysisSheet';
import { FormeName, memberLabel } from '../candidateParts';
import { gainText } from '../gainText';
import { Icon } from '../icons';
import { ThreatHead, ThreatItem, threatLabel } from '../meta/MetaView';
import { MovePill } from '../MovePill';
import { hint } from '../MoveTip';
import { Sprite, typeColor, typePair } from '../Sprite';
import { tabStep } from '../tabStep';
import { SMALL } from '../useBackClose';
import { PHONE_QUERY, useMediaQuery } from '../useMediaQuery';
import { TypeIcons } from '../typeIcons';
import { useFitCount } from '../useFit';
import { AlsoSolves, alsoText, HelpTypes, ProblemIcon, type ProblemLook } from './problemLook';

/** Quello che serve ai Consigli di ogni area: i problemi del team, chi li risolve e dove portano i clic. */
export interface TipsInfo {
  /** Tutti i problemi del team e le minacce difficili (ogni area prende i suoi). */
  problems: TeamProblem[];
  looks: Map<string, ProblemLook>;
  /** null: si stanno cercando. */
  tips: TeamTips | null;
  /** Il problema scelto in ogni area. */
  picked: Partial<Record<AreaKey, string>>;
  onPick: (area: AreaKey, id: string) => void;
  /** Apre la lista dei Pokémon col problema scelto; con un candidato, su di lui. */
  onList: (id: string, candidate?: RankedCandidate) => void;
  onMove: (fix: MoveFix) => void;
  /** Il problema appena risolto con Applica: resta detto in cima finché si resta qui, con l'Annulla. */
  done?: TipsDone;
  /** Apre i Consigli di un'altra area su un suo problema. */
  onGo?: (area: AreaKey, id: string) => void;
  onDone?: (done: TipsDone) => void;
}
export interface TipsDone { area: AreaKey; id: string; title: string; fix: MoveFix }

/** Il cambio al contrario, per l'Annulla. */
const reversed = (fix: MoveFix): MoveFix => ({ ...fix, from: fix.to, to: fix.from, more: fix.more?.map(m => ({ ...m, from: m.to, to: m.from })),
  ...(fix.item && { item: { ...fix.item, from: fix.item.to, to: fix.item.from } }) });

const TIP_KINDS: Partial<Record<AreaKey, string[]>> = { strength: ['coverage:'], defense: ['defense:'], meta: ['meta:', 'threat:'] };
/** I problemi di un'area che hanno i loro Consigli (Ruoli e Bonus no: si scelgono nella lista). */
export const tipProblems = (problems: TeamProblem[], area: AreaKey) =>
  problems.filter(p => TIP_KINDS[area]?.some(kind => p.id.startsWith(kind)));

/** Quanti Pokémon e quante mosse al massimo: gli altri con "Vedi tutti". */
const MONS = 8;
const MOVES = 3;
/** Sul telefono due mosse sole: sotto si vede già il primo Pokémon. */
const MOVES_PHONE = 2;

/**
 * La sottoscheda Consigli di Offesa, Difesa e Meta (2026-12-27, utente): a sinistra i problemi dell'area, a destra come si
 * risolve quello scelto. Prima i cambi di mossa (Applica subito, si annulla dall'avviso), poi i Pokémon dal voto più alto,
 * gli stessi della lista: un clic porta lì. A sinistra ogni problema dice cosa non va; nel Meta le minacce sono le stesse
 * righe e lo stesso banner di Matchup, col loro punteggio (2026-12-27, utente). Sul telefono un riquadro solo (2026-12-28,
 * utente): il problema scelto e sotto "4 di 17", con ‹ › per il vicino e l'elenco intero in un foglio dal basso.
 */
export function TipsView({ area, team, info, rating, data, onMatchup }: { area: AreaKey; team: TeamSet[]; info: TipsInfo; rating?: TeamRating; data?: EngineData; onMatchup?: (species: string) => void }) {
  const t = useT();
  const lang = useLang();
  const { tips, looks } = info;
  const problems = tipProblems(info.problems, area);
  const strip = useRef<HTMLDivElement>(null);
  const phone = useMediaQuery(PHONE_QUERY);
  const small = useMediaQuery(SMALL);
  const [listOpen, setListOpen] = useState(false);
  const chosen = problems.find(p => p.id === info.picked[area]);
  const picked = chosen ?? problems[0];
  const solved = (p: TeamProblem) => !!tips?.solvers[p.id]?.length || !!tips?.moves.some(fix => fix.solves.includes(p.id));
  // Nessuno scelto: si parte dal più serio che ha un cambio, non da uno senza soluzioni
  const start = !chosen && tips && !tips.few && !tips.partial ? problems.find(solved)?.id : undefined;
  useEffect(() => { if (start) info.onPick(area, start); }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = info.done?.area === area ? info.done : undefined;
  // Applicato il cambio la sua riga sparisce: il fuoco va all'avviso; annullato, ai consigli del problema tornato
  const doneBox = useRef<HTMLDivElement>(null);
  const undone = useRef(false);
  useEffect(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    if (done) doneBox.current?.focus();
    else if (undone.current) document.getElementById('tips-main')?.focus();
    undone.current = false;
  }, [done]);
  const swapText = done && [...moveSwaps(done.fix).map(m => [m.from && gameName('move', m.from, lang), gameName('move', m.to, lang)].filter(Boolean).join(' → ')), ...(done.fix.item ? [`${gameName('item', done.fix.item.from, lang)} → ${gameName('item', done.fix.item.to, lang)}`] : [])].join(', ');
  // L'avviso di Annulla in basso intanto si nasconde (problems.css): dice la stessa cosa
  const doneNote = done && (
    <div ref={doneBox} className="tips-done" tabIndex={-1} role="status">
      <Icon name="check" /><span>{t('tips.done', { name: done.title })}<small>{done.fix.member}: {swapText}</small></span>
      <button type="button" onClick={() => { const { id: back, fix } = done; undone.current = true; info.onPick(area, back); info.onMove(reversed(fix)); }}>{t('undo.undo')}</button>
    </div>
  );
  if (!picked) {
    if (!doneNote) return null;
    // Finiti qui: il primo problema delle altre aree
    const other = (['strength', 'defense', 'meta'] as const).filter(key => key !== area)
      .flatMap(key => tipProblems(info.problems, key).filter(p => !p.id.startsWith('threat:')).map(p => ({ key, id: p.id })))
      .sort((a, b) => info.problems.findIndex(p => p.id === a.id) - info.problems.findIndex(p => p.id === b.id))[0];
    return (
      <div className="tips single"><div className="tips-main" id="tips-main" tabIndex={-1}>
        {doneNote}
        <p className="tips-empty">{t('tips.clear')}</p>
        {other && info.onGo && <button type="button" className="tips-wide" onClick={() => info.onGo!(other.key, other.id)}>{t('tips.nextArea', { name: looks.get(other.id)!.title })}<Icon name="next" /></button>}
      </div></div>
    );
  }
  const { id } = picked;
  const look = looks.get(id)!;
  // Nel primo giro del doppio i candidati provati sono pochi: il numero vero arriva dopo
  const counted = !!tips && !tips.few;
  // I primi per il motore (che guarda anche i ruoli persi), mostrati dal guadagno più alto: i numeri scendono sempre
  const mons = tips?.solvers[id] ?? [];
  const moves = (tips?.moves ?? []).filter(fix => fix.solves.includes(id)).slice(0, phone ? MOVES_PHONE : MOVES);
  const shown = mons.slice(0, moves.length || tips?.partial ? MONS - 2 : MONS).sort((a, b) => Number(!!a.teamGain?.rough) - Number(!!b.teamGain?.rough) || (b.teamGain?.gain ?? 0) - (a.teamGain?.gain ?? 0));
  // Le minacce difficili non sono problemi del voto: si contano solo nel Meta, dove sono l'argomento, e lì vengono prima
  const meta = area === 'meta';
  const alsoOf = (solves: string[] | undefined) => {
    const ids = info.problems.map(p => p.id).filter(x => x !== id && solves?.includes(x) && (meta || !x.startsWith('threat:')));
    return meta ? [...ids.filter(isThreatId), ...ids.filter(x => !isThreatId(x))] : ids;
  };
  const rowOf = (p: TeamProblem) => (meta && rating ? rating.breakthrough?.rows.find(row => row.species === p.subject) : undefined);
  const threat = rowOf(picked);
  const onKey = (e: KeyboardEvent, i: number) => {
    const next = tabStep(e.key, i, problems.length, { horizontal: true, vertical: true });
    if (next === null) return;
    e.preventDefault();
    info.onPick(area, problems[next].id);
    strip.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  const at = problems.indexOf(picked);
  // Se niente lo risolve, il prossimo (poi si riparte dal primo) che ha almeno un cambio
  const nextSolved = counted && !tips.partial && !solved(picked) ? [...problems.slice(at + 1), ...problems.slice(0, at)].find(solved) : undefined;
  const itemOf = (p: TeamProblem) => {
    const own = looks.get(p.id)!;
    const row = rowOf(p);
    // Si parte dal primo che ha un cambio: quelli saltati dicono perché
    const note = counted && !tips.partial && !tips.more && !solved(p) ? t('tips.many') : undefined;
    return {
      props: row && rating ? { className: `ma-item${p === picked ? ' on' : ''}`, 'aria-label': [threatLabel(rating, row, t), note].filter(Boolean).join('. ') } : {},
      body: row && rating ? <ThreatItem rating={rating} row={row} data={data} note={note} /> : <>
        <span className="prob-ico" aria-hidden="true"><ProblemIcon look={own} /></span>
        <span className="tips-prob-text"><strong>{own.name}</strong><small>{own.note}</small></span>
      </>,
    };
  };
  // Chiuso il foglio, il fuoco torna qui da solo (ModalLock)
  const closeList = () => setListOpen(false);
  const heading = look.side ? t(look.side === 'defense' ? 'tips.hold' : 'tips.beat', { name: look.name }) : t('tips.stop', { name: look.name });
  // Sul computer accanto al titolo; su telefono e tablet in fondo, largo, dove si arriva scorrendo
  const listed = tips?.adds?.[id] || mons.length;
  const all = counted && mons.length > 0 && <button type="button" className={small ? 'tips-wide' : 'tips-all'} onClick={() => info.onList(id)}>{tips.more ? t('tips.allWait') : t('tips.all', { n: listed })}{small && <Icon name="next" />}</button>;
  const wait = [0, 1, 2, 3].map(i => <li key={i} className="tips-bone" aria-hidden="true" />);
  // Sempre montato: il lettore di schermo sente anche quando i risultati arrivano
  const news = !counted ? t('prob.emptyWait') : tips.more ? t('tips.more') : mons.length ? t(listed === 1 ? 'prob.solversOne' : 'prob.solvers', { n: listed }) : '';
  const apply = (fix: MoveFix) => { info.onDone?.({ area, id, title: look.title, fix }); info.onMove(fix); };
  const go = (to: number) => { if (problems[to]) info.onPick(area, problems[to].id); };
  return (
    <div className={`tips${problems.length === 1 ? ' single' : ''}`}>
      {!phone && problems.length > 1 && <div className="tips-side">
        {threat && <div className="ma-list-head" aria-hidden="true"><span>{t('meta.listHeadN', { n: problems.length })}</span><span>{t('meta.listScore')}</span></div>}
        <div ref={strip} className={`tips-probs${threat ? ' threats' : ''}`} role="tablist" aria-orientation="vertical" aria-label={t('prob.label')}>
        {problems.map((p, i) => {
          const on = p === picked;
          const { props, body } = itemOf(p);
          return (
            <button key={p.id} type="button" role="tab" id={`tips-${p.id}`} {...props} aria-selected={on} aria-controls="tips-main" tabIndex={on ? 0 : -1}
              onClick={() => info.onPick(area, p.id)} onKeyDown={e => onKey(e, i)}>
              {body}
            </button>
          );
        })}
        </div>
      </div>}
      <div className="tips-main" id="tips-main" tabIndex={-1} {...(phone || problems.length === 1 ? { role: 'region', 'aria-label': heading } : { role: 'tabpanel', 'aria-labelledby': `tips-${id}` })}>
        {doneNote}
        <p className="visually-hidden" role="status">{news}</p>
        <div className="tips-now">
        {threat && rating ? <header className="tips-threat"><ThreatHead key={threat.species} rating={rating} row={threat} team={team} data={data} onMatchup={onMatchup} /></header> : (
          <header className="tips-head" style={{ '--c': typeColor(look.type ?? getSpecies(look.species ?? '')?.types[0] ?? '') } as CSSProperties}>
            <span className="prob-ico" aria-hidden="true"><ProblemIcon look={look} size={56} /></span>
            <div><h5>{heading}</h5><p>{look.why}</p></div>
            <HelpTypes look={look} />
          </header>
        )}
        {phone && problems.length > 1 && (
          <div className="tips-nav">
            <button type="button" className="tips-pick" aria-haspopup="dialog" onClick={() => setListOpen(true)}>
              {t(threat ? 'tips.pickThreat' : 'tips.pickProblem', { i: at + 1, n: problems.length })}<Icon name="down" />
            </button>
            <span className="an-sheet-nav">
              <button type="button" aria-label={t(threat ? 'meta.prevThreat' : 'tips.prev')} aria-disabled={at === 0 || undefined} onClick={() => go(at - 1)}><Icon name="prev" /></button>
              <button type="button" aria-label={t(threat ? 'meta.nextThreat' : 'tips.next')} aria-disabled={at === problems.length - 1 || undefined} onClick={() => go(at + 1)}><Icon name="next" /></button>
            </span>
          </div>
        )}
        </div>
        {phone && listOpen && (
          <AnalysisSheet title={t(threat ? 'tips.threats' : 'prob.label')} sub={threat ? t('meta.listScore') : undefined} onClose={closeList} className="tips-sheet">
            <ul className="ma-list ma-list-narrow">
              {problems.map(p => {
                const { props, body } = itemOf(p);
                return <li key={p.id}><button type="button" {...props} aria-current={p === picked || undefined} onClick={() => { info.onPick(area, p.id); closeList(); }}>{body}</button></li>;
              })}
            </ul>
          </AnalysisSheet>
        )}
        {(moves.length > 0 || !!tips?.partial) && (
          <section aria-labelledby="tips-moves-title">
            <h6 id="tips-moves-title">{t('tips.moves')}</h6>
            <ul className="tips-moves">
              {tips?.partial ? <li className="tips-bone" aria-hidden="true" />
                : moves.map(fix => <MoveRow key={`${fix.index}|${moveKey(fix)}`} fix={fix} team={team} also={alsoOf(fix.solves)} looks={looks} meta={meta} onMove={apply} />)}
            </ul>
          </section>
        )}
        <section aria-labelledby="tips-mons-title">
          <div className="tips-title">
            <h6 id="tips-mons-title">{t(team.length < 6 ? 'tips.monsAdd' : 'tips.mons')}</h6>
            {counted && tips.more && mons.length > 0 && <span className="tips-more" aria-hidden="true">{t('tips.more')}</span>}
            {!small && all}
          </div>
          {tips && !mons.length && counted && !tips.partial ? <>
            <p className="tips-empty">{t(moves.length ? 'tips.onlyMoves' : 'tips.nothing')}</p>
            {nextSolved && <button type="button" className="tips-wide" onClick={() => info.onPick(area, nextSolved.id)}>{t('tips.nextSolved', { name: looks.get(nextSolved.id)!.name })}<Icon name="next" /></button>}
          </> : (
            <ul className="tips-mons">
              {!mons.length ? wait : shown.map(item => (
                <MonRow key={battleName(item.set)} item={item} team={team} also={alsoOf(item.teamGain?.solves)} looks={looks} meta={meta} onOpen={() => info.onList(id, item)} />
              ))}
            </ul>
          )}
          {small && all}
        </section>
      </div>
    </div>
  );
}

function Also({ ids, looks, meta }: { ids: string[]; looks: Map<string, ProblemLook>; meta: boolean }) {
  const t = useT();
  const lang = useLang();
  const phone = useMediaQuery(PHONE_QUERY);
  const max = phone ? 3 : 4;
  // Quello che non sta nella riga va nel "+N", mai un nome tagliato (la misura è della riga intera). L'ultimo passo prima
  // del solo "+N" è la prima cosa col suo disegno: il numero da solo non dice niente
  const box = useRef<HTMLSpanElement | null>(null), row = useRef<HTMLElement | null>(null);
  const fit = useFitCount(box, ids.length ? max + 1 : 0, `${lang}|${ids.join('|')}`, row, true);
  if (!ids.length) return null;
  // Nemmeno il disegno ci sta con "Risolve anche" davanti: via le parole (restano nel fumetto e per i lettori di schermo)
  const drawn = looks.get(ids[0])?.type ?? looks.get(ids[0])?.species;
  const wordless = fit === 0 && !!drawn;
  return (
    <span ref={el => { box.current = el; row.current = el?.closest('li') ?? null; }} className="tips-also" {...hint(alsoText(ids, looks, t))}>
      {!wordless && <span className="tips-also-word" aria-hidden="true">{t('prob.also')}</span>}<AlsoSolves ids={ids} looks={looks} max={fit - 1} tiny={fit === 1 || wordless} names={meta} />
      <span className="visually-hidden">{alsoText(ids, looks, t)}</span>
    </span>
  );
}

function MoveRow({ fix, team, also, looks, meta, onMove }: { meta: boolean; fix: MoveFix; team: TeamSet[]; also: string[]; looks: Map<string, ProblemLook>; onMove: (fix: MoveFix) => void }) {
  const t = useT();
  const lang = useLang();
  const set = team[fix.index];
  const name = set ? memberLabel(set) : fix.member;
  const swaps = moveSwaps(fix);
  const to = [...swaps.map(m => gameName('move', m.to, lang)), ...(fix.item ? [gameName('item', fix.item.to, lang)] : [])].join(', ');
  const brings = fix.brings.flatMap(id => looks.get(id)?.title ?? []);
  return (
    <li>
      <Sprite species={set?.species ?? fix.member} item={set?.item} size={44} />
      <b className="tips-who">{name}</b>
      <span className="tips-swaps">
        {swaps.map(m => (
          <span key={m.slot} className="tips-swap">
            {m.from && <><s>{gameName('move', m.from, lang)}</s><Icon name="next" /></>}
            <MovePill name={m.to} />
          </span>
        ))}
        {fix.item && <span className="tips-swap"><s>{gameName('item', fix.item.from, lang)}</s><Icon name="next" /><strong>{gameName('item', fix.item.to, lang)}</strong></span>}
      </span>
      {brings.length > 0 ? <span className="tips-also is-cost">{t('tips.brings', { list: brings.join(', ') })}</span> : <Also ids={also} looks={looks} meta={meta} />}
      {fix.gain === 0 ? <span className="tips-gain flat">{t('tips.same')}</span> : <span className={`tips-gain${fix.gain > 0 ? '' : ' down'}`}>{gainText(fix.gain)}</span>}
      <button type="button" aria-label={fix.gain === 0 ? t('tips.applySame', { member: name, to }) : t('tips.applyAria', { member: name, to, gain: gainText(fix.gain) })} onClick={() => onMove(fix)}>{t('common.apply')}</button>
    </li>
  );
}

function MonRow({ item, team, also, looks, meta, onOpen }: { meta: boolean; item: RankedCandidate; team: TeamSet[]; also: string[]; looks: Map<string, ProblemLook>; onOpen: () => void }) {
  const t = useT();
  const name = battleName(item.set);
  const types = getSpecies(name)?.types ?? [];
  const out = item.replaces === undefined ? undefined : team[item.replaces];
  const gain = gainText(item.teamGain?.gain ?? 0);
  const label = [out ? t('tips.swapAria', { species: name, member: memberLabel(out), gain }) : t('tips.addAria', { species: name, gain }), also.length ? alsoText(also, looks, t) : ''].filter(Boolean).join('. ');
  return (
    <li style={typePair(types)}>
      <button type="button" aria-label={label} onClick={onOpen}>
        <span className="tips-stage" aria-hidden="true"><i /><Sprite species={name} item={item.set.item} size={62} /></span>
        <span className="tips-mon">
          <span className="tips-name"><FormeName species={name} /><TypeIcons types={types} /></span>
          <Also ids={also} looks={looks} meta={meta} />
        </span>
        <span className="tips-score" aria-hidden="true">
          <span className="tips-gain">{gain}</span>
          <span className="tips-out">{out ? t('tips.leaves', { member: memberLabel(out) }) : t('tips.joins')}</span>
        </span>
      </button>
    </li>
  );
}
