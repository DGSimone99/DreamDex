import { useEffect, useState } from 'react';
import google from '../assets/social/google.svg?raw';
import discord from '../assets/social/discord.svg?raw';
import { SYNC_LIMITS } from '../../shared/sync';
import { useLang, useT } from '../i18n/react';
import { loadSavedTeams } from '../storage';
import { Icon } from '../ui/icons';
import { api, AuthFailure, shownName, type AccountInfo } from './api';
import { Avatar, SAVE_CLASS } from './AccountButton';
import { saveNow, signOut, useAccount } from './store';

/** Le finestre piccole che si aprono dalle righe dell'account. */
export type AccountEdit = 'username' | 'email' | 'password' | 'setPassword' | 'delete';

/** "2 minuti fa", "adesso". */
function ago(lang: string, at: number, now = Date.now()): string {
  const seconds = Math.round((at - now) / 1000);
  const format = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  if (Math.abs(seconds) < 60) return format.format(0, 'second');
  const minutes = Math.round(seconds / 60);
  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return format.format(hours, 'hour');
  return format.format(Math.round(hours / 24), 'day');
}

/** Con cosa si è entrati (per la riga sotto il nome): prima Google o Discord, se collegati. */
export const socialOf = (info: AccountInfo | null) => info?.providers.find(p => p === 'google' || p === 'discord') as 'google' | 'discord' | undefined;

/**
 * Impostazioni › Account. Fuori: una riga e "Accedi o registrati". Dentro: nome e come si è entrati, Esci; lo stato
 * del salvataggio con Salva ora; l'avviso se dei team sono oltre il massimo; le righe per cambiare nome, email,
 * password, scaricare i dati, eliminare l'account.
 */
export function AccountSection({ onSignIn, onEdit, info, onInfo }: {
  onSignIn: () => void;
  onEdit: (edit: AccountEdit) => void;
  /** Le informazioni dell'account (lette una volta all'apertura, tenute da chi apre le finestre). */
  info: AccountInfo | null;
  onInfo: (info: AccountInfo) => void;
}) {
  const t = useT();
  const lang = useLang();
  const { phase, user, save, overLimit, syncedAt } = useAccount();
  const [exporting, setExporting] = useState(false);
  // Il server non risponde: le righe che gli chiedono qualcosa si spengono e lo dicono
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (phase === 'in' && !info) {
      api.info().then(onInfo, (error: unknown) => {
        // senza: le righe mostrano quello della sessione
        if (error instanceof AuthFailure && error.reason === 'down') setDown(true);
      });
    }
  }, [phase, info, onInfo]);
  if (phase !== 'in' || !user) {
    return (
      <fieldset className="acc-sec">
        <legend>{t('account.title')}</legend>
        <div className="acc-out">
          <p>{t('account.lead')}</p>
          <button type="button" onClick={onSignIn}>{t('account.outButton')}</button>
        </div>
      </fieldset>
    );
  }
  const name = shownName(user);
  const social = socialOf(info);
  const teams = loadSavedTeams().length;
  const download = async () => {
    setExporting(true);
    try {
      const blob = await api.exportData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'dreamdex-data.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { /* il server non risponde: si riprova col clic */ } finally {
      setExporting(false);
    }
  };
  const hasPassword = info ? info.hasPassword : true;
  const off = down ? 'dim' : undefined;
  const err = <span className="err"><Icon name="cloudOff" />{t('account.serverDown')}</span>;
  return (
    <fieldset className="acc-sec">
      <legend>{t('account.title')}</legend>
      <div className="acc-card">
        <div className="acc-who">
          <Avatar name={name} save={save} />
          <span className="who">
            <b>{name}</b>
            <span>
              {social && <span className="via-logo" aria-hidden="true" dangerouslySetInnerHTML={{ __html: social === 'google' ? google : discord }} />}
              {t(`account.via.${social ?? 'email'}`)}
            </span>
          </span>
          <button type="button" onClick={() => void signOut()}>{t('account.signOut')}</button>
        </div>
        <div className={`acc-sync ${SAVE_CLASS[save]}`}>
          <span className="what" role="status">
            <b><i className="sync-dot" />{t(`account.save.${save}`)}</b>
            <small>{t('account.teams', { n: Math.min(teams, SYNC_LIMITS.teams) })}{syncedAt ? ` · ${ago(lang, syncedAt)}` : ''}</small>
          </span>
          {save !== 'ok' && save !== 'off' && <button type="button" onClick={() => void saveNow()}>{t('account.saveNow')}</button>}
        </div>
        {overLimit > 0 && (
          <div className="acc-warn" role="alert">
            <Icon name="warning" />
            <span><b>{t('account.overLimitTitle', { n: overLimit })}</b> {t('account.overLimitText', { n: overLimit, max: SYNC_LIMITS.teams })}</span>
          </div>
        )}
        <div className="acc-links">
          <button type="button" className={off} disabled={down} onClick={() => onEdit('username')}>{t('account.row.username')}{down ? err : <small>{name}</small>}<Icon name="next" /></button>
          <button type="button" className={off} disabled={down} onClick={() => onEdit('email')}>{t('account.row.email')}{down ? err : <small>{info?.email ?? user.email}</small>}<Icon name="next" /></button>
          <button type="button" className={off} disabled={down} onClick={() => onEdit(hasPassword ? 'password' : 'setPassword')}>{t('account.row.password')}
            {down ? err : <small>{t(hasPassword ? 'account.row.passwordChange' : 'account.row.passwordNone')}</small>}<Icon name="next" /></button>
          <button type="button" className={off} disabled={exporting || down} aria-busy={exporting || undefined} onClick={() => void download()}>{t('account.row.export')}{down ? err : <small>{t('account.row.exportHint')}</small>}<Icon name="next" /></button>
          <button type="button" className={`danger${down ? ' dim' : ''}`} disabled={down} onClick={() => onEdit('delete')}>{t('account.row.delete')}<Icon name="next" /></button>
        </div>
      </div>
    </fieldset>
  );
}
