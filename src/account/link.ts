import type { AuthView } from './AuthDialog';

/** Cosa fare tornando sul sito da un link dell'account (email, Google, Discord). */
interface AccountLink {
  /** La finestra da aprire (null = nessuna). */
  view: AuthView | null;
  /** Entrato davvero (o Google e Discord non sono andati): si riparte da dov'era (vedi back.ts). */
  back: boolean;
  /** Un avviso breve: email confermata o cambiata, link scaduto. */
  toast: { text: 'account.verified' | 'account.emailChanged' | 'account.err.expired'; ok: boolean } | null;
}

/**
 * Legge `?account=...` (messo da backTo nei link), lo toglie dall'indirizzo e dice cosa aprire. null = niente link.
 * Il server aggiunge `token` (nuova password) o `error` (link scaduto, accesso annullato).
 */
export function takeAccountLink(): AccountLink | null {
  const url = new URL(location.href);
  const what = url.searchParams.get('account');
  if (!what) return null;
  const token = url.searchParams.get('token');
  const error = url.searchParams.get('error');
  for (const key of ['account', 'token', 'error']) url.searchParams.delete(key);
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  const expired = { text: 'account.err.expired', ok: false } as const;
  if (what === 'reset') return { view: token && !error ? { kind: 'reset', token } : { kind: 'forgot' }, back: false, toast: token && !error ? null : expired };
  if (what === 'verified') return { view: null, back: !error, toast: error ? expired : { text: 'account.verified', ok: true } };
  if (what === 'email') return { view: null, back: false, toast: error ? expired : { text: 'account.emailChanged', ok: true } };
  if (what === 'error' || error) return { view: { kind: 'signIn', notice: 'socialError' }, back: true, toast: null };
  return { view: null, back: true, toast: null };
}
