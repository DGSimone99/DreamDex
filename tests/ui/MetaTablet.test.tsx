import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AreaContext } from '../../src/ui/AreaDetail';
import type { TeamRating } from '../../src/engine/rating';
import { MetaView } from '../../src/ui/meta/MetaView';
import { FLIP_TABLES_QUERY, TABLET_SIDE_QUERY } from '../../src/ui/useMediaQuery';
import { renderIt } from '../helpers/italian';

const threat = (species: string, score: number) =>
  ({ species, score, lost: 1, steps: [], set: { species, item: '', moves: [] }, weight: 1, front: [], routes: [] });
const rating = { breakthrough: { value: 50, rows: [threat('Great Tusk', 20), threat('Kingambit', 40)] }, penalty: { items: [] }, overall: 70 } as unknown as TeamRating;
const ctx = { team: [], analysis: {} } as unknown as AreaContext;

describe('Matchup sul tablet (2026-12-04, utente: "renderei telefono e tablet simili")', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tablet in orizzontale (team in colonna): solo la lista, il dettaglio nel foglio come sul telefono', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === FLIP_TABLES_QUERY || query === TABLET_SIDE_QUERY, media: query, addEventListener() {}, removeEventListener() {} }));
    renderIt(<MetaView rating={rating} ctx={ctx} />);
    expect(document.querySelector('.ma-list-narrow')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Great Tusk' })).toBeNull();
  });
});
