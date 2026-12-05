import { useId, type CSSProperties, type KeyboardEvent } from 'react';
import type { BreakRow } from '../../engine/breakthrough';
import { useT } from '../../i18n/react';
import { countClass } from '../CardsLegend';
import { FloatTip, goText, HiddenText, TipGo, useFloatAnchor } from '../FloatTip';
import { pieceSize } from '../offense/KoBadges';
import { Sprite } from '../Sprite';
import { TipGlyph, TipHead, TipSec } from '../TipHead';

/** Un pezzo della barra: le minacce che ci stanno (dalla peggiore), il nome e la classe del colore. */
export interface MetaPiece {
  key: string;
  /** La classe del colore (mg-counter, mg-easy…). */
  cls: string;
  tag: string;
  threats: BreakRow[];
  /** Resta anche a zero, tratteggiato ("Senza risposta" del team: è la cosa da controllare). */
  keep?: boolean;
  /** Il colore del tooltip. */
  tone: string;
}

/**
 * La barra a pezzi della Generale di Meta, sorella di quelle dell'Offesa e della Difesa (KoBadges, HoldBars): stessi pezzi
 * `.kob`, stessa misura (pieceSize), stesso conto "n/N" a destra. Passando su un pezzo il tooltip mostra le minacce col
 * loro punteggio; il clic apre "Matchup" sulla peggiore del pezzo (`onPick`). `rest`: il pezzo grigio "—" in fondo
 * (le minacce a cui il membro non risponde). `alarm` (la riga del team): il conto coi colori dei conti del team.
 */
export function MetaBars({ pieces, rest = 0, n, total, who, mon, of, alarm = false, onPick, pickPlace }: {
  pieces: MetaPiece[]; rest?: number; n: number; total: number; who: string; mon?: string; of: string; alarm?: boolean;
  onPick?: (piece: MetaPiece) => void; pickPlace?: string;
}) {
  const t = useT();
  const tip = useFloatAnchor<string>();
  const id = useId();
  const open = pieces.find(p => p.key === tip.anchor?.key);
  const go = onPick && pickPlace ? goText(t, pickPlace) : '';
  const lead = mon ? { sprite: mon } : { lead: <TipGlyph icon="shield" /> };
  const pick = (p: MetaPiece) => { tip.close(); onPick?.(p); };
  return (
    <span className="kob-line mg-line">
      <span className="kob-row">
        {pieces.map(p => {
          const count = p.threats.length;
          if (!count && !p.keep) return null;
          const live = count > 0;
          const names = p.threats.map(r => r.species).join(', ');
          return (
            <span key={p.key} className={`kob mg ${p.cls}${live ? '' : ' zero'}${live && onPick ? ' pick' : ''}`} style={pieceSize(count)}
              data-nav="" {...(live ? tip.bind(p.key) : {})} aria-describedby={live ? `${id}-${p.key}` : undefined}
              {...(live && onPick ? { role: 'button', onClick: () => pick(p), onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(p); } } } : { role: 'img' })}
              aria-label={`${p.tag} ${count}`}>
              <em aria-hidden="true">{p.tag}</em>
              <span className="kob-num"><b>{count}</b></span>
              {live && <HiddenText id={`${id}-${p.key}`}>{go ? `${names}. ${go}` : names}</HiddenText>}
            </span>
          );
        })}
        {rest > 0 && (
          <span className="kob rest" style={pieceSize(rest)} aria-hidden="true"><em /><span className="kob-num"><b>—</b></span></span>
        )}
        {open && tip.anchor && (
          <FloatTip rect={tip.anchor.rect} tone={open.tone} className="kot mg-tip">
            <TipHead {...lead} title={who} sub={open.tag} num={<>{open.threats.length}<small>/{total}</small></>} qualifier={of} />
            <TipSec>
              <div className="kot-list mons mg-tip-list">
                {open.threats.map(r => (
                  <span key={r.species} className="mg-tip-mon" data-species={r.species} title={r.species}>
                    <Sprite species={r.set.species} item={r.set.item} size={40} />
                    <b>{Math.round(r.score)}</b>
                  </span>
                ))}
              </div>
            </TipSec>
            {go && <TipGo place={pickPlace!} />}
          </FloatTip>
        )}
      </span>
      <span className={`kob-count${alarm ? ` ${countClass(n, total)}` : ''}`} style={{ '--r': total ? n / total : 0 } as CSSProperties} role="img"
        aria-label={t('meta.gen.countAria', { n, total })}>
        <span className="kob-count-num" aria-hidden="true"><b>{n}</b><small>/{total}</small></span>
        <span className="kob-count-line" aria-hidden="true" />
      </span>
    </span>
  );
}
