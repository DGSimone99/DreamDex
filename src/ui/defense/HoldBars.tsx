import { useId, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { STANDARD_POWER } from '../../engine/damage';
import { dummyStats, stands, type HoldBand, type TypeCell } from '../../engine/defense';
import type { FormatId } from '../../engine/format';
import { TYPES, type TypeName } from '../../engine/types';
import { typeName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import { FloatTip, goText, HiddenText, TipGo, useFloatAnchor } from '../FloatTip';
import { KoBadge } from '../KoBadge';
import { countClass } from '../CardsLegend';
import { TipGlyph, TipHead, TipSec } from '../TipHead';
import { TypeTile } from '../typeIcons';
import { HOLD_BANDS, HOLD_ORDER } from './holds';
import { pieceSize, Target } from '../offense/KoBadges';
import { TypeStatTable, type TypeStatCol } from '../offense/TargetsTip';

/*
 * La barra a pezzi della Generale della Difesa, sorella di quella dell'Offesa (KoBadges): per un membro (o per il team)
 * quanti dei 18 tipi lo mandano KO in un colpo, in due, in tre, in quattro o più. I colori sono
 * un semaforo, come i colori di stato dell'app: verde regge (4HKO+ verde pieno, 3HKO verde chiaro a righe), giallo cade
 * in due colpi (2HKO), rosso in uno (OHKO); i pezzi vanno dal migliore (a sinistra) al peggiore, come la legenda.
 */

/** Un tipo con la fascia del colpo che il membro prende. */
export interface HoldTarget { label: string; band: HoldBand }

/** Le fasce dalla migliore: i pezzi della barra da sinistra (4HKO+, 3HKO, 2HKO, OHKO), come la legenda. */
const ORDER = [...HOLD_ORDER].reverse();
const PIECE_CLS: Record<HoldBand, string> = { four: 'hb-4', three: 'hb-3', two: 'hb-2', ohko: 'hb-ohko' };
/** La legenda corta dei pezzi (carte, telefono), dalla migliore. */
export const HOLD_LEGEND: [string, string][] = ORDER.map(b => [b, HOLD_BANDS[b].tag]);

/** I 18 tipi per un membro: la fascia del lato peggiore (fisico o speciale). */
export const typeHolds = (cells: { band: HoldBand }[]): HoldTarget[] =>
  cells.map((c, k) => ({ label: TYPES[k], band: c.band }));

/**
 * Il team sui 18 tipi: su ogni lato (fisico e speciale) chi lo regge meglio, anche due membri diversi, poi il lato peggiore.
 * È la regola dei tipi scoperti (teamDefense, `weak`): il conto del team è 18 meno quelli.
 */
export const teamHolds = (members: Pick<TypeCell, 'physicalBand' | 'specialBand'>[][]): HoldTarget[] =>
  (members[0] ?? []).map((_, i) => {
    const rank = (side: 'physicalBand' | 'specialBand') => Math.min(...members.map(cells => ORDER.indexOf(cells[i][side])));
    return { label: TYPES[i], band: ORDER[Math.max(rank('physicalBand'), rank('specialBand'))] };
  });

/**
 * La barra: un pezzo per fascia, misurato come nell'Offesa (pieceSize; un pezzo a zero non c'è), passando su un pezzo il tooltip
 * DreamDex elenca i bersagli. A destra il conto "12/18": quanti ne regge (in piedi dopo due colpi). `alarm` (la riga del team):
 * il conto ha i colori dei conti delle carte su ogni schermo (countClass: verde pieno, giallo da 85%, rosso sotto). Il conto di un
 * membro è neutro (il colore del testo): i colori stanno solo sui conti del team.
 */
export function HoldBars({ targets, who, mon, of, alarm = false, onPick, pickPlace }: {
  targets: HoldTarget[]; who: string;
  /** Il membro: la sua sprite in testata ai tooltip (la riga del team ha lo scudo). */
  mon?: string; of: string; alarm?: boolean;
  /** Clic su un pezzo: apre Coverage tipi con quei tipi accesi (come nell'Offesa). */
  onPick?: (piece: HoldBand) => void;
  /** Dove porta il clic su un pezzo (il nome della sottoscheda, es. "Coverage tipi"): il piede TipGo del tooltip e la descrizione. */
  pickPlace?: string;
}) {
  const t = useT();
  const lang = useLang();
  const tip = useFloatAnchor<HoldBand>();
  const key = tip.anchor?.key;
  const id = useId();
  // Sul conto "12/18" che cosa conta (prima era solo il title del browser): tooltip col mouse e col fuoco
  const countTip = useFloatAnchor<true>();
  // Per lo screen reader i bersagli del pezzo (quelli del tooltip), nella descrizione
  const names = (items: HoldTarget[]) => items.map(x => typeName(x.label as TypeName, lang)).join(', ');
  // Dove porta il clic: in fondo al tooltip e alla descrizione di ogni pezzo
  const go = onPick && pickPlace ? goText(t, pickPlace) : '';
  const total = targets.length;
  const by = (p: HoldBand) => targets.filter(x => x.band === p);
  const n = targets.filter(x => stands(x.band)).length;
  const ratio = total ? n / total : 0;
  // In testata il membro con la sua sprite (un tooltip su un Pokémon), la riga del team con lo scudo
  const lead = mon ? { sprite: mon } : { lead: <TipGlyph icon="shield" /> };
  const countTone = alarm ? ` ${countClass(n, total)}` : '';
  const list = (items: HoldTarget[]) => <div className="kot-list">{items.map(x => <Target key={x.label} target={{ label: x.label, kind: 'type', plain: null, setup: null, once: null }} />)}</div>;
  return (
    <span className="kob-line hb-line">
      <span className="kob-row">
        {ORDER.map(p => {
          const items = by(p);
          if (!items.length) return null;
          return (
            <span key={p} className={`kob hb ${PIECE_CLS[p]}${alarm && !stands(p) ? ' hb-alarm' : ''}${onPick ? ' pick' : ''}`} style={pieceSize(items.length)}
              data-nav="" {...tip.bind(p)} aria-describedby={`${id}-${p}`}
              {...(onPick ? { role: 'button', onClick: () => { tip.close(); onPick(p); }, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tip.close(); onPick(p); } } } : { role: 'img' })}
              aria-label={`${HOLD_BANDS[p].tag} ${items.length}`}>
              <em aria-hidden="true">{HOLD_BANDS[p].tag}</em>
              <span className="kob-num"><b>{items.length}</b></span>
              <HiddenText id={`${id}-${p}`}>{go ? `${names(items)}. ${go}` : names(items)}</HiddenText>
            </span>
          );
        })}
        {key && (
          <FloatTip rect={tip.anchor!.rect} tone={stands(key) ? 'var(--good)' : key === 'two' ? 'var(--warn)' : 'var(--bad)'} className="kot">
            <TipHead {...lead} title={who} sub={<><KoBadge side="def" band={key} />{t(`hold.say.${key}`)}</>}
              num={<>{by(key).length}<small>/{total}</small></>} qualifier={of} />
            <TipSec>{list(by(key))}</TipSec>
            {go && <TipGo place={pickPlace!} />}
          </FloatTip>
        )}
      </span>
      <span className={`kob-count${countTone}`} style={{ '--r': ratio } as CSSProperties} data-nav="" role="img" {...countTip.bind(true)}
        aria-label={t('hold.countAria', { n, total })} aria-describedby={`${id}-count`}>
        <span className="kob-count-num" aria-hidden="true"><b>{n}</b><small>/{total}</small></span>
        <span className="kob-count-line" aria-hidden="true" />
        <HiddenText id={`${id}-count`}>{t('hold.countTitle')}</HiddenText>
      </span>
      {countTip.anchor && (
        <FloatTip rect={countTip.anchor.rect} tone="var(--accent)" className="kot small">
          <TipHead {...lead} title={who} sub={t('hold.countSub')} num={<>{n}<small>/{total}</small></>} qualifier={of} />
        </FloatTip>
      )}
    </span>
  );
}

