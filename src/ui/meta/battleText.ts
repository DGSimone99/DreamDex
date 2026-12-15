import type { BreakStep, DuelEvent, DuelLog, DuelSide } from '../../engine/breakthrough';
import { battleAbility, dex, getMove, toID } from '../../engine/dex';
import type { TeamSet } from '../../engine/sets';
import type { Lang } from '../../i18n';
import { gameName } from '../../i18n/game';
import type { T } from '../AreaDetail';

/**
 * Un "colpo" dello schermo di lotta della scheda Meta: una riga della cronaca, con la vita dei due mostrata nel campo a
 * quel punto e il numero che compare sul colpito. `step`: il passo della giocata; `turn`: il turno che questa riga apre
 * (null se continua il turno di prima o se è prima del turno 1). `line`: la frase intera (per chi legge lo schermo).
 * La riga si mostra a pezzi (2026-12-01, mockup testi): `actor` (il colore della barretta) e `who`, la mossa (`move`,
 * una pillola) o la causa (`chip`: rocce, strumento, stato), il resto (`rest`: "su X", "si protegge") e il numero
 * (`hit`); `why` è la riga piccola sotto.
 */
export interface Shot {
  step: number; event: DuelEvent; meHp: number; foeHp: number; line: string; turn: ShotTurn | null; hit: { side: DuelSide; text: string; /** Col KO: quanto toglierebbe il colpo intero (anche oltre la vita che resta). */ dmg?: string } | null;
  actor: DuelSide; who: string; move: string | null; chip: string | null; rest: string; why: string[];
  /** `rest` dice solo su chi va il colpo ("su Latios"): nei passi in fila si toglie (2026-12-03, utente: occupa e non serve). */
  onlyTarget?: boolean;
  /** La causa della pillola `chip` se è uno strumento o un'abilità (nome inglese): apre il suo tooltip (2026-12-15, utente). */
  kit?: Kit;
}
/**
 * L'apertura di un turno: chi muove prima e perché (`why`), con la Velocità di chi muove prima (`a`) e dell'altro (`b`);
 * `text` è la frase intera (il fumetto del chip della velocità e chi legge lo schermo).
 */
export interface ShotTurn { n: number; text: string; first: DuelSide; why: 'speed' | 'priority' | 'prankster' | 'last'; a: number; b: number }
/** I pezzi di una riga (vedi Shot). */
type Parts = Pick<Shot, 'actor' | 'move' | 'chip' | 'rest' | 'onlyTarget' | 'kit'>;
export interface Kit { kind: 'item' | 'ability'; name: string }
/** Lo strumento o l'abilità dietro una causa (Leftovers, Rough Skin...), se è uno solo dei due. */
const kitOf = (source: string): Kit | undefined => (dex.items.get(source).exists ? { kind: 'item', name: dex.items.get(source).name }
  : dex.abilities.get(source).exists ? { kind: 'ability', name: dex.abilities.get(source).name } : undefined);
/** I nomi e i set di chi gioca: un nome per passo (`anon`: il sacrificio senza nome) e la minaccia. */
interface ShotNames { me: string[]; foe: string; anon: boolean[]; sets: (TeamSet | undefined)[]; foeSet: TeamSet }

const pct = (x: number) => Math.round(Math.abs(x) * 100);
/**
 * Il numero sul colpito di un attacco (2026-12-02, utente): dal roll più basso al più alto, come nella Matchup
 * ("−48–57%"); il danno medio se il diario non ha il range.
 */
export const hitText = (e: Extract<DuelEvent, { kind: 'move' }>): string => {
  if (e.min === undefined || e.max === undefined) return `−${pct(e.damage)}%`;
  const lo = pct(e.min), hi = pct(e.max);
  return lo === hi ? `−${lo}%` : `−${lo}–${hi}%`;
};
const KO = 1e-9;
/** Il meteo o il terreno che potenzia o indebolisce un tipo (solo la lista corta decisa con l'utente). */
const FIELD_TYPES: Record<string, { boost?: string; weak?: string }> = {
  sun: { boost: 'Fire', weak: 'Water' }, rain: { boost: 'Water', weak: 'Fire' },
  electricterrain: { boost: 'Electric' }, grassyterrain: { boost: 'Grass' }, psychicterrain: { boost: 'Psychic' }, mistyterrain: { weak: 'Dragon' },
};
const BALL_WEATHER = ['sun', 'rain', 'sand', 'snow'] as const;

