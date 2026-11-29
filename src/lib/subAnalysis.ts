// Sub-frame analysis results: which cached ones still count, and the frame
// figures the views show. Pure — no React, no Tauri.

import type { SubAnalysisResult } from '../types'

/** Version of the numbers a result carries; equals `ANALYSIS_VERSION` in
 *  `src-tauri/src/analyzer.rs` (a test compares the two). Results stored with
 *  another version, or with none (the first analyzer), were measured
 *  differently and are not comparable with fresh ones. */
export const ANALYSIS_VERSION = 2

export type AnalysisMap = Record<string, SubAnalysisResult>

export function isCurrentAnalysis(a: SubAnalysisResult | null | undefined): a is SubAnalysisResult {
  return a != null && a.version === ANALYSIS_VERSION
}

/** Split results into the ones measured by the current analysis and the
 *  outdated ones, which are kept only so the app can ask for a reanalysis. */
export function splitAnalysis(data: AnalysisMap): { current: AnalysisMap; outdated: AnalysisMap } {
  const current: AnalysisMap = {}
  const outdated: AnalysisMap = {}
  for (const [path, a] of Object.entries(data)) {
    if (isCurrentAnalysis(a)) current[path] = a
    else if (a != null) outdated[path] = a
  }
  return { current, outdated }
}

export interface AnalysisCounts {
  /** Measured by the current analysis. */
  analyzed: string[]
  /** Everything "Analyze" should measure: never analysed, or outdated. */
  pending: string[]
  /** How many of `pending` have an outdated result. */
  outdatedCount: number
}

export function analysisCounts(paths: string[], current: AnalysisMap, outdated: AnalysisMap): AnalysisCounts {
  const analyzed: string[] = []
  const pending: string[] = []
  let outdatedCount = 0
  for (const p of paths) {
    if (current[p]) {
      analyzed.push(p)
    } else {
      pending.push(p)
      if (outdated[p]) outdatedCount++
    }
  }
  return { analyzed, pending, outdatedCount }
}

const VERDICT_LABELS: Record<NonNullable<SubAnalysisResult['verdict']>, string> = {
  trailed: 'Trailed',
  defocused: 'Defocused',
  noStars: 'No stars',
}

/** Why a frame has no FWHM / eccentricity, or null when it was measured. */
export function verdictLabel(a: SubAnalysisResult | null | undefined): string | null {
  return a?.verdict ? VERDICT_LABELS[a.verdict] ?? null : null
}

/** The frame's FWHM and eccentricity, or null for a frame the analysis could
 *  not measure (its medians are stored as 0 and must not be averaged). */
export function frameMetrics(a: SubAnalysisResult | null | undefined): { fwhm: number; ecc: number } | null {
  if (!a || a.verdict) return null
  return { fwhm: a.medianFwhm, ecc: a.medianEccentricity }
}

/** Mean FWHM and eccentricity over the measured frames; null when none. */
export function meanMetrics(results: (SubAnalysisResult | null | undefined)[]): { fwhm: number; ecc: number } | null {
  let n = 0
  let fwhm = 0
  let ecc = 0
  for (const a of results) {
    const m = frameMetrics(a)
    if (!m) continue
    n++
    fwhm += m.fwhm
    ecc += m.ecc
  }
  return n === 0 ? null : { fwhm: fwhm / n, ecc: ecc / n }
}
