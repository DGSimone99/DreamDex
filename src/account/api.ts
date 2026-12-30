/**
 * Le chiamate al server per gli account (/api/auth/... di Better Auth e /api/me/...). Niente libreria: poche fetch.
 * Ogni errore diventa un motivo semplice che l'interfaccia sa dire.
 */

export interface AccountUser {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  username?: string | null;
  displayUsername?: string | null;
  image?: string | null;
}

export interface AccountInfo {
  username: string;
  displayUsername?: string | null;
  email: string;
  emailVerified: boolean;
  providers: string[];
  hasPassword: boolean;
  /** Gestisce il sito (può rimettere o togliere i team della Community). */
  admin?: boolean;
}

/** Perché una richiesta non è andata. */
export type AuthError =
  | 'wrong' // nome utente, email o password sbagliata
  | 'limit' // troppi tentativi
  | 'down' // il server non risponde
  | 'nameTaken'
  | 'emailTaken'
  | 'badName'
  | 'short' // password troppo corta
  | 'wrongPassword' // password attuale sbagliata (cambio, eliminazione)
  | 'fresh' // per eliminare serve un accesso recente
  | 'expired' // link scaduto o già usato
  | 'notFound' // la cosa chiesta non c'è (un Trainer con quel nome)
  | 'tooBig' // file troppo grande (l'immagine del Trainer)
  | 'full' // i 3 team preferiti (o i 50 pubblicati) ci sono già
  | 'unverified' // serve l'email confermata (Community)
  | 'refused' // il team non va bene per il formato (Community)
  | 'own' // non si può sul proprio team (mi piace, segnalazione)
  | 'signedOut' // la sessione è finita: bisogna rientrare
  | 'other';

export class AuthFailure extends Error {
  constructor(readonly reason: AuthError) { super(reason); }
}

/** Il motivo di un errore qualsiasi. */
export const reasonFor = (error: unknown): AuthError => (error instanceof AuthFailure ? error.reason : 'other');

/** Il codice di Better Auth (o il nostro) → il motivo da mostrare. */
export function reasonOf(status: number, code: string | undefined, path = ''): AuthError {
  if (status === 429) return 'limit';
  if (status >= 500 || status === 0) return 'down';
  if (status === 404 && /^\/api\/(trainer|community|me\/(teams|likes|reports|moderate))\//.test(path)) return 'notFound';
  if (status === 401 && path.startsWith('/api/me/')) return 'signedOut';
  if (status === 413) return 'tooBig';
  if (status === 409 && /^\/api\/me\/(showcase|teams)/.test(path)) return 'full';
  if (status === 403 && (code === 'unverified' || code === 'own')) return code;
  if (status === 400 && (code === 'rules' || code === 'size' || code === 'moves') && path.startsWith('/api/me/teams')) return 'refused';
  const c = (code ?? '').toUpperCase();
  if (c.includes('USERNAME') && (c.includes('TAKEN') || c.includes('EXISTS'))) return 'nameTaken';
  if (c.includes('USERNAME')) return c.includes('PASSWORD') ? 'wrong' : 'badName';
  if (c.includes('ALREADY_EXISTS') || c.includes('EMAIL_EXISTS') || c.includes('EMAIL_IS_THE_SAME')) return 'emailTaken';
  if (c.includes('TOO_SHORT')) return 'short';
  if (c === 'PASSWORD_REQUIRED') return 'wrongPassword';
  if (c.includes('INVALID_EMAIL_OR_PASSWORD') || c.includes('CREDENTIAL')) return 'wrong';
  if (c === 'INVALID_PASSWORD') return path.includes('sign-in') ? 'wrong' : 'wrongPassword';
  if (c.includes('SESSION') && (c.includes('FRESH') || c.includes('EXPIRED'))) return 'fresh';
  if (c.includes('TOKEN')) return 'expired';
  return 'other';
}

/** Chi va avvisato quando il server dice che la sessione è finita (store.ts). */
let onSignedOut: () => void = () => undefined;
export const whenSignedOut = (run: () => void): void => { onSignedOut = run; };
/** L'errore di una risposta, avvisando se la sessione è finita. */
function failure(status: number, code: string | undefined, path: string): AuthFailure {
  const reason = reasonOf(status, code, path);
  if (reason === 'signedOut') onSignedOut();
  return new AuthFailure(reason);
}

/** Una chiamata al server (JSON, o FormData così com'è). Gli errori diventano AuthFailure con un motivo semplice. */
export async function call<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers: body === undefined || body instanceof FormData ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new AuthFailure('down');
  }
  // Senza server (il sito da solo) a /api risponde la pagina del sito: vale come server spento
  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('json')) {
    if (response.ok && response.status === 204) return null as T;
    throw response.ok ? new AuthFailure('down') : failure(response.status, undefined, path);
  }
  const data = await response.json().catch(() => null) as (T & { code?: string; error?: string }) | null;
  if (!response.ok) throw failure(response.status, data?.code ?? data?.error, path);
  return data as T;
}

