import { useEffect, useId, useRef } from 'react';
import { useT } from '../i18n/react';
import { loadSavedTeams } from '../storage';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { answerOther } from './store';

/**
 * Entra un account diverso da quello a cui sono legati i dati del browser: aggiungerli a questo account, o metterli da
 * parte (restano nel browser, tornano se rientra l'altro account). Non si chiude senza scegliere.
 */
export function OtherAccountDialog() {
  const t = useT();
  const titleId = useId();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const teams = loadSavedTeams().length;
  const [before, after] = t('account.other.text', { teams: '\u0000' }).split('\u0000');
  return (
    <ModalShell className="other-dialog" role="alertdialog" titleId={titleId} title={t('account.other.title')} closeLabel={t('account.close')} closable={false}
      onClose={() => { /* serve una scelta */ }}>
      <div className="other-body">
        <p>{teams ? <>{before}<b>{t('account.teams', { n: teams })}</b>{after}</> : t('account.other.textNone')}</p>
        <div className="other-choice">
          <button ref={first} type="button" onClick={() => answerOther(true)}>
            <span className="ic"><Icon name="plus" /></span><b>{t('account.other.merge')}</b><span>{t('account.other.mergeSub')}</span>
          </button>
          <button type="button" onClick={() => answerOther(false)}>
            <span className="ic"><Icon name="box" /></span><b>{t('account.other.aside')}</b><span>{t('account.other.asideSub')}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
