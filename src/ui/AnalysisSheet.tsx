import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../i18n/react';
import { Icon } from './icons';
import { ModalLock } from './ModalLock';
import { useEscape } from './useEscape';

/**
 * Il foglio che sale dal basso sul telefono (Offesa, Difesa): il dettaglio di una carta o di una tessera senza lasciare la
 * scheda. È una finestra modale (la pagina sotto inerte, Esc o un tocco fuori la chiude, il fuoco torna alla carta): in
 * testa `lead` (la sprite o il tipo), il titolo, una riga sotto e la ×; poi il contenuto, che scorre se è lungo.
 */
export function AnalysisSheet({ title, sub, lead, onClose, className = '', children, foot, back, nav, nested = false }: {
  title: string; sub?: ReactNode; lead?: ReactNode; onClose: () => void; className?: string; children: ReactNode;
  /** In fondo, fuori dalla parte che scorre (es. "Sistemalo nel Coaching" quando il soggetto è un problema). */
  foot?: ReactNode;
  /** Una pagina (scheda Meta, 2026-12-02): in cima la barra "‹ Torna a…" al posto della × (e niente maniglia). */
  back?: string;
  /** Nella barra di `back`, a destra (es. ‹ › per passare alla minaccia vicina). */
  nav?: ReactNode;
  /** Aperto sopra un altro foglio (Meta › Altre strade): Esc chiude solo questo. */
  nested?: boolean;
}) {
  const t = useT();
  const id = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeButton.current?.focus({ preventScroll: true }); }, []);
  useEscape(onClose, { prevent: true, capture: nested });
  return createPortal(
    <div className="help-backdrop an-sheet-back" onClick={onClose}>
      <ModalLock />
      <section className={`help-dialog an-sheet${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-labelledby={`${id}-title`}
        onClick={e => e.stopPropagation()}>
        {back ? (
          <div className="an-sheet-bar">
            <button ref={closeButton} type="button" className="an-sheet-backbtn" onClick={onClose}><Icon name="prev" /> {back}</button>
            {nav}
          </div>
        ) : <span className="an-sheet-grab" aria-hidden="true" />}
        <header className="an-sheet-head">
          {lead && <span className="an-sheet-lead" aria-hidden="true">{lead}</span>}
          <span className="an-sheet-titles">
            <h3 id={`${id}-title`}>{title}</h3>
            {sub && <span className="an-sheet-sub">{sub}</span>}
          </span>
          {!back && <button ref={closeButton} type="button" className="help-close" aria-label={t('help.close')} onClick={onClose}><Icon name="close" /></button>}
        </header>
        <div className="an-sheet-body">{children}</div>
        {foot && <footer className="an-sheet-foot">{foot}</footer>}
      </section>
    </div>,
    document.body,
  );
}
