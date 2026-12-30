import { describe, expect, it } from 'vitest';
import { forgetWork } from '../../src/engine/memory';
import { teamVote, votingData } from '../../src/engine/teamVote';
import { fixtureData } from '../fixtures/data';
import { SAMPLE_TEAMS } from '../fixtures/sampleTeams';

describe('forgetWork: il server si libera dopo ogni voto', () => {
  it.each(['ou', 'gen9doublesou'] as const)('%s: i voti dopo aver dimenticato sono gli stessi', formatId => {
    const vote = (i: number) => teamVote(SAMPLE_TEAMS[i].team, votingData(fixtureData, formatId));
    const kept = [vote(0), vote(1), vote(0)];
    const fresh = [0, 1, 0].map(i => { forgetWork(); return vote(i); });
    expect(fresh).toEqual(kept);
    expect(kept[0]).not.toBeNull();
  });
});
