import type { TrainerProfile } from '../../shared/trainer';
import { call } from '../account/api';

/** Le chiamate al server per la scheda Trainer. Gli errori sono AuthFailure (down, notFound, limit, other…). */
export const trainerApi = {
  get: (name: string) => call<TrainerProfile>(`/api/trainer/${encodeURIComponent(name)}`),
  patch: (changes: { bio?: string; mons?: string[]; format?: unknown }) => call<TrainerProfile>('/api/me/profile', changes, 'PATCH'),
  addShowcase: (team: { name: string; text: string; choice: unknown }) => call<TrainerProfile>('/api/me/showcase', team, 'POST'),
  putShowcase: (slot: number, team: { name: string; text: string; choice: unknown }) => call<TrainerProfile>(`/api/me/showcase/${slot}`, team, 'PUT'),
  deleteShowcase: (slot: number) => call<TrainerProfile>(`/api/me/showcase/${slot}`, undefined, 'DELETE'),
  /** L'immagine ritagliata: per il sito e per le anteprime dei link. */
  putImage: (site: Blob, preview: Blob) => {
    const form = new FormData();
    form.append('image', site, 'image.webp');
    form.append('preview', preview, 'preview.jpg');
    return call<TrainerProfile>('/api/me/image', form, 'PUT');
  },
  deleteImage: () => call<TrainerProfile>('/api/me/image', undefined, 'DELETE'),
};
