import { afterEach, describe, expect, it, vi } from 'vitest'
import { catchEmails, postJson } from './helpers'

const post = (path: string, body: unknown) => postJson(`/auth${path}`, '', body)

afterEach(() => vi.restoreAllMocks())

describe('email degli account', () => {
  it("iscrizione manda l'email di conferma con il link", async () => {
    const sent = catchEmails()
    await post('/sign-up/email', { email: 'v@b.it', password: 'password1', username: 'utente_v' })
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].to).toBe('v@b.it')
    expect(sent[0].text).toContain('/api/auth/verify-email?token=')
  })

  it('password dimenticata manda il link', async () => {
    await post('/sign-up/email', { email: 'r@b.it', password: 'password1', username: 'utente_r' })
    const sent = catchEmails()
    const response = await post('/request-password-reset', { email: 'r@b.it', redirectTo: 'https://dreamdex.dev/' })
    expect(response.status).toBe(200)
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0].to).toBe('r@b.it')
    expect(sent[0].text).toContain('/api/auth/reset-password/')
  })

  it('email sconosciuta: stessa risposta, nessuna email', async () => {
    const sent = catchEmails()
    const response = await post('/request-password-reset', { email: 'nessuno@b.it', redirectTo: 'https://dreamdex.dev/' })
    expect(response.status).toBe(200)
    await new Promise((r) => setTimeout(r, 50))
    expect(sent).toHaveLength(0)
  })
})
