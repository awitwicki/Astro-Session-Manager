import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  ANALYSIS_VERSION, isCurrentAnalysis, splitAnalysis, analysisCounts,
  verdictLabel, frameMetrics, meanMetrics,
} from '../../src/lib/subAnalysis.ts'

const current = (o = {}) => ({ medianFwhm: 2, medianEccentricity: 0.4, starsDetected: 100, version: ANALYSIS_VERSION, ...o })
const legacy = (o = {}) => ({ medianFwhm: 2.5, medianEccentricity: 0.45, starsDetected: 900, ...o })

test('ANALYSIS_VERSION equals the Rust constant', () => {
  const rust = readFileSync(new URL('../../src-tauri/src/analyzer.rs', import.meta.url), 'utf8')
  const m = rust.match(/pub const ANALYSIS_VERSION: u32 = (\d+);/)
  assert.ok(m, 'ANALYSIS_VERSION not found in analyzer.rs')
  assert.equal(Number(m[1]), ANALYSIS_VERSION)
})

test('a result without a version, or with another one, is outdated', () => {
  assert.equal(isCurrentAnalysis(current()), true)
  assert.equal(isCurrentAnalysis(legacy()), false)
  assert.equal(isCurrentAnalysis(current({ version: ANALYSIS_VERSION - 1 })), false)
  assert.equal(isCurrentAnalysis(current({ version: ANALYSIS_VERSION + 1 })), false)
  assert.equal(isCurrentAnalysis(null), false)
  assert.equal(isCurrentAnalysis(undefined), false)
})

test('splitAnalysis separates current from outdated and drops nulls', () => {
  const { current: c, outdated: o } = splitAnalysis({ '/a': current(), '/b': legacy(), '/c': null })
  assert.deepEqual(Object.keys(c), ['/a'])
  assert.deepEqual(Object.keys(o), ['/b'])
})

test('analysisCounts: outdated and never-analysed subs are both pending', () => {
  const c = analysisCounts(['/a', '/b', '/c', '/d'], { '/a': current() }, { '/b': legacy(), '/c': legacy(), '/x': legacy() })
  assert.deepEqual(c.analyzed, ['/a'])
  assert.deepEqual(c.pending, ['/b', '/c', '/d'])
  assert.equal(c.outdatedCount, 2)
})

test('a frame with a verdict has a label and no metrics', () => {
  assert.equal(verdictLabel(current({ verdict: 'trailed' })), 'Trailed')
  assert.equal(verdictLabel(current({ verdict: 'defocused' })), 'Defocused')
  assert.equal(verdictLabel(current({ verdict: 'noStars' })), 'No stars')
  assert.equal(verdictLabel(current()), null)
  assert.equal(verdictLabel(undefined), null)
  assert.equal(frameMetrics(current({ verdict: 'trailed', medianFwhm: 0, medianEccentricity: 0 })), null)
  assert.deepEqual(frameMetrics(current()), { fwhm: 2, ecc: 0.4 })
  assert.equal(frameMetrics(undefined), null)
})

test('meanMetrics skips unmeasured frames instead of averaging their zeros', () => {
  const m = meanMetrics([
    current({ medianFwhm: 2, medianEccentricity: 0.4 }),
    current({ medianFwhm: 3, medianEccentricity: 0.5 }),
    current({ verdict: 'trailed', medianFwhm: 0, medianEccentricity: 0 }),
    undefined,
  ])
  assert.equal(m.fwhm, 2.5)
  assert.ok(Math.abs(m.ecc - 0.45) < 1e-12)
  assert.equal(meanMetrics([current({ verdict: 'noStars' }), undefined]), null)
})
