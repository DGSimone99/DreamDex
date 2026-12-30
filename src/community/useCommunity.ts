import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublishedTeam } from '../../shared/community';
import { useAccount } from '../account/store';
import { communityApi, type CommunityQuery } from './api';

/** Quanto si aspetta prima di chiedere di nuovo mentre i filtri cambiano. */
const WAIT_MS = 250;

/** `asked`: la domanda a cui risponde; finché ne aspetta un'altra non si chiedono altre pagine. */
interface Loaded { asked: object; key: string; teams: PublishedTeam[]; total: number; next: string | null }

/**
 * I team pubblicati che rispondono a `query`, una pagina per volta. Cambiando i filtri restano a schermo quelli di prima
 * finché non arrivano i nuovi; una risposta di filtri vecchi non conta. Si rilegge anche entrando o uscendo dall'account
 * (mi piace e team propri dipendono da chi guarda). `query` null = non si chiede niente.
 */
export function useCommunity(query: CommunityQuery | null) {
  const { user } = useAccount();
  const [data, setData] = useState<Loaded | null>(null);
  const [down, setDown] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(query);
  // La domanda a cui rispondono i team a schermo: "altri" di una domanda vecchia si buttano
  const asked = useRef<object | null>(null);
  const loadingMore = useRef(false);
  // La pagina dopo non è arrivata: non si richiede da soli, solo con Riprova (`again` = lo si sta facendo)
  const [rest, setRest] = useState<'ok' | 'down' | 'again'>('ok');
  const first = useRef(true);
  useEffect(() => {
    if (key === 'null') return;
    const token = {};
    asked.current = token;
    loadingMore.current = false;
    setRest('ok');
    const timer = setTimeout(() => {
      communityApi.list(JSON.parse(key) as CommunityQuery).then(
        page => { if (asked.current === token) { setData({ ...page, asked: token, key }); setDown(false); } },
        () => { if (asked.current === token) { setData(null); setDown(true); } },
      );
    }, first.current ? 0 : WAIT_MS);
    first.current = false;
    return () => { clearTimeout(timer); if (asked.current === token) asked.current = null; };
  }, [key, attempt, user?.id]);

  const ask = () => {
    const token = asked.current;
    if (!query || !data?.next || loadingMore.current || !token || data.asked !== token) return;
    loadingMore.current = true;
    communityApi.list(query, data.next).then(page => {
      if (asked.current !== token) return;
      setRest('ok');
      setData(now => {
        const seen = new Set(now?.teams.map(team => team.code));
        return { ...page, asked: token, key, teams: [...(now?.teams ?? []), ...page.teams.filter(team => !seen.has(team.code))] };
      });
    }, () => { if (asked.current === token) setRest('down'); }).finally(() => { if (asked.current === token) loadingMore.current = false; });
  };
  const more = () => { if (rest === 'ok') ask(); };
  const retryMore = () => { setRest('again'); ask(); };
  /** Un team cambiato (mi piace, modifica): prende il posto di com'era. */
  const patch = useCallback((team: PublishedTeam) =>
    setData(now => now && { ...now, teams: now.teams.map(old => (old.code === team.code ? team : old)) }), []);
  /** Un team che non c'è più. */
  const drop = useCallback((code: string) =>
    setData(now => (now?.teams.some(team => team.code === code) ? { ...now, total: now.total - 1, teams: now.teams.filter(team => team.code !== code) } : now)), []);
  const reload = useCallback(() => { setDown(false); setAttempt(n => n + 1); }, []);
  // La Community resta montata sotto la pagina di un Trainer: quello che si fa in una si vede anche nell'altra
  useEffect(() => { mounted.add(reload); return () => { mounted.delete(reload); }; }, [reload]);
  const tellOthers = useCallback(() => mounted.forEach(other => { if (other !== reload) other(); }), [reload]);
  return {
    state: data ? 'ready' as const : down ? 'down' as const : 'loading' as const,
    teams: data?.teams ?? NONE, total: data?.total ?? 0, hasMore: !!data?.next, more, rest, retryMore, patch, drop, reload,
    /** Un proprio team è cambiato: le altre liste aperte lo richiedono. */
    tellOthers,
    /** I team a schermo rispondono proprio a `query` (non a quella di prima). */
    fresh: data?.key === key,
  };
}
const NONE: PublishedTeam[] = [];
const mounted = new Set<() => void>();
