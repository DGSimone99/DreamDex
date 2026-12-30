import { useEffect, useId, useState } from 'react';
import { battleSpecies } from '../../engine/dex';
import type { TargetHit, TeamOffense } from '../../engine/offense';
import { STRONG_CREDIT } from '../../engine/offense';
import { typeAverage } from '../../engine/coverage';
import { DEFAULT_FORMAT } from '../../engine/format';
import { moveAttackMultiplier, teamField, TYPES, type TypeName } from '../../engine/types';
import { EffLegend, EffTag, effClass, effLabel } from '../effTag';
import { useLang, useT } from '../../i18n/react';
import { gameName, typeName } from '../../i18n/game';
import type { AreaContext } from '../AreaDetail';
import { MemberMon } from '../defense/MemberMon';
import { TypeIcons } from '../typeIcons';
import { TypeStatsTip } from '../TypeStatsTip';
import { FloatTip } from '../FloatTip';
import { typeColor } from '../Sprite';
import { FocusNote, inBand, koRank } from './KoBadges';
import { TypeHitTip } from './TypeHitTip';
import { LOW_PCT } from './lowPct';
import { onceName } from './onceName';
import { offenseSlots } from './slots';
import { FLIP_TABLES_QUERY, useMediaQuery } from '../useMediaQuery';
import { AnalysisSheet } from '../AnalysisSheet';
import { SheetTipsLink } from '../problems/TipsLink';
import { countClass } from '../CardsLegend';
import type {  } from 'react';
import { AreaHero, HeroCount } from '../AreaHero';
import { SheetRow } from '../analysisRows';
import { TypeHead, TypeSumRows, TypeTiles, useTypeGrid, type TypeLevel } from '../typeGrid';

/** La fascia di una casella: KO in un colpo, forte, media, nessun KO in due colpi (grigia), vuota (''). */
const tierOf = (hit: TargetHit | undefined): string => (!hit ? ''
  : hit.ko.vote ? (hit.ko.vote === 'ohko' ? 'ok-full ok-ohko' : hit.credit >= STRONG_CREDIT ? 'ok-full' : 'ok-half') : hit.pct >= LOW_PCT ? 'ok-low' : '');

/**
 * Il pacchetto dei tipi dell'Offesa: stessa griglia della Difesa (un membro per riga, 18 tipi in colonna) con, per ogni tipo,
 * il danno del colpo che apre la giocata del voto sul Pokémon medio (verde acceso = KO in un colpo; verde = forte; giallo =
 * KO in due turni; grigia o vuota = nessun KO in due turni, conta per il poco danno che fa). Il filo sotto l'icona è rosso sui tipi che nessuno manda KO in due colpi (scoperti); in fondo la riga
 * Copertura. Chi il motore ha scartato resta con le caselle vuote. In basso a sinistra ×2 (o ×4) se è superefficace la mossa
 * che fa il danno della casella; "Solo superefficaci" (`ctx.effOnly`) spegne le altre caselle. Col puntatore la colonna si accende e sotto l'icona compare il tipo; sulla casella il tooltip DreamDex con la
 * mossa e quanti colpi servono. Le colonne dei tipi scoperti hanno un velo rosso. Sotto Copertura la riga "Il migliore": la
 * sprite di chi colpisce meglio ogni tipo per il voto. In alto a destra la legenda dei colori.
 */
