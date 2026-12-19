import { BarHead } from '../offense/TargetsTip';
import { useEffect, useMemo, useState } from 'react';
import { duelLog, type BreakRow } from '../../engine/breakthrough';
import { battleSpecies, toID } from '../../engine/dex';
import type { TeamSet } from '../../engine/sets';
import { MoveChips, moveShares, type MoveShare } from '../offense/MoveChips';
import type { TeamRating } from '../../engine/rating';
import { gradeFor } from '../../engine/rating';
import { useLang, useT } from '../../i18n/react';
import { AnalysisSheet } from '../AnalysisSheet';
import type { AreaContext } from '../AreaDetail';
import { AreaHero } from '../AreaHero';
import { CardsLegend } from '../CardsLegend';
import { MemberMon } from '../defense/MemberMon';
import { FloatTip, useFloatAnchor } from '../FloatTip';
import { PedanaCard } from '../PedanaCard';
import { Sprite } from '../Sprite';
import { TipHead, TipSec } from '../TipHead';
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { useRoving } from '../useRoving';
import { MetaBars, type MetaPiece } from './MetaBars';
import { bandsOf, BANDS, memberSummaries, ROLE_KEYS, pairThreats, type MemberRoleKey, type MemberSummary, type ThreatBand } from './metaBands';
import { useMemberRoles } from './MetaView';
import { roleName } from './roleText';

const ROLE_TONE: Record<MemberRoleKey, string> = { counter: 'var(--good)', wall: 'var(--good)', check: 'var(--good)', revenge: 'var(--warn)' };
const BAND_TONE: Record<ThreatBand, string> = { easy: 'var(--good)', ok: 'var(--good)', hard: 'var(--warn)', none: 'var(--bad)' };

/**
 * La scheda Generale di Meta (2026-12-03, utente, mockup generale-2): come le Generali di Offesa e Difesa. Per ogni membro
 * la barra dei ruoli contro le minacce del meta (Counter, Muro, Check, Revenge, poi il grigio), il conto di quante ne
 * copre e quante ne chiude lui nel piano migliore; in fondo Team coverage con le minacce in fasce. Il clic su un pezzo apre
 * "Matchup" sulla minaccia peggiore del pezzo. Sotto i 1100 px i membri come carte Pedana, come la Difesa.
 */
