import type React from 'react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { duelLog, type BreakStep } from '../../engine/breakthrough';
import type { TeamSet } from '../../engine/sets';
import { useLang, useT } from '../../i18n/react';
import { BackSprite } from '../BackSprite';
import { Icon } from '../icons';
import { MovePill } from '../MovePill';
import { hint } from '../MoveTip';
import { TypeDot } from '../PokemonName';
import { Sprite } from '../Sprite';
import { StatIcon } from '../StatIcon';
import { shotsOf, type Shot, type ShotTurn } from './battleText';
import type { Chapter } from './RouteBoard';

const pct = (hp: number) => Math.round(Math.max(0, Math.min(1, hp)) * 100);
const KO = 1e-9;
/** Le condizioni che il campo mostra (meteo e terreni), nell'ordine in cui cercarle nel diario. */
const FIELD_CONDITIONS = ['sun', 'rain', 'sand', 'snow', 'electricterrain', 'grassyterrain', 'psychicterrain', 'mistyterrain'] as const;

/**
 * La finestra dei turni di una strada (2026-12-05, utente, mockup turni.html strada 3 "Battaglia + racconto"): in alto un
 * campo di lotta basso che mostra il colpo scelto (la minaccia davanti, il tuo di spalle, le vite, il danno che salta
 * fuori), sotto ◀ ▶ e il racconto intero, un colpo per riga divise per chi entra. Toccare un colpo lo porta nel campo.
 * I colpi sono le righe della cronaca (shotsOf): gli stessi numeri del voto.
 */
