import { useT } from '../i18n/react';

/** I PS che restano al bersaglio dopo il colpo, coi colori del gioco: verde oltre metà, giallo fino a 1/5, rosso sotto. */
export function HpLeft({ pct }: { pct: number }) {
  const t = useT();
  const left = Math.max(0, 100 - pct);
  const tone = left > 50 ? 'good' : left > 20 ? 'warn' : 'bad';
  return (
    <span className="cm-hp" aria-hidden="true" data-hp={t('common.hpBar')}>
      <span className="cm-hp-bar"><i className={tone} style={{ width: `${left}%` }} /></span>
    </span>
  );
}

/**
 * La voce della legenda dei fogli: la barra "PS" piccola e cosa dice, i PS che restano dopo il colpo, come nel gioco;
 * il % accanto è il danno.
 */
export function HpLegend() {
  const t = useT();
  return (
    <span className="hp-legend">
      <span className="cm-hp" data-hp={t('common.hpBar')}><span className="cm-hp-bar legend"><i className="quiet" style={{ width: '60%' }} /></span></span>
      {t('common.hpLegend')}
    </span>
  );
}