export function MetaGeneral({ rating, ctx }: { rating: TeamRating; ctx: AreaContext }) {
  const t = useT();
  const lang = useLang();
  const rows = useMemo(() => rating.breakthrough?.rows ?? [], [rating.breakthrough]);
  const roles = useMemberRoles(ctx.team, ctx.data);
  const nav = useRoving<HTMLTableElement>();
  const cards = useMediaQuery(FLIP_TABLES_QUERY);
  const [sheet, setSheet] = useState<{ title: string; mon?: string; threats: BreakRow[] } | null>(null);
  // A squadra chiusa, sotto la barra: le mosse che lavorano di più contro il meta (2026-12-05, utente: "come gli attacchi")
  const moves = useMemo(() => (ctx.roomy ? metaMoveShares(ctx.team, rows) : null), [ctx.roomy, ctx.team, rows]);
  // Cambiato il team, il foglio aperto non punta a minacce che non ci sono più
  useEffect(() => setSheet(null), [rows]);
  if (!rating.breakthrough) return <p className="ma-empty">{t('meta.off')}</p>;

  const total = rows.length;
  const bySpecies = new Map(rows.map(r => [r.species, r]));
  const worstFirst = (names: string[]) => names.map(n => bySpecies.get(n)).filter((r): r is BreakRow => !!r).sort((a, b) => a.score - b.score);
  const members = memberSummaries(ctx.team, rows, roles);
  const bands = bandsOf(rows);
  const teamName = t('odetail.gen.total');
  const of = t('meta.gen.of', { n: total });
  const detail = t('meta.tab.detail');
  const openThreat = (species: string) => ctx.openFocus?.('meta', { kind: 'metaThreat', species, open: true });
  const onPick = ctx.openFocus ? (p: MetaPiece) => { if (p.threats[0]) openThreat(p.threats[0].species); } : undefined;
  // Doppio (2026-12-06): niente ruoli; la barra del membro conta le minacce contro cui è nella coppia migliore e (critique
  // 2026-12-15: un pezzo solo non diceva niente) nella seconda coppia, le due delle carte della Matchup
  const pairMode = rows.some(r => !!r.pair);
  const knownSlots = ctx.team.flatMap((set, slot) => (battleSpecies(set) ? [slot] : []));
  const pairStops = (m: MemberSummary) => (knownSlots.indexOf(m.slot) < 0 ? { first: [], second: [] } : pairThreats(rows, knownSlots.indexOf(m.slot)));
  const rolePieces = (m: MemberSummary): MetaPiece[] => pairMode
    ? [{ key: 'first', cls: 'mg-counter', tag: t('meta.gen.inPair'), threats: worstFirst(pairStops(m).first), tone: 'var(--good)' },
      { key: 'second', cls: 'mg-second', tag: t('meta.gen.inSecond'), threats: worstFirst(pairStops(m).second), tone: 'var(--good)' }]
    : ROLE_KEYS.map(k => ({ key: k, cls: `mg-${k}`, tag: roleName(k, t), threats: worstFirst(m.roles[k]), tone: ROLE_TONE[k] }));
  const bandPieces: MetaPiece[] = BANDS.map(b => ({ key: b, cls: `mg-${b}`, tag: t(`meta.band.${b}`), threats: bands[b], tone: BAND_TONE[b], keep: b === 'none' }));
  const answered = total - bands.none.length;
  const roleLegend: [string, string][] = [...(pairMode ? [['mg-counter', t('meta.gen.inPair')], ['mg-second', t('meta.gen.inSecond')]] as [string, string][] : ROLE_KEYS.map((k): [string, string] => [`mg-${k}`, roleName(k, t)])),
    // Il grigio "—" in fondo alla barra anche nella legenda (critique 2026-12-15)
    ['mg-rest', t(pairMode ? 'meta.gen.restPair' : 'meta.gen.restRole')]];
  const coveredOf = (m: MemberSummary) => (pairMode ? pairStops(m).first.length + pairStops(m).second.length : m.covered);
  const bandLegend: [string, string][] = BANDS.map(b => [`mg-${b}`, t(`meta.band.${b}`)]);
  const memberBar = (m: MemberSummary, pick = onPick) => (
    <MetaBars pieces={rolePieces(m)} rest={total - coveredOf(m)} n={coveredOf(m)} total={total} who={m.species} mon={m.species} of={of} onPick={pick} pickPlace={detail} />
  );
  const teamBar = (pick = onPick) => <MetaBars pieces={bandPieces} n={answered} total={total} who={teamName} of={of} alarm onPick={pick} pickPlace={detail} />;

  if (cards) {
    // Telefono e tablet (come la Difesa): il pezzo toccato apre il foglio con le sue minacce, da lì il dettaglio
    const sheetPick = (title: string, mon?: string) => (p: MetaPiece) => setSheet({ title: `${title} · ${p.tag}`, mon, threats: p.threats });
    return (
      <div className="def-general og-cards-frame mg-general">
        <AreaHero label={teamName} grade={gradeFor(rating.areas.find(a => a.key === 'meta')?.value ?? 0, lang)}>
          <div className="og-card-row">{teamBar(sheetPick(teamName))}</div>
          <CardsLegend side="def" pieces={bandLegend} />
        </AreaHero>
        <CardsLegend side="def" pieces={roleLegend} />
        <ul className="og-cards" aria-label={t('detail.member')}>
          {members.map(m => {
            const set = ctx.team[m.slot];
            return (
              <PedanaCard key={`${m.species}-${m.slot}`} types={(set && battleSpecies(set)?.types) || []} name={m.species} species={set?.species ?? m.species} item={set?.item}
                openLabel={t('meta.gen.cardOpen', { name: m.species })} onOpen={() => setSheet({ title: m.species, mon: m.species, threats: worstFirst(m.closes) })}
                tag={<span className={`og-card-tag mg-card-tag${m.closes.length ? '' : ' zero'}`}>{t('meta.gen.closesShort', { n: m.closes.length })}</span>}>
                <div className="og-card-row">{memberBar(m, sheetPick(m.species, m.species))}</div>
              </PedanaCard>
            );
          })}
        </ul>
        {sheet && (
          <AnalysisSheet title={sheet.title} lead={sheet.mon ? <Sprite species={sheet.mon} size={56} /> : undefined} onClose={() => setSheet(null)} className="og-sheet mg-sheet">
            <ul className="mg-sheet-list" aria-label={sheet.title}>
              {sheet.threats.map(r => (
                <li key={r.species}>
                  <button type="button" className="mg-sheet-mon" onClick={() => { setSheet(null); openThreat(r.species); }}>
                    <Sprite species={r.set.species} item={r.set.item} size={40} /><span>{r.species}</span><b>{Math.round(r.score)}</b>
                  </button>
                </li>
              ))}
            </ul>
          </AnalysisSheet>
        )}
      </div>
    );
  }

  return (
    <div className={`def-frame def-general mg-general${ctx.roomy ? ' roomy' : ''}`}>
      <div className="ad-scroll">
        <table ref={nav.ref} className="def-grid def-members" aria-label={`${t('area.meta')}: ${t('detail.tab.general')}`} onKeyDown={nav.onKeyDown} onFocus={nav.onFocus}>
          <colgroup><col className="def-col-mon" /><col /><col /></colgroup>
          <thead>
            <tr>
              <th scope="col" className="def-mon-h">{t('detail.member')}</th>
              <th scope="col"><BarHead icon="target" word={t('meta.gen.against', { n: total })} /></th>
              {/* Doppio (critique 2026-12-15): una testa sola che dice cosa conta */}
              <th scope="col" className="og-share-col">{pairMode ? t('meta.gen.closesPair') : <>{t('meta.gen.closes')} <small className="og-share-unit">{t('meta.gen.closesSub')}</small></>}</th>
            </tr>
          </thead>
          <tbody>
            {members.map(m => (
              <tr key={`${m.species}-${m.slot}`} className="mg-member">
                <th scope="row"><MemberMon name={m.species} set={ctx.team[m.slot]} stats /></th>
                <td>{memberBar(m)}{moves && <MoveChips shares={moves[m.slot] ?? []} of={of} total={total} />}</td>
                <td><Closes who={m.species} threats={worstFirst(m.closes)} total={total} /></td>
              </tr>
            ))}
            <tr className="og-fill" aria-hidden="true"><td colSpan={3} /></tr>
          </tbody>
          <tfoot>
            <tr className="og-total">
              <th scope="row"><span className="og-plate">{teamName}</span></th>
              <td>{teamBar()}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="rob-legend og-legend" aria-hidden="true"><CardsLegend side="def" pieces={roleLegend} /></div>
    </div>
  );
}

