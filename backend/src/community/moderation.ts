import { COMMUNITY_LIMITS as L, type ReportReason } from '../../../shared/community'
import { sendHiddenTeam } from '../email'
import { noticeRow } from './notices'

/** Mette o toglie il mi piace; il conto del team si rifà nella stessa scrittura, così torna sempre. */
export async function setLike(db: D1Database, userId: string, code: string, liked: boolean): Promise<number> {
  const [, , row] = await db.batch([
    liked
      ? db.prepare('INSERT OR IGNORE INTO community_like (code, user_id, created_at) VALUES (?, ?, ?)').bind(code, userId, Date.now())
      : db.prepare('DELETE FROM community_like WHERE code = ? AND user_id = ?').bind(code, userId),
    db.prepare('UPDATE community_team SET likes = (SELECT COUNT(*) FROM community_like WHERE code = ?1) WHERE code = ?1').bind(code),
    db.prepare('SELECT likes FROM community_team WHERE code = ?').bind(code),
  ])
  return (row.results[0] as { likes: number } | undefined)?.likes ?? 0
}

/** Prima di eliminare un account: i suoi mi piace (che spariscono con lui) escono dal conto dei team. */
export async function dropLikesOf(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare(`UPDATE community_team SET likes = (SELECT COUNT(*) FROM community_like l WHERE l.code = community_team.code AND l.user_id <> ?1)
      WHERE code IN (SELECT code FROM community_like WHERE user_id = ?1)`).bind(userId),
    db.prepare('DELETE FROM community_like WHERE user_id = ?').bind(userId),
  ])
}

/** Il team è stato rimesso da chi gestisce: contano solo le segnalazioni arrivate dopo. */
const COUNTED = 'r.code = community_team.code AND r.created_at > community_team.cleared'

/** Non ancora nascosto e arrivato al numero di segnalazioni che lo nasconde. */
const TO_HIDE = `code = ? AND hidden = 0 AND (SELECT COUNT(*) FROM community_report r WHERE ${COUNTED}) >= ?`

/**
 * Una segnalazione per Trainer e per team. Alla terza (di Trainer diversi) il team si nasconde e parte un'email a chi
 * gestisce il sito: una sola, da chi lo ha nascosto davvero.
 */
export async function reportTeam(env: Env, userId: string, code: string, reason: ReportReason, text: string): Promise<void> {
  const [, , hidden] = await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO community_report (code, user_id, reason, text, created_at) VALUES (?, ?, ?, ?, ?)').bind(code, userId, reason, text, Date.now()),
    noticeRow(env.DB, 'hidden', TO_HIDE, code, L.hideReports),
    env.DB.prepare(`UPDATE community_team SET hidden = 1 WHERE ${TO_HIDE}`).bind(code, L.hideReports),
  ])
  if (!hidden.meta.changes) return
  const team = await env.DB.prepare('SELECT t.name, t.note, u.username FROM community_team t JOIN user u ON u.id = t.user_id WHERE t.code = ?')
    .bind(code).first<{ name: string; note: string; username: string }>()
  const { results } = await env.DB.prepare(`SELECT r.reason, r.text FROM community_report r JOIN community_team ON ${COUNTED} WHERE r.code = ? ORDER BY r.created_at`)
    .bind(code).all<{ reason: string; text: string }>()
  if (team) await sendHiddenTeam(env.FEEDBACK_TO, { code, ...team, reports: results })
}

/** Chi gestisce il sito: rimette un team nascosto o lo toglie. false = il team non c'è più. */
export async function restoreTeam(db: D1Database, code: string): Promise<boolean> {
  const [, restored] = await db.batch([
    noticeRow(db, 'restored', 'code = ? AND hidden = 1', code),
    db.prepare('UPDATE community_team SET hidden = 0, cleared = ? WHERE code = ?').bind(Date.now(), code),
  ])
  return restored.meta.changes > 0
}

/** Per "Scarica i miei dati". */
export async function exportCommunity(db: D1Database, userId: string) {
  const [teams, likes, reports, notices] = await db.batch([
    db.prepare('SELECT code, name, note, format, text, likes, hidden, created_at AS createdAt, updated_at AS updatedAt FROM community_team WHERE user_id = ? ORDER BY created_at').bind(userId),
    db.prepare('SELECT code, created_at AS createdAt FROM community_like WHERE user_id = ? ORDER BY created_at').bind(userId),
    db.prepare('SELECT code, reason, text, created_at AS createdAt FROM community_report WHERE user_id = ? ORDER BY created_at').bind(userId),
    db.prepare('SELECT code, name, kind, created_at AS createdAt FROM community_notice WHERE user_id = ? ORDER BY created_at').bind(userId),
  ])
  return { teams: teams.results, likes: likes.results, reports: reports.results, notices: notices.results }
}
