import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from './hooks/useAuth'
import { useSolverPolling } from './hooks/useSolverPolling'
import { useSolverFavicon } from './hooks/useSolverFavicon'
import { useSchedulingPolicy } from './hooks/useSchedulingPolicy'

import LoginPage          from './pages/LoginPage'
import AdminLayout        from './components/admin/AdminLayout'
import FacultyLayout      from './components/faculty/FacultyLayout'
import CoordinatorLayout  from './components/coordinator/CoordinatorLayout'
import SolverStatusWidget from './components/solver/SolverStatusWidget'

// ── Route-level code splitting (each portal/page loads on demand) ─────────────
const DashboardPage         = lazy(() => import('./pages/admin/DashboardPage'))
const FacultyListPage       = lazy(() => import('./pages/admin/FacultyListPage'))
const FacultyDetailPage     = lazy(() => import('./pages/admin/FacultyDetailPage'))
const CourseListPage        = lazy(() => import('./pages/admin/CourseListPage'))
const RoomsPage             = lazy(() => import('./pages/admin/RoomsPage'))
const SettingsPage          = lazy(() => import('./pages/admin/SettingsPage'))
const SchedulerHub          = lazy(() => import('./pages/admin/SchedulerHub'))
const ScheduleViewPage      = lazy(() => import('./pages/admin/ScheduleViewPage'))
const ScheduleListPage      = lazy(() => import('./pages/admin/ScheduleListPage'))
const AnalyticsPage         = lazy(() => import('./pages/admin/AnalyticsPage'))
const ActivityLogPage       = lazy(() => import('./pages/admin/ActivityLogPage'))

const FacultySchedulePage   = lazy(() => import('./pages/faculty/FacultySchedulePage'))
const FacultyProfilePage    = lazy(() => import('./pages/faculty/FacultyProfilePage'))

const CoordDashboard        = lazy(() => import('./pages/coordinator/CoordDashboard'))
const CoordSchedulerPage    = lazy(() => import('./pages/coordinator/CoordSchedulerPage'))
const CoordRoomsPage        = lazy(() => import('./pages/coordinator/CoordRoomsPage'))
const CoordFacultyPage      = lazy(() => import('./pages/coordinator/CoordFacultyPage'))
const CoordCoursesPage      = lazy(() => import('./pages/coordinator/CoordCoursesPage'))
const CoordMySchedulePage   = lazy(() => import('./pages/coordinator/CoordMySchedulePage'))
const CoordScheduleViewPage = lazy(() => import('./pages/coordinator/CoordScheduleViewPage'))
const CoordSettingsPage     = lazy(() => import('./pages/coordinator/CoordSettingsPage'))
const CoordAnalyticsPage    = lazy(() => import('./pages/coordinator/CoordAnalyticsPage'))
const CoordActivityLogPage  = lazy(() => import('./pages/coordinator/CoordActivityLogPage'))

const SuperAdminDashboard   = lazy(() => import('./pages/super-admin/SuperAdminDashboard'))

function LoadingScreen() {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      justifyContent: 'center', height: '100vh', backgroundColor: 'var(--bg)',
      color: 'var(--ink)', fontFamily: "'Inter', sans-serif"
    }}>
      <div style={{
        width: '44px', height: '44px',
        border: '4px solid var(--meadow-border)', borderTop: '4px solid var(--meadow)',
        borderRadius: '50%', animation: 'spin 1s linear infinite',
        marginBottom: '20px', boxShadow: '0 4px 14px rgba(0,0,0,0.2)'
      }} />
      <h3 style={{ fontSize: '13px', fontWeight: '700', color: 'var(--meadow-text)', letterSpacing: '2px', textTransform: 'uppercase', margin: 0 }}>
        Loading
      </h3>
      <style>{`@keyframes spin { 0%{transform:rotate(0deg)} 100%{transform:rotate(360deg)} }`}</style>
    </div>
  )
}