/** Le righe della cronaca di tutta la giocata: un passo dopo l'altro, coi diari dei passi (null: un passo senza diario). */
export function shotsOf(steps: BreakStep[], logs: (DuelLog | null)[], names: ShotNames, t: T, lang: Lang): Shot[] {
  const shots: (Shot & { base: string })[] = [];
  const move = (name: string) => gameName('move', getMove(name)?.name ?? name, lang);
  // La vita della minaccia all'inizio: dal primo ingresso di un membro (chi esce non ne ha), già meno le tue rocce
  const start = logs.flatMap(l => l?.events ?? []).find(e => e.kind === 'enter');
  let foeHp = start && 'foeHp' in start ? start.foeHp : 1;
  // La mossa su cui la Choice blocca la minaccia: resta per i colpi dopo, anche contro chi entra dopo, finché non perde
  // lo strumento (2026-12-03, utente: Urshifu Scarf usava Close Combat su Iron Valiant senza spiegazione)
  let locked: string | null = null;
  steps.forEach((step, i) => {
    const log = logs[i];
    const me = names.anon[i] ? t('meta.sacrifice') : names.me[i];
    const who = (side: DuelSide) => (side === 'me' ? me : names.foe);
    const other = (side: DuelSide): DuelSide => (side === 'me' ? 'foe' : 'me');
    let meHp = 1, turn: Shot['turn'] = null;
    const first = shots.length;
    const push = (event: DuelEvent, base: string, hit: Shot['hit'], parts: Parts, why: string[] = []) => {
      // L'intestazione del turno la porta la prima riga del turno
      const head = turn;
      turn = null;
      shots.push({ step: i, event, meHp, foeHp, base, why, line: '', turn: head, hit, ...parts, who: who(parts.actor) });
    };
    const plain = (actor: DuelSide, rest: string): Parts => ({ actor, move: null, chip: null, rest });
    const withMove = (actor: DuelSide, name: string, rest = ''): Parts => ({ actor, move: getMove(name)?.name ?? name, chip: null, rest });
    const withChip = (actor: DuelSide, chip: string, rest = '', kit?: Kit): Parts => ({ actor, move: null, chip, rest, ...(kit ? { kit } : {}) });
    // Il membro qualsiasi (l'alternativa senza nome): cade senza fare niente
    if (step.anon) { meHp = 0; push({ kind: 'out' }, t('battle.anonKo', { name: me }), { side: 'me', text: 'KO' }, plain('me', t('battle.part.anonKo'))); return; }
    for (const e of log?.events ?? []) {
      const before = { me: meHp, foe: foeHp };
      if ('meHp' in e) meHp = e.meHp;
      if ('foeHp' in e) foeHp = e.foeHp;
      const lost = (side: DuelSide) => (side === 'me' ? before.me - meHp : before.foe - foeHp);
      switch (e.kind) {
        case 'enter':
          if (e.rocks > 0) {
            push(e, meHp <= KO ? t('battle.rocks.ko', { name: me }) : t('battle.rocks', { name: me, pct: pct(e.rocks) }), { side: 'me', text: meHp <= KO ? 'KO' : `−${pct(e.rocks)}%` },
              // Chi è già in campo ha preso le rocce entrando prima (2026-12-02, critique: "all'ingresso" lo contraddiceva)
              plain('me', t(step.entry === 'front' ? 'battle.part.rocksBefore' : 'battle.part.rocks')));
          }
          break;
        case 'turn': {
          const name = who(e.first);
          // La velocità vera del turno (potenziamenti, paralisi), se il diario la porta; se no quella di partenza
          const mine = e.meSpeed ?? log!.meSpeed, theirs = e.foeSpeed ?? log!.foeSpeed;
          const text = e.why === 'speed' && mine > 0 && mine === theirs ? t('battle.turn.tie', { name, a: mine })
            : e.why === 'speed' && mine > 0
            ? t('battle.turn.faster', { name, a: e.first === 'me' ? mine : theirs, b: e.first === 'me' ? theirs : mine })
            : e.why === 'priority' ? t('battle.turn.priority', { name })
              : e.why === 'prankster' ? t('battle.turn.prankster', { name })
                : e.why === 'last' ? t('battle.turn.first', { name }) : '';
          turn = { n: e.n, text, first: e.first, why: e.why, a: e.first === 'me' ? mine : theirs, b: e.first === 'me' ? theirs : mine };
          break;
        }
        case 'move': {
          const target = other(e.side), left = target === 'me' ? meHp : foeHp;
          const vars = { a: who(e.side), b: who(target), move: move(e.move), pct: hitText(e).slice(1, -1) };
          const base = left <= KO ? t('battle.move.ko', vars) : e.damage <= 0 ? t('battle.move.none', vars) : t('battle.move', vars);
          // Col KO anche il danno del colpo (2026-12-02, utente): "−70–83% KO" anche se le restava il 10%
          const full = e.min !== undefined && e.max !== undefined && e.max > 0 ? hitText(e) : e.damage > 0 ? hitText(e) : undefined;
          push(e, base, e.damage > 0 || left <= KO ? { side: target, text: left <= KO ? 'KO' : hitText(e), ...(left <= KO && full ? { dmg: full } : {}) } : null,
            { ...withMove(e.side, e.move, t(e.damage <= 0 && left > KO ? 'battle.part.none' : 'battle.part.on', { b: who(target) })), onlyTarget: !(e.damage <= 0 && left > KO) },
            reasons(e, e.side === 'me' ? names.sets[i] : names.foeSet, log!.conditions, t));
          if (e.side === 'foe' && locked === toID(e.move)) shots[shots.length - 1].why.push(t('battle.why.lock'));
          break;
        }
        case 'setup': case 'field': case 'taunt': case 'haze': case 'phaze':
          push(e, e.move ? t('battle.use', { a: who(e.side), move: move(e.move) }) : t('battle.field.plain', { a: who(e.side) }), null,
            e.move ? withMove(e.side, e.move) : plain(e.side, t('battle.part.field')));
          break;
        case 'fail':
          push(e, t('battle.fail', { a: who(e.side), move: move(e.move) }), null, withMove(e.side, e.move, t('battle.part.fail')));
          break;
        case 'sleep':
          push(e, t('battle.sleep', { a: who(e.side) }), null, plain(e.side, t('battle.part.sleep')));
          break;
        case 'protect':
          push(e, t('battle.protect', { a: who(e.side), move: move(e.move) }), null, withMove(e.side, e.move, t('battle.part.protect')));
          break;
        case 'status':
          push(e, t(`battle.status.${e.status}`, { a: who(e.side), b: who(other(e.side)), move: move(e.move) }), null,
            withMove(e.side, e.move, t(`battle.part.status.${e.status}`, { b: who(other(e.side)) })));
          break;
        case 'heal': {
          const gained = -lost(e.side);
          push(e, e.move ? t('battle.heal', { a: who(e.side), move: move(e.move), pct: pct(gained) }) : t('battle.heal.plain', { a: who(e.side), pct: pct(gained) }), { side: e.side, text: `+${pct(gained)}%` },
            e.move ? withMove(e.side, e.move) : plain(e.side, t('battle.part.heal')));
          break;
        }
        case 'bond':
          // Destiny Bond (2026-12-03): usato, o andato a segno quando il membro cade (cadono insieme)
          if (e.both) { foeHp = 0; push(e, t('battle.bond.both', { a: who(e.side), b: who(other(e.side)) }), { side: other(e.side), text: 'KO' }, plain(e.side, t('battle.part.bondBoth', { b: who(other(e.side)) }))); }
          else push(e, t('battle.bond', { a: who(e.side), b: who(other(e.side)) }), null, withMove(e.side, 'Destiny Bond', t('battle.part.bond', { b: who(other(e.side)) })));
          break;
        case 'transform': {
          // Imposter (2026-12-03): Ditto diventa la minaccia entrando, e ne copia gli aumenti
          const copies = !!e.boosts && Object.values(e.boosts).some(v => v !== 0);
          const key = copies ? 'battle.transform.boosts' : 'battle.transform';
          push(e, t(key, { a: who('me'), b: e.species }), null, plain('me', t(copies ? 'battle.part.transformBoosts' : 'battle.part.transform', { b: e.species })));
          break;
        }
        case 'knock':
          if (e.side === 'me') locked = null;
          push(e, t('battle.knock', { b: who(other(e.side)) }), null, plain(other(e.side), t('battle.part.knock')));
          break;
        case 'lock': {
          // La Choice blocca la minaccia sulla mossa appena usata: la spiegazione va su quella riga
          const last = [...shots].reverse().find(s => s.step === i && s.event.kind === 'move' && s.event.side === 'foe');
          if (last && !last.why.includes(t('battle.why.lock'))) last.why.push(t('battle.why.lock'));
          locked = toID(e.move);
          break;
        }
        case 'touch': {
          const d = lost('foe');
          push(e, t('battle.lose', { who: names.foe, pct: pct(d), source: touchName(e.source, lang) }), { side: 'foe', text: foeHp <= KO ? 'KO' : `−${pct(d)}%` },
            withChip('foe', touchName(e.source, lang), t('battle.part.touch'), kitOf(e.source)));
          break;
        }
        case 'end': {
          const d = lost(e.side);
          const source = sourceName(e.source, t, lang);
          if (pct(d) === 0) break;
          const left = e.side === 'me' ? meHp : foeHp;
          push(e, t(d > 0 ? 'battle.lose' : 'battle.gain', { who: who(e.side), pct: pct(d), source }),
            { side: e.side, text: left <= KO ? 'KO' : d > 0 ? `−${pct(d)}%` : `+${pct(d)}%` }, withChip(e.side, source, '', kitOf(e.source)));
          break;
        }
        case 'out':
          push(e, t('battle.out', { name: me }), null, plain('me', t('battle.part.out')));
          break;
      }
    }
    // Regenerator: chi resta in piedi esce e recupera (la vita della fila); l'ultima riga del passo lo dice
    if (log && log.regen > 0 && step.result !== 'ko' && meHp > KO && meHp < 1) {
      const gained = Math.min(1, meHp + log.regen) - meHp;
      meHp += gained;
      push({ kind: 'end', side: 'me', source: 'Regenerator', meHp, foeHp }, t('battle.regen', { name: me, pct: pct(gained), ability: gameName('ability', 'Regenerator', lang) }), { side: 'me', text: `+${pct(gained)}%` },
        withChip('me', gameName('ability', 'Regenerator', lang), '', { kind: 'ability', name: 'Regenerator' }));
    }
    // Ogni passo ha almeno una riga (per la fila dei membri e per il contatore)
    if (shots.length === first) push({ kind: 'enter', rocks: 0, meHp, foeHp }, t('battle.enter', { name: me }), null, plain('me', t('battle.part.enter')));
  });
  return shots.map(({ base, ...shot }) => ({ ...shot, line: shot.why.length ? `${base} (${shot.why.join(', ')})` : base }));
}

