import type { HoldBand } from '../../engine/defense';
import { getMove, toID } from '../../engine/dex';
import type { KoBand, TargetHit } from '../../engine/offense';
import { battleMoveType, moveAttackMultiplier, type TypeName } from '../../engine/types';
import type { TeamSet } from '../../engine/sets';
import { setupBoosts } from '../../engine/setupBoosts';
import { moveEffects } from './moveEffects';
import { gameName, typeName } from '../../i18n/game';
import { useLang, useT } from '../../i18n/react';
import { MoveLine, offenseBand } from '../dashboard/CoverageTip';
import { KoBadge } from '../KoBadge';
import { koRank } from './KoBadges';
import type { DmgRange } from '../dmgText';
import { effWord } from '../effTag';
import { Sprite } from '../Sprite';
import { SPRITE_TIP_ROW } from '../spriteSizes';
import { TipDmg, TipHead, TipRow, TipRows, TipSec, TipTypeIcon } from '../TipHead';

const RANK: Record<HoldBand, number> = { ohko: 3, two: 2, three: 1, four: 0 };

/** La mossa di una riga, con lo stesso aspetto in ogni riga: la pillola nel colore del tipo, intera (mai tagliata). */
function HitMove({ set, move }: { set: TeamSet; move: string | null }) {
  const t = useT();
  return move ? <MoveLine name={move} type={battleMoveType(set, move)} /> : <span className="tht-none">{t('tht.noMove')}</span>;
}

/** L'efficacia della mossa sul bersaglio a parole ("superefficace ×2", "poco efficace ×½"; niente se neutra). */
function useHitEff(set: TeamSet, defTypes: readonly string[]) {
  const t = useT();
  const mult = (move: string | null) => (move ? moveAttackMultiplier(set, move, defTypes) : null);
  return { effOf: (move: string | null) => effWord(t, mult(move), 'offense'), effMult: mult };
}

/**
 * Il tooltip di una casella di Coverage tipi dell'Offesa: nella testata la tessera e il nome del tipo, col badge dei colpi
 * della giocata del voto; il membro col colpo semplice in una riga di danno (sprite, nome, sotto
 * la mossa e l'efficacia; a destra il danno e la fascia); in sezioni a parte, con la stessa riga, dopo la danza, col meteo o
 * il campo di un compagno (triangolo azzurro, anche se cambia solo la mossa) o con Tera/Z, quando salgono di fascia:
 * l'etichetta della sezione col nome (Granfisico, "Pioggia · Pelipper"), sotto la mossa quello che cambia ("Att ×1,5").
 */
export function TypeHitTip({ species, set, type, hit, setupMove, onceName, onceIdle = false }: { species: string; set: TeamSet; type: string; hit: TargetHit; setupMove: string | null; onceName: string | null; /** La mossa Z su questo tipo non conta nel voto (vale solo su Z_TYPES tipi). */ onceIdle?: boolean }) {
  const t = useT();
  const lang = useLang();
  const band = offenseBand(hit.ko.plain, hit.plainPct);
  const move = hit.plainMove;
  const { effOf, effMult } = useHitEff(set, [type]);
  const plainEff = effOf(move);
  // L'effetto di danza e meteo/campo sulla mossa di ogni riga (Att ×2 solo per una mossa fisica, Fuoco ×1,5 solo per il Fuoco...)
  const boosts = setupBoosts(set)?.boosts ?? null;
  const teamConds = (hit.teamVia ?? []).map(v => v.condition as string);
  const effectOf = (kind: 'setup' | 'once' | 'team' | 'combo', move: string | null) => (kind === 'setup' ? moveEffects(set, move, { boosts }, t, lang)
    : kind === 'team' ? moveEffects(set, move, { conditions: teamConds }, t, lang)
      : kind === 'combo' ? moveEffects(set, move, { boosts, conditions: teamConds }, t, lang) : '');
  type Extra = { label: string; effect: string; band: HoldBand; kind: 'setup' | 'once' | 'team' | 'combo'; move: string | null; pct: number; range: DmgRange | null };
  const extra = (pct: number | null, range: DmgRange | null | undefined, label: string | null, ko: KoBand | null, kind: Extra['kind'], move: string | null, always = false): Extra | null => {
    if (pct === null || !label) return null;
    const up = offenseBand(ko, pct);
    const effect = effectOf(kind, move);
    return RANK[up] > RANK[band] || always ? { label, effect, band: up, kind, move, pct, range: range ?? null } : null;
  };
  // Col meteo o il campo del team: "Sole · Ninetales" (più condizioni insieme col "+"); se cambia la mossa migliore la riga
  // c'è anche senza salire di fascia, col nome della mossa
  const teamMoveChanged = !!hit.teamMove && !!move && toID(hit.teamMove) !== toID(move);
  const teamLabel = hit.teamVia?.length ? hit.teamVia.map(s => `${t(`conditionName.${s.condition}`)} · ${s.species}`).join(' + ') : null;
  const setupName = setupMove ? gameName('move', getMove(setupMove)?.name ?? setupMove, lang) : null;
  const comboUp = !!setupName && !!teamLabel && koRank(hit.ko.combo) > Math.max(koRank(hit.ko.base), koRank(hit.ko.setup));
  const extras = [
    extra(hit.setupPct, hit.setupRange, setupName, hit.ko.setup, 'setup', move),
    extra(hit.teamPct, hit.teamRange, teamLabel, hit.ko.base, 'team', hit.teamMove ?? move, teamMoveChanged),
    // Danza e meteo del team insieme: solo se arrivano più in alto di ognuno dei due da solo
    // Nella riga mista solo i nomi ("Danzaspada + Sole"): chi porta il meteo è già scritto nella riga del meteo
    comboUp ? extra(hit.comboPct, hit.comboRange, `${setupName} + ${(hit.teamVia ?? []).map(v => t(`conditionName.${v.condition}`)).join(' + ')}`, hit.ko.combo, 'combo', hit.comboMove ?? move) : null,
    extra(hit.oncePct, hit.onceRange, onceName && onceIdle ? t('tht.zIdle', { name: onceName }) : onceName, hit.ko.once, 'once', move),
  ].filter((x): x is Extra => !!x);
  return (
    <>
      <TipHead lead={<TipTypeIcon type={type} />} title={typeName(type as TypeName, lang)}
        badge={<KoBadge side="off" band={offenseBand(hit.ko.vote, hit.pct)} />} />
      <TipSec>
        <TipRows>
          <TipRow className="tht-row" lead={<Sprite species={species} size={SPRITE_TIP_ROW} />} title={species}
            sub={<><HitMove set={set} move={move} />{plainEff && <span className="tip-eff">{plainEff}</span>}</>}
            value={<TipDmg pct={hit.plainPct} range={hit.plainRange} side="off" band={band} immune={!!move && hit.plainPct === 0 && effMult(move) === 0} />} />
        </TipRows>
      </TipSec>
      {extras.map(x => (
        <TipSec key={x.label} className="tht-extra"
          label={<>{(x.kind === 'setup' || x.kind === 'combo') && <i className="kob-tri" aria-hidden="true" />}{(x.kind === 'team' || x.kind === 'combo') && <i className="kob-tri team" aria-hidden="true" />}{x.label}</>}>
          <TipRows>
            <TipRow className="tht-row" title={<HitMove set={set} move={x.move} />} sub={[effOf(x.move), x.effect].filter(Boolean).join(' · ') || undefined}
              value={<TipDmg pct={x.pct} range={x.range} side="off" band={x.band} />} />
          </TipRows>
        </TipSec>
      ))}
    </>
  );
}
