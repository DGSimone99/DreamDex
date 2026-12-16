import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useT } from '../i18n/react';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';
import { api, AuthFailure, shownName, validUsername, type AccountInfo, type AuthError } from './api';
import type { AccountEdit } from './AccountSection';
import { socialOf } from './AccountSection';
import { Banner, errorKey, Field } from './fields';
import { accountDeleted, renamed, useAccount } from './store';
import { renameOpenTrainer } from '../trainer/route';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROVIDER = { google: 'Google', discord: 'Discord' } as const;

/** La cornice delle finestre piccole: titolo, campi, Annulla e il pulsante dell'azione (rosso per eliminare). */
function EditShell({ title, ok, danger, busy, done, error, onSubmit, onClose, children }: {
  title: string;
  ok: string;
  danger?: boolean;
  busy: boolean;
  /** Fatto: al posto dei campi una riga verde e solo Ok. */
  done?: string | null;
  error: AuthError | null;
  onSubmit: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const titleId = useId();
  useEscape(onClose);
  const banner = error === 'limit' || error === 'down' ? error : null;
  const submit = (e: FormEvent) => { e.preventDefault(); if (!busy) onSubmit(); };
  return (
    <ModalShell className="del-dialog edit-dialog" role={danger ? 'alertdialog' : 'dialog'} titleId={titleId} title={title} closeLabel={t('account.close')} onClose={onClose}>
      {done ? (
        <div>
          <div className="del-body"><p className="keep" role="status">{done}</p></div>
          <div className="confirm-actions"><button type="button" className="apply" onClick={onClose} autoFocus>{t('account.ok')}</button></div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="del-body">
            {banner && <Banner reason={banner} />}
            {children}
          </div>
          <div className="confirm-actions">
            <button type="button" onClick={onClose}>{t('account.cancel')}</button>
            <button type="submit" className={danger ? 'kill' : 'apply'} disabled={busy} aria-busy={busy || undefined}>{ok}</button>
          </div>
        </form>
      )}
    </ModalShell>
  );
}

/** Una richiesta delle finestre piccole: busy, errore, fatto. */
function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AuthError | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof AuthFailure ? e.reason : 'other'); } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

