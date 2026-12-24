import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from 'react';
import { type Lang, signed } from '../i18n';
import { typeName } from '../i18n/game';
import { DEF_PAIR_MIN_HELD, DEF_TRIO_MIN_HELD, OFF_CORE_COVER, type DefensiveCore, type OffensiveCore } from '../engine/cores';
import { TYPES } from '../engine/types';
import type { FormatRules } from '../engine/formatRules';
import { bonusMalusCatalog, CORE_PAIR_POINTS, CORE_TRIO_POINTS, OFFENSIVE_CORE_POINTS, type CatalogEntry, type CatalogKey, type Redundancy, type TeamRating } from '../engine/rating';
import { useLang, useT } from '../i18n/react';
import { PIVOT_SLOW_BELOW } from '../engine/pivotBonus';
import { attackedTogether, ControlCoreArt, DefenseCoreArt, GhostCore, GhostPair, OffenseCoreArt, parryLines, SynergyCoreArt, synergyAsDefense } from './dashboard/CoreDrawings';
import { CONTROL_CORE_POINTS, SYNERGY_CORE_POINTS, SYNERGY_MIN_ATTACK, SYNERGY_MIN_DEFENSE, type ControlCore, type SynergyCore } from '../engine/doublesCores';
import { isOneType } from '../engine/formatRules';
import { conditionLabel } from '../engine/synergy';
import { DashCard } from './dashboard/DashCard';
import { FloatTip, useFloatAnchor } from './FloatTip';
import { shortCase } from './bonusMalusShort';
import { TipGlyph, TipHead, TipRow, TipRows, TipSec } from './TipHead';
import { Typed } from './TypeText';
import { TypeTile } from './typeIcons';
import { useFitCount } from './useFit';
import { EDITOR_TABS_QUERY, useMediaQuery } from './useMediaQuery';
import { watchSize } from './watchSize';

type T = ReturnType<typeof useT>;
// Lo zero senza segno, come sulla scheda e nella scheda del voto

/** Famiglia di una voce: decide l'icona dentro la medaglia (una forma sola, l'icona cambia). */
type Family = 'types' | 'roles' | 'hazards' | 'conditions' | 'members' | 'core';
const FAMILY: Record<CatalogKey, Family> = {
  sharedWeak: 'types', defenseHole: 'types', unanswered: 'types',
  essentialRole: 'roles', importantRole: 'roles', pivotLink: 'roles', pivotChain: 'roles',
  hazardDuplicate: 'hazards',
  weatherClash: 'conditions', weatherSabotage: 'conditions', unmetCondition: 'conditions', unusedEnabler: 'conditions', conditionUsed: 'conditions', trickRoomFast: 'conditions',
  weakMember: 'members', lockedStatus: 'members', extraZ: 'members', fastMember: 'members',
  coreDefense: 'core', coreOffense: 'core', coreSynergy: 'core', coreControl: 'core',
};

/** Le icone delle famiglie, a tratto, nello spazio 64×72 della medaglia. */
const ICONS: Record<Family, ReactElement> = {
  // Tre cerchi che si toccano: i tipi
  types: <><circle cx="26" cy="32" r="6" /><circle cx="38" cy="32" r="6" /><circle cx="32" cy="42" r="6" /></>,
  // Una stella: i ruoli
  roles: <path d="M32 23l3.5 8 8.5.8-6.4 5.6 2 8.4L32 41.5 24.4 45.8l2-8.4-6.4-5.6 8.5-.8z" />,
  // Punte sul terreno: gli hazard
  hazards: <path d="M20 46l6-14 6 14 6-14 6 14z" />,
  // Un sole: meteo, campi e Trick Room
  conditions: <><circle cx="32" cy="36" r="6" /><path d="M32 24v-3M32 51v-3M20 36h-3M47 36h-3M23.5 27.5l-2-2M42.5 46.5l-2-2M23.5 44.5l-2 2M42.5 25.5l-2 2" /></>,
  // Una Poké Ball: i singoli membri
  members: <><circle cx="32" cy="36" r="11" /><path d="M21 36h22" /><circle cx="32" cy="36" r="3" /></>,
  // Tre punti a triangolo: il core a tre
  core: <><circle cx="32" cy="25" r="4" /><circle cx="22" cy="44" r="4" /><circle cx="42" cy="44" r="4" /><path d="M30 29l-6 11M34 29l6 11M26 44h12" /></>,
};

