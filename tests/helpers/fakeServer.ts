import { vi } from 'vitest';

export type Handler = (body: Record<string, unknown> | null, init?: RequestInit) => [number, unknown];

/** Server finto: per ogni "METODO /percorso" o "/percorso" una risposta; registra le chiamate. Corpo FormData → null. */
export function fakeServer(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body: Record<string, unknown> | null; init?: RequestInit }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = decodeURIComponent(new URL(String(input), 'https://dreamdex.dev').pathname);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ method, path, body, init });
    const route = routes[`${method} ${path}`] ?? routes[path];
    const [status, data] = route ? route(body, init) : [404, { error: 'notFound' }];
    return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

/** Un profilo Trainer per i test (quello che risponde GET /api/trainer/:name). */
export const profileOf = (name: string, extra: Record<string, unknown> = {}) =>
  ({ name, since: Date.UTC(2026, 11, 1), bio: '', mons: [], format: null, image: null, preview: null, showcase: [], ...extra });