/** Cambia nome utente, email, password (o la imposta, per chi è entrato con Google o Discord), elimina l'account. */
export function EditDialog({ edit, info, onInfo, onClose }: {
  edit: AccountEdit;
  info: AccountInfo | null;
  onInfo: (info: AccountInfo | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { user } = useAccount();
  const { busy, error, setError, run } = useAttempt();
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [others, setOthers] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const name = user ? shownName(user) : '';
  const social = socialOf(info);
  // Un errore che non riguarda i campi (limite, server) va nel riquadro; gli altri sotto il campo
  const shown = (when: (reason: AuthError) => boolean) => (error && error !== 'limit' && error !== 'down' && when(error) ? t(errorKey(error)) : null);

  if (edit === 'username') {
    return (
      <EditShell title={t('account.editName.title')} ok={t('account.save')} busy={busy} error={error} onClose={onClose}
        onSubmit={() => {
          if (!validUsername(a)) { setError('badName'); return; }
          void run(async () => { await api.changeUsername(a); renamed(a.trim()); if (user?.username) renameOpenTrainer(user.username, a.trim()); onInfo(null); onClose(); });
        }}>
        <Field inputRef={first} label={t('account.editName.field')} value={a} onChange={setA} placeholder={name} autoComplete="username"
          error={shown(() => true)} hint={t('account.usernameHint')} />
      </EditShell>
    );
  }
  // Cambia email: con la password; chi non ne ha (Google, Discord) deve essere entrato da poco
  if (edit === 'email') {
    const withPassword = info ? info.hasPassword : true;
    return (
      <EditShell title={t('account.editEmail.title')} ok={t('account.editEmail.send')} busy={busy} error={error} onClose={onClose}
        done={done}
        onSubmit={() => {
          if (!EMAIL.test(a.trim())) { setError('other'); return; }
          void run(async () => { await api.changeEmail(a, withPassword ? b : undefined); setDone(t('account.editEmail.sent', { email: a.trim() })); });
        }}>
        <Field inputRef={first} label={t('account.editEmail.field')} type="email" value={a} onChange={setA} autoComplete="email"
          placeholder={info?.email ?? user?.email}
          error={error === 'other' && !EMAIL.test(a.trim()) ? t('account.err.badEmail') : shown(r => r !== 'wrongPassword' && r !== 'fresh')} />
        {withPassword
          ? <Field label={t('account.del.password')} type="password" value={b} onChange={setB} autoComplete="current-password"
              error={shown(r => r === 'wrongPassword')} />
          : <>
              <p className="edit-note">{t('account.del.social', { provider: social ? PROVIDER[social] : 'Google' })}</p>
              {shown(r => r === 'fresh') && <p className="auth-err" role="alert">{shown(r => r === 'fresh')}</p>}
            </>}
        <p className="edit-note">{t('account.editEmail.note')}</p>
      </EditShell>
    );
  }
  if (edit === 'password') {
    return (
      <EditShell title={t('account.editPass.title')} ok={t('account.save')} busy={busy} error={error} onClose={onClose} done={done}
        onSubmit={() => {
          if (b.length < 8) { setError('short'); return; }
          void run(async () => { await api.changePassword(a, b, others); setDone(t('account.editPass.done')); });
        }}>
        <Field inputRef={first} label={t('account.editPass.current')} type="password" value={a} onChange={setA} autoComplete="current-password"
          error={shown(r => r === 'wrongPassword' || r === 'wrong')} />
        <Field label={t('account.editPass.new')} type="password" value={b} onChange={setB} autoComplete="new-password"
          hint={t('account.passwordHint')} error={shown(r => r === 'short' || r === 'other')} />
        <label className="edit-check"><input type="checkbox" checked={others} onChange={e => setOthers(e.target.checked)} /> {t('account.editPass.others')}</label>
      </EditShell>
    );
  }
  if (edit === 'setPassword') {
    return (
      <EditShell title={t('account.setPass.title')} ok={t('account.save')} busy={busy} error={error} onClose={onClose} done={done}
        onSubmit={() => {
          if (a.length < 8) { setError('short'); return; }
          void run(async () => { await api.setPassword(a); onInfo(info ? { ...info, hasPassword: true } : null); setDone(t('account.editPass.done')); });
        }}>
        <p>{t('account.setPass.text', { provider: social ? PROVIDER[social] : 'Google' })}</p>
        <Field inputRef={first} label={t('account.password')} type="password" value={a} onChange={setA} autoComplete="new-password"
          hint={t('account.passwordHint')} error={shown(() => true)} />
      </EditShell>
    );
  }
  // Elimina: con la password; chi non ne ha (Google, Discord) conferma e basta, se è entrato da poco
  const hasPassword = info ? info.hasPassword : true;
  const [before, after] = t('account.del.text', { name: '\u0000' }).split('\u0000');
  return (
    <EditShell title={t('account.del.title')} ok={t('account.del.confirm')} danger busy={busy} error={error} onClose={onClose}
      onSubmit={() => void run(async () => { await api.deleteUser(hasPassword ? a : undefined); accountDeleted(); onClose(); })}>
      <p>{before}<b>{name}</b>{after}</p>
      <p className="keep">{t('account.del.keep')}</p>
      {hasPassword
        ? <Field inputRef={first} label={t('account.del.password')} type="password" value={a} onChange={setA} autoComplete="current-password"
            error={shown(() => true)} />
        : <>
            <p className="edit-note">{t('account.del.social', { provider: social ? PROVIDER[social] : 'Google' })}</p>
            {shown(() => true) && <p className="auth-err" role="alert">{shown(() => true)}</p>}
          </>}
    </EditShell>
  );
}
