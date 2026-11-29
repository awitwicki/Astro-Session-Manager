import { create } from 'zustand'
import type { FitsHeader, Project, MastersLibrary, SubAnalysisResult } from '../types'
import type { PlannerTarget } from '../types/planner'
import type { MinorBody } from '../lib/mpc'
import type { HorizonProfile } from '../lib/horizon'
import { isDslrFile } from '../lib/dslrUtils'
import { DEFAULT_DASHBOARD_SORT, type DashboardSort, type ProjectOpenedMap } from '../lib/dashboardSort'
import { isMasterFlat, matchDarkFlats, matchMasters } from '../lib/calibration'
import { applySharedFlats } from '../lib/sharedFlats'
import { splitAnalysis } from '../lib/subAnalysis'
import {
  EMPTY_BATCH, batchEnqueued, batchFinished,
  type AnalyzeProgress, type ImportBatch, type ScanProgress,
} from '../lib/operations'

export interface ScanResultRaw {
  rootPath: string
  projects: ProjectScanNode[]
  projectHeaders: Record<string, Record<string, unknown>>
  scanDurationMs: number
}

interface ProjectScanNode {
  name: string
  path: string
  filters: FilterScanNode[]
  totalSizeBytes: number
  hasNotes: boolean
}

interface FilterScanNode {
  name: string
  path: string
  sessions: SessionScanNode[]
  otherFiles?: { name: string; path: string; sizeBytes: number; isDir: boolean }[]
  totalSizeBytes: number
  hasNotes: boolean
}

interface SessionScanNode {
  date: string
  path: string
  lights: FitsFileRef[]
  flats: FitsFileRef[]
  darks: FitsFileRef[]
  biases: FitsFileRef[]
  totalSizeBytes: number
  hasNotes: boolean
}

interface FitsFileRef {
  filename: string
  path: string
  sizeBytes: number
  modifiedAt: string
}

