import type { ReactNode } from 'react';
import type { TeamSet } from '../../engine/sets';
import { useT } from '../../i18n/react';
import { BackSprite } from '../BackSprite';
import { Icon } from '../icons';
import { MovePill } from '../MovePill';
import { hint, kitTip } from '../MoveTip';
import type { Kit } from './battleText';
import { TypeDot } from '../PokemonName';
import { Sprite } from '../Sprite';
import { StatIcon } from '../StatIcon';
import { Arena } from './Arena';

/**
 * I pezzi dei turni uguali nel singolo (TurnsStory) e nel doppio (PairTurns), così non esistono due copie (2026-12-15,
 * utente: "unire le cose uguali, non creiamo componenti doppi"): il campo con lo stadio, la piastra della vita, la barra,
 * gli sprite e le frecce. Lo stile comune sta in meta-arena.css.
 */

export const pct = (hp: number) => Math.round(Math.max(0, Math.min(1, hp)) * 100);
export const tone = (hp: number) => (pct(hp) >= 60 ? 'hi' : pct(hp) >= 30 ? 'mid' : 'lo');
/** Sotto questa vita il Pokémon è KO. */
export const KO = 1e-9;

/** Il campo di lotta: lo stadio dietro (meteo e terreno) e sopra quello che ci si mette. */
export function BattleField({ field, label, className, children }: { field: readonly string[]; label: string; className: string; children: ReactNode }) {
  return (
    <div className={`bf ${className}`} role="group" aria-label={label}>
      <Arena field={field} />
      {children}
    </div>
  );
}

/**
 * La barra della vita: in rosso chiaro quello che ha appena perso, sopra la vita di adesso; in verde chiaro quello che ha
 * appena recuperato. `lo`/`hi` (2026-12-15, utente: "risultato più visivo"): la vita che resta col danno più alto e più
 * basso; tra le due il pezzo a strisce, il "forse".
 */
export function HpBar({ before, now, lo, hi }: { before: number; now: number; lo?: number; hi?: number }) {
  const range = lo !== undefined && hi !== undefined && pct(hi) > pct(lo) && now < before;
  const solid = range ? lo : Math.min(before, now);
  return (
    <span className="ts-bar" aria-hidden="true">
      <i className="ghost" style={{ width: `${pct(Math.max(before, now))}%` }} />
      {now > before && <i className="gain" style={{ width: `${pct(now)}%` }} />}
      {range && <i className="maybe" style={{ left: `${pct(lo)}%`, width: `${pct(hi) - pct(lo)}%` }} />}
      <i className={`now ${tone(now)}`} style={{ width: `${pct(solid)}%` }} />
    </span>
  );
}

/** La piastra della vita: obliqua e scura, il nome e il numero sopra, la barra sotto. `extra` va subito dopo il nome. */
export function HpPlate({ name, before, now, act = false, extra }: { name: string; before: number; now: number; act?: boolean; extra?: ReactNode }) {
  return (
    <span className={`pt-plate${act ? ' act' : ''}${now <= KO ? ' down' : ''}`}>
      <span className="pt-plate-top">
        <b>{name}</b>
        {extra}
        <span className="pt-hp-n">{pct(now)}<small>%</small></span>
      </span>
      <HpBar before={before} now={now} />
    </span>
  );
}

/**
 * Il badge della Velocità sotto lo sprite, lo stesso della Matchup (2026-12-15, utente): icona, il posto nel turno a
 * parole (Primo, Secondo...) e la Velocità. Verde chi muove per primo, rosso l'ultimo, giallo a pari velocità.
 */
export function SpeedBadge({ place, tone, value, tip }: { place: string; tone: 'first' | 'second' | 'tie' | ''; value: number; tip: string }) {
  // Il perché (Velocità, priorità, Prankster) nel fumetto di DreamDex (2026-12-15, utente: al posto della frase nel turno)
  return <span className={`duel-speed bf-speed ${tone}`} {...hint(tip)}><StatIcon stat="spe" /><b>{place}</b><span>{value}</span></span>;
}

/**
 * Il telefono (2026-12-15, utente, bozza striscia-bozze.html): al posto del campo una striscia bassa di piastre, una per
 * Pokémon (sprite piccolo, nome, vita, badge della Velocità). `act`: chi agisce (bordo); `pop`: quanto ha preso.
 */
