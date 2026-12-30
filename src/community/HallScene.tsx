import { Fragment, type CSSProperties } from 'react';
import { HALL_PLACES } from '../../shared/community';
import { battleName, battleSpecies } from '../engine/dex';
import { monKey } from '../engine/monKey';
import type { TeamSet } from '../engine/sets';
import { useT } from '../i18n/react';
import { Sprite, typePair } from '../ui/Sprite';
import type { MonProps } from './SetTip';

/** I posti usati secondo quanti sono: con meno di sei restano vuoti i più lontani. In giro da chi sta al centro verso destra. */
const RINGS = [[], [0], [0, 1], [0, 1, 5], [0, 1, 2, 5], [0, 1, 2, 4, 5], [0, 1, 2, 3, 4, 5]];

/** Il colore della luce sul palco: quello di chi sta al centro. */
export const hallLight = (set: TeamSet | undefined): CSSProperties => typePair(set ? battleSpecies(set)?.types : undefined);

/** La Sala d'Onore: il team in prospettiva, `centre` = chi sta davanti; gli altri seguono in cerchio. `mon`: ogni Pokémon è un pulsante; `found`: i Pokémon cercati (chiavi di `monKey`), sotto la luce dall'alto delle carte Pedana. */
export function HallScene({ team, centre, mon, found }: { team: TeamSet[]; centre: number; mon?: MonProps; found?: string[] }) {
  const t = useT();
  const shown = team.slice(0, HALL_PLACES.length);
  const ring = RINGS[shown.length];
  return (
    <div className="hall" role={mon ? 'group' : 'img'} style={hallLight(shown[centre])}
      aria-label={t('community.hall', { names: shown.map(battleName).join(', ') })}>
      {shown.map((set, i) => {
        const index = ring[(i - centre + shown.length) % shown.length];
        const place = HALL_PLACES[index];
        const lit = !!found?.includes(monKey(set));
        const spot = {
          className: `hall-mon${lit ? ' found' : ''}`, 'data-place': index, children: <Sprite species={set.species} item={set.item} size={96} />,
          style: { '--x': place.x, '--b': place.bottom, '--s': place.size, '--shade': place.shade, zIndex: Math.round(place.size * 100) } as CSSProperties,
        };
        return (
          <Fragment key={i}>
            {lit && (
              <span className="hall-spot beam-on" data-place={index} aria-hidden="true" style={{ ...hallLight(set), '--x': place.x, '--b': place.bottom, '--s': place.size } as CSSProperties}>
                <span className="pedana-beam" /><span className="pedana-disc" />
              </span>
            )}
            {mon ? <button {...mon(set, i)} {...spot} /> : <span {...spot} />}
          </Fragment>
        );
      })}
    </div>
  );
}
