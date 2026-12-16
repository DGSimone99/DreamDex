import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { loadBans, loadDataOrEmpty, loadGameDex, loadItalianNames, loadSource, loadTiers } from './data/load';
import { initGames } from './engine/games';
import { initBans } from './engine/formats';
import { initGameNames } from './i18n/game';
import { initTiers } from './engine/dex';
import { initLearnsets } from './engine/learnsets';
import { browserStorage, loadLang } from './storage';
import '@fontsource/kanit/400.css';
import '@fontsource/kanit/500.css';
import '@fontsource/kanit/600.css';
import '@fontsource/kanit/700.css';
import '@fontsource/kanit/400-italic.css';
import '@fontsource/kanit/600-italic.css';
import '@fontsource/kanit/700-italic.css';
import '@fontsource/kanit/800-italic.css';
import './styles.css';

const rootElement = document.getElementById('root')!;
const root = createRoot(rootElement);

const storage = browserStorage();
// I nomi italiani solo se si parte in italiano; altrimenti al primo passaggio a IT
const loadNames = () => loadItalianNames().then(initGameNames);
const names = storage && loadLang(storage) === 'it' ? loadNames() : Promise.resolve();

/** La schermata di caricamento di index.html: sfuma via quando l'app è sulla pagina. */
function hideBoot() {
  const boot = document.getElementById('boot');
  if (!boot) return;
  const remove = () => boot.remove();
  // Solo quando l'app è davvero sulla pagina (React la disegna un attimo dopo), così non si vede mai una pagina vuota
  const fade = () => {
    if (!rootElement.firstChild) return requestAnimationFrame(fade);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return remove();
    boot.classList.add('gone');
    boot.addEventListener('transitionend', remove, { once: true });
    setTimeout(remove, 600);
  };
  requestAnimationFrame(fade);
}

/** Se i dati non arrivano: lo si dice nella schermata di caricamento invece di restare fermi per sempre. */
function bootFailed(error: unknown) {
  console.error('Avvio non riuscito:', error);
  const boot = document.getElementById('boot');
  const text = boot?.querySelector('.boot-text');
  if (!boot || !text) return;
  boot.classList.add('failed');
  boot.setAttribute('role', 'alert');
  text.removeAttribute('aria-label'); // index.html ci mette la parola "Caricamento…" (divisa in lettere)
  text.textContent = document.documentElement.lang === 'en'
    ? 'DreamDex could not start. Reload the page.'
    : 'DreamDex non è partito. Ricarica la pagina.';
}

/**
 * Il CSS dell'app (index.html lo carica senza bloccare la schermata di caricamento, vedi fastBoot in vite.config.ts):
 * l'app si disegna solo quando c'è, così non appare mai senza stili. In sviluppo non c'è il link: subito.
 */
function stylesReady(): Promise<void> {
  const link = document.querySelector<HTMLLinkElement>('link[data-app-css]');
  if (!link || (link.sheet && link.media === 'all')) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => { link.media = 'all'; resolve(); };
    link.addEventListener('load', done, { once: true });
    // Se il CSS non arriva l'app parte lo stesso (meglio senza stili che ferma)
    link.addEventListener('error', done, { once: true });
  });
}

// /privacy: solo la pagina della privacy, senza i dati del sito
if (location.pathname.replace(/\/$/, '') === '/privacy') {
  const lang = (storage && loadLang(storage)) || (navigator.language.startsWith('it') ? 'it' : 'en');
  document.documentElement.lang = lang;
  document.title = 'Privacy · DreamDex';
  Promise.all([import('./account/PrivacyPage'), stylesReady()]).then(([{ PrivacyPage }]) => {
    root.render(<StrictMode><PrivacyPage initialLang={lang} /></StrictMode>);
    hideBoot();
  }, bootFailed);
} else {
// I tier di Showdown prima dei dati: decidono chi è legale in ogni formato
Promise.all([loadTiers().then(initTiers).then(loadDataOrEmpty), loadBans().then(initBans), loadGameDex().then(initGames), initLearnsets(), names, stylesReady()]).then(([data]) => {
  root.render(
    <StrictMode>
      {/* Un errore imprevisto non lascia mai la pagina vuota: una schermata con Ricarica (il team resta nella sessione) */}
      <ErrorBoundary>
        <App data={data} loadSource={loadSource} storage={storage} loadNames={loadNames} />
      </ErrorBoundary>
    </StrictMode>,
  );
  hideBoot();
}, bootFailed);
}
