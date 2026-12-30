import { COMMUNITY_LIMITS as L, type CommunityFormat, type CommunitySort, type PublishedTeam, type TeamPage, type TeamVote } from '../../../shared/community'
import { dropFiles } from '../files'
import { imageFiles } from '../trainer/profile'
import type { CheckedTeam } from './check'
import { noticeRow } from './notices'
import { VOTE_VERSION } from './version'

/** Chi guarda: decide `liked`, `mine` e se si vedono i team nascosti. */
export interface Viewer { userId: string | null; admin: boolean }

interface Row {
  code: string; user_id: string; saved_id: string | null; name: string; note: string; format: CommunityFormat; text: string
  vote: string | null; likes: number; hidden: number; created_at: number; updated_at: number
  username: string; displayUsername: string | null; trainer_image: string | null; liked: number
}

const COLUMNS = `t.code, t.user_id, t.saved_id, t.name, t.note, t.format, t.text, t.vote, t.likes, t.hidden, t.created_at, t.updated_at,
  u.username, u.displayUsername, p.image_key AS trainer_image,
  EXISTS (SELECT 1 FROM community_like l WHERE l.code = t.code AND l.user_id = ?) AS liked`
const TABLES = 'community_team t JOIN user u ON u.id = t.user_id LEFT JOIN trainer_profile p ON p.user_id = t.user_id'

function teamOf(row: Row, viewer: Viewer): PublishedTeam {
  const mine = row.user_id === viewer.userId
  const image = imageFiles(row.trainer_image).site
  return {
    code: row.code,
    trainer: { name: row.displayUsername || row.username, image: image ? `/api/img/${image}` : null },
    name: row.name, note: row.note, format: row.format, text: row.text,
    vote: row.vote === null ? null : (JSON.parse(row.vote) as TeamVote),
    likes: row.likes, liked: row.liked === 1, mine,
    savedId: mine ? row.saved_id : null,
    hidden: row.hidden === 1,
    createdAt: row.created_at, updatedAt: row.updated_at,
  }
}

