/** Forme dei dati della scheda Trainer, uguali per il sito e per il server. */

/** Limiti del profilo: oltre, il server rifiuta la modifica. `imageBytes` vale per ogni file dell'immagine. */
export const TRAINER_LIMITS = {
  bio: 300,
  mons: 6,
  showcase: 3,
  speciesName: 40,
  teamName: 60,
  teamText: 6000,
  formatJson: 1000,
  imageBytes: 204_800,
  imageChangesPerHour: 10,
} as const

/** Un team preferito: copia ferma di un team salvato. `choice` è la scelta del formato (forma decisa dal sito). */
export interface ShowcaseTeam {
  slot: 1 | 2 | 3
  name: string
  choice: unknown | null
  text: string
  copiedAt: number
}

/**
 * La scheda pubblica di un Trainer (GET /api/trainer/:name). Mai l'email né il nome del profilo Google/Discord.
 * `name` = il nome utente come l'ha scritto; `since` = iscrizione in millisecondi; `image` e `preview` = indirizzi
 * dell'immagine per il sito e per le anteprime dei link (null = l'iniziale).
 */
export interface TrainerProfile {
  name: string
  since: number
  bio: string
  mons: string[]
  format: unknown | null
  image: string | null
  preview: string | null
  showcase: ShowcaseTeam[]
}
