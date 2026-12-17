import { useEffect, useMemo, useState } from 'react';
import type { Lang } from '../i18n';
import { rateTeam, type TeamRating } from '../engine/rating';
import { pairMetaPending, ratingPending } from '../engine/breakthrough';
import type { EngineData } from '../engine/data';
import type { TeamSet } from '../engine/sets';
import { pairMetaInBackground, pairMetaLater, ratingLater, readyLater } from '../ui/useRanking';

/**
 * Il Meta del doppio si calcola in sottofondo, diviso fra i calcoli (2026-12-14): finché non è pronto il voto aspetta
 * (`waiting`), così la pagina non si ferma. Senza calcoli in sottofondo (test, browser vecchi) `waiting` è sempre false e
 * il voto si fa sulla pagina come prima. `tick` cambia quando arriva un risultato: i calcoli che lo usano si rifanno.
 */
export function usePairMeta(team: TeamSet[], data: EngineData, lang: Lang, on: boolean):
{ waiting: (team: TeamSet[], data: EngineData) => boolean; first: boolean; tick: number } {
  const arrived = useMetaArrival(on ? team : null, data);
  const { first, tick } = useFirstRating(team, data, lang, on);
  // Un team aspetta se la sua prova del doppio non è ancora in memoria e c'è chi la fa in sottofondo
  const waiting = (t: TeamSet[], d: EngineData) => on && pairMetaInBackground() && (first || pairMetaPending(t, d));
  return { waiting, first, tick: arrived + tick };
}

/** La pagina ha già fatto (o ricevuto) un voto: quelli dopo trovano quasi tutto in memoria e si fanno subito qui. */
let rated = false;
/**
 * Il primo voto della pagina in sottofondo (2026-12-17): `first` finché si prepara, e intanto voto e analisi aspettano (la
 * carta dice che si calcola, come al primo disegno). Con un membro solo si fa qui.
 */
function useFirstRating(team: TeamSet[], data: EngineData, lang: Lang, on: boolean): { first: boolean; tick: number } {
  const [tick, setTick] = useState(0);
  const first = on && !rated && team.length > 1 && pairMetaInBackground();
  useEffect(() => {
    if (!on || !team.length) return;
    if (!first) { rated = true; return; }
    let live = true;
    void readyLater(team, data, lang).then(() => { if (live) { rated = true; setTick(1); } });
    return () => { live = false; };
  }, [first, on, team, data, lang]);
  return { first, tick };
}

/**
 * Il voto di un team qualsiasi senza fermare la pagina (2026-12-14; dal 2026-12-17 anche in singolo, dove aprire un
 * candidato fermava un telefono lento per due secondi): prima i conti in sottofondo, poi il voto qui, quasi gratis. null
 * mentre aspetta, o senza team. Senza calcoli in sottofondo, o se non riescono, lo fa la pagina.
 */
export function useRatingLater(team: TeamSet[] | null, data: EngineData, lang: Lang): TeamRating | null {
  const [done, setDone] = useState<{ team: TeamSet[]; data: EngineData } | null>(null);
  const waits = !!team && !(done?.team === team && done.data === data) && pairMetaInBackground() && ratingPending(team, data);
  useEffect(() => {
    if (!waits || !team) return;
    let live = true;
    const end = () => { if (live) setDone({ team, data }); };
    ratingLater(team, data, lang).then(end, end);
    return () => { live = false; };
  }, [waits, team, data, lang]);
  return useMemo(() => (team && !waits ? rateTeam(team, data, lang) : null), [team, data, lang, waits]);
}

/** Fa partire il Meta del doppio di `team` in sottofondo (se serve): il numero cambia quando arriva. null: niente. */
function useMetaArrival(team: TeamSet[] | null, data: EngineData): number {
  const [tick, setTick] = useState(0);
  const waited = !!team && pairMetaInBackground() && pairMetaPending(team, data);
  useEffect(() => {
    const run = team && pairMetaLater(team, data);
    // Mancava al disegno ed è già arrivato (lo chiede anche la lista): si ridisegna, o il voto aspetterebbe per sempre
    // (2026-12-17: in doppio sui telefoni lenti non compariva mai)
    if (!run) { if (waited) setTick(t => t + 1); return; }
    let live = true;
    const done = () => { if (live) setTick(t => t + 1); };
    run.then(done, done);
    return () => { live = false; };
  }, [team, data]); // eslint-disable-line react-hooks/exhaustive-deps
  return tick;
}

/** Prima del voto di `team`, il suo Meta del doppio in sottofondo (subito se non serve). */
export function primeRating(team: TeamSet[], data: EngineData): Promise<void> {
  return pairMetaLater(team, data) ?? Promise.resolve();
}
