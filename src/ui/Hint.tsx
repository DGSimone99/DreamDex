import { cloneElement, useState, type ReactElement } from 'react';

interface Props {
  /** Cosa fa il controllo, in parole: il fumetto lo mostra sotto il mouse e col fuoco da tastiera. */
  label: string;
  /** Fumetto "fatto" (es. Copiato): verde, letto subito dai lettori di schermo. */
  done?: string;
  /** Il fumetto si allinea al bordo destro del controllo (per i controlli vicino al bordo della finestra). */
  end?: boolean;
  /** Il controllo: un solo pulsante o link, con il suo nome accessibile. */
  children: ReactElement<Record<string, unknown>>;
}

/**
 * Fumetto dei controlli con sola icona (lo stesso di Esporta e Svuota nella barra del team): appare sotto il mouse e
 * col fuoco da tastiera, al posto del tooltip del browser. Il nome resta quello del controllo.
 */
export function Hint({ label, done, end = false, children }: Props) {
  const [shown, setShown] = useState(false);
  const own = children.props as Record<string, ((e: unknown) => void) | undefined>;
  const on = (key: string, value: boolean) => (e: unknown) => { setShown(value); own[key]?.(e); };
  const trigger = cloneElement(children, {
    onFocus: on('onFocus', true),
    onBlur: on('onBlur', false),
  });
  return (
    // Il mouse si ascolta sul contenitore: anche un pulsante disattivato (es. Salva con 5 set già salvati) mostra il fumetto
    <span className={`hint-wrap${end ? ' end' : ''}`}
      onPointerEnter={() => setShown(true)} onPointerLeave={() => setShown(false)}
      // Esc nasconde il fumetto (e continua: nell'editor chiude anche l'editor, come sempre)
      onKeyDown={e => { if (e.key === 'Escape') setShown(false); }}>
      {trigger}
      {done ? (
        <span className="hint-bubble done" role="status">{done}</span>
      ) : (
        <span className="hint-bubble" hidden={!shown}>{label}</span>
      )}
    </span>
  );
}
