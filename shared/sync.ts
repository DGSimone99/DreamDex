/** Forme dei dati della sincronizzazione, uguali per il sito e per il server. */

/**
 * Limiti per persona: oltre, il server rifiuta quel team o quel documento (gli altri si salvano). `pushTeams` = team per
 * invio (D1 ha un tetto di query per richiesta: il sito ne manda a pezzi); `tombstones` = lapidi tenute, le più vecchie
 * si tolgono.
 */
export const SYNC_LIMITS = { teams: 500, teamBytes: 20_000, docBytes: 200_000, pushTeams: 25, tombstones: 1000 } as const

/** I documenti sincronizzati interi: liste (preferiti e ban) e set salvati. */
export type DocKind = 'lists' | 'mySets'

/** Un team salvato. `extra` è JSON (preferiti, personalizzati, formato); `deletedAt` segna una cancellazione. */
export interface SyncTeam {
  id: string
  name: string
  text: string
  extra: string
  updatedAt: number
  deletedAt: number | null
}

/** Un documento: `data` è il JSON di UserLists o MySets. */
export interface SyncDoc {
  kind: DocKind
  data: string
  updatedAt: number
}

/** Risposta di GET /api/sync: le modifiche dopo `since` e il contatore attuale del server. */
export interface SyncPull {
  seq: number
  teams: SyncTeam[]
  docs: SyncDoc[]
}

/** Corpo di POST /api/sync. */
export interface SyncPush {
  teams: SyncTeam[]
  docs: SyncDoc[]
}

export type RejectReason = 'tooBig' | 'tooMany' | 'badShape'

/** Risposta di POST /api/sync: quello che il server ha salvato (o tenuto, se più recente) e quello che ha rifiutato. */
export interface SyncPushResult {
  seq: number
  teams: SyncTeam[]
  docs: SyncDoc[]
  rejected: { id: string; reason: RejectReason }[]
}
