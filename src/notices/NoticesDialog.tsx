import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { Notice } from '../../shared/notices';
import { openTeamFromWindow } from '../community/route';
import { ago } from '../i18n/ago';
import { useLang, useT } from '../i18n/react';
import { EmptyState } from '../ui/EmptyState';
import { Icon, type IconName } from '../ui/icons';
import { ModalShell } from '../ui/ModalShell';
import { tabStep } from '../ui/tabStep';
import { useEscape } from '../ui/useEscape';
import { NEWS } from './news';
import type { Notices } from './useNotices';

type Section = 'mine' | 'news';
const ICON: Record<Notice['kind'], IconName> = { like: 'heart', hidden: 'eyeOff', restored: 'check', removed: 'trash' };

/** La finestra della campanella: Per te (mi piace e decisioni sui propri team) e Novità (gli aggiornamenti del sito). */
export function NoticesDialog({ box, onSignIn, onClose }: { box: Notices; onSignIn: () => void; onClose: () => void }) {
  const t = useT();
  const titleId = useId();
  const close = useRef<HTMLButtonElement>(null);
  const tabs = useRef<Partial<Record<Section, HTMLButtonElement | null>>>({});
  // Si apre dove c'è qualcosa da leggere; altrimenti su Per te con l'account, su Novità senza
  const [section, setSection] = useState<Section>(() => (box.unread ? 'mine' : box.unreadNews || !box.signedIn ? 'news' : 'mine'));
  // Aprendo una sezione i suoi avvisi diventano letti; il segno "nuovo" resta finché la finestra è aperta
  const [newsBefore] = useState(box.newsSeen);
  const { load, readMine, readNews } = box;
  useEffect(() => { close.current?.focus(); }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (section === 'mine') readMine(); else readNews(); }, [section, readMine, readNews]);
  useEscape(onClose);

  const sections: { id: Section; label: string; unread: number }[] = [
    { id: 'mine', label: t('notices.mine'), unread: box.unread },
    { id: 'news', label: t('notices.news'), unread: box.unreadNews },
  ];
  const onKey = (e: KeyboardEvent, at: number) => {
    const next = tabStep(e.key, at, sections.length);
    if (next === null) return;
    e.preventDefault();
    setSection(sections[next].id);
    tabs.current[sections[next].id]?.focus();
  };
  return (
    <ModalShell className="notices-dialog" titleId={titleId} title={t('notices.title')} closeLabel={t('settings.close')} onClose={onClose} closeRef={close}>
      <div className="segmented notices-tabs" role="tablist" aria-label={t('notices.title')}>
        {sections.map((s, i) => (
          <button key={s.id} ref={el => { tabs.current[s.id] = el; }} type="button" role="tab" id={`${titleId}-${s.id}`} aria-controls={`${titleId}-panel`}
            aria-selected={section === s.id} tabIndex={section === s.id ? 0 : -1} onClick={() => setSection(s.id)} onKeyDown={e => onKey(e, i)}>
            {s.label}{s.unread > 0 && <span className="tab-count info">{s.unread}</span>}
          </button>
        ))}
      </div>
      <div className="notices-body" role="tabpanel" id={`${titleId}-panel`} aria-labelledby={`${titleId}-${section}`} tabIndex={0}>
        {section === 'mine' ? <Mine box={box} onSignIn={onSignIn} onClose={onClose} /> : <NewsList before={newsBefore} />}
      </div>
    </ModalShell>
  );
}

const Fresh = () => { const t = useT(); return <span className="notices-dot"><span className="visually-hidden">{t('notices.fresh')}</span></span>; };

function Mine({ box, onSignIn, onClose }: { box: Notices; onSignIn: () => void; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  if (box.checking) return <p className="tr-loading">{t('notices.loading')}</p>;
  if (!box.signedIn) return (
    <EmptyState heading="h3" title={t('notices.out')} text={t('notices.outText')}>
      <button type="button" className="tr-btn soft" onClick={onSignIn}><Icon name="user" />{t('account.signIn')}</button>
    </EmptyState>
  );
  if (!box.notices) return box.failed ? (
    <EmptyState heading="h3" alert title={t('notices.down')}>
      <button type="button" className="tr-btn" onClick={box.load}><Icon name="sync" />{t('trainer.retry')}</button>
    </EmptyState>
  ) : <p className="tr-loading">{t('notices.loading')}</p>;
  if (!box.notices.length) return <EmptyState heading="h3" title={t('notices.empty')} text={t('notices.emptyText')} />;
  const say = (notice: Notice): string => {
    const { name } = notice;
    if (notice.kind !== 'like') return t(`notices.${notice.kind}`, { name });
    const others = notice.count - 1;
    return t(others === 0 ? 'notices.like' : others === 1 ? 'notices.likeTwo' : 'notices.likeMany', { name, from: notice.from, n: others });
  };
  const open = (code: string) => { openTeamFromWindow(code); onClose(); };
  return (
    <ul className="notices-list">
      {box.notices.map(notice => {
        const row = <>
          <Icon name={ICON[notice.kind]} />
          <span className="notices-text">{say(notice)}<small>{ago(lang, notice.at)}</small></span>
          {notice.fresh && <Fresh />}
        </>;
        return (
          <li key={`${notice.kind}-${notice.code}`} className={`notices-${notice.kind}`}>
            {notice.kind === 'removed' ? <div className="notices-row">{row}</div>
              : <button type="button" className="notices-row" onClick={() => open(notice.code)}>{row}</button>}
          </li>
        );
      })}
    </ul>
  );
}

function NewsList({ before }: { before: string }) {
  const lang = useLang();
  const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="notices-news">
      {NEWS.map(news => (
        <article key={news.date}>
          <h4>{news.title[lang]}{news.date > before && <Fresh />}</h4>
          <time dateTime={news.date}>{day.format(new Date(news.date))}</time>
          <ul>{news.points[lang].map(point => <li key={point}>{point}</li>)}</ul>
        </article>
      ))}
    </div>
  );
}
