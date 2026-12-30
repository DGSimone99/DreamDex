import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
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
import { menuStep } from '../ui/tabStep';

export type Patch = (changes: { bio?: string; mons?: string[] }) => Promise<boolean>;

/** "dicembre 2026" / "December 2026": il mese in cui l'account è nato. */
const sinceLabel = (since: number, lang: string) =>
  new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' }).format(new Date(since));

/**
 * La tessera del Trainer: colori e striscia dai tipi del primo Pokémon preferito (grigia se non ce n'è), l'immagine sulla
 * pedana, nome, da quando è Trainer, la descrizione (solo testo: HTML e link restano scritti), e Copia link.
 */
export function TrainerHead({ profile, own, offline = false, onPatch, onNote, onUpload, publish, onRemoveImage }: {
  profile: TrainerProfile;
  own: boolean;
  /** Il server non risponde: solo il nome (niente data). */
  offline?: boolean;
  onPatch: Patch;
  onNote: (text: MessageKey, ok: boolean) => void;
  /** La fotocamera (solo sulla propria pagina): Carica un'immagine… */
  onUpload?: () => void;
  /** Pubblica un team (solo sulla propria pagina; sul telefono sta nella scheda Team pubblicati). */
  publish?: ReactNode;
  /** …e Togli immagine, se c'è. */
  onRemoveImage?: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const [bio, setBio] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Finita la modifica, il fuoco torna sulla matita (o su "Aggiungi una descrizione")
  const more = useRef<HTMLDivElement>(null);
  const [closed, setClosed] = useState(0);
  // Uscendo con Esc quello che si è scritto resta per la prossima volta; Annulla lo butta
  const kept = useRef<string | null>(null);
  const closeBio = (keep: string | null = null) => { kept.current = keep; setBio(null); setClosed(n => n + 1); };
  const openBio = () => setBio(kept.current ?? profile.bio);
  useEffect(() => { if (closed) more.current?.querySelector<HTMLElement>('.tr-bio .tr-pen, .tr-bio-add')?.focus(); }, [closed]);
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
    if (ok) closeBio();
  };

  // In modifica il riquadro sta sopra la pagina (computer): il testo resta al suo posto, nascosto, e niente sotto si muove
  const hidden = bio !== null || undefined;
  const bioPart = profile.bio ? (
    <p className="tr-bio" aria-hidden={hidden}>
      {profile.bio}
      {own && !offline && <button type="button" className="tr-pen" aria-label={t('trainer.bioEdit')} tabIndex={hidden && -1} onClick={openBio}><Icon name="edit" /></button>}
    </p>
  ) : own && !offline && <button type="button" className="tr-bio-add" aria-hidden={hidden} tabIndex={hidden && -1} onClick={openBio}><Icon name="plus" />{t('trainer.bioAdd')}</button>;
  const bioEdit = bio !== null && (
    <div className="tr-bio-edit">
      <textarea className="ta" aria-label={t('trainer.bioLabel')} value={bio} maxLength={TRAINER_LIMITS.bio} autoFocus rows={3}
        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); closeBio(bio); } }}
        onChange={e => setBio(e.target.value.slice(0, TRAINER_LIMITS.bio))} />
      <div className="meta">
        <span className="n" aria-live="polite">{t('trainer.bioCount', { n: bio.length, max: TRAINER_LIMITS.bio })}</span>
        <span>{t('trainer.bioLinks')}</span>
        <button type="button" className="tr-btn ghost" onClick={() => closeBio()}>{t('trainer.cancel')}</button>
        <button type="button" className="tr-btn save" disabled={saving} onClick={saveBio}>{t('trainer.save')}</button>
      </div>
    </div>
  );

  return (
    <header className={`tr-head${first ? '' : ' plain'}`} style={first ? typePair(first.types) : undefined}>
      <div className="tr-stand">
        <Avatar name={profile.name} image={profile.image} size="head" />
        {own && onUpload && <CameraMenu onUpload={onUpload} onRemove={onRemoveImage} />}
      </div>
      <div className="tr-id">
        <h2 className="tr-name">{profile.name}{own && <span className="you">{t('trainer.you')}</span>}</h2>
        {!offline && <p className="tr-since"><span><Icon name="calendar" />{t('trainer.since', { date: sinceLabel(profile.since, lang) })}</span></p>}
      </div>
      {/* Descrizione: sotto il nome sul computer, a tutta larghezza sul telefono */}
      <div className="tr-more" ref={more}>
        {(bioPart || bioEdit) && <div className={`tr-bio-place${bioEdit ? ' editing' : ''}`}>{bioPart}{bioEdit}</div>}
      </div>
      <div className="tr-side">
        <button type="button" className="tr-btn" onClick={copyLink}><Icon name="link" /><span className="lbl">{t('trainer.copyLink')}</span></button>
        {publish}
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
  const close = () => { setAt(null); button.current?.focus(); };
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
    if (e.key === 'Tab') { close(); return; } // il Tab riparte dalla fotocamera, non dal fondo della pagina
    const list = items();
    const next = menuStep(e.key, list.indexOf(document.activeElement as HTMLButtonElement), list.length);
    if (next === null) return;
    e.preventDefault();
    list[next]?.focus();
  };
  return (
    <>
      <button ref={button} type="button" className="tr-cam" aria-label={t('trainer.changeImage')} aria-haspopup="menu" aria-expanded={!!at}
        onClick={() => (at ? close() : open())}><Icon name="camera" /></button>
      {at && createPortal(
        <div ref={menu} className="tr-menu" role="menu" aria-label={t('trainer.imageMenu')} style={at} onKeyDown={onMenuKey}>
          <button type="button" role="menuitem" onClick={() => { close(); onUpload(); }}><Icon name="upload" />{t('trainer.imageUpload')}</button>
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
