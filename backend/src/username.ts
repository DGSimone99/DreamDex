// Nomi utente: da 3 a 20 caratteri, solo lettere, numeri e _
export const USERNAME_MIN = 3
export const USERNAME_MAX = 20

export const isValidUsername = (username: string) => /^[A-Za-z0-9_]+$/.test(username)

/** Il nome mostrato da Google o Discord ridotto a un nome utente valido (senza accenti né spazi). */
export function usernameBase(name: string | null | undefined): string {
  const clean = (name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_]/g, '')
    .slice(0, USERNAME_MAX)
  return clean.length >= USERNAME_MIN ? clean : 'Allenatore'
}

/**
 * Un nome utente libero per chi entra con Google o Discord: il nome del profilo, oppure lo stesso con un numero in fondo
 * se è già preso. Il controllo è senza maiuscole (nel database il nome utente è sempre minuscolo).
 */
export async function freeUsername(db: D1Database, name: string | null | undefined): Promise<string> {
  const base = usernameBase(name)
  const taken = async (candidate: string) =>
    (await db.prepare('SELECT 1 FROM user WHERE username = ?').bind(candidate.toLowerCase()).first()) !== null
  if (!(await taken(base))) return base
  // Numeri a caso sempre più lunghi: pochi tentativi anche se tanti hanno lo stesso nome
  for (let digits = 2; digits <= 8; digits++) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const suffix = String(Math.floor(Math.random() * 10 ** digits)).padStart(digits, '0')
      const candidate = base.slice(0, USERNAME_MAX - suffix.length) + suffix
      if (!(await taken(candidate))) return candidate
    }
  }
  throw new Error('Nessun nome utente libero')
}
