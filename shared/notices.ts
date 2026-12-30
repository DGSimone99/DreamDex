/** Notifiche "Per te": forme dei dati, uguali per il sito e per il server. */

/** Quanti avvisi al massimo, dal più nuovo. */
export const NOTICES_MAX = 50

interface Base {
  /** Codice e nome del team. */
  code: string
  name: string
  at: number
  /** Arrivato dopo l'ultima volta che si è letto. */
  fresh: boolean
}

export type Notice =
  /** Mi piace a un proprio team: chi l'ha messo per ultimo e quanti sono in tutto. */
  | (Base & { kind: 'like'; from: string; count: number })
  /** Dopo le segnalazioni: nascosto, rimesso, tolto. Chi ha segnalato non si dice mai. */
  | (Base & { kind: 'hidden' | 'restored' | 'removed' })
