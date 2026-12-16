import { SYNC_LIMITS, type RejectReason, type SyncDoc, type SyncPushResult, type SyncTeam } from '../../../shared/sync'
import { toDoc, toTeam } from './pull'
import { docSchema, teamSchema } from './schema'

const bytes = (...parts: string[]) => parts.reduce((sum, s) => sum + new TextEncoder().encode(s).length, 0)

// Il contatore della persona dentro la stessa transazione delle scritture: tutte le righe di questo invio ricevono il
// numero nuovo, anche se due invii arrivano insieme
const SEQ = '(SELECT seq FROM sync_seq WHERE user_id = ?)'

/**
 * Salva le modifiche di una persona. Per ogni team e documento vince l'updatedAt più recente: se quello salvato è più
 * recente (o uguale) resta, e torna nella risposta perché il browser lo adotti. Le voci rotte, troppo grandi o oltre il
 * limite di team si rifiutano una per una.
 */
export async function push(db: D1Database, userId: string, body: { teams: unknown[]; docs: unknown[] }): Promise<SyncPushResult> {
  const rejected: { id: string; reason: RejectReason }[] = []
  const reject = (id: unknown, reason: RejectReason) => rejected.push({ id: typeof id === 'string' ? id : String(id ?? ''), reason })

  // Quello che c'è già: per i team solo i campi piccoli, per i documenti tutto (sono due)
  const [teamRows, docRows] = await db.batch([
    db.prepare('SELECT id, updated_at, deleted_at FROM teams WHERE user_id = ?').bind(userId),
    db.prepare('SELECT kind, data, updated_at FROM user_docs WHERE user_id = ?').bind(userId),
  ])
  const stored = new Map((teamRows.results as { id: string; updated_at: number; deleted_at: number | null }[]).map((r) => [r.id, r]))
  const storedDocs = new Map((docRows.results as { kind: SyncDoc['kind']; data: string; updated_at: number }[]).map((r) => [r.kind, r]))
  let live = [...stored.values()].filter((r) => r.deleted_at === null).length

  const writes: D1PreparedStatement[] = []
  const saved: SyncTeam[] = []
  const kept: string[] = []

  for (const raw of body.teams) {
    const parsed = teamSchema.safeParse(raw)
    if (!parsed.success) { reject((raw as { id?: unknown } | null)?.id, 'badShape'); continue }
    // Una lapide non porta il contenuto: niente spazio occupato da team cancellati
    const team = parsed.data.deletedAt === null ? parsed.data : { ...parsed.data, name: '', text: '', extra: '{}' }
    if (bytes(team.name, team.text, team.extra) > SYNC_LIMITS.teamBytes) { reject(team.id, 'tooBig'); continue }
    const old = stored.get(team.id)
    if (old && old.updated_at >= team.updatedAt) { kept.push(team.id); continue }
    const wasLive = !!old && old.deleted_at === null
    const isLive = team.deletedAt === null
    if (isLive && !wasLive && live >= SYNC_LIMITS.teams) { reject(team.id, 'tooMany'); continue }
    live += Number(isLive) - Number(wasLive)
    stored.set(team.id, { id: team.id, updated_at: team.updatedAt, deleted_at: team.deletedAt })
    writes.push(
      db.prepare(
        `INSERT INTO teams (id, user_id, name, text, extra, updated_at, deleted_at, seq) VALUES (?, ?, ?, ?, ?, ?, ?, ${SEQ})
         ON CONFLICT (user_id, id) DO UPDATE SET name = excluded.name, text = excluded.text, extra = excluded.extra,
           updated_at = excluded.updated_at, deleted_at = excluded.deleted_at, seq = excluded.seq
         WHERE excluded.updated_at > teams.updated_at`,
      ).bind(team.id, userId, team.name, team.text, team.extra, team.updatedAt, team.deletedAt, userId),
    )
    saved.push(team)
  }

  const docs: SyncDoc[] = []
  for (const raw of body.docs) {
    const parsed = docSchema.safeParse(raw)
    if (!parsed.success) { reject((raw as { kind?: unknown } | null)?.kind, 'badShape'); continue }
    const doc = parsed.data
    if (bytes(doc.data) > SYNC_LIMITS.docBytes) { reject(doc.kind, 'tooBig'); continue }
    const old = storedDocs.get(doc.kind)
    if (old && old.updated_at >= doc.updatedAt) { docs.push(toDoc(old)); continue }
    writes.push(
      db.prepare(
        `INSERT INTO user_docs (user_id, kind, data, updated_at, seq) VALUES (?, ?, ?, ?, ${SEQ})
         ON CONFLICT (user_id, kind) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, seq = excluded.seq
         WHERE excluded.updated_at > user_docs.updated_at`,
      ).bind(userId, doc.kind, doc.data, doc.updatedAt, userId),
    )
    docs.push(doc)
  }

  // Scritture e contatore insieme: o tutto o niente
  const bump = db.prepare('INSERT INTO sync_seq (user_id, seq) VALUES (?, 1) ON CONFLICT (user_id) DO UPDATE SET seq = seq + 1').bind(userId)
  const readSeq = db.prepare('SELECT seq FROM sync_seq WHERE user_id = ?').bind(userId)
  // Troppe lapidi: si tolgono le più vecchie
  if (saved.some((t) => t.deletedAt !== null)) {
    writes.push(
      db.prepare(
        `DELETE FROM teams WHERE user_id = ? AND deleted_at IS NOT NULL AND id NOT IN
         (SELECT id FROM teams WHERE user_id = ? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT ?)`,
      ).bind(userId, userId, SYNC_LIMITS.tombstones),
    )
  }
  // I team tenuti in una query sola (una per team supererebbe il tetto di D1)
  const keptRows = db
    .prepare('SELECT id, name, text, extra, updated_at, deleted_at FROM teams WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))')
    .bind(userId, JSON.stringify(kept))
  const results = await db.batch([...(writes.length ? [bump, ...writes] : []), readSeq, ...(kept.length ? [keptRows] : [])])
  const tail = results.slice(writes.length ? writes.length + 1 : 0)

  return {
    seq: (tail[0].results[0] as { seq: number } | undefined)?.seq ?? 0,
    teams: [...saved, ...((tail[1]?.results ?? []) as Parameters<typeof toTeam>[0][]).map(toTeam)],
    docs,
    rejected,
  }
}
