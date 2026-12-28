import { useMemo } from 'react';
import type { TeamAnalysis } from '../engine/analysis';
import type { Coaching } from '../engine/coach';
import type { TeamProblem } from '../engine/problems';
import type { EngineData } from '../engine/data';
import { judgesRoles, metaIsSeparate, rulesOf } from '../engine/formatRules';
import { dashboardData } from '../engine/overviewDashboard';
import type { TeamRating } from '../engine/rating';
import type { TeamSet } from '../engine/sets';
import { teamSummary } from '../engine/teamSummary';
import { useLang, useT } from '../i18n/react';
import type { AnalysisView } from './analysisView';
import type { KoFocus } from './AreaDetail';
import { bonusMalusLine } from './BonusMalusView';
import { OverviewDashboard } from './OverviewDashboard';
import { FixRow } from './dashboard/FixRow';
import { lowAreas } from './lowAreas';

/**
 * La Panoramica, il riassunto di tutto: il cruscotto (Riassunto con la riga Bonus/Malus, Copertura, con le minacce del
 * meta solo dove il Meta non è un'area a sé, Ruoli, Velocità) che riempie lo spazio e in fondo una riga sola coi problemi; il giudizio in cima solo con un membro.
 */
export function AnalysisOverview({ team, analysis, rating, coaching, problems, firstProblem = '', onList, data, onView, onAdd, onCollapseTeam, teamCollapsed = false }: {
  /** I problemi del team (gli stessi della barra Problemi) e il nome del primo; senza, la riga Da sistemare aspetta. */
  problems?: TeamProblem[];
  firstProblem?: string;
  onList?: (id: string) => void;
  /** Team ridotto: il cruscotto usa la densità ampia. */
  teamCollapsed?: boolean;
  /** Riduce il team (le sinergie che non stanno nel Riassunto). */
  onCollapseTeam?: () => void;
  onAdd?: () => void;
  team: TeamSet[];
  analysis: TeamAnalysis;
  rating: TeamRating | null;
  coaching?: Coaching;
  data: EngineData;
  onView: (view: AnalysisView, sub?: string, focus?: KoFocus) => void;
}) {
  const t = useT();
  const lang = useLang();
  const dash = useMemo(() => (rating ? dashboardData(team, analysis, rating, data, lang) : null), [team, analysis, rating, data, lang]);
  const bonusMalus = useMemo(() => (rating ? bonusMalusLine(rating, lang) : undefined), [rating, lang]);
  // A team completo le aree deboli (C, D): il loro numero nelle testate delle card prende il colore del voto
  const lows = useMemo(() => lowAreas(rating, team.length), [rating, team.length]);
  const weak: Partial<Record<'strength' | 'defense' | 'speed', 'C' | 'D'>> = Object.fromEntries(lows.map(low => [low.key, low.grade]));
  const summary = useMemo(() => (rating && coaching && dash ? teamSummary(team, rating, coaching, data, lang) : null), [team, rating, coaching, dash, data, lang]);
  if (team.length === 0) {
    // Team vuoto: l'invito e, sotto, le quattro carte della Panoramica vuote (tratteggiate) con cosa mostreranno
    const ghosts = [
      ['dash-summary', t('sum.title'), t('analysis.ghost.summary')],
      // Col Meta a sé la Copertura mostra solo i tipi: le minacce del meta stanno nella scheda Meta
      ['dash-coverage', t('dash.coverage'), t(metaIsSeparate(data) ? 'analysis.ghost.coverageTypes' : 'analysis.ghost.coverage')],
      ...(judgesRoles(rulesOf(data)) ? [['dash-roles', t('area.roles'), t('analysis.ghost.roles')] as const] : []),
      ['dash-speed', t('area.speed'), t('analysis.ghost.speed')],
    ] as const;
    return (
      <div className="overview overview-empty">
        <div className="overview-empty-intro">
          <p>{t('analysis.overviewEmpty')}</p>
          {onAdd && <button type="button" className="primary" onClick={onAdd}>{t('analysis.addFirst')}</button>}
        </div>
        <div className="dash ghost">
          {ghosts.map(([cls, title, text]) => (
            <section key={cls} className={`dash-card ${cls} is-ghost`} aria-label={title}>
              <div className="dash-head"><h3 className="dash-plate">{title}</h3></div>
              <p className="ghost-text">{text}</p>
            </section>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="overview">
      {/* Prima com'è fatto il team e in fondo cosa sistemare; con un membro solo, in fondo, l'invito ad aggiungerne un altro
          nella stessa striscia neutra del team incompleto */}
      {dash && summary && <OverviewDashboard data={dash} summary={summary} members={team.length} grade={rating?.grade} weak={weak} bonusMalus={team.length >= 2 ? bonusMalus : undefined} onView={onView} onCollapseTeam={onCollapseTeam} teamCollapsed={teamCollapsed} />}
      {team.length >= 2 && problems && <FixRow problems={problems} first={firstProblem} members={team.length} weak={lows.map(a => a.label)}
        lightType={lows.length && lows.every(a => a.light) && rating ? t(`archetype.${rating.teamType}`) : undefined} onList={id => onList?.(id)} />}
      {team.length < 2 && coaching && (
        <section className="fix-row building overview-headline" aria-label={t('overview.fix.title')}>
          <span className="fix-label">{t('overview.fix.building', { n: team.length })}</span>
          <span className="fix-items">{coaching.verdict}</span>
        </section>
      )}
    </div>
  );
}
