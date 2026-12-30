import { useEffect, useRef } from 'react';
import type { PublishedTeam } from '../../shared/community';
import type { Wanted } from '../account/back';
import { useAccount } from '../account/store';
import { communityApi } from './api';
import type { Note } from './teamActions';
import { failureText } from './useLike';
import type { useTeamDialogs } from './useTeamDialogs';

/** Quello che si voleva fare prima di entrare: appena entrati riparte, una volta sola. Il team si rilegge (può essere il proprio, o già coi mi piace). */
export function useWanted({ wanted, onTaken, open, onLike, onNote }: {
  wanted: Wanted | null;
  onTaken: () => void;
  /** Apre una finestra dei team (useTeamDialogs). */
  open: ReturnType<typeof useTeamDialogs>['open'];
  onLike: (team: PublishedTeam) => Promise<boolean>;
  onNote: Note;
}) {
  const signedIn = useAccount().phase === 'in';
  const run = useRef({ open, onLike, onNote });
  run.current = { open, onLike, onNote };
  useEffect(() => {
    if (!wanted || !signedIn) return;
    onTaken();
    if (wanted.kind === 'publish') { run.current.open({ kind: 'publish' }); return; }
    communityApi.get(wanted.code).then(team => {
      if (wanted.kind === 'edit') { if (team.mine) run.current.open({ kind: 'edit', team }); return; }
      if (team.mine) return;
      if (wanted.kind === 'report') run.current.open({ kind: 'report', team });
      // Il cuore può essere più in basso: si dice
      else if (!team.liked) void run.current.onLike(team).then(ok => { if (ok) run.current.onNote('community.liked', true, { name: team.name }); });
    }, (error: unknown) => run.current.onNote(failureText(error), false));
  }, [wanted, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps
}
