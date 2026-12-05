import { useId, useRef, useState, type CSSProperties } from 'react';
import { PHONE_QUERY, TABLET_QUERY, useMediaQuery } from '../useMediaQuery';
import type { CoachAdvice, CoachProblem } from '../../engine/coach';
import type { ProposalGroup, Proposal } from '../../engine/coachProposals';
import { THREAT_FIXED, type ThreatFix } from '../../engine/coachThreats';
import type { TeamRating } from '../../engine/rating';
import type { AreaSnapshot } from '../../engine/teamGain';
import { gameName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import { BAND_EASY } from '../meta/metaBands';
import { EeveeMoment } from '../EeveeMoment';
import { Icon } from '../icons';
import { PokemonIcon } from '../PokemonName';
import { typeColor } from '../Sprite';
import { gainText } from './gainText';
import { firstType, proposalName, subjectOf, type RowActions } from './effects';
import { Hero } from './HeroCard';

/** La minaccia su cui si è aperto il Coaching ("Chi la ferma?" del Matchup): il nome e il suo punteggio di partenza. */
export interface CoachThreat { species: string; from: number }

/**
 * Il Coaching su una minaccia del Meta ("Chi la ferma?", 2026-12-04, utente, mockup schermo 2): a sinistra "Torna al
 * Matchup", la minaccia (fascia e punteggio, "✕ Tutte" torna al Coaching di sempre) e i cambi che la portano sopra
 * THREAT_FIXED (dal voto più alto, ognuno con "52 → 79"); a destra la carta grande del cambio aperto, con la minaccia per
 * prima in Risolve. Nessun cambio basta: lo dice, col migliore che c'è. `advice` null: lo scheletro.
 */
export function ThreatFocus({ threat, advice, problems, before, rating, actions, onBack, onClear }: {
  threat: CoachThreat; advice: CoachAdvice | null; problems: CoachProblem[]; before: AreaSnapshot | null; rating: TeamRating | null;
  actions: RowActions; onBack?: () => void; onClear?: () => void;
}) {
  const tr = useT();
  const lang = useLang();
  const headId = useId();
  const heroTitle = useRef<HTMLDivElement>(null);
  const [heroId, setHeroId] = useState<string | null>(null);
  // Telefono e tablet (una colonna): la carta prima della lista, come nel Coaching di sempre: toccando un cambio si vede
  const phone = useMediaQuery(PHONE_QUERY);
  const tablet = useMediaQuery(TABLET_QUERY);
  const stacked = phone || tablet;
  const info = advice?.threats?.[threat.species];
  const problemKey = `meta:${threat.species}`;
  // "Senza risposta" è un problema del Coaching (la stessa regola del malus); se no la minaccia è Difficile
  const fromBand = tr(problems.some(p => p.key === problemKey) ? 'meta.level.none' : 'meta.level.hard');
  const toBand = (score: number) => tr(score >= BAND_EASY ? 'meta.level.free' : 'meta.level.ok');
  const round = (n: number) => Math.round(n);
  const line = (species: string, from: number, to: number, start = fromBand) =>
    tr('coach.threat.line', { species, from: start, to: toBand(to), a: round(from), b: round(to) });
  // Il cambio come lo conosce il Coaching (coi problemi che risolve), se c'è; se no quello della ricerca sulla minaccia
  const real = (p: Proposal): Proposal => {
    if (p.kind === 'move') return p;
    const known = advice?.fixes.find(f => f.species === p.fix.species && f.index === p.fix.index && f.kind === p.fix.kind);
    return known ? { kind: 'fix', fix: known } : p;
  };
  // Il cambio in breve, senza il voto: "Garchomp al posto di Gholdengo", "Terremoto su Kingambit"
  const shortName = (p: Proposal) => (p.kind === 'move'
    ? tr('coach.threat.moveName', { to: gameName('move', p.fix.to, lang), member: p.fix.member })
    : p.fix.kind === 'swap' ? `${p.fix.species} ${tr('coach.row.instead', { member: p.fix.member ?? '' })}` : `${p.fix.species} ${tr('coach.row.free')}`);
  const rows = (info?.fixes ?? []).map((tf, i) => ({ tf, group: { id: `t${i}|${subjectOf(tf.proposal)}`, lead: null, options: [real(tf.proposal)] } as ProposalGroup }));
  const open = rows.find(r => r.group.id === heroId) ?? rows[0] ?? null;
  const back = onBack && (
    <button type="button" className="coach-back coach-threat-back" onClick={onBack}><span aria-hidden="true">‹ </span>{tr('coach.threat.back')}</button>
  );
  const box = (
    <div className="coach-threat-box">
      <PokemonIcon name={threat.species} />
      <span className="coach-threat-name"><b>{threat.species}</b><small>{fromBand} · {round(info?.from ?? threat.from)}</small></span>
      {onClear && <button type="button" className="coach-back coach-threat-clear" aria-label={tr('coach.threat.allAria')} onClick={onClear}><Icon name="close" />{tr('coach.threat.all')}</button>}
    </div>
  );

  // Nessun cambio la porta sopra la soglia
  if (advice && info && rows.length === 0) {
    const best = info.best;
    return (
      <div className="coaching coach-threat-empty">
        {back}
        <div className="coach-empty is-stuck">
          <EeveeMoment pose="down" />
          <div className="coach-empty-text">
            <h3>{tr('coach.threat.none')}</h3>
            {box}
            <p>{best ? tr('coach.threat.best', { score: round(best.score), name: shortName(best.proposal) }) : tr('coach.threat.nothing')}</p>
          </div>
        </div>
      </div>
    );
  }

  const busy = !advice;
  // Chi è la minaccia e la via del ritorno: in cima alla colonna sul computer; su telefono e tablet prima della proposta,
  // così arrivando si vede subito di chi si parla
  const head = (
    <>
      {back}
      <h4 id={headId} className="coach-diag-head">{tr('coach.threat.head', { species: threat.species })}</h4>
      {box}
    </>
  );
  const rail = (
      <aside key="rail" className="coach-diag" aria-labelledby={headId}>
        {!stacked && head}
        {!busy && <p className="coach-diag-sub coach-threat-count">{tr('coach.threat.count', { n: rows.length })}</p>}
        <div className="coach-diag-box">
          {busy ? (
            <ol className="coach-diag-list" aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => <li key={i} className="coach-rank-skeleton" aria-hidden="true" />)}
            </ol>
          ) : (
            <ol className="coach-diag-list">
              {rows.map(({ tf, group }) => (
                <li key={group.id}>
                  <ThreatRow tf={tf} p={group.options[0]} from={info!.from} open={group === open?.group} onOpen={() => setHeroId(group.id)} />
                </li>
              ))}
            </ol>
          )}
        </div>
      </aside>
  );
  const main = (
      <section key="main" className="coach-main" aria-label={tr('coach.list.title')}>
        {open ? (
          <Hero key={open.group.id} group={open.group} choice={0} onChoose={() => {}} problems={problems} before={before} rating={rating} actions={actions}
            flash={false} titleRef={heroTitle} hideSolved={[problemKey]}
            threatLines={[line(threat.species, info!.from, open.tf.score), ...open.tf.also.map(a => line(a.species, a.from, a.to, tr(a.none ? 'meta.level.none' : 'meta.level.hard')))]} />
        ) : (
          <>
            {/* Telefono e tablet: sopra la sagoma, Eevee che cerca (come nel Coaching e in Completa team); sul computer non c'è */}
            <div className="fill-think coach-think" aria-hidden="true"><EeveeMoment pose="thinking" /><span>{tr('coach.thinking')}</span></div>
            <div className="coach-hero skeleton" aria-hidden="true" />
            <p className="visually-hidden" role="status">{tr('coach.computing')}</p>
          </>
        )}
      </section>
  );
  return <div className="coaching coach-cure coach-threat">{stacked ? [<div key="lead" className="coach-threat-lead">{head}</div>, main, rail] : [rail, main]}</div>;
}

