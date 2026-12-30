import { useEffect, useId, useState } from 'react';
import { AnalysisSheet } from '../AnalysisSheet';
import { SheetTipsLink } from '../problems/TipsLink';
import { countClass } from '../CardsLegend';
import { dummyStats, stands, type HoldBand, type TypeCell } from '../../engine/defense';
import { DEFAULT_FORMAT } from '../../engine/format';
import { battleName, battleSpecies } from '../../engine/dex';
import type { TeamDefense } from '../../engine/defense';
import type { TypeName } from '../../engine/types';
import { weatherMitigations, type WeatherMitigation } from '../../engine/synergy';
import { useLang, useT } from '../../i18n/react';
import { typeName } from '../../i18n/game';
import { formatMultiplier, mitigationNote, mitigationParts } from '../AnalysisTables';
import { CONDITION_TYPE } from '../dashboard/ConditionTip';
import { KoBadge } from '../KoBadge';
import { TipDmg, TipHead, TipRow, TipRows, TipSec, TipTypeIcon } from '../TipHead';
import { EffLegend, EffTag, effClass, effLabel, effWord } from '../effTag';
import { CategoryIcon } from '../CategoryIcon';
import type { DmgRange } from '../dmgText';
import type { AreaContext } from '../AreaDetail';
import { MemberMon } from './MemberMon';
import { Typed } from '../TypeText';
import { TypeIcons } from '../typeIcons';
import { FloatTip, useFloatAnchor } from '../FloatTip';
import { Sprite, typeColor } from '../Sprite';
import { SPRITE_TIP_ROW } from '../spriteSizes';
import { TypeStatsTip } from '../TypeStatsTip';
import { HOLD_BANDS, HOLD_ORDER } from './holds';
import { FocusNote } from '../offense/KoBadges';
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { AreaHero, HeroCount } from '../AreaHero';
import { SheetRow } from '../analysisRows';
import { TypeHead, TypeSumRows, TypeTiles, useTypeGrid, type TypeLevel } from '../typeGrid';

/**
 * Coverage tipi della Difesa: un membro per riga (nello stesso punto delle altre schede), i 18 tipi in colonna. In ogni
 * casella il danno di un colpo forte di quel tipo sul lato peggiore (fisico o speciale), colorato per i colpi che regge
 * col semaforo della Generale (OHKO rosso, 2HKO giallo, 3HKO verde chiaro, 4 o più verde), con l'etichetta di efficacia
 * in basso a sinistra quando il tipo non è neutro (×4, ×2, ×½, ×¼, 0); il suggerimento dà i due lati. L'interruttore "Solo
 * efficacia" (`ctx.effOnly`) spegne le caselle neutre. Col puntatore la colonna si accende e sotto l'icona compare il tipo.
 * In fondo Regge (chi resta in piedi dopo tre colpi); la Copertura del tipo sta nel suggerimento della sua pillola.
 * Sotto la tabella una riga bassa in fondo al pannello: a sinistra la legenda dei colori, poi le note del meteo.
 * I tipi scoperti hanno il filo rosso sotto l'icona.
 */
