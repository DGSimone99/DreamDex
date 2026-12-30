import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { COMMUNITY_LIMITS, type CommunityFormat, type PublishedTeam } from '../../shared/community';
import { AuthFailure, shownName } from '../account/api';
import { ConfirmEmail } from '../account/ConfirmEmail';
import { useAccount } from '../account/store';
import { useSourceData } from '../app/useEngineData';
import { useRatingLater } from '../app/usePairMeta';
import { formatOf } from '../engine/format';
import { exportShowdown, importShowdown, type TeamSet } from '../engine/sets';
import { shortVote, votingData } from '../engine/teamVote';
import type { MessageKey } from '../i18n';
import { useLang, useT } from '../i18n/react';
import { freeName, loadSavedTeams, notifyLocalReplaced, saveTeams, type SavedTeam } from '../storage';
import { useOwnImage } from '../trainer/ownImage';
import { SavedTeamList } from '../trainer/SavedTeamList';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { useEscape } from '../ui/useEscape';
import { communityApi } from './api';
import { choiceFor, trainerEntry } from './entries';
import { OrderPick } from './OrderPick';
import { draftKey, getDraft, setDraft } from './drafts';
import { keepOrder, publishable, type Publishable } from './publishable';
import { TeamCard } from './TeamCard';
import type { DialogSource } from './useTeamDialogs';
import { failureText, isGone } from './useLike';

/** Il team da pubblicare: `sets` come sono salvati, `order` nell'ordine scelto (stessi oggetti). */
interface Picked { /** Non si può pubblicare com'è (la copia in modifica, se le regole sono cambiate). */ no?: Extract<Publishable, { ok: false }>['reason']; savedId: string | null; format: CommunityFormat; sets: TeamSet[]; order: TeamSet[]; /** Preso adesso da un team salvato (in modifica: non è più la copia pubblicata). */ fresh?: boolean }

function errorText(error: unknown): MessageKey {
  const reason = error instanceof AuthFailure ? error.reason : 'other';
  if (reason === 'full') return 'community.full';
  if (reason === 'limit') return 'community.publishLimit';
  return failureText(error);
}

/**
 * Pubblicare un team salvato, o modificarne uno già pubblicato (`edit`): si sceglie il team, poi nome, nota e ordine dei
 * Pokémon con l'anteprima vera della carta. Si manda una copia: il team salvato non cambia. Il team che si sta usando è il primo
 * della lista; se non è salvato lo si salva scegliendolo. Quello che si scrive resta come bozza finché non si pubblica.
 */
