import { useEffect, useId, useRef } from 'react';
import { Avatar } from '../account/AccountButton';
import { shownName } from '../account/api';
import { useAccount } from '../account/store';
import { openTrainer } from '../trainer/route';
import { LANGS, type Lang } from '../i18n';
import { useT } from '../i18n/react';
import { Icon } from './icons';
import { PALETTES, type PaletteSetting } from './theme';
import { ModalShell } from './ModalShell';
import { useEscape } from './useEscape';

const CHOICES: PaletteSetting[] = ['auto', ...PALETTES];

/**
 * Impostazioni: una riga per l'account (dentro apre la propria scheda Trainer, dove stanno immagine, descrizione e le righe
 * dell'account; fuori apre Accedi), la lingua e la palette (segue il gioco o fissa).
 */
export function SettingsDialog({ palette, onPaletteChange, lang, onLangChange, onSignIn, onCredits, onFeedback, onClose }: {
  palette: PaletteSetting;
  onPaletteChange: (palette: PaletteSetting) => void;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  /** Apre Accedi | Registrati. */
  onSignIn: () => void;
  /** Crediti e note legali (sul telefono la barra in fondo non c'è). */
  onCredits?: () => void;
  /** Segnala o suggerisci (sul telefono la barra in fondo non c'è). */
  onFeedback?: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const { phase, user, save } = useAccount();
  const titleId = useId();
  const body = useRef<HTMLDivElement>(null);
  // Il fuoco sul primo comando della finestra (l'account)
  useEffect(() => { body.current?.querySelector<HTMLElement>('.tr-acc-row, input')?.focus(); }, []);
  useEscape(onClose);
  const label = (choice: PaletteSetting) => (choice === 'auto' ? t('settings.paletteAuto') : t(`settings.palette.${choice}`));
  return (
    <ModalShell className="settings-dialog" titleId={titleId} title={t('settings.title')} closeLabel={t('settings.close')} onClose={onClose}>
        <div className="settings-body" ref={body}>
          <fieldset className="acc-sec">
            <legend>{t('account.title')}</legend>
            {phase === 'in' && user ? (
              <button type="button" className="tr-acc-row" onClick={() => { onClose(); openTrainer(shownName(user)); }}>
                <Avatar name={shownName(user)} save={save} />
                <span><b>{shownName(user)}</b><small>{t('trainer.siteRowIn')}</small></span>
                <Icon name="next" />
              </button>
            ) : (
              <button type="button" className="tr-acc-row" onClick={onSignIn}>
                <span className="acc-avatar out" aria-hidden="true"><Icon name="user" /></span>
                <span><b>{t('account.outButton')}</b><small>{t('trainer.siteRowOut')}</small></span>
                <Icon name="next" />
              </button>
            )}
          </fieldset>
          <fieldset className="acc-sec">
            <legend>{t('settings.language')}</legend>
            <div className="segmented lang-row">
              {LANGS.map(code => (
                <button key={code} type="button" lang={code} aria-pressed={lang === code} onClick={() => onLangChange(code)}>{t(`lang.long.${code}`)}</button>
              ))}
            </div>
          </fieldset>
          <fieldset className="settings-palette">
            <legend>{t('settings.palette')}</legend>
            {CHOICES.map(choice => (
              <label key={choice} className={`palette-choice palette-${choice}`}>
                <input type="radio" name="palette" value={choice}
                  checked={palette === choice} onChange={() => onPaletteChange(choice)} />
                <span className="swatches" aria-hidden="true"><i /><i /></span>
                <span>{label(choice)}</span>
              </label>
            ))}
          </fieldset>
          <p className="note">{t('settings.local')}</p>
          {onFeedback && <button type="button" className="settings-credits" onClick={onFeedback}>{t('feedback.open')}<Icon name="next" /></button>}
          {onCredits && <button type="button" className="settings-credits" onClick={onCredits}>{t('credits.openLong')}<Icon name="next" /></button>}
        </div>
    </ModalShell>
  );
}
