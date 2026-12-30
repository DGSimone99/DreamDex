import { useMemo, useState, type ReactNode } from 'react';
import type { CommunityFormat, CommunitySort, PublishedTeam } from '../../shared/community';
import type { SignIn } from '../account/AuthDialog';
import { speciesNames } from '../engine/dex';
import { monKey } from '../engine/monKey';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { EmptyState } from '../ui/EmptyState';
import { Icon } from '../ui/icons';
import { DETAIL_SHEET } from '../ui/useBackClose';
import { useMediaQuery } from '../ui/useMediaQuery';
import type { CommunityQuery } from './api';
import { CommunityBar, PHONE } from './CommunityBar';
import type { MenuItem } from './CardTools';
import { trainerEntry, type Entry } from './entries';
import { openTeamLink } from './route';
import { monOptions, type SearchMon } from './searchMons';
import { useProfileSheet } from './TeamSheet';
import { useTeamActions, type Note } from './teamActions';
import { useCommunity } from './useCommunity';
import { useLike } from './useLike';
import { useMore } from './useMore';
import { useTeamCards } from './useTeamCards';
import type { useTeamDialogs } from './useTeamDialogs';

interface PublishedFilters { mons: SearchMon[]; name: string; format: CommunityFormat | null; min: number; sort: CommunitySort }
const NO_FILTERS: PublishedFilters = { mons: [], name: '', format: null, min: 0, sort: 'recent' };

/**
 * I team di una scheda della pagina di un Trainer (`base`: i suoi, o quelli a cui ho messo mi piace; null = non si chiedono)
 * coi filtri della barra. `count` = quanti sono in tutto, senza filtri (null = ancora non si sa).
 */
export function useShelf(base: CommunityQuery | null) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const { mons, name, format, min, sort } = filters;
  const list = useCommunity(base && { ...base, mons: mons.map(m => m.key), name, min, sort, ...(format ? { format } : {}) });
  const [all, setAll] = useState<number | null>(null);
  const filtered = mons.length > 0 || !!name || !!format || min > 0;
  if (!filtered && list.state === 'ready' && list.fresh && all !== list.total) setAll(list.total);
  // Un mi piace tolto resta a schermo (si può rimettere) ma non si conta più
  const gone = base?.liked ? list.teams.filter(team => !team.liked).length : 0;
  /** Un proprio team è cambiato o è nuovo: si riparte senza filtri, così si vede. */
  const saved = (team: PublishedTeam, added: boolean) => {
    if (added) setFilters(NO_FILTERS);
    list.patch(team);
    list.reload();
    list.tellOthers();
  };
  const drop = (code: string) => { list.drop(code); setAll(n => n && n - 1); list.tellOthers(); };
  return { list, filters, setFilters, saved, drop, all, count: all === null ? null : Math.max(0, all - gone) };
}

const SORTS: { value: CommunitySort; label: MessageKey }[] = [
  { value: 'recent', label: 'community.sort.recent' },
  { value: 'liked', label: 'community.sort.liked' },
  { value: 'vote', label: 'community.sort.vote' },
];

/** I team di una scheda della pagina di un Trainer (pubblicati, mi piace): la barra e le carte della Community, grandi se non si sceglie
 *  altro. Su computer i pulsanti sono sulla carta; su telefono e tablet un tocco apre il team sopra il profilo. */
export function PublishedTeams({ shelf: { list, filters, setFilters: onFilters }, title, dialogs, action, onUse, onSignIn, onNote }: {
  shelf: ReturnType<typeof useShelf>;
  /** Il nome della scheda, per i lettori di schermo. */
  title: string; dialogs: ReturnType<typeof useTeamDialogs>;
  /** Pubblica un team, sul telefono (sugli altri schermi sta nella testata). */
  action?: ReactNode;
  onUse: (entry: Entry) => void; onSignIn: SignIn; onNote: Note;
}) {
  const t = useT();
  const like = useLike({ ...list, onSignIn: ({ code }) => onSignIn({ kind: 'like', code }), onNote });
  const more = useMore(list);
  const options = useMemo(() => monOptions(speciesNames().map(species => monKey({ species, item: '' }))), []);
  const set = (changes: Partial<PublishedFilters>) => onFilters(now => ({ ...now, ...changes }));
  const reset = () => set({ mons: [], name: '', min: 0 });
  const small = useMediaQuery(DETAIL_SHEET);
  const phone = useMediaQuery(PHONE);
  const actions = useTeamActions(onNote);
  const entries = list.teams.map(trainerEntry);
  const see = ({ code }: PublishedTeam): MenuItem => ({ icon: 'users', label: t('community.openIn'), run: () => openTeamLink(code) });
  const sheet = useProfileSheet({
    entries, onUse, onNote, extraOf: ({ published: team }) => (team ? dialogs.sheet(team, () => void like(team), [see(team)]) : {}),
  });
  const cards = useTeamCards({
    small, place: 'trainer', entries, found: filters.mons.map(m => m.key), actions, onUse, onOpen: sheet.open, onLike: team => void like(team),
    menuOf: team => [see(team), ...dialogs.items(team)],
  });
  return (
    <div className={`com-mine${small ? '' : ' cards'}`}>
      <h2 className="visually-hidden">{title}</h2>
      {phone && action}
      <CommunityBar mons={filters.mons} onMons={mons => set({ mons })} name={filters.name} onName={name => set({ name })} onReset={reset}
        options={options} format={filters.format} onFormat={format => set({ format })} anyFormat sort={filters.sort} onSort={sort => set({ sort })} sorts={SORTS}
        min={filters.min} onMin={min => set({ min })} home={null} total={list.total} {...cards.bar} />
      <p className="visually-hidden" aria-live="polite">{list.state === 'ready' ? t(list.total === 1 ? 'community.countOne' : 'community.count', { n: list.total }) : ''}</p>
      {list.state === 'loading' ? <p className="tr-loading">{t('community.loading')}</p>
        : list.state === 'down' ? (
          <EmptyState species="Ditto" title={t('community.down')} text={t('community.downText')}>
            <button type="button" className="tr-btn" onClick={list.reload}><Icon name="sync" />{t('trainer.retry')}</button>
          </EmptyState>
        ) : !entries.length ? (
          <EmptyState species="Ditto" title={t('community.noMatch')} text={t('community.noMatchText')}>
            <button type="button" className="tr-btn soft" onClick={() => onFilters({ ...NO_FILTERS, sort: filters.sort })}>{t('filters.reset')}</button>
          </EmptyState>
        ) : <ul className={`${cards.list}${list.fresh ? '' : ' stale'}`}>{entries.map(entry => cards.card(entry))}{more}</ul>}
      {cards.tip}
      {sheet.node}
    </div>
  );
}
