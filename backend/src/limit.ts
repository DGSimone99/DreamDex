/**
 * Limite di richieste per chiave (es. "feedback:<ip>"): al massimo `max` in `window` secondi. Usa la tabella rateLimit
 * di Better Auth (sta nel database: su Cloudflare ogni richiesta può arrivare a una copia diversa del server).
 * true = si può, false = troppe.
 */
export async function allow(db: D1Database, key: string, max: number, windowSeconds: number): Promise<boolean> {
  const now = Date.now()
  const row = await db.prepare('SELECT count, lastRequest FROM rateLimit WHERE key = ?').bind(key).first<{ count: number; lastRequest: number }>()
  if (!row || now - row.lastRequest > windowSeconds * 1000) {
    await db.prepare('INSERT INTO rateLimit (id, key, count, lastRequest) VALUES (?, ?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = 1, lastRequest = excluded.lastRequest')
      .bind(crypto.randomUUID(), key, now).run()
    return true
  }
  if (row.count >= max) return false
  await db.prepare('UPDATE rateLimit SET count = count + 1 WHERE key = ?').bind(key).run()
  return true
}