/** L'indirizzo del sito dove tornare (link nelle email, ritorno da Google e Discord), con `account=` per capire da dove. */
const backTo = (what: string) => `${location.origin}/?account=${what}`;

export const api = {
  /** Chi è entrato (null = nessuno). */
  session: () => call<{ user: AccountUser } | null>('/api/auth/get-session'),
  /** Accesso: con "@" è un'email, altrimenti un nome utente. */
  signIn: (login: string, password: string) => login.includes('@')
    ? call<{ user: AccountUser }>('/api/auth/sign-in/email', { email: login.trim(), password })
    : call<{ user: AccountUser }>('/api/auth/sign-in/username', { username: login.trim(), password }),
  signUp: (username: string, email: string, password: string) =>
    call<{ user: AccountUser }>('/api/auth/sign-up/email', { name: username.trim(), username: username.trim(), email: email.trim(), password, callbackURL: backTo('verified') }),
  /** Google o Discord: il server risponde con l'indirizzo dove andare. */
  social: (provider: 'google' | 'discord') =>
    call<{ url?: string; redirect?: boolean }>('/api/auth/sign-in/social', { provider, callbackURL: backTo('in'), errorCallbackURL: backTo('error') }),
  signOut: () => call<unknown>('/api/auth/sign-out', {}),
  sendVerification: (email: string) => call<unknown>('/api/auth/send-verification-email', { email, callbackURL: backTo('verified') }),
  forgot: (email: string) => call<unknown>('/api/auth/request-password-reset', { email: email.trim(), redirectTo: backTo('reset') }),
  reset: (token: string, newPassword: string) => call<unknown>('/api/auth/reset-password', { token, newPassword }),
  info: () => call<AccountInfo>('/api/me/account'),
  changeUsername: (username: string) => call<unknown>('/api/auth/update-user', { username: username.trim(), displayUsername: username.trim() }),
  changePassword: (currentPassword: string, newPassword: string, revokeOtherSessions: boolean) =>
    call<unknown>('/api/auth/change-password', { currentPassword, newPassword, revokeOtherSessions }),
  setPassword: (newPassword: string) => call<unknown>('/api/me/set-password', { newPassword }),
  /** Con la password (chi non ce l'ha, Google o Discord, serve un accesso recente). */
  changeEmail: (newEmail: string, password?: string) =>
    call<unknown>('/api/auth/change-email', { newEmail: newEmail.trim(), ...(password ? { password } : {}), callbackURL: backTo('email') }),
  deleteUser: (password?: string) => call<unknown>('/api/auth/delete-user', password ? { password } : {}),
  /** Tutti i miei dati, come file da scaricare. */
  async exportData(): Promise<Blob> {
    let response: Response;
    try { response = await fetch('/api/me/export', { credentials: 'include' }); } catch { throw new AuthFailure('down'); }
    if (!response.ok) throw failure(response.status, undefined, '/api/me/export');
    return response.blob();
  },
};

/** Il nome da mostrare: il nome utente come l'ha scritto (mai il nome del profilo Google o Discord, spesso nome e cognome veri). */
export const shownName = (user: AccountUser) => user.displayUsername || user.username || user.email;

/** Un indirizzo email scritto bene. */
export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

/** Nome utente valido: da 3 a 20 caratteri, lettere, numeri e _. */
export const validUsername = (name: string) => /^[A-Za-z0-9_]{3,20}$/.test(name.trim());
