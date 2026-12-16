import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { ShowcaseTeam, TrainerProfile } from '../../shared/trainer';
import { AuthFailure, shownName } from '../account/api';
import { useAccount } from '../account/store';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { loadSavedTeams, type SavedTeam } from '../storage';
import { Icon } from '../ui/icons';
import { Sprite } from '../ui/Sprite';
import { trainerApi } from './api';
import { ImageCrop } from './ImageCrop';
import { setOwnImage } from './ownImage';
import { PickTeamDialog } from './PickTeamDialog';
import { ProfileTab } from './ProfileTab';
import { closeTrainer } from './route';
import { SettingsTab } from './SettingsTab';
import { TrainerHead, type Patch } from './TrainerHead';
import { useProfile } from './useProfile';

type Note = (text: MessageKey, ok: boolean) => void;
type UseTeam = (text: string, choice: unknown, trainerName: string) => void;

/**
 * La scheda di un Trainer (/trainer/<nome>): prende il posto di team e sezioni. Si legge anche senza account.
 * `name` = '' quando l'indirizzo ha un nome non valido (→ "Trainer non trovato").
 */
export function TrainerPage({ name, onNote, onUseTeam, onSignIn }: { name: string; onNote: Note; onUseTeam: UseTeam; onSignIn: () => void }) {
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
        <div className="tr-empty tr-404">
          <span className="ill dim"><Sprite species="Ditto" size={112} /></span>
          <h2>{t('trainer.notFound')}</h2>
          {name && <p>{t('trainer.notFoundText', { name })}</p>}
          <div className="row">
            <button type="button" className="tr-btn soft" onClick={closeTrainer}><Icon name="home" />{t('trainer.backHome')}</button>
          </div>
        </div>
      </div>
    );
  }
  if (state.kind === 'loading') {
    return <div className="tr-page" aria-busy="true"><p className="tr-loading">{t('trainer.loading')}</p></div>;
  }
  return (
    <Loaded name={name} profile={state.kind === 'ready' ? state.profile : null} replace={replace} onRetry={reload}
      onNote={onNote} onUseTeam={onUseTeam} onSignIn={onSignIn} />
  );
}

type Tab = 'profile' | 'published' | 'settings';

/** Il profilo quando il server non risponde: solo il nome dell'indirizzo, il resto vuoto. */
const offlineProfile = (name: string): TrainerProfile =>
  ({ name, since: Number.NaN, bio: '', mons: [], format: null, image: null, preview: null, showcase: [] });

/**
 * La pagina: tessera, schede e contenuto della scheda scelta. `profile` null = il server non risponde: la tessera ha solo
 * il nome, Profilo dice che non si carica (Riprova), Impostazioni funziona con quello che il sito sa già.
 */
