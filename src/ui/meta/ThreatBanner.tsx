import type { CSSProperties, ReactNode } from 'react';
import type { BreakRow } from '../../engine/breakthrough';
import { battleSpecies, getSpecies } from '../../engine/dex';
import { useT } from '../../i18n/react';
import { Icon } from '../icons';
import { TypeChip, typeColor } from '../Sprite';

/**
 * La testata della minaccia nella scheda Matchup (singolo e doppio): la piastra coi colori dei tipi, il nome, il
 * riassunto, il voto e "Chi la ferma?". Nel foglio il riassunto e il pulsante vanno in una riga sotto. `sum` riceve la
 * classe del suo posto (rc-sum in testata, rc-psum nel foglio).
 */
export function ThreatBanner({ row, lead, score, level, levelTone, sum, stop, back, sheet }: {
  row: BreakRow;
  lead: ReactNode;
  score: ReactNode;
  level: string;
  levelTone: string;
  sum: (cls: string) => ReactNode;
  stop?: () => void;
  back?: { line: string };
  sheet: boolean;
}) {
  const t = useT();
  const typeList = battleSpecies(row.set)?.types ?? [];
  // Doppio (2026-12-26, utente): la minaccia e il compagno, ognuno coi suoi tipi; la piastra ha un colore di ciascuno
  const partner = row.pair?.partner;
  const mateTypes = partner ? getSpecies(partner)?.types ?? [] : [];
  const chips = (list: readonly string[]) => <span className="rc-types">{list.map(type => <TypeChip key={type} type={type} />)}</span>;
  const duo = partner && <><span className="rc-mate"><span className="rc-name">{row.species}</span>{chips(typeList)}</span>{' '}<span className="rc-mate"><span className="rc-name">{partner}</span>{chips(mateTypes)}</span></>;
  const plate = { '--t1': typeColor(typeList[0] ?? ''), '--t2': typeColor((partner ? mateTypes[0] : typeList[1]) ?? typeList[0] ?? '') } as CSSProperties;
  const stopBtn = stop && <button type="button" className="ma-stop" onClick={stop}>{t('meta.stop')}</button>;
  return (
    <>
      {back && <p className="ma-back-line" role="status"><Icon name="check" />{back.line}</p>}
      <div className="rc-banner">
        <div className="rc-plate" style={plate}>{lead}<span className="rc-vs" aria-hidden="true">VS</span></div>
        <div className="rc-id">
          {/* Nel foglio il nome è già il titolo (nascosto) del foglio: qui solo per gli occhi, niente titolo saltato */}
          {partner ? (sheet ? <div className="rc-duo" aria-hidden="true">{duo}</div> : <h5 className="rc-duo">{duo}</h5>)
            : sheet ? <p className="rc-name" aria-hidden="true">{row.species}</p> : <h5 className="rc-name">{row.species}</h5>}
          {!partner && chips(typeList)}
        </div>
        {!sheet && sum('rc-sum')}
        <div className="rc-grade">{score}<span className={`rc-level tone-${levelTone}`}>{level}</span></div>
        {!sheet && stopBtn}
      </div>
      {sheet && <div className="rc-pline">{sum('rc-psum')}{stopBtn}</div>}
    </>
  );
}
