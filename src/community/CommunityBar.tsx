import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { COMMUNITY_FORMATS, COMMUNITY_LIMITS, type CommunityFormat, type CommunitySort } from '../../shared/community';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import type { TeamCards } from '../storage';
import { Combobox, type ComboOption } from '../ui/Combobox';
import { Icon } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { hint } from '../ui/MoveTip';
import { useEscape } from '../ui/useEscape';
import { useMediaQuery } from '../ui/useMediaQuery';
import { useSearchKey } from '../ui/useSearchKey';
import type { SearchMon } from './searchMons';

interface BarProps {
  mons: SearchMon[]; onMons: (mons: SearchMon[]) => void;
  /** Pezzo del nome del team ('' = qualsiasi). */
  name: string; onName: (name: string) => void;
  /** Pulisce ricerca e voto minimo. */
  onReset: () => void;
  /** I Pokémon che si possono cercare: value = chiave, label = nome. */
  options: ComboOption[];
  /** null = tutti (solo con `anyFormat`). */
  format: CommunityFormat | null; onFormat: (format: CommunityFormat | null) => void;
  anyFormat?: boolean;
  sort: CommunitySort; onSort: (sort: CommunitySort) => void;
  sorts: { value: CommunitySort; label: MessageKey }[];
  min: number; onMin: (min: number) => void;
  /** Il formato di partenza: un altro conta come filtro. */
  home: CommunityFormat | null;
  /** Quanti team restano, per la finestra dei filtri. */
  total: number;
  /** Carte grandi o piccole (solo sul computer). */
  cards?: TeamCards; onCards?: (cards: TeamCards) => void;
}

/** Telefono: formato, voto minimo e ordine stanno nella finestra Filtri, così i team si vedono subito. */
export const PHONE = '(max-width: 759px)';

/** Dove la scritta intera della ricerca non ci sta: telefoni stretti e finestre da computer appena sopra il tablet. */
const TIGHT = '(max-width: 374px), (min-width: 1100px) and (max-width: 1239px)';

/** Dove ci sta anche il tasto della ricerca. */
const ROOMY = '(min-width: 1600px)';

const MIN_TOP = 95;
/** Davanti al testo da cercare nel nome: le chiavi dei Pokémon sono solo lettere e numeri. */
const TEXT = '?';

