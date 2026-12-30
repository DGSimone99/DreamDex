import type { TeamSet } from '../engine/sets';
import { battleName } from '../engine/dex';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { addTeamCopy, loadSavedTeams, type SavedTeam } from '../storage';
import { copyText } from '../ui/clipboard';
import { deleteMySet, mySetByName, mySetIndex, mySetsOf, saveMySet } from '../ui/mySets';
import { entryName, type Entry } from './entries';
import { teamLink } from './route';

export type Note = (text: MessageKey, ok: boolean, values?: Record<string, string | number>, undo?: () => void) => void;

/** Copia un testo e dice com'è andata (`done` = la frase se è riuscita). */
export async function copyAndNote(text: string, done: MessageKey, onNote: Note): Promise<void> {
  const ok = await copyText(text);
  onNote(ok ? done : 'trainer.copyFailed', ok);
}

/** Cosa si fa con un team della Community, uguale sulle carte e nel dettaglio: salvarlo, copiarlo (anche il link), salvare un suo set. */
export function useTeamActions(onNote: Note) {
  const t = useT();
  /** Aggiunge il team ai Team salvati, se non c'è già. */
  const saveTeam = (team: SavedTeam) => {
    if (loadSavedTeams().some(({ text }) => text === team.text)) { onNote('community.alreadySaved', false); return; }
    const copy = addTeamCopy(team);
    onNote(copy ? 'community.teamSaved' : 'community.teamNotSaved', !!copy, undefined, copy?.undo);
  };
  return {
    saveSet: (set: TeamSet, teamName: string) => {
      if (mySetIndex(mySetsOf(set.species), set) >= 0) { onNote('editor.setSaved', false); return; }
      const done = saveMySet(set.species, set, n => t('editor.mySetName', { n }), teamName);
      onNote(done ? 'community.setSaved' : 'editor.saveSetFull', !!done, { name: battleName(set) },
        done ? () => deleteMySet(set.species, mySetByName(mySetsOf(set.species), done.name)) : undefined);
    },
    copy: (entry: { text: string }) => copyAndNote(entry.text, 'showdown.quickCopied', onNote),
    copyLink: (code: string) => copyAndNote(teamLink(code), 'community.linkCopied', onNote),
    save: (entry: Entry) => saveTeam({ name: entryName(entry, t), text: entry.text, choice: entry.choice }),
    saveTeam,
  };
}
