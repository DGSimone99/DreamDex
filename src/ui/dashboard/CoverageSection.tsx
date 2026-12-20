import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { CellState, DashboardData } from '../../engine/overviewDashboard';
import { typeName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import type { AnalysisView } from '../analysisView';
import type { KoFocus } from '../AreaDetail';
import { FloatTip, keyboardFocus, useFloatAnchor } from '../FloatTip';
import { Icon } from '../icons';
import { hint } from '../MoveTip';
import { typeColor } from '../Sprite';
import { typeIconUrl, tileStyle } from '../typeIcons';
import { useRoving } from '../useRoving';
import { DefenseTip, OffenseTip } from './CoverageTip';
import { DashCard, DashLink } from './DashCard';
import { watchSize } from '../watchSize';

/** Prima lettera minuscola: il dettaglio segue "Terra, colpisce:". */
const lower = (text: string) => text.charAt(0).toLocaleLowerCase() + text.slice(1);

/** Icona del tipo, decorativa: il nome è nel testo nascosto e nel tooltip della testata. */
function TypeIcon({ type }: { type: string }) {
  return <img className="dash-type ti-sq" style={tileStyle(type)} src={typeIconUrl(type)} alt="" width={22} height={22} draggable={false} />;
}

/**
 * Una casella: coperto appena visibile, minore in giallo, scoperto in rosso con la ✕. Il dettaglio a parole è il suo
 * nome (screen reader); a vista, al passaggio, il tooltip DreamDex (FloatTip) al posto del tooltip del browser.
 */
function Cell({ state, label, gentle, onEnter, onLeave }: { state: CellState; label: string; gentle: boolean; onEnter: (el: Element) => void; onLeave: () => void }) {
  // Raggiungibile con le frecce (data-nav: la tabella è un posto solo nel giro del Tab); col fuoco da tastiera il tooltip
  return (
    <td className={`dash-cell ${gentle && state !== 'ok' ? 'soft' : state}`} aria-label={label} data-nav="" data-tap-tip onMouseEnter={e => onEnter(e.currentTarget)} onMouseLeave={onLeave}
      onFocus={e => { if (keyboardFocus(e.currentTarget)) onEnter(e.currentTarget); }} onBlur={onLeave}>
      <Icon name={state === 'ok' ? 'check' : 'close'} />
    </td>
  );
}

/** Il lato di una casella dei tipi. */
type Side = 'offense' | 'defense';
/**
 * Sotto questa larghezza (tablet, colonna stretta dei portatili) le 18 colonne diventano caselle da 24 px: la griglia si
 * piega in due blocchi da 9 tipi uno sotto l'altro, con caselle e icone comode da toccare (scelta dell'utente, 2026-12-05).
 */
const HALVES_W = 640;
/**
 * Copertura: i 18 tipi, una riga per l'Offesa e una per la Difesa (l'ordine delle schede); non si comprime mai. Le minacce
 * del meta stanno nella scheda Meta dell'Analisi.
 */
export function CoverageSection({ coverage, gentle = false, weak = {}, onView }: {
  /** Offesa e Difesa deboli (C, D) a team completo: i loro numeri nella testata nel colore del voto. */
  weak?: Partial<Record<'strength' | 'defense', 'C' | 'D'>>;
  coverage: DashboardData['coverage'];
  /** Team appena iniziato (fino a 3 membri): niente allarmi, le caselle scoperte in grigio (i buchi sono normali). */
  gentle?: boolean;
  onView: (v: AnalysisView, sub?: string, focus?: KoFocus) => void;
}) {
  const t = useT();
  const lang = useLang();
  const defense = t('dash.rowDefense');
  const offense = t('dash.rowOffense');
  const title = t('dash.coverage');
  const names = coverage.cells.map(cell => typeName(cell.type, lang));
  const tip = useFloatAnchor<{ side: Side; i: number }>();
  const allGreen = coverage.cells.every(cell => cell.offense === 'ok' && cell.defense === 'ok');
  // Tutti i tipi verdi: una riga sola al posto delle 36 caselle uguali; la griglia si apre a richiesta
  const [gridOpen, setGridOpen] = useState(false);
  const folded = allGreen && !gentle && !gridOpen;

  // La larghezza del pannello dice se la griglia si piega in due
  const panel = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const apply = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    return watchSize(el, apply);
  }, []);
  const tipCell = tip.anchor ? coverage.cells[tip.anchor.key.i] : null;
  const nav = useRoving<HTMLDivElement>();
  const halves = width > 0 && width < HALVES_W;
  const blocks = halves ? [coverage.cells.slice(0, 9), coverage.cells.slice(9)] : [coverage.cells];

  // Per i lettori di schermo, prima delle caselle: i tipi scoperti (rossi) di ogni riga, o nessuno
  const summaryId = useId();
  const open = (side: Side) => coverage.cells.flatMap((cell, i) => (cell[side] === 'bad' ? [names[i]] : []));
  const [openOff, openDef] = [open('offense'), open('defense')];
  const summary = openOff.length || openDef.length
    ? t('sr.coverage.some', { offense: openOff.join(', ') || t('sr.nobody'), defense: openDef.join(', ') || t('sr.nobody') })
    : t('sr.coverage.none');

  // Il numero prima, come nelle testate di Ruoli e Velocità: "18/18 offesa · 18/18 difesa"
  const weakCls = (g?: 'C' | 'D') => (g ? `weak-${g}` : undefined);
  const typesMeta = <><b className={weakCls(weak.strength)}>{coverage.offense}</b> {offense.toLocaleLowerCase()} · <b className={weakCls(weak.defense)}>{coverage.defense}</b> {defense.toLocaleLowerCase()}</>;
  return (
    <DashCard className="dash-coverage" title={title}
      meta={typesMeta}
      links={<>
        <DashLink label={t('area.strength')} area={t('area.strength')} onClick={() => onView('strength', 'types')} />
        <DashLink label={t('area.defense')} area={t('area.defense')} onClick={() => onView('defense', 'coverageTypes')} />
      </>}>
      <p id={summaryId} hidden>{summary}</p>
      <div ref={panel} className="dash-cov-panel">
        {folded && (
          <p className="dash-note good dash-cov-all"><Icon name="check" />{t('dash.coverageAll', { n: coverage.cells.length })}
            <button type="button" className="dash-link dash-cov-show" onClick={() => setGridOpen(true)}>{t('dash.coverageShow')}</button>
          </p>
        )}
        {!folded && (
          <div ref={nav.ref} className={`dash-matrix-wrap${halves ? ' halves' : ''}`} onKeyDown={nav.onKeyDown} onFocus={nav.onFocus}>
            {blocks.map((cells, b) => {
              const first = b * 9;
              // Due blocchi: il nome dice quali tipi ha ognuno ("Copertura, da Normale a Terra")
              const label = blocks.length > 1 ? t('dash.coverageHalf', { title, from: names[first], to: names[first + cells.length - 1] }) : title;
              return (
                <table key={b} className="dash-matrix" aria-label={label} aria-describedby={summaryId}>
                  <thead>
                    <tr>
                      <td />
                      {cells.map((cell, k) => (
                        <th key={cell.type} scope="col" {...hint(names[first + k])}>
                          <TypeIcon type={cell.type} />
                          <span className="visually-hidden">{names[first + k]}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">{offense}</th>
                      {cells.map((cell, k) => <Cell key={cell.type} state={cell.offense} gentle={gentle} label={`${names[first + k]}, ${offense.toLocaleLowerCase()}: ${lower(cell.offenseNote)}`}
                        onEnter={el => tip.open({ side: 'offense', i: first + k }, el)} onLeave={tip.close} />)}
                    </tr>
                    <tr>
                      <th scope="row">{defense}</th>
                      {cells.map((cell, k) => <Cell key={cell.type} state={cell.defense} gentle={gentle} label={`${names[first + k]}, ${defense.toLocaleLowerCase()}: ${lower(cell.defenseNote)}`}
                        onEnter={el => tip.open({ side: 'defense', i: first + k }, el)} onLeave={tip.close} />)}
                    </tr>
                  </tbody>
                </table>
              );
            })}
          </div>
        )}
      </div>
      {tip.anchor && tipCell && (
        <FloatTip rect={tip.anchor.rect} tone={typeColor(tipCell.type)} className={`tip-w-m cov-tip ${tip.anchor.key.side}`}>
          {tip.anchor.key.side === 'offense' ? <OffenseTip cell={tipCell} /> : <DefenseTip cell={tipCell} />}
        </FloatTip>
      )}
    </DashCard>
  );
}
