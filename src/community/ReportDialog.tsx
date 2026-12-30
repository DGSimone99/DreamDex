import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { COMMUNITY_LIMITS, REPORT_REASONS, type PublishedTeam, type ReportReason } from '../../shared/community';
import { ConfirmEmail } from '../account/ConfirmEmail';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';
import { communityApi } from './api';
import type { Note } from './teamActions';
import { failureText, isGone } from './useLike';

/** Segnalare il team di un altro: un motivo e, se si vuole, una riga. */
export function ReportDialog({ team, onSignIn, onNote, onGone, onClose }: { team: PublishedTeam; /** La sessione è finita: si rientra. */ onSignIn: () => void; onNote: Note; /** Il team non c'è più. */ onGone: () => void; onClose: () => void }) {
  const t = useT();
  const titleId = useId();
  const first = useRef<HTMLInputElement>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [error, setError] = useState<MessageKey | null>(null);
  useEffect(() => { first.current?.focus(); }, []);
  // Se sotto c'è il team aperto (telefono), Esc chiude solo questa
  useEscape(onClose, { capture: true });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current || !reason) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await communityApi.report(team.code, reason, text.trim());
      onNote('community.reported', true);
      onClose();
    } catch (failure) {
      if (isGone(failure)) { onGone(); return; }
      setError(failureText(failure));
      setBusy(false);
      sending.current = false;
    }
  };
  return (
    <ModalShell className="feedback-dialog" titleId={titleId} title={t('community.reportTitle', { name: team.name })} closeLabel={t('settings.close')} onClose={onClose}>
      <form className="feedback-body" onSubmit={submit}>
        <ConfirmEmail />
        <p>{t('community.reportIntro')}</p>
        <fieldset className="feedback-kinds">
          <legend>{t('community.reportReason')}</legend>
          {REPORT_REASONS.map((value, i) => (
            <label key={value}>
              <input ref={i === 0 ? first : undefined} type="radio" name="report-reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
              <span>{t(`community.reason.${value}`)}</span>
            </label>
          ))}
        </fieldset>
        <label className="feedback-field">
          <span>{t('community.reportText')}</span>
          <textarea rows={3} maxLength={COMMUNITY_LIMITS.reportText} value={text} onChange={e => setText(e.target.value)} />
        </label>
        {error && <p className="feedback-error" role="alert">{t(error)} {error === 'account.err.signedOut' && <button type="button" className="auth-link" onClick={onSignIn}>{t('account.tabSignIn')}</button>}</p>}
        <div className="feedback-actions">
          <button type="button" onClick={onClose}>{t('confirm.cancel')}</button>
          <button type="submit" className="apply" disabled={!reason} aria-busy={busy || undefined}>{t(busy ? 'feedback.sending' : 'community.report')}</button>
        </div>
      </form>
    </ModalShell>
  );
}
