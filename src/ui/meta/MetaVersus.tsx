import type { BreakRow } from '../../engine/breakthrough';
import { battleName } from '../../engine/dex';
import type { MetaVersus as Versus } from '../../engine/overviewDashboard';
import { gradeFor } from '../../engine/rating';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { Icon } from '../icons';
import { hint } from '../MoveTip';
import { Sprite } from '../Sprite';
import { threatCost } from './roleText';

/** Le sprite dei membri nelle due righe: la misura delle righe della Panoramica in piccolo (stanno in fila con le parole). */
const VS_SPRITE = 28;

/**
 * "Contro il tuo team", in fondo alla scheda Meta (sotto "Spesso con"): come se la cava il team col Pokémon scelto, con
 * gli stessi dati e le stesse parole della Coverage meta e delle minacce della Panoramica (`metaVersus`). In testa
 * l'etichetta e una targhetta inclinata: "scoperta" (rossa, un lato senza nessuno), "a fatica" (gialla, uno solo),
 * "gestito" (verde); per un tuo membro "nel tuo team" (ciano) e una riga che dice che i conti sono del resto del team.
 * Poi le righe dello scudo (chi lo regge) e della spada (chi lo manda KO in due colpi), con le sprite dei membri e il
 * conto colorato (0 rosso, 1 giallo, 2+ verde); un lato che non ha la riga (l'Offesa ha un bersaglio per combinazione di
 * tipi) non c'è, e nemmeno il suo link. I link aprono la Coverage meta di quell'area con la minaccia accesa; dove il Meta è
 * un'area a sé (`onMeta`) un link solo, alla scheda Meta dell'Analisi su questo Pokémon.
 * Col Meta a sé (`row`, la riga della prova di sfondamento) i conti sono quelli del voto: il punteggio della minaccia col
 * colore delle soglie del voto, quanto ti costa e la giocata migliore in piccolo (BreakVersus).
 */
export function MetaVersus({ name, versus, row, team = [], onCoverage, onMeta }: {
  name: string;
  versus?: Versus | null;
  /** La riga della prova di sfondamento di questo Pokémon: al posto delle righe della Coverage meta. */
  row?: BreakRow | null;
  /** Il team, per la sprite dei membri della giocata col loro strumento (le mega). */
  team?: TeamSet[];
  onCoverage: (side: 'defense' | 'offense') => void;
  onMeta?: () => void;
}) {
  const t = useT();
  if (row) return <BreakVersus name={name} row={row} team={team} onMeta={onMeta} />;
  if (!versus) return null;
  const tag = versus.own
    ? { cls: 'own', word: t('meta.vsOwn') }
    : versus.status === 'open' ? { cls: 'open', word: t('dash.threatOpen') }
      : versus.status === 'thin' ? { cls: 'thin', word: t('dash.threatThin') }
        : { cls: 'held', word: t('meta.vsHeld') };
  const line = (side: 'defense' | 'offense', who: string[]) => {
    const label = side === 'defense'
      ? t(who.length > 1 ? 'meta.vsHoldsMany' : 'meta.vsHolds')
      : t(who.length > 1 ? 'meta.vsKosMany' : 'meta.vsKos');
    const level = who.length === 0 ? 'open' : who.length === 1 ? 'thin' : 'held';
    return (
      <li className={`mvs-row ${side}`}>
        <Icon name={side === 'defense' ? 'shield' : 'sword'} />
        <span className="mvs-who">
          {who.length === 0
            ? <b className="mvs-none">{t('meta.vsNobody')}</b>
            : who.map(member => (
              <span key={member} className="mvs-member" title={member}>
                <Sprite species={member} size={VS_SPRITE} />
                <span className="visually-hidden">{member}, </span>
              </span>
            ))}
          <span className="mvs-label">{label}</span>
        </span>
        <span className={`mvs-count ${level}`} aria-hidden="true">{who.length}</span>
      </li>
    );
  };
  return (
    <section className="meta-sub meta-vs" aria-label={`${t('meta.vs')}: ${tag.word}`}>
      <div className="mvs-head">
        <h3>{t('meta.vs')}</h3>
        <span className={`mvs-tag ${tag.cls}`}>{tag.word}</span>
      </div>
      {versus.own && <p className="mvs-note">{t('meta.vsOwnNote', { name })}</p>}
      <ul className="mvs-rows">
        {versus.defense && line('defense', versus.defense)}
        {versus.offense && line('offense', versus.offense)}
      </ul>
      <div className="mvs-links">
        {onMeta && (
          <button type="button" className="dash-link" onClick={onMeta} aria-label={t('meta.vsMetaSr', { name })}>
            {t('meta.vsMeta')}<Icon name="next" />
          </button>
        )}
        {!onMeta && versus.defense && (
          <button type="button" className="dash-link" onClick={() => onCoverage('defense')} aria-label={t('meta.vsDefenseSr', { name })}>
            {t('meta.vsDefense')}<Icon name="next" />
          </button>
        )}
        {!onMeta && versus.offense && (
          <button type="button" className="dash-link" onClick={() => onCoverage('offense')} aria-label={t('meta.vsOffenseSr', { name })}>
            {t(versus.defense ? 'meta.vsOffense' : 'meta.vsOffenseAlone')}<Icon name="next" />
          </button>
        )}
      </div>
    </section>
  );
}

