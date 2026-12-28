import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { TeamAnalysis } from '../engine/analysis';
import type { Coaching, CoachProblem, ProblemCategory } from '../engine/coach';
import type { EngineData } from '../engine/data';
import { judgesRoles, rulesOf } from '../engine/formatRules';
import type { RankedCandidate } from '../engine/candidateRanking';
import { battleName } from '../engine/dex';
import { moveSwaps, type MoveFix } from '../engine/moveFixes';
import { hardThreats, isThreatId, PROBLEMS_FROM, shownProblems } from '../engine/problems';
import type { TeamRating } from '../engine/rating';
import type { TeamSet } from '../engine/sets';
import type { TeamTips } from '../engine/teamTips';
import { useLang, useT } from '../i18n/react';
import { AnalysisOverview } from './AnalysisOverview';
import { AnalysisTabs } from './AnalysisTabs';
import { resolveView, type AnalysisView, type TabView } from './analysisView';
import type { AreaKey, KoFocus } from './AreaDetail';
import { AreaView } from './AreaView';
import { problemLook } from './problems/problemLook';
import { tipProblems, type TipsDone, type TipsInfo } from './problems/TipsView';
import { TabsGrade } from './RatingPanel';
import { PHONE_QUERY, useMediaQuery } from './useMediaQuery';

/**
 * I problemi che riguardano ogni area, nella sua testata. La Difesa prende anche le minacce del meta che nessuno regge,
 * l'Offesa quelle che nessuno manda KO; Ruoli e Bonus i ruoli che mancano, le condizioni del tipo di team e i malus (le
 * ripetizioni), senza le debolezze in comune (le dice già la Difesa).
 * `metaApart`: il Meta è un'area a sé (la scheda Meta): le minacce non stanno nelle strisce di Offesa e Difesa.
 */
const AREA_PROBLEMS: Record<AreaKey, ProblemCategory[]> = { defense: ['defense', 'meta'], strength: ['coverage', 'meta'], speed: [], meta: [], bonusMalus: ['roles', 'conditions', 'redundancy'] };
export const problemsOf = (problems: CoachProblem[] | undefined, area: AreaKey, metaApart = false) => (problems ?? [])
  .filter(p => AREA_PROBLEMS[area].includes(p.category) && !(metaApart && p.category === 'meta') && !p.key.startsWith('redundancy:sharedWeak:'));

/**
 * La scheda Analisi: le schede interne (Panoramica e le aree del voto) e il loro contenuto. La Panoramica riassume il
 * team; le aree mostrano sulla pagina sottostatistiche e tabelle complete, e i Consigli coi loro problemi.
 */
