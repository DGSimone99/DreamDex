import { exports } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mailer, type EmailMessage } from '../src/email'
import { newIp } from './helpers'

const send = (body: unknown, ip = newIp()) =>
  exports.default.fetch('https://dreamdex.dev/api/feedback', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://dreamdex.dev', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  })

function catchEmails() {
  const sent: EmailMessage[] = []
  vi.spyOn(mailer, 'send').mockImplementation(async (message) => void sent.push(message))
  return sent
}

afterEach(() => vi.restoreAllMocks())

describe('segnalazioni', () => {
  it("arriva per email a feedback@, con tipo, team e risposta a chi scrive", async () => {
    const sent = catchEmails()
    const response = await send({ kind: 'bug', message: 'Il voto non si aggiorna', email: 'tizio@esempio.it',
      team: 'https://dreamdex.dev/#t=abc', format: 'ou', version: '1.0', lang: 'it' })
    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe('feedback@dreamdex.dev')
    expect(sent[0].replyTo).toBe('tizio@esempio.it')
    expect(sent[0].subject).toContain('Bug')
    expect(sent[0].text).toContain('Il voto non si aggiorna')
    expect(sent[0].text).toContain('https://dreamdex.dev/#t=abc')
  })

  it('senza email: nessun indirizzo di risposta; il testo non diventa HTML', async () => {
    const sent = catchEmails()
    await send({ kind: 'idea', message: '<b>ciao</b>' })
    expect(sent[0].replyTo).toBeUndefined()
    expect(sent[0].html).toContain('&#60;b&#62;ciao')
  })

  it('messaggio vuoto, tipo sconosciuto o campo nascosto pieno: rifiutato, niente email', async () => {
    const sent = catchEmails()
    expect((await send({ kind: 'bug', message: '   ' })).status).toBe(400)
    expect((await send({ kind: 'spam', message: 'x' })).status).toBe(400)
    expect((await send({ kind: 'bug', message: 'x', website: 'http://spam' })).status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('al massimo 5 ogni 10 minuti dallo stesso indirizzo', async () => {
    const sent = catchEmails()
    const ip = newIp()
    for (let i = 0; i < 5; i++) expect((await send({ kind: 'other', message: `n${i}` }, ip)).status).toBe(200)
    expect((await send({ kind: 'other', message: 'troppo' }, ip)).status).toBe(429)
    expect((await send({ kind: 'other', message: 'altro ip' })).status).toBe(200)
    expect(sent).toHaveLength(6)
  })

  it('Resend non risponde: 502, così il sito propone le altre strade', async () => {
    vi.spyOn(mailer, 'send').mockRejectedValue(new Error('giù'))
    expect((await send({ kind: 'bug', message: 'x' })).status).toBe(502)
  })
})
