/** Scarica un indirizzo; una risposta d'errore è un errore. */
export async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} per ${url}`);
  return response;
}
export const getText = async (url: string): Promise<string> => (await get(url)).text();
export const getJson = async (url: string) => (await get(url)).json();