function Loaded({ name, profile, replace, onRetry, onNote, onUseTeam, onSignIn }: {
  name: string; profile: TrainerProfile | null; replace: (p: TrainerProfile) => void; onRetry: () => void;
  onNote: Note; onUseTeam: UseTeam; onSignIn: () => void;
}) {
  const t = useT();
  const { phase, user } = useAccount();
  const shown = profile ?? offlineProfile(name);
  const own = phase === 'in' && !!user && shownName(user).toLowerCase() === shown.name.toLowerCase();
  const [tab, setTab] = useState<Tab>('profile');
  const [picking, setPicking] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const shownTab: Tab = tab === 'settings' && !own ? 'profile' : tab;
  // La propria immagine va anche nel pulsante account della barra
  useEffect(() => { if (own && profile) setOwnImage(profile.name, profile.image); }, [own, profile]);

  /** Una modifica mandata al server: la risposta diventa la pagina; se non va, l'avviso e si resta in modifica. */
  const save = async (send: () => Promise<TrainerProfile>, failed: (error: unknown) => MessageKey = () => 'trainer.saveFailed'): Promise<boolean> => {
    try {
      replace(await send());
      return true;
    } catch (error) {
      onNote(failed(error), false);
      return false;
    }
  };
  const onPatch: Patch = changes => save(() => trainerApi.patch(changes));
  const onUpdate = (team: ShowcaseTeam) => {
    const saved = loadSavedTeams().find(s => s.name === team.name);
    if (!saved) { onNote('trainer.teamGone', false); return; }
    void save(() => trainerApi.putShowcase(team.slot, { name: saved.name, text: saved.text, choice: saved.choice ?? null }))
      .then(ok => { if (ok) onNote('trainer.teamUpdated', true); });
  };
  const onRemove = (team: ShowcaseTeam) => { void save(() => trainerApi.deleteShowcase(team.slot)); };
  const onPicked = (team: SavedTeam) => {
    setPicking(false);
    // Il posto lo sceglie il server (il primo libero); pieni (aggiunto da un'altra scheda) → si dice e si ricarica
    void save(() => trainerApi.addShowcase({ name: team.name, text: team.text, choice: team.choice ?? null }),
      error => (error instanceof AuthFailure && error.reason === 'full' ? 'trainer.showcaseFull' : 'trainer.saveFailed'));
  };

  // Immagine: si sceglie il file, si ritaglia, si manda; i motivi del server diventano frasi semplici
  const chooseFile = () => fileInput.current?.click();
  const imageError = (error: unknown): MessageKey => {
    const reason = error instanceof AuthFailure ? error.reason : 'other';
    return reason === 'limit' ? 'trainer.imageLimit' : reason === 'tooBig' ? 'trainer.imageTooBig' : 'trainer.saveFailed';
  };
  const uploadImage = async (blobs: { site: Blob; preview: Blob }) => {
    if (await save(() => trainerApi.putImage(blobs.site, blobs.preview), imageError)) {
      setFile(null);
      onNote('trainer.imageSaved', true);
    }
  };
  const removeImage = () => { void save(() => trainerApi.deleteImage()); };

  const tabs: { id: Tab; label: string; short: string; icon: 'user' | 'box' | 'gear'; extra?: ReactNode }[] = [
    { id: 'profile', label: t('trainer.tab.profile'), short: t('trainer.tab.profile'), icon: 'user' },
    { id: 'published', label: t('trainer.tab.published'), short: t('trainer.tab.publishedShort'), icon: 'box', extra: <span className="tab-count">0</span> },
  ];
  if (own) {
    tabs.push({ id: 'settings', label: t('trainer.tab.settings'), short: t('trainer.tab.settings'), icon: 'gear',
      extra: <span title={t('trainer.onlyYou')}><svg className="tab-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3" /></svg></span> });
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
        onUpload={own && profile ? chooseFile : undefined} onRemoveImage={own && profile?.image ? removeImage : undefined} />
      <div className="analysis-tabs tr-tabs" style={{ '--n': tabs.length } as CSSProperties}>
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
          <ProfileTab profile={profile} own={own} onPatch={onPatch} onUpdate={onUpdate} onRemove={onRemove}
            onPick={() => setPicking(true)} onUse={team => onUseTeam(team.text, team.choice, profile.name)} onNote={onNote} />
        ) : (
          <div className="tr-empty" role="alert">
            <span className="ill dim" aria-hidden="true"><Sprite species="Eevee" size={112} /></span>
            <h2>{t('trainer.downTitle')}</h2>
            <p>{t('trainer.downText')}</p>
            <div className="row"><button type="button" className="tr-btn" onClick={onRetry}><Icon name="sync" />{t('trainer.retry')}</button></div>
          </div>
        ))}
        {shownTab === 'published' && (
          <div className="tr-empty">
            <span className="ill dim" aria-hidden="true"><Sprite species="Eevee" size={112} /></span>
            <h2>{t('trainer.pubEmpty')}</h2>
            <p>{own ? t('trainer.pubOwn') : t('trainer.pubOther', { name: shown.name })}</p>
          </div>
        )}
        {shownTab === 'settings' && (
          <SettingsTab profile={profile} name={shown.name} onPatch={onPatch} onChangeImage={chooseFile} onRemoveImage={removeImage} onSignIn={onSignIn} />
        )}
      </div>
      {own && (
        <input ref={fileInput} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1}
          onChange={e => { const next = e.target.files?.[0]; e.target.value = ''; if (next) setFile(next); }} />
      )}
      {file && <ImageCrop key={`${file.name}-${file.lastModified}-${file.size}`} file={file} onDone={uploadImage} onOther={chooseFile} onClose={() => setFile(null)} />}
      {picking && <PickTeamDialog taken={shown.showcase} onPick={onPicked} onClose={() => setPicking(false)} />}
    </div>
  );
}
