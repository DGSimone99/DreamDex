import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { COMMUNITY_LIMITS, type CommunityFormat, type CommunitySort, type PublishedTeam } from '../../shared/community';
import type { SignIn } from '../account/AuthDialog';
import type { Wanted } from '../account/back';
import { useAccount } from '../account/store';
import { useSourceData } from '../app/useEngineData';
import { formatOf, type Format } from '../engine/format';
import { monKey } from '../engine/monKey';
import type { TeamSet } from '../engine/sets';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import type { ComboOption } from '../ui/Combobox';
import { useTrainerRoute } from '../trainer/route';
import { EmptyState } from '../ui/EmptyState';
import { Icon } from '../ui/icons';
import { tabStep } from '../ui/tabStep';
import { DETAIL_SHEET, useBackClose } from '../ui/useBackClose';
import { useMediaQuery } from '../ui/useMediaQuery';
import { useLeavingSheet } from '../ui/useSheet';
import { communityApi } from './api';
import { CommunityBar, PHONE } from './CommunityBar';
import { communityFormat, cupEntries, entryName, hasMons, hasName, trainerEntry, type Entry } from './entries';
import { closeTeamLink } from './route';
import { monOptions, toMon, type SearchMon } from './searchMons';
import { TeamSheet } from './TeamSheet';
import { useTeamActions, type Note } from './teamActions';
import { useCommunity } from './useCommunity';
import { isGone, useLike } from './useLike';
import { useLinkedTeam } from './useLinkedTeam';
import { useMore } from './useMore';
import { useSpin } from './useSpin';
import { useTeamCards } from './useTeamCards';
import { useTeamDialogs, type DialogSource } from './useTeamDialogs';
import { useWanted } from './useWanted';

type Section = 'trainer' | 'cup';
/** Aprire la Community da un'altra parte del sito (Completa team): la sezione e i Pokémon da cercare. */
export interface CommunityRequest { section: Section; mons: string[]; nonce: number }

const SORTS: Record<Section, { value: CommunitySort; label: MessageKey }[]> = {
  trainer: [
    { value: 'recent', label: 'community.sort.recent' },
    { value: 'liked', label: 'community.sort.liked' },
    { value: 'vote', label: 'community.sort.vote' },
    { value: 'similar', label: 'community.sort.similar' },
  ],
  cup: [
    { value: 'recent', label: 'community.sort.smogon' },
    { value: 'vote', label: 'community.sort.vote' },
    { value: 'similar', label: 'community.sort.similar' },
  ],
};
const SECTIONS: { id: Section; icon: 'users' | 'trophy' }[] = [{ id: 'trainer', icon: 'users' }, { id: 'cup', icon: 'trophy' }];
/** Quanto si aspetta il server per scegliere da soli fra Trainer e Torneo; poi si apre Torneo, che c'è già. */
const DECIDE_MS = 1500;

/**
 * La Community: i team dei Trainer (dal server) e quelli da torneo (dai dati del sito), a carte grandi con la Sala d'Onore o
 * piccole. Su computer tutto sta sulla carta (i set nel fumetto di ogni Pokémon, i pulsanti, il menu ⋯); su telefono e tablet
 * la carta apre il dettaglio. Il formato qui è solo di questa pagina: parte da quello in uso e non
 * cambia quello del team.
 */