function RequireSuperAdmin({ children }) {
  const { user, isSuperAdmin, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (!user || !isSuperAdmin) return <Navigate to="/login/super-admin" replace />
  return children
}

function RequireAdmin({ children }) {
  const { user, isAdmin, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (!user || !isAdmin) return <Navigate to="/login/dean" replace />
  return children
}

function RequireFaculty({ children }) {
  const { user, isFaculty, loading } = useAuth()
  if (loading) return <LoadingScreen />
  if (!user || !isFaculty) return <Navigate to="/login/faculty" replace />
  return children
}

function RequireCoordinator({ children }) {
  const { user, isFaculty, isCoordinator, loading } = useAuth()
  if (loading) return <LoadingScreen />
  // Coordinators have faculty role + isCoordinator flag
  if (!user || !isFaculty || !isCoordinator) return <Navigate to="/login/chair" replace />
  return children
}

export default function App() {
  useSolverPolling()
  useSolverFavicon()
  useSchedulingPolicy()

  return (
    <>
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/login"             element={<Navigate to="/login/faculty" replace />} />
          <Route path="/login/faculty"     element={<LoginPage portal="faculty" />} />
          <Route path="/login/chair"       element={<LoginPage portal="coordinator" />} />
          <Route path="/login/coordinator" element={<Navigate to="/login/chair" replace />} />
          <Route path="/login/dean"        element={<LoginPage portal="admin" />} />
          <Route path="/login/admin"       element={<Navigate to="/login/dean" replace />} />
          <Route path="/login/super-admin" element={<LoginPage portal="super_admin" />} />

          {/* System Admin (above all Deans) */}
          <Route path="/super-admin" element={<RequireSuperAdmin><SuperAdminDashboard /></RequireSuperAdmin>} />

          {/* Admin routes */}
          <Route path="/dashboard" element={<RequireAdmin><AdminLayout /></RequireAdmin>}>
            <Route index                  element={<DashboardPage />} />
            <Route path="faculty"         element={<FacultyListPage />} />
            <Route path="faculty/:id"     element={<FacultyDetailPage />} />
            <Route path="courses"         element={<CourseListPage />} />
            <Route path="rooms"           element={<RoomsPage />} />
            <Route path="settings"        element={<SettingsPage />} />
            <Route path="scheduler"       element={<SchedulerHub />} />
            <Route path="schedule/:name"  element={<ScheduleViewPage />} />
            <Route path="schedule/submitted/:id" element={<ScheduleViewPage isSubmittedView />} />
            <Route path="schedule"        element={<ScheduleListPage />} />
            <Route path="analytics"       element={<AnalyticsPage />} />
            <Route path="activity"        element={<ActivityLogPage />} />
            <Route path="approval"        element={<Navigate to="/dashboard/scheduler?mode=manage" replace />} />
          </Route>

          {/* Faculty routes */}
          <Route element={<RequireFaculty><FacultyLayout /></RequireFaculty>}>
            <Route path="/schedule"    element={<FacultySchedulePage />} />
            <Route path="/profile"     element={<FacultyProfilePage />} />
          </Route>

          {/* Coordinator routes */}
          <Route path="/coordinator" element={<RequireCoordinator><CoordinatorLayout /></RequireCoordinator>}>
            <Route index                    element={<CoordDashboard />} />
            <Route path="courses"           element={<CoordCoursesPage />} />
            <Route path="rooms"             element={<CoordRoomsPage />} />
            <Route path="faculty"           element={<CoordFacultyPage />} />
            <Route path="scheduler"         element={<CoordSchedulerPage />} />
            <Route path="schedules"         element={<CoordMySchedulePage />} />
            <Route path="schedules/:id"     element={<CoordScheduleViewPage />} />
            <Route path="analytics"         element={<CoordAnalyticsPage />} />
            <Route path="activity"          element={<CoordActivityLogPage />} />
            <Route path="settings"          element={<CoordSettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/login/faculty" replace />} />
        </Routes>
      </Suspense>

      <SolverStatusWidget />
    </>
  )
}
