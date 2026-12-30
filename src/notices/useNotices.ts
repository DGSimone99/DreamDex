import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice } from '../../shared/notices';
import { call } from '../account/api';
import { useAccount } from '../account/store';
import { loadNewsSeen, NEWS, saveNewsSeen } from './news';

/** Tornando sulla pagina si chiede di nuovo, ma non più spesso di così. */
const EVERY_MS = 5 * 60_000;

const noticesApi = {
  list: () => call<{ notices: Notice[] }>('/api/me/notices'),
  seen: (at: number) => call<null>('/api/me/notices/seen', { at }, 'PUT'),
};

/** Le notifiche: "Per te" (dal server, con l'account) e Novità (scritte nel sito), e quante non si sono ancora lette. */
export function useNotices() {
  const { phase, user } = useAccount();
  const id = phase === 'in' && user ? user.id : null;
  // Di chi sono gli avvisi: cambiando account quelli di prima non si vedono mai
  const [box, setBox] = useState<{ id: string; notices: Notice[] | null; failed: boolean } | null>(null);
  const [readAt, setReadAt] = useState(0);
  const [newsSeen, setNewsSeen] = useState(loadNewsSeen);
  const now = useRef(id);
  now.current = id;
  const askedAt = useRef(0);

  const load = useCallback(() => {
    if (!id) return;
    askedAt.current = Date.now();
    noticesApi.list().then(
      ({ notices }) => { if (now.current === id) setBox({ id, notices, failed: false }); },
      // Il server non risponde: restano gli avvisi che c'erano
      () => { if (now.current === id) setBox(old => ({ id, notices: old?.id === id ? old.notices : null, failed: true })); },
    );
  }, [id]);
  useEffect(() => {
    setBox(null);
    setReadAt(0);
    load();
    const onShow = () => { if (document.visibilityState === 'visible' && Date.now() - askedAt.current > EVERY_MS) load(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [load]);

  const mine = box?.id === id ? box : null;
  const notices = mine?.notices ?? null;
  const unread = notices?.filter(notice => notice.fresh && notice.at > readAt).length ?? 0;
  const unreadNews = NEWS.filter(news => news.date > newsSeen).length;

  /** Letti tutti quelli che si vedono; uno arrivato nel frattempo resta nuovo. */
  const readMine = useCallback(() => {
    const at = Math.max(0, ...(notices ?? []).filter(notice => notice.fresh).map(notice => notice.at));
    if (at <= readAt) return;
    setReadAt(at);
    noticesApi.seen(at).catch(() => { /* si riprova la prossima volta: restano nuovi sul server */ });
  }, [notices, readAt]);
  const readNews = useCallback(() => {
    if (!NEWS.length || NEWS[0].date <= newsSeen) return;
    saveNewsSeen(NEWS[0].date);
    setNewsSeen(NEWS[0].date);
  }, [newsSeen]);

  return { signedIn: id !== null, checking: phase === 'loading', notices, failed: mine?.failed ?? false, unread, unreadNews, newsSeen, load, readMine, readNews };
}
export type Notices = ReturnType<typeof useNotices>;
