import { useT } from '../../i18n/react';
import type { AreaContext } from '../AreaDetail';
import { Icon } from '../icons';

/** Il link a testo che porta a come si risolve un problema ("Trova chi lo risolve ›", "Vedi i consigli ›"). */
export function TipsLink({ label, onClick, className = '' }: { label: string; onClick: () => void; className?: string }) {
  return <button type="button" className={`dash-link to-tips${className ? ` ${className}` : ''}`} onClick={onClick}>{label}<Icon name="next" /></button>;
}

/** Il piede di un foglio dal basso di Coverage tipi: il link ai Consigli, solo se il tipo del foglio è un problema dell'area. */
export function SheetTipsLink({ ctx, subject, onClose }: { ctx: AreaContext; subject: string; onClose: () => void }) {
  const t = useT();
  const go = ctx.tipsOf?.(subject);
  return go ? <TipsLink className="an-sheet-tips" label={t('tips.go')} onClick={() => { onClose(); go(); }} /> : null;
}
