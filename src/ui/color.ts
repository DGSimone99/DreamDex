/** "#rrggbb" → [r, g, b] da 0 a 255. */
export const hexToRgb = (hex: string): number[] => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/** La luminanza relativa di un colore (WCAG): per il contrasto fra testo e fondo. */
export function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map(c => c / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
