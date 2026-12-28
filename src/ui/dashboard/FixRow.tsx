import { PROBLEMS_FROM, type TeamProblem } from '../../engine/problems';
import { useT } from '../../i18n/react';
import { Icon } from '../icons';

/**
 * In fondo alla Panoramica, una riga sola coi problemi: "7 problemi · il più serio: Ghiaccio in difesa · Trova chi lo
 * risolve ›", che apre la lista dei Pokémon con quel problema scelto. Rossa con almeno un problema grave, gialla coi soli
 * minori; senza problemi "Nessun problema da sistemare", verde e ferma. Il numero è lo stesso della barra laterale e della
 * barra Problemi. Team incompleto (meno di 6): la striscia è neutra, "4 di 6 nel team" e i problemi contati nel testo
 * (mancano per forza membri, non è un allarme).
 */
export function FixRow({ problems, first, members = 6, weak = [], lightType, onList }: { problems: TeamProblem[];
  /** Il nome del primo problema (il più serio). */
  first: string;
  /** Quanti Pokémon ha il team: sotto 6 la striscia è neutra. */
  members?: number;
  /** I nomi delle aree deboli (C, D) a team completo: senza problemi la striscia non dice "nessun problema" accanto a un
   * voto rosso, ma che non ci sono buchi grossi e quale area è bassa in media (gialla, ferma). */
  weak?: string[];
  /** Il nome del tipo del team quando tutte le aree deboli vi pesano poco (meno di un terzo del voto): la striscia dice
   * il perché ("ma in un Balance pesa poco") invece di "bassa in media". */
  lightType?: string;
  /** Apre la lista dei Pokémon che risolvono quel problema. */
  onList: (id: string) => void }) {
  const t = useT();
  if (!problems.length) {
    // Team incompleto: neutra anche senza problemi (il verde è per il team finito)
    if (members < 6) {
      return (
        <section className="fix-row building" aria-label={t('overview.fix.title')}>
          <span className="fix-label">{t('overview.fix.building', { n: members })}</span>
          <span className="fix-items">{t(members < PROBLEMS_FROM ? 'prob.few' : 'overview.fix.noneYet')}</span>
        </section>
      );
    }
    // Tutte le aree basse pesano poco nel tipo del team: è una rassicurazione, non un avviso. Tono neutro (azzurro
    // tenue), frase normale, niente etichetta maiuscola; il giallo resta per "bassa in media", che chiede di alzarla
    if (weak.length && lightType) {
      return (
        <section className="fix-row calm" aria-label={t('overview.fix.title')}>
          <span className="fix-items">{t(weak.length === 1 ? 'overview.fix.lightOne' : 'overview.fix.lightMany', { list: weak.join(', '), type: lightType })}</span>
        </section>
      );
    }
    if (weak.length) {
      return (
        <section className="fix-row minor" aria-label={t('overview.fix.title')}>
          <span className="fix-label">{t(weak.length === 1 ? 'overview.fix.lowOne' : 'overview.fix.lowMany', { list: weak.join(', ') })}</span>
        </section>
      );
    }
    return (
      <section className="fix-row is-clear" aria-label={t('overview.fix.title')}>
        <span className="fix-label"><Icon name="check" />{t('overview.fix.none')}</span>
      </section>
    );
  }
  const n = problems.length;
  const status = t(n === 1 ? 'area.problems.one' : 'area.problems.many', { n });
  const building = members < 6;
  const tone = building ? ' building' : problems.some(p => p.serious) ? ' serious' : ' minor';
  const text = n === 1 ? first : t('overview.fix.first', { name: first });
  return (
    // Il clic sta sulla striscia; il pulsante vero è il link (tastiera e lettori: Invio e Spazio fanno un clic)
    <section className={`fix-row is-link${tone}`} aria-label={t('overview.fix.title')} onClick={() => onList(problems[0].id)}>
      <span className="fix-label" aria-hidden="true">{building ? t('overview.fix.building', { n: members }) : <><Icon name="warning" />{status}</>}</span>
      <span className="fix-items">{building && `${status} · `}{text}</span>
      <button type="button" className="fix-go dash-link" aria-label={`${status}, ${text}: ${t('tips.find')}`}>
        {t('tips.find')}<Icon name="next" />
      </button>
    </section>
  );
}
