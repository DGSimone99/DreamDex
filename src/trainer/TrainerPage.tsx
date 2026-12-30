import type { SignIn } from '../account/AuthDialog';
import type { Wanted } from '../account/back';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ShowcaseTeam, TrainerProfile } from '../../shared/trainer';
import { AuthFailure, shownName, type AuthError } from '../account/api';
import { useAccount } from '../account/store';
import type { Entry } from '../community/entries';
import { keepOrder } from '../community/publishable';
import { PublishedTeams, useShelf } from '../community/PublishedTeams';
import type { Note } from '../community/teamActions';
import { useTeamDialogs, type DialogSource } from '../community/useTeamDialogs';
import { useLike } from '../community/useLike';
import { useWanted } from '../community/useWanted';
import { exportShowdown, importShowdown } from '../engine/sets';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { loadSavedTeams, type SavedTeam } from '../storage';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { EmptyState } from '../ui/EmptyState';
import { Icon } from '../ui/icons';
import { trainerApi } from './api';
import { ImageCrop } from './ImageCrop';
import { setOwnImage } from './ownImage';
import { OrderDialog } from './OrderDialog';
import { PickTeamDialog } from './PickTeamDialog';
import { ProfileTab } from './ProfileTab';
import { closeTrainer } from './route';
import { SettingsTab } from './SettingsTab';
import { TrainerHead, type Patch } from './TrainerHead';
import { useProfile } from './useProfile';

/** Quello che si voleva fare prima di entrare; `onWanted`: preso in carico. */
interface WantedProps { wanted: Wanted | null; onWanted: () => void }
type UseTeam = (text: string, choice: unknown, trainerName: string) => void;

/**
 * La scheda di un Trainer (/trainer/<nome>): prende il posto di team e sezioni. Si legge anche senza account.
 * `name` = '' quando l'indirizzo ha un nome non valido (→ "Trainer non trovato").
 */
export function TrainerPage({ name, onNote, onUseTeam, onSignIn, ...source }: { name: string; onNote: Note; onUseTeam: UseTeam; onSignIn: SignIn } & WantedProps & DialogSource) {
  const t = useT();
  const { state, reload, replace } = useProfile(name);
  const shown = state.kind === 'ready' ? state.profile.name : name;
  useEffect(() => {
    const before = document.title;
    if (shown) document.title = t('trainer.pageTitle', { name: shown });
    return () => { document.title = before; };
  }, [shown, t]);

  if (!name || state.kind === 'notFound') {
    return (
      <div className="tr-page">
        <EmptyState species="Ditto" className="tr-404" title={t('trainer.notFound')} text={name ? t('trainer.notFoundText', { name }) : t('trainer.notFoundBad')}>
          <button type="button" className="tr-btn soft" onClick={closeTrainer}><Icon name="home" />{t('trainer.backHome')}</button>
        </EmptyState>
      </div>
    );
  }
  if (state.kind === 'loading') {
    return <div className="tr-page" aria-busy="true"><p className="tr-loading">{t('trainer.loading')}</p></div>;
  }
  return (
    <Loaded name={name} profile={state.kind === 'ready' ? state.profile : null} replace={replace} onRetry={reload}
      onNote={onNote} onUseTeam={onUseTeam} onSignIn={onSignIn} {...source} />
  );
}

/** Perché una modifica del profilo non è andata; il resto è "il server non risponde". */
const FAILED: Partial<Record<AuthError, MessageKey>> = {
  full: 'trainer.showcaseFull', limit: 'trainer.imageLimit', tooBig: 'trainer.imageTooBig', signedOut: 'account.err.signedOut',
};

type Tab = 'profile' | 'published' | 'liked' | 'settings';
/** Le schede che vede solo il proprietario. */
const PRIVATE: Tab[] = ['liked', 'settings'];

