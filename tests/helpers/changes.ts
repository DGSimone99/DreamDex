import { rankedChanges } from '../../src/engine/coach';
import type { Diff } from '../../src/engine/replace';
import type { Lang } from '../../src/i18n';

/** Pro e contro di un cambio, solo i testi. */
export function changeTexts(diff: Diff, lang: Lang = 'it') {
  const { pros, cons } = rankedChanges(diff, undefined, lang);
  return { pros: pros.map(p => p.text), cons: cons.map(c => c.text) };
}
