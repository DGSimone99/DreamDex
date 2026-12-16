import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { rulesOf, type FormatChoice } from '../engine/formatChoice';
import type { TeamSet } from '../engine/sets';
import { useLang, useT } from '../i18n/react';
import { shareUrl } from '../share';
import { EeveeMoment } from './EeveeMoment';
import { ModalShell } from './ModalShell';
import { useEscape } from './useEscape';

/** Dove si aprono le segnalazioni pubbliche (il repo diventa pubblico col lancio). */
export const ISSUES_URL = 'https://github.com/DGSimone99/DreamDex/issues/new';
/** Le segnalazioni passano dal nostro server, che le manda per email (Resend) a questo indirizzo. */
const ENDPOINT = '/api/feedback';
export const FEEDBACK_MAIL = 'feedback@dreamdex.dev';
const KINDS = ['bug', 'grade', 'idea', 'other'] as const;
type Kind = (typeof KINDS)[number];
type Status = 'idle' | 'sending' | 'sent' | 'error' | 'tooMany' | 'invalid';
/** Come sul server: al massimo 5000 caratteri; il conto si vede da 4500. */
const MAX = 5000;
const COUNT_FROM = 4500;
/** Email con il punto dopo la @ (il server rifiuta per esempio a@localhost, che il browser accetta). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Segnala o suggerisci: tipo, messaggio, email facoltativa per la risposta e, se vuoi, il team (link condiviso, formato
 * e versione). Parte dal nostro server, che la manda per email; se il server non risponde restano GitHub e l'email.
 */
export function FeedbackDialog({ team, choice, onClose, send = fetch }: {
  team: TeamSet[];
  choice: FormatChoice;
  onClose: () => void;
  /** Per i test. */
  send?: typeof fetch;
}) {
  const t = useT();
  const lang = useLang();
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<Kind>('bug');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [attach, setAttach] = useState(team.length > 0);
  const [status, setStatus] = useState<Status>('idle');
  // Campo nascosto: lo riempiono solo i programmi che mandano spam (il server allora rifiuta)
  const [website, setWebsite] = useState('');
  useEffect(() => { first.current?.focus(); }, [onClose]);
  useEscape(onClose);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim() || status === 'sending') return;
    if (email.trim() && !EMAIL.test(email.trim())) { setStatus('invalid'); return; }
    setStatus('sending');
    const link = attach && team.length ? shareUrl(team, choice) : '';
    try {
      const response = await send(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          kind,
          message: message.trim(),
          ...(email.trim() && { email: email.trim() }),
          ...(link && { team: link, format: rulesOf(choice).formatId }),
          version: __APP_VERSION__,
          lang,
          ...(website && { website }),
        }),
      });
      setStatus(response.ok ? 'sent' : response.status === 429 ? 'tooMany' : response.status === 400 ? 'invalid' : 'error');
    } catch {
      setStatus('error');
    }
  };

  const github = <a href={ISSUES_URL} target="_blank" rel="noreferrer">{t('feedback.github')}</a>;
  const mail = <a href={`mailto:${FEEDBACK_MAIL}`}>{FEEDBACK_MAIL}</a>;
  return (
    <ModalShell className="feedback-dialog" titleId={titleId} title={t('feedback.title')} closeLabel={t('settings.close')} onClose={onClose}>
        {status === 'sent' ? (
          <div className="feedback-body feedback-done" role="status">
            <EeveeMoment pose="happy" />
            <p><strong>{t('feedback.sent')}</strong></p>
            <p className="note">{t(email.trim() ? 'feedback.sentReply' : 'feedback.sentNoReply')}</p>
            <button type="button" onClick={onClose}>{t('help.close')}</button>
          </div>
        ) : (
          <form className="feedback-body" onSubmit={submit}>
            <p>{t('feedback.intro')}</p>
            <fieldset className="feedback-kinds">
              <legend>{t('feedback.kind')}</legend>
              {KINDS.map((k, i) => (
                <label key={k}>
                  <input ref={i === 0 ? first : undefined} type="radio" name="feedback-kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                  <span>{t(`feedback.kind.${k}`)}</span>
                </label>
              ))}
            </fieldset>
            <label className="feedback-field">
              <span>{t('feedback.message')}</span>
              <textarea required rows={5} maxLength={MAX} value={message} onChange={e => setMessage(e.target.value)} placeholder={t(`feedback.placeholder.${kind}`)} />
            </label>
            {message.length >= COUNT_FROM && <span className="feedback-count">{message.length}/{MAX}</span>}
            <label className="feedback-field">
              <span>{t('feedback.email')}</span>
              <input type="email" value={email} onChange={e => { setEmail(e.target.value); if (status === 'invalid') setStatus('idle'); }} placeholder={t('feedback.emailHint')} autoComplete="email" />
            </label>
            {team.length > 0 && (
              <label className="feedback-attach">
                <input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} />
                <span>{t('feedback.attach')}</span>
              </label>
            )}
            <input className="visually-hidden" type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true"
              value={website} onChange={e => setWebsite(e.target.value)} />
            {status === 'error' && <p className="feedback-error" role="alert">{t('feedback.error')} {github} {t('feedback.orMail')} {mail}.</p>}
            {status === 'invalid' && <p className="feedback-error" role="alert">{t('feedback.invalid')}</p>}
            {status === 'tooMany' && <p className="feedback-error" role="alert">{t('feedback.tooMany')}</p>}
            <div className="feedback-actions">
              <span className="feedback-alt">{t('feedback.or')} {github}</span>
              <button type="submit" className="apply" disabled={!message.trim() || status === 'sending'}>
                {t(status === 'sending' ? 'feedback.sending' : 'feedback.send')}
              </button>
            </div>
          </form>
        )}
    </ModalShell>
  );
}
