import { useT } from '../i18n/react';
import { Icon } from './icons';

/** Riprova, quando il server non ha risposto. */
export function RetryButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return <button type="button" className="tr-btn" onClick={onClick}><Icon name="sync" />{t('trainer.retry')}</button>;
}
