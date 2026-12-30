import type { ReactNode } from 'react';
import { Sprite } from './Sprite';

/** Un riquadro senza niente da mostrare: Eevee (o Ditto, se la cosa cercata non c'è) in ombra, cosa succede e, in `children`, cosa si può fare. */
export function EmptyState({ species = 'Eevee', title, heading: Heading = 'h2', text, alert = false, className, children }: {
  species?: 'Eevee' | 'Ditto'; title: string; heading?: 'h2' | 'h3'; text?: string; alert?: boolean; className?: string; children?: ReactNode;
}) {
  return (
    <div className={`tr-empty${className ? ` ${className}` : ''}`} role={alert ? 'alert' : undefined}>
      <span className="ill dim" aria-hidden="true"><Sprite species={species} size={112} /></span>
      <Heading>{title}</Heading>
      {text && <p>{text}</p>}
      {children && <div className="row">{children}</div>}
    </div>
  );
}
