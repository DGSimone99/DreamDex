import { useId } from 'react';
import type { DefensiveCore, OffensiveCore } from '../../engine/cores';
import type { ControlCore, SynergyCore } from '../../engine/doublesCores';
import type { TypeName } from '../../engine/types';
import { Sprite } from '../Sprite';

/**
 * I disegni dei core che il voto conta in singolo (2026-11-30, bozza approvata dall'utente), tutti decorativi: il
 * contenuto in parole sta accanto, nelle righe della carta o del Riassunto.
 * - Difensivo (verde): trio a triangolo o coppia. Su ogni lato UNA freccia: due punte se si parano a vicenda, una punta
 *   verso chi è parato se para uno solo, lato tratteggiato se nessuno para l'altro. Niente tipo sui lati.
 * - Offensivo (arancio): due Pokémon affiancati, una freccia curva sopra (il primo attacca per il secondo) e una sotto
 *   (il contrario), col numero "tipi attaccati / tipi che fermano il compagno".
 */

/** Il triangolo nel riquadro 150×128, come CoreTriangle: in alto, in basso a sinistra, in basso a destra. */
const W = 150;
const H = 128;
const TRIO = [[75, 26], [24, 98], [126, 98]] as const;
/** La coppia nello stesso riquadro: le due sprite alla stessa altezza. */
const PAIR = [[30, 66], [120, 66]] as const;
const TRIM = 24;
const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** Il segmento da `a` a `b`, accorciato vicino alle sprite. */
function segment(a: readonly number[], b: readonly number[]) {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(dx, dy);
  const [ux, uy] = [dx / len, dy / len];
  return { x1: a[0] + ux * TRIM, y1: a[1] + uy * TRIM, x2: b[0] - ux * TRIM, y2: b[1] - uy * TRIM };
}

/** Un id per i marker dentro url(#…): senza i due punti di useId. */
const useMarker = (name: string) => `${useId().replace(/[^\w-]/g, '')}-${name}`;

export function DefenseCoreArt({ core, sprite = 40 }: { core: DefensiveCore; sprite?: number }) {
  const marker = useMarker('def');
  const spots = core.kind === 'trio' ? TRIO : PAIR;
  const parries = (from: string, to: string) => core.sides.some(side => side.from === from && side.to === to);
  // Ogni coppia di membri una volta sola (0-1, 1-2, 2-0 nel trio; 0-1 nella coppia)
  const pairs = core.members.length === 3 ? [[0, 1], [1, 2], [2, 0]] : [[0, 1]];
  return (
    <span className={`sum-tri core-def ${core.kind}`} aria-hidden="true">
      <svg className="sum-tri-edges" viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        </defs>
        {pairs.map(([i, j]) => {
          const [a, b] = [core.members[i], core.members[j]];
          const toB = parries(a, b);
          const toA = parries(b, a);
          const s = segment(spots[i], spots[j]);
          const url = `url(#${marker})`;
          return (
            <line key={`${a}-${b}`} {...s} className={toA || toB ? undefined : 'gone'}
              {...(toB ? { markerEnd: url } : {})} {...(toA ? { markerStart: url } : {})} />
          );
        })}
      </svg>
      {core.members.map((name, i) => (
        <span key={name} className="sum-tri-v" style={{ left: pct(spots[i][0], W), top: pct(spots[i][1], H) }}>
          <Sprite species={name} size={sprite} />
        </span>
      ))}
    </span>
  );
}

/** Le due frecce curve dell'offensivo nel riquadro 170×118: sopra dal primo al secondo, sotto dal secondo al primo. */
const OW = 170;
const OH = 118;
const OFF_SPOTS = [[37, 66], [133, 66]] as const;
const WAYS = ['M48 38 Q85 6 122 38', 'M122 92 Q85 122 48 92'] as const;
const NUM_AT = [[85, 14], [85, 107]] as const;

export function OffenseCoreArt({ core, sprite = 40 }: { core: OffensiveCore; sprite?: number }) {
  const marker = useMarker('off');
  return (
    <span className="core-off" aria-hidden="true">
      <svg className="core-off-edges" viewBox={`0 0 ${OW} ${OH}`}>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        </defs>
        {WAYS.map(d => <path key={d} className="core-off-way" d={d} markerEnd={`url(#${marker})`} />)}
      </svg>
      {core.members.map((name, i) => (
        <span key={name} className="sum-tri-v core-off-v" style={{ left: pct(OFF_SPOTS[i][0], OW), top: pct(OFF_SPOTS[i][1], OH) }}>
          <Sprite species={name} size={sprite} />
        </span>
      ))}
      {core.ways.map((way, i) => (
        <span key={way.from} className="core-off-n" style={{ left: pct(NUM_AT[i][0], OW), top: pct(NUM_AT[i][1], OH) }}>
          {way.attacks.length}/{way.stops.length}
        </span>
      ))}
    </span>
  );
}

