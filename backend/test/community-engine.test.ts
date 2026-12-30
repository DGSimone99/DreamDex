import { describe, expect, it } from 'vitest'
import { COMMUNITY_FORMATS, type TeamVote } from '../../shared/community'
import { DEFAULT_FORMAT } from '../../src/engine/format'
import { dataSource } from '../../src/engine/formats'
import { exportShowdown } from '../../src/engine/sets'
import { normalizeTeams } from '../../src/engine/tournamentTeams'
import { voteOnServer } from '../src/community/engine'
import { VOTE_VERSION } from '../src/community/version'

// I voti fatti dal sito (npm run team-votes) sugli stessi dati: il server deve dare gli stessi. Senza dati (CI) si salta
const files = import.meta.glob<unknown>('../../data/*/team{s,Votes}.json', { import: 'default', eager: true })

describe('motore del voto nel server', () => {
  for (const format of COMMUNITY_FORMATS) {
    const source = dataSource({ ...DEFAULT_FORMAT, formatId: format })
    const teams = normalizeTeams(files[`../../data/${source}/teams.json`])
    const votes = files[`../../data/${source}/teamVotes.json`] as TeamVote[] | undefined
    it.runIf(teams.length && votes)(`${format}: gli stessi voti del sito`, async () => {
      expect(await voteOnServer(exportShowdown(teams[0].team), format)).toEqual(votes![0])
      expect(await voteOnServer(exportShowdown(teams[1].team), format)).toEqual(votes![1])
    }, 60_000)
  }

  it('testo senza Pokémon: nessun voto', async () => {
    expect(await voteOnServer('', 'ou')).toBeNull()
  })
  it('la versione è un codice corto', () => {
    expect(VOTE_VERSION).toMatch(/^[0-9a-f]{16}$/)
  })
})