/** Una riga: chi entra (e, piccolo, chi esce), il voto in più, e la minaccia prima → dopo. */
function ThreatRow({ tf, p, from, open, onOpen }: { tf: ThreatFix; p: Proposal; from: number; open: boolean; onOpen: () => void }) {
  const tr = useT();
  const lang = useLang();
  const name = proposalName(p, tr, lang);
  const seat = p.kind === 'move'
    ? tr('coach.item.move', { member: p.fix.member, from: p.fix.from ? gameName('move', p.fix.from, lang) : tr('coach.row.emptySlot') })
    : p.fix.kind === 'swap' ? tr('coach.row.instead', { member: p.fix.member ?? '' }) : tr('coach.row.free');
  return (
    <button type="button" className={`coach-rank${open ? ' is-open' : ''}${p.kind === 'move' ? ' is-move' : ''}`} aria-current={open ? 'true' : undefined}
      style={{ '--t1': typeColor(firstType(p)) } as CSSProperties} aria-label={tr('coach.rank.openAria', { name })} onClick={onOpen}>
      <span className={`coach-rank-mon${p.kind === 'fix' ? ` is-${p.fix.kind}` : ''}`} aria-hidden="true">
        <PokemonIcon name={subjectOf(p)} />
        {p.kind === 'fix' && (p.fix.kind === 'swap' ? <span className="coach-rank-out"><PokemonIcon name={p.fix.member ?? ''} /></span> : <span className="coach-rank-out is-free" />)}
      </span>
      <span className="coach-rank-who">
        <b>{p.kind === 'move' ? gameName('move', p.fix.to, lang) : p.fix.species}</b>
        <small>{seat}</small>
      </span>
      <span className="coach-rank-end">
        <b className="coach-rank-gain">{gainText(p.fix.gain)}</b>
      </span>
      <span className="coach-rank-pills coach-threat-score">{Math.round(from)} → <b className={tf.score >= THREAT_FIXED ? 'is-up' : undefined}>{Math.round(tf.score)}</b></span>
    </button>
  );
}
