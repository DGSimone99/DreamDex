import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { TeamProblem } from '../../engine/problems';
import { useT } from '../../i18n/react';
import { tabStep } from '../tabStep';
import { useClickAway } from '../useClickAway';
import { HelpTypes, ProblemIcon, type ProblemLook } from './problemLook';

/**
 * La barra "Problemi" sopra la lista dei candidati (2026-12-27, utente): c'è sempre e ha sempre la stessa altezza, così
 * scegliere un problema non sposta niente. A sinistra la tendina coi problemi del team, dal più grave, ognuno con quanti
 * Pokémon della lista lo risolvono; a destra la spiegazione di quello scelto. Uno alla volta: la lista tiene solo chi lo
 * risolve davvero. `counts` null: si stanno ancora contando.
 */
export function ProblemBar({ problems, looks, value, onChange, counts, total, few, waiting }: {
  problems: TeamProblem[];
  looks: Map<string, ProblemLook>;
  value: string | null;
  onChange: (id: string | null) => void;
  counts: Record<string, number> | null;
  /** Quanti candidati ci sono senza scegliere un problema. */
  total: number;
  /** Team appena iniziato (PROBLEMS_FROM): non c'è ancora un team da giudicare. */
  few: boolean;
  /** I problemi si stanno calcolando. */
  waiting: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useClickAway(target => !!box.current?.contains(target), () => setOpen(false), { active: open, event: 'mousedown' });
  useEffect(() => {
    if (open) box.current?.querySelector<HTMLButtonElement>('.prob-menu [aria-selected="true"]')?.focus();
  }, [open]);
  const look = value ? looks.get(value) : undefined;
  const none = !problems.length;
  const pick = (id: string | null) => { onChange(id); setOpen(false); trigger.current?.focus(); };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>('.prob-menu [role="option"]') ?? [])];
    const next = tabStep(e.key, items.indexOf(document.activeElement as HTMLButtonElement), items.length, { horizontal: false, vertical: true });
    if (next === null) return;
    e.preventDefault();
    items[next]?.focus();
  };
  const name = look ? look.title : waiting ? t('prob.wait') : none && few ? t('prob.early') : none ? t('prob.none') : t(problems.length === 1 ? 'prob.countOne' : 'prob.count', { n: problems.length });
  const text = look ? look.why : waiting ? '' : !none ? t('prob.pick') : few ? t('prob.few') : t('prob.noneText');
  return (
    <div className={`prob-bar${look ? ' has' : ''}`}>
      <div className="prob-pick" ref={box} onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
        <button ref={trigger} type="button" className={`tt-trigger${open ? ' open' : ''}`} aria-haspopup="listbox" aria-expanded={open} disabled={none}
          aria-label={`${t('prob.label')}: ${name}`} onClick={() => setOpen(o => !o)}>
          <span className="tt-label" aria-hidden="true">{t('prob.label')}</span>
          {look && <span className="prob-ico" aria-hidden="true"><ProblemIcon look={look} size={32} /></span>}
          <span className="tt-name">{name}</span>
          {!none && <b className="tt-chev" aria-hidden="true" />}
        </button>
        {open && !none && (
          <div className="tt-menu prob-menu" role="listbox" aria-label={t('prob.label')} onKeyDown={onKey}>
            <button type="button" role="option" aria-selected={!look} className="tt-option" onClick={() => pick(null)}>
              <span className="prob-ico" aria-hidden="true" />
              <span className="tt-option-text"><strong>{t('prob.all')}</strong><small>{t('prob.allNote')}</small></span>
              <span className="prob-n">{total}</span>
            </button>
            {problems.map(({ id }) => {
              const own = looks.get(id)!;
              const n = counts?.[id] ?? 0;
              return (
                <button key={id} type="button" role="option" aria-selected={id === value} className="tt-option" onClick={() => pick(id)}>
                  <span className="prob-ico" aria-hidden="true"><ProblemIcon look={own} /></span>
                  <span className="tt-option-text"><strong>{own.title}</strong><small>{own.note}</small></span>
                  <span className={`prob-n${counts && !n ? ' zero' : ''}`}>
                    <span aria-hidden="true">{counts ? n : '…'}</span>
                    <span className="visually-hidden">{counts ? t(n === 1 ? 'prob.solversOne' : 'prob.solvers', { n }) : t('prob.counting')}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      <p className="prob-why" title={look ? text : undefined}>{text}</p>
      {look && <HelpTypes look={look} />}
      {look && <button type="button" className="prob-clear" onClick={() => onChange(null)}>{t('prob.showAll')}</button>}
    </div>
  );
}