/** Le sprite della giocata: un po' più piccole delle righe di prima, con l'esito sotto. */
const PLAY_SPRITE = 32;

/**
 * "Contro il tuo team" col Meta a sé: gli stessi conti della scheda Meta dell'Analisi e del voto. In testa il punteggio
 * della minaccia (0–100, colorato come le soglie del voto), sotto quanto ti costa e la giocata migliore: chi entra in
 * fila, con l'esito (cade, la chiude, la ferma, porta il campo). Il dettaglio (ruoli, vita) è nella scheda Meta, col link.
 */
function BreakVersus({ name, row, team, onMeta }: { name: string; row: BreakRow; team: TeamSet[]; onMeta?: () => void }) {
  const t = useT();
  const lang = useLang();
  const score = Math.round(row.score);
  const cost = threatCost(row, t, lang);
  // La sprite col set del team (strumento: le mega), cercando il membro per nome di battaglia o per specie
  const setOf = (species: string) => team.find(set => battleName(set) === species || set.species === species);
  return (
    <section className="meta-sub meta-vs" aria-label={`${t('meta.vs')}: ${t('meta.vsScore', { score })}, ${cost}`}>
      <div className="mvs-head">
        <h3>{t('meta.vs')}</h3>
        <span className={`mvs-score grade-${gradeFor(score).grade}`} aria-hidden="true">{score}<span className="mvs-of">/100</span></span>
      </div>
      <p className="mvs-cost">{cost}</p>
      {row.steps.length ? (
        <ol className="mvs-play" aria-label={t('meta.play')}>
          {row.steps.map((step, i) => {
            const set = setOf(step.species);
            const result = t(`meta.result.${step.result}`);
            return (
              <li key={i} className={`mvs-step r-${step.result}`} {...hint(`${step.species}: ${result}`)}>
                <Sprite species={set?.species ?? step.species} item={set?.item} size={PLAY_SPRITE} />
                <span className="visually-hidden">{step.species}: </span>
                <span className={`mvs-res r-${step.result}`}>{result}</span>
              </li>
            );
          })}
        </ol>
      ) : <p className="mvs-none">{t('meta.playNone')}</p>}
      {onMeta && (
        <div className="mvs-links">
          <button type="button" className="dash-link" onClick={onMeta} aria-label={t('meta.vsMetaSr', { name })}>
            {t('meta.vsMeta')}<Icon name="next" />
          </button>
        </div>
      )}
    </section>
  );
}
