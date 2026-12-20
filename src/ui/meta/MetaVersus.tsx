import type { BreakRow } from '../../engine/breakthrough';
import { battleName } from '../../engine/dex';
import { gradeFor } from '../../engine/rating';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { Icon } from '../icons';
import { hint } from '../MoveTip';
import { Sprite } from '../Sprite';
import { threatCost } from './roleText';

/** Le sprite della giocata: con l'esito sotto. */
const PLAY_SPRITE = 32;

/**
 * "Contro il tuo team", in fondo alla scheda Meta: gli stessi conti della scheda Meta dell'Analisi e del voto. In testa il punteggio
 * della minaccia (0–100, colorato come le soglie del voto), sotto quanto ti costa e la giocata migliore: chi entra in
 * fila, con l'esito (cade, la chiude, la ferma, porta il campo). Il dettaglio (ruoli, vita) è nella scheda Meta, col link.
 */
export function MetaVersus({ name, row, team = [], onMeta }: { name: string; row: BreakRow; /** Per la sprite dei membri col loro strumento (le mega). */ team?: TeamSet[]; onMeta?: () => void }) {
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