/** Le colonne degli attaccanti dei 18 tipi (Att e AttSp): la tabella del "?" e la sua descrizione. */
export const attackerCols = (formatId: FormatId, t: ReturnType<typeof useT>): TypeStatCol[] => [
  { label: t('stat.atk'), value: type => dummyStats(formatId, type).atk },
  { label: t('stat.spa'), value: type => dummyStats(formatId, type).spa },
];

/**
 * Gli attaccanti dei 18 tipi (Coverage tipi della Difesa): Attacco e Attacco Speciale nella tabella dei 18 tipi; la nota
 * è la riga sotto il titolo (l'unico piede è "Clic: apri la guida" quando il "?" apre la guida).
 */
export function TypeAttackers({ formatId }: { formatId: FormatId }) {
  const t = useT();
  return (
    <>
      <TipHead lead={<TipGlyph icon="shield" />} title={t('hold.attackersTitle')} sub={t('ddetail.attackerTableTip', { power: STANDARD_POWER })} />
      <TipSec>
        <TypeStatTable cols={attackerCols(formatId, t)} />
      </TipSec>
    </>
  );
}

/**
 * Un colpo peggiore sotto la barra (squadra chiusa): il tipo, quanto toglie, la sua fascia, il colore della pastiglia e il contenuto del tooltip (lo stesso delle caselle di Coverage).
 */
interface WorstHit { label: string; pct: number; band: HoldBand; color?: string; tip?: ReactNode }

/** I tre colpi che fanno più male: prima chi manda KO in un colpo, poi dal danno più alto (a parità, l'ordine dato). */
export function worstOf<T extends WorstHit>(hits: T[], n = 3): T[] {
  return hits.map((h, i) => ({ h, i })).sort((a, b) => b.h.pct - a.h.pct || a.i - b.i).slice(0, n).map(x => x.h);
}

/**
 * Sotto la barra, a squadra chiusa: i colpi peggiori come pastiglie, come le mosse dell'Offesa: nel
 * colore del tipo, l'icona del tipo e il danno ("OHKO" se lo manda KO in un colpo, colorato
 * dalla fascia); passando sopra si apre il nome e compare il tooltip DreamDex col dettaglio del colpo.
 */
export function WorstHits({ hits }: { hits: WorstHit[] }) {
  const lang = useLang();
  const tip = useFloatAnchor<string>();
  if (!hits.length) return null;
  // Raggiungibili con le frecce (data-nav, nel gruppo della tabella della Generale): col fuoco il tooltip
  const open = hits.find(h => h.label === tip.anchor?.key);
  return (
    <span className="mcs wh">
      {hits.map(h => {
        const name = typeName(h.label, lang);
        return (
          <span key={h.label} className={`mc wh-${h.band}`} style={{ '--c': h.color ?? 'var(--faint)' } as CSSProperties}
            data-nav="" role="img" {...tip.bind(h.label)} aria-label={`${name} ${h.pct >= 100 ? 'OHKO' : `${h.pct}%`}`}>
            <TypeTile type={h.label} />
            <span className="mc-name">{name}</span>
            <b>{h.pct >= 100 ? 'OHKO' : <>{h.pct}<small>%</small></>}</b>
          </span>
        );
      })}
      {open?.tip && tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone={open.color ?? 'var(--faint)'} className="tip-w-m tht dht">{open.tip}</FloatTip>
      )}
    </span>
  );
}