export function DefenseTypes({ defense, ctx }: { defense: TeamDefense; ctx: AreaContext }) {
  const t = useT();
  const lang = useLang();
  const { team, analysis } = ctx;
  const roomy = !!ctx.roomy;
  const narrow = useMediaQuery(FLIP_TABLES_QUERY);
  // Telefono e tablet: 18 tessere come nell'Offesa (quanto il team regge il tipo, chi lo regge meglio); il foglio coi membri
  const [sheetCol, setSheetCol] = useState<number | null>(null);
  // Aperta da un pezzo della barra in Generale: la riga del membro e i tipi di quel pezzo accesi, il resto spento
  const focus = ctx.focus?.kind === 'dtypes' ? ctx.focus : null;
  const { rows, weak } = defense.coverageTypes;
  // Da una pillola della testata: la colonna (o la tessera) di quel tipo accesa, le altre spente; sulle carte anche il foglio
  const typeFocus = ctx.focus?.kind === 'type' && ctx.focus.side === 'defense' ? ctx.focus.type : null;
  const typeCol = typeFocus ? rows.findIndex(row => row.type === typeFocus) : -1;
  useEffect(() => {
    if (narrow && ctx.focus?.kind === 'type' && ctx.focus.side === 'defense' && ctx.focus.open && typeCol >= 0) setSheetCol(typeCol);
  }, [ctx.focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const multipliers = new Map(analysis.weakness.map(row => [row.type, row.multipliers]));
  // Il membro del motore per ogni posto del team (i Pokémon sconosciuti non ci sono)
  let next = 0;
  const slots = team.map(set => {
    const name = battleSpecies(set)?.name;
    if (!name || defense.typed[next]?.species !== name) return null;
    return next++;
  });
  const grid = useTypeGrid();
  const { colClass } = grid;
  const names = team.map(battleName);
  // Le note del meteo stanno sulla riga della legenda, dopo di lei; se non ci entrano si tagliano coi puntini e il testo intero è nel suggerimento
  const mitigations = weatherMitigations(team);
  const notes = mitigations.map(m => mitigationNote(m, lang));
  const formatId = ctx.formatId ?? DEFAULT_FORMAT.formatId;
  const attackerLabel = (type: string) => { const a = dummyStats(formatId, type); return `${t('stat.atk')} ${a.atk}, ${t('stat.spa')} ${a.spa}`; };
  // Chi regge meglio ogni tipo (il credito più alto), solo se lo regge davvero (3HKO o meglio)
  const types = rows.map((row, i): TypeLevel => {
    let best: number | null = null, top = -1;
    slots.forEach((at, slot) => {
      if (at === null) return;
      const { credits, cells } = defense.typed[at];
      const credit = (credits[2 * i] + credits[2 * i + 1]) / 2;
      if (stands(cells[i].band) && credit > top) { best = slot; top = credit; }
    });
    return { type: row.type as TypeName, level: row.level, hole: weak.includes(row.type), best };
  });
  // Il tooltip: sulla casella di un membro il colpo sui due lati, sulla testata (riga -1) l'attaccante medio del tipo
  const { anchor } = grid;
  const at = anchor && anchor.key.row >= 0 ? slots[anchor.key.row] : null;
  const openCell = anchor && at !== null ? { ...defense.typed[at].cells[anchor.key.col], ...defense.typed[at].ranges?.[anchor.key.col] } : null;
  const openType = anchor ? types[anchor.key.col].type : null;
  const notesId = useId();
  // Per i lettori di schermo, prima della griglia: i tipi che nessuno regge (i fili rossi in testata), poi le note del meteo
  const summaryId = useId();
  const weakNames = types.filter(row => row.hole).map(row => typeName(row.type, lang));

  /** La casella di un membro su un tipo: il danno del colpo forte sul lato peggiore, colorato per quanto regge. */
  const hitCell = (member: number, row: (typeof rows)[number], i: number) => {
    const s = slots[member];
    const cell = s === null ? null : defense.typed[s].cells[i];
    if (!cell) return <td key={`${member}-${row.type}`} className={colClass(i, `rob-cell ht-cell hold-none${ctx.effOnly ? ' eff-dim' : ''}${focus || typeFocus ? ' kf-dim' : ''}`)} {...grid.focusAt(member, i)}>—</td>;
    const band = HOLD_BANDS[cell.band];
    const tag = effLabel(multipliers.get(row.type as TypeName)?.[member] ?? 1, 'defense');
    return (
      <td key={`${member}-${row.type}`} className={colClass(i, `rob-cell ht-cell ${band.cls}${effClass(tag, ctx.effOnly)}${focus ? (member === focus.slot && cell.band === focus.band ? ' kf-hit' : ' kf-dim') : typeFocus ? (i === typeCol ? ' kf-hit' : ' kf-dim') : ''}`)}
        {...grid.cellAt(member, i)}>
        <span className="ct-num">{cell.band !== 'ohko' && cell.pct >= 100 ? 99 : cell.pct}<i>%</i></span>
        <span className="visually-hidden"> {band.tag} · {t('ddetail.sides', { p: cell.physical, s: cell.special })}</span>
        <EffTag label={tag} side="defense" />
      </td>
    );
  };
  /** Il piede della griglia e delle tessere: da dove si è arrivati (con la ✕), se no la legenda con la sua nota e il meteo. */
  const foot = (note: string) => (
    <div className="rob-legend ht-foot">
      {focus
        ? <FocusNote name={battleName(team[focus.slot])} band="two" text={t(`hold.focus.${focus.band}`, { name: battleName(team[focus.slot]) })} onClear={ctx.clearFocus} />
        : typeFocus ? <FocusNote name={typeFocus} band="two" text={t('kob.focusThreat', { name: typeName(typeFocus as TypeName, lang) })} onClear={ctx.clearFocus} />
        : <span className="area-legend" aria-hidden="true"><DefenseTypesLegend note={note} /></span>}
      {!focus && !typeFocus && notes.length > 0 && <NotesLine id={notesId} notes={notes} mitigations={mitigations} />}
    </div>
  );

  if (narrow) {
    const held = rows.length - weak.length;
    // Aperta da un pezzo della barra in Generale: si accendono i tipi di quel pezzo per quel membro
    const lit = (i: number) => {
      if (typeFocus) return i === typeCol;
      if (!focus || slots[focus.slot] === null) return null;
      const cell = defense.typed[slots[focus.slot]!].cells[i];
      return !!cell && cell.band === focus.band;
    };
    const openRow = sheetCol === null ? null : types[sheetCol];
    return (
      <div className="def-types ct-tiles-frame">
        <p id={summaryId} hidden>{weakNames.length ? t('sr.types.defense', { list: weakNames.join(', ') }) : t('sr.types.defenseNone')}</p>
        <AreaHero label={t('detail.level')}>
          <HeroCount n={held} of={rows.length} tone={countClass(held, rows.length)}>{t('ddetail.tiles.held')}</HeroCount>
        </AreaHero>
        <TypeTiles types={types} names={names} lit={lit} onOpen={setSheetCol} bestLabel={t('ddetail.tiles.bestHolder')} holeLabel={t('analysis.shortfallSerious')} describedBy={summaryId} />
        {foot(t('ddetail.tiles.note'))}
        {openRow && sheetCol !== null && (
          <AnalysisSheet title={typeName(openRow.type, lang)} lead={<TypeIcons types={[openRow.type]} />} onClose={() => setSheetCol(null)} className="ct-sheet"
            foot={<SheetTipsLink ctx={ctx} subject={openRow.type} onClose={() => setSheetCol(null)} />}
            sub={`${t('detail.level')} ${openRow.level}%${openRow.best !== null ? ` · ${t('ddetail.tiles.bestHolder')}: ${names[openRow.best]}` : ''}`}>
            <ul className="ct-sheet-rows">
              {team.map((_, slot) => {
                const cell = slots[slot] === null ? null : defense.typed[slots[slot]!].cells[sheetCol];
                const tag = effLabel(multipliers.get(openRow.type)?.[slot] ?? 1, 'defense');
                return (
                  <SheetRow key={`${names[slot]}-${slot}`} className={`dt-sheet-row ${cell ? HOLD_BANDS[cell.band].cls : 'hold-none'}`} dim={ctx.effOnly && !tag} name={names[slot]}>
                    {cell ? <>
                      <span className="dt-sheet-band">{HOLD_BANDS[cell.band].tag}</span>
                      <EffTag label={tag} side="defense" />
                      <span className="ct-sheet-pct">{cell.band !== 'ohko' && cell.pct >= 100 ? 99 : cell.pct}<i>%</i></span>
                    </> : null}
                  </SheetRow>
                );
              })}
            </ul>
            <span className="area-legend ct-sheet-legend" aria-hidden="true"><DefenseTypesLegend note={t('ddetail.types.note')} /><EffLegend side="defense" /></span>
          </AnalysisSheet>
        )}
      </div>
    );
  }

  return (
    <div className={`def-frame def-types${roomy ? ' roomy' : ''}`}>
      <div className="ad-scroll">
        <p id={summaryId} hidden>{weakNames.length ? t('sr.types.defense', { list: weakNames.join(', ') }) : t('sr.types.defenseNone')}</p>
        <table aria-label={`${t('area.defense')}: ${t('detail.coverageTypes')}`} className="def-grid spaced ct-table"
          aria-describedby={!focus && notes.length ? `${summaryId} ${notesId}` : summaryId} {...grid.table}>
          <colgroup><col className="def-col-mon" />{rows.map(row => <col key={row.type} />)}</colgroup>
          <thead>
            <tr>
              <th scope="col" className="def-mon-h">{t('detail.member')}</th>
              {types.map(({ type, hole }, i) => (
                <TypeHead key={type} type={type} hole={hole} holeLabel={t('analysis.shortfallSerious')} stats={attackerLabel(type)} className={colClass(i, hole ? 'sev-serious' : '')} {...grid.cellAt(-1, i)} />
              ))}
            </tr>
          </thead>
          <tbody>
            {team.map((set, member) => (
              <tr key={member} className={grid.rowClass(member, focus?.slot)}>
                <th scope="row" {...grid.cellAt(member, -1, false)}><MemberMon name={names[member]} set={set} stats /></th>
                {rows.map((row, i) => hitCell(member, row, i))}
              </tr>
            ))}
            {/* In fondo, come nell'Offesa: la Copertura di ogni tipo e chi lo regge meglio */}
            <TypeSumRows types={types} team={team} names={names} grid={grid} levelLabel={t('ddetail.level')} bestLabel={t('ddetail.types.best')} holeLabel={t('analysis.shortfallSerious')} />
          </tbody>
        </table>
      </div>
      {anchor && openType && anchor.key.row < 0 && (
        <FloatTip rect={anchor.rect} tone={typeColor(openType)} className="tip-w-s tst">
          <TypeStatsTip type={openType} sub={t('ddetail.attackerTip')}
            stats={[[t('stat.atk'), dummyStats(formatId, openType).atk], [t('stat.spa'), dummyStats(formatId, openType).spa]]} />
        </FloatTip>
      )}
      {anchor && openType && openCell && (
        <FloatTip rect={anchor.rect} tone={typeColor(openType)} className="tip-w-m tht dht">
          <DefenseHitTip type={openType} species={names[anchor.key.row]} cell={openCell}
            mult={multipliers.get(openType)?.[anchor.key.row] ?? 1} />
        </FloatTip>
      )}
      {foot(t('ddetail.types.note'))}
    </div>
  );
}

/**
 * Il tooltip di una casella: il tipo in testata col badge dei colpi; il membro (sprite, nome, sotto l'efficacia a parole:
 * "debole ×2", "resiste ×½"), poi il colpo forte di quel tipo sui due lati, una riga di danno ciascuno (Fisica, Speciale:
 * il danno e la fascia).
 */
export function DefenseHitTip({ type, species, cell, mult }: { type: string; species: string; cell: TypeCell & { physicalRange?: DmgRange | null; specialRange?: DmgRange | null }; mult: number | null | undefined }) {
  const t = useT();
  const lang = useLang();
  const eff = effWord(t, mult, 'defense');
  const side = (category: 'Physical' | 'Special', pct: number, band: HoldBand, range: DmgRange | null | undefined) => (
    <TipRow className="dht-side" lead={<CategoryIcon category={category} />} title={t(category === 'Physical' ? 'tip.physical' : 'tip.special')}
      value={<TipDmg pct={pct} range={range} side="def" band={band} immune={mult === 0} />} />
  );
  return (
    <>
      <TipHead lead={<TipTypeIcon type={type} />} title={typeName(type as TypeName, lang)} badge={<KoBadge side="def" band={cell.band} />} />
      <TipSec>
        <TipRows>
          <TipRow lead={<Sprite species={species} size={SPRITE_TIP_ROW} />} title={species} sub={eff ? <span className="tip-eff">{eff}</span> : undefined} />
          {side('Physical', cell.physical, cell.physicalBand, cell.physicalRange)}
          {side('Special', cell.special, cell.specialBand, cell.specialRange)}
        </TipRows>
      </TipSec>
    </>
  );
}

/** La legenda dei colori di Coverage tipi della Difesa: dalla fascia migliore (4HKO+) alla peggiore (OHKO), come le barre; davanti cosa sono i numeri (`note`). */
function DefenseTypesLegend({ note }: { note: string }) {
  return (
    <>
      <span>{note}</span>
      {[...HOLD_ORDER].reverse().map(b => <span key={b} className="area-legend-swatch"><i className={HOLD_BANDS[b].cls} />{HOLD_BANDS[b].tag}</span>)}
    </>
  );
}

/**
 * Le note del meteo sulla riga della legenda: se non ci stanno si tagliano coi puntini e il testo intero è nel tooltip
 * DreamDex (col mouse e col fuoco, prima era il title del browser); per lo screen reader il testo intero c'è sempre e la
 * griglia lo usa come descrizione (`id`).
 */
function NotesLine({ id, notes, mitigations }: { id: string; notes: string[]; mitigations: WeatherMitigation[] }) {
  const t = useT();
  const lang = useLang();
  const tip = useFloatAnchor<true>();
  const name = (m: WeatherMitigation) => t(`conditionName.${m.condition}` as Parameters<typeof t>[0]);
  const parts = mitigations.map(m => mitigationParts(m, lang));
  const one = mitigations.length === 1;
  // Un cambio per riga: il tipo (tessera e nome), sotto per chi vale, a destra il moltiplicatore prima → dopo (verde se
  // migliora, rosso se peggiora)
  const rows = (m: WeatherMitigation) => {
    const groups = new Map<string, { from: number; to: number; names: string[] }>();
    for (const x of m.members) {
      const key = `${x.from}|${x.to}`;
      const g = groups.get(key) ?? { from: x.from, to: x.to, names: [] };
      g.names.push(x.species);
      groups.set(key, g);
    }
    return [...groups.values()].map(g => (
      <TipRow key={`${g.from}|${g.to}`} lead={<TipTypeIcon type={m.type} />} title={typeName(m.type, lang)}
        sub={t('tip.weather.for', { list: g.names.join(', ') })} tone={g.to < g.from ? 'good' : 'bad'}
        value={`${formatMultiplier(g.from)} → ${formatMultiplier(g.to) || '×1'}`} />
    ));
  };
  const type = CONDITION_TYPE[mitigations[0]?.condition ?? ''];
  return (
    <>
      <span id={id} className="ht-notes note" tabIndex={0} {...tip.bind(true)}>
        <Typed text={notes.join(' · ')} />
      </span>
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone={type ? typeColor(type) : 'var(--accent)'} className="tip-w-m weather-tip">
          {/* Come il fumetto di Meteo e campo: la tessera del tipo della condizione; sotto il titolo l'avvertenza */}
          <TipHead lead={type ? <TipTypeIcon type={type} /> : undefined} title={mitigations.map(name).join(' · ')} sub={t('tip.weather.notAlways')} />
          {mitigations.map((m, i) => (
            <TipSec key={m.condition} label={one ? parts[i].source : `${name(m)} · ${parts[i].source}`}>
              <TipRows>{rows(m)}</TipRows>
            </TipSec>
          ))}
        </FloatTip>
      )}
    </>
  );
}
