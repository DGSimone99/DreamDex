import { useState, type CSSProperties, type FocusEvent, type MouseEvent } from 'react';
import type { TeamSet } from '../engine/sets';
import type { TypeName } from '../engine/types';
import { useLang, useT } from '../i18n/react';
import { typeName } from '../i18n/game';
import { keyboardFocus, useFloatAnchor } from './FloatTip';
import { useMemberTip } from './MemberCard';
import { PokemonIcon } from './PokemonName';
import { Sprite, typeColor } from './Sprite';
import { TypeIcons } from './typeIcons';
import { GRID_CELLS, useRoving } from './useRoving';

/** I pezzi comuni delle due Coverage tipi (Offesa e Difesa): la griglia del computer e le tessere di telefono e tablet. */

/** Colore della riga Copertura e delle tessere: verde se il tipo è coperto, rosso se è scoperto. */
export const levelTone = (hole: boolean) => (hole ? 'bad' : 'good');

/**
 * La griglia: la casella sotto il puntatore accende la sua riga e la sua colonna e apre il tooltip (`tip`; riga -1 = la
 * testata del tipo). Da tastiera è un posto solo nel giro del Tab e le frecce vanno di casella in casella; col fuoco la
 * casella fa le stesse cose. `mark`: una classe in più per tutta la colonna.
 */
export function useTypeGrid(mark?: (col: number) => string | false) {
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);
  const tip = useFloatAnchor<{ row: number; col: number }>();
  const nav = useRoving<HTMLTableElement>(GRID_CELLS);
  const colClass = (col: number, extra = '') => [extra, hover?.col === col && 'x-col', mark?.(col)].filter(Boolean).join(' ') || undefined;
  /** Il fuoco su una casella; `opens`: ha un tooltip. */
  const focusAt = (row: number, col: number, opens = false) => ({
    onFocus: (e: FocusEvent<HTMLElement>) => { setHover({ row, col }); if (opens && keyboardFocus(e.currentTarget)) tip.open({ row, col }, e.currentTarget); },
    onBlur: tip.close,
  });
  /** Mouse e fuoco di una casella. */
  const cellAt = (row: number, col: number, opens = true) => ({
    ...focusAt(row, col, opens),
    onMouseEnter: (e: MouseEvent<HTMLElement>) => { setHover({ row, col }); if (opens) tip.open({ row, col }, e.currentTarget); else tip.close(); },
    onMouseLeave: tip.close,
  });
  return {
    colClass, focusAt, cellAt, setHover, anchor: tip.anchor,
    /** La classe della riga di un membro; `focusSlot`: il membro da cui si è arrivati (gli altri spenti). */
    rowClass: (row: number, focusSlot?: number) => [hover?.row === row && 'x-row', focusSlot !== undefined && (row === focusSlot ? 'kf-row' : 'kf-off')].filter(Boolean).join(' ') || undefined,
    table: {
      ref: nav.ref, onKeyDown: nav.onKeyDown, onFocus: nav.onFocus,
      onMouseLeave: () => { setHover(null); tip.close(); },
      onBlur: (e: FocusEvent<HTMLElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(null); },
    },
  };
}

/** Un tipo per il team: quanto è coperto, se è scoperto, e il posto di chi fa meglio (null: nessuno). */
export interface TypeLevel { type: TypeName; level: number; hole: boolean; best: number | null }

