import type { CommunityFormat } from '../../../shared/community'
import { refreshVote, type Voter } from './store'
import { VOTE_VERSION } from './version'

/** Oltre questi tentativi falliti non si riprova: per i voti finché non cambiano regole o dati, per le immagini finché non cambia il team. */
const MAX_TRIES = 5
/** Un voto da fare: di regole vecchie o mai fatto, oppure provato con quelle di adesso e non riuscito. */
const TO_VOTE = '(vote_version IS NOT ?1 OR vote_tries BETWEEN 1 AND ?2)'

/**
 * Il lavoro programmato (ogni 10 minuti): rifà fino a `max` tra voti vecchi o mancanti e immagini che mancano. Un formato
 * per giro, perché i dati di uno solo per volta stanno nella memoria del server. Prima chi ha meno tentativi falliti, così
 * un team rotto non ferma gli altri. Restituisce quanti team ha guardato.
 */
export async function refreshTeams(env: Env, max = 10, vote?: Voter): Promise<number> {
  const order = 'ORDER BY CASE WHEN vote_version IS ?1 THEN vote_tries ELSE 0 END, created_at, code'
  const first = await env.DB.prepare(`SELECT format FROM community_team WHERE ${TO_VOTE} ${order} LIMIT 1`).bind(VOTE_VERSION, MAX_TRIES - 1).first<{ format: CommunityFormat }>()
  let done = 0
  if (first) {
    const { results } = await env.DB.prepare(`SELECT code FROM community_team WHERE ${TO_VOTE} AND format = ?3 ${order} LIMIT ?4`)
      .bind(VOTE_VERSION, MAX_TRIES - 1, first.format, max).all<{ code: string }>()
    for (const { code } of results) await refreshVote(env.DB, code, vote)
    done = results.length
  }
  if (done >= max) return done
  const { results } = await env.DB.prepare('SELECT code FROM community_team WHERE image_key IS NULL AND image_tries < ? ORDER BY image_tries, created_at, code LIMIT ?')
    .bind(MAX_TRIES, max - done).all<{ code: string }>()
  if (!results.length) return done
  const { drawTeam } = await import('./picture')
  for (const { code } of results) await drawTeam(env, code)
  return done + results.length
}
