import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { TrainerProfile } from '../../shared/trainer';
import { TRAINER_LIMITS } from '../../shared/trainer';
import { getSpecies } from '../engine/dex';
import type { MessageKey } from '../i18n';
import { useLang, useT } from '../i18n/react';
import { copyText } from '../ui/clipboard';
import { Icon } from '../ui/icons';
import { typePair } from '../ui/Sprite';
import { Avatar } from './Avatar';

export type Patch = (changes: { bio?: string; mons?: string[]; format?: unknown }) => Promise<boolean>;

/** "dicembre 2026" / "December 2026": il mese in cui l'account è nato. */
export const sinceLabel = (since: number, lang: string) =>
  new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(new Date(since));

/**
 * La tessera del Trainer: colori e striscia dai tipi del primo Pokémon preferito (grigia se non ce n'è), l'immagine sulla
 * pedana, nome, da quando è Trainer, la descrizione (solo testo: HTML e link restano scritti), follower in arrivo e Copia link.
 */
export function TrainerHead({ profile, own, offline = false, onPatch, onNote, onUpload, onRemoveImage }: {
  profile: TrainerProfile;
  own: boolean;
  /** Il server non risponde: solo il nome (niente data). */
  offline?: boolean;
  onPatch: Patch;
  onNote: (text: MessageKey, ok: boolean) => void;
  /** La fotocamera (solo sulla propria pagina): Carica un'immagine… */
  onUpload?: () => void;
  /** …e Togli immagine, se c'è. */
  onRemoveImage?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [bio, setBio] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const first = profile.mons[0] ? getSpecies(profile.mons[0]) : null;
  const copyLink = async () => {
    const ok = await copyText(`${location.origin}/trainer/${encodeURIComponent(profile.name)}`);
    onNote(ok ? 'showdown.linkCopied' : 'trainer.copyFailed', ok);
  };
  const saveBio = async () => {
    if (bio === null) return;
    setSaving(true);
    const ok = await onPatch({ bio: bio.trim() });
    setSaving(false);
    if (ok) setBio(null);
  };

  let bioPart;
  if (bio !== null) {
    bioPart = (
      <div className="tr-bio-edit">
        <textarea className="ta" aria-label={t('trainer.bioLabel')} value={bio} maxLength={TRAINER_LIMITS.bio} autoFocus rows={3}
          onChange={e => setBio(e.target.value.slice(0, TRAINER_LIMITS.bio))} />
        <div className="meta">
          <span className="n" aria-live="polite">{t('trainer.bioCount', { n: bio.length, max: TRAINER_LIMITS.bio })}</span>
          <span>{t('trainer.bioLinks')}</span>
          <button type="button" className="tr-btn ghost" onClick={() => setBio(null)}>{t('trainer.cancel')}</button>
          <button type="button" className="tr-btn save" disabled={saving} onClick={saveBio}>{t('trainer.save')}</button>
        </div>
      </div>
    );
  } else if (profile.bio) {
    bioPart = (
      <p className="tr-bio">
        {profile.bio}
        {own && !offline && <button type="button" className="tr-pen" aria-label={t('trainer.bioEdit')} onClick={() => setBio(profile.bio)}><Icon name="edit" /></button>}
      </p>
    );
  } else if (own && !offline) {
    bioPart = <button type="button" className="tr-bio-add" onClick={() => setBio('')}><Icon name="plus" />{t('trainer.bioAdd')}</button>;
  }

  return (
    <header className={`tr-head${first ? '' : ' plain'}`} style={first ? typePair(first.types) : undefined}>
      <div className="tr-stand">
        <Avatar name={profile.name} image={profile.image} size="head" />
        {own && onUpload && <CameraMenu onUpload={onUpload} onRemove={onRemoveImage} />}
      </div>
      <div className="tr-id">
        <h1 className="tr-name">{profile.name}{own && <span className="you">{t('trainer.you')}</span>}</h1>
        {!offline && <p className="tr-since"><span><Icon name="calendar" />{t('trainer.since', { date: sinceLabel(profile.since, lang) })}</span></p>}
      </div>
      {/* Descrizione e follower: sotto il nome sul computer, a tutta larghezza sul telefono */}
      <div className="tr-more">
        {bioPart}
        {!offline && <p className="tr-follow">
          <span><b>0</b>{t('trainer.followers')}</span><i className="dot" aria-hidden="true" />
          <span><b>0</b>{t('trainer.following')}</span>
          <span className="tr-soon"><Icon name="users" />{t('trainer.soon')}</span>
        </p>}
      </div>
      <div className="tr-side">
        <button type="button" className="tr-btn" onClick={copyLink}><Icon name="link" /><span className="lbl">{t('trainer.copyLink')}</span></button>
      </div>
    </header>
  );
}

/** Il menu della fotocamera: Carica un'immagine…, e Togli immagine se c'è (con la nota sull'iniziale). */
function CameraMenu({ onUpload, onRemove }: { onUpload: () => void; onRemove?: () => void }) {
  const t = useT();
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (focus = true) => { setAt(null); if (focus) button.current?.focus(); };
  useEffect(() => {
    if (!at) return;
    menu.current?.querySelector('button')?.focus();
    const onDown = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setAt(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAt(null); button.current?.focus(); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [at]);
  const open = () => {
    const r = button.current!.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(r.left - 8, window.innerWidth - 244)), top: r.bottom + 8 });
  };
  const items = () => [...(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
  };
  return (
    <>
      <button ref={button} type="button" className="tr-cam" aria-label={t('trainer.changeImage')} aria-haspopup="menu" aria-expanded={!!at}
        onClick={() => (at ? close() : open())}><Icon name="camera" /></button>
      {at && createPortal(
        <div ref={menu} className="tr-menu" role="menu" aria-label={t('trainer.imageMenu')} style={at} onKeyDown={onMenuKey}>
          <button type="button" role="menuitem" onClick={() => { close(false); onUpload(); }}><Icon name="upload" />{t('trainer.imageUpload')}</button>
          {onRemove && (
            <>
              <button type="button" role="menuitem" className="danger" onClick={() => { close(); onRemove(); }}><Icon name="trash" />{t('trainer.imageRemoveLong')}</button>
              <small>{t('trainer.imageRemoveNote')}</small>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
