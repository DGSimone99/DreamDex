import { env } from 'cloudflare:workers'

export interface EmailMessage {
  to: string
  subject: string
  text: string
  html: string
  /** A chi va la risposta (segnalazioni: l'email di chi scrive, se l'ha lasciata). */
  replyTo?: string
}

const FROM = 'DreamDex <noreply@dreamdex.dev>'

// Invio con Resend. Un oggetto (non una funzione sola) così i test possono intercettare l'invio
export const mailer = {
  async send(message: EmailMessage): Promise<void> {
    // Senza chiave (sul PC, nei test) non si manda niente
    if (!env.EMAIL_API_KEY) return console.warn(`Email non inviata (manca EMAIL_API_KEY): ${message.subject}`)
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.EMAIL_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: message.to, subject: message.subject, text: message.text, html: message.html,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}) }),
    })
    if (!response.ok) throw new Error(`Resend ${response.status}: ${await response.text()}`)
  },
}

export const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

// Il server non sa la lingua del sito: ogni email è in italiano e in inglese
function bilingual(subject: string, it: string, en: string, url: string): Omit<EmailMessage, 'to'> {
  const text = `${it}\n${url}\n\n${en}\n${url}\n`
  const link = `<a href="${escape(url)}">${escape(url)}</a>`
  const html = `<p>${escape(it)}<br>${link}</p><p>${escape(en)}<br>${link}</p>`
  return { subject, text, html }
}

/** Un errore d'invio non blocca iscrizione o richiesta: si registra e basta (si può chiedere di nuovo). */
async function deliver(to: string, message: Omit<EmailMessage, 'to'>) {
  try {
    await mailer.send({ ...message, to })
  } catch (error) {
    console.error('Invio email fallito', error)
  }
}

export const sendVerification = (to: string, url: string) =>
  deliver(to, bilingual(
    'DreamDex: conferma la tua email / confirm your email',
    'Apri questo link per confermare la tua email:',
    'Open this link to confirm your email:',
    url,
  ))

export const sendPasswordReset = (to: string, url: string) =>
  deliver(to, bilingual(
    'DreamDex: nuova password / new password',
    'Apri questo link per scegliere una nuova password. Se non l\'hai chiesto tu, ignora questa email.',
    'Open this link to choose a new password. If you did not ask for it, ignore this email.',
    url,
  ))

export const sendEmailChange = (to: string, url: string) =>
  deliver(to, bilingual(
    'DreamDex: conferma la nuova email / confirm your new email',
    'Apri questo link per usare questo indirizzo sul tuo account DreamDex. Se non l\'hai chiesto tu, ignora questa email.',
    'Open this link to use this address on your DreamDex account. If you did not ask for it, ignore this email.',
    url,
  ))

/** A chi gestisce il sito: un team della Community nascosto dalle segnalazioni. */
export const sendHiddenTeam = (to: string, team: { code: string; name: string; note: string; username: string; reports: { reason: string; text: string }[] }) => {
  const lines = [
    `Il team "${team.name}" di ${team.username} è nascosto: ${team.reports.length} segnalazioni.`,
    `https://dreamdex.dev/team/${team.code}`,
    ...(team.note ? [`Nota: ${team.note}`] : []),
    ...team.reports.map((r) => `- ${r.reason}${r.text ? `: ${r.text}` : ''}`),
    'Apri il link col tuo account per rimetterlo o toglierlo.',
  ]
  return deliver(to, { subject: `DreamDex · Team nascosto: ${team.name}`, text: lines.join('\n'), html: lines.map((l) => escape(l)).join('<br>') })
}
