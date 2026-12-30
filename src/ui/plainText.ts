/** Testo da confrontare in una ricerca: minuscolo, senza accenti. */
export const plainText = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
