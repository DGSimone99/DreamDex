import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import google from '../assets/social/google.svg?raw';
import discord from '../assets/social/discord.svg?raw';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';
import { api, AuthFailure, validUsername, type AuthError } from './api';
import type { Wanted } from './back';
import { Banner, errorKey, Field } from './fields';
import { leavingForProvider, signedIn } from './store';

/** Cosa mostra la finestra. */
export type AuthView =
  | { kind: 'signIn'; notice?: 'verified' | 'resetDone' | 'socialError' | 'emailChanged'; why?: Wanted['kind'] }
  | { kind: 'signUp'; why?: Wanted['kind'] }
  | { kind: 'forgot' }
  | { kind: 'sent'; why: 'verify' | 'reset'; email: string; back?: boolean }
  | { kind: 'reset'; token: string };

/** Chiede l'accesso: `wanted` = a cosa serve (si dice in cima alla finestra e, una volta entrati, si riprende da lì). */
export type SignIn = (wanted?: Wanted) => void;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Accedi | Registrati: Google e Discord, poi nome utente (o email) e password. Dentro la stessa finestra anche
 * "Password dimenticata", "Controlla la posta" e la nuova password (dal link dell'email). Eevee sbircia come nelle guide.
 */
export function AuthDialog({ initial = { kind: 'signIn' }, onClose, onSignedIn, onLeave, onPrivacy }: {
  initial?: AuthView;
  onClose: () => void;
  /** Entrato con nome e password (non dopo la registrazione: prima si conferma l'email). */
  onSignedIn?: () => void;
  /** Si sta per lasciare il sito (Google, Discord, link nell'email): dove tornare. */
  onLeave?: () => void;
  /** Apre la pagina della privacy. */
  onPrivacy: () => void;
}) {
  const t = useT();
  const titleId = useId();
  useEscape(onClose);
  const [view, setView] = useState<AuthView>(initial);
  const [login, setLogin] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<{ reason: AuthError; field?: 'login' | 'username' | 'email' | 'password' } | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => { first.current?.focus({ preventScroll: true }); }, [view.kind]);

  const go = (next: AuthView) => { setError(null); setPassword(''); setResent(false); setView(next); };

  /** Una richiesta: busy mentre va, l'errore sul campo giusto se non va. */
  async function attempt(run: () => Promise<void>, field?: (reason: AuthError) => 'login' | 'username' | 'email' | 'password' | undefined) {
    setBusy(true);
    setError(null);
    try {
      await run();
    } catch (e) {
      const reason = e instanceof AuthFailure ? e.reason : 'other';
      setError({ reason, field: field?.(reason) });
    } finally {
      setBusy(false);
    }
  }

  const social = (provider: 'google' | 'discord') => attempt(async () => {
    const { url } = await api.social(provider);
    if (!url) throw new AuthFailure('other');
    leavingForProvider();
    onLeave?.();
    location.assign(url);
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (view.kind === 'signIn') {
      if (!login.trim() || !password) { setError({ reason: 'other', field: 'login' }); return; }
      void attempt(async () => {
        const { user } = await api.signIn(login, password);
        signedIn(user);
        onClose();
        onSignedIn?.();
      }, reason => (reason === 'wrong' ? 'password' : undefined));
    } else if (view.kind === 'signUp') {
      if (!validUsername(username)) { setError({ reason: 'badName', field: 'username' }); return; }
      if (!EMAIL.test(email.trim())) { setError({ reason: 'other', field: 'email' }); return; }
      if (password.length < 8) { setError({ reason: 'short', field: 'password' }); return; }
      void attempt(async () => {
        const { user } = await api.signUp(username, email, password);
        signedIn(user);
        onLeave?.();
        go({ kind: 'sent', why: 'verify', email: email.trim(), back: !!view.why });
      }, reason => (reason === 'nameTaken' || reason === 'badName' ? 'username' : reason === 'emailTaken' ? 'email' : reason === 'short' ? 'password' : undefined));
    } else if (view.kind === 'forgot') {
      if (!EMAIL.test(email.trim())) { setError({ reason: 'other', field: 'email' }); return; }
      void attempt(async () => {
        await api.forgot(email);
        go({ kind: 'sent', why: 'reset', email: email.trim() });
      });
    } else if (view.kind === 'reset') {
      if (password.length < 8) { setError({ reason: 'short', field: 'password' }); return; }
      void attempt(async () => {
        await api.reset(view.token, password);
        go({ kind: 'signIn', notice: 'resetDone' });
      }, reason => (reason === 'short' ? 'password' : undefined));
    }
  }

  // Il testo dell'errore sotto un campo; troppi tentativi e server spento vanno nel riquadro in cima
  const banner = error && (error.reason === 'limit' || error.reason === 'down') ? error.reason : null;
  const fieldError = (field: 'login' | 'username' | 'email' | 'password') => {
    if (!error || banner || error.field !== field) return null;
    if (field === 'login' && view.kind === 'signIn' && error.reason === 'other') return t('account.err.empty');
    if (field === 'email' && error.reason === 'other') return t('account.err.badEmail');
    return t(errorKey(error.reason));
  };
  // Errori senza campo (link scaduto, altro)
  const loose = error && !banner && !error.field ? t(errorKey(error.reason)) : null;

  const primary = (label: string) => (
    <button type="submit" className="auth-primary" aria-busy={busy || undefined}>{label}</button>
  );

  let body;
  if (view.kind === 'sent') {
    body = (
      <div className="auth-body">
        <div className="auth-sent" role="status">
          <span className="mail"><Icon name="mail" /></span>
          <h4>{t('account.sentTitle')}</h4>
          <p>{t(view.why === 'verify' ? 'account.sentVerify' : 'account.sentReset', { email: '\u0000' }).split('\u0000').flatMap((part, i) => (i ? [<b key={i}>{view.email}</b>, part] : [part]))}</p>
          {view.back && <p>{t('account.sentBack')}</p>}
          <div className="auth-row">
            <button type="button" disabled={resent} aria-busy={busy || undefined} onClick={() => !busy && void attempt(async () => {
              await (view.why === 'verify' ? api.sendVerification(view.email) : api.forgot(view.email));
              setResent(true);
            })}>{t(resent ? 'account.resent' : 'account.resend')}</button>
            <button type="button" className="apply-like" onClick={onClose}>{t('account.ok')}</button>
          </div>
          {loose && <p className="auth-err" role="alert"><Icon name="alert" /><span>{loose}</span></p>}
          {banner && <Banner reason={banner} />}
          <p className="auth-foot">{t('account.spam')}</p>
        </div>
      </div>
    );
  } else if (view.kind === 'forgot' || view.kind === 'reset') {
    const forgot = view.kind === 'forgot';
    body = (
      <div className="auth-body">
        <button type="button" className="auth-back" onClick={() => go({ kind: 'signIn' })}><Icon name="prev" />{t('account.back')}</button>
        <h4 className="auth-sub">{t(forgot ? 'account.forgotTitle' : 'account.resetTitle')}</h4>
        {forgot && <p className="auth-lead">{t('account.forgotText')}</p>}
        {banner && <Banner reason={banner} />}
        <form className="auth-form" onSubmit={submit} noValidate>
          {forgot
            ? <Field inputRef={first} label={t('account.email')} type="email" value={email} onChange={setEmail} autoComplete="email" error={fieldError('email')} />
            : <Field inputRef={first} label={t('account.resetTitle')} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t('account.passwordHint')} error={fieldError('password')} />}
          {loose && <span className="auth-err" role="alert"><Icon name="alert" /><span>{loose}</span></span>}
          {primary(t(forgot ? 'account.sendLink' : 'account.resetSave'))}
        </form>
      </div>
    );
  } else {
    const signUp = view.kind === 'signUp';
    const notice = view.kind === 'signIn' ? view.notice : undefined;
    body = (
      <div className="auth-body">
        <div role="group" aria-label={t('account.tabs')} className="segmented auth-tabs">
          <button type="button" aria-pressed={!signUp} onClick={() => signUp && go({ kind: 'signIn', why: view.why })}>{t('account.tabSignIn')}</button>
          <button type="button" aria-pressed={signUp} onClick={() => !signUp && go({ kind: 'signUp', why: view.why })}>{t('account.tabSignUp')}</button>
        </div>
        {view.why && <p className="auth-lead"><b>{t(`community.${view.kind}.${view.why}`)}</b></p>}
        {signUp && <p className="auth-lead">{t('account.lead')}</p>}
        {notice && (
          <p className={`auth-notice${notice === 'socialError' ? ' bad' : ''}`} role="status">
            <Icon name={notice === 'socialError' ? 'alert' : 'check'} />
            {t(notice === 'verified' ? 'account.verified' : notice === 'resetDone' ? 'account.resetDone' : notice === 'emailChanged' ? 'account.emailChanged' : 'account.socialError')}
          </p>
        )}
        {banner && <Banner reason={banner} />}
        <div className="auth-social">
          <button type="button" className="g" disabled={busy} onClick={() => void social('google')}>
            <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: google }} />{t('account.google')}
          </button>
          <button type="button" className="d" disabled={busy} onClick={() => void social('discord')}>
            <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: discord }} />{t('account.discord')}
          </button>
        </div>
        <div className="auth-or">{t('account.or')}</div>
        <form className="auth-form" onSubmit={submit} noValidate>
          {signUp ? (
            <>
              <Field inputRef={first} name="username" label={t('account.username')} value={username} onChange={setUsername} autoComplete="username"
                placeholder={t('account.usernamePlaceholder')} hint={t('account.usernameHint')} error={fieldError('username')} />
              <Field name="email" label={t('account.email')} type="email" value={email} onChange={setEmail} autoComplete="email"
                placeholder={t('account.emailPlaceholder')} error={fieldError('email')} />
            </>
          ) : (
            <Field inputRef={first} name="login" label={t('account.login')} value={login} onChange={setLogin} autoComplete="username" error={fieldError('login')} />
          )}
          <Field name="password" label={t('account.password')} type="password" value={password} onChange={setPassword}
            autoComplete={signUp ? 'new-password' : 'current-password'} hint={signUp ? t('account.passwordHint') : undefined} error={fieldError('password')}
            aside={signUp ? undefined : <button type="button" className="auth-link" onClick={() => { setEmail(login.includes('@') ? login.trim() : ''); go({ kind: 'forgot' }); }}>{t('account.forgot')}</button>} />
          {loose && <span className="auth-err" role="alert"><Icon name="alert" /><span>{loose}</span></span>}
          {primary(t(signUp ? 'account.create' : 'account.submit'))}
        </form>
        <p className="auth-foot">{t('account.privacyFoot')} <button type="button" className="auth-link" onClick={onPrivacy}>{t('account.privacy')}</button></p>
      </div>
    );
  }

  return (
    <ModalShell className={`auth-dialog${view.kind === 'signUp' ? ' sign-up' : ''}`} titleId={titleId} title={t('account.title')} closeLabel={t('account.close')} onClose={onClose} peek>
      {body}
    </ModalShell>
  );
}