function simpleGlobMatch(text: string, pattern: string): boolean {
  let ti = 0, pi = 0, starPi = -1, starTi = 0
  while (ti < text.length) {
    if (pi < pattern.length && (pattern[pi] === '?' || pattern[pi] === text[ti])) {
      ti++; pi++
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starPi = pi; starTi = ti; pi++
    } else if (starPi !== -1) {
      pi = starPi + 1; starTi++; ti = starTi
    } else {
      return false
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi++
  return pi === pattern.length
}

function matchesExcludePattern(name: string, patterns: string[]): boolean {
  if (patterns.length === 0) return false
  const lower = name.toLowerCase()
  return patterns.some((p) => simpleGlobMatch(lower, p.toLowerCase()))
}

function parseExcludePatterns(text: string): string[] {
  return text.split('\n')
    .map((l) => l.trim().replace(/[/\\]+$/, ''))
    .filter((l) => l.length > 0 && !l.startsWith('#'))
}

function filterByPatterns(projects: Project[], patterns: string[]): Project[] {
  if (patterns.length === 0) return projects
  return projects
    .filter((p) => !matchesExcludePattern(p.name, patterns))
    .map((p) => ({
      ...p,
      filters: p.filters
        .filter((f) => !matchesExcludePattern(f.name, patterns))
        .map((f) => ({
          ...f,
          sessions: f.sessions.filter((s) => !matchesExcludePattern(s.date, patterns))
        }))
    }))
}

function applyCalibration(projects: Project[], mastersLibrary: MastersLibrary | null, tempTolerance: number): Project[] {
  if (!mastersLibrary) return projects

  return projects.map((p) => ({
    ...p,
    filters: p.filters.map((f) => ({
      ...f,
      sessions: f.sessions.map((s) => {
        if (s.lights.length === 0) return s
        // Skip calibration for DSLR sessions
        if (isDslrFile(s.lights[0].filename)) return s

        const match = matchMasters(s.lights[0].header, mastersLibrary, tempTolerance)
        if (!match) return s

        const rawFlats = s.flats.filter((f) => !isMasterFlat(f.filename))
        const darkFlats = matchDarkFlats(rawFlats[0]?.header, s.lights[0].header, mastersLibrary, tempTolerance)

        return {
          ...s,
          calibration: {
            darksMatched: match.darks.length > 0,
            darkGroupName: match.darks[0]?.filename,
            darkCount: match.darks.length,
            biasCount: match.biases.length,
            darkFlatMatched: (darkFlats?.length ?? 0) > 0,
            darkFlatName: darkFlats?.[0]?.filename,
            rawFlatCount: rawFlats.length,
            flatsAvailable: s.flats.length > 0,
            flatCount: s.flats.length
          }
        }
      })
    }))
  }))
}

/** Masters matching then shared-flat resolution. Shared flats are resolved
 *  across every project, so this runs over the whole list, never one project. */
function rebuild(projects: Project[], mastersLibrary: MastersLibrary | null, tempTolerance: number): Project[] {
  return applySharedFlats(applyCalibration(projects, mastersLibrary, tempTolerance))
}

function buildProjects(scan: ScanResultRaw, mastersLibrary: MastersLibrary | null, tempTolerance: number): Project[] {
  const projects = scan.projects.map((p) => {
    let totalIntegration = 0
    let totalLights = 0
    let totalFlats = 0
    let lastDate: string | null = null

    const filters = p.filters.map((f) => {
      let filterIntegration = 0
      let filterLights = 0

      const sessions = f.sessions.map((s) => {
        const sessionLights = s.lights.length
        filterLights += sessionLights

        // Try to get exposure time from header
        let exptime = 0
        if (s.lights.length > 0) {
          const firstLightPath = s.lights[0].path
          const header = scan.projectHeaders[firstLightPath]
          if (header && typeof header.exptime === 'number') {
            exptime = header.exptime
          }
        }

        const integrationSeconds = exptime * sessionLights
        filterIntegration += integrationSeconds

        // Compute date range from light file modification dates
        let minDate: string | null = null
        let maxDate: string | null = null
        for (const light of s.lights) {
          if (light.modifiedAt) {
            const dateStr = light.modifiedAt.slice(0, 10)
            if (!minDate || dateStr < minDate) minDate = dateStr
            if (!maxDate || dateStr > maxDate) maxDate = dateStr
            if (!lastDate || dateStr > lastDate) {
              lastDate = dateStr
            }
          }
        }

        let subsDateRange: string | null = null
        if (minDate && maxDate) {
          subsDateRange = minDate === maxDate ? minDate : `${minDate} — ${maxDate}`
        }

        return {
          date: s.date,
          path: s.path,
          lights: s.lights.map((l) => ({
            filename: l.filename,
            path: l.path,
            sizeBytes: l.sizeBytes,
            header: scan.projectHeaders[l.path] as unknown as Project['filters'][0]['sessions'][0]['lights'][0]['header']
          })),
          flats: s.flats.map((fl) => ({
            filename: fl.filename,
            path: fl.path,
            sizeBytes: fl.sizeBytes,
            header: scan.projectHeaders[fl.path] as unknown as FitsHeader | undefined
          })),
          darks: s.darks.map((d) => ({
            filename: d.filename,
            path: d.path,
            sizeBytes: d.sizeBytes
          })),
          biases: s.biases.map((b) => ({
            filename: b.filename,
            path: b.path,
            sizeBytes: b.sizeBytes
          })),
          integrationSeconds,
          totalSizeBytes: s.totalSizeBytes,
          calibration: {
            darksMatched: false,
            flatsAvailable: s.flats.length > 0,
            flatCount: s.flats.length
          },
          hasNotes: s.hasNotes,
          subsDateRange
        }
      })

      totalIntegration += filterIntegration
      totalLights += filterLights
      totalFlats += sessions.reduce((sum, s) => sum + s.flats.length, 0)

      return {
        name: f.name,
        path: f.path,
        sessions,
        otherFiles: (f.otherFiles ?? []).map((o: { name: string; path: string; sizeBytes: number; isDir: boolean }) => ({
          name: o.name,
          path: o.path,
          sizeBytes: o.sizeBytes,
          isDir: o.isDir,
        })),
        totalIntegrationSeconds: filterIntegration,
        totalLightFrames: filterLights,
        totalSizeBytes: f.totalSizeBytes,
        hasNotes: f.hasNotes
      }
    })

    return {
      name: p.name,
      path: p.path,
      filters,
      totalIntegrationSeconds: totalIntegration,
      totalLightFrames: totalLights,
      totalFlatFrames: totalFlats,
      totalSizeBytes: p.totalSizeBytes,
      lastCaptureDate: lastDate,
      hasNotes: p.hasNotes
    }
  })

  return applyCalibration(projects, mastersLibrary, tempTolerance)
}

export interface ImportJob {
  id: string
  files: string[]
  targetDir: string
  label: string
  status: 'queued' | 'active' | 'done' | 'cancelled' | 'error'
  current: number
  total: number
  filename: string
  error?: string
}

export interface ConverterFile {
  path: string
  filename: string
  format: 'CR2' | 'CR3' | 'ARW'
  sizeBytes: number
  status: 'pending' | 'converting' | 'done' | 'skipped' | 'error'
  error?: string
}

export interface PreviewQueueState {
  // Navigation-window prefetch (selected frame ±3).
  completed: number
  total: number
  active: boolean
  // "Cache all previews" sweep — runs behind the window, survives navigation.
  bulkCompleted: number
  bulkTotal: number
  bulkActive: boolean
}

interface AppState {
  rootFolder: string | null
  projects: Project[]
  mastersLibrary: MastersLibrary | null
  isScanning: boolean
  scanError: string | null
  excludePatternsText: string
  theme: 'dark' | 'light'
  darkTempTolerance: number
  dashboardViewMode: 'grid' | 'table'
  dashboardSort: DashboardSort
  projectLastOpened: ProjectOpenedMap
  importQueue: ImportJob[]
  importNotice: string | null
  importBatch: ImportBatch
  scanProgress: ScanProgress | null
  analyzeProgress: AnalyzeProgress | null
  /** Results of the current analysis version only; every view reads these. */
  subAnalysis: Record<string, SubAnalysisResult>
  /** Results of an earlier analysis: never shown, kept so the app can ask
   *  for those subs to be analysed again. */
  outdatedSubAnalysis: Record<string, SubAnalysisResult>
  isAnalyzing: boolean
  previewQueue: PreviewQueueState
  weatherLat: number | null
  weatherLon: number | null
  weatherShowMap: boolean
  plannerTargets: PlannerTarget[]
  plannerHydrated: boolean
  minorBodies: {
    comets: MinorBody[]
    asteroids: MinorBody[]
    updatedAt: { comets: number | null; asteroids: number | null }
    hydrated: boolean
  }
  horizonProfile: HorizonProfile | null
  // Session-only (not persisted): previews Planner/SkyMap as if no custom
  // horizon were set, without touching the saved profile.
  flatHorizonPreview: boolean

  setRootFolder: (path: string | null) => void
  setDashboardViewMode: (mode: 'grid' | 'table') => void
  setDashboardSort: (sort: DashboardSort) => void
  setProjectLastOpened: (map: ProjectOpenedMap) => void
  setDarkTempTolerance: (val: number) => void
  setScanResult: (raw: ScanResultRaw) => void
  setScanning: (v: boolean) => void
  setScanError: (err: string | null) => void
  setMastersLibrary: (lib: MastersLibrary) => void
  setTheme: (theme: 'dark' | 'light') => void
  updateCalibration: (projectName: string, filterName: string, date: string, calibration: Project['filters'][0]['sessions'][0]['calibration']) => void
  removeLight: (filePath: string) => void
  removeProject: (projectPath: string) => void
  enqueueImport: (job: { files: string[]; targetDir: string; label: string }) => void
  cancelImport: (id: string) => void
  cancelAllQueuedImports: () => void
  setScanProgress: (p: ScanProgress) => void
  setAnalyzeProgress: (p: AnalyzeProgress) => void
  updateImportProgress: (current: number, total: number, filename: string) => void
  completeImport: () => void
  failImport: (error: string) => void
  setImportNotice: (msg: string | null) => void
  mergeProjectScan: (raw: ScanResultRaw) => void
  applyExcludePatterns: (patternsText: string) => void
  setSubAnalysis: (data: Record<string, SubAnalysisResult>) => void
  removeSubAnalysis: (paths: string[]) => void
  setAnalyzing: (v: boolean) => void
  setPreviewQueueState: (state: PreviewQueueState) => void
  setWeatherLocation: (lat: number | null, lon: number | null) => void
  setWeatherShowMap: (v: boolean) => void
  setPlannerTargets: (targets: PlannerTarget[]) => void
  setMinorBodies: (kind: 'comets' | 'asteroids', bodies: MinorBody[], updatedAt: number | null) => void
  addPlannerTarget: (target: PlannerTarget) => void
  removePlannerTarget: (id: string) => void
  updatePlannerTarget: (id: string, patch: Partial<Omit<PlannerTarget, 'id'>>) => void
  setHorizonProfile: (profile: HorizonProfile | null) => void
  setFlatHorizonPreview: (v: boolean) => void

  // Converter
  converterFiles: ConverterFile[]
  converterOutputPath: string | null
  isConverting: boolean

  addConverterFiles: (files: ConverterFile[]) => void
  removeConverterFile: (path: string) => void
  clearConverterFiles: () => void
  setConverterOutputPath: (path: string | null) => void
  setConverterFileStatus: (path: string, status: ConverterFile['status'], error?: string) => void
  setIsConverting: (v: boolean) => void
}

export const useAppStore = create<AppState>((set) => ({
  rootFolder: null,
  projects: [],
  mastersLibrary: null,
  isScanning: false,
  scanError: null,
  excludePatternsText: '',
  theme: 'dark',

  dashboardViewMode: 'grid',
  dashboardSort: DEFAULT_DASHBOARD_SORT,
  projectLastOpened: {},
  darkTempTolerance: 2,
  importQueue: [],
  importNotice: null,
  importBatch: EMPTY_BATCH,
  scanProgress: null,
  analyzeProgress: null,
  subAnalysis: {},
  outdatedSubAnalysis: {},
  isAnalyzing: false,
  previewQueue: { completed: 0, total: 0, active: false, bulkCompleted: 0, bulkTotal: 0, bulkActive: false },
  weatherLat: null,
  weatherLon: null,
  weatherShowMap: false,
  plannerTargets: [],
  plannerHydrated: false,
  minorBodies: { comets: [], asteroids: [], updatedAt: { comets: null, asteroids: null }, hydrated: false },
  horizonProfile: null,
  flatHorizonPreview: false,

  setRootFolder: (path) => set({ rootFolder: path }),

  setDashboardViewMode: (mode) => set({ dashboardViewMode: mode }),

  setDashboardSort: (sort) => set({ dashboardSort: sort }),

  setProjectLastOpened: (map) => set({ projectLastOpened: map }),

  setDarkTempTolerance: (val) => set((state) => ({
    darkTempTolerance: val,
    projects: rebuild(state.projects, state.mastersLibrary, val)
  })),

  setScanResult: (raw) => set((state) => ({
    projects: applySharedFlats(filterByPatterns(
      buildProjects(raw, state.mastersLibrary, state.darkTempTolerance),
      parseExcludePatterns(state.excludePatternsText)
    )),
    scanError: null
  })),

  // Progress resets on both edges so a new scan never starts with the last
  // one's numbers.
  setScanning: (v) => set({ isScanning: v, scanProgress: null }),

  // scan_single_project (run after every import job) emits scan:progress too;
  // only a scan the status bar knows about may report.
  setScanProgress: (p) => set((state) => (state.isScanning ? { scanProgress: p } : {})),

  setScanError: (err) => set({ scanError: err }),

  setMastersLibrary: (lib) => set((state) => ({
    mastersLibrary: lib,
    projects: rebuild(state.projects, lib, state.darkTempTolerance)
  })),

  setTheme: (theme) => {
    document.documentElement.setAttribute('data-theme', theme)
    set({ theme })
  },

  updateCalibration: (projectName, filterName, date, calibration) =>
    set((state) => ({
      projects: state.projects.map((p) =>
        p.name === projectName
          ? {
              ...p,
              filters: p.filters.map((f) =>
                f.name === filterName
                  ? {
                      ...f,
                      sessions: f.sessions.map((s) =>
                        s.date === date ? { ...s, calibration } : s
                      )
                    }
                  : f
              )
            }
          : p
      )
    })),

  enqueueImport: (job) =>
    set((state) => ({
      importBatch: batchEnqueued(state.importBatch),
      importQueue: [
        ...state.importQueue,
        {
          id: crypto.randomUUID(),
          files: job.files,
          targetDir: job.targetDir,
          label: job.label,
          status: 'queued' as const,
          current: 0,
          total: job.files.length,
          filename: '',
        },
      ],
    })),

  cancelImport: (id) =>
    set((state) => {
      const importQueue = state.importQueue.filter((j) => j.id !== id)
      if (importQueue.length === state.importQueue.length) return {}
      return { importQueue, importBatch: batchFinished(state.importBatch, 1, importQueue.length) }
    }),

  cancelAllQueuedImports: () =>
    set((state) => {
      const importQueue = state.importQueue.filter((j) => j.status !== 'queued')
      const removed = state.importQueue.length - importQueue.length
      return { importQueue, importBatch: batchFinished(state.importBatch, removed, importQueue.length) }
    }),

  updateImportProgress: (current, total, filename) =>
    set((state) => ({
      importQueue: state.importQueue.map((j) =>
        j.status === 'active' ? { ...j, current, total, filename } : j
      ),
    })),

  completeImport: () =>
    set((state) => {
      const importQueue = state.importQueue.filter((j) => j.status !== 'active')
      const removed = state.importQueue.length - importQueue.length
      return { importQueue, importBatch: batchFinished(state.importBatch, removed, importQueue.length) }
    }),

  setImportNotice: (msg) => set({ importNotice: msg }),

  failImport: (error) =>
    set((state) => {
      const importQueue = state.importQueue.filter((j) => j.status !== 'active')
      const removed = state.importQueue.length - importQueue.length
      return {
        importNotice: error,
        importQueue,
        importBatch: batchFinished(state.importBatch, removed, importQueue.length),
      }
    }),

  removeProject: (projectPath) =>
    set((state) => ({
      projects: applySharedFlats(state.projects.filter((p) => p.path !== projectPath))
    })),

  removeLight: (filePath) =>
    set((state) => ({
      projects: state.projects.map((p) => ({
        ...p,
        filters: p.filters.map((f) => ({
          ...f,
          sessions: f.sessions.map((s) => ({
            ...s,
            lights: s.lights.filter((l) => l.path !== filePath)
          }))
        }))
      }))
    })),

  applyExcludePatterns: (patternsText) => set((state) => ({
    excludePatternsText: patternsText,
    projects: applySharedFlats(filterByPatterns(state.projects, parseExcludePatterns(patternsText)))
  })),

  setSubAnalysis: (data) => set((state) => {
    const { current, outdated } = splitAnalysis(data)
    // A fresh result replaces the outdated one for the same sub.
    const stillOutdated = { ...state.outdatedSubAnalysis, ...outdated }
    for (const p of Object.keys(current)) delete stillOutdated[p]
    return {
      subAnalysis: { ...state.subAnalysis, ...current },
      outdatedSubAnalysis: stillOutdated,
    }
  }),

  removeSubAnalysis: (paths) => set((state) => {
    const updated = { ...state.subAnalysis }
    const outdated = { ...state.outdatedSubAnalysis }
    for (const p of paths) {
      delete updated[p]
      delete outdated[p]
    }
    return { subAnalysis: updated, outdatedSubAnalysis: outdated }
  }),

  setAnalyzing: (v) => set({ isAnalyzing: v, analyzeProgress: null }),

  setAnalyzeProgress: (p) => set((state) => (state.isAnalyzing ? { analyzeProgress: p } : {})),

  setPreviewQueueState: (state) => set({ previewQueue: state }),

  setWeatherLocation: (lat, lon) => set({ weatherLat: lat, weatherLon: lon }),

  setWeatherShowMap: (v) => set({ weatherShowMap: v }),

  setPlannerTargets: (targets) => set({ plannerTargets: targets, plannerHydrated: true }),
  setMinorBodies: (kind, bodies, updatedAt) => set((state) => ({
    minorBodies: {
      ...state.minorBodies,
      [kind]: bodies,
      updatedAt: { ...state.minorBodies.updatedAt, [kind]: updatedAt },
      hydrated: true,
    },
  })),
  addPlannerTarget: (target) => set((state) =>
    state.plannerTargets.some((t) => t.id === target.id)
      ? {}
      : { plannerTargets: [...state.plannerTargets, target] }),
  removePlannerTarget: (id) => set((state) => ({
    plannerTargets: state.plannerTargets.filter((t) => t.id !== id),
  })),
  updatePlannerTarget: (id, patch) => set((state) => ({
    plannerTargets: state.plannerTargets.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  })),
  setHorizonProfile: (profile) => set({ horizonProfile: profile }),
  setFlatHorizonPreview: (v) => set({ flatHorizonPreview: v }),

  // Converter
  converterFiles: [],
  converterOutputPath: null,
  isConverting: false,

  addConverterFiles: (files) =>
    set((state) => {
      const existingPaths = new Set(state.converterFiles.map((f) => f.path))
      const newFiles = files.filter((f) => !existingPaths.has(f.path))
      return { converterFiles: [...state.converterFiles, ...newFiles] }
    }),

  removeConverterFile: (path) =>
    set((state) => ({
      converterFiles: state.converterFiles.filter((f) => f.path !== path)
    })),

  clearConverterFiles: () => set({ converterFiles: [] }),

  setConverterOutputPath: (path) => set({ converterOutputPath: path }),

  setConverterFileStatus: (path, status, error) =>
    set((state) => ({
      converterFiles: state.converterFiles.map((f) =>
        f.path === path ? { ...f, status, error } : f
      )
    })),

  setIsConverting: (v) => set({ isConverting: v }),

  mergeProjectScan: (raw) =>
    set((state) => {
      const patterns = parseExcludePatterns(state.excludePatternsText)
      const updated = filterByPatterns(buildProjects(raw, state.mastersLibrary, state.darkTempTolerance), patterns)
      if (updated.length === 0) return state

      const updatedProject = updated[0]
      const existingIdx = state.projects.findIndex((p) => p.path === updatedProject.path)

      let projects: Project[]
      if (existingIdx >= 0) {
        projects = [...state.projects]
        projects[existingIdx] = updatedProject
      } else {
        projects = [...state.projects, updatedProject].sort((a, b) => a.name.localeCompare(b.name))
      }

      return { projects: applySharedFlats(projects) }
    }),
}))
