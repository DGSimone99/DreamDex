import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { CellState, DashboardData, MetaThreat } from '../../engine/overviewDashboard';
import { formatPercent } from '../../i18n';
import { typeName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import type { AnalysisView } from '../analysisView';
import type { KoFocus } from '../AreaDetail';
import { FloatTip, goText, keyboardFocus, TipGo, useFloatAnchor } from '../FloatTip';
import { Icon } from '../icons';
import { hint } from '../MoveTip';
import { FormeName } from '../candidateParts';
import { PokemonIcon } from '../PokemonName';
import { typeColor } from '../Sprite';
import { TipGlyph, TipHead, TipSec } from '../TipHead';
import { typeIconUrl, tileStyle } from '../typeIcons';
import { useMediaQuery } from '../useMediaQuery';
import { useRoving } from '../useRoving';
import { DefenseTip, OffenseTip } from './CoverageTip';
import { DashCard, DashLink } from './DashCard';
import { ThreatTip } from './ThreatTip';
import { useReasonText } from './threatText';
import { tabStep } from '../tabStep';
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
/** La larghezza minima di una piastrella della scheda Meta e lo stacco fra due: quante ne stanno in fila. */
const TILE_MIN = 96;
const TILE_GAP = 6;
/** La piastrella "+N" delle minacce che non stanno: stretta, solo il numero (le altre prendono il posto che resta). */
const MORE_W = 44;
/** Portatili stretti: nella testata "con un solo check" non sta, lì "con 1 check" (la testata ha anche i link). */
const NARROW_HEAD = '(min-width: 1100px) and (max-width: 1279px)';
/**
 * Sotto questa larghezza (tablet, colonna stretta dei portatili) le 18 colonne diventano caselle da 24 px: la griglia si
 * piega in due blocchi da 9 tipi uno sotto l'altro, con caselle e icone comode da toccare (scelta dell'utente, 2026-12-05).
 */
const HALVES_W = 640;
/** Senza misura (test, scheda nascosta): sette piastrelle. */
const TILES_DEFAULT = 7;

/**
 * Copertura, con due schede nel titolo (si apre su Tipi, o su Meta se i tipi sono tutti verdi e c'è il meta):
 * - Tipi: i 18 tipi, una riga per l'Offesa e una per la Difesa (l'ordine delle schede); non si comprime mai.
 * - Meta (solo col meta, e solo dove il Meta non è un'area a sé: lì le minacce stanno nella scheda Meta dell'Analisi): le sole minacce del meta che il team gestisce peggio (regola di `metaThreats`), come piastrelle
 *   in fila: l'icona del Box su un piedistallo rosso (scoperta) o giallo (a fatica), il nome sotto e in alto a destra lo
 *   scudo (Difesa) nel suo colore (rosso nessuno, giallo uno solo). Quelle che non stanno nel "+N". Senza minacce un
 *   segno verde. Le due schede sono alte uguali.
 * Al passaggio sulla minaccia il tooltip con la ragione e l'uso; il clic apre la Coverage meta della Difesa con la
 * colonna della minaccia accesa.
 */
export function CoverageSection({ coverage, threats, gentle = false, incomplete = false, both = false, weak = {}, onView }: {
  /** Offesa e Difesa deboli (C, D) a team completo: i loro numeri nella testata nel colore del voto. */
  weak?: Partial<Record<'strength' | 'defense', 'C' | 'D'>>;
  coverage: DashboardData['coverage'];
  /**
   * Cruscotto alto (Riassunto ricco): c'è posto per Tipi e Meta insieme, uno sotto l'altro e senza schede; la testata dice
   * i numeri di tutti e due. Altrimenti le due schede.
   */
  both?: boolean;
  /**
   * Team appena iniziato (fino a 3 membri): niente allarmi (i buchi sono normali). Caselle scoperte e minacce in grigio
   * tratteggiato invece che rosse e gialle, niente numero rosso sulla scheda Meta.
   */
  gentle?: boolean;
  /** Team incompleto (meno di 6): il numero della scheda Meta resta grigio, come quello della barra laterale. */
  incomplete?: boolean;
  /** Le minacce del meta (solo col meta): la scheda Meta. */
  threats?: DashboardData['threats'];
  onView: (v: AnalysisView, sub?: string, focus?: KoFocus) => void;
}) {
  const t = useT();
  const lang = useLang();
  const defense = t('dash.rowDefense');
  const offense = t('dash.rowOffense');
  const title = t('dash.coverage');
  const names = coverage.cells.map(cell => typeName(cell.type, lang));
  const tip = useFloatAnchor<{ side: Side; i: number }>();
  // Si apre su Tipi; con i tipi tutti verdi (Offesa e Difesa) e il meta, su Meta: lì c'è qualcosa da guardare. Dopo un clic
  // del giocatore vale la sua scelta finché la card resta
  const [chosen, setView] = useState<'types' | 'meta' | null>(null);
  const allGreen = coverage.cells.every(cell => cell.offense === 'ok' && cell.defense === 'ok');
  const view = chosen ?? (threats && allGreen ? 'meta' : 'types');
  // Tutti i tipi verdi: una riga sola al posto delle 36 caselle uguali; la griglia si apre a richiesta
  const [gridOpen, setGridOpen] = useState(false);
  const folded = allGreen && !gentle && !gridOpen;
  const stacked = both && !!threats;
  const meta = (view === 'meta' || stacked) && !!threats;
  const reasonText = useReasonText();
  const thrTip = useFloatAnchor<string>();
  const moreTip = useFloatAnchor<true>();
  const goId = useId();
  const place = `${t('area.defense')} › ${t('dash.threatFoot')}`;
  const list = threats?.list ?? [];

  // Quante piastrelle stanno in fila: dalla larghezza del pannello
  const panel = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const apply = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    return watchSize(el, apply);
  }, []);
  const fits = (room: number) => Math.max(2, Math.floor((room + TILE_GAP) / (TILE_MIN + TILE_GAP)));
  const slots = width > 0 ? Math.max(3, fits(width)) : TILES_DEFAULT;
  // Se non stanno tutte: il "+N" stretto in fondo e le altre piastrelle nel posto che resta
  const shownThreats = list.length > slots ? list.slice(0, width > 0 ? fits(width - MORE_W - TILE_GAP) : slots - 1) : list;
  const hiddenThreats = list.slice(shownThreats.length);
  const openCount = list.filter(x => x.status === 'open').length;
  const thinCount = list.length - openCount;

  const word = (x: MetaThreat) => t(x.status === 'open' ? 'dash.threatOpen' : 'dash.threatThin');
  const usage = (x: MetaThreat) => t('dash.threatUsage', { pct: formatPercent(lang, x.usage) });
  /** Lo stato di una minaccia in Difesa: nessuno la regge (rosso), uno solo (giallo). */
  const stateOf = (x: MetaThreat): CellState => (x.reasons[0]?.by.length ? 'minor' : 'bad');
  /** Il clic apre la Coverage meta della Difesa (quella dell'Offesa è stata tolta). */
  const openThreat = (x?: MetaThreat) =>
    (x ? onView('defense', 'coverageMeta', { kind: 'threat', side: 'defense', species: x.species }) : onView('defense', 'coverageMeta'));
  const tipThreat = thrTip.anchor ? list.find(x => x.species === thrTip.anchor!.key) : undefined;
  const tipCell = tip.anchor ? coverage.cells[tip.anchor.key.i] : null;
  const nav = useRoving<HTMLDivElement>();
  const halves = width > 0 && width < HALVES_W;
  const blocks = halves ? [coverage.cells.slice(0, 9), coverage.cells.slice(9)] : [coverage.cells];

  // Per i lettori di schermo, prima delle caselle: i tipi scoperti (rossi) di ogni riga, o nessuno; nel meta quante minacce
  const summaryId = useId();
  const open = (side: Side) => coverage.cells.flatMap((cell, i) => (cell[side] === 'bad' ? [names[i]] : []));
  const [openOff, openDef] = [open('offense'), open('defense')];
  const summary = meta
    ? (list.length ? t('dash.metaSr', { open: openCount, thin: thinCount }) : t('dash.threatsNone'))
    : openOff.length || openDef.length
      ? t('sr.coverage.some', { offense: openOff.join(', ') || t('sr.nobody'), defense: openDef.join(', ') || t('sr.nobody') })
      : t('sr.coverage.none');

  // Le due schede: frecce destra e sinistra per passare dall'una all'altra
  const tabs = threats && !stacked && (
    <span className="dash-tabs" role="tablist" aria-label={t('dash.tabsLabel')} data-view={view}
      onKeyDown={e => {
        const views = ['types', 'meta'] as const;
        const step = tabStep(e.key, views.indexOf(view), views.length, { homeEnd: false });
        if (step === null) return;
        e.preventDefault();
        const next = views[step];
        setView(next);
        (e.currentTarget.querySelector(`[data-view="${next}"]`) as HTMLElement | null)?.focus();
      }}>
      {(['types', 'meta'] as const).map(v => (
        <button key={v} type="button" role="tab" data-view={v} aria-selected={view === v} tabIndex={view === v ? 0 : -1} onClick={() => setView(v)}
          // "Meta, 3 minacce senza check" (non "Meta3")
          aria-label={v === 'meta' && openCount > 0 && !gentle ? `${t('dash.tabMeta')}, ${openCount === 1 ? t('dash.tabMetaOpenOne') : t('dash.tabMetaOpen', { n: openCount })}` : undefined}>
          {/* Tipi: tre mini icone di tipo sovrapposte; Meta: il globo della sezione Meta della barra laterale */}
          {v === 'types'
            ? <span className="dash-tab-trio" aria-hidden="true">{(['Fire', 'Water', 'Grass'] as const).map(type => <img key={type} src={typeIconUrl(type)} alt="" draggable={false} />)}</span>
            : <Icon name="globe" />}
          {t(v === 'types' ? 'dash.tabTypes' : 'dash.tabMeta')}
          {v === 'meta' && openCount > 0 && !gentle && <span className={`dash-tab-n${incomplete ? ' minor' : ''}`} aria-hidden="true">{openCount}</span>}
        </button>
      ))}
    </span>
  );
  // Il numero prima, come nelle testate di Ruoli e Velocità: "18/18 offesa · 18/18 difesa", "4 senza check · 8 con un solo check"
  const weakCls = (g?: 'C' | 'D') => (g ? `weak-${g}` : undefined);
  const typesMeta = <><b className={weakCls(weak.strength)}>{coverage.offense}</b> {offense.toLocaleLowerCase()} · <b className={weakCls(weak.defense)}>{coverage.defense}</b> {defense.toLocaleLowerCase()}</>;
  const narrowHead = useMediaQuery(NARROW_HEAD);
  // Il fumetto dice cos'è un check (parola di Smogon che resta)
  const threatsMeta = list.length > 0 && <span {...hint(t('dash.checkHint'))}><b className={openCount && !gentle && !incomplete ? 'bad' : undefined}>{openCount}</b> {t('dash.headOpen')} · <b>{thinCount}</b> {t(narrowHead ? 'dash.headThinShort' : 'dash.headThin')}</span>;
  const sideMark = (x: MetaThreat) => (
    <span className={`cov-side ${gentle ? 'soft' : stateOf(x)}`}><Icon name="shield" /></span>
  );

  return (
    <DashCard className="dash-coverage" title={title} tabs={tabs}
      meta={stacked ? <>{typesMeta}{threatsMeta && <> · {threatsMeta}</>}</> : meta ? threatsMeta : typesMeta}
      links={<>
        {/* Tipi: ognuno porta alla sua Coverage tipi; Meta: alla sua Coverage meta. Tipi e Meta insieme: alla Coverage tipi
            (la griglia è subito sotto; ogni piastrella del Meta porta già alla sua Coverage meta) */}
        <DashLink label={t('area.strength')} area={t('area.strength')} onClick={() => onView('strength', 'types')} />
        <DashLink label={t('area.defense')} area={t('area.defense')} onClick={() => (meta && !stacked ? openThreat() : onView('defense', 'coverageTypes'))} />
      </>}>
      <p id={summaryId} hidden>{summary}</p>
      <div ref={panel} role={threats && !stacked ? 'tabpanel' : undefined} className={`dash-cov-panel${stacked ? ' both' : ''}`} aria-describedby={meta ? summaryId : undefined}>
        {(!meta || stacked) && folded && (
          <p className="dash-note good dash-cov-all"><Icon name="check" />{t('dash.coverageAll', { n: coverage.cells.length })}
            <button type="button" className="dash-link dash-cov-show" onClick={() => setGridOpen(true)}>{t('dash.coverageShow')}</button>
          </p>
        )}
        {(!meta || stacked) && !folded && (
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
        {meta && (
          list.length === 0
            ? <p className="dash-note good dash-meta-none"><Icon name="check" />{t('dash.threatsNone')}</p>
            : (
              <ul className={`cov-tiles${shownThreats.length < list.length ? ' has-more' : ''}`} aria-label={`${title}: ${t('dash.tabMeta')}`}
                style={{ '--n': shownThreats.length < list.length ? shownThreats.length : slots, '--more-w': `${MORE_W}px` } as CSSProperties}>
                {shownThreats.map(x => (
                  <li key={x.species}>
                    <button type="button" className={`cov-tile ${x.status}${gentle ? ' soft' : ''}`}
                      aria-label={t('dash.threatLabel', { species: x.species, word: word(x), reasons: `${t('area.defense')}: ${reasonText(x)[0]}`, usage: usage(x) })}
                      aria-describedby={goId}
                      onClick={() => { thrTip.close(); openThreat(x); }}
                      onMouseEnter={e => thrTip.open(x.species, e.currentTarget)} onMouseLeave={thrTip.close}
                      onFocus={e => { if (keyboardFocus(e.currentTarget)) thrTip.open(x.species, e.currentTarget); }} onBlur={thrTip.close}>
                      {/* Quanto si usa nel meta, piccolo nell'angolo libero; dove la piastrella è stretta lo nasconde il CSS
                          (resta nel tooltip e nell'aria-label) */}
                      <span className="cov-pct" aria-hidden="true">{formatPercent(lang, x.usage, x.usage >= 0.01 ? 0 : 1)}</span>
                      <span className="cov-sides" aria-hidden="true">{sideMark(x)}</span>
                      <span className="cov-mon" aria-hidden="true"><PokemonIcon name={x.species} /></span>
                      {/* Il nome come sulle carte della scheda Pokémon: la specie e accanto la forma piccola o il segno della Mega
                          (Charizard ◆Y), così le forme lunghe stanno nella piastrella; il nome intero è nell'aria-label */}
                      <b className="cov-name" aria-hidden="true"><FormeName species={x.species} /></b>
                    </button>
                  </li>
                ))}
                {hiddenThreats.length > 0 && (
                  <li>
                    <button type="button" className="cov-tile more"
                      aria-label={t('dash.threatsMoreSr', { n: hiddenThreats.length, list: hiddenThreats.map(x => `${x.species} (${word(x)})`).join(', ') })}
                      aria-describedby={goId}
                      onClick={() => { moreTip.close(); openThreat(); }}
                      onMouseEnter={e => moreTip.open(true, e.currentTarget)} onMouseLeave={moreTip.close}
                      onFocus={e => { if (keyboardFocus(e.currentTarget)) moreTip.open(true, e.currentTarget); }} onBlur={moreTip.close}>
                      <span className="more-n" aria-hidden="true">{t('dash.threatsMore', { n: hiddenThreats.length })}</span>
                    </button>
                  </li>
                )}
              </ul>
            )
        )}
      </div>
      {/* Dove porta il clic sulle minacce, per i lettori di schermo */}
      {threats && <span id={goId} hidden>{goText(t, place)}</span>}
      {/* Il tooltip della minaccia, lo stesso ovunque (ThreatTip): lo scudo della Difesa (reggerla) */}
      {thrTip.anchor && tipThreat && (
        <ThreatTip rect={thrTip.anchor.rect} species={tipThreat.species} status={tipThreat.status} usage={tipThreat.usage} go={place}
          reasons={[{ side: 'defense', text: reasonText(tipThreat)[0], state: stateOf(tipThreat) === 'bad' ? 'open' : 'thin' }]} />
      )}
      {moreTip.anchor && (
        <FloatTip rect={moreTip.anchor.rect} tone={hiddenThreats.some(x => x.status === 'open') ? 'var(--bad)' : 'var(--warn)'} className="thr-tip tip-w-m">
          <TipHead lead={<TipGlyph icon="warning" />} title={t('dash.threatsMoreHead', { n: hiddenThreats.length })} />
          <TipSec>
            <ul className="thr-tip-why">
              {hiddenThreats.map(x => <li key={x.species} className={x.status === 'open' ? 'open' : 'thin'}><b>{x.species}</b> {word(x)}</li>)}
            </ul>
          </TipSec>
          <TipGo place={place} />
        </FloatTip>
      )}
      {tip.anchor && tipCell && (
        <FloatTip rect={tip.anchor.rect} tone={typeColor(tipCell.type)} className={`tip-w-m cov-tip ${tip.anchor.key.side}`}>
          {tip.anchor.key.side === 'offense' ? <OffenseTip cell={tipCell} /> : <DefenseTip cell={tipCell} />}
        </FloatTip>
      )}
    </DashCard>
  );
}