export function CommunityTab({ active, team, format: siteFormat, data, loadSource, inUse, onBuild, request, wanted, onWanted, onUse, onNote, onSignIn }: {
  /** La sezione è quella aperta (se no resta montata, nascosta). */
  active: boolean;
  team: TeamSet[];
  format: Format;
  request?: CommunityRequest | null;
  onUse: (entry: Entry) => void;
  onNote: Note;
  onSignIn: SignIn;
  /** Quello che si voleva fare prima di entrare; `onWanted`: preso in carico. */
  wanted: Wanted | null; onWanted: () => void;
} & DialogSource) {
  const t = useT();
  const { phase, user } = useAccount();
  // Il formato scelto qui vale finché non cambia quello del sito
  const base = communityFormat(siteFormat.formatId);
  const [picked, setPicked] = useState<{ base: CommunityFormat; format: CommunityFormat }>({ base, format: base });
  const format = picked.base === base ? picked.format : base;
  const setFormat = (next: CommunityFormat) => setPicked({ base, format: next });
  const [mons, setMonsState] = useState<SearchMon[]>([]);
  const found = useMemo(() => mons.map(m => m.key), [mons]);
  const [sort, setSort] = useState<CommunitySort>('recent');
  const [min, setMin] = useState(0);
  // "Nessuno ha tutti i tuoi Pokémon: ecco i più simili", finché non si cerca altro
  const [relaxed, setRelaxed] = useState(false);
  const [name, setNameState] = useState('');
  const setSearch = (nextMons: SearchMon[], nextName: string) => { setMonsState(nextMons); setNameState(nextName); setRelaxed(false); setKept(null); };
  // Il team aperto resta aperto anche se la lista si rilegge senza di lui (era più in basso); cercando altro no
  const [openId, setOpenId] = useState<string | null>(null);
  const [kept, setKept] = useState<Entry | null>(null);

  const linked = useLinkedTeam();
  const mine = useMemo(() => [...new Set(team.map(monKey))], [team]);
  const similar = sort === 'similar';
  const published = useCommunity({ format, mons: found, name, min, sort, ...(similar ? { team: mine } : {}) });

  // Trainer o Torneo: aprendo la pagina decide quanti team ci sono nel formato, poi si resta dove si è
  const [section, setSection] = useState<Section | null>(null);
  const { state, total } = published;
  useEffect(() => {
    if (section) return;
    if (state === 'loading') {
      const timer = setTimeout(() => setSection('cup'), DECIDE_MS);
      return () => clearTimeout(timer);
    }
    setSection(state === 'ready' && total >= COMMUNITY_LIMITS.torneoUntil ? 'trainer' : 'cup');
  }, [section, state, total]);

  const { loaded, loading: cupLoading } = useSourceData(data, useMemo(() => formatOf(format), [format]), loadSource);
  const cup = useMemo(() => cupEntries(loaded.tournamentTeams ?? [], format), [loaded.tournamentTeams, format]);
  const cupFound = useMemo(() => cup.filter(entry => hasMons(entry.team, found) && hasName(entryName(entry, t), name) && (entry.vote?.overall ?? 0) >= min), [cup, found, name, min, t]);

  // Chi arriva da Completa team: i team con tutti i suoi Pokémon, o i più simili se non ce n'è
  const [wish, setWish] = useState<string[] | null>(null);
  const [answered, setAnswered] = useState(0);
  if (request && request.nonce !== answered) {
    setAnswered(request.nonce);
    setSection(request.section);
    setSort('similar'); setWish(request.mons); setNameState(''); setMin(0); setKept(null); if (format !== base) setFormat(base);
  }
  useEffect(() => {
    if (!wish || cupLoading) return;
    const some = cup.some(entry => hasMons(entry.team, wish));
    setMonsState(some ? wish.map(toMon) : []);
    setRelaxed(!some);
    setWish(null);
  }, [wish, cup, cupLoading]);

  // Un link apre il suo team fra quelli dei Trainer, nel suo formato
  const [mon, setMon] = useState(0);
  const linkedTeam = linked.team;
  const linkedCode = linkedTeam?.code;
  useEffect(() => {
    if (!linkedTeam) return;
    setSection('trainer');
    setFormat(linkedTeam.format);
    setOpenId(linkedTeam.code);
    setMon(0);
  }, [linkedCode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pokémon da cercare: quelli dei team da torneo e, fra i Trainer, tutti quelli del formato
  const options = useMemo<ComboOption[]>(() => {
    const keys = new Set(cup.flatMap(entry => entry.team.map(monKey)));
    if (section === 'trainer') for (const name of Object.keys(loaded.stats?.pokemon ?? {})) keys.add(monKey({ species: name, item: '' }));
    return monOptions(keys);
  }, [cup, section, loaded.stats]);

  /** Quanti Pokémon ha in comune col mio team. */
  const sharedWith = useCallback((entry: Entry) => entry.team.filter(set => mine.includes(monKey(set))).length, [mine]);
  const shown = useMemo(() => {
    if (section !== 'cup') return published.teams.map(trainerEntry); // già in ordine dal server
    const by = similar ? sharedWith : sort === 'vote' ? (entry: Entry) => entry.vote?.overall ?? -1 : null;
    return by ? [...cupFound].sort((a, b) => by(b) - by(a)) : cupFound;
  }, [section, cupFound, published.teams, similar, sort, sharedWith]);

  // Il team aperto e il suo Pokémon: quello del link, quello scelto, o il primo della lista
  const linkedEntry = linkedTeam ? trainerEntry(linkedTeam) : null;
  const current = linked.kind === 'loading' ? undefined
    : linkedEntry ? shown.find(entry => entry.id === linkedEntry.id) ?? linkedEntry
    : shown.find(entry => entry.id === openId) ?? kept ?? shown[0];
  const at = current && (current.id === openId || linkedEntry) ? Math.min(mon, current.team.length - 1) : 0;
  const centre = useSpin(at, current?.team.length || 1, current?.id);
  // Telefono e tablet: una colonna di carte grandi, il team si apre sopra come il dettaglio della lista Pokémon. Arrivando da
  // un link è già aperto, e chiuderlo toglie il team dall'indirizzo. Con la pagina di un Trainer davanti aspetta
  const small = useMediaQuery(DETAIL_SHEET);
  const phone = useMediaQuery(PHONE);
  const sheet = useLeavingSheet<true>();
  const closeListSheet = useBackClose(sheet.value !== null, sheet.close, DETAIL_SHEET);
  const closeSheet = linkedEntry ? closeTeamLink : closeListSheet;
  const covered = useTrainerRoute() !== null;
  const sheetOpen = small && !covered && active && !!current && (linkedEntry !== null || sheet.value !== null);
  const dropSheet = useRef(sheet.drop);
  dropSheet.current = sheet.drop;
  useEffect(() => { if (!active) dropSheet.current(); }, [active]);
  const openTeam = (entry: Entry, index: number) => {
    if (linkedEntry && entry.id !== linkedEntry.id) closeTeamLink();
    setOpenId(entry.id);
    setKept(entry);
    setMon(index);
  };

  // Computer: il team del link sta per primo; quello appena modificato, se la lista non lo ha (era più in basso), pure
  const pinned = small ? null : linkedEntry ? current ?? null : kept && !shown.some(entry => entry.id === kept.id) ? kept : null;
  const rows = pinned ? [pinned, ...shown.filter(entry => entry.id !== pinned.id)] : shown;
  const actions = useTeamActions(onNote);

  const patch = (next: PublishedTeam) => {
    published.patch(next);
    linked.patch(next);
    setKept(now => (now?.id === next.code ? trainerEntry(next) : now));
  };
  /** Un team che non c'è più: via dalla lista e, se era aperto, si chiude. */
  const drop = (code: string) => {
    if (current?.id === code) { sheet.drop(); setKept(null); }
    published.drop(code);
    linked.drop(code);
  };
  // Entrando o uscendo dall'account cambia anche il team aperto (mi piace, proprio o no)
  const keptCode = kept?.published?.code;
  const reread = useRef<() => void>(() => undefined);
  reread.current = () => {
    if (keptCode) communityApi.get(keptCode).then(patch, (error: unknown) => { if (isGone(error)) drop(keptCode); });
  };
  const viewer = useRef(user?.id);
  useEffect(() => {
    if (viewer.current === user?.id) return;
    viewer.current = user?.id;
    reread.current();
  }, [user?.id]);
  const signedIn = phase === 'in';
  // Fuori dall'account si chiede l'accesso dicendo perché; una volta entrati riparte quello che si voleva fare (useWanted)
  const like = useLike({ patch, drop, onSignIn: ({ code }) => onSignIn({ kind: 'like', code }), onNote });
  const dialogs = useTeamDialogs({
    data, loadSource, inUse, onBuild, onNote, onPatch: patch, onSignIn,
    onSaved: (next, added) => {
      closeTeamLink();
      if (added) { setSearch([], ''); setMin(0); setSort('recent'); }
      setSection('trainer');
      setFormat(next.format);
      setOpenId(next.code);
      setKept(trainerEntry(next));
      setMon(0);
      patch(next);
      published.reload();
      published.tellOthers();
    },
    onDrop: (code, removed) => { drop(code); published.tellOthers(); if (removed) closeTeamLink(); },
  });
  useWanted({
    wanted, onTaken: onWanted, onNote, onPublish: () => dialogs.open({ kind: 'publish' }), onLike: like, onReport: team => dialogs.open({ kind: 'report', team }), onEdit: team => dialogs.open({ kind: 'edit', team }),
  });
  const publish = () => (signedIn ? dialogs.open({ kind: 'publish' }) : onSignIn({ kind: 'publish' }));
  const more = useMore(section === 'trainer' ? published : null);

  const changeSection = (next: Section) => { closeTeamLink(); setSection(next); setRelaxed(false); setKept(null); };
  const onTabKey = (e: KeyboardEvent) => {
    const next = tabStep(e.key, SECTIONS.findIndex(s => s.id === section), SECTIONS.length);
    if (next === null) return;
    e.preventDefault();
    changeSection(SECTIONS[next].id);
    document.getElementById(`com-tab-${SECTIONS[next].id}`)?.focus();
  };

  // Su computer cercare altro lascia il team del link (sul telefono è un foglio, si chiude da sé)
  const search = (nextMons: SearchMon[], nextName: string) => { if (!small) closeTeamLink(); setSearch(nextMons, nextName); };
  const clear = () => { search([], ''); setMin(0); };
  const reset = <button type="button" className="tr-btn soft" onClick={clear}>{t('filters.reset')}</button>;
  const retry = (again: () => void) => <button type="button" className="tr-btn" onClick={again}><Icon name="sync" />{t('trainer.retry')}</button>;
  const publishButton = <button type="button" className="tr-btn soft com-publish" aria-label={phone ? t('community.publish') : undefined} onClick={publish}><Icon name="upload" />{t(phone ? 'community.publishDo' : 'community.publish')}</button>;
  const seeCup = <button type="button" className="tr-btn soft" onClick={() => changeSection('cup')}><Icon name="trophy" />{t('community.seeCup')}</button>;
  const cards = useTeamCards({
    small, place: 'community', entries: rows, found, actions, onUse, onOpen: entry => { openTeam(entry, 0); sheet.open(true); }, onLike: team => void like(team),
    menuOf: dialogs.items,
  });
  const waiting = section === null || linked.kind === 'loading' || (section === 'cup' ? cupLoading : published.state === 'loading');
  const lost = linked.kind === 'notFound' || linked.kind === 'down';
  const empty = (title: MessageKey, text?: MessageKey, buttons?: ReactNode) =>
    <EmptyState species="Ditto" heading="h3" className="com-empty" title={t(title)} text={text && t(text)}>{buttons}</EmptyState>;
  const others = <button type="button" className="tr-btn soft" onClick={closeTeamLink}>{t('community.seeOthers')}</button>;
  let list: ReactNode;
  if (linked.kind === 'notFound') list = empty('community.notFound', 'community.notFoundText', others);
  else if (linked.kind === 'down') list = empty('community.down', 'community.downText', <>{retry(linked.reload)}{others}</>);
  else if (waiting) list = <p className="tr-loading">{t('community.loading')}</p>;
  else if (section === 'trainer' && published.state === 'down' && !pinned) list = empty('community.down', 'community.downText', <>{retry(published.reload)}{seeCup}</>);
  else if (!rows.length) {
    list = mons.length || name || min ? empty('community.noMatch', 'community.noMatchText', reset)
      : section === 'cup' ? empty('fill.tournamentNone')
      : empty('community.none', 'community.noneText', <>{publishButton}{seeCup}</>);
  } else {
    list = (
      <ul className={`${cards.list}${section === 'trainer' && !published.fresh ? ' stale' : ''}`}>
        {rows.map(entry => {
          const isCurrent = entry.id === (small ? current : pinned)?.id;
          // Sul telefono la prima carta non è "scelta" finché non la si apre
          const selected = isCurrent && (!small || entry.id === openId || linkedEntry !== null);
          return cards.card(entry, { selected, centre: isCurrent ? centre : 0, note: similar ? t('community.shared', { n: sharedWith(entry) }) : undefined });
        })}
        {more}
      </ul>
    );
  }
  const open = current?.published;

  return (
    <section className="com-page" aria-label={t('tabs.community')}>
      <h2 className="visually-hidden">{t('tabs.community')}</h2>
      <div className="com-top">
        <div className="analysis-tabs tr-tabs" style={{ '--n': SECTIONS.length } as CSSProperties}>
          <div role="tablist" aria-label={t('community.sections')} onKeyDown={onTabKey}>
            {SECTIONS.map(({ id, icon }) => {
              const count = id === 'cup' ? (cupLoading ? null : cupFound.length) : published.state === 'ready' ? published.total : null;
              return (
                <button key={id} type="button" role="tab" id={`com-tab-${id}`} aria-controls="com-panel" aria-selected={section === id}
                  tabIndex={section === id || (!section && id === 'trainer') ? 0 : -1} onClick={() => changeSection(id)}>
                  <span className="tab-icon" aria-hidden="true"><Icon name={icon} /></span>
                  <span className="tab-name">{t(`community.section.${id}`)}</span>
                  <span className="tab-short" aria-hidden="true">{t(`community.section.${id}`)}</span>
                  {count !== null && <span className="tab-count">{count}</span>}
                </button>
              );
            })}
          </div>
        </div>
        {publishButton}
      </div>
      <CommunityBar mons={mons} onMons={next => search(next, name)} name={name} onName={next => search(mons, next)} onReset={clear} options={options}
        format={format} onFormat={next => { closeTeamLink(); setFormat(next ?? base); setRelaxed(false); setKept(null); }}
        sort={SORTS[section ?? 'cup'].some(s => s.value === sort) ? sort : 'recent'} onSort={next => { setSort(next); setKept(null); }} sorts={SORTS[section ?? 'cup']}
        min={min} onMin={next => { setMin(next); setKept(null); }} home={base} total={section === 'trainer' ? published.total : shown.length} {...cards.bar} />
      {relaxed && section === 'cup' && shown.length > 0 && <p className="fill-note com-relaxed" role="status">{t('community.relaxed')}</p>}
      <p className="visually-hidden" aria-live="polite">{waiting ? '' : t(shown.length === 1 ? 'community.countOne' : 'community.count', { n: section === 'trainer' ? published.total : shown.length })}</p>
      <div className={`com-body${small ? '' : ' cards'}`} id="com-panel" role="tabpanel" aria-labelledby={`com-tab-${section ?? 'trainer'}`}>
        {list}
        {cards.tip}
        {sheetOpen && !waiting && !lost && (
          <TeamSheet closing={sheet.closing} onClose={closeSheet} back="community.all" entry={current} mon={at} onMon={i => openTeam(current, i)} onUse={() => onUse(current)} onNote={onNote}
            {...(open && dialogs.sheet(open, () => void like(open)))} />
        )}
      </div>
      {dialogs.node}
    </section>
  );
}
