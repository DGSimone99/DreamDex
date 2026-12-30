import { lazy, Suspense, type ComponentType } from 'react';
import type { MessageKey } from '../i18n';
import { useT } from '../i18n/react';
import { EmptyState } from './EmptyState';
import { Icon } from './icons';

/** Il codice della pagina non arriva (senza rete, o sito aggiornato nel frattempo): lo dice qui, il resto del sito va avanti. */
function Down() {
  const t = useT();
  return (
    <EmptyState alert title={t('page.down')} text={t('page.downText')}>
      <button type="button" className="tr-btn" onClick={() => location.reload()}><Icon name="sync" />{t('common.reload')}</button>
    </EmptyState>
  );
}

/** Una pagina scaricata solo quando si apre, così non pesa sull'avvio. `loading`: la frase mentre arriva. */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>, loading: MessageKey): ComponentType<P> {
  const Page = lazy(() => load().then(page => ({ default: page }), () => ({ default: Down as ComponentType<P> })));
  return function LazyPage(props: P) {
    const t = useT();
    return <Suspense fallback={<p className="tr-loading">{t(loading)}</p>}><Page {...props} /></Suspense>;
  };
}
