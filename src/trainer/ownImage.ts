import { useEffect, useSyncExternalStore } from 'react';
import { trainerApi } from './api';

/** L'immagine del proprio profilo, per il pulsante account della barra: chiesta una volta, aggiornata dalla propria pagina. */
let own: { name: string; image: string | null } | null = null;
let asked = '';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

export function setOwnImage(name: string, image: string | null): void {
  if (own?.name.toLowerCase() === name.toLowerCase() && own.image === image) return;
  own = { name, image };
  notify();
}

/** Per i test e per chi esce: si dimentica tutto. */
export function resetOwnImage(): void {
  own = null;
  asked = '';
  notify();
}

/** L'immagine di `name` (null = l'iniziale): la prima volta la chiede al server, senza rumore se non risponde. */
export function useOwnImage(name: string | null): string | null {
  const current = useSyncExternalStore(
    listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => own,
    () => null,
  );
  useEffect(() => {
    if (!name || asked === name.toLowerCase()) return;
    asked = name.toLowerCase();
    trainerApi.get(name).then(p => setOwnImage(p.name, p.image), () => { /* resta l'iniziale */ });
  }, [name]);
  return name && current && current.name.toLowerCase() === name.toLowerCase() ? current.image : null;
}
