import type { TrainerProfile } from '../../../shared/trainer'
import { publicProfile } from './profile'

const SITE = 'https://dreamdex.dev'
const VALID_NAME = /^[A-Za-z0-9_]{3,20}$/

/** Testo sicuro dentro un attributo HTML. */
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const metaTag = (attr: string, value: string) => `<meta ${attr} content="${escape(value)}">`

/** I testi dell'anteprima, in italiano se il browser (o l'app di chat) lo chiede, altrimenti in inglese. */
function texts(profile: TrainerProfile, italian: boolean) {
  const title = italian ? `${profile.name} · Trainer su DreamDex` : `${profile.name} · Trainer on DreamDex`
  const description = profile.bio.trim()
    || (italian ? `Guarda i Pokémon e i team preferiti di ${profile.name} su DreamDex.` : `See ${profile.name}'s favourite Pokémon and teams on DreamDex.`)
  return { title, description }
}

/**
 * /trainer/<nome>: la pagina del sito (index.html dalle Pages) con titolo, descrizione e immagine del Trainer, così un
 * link condiviso su WhatsApp, Discord o LinkedIn mostra il Trainer e Google la trova. Trainer inesistente: 404 e "non
 * indicizzare" (il sito mostra "Trainer non trovato"). Qualunque problema col profilo: la pagina normale.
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
  let name = ''
  try {
    name = decodeURIComponent(url.pathname.slice('/trainer/'.length).replace(/\/$/, ''))
  } catch {
    // Codifica non valida (link rotto): come un Trainer che non c'è
  }
  let profile: TrainerProfile | null = null
  try {
    profile = VALID_NAME.test(name) ? await publicProfile(env.DB, name) : null
  } catch {
    return page
  }
  if (!profile) {
    const notFound = new HTMLRewriter().on('head', { element: (el) => { el.append('<meta name="robots" content="noindex">', { html: true }) } }).transform(page)
    return new Response(notFound.body, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
  const italian = (req.headers.get('accept-language') ?? '').toLowerCase().startsWith('it')
  const { title, description } = texts(profile, italian)
  const pageUrl = `${SITE}/trainer/${encodeURIComponent(profile.name)}`
  const image = profile.preview ? `${SITE}${profile.preview}` : null
  const swap = (html: string) => ({ element: (el: Element) => { el.replace(html, { html: true }) } })
  let rewriter = new HTMLRewriter()
    .on('title', { element: (el) => { el.setInnerContent(title) } })
    .on('meta[name="description"]', swap(metaTag('name="description"', description)))
    .on('meta[property="og:title"]', swap(metaTag('property="og:title"', title)))
    .on('meta[property="og:description"]', swap(metaTag('property="og:description"', description)))
    .on('meta[property="og:url"]', swap(metaTag('property="og:url"', pageUrl)))
  if (image) {
    rewriter = rewriter
      .on('meta[property="og:image"]', swap(metaTag('property="og:image"', image)))
      .on('meta[property="og:image:width"]', swap(metaTag('property="og:image:width"', '512')))
      .on('meta[property="og:image:height"]', swap(metaTag('property="og:image:height"', '512')))
      .on('meta[property="og:image:alt"]', swap(metaTag('property="og:image:alt"', profile.name)))
      .on('meta[name="twitter:card"]', swap(metaTag('name="twitter:card"', 'summary')))
  }
  const rewritten = rewriter.transform(page)
  return new Response(rewritten.body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', vary: 'Accept-Language' } })
}
