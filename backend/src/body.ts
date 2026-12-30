import { createMiddleware } from 'hono/factory'
import type * as z from 'zod'

/** Il corpo JSON della richiesta, controllato con `schema`: finisce in c.get('body'). Se non va bene: 400. */
export const jsonBody = <S extends z.ZodType>(schema: S) =>
  createMiddleware<{ Variables: { body: z.output<S> } }>(async (c, next) => {
    const body = schema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'badRequest' }, 400)
    c.set('body', body.data)
    await next()
  })
