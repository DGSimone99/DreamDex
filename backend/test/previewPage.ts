import { env } from 'cloudflare:workers'
import { previewPage } from '../src/preview'

/** La index.html del sito, ridotta alle parti che l'anteprima riscrive. */
const INDEX = `<!doctype html><html><head>
<meta name="description" content="Team grade, weak spots." />
<meta property="og:title" content="DreamDex: build and rate your Pokémon team" />
<meta property="og:description" content="Team grade, weak spots." />
<meta property="og:url" content="https://dreamdex.dev/" />
<meta property="og:image" content="https://dreamdex.dev/og-image.png" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="DreamDex team" />
<meta name="twitter:card" content="summary_large_image" />
<title>DreamDex</title></head><body><div id="root"></div></body></html>`


const origin = async () => new Response(INDEX, { headers: { 'content-type': 'text/html; charset=utf-8' } })
/** La pagina che riceve chi apre il link `path`. */
export const page = (path: string, lang = 'it-IT', from: Env = env) =>
  previewPage(new Request(`https://dreamdex.dev${path}`, { headers: { 'accept-language': lang } }), from, origin)
/** Il contenuto di un meta della pagina. */
export const meta = (html: string, attr: string) => html.match(new RegExp(`<meta ${attr} content="([^"]*)"`))?.[1]
