import type { Lang } from '../i18n';

/** Una pubblicazione del sito: data (AAAA-MM-GG, fa anche da codice), titolo e punti, in ogni lingua. */
export interface News { date: string; title: Record<Lang, string>; points: Record<Lang, readonly string[]> }

/** Le note di aggiornamento, dalla più nuova. A ogni pubblicazione con novità da raccontare se ne aggiunge una in cima. */
export const NEWS: readonly News[] = [
  {
    date: '2026-12-30',
    title: { it: 'Arriva la Community', en: 'The Community is here' },
    points: {
      it: [
        'Pubblica i tuoi team, guarda quelli degli altri Trainer e quelli da torneo, metti mi piace e usali con un clic.',
        'In Analisi i Consigli prendono il posto del Coaching: scegli un problema e vedi chi lo risolve.',
        'Le regole del voto sono state riviste: i tuoi team possono avere un voto diverso da prima.',
        'La campanella ti dice cosa succede ai tuoi team pubblicati e cosa cambia nel sito.',
      ],
      en: [
        'Publish your teams, browse the ones from other Trainers and from tournaments, like them and use them in one click.',
        'In Analysis, Tips take the place of Coaching: pick a problem and see who solves it.',
        'The grading rules have been revised: your teams may get a different grade than before.',
        'The bell tells you what happens to your published teams and what changes on the site.',
      ],
    },
  },
];

const SEEN_KEY = 'dreamdex.news.seen';
/** La data dell'ultima novità letta in questo browser ('' = nessuna). */
export function loadNewsSeen(): string {
  try { return localStorage.getItem(SEEN_KEY) ?? ''; } catch { return ''; }
}
export function saveNewsSeen(date: string): void {
  try { localStorage.setItem(SEEN_KEY, date); } catch { /* niente archivio */ }
}
