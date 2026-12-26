import { useT } from '../../i18n/react';

/**
 * Lo sfondo dei turni (2026-12-15, utente: "uno sfondo carino", stadio + meteo e terreno): uno stadio di notte disegnato da
 * noi (luci dall'alto, il campo in prospettiva con la linea di metà e il cerchio, la nostra metà azzurra e quella del meta
 * rossa), e sopra il meteo (pioggia, sabbia, neve che si muovono piano; il sole come luce calda) e il terreno come un
 * bagliore colorato sul campo. Solo decorazione: niente testo, nascosto ai lettori di schermo.
 */
const WEATHERS = ['sun', 'rain', 'sand', 'snow'] as const;
const TERRAINS = ['electricterrain', 'grassyterrain', 'psychicterrain', 'mistyterrain'] as const;

export function Arena({ field }: { field: readonly string[] }) {
  const weather = WEATHERS.find(w => field.includes(w));
  const terrain = TERRAINS.find(c => field.includes(c))?.replace('terrain', '');
  return (
    <span className="arena" data-wx={weather} data-terrain={terrain} aria-hidden="true">
      <span className="arena-lights" />
      <span className="arena-floor" />
      {weather && <span className="arena-wx" />}
    </span>
  );
}

/**
 * La targhetta del campo (2026-12-15, utente: "una targhetta del campo se ci sono robe attive"): sotto le vite del meta, una
 * piastra scura con quello che è attivo (prima il meteo, poi il terreno), ognuno col suo colore. Niente se il campo è vuoto.
 */
export function FieldTags({ field }: { field: readonly string[] }) {
  const t = useT();
  const on = [...WEATHERS, ...TERRAINS, 'gravity' as const].filter(c => field.includes(c));
  if (!on.length) return null;
  return (
    <span className="fld-tags">
      {on.map(c => <span key={c} className={`fld-tag fld-${c}`}><i aria-hidden="true" />{t(`battle.wx.${c}`)}</span>)}
    </span>
  );
}
