import { describe, expect, it } from 'vitest'
import { DEFAULT_FORMAT, type FormatId } from '../../src/engine/format'
import { dataSource } from '../../src/engine/formats'
import { computeGains, type GainJob } from '../../src/engine/teamGain'
import { engineReady, sourceData } from '../src/calc/engine'
import fixture from './fixtures/gains.json'

// I voti di riferimento valgono per la versione del calcolo con cui sono stati fatti (stessi dati): con dati nuovi si
// saltano finché non si rifanno (npm run fixture:gains nella cartella principale)
const current = fixture.version === __CALC_VERSION__

describe.runIf(current)('motore nel server', () => {
  it.each(fixture.cases as { formatId: FormatId; jobs: GainJob[]; values: unknown[] }[])('%#: stessi voti del sito ($formatId)', async ({ formatId, jobs, values }) => {
    await engineReady()
    const data = { ...(await sourceData(dataSource({ ...DEFAULT_FORMAT, formatId }))), formatId }
    const t = performance.now()
    const result = computeGains(jobs, data, 'it', undefined)
    console.log('SERVER', formatId, jobs.length, 'voti', Math.round(performance.now() - t), 'ms')
    expect(JSON.parse(JSON.stringify(result))).toEqual(values)
  }, 120_000)
})
