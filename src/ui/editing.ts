import { useSyncExternalStore } from 'react';
import { createListeners } from '../listeners';

/**
 * Membro aperto nell'editor, condiviso tra il team e il badge del voto senza passare dall'App:
 * aprire e chiudere ridisegna solo chi lo legge (suggerimenti e analisi restano fermi).
 */
let current: number | null = null;
const { subscribe, notify } = createListeners();

export function setEditing(index: number | null): void {
  if (index === current) return;
  current = index;
  notify();
}

export function useEditing(): number | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}
