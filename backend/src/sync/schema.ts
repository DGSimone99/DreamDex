import { z } from 'zod'
import { SYNC_LIMITS } from '../../../shared/sync'

// Solo forma e dimensione: il contenuto (Pokémon, mosse, formati) lo controlla il sito quando legge
const millis = z.number().int().nonnegative()

export const teamSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string(),
  text: z.string(),
  extra: z.string(),
  updatedAt: millis,
  deletedAt: millis.nullable(),
})

export const docSchema = z.object({
  kind: z.enum(['lists', 'mySets']),
  data: z.string(),
  updatedAt: millis,
})

/** Il corpo: due elenchi (non troppo lunghi); ogni voce si controlla a parte, così una voce rotta non ferma le altre. */
export const pushSchema = z.object({
  teams: z.array(z.unknown()).max(SYNC_LIMITS.pushTeams),
  docs: z.array(z.unknown()).max(10),
})