export function AnalysisPanel({ team, analysis, rating, coaching, tips = null, onTips, onList, onMove, data, view, onView, jump = null, onAdd, teamLoad = 0, ready = true, waiting = false, onCollapseTeam, teamCollapsed = false }: {
  /** Team ridotto: la Panoramica usa la densità ampia. */
  teamCollapsed?: boolean;
  /** Riduce il team (dal Riassunto della Panoramica). */
  onCollapseTeam?: () => void;
  /** I Consigli (null: si stanno calcolando) e quando la loro sottoscheda è aperta (allora si calcolano subito). */
  tips?: TeamTips | null;
  onTips?: (open: boolean) => void;
  /** Apre la lista dei Pokémon col problema scelto; con un candidato, su di lui. */
  onList?: (problem: string, candidate?: RankedCandidate) => void;
  /** Applica un cambio di mossa (annullabile). */
  onMove?: (fix: MoveFix) => void;
  /** Cambia quando si apre un altro team intero: quello mostrato prima non vale più. */
  teamLoad?: number;
  /** `coaching` è già quello di questo team (arriva un attimo dopo il voto). */
  ready?: boolean;
  /** Il voto del team si sta calcolando (doppio): i Consigli aperti restano com'erano finché arriva. */
  waiting?: boolean;
  /** Aggiungere un Pokémon (posti liberi, Panoramica vuota): porta alla scheda Pokémon. */
  onAdd?: () => void;
  team: TeamSet[];
  analysis: TeamAnalysis;
  rating: TeamRating | null;
  data: EngineData;
  coaching?: Coaching;
  /** Panoramica o un'area del voto. */
  view: AnalysisView;
  onView: (view: AnalysisView) => void;
  /**
   * Una richiesta da fuori (il blocco "Contro il tuo team" della scheda Meta): apre la vista, la sottoscheda e il
   * dettaglio acceso come un clic della Panoramica; `nonce` la ripete anche uguale.
   */
  jump?: { view: AnalysisView; sub?: string; focus?: KoFocus; nonce: number } | null;
}) {
  const tr = useT();
  const lang = useLang();
  // La sottoscheda scelta in ogni area, solo in memoria: tornando su un'area si ritrova (Generale se non c'è più)
  const [subTabs, setSubTabs] = useState<Partial<Record<AreaKey, string>>>({});
  // Il problema scelto nei Consigli di ogni area: tornando dalla lista si ritrova
  const [picked, setPicked] = useState<Partial<Record<AreaKey, string>>>({});
  // Aprire un'area anche su una sua sotto-scheda (Copertura → Coverage tipi; i Ruoli → Bonus/Malus, sottoscheda Ruoli)
  // Il dettaglio da accendere nell'area che si apre (una minaccia della Panoramica): vale solo per quell'area, e si
  // dimentica appena si passa a un'altra scheda (tornandoci non si riaccende)
  const [areaFocus, setAreaFocus] = useState<{ area: TabView; focus: KoFocus } | null>(null);
  const openView = (next: AnalysisView, sub?: string, focus?: KoFocus) => {
    const target = resolveView(next);
    const pick = target.sub ?? sub;
    if (pick && target.tab !== 'overview') setSubTabs(tabs => ({ ...tabs, [target.tab]: pick }));
    setAreaFocus(focus ? { area: target.tab, focus } : null);
    onView(target.tab);
  };
  // Una vista che non è una scheda (i Ruoli, da un link del voto o da uno stato vecchio): si apre la sua scheda con la sottoscheda
  useLayoutEffect(() => { if (resolveView(view).sub) openView(view); }, [view]);
  useLayoutEffect(() => { if (jump) openView(jump.view, jump.sub, jump.focus); }, [jump?.nonce]);
  // L'ultimo team col voto e i suoi problemi: coi Consigli aperti, dopo Applica, si resta lì finché arriva il voto nuovo
  // (mescolati, per un attimo i Consigli dicevano una cosa sbagliata)
  const [last, setLast] = useState<{ rating: TeamRating; coaching: Coaching; analysis: TeamAnalysis; team: TeamSet[]; load: number } | null>(null);
  if (rating && coaching && ready && (last?.rating !== rating || last.coaching !== coaching || last.analysis !== analysis || last.team !== team || last.load !== teamLoad)) setLast({ rating, coaching, analysis, team, load: teamLoad });
  const [tipsOpen, setTipsOpen] = useState(false);
  const held = tipsOpen && last?.load === teamLoad && (rating ? !ready : waiting) ? last : null;
  const now = held ?? { rating, coaching, analysis, team };
  // Telefono: niente Panoramica, l'Analisi si apre sull'Offesa (il voto del team sta nella barra delle schede); senza voto
  // (team vuoto o voto bloccato) resta la Panoramica col suo messaggio, senza schede.
  // La scheda Meta c'è solo con la prova di sfondamento: senza (niente statistiche) si torna alla prima scheda
  const phone = useMediaQuery(PHONE_QUERY);
  const noMeta = !now.rating?.breakthrough;
  const resolved = resolveView(view);
  const wanted = resolved.tab === 'meta' && noMeta ? { tab: 'overview' as const } : resolved;
  const target: ReturnType<typeof resolveView> = phone && wanted.tab === 'overview' ? { tab: 'strength' } : wanted;
  const area = target.tab !== 'overview' && now.rating ? target.tab : null;
  useEffect(() => { if (areaFocus && areaFocus.area !== (area ?? 'overview')) setAreaFocus(null); }, [area]);
  // Team appena iniziato: niente problemi (tranne le regole) né Consigli
  const early = now.team.length < PROBLEMS_FROM;
  const problems = useMemo(() => (now.coaching ? shownProblems(now.coaching.problems, now.team.length) : undefined), [now.coaching, now.team]);
  const all = useMemo(() => [...(problems ?? []), ...(now.rating && !early ? hardThreats(now.rating) : [])], [problems, now.rating, early]);
  const looks = useMemo(() => new Map(all.map(p => {
    const look = problemLook(p, now.team, tr, lang);
    // Doppio: una minaccia è una coppia, si dicono tutti e due
    const partner = look.species && isThreatId(p.id) ? now.rating?.breakthrough?.rows.find(row => row.species === p.subject)?.pair?.partner : undefined;
    return [p.id, partner ? { ...look, partner, title: `${look.name} + ${partner}` } : look] as const;
  })), [all, now.team, now.rating, tr, lang]);
  const sub = area ? (area === target.tab ? target.sub : undefined) ?? subTabs[area] ?? null : null;
  // Il problema risolto con Applica: vale finché la mossa è ancora lì e si resta nei Consigli
  const [applied, setApplied] = useState<(TipsDone & { load: number }) | null>(null);
  const done = applied && applied.load === teamLoad && !all.some(p => p.id === applied.id)
    && now.team.some(set => battleName(set) === applied.fix.member && moveSwaps(applied.fix).every(m => set.moves[m.slot] === m.to)) ? applied : undefined;
  const showsTips = !!area && sub === 'tips' && now.team.length > 1 && (tipProblems(all, area).length > 0 || done?.area === area);
  useEffect(() => { setTipsOpen(showsTips); onTips?.(showsTips); if (!showsTips) setApplied(null); }, [showsTips]); // eslint-disable-line react-hooks/exhaustive-deps
  const info: TipsInfo | undefined = onList && onMove && data.stats ? { problems: all, looks, tips: held ? null : tips, picked, onList, onMove, done, onDone: d => setApplied({ ...d, load: teamLoad }),
    onGo: (key, id) => { setPicked(p => ({ ...p, [key]: id })); openView(key, 'tips'); requestAnimationFrame(() => document.getElementById('tips-main')?.focus({ preventScroll: true })); },
    onPick: (key, id) => setPicked(p => ({ ...p, [key]: id })) } : undefined;
  const tabView: TabView = area ?? 'overview';
  return (
    <section aria-label={tr('analysis.region')} className="analysis">
      <h2>{tr('analysis.region')}</h2>
      {!(phone && !now.rating) && <AnalysisTabs view={tabView} onView={openView} panelId="analysis-view" areasDisabled={!now.rating}
        noOverview={phone} noMeta={noMeta} noRoles={!judgesRoles(rulesOf(data))} aside={phone && rating ? <TabsGrade rating={rating} team={team} broken={!!problems?.some(p => p.problem?.category === 'rules')} incomplete={team.length < 6} onOpen={area => openView(area)} /> : null}
        scores={Object.fromEntries((now.rating?.areas ?? []).map(a => [a.key, a.value]))} />}
      <div id="analysis-view" role="tabpanel" aria-labelledby={`analysis-view-${tabView}`} className="analysis-view">
        {area && now.rating ? (
          <AreaView key={area} rating={now.rating} area={area} team={now.team} analysis={now.analysis} problems={early ? [] : problemsOf(now.coaching?.problems, area, !!now.rating.breakthrough)} early={early} roomy={teamCollapsed} formatId={data.formatId} data={data} onCollapseTeam={teamCollapsed ? undefined : onCollapseTeam}
            picked={sub} onPick={key => setSubTabs(tabs => ({ ...tabs, [area]: key }))} tips={info}
            initialFocus={areaFocus?.area === area ? areaFocus.focus : null} onArea={(next, focus) => openView(next, undefined, focus)} />
        ) : (
          <AnalysisOverview team={team} analysis={analysis} rating={rating} coaching={coaching} problems={problems} firstProblem={problems?.[0] && looks.get(problems[0].id)?.title} onList={onList} data={data}
            onView={openView} onAdd={onAdd} onCollapseTeam={onCollapseTeam} teamCollapsed={teamCollapsed} />
        )}
      </div>
    </section>
  );
}