/**
 * Le mosse di ogni membro contro il meta, come le pastiglie dell'Offesa: per ogni minaccia che il membro chiude in una sua
 * strada (il suo duello della Matchup) la mossa che le fa più danno; per ogni mossa d'attacco del set, contro quante.
 */
function metaMoveShares(team: TeamSet[], rows: BreakRow[]): MoveShare[][] {
  return team.map(set => {
    const names = new Set([toID(set.species), toID(battleSpecies(set)?.name ?? set.species)]);
    const best = new Map<string, string>();
    for (const row of rows) {
      const route = row.routes.find(r => names.has(toID(r.species)));
      const last = route?.steps[route.steps.length - 1];
      if (!last || (last.result !== 'closes' && last.result !== 'stops')) continue;
      const dealt = new Map<string, number>();
      for (const e of duelLog(last)?.events ?? []) if (e.kind === 'move' && e.side === 'me' && e.damage > 0) dealt.set(e.move, (dealt.get(e.move) ?? 0) + e.damage);
      const top = [...dealt].sort((a, b) => b[1] - a[1])[0];
      if (top) best.set(row.species, top[0]);
    }
    const targets = [...best.keys()].map(label => ({ label, kind: 'mon' as const, plain: 'ohko' as const, setup: null, once: null }));
    return moveShares(set.moves, targets, x => best.get(x.label));
  });
}

/** Quante ne chiude: il numero (accento, grigio a zero), col tooltip delle minacce che chiude. */
function Closes({ who, threats, total }: { who: string; threats: BreakRow[]; total: number }) {
  const t = useT();
  const tip = useFloatAnchor<true>();
  const n = threats.length;
  return (
    <span className={`mg-closes def-num total${n ? '' : ' zero'}`} data-nav="" role="img" aria-label={t('meta.gen.closesAria', { name: who, n })} {...(n ? tip.bind(true) : {})}>
      {n}
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone="var(--accent)" className="kot mg-tip">
          <TipHead sprite={who} title={who} sub={t('meta.gen.closes')} num={<>{n}<small>/{total}</small></>} />
          <TipSec>
            <div className="kot-list mons mg-tip-list">
              {threats.map(r => <span key={r.species} className="mg-tip-mon" data-species={r.species} title={r.species}><Sprite species={r.set.species} item={r.set.item} size={40} /><b>{Math.round(r.score)}</b></span>)}
            </div>
          </TipSec>
        </FloatTip>
      )}
    </span>
  );
}