export function TurnsStory({ steps, threat, threatName, setOf, anon, chapter }: {
  steps: BreakStep[]; threat: TeamSet; threatName: string; setOf: (species: string) => TeamSet | undefined; anon: boolean; chapter: Chapter;
}) {
  const t = useT();
  const lang = useLang();
  const logs = useMemo(() => steps.map(step => duelLog(step)), [steps]);
  const sets = useMemo(() => steps.map(step => setOf(step.species)), [steps, setOf]);
  const shots = useMemo(() => shotsOf(steps, logs, {
    me: steps.map(step => step.species), foe: threatName, anon: steps.map((_, i) => anon && i === 0), sets, foeSet: threat,
  }, t, lang), [steps, logs, threatName, anon, sets, threat, t, lang]);
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // Il colpo scelto resta in vista nel racconto quando ci si arriva con ◀ ▶
  useEffect(() => { list.current?.querySelector<HTMLElement>('[aria-current="true"]')?.scrollIntoView?.({ block: 'nearest' }); }, [sel]);
  if (!shots.length) return null;
  const at = Math.min(sel, shots.length - 1);
  const go = (k: number) => setSel(Math.max(0, Math.min(shots.length - 1, k)));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); go(at + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); go(at - 1); }
  };
  const nameless = (k: number) => anon && k === 0;
  const nameOf = (k: number) => (nameless(k) ? t('meta.sacrifice') : steps[k].species);
  const mon = (species: string, size: number) => <Sprite species={setOf(species)?.species ?? species} item={setOf(species)?.item} size={size} />;

  // ===== Il campo: il colpo scelto =====
  const s = shots[at];
  const prev = at > 0 ? shots[at - 1] : null;
  const foeBefore = prev ? prev.foeHp : 1;
  const meBefore = prev && prev.step === s.step ? prev.meHp : 1;
  const conditions = logs[s.step]?.conditions ?? [];
  const weather = FIELD_CONDITIONS.find(c => conditions.includes(c));
  const meSet = sets[s.step];
  // Il turno del colpo scelto (anche per i colpi dopo il primo del turno) e le velocità dei due in quel turno
  const turnOf = (i: number) => { for (let j = i; j >= 0 && shots[j].step === shots[i].step; j--) if (shots[j].turn) return shots[j].turn; return null; };
  const cur = turnOf(at);
  const speeds = cur ? { me: cur.first === 'me' ? cur.a : cur.b, foe: cur.first === 'me' ? cur.b : cur.a } : { me: logs[s.step]?.meSpeed ?? 0, foe: logs[s.step]?.foeSpeed ?? 0 };
  const speedLine = (side: 'me' | 'foe', name: string, face: React.ReactNode) => {
    const first = cur?.first === side;
    const why = first && cur && cur.why !== 'speed' ? (cur.why === 'priority' ? t('battle.chip.priority') : cur.why === 'prankster' ? t('battle.chip.prankster') : '') : '';
    return (
      <span className={`ts-spd ${side}${first ? ' first' : ''}`}>
        <StatIcon stat="spe" /><b>{Math.round(speeds[side])}</b><span className="ts-spd-mon" aria-hidden="true">{face}</span><span className="ts-spd-n">{name}</span>{why && <em>{why}</em>}
      </span>
    );
  };
  // La vita come in Champions (2026-12-05, utente, foto di Champions): piastra obliqua scura nell'angolo, il ritratto in un
  // riquadro obliquo che sporge a sinistra, il nome, la barra obliqua e sotto il numero grande. Sotto la tua, i pallini dei passi.
  const plate = (side: 'me' | 'foe', name: string, face: React.ReactNode, before: number, now: number) => (
    <div className={`ts-plate ${side}`}>
      <span className="ts-face">{face}</span>
      <span className="ts-plate-body">
        <span className="ts-hp-top">
          <b className="ts-hp-name">{name}</b>
          {side === 'me' && steps.length > 1 && (
            <span className="ts-left">{steps.map((st, k) => <i key={k} className={k === s.step ? 'on' : k < s.step && st.result === 'ko' ? 'out' : undefined} />)}</span>
          )}
        </span>
        <span className="ts-bar" aria-hidden="true">
          <i className="ghost" style={{ width: `${pct(before)}%` }} />
          <i className={`now ${tone(now)}`} style={{ width: `${pct(now)}%` }} />
        </span>
        <span className="ts-hp-n">{pct(now)}<small>%</small></span>
      </span>
    </div>
  );
  // Sopra il colpito: la mossa (o cosa l'ha colpito, come le rocce) e sotto il danno (2026-12-05, utente)
  // I colori del sito (2026-12-05, critique, utente): verde quello che fai alla minaccia (e le cure), rosso quello che subisci
  const hitTone = (hit: NonNullable<Shot['hit']>) => (hit.text.startsWith('+') || hit.side === 'foe' ? 'good' : 'bad');
  const popClass = s.hit ? `ts-pop ${hitTone(s.hit)}` : '';
  const hitMark = s.hit && (
    <span key={at} className="ts-hit">
      {s.move ? <MovePill name={s.move} size="sm" tip={false} /> : s.chip ? <span className="ts-chip">{s.chip}</span> : null}
      <span className={popClass}>{s.hit.text}</span>
      {/* Come nella storia: un danno che si fa da solo (rocce, Life Orb...) lo dice, se no sembra un colpo dato */}
      {s.hit.side === 'me' && s.actor === 'me' && <small className="ts-self">{t('battle.toSelf')}</small>}
    </span>
  );

  // ===== Il racconto =====
  // Chi muove prima nel turno: verde se tu, rosso se lei, neutro a pari velocità (come la Velocità della Matchup)
  const speedTone = (turn: ShotTurn) => (turn.why === 'speed' && turn.a === turn.b ? 'tie' : turn.first === 'me' ? 'first' : 'second');
  // Il turno di ogni colpo (per il "T1" anche sulle righe dopo la prima del turno, se cambia chi agisce)
  const actorSpecies = (shot: Shot) => (shot.actor === 'foe' ? threat.species : nameless(shot.step) ? null : sets[shot.step]?.species ?? steps[shot.step].species);
  const beat = (shot: Shot, i: number) => {
    const on = i === at;
    const sideName = shot.hit?.side === 'me' ? nameOf(shot.step) : threatName;
    const small = [shot.onlyTarget ? '' : shot.rest, ...shot.why].filter(Boolean).join(' · ');
    const hitFoe = shot.hit?.side === 'foe' && i > 0 ? shots[i - 1].foeHp : shot.hit?.side === 'foe' ? 1 : null;
    const dmgTone = shot.hit ? hitTone(shot.hit) : '';
    const who = shot.actor === 'foe' ? mon(threat.species, 40) : nameless(shot.step) ? <span className="bt-anon" aria-hidden="true">?</span> : mon(steps[shot.step].species, 40);
    return (
      <li key={i}>
        <button type="button" className={`ts-beat${on ? ' on' : ''}`} aria-current={on} onClick={() => go(i)}>
          <span className="ts-who" aria-hidden="true">{who}</span>
          <span className="ts-txt" aria-hidden="true">
            <span className="ts-line">
              {/* La regola dei nomi nel testo: grassetto Text col pallino del tipo (non più azzurro/rosa) */}
              <span className="ts-name">{actorSpecies(shot) && <TypeDot name={actorSpecies(shot)!} />}<b>{shot.who}</b></span>
              {shot.move ? <MovePill name={shot.move} size="sm" /> : shot.chip ? <span className="ts-chip">{shot.chip}</span> : null}
            </span>
            {small && <small>{small}</small>}
          </span>
          <span className={`ts-dmg ${dmgTone}`} aria-hidden="true">
            {shot.hit?.dmg && shot.hit.text === 'KO' ? <span className="ts-dmg-n">{shot.hit.dmg}</span> : null}
            {shot.hit?.text ?? ''}
            {shot.hit && shot.hit.side === 'me' && <small>{shot.actor === 'me' ? t('battle.toSelf') : t('battle.toWho', { name: sideName })}</small>}
          </span>
          {hitFoe !== null && pct(hitFoe) !== pct(shot.foeHp) && (
            <span className="ts-track" aria-hidden="true">
              <span className="ts-track-n">{threatName}</span>
              <span className="ts-bar"><i className="ghost" style={{ width: `${pct(hitFoe)}%` }} /><i className={`now ${tone(shot.foeHp)}`} style={{ width: `${pct(shot.foeHp)}%` }} /></span>
              <span className="ts-track-v">{pct(hitFoe)} → {pct(shot.foeHp)}%</span>
            </span>
          )}
          <span className="visually-hidden">{shot.turn ? `${t('battle.turnName', { n: nOf(shot.turn) })}: ` : ''}{shot.line}</span>
        </button>
      </li>
    );
  };
  // I capitoli: chi entra, come finisce (e con quanta vita, chi la chiude)
  const chapters = steps.map((step, k) => ({ k, step, rows: shots.map((shot, i) => ({ shot, i })).filter(r => r.shot.step === k) }));
  // Le pagine: per ogni passo l'entrata e poi un turno per pagina
  const pages = chapters.flatMap(({ k, rows }) => turnsOf(rows).map(g => ({ k, ...g }))).map((pg, n) => ({ ...pg, n }));
  const page = pages.find(pg => pg.rows.some(r => r.i === at)) ?? pages[0];
  // I turni di fila lungo tutta la strada, come in una lotta vera (2026-12-05, utente): T1, T2, T3… anche se cambia il membro
  const turnNo = new Map<ShotTurn, number>();
  for (const pg of pages) if (pg.turn) turnNo.set(pg.turn, turnNo.size + 1);
  const nOf = (turn: ShotTurn) => turnNo.get(turn) ?? turn.n;
  const lastMe = (k: number) => [...shots].reverse().find(x => x.step === k)?.meHp ?? steps[k].hp;
  const endOf = (k: number) => {
    const st = steps[k];
    if (st.result === 'closes' && st.hp <= 0) return t('battle.fallsWith');
    if (st.result === 'closes' || st.result === 'stops') return t('battle.left', { hp: pct(lastMe(k)) });
    return '';
  };

  return (
    <div className="ts" onKeyDown={onKey}>
      <div className="ts-field" role="group" aria-label={t('battle.field', { me: nameOf(s.step), foe: threatName })}>
        {/* Una griglia fissa (2026-12-05, utente: niente sopra i Pokémon): in alto il meteo e la piastra della minaccia, in
            mezzo il tuo che poggia sulla sua piastra e la minaccia sulla pedana col colpo sopra, in basso la tua piastra e le frecce */}
        {/* In alto a sinistra (2026-12-05, utente): il turno, il meteo e la velocità dei due; chi muove prima è acceso */}
        <div className="ts-wxc" {...(cur?.text ? hint(cur.text) : {})}>
          <span className="ts-turnc-h"><b>{cur ? t('battle.turnName', { n: nOf(cur) }) : <><span className="ts-long">{t('battle.entryGroup')}</span><span className="ts-short">{t('battle.entryShort')}</span></>}</b>{weather && <span className={`ts-wx wx-${weather}`}>{t(`battle.wx.${weather}`)}</span>}</span>
          {speedLine('me', nameOf(s.step), nameless(s.step) ? null : mon(steps[s.step].species, 24))}
          {speedLine('foe', threatName, mon(threat.species, 24))}
        </div>
        <span className="ts-pfoe" aria-hidden="true">{plate('foe', threatName, mon(threat.species, 40), foeBefore, s.foeHp)}</span>
        <span className={`ts-mon ts-me${s.meHp <= KO ? ' down' : ''}`} aria-hidden="true">
          <span className="ts-img">
            {nameless(s.step) ? <span className="bt-anon ts-anon">?</span> : <BackSprite species={meSet?.species ?? steps[s.step].species} item={meSet?.item} size={150} />}
            {s.hit?.side === 'me' && hitMark}
          </span>
        </span>
        <span className={`ts-mon ts-foe${s.foeHp <= KO ? ' down' : ''}`} aria-hidden="true">
          <span className="ts-img">
            {mon(threat.species, 104)}
            {s.hit?.side === 'foe' && hitMark}
          </span>
        </span>
        <span className="ts-pme" aria-hidden="true">{plate('me', nameOf(s.step), nameless(s.step) ? <span className="bt-anon">?</span> : mon(steps[s.step].species, 40), meBefore, s.meHp)}</span>
        {/* Al posto delle mosse di Champions: le frecce per andare avanti e indietro tra i colpi */}
        <div className="ts-ctl">
          <button type="button" className="ts-arrow" aria-label={t('battle.shotPrev')} disabled={at === 0} onClick={() => go(at - 1)}><Icon name="prev" /></button>
          <span className="ts-where">
            {/* Una sola unità (2026-12-05, critique 2): i pallini e la scritta contano i colpi del turno aperto, come le linguette sotto */}
            <span className="ts-dots" aria-hidden="true">{page.rows.map(({ i }) => <i key={i} className={i === at ? 'on' : i < at ? 'past' : undefined} />)}</span>
            <span aria-live="polite">{page.turn
              ? t('battle.shotInTurn', { turn: nOf(page.turn), n: page.rows.findIndex(r => r.i === at) + 1, of: page.rows.length })
              : t('battle.shotInEntry', { n: page.rows.findIndex(r => r.i === at) + 1, of: page.rows.length })}</span>
          </span>
          <button type="button" className="ts-arrow" aria-label={t('battle.shotNext')} disabled={at === shots.length - 1} onClick={() => go(at + 1)}><Icon name="next" /></button>
        </div>
      </div>
      {/* Il racconto a pagine, una per turno (2026-12-05, utente): si vede il turno del colpo scelto; le linguette sopra
          portano al primo colpo di ogni turno */}
      <nav className="ts-pages" aria-label={t('battle.shots')}>
        {chapters.map(({ k }) => (
          <span key={k} className="ts-pg-step">
            <span className="ts-pg-who" aria-hidden="true">{nameless(k) ? <span className="bt-anon">?</span> : mon(steps[k].species, 28)}</span>
            {/* Come le sottoschede del sito (.area-subs): segmenti neutri, quello aperto chiaro col filo azzurro sotto */}
            <span className="ts-seg">
              {pages.filter(pg => pg.k === k).map(pg => (
                <button key={pg.n} type="button" aria-current={pg.n === page.n ? 'step' : undefined} className={`ts-pg${pg.n === page.n ? ' on' : ''}`} onClick={() => go(pg.rows[0].i)}>
                  {pg.turn ? t('battle.turn', { n: nOf(pg.turn) }) : t('battle.entryShort')}
                </button>
              ))}
            </span>
          </span>
        ))}
      </nav>
      <div ref={list} className="ts-story">
        <div className="ts-ch-head">
          <span className="ts-ch-n">{page.k + 1}</span>
          <b>{nameOf(page.k)}</b>
          <span className={`ts-ch-out r-${steps[page.k].result}`}>{t(`meta.result.${steps[page.k].result}`)}</span>
          {chapter(page.k).tag?.(null)}
          <span className="ts-ch-rule" aria-hidden="true" />
          {endOf(page.k) && <span className="ts-ch-end">{endOf(page.k)}</span>}
        </div>
        <div className={`ts-turnbox${page.turn ? '' : ' entry'}`}>
          {/* L'entrata la dice già l'angolo del campo: qui la testata solo per i turni, col perché muove prima */}
          {page.turn && (
            <div className="ts-turn-head">
              <b>{t('battle.turnName', { n: nOf(page.turn) })}</b>
              {page.turn.text && <span className={`ts-turn-why ${speedTone(page.turn)}`}><StatIcon stat="spe" />{page.turn.text}</span>}
            </div>
          )}
          <ol className="ts-beats">{page.rows.map(({ shot, i }) => beat(shot, i))}</ol>
        </div>
      </div>
    </div>
  );
}

/** I colpi di un passo divisi per turno: prima l'entrata (rocce, prima del turno 1), poi un gruppo per turno. */
function turnsOf<R extends { shot: Shot }>(rows: R[]): { turn: ShotTurn | null; rows: R[] }[] {
  const groups: { turn: ShotTurn | null; rows: R[] }[] = [];
  for (const row of rows) {
    if (row.shot.turn || !groups.length) groups.push({ turn: row.shot.turn, rows: [row] });
    else groups[groups.length - 1].rows.push(row);
  }
  return groups;
}

const tone = (hp: number) => (pct(hp) >= 60 ? 'hi' : pct(hp) >= 30 ? 'mid' : 'lo');
