import { useId, type ReactNode } from 'react';
import type { DefensiveCore, OffensiveCore } from '../../engine/cores';
import { controlParts, type ControlCore, type SynergyCore } from '../../engine/doublesCores';
import { TYPES, type TypeName } from '../../engine/types';
import type { Lang } from '../../i18n';
import { typeName } from '../../i18n/game';
import type { useT } from '../../i18n/react';
import { Sprite } from '../Sprite';

/**
 * I disegni dei core che il voto conta in singolo (2026-11-30, bozza approvata dall'utente), tutti decorativi: il
 * contenuto in parole sta accanto, nelle righe della carta o del Riassunto.
 * - Difensivo (verde): trio a triangolo o coppia. Su ogni lato UNA freccia: due punte se si parano a vicenda, una punta
 *   verso chi è parato se para uno solo, lato tratteggiato se nessuno para l'altro. Niente tipo sui lati.
 * - Offensivo (arancio): due Pokémon affiancati, una freccia curva sopra (il primo attacca per il secondo) e una sotto
 *   (il contrario), col numero "tipi attaccati / tipi che fermano il compagno".
 */

/** Il triangolo nel riquadro 150×128: in alto, in basso a sinistra, in basso a destra. */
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

export function DefenseCoreArt({ core, sprite = 40 }: { core: Pick<DefensiveCore, 'kind' | 'members' | 'sides'>; sprite?: number }) {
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
  return (
    <ArrowPair members={core.members} ways={WAYS} marker="off" sprite={sprite}>
      {core.ways.map((way, i) => (
        <span key={way.from} className="core-off-n" style={{ left: pct(NUM_AT[i][0], OW), top: pct(NUM_AT[i][1], OH) }}>
          {way.attacks.length}/{way.stops.length}
        </span>
      ))}
    </ArrowPair>
  );
}

/**
 * La coppia affiancata con le frecce curve (offensivo del singolo: due frecce coi numeri accanto; controllo del doppio:
 * una freccia sola, classe `ctl`).
 */
function ArrowPair({ members, ways, marker: name, sprite, className = '', children }: {
  members: readonly string[]; ways: readonly string[]; marker: string; sprite: number; className?: string; children?: ReactNode;
}) {
  const marker = useMarker(name);
  return (
    <span className={`core-off${className ? ` ${className}` : ''}`} aria-hidden="true">
      <svg className="core-off-edges" viewBox={`0 0 ${OW} ${OH}`}>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0 0 10 5 0 10z" />
          </marker>
        </defs>
        {ways.map(d => <path key={d} className="core-off-way" d={d} markerEnd={`url(#${marker})`} />)}
      </svg>
      {members.map((name, i) => (
        <span key={name} className="sum-tri-v core-off-v" style={{ left: pct(OFF_SPOTS[i][0], OW), top: pct(OFF_SPOTS[i][1], OH) }}>
          <Sprite species={name} size={sprite} />
        </span>
      ))}
      {children}
    </span>
  );
}

/** Le linee fra i due posti di una coppia tratteggiata, coi colori dei core del singolo. */
const GHOST_DUO = {
  offense: { side: 'offense', lines: WAYS },
  synergy: { side: 'defense', lines: ['M60 62h50'] },
  control: { side: 'offense', lines: WAYS.slice(0, 1) },
} as const;

/** Il posto di un core che manca: tratteggiato, triangolo per il difensivo, coppia per gli altri (una freccia sola per il controllo). */
export function GhostCore({ kind }: { kind: CountedCore['kind'] }) {
  if (kind !== 'defense') return <GhostDuo kind={GHOST_DUO[kind].side} lines={GHOST_DUO[kind].lines} />;
  return (
    <svg className="core-ghost defense" viewBox="0 0 150 128" aria-hidden="true" focusable="false">
      <path d="M75 30 30 96h90z" />
      {TRIO.map(([x, y]) => <g key={`${x}-${y}`}><ellipse cx={x} cy={y + 12} rx="17" ry="5" /><circle cx={x} cy={y - 4} r="12" /></g>)}
    </svg>
  );
}

/** La coppia tratteggiata: i due posti e le linee fra loro (`kind` dà il colore, come i core). */
function GhostDuo({ kind, lines }: { kind: 'defense' | 'offense'; lines: readonly string[] }) {
  return (
    <svg className={`core-ghost ${kind}`} viewBox={`0 0 ${OW} ${OH}`} aria-hidden="true" focusable="false">
      {lines.map(d => <path key={d} d={d} />)}
      {OFF_SPOTS.map(([x, y]) => <g key={x}><ellipse cx={x} cy={y + 16} rx="17" ry="5" /><circle cx={x} cy={y - 4} r="13" /></g>)}
    </svg>
  );
}

/**
 * Chi para cosa, una riga per chi para (2026-11-30: con una riga per verso un trio arrivava a sei righe, troppe per la
 * carta): i tipi che para a tutti i compagni insieme, nell'ordine in cui compaiono.
 */
