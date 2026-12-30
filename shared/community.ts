/** Community: forme dei dati e limiti, uguali per il sito e per il server. */

export const COMMUNITY_LIMITS = {
  name: 60,
  note: 500,
  teamText: 6000,
  perTrainer: 50,
  publishPerHour: 10,
  editsPerHour: 30,
  /** Team per volta nella lista. */
  page: 24,
  /** Segnalazioni di Trainer diversi che nascondono un team. */
  hideReports: 3,
  /** Sotto questi team dei Trainer nel formato la Community si apre su Torneo. */
  torneoUntil: 20,
  searchMons: 6,
  reportText: 300,
} as const

/** I formati in cui si pubblica (gli id del sito): solo i Competitivi, uno alla volta. */
export const COMMUNITY_FORMATS = ['ou', 'natdexdoubles', 'gen9ou', 'gen9doublesou'] as const
export type CommunityFormat = (typeof COMMUNITY_FORMATS)[number]

/** Le aree del voto (le stesse chiavi del motore). */
export type AreaId = 'strength' | 'defense' | 'speed' | 'meta'

/** Il voto di un team in forma corta: lo calcola il server (o, per i team da torneo, la pubblicazione del sito). */
export interface TeamVote {
  overall: number
  grade: string
  areas: Record<AreaId, number>
  teamType: string
  styles: string[]
}

export type CommunitySort = 'recent' | 'liked' | 'vote' | 'similar'

export const REPORT_REASONS = ['offensive', 'spam', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/** Un team pubblicato. Mai l'email né il nome del profilo Google/Discord. */
export interface PublishedTeam {
  code: string
  trainer: { name: string; image: string | null }
  name: string
  note: string
  format: CommunityFormat
  /** Il team in formato Showdown, nell'ordine scelto: il primo sta al centro della Sala d'Onore. */
  text: string
  /** null = il server lo sta ancora calcolando. */
  vote: TeamVote | null
  likes: number
  liked: boolean
  mine: boolean
  /** Il team salvato da cui viene (solo per il proprietario). */
  savedId: string | null
  /** Nascosto dalle segnalazioni (lo vedono solo il proprietario e chi gestisce il sito). */
  hidden: boolean
  createdAt: number
  updatedAt: number
}

export interface TeamPage {
  teams: PublishedTeam[]
  next: string | null
  total: number
}

/** Quello che si manda per pubblicare o modificare: il voto non c'è, lo calcola il server. */
export interface PublishBody {
  savedId: string | null
  name: string
  note: string
  format: CommunityFormat
  text: string
}

/**
 * Sala d'Onore: i sei posti in cerchio, uguali nel sito (HallScene) e nell'immagine del link. Il primo al centro, poi tre a
 * destra e due a sinistra, sempre più lontani: più piccoli, più in alto, più scuri. `x` = centro (frazione della larghezza);
 * `bottom` e `size` in frazioni dell'altezza; `shade` = luce.
 */
export const HALL_PLACES: { x: number; bottom: number; size: number; shade: number }[] = [
  { x: 0.45, bottom: 0.1, size: 0.854, shade: 1 },
  { x: 0.63, bottom: 0.2, size: 0.607, shade: 0.94 },
  { x: 0.77, bottom: 0.337, size: 0.472, shade: 0.82 },
  { x: 0.89, bottom: 0.449, size: 0.371, shade: 0.7 },
  { x: 0.13, bottom: 0.337, size: 0.472, shade: 0.82 },
  { x: 0.27, bottom: 0.2, size: 0.607, shade: 0.94 },
]
