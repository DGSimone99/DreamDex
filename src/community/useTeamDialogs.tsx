import { useState, type ReactNode } from 'react';
import type { PublishedTeam } from '../../shared/community';
import type { SignIn } from '../account/AuthDialog';
import type { Wanted } from '../account/back';
import { useAccount } from '../account/store';
import type { EngineData } from '../engine/data';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import type { SavedTeam } from '../storage';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Icon } from '../ui/icons';
import { hint } from '../ui/MoveTip';
import { communityApi } from './api';
import type { MenuItem } from './CardTools';
import { entryName, trainerEntry } from './entries';
import { Like } from './parts';
import { PublishDialog } from './PublishDialog';
import { ReportDialog } from './ReportDialog';
import { useTeamActions, type Note } from './teamActions';
import { useAdmin } from './useAdmin';
import { failureText, isGone } from './useLike';

const IDLE = { busy: false, error: null };
type Dialog = { kind: 'publish' } | { kind: 'edit' | 'report' | 'remove'; team: PublishedTeam };

/** I dati del voto per l'anteprima di Pubblica (come in App). */
export interface VoteSource { data: EngineData; loadSource?: (source: string) => Promise<EngineData> }
/** …e il team che si sta usando, il primo fra cui scegliere (null = vuoto); `onBuild`: andare a farne uno. */
export interface DialogSource extends VoteSource { inUse: () => SavedTeam | null; onBuild: () => void }

/**
 * Quello che si fa coi team pubblicati, uguale nella Community e nella pagina di un Trainer: le voci del menu ⋯ (link, segnala; sul
 * proprio team, o per chi gestisce il sito, modifica, rimetti e togli) e le loro finestre (`node`, da rendere una volta).
 */
export function useTeamDialogs({ data, loadSource, inUse, onBuild, onSaved, onPatch, onDrop, onSignIn, onNote }: DialogSource & {
  /** Pubblicato (`added`) o modificato. */
  onSaved: (team: PublishedTeam, added: boolean) => void;
  /** È cambiato qualcosa di un team (rimesso). */
  onPatch: (team: PublishedTeam) => void;
  /** Il team non c'è più: tolto adesso (`removed`) o già sparito. */
  onDrop: (code: string, removed: boolean) => void;
  onSignIn: SignIn;
  onNote: Note;
}) {
  const t = useT();
  const signedIn = useAccount().phase === 'in';
  const admin = useAdmin();
  const { copyLink } = useTeamActions(onNote);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  /** Il team che si sta togliendo: la finestra resta finché il server risponde. */
  const [removing, setRemoving] = useState<{ busy: boolean; error: MessageKey | null }>(IDLE);
  const open = (next: Dialog | null) => { setRemoving(IDLE); setDialog(next); };
  const close = () => open(null);
  /** La sessione è finita con una finestra aperta: si rientra e si riprende da lì. */
  const signInTo = (wanted: Wanted) => () => { close(); onSignIn(wanted); };
  const source = { data, loadSource, inUse, onBuild: () => { close(); onBuild(); } };
  const saved = (team: PublishedTeam) => {
    const added = dialog?.kind === 'publish';
    close();
    onSaved(team, added);
    onNote(added ? 'community.published' : 'community.edited', true);
  };
  const gone = (team: PublishedTeam) => { close(); onDrop(team.code, false); onNote('community.gone', false); };
  const remove = async (team: PublishedTeam) => {
    setRemoving({ busy: true, error: null });
    try {
      await (team.mine ? communityApi.remove(team.code) : communityApi.moderate(team.code, 'remove'));
    } catch (error) {
      // Già tolto da un'altra scheda: va bene lo stesso
      if (!isGone(error)) { setRemoving({ busy: false, error: failureText(error) }); return; }
    }
    close();
    onDrop(team.code, true);
    // Chi l'aveva aperta non c'è più: il fuoco va sulla scheda scelta, non all'inizio della pagina
    setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      [...document.querySelectorAll<HTMLElement>('.tr-page [role="tab"][aria-selected="true"], .com-page [role="tab"][aria-selected="true"]')].find(tab => tab.offsetParent)?.focus({ preventScroll: true });
    }, 0);
    onNote('community.removed', true);
  };
  const restore = async (team: PublishedTeam) => {
    try {
      await communityApi.moderate(team.code, 'restore');
      onPatch({ ...team, hidden: false });
      onNote('community.restored', true);
    } catch (error) { onNote(failureText(error), false); }
  };
  const linkItems = (team: PublishedTeam): MenuItem[] => {
    const items: MenuItem[] = [{ icon: 'link', label: t('community.copyLink'), run: () => void copyLink(team.code) }];
    if (!team.mine) items.push({ icon: 'flag', label: t('community.report'), run: () => (signedIn ? open({ kind: 'report', team }) : onSignIn({ kind: 'report', code: team.code })) });
    return items;
  };
  const ownItems = (team: PublishedTeam): MenuItem[] => {
    const items: MenuItem[] = [];
    if (team.mine) items.push({ icon: 'edit', label: t('community.edit'), run: () => open({ kind: 'edit', team }) });
    else if (admin && team.hidden) items.push({ icon: 'undo', label: t('community.restore'), run: () => void restore(team) });
    if (team.mine || admin) items.push({ icon: 'trash', label: t('community.remove'), danger: true, run: () => open({ kind: 'remove', team }) });
    return items;
  };
  return {
    open,
    items: (team: PublishedTeam) => [...linkItems(team), ...ownItems(team)],
    /** Le stesse cose nel team aperto su telefono e tablet: in testa mi piace e icone, in fondo i pulsanti. `more` = altre icone. */
    sheet: (team: PublishedTeam, onLike: () => void, more: MenuItem[] = []) => ({
      tools: <>
        <Like team={team} onLike={onLike} />
        {[...more, ...linkItems(team)].map(({ icon, label, run }) => <button key={icon} type="button" className="tr-pen" aria-label={label} {...hint(label)} onClick={run}><Icon name={icon} /></button>)}
      </>,
      actions: ownItems(team).map(({ icon, label, danger, run }) =>
        <button key={icon} type="button" className={`tr-btn ${danger ? 'danger' : 'soft'}`} onClick={run}><Icon name={icon} />{label}</button>),
    }),
    node: <>
      {dialog?.kind === 'publish' && <PublishDialog {...source} onSignIn={signInTo({ kind: 'publish' })} onDone={saved} onClose={close} />}
      {dialog?.kind === 'edit' && <PublishDialog edit={dialog.team} {...source} onSignIn={signInTo({ kind: 'edit', code: dialog.team.code })} onDone={saved} onGone={() => gone(dialog.team)} onClose={close} />}
      {dialog?.kind === 'report' && <ReportDialog team={dialog.team} onSignIn={signInTo({ kind: 'report', code: dialog.team.code })} onNote={onNote} onGone={() => gone(dialog.team)} onClose={close} />}
      {dialog?.kind === 'remove' && (
        <ConfirmDialog title={t('community.removeTitle', { name: entryName(trainerEntry(dialog.team), t) })} text={t(dialog.team.mine ? 'community.removeText' : 'community.removeAdminText')}
          danger busy={removing.busy} error={removing.error && t(removing.error)} confirm={t(removing.busy ? 'community.removing' : 'community.remove')} onConfirm={() => void remove(dialog.team)} onCancel={close} />
      )}
    </> as ReactNode,
  };
}