export function StripPlate({ side, mon, name, before, now, act = false, pop, speed, wide = false }: {
  side: 'me' | 'foe'; mon: ReactNode; name: string; before: number; now: number; act?: boolean; pop?: { text: ReactNode; tone: string } | null; speed?: ReactNode; wide?: boolean;
}) {
  return (
    <span className={`bs-plate ${side}${wide ? ' wide' : ''}${act ? ' act' : ''}${now <= KO ? ' down' : ''}`}>
      {pop && <span className={`bs-pop ${pop.tone}`}>{pop.text}</span>}
      <span className="bs-mon">{mon}</span>
      <span className="bs-top"><b>{name}</b><span className="pt-hp-n">{pct(now)}<small>%</small></span></span>
      <HpBar before={before} now={now} />
      {speed}
    </span>
  );
}

/** La striscia del telefono: le piastre a due a due, con le etichette dei lati (e il meteo) dove servono. */
export function BattleStrip({ label, children }: { label: string; children: ReactNode }) {
  return <div className="bs-strip" role="group" aria-label={label}>{children}</div>;
}
export function StripLabel({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return <span className="bs-lab" aria-hidden="true"><span>{left}</span>{right && <span>{right}</span>}</span>;
}

/** Il tooltip del set (quello delle carte del team) da attaccare a uno sprite: useMemberTip().bind. */
export type SetTip = (set: TeamSet) => object;

/**
 * Un Pokémon in campo: davanti (il meta) o di spalle (il nostro), con la forma e lo strumento del set. `tip`: passandoci
 * sopra si apre il tooltip del set (2026-12-15, utente: "tooltip set passando sul Pokémon").
 */
export function FieldMon({ species, setOf, back = false, size, tip }: { species: string; setOf: (species: string) => TeamSet | undefined; back?: boolean; size: number; tip?: SetTip }) {
  const set = setOf(species);
  const img = back
    ? <BackSprite species={set?.species ?? species} item={set?.item} size={size} />
    : <Sprite species={set?.species ?? species} item={set?.item} size={size} />;
  return tip && set ? <span className="bf-tip" {...tip(set)}>{img}</span> : img;
}

/** Le frecce per andare avanti e indietro, con in mezzo dove sei. */
export function StepArrows({ className, at, count, go, prevLabel, nextLabel, children }: {
  className: string; at: number; count: number; go: (i: number) => void; prevLabel: string; nextLabel: string; children: ReactNode;
}) {
  return (
    <div className={className}>
      <button type="button" className="ts-arrow" aria-label={prevLabel} disabled={at === 0} onClick={() => go(at - 1)}><Icon name="prev" /></button>
      {children}
      <button type="button" className="ts-arrow" aria-label={nextLabel} disabled={at === count - 1} onClick={() => go(at + 1)}><Icon name="next" /></button>
    </div>
  );
}

/**
 * La barra sotto il campo, come nel doppio (2026-12-15, utente: "sistema dei turni doubles"): a sinistra le linguette dei
 * turni, a destra ◀ dove sei ▶. Le scritte stanno qui, uguali nei due (utente: "hit" nel singolo e "action" nel doppio):
 * `turn` null è l'entrata, `n` di `of` le azioni del turno aperto.
 */
export function TurnBar({ tabs, at, count, go, turn, n, of }: {
  tabs: ReactNode; at: number; count: number; go: (i: number) => void; turn: number | null; n: number; of: number;
}) {
  const t = useT();
  return (
    <div className="bf-bar">
      {/* Un turno solo: niente linguette da scegliere (critique 2026-12-15), le frecce restano a destra */}
      {tabs ? <nav className="bf-tabs" aria-label={t('pt.turns')}>{tabs}</nav> : <span />}
      <StepArrows className="bf-ctl" at={at} count={count} go={go} prevLabel={t('pt.prev')} nextLabel={t('pt.next')}>
        <span className="bf-where" aria-live="polite">{turn === null ? t('pt.stepEntry', { n, of }) : t('pt.step', { turn, n, of })}</span>
      </StepArrows>
    </div>
  );
}

/** Il riquadro di un turno, come nel singolo (2026-12-15, utente: "la presentazione dei turni del singolo"): la testa e le righe. */
export function TurnBox({ head, why, entry = false, children }: { head?: string; why?: ReactNode; entry?: boolean; children: ReactNode }) {
  return (
    <div className={`ts-turnbox${entry ? ' entry' : ''}`}>
      {head && <div className="ts-turn-head"><b>{head}</b>{why}</div>}
      <ol className="ts-beats">{children}</ol>
    </div>
  );
}

/**
 * Una riga del racconto: chi (lo sprite), il nome col pallino del tipo e la mossa (o un'etichetta), sotto il resto in
 * piccolo, a destra quanto (verde quello che fai o le cure, rosso quello che subisci). Toccarla la porta nel campo.
 */
export function BeatRow({ on, onClick, who, side, name, typeOf, move, chip, kit, small, chips, out, outTone = '', extra, label }: {
  on: boolean; side?: 'me' | 'foe'; onClick: () => void; who: ReactNode; name: string; typeOf?: string | null; move?: string | null; chip?: string | null; kit?: Kit;
  small?: string; chips?: string[]; out?: ReactNode; outTone?: string; extra?: ReactNode; label: string;
}) {
  return (
    <li>
      {/* `side`: di chi è chi agisce (critique 2026-12-15: con lo stesso Pokémon nelle due squadre non si capiva): il nome
          col colore della squadra e la striscia a sinistra, come le barre sotto */}
      <button type="button" className={`ts-beat${on ? ' on' : ''}${side ? ` ${side}` : ''}`} aria-current={on} onClick={onClick}>
        <span className="ts-who" aria-hidden="true">{who}</span>
        <span className="ts-txt" aria-hidden="true">
          <span className="ts-line">
            {/* La regola dei nomi nel testo: grassetto Text col pallino del tipo */}
            <span className="ts-name">{typeOf && <TypeDot name={typeOf} />}<b>{name}</b></span>
            {move ? <MovePill name={move} size="sm" /> : chip ? <span className="ts-chip" {...(kit ? kitTip(kit.kind, kit.name) : {})}>{chip}</span> : null}
          </span>
          {small && <small>{cap(small)}</small>}
          {/* Le spiegazioni come etichette (precisione, meteo, schermo...), non più testo grigio */}
          {!!chips?.length && <span className="ts-why">{chips.map(c => <span key={c} className="ts-why-c">{cap(c)}</span>)}</span>}
        </span>
        <span className={`ts-dmg ${outTone}`} aria-hidden="true">{out}</span>
        {extra}
        <span className="visually-hidden">{label}</span>
      </button>
    </li>
  );
}

/**
 * Sotto una riga (2026-12-15, utente, bozza A "barra grande"): la vita di chi cambia, larga quanto la riga, da quanto a
 * quanto. `side`: il colore del nome (nostro o del meta); `lo`/`hi`: la vita che resta col danno più alto e più basso.
 */
export function HpTrack({ name, side, before, now, lo, hi }: { name: string; side: 'me' | 'foe'; before: number; now: number; lo?: number; hi?: number }) {
  const range = lo !== undefined && hi !== undefined && pct(hi) > pct(lo) && now < before && now > KO;
  return (
    <span className={`ts-track ${side}`} aria-hidden="true">
      <span className="ts-track-n"><Icon name="target" />{name}</span>
      <HpBar before={before} now={now} lo={range ? lo : undefined} hi={range ? hi : undefined} />
      <span className="ts-track-v">{pct(before)} → <b className={now <= KO ? 'ko' : undefined}>{range ? `${pct(lo!)}–${pct(hi!)}` : pct(now)}%</b></span>
    </span>
  );
}

/** La maiuscola all'inizio (critique 2026-12-15: "spread", "su Incineroar" in minuscolo accanto a "Rocce all'entrata"). */
const cap = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/**
 * La fine dello scontro sotto l'ultimo turno, uguale nel singolo e nel doppio (critique 2026-12-15): la spunta o la croce,
 * com'è finita e chi la manda KO / chi dei tuoi cade.
 */
export function TurnEnd({ tone, head, line }: { tone: 'good' | 'warn' | 'bad'; head: string; line: string }) {
  return (
    <div className={`pt-fin t-${tone}`}>
      <span className="pt-n" aria-hidden="true"><Icon name={tone === 'good' ? 'check' : 'close'} /></span>
      <span className="pt-what"><b className="pt-who">{head}</b><span className="pt-l2">{line}</span></span>
    </div>
  );
}

/** L'etichetta di un risultato (KO, Protetto, Dorme, Scottato...): `ko` rosso pieno, `good` verde, `warn` giallo. */
export function Res({ tone: kind = '', children }: { tone?: 'ko' | 'good' | 'warn' | ''; children: ReactNode }) {
  return <span className={`ts-res ${kind}`}>{children}</span>;
}
