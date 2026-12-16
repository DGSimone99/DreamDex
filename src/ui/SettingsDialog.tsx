import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AccountSection, type AccountEdit } from '../account/AccountSection';
import type { AccountInfo } from '../account/api';
import { EditDialog } from '../account/EditDialogs';
import { LANGS, type Lang } from '../i18n';
import { useT } from '../i18n/react';
import { Icon } from './icons';
import { PALETTES, type PaletteSetting } from './theme';
import { ModalShell } from './ModalShell';
import { useEscape } from './useEscape';

const CHOICES: PaletteSetting[] = ['auto', ...PALETTES];

/**
 * Impostazioni: l'account (accedi, o nome, salvataggio e modifiche), la lingua e la palette (segue il gioco o fissa).
 * Le modifiche all'account si aprono al posto di questa finestra e, chiuse, si torna qui.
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
  const [edit, setEdit] = useState<AccountEdit | null>(null);
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const closeEdit = useCallback(() => setEdit(null), []);
  if (edit) return <EditDialog edit={edit} info={info} onInfo={setInfo} onClose={closeEdit} />;
  return <SettingsMain palette={palette} onPaletteChange={onPaletteChange} lang={lang} onLangChange={onLangChange} onSignIn={onSignIn}
    onCredits={onCredits} onFeedback={onFeedback} onClose={onClose} onEdit={setEdit} info={info} onInfo={setInfo} />;
}

function SettingsMain({ palette, onPaletteChange, lang, onLangChange, onSignIn, onCredits, onFeedback, onClose, onEdit, info, onInfo }: {
  palette: PaletteSetting;
  onPaletteChange: (palette: PaletteSetting) => void;
  lang: Lang;
  onLangChange: (lang: Lang) => void;
  onSignIn: () => void;
  onCredits?: () => void;
  onFeedback?: () => void;
  onClose: () => void;
  onEdit: (edit: AccountEdit) => void;
  info: AccountInfo | null;
  onInfo: (info: AccountInfo) => void;
}) {
  const t = useT();
  const titleId = useId();
  const body = useRef<HTMLDivElement>(null);
  // Il fuoco sul primo comando della finestra (l'account)
  useEffect(() => { body.current?.querySelector<HTMLElement>('.acc-out button, .acc-links button, input')?.focus(); }, []);
  useEscape(onClose);
  const label = (choice: PaletteSetting) => (choice === 'auto' ? t('settings.paletteAuto') : t(`settings.palette.${choice}`));
  return (
    <ModalShell className="settings-dialog" titleId={titleId} title={t('settings.title')} closeLabel={t('settings.close')} onClose={onClose}>
        <div className="settings-body" ref={body}>
          <AccountSection onSignIn={onSignIn} onEdit={onEdit} info={info} onInfo={onInfo} />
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
