import { publicProfile } from './trainer/profile'

const SITE = 'https://dreamdex.dev'

/** Testo sicuro dentro un attributo HTML. */
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const metaTag = (attr: string, value: string) => `<meta ${attr} content="${escape(value)}">`

/** Quello che si vede quando un link è condiviso. `image` null = l'immagine del sito. */
interface Card { title: string; description: string; path: string; image: { src: string; width: number; height: number; alt: string } | null }

/** I testi sono in italiano se il browser (o l'app di chat) lo chiede, altrimenti in inglese. */
async function trainerCard(env: Env, name: string, italian: boolean): Promise<Card | null> {
  const profile = /^[A-Za-z0-9_]{3,20}$/.test(name) ? await publicProfile(env.DB, name) : null
  if (!profile) return null
  return {
    title: `${profile.name} · ${italian ? 'Trainer su DreamDex' : 'Trainer on DreamDex'}`,
    description: profile.bio.trim()
      || (italian ? `Guarda i Pokémon e i team preferiti di ${profile.name} su DreamDex.` : `See ${profile.name}'s favourite Pokémon and teams on DreamDex.`),
    path: `/trainer/${encodeURIComponent(profile.name)}`,
    image: profile.preview ? { src: profile.preview, width: 512, height: 512, alt: profile.name } : null,
  }
}

/** I nomi dei Pokémon dal testo salvato (scritto da noi: "Nome (F) @ Strumento", senza soprannomi). */
const names = (text: string) => text.split('\n\n').map((set) => set.split('\n')[0].replace(/ @ .*$/, '').replace(/ \([MFN]\)$/, '').trim()).join(', ')

async function teamCard(env: Env, code: string, italian: boolean): Promise<Card | null> {
  const team = /^[a-z0-9]{8}$/.test(code)
    ? await env.DB.prepare(`SELECT t.name, t.note, t.text, t.image_key, COALESCE(NULLIF(u.displayUsername, ''), u.username) AS trainer
        FROM community_team t JOIN user u ON u.id = t.user_id WHERE t.code = ? AND t.hidden = 0`)
      .bind(code).first<{ name: string; note: string; text: string; image_key: string | null; trainer: string }>()
    : null
  if (!team) return null
  return {
    title: `${team.name} · ${italian ? `team di ${team.trainer} su DreamDex` : `team by ${team.trainer} on DreamDex`}`,
    description: team.note.trim() || names(team.text),
    path: `/team/${code}`,
    image: team.image_key ? { src: `/api/img/${team.image_key}`, width: 1200, height: 630, alt: names(team.text) } : null,
  }
}

const PAGES = { trainer: trainerCard, team: teamCard }
const PATH = /^\/(trainer|team)\/([^/]*)\/?$/

/** Gli indirizzi del sito che passano di qui (index.ts). */
export const hasPreview = (pathname: string) => /^\/(trainer|team)\//.test(pathname)

/**
 * /trainer/<nome> e /team/<codice>: la pagina del sito (index.html dalle Pages) con titolo, descrizione e immagine giusti,
 * così un link condiviso su WhatsApp, Discord o LinkedIn mostra il Trainer o il team e Google li trova. Se non c'è: 404 e
 * "non indicizzare" (il sito mostra "non trovato"). Qualunque problema col database: la pagina normale.
 * `origin` = come si chiede la pagina alle Pages (dal Worker, una richiesta allo stesso dominio va alle Pages).
 */
export async function previewPage(req: Request, env: Env, origin: (url: string) => Promise<Response> = (url) => fetch(url)): Promise<Response> {
  const url = new URL(req.url)
  let page: Response
  try {
    page = await origin(new URL('/', url).toString())
  } catch {
    return new Response('DreamDex non risponde', { status: 502 })
  }
  const [, kind, raw] = PATH.exec(url.pathname) ?? []
  let id = ''
  try {
    id = decodeURIComponent(raw ?? '')
  } catch {
    // Codifica non valida (link rotto): come una pagina che non c'è
  }
  const italian = (req.headers.get('accept-language') ?? '').toLowerCase().startsWith('it')
  let card: Card | null = null
  try {
    card = id ? await PAGES[kind as keyof typeof PAGES](env, id, italian) : null
  } catch {
    return page
  }
  if (!card) {
    const notFound = new HTMLRewriter().on('head', { element: (el) => { el.append('<meta name="robots" content="noindex">', { html: true }) } }).transform(page)
    return new Response(notFound.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  const { title, description, image } = card
  const swap = (html: string) => ({ element: (el: Element) => { el.replace(html, { html: true }) } })
  let rewriter = new HTMLRewriter()
    .on('title', { element: (el) => { el.setInnerContent(title) } })
    .on('meta[name="description"]', swap(metaTag('name="description"', description)))
    .on('meta[property="og:title"]', swap(metaTag('property="og:title"', title)))
    .on('meta[property="og:description"]', swap(metaTag('property="og:description"', description)))
    .on('meta[property="og:url"]', swap(metaTag('property="og:url"', `${SITE}${card.path}`)))
  if (image) {
    rewriter = rewriter
      .on('meta[property="og:image"]', swap(metaTag('property="og:image"', `${SITE}${image.src}`)))
      .on('meta[property="og:image:width"]', swap(metaTag('property="og:image:width"', String(image.width))))
      .on('meta[property="og:image:height"]', swap(metaTag('property="og:image:height"', String(image.height))))
      .on('meta[property="og:image:alt"]', swap(metaTag('property="og:image:alt"', image.alt)))
      // Immagine larga quella dei team, quadrata piccola quella dei Trainer
      .on('meta[name="twitter:card"]', swap(metaTag('name="twitter:card"', image.width > image.height ? 'summary_large_image' : 'summary')))
  }
  const rewritten = rewriter.transform(page)
  return new Response(rewritten.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', vary: 'Accept-Language' } })
}