/** Le ultime due righe della griglia: la copertura di ogni tipo e la sprite di chi fa meglio (la carta del set al passaggio). `names`: i nomi dei membri. */
export function TypeSumRows({ types, team, names, grid, levelLabel, bestLabel, holeLabel }: {
  types: TypeLevel[]; team: TeamSet[]; names: string[]; grid: ReturnType<typeof useTypeGrid>; levelLabel: string; bestLabel: string; holeLabel: string;
}) {
  const t = useT();
  const card = useMemberTip(400, undefined, true);
  const { colClass, focusAt, setHover } = grid;
  const head = (long: string, short: string) => (
    <th scope="row" onMouseEnter={() => setHover(null)} onFocus={() => setHover(null)}>
      <span className="row-plate"><span className="plate-long">{long}</span><span className="plate-short" aria-hidden="true">{short}</span></span>
    </th>
  );
  return (
    <>
      <tr className="ct-sum ct-sum-first">
        {head(levelLabel, t('flip.team'))}
        {types.map(({ type, level, hole }, i) => (
          <td key={type} className={colClass(i, 'ct-level')} onMouseEnter={() => setHover({ row: -1, col: i })} {...focusAt(-1, i)}>
            <span className={`ct-pill ${levelTone(hole)}`}>{level}%</span>
          </td>
        ))}
      </tr>
      <tr className="ct-sum ct-best">
        {head(bestLabel, t('flip.best'))}
        {types.map(({ type, hole, best }, i) => {
          // Col fuoco sulla casella la carta del migliore (col mouse si apre sulla sprite)
          const bind = best === null ? null : card.bind(team[best]);
          return (
            <td key={type} className={colClass(i)} onMouseEnter={() => setHover({ row: -1, col: i })}
              onFocus={e => { setHover({ row: -1, col: i }); if (bind && keyboardFocus(e.currentTarget)) bind.onFocus(e); }} onBlur={bind?.onBlur}>
              {best !== null
                ? <span className="ct-best-mon" {...bind}><Sprite species={names[best]} size={34} /><span className="visually-hidden">{names[best]}</span></span>
                : <span className="ct-best-none" aria-label={hole ? holeLabel : undefined}>—</span>}
            </td>
          );
        })}
      </tr>
      {card.tip}
    </>
  );
}

/** Telefono e tablet: una tessera per tipo (la copertura del team e chi fa meglio); toccandola si apre il suo foglio. `lit`: accesa, spenta o (null) normale. */
export function TypeTiles({ types, names, lit, onOpen, bestLabel, holeLabel, describedBy }: {
  types: TypeLevel[]; names: string[]; lit: (index: number) => boolean | null; onOpen: (index: number) => void; bestLabel: string; holeLabel: string; describedBy?: string;
}) {
  const t = useT();
  const lang = useLang();
  return (
    <ul className="ct-tiles" aria-label={t('detail.coverageTypes')} aria-describedby={describedBy}>
      {types.map(({ type, level, hole, best }, i) => {
        const on = lit(i);
        const name = typeName(type, lang);
        return (
          <li key={type} className={`ct-tile ${levelTone(hole)}${on === null ? '' : on ? ' kf-hit' : ' kf-dim'}`} style={{ '--tc': typeColor(type) } as CSSProperties}>
            <button type="button" className="ct-tile-open" onClick={() => onOpen(i)}
              aria-label={`${name}: ${t('detail.level')} ${level}%${best !== null ? `, ${bestLabel} ${names[best]}` : hole ? `, ${holeLabel}` : ''}`}>
              <span className="ct-tile-type" aria-hidden="true"><TypeIcons types={[type]} />{name}</span>
              <span className="ct-tile-pct" aria-hidden="true">{level}<i>%</i></span>
              {best !== null && <span className="ct-tile-best" aria-hidden="true"><PokemonIcon name={names[best]} /></span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** La testata di un tipo: l'icona, il segno dei tipi scoperti e, per i lettori di schermo, il nome e le statistiche del tooltip. */
export function TypeHead({ type, hole, holeLabel, stats, ...cell }: { type: TypeName; hole: boolean; holeLabel: string; stats: string; className?: string } & Partial<ReturnType<ReturnType<typeof useTypeGrid>['cellAt']>>) {
  const lang = useLang();
  return (
    <th scope="col" {...cell}>
      <TypeIcons types={[type]} />
      <span className="ct-flag" aria-hidden="true" />
      <span className="visually-hidden">{typeName(type, lang)}{hole && ` ${holeLabel}`}{` · ${stats}`}</span>
    </th>
  );
}
