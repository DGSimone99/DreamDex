import type { TeamSet } from '../engine/sets';

/** Quello che si stava scrivendo in Pubblica o Modifica: resta nel browser finché non si pubblica, si preme Ricomincia o si esce dall'account. */
export interface Draft { savedId: string | null; name: string; note: string; order: TeamSet[]; fresh?: boolean }

const KEY = 'dreamdex.community.drafts';
/** Le bozze di team modificati e lasciati lì non si accumulano. */
const MAX = 10;
type Entry = [key: string, draft: Draft];

function read(): Entry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as Entry[];
    return Array.isArray(list) ? list.filter(entry => Array.isArray(entry?.[1]?.order) && typeof entry[1].name === 'string' && typeof entry[1].note === 'string') : [];
  } catch { return []; }
}

/** Di chi è la bozza e di quale team (`edit`; senza = uno nuovo). */
export const draftKey = (user: string, edit?: { code: string; updatedAt: number }) => `${user} ${edit ? `${edit.code} ${edit.updatedAt}` : ''}`;
export const getDraft = (key: string): Draft | undefined => read().find(([of]) => of === key)?.[1];
export function setDraft(key: string, draft: Draft | null): void {
  const before = read();
  const list = before.filter(([of]) => of !== key);
  if (!draft && list.length === before.length) return;
  if (draft) list.unshift([key, draft]);
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* niente archivio: la bozza non resta */ }
}
export function forgetDrafts(): void {
  try { localStorage.removeItem(KEY); } catch { /* niente archivio */ }
}
