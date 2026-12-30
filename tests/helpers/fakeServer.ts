import { vi } from 'vitest';

export type Handler = (body: Record<string, unknown> | null, init: RequestInit | undefined, query: URLSearchParams) => [number, unknown] | Promise<[number, unknown]>;

/** Server finto: per ogni "METODO /percorso" o "/percorso" una risposta; registra le chiamate. Corpo FormData → null. */
export function fakeServer(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body: Record<string, unknown> | null; init?: RequestInit; query: URLSearchParams }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://dreamdex.dev');
    const path = decodeURIComponent(url.pathname);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ method, path, body, init, query: url.searchParams });
    const route = routes[`${method} ${path}`] ?? routes[path];
    const [status, data] = route ? await route(body, init, url.searchParams) : [404, { error: 'notFound' }];
    if (status === 204) return new Response(null, { status });
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

/** Un profilo Trainer per i test (quello che risponde GET /api/trainer/:name). */
export const profileOf = (name: string, extra: Record<string, unknown> = {}) =>
  ({ name, since: Date.UTC(2026, 11, 1), bio: '', mons: [], format: null, image: null, preview: null, showcase: [], ...extra });

/** Chi entra nei test. */
export const USER = { id: 'u1', email: 'rosso@esempio.it', emailVerified: true, name: 'Rosso', username: 'rosso', displayUsername: 'Rosso' };
/** La risposta del salvataggio online senza niente da salvare. */
export const SYNC = { '/api/sync': () => [200, { seq: 0, teams: [], docs: [], rejected: [] }] as [number, unknown] };
