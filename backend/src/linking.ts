/**
 * Si può aggiungere questo modo di accesso (Google, Discord) all'utente? Better Auth collega da solo un accesso social
 * a un account con la stessa email se il provider la dà per verificata; qui si chiede anche che l'account esistente
 * abbia confermato la sua email. Altrimenti chi si iscrive con l'email di un altro (senza confermarla) si ritroverebbe
 * collegato il Google vero di quella persona.
 */
export async function canLinkAccount(db: D1Database, account: { userId: string; providerId: string }): Promise<boolean> {
  if (account.providerId === 'credential') return true
  const row = await db
    .prepare('SELECT u.emailVerified AS verified, (SELECT COUNT(*) FROM account a WHERE a.userId = u.id) AS accounts FROM user u WHERE u.id = ?')
    .bind(account.userId)
    .first<{ verified: number; accounts: number }>()
  // Utente nuovo, appena creato da questo accesso social: niente da proteggere
  if (!row || row.accounts === 0) return true
  return row.verified === 1
}