export function OffenseTypes({ offense, ctx }: { offense: TeamOffense; ctx: AreaContext }) {
  // Aperta da una tessera della Generale: la riga del membro e i tipi di quella fascia accesi, il resto spento
  const focus = ctx.focus?.kind === 'types' ? ctx.focus : null;
  const t = useT();
  const lang = useLang();
  const { team } = ctx;
  const roomy = !!ctx.roomy;
  // Telefono e tablet: 18 tessere, una per tipo (la coverage del team e chi colpisce più forte); toccandone una il foglio coi 6 membri
  const tiles = useMediaQuery(FLIP_TABLES_QUERY);
  const [sheetType, setSheetType] = useState<TypeName | null>(null);
  // Da una pillola della testata: la colonna (o la tessera) di quel tipo accesa, le altre spente; sulle carte anche il foglio
  const typeFocus = ctx.focus?.kind === 'type' && ctx.focus.side === 'offense' ? ctx.focus.type as TypeName : null;
  useEffect(() => {
    if (tiles && ctx.focus?.kind === 'type' && ctx.focus.side === 'offense' && ctx.focus.open && TYPES.includes(ctx.focus.type as TypeName)) setSheetType(ctx.focus.type as TypeName);
  }, [ctx.focus]); // eslint-disable-line react-hooks/exhaustive-deps
  const { rows, holes } = offense.types;
  const byType = new Map(rows.map(row => [row.label, row]));
  const slots = offenseSlots(team, offense.members);
  const field = teamField(team);
  const grid = useTypeGrid(col => holes.includes(TYPES[col]) && 'ct-hole');
  const { colClass } = grid;
  const names = team.map(set => battleSpecies(set)?.name ?? set.species);
  const memberAt = (slot: number) => (slots[slot] === null ? null : offense.members[slots[slot]!]);
  // Chi colpisce meglio ogni tipo per il voto (a parità chi fa più danno); niente sui tipi scoperti
  const best = TYPES.map(type => {
    let top: { slot: number; hit: TargetHit } | null = null;
    team.forEach((_, slot) => {
      const hit = memberAt(slot)?.hits.find(h => h.label === type);
      if (hit?.ko.vote && (!top || hit.credit > top.hit.credit || (hit.credit === top.hit.credit && hit.pct > top.hit.pct))) top = { slot, hit };
    });
    return top as { slot: number; hit: TargetHit } | null;
  });
  const types = TYPES.map((type, i): TypeLevel => ({ type, level: byType.get(type)?.level ?? 0, hole: holes.includes(type), best: best[i]?.slot ?? null }));
  // Riga -1: il tooltip del tipo in testata (le statistiche medie del bersaglio)
  const { anchor } = grid;
  const openType = anchor ? TYPES[anchor.key.col] : null;
  const openMember = anchor && anchor.key.row >= 0 ? memberAt(anchor.key.row) : null;
  const formatId = ctx.formatId ?? DEFAULT_FORMAT.formatId;
  const averageOf = (type: TypeName) => typeAverage(type, { stats: null, sets: null, formatId });
  const statsLabel = (a: { hp: number; def: number; spd: number }) => `${t('stat.hp')} ${a.hp}, ${t('stat.def')} ${a.def}, ${t('stat.spd')} ${a.spd}`;
  const openHit = openMember?.hits.find(h => h.label === openType);
  // Per i lettori di schermo, prima della griglia: i tipi che nessuno manda KO in due colpi (i fili rossi in testata)
  const summaryId = useId();
  const holeNames = TYPES.filter(type => holes.includes(type)).map(type => typeName(type, lang));

  /** La casella di un membro su un tipo: il danno del colpo migliore, colorato per soglia. */
  const hitCell = (slot: number, type: TypeName, i: number) => {
    const set = team[slot];
    const member = memberAt(slot);
    if (slots[slot] === null) return <td key={`${slot}-${type}`} className={colClass(i, `ct-cell${ctx.effOnly ? ' eff-dim' : ''}${focus || typeFocus ? ' kf-dim' : ''}`)} {...grid.cellAt(slot, i, false)}>—</td>;
    // ×2 / ×4 solo se è superefficace la mossa che fa il danno della casella (Pixilate & co. compresi)
    const found = member?.hits.find(h => h.label === type);
    const tag = effLabel(found?.move ? moveAttackMultiplier(set, found.move, [type], '', field) : null, 'offense');
    const hit = found?.ko.vote ? found : undefined;
    // Dal 34% (3HKO) in su, senza KO in due colpi, il danno si vede in una casella grigia; sotto la casella è
    // vuota e senza ×2 (un ×2 senza numero non dice niente)
    const low = !hit && found && found.pct >= LOW_PCT ? found : undefined;
    const tier = tierOf(found);
    // Il triangolo del setup, come nella Generale: solo se la danza fa salire di fascia (fino al 2HKO o all'OHKO)
    const lifted = !!found && koRank(found.ko.setup) > koRank(found.ko.base);
    // Il triangolo azzurro: il meteo o il campo di un compagno lo fa salire di fascia
    const teamUp = !!found && found.teamPct !== null && koRank(found.ko.base) > koRank(found.ko.plain);
    // Solo coi due insieme (setup e meteo del team): tutti e due i triangoli, il tooltip dice che servono entrambi
    const bothUp = !!found && !lifted && !teamUp && koRank(found.ko.combo) > koRank(found.ko.base);
    return (
      <td key={`${slot}-${type}`} className={colClass(i, `ct-cell${tier && ` ${tier}`}${lifted || bothUp ? ' has-setup' : ''}${teamUp || bothUp ? ' has-team' : ''}${effClass(tag, ctx.effOnly)}${focus ? (slot === focus.slot && found && inBand(found.ko.base, focus.band) ? ' kf-hit' : ' kf-dim') : typeFocus ? (type === typeFocus ? ' kf-hit' : ' kf-dim') : ''}`)}
        {...grid.cellAt(slot, i, !!(hit || low))}>
        {hit && <>
          <span className="ct-num">{hit.pct}<i>%</i></span>
          <span className="visually-hidden"> {hit.ko.vote === 'ohko' ? 'OHKO' : t(tier === 'ok-full' ? 'odetail.types.covers' : 'odetail.types.half')}</span>
        </>}
        {low && <span className="ct-num">{low.pct}<i>%</i></span>}
        {(hit || low) && <EffTag label={tag} side="offense" />}
      </td>
    );
  };
  /** Il piede della griglia e delle tessere: da dove si è arrivati (con la ✕), se no la legenda. */
  const foot = (
    <div className="rob-legend ht-foot">{focus
      ? <FocusNote name={names[focus.slot] ?? ''} band={focus.band} onClear={ctx.clearFocus} />
      : typeFocus ? <FocusNote name={typeFocus} band="two" text={t('kob.focusThreat', { name: typeName(typeFocus, lang) })} onClear={ctx.clearFocus} />
      : <span className="area-legend" aria-hidden="true"><OffenseTypesLegend /></span>}</div>
  );

  if (tiles) {
    /** Il colpo di un membro su un tipo come nella casella del computer: la fascia, il danno, la mossa, l'efficacia. */
    const hitOf = (slot: number, type: TypeName) => {
      const member = memberAt(slot);
      const found = member?.hits.find(h => h.label === type);
      if (!found || slots[slot] === null) return null;
      const tag = effLabel(found.move ? moveAttackMultiplier(team[slot], found.move, [type], '', field) : null, 'offense');
      return { found, tag, cls: tierOf(found) };
    };
    const covered = TYPES.length - holes.length;
    const ohkos = best.filter(b => b?.hit.ko.vote === 'ohko').length;
    // Aperta da una barra della Generale: si accendono i tipi che quel membro manda KO in quella fascia
    const lit = (i: number) => {
      const type = TYPES[i];
      if (typeFocus) return type === typeFocus;
      if (!focus) return null;
      const ko = memberAt(focus.slot)?.hits.find(h => h.label === type)?.ko.base;
      return ko !== undefined && inBand(ko, focus.band);
    };
    const open = sheetType;
    const openLevel = open ? types[TYPES.indexOf(open)] : null;
    return (
      <div className="off-frame def-types ct-tiles-frame">
        <AreaHero label={t('detail.level')}>
          <HeroCount n={covered} of={TYPES.length} tone={countClass(covered, TYPES.length)}>{t('odetail.tiles.covered')} · <b>{ohkos}</b> {t('odetail.tiles.ohko')}</HeroCount>
        </AreaHero>
        <TypeTiles types={types} names={names} lit={lit} onOpen={i => setSheetType(TYPES[i])} bestLabel={t('odetail.types.best')} holeLabel={t('odetail.types.hole')} />
        {foot}
        {open && openLevel && (
          <AnalysisSheet title={typeName(open, lang)} lead={<TypeIcons types={[open]} />} onClose={() => setSheetType(null)} className="ct-sheet"
            foot={<SheetTipsLink ctx={ctx} subject={open} onClose={() => setSheetType(null)} />}
            sub={`${t('detail.level')} ${openLevel.level}%${openLevel.best !== null ? ` · ${t('odetail.types.best')}: ${names[openLevel.best]}` : ''}`}>
            <ul className="ct-sheet-rows">
              {team.map((_, slot) => {
                const h = hitOf(slot, open);
                const show = !!h?.cls;
                const dim = ctx.effOnly && !h?.tag;
                return (
                  <SheetRow key={`${names[slot]}-${slot}`} className={show ? h!.cls : 'ok-none'} dim={dim} name={names[slot]}>
                    {show ? <>
                      <span className="ct-sheet-move">{h!.found.move ? gameName('move', h!.found.move, lang) : ''}</span>
                      <EffTag label={h!.tag} side="offense" />
                      <span className="ct-sheet-pct">{h!.found.pct}<i>%</i></span>
                    </> : null}
                  </SheetRow>
                );
              })}
            </ul>
            <span className="area-legend ct-sheet-legend" aria-hidden="true"><OffenseTypesLegend /><EffLegend side="offense" /></span>
          </AnalysisSheet>
        )}
      </div>
    );
  }

  return (
    <div className={`def-frame off-frame def-types${roomy ? ' roomy' : ''}`}>
      <div className="ad-scroll">
        <p id={summaryId} hidden>{holeNames.length ? t('sr.types.offense', { list: holeNames.join(', ') }) : t('sr.types.offenseNone')}</p>
        <table aria-label={`${t('area.strength')}: ${t('detail.coverageTypes')}`} aria-describedby={summaryId} className="def-grid spaced ct-table" {...grid.table}>
          <colgroup><col className="def-col-mon" /></colgroup>
          <thead>
            <tr>
              <th scope="col" className="def-mon-h">{t('detail.member')}</th>
              {types.map(({ type, hole }, i) => (
                <TypeHead key={type} type={type} hole={hole} holeLabel={t('odetail.types.hole')} stats={statsLabel(averageOf(type))} className={colClass(i, hole ? 'sev-serious' : '')} {...grid.cellAt(-1, i)} />
              ))}
            </tr>
          </thead>
          <tbody>
            {team.map((set, slot) => (
              <tr key={`${names[slot]}-${slot}`} className={grid.rowClass(slot, focus?.slot)}>
                <th scope="row" {...grid.cellAt(slot, -1, false)}><MemberMon name={names[slot]} set={set} stats="offense" /></th>
                {TYPES.map((type, i) => hitCell(slot, type, i))}
              </tr>
            ))}
            <TypeSumRows types={types} team={team} names={names} grid={grid} levelLabel={t('detail.level')} bestLabel={t('odetail.types.best')} holeLabel={t('odetail.types.hole')} />
          </tbody>
        </table>
      </div>
      {anchor && openType && anchor.key.row < 0 && (
        <FloatTip rect={anchor.rect} tone={typeColor(openType)} className="tip-w-s tst">
          <TypeStatsTip type={openType} sub={t('guide.off.targets.tip')}
            stats={[[t('stat.hp'), averageOf(openType).hp], [t('stat.def'), averageOf(openType).def], [t('stat.spd'), averageOf(openType).spd]]} />
        </FloatTip>
      )}
      {anchor && openType && openMember && openHit && (
        <FloatTip rect={anchor.rect} tone={typeColor(openType)} className="tht">
          <TypeHitTip species={openMember.species} set={team[anchor.key.row]} type={openType} hit={openHit} setupMove={openMember.setupMove} onceName={onceName(openMember, t, lang)} onceIdle={openMember.oneUse?.kind === 'z' && !openHit.zCounts} />
        </FloatTip>
      )}
      {foot}
    </div>
  );
}

/** La legenda dei colori della scheda dei tipi dell'Offesa, in alto a destra: OHKO, forte, medio. */
function OffenseTypesLegend() {
  const t = useT();
  return (
    <>
      <span className="area-legend-swatch"><i className="ok-full ok-ohko" />OHKO</span>
      <span className="area-legend-swatch"><i className="ok-full" />{t('odetail.types.legendFull')}</span>
      <span className="area-legend-swatch"><i className="ok-half" />{t('odetail.types.legendHalf')}</span>
      <span className="area-legend-swatch"><i className="ok-low" />{t('odetail.types.legendLow')}</span>
      <span className="area-legend-swatch"><i className="kob-tri" />{t('kob.legendSetupShort')}</span>
      <span className="area-legend-swatch"><i className="kob-tri team" />{t('kob.legendTeam')}</span>
    </>
  );
}
