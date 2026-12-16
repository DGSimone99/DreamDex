import type { ShowcaseTeam, TrainerProfile } from '../../../shared/trainer'

/** JSON letto dal database: rotto → il valore vuoto (non deve mai far cadere la pagina). */
function parse<T>(text: string | null, empty: T): T {
  if (text === null) return empty
  try {
    return JSON.parse(text) as T
  } catch {
    return empty
  }
}

/** I file dell'immagine in `image_key`: "<file del sito> <file per le anteprime>" (il secondo può mancare). */
export function imageFiles(key: string | null): { site: string | null; preview: string | null } {
  if (!key) return { site: null, preview: null }
  const [site, preview] = key.split(' ')
  return { site, preview: preview ?? null }
}

const imageUrl = (file: string | null) => (file ? `/api/img/${file}` : null)

/** La scheda pubblica del Trainer con questo nome utente (senza maiuscole), o null se non c'è. Mai l'email. */
export async function publicProfile(db: D1Database, name: string): Promise<TrainerProfile | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.displayUsername, u.createdAt, p.bio, p.mons, p.format, p.image_key
       FROM user u LEFT JOIN trainer_profile p ON p.user_id = u.id WHERE u.username = ?`,
    )
    .bind(name.toLowerCase())
    .first<{ id: string; username: string; displayUsername: string | null; createdAt: string | number; bio: string | null; mons: string | null; format: string | null; image_key: string | null }>()
  if (!row) return null
  const { results } = await db
    .prepare('SELECT slot, name, choice, text, copied_at FROM trainer_showcase WHERE user_id = ? ORDER BY slot')
    .bind(row.id)
    .all<{ slot: 1 | 2 | 3; name: string; choice: string | null; text: string; copied_at: number }>()
  const showcase: ShowcaseTeam[] = results.map((t) => ({ slot: t.slot, name: t.name, choice: parse(t.choice, null), text: t.text, copiedAt: t.copied_at }))
  const mons = parse<unknown>(row.mons, [])
  const files = imageFiles(row.image_key)
  return {
    name: row.displayUsername || row.username,
    since: new Date(row.createdAt).getTime(),
    bio: row.bio ?? '',
    mons: Array.isArray(mons) ? mons.filter((m): m is string => typeof m === 'string') : [],
    format: parse(row.format, null),
    image: imageUrl(files.site),
    // Senza la copia per le anteprime dei link si usa quella del sito
    preview: imageUrl(files.preview ?? files.site),
    showcase,
  }
}

/** Il nome utente (minuscolo) di un utente, per rispondere con la sua scheda dopo una modifica. */
export async function usernameOf(db: D1Database, userId: string): Promise<string> {
  const row = await db.prepare('SELECT username FROM user WHERE id = ?').bind(userId).first<{ username: string }>()
  return row!.username
}

/** Cambia solo i campi presenti del profilo (crea la riga se manca). `format` già in JSON (null = nessuno). */
export async function patchProfile(db: D1Database, userId: string, changes: { bio?: string; mons?: string[]; format?: string | null }): Promise<void> {
  const now = Date.now()
  await db.prepare('INSERT INTO trainer_profile (user_id, updated_at) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING').bind(userId, now).run()
  const sets: string[] = ['updated_at = ?']
  const values: unknown[] = [now]
  if (changes.bio !== undefined) { sets.push('bio = ?'); values.push(changes.bio) }
  if (changes.mons !== undefined) { sets.push('mons = ?'); values.push(JSON.stringify(changes.mons)) }
  if (changes.format !== undefined) { sets.push('format = ?'); values.push(changes.format) }
  await db.prepare(`UPDATE trainer_profile SET ${sets.join(', ')} WHERE user_id = ?`).bind(...values, userId).run()
}

/** Mette (o rinnova) la copia di un team nel posto `slot`. */
export async function putShowcase(db: D1Database, userId: string, slot: number, team: { name: string; text: string; choice: string | null }): Promise<void> {
  await db
    .prepare(
      `INSERT INTO trainer_showcase (user_id, slot, name, choice, text, copied_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, slot) DO UPDATE SET name = excluded.name, choice = excluded.choice, text = excluded.text, copied_at = excluded.copied_at`,
    )
    .bind(userId, slot, team.name, team.choice, team.text, Date.now())
    .run()
}

/** Aggiunge un team preferito nel primo posto libero, in un solo passo (due schede aperte non scrivono sullo stesso posto). false = pieno. */
export async function addShowcase(db: D1Database, userId: string, team: { name: string; text: string; choice: string | null }): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT INTO trainer_showcase (user_id, slot, name, choice, text, copied_at)
       SELECT ?, s.slot, ?, ?, ?, ? FROM (SELECT 1 AS slot UNION ALL SELECT 2 UNION ALL SELECT 3) AS s
       WHERE s.slot NOT IN (SELECT slot FROM trainer_showcase WHERE user_id = ?) ORDER BY s.slot LIMIT 1`,
    )
    .bind(userId, team.name, team.choice, team.text, Date.now(), userId)
    .run()
  return result.meta.changes > 0
}

export async function deleteShowcase(db: D1Database, userId: string, slot: number): Promise<void> {
  await db.prepare('DELETE FROM trainer_showcase WHERE user_id = ? AND slot = ?').bind(userId, slot).run()
}

/** Per "Scarica i miei dati": profilo e team preferiti. */
export async function exportTrainer(db: D1Database, userId: string) {
  const p = await publicProfile(db, await usernameOf(db, userId))
  return {
    profile: { bio: p!.bio, mons: p!.mons, format: p!.format, hasImage: p!.image !== null },
    showcase: p!.showcase,
  }
}
