import { Hono } from 'hono'
import * as z from 'zod'
import { TRAINER_LIMITS as L } from '../../../shared/trainer'
import { allow } from '../limit'
import type { AppEnv } from '../session'
import { CONTENT_TYPE, imageType, type ImageType } from '../files'
import { removeImage, storeImage } from './images'
import { addShowcase, deleteShowcase, patchProfile, publicProfile, putShowcase, usernameOf } from './profile'

/** /api/trainer/:name: la scheda pubblica di un Trainer, anche senza account. */
export const trainerRoutes = new Hono<AppEnv>().get('/:name', async (c) => {
  const profile = await publicProfile(c.env.DB, c.req.param('name'))
  c.header('cache-control', 'no-store')
  if (!profile) return c.json({ error: 'notFound' }, 404)
  return c.json(profile)
})

/** /api/img/:file: le immagini dei Trainer e dei team pubblicati, con un nome nuovo a ogni cambio (quindi cache lunghissima). */
export const imageRoutes = new Hono<AppEnv>().get('/:file', async (c) => {
  const file = c.req.param('file')
  const type = file.split('.').pop() as ImageType
  const object = CONTENT_TYPE[type] ? await c.env.IMAGES.get(file) : null
  if (!object) return c.json({ error: 'notFound' }, 404)
  return c.body(object.body, 200, { 'content-type': CONTENT_TYPE[type], 'cache-control': 'public, max-age=31536000, immutable' })
})

/** Un campo del modulo come byte di un'immagine accettata: null = assente, 'bad' = non immagine, 'big' = oltre il limite. */
async function imageField(form: FormData, name: string): Promise<Uint8Array | null | 'bad' | 'big'> {
  const value = form.get(name)
  if (value === null) return null
  if (typeof value === 'string') return 'bad'
  if (value.size > L.imageBytes) return 'big'
  const bytes = new Uint8Array(await value.arrayBuffer())
  return imageType(bytes) ? bytes : 'bad'
}

/** Un valore JSON qualunque, salvato come testo se non supera `max` caratteri (null resta null). */
const jsonText = (max: number) =>
  z.unknown().transform((value, ctx) => {
    if (value === null) return null
    const text = JSON.stringify(value)
    if (text === undefined || text.length > max) {
      ctx.addIssue({ code: 'custom', message: 'too long' })
      return z.NEVER
    }
    return text
  })

const profileSchema = z.object({
  bio: z.string().max(L.bio).optional(),
  mons: z
    .array(z.string().min(1).max(L.speciesName))
    .max(L.mons)
    .refine((mons) => new Set(mons).size === mons.length)
    .optional(),
  format: jsonText(L.formatJson).optional(),
})

const showcaseSchema = z.object({
  name: z.string().min(1).max(L.teamName),
  text: z.string().min(1).max(L.teamText),
  choice: jsonText(L.formatJson),
})

const slotOf = (value: string) => {
  const slot = Number(value)
  return Number.isInteger(slot) && slot >= 1 && slot <= L.showcase ? slot : null
}

/** /api/me/...: modifiche alla propria scheda (montate in me.ts, dopo il controllo della sessione). */
export const trainerMeRoutes = new Hono<AppEnv>()
  .patch('/profile', async (c) => {
    const body = profileSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'badRequest' }, 400)
    const userId = c.get('userId')
    await patchProfile(c.env.DB, userId, body.data)
    return c.json(await publicProfile(c.env.DB, await usernameOf(c.env.DB, userId)))
  })
  // POST /api/me/showcase: nuovo team preferito nel primo posto libero (409 se i 3 posti sono pieni)
  .post('/showcase', async (c) => {
    const body = showcaseSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'badRequest' }, 400)
    const userId = c.get('userId')
    if (!(await addShowcase(c.env.DB, userId, body.data))) return c.json({ error: 'full' }, 409)
    return c.json(await publicProfile(c.env.DB, await usernameOf(c.env.DB, userId)))
  })
  .put('/showcase/:slot', async (c) => {
    const slot = slotOf(c.req.param('slot'))
    const body = showcaseSchema.safeParse(await c.req.json().catch(() => null))
    if (slot === null || !body.success) return c.json({ error: 'badRequest' }, 400)
    const userId = c.get('userId')
    await putShowcase(c.env.DB, userId, slot, body.data)
    return c.json(await publicProfile(c.env.DB, await usernameOf(c.env.DB, userId)))
  })
  // PUT /api/me/image: campi `image` (per il sito) e `preview` (facoltativo, per le anteprime dei link)
  .put('/image', async (c) => {
    // Le due immagini insieme non superano mai il doppio del limite (più le intestazioni): oltre, si rifiuta senza leggere
    if (Number(c.req.header('content-length') ?? 0) > 2 * L.imageBytes + 16_384) return c.json({ error: 'tooBig' }, 413)
    const form = await c.req.formData().catch(() => null)
    if (!form) return c.json({ error: 'badImage' }, 400)
    const site = await imageField(form, 'image')
    const preview = await imageField(form, 'preview')
    if (site === 'big' || preview === 'big') return c.json({ error: 'tooBig' }, 413)
    if (site === null || site === 'bad' || preview === 'bad') return c.json({ error: 'badImage' }, 400)
    const userId = c.get('userId')
    if (!(await allow(c.env.DB, `image:${userId}`, L.imageChangesPerHour, 3600))) return c.json({ error: 'limit' }, 429)
    await storeImage(c.env, userId, site, preview)
    return c.json(await publicProfile(c.env.DB, await usernameOf(c.env.DB, userId)))
  })
  .delete('/image', async (c) => {
    const userId = c.get('userId')
    await removeImage(c.env, userId)
    return c.json(await publicProfile(c.env.DB, await usernameOf(c.env.DB, userId)))
  })
  .delete('/showcase/:slot', async (c) => {
    const slot = slotOf(c.req.param('slot'))
    if (slot === null) return c.json({ error: 'badRequest' }, 400)
    const userId = c.get('userId')
    await deleteShowcase(c.env.DB, userId, slot)
    return c.json(await publicProfile(c.env.DB, await usernameOf(c.env.DB, userId)))
  })
