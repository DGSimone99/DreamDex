import { useState } from 'react';
import logo from '../assets/brand/dreamdex-band-horizontal-app.svg?raw';
import { LANGS, type Lang } from '../i18n';
import { saveLang } from '../storage';

/** Il testo della pagina, nelle due lingue (solo qui: non serve al resto del sito). */
const TEXT = {
  it: {
    back: 'Torna al sito',
    title: 'Privacy',
    date: 'Aggiornata il 16 dicembre 2026',
    lead: 'Puoi usare DreamDex senza account: i dati restano nel tuo browser e non ci arriva niente. Se crei un account, salviamo i dati scritti qui sotto.',
    what: 'Cosa salviamo', why: 'Perché',
    rows: [
      ['Nome utente', 'Per mostrarti chi è entrato e per farti entrare.'],
      ['Email', "Per farti entrare, confermare l'indirizzo e reimpostare la password."],
      ['Password', 'Salvata cifrata (hash), quindi nessuno può leggerla.'],
      ['Nome e foto', 'Solo se entri con Google o Discord: quelli del tuo profilo.'],
      ['Team, liste e set', 'Per ritrovarli su ogni dispositivo. Puoi scaricarli o cancellarli quando vuoi.'],
      ['Indirizzo IP e browser', 'Per la sicurezza, per esempio il limite ai tentativi di accesso.'],
      ['Segnalazioni', "Il messaggio e, se la lasci, la tua email: ci arrivano per email per poterti rispondere. Anche senza account."],
    ],
    helpers: 'Chi ci aiuta',
    helperList: [
      ['Cloudflare', 'il sito, il server e il database.'],
      ['Resend', 'manda le email di conferma, di reimpostazione e le segnalazioni.'],
      ['Google e Discord', 'solo se scegli di entrare con loro.'],
    ],
    noAds: 'Non mostriamo pubblicità e non vendiamo dati.',
    cookies: 'Cookie',
    cookiesText: "Usiamo un solo cookie, tecnico, per tenerti dentro dopo l'accesso.",
    howLong: 'Per quanto',
    howLongText: "Finché hai l'account. Se lo elimini, cancelliamo subito i dati online. Una sessione scade dopo 30 giorni senza uso.",
    rights: 'I tuoi diritti',
    rightsText: ["In ", 'Impostazioni › Account', " puoi scaricare tutti i tuoi dati o eliminare l'account. Per domande: "],
    controller: 'Responsabile dei dati',
  },
  en: {
    back: 'Back to the site',
    title: 'Privacy',
    date: 'Updated on 16 December 2026',
    lead: 'You can use DreamDex without an account: your data stays in your browser and nothing reaches us. If you create an account, we save the data listed below.',
    what: 'What we save', why: 'Why',
    rows: [
      ['Username', 'To show who is signed in and to let you sign in.'],
      ['Email', 'To let you sign in, confirm the address and reset the password.'],
      ['Password', 'Stored encrypted (hashed), so nobody can read it.'],
      ['Name and picture', 'Only if you sign in with Google or Discord: the ones on your profile.'],
      ['Teams, lists and sets', 'To find them on every device. You can download or delete them whenever you want.'],
      ['IP address and browser', 'For security, for example the limit on sign-in attempts.'],
      ['Reports', 'The message and, if you leave it, your email: they reach us by email so we can answer. Also without an account.'],
    ],
    helpers: 'Who helps us',
    helperList: [
      ['Cloudflare', 'the site, the server and the database.'],
      ['Resend', 'sends the confirmation and reset emails, and the reports.'],
      ['Google and Discord', 'only if you choose to sign in with them.'],
    ],
    noAds: "We don't show ads and we don't sell data.",
    cookies: 'Cookies',
    cookiesText: 'We use a single technical cookie to keep you signed in.',
    howLong: 'How long',
    howLongText: 'As long as you have the account. If you delete it, we delete the online data right away. A session expires after 30 days without use.',
    rights: 'Your rights',
    rightsText: ['In ', 'Settings › Account', ' you can download all your data or delete the account. Questions: '],
    controller: 'Data controller',
  },
} as const;

const MAIL = 'privacy@dreamdex.dev';
/** Chi risponde dei dati (GDPR). */
const OWNER = 'Simone Di Giorgio';

/** La pagina Privacy (/privacy): cosa salviamo con un account, chi ci aiuta, cookie, per quanto, i tuoi diritti. */
export function PrivacyPage({ initialLang }: { initialLang: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const x = TEXT[lang];
  const sections = [x.what, x.helpers, x.cookies, x.howLong, x.rights];
  const id = (i: number) => `pv-${i}`;
  return (
    <div className="pv" lang={lang}>
      <header className="pv-top">
        <a className="logo" href="/" aria-label="DreamDex"><span aria-hidden="true" dangerouslySetInnerHTML={{ __html: logo }} /></a>
        <div role="group" aria-label={lang === 'it' ? 'Lingua' : 'Language'} className="segmented lang-switch">
          {LANGS.map(code => (
            <button key={code} type="button" aria-pressed={lang === code} onClick={() => { setLang(code); saveLang(code); document.documentElement.lang = code; }}>
              {code.toUpperCase()}
            </button>
          ))}
        </div>
        <a className="back" href="/">{x.back}</a>
      </header>
      <main className="pv-main">
        <h1>{x.title}</h1>
        <p className="pv-date">{x.date}</p>
        <p className="pv-lead">{x.lead}</p>
        <ul className="pv-toc">{sections.map((s, i) => <li key={s}><a href={`#${id(i)}`}>{s}</a></li>)}</ul>
        <section className="pv-sec" id={id(0)}>
          <h2>{x.what}</h2>
          <table className="pv-table">
            <thead><tr><th>{x.what}</th><th>{x.why}</th></tr></thead>
            <tbody>{x.rows.map(([what, why]) => <tr key={what}><td>{what}</td><td>{why}</td></tr>)}</tbody>
          </table>
        </section>
        <section className="pv-sec" id={id(1)}>
          <h2>{x.helpers}</h2>
          <ul>{x.helperList.map(([who, does]) => <li key={who}><b>{who}</b>: {does}</li>)}</ul>
          <p>{x.noAds}</p>
        </section>
        <section className="pv-sec" id={id(2)}><h2>{x.cookies}</h2><p>{x.cookiesText}</p></section>
        <section className="pv-sec" id={id(3)}><h2>{x.howLong}</h2><p>{x.howLongText}</p></section>
        <section className="pv-sec" id={id(4)}>
          <h2>{x.rights}</h2>
          <p>{x.rightsText[0]}<b>{x.rightsText[1]}</b>{x.rightsText[2]}<a className="pv-mail" href={`mailto:${MAIL}`}>{MAIL}</a>.</p>
          <p>{x.controller}: <b>{OWNER}</b> · <a className="pv-mail" href={`mailto:${MAIL}`}>{MAIL}</a></p>
        </section>
      </main>
    </div>
  );
}
