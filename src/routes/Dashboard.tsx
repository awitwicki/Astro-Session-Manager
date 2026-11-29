import { lazy, Suspense, useEffect, useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { FolderOpen, Clock, Image, Camera, Plus, LayoutGrid, List, EyeOff, ArrowUp, ArrowDown, HardDriveDownload } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { useProjects } from '../hooks/useProjects'
import { useAppStore } from '../store/appStore'
import { formatIntegrationTime, formatFileSize, formatTimeAgo } from '../lib/formatters'
import { projectPath } from '../lib/constants'
import { TopBarActions } from '../components/layout/TopBarSlot'
import { countNights } from '../lib/projectNights'
import { nextDashboardSort, sortProjects, type DashboardSort, type ProjectSortColumn } from '../lib/dashboardSort'

// Only needed once the user opens the import; keeps its ephemeris and
// timezone code out of the start-up chunk.
const AsiairImportDialog = lazy(() =>
  import('../components/import/AsiairImportDialog').then((m) => ({ default: m.AsiairImportDialog })),
)

const SORT_LABELS: Record<ProjectSortColumn, string> = {
  name: 'Name',
  opened: 'Recently opened',
  lastDate: 'Last sub',
  integration: 'Integration',
  lights: 'Lights',
  size: 'Size',
}

export function Dashboard() {
  const { projects, isScanning, scanError, rootFolder, selectFolder, scan, scanProject, init } = useProjects()
  const navigate = useNavigate()

  const viewMode = useAppStore((s) => s.dashboardViewMode)
  const setDashboardViewMode = useAppStore((s) => s.setDashboardViewMode)
  const sort = useAppStore((s) => s.dashboardSort)
  const setDashboardSort = useAppStore((s) => s.setDashboardSort)
  const lastOpened = useAppStore((s) => s.projectLastOpened)

  const [showNewProject, setShowNewProject] = useState(false)
  const [showAsiairImport, setShowAsiairImport] = useState(false)
  const importBusy = useAppStore((s) => s.importQueue.length > 0)
  const [newProjectName, setNewProjectName] = useState('')
  const [newProjectFilters, setNewProjectFilters] = useState('')
  const [filterPresets, setFilterPresets] = useState<Record<string, boolean>>({
    ha: false,
    oiii: false,
    sii: false,
    uvircut: false,
    l: false,
    r: false,
    g: false,
    b: false,
  })
  const [presetsLoaded, setPresetsLoaded] = useState(false)
  const [creating, setCreating] = useState(false)
  const [showExcluded, setShowExcluded] = useState(false)
  const [patternsText, setPatternsText] = useState('')
  const [patternsLoaded, setPatternsLoaded] = useState(false)

  const setViewMode = (mode: 'grid' | 'table') => {
    setDashboardViewMode(mode)
    invoke('set_setting', { key: 'dashboardViewMode', value: mode }).catch(() => {})
  }

  const setSort = (next: DashboardSort) => {
    setDashboardSort(next)
    invoke('set_setting', { key: 'dashboardSort', value: next }).catch(() => {})
  }

  useEffect(() => {
    init()
  }, [init])

  useEffect(() => {
    if (!patternsLoaded) {
      invoke<unknown>('get_setting', { key: 'excludePatterns' }).then((val) => {
        if (typeof val === 'string') setPatternsText(val)
        setPatternsLoaded(true)
      })
    }
  }, [patternsLoaded])

  useEffect(() => {
    if (!presetsLoaded) {
      invoke<unknown>('get_setting', { key: 'newProjectFilterPresets' }).then((val) => {
        if (Array.isArray(val) && val.length > 0) {
          const loaded: Record<string, boolean> = { ha: false, oiii: false, sii: false, uvircut: false, l: false, r: false, g: false, b: false }
          for (const v of val) {
            if (typeof v === 'string' && v in loaded) loaded[v] = true
          }
          setFilterPresets(loaded)
        }
        setPresetsLoaded(true)
      })
    }
  }, [presetsLoaded])

  const handleCreateProject = async (): Promise<void> => {
    if (!newProjectName.trim()) return
    const currentRootFolder = useAppStore.getState().rootFolder
    if (!currentRootFolder) return
    setCreating(true)
    try {
      const textFilters = newProjectFilters
        .split(',')
        .map((f) => f.trim())
        .filter((f) => f.length > 0)
      const presetFilters = Object.entries(filterPresets)
        .filter(([, checked]) => checked)
        .map(([name]) => name)
      const allFilters = [...new Set([...presetFilters, ...textFilters])]
      // Save preset selection for next time
      await invoke('set_setting', {
        key: 'newProjectFilterPresets',
        value: presetFilters,
      }).catch(() => {})
      await invoke('create_project', {
        rootFolder: currentRootFolder,
        projectName: newProjectName.trim(),
        filters: allFilters.length > 0 ? allFilters : ['default']
      })
      const name = newProjectName.trim()
      setShowNewProject(false)
      setNewProjectName('')
      setNewProjectFilters('')
      await scanProject(currentRootFolder + '/' + name)
      navigate(projectPath(name))
    } finally {
      setCreating(false)
    }
  }

  const handleSort = (col: ProjectSortColumn): void => {
    setSort(nextDashboardSort(sort, col))
  }

  const sortIndicator = (col: ProjectSortColumn): string => {
    if (sort.column !== col) return ''
    return sort.direction === 'asc' ? ' \u2191' : ' \u2193'
  }

  const sortedProjects = useMemo(
    () => sortProjects(projects, sort, lastOpened),
    [projects, sort, lastOpened]
  )

  if (!rootFolder) {
    return (
      <div className="empty-state">
        <FolderOpen size={64} />
        <h3>Welcome to Astro Session Manager</h3>
        <p>
          Select your astrophotography root folder to get started. The app will scan your
          directory structure for projects, sessions, and masters.
        </p>
        <button
          className="btn btn-primary"
          style={{ marginTop: 16 }}
          onClick={selectFolder}
        >
          <FolderOpen size={14} />
          Select Root Folder
        </button>
      </div>
    )
  }

  if (isScanning && projects.length === 0) {
    return (
      <div className="loading-spinner" style={{ flexDirection: 'column', gap: 16 }}>
        <div className="spinner" />
        <span style={{ color: 'var(--color-text-muted)' }}>Scanning directory...</span>
      </div>
    )
  }

  if (scanError) {
    return (
      <div className="empty-state">
        <h3>Scan Error</h3>
        <p style={{ color: 'var(--color-error)' }}>{scanError}</p>
        <button className="btn" style={{ marginTop: 16 }} onClick={selectFolder}>
          Change Folder
        </button>
      </div>
    )
  }

  const totalIntegration = projects.reduce((s, p) => s + p.totalIntegrationSeconds, 0)
  const totalLights = projects.reduce((s, p) => s + p.totalLightFrames, 0)
  const totalSessions = projects.reduce(
    (s, p) => s + p.filters.reduce((sf, f) => sf + f.sessions.length, 0),
    0
  )
  const totalSize = projects.reduce((s, p) => s + p.totalSizeBytes, 0)

  const currentYear = String(new Date().getFullYear())
  const thisYearIntegration = projects.reduce(
    (s, p) => s + p.filters.reduce(
      (sf, f) => sf + f.sessions
        .filter((ses) => ses.subsDateRange?.startsWith(currentYear))
        .reduce((ss, ses) => ss + ses.integrationSeconds, 0),
      0
    ),
    0
  )

  return (
    <div>
      <TopBarActions>
        <div className="topbar-group">
          <select
            className="settings-input"
            style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
            value={sort.column}
            onChange={(e) => handleSort(e.target.value as ProjectSortColumn)}
            title="Sort projects"
          >
            {(Object.keys(SORT_LABELS) as ProjectSortColumn[]).map((col) => (
              <option key={col} value={col}>{SORT_LABELS[col]}</option>
            ))}
          </select>
          <button
            className="btn btn-sm"
            onClick={() => handleSort(sort.column)}
            title={sort.direction === 'asc' ? 'Ascending' : 'Descending'}
          >
            {sort.direction === 'asc' ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
          </button>
        </div>
        <div className="topbar-group">
          <button
            className={`btn btn-sm ${viewMode === 'grid' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('grid')}
            title="Grid view"
          >
            <LayoutGrid size={14} />
          </button>
          <button
            className={`btn btn-sm ${viewMode === 'table' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('table')}
            title="Table view"
          >
            <List size={14} />
          </button>
          <button
            className="btn btn-sm"
            onClick={() => setShowExcluded(true)}
            title="Manage exclusions"
          >
            <EyeOff size={14} />
          </button>
        </div>
        <div className="topbar-group">
          <button
            className="btn btn-sm"
            onClick={() => setShowAsiairImport(true)}
            disabled={importBusy}
            title={importBusy ? 'Wait for the current import to finish' : 'Import new subs from an ASIAIR folder'}
          >
            <HardDriveDownload size={14} />
            <span className="btn-label">Import from ASIAIR</span>
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => setShowNewProject(true)} title="New project">
            <Plus size={14} />
            <span className="btn-label">New Project</span>
          </button>
        </div>
      </TopBarActions>

      <div className="stat-row-wrap" style={{ marginBottom: 24 }}>
      <div className="stat-row">
        <div className="stat-card">
          <div className="stat-value">{projects.length}</div>
          <div className="stat-label">Projects</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{formatIntegrationTime(totalIntegration, { withSeconds: false })}</div>
            <div style={{ fontSize: 11, color: 'var(--color-text-muted)'}}>
              {formatIntegrationTime(thisYearIntegration, { withSeconds: false })} this year
            </div>
          <div className="stat-label">Total Integration</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{totalLights.toLocaleString()}</div>
          <div className="stat-label">Light Frames</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{totalSessions}</div>
          <div className="stat-label">Sessions</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{formatFileSize(totalSize)}</div>
          <div className="stat-label">Total Size</div>
        </div>
      </div>
      </div>

      {projects.length === 0 ? (
        <div className="empty-state">
          <Camera size={64} />
          <h3>No Projects Found</h3>
          <p>
            No imaging projects detected in the selected folder. Make sure your directory
            follows the expected structure: project/filter/date/lights/
          </p>
        </div>
      ) : viewMode === 'table' ? (
        <table className="table">
          <thead>
            <tr>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('name')}>
                Name{sortIndicator('name')}
              </th>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('integration')}>
                Integration{sortIndicator('integration')}
              </th>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('size')}>
                Size{sortIndicator('size')}
              </th>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('lastDate')}>
                Last Sub{sortIndicator('lastDate')}
              </th>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('opened')}>
                Opened{sortIndicator('opened')}
              </th>
              <th>Filters</th>
              <th style={{ cursor: 'pointer' }} onClick={() => handleSort('lights')}>
                Lights{sortIndicator('lights')}
              </th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sortedProjects.map((project) => (
              <tr
                key={project.name}
                style={{ cursor: 'pointer' }}
                onClick={() => navigate(projectPath(project.name))}
              >
                <td style={{ fontWeight: 600, textTransform: 'uppercase' }}>{project.name}</td>
                <td>{formatIntegrationTime(project.totalIntegrationSeconds)}</td>
                <td>{formatFileSize(project.totalSizeBytes)}</td>
                <td>{project.lastCaptureDate || '-'}</td>
                <td>{lastOpened[project.name] ? formatTimeAgo(lastOpened[project.name]) : '-'}</td>
                <td>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {project.filters.map((f) => (
                      <span key={f.name} className="badge badge-info" style={{ fontSize: 10 }}>
                        {f.name}
                      </span>
                    ))}
                  </div>
                </td>
                <td>{project.totalLightFrames}</td>
                <td><div style={{ display: 'flex', gap: 4 }}>
                  <button
                    className="btn btn-sm"
                    style={{ padding: '2px 6px' }}
                    onClick={(e) => {
                      e.stopPropagation()
                      invoke('show_in_folder', { path: project.path })
                    }}
                    title="Show in Finder"
                  >
                    <FolderOpen size={13} />
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{ padding: '2px 6px' }}
                    onClick={async (e) => {
                      e.stopPropagation()
                      const updated = patternsText ? patternsText + '\n' + project.name : project.name
                      setPatternsText(updated)
                      setPatternsLoaded(true)
                      await invoke('set_setting', { key: 'excludePatterns', value: updated })
                      useAppStore.getState().applyExcludePatterns(updated)
                    }}
                    title="Exclude project"
                  >
                    <EyeOff size={13} />
                  </button>
                </div></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="grid-cards">
          {sortedProjects.map((project) => (
            <div
              key={project.name}
              className="card card-clickable"
              onClick={() => navigate(projectPath(project.name))}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 4, gap: 8 }}>
                <h3 style={{ fontSize: 18, fontWeight: 600, textTransform: 'uppercase', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                  {project.name}
                </h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    className="btn btn-sm"
                    style={{ padding: '2px 6px' }}
                    onClick={(e) => {
                      e.stopPropagation()
                      invoke('show_in_folder', { path: project.path })
                    }}
                    title="Show in Finder"
                  >
                    <FolderOpen size={13} />
                  </button>
                  <button
                    className="btn btn-sm"
                    style={{ padding: '2px 6px' }}
                    onClick={async (e) => {
                      e.stopPropagation()
                      const updated = patternsText ? patternsText + '\n' + project.name : project.name
                      setPatternsText(updated)
                      setPatternsLoaded(true)
                      await invoke('set_setting', { key: 'excludePatterns', value: updated })
                      useAppStore.getState().applyExcludePatterns(updated)
                    }}
                    title="Exclude project"
                  >
                    <EyeOff size={13} />
                  </button>
                </div>
              </div>
              {(project.lastCaptureDate || lastOpened[project.name]) && (
                <div style={{ fontSize: 11, color: 'var(--color-text-muted)', marginBottom: 8 }}>
                  {[
                    project.lastCaptureDate && `Last sub: ${project.lastCaptureDate}`,
                    lastOpened[project.name] && `Opened ${formatTimeAgo(lastOpened[project.name])}`,
                  ].filter(Boolean).join(' \u00b7 ')}
                </div>
              )}

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                {project.filters.map((f) => (
                  <span key={f.name} className="badge badge-info">
                    {f.name}
                  </span>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 16, fontSize: 13, color: 'var(--color-text-secondary)', alignItems: 'center', whiteSpace: 'nowrap' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={13} />
                  {formatIntegrationTime(project.totalIntegrationSeconds)}
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <Image size={13} />
                  {project.totalLightFrames} lights
                </span>
                <span>
                  {countNights(project)} nights
                </span>
                <span>{formatFileSize(project.totalSizeBytes)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Exclude Patterns Modal */}
      {showExcluded && (
        <div className="modal-overlay" onClick={() => setShowExcluded(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ width: 560 }}>
            <h3 className="modal-title">Exclude Patterns</h3>
            <p style={{ fontSize: 12, color: 'var(--color-text-muted)', marginBottom: 12 }}>
              Folder names matching these patterns will be skipped during scanning.
              One pattern per line. Supports * and ? wildcards. Lines starting with # are comments.
            </p>
            <textarea
              className="settings-input"
              value={patternsText}
              onChange={(e) => setPatternsText(e.target.value)}
              placeholder={'*.pxiproject\ntemp_*\n# This is a comment'}
              rows={8}
              style={{ fontFamily: 'var(--font-mono)', fontSize: 12, resize: 'vertical', width: '100%', boxSizing: 'border-box' }}
            />
            <div className="modal-actions">
              <button className="btn" onClick={() => setShowExcluded(false)}>
                Close
              </button>
              <button
                className="btn"
                onClick={async () => {
                  await invoke('set_setting', { key: 'excludePatterns', value: patternsText })
                  useAppStore.getState().applyExcludePatterns(patternsText)
                  setShowExcluded(false)
                }}
              >
                Save
              </button>
              <button
                className="btn btn-primary"
                onClick={async () => {
                  await invoke('set_setting', { key: 'excludePatterns', value: patternsText })
                  setShowExcluded(false)
                  await scan()
                }}
              >
                Save & Rescan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Project Modal */}
      {showAsiairImport && (
        <Suspense fallback={null}>
          <AsiairImportDialog onClose={() => setShowAsiairImport(false)} />
        </Suspense>
      )}

      {showNewProject && (
        <div className="modal-overlay" onClick={() => setShowNewProject(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Create New Project</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: '16px 0' }}>
              <div>
                <label style={{ fontSize: 12, color: 'var(--color-text-muted)', display: 'block', marginBottom: 4 }}>
                  Project Name
                </label>
                <input
                  className="settings-input"
                  placeholder="e.g. ic1805"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateProject()}
                />
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--color-text-muted)', display: 'block', marginBottom: 4 }}>
                  Filter Presets
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 12 }}>
                    {(['ha', 'oiii', 'sii', 'uvircut'] as const).map((name) => (
                      <label key={name} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={filterPresets[name]}
                          onChange={() => setFilterPresets((prev) => ({ ...prev, [name]: !prev[name] }))}
                        />
                        {name.toUpperCase()}
                      </label>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 12 }}>
                    {(['l', 'r', 'g', 'b'] as const).map((name) => (
                      <label key={name} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={filterPresets[name]}
                          onChange={() => setFilterPresets((prev) => ({ ...prev, [name]: !prev[name] }))}
                        />
                        {name.toUpperCase()}
                      </label>
                    ))}
                  </div>
                </div>
              </div>
              <div>
                <label style={{ fontSize: 12, color: 'var(--color-text-muted)', display: 'block', marginBottom: 4 }}>
                  Additional Filters (comma-separated)
                </label>
                <input
                  className="settings-input"
                  placeholder="e.g. sii, lum"
                  value={newProjectFilters}
                  onChange={(e) => setNewProjectFilters(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleCreateProject()}
                />
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => setShowNewProject(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={handleCreateProject}
                disabled={!newProjectName.trim() || creating}
              >
                <Plus size={14} />
                {creating ? 'Creating...' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
