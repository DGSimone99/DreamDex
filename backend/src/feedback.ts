import { Hono } from 'hono'
import { z } from 'zod'
import { mailer } from './email'
import { allow } from './limit'

/** Al massimo 5 segnalazioni ogni 10 minuti per indirizzo IP. */
const LIMIT = { max: 5, window: 10 * 60 }

const KIND_NAME = { bug: 'Bug', grade: 'Voto', idea: 'Idea', other: 'Altro' } as const

const feedbackSchema = z.object({
  kind: z.enum(['bug', 'grade', 'idea', 'other']),
  message: z.string().trim().min(1).max(5000),
  email: z.email().max(254).optional(),
  // Il link al team (dal sito) e il formato, se chi scrive lo allega
  team: z.url().max(8000).optional(),
  format: z.string().max(80).optional(),
  version: z.string().max(40).optional(),
  lang: z.enum(['it', 'en']).optional(),
  // Campo nascosto nel modulo: lo riempiono solo i programmi che mandano spam
  website: z.string().max(0).optional(),
})

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** POST /api/feedback: Segnala o suggerisci. Arriva per email a FEEDBACK_TO; si risponde direttamente a chi scrive. */
export const feedbackRoutes = new Hono<{ Bindings: Env }>()
  .post('/', async (c) => {
    const body = feedbackSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'badRequest' }, 400)
    const ip = c.req.header('cf-connecting-ip') ?? 'unknown'
    if (!(await allow(c.env.DB, `feedback:${ip}`, LIMIT.max, LIMIT.window))) return c.json({ error: 'tooMany' }, 429)
    const f = body.data
    const lines = [
      f.message,
      '',
      `Tipo: ${KIND_NAME[f.kind]}`,
      `Email: ${f.email ?? '(nessuna)'}`,
      ...(f.team ? [`Team: ${f.team}`, `Formato: ${f.format ?? '?'}`] : []),
      `Versione: ${f.version ?? '?'} · Lingua: ${f.lang ?? '?'}`,
    ]
    try {
      await mailer.send({
        to: c.env.FEEDBACK_TO,
        subject: `DreamDex · ${KIND_NAME[f.kind]}: ${f.message.slice(0, 60).replace(/\s+/g, ' ')}`,
        text: lines.join('\n'),
        html: `<p style="white-space:pre-wrap">${escape(f.message)}</p><hr>${lines.slice(2).map((l) => escape(l)).join('<br>')}`,
        ...(f.email ? { replyTo: f.email } : {}),
      })
    } catch (error) {
      console.error('Segnalazione non inviata', error)
      return c.json({ error: 'notSent' }, 502)
    }
    return c.json({ ok: true })
  })
