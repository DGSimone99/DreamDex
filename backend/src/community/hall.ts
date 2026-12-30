import { convertIndexedToRgb, decode, encode } from 'fast-png'
import { HALL_PLACES } from '../../../shared/community'
import { FEET_ROW, FEET_X, SPRITE_FEET } from '../../../src/ui/spriteFeet'

const WIDTH = 1200, HEIGHT = 630, SPRITE = 96

type Rgb = [number, number, number]
const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Rgb

/** I punti di uno sprite, 4 byte l'uno; null se non è un'immagine PNG che si legge. */
function pixels(bytes: Uint8Array): { width: number; height: number; at: (x: number, y: number) => [number, number, number, number] } | null {
  try {
    const image = decode(bytes)
    const channels = image.palette ? image.palette[0].length : image.channels
    const data = image.palette ? convertIndexedToRgb(image) : image.data
    const grey = channels < 3
    return { width: image.width, height: image.height, at: (x, y) => {
      const i = (y * image.width + x) * channels
      const alpha = channels === 4 ? data[i + 3] : channels === 2 ? data[i + 1] : 255
      return grey ? [data[i], data[i], data[i], alpha] : [data[i], data[i + 1], data[i + 2], alpha]
    } }
  } catch {
    return null
  }
}

/**
 * L'anteprima del link di un team: la Sala d'Onore del sito (HallScene, stessi posti) in un PNG 1200×630. Niente testo:
 * nome e voto stanno nel titolo dell'anteprima, e il voto può cambiare. Uno sprite che non esiste lascia il posto vuoto; se uno
 * non arriva, o non ce n'è nessuno, non si disegna (errore: si riprova).
 */
export async function drawHall(mons: { sprite: string; color: string }[], loadSprite: (id: string) => Promise<Uint8Array | null>): Promise<Uint8Array> {
  const found = await Promise.all(mons.map(async ({ sprite }) => {
    const bytes = await loadSprite(sprite)
    return bytes && pixels(bytes)
  }))
  if (!found.some(Boolean)) throw new Error('Nessuno sprite')
  const out = new Uint8Array(WIDTH * HEIGHT * 3)
  const light = rgb(mons[0].color)
  const paint = (x: number, y: number, color: Rgb, alpha: number) => {
    const i = (y * WIDTH + x) * 3
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(out[i + k] + (color[k] - out[i + k]) * alpha)
  }
  /** Una luce tonda che si spegne verso il bordo. */
  const glow = (cx: number, cy: number, rx: number, ry: number, color: Rgb, strength: number, rim = false) => {
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(HEIGHT, cy + ry); y++)
      for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(WIDTH, cx + rx); x++) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry)
        if (d < 1) paint(x, y, color, rim && d > 0.985 ? 0.6 : (1 - d) * strength)
      }
  }
  // Fondale: parete scura, pavimento nel colore del primo Pokémon, luce alle sue spalle e pedana
  const wall = rgb('#0d0f18'), far = mix(rgb('#1b1f33'), light, 0.26), near = rgb('#141724'), floor = Math.round(HEIGHT * 0.34)
  for (let y = 0; y < HEIGHT; y++) {
    const color = (y < floor ? wall : mix(far, near, (y - floor) / (HEIGHT - floor))).map(Math.round)
    for (let x = 0; x < WIDTH; x++) out.set(color, (y * WIDTH + x) * 3)
  }
  const centre = HALL_PLACES[0].x * WIDTH
  glow(centre, HEIGHT * 0.3, WIDTH * 0.3, HEIGHT, light, 0.55)
  glow(centre, HEIGHT * 0.86, HEIGHT * 0.534, HEIGHT * 0.112, light, 0.8, true)
  // Dal più lontano al più vicino
  const order = HALL_PLACES.map((_, i) => i).sort((a, b) => HALL_PLACES[a].size - HALL_PLACES[b].size)
  for (const i of order) {
    const sprite = found[i]
    if (!sprite) continue
    const place = HALL_PLACES[i], size = place.size * HEIGHT, unit = size / SPRITE
    const foot = HEIGHT * (1 - place.bottom)
    glow(place.x * WIDTH, foot, size * 0.36, size * 0.07, [0, 0, 0], 0.75)
    // Piedi sulla stessa riga e corpo al centro, come nelle carte del sito
    const feet = SPRITE_FEET[mons[i].sprite]
    const left = place.x * WIDTH - size / 2 + (feet ? FEET_X - feet[1] : 0) * unit
    const top = foot - (feet ? feet[0] : FEET_ROW) * unit
    for (let y = Math.max(0, Math.ceil(top)); y < Math.min(HEIGHT, top + size); y++) {
      const sy = Math.floor((y - top) / size * sprite.height)
      for (let x = Math.max(0, Math.ceil(left)); x < Math.min(WIDTH, left + size); x++) {
        const [r, g, b, a] = sprite.at(Math.floor((x - left) / size * sprite.width), sy)
        if (a) paint(x, y, [r * place.shade, g * place.shade, b * place.shade], a / 255)
      }
    }
  }
  return encode({ width: WIDTH, height: HEIGHT, data: out, channels: 3 })
}
