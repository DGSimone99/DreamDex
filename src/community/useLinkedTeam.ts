import { useCallback, useEffect, useState } from 'react';
import type { PublishedTeam } from '../../shared/community';
import { AuthFailure } from '../account/api';
import { useAccount } from '../account/store';
import { communityApi } from './api';
import { useTeamRoute } from './route';

type State = { code: string } & ({ kind: 'ready'; team: PublishedTeam } | { kind: 'notFound' } | { kind: 'down' });

/** Il team dell'indirizzo /team/<codice>, chiesto al server: può non essere nella lista, o essere di un altro formato. */
export function useLinkedTeam() {
  const code = useTeamRoute();
  const { user } = useAccount();
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    communityApi.get(code).then(
      team => { if (alive) setState({ code, kind: 'ready', team }); },
      (error: unknown) => { if (alive) setState({ code, kind: error instanceof AuthFailure && error.reason === 'notFound' ? 'notFound' : 'down' }); },
    );
    return () => { alive = false; };
  }, [code, attempt, user?.id]);
  const patch = useCallback((team: PublishedTeam) => setState(now => (now?.kind === 'ready' && now.code === team.code ? { ...now, team } : now)), []);
  const drop = useCallback((gone: string) => setState(now => (now?.code === gone ? { code: gone, kind: 'notFound' } : now)), []);
  const reload = useCallback(() => { setState(null); setAttempt(n => n + 1); }, []);
  const own = state?.code === code ? state : null;
  const kind = code === null ? 'none' as const : code === '' ? 'notFound' as const : own?.kind ?? 'loading' as const;
  return { kind, team: own?.kind === 'ready' ? own.team : null, patch, drop, reload };
}