/** Il posto di un core che manca: tratteggiato, triangolo per il difensivo e coppia con due archi per l'offensivo. */
export function GhostCore({ kind }: { kind: 'defense' | 'offense' }) {
  if (kind === 'defense') {
    return (
      <svg className="core-ghost defense" viewBox="0 0 150 128" aria-hidden="true" focusable="false">
        <path d="M75 30 30 96h90z" />
        {TRIO.map(([x, y]) => <g key={`${x}-${y}`}><ellipse cx={x} cy={y + 12} rx="17" ry="5" /><circle cx={x} cy={y - 4} r="12" /></g>)}
      </svg>
    );
  }
  return (
    <svg className="core-ghost offense" viewBox={`0 0 ${OW} ${OH}`} aria-hidden="true" focusable="false">
      {WAYS.map(d => <path key={d} d={d} />)}
      {OFF_SPOTS.map(([x, y]) => <g key={x}><ellipse cx={x} cy={y + 16} rx="17" ry="5" /><circle cx={x} cy={y - 4} r="13" /></g>)}
    </svg>
  );
}

/**
 * Chi para cosa, una riga per chi para (2026-11-30: con una riga per verso un trio arrivava a sei righe, troppe per la
 * carta): i tipi che para a tutti i compagni insieme, nell'ordine in cui compaiono, e i compagni che protegge.
 */
export function parryLines(core: DefensiveCore): { from: string; types: TypeName[]; to: string[] }[] {
  const lines: { from: string; types: TypeName[]; to: string[] }[] = [];
  for (const side of core.sides) {
    let line = lines.find(l => l.from === side.from);
    if (!line) lines.push(line = { from: side.from, types: [], to: [] });
    for (const type of side.types) if (!line.types.includes(type)) line.types.push(type);
    line.to.push(side.to);
  }
  return lines;
}

/** Quanti dei 18 tipi d'attacco il core offensivo gestisce insieme: tutti tranne quelli che non gestisce nessuno dei due. */
export const attackedTogether = (core: OffensiveCore, total: number): number => total - (core.ways[0].stops.length - core.ways[0].attacks.length);

/**
 * I core del doppio (2026-12-08) con gli stessi disegni del singolo:
 * - Core di sinergia (verde): la coppia del difensivo, una freccia per chi para l'altro.
 * - Core di controllo (azzurro): due Pokémon affiancati e una freccia sola, da chi apre (meteo, Fake Out, Follow Me) a chi
 *   ne approfitta.
 */
export const synergyAsDefense = (core: SynergyCore): DefensiveCore => ({
  kind: 'pair', members: [...core.members], held: 0, parried: 1, weak: 0, covered: 0,
  sides: core.sides.filter(side => side.types.length).map(side => ({ from: side.from, to: side.to, types: side.types })),
});

export function SynergyCoreArt({ core, sprite = 40 }: { core: SynergyCore; sprite?: number }) {
  return <DefenseCoreArt core={synergyAsDefense(core)} sprite={sprite} />;
}

export function ControlCoreArt({ core, sprite = 40 }: { core: ControlCore; sprite?: number }) {
  const marker = useMarker('ctl');
  return (
    <span className="core-off ctl" aria-hidden="true">
      <svg className="core-off-edges" viewBox={`0 0 ${OW} ${OH}`}>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        </defs>
        <path className="core-off-way" d={WAYS[0]} markerEnd={`url(#${marker})`} />
      </svg>
      {core.members.map((name, i) => (
        <span key={name} className="sum-tri-v core-off-v" style={{ left: pct(OFF_SPOTS[i][0], OW), top: pct(OFF_SPOTS[i][1], OH) }}>
          <Sprite species={name} size={sprite} />
        </span>
      ))}
    </span>
  );
}

/** Il posto vuoto di un core del doppio: la coppia tratteggiata, con la freccia sola per il controllo. */
export function GhostPair({ kind }: { kind: 'synergy' | 'control' }) {
  return (
    <svg className={`core-ghost ${kind === 'synergy' ? 'defense' : 'offense'}`} viewBox={`0 0 ${OW} ${OH}`} aria-hidden="true" focusable="false">
      {kind === 'synergy' ? <path d="M60 62h50" /> : <path d={WAYS[0]} />}
      {OFF_SPOTS.map(([x, y]) => <g key={x}><ellipse cx={x} cy={y + 16} rx="17" ry="5" /><circle cx={x} cy={y - 4} r="13" /></g>)}
    </svg>
  );
}