export function PublishDialog({ edit, data, loadSource, inUse, onBuild, onSignIn, onDone, onGone, onClose }: {
  edit?: PublishedTeam;
  /** La sessione è finita: si rientra, la bozza resta. */
  onSignIn: () => void;
  onDone: (team: PublishedTeam) => void;
  /** Il team che si modificava non c'è più. */
  onGone?: () => void;
  onClose: () => void;
} & DialogSource) {
  const t = useT();
  const lang = useLang();
  const id = useId();
  // Chi scrive: resta lui anche se intanto la sessione finisce (la bozza è sua)
  const account = useAccount().user;
  const [first] = useState(account);
  const user = account ?? first;
  // Il team in uso per primo: quello salvato uguale, se c'è; se no com'è adesso, ancora senza id
  const [{ saved, now: current }] = useState(() => {
    const list = loadSavedTeams();
    const team = inUse();
    const now = team && (list.find(({ text }) => text === team.text) ?? team);
    return { now, saved: now ? [now, ...list.filter(other => other !== now)] : list };
  });
  const checks = useMemo(() => new Map<SavedTeam, Publishable>(saved.map(team => [team, publishable(team, lang)])), [saved, lang]);
  const why = (team: SavedTeam) => {
    const check = checks.get(team)!;
    return check.ok ? null : t(check.reason.key, check.reason.values);
  };
  const key = draftKey(user?.id ?? '', edit);
  // La bozza vale se il suo team c'è ancora; se nel frattempo è cambiato si prende com'è adesso, nell'ordine scelto
  const [draft] = useState(() => getDraft(key));
  const [original] = useState<Picked | null>(() => {
    if (!edit) return null;
    const sets = importShowdown(edit.text, lang).sets;
    const check = publishable({ name: edit.name, text: edit.text, choice: choiceFor(edit.format) }, lang);
    return { savedId: edit.savedId, format: edit.format, sets, order: sets, ...(check.ok ? {} : { no: check.reason }) };
  });
  const [picked, setPicked] = useState<Picked | null>(() => {
    if (!draft) return original;
    if (original && draft.savedId === original.savedId && !draft.fresh) return { ...original, order: keepOrder(original.sets, draft.order) };
    const from = saved.find(team => team.id !== undefined && team.id === draft.savedId);
    const now = from && checks.get(from);
    return now?.ok ? { savedId: draft.savedId, format: now.format, sets: now.sets, order: keepOrder(now.sets, draft.order), fresh: true } : original;
  });
  const [choosing, setChoosing] = useState(!picked);
  const [name, setName] = useState(draft?.name ?? edit?.name ?? '');
  const [note, setNote] = useState(draft?.note ?? edit?.note ?? '');
  /** Il nome dato da solo, da cambiare con il team; uno scritto a mano resta. */
  const [given, setGiven] = useState('');
  const [restored, setRestored] = useState(!!draft && !!picked);
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const close = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { (choosing ? close : nameInput).current?.focus(); }, [choosing]);
  useEscape(onClose, { capture: true });

  // Il team in uso non salvato si salva adesso, così la copia pubblicata sa da quale team viene
  const keep = (team: SavedTeam): SavedTeam => {
    if (team.id !== undefined) return team;
    const list = loadSavedTeams();
    const next = list.find(({ text }) => text === team.text) ?? { ...team, name: freeName(team.name, list) };
    if (next.id !== undefined || !saveTeams([...list, next], undefined, list)) return next;
    notifyLocalReplaced();
    return loadSavedTeams().find(({ name }) => name === next.name) ?? next;
  };
  const pick = (chosen: SavedTeam) => {
    const check = checks.get(chosen)!;
    if (!check.ok) return;
    const team = keep(chosen);
    setPicked({ savedId: team.id ?? null, format: check.format, sets: check.sets, order: edit && picked ? keepOrder(check.sets, picked.order) : check.sets, fresh: true });
    if (!edit && (!name.trim() || name === given)) {
      const title = team.name.slice(0, COMMUNITY_LIMITS.name);
      setName(title);
      setGiven(title);
    }
    setError(null);
    setChoosing(false);
  };
  // In modifica: la copia nuova del team salvato da cui viene, se c'è ancora
  const source = edit && saved.find(team => team.id !== undefined && team.id === picked?.savedId);
  const sourceWhy = source ? why(source) : null;

  const order = picked?.order ?? [];
  const changed = !!picked && (name !== (edit?.name ?? given) || note !== (edit?.note ?? '') || (!!edit && !!picked.fresh) || order.some((set, i) => set !== picked.sets[i]));
  useEffect(() => {
    if (picked) setDraft(key, changed ? { savedId: picked.savedId, name, note, order: picked.order, fresh: picked.fresh } : null);
  }, [key, changed, picked, name, note]);
  /** Butta la bozza: si riparte dal team com'è pubblicato, o dalla scelta del team. */
  const restart = () => {
    setRestored(false);
    setGiven('');
    setName(edit?.name ?? '');
    setNote(edit?.note ?? '');
    setPicked(edit ? original : null);
    setDraft(key, null);
    setChoosing(!edit);
  };

  // Il voto dell'anteprima: lo stesso calcolo del server, fatto qui
  const format = useMemo(() => formatOf(picked?.format ?? 'ou'), [picked?.format]);
  const { loaded, loading } = useSourceData(data, format, loadSource);
  const voting = useMemo(() => votingData(loaded, picked?.format ?? 'ou'), [loaded, picked?.format]);
  const sets = picked?.sets ?? null;
  const rating = useRatingLater(sets && !loading && loaded.stats ? sets : null, voting, lang);
  const vote = useMemo(() => (rating && sets ? shortVote(rating, sets, voting) : null), [rating, sets, voting]);
  const me = user ? shownName(user) : '';
  const image = useOwnImage(me || null);
  const [now] = useState(() => Date.now());
  const preview = picked && trainerEntry({
    code: 'anteprima', trainer: { name: me, image }, name: name.trim() || t('community.name'), note, format: picked.format, text: exportShowdown(order),
    vote, likes: edit?.likes ?? 0, liked: false, mine: false, savedId: null, hidden: false, createdAt: edit?.createdAt ?? now, updatedAt: now,
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!picked || picked.no || !name.trim() || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const body = { savedId: picked.savedId, name: name.trim(), note: note.trim(), format: picked.format, text: exportShowdown(order) };
    try {
      const done = await (edit ? communityApi.edit(edit.code, body) : communityApi.publish(body));
      setDraft(key, null);
      onDone(done);
    } catch (failure) {
      if (onGone && isGone(failure)) { onGone(); return; }
      setError(errorText(failure));
      setBusy(false);
    } finally {
      sending.current = false;
    }
  };

  return (
    <ModalShell className={`tr-dlg${choosing ? '' : ' com-publishing'}`} titleId={id} title={t(edit ? 'community.editTitle' : 'community.publish')}
      closeLabel={t('settings.close')} onClose={onClose} closeRef={close}>
      {choosing || !picked ? (
        <div className="body">
          <ConfirmEmail />
          {saved.length > 0 && <p className="pick-note"><Icon name="help" /><span>{t('community.pickNote')}</span></p>}
          <SavedTeamList teams={saved} tag={team => (team === current ? t('community.inUse') : null)}
            empty={<><p className="pick-empty">{t('community.pickNone')}</p><div className="com-acts"><button type="button" className="tr-btn soft" onClick={onBuild}><Icon name="plus" />{t('community.build')}</button></div></>}
            off={team => !checks.get(team)!.ok} action={team => {
            const reason = why(team);
            return reason
              ? <span className="com-why">{reason}</span>
              : <button type="button" className="tr-btn" aria-label={t('community.pickTeam', { name: team.name })} onClick={() => pick(team)}>{t('community.pick')}</button>;
          }} />
          {picked && <div className="com-acts"><button type="button" className="tr-btn" onClick={() => setChoosing(false)}>{t('trainer.cancel')}</button></div>}
        </div>
      ) : (
        <form onSubmit={submit}>
          <div className="body com-form">
            <ConfirmEmail />
            {restored && <p className="tr-banner com-draft" role="status"><span>{t('community.draft')}</span><button type="button" className="tr-btn" onClick={restart}><Icon name="undo" />{t('community.draftDrop')}</button></p>}
            <div className="com-column">
              <label className="feedback-field">
                <span>{t('community.name')}</span>
                <input ref={nameInput} type="text" required maxLength={COMMUNITY_LIMITS.name} value={name} onChange={e => setName(e.target.value)} />
              </label>
              <label className="feedback-field">
                <span>{t('community.note')}</span>
                <textarea rows={5} maxLength={COMMUNITY_LIMITS.note} value={note} placeholder={t('community.noteHint')} onChange={e => setNote(e.target.value)} />
              </label>
              <span className="feedback-count">{note.length}/{COMMUNITY_LIMITS.note}</span>
              <div className="com-acts">
                {source && <button type="button" className="tr-btn" disabled={sourceWhy !== null} onClick={() => pick(source)}><Icon name="sync" />{t('community.refresh')}</button>}
                <button type="button" className="tr-btn" onClick={() => setChoosing(true)}><Icon name="box" />{t('community.pickOther')}</button>
              </div>
              {sourceWhy && <p className="pick-note">{sourceWhy}</p>}
              {edit && !source && <p className="pick-note">{t('community.sourceGone')}</p>}
              <p className="com-copy">{t('community.copyNote', { name: me })}</p>
            </div>
            <div className="com-column">
              <ul className="com-list com-preview" aria-label={t('community.preview')} inert>
                {preview && <TeamCard entry={preview} selected={false} centre={0} onOpen={() => undefined} />}
              </ul>
              <OrderPick order={order} onChange={next => setPicked(now => now && { ...now, order: next })} />
            </div>
          </div>
          {picked.no && <p className="feedback-error com-error" role="alert">{t(picked.no.key, picked.no.values)} {t('community.fixFirst')}</p>}
          {error && <p className="feedback-error com-error" role="alert">{t(error)} {error === 'account.err.signedOut' && <button type="button" className="auth-link" onClick={onSignIn}>{t('account.tabSignIn')}</button>}</p>}
          <div className="confirm-actions">
            <button type="button" className="tr-btn" onClick={onClose}>{t('trainer.cancel')}</button>
            <button type="submit" className="tr-btn pri" disabled={!name.trim() || !!picked.no} aria-busy={busy || undefined}>
              {t(busy ? 'community.sending' : edit ? 'community.save' : 'community.publishDo')}
            </button>
          </div>
        </form>
      )}
    </ModalShell>
  );
}
