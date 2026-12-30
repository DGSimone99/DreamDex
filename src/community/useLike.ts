import { useRef } from 'react';
import type { PublishedTeam } from '../../shared/community';
import { AuthFailure } from '../account/api';
import { useAccount } from '../account/store';
import type { MessageKey } from '../i18n';
import { communityApi } from './api';
import type { Note } from './teamActions';

/** Perché una cosa della Community non è andata, in parole semplici. */
export function failureText(error: unknown): MessageKey {
  const reason = error instanceof AuthFailure ? error.reason : 'other';
  if (reason === 'unverified') return 'community.unverified';
  if (reason === 'notFound') return 'community.gone';
  if (reason === 'limit') return 'community.limit';
  if (reason === 'signedOut') return 'account.err.signedOut';
  if (reason === 'refused') return 'community.refused';
  return 'community.failed';
}

export const isSignedOut = (error: unknown): boolean => error instanceof AuthFailure && error.reason === 'signedOut';
export const isGone = (error: unknown): boolean => error instanceof AuthFailure && error.reason === 'notFound';

/** Mette o toglie il mi piace: il cuore cambia subito e torna com'era se il server rifiuta. Fuori dall'account si apre l'accesso. */
export function useLike({ patch, drop, onSignIn, onNote }: { patch: (team: PublishedTeam) => void; drop: (code: string) => void; onSignIn: (team: PublishedTeam) => void; onNote: Note }) {
  const { phase } = useAccount();
  const busy = useRef(new Set<string>());
  /** true = il server l'ha preso. */
  return async (team: PublishedTeam): Promise<boolean> => {
    if (phase !== 'in') { onSignIn(team); return false; }
    if (team.mine || busy.current.has(team.code)) return false;
    busy.current.add(team.code);
    const liked = !team.liked;
    patch({ ...team, liked, likes: team.likes + (liked ? 1 : -1) });
    try {
      patch({ ...team, ...await communityApi.like(team.code, liked) });
      return true;
    } catch (error) {
      patch(team);
      if (isGone(error)) drop(team.code);
      // Sessione finita: si chiede di rientrare, e il mi piace riparte da lì
      if (isSignedOut(error)) onSignIn(team);
      else onNote(failureText(error), false);
      return false;
    } finally {
      busy.current.delete(team.code);
    }
  };
}
