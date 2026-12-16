import { useCallback, useEffect, useState } from 'react';
import type { TrainerProfile } from '../../shared/trainer';
import { AuthFailure } from '../account/api';
import { trainerApi } from './api';

export type ProfileState =
  | { kind: 'loading' }
  | { kind: 'ready'; profile: TrainerProfile }
  | { kind: 'notFound' }
  | { kind: 'down' };

/** Il profilo di un Trainer dal server; `reload` riprova, `replace` mette quello appena salvato (la risposta del server). */
export function useProfile(name: string) {
  const [state, setState] = useState<ProfileState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setState({ kind: 'loading' });
    trainerApi.get(name).then(
      profile => { if (alive) setState({ kind: 'ready', profile }); },
      (error: unknown) => {
        if (!alive) return;
        setState(error instanceof AuthFailure && error.reason === 'notFound' ? { kind: 'notFound' } : { kind: 'down' });
      },
    );
    return () => { alive = false; };
  }, [name, attempt]);
  const reload = useCallback(() => setAttempt(n => n + 1), []);
  const replace = useCallback((profile: TrainerProfile) => setState({ kind: 'ready', profile }), []);
  return { state, reload, replace };
}
