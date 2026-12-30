import type { TeamSet } from '../engine/sets';
import { battleName } from '../engine/dex';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { freeName, loadSavedTeams, notifyLocalReplaced, saveTeams, type SavedTeam } from '../storage';
import { copyText } from '../ui/clipboard';
import { deleteMySet, mySetByName, mySetIndex, mySetsOf, saveMySet } from '../ui/mySets';
import { entryName, type Entry } from './entries';
import { teamLink } from './route';

export type Note = (text: MessageKey, ok: boolean, values?: Record<string, string | number>, undo?: () => void) => void;

/** Cosa si fa con un team della Community, uguale sulle carte e nel dettaglio: salvarlo, copiarlo (anche il link), salvare un suo set. */
export function useTeamActions(onNote: Note) {
  const t = useT();
  /** Aggiunge il team ai Team salvati, se non c'è già. */
  const saveTeam = (team: SavedTeam) => {
    const list = loadSavedTeams();
    if (list.some(({ text }) => text === team.text)) { onNote('community.alreadySaved', false); return; }
    const name = freeName(team.name, list);
    const ok = saveTeams([...list, { ...team, name }], undefined, list);
    if (ok) notifyLocalReplaced();
    onNote(ok ? 'community.teamSaved' : 'community.teamNotSaved', ok, undefined, ok ? () => {
      const now = loadSavedTeams();
      if (saveTeams(now.filter(saved => saved.name !== name || saved.text !== team.text), undefined, now)) notifyLocalReplaced();
    } : undefined);
  };
  return {
    saveSet: (set: TeamSet, teamName: string) => {
      if (mySetIndex(mySetsOf(set.species), set) >= 0) { onNote('editor.setSaved', false); return; }
      const done = saveMySet(set.species, set, n => t('editor.mySetName', { n }), teamName);
      onNote(done ? 'community.setSaved' : 'editor.saveSetFull', !!done, { name: battleName(set) },
        done ? () => deleteMySet(set.species, mySetByName(mySetsOf(set.species), done.name)) : undefined);
    },
    copy: async (entry: { text: string }) => {
      const ok = await copyText(entry.text);
      onNote(ok ? 'showdown.quickCopied' : 'trainer.copyFailed', ok);
    },
    copyLink: async (code: string) => {
      const ok = await copyText(teamLink(code));
      onNote(ok ? 'community.linkCopied' : 'trainer.copyFailed', ok);
    },
    save: (entry: Entry) => saveTeam({ name: entryName(entry, t), text: entry.text, choice: entry.choice }),
    saveTeam,
  };
}
