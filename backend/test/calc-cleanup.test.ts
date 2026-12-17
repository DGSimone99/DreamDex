import { createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import worker from '../src/index'

const DAY = 24 * 60 * 60 * 1000

it('la pulizia giornaliera toglie i voti in cache più vecchi di 14 giorni', async () => {
  const now = Date.now()
  await env.DB.batch([
    env.DB.prepare('INSERT INTO calc_cache (key, value, created_at) VALUES (?, ?, ?)').bind('vecchio', 'null', now - 15 * DAY),
    env.DB.prepare('INSERT INTO calc_cache (key, value, created_at) VALUES (?, ?, ?)').bind('recente', 'null', now - 13 * DAY),
  ])
  const ctx = createExecutionContext()
  await worker.scheduled!(createScheduledController({ scheduledTime: now, cron: '0 4 * * *' }), env, ctx)
  await waitOnExecutionContext(ctx)
  const keys = (await env.DB.prepare("SELECT key FROM calc_cache WHERE key IN ('vecchio', 'recente')").all<{ key: string }>()).results
  expect(keys.map((r) => r.key)).toEqual(['recente'])
})
