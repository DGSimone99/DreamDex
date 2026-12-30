import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n/react';
import { Icon, type IconName } from '../ui/icons';
import { hint } from '../ui/MoveTip';
import { supportsPopover, useAnchoredPop } from '../ui/useAnchoredPop';
import { useClickAway } from '../ui/useClickAway';
import { useEscape } from '../ui/useEscape';

export interface MenuItem { icon: IconName; label: string; danger?: boolean; run: () => void }

/** Il menu ⋯ di una carta: le cose che si fanno di rado (link, segnala; sul proprio team modifica e togli). */
function CardMenu({ name, items }: { name: string; items: MenuItem[] }) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); button.current?.focus(); };
  useAnchoredPop(button, pop, open, { width: 'content', gap: 6 });
  useClickAway(el => !!pop.current?.contains(el) || !!button.current?.contains(el), () => setOpen(false), { active: open });
  useEscape(close, { active: open, capture: true });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Tab') { close(); return; } // il Tab riparte dal pulsante ⋯, non dal fondo della pagina
    const list = [...pop.current!.querySelectorAll<HTMLElement>('[role=menuitem]')];
    const at = list.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: (at + 1) % list.length, ArrowUp: (at - 1 + list.length) % list.length, Home: 0, End: list.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    list[next].focus();
  };
  const label = t('lists.more', { name });
  return <>
    <button ref={button} type="button" className="tr-pen" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label}
      onClick={() => setOpen(!open)}><Icon name="dots" /></button>
    {open && createPortal(
      <div ref={pop} id={id} className="tr-menu" role="menu" aria-label={label} popover={supportsPopover ? 'manual' : undefined} onKeyDown={onKey}>
        {items.map((item, i) => (
          <button key={item.label} type="button" role="menuitem" autoFocus={i === 0} className={item.danger ? 'danger' : undefined} onClick={() => { close(); item.run(); }}>
            <Icon name={item.icon} />{item.label}
          </button>
        ))}
      </div>, document.body)}
  </>;
}

/** I pulsanti sulla carta (computer): Usa, Salva e Copia come icone, il resto nel menu ⋯ (senza voci non c'è). */
export function CardTools({ name, onUse, onSave, onCopy, menu = [] }: { name: string; onUse: () => void; onSave?: () => void; onCopy: () => void; menu?: MenuItem[] }) {
  const t = useT();
  return (
    <div className="com-acts">
      <button type="button" className="tr-btn pri" aria-description={name} onClick={onUse}>{t('trainer.teamUse')}</button>
      {onSave && <button type="button" className="tr-pen" aria-label={t('saved.save')} aria-description={name} {...hint(t('saved.save'))} onClick={onSave}><Icon name="save" /></button>}
      <button type="button" className="tr-pen" aria-label={t('trainer.teamCopy')} aria-description={name} {...hint(t('trainer.teamCopy'))} onClick={onCopy}><Icon name="copy" /></button>
      {menu.length > 0 && <CardMenu name={name} items={menu} />}
    </div>
  );
}

/** La nota del Trainer sulla carta: due righe, un clic la apre tutta. */
export function CardNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return <button type="button" className={`com-card-note${open ? ' open' : ''}`} aria-expanded={open} onClick={() => setOpen(!open)}><span>{text}</span></button>;
}
