import { useT } from '../../i18n/react';

/** La guida dei Consigli (il "?" della loro sottoscheda): cosa vogliono dire i numeri e le parole delle righe. */
export function TipsGuide() {
  const t = useT();
  return <ul className="guide-lines">{(['gain', 'same', 'also', 'out', 'go'] as const).map(key => <li key={key}>{t(`guide.tips.${key}`)}</li>)}</ul>;
}