/** Un team dal suo codice; null se non c'è (o è nascosto e chi guarda non è il proprietario né chi gestisce). */
export async function readTeam(db: D1Database, code: string, viewer: Viewer): Promise<PublishedTeam | null> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM ${TABLES} WHERE t.code = ?`).bind(viewer.userId, code).first<Row>()
  if (!row || (row.hidden && row.user_id !== viewer.userId && !viewer.admin)) return null
  return teamOf(row, viewer)
}

export interface TeamQuery {
  format?: CommunityFormat
  /** Nome utente (senza maiuscole) di un Trainer: solo i suoi. */
  trainer?: string
  /** Solo quelli a cui chi guarda ha messo mi piace. */
  liked?: boolean
  /** Pezzo del nome del team (maiuscole o minuscole). */
  name?: string
  /** Pokémon che il team deve avere tutti (chiavi monKey). */
  mons: string[]
  min: number
  sort: CommunitySort
  /** I Pokémon del mio team, per l'ordine "simili". */
  team: string[]
  /** Dove si era arrivati: i valori dell'ordine dell'ultimo team della pagina prima. */
  after: (string | number)[] | null
}

const marks = (list: unknown[]) => list.map(() => '?').join(', ')
/** Da che valori dipende l'ordine: tutti dal più grande, il codice toglie i pari. */
const ORDER: Record<CommunitySort, string[]> = { recent: ['created_at', 'code'], liked: ['likes', 'created_at', 'code'], vote: ['rated', 'created_at', 'code'], similar: ['shared', 'created_at', 'code'] }
export const cursorSize = (sort: CommunitySort) => ORDER[sort].length

export async function listTeams(db: D1Database, query: TeamQuery, viewer: Viewer): Promise<TeamPage> {
  const where: string[] = [], values: unknown[] = []
  const add = (sql: string, ...bound: unknown[]) => { where.push(sql); values.push(...bound) }
  if (!viewer.admin) add('(t.hidden = 0 OR t.user_id = ?)', viewer.userId)
  if (query.format) add('t.format = ?', query.format)
  if (query.trainer) add('u.username = ?', query.trainer)
  if (query.liked) add('t.code IN (SELECT code FROM community_like WHERE user_id = ?)', viewer.userId)
  if (query.name) add('instr(lower(t.name), lower(?)) > 0', query.name)
  if (query.min > 0) add('t.overall >= ?', query.min)
  if (query.mons.length) add(`t.code IN (SELECT code FROM community_mon WHERE mon IN (${marks(query.mons)}) GROUP BY code HAVING COUNT(*) = ?)`, ...query.mons, query.mons.length)
  const filter = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const shared = query.sort === 'similar' && query.team.length
    ? `(SELECT COUNT(*) FROM community_mon m WHERE m.code = t.code AND m.mon IN (${marks(query.team)}))` : '0'
  const sharedValues = shared === '0' ? [] : query.team
  const order = ORDER[query.sort]
  // Si riparte dai valori dell'ultimo team visto, non da un numero di pagina: un team nuovo in mezzo non fa doppioni
  const after = query.after ? `WHERE (${order.join(', ')}) < (${marks(order)})` : ''
  const [page, count] = await db.batch([
    db.prepare(`SELECT * FROM (SELECT ${COLUMNS}, ${shared} AS shared, COALESCE(t.overall, -1) AS rated FROM ${TABLES} ${filter}) ${after} ORDER BY ${order.map((c) => `${c} DESC`).join(', ')} LIMIT ?`)
      .bind(viewer.userId, ...sharedValues, ...values, ...(query.after ?? []), L.page + 1),
    db.prepare(`SELECT COUNT(*) AS n FROM ${TABLES} ${filter}`).bind(...values),
  ])
  const rows = page.results as unknown as (Row & Record<string, string | number>)[]
  const shown = rows.slice(0, L.page)
  const last = shown.at(-1)
  return {
    teams: shown.map((row) => teamOf(row, viewer)),
    next: rows.length > L.page && last ? JSON.stringify(order.map((c) => last[c])) : null,
    total: (count.results[0] as { n: number }).n,
  }
}

export interface TeamInput { savedId: string | null; name: string; note: string; format: CommunityFormat }

const newCode = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'[b & 31]).join('')
const monRows = (db: D1Database, code: string, mons: string[]) =>
  mons.map((mon) => db.prepare('INSERT INTO community_mon (code, mon) VALUES (?, ?)').bind(code, mon))

/** Pubblica una copia del team. null = il Trainer ha già il massimo dei team (il conto sta nella stessa scrittura). */
export async function addTeam(db: D1Database, userId: string, input: TeamInput, team: CheckedTeam): Promise<string | null> {
  const now = Date.now()
  for (let attempt = 0; ; attempt++) {
    const code = newCode()
    try {
      const added = await db
        .prepare(`INSERT INTO community_team (code, user_id, saved_id, name, note, format, text, created_at, updated_at)
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM community_team WHERE user_id = ?) < ?`)
        .bind(code, userId, input.savedId, input.name, input.note, input.format, team.text, now, now, userId, L.perTrainer)
        .run()
      if (!added.meta.changes) return null
      await db.batch(monRows(db, code, team.mons))
      return code
    } catch (error) {
      // Codice già preso (quasi impossibile): se ne prova un altro
      if (attempt >= 3 || !String(error).includes('community_team.code')) throw error
    }
  }
}

/** Modifica un proprio team: mi piace e data di pubblicazione restano. false = non c'è o non è suo. */
export async function editTeam(env: Env, userId: string, code: string, input: TeamInput, team: CheckedTeam): Promise<boolean> {
  const db = env.DB
  const old = await db.prepare('SELECT text, format, image_key FROM community_team WHERE code = ? AND user_id = ?').bind(code, userId).first<{ text: string; format: string; image_key: string | null }>()
  if (!old) return false
  const moved = old.text !== team.text, changed = moved || old.format !== input.format
  await db.batch([
    db.prepare(`UPDATE community_team SET saved_id = ?, name = ?, note = ?, format = ?, text = ?, updated_at = ?
      ${changed ? ', overall = NULL, vote = NULL, vote_version = NULL, vote_tries = 0' : ''}
      ${moved ? ', image_key = NULL, image_tries = 0' : ''} WHERE code = ? AND user_id = ?`)
      .bind(input.savedId, input.name, input.note, input.format, team.text, Date.now(), code, userId),
    db.prepare('DELETE FROM community_mon WHERE code = ?').bind(code),
    ...monRows(db, code, team.mons),
  ])
  if (moved) await dropFiles(env, [old.image_key])
  return true
}

/** Toglie un team (mi piace e segnalazioni compresi). Il proprietario solo i suoi; `userId` null = chi gestisce il sito. */
export async function removeTeam(env: Env, userId: string | null, code: string): Promise<boolean> {
  const [, removed] = await env.DB.batch([
    // Tolto da chi gestisce: il proprietario lo viene a sapere. Tolto da lui: via anche l'avviso di prima
    userId === null ? noticeRow(env.DB, 'removed', 'code = ?', code)
      : env.DB.prepare('DELETE FROM community_notice WHERE code = ? AND user_id = ?').bind(code, userId),
    env.DB.prepare('DELETE FROM community_team WHERE code = ?1 AND (?2 IS NULL OR user_id = ?2) RETURNING image_key').bind(code, userId),
  ])
  const gone = (removed.results[0] as { image_key: string | null } | undefined) ?? null
  if (gone) await dropFiles(env, [gone.image_key])
  return gone !== null
}

/** Prima di eliminare un account: i file delle immagini dei suoi team (le righe spariscono con la cascata del database). */
export async function dropImagesOf(env: Env, userId: string): Promise<void> {
  const { results } = await env.DB.prepare('SELECT image_key FROM community_team WHERE user_id = ?').bind(userId).all<{ image_key: string | null }>()
  await dropFiles(env, results.map((row) => row.image_key))
}

export type Voter = (text: string, format: CommunityFormat) => Promise<TeamVote | null>
/** Il motore si carica alla prima volta che serve. */
const engineVote: Voter = async (text, format) => (await import('./engine')).voteOnServer(text, format)

/**
 * Calcola e salva il voto di un team se manca o è di regole vecchie. Se il motore non ce la fa resta il voto di prima (o
 * nessuno) con un tentativo in più, e ci riprova il lavoro programmato (jobs.ts). `vote_version` = regole dell'ultimo
 * tentativo, `vote_tries` = tentativi falliti con quelle: si conta prima di calcolare, così vale anche se Cloudflare ferma
 * il calcolo a metà. Il voto si salva solo se nel frattempo il team non è cambiato.
 */
export async function refreshVote(db: D1Database, code: string, vote: Voter = engineVote): Promise<boolean> {
  const row = await db.prepare('SELECT text, format, vote_version, vote_tries FROM community_team WHERE code = ?').bind(code)
    .first<{ text: string; format: CommunityFormat; vote_version: string | null; vote_tries: number }>()
  if (!row) return false
  if (row.vote_version === VOTE_VERSION && row.vote_tries === 0) return true
  const same = 'WHERE code = ? AND text = ? AND format = ?'
  await db.prepare(`UPDATE community_team SET vote_tries = ?, vote_version = ? ${same}`)
    .bind(row.vote_version === VOTE_VERSION ? row.vote_tries + 1 : 1, VOTE_VERSION, code, row.text, row.format).run()
  const found = await vote(row.text, row.format).catch((error: unknown) => {
    console.error(`Voto del team ${code} non riuscito`, error)
    return null
  })
  if (found) await db.prepare(`UPDATE community_team SET overall = ?, vote = ?, vote_tries = 0 ${same}`)
    .bind(found.overall, JSON.stringify(found), code, row.text, row.format).run()
  return found !== null
}