/** I filtri della Community e dei team pubblicati di un Trainer: Pokémon e nome cercati, formato, voto minimo, ordine e carte grandi o piccole. */
export function CommunityBar({ mons, onMons, name, onName, onReset, options, format, onFormat, anyFormat = false, sort, onSort, sorts, min, onMin, home, total, cards, onCards }: BarProps) {
  const t = useT();
  const full = mons.length >= COMMUNITY_LIMITS.searchMons;
  const pick = (key: string) => {
    if (key.startsWith(TEXT)) { onName(key.slice(TEXT.length).slice(0, COMMUNITY_LIMITS.name)); return; }
    const option = options.find(o => o.value === key);
    if (option && !full && !mons.some(m => m.key === key)) onMons([...mons, { key, name: option.label ?? key }]);
  };
  const field = (label: string, control: ReactNode, className = '') =>
    <div className={`com-field${className}`}><span className="rail-label" aria-hidden="true">{label}</span>{control}</div>;
  const phone = useMediaQuery(PHONE);
  const tight = useMediaQuery(TIGHT);
  const roomy = useMediaQuery(ROOMY);
  const [open, setOpen] = useState(false);
  // Tolto un filtro, il fuoco va su quello accanto (o torna alla ricerca), non si perde
  const bar = useRef<HTMLDivElement>(null);
  useSearchKey(bar);
  const chips = useRef<HTMLDivElement>(null);
  const was = useRef(-1);
  const drop = (run: () => void) => { was.current = [...(chips.current?.children ?? [])].indexOf(document.activeElement as Element); run(); };
  useEffect(() => {
    if (was.current < 0) return;
    const left = [...(chips.current?.querySelectorAll<HTMLElement>('.filter-chip') ?? [])];
    (left[Math.min(was.current, left.length - 1)] ?? bar.current?.querySelector('input'))?.focus();
    was.current = -1;
  });
  // Sul telefono il formato non si vede nella barra: se non è quello di partenza lo dice il chip
  const moved = phone && format !== home;
  const active = Number(moved) + Number(min > 0);
  const clearChoices = () => { onMin(0); onFormat(home); };
  const fields = <>
        {field(t('community.format'), <Combobox label={t('community.format')} value={format ?? ''} restricted
          options={[...(anyFormat ? [{ value: '', label: t('community.formatAll') }] : []), ...COMMUNITY_FORMATS.map(id => ({ value: id, label: t(`format.${id}`) }))]}
          onChange={value => onFormat((value || null) as CommunityFormat | null)} />, ' wide')}
        {field(t('community.min'), <>
          <input type="range" className="ev-slider" min={0} max={MIN_TOP} step={5} value={min} aria-label={t('community.min')}
            aria-valuetext={min ? t('community.minFrom', { n: min }) : t('community.minAll')}
            style={{ '--fill': `${min / MIN_TOP * 100}%` } as CSSProperties} onChange={e => onMin(Number(e.target.value))} />
          <output aria-hidden="true">{min ? `${min}+` : t('community.minAll')}</output></>, ' com-min')}
        {field(t('community.sort'), <Combobox label={t('community.sort')} value={sort} restricted menuMinWidth={190}
          options={sorts.map(s => ({ value: s.value, label: t(s.label) }))} onChange={value => onSort(value as CommunitySort)} />)}
  </>;
  return (
    <>
      <div className="lists-bar com-bar" ref={bar}>
        <div className="search-field">
          <Icon name="search" />
          <Combobox label={t('community.search')} value="" options={full ? [] : options.filter(o => !mons.some(m => m.key === o.value))} restricted searchable
            typedOption={text => ({ value: TEXT + text, label: t('community.searchName', { name: text }), icon: <Icon name="search" /> })}
            placeholder={t(tight ? 'community.searchShort' : 'community.searchHint') + (roomy ? ' ( / )' : '')} onChange={pick} />
        </div>
        {phone ? (
          <button type="button" className={`filters-trigger${active ? ' on' : ''}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
            {active === 0 ? t('filters.title') : active === 1 ? t('filters.activeOne') : t('filters.activeMany', { n: active })}
          </button>
        ) : fields}
        {onCards && <div className="segmented com-cards" role="group" aria-label={t('community.cards')}>
          {(['big', 'small'] as const).map(size => (
            <button key={size} type="button" aria-pressed={cards === size} aria-label={t(`community.cards.${size}`)} {...hint(t(`community.cards.${size}`))}
              onClick={() => onCards(size)}><Icon name={size === 'big' ? 'cardsBig' : 'cardsSmall'} /></button>
          ))}
        </div>}
      </div>
      {(mons.length > 0 || name || min > 0 || moved) && (
        <div className="active-filters" ref={chips}>
          {name && <button type="button" className="filter-chip" aria-label={t('filters.removeChip', { name })} onClick={() => drop(() => onName(''))}>
            <span>{t('community.searchName', { name })}</span><Icon name="close" /></button>}
          {mons.map(mon => (
            <button key={mon.key} type="button" className="filter-chip" aria-label={t('filters.removeChip', { name: mon.name })}
              onClick={() => drop(() => onMons(mons.filter(m => m !== mon)))}><span>{mon.name}</span><Icon name="close" /></button>
          ))}
          {min > 0 && <button type="button" className="filter-chip" aria-label={t('filters.removeChip', { name: t('community.minChip', { n: min }) })} onClick={() => drop(() => onMin(0))}>
            <span>{t('community.minChip', { n: min })}</span><Icon name="close" /></button>}
          {moved && format && <button type="button" className="filter-chip" aria-label={t('filters.removeChip', { name: t(`format.${format}`) })} onClick={() => drop(() => onFormat(home))}>
            <span>{t(`format.${format}`)}</span><Icon name="close" /></button>}
          <button type="button" className="link" onClick={() => drop(() => { onReset(); if (moved) onFormat(home); })}>{t('filters.reset')}</button>
        </div>
      )}
      {phone && open && <BarDialog active={active} total={total} onReset={clearChoices} onClose={() => setOpen(false)}>{fields}</BarDialog>}
    </>
  );
}

/** Telefono: formato, voto minimo e ordine a tutto schermo, come i Filtri della lista Pokémon; valgono subito. */
function BarDialog({ active, total, onReset, onClose, children }: { active: number; total: number; onReset: () => void; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEscape(onClose);
  return (
    <ModalShell className="filters-dialog" backdropClassName="filters-backdrop" headClassName="filters-head" titleId={titleId} title={t('filters.title')}
      closeLabel={t('settings.close')} onClose={onClose} closeRef={closeRef}
      headExtra={<button type="button" className="filters-head-reset" disabled={!active} onClick={onReset}><Icon name="undo" /> {t('filters.reset')}</button>}>
      <div className="filters-body com-filters">{children}</div>
      <footer className="filters-foot">
        {total ? <button type="button" className="primary" onClick={onClose}>{t(total === 1 ? 'community.showOne' : 'community.showMany', { n: total })}</button>
          : <><p className="filters-none" role="status">{t('community.noMatch')}</p><button type="button" onClick={onClose}>{t('settings.close')}</button></>}
      </footer>
    </ModalShell>
  );
}