/** Il profilo quando il server non risponde: solo il nome dell'indirizzo, il resto vuoto. */
const offlineProfile = (name: string): TrainerProfile =>
  ({ name, since: Number.NaN, bio: '', mons: [], format: null, image: null, preview: null, showcase: [] });

/**
 * La pagina: tessera, schede e contenuto della scheda scelta. `profile` null = il server non risponde: la tessera ha solo
 * il nome, Profilo dice che non si carica (Riprova), Impostazioni funziona con quello che il sito sa già.
 */
function Loaded({ name, profile, replace, onRetry, onNote, onUseTeam, onSignIn, wanted, onWanted, ...source }: {
  name: string; profile: TrainerProfile | null; replace: (p: TrainerProfile) => void; onRetry: () => void;
  onNote: Note; onUseTeam: UseTeam; onSignIn: SignIn;
} & WantedProps & DialogSource) {
  const t = useT();
  const { phase, user } = useAccount();
  const shown = profile ?? offlineProfile(name);
  const own = phase === 'in' && !!user && shownName(user).toLowerCase() === shown.name.toLowerCase();
  const [tab, setTab] = useState<Tab>('profile');
  const [picking, setPicking] = useState(false);
  const [ordering, setOrdering] = useState<ShowcaseTeam | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const shownTab: Tab = PRIVATE.includes(tab) && !own ? 'profile' : tab;
  const published = useShelf({ trainer: name });
  // I mi piace li vede solo chi li ha messi
  const liked = useShelf(own ? { liked: 1 } : null);
  const dialogs = useTeamDialogs({
    ...source, onNote, onPatch: published.list.patch, onDrop: published.drop,
    onSaved: (team, added) => { published.saved(team, added); if (added) setTab('published'); },
    onSignIn,
  });
  const like = useLike({ patch: published.list.patch, drop: published.drop, onSignIn: ({ code }) => onSignIn({ kind: 'like', code }), onNote });
  useWanted({
    wanted, onTaken: onWanted, onNote, onPublish: () => dialogs.open({ kind: 'publish' }), onLike: like, onReport: team => dialogs.open({ kind: 'report', team }), onEdit: team => dialogs.open({ kind: 'edit', team }),
  });
  const monsDraft = useState<string[] | null>(null);
  // La propria immagine va anche nel pulsante account della barra
  useEffect(() => { if (own && profile) setOwnImage(profile.name, profile.image); }, [own, profile]);

  /** Come `save`, ma il perché torna a chi lo chiede: con una finestra aperta l'avviso resterebbe dietro. */
  const attempt = async (send: () => Promise<TrainerProfile>): Promise<MessageKey | null> => {
    try {
      replace(await send());
      return null;
    } catch (error) {
      const reason = error instanceof AuthFailure ? error.reason : 'other';
      return FAILED[reason] ?? 'trainer.saveFailed';
    }
  };
  /** Una modifica mandata al server: la risposta diventa la pagina; se non va, l'avviso e si resta in modifica. */
  const save = async (send: () => Promise<TrainerProfile>): Promise<boolean> => {
    const failed = await attempt(send);
    if (failed) onNote(failed, false);
    return !failed;
  };
  const onPatch: Patch = changes => save(() => trainerApi.patch(changes));
  const onUpdate = (team: ShowcaseTeam) => {
    const saved = loadSavedTeams().find(s => s.name === team.name);
    if (!saved) { onNote('trainer.teamGone', false); return; }
    // I Pokémon restano nella posizione scelta per il profilo
    const sets = importShowdown(saved.text).sets;
    const order = keepOrder(sets, importShowdown(team.text).sets);
    const text = order.every((set, i) => set === sets[i]) ? saved.text : exportShowdown(order);
    void save(() => trainerApi.putShowcase(team.slot, { name: saved.name, text, choice: saved.choice ?? null }))
      .then(ok => { if (ok) onNote('trainer.teamUpdated', true); });
  };
  const onRemove = (team: ShowcaseTeam) => {
    const { slot, name: title, text, choice } = team;
    void save(() => trainerApi.deleteShowcase(slot)).then(ok => {
      if (ok) onNote('trainer.teamRemoved', true, { name: title }, () => { void save(() => trainerApi.putShowcase(slot, { name: title, text, choice: choice ?? null })); });
    });
  };
  const onPicked = (team: SavedTeam) => {
    setPicking(false);
    // Il posto lo sceglie il server (il primo libero); pieni (aggiunto da un'altra scheda) → si dice e si ricarica
    void save(() => trainerApi.addShowcase({ name: team.name, text: team.text, choice: team.choice ?? null }));
  };

  // Immagine: si sceglie il file, si ritaglia, si manda; i motivi del server diventano frasi semplici
  const chooseFile = () => fileInput.current?.click();
  const uploadImage = async (blobs: { site: Blob; preview: Blob }) => {
    const failed = await attempt(() => trainerApi.putImage(blobs.site, blobs.preview));
    if (!failed) { setFile(null); onNote('trainer.imageSaved', true); }
    return failed;
  };
  const takeEntry = (entry: Entry) => onUseTeam(entry.text, entry.choice, entry.author);
  const [removing, setRemoving] = useState(false);
  const removeImage = () => setRemoving(true);
  const publish = (className = '') => <button type="button" className={`tr-btn soft${className}`} onClick={() => dialogs.open({ kind: 'publish' })}><Icon name="upload" />{t('community.publish')}</button>;

  const countOf = ({ count }: { count: number | null }) => count !== null && <span className="tab-count">{count}</span>;
  const lock = <span title={t('trainer.onlyYou')}><svg className="tab-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3" /></svg></span>;
  const tabs: { id: Tab; label: string; short: string; icon: 'user' | 'box' | 'heart' | 'gear'; extra?: ReactNode }[] = [
    { id: 'profile', label: t('trainer.tab.profile'), short: t('trainer.tab.profile'), icon: 'user' },
    { id: 'published', label: t('trainer.tab.published'), short: t('trainer.tab.publishedShort'), icon: 'box', extra: countOf(published) },
  ];
  if (own) {
    tabs.push(
      { id: 'liked', label: t('trainer.tab.liked'), short: t('trainer.tab.liked'), icon: 'heart', extra: <>{countOf(liked)}{lock}</> },
      { id: 'settings', label: t('trainer.tab.settings'), short: t('trainer.tab.settings'), icon: 'gear', extra: lock },
    );
  }
  return (
    <div className="tr-page">
      {profile === null && shownTab === 'settings' && (
        <div className="tr-banner" role="status">
          <Icon name="cloudOff" /><span>{t('trainer.offline')}</span>
          <button type="button" className="tr-btn" onClick={onRetry}><Icon name="sync" />{t('trainer.retry')}</button>
        </div>
      )}
      <TrainerHead profile={shown} own={own} offline={profile === null} onPatch={onPatch} onNote={onNote}
        onUpload={own && profile ? chooseFile : undefined} publish={own && profile && !(shownTab === 'published' && !published.all) && publish(' tr-publish')} onRemoveImage={own && profile?.image ? removeImage : undefined} />
      <div className={`analysis-tabs tr-tabs${own ? ' four' : ''}`} style={{ '--n': tabs.length } as CSSProperties}>
        <div role="tablist" aria-label={t('trainer.tabsLabel')}>
          {tabs.map(tb => (
            <button key={tb.id} type="button" role="tab" id={`tr-tab-${tb.id}`} aria-controls="tr-panel" aria-selected={shownTab === tb.id}
              tabIndex={shownTab === tb.id ? 0 : -1} onClick={() => setTab(tb.id)}
              onKeyDown={e => {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                const i = tabs.findIndex(x => x.id === shownTab);
                const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                setTab(next.id);
                document.getElementById(`tr-tab-${next.id}`)?.focus();
              }}>
              <span className="tab-icon" aria-hidden="true"><Icon name={tb.icon} /></span>
              <span className="tab-name">{tb.label}</span>
              <span className="tab-short" aria-hidden="true">{tb.short}</span>
              {tb.extra}
            </button>
          ))}
        </div>
      </div>
      <div id="tr-panel" role="tabpanel" aria-labelledby={`tr-tab-${shownTab}`}>
        {shownTab === 'profile' && (profile ? (
          <ProfileTab profile={profile} own={own} monsDraft={monsDraft} onPatch={onPatch} onUpdate={onUpdate} onOrder={setOrdering} onRemove={onRemove}
            onPick={() => setPicking(true)} onUse={team => onUseTeam(team.text, team.choice, profile.name)} onNote={onNote} />
        ) : (
          <EmptyState alert title={t('trainer.downTitle')} text={t('trainer.downText')}>
            <button type="button" className="tr-btn" onClick={onRetry}><Icon name="sync" />{t('trainer.retry')}</button>
          </EmptyState>
        ))}
        {shownTab === 'published' && <Shelf key="published" shelf={published} onUse={takeEntry} onSignIn={onSignIn} onNote={onNote} dialogs={dialogs} label={t('trainer.tab.published')} title={t('trainer.pubEmpty')}
          text={own ? t('trainer.pubOwn') : t('trainer.pubOther', { name: shown.name })}
          action={own && publish()} />}
        {shownTab === 'liked' && <Shelf key="liked" shelf={liked} onUse={takeEntry} onSignIn={onSignIn} onNote={onNote} dialogs={dialogs} label={t('trainer.tab.liked')} title={t('trainer.likedEmpty')} text={t('trainer.likedText')} />}
        {shownTab === 'settings' && (
          <SettingsTab onSignIn={() => onSignIn()} />
        )}
      </div>
      {own && (
        <input ref={fileInput} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1}
          onChange={e => { const next = e.target.files?.[0]; e.target.value = ''; if (next) setFile(next); }} />
      )}
      {file && <ImageCrop key={`${file.name}-${file.lastModified}-${file.size}`} file={file} onDone={uploadImage} onOther={chooseFile} onClose={() => setFile(null)} />}
      {ordering && <OrderDialog team={ordering} onClose={() => setOrdering(null)}
        onSave={text => attempt(() => trainerApi.putShowcase(ordering.slot, { name: ordering.name, text, choice: ordering.choice ?? null }))} />}
      {dialogs.node}
      {removing && <ConfirmDialog title={t('trainer.imageRemoveAsk')} text={t('trainer.imageRemoveNote')} confirm={t('trainer.imageRemove')} danger
        onCancel={() => setRemoving(false)} onConfirm={() => { setRemoving(false); void save(() => trainerApi.deleteImage()); }} />}
      {picking && <PickTeamDialog taken={shown.showcase} onPick={onPicked} onClose={() => setPicking(false)} />}
    </div>
  );
}

/** Una scheda di team della Community: si carica, non si carica, vuota (`title` e `text`), o la barra coi team. */
function Shelf({ shelf, dialogs, label, title, text, action, onUse, onSignIn, onNote }: { shelf: ReturnType<typeof useShelf>; dialogs: ReturnType<typeof useTeamDialogs>; label: string; title: string; text: string; action?: ReactNode; onUse: (entry: Entry) => void; onSignIn: SignIn; onNote: Note }) {
  const t = useT();
  if (shelf.all) return <PublishedTeams shelf={shelf} title={label} dialogs={dialogs} action={action} onUse={onUse} onSignIn={onSignIn} onNote={onNote} />;
  if (shelf.list.state === 'loading') return <p className="tr-loading">{t('community.loading')}</p>;
  if (shelf.list.state === 'ready') return <EmptyState title={title} text={text}>{action}</EmptyState>;
  return (
    <EmptyState alert title={t('community.down')}>
      <button type="button" className="tr-btn" onClick={shelf.list.reload}><Icon name="sync" />{t('trainer.retry')}</button>
    </EmptyState>
  );
}
