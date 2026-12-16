/** Pezzi comuni degli script che guidano il sito nel browser (screens, tooltip-shots). */
import type { Page } from 'puppeteer-core';

/** Clic sul primo elemento visibile del selettore il cui testo o aria-label corrisponde. */
export async function clickText(page: Page, selector: string, text: RegExp): Promise<boolean> {
  return page.evaluate((sel, src, flags) => {
    const re = new RegExp(src, flags);
    const el = [...document.querySelectorAll<HTMLElement>(sel)].find(e =>
      re.test(e.getAttribute('aria-label') ?? '') || re.test(e.textContent ?? ''));
    if (!el) return false;
    el.click();
    return true;
  }, selector, text.source, text.flags);
}
