import type { DocKind, SyncDoc, SyncPull, SyncTeam } from '../../../shared/sync'

interface TeamRow { id: string; name: string; text: string; extra: string; updated_at: number; deleted_at: number | null }
interface DocRow { kind: DocKind; data: string; updated_at: number }

export const toTeam = (r: TeamRow): SyncTeam => ({
  id: r.id, name: r.name, text: r.text, extra: r.extra, updatedAt: r.updated_at, deletedAt: r.deleted_at,
})
export const toDoc = (r: DocRow): SyncDoc => ({ kind: r.kind, data: r.data, updatedAt: r.updated_at })

/** Le modifiche di una persona dopo il contatore `since` (0 = tutto), e il contatore attuale. */
export async function pull(db: D1Database, userId: string, since: number): Promise<SyncPull> {
  const [teams, docs, counter] = await db.batch([
    db.prepare('SELECT id, name, text, extra, updated_at, deleted_at FROM teams WHERE user_id = ? AND seq > ? ORDER BY seq').bind(userId, since),
    db.prepare('SELECT kind, data, updated_at FROM user_docs WHERE user_id = ? AND seq > ? ORDER BY seq').bind(userId, since),
    db.prepare('SELECT seq FROM sync_seq WHERE user_id = ?').bind(userId),
  ])
  return {
    seq: (counter.results[0] as { seq: number } | undefined)?.seq ?? 0,
    teams: (teams.results as unknown as TeamRow[]).map(toTeam),
    docs: (docs.results as unknown as DocRow[]).map(toDoc),
  }
}