/** Medaglia esagonale con l'icona della famiglia; il malus è rosso e incrinato. Decorativa. */
function Medal({ entry, className = '', style }: { entry: Pick<CatalogEntry, 'key' | 'kind'>; className?: string; style?: CSSProperties }) {
  // Gradienti propri per ogni medaglia (gli id vanno dentro url(#…): senza i due punti di useId)
  const id = useId().replace(/[^\w-]/g, '');
  return (
    <svg className={`bm-medal ${entry.kind}${className ? ` ${className}` : ''}`} style={style} viewBox="0 0 64 72" aria-hidden="true" focusable="false">
      <defs>
        {/* Bordo di metallo: chiaro in alto, scuro in basso, nel colore della voce */}
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="bm-stop-light" />
          <stop offset="0.5" className="bm-stop-tone" />
          <stop offset="1" className="bm-stop-dark" />
        </linearGradient>
        {/* Smusso interno: al contrario del bordo (la faccia sembra incassata) */}
        <linearGradient id={`${id}-bevel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="bm-stop-dark" />
          <stop offset="1" className="bm-stop-light" />
        </linearGradient>
        <radialGradient id={`${id}-face`} cx="0.5" cy="0.32" r="0.75">
          <stop offset="0" className="bm-stop-face" />
          <stop offset="1" className="bm-stop-bg" />
        </radialGradient>
      </defs>
      <path className="bm-medal-hex" d="M32 3 59 18v36L32 69 5 54V18z" fill={`url(#${id}-face)`} stroke={`url(#${id}-rim)`} />
      <path className="bm-medal-inner" d="M32 10 53 22v28L32 62 11 50V22z" stroke={`url(#${id}-bevel)`} />
      <path className="bm-medal-shine" d="M32 5 57 19 32 31 7 19z" />
      <g className="bm-medal-icon">{ICONS[FAMILY[entry.key]]}</g>
      {entry.kind === 'malus' && <path className="bm-medal-crack" d="M40 8l-5 12 4 6-6 9 3 7-5 10" />}
    </svg>
  );
}

/**
 * Una medaglia della griglia: la voce, il caso concreto e i punti. `short`: il caso corto, senza ripetizioni, da mostrare
 * solo se quello lungo (`details` con " · ") verrebbe tagliato; null se non c'è o non è più corto.
 */
interface ActiveRow { key: string; entry: CatalogEntry; points: number; details: string[]; short: string | null; items: Redundancy[] }

/**
 * Le voci dei Ruoli nel catalogo: nella scheda Bonus/Malus non ci sono (hanno i loro punti nella sottoscheda Ruoli, qui
 * sembrerebbero contare due volte); il catalogo della guida le elenca ancora.
 */
const ROLE_KEYS = new Set<CatalogKey>(['essentialRole', 'importantRole']);
const notRole = (item: Redundancy) => !item.catalog || !ROLE_KEYS.has(item.catalog);

/**
 * I totali della scheda Bonus/Malus, senza i punti dei ruoli: bonus, malus (positivo) e netto. Li usano la scheda e il
 * valore della sua sottoscheda grande ("Bonus/Malus +N").
 */
export function bonusMalusTotals(rating: Pick<TeamRating, 'bonus' | 'penalty'>): { bonus: number; malus: number; net: number } {
  const sum = (items: Redundancy[]) => items.filter(notRole).reduce((n, i) => n + i.points, 0);
  const bonus = sum(rating.bonus.items);
  const malus = sum(rating.penalty.items);
  return { bonus, malus, net: bonus - malus };
}

/** Il caso concreto senza il nome della voce davanti ("Core: X, Y, Z…" → "X, Y, Z…"). */
function detailOf(item: Redundancy, name: string): string {
  const prefix = `${name}:`.toLowerCase();
  const text = item.text.toLowerCase().startsWith(prefix) ? item.text.slice(prefix.length).trim().replace(/^./, c => c.toUpperCase()) : item.text;
  // E senza il nome dietro (una voce scritta "X: nome" → "X")
  const at = text.lastIndexOf(': ');
  return at > 0 && text.slice(at + 2).toLowerCase() === name.toLowerCase() ? text.slice(0, at) : text;
}

function activeRows(catalog: CatalogEntry[], kind: CatalogEntry['kind'], items: Redundancy[], lang: Lang): ActiveRow[] {
  // I core a tre stanno nella carta in alto col loro +3: non si ripetono fra le voci (contano nel netto e in "Bonus +N");
  // le voci dei ruoli non ci sono (stanno nella sottoscheda Ruoli)
  return catalog.filter(e => e.kind === kind && !ROLE_KEYS.has(e.key)).flatMap(entry => {
    const own = items.filter(i => i.catalog === entry.key && i.points > 0);
    if (!own.length) return [];
    const details = own.map(i => detailOf(i, entry.name));
    return [{ key: entry.key, entry, points: own.reduce((n, i) => n + i.points, 0), details, short: shortCase(entry.key, own, lang, details.join(' · ')), items: own }];
  });
}

/** Tutte le voci attive in una lista sola: prima i malus, poi i bonus, ognuno dal più pesante; a parità l'ordine del catalogo. */
function orderedRows(catalog: CatalogEntry[], rating: TeamRating, lang: Lang): ActiveRow[] {
  const byPoints = (rows: ActiveRow[]) => rows.map((row, i) => ({ row, i })).sort((a, b) => b.row.points - a.row.points || a.i - b.i).map(x => x.row);
  return [...byPoints(activeRows(catalog, 'malus', rating.penalty.items, lang)), ...byPoints(activeRows(catalog, 'bonus', rating.bonus.items, lang))];
}

/** Una voce della riga Bonus/Malus del Riassunto della Panoramica: nome e punti col segno (i core a tre in una voce sola). */
export interface BonusMalusPiece { key: string; name: string; points: number; kind: CatalogEntry['kind'] }

/**
 * La riga Bonus/Malus del Riassunto: il netto (lo stesso della scheda, senza i ruoli) e le voci dalla più pesante (in
 * valore assoluto: "2 core +6", "Rete di sicurezza +1", "Tipi doppioni −1"); i core a tre sono una voce sola coi loro
 * punti insieme; a parità di peso prima i malus, come nella scheda, poi l'ordine del catalogo.
 */
export function bonusMalusLine(rating: TeamRating, lang: Lang): { net: number; pieces: BonusMalusPiece[] } {
  const catalog = bonusMalusCatalog(lang, rating.needs.rules);
  const rows = orderedRows(catalog, rating, lang);
  const pieces: BonusMalusPiece[] = [
    ...rows.map(row => ({ key: row.key, name: row.entry.name, points: row.entry.kind === 'malus' ? -row.points : row.points, kind: row.entry.kind })),
  ];
  // sort è stabile: a parità di peso resta l'ordine della scheda (prima i malus, ognuno dal più pesante)
  const ordered = [...pieces].sort((a, b) => Math.abs(b.points) - Math.abs(a.points) || Number(a.kind === 'bonus') - Number(b.kind === 'bonus'));
  return { net: bonusMalusTotals(rating).net, pieces: ordered };
}

/** Dei tipi in un tooltip come gruppo: la tessera e il nome di ognuno, uno accanto all'altro (Reggono/Passano, Nessuno regge). */
function TypeList({ types, lang }: { types: string[]; lang: Lang }) {
  return (
    <div className="kot-list">
      {types.map(type => (
        <span key={type} className="kot-type">
          <TypeTile type={type} />{typeName(type, lang)}
        </span>
      ))}
    </div>
  );
}

/** Il tipo di una voce "Buco in Difesa" (la chiave "defenseHole:Fire"). */
const holeType = (item: Redundancy) => (item.key?.startsWith('defenseHole:') ? item.key.slice('defenseHole:'.length) : null);

/** Il contenuto della guida: tutte le voci di un tipo (bonus o malus) con quando scattano e quanto valgono. */
export function CatalogueList({ lang, kind, rules }: { lang: Lang; kind: CatalogEntry['kind']; rules?: FormatRules }) {
  return (
    <ul className="bm-cat">
      {bonusMalusCatalog(lang, rules).filter(entry => entry.kind === kind).map(entry => (
        <li key={entry.key}>
          <Medal entry={entry} />
          <span className="bm-cat-tx"><b>{entry.name}</b><span>{entry.when}</span></span>
          <span className={`bm-cat-pts ${kind}`}>{entry.points}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Due posti affiancati (due core aperti, o il core e il posto del secondo), se la carta è larga abbastanza (la misura
 * minima per due la dice il CSS in --pair-min, perché cambia coi triangoli più piccoli degli schermi bassi) e se
 * affiancati il testo sta nell'altezza della carta (nomi lunghi che vanno a capo su uno schermo basso); altrimenti due
 * core vanno a fisarmonica e un core solo prende tutta la carta. `key`: i core del team (con altri core si riprova).
 * Senza ResizeObserver (test): non affiancati.
 */
function usePairFits(row: RefObject<HTMLUListElement | null>, on: boolean, key: string): boolean {
  const [wide, setWide] = useState(false);
  const [tall, setTall] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || !on || typeof ResizeObserver === 'undefined') { setWide(false); return; }
    let last = -1;
    const check = () => {
      const need = parseFloat(getComputedStyle(el).getPropertyValue('--pair-min')) || Infinity;
      const width = Math.round(el.getBoundingClientRect().width);
      // Cambiata la misura della carta: si riprova anche ad affiancarli
      if (width !== last && last >= 0) setTall(null);
      last = width;
      setWide(width >= need);
    };
    return watchSize(el, check);
  }, [row, on]);
  const pair = on && wide && tall !== key;
  // Affiancati: se un testo esce dal fondo del suo core, per questi core si torna come prima
  useLayoutEffect(() => {
    const el = row.current;
    if (!el || !pair) return;
    const over = [...el.querySelectorAll<HTMLElement>('.bm-core')].some(core => {
      const body = core.querySelector<HTMLElement>('.bm-core-body');
      return !!body && body.getBoundingClientRect().bottom > core.getBoundingClientRect().bottom + 0.5;
    });
    if (over) setTall(key);
  });
  return pair;
}

/** Un posto della carta dei core in singolo: un core contato dal voto, o il posto vuoto di quello che manca. */
type Slot =
  | { kind: 'defense'; core: DefensiveCore; points: number }
  | { kind: 'offense'; core: OffensiveCore; points: number }
  | { kind: 'synergy'; core: SynergyCore; points: number }
  | { kind: 'control'; core: ControlCore; points: number }
  | { kind: SlotKind; core: null; points: number };
type SlotKind = 'defense' | 'offense' | 'synergy' | 'control';
/** Le chiavi dei testi di un posto: nome corto, e cosa dire se manca. */
const SLOT_TEXT = {
  defense: { name: 'catalogue.cores.def', none: 'catalogue.cores.noDef' }, offense: { name: 'catalogue.cores.off', none: 'catalogue.cores.noOff' },
  synergy: { name: 'catalogue.cores.syn', none: 'catalogue.cores.noSyn' }, control: { name: 'catalogue.cores.ctl', none: 'catalogue.cores.noCtl' },
} as const satisfies Record<SlotKind, { name: string; none: string }>;
/** Verde il core che regge (difensivo, sinergia), l'altro col suo colore. */
const slotSide = (kind: SlotKind) => (kind === 'defense' || kind === 'synergy' ? 'def' : kind === 'control' ? 'ctl' : 'off');

/** I tipi nella lingua scelta, separati da virgole ("Terra, Lotta"). */
const typeList = (types: string[], lang: Lang) => types.map(type => typeName(type, lang)).join(', ');

/** Il nome del posto, per il pulsante a fisarmonica: "Difensivo: Heatran, Ferrothorn, Zapdos" o "Nessun core offensivo". */
const slotName = (slot: Slot, t: T) => (slot.core
  ? t('catalogue.cores.slot', { kind: t(SLOT_TEXT[slot.kind].name), members: slot.core.members.join(', ') })
  : t(SLOT_TEXT[slot.kind].none));

/** Il disegno di un posto: il core (verde il difensivo, arancio l'offensivo) o il suo posto tratteggiato. */
function SlotArt({ slot }: { slot: Slot }) {
  if (!slot.core) return slot.kind === 'defense' || slot.kind === 'offense' ? <GhostCore kind={slot.kind} /> : <GhostPair kind={slot.kind} />;
  if (slot.kind === 'synergy') return <SynergyCoreArt core={slot.core as SynergyCore} sprite={48} />;
  if (slot.kind === 'control') return <ControlCoreArt core={slot.core as ControlCore} sprite={48} />;
  return slot.kind === 'defense' ? <DefenseCoreArt core={slot.core as DefensiveCore} sprite={48} /> : <OffenseCoreArt core={slot.core as OffensiveCore} sprite={48} />;
}

/** Testo di un posto: chi è, cosa fa (o, se manca, cosa serve per averlo) e quanto vale. */
function SlotBody({ slot, open, lang, t }: { slot: Slot; open: boolean; lang: Lang; t: T }) {
  const pts = slot.core ? `+${slot.points}`
    : slot.kind === 'defense' ? `+${CORE_TRIO_POINTS} / +${CORE_PAIR_POINTS}` : slot.kind === 'synergy' ? `+${SYNERGY_CORE_POINTS}` : slot.kind === 'control' ? `+${CONTROL_CORE_POINTS}` : `+${OFFENSIVE_CORE_POINTS}`;
  const head = (
    <h5>
      {slot.core && <span className="bm-core-kind">{t(SLOT_TEXT[slot.kind].name)}</span>}
      <span className="bm-core-who">{slot.core ? slot.core.members.join(', ') : t(SLOT_TEXT[slot.kind].none)}</span>
      <span className="bm-core-pts">{pts}</span>
    </h5>
  );
  // Il nome di chi para o attacca in grassetto, il resto della riga com'è (come le righe dei trii a giro)
  const line = (text: string, name: string) => (text.startsWith(name) ? <><b>{name}</b>{text.slice(name.length)}</> : text);
  let body: ReactElement;
  if (!slot.core) {
    body = <p className="bm-core-how">{slot.kind === 'defense'
      ? t('catalogue.cores.noDefHow', { trioHeld: DEF_TRIO_MIN_HELD, pairHeld: DEF_PAIR_MIN_HELD })
      : slot.kind === 'synergy' ? t('catalogue.cores.noSynHow', { attackMin: Math.round(100 * SYNERGY_MIN_ATTACK), defenseMin: Math.round(100 * SYNERGY_MIN_DEFENSE) })
      : slot.kind === 'control' ? t('catalogue.cores.noCtlHow', { slow: Math.round(100 * PIVOT_SLOW_BELOW) })
      : t('catalogue.cores.noOffHow', { offCover: Math.round(100 * OFF_CORE_COVER) })}</p>;
  } else if (slot.kind === 'synergy') {
    const core = slot.core as SynergyCore;
    body = (
      <>
        <p className="bm-core-facts">{t('catalogue.cores.synFacts', { n: core.attacked, total: TYPES.length })}</p>
        <ul className="bm-core-lines">
          {parryLines(synergyAsDefense(core)).map(row => (
            <li key={row.from}>
              <TypeTile type={row.types[0]} />
              <span>{line(t('catalogue.cores.synLine', { name: row.from, types: typeList(row.types, lang) }), row.from)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  } else if (slot.kind === 'control') {
    const core = slot.core as ControlCore;
    const [opener, user] = core.members;
    body = <p className="bm-core-facts">{line(t(`catalogue.cores.ctl.${core.kind}`, { opener, user, via: core.via, uses: core.uses, condition: core.condition ? conditionLabel(core.condition, lang) : '' }), opener)}</p>;
  } else if (slot.kind === 'defense') {
    const core = slot.core as DefensiveCore;
    body = (
      <>
        <p className="bm-core-facts">{t('catalogue.cores.defFacts', { held: core.held, total: TYPES.length, covered: core.covered, weak: core.weak })}</p>
        <ul className="bm-core-lines">
          {parryLines(core).map(row => (
            <li key={row.from}>
              <TypeTile type={row.types[0]} />
              <span>{line(t('catalogue.cores.defLine', { name: row.from, types: typeList(row.types, lang) }), row.from)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  } else {
    const core = slot.core as OffensiveCore;
    body = (
      <>
        <p className="bm-core-facts">{t('catalogue.cores.offFacts', { n: attackedTogether(core, TYPES.length), total: TYPES.length })}</p>
        <ul className="bm-core-lines">
          {core.ways.filter(way => way.attacks.length).map(way => (
            <li key={way.from}>
              <TypeTile type={way.attacks[0]} />
              <span>{line(t('catalogue.cores.offLine', { name: way.from, types: typeList(way.attacks, lang) }), way.from)}</span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return <div className="bm-core-body" inert={!open}>{head}{body}</div>;
}

/**
 * La carta dei core in singolo (2026-11-30, bozza approvata): due posti fissi, il core difensivo e quello offensivo che il
 * voto conta. Se c'è solo l'offensivo va nel primo posto e il secondo è il difensivo che manca; un posto vuoto ha il suo
 * disegno tratteggiato e cosa serve per averlo. Nel titolo quanti core e i punti veri. Affiancati se la carta è larga
 * abbastanza (usePairFits), altrimenti a fisarmonica come i trii a giro: uno aperto, l'altro un pulsante che lo apre.
 */
function CoreSlots({ rating, lang, t }: { rating: TeamRating; lang: Lang; t: T }) {
  const pointsOf = (key: CatalogKey) => rating.bonus.items.filter(item => item.catalog === key).reduce((n, item) => n + item.points, 0);
  // In doppio i due posti sono il Core di sinergia e il Core di controllo
  const doubles = isOneType(rating.needs.rules);
  const def: Slot = doubles
    ? (rating.coreSynergy ? { kind: 'synergy', core: rating.coreSynergy, points: pointsOf('coreSynergy') } : { kind: 'synergy', core: null, points: 0 })
    : rating.coreDefense ? { kind: 'defense', core: rating.coreDefense, points: pointsOf('coreDefense') } : { kind: 'defense', core: null, points: 0 };
  const off: Slot = doubles
    ? (rating.coreControl ? { kind: 'control', core: rating.coreControl, points: pointsOf('coreControl') } : { kind: 'control', core: null, points: 0 })
    : rating.coreOffense ? { kind: 'offense', core: rating.coreOffense, points: pointsOf('coreOffense') } : { kind: 'offense', core: null, points: 0 };
  const slots = !def.core && off.core ? [off, def] : [def, off];
  const count = slots.filter(slot => slot.core).length;
  const total = slots.reduce((n, slot) => n + slot.points, 0);
  const keyOf = (slot: Slot) => `${slot.kind}:${slot.core?.members.join('/') ?? ''}`;
  const [picked, setPicked] = useState<string | null>(null);
  const found = slots.findIndex(slot => keyOf(slot) === picked);
  const openIndex = found >= 0 ? found : 0;
  const row = useRef<HTMLUListElement>(null);
  // Tablet e telefono (sotto i 1100 px la pagina scorre): i due posti uno sotto l'altro, aperti tutti e due
  const stacked = useMediaQuery(EDITOR_TABS_QUERY);
  const fits = usePairFits(row, !stacked, slots.map(keyOf).join('|'));
  const pair = !stacked && fits;
  const icon = <Medal entry={{ key: 'coreDefense', kind: 'bonus' }} className={`bm-head-medal${count ? '' : ' off'}`} />;
  const title = count === 0 ? t('catalogue.cores.title') : t(count === 1 ? 'catalogue.cores.titleOne' : 'catalogue.cores.titleMany', { n: count });
  const extra = count ? <>{' '}<b className="bm-plate-pts">+{total}</b></> : undefined;
  return (
    <DashCard title={title} titleExtra={extra} icon={icon} level="h4" className={`bm-cores slots${count ? '' : ' none'}`}>
      <ul ref={row} className={`bm-core-row two${pair ? ' pair' : ''}${stacked ? ' stack' : ''}`}>
        {slots.map((slot, i) => {
          const open = stacked || pair || i === openIndex;
          const mini = slot.core ? `+${slot.points}` : '';
          // Il nome del posto per il posto chiuso (sul telefono è l'unica scritta che si vede, come nei trii a giro)
          const art = <><SlotArt slot={slot} /><span className="bm-core-peek" aria-hidden="true">{slotName(slot, t)}</span><span className="bm-core-mini" aria-hidden="true">{mini}</span></>;
          return (
            <li key={keyOf(slot)} className={`bm-core ${slotSide(slot.kind)}${slot.core ? '' : ' bm-core-ghost'}${open ? ' open' : ' shut'}`}>
              {!pair && !stacked ? (
                <button type="button" className="bm-core-art" aria-expanded={open} aria-label={slotName(slot, t)}
                  tabIndex={open ? -1 : 0} onClick={() => setPicked(keyOf(slot))}>{art}</button>
              ) : <span className="bm-core-art">{art}</span>}
              <SlotBody slot={slot} open={open} lang={lang} t={t} />
            </li>
          );
        })}
      </ul>
    </DashCard>
  );
}

/** I punti di una voce col segno: i malus in negativo. */
const pointsOf = (row: ActiveRow) => signed(row.entry.kind === 'malus' ? -row.points : row.points);

/**
 * Il caso lungo verrebbe tagliato? Si disegna il lungo e, prima del disegno, se sborda (`ref`: la riga del caso, larga
 * quanto la medaglia, qualunque testo abbia) si passa al corto, ricordando quanto è largo il lungo. Quando la riga cambia
 * larghezza: col corto si resta corti finché il lungo non ci starebbe, altrimenti si rimisura il lungo (si confronta
 * sempre con la larghezza del lungo, non con quella del testo mostrato: niente avanti e indietro). Da capo quando cambia
 * `key` (il testo, la lingua) e quando arrivano i caratteri.
 */
function useShortIfCut(ref: RefObject<HTMLElement | null>, hasShort: boolean, key: string): boolean {
  const [cut, setCut] = useState({ key, short: false, longWidth: 0 });
  if (cut.key !== key) setCut({ key, short: false, longWidth: 0 });
  const short = hasShort && cut.key === key && cut.short;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !hasShort || short || cut.key !== key || !el.clientWidth) return;
    if (el.scrollWidth > el.clientWidth + 1) setCut({ key, short: true, longWidth: el.scrollWidth });
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasShort || typeof ResizeObserver === 'undefined') return;
    let last = el.clientWidth;
    const observer = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (!width || width === last) return;
      last = width;
      setCut(c => (c.short && width + 1 < c.longWidth ? c : { ...c, short: false, longWidth: 0 }));
    });
    observer.observe(el);
    let alive = true;
    document.fonts?.ready.then(() => { if (alive) setCut(c => (c.short ? { ...c, short: false, longWidth: 0 } : c)); });
    return () => { alive = false; observer.disconnect(); };
  }, [ref, hasShort]);

  return short;
}

/**
 * Una medaglia: medaglia, nome, il caso concreto su una riga e i punti. Il caso è quello lungo quando sta; se verrebbe
 * tagliato, quello corto senza ripetizioni (useShortIfCut); se non sta neanche il corto, i puntini. Col mouse e col fuoco
 * il tooltip DreamDex ha sempre il caso lungo, e anche i lettori di schermo leggono sempre il lungo.
 */
function Entry({ row, index }: { row: ActiveRow; index: number }) {
  const { entry, details } = row;
  const t = useT();
  const lang = useLang();
  // Buco in Difesa: i tipi che nessuno regge in un gruppo solo ("NESSUNO REGGE" e le tessere coi nomi), non una frase per tipo
  const holes = entry.key === 'defenseHole' ? row.items.map(holeType).filter((x): x is string => !!x) : [];
  const tip = useFloatAnchor<true>();
  const caseRef = useRef<HTMLSpanElement>(null);
  const long = details.join(' · ');
  const short = useShortIfCut(caseRef, !!row.short, `${long}|${row.short ?? ''}`) && row.short;
  return (
    <li className={`bm-row ${entry.kind}`} tabIndex={0} {...tip.bind(true)}>
      {/* Le medaglie entrano una dopo l'altra (--i: il ritardo) quando si apre la scheda */}
      <Medal entry={entry} style={{ '--i': index } as CSSProperties} />
      <span className="bm-row-tx">
        <b>{entry.name}</b>
        {/* Sempre la stessa riga (la osserva useShortIfCut), col corto o col lungo dentro; col corto il lungo resta per i lettori di schermo */}
        <span ref={caseRef} className={`bm-row-case${short ? ' short' : ''}`} aria-hidden={short ? true : undefined}>
          {short ? <Typed text={short} /> : details.map((detail, i) => <span key={i}>{i > 0 && ' · '}<Typed text={detail} /></span>)}
        </span>
        {short && <span className="visually-hidden">{long}</span>}
      </span>
      <span className="bm-row-pts">{pointsOf(row)}</span>
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone={entry.kind === 'malus' ? 'var(--bad)' : 'var(--good)'} className="tip-w-m bm-row-tip">
          <TipHead lead={<Medal entry={entry} className="tip-medal" />} title={entry.name}
            num={<span className={entry.kind === 'malus' ? 'bad' : 'good'}>{pointsOf(row)}</span>} />
          {holes.length > 0 && holes.length === row.items.length
            ? <TipSec className="bad" label={t('tip.bm.noneHolds')}><TypeList types={holes} lang={lang} /></TipSec>
            : <TipSec>{details.map((detail, i) => <p key={i}><Typed text={detail} tip /></p>)}</TipSec>}
        </FloatTip>
      )}
    </li>
  );
}

/**
 * L'ultima casella quando le medaglie non stanno tutte: "+N altre", tratteggiata; le voci nascoste (nome, punti e caso)
 * nel tooltip DreamDex col mouse e col fuoco, e nel testo per i lettori di schermo.
 */
function MoreEntries({ hidden, t }: { hidden: ActiveRow[]; t: T }) {
  const tip = useFloatAnchor<true>();
  const line = (row: ActiveRow) => `${row.entry.name} ${pointsOf(row)}: ${row.details.join(' · ')}`;
  return (
    <li className="bm-more-cell" tabIndex={0} {...tip.bind(true)}>
      <span aria-hidden="true">{t('catalogue.more', { n: hidden.length })}</span>
      <span className="visually-hidden">{t('catalogue.moreSr', { n: hidden.length })} {hidden.map(line).join('; ')}</span>
      {tip.anchor && (
        <FloatTip rect={tip.anchor.rect} tone={hidden.some(row => row.entry.kind === 'malus') ? 'var(--bad)' : 'var(--good)'} className="tip-w-m bm-more-tip">
          <TipHead lead={<TipGlyph icon="trophy" />} title={t('tip.bm.more', { n: hidden.length })} />
          <TipSec>
            <TipRows>
              {hidden.map(row => (
                <TipRow key={row.key} className="bm-more-line" lead={<Medal entry={row.entry} className="tip-medal" />} title={row.entry.name}
                  sub={<Typed text={row.details.join(' · ')} tip />} value={pointsOf(row)} tone={row.entry.kind === 'malus' ? 'bad' : 'good'} />
              ))}
            </TipRows>
          </TipSec>
        </FloatTip>
      )}
    </li>
  );
}

/**
 * La scheda Bonus/Malus. In alto: a sinistra la carta dei core a tre (sempre della stessa misura), a destra il netto sul
 * voto, bonus e malus in tutto (core compresi) e il link al catalogo con tutte le voci possibili (la guida della scheda).
 * Sotto, a tutta larghezza, tutte le altre voci come medaglie (prima i malus, poi i bonus, ognuno dal più pesante), tre
 * per riga (due se la scheda è stretta); se non stanno tutte nell'altezza, l'ultima casella è "+N altre" (useFitCount:
 * mai una barra di scorrimento). I ruoli non ci sono, né fra le voci né nei totali (bonusMalusTotals): hanno i loro punti
 * nella sottoscheda Ruoli.
 */
export function BonusMalusView({ rating, lang, t, onCatalogue }: { rating: TeamRating; lang: Lang; t: T; onCatalogue?: () => void }) {
  // I core del singolo stanno nella carta in alto: non si ripetono fra le medaglie (contano nel netto e in "Bonus +N")
  const rows = orderedRows(bonusMalusCatalog(lang, rating.needs.rules), rating, lang).filter(row => !['coreDefense', 'coreOffense', 'coreSynergy', 'coreControl'].includes(row.key));
  const totals = bonusMalusTotals(rating);
  const net = totals.net;
  const nothing = totals.bonus === 0 && totals.malus === 0;
  const head = useId();
  const othersHead = useId();
  const list = useRef<HTMLUListElement>(null);
  const key = `${lang}|${rows.map(r => `${r.key}:${r.points}:${r.details.join('|')}`).join(',')}|${rating.coreDefense?.members.join('/') ?? ''}|${rating.coreOffense?.members.join('/') ?? ''}|${rating.coreSynergy?.members.join('/') ?? ''}|${rating.coreControl?.members.join('/') ?? ''}`;
  // Quante medaglie stanno: se non tutte, una casella va a "+N altre" (la conta useFitCount, togliendone una alla volta)
  const fit = useFitCount(list, rows.length, key);
  const shown = fit < rows.length ? rows.slice(0, Math.max(0, fit)) : rows;
  const hidden = rows.slice(shown.length);
  return (
    <div className={`bm${rows.length ? '' : ' empty'}`}>
      <section className="bm-grade" aria-labelledby={head}>
        <h4 id={head} className="bm-label">{t('catalogue.onGrade')}</h4>
        {/* Il risultato della scheda su una sua targhetta inclinata, nel colore del segno (rosso se toglie punti) */}
        <p className={`bm-net ${net > 0 ? 'good' : net < 0 ? 'bad' : 'zero'}`}><span>{signed(net)}</span></p>
        {nothing ? <p className="bm-parts">{t('catalogue.none')}</p> : (
          <p className="bm-parts">
            <span>{t('catalogue.bonus')} <b className={totals.bonus ? 'good' : undefined}>{signed(totals.bonus)}</b></span>
            <span aria-hidden="true">·</span>
            <span>{t('catalogue.malus')} <b className={totals.malus ? 'bad' : undefined}>{signed(-totals.malus)}</b></span>
          </p>
        )}
        {onCatalogue && <button type="button" className="bm-more" onClick={onCatalogue}>{t('catalogue.all')} <span aria-hidden="true">›</span></button>}
      </section>
      {/* Singolo: il core difensivo e quello offensivo del voto; doppio: i trii a giro */}
      <CoreSlots rating={rating} lang={lang} t={t} />
      {rows.length > 0 && (
        <section className="bm-others" aria-labelledby={othersHead}>
          <h4 id={othersHead} className="bm-label">{t('catalogue.others')}</h4>
          <ul ref={list} className="bm-list">
            {shown.map((row, i) => <Entry key={row.key} row={row} index={i} />)}
            {hidden.length > 0 && <MoreEntries hidden={hidden} t={t} />}
          </ul>
        </section>
      )}
    </div>
  );
}
