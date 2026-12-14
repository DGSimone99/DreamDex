import { useEffect, useMemo, useState } from 'react';
import type { Lang } from '../i18n';
import { rateTeam, type TeamRating } from '../engine/rating';
import { pairMetaPending } from '../engine/breakthrough';
import type { EngineData } from '../engine/data';
import type { TeamSet } from '../engine/sets';
import { pairMetaInBackground, pairMetaLater } from '../ui/useRanking';

/**
 * Il Meta del doppio si calcola in sottofondo, diviso fra i calcoli (2026-12-14): finché non è pronto il voto aspetta
 * (`waiting`), così la pagina non si ferma. Senza calcoli in sottofondo (test, browser vecchi) `waiting` è sempre false e
 * il voto si fa sulla pagina come prima. `tick` cambia quando arriva un risultato: i calcoli che lo usano si rifanno.
 */
export function usePairMeta(team: TeamSet[], data: EngineData, on: boolean): { waiting: (team: TeamSet[], data: EngineData) => boolean; tick: number } {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const run = pairMetaLater(team, data);
    if (!run) return;
    let live = true;
    const done = () => { if (live) setTick(t => t + 1); };
    run.then(done, done);
    return () => { live = false; };
  }, [team, data, on]);
  // Un team aspetta se la sua prova del doppio non è ancora in memoria e c'è chi la fa in sottofondo
  const waiting = (t: TeamSet[], d: EngineData) => on && pairMetaInBackground() && pairMetaPending(t, d);
  return { waiting, tick };
}

/**
 * Il voto di un team qualsiasi senza fermare la pagina (2026-12-14): in doppio prima il Meta in sottofondo, poi il voto
 * qui (veloce, il Meta è già in memoria). null mentre aspetta, o senza team. Senza calcoli in sottofondo, subito.
 */
export function useRatingLater(team: TeamSet[] | null, data: EngineData, lang: Lang): TeamRating | null {
  const [tick, setTick] = useState(0);
  const waits = !!team && pairMetaInBackground() && pairMetaPending(team, data);
  useEffect(() => {
    if (!team || !waits) return;
    const run = pairMetaLater(team, data);
    if (!run) return;
    let live = true;
    const done = () => { if (live) setTick(t => t + 1); };
    run.then(done, done);
    return () => { live = false; };
  }, [team, data, waits]);
  // tick: è arrivato il Meta del doppio, il voto si rifà
  return useMemo(() => (team && !waits ? rateTeam(team, data, lang) : null), [team, data, lang, waits, tick]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Prima del voto di `team`, il suo Meta del doppio in sottofondo (subito se non serve). */
export function primeRating(team: TeamSet[], data: EngineData): Promise<void> {
  return pairMetaLater(team, data) ?? Promise.resolve();
}
