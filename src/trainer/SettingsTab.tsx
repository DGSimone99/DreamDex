import { useCallback, useState } from 'react';
import type { TrainerProfile } from '../../shared/trainer';
import { TRAINER_LIMITS } from '../../shared/trainer';
import { AccountSection, type AccountEdit } from '../account/AccountSection';
import type { AccountInfo } from '../account/api';
import { EditDialog } from '../account/EditDialogs';
import { useT } from '../i18n/react';
import { Icon } from '../ui/icons';
import { Avatar } from './Avatar';
import type { Patch } from './TrainerHead';

/**
 * La scheda Impostazioni della propria pagina: a sinistra il profilo pubblico (immagine, descrizione, indirizzo), a destra
 * l'account (le stesse righe di prima). Col server giù (`profile` null) il profilo è spento, l'account va con quello che sa.
 */
export function SettingsTab({ profile, name, onPatch, onChangeImage, onRemoveImage, onSignIn }: {
  profile: TrainerProfile | null;
  name: string;
  onPatch: Patch;
  onChangeImage: () => void;
  onRemoveImage: () => void;
  onSignIn: () => void;
}) {
  const t = useT();
  const [edit, setEdit] = useState<AccountEdit | null>(null);
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [bio, setBio] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const closeEdit = useCallback(() => setEdit(null), []);
  const shownBio = bio ?? profile?.bio ?? '';
  const changed = profile !== null && bio !== null && bio.trim() !== profile.bio;
  const saveBio = async () => {
    setSaving(true);
    if (await onPatch({ bio: shownBio.trim() })) setBio(null);
    setSaving(false);
  };
  const off = profile === null;
  return (
    <div className="tr-set">
      <fieldset className="acc-sec">
        <legend>{t('trainer.pubTitle')}</legend>
        <div className="tr-pub">
          <div className="row">
            <Avatar name={name} image={profile?.image ?? null} size="mini" />
            <div className="lbl">
              <b>{t('trainer.imageLabel')}</b>
              <small>{t('trainer.imageHint')}</small>
              <div className="btns">
                <button type="button" className="tr-btn" disabled={off} onClick={onChangeImage}><Icon name="upload" />{t('trainer.imageChange')}</button>
                {profile?.image && <button type="button" className="tr-btn ghost" onClick={onRemoveImage}>{t('trainer.imageRemove')}</button>}
              </div>
            </div>
          </div>
          <hr />
          <div className="bio-box">
            <label htmlFor="tr-set-bio"><b>{t('trainer.bioLabel')}</b></label>
            <textarea id="tr-set-bio" rows={4} value={shownBio} maxLength={TRAINER_LIMITS.bio} disabled={off}
              onChange={e => setBio(e.target.value.slice(0, TRAINER_LIMITS.bio))} />
            <div className="meta">
              <span>{t('trainer.bioLinks')}</span>
              <span>{t('trainer.bioCount', { n: shownBio.length, max: TRAINER_LIMITS.bio })}</span>
            </div>
            {changed && (
              <div className="bio-acts">
                <button type="button" className="tr-btn ghost" onClick={() => setBio(null)}>{t('trainer.cancel')}</button>
                <button type="button" className="tr-btn soft" disabled={saving} onClick={() => void saveBio()}>{t('trainer.save')}</button>
              </div>
            )}
          </div>
          <hr />
          <p className="see"><Icon name="link" />{t('trainer.yourPage')} <code>dreamdex.dev/trainer/{name}</code></p>
        </div>
      </fieldset>
      <AccountSection onSignIn={onSignIn} onEdit={setEdit} info={info} onInfo={setInfo} />
      {edit && <EditDialog edit={edit} info={info} onInfo={setInfo} onClose={closeEdit} />}
    </div>
  );
}