export function parryLines(core: Pick<DefensiveCore, 'sides'>): { from: string; types: TypeName[] }[] {
  const lines: { from: string; types: TypeName[] }[] = [];
  for (const side of core.sides) {
    let line = lines.find(l => l.from === side.from);
    if (!line) lines.push(line = { from: side.from, types: [] });
    for (const type of side.types) if (!line.types.includes(type)) line.types.push(type);
  }
  return lines;
}

/** Quanti dei 18 tipi d'attacco il core offensivo gestisce insieme: tutti tranne quelli che non gestisce nessuno dei due. */
const attackedTogether = (core: OffensiveCore): number => TYPES.length - (core.ways[0].stops.length - core.ways[0].attacks.length);

/**
 * Il disegno di un core contato dal voto. I core del doppio (2026-12-08) usano gli stessi del singolo:
 * - Core di sinergia (verde): la coppia del difensivo, una freccia per chi batte ciò che minaccia l'altro.
 * - Core di controllo (azzurro): due Pokémon affiancati e una freccia sola, da chi apre (meteo, Fake Out, Follow Me) a chi
 *   ne approfitta.
 */
export function CountedArt({ counted, sprite = 40 }: { counted: CountedCore; sprite?: number }) {
  switch (counted.kind) {
    case 'defense': return <DefenseCoreArt core={counted.core} sprite={sprite} />;
    case 'offense': return <OffenseCoreArt core={counted.core} sprite={sprite} />;
    case 'synergy': return <DefenseCoreArt core={{ kind: 'pair', members: counted.core.members, sides: beatingSides(counted.core) }} sprite={sprite} />;
    default: return <ArrowPair members={counted.core.members} ways={WAYS.slice(0, 1)} marker="ctl" sprite={sprite} className="ctl" />;
  }
}

/** I versi di un Core di sinergia in cui si batte almeno un tipo. */
const beatingSides = (core: SynergyCore) => core.sides.filter(side => side.types.length);

/** Un core che il voto conta. */
export type CountedCore = { kind: 'defense'; core: DefensiveCore } | { kind: 'offense'; core: OffensiveCore }
  | { kind: 'synergy'; core: SynergyCore } | { kind: 'control'; core: ControlCore };

/** I core del voto (o del Riassunto): in singolo il difensivo e l'offensivo, in doppio quelli di sinergia e di controllo. */
export function countedCores({ coreDefense, coreOffense, coreSynergy, coreControl }: {
  coreDefense: DefensiveCore | null; coreOffense: OffensiveCore | null; coreSynergy: SynergyCore | null; coreControl: ControlCore | null;
}): CountedCore[] {
  return [
    ...(coreDefense ? [{ kind: 'defense' as const, core: coreDefense }] : []),
    ...(coreOffense ? [{ kind: 'offense' as const, core: coreOffense }] : []),
    ...(coreSynergy ? [{ kind: 'synergy' as const, core: coreSynergy }] : []),
    ...(coreControl ? [{ kind: 'control' as const, core: coreControl }] : []),
  ];
}

type T = ReturnType<typeof useT>;

/** La riga corta di un core: i suoi numeri, o per il controllo chi prepara e chi ne approfitta. */
export function coreFacts(counted: CountedCore, t: T, lang: Lang): string {
  const total = TYPES.length;
  switch (counted.kind) {
    case 'defense': return t('catalogue.cores.defFacts', { held: counted.core.held, total, covered: counted.core.covered, weak: counted.core.weak });
    case 'offense': return t('catalogue.cores.offFacts', { n: attackedTogether(counted.core), total });
    case 'synergy': return t('catalogue.cores.synFacts', { n: counted.core.attacked, total });
    default: return t(`catalogue.cores.ctl.${counted.core.kind}`, controlParts(counted.core, lang));
  }
}

/** Chi para o attacca cosa in un core, una frase per membro (il controllo non ne ha: dice tutto la riga corta). */
export function coreLines(counted: CountedCore, t: T, lang: Lang): { from: string; type: TypeName; text: string }[] {
  const lines = (key: 'catalogue.cores.defLine' | 'catalogue.cores.offLine' | 'catalogue.cores.synLine', rows: { from: string; types: TypeName[] }[]) =>
    rows.map(({ from, types }) => ({ from, type: types[0], text: t(key, { name: from, types: types.map(type => typeName(type, lang)).join(', ') }) }));
  switch (counted.kind) {
    case 'defense': return lines('catalogue.cores.defLine', parryLines(counted.core));
    case 'offense': return lines('catalogue.cores.offLine', counted.core.ways.filter(way => way.attacks.length).map(way => ({ from: way.from, types: way.attacks })));
    case 'synergy': return lines('catalogue.cores.synLine', parryLines({ sides: beatingSides(counted.core) }));
    default: return [];
  }
}
