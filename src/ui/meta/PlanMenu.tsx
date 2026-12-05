import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useT } from '../../i18n/react';
import { supportsPopover, useAnchoredPop } from '../useAnchoredPop';
import { mediaMatches } from '../useMediaQuery';

/** Una scelta della tendina: un piano intero (chi entra prima, o chi la chiude). */
export interface PlanItem {
  key: string;
  /** È il piano mostrato adesso. */
  current: boolean;
  /** Il più conveniente (la stella). */
  best: boolean;
  /** Sprite e nome (o il "?" del membro qualsiasi). */
  who: ReactNode;
  /** Il ruolo, o il modo (Pivot, Chip damage, Sacrificio). */
  tag: ReactNode;
  /** Chi perdi ("Perdi Kingambit"). */
  cost: string;
  /** Chi cambia passo rispetto al piano mostrato ("Toxapex al passo 1"), se qualcuno. */
  moved?: string;
  /** Con quanta vita resta chi la chiude in quel piano ("Resta al 97%"): due piani che perdono lo stesso si distinguono. */
  left?: string;
  /** Il testo per chi legge lo schermo. */
  label: string;
}

/** L'id del "+N" di una tendina: la tendina lo ritrova anche se la carta cambia posto. */
export const plusId = (base: string, which: string) => `${base}-plus-${which}`;

/**
 * Il "+N" sulla carta del piano (2026-12-02, utente, mockup B): sul bordo in alto a destra, apre la tendina delle
 * alternative. La tendina (PlanList) vive fuori dalle carte: se il piano guardato ha più o meno carte, il "+N" cambia
 * posto ma la tendina resta ferma sotto il mouse.
 */
export function PlanPlus({ id, n, title, open, onToggle, wide = false }: {
  id: string; n: number; title: string; open: boolean; onToggle: () => void;
  /** I passi in fila (telefono, tablet, 2026-12-02): una riga larga in fondo alla carta, col titolo della tendina. */
  wide?: boolean;
}) {
  const t = useT();
  return (
    <button id={id} type="button" className={`bt-plus${wide ? ' wide' : ''}${open ? ' open' : ''}`} aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open ? `${id}-list` : undefined} aria-label={t('meta.drop.open', { title, n })} onClick={onToggle}>
      {/* Sul desktop la parola accanto al numero (2026-12-03, critique: "+1" da solo non diceva niente) */}
      {wide ? <><span className="bt-plus-title">{title}</span><span className="bt-plus-n">+{n}</span></> : t(n === 1 ? 'meta.plusMore' : 'meta.plusMoreMany', { n })}
    </button>
  );
}

/** Col dito sotto i 1100 px la tendina è sempre un foglio dal basso (anche col tablet in orizzontale). */
const TOUCH_SHEET = '(pointer: coarse) and (max-width: 1099px)';

/**
 * La tendina delle alternative: una riga per piano, con la stella sul più conveniente. Passarci sopra (o le frecce) fa
 * vedere quel piano subito, coi cambi colorati; il clic lo sceglie. Larga quanto la carta del suo "+N"; sul telefono un
 * foglio dal basso.
 */
export function PlanList({ plus, items, title, peek, onClose, onPeek, onPick }: {
  /** L'id del "+N" che l'ha aperta. */
  plus: string;
  items: PlanItem[]; title: string; peek: string | null;
  onClose: () => void; onPeek: (key: string | null) => void; onPick: (key: string) => void;
}) {
  const t = useT();
  const pop = useRef<HTMLDivElement>(null);
  // La carta del "+N", cercata ogni volta: segue il "+N" anche quando cambia carta
  // (la riga larga dei passi in fila è lei stessa l'ancora: il suo passo è alto quanto i turni)
  const anchor = useRef({ get current() { const b = document.getElementById(plus); return (b?.classList.contains('wide') ? b : b?.closest('li') ?? b) as HTMLElement | null; } }).current;
  const close = (focus: boolean) => { onPeek(null); onClose(); if (focus) document.getElementById(plus)?.focus(); };
  useAnchoredPop(anchor, pop, true, { gap: 6, sheet: mediaMatches(TOUCH_SHEET) ? 'always' : true, onDismiss: () => close(false) });
  // All'apertura il fuoco va sul piano mostrato
  useEffect(() => {
    const list = pop.current?.querySelectorAll<HTMLElement>('[role="option"]');
    list?.[Math.max(0, items.findIndex(it => it.current))]?.focus({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Un clic fuori (non sul suo "+N") la chiude
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (pop.current?.contains(target) || document.getElementById(plus)?.contains(target)) return;
      close(false);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = [...(pop.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const at = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
    if (e.key === 'Tab') { close(false); return; }
    const next = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
    if (next === null) return;
    e.preventDefault();
    list[(next + list.length) % list.length]?.focus();
  };
  return (
    <div ref={pop} id={`${plus}-list`} className="bt-menu" role="listbox" aria-label={title} popover={supportsPopover ? 'manual' : undefined}
      onKeyDown={onKey} onMouseLeave={() => onPeek(null)}>
      <div className="bt-menu-h" aria-hidden="true"><span>{title}</span>{items.some(it => it.best) && <span className="bt-menu-best">{t('meta.menuBest')}</span>}</div>
      {items.map(it => (
        <button key={it.key} type="button" role="option" aria-selected={it.current} aria-label={it.label}
          className={`bt-opt${it.current ? ' cur' : ''}${peek === it.key ? ' peek' : ''}`}
          onMouseEnter={() => onPeek(it.key)} onFocus={() => onPeek(it.key)}
          onClick={() => { onPick(it.key); close(true); }}>
          <span className="bt-opt-star" aria-hidden="true">{it.best ? '★' : ''}</span>
          <span className="bt-opt-main">
            <span className="bt-opt-who">{it.who}</span>
            <span className="bt-opt-sub"><span className="bt-opt-cost">{it.cost}</span>{it.left && <span className="bt-opt-left">{it.left}</span>}{it.moved && <span className="bt-opt-moved">{it.moved}</span>}</span>
          </span>
          <span className="bt-opt-tag">{it.tag}</span>
        </button>
      ))}
    </div>
  );
}
