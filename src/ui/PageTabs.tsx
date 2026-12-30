import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import { tabStep } from './tabStep';

export interface PageTab<Id extends string> { id: Id; label: string; /** Sul telefono. */ short?: string; icon: IconName; /** Dopo il nome: quanti sono, il lucchetto. */ extra?: ReactNode }

/** Le schede in cima a una pagina (Community, Trainer), come quelle di Analisi. `prefix`: gli id sono `<prefix>-tab-<id>` e `<prefix>-panel`.
 *  `active` null = non si sa ancora: la prima si raggiunge col Tab. */
export function PageTabs<Id extends string>({ prefix, label, tabs, active, onChange, className = '' }: {
  prefix: string; label: string; tabs: PageTab<Id>[]; active: Id | null; onChange: (id: Id) => void; className?: string;
}) {
  const onKey = (e: KeyboardEvent) => {
    const next = tabStep(e.key, tabs.findIndex(tab => tab.id === active), tabs.length);
    if (next === null) return;
    e.preventDefault();
    onChange(tabs[next].id);
    document.getElementById(`${prefix}-tab-${tabs[next].id}`)?.focus();
  };
  return (
    <div className={`analysis-tabs tr-tabs${className}`} style={{ '--n': tabs.length } as CSSProperties}>
      <div role="tablist" aria-label={label} onKeyDown={onKey}>
        {tabs.map(({ id, label: name, short = name, icon, extra }, i) => (
          <button key={id} type="button" role="tab" id={`${prefix}-tab-${id}`} aria-controls={`${prefix}-panel`} aria-selected={active === id}
            tabIndex={active === id || (!active && i === 0) ? 0 : -1} onClick={() => onChange(id)}>
            <span className="tab-icon" aria-hidden="true"><Icon name={icon} /></span>
            <span className="tab-name">{name}</span>
            <span className="tab-short" aria-hidden="true">{short}</span>
            {extra}
          </button>
        ))}
      </div>
    </div>
  );
}
