import { useCallback, useState } from 'react';
import { AccountSection, type AccountEdit } from '../account/AccountSection';
import type { AccountInfo } from '../account/api';
import { EditDialog } from '../account/EditDialogs';

/**
 * La scheda Account della propria pagina: accesso, salvataggio e dati. Immagine e descrizione si cambiano dove si vedono,
 * nella testata (TrainerHead). Col server giù va con quello che il sito sa già.
 */
export function SettingsTab({ onSignIn }: { onSignIn: () => void }) {
  const [edit, setEdit] = useState<AccountEdit | null>(null);
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const closeEdit = useCallback(() => setEdit(null), []);
  return (
    <div className="tr-set">
      <AccountSection onSignIn={onSignIn} onEdit={setEdit} info={info} onInfo={setInfo} />
      {edit && <EditDialog edit={edit} info={info} onInfo={setInfo} onClose={closeEdit} />}
    </div>
  );
}
