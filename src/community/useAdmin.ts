import { useEffect, useState } from 'react';
import { api } from '../account/api';
import { useAccount } from '../account/store';

/** Chi è entrato gestisce il sito? Lo dice il server (che ricontrolla a ogni azione): qui serve solo a mostrare i pulsanti. */
export function useAdmin(): boolean {
  const { phase, user } = useAccount();
  const id = phase === 'in' ? user?.id : undefined;
  const [admin, setAdmin] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    api.info().then(info => { if (alive) setAdmin(info.admin ? id : null); }, () => { /* senza risposta non si mostrano */ });
    return () => { alive = false; };
  }, [id]);
  return !!id && admin === id;
}