/**
 * La riga col nome di chi entra: "entra" e basta (2026-12-01, utente: come entra lo dicono le righe sotto, le rocce e il
 * colpo che prende); il sacrificio "è già in campo".
 */
export function entryText(step: BreakStep, t: T): string {
  return step.entry === 'front' ? t('meta.entry.front') : t('battle.switchIn');
}

/** Le spiegazioni della lista corta per un attacco: entrata, schermo, meteo e terreno, Supreme Overlord. */
function reasons(e: Extract<DuelEvent, { kind: 'move' }>, attacker: TeamSet | undefined, conditions: string[], t: T): string[] {
  const out: string[] = [];
  if (e.onEntry) out.push(t('battle.why.entry'));
  if (e.screened) out.push(t('battle.why.screen'));
  if (e.acc !== undefined && e.damage > 0) out.push(t('battle.why.acc', { n: Math.round(e.acc * 100) }));
  const data = getMove(e.move);
  if (data && e.damage > 0) {
    if (data.id === 'weatherball') {
      const weather = BALL_WEATHER.find(w => conditions.includes(w));
      if (weather) out.push(t(`battle.ball.${weather}`));
    } else {
      for (const c of conditions) {
        const f = FIELD_TYPES[c];
        if (f?.boost === data.type) out.push(t('battle.why.boost', { by: t(`battle.by.${c as keyof typeof FIELD_TYPES & string}` as 'battle.by.sun') }));
        else if (f?.weak === data.type) out.push(t('battle.why.weak', { by: t(`battle.by.${c}` as 'battle.by.sun') }));
      }
    }
    if (attacker && toID(battleAbility(attacker)) === 'supremeoverlord') out.push(t('battle.why.overlord'));
  }
  return out;
}

