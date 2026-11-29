import { lazy, useEffect } from 'react'
import { HashRouter, Routes, Route } from 'react-router-dom'
import { ThemeProvider } from './context/ThemeContext'
import { AppShell } from './components/layout/AppShell'
import { Dashboard } from './routes/Dashboard'
import { initPreviewQueueListener } from './lib/previewQueue'

// Every page but the start page is its own chunk, loaded on first visit.
const ProjectView = lazy(() => import('./routes/ProjectView').then((m) => ({ default: m.ProjectView })))
const FitsDetailView = lazy(() => import('./routes/FitsDetailView').then((m) => ({ default: m.FitsDetailView })))
const MastersLibrary = lazy(() => import('./routes/MastersLibrary').then((m) => ({ default: m.MastersLibrary })))
const Settings = lazy(() => import('./routes/Settings').then((m) => ({ default: m.Settings })))
const SkyMap = lazy(() => import('./routes/SkyMap').then((m) => ({ default: m.SkyMap })))
const Planner = lazy(() => import('./routes/Planner').then((m) => ({ default: m.Planner })))
const PlannerDetail = lazy(() => import('./routes/PlannerDetail').then((m) => ({ default: m.PlannerDetail })))
const AstroWeather = lazy(() => import('./routes/AstroWeather').then((m) => ({ default: m.AstroWeather })))
const Calculators = lazy(() => import('./routes/Calculators').then((m) => ({ default: m.Calculators })))
const Converter = lazy(() => import('./routes/Converter').then((m) => ({ default: m.Converter })))

export default function App() {
  useEffect(() => {
    initPreviewQueueListener().catch(() => {
      // listener failure is non-fatal — progress bar simply won't update
    })
  }, [])

  return (
    <ThemeProvider>
      <HashRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<Dashboard />} />
            <Route path="/project/:projectName" element={<ProjectView />} />
            <Route path="/fits" element={<FitsDetailView />} />
            <Route path="/masters" element={<MastersLibrary />} />
            <Route path="/skymap" element={<SkyMap />} />
            <Route path="/planner" element={<Planner />} />
            <Route path="/planner/:targetId" element={<PlannerDetail />} />
            <Route path="/astroweather" element={<AstroWeather />} />
            <Route path="/calculators" element={<Calculators />} />
            <Route path="/converter" element={<Converter />} />
            <Route path="/settings" element={<Settings />} />
          </Route>
        </Routes>
      </HashRouter>
    </ThemeProvider>
  )
}
