import { NOTICES_MAX, type Notice } from '../../../shared/notices'

type Decision = 'hidden' | 'restored' | 'removed'

/**
 * Scrive l'avviso al proprietario del team; va messo PRIMA della modifica, nella stessa scrittura (batch), con la sua stessa
 * condizione: così c'è solo se la modifica avviene davvero. `where` parla della tabella community_team.
 */
export const noticeRow = (db: D1Database, kind: Decision, where: string, ...bound: unknown[]): D1PreparedStatement =>
  db.prepare(`INSERT OR REPLACE INTO community_notice (code, user_id, kind, name, created_at)
    SELECT code, user_id, ?, name, ? FROM community_team WHERE ${where}`).bind(kind, Date.now(), ...bound)

/** Gli avvisi di una persona, dal più nuovo: i mi piace (uno per team) e le decisioni sui suoi team. */
export async function listNotices(db: D1Database, userId: string): Promise<Notice[]> {
  const { results } = await db.prepare(`
    WITH seen AS (SELECT COALESCE((SELECT at FROM notice_seen WHERE user_id = ?1), 0) AS at),
    likes AS (
      SELECT l.code, t.name, COALESCE(u.displayUsername, u.username) AS sender, l.created_at,
        COUNT(*) OVER (PARTITION BY l.code) AS n,
        ROW_NUMBER() OVER (PARTITION BY l.code ORDER BY l.created_at DESC, l.user_id) AS place
      FROM community_team t JOIN community_like l ON l.code = t.code JOIN user u ON u.id = l.user_id
      WHERE t.user_id = ?1
    )
    SELECT 'like' AS kind, code, name, sender, n, created_at, created_at > (SELECT at FROM seen) AS fresh FROM likes WHERE place = 1
    UNION ALL
    SELECT kind, code, name, NULL, 0, created_at, created_at > (SELECT at FROM seen) FROM community_notice WHERE user_id = ?1
    ORDER BY created_at DESC, code LIMIT ?2`)
    .bind(userId, NOTICES_MAX)
    .all<{ kind: Notice['kind']; code: string; name: string; sender: string | null; n: number; created_at: number; fresh: number }>()
  return results.map((row) => {
    const base = { code: row.code, name: row.name, at: row.created_at, fresh: row.fresh === 1 }
    return row.kind === 'like' ? { ...base, kind: 'like', from: row.sender ?? '', count: row.n } : { ...base, kind: row.kind }
  })
}

/** Letti fino a `at` (la data dell'avviso più nuovo visto): non torna mai indietro e non va nel futuro. */
export async function markSeen(db: D1Database, userId: string, at: number): Promise<void> {
  await db.prepare('INSERT INTO notice_seen (user_id, at) VALUES (?1, ?2) ON CONFLICT(user_id) DO UPDATE SET at = MAX(at, excluded.at)')
    .bind(userId, Math.min(at, Date.now())).run()
}