/** Il nome della causa di un effetto di fine turno: stato, strumento, o mossa (contraccolpo). */
function sourceName(source: string, t: T, lang: Lang): string {
  if (source === 'brn' || source === 'tox' || source === 'seed' || source === 'passive' || source === 'status' || source === 'drain') return t(`battle.src.${source}`);
  // Più cause insieme (Leftovers + Grassy Terrain): ognuna col suo nome
  if (source.includes(' + ')) return source.split(' + ').map(s => sourceName(s, t, lang)).join(', ');
  if (dex.items.get(source).exists) return gameName('item', source, lang);
  if (dex.abilities.get(source).exists) return gameName('ability', source, lang);
  if (source === 'Sandstorm') return t('battle.src.sand');
  const move = getMove(source);
  // Grassy Terrain (il campo, non la mossa); le altre mosse qui sono contraccolpo
  if (move?.exists) return move.id === 'grassyterrain' ? gameName('move', move.name, lang) : t('battle.src.recoil');
  return source;
}

/** Chi ferisce al contatto: Rocky Helmet (strumento) o Rough Skin / Iron Barbs (abilità), col nome della lingua. */
const touchName = (source: string, lang: Lang) => (source === 'Rocky Helmet' ? gameName('item', source, lang) : gameName('ability', source, lang));
