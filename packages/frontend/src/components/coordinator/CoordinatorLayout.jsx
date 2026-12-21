import { useState, useEffect, useCallback } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useDepartment } from '../../hooks/useDepartment'
import { useUserPhoto } from '../../hooks/useUserPhoto'
import { useThemeLogo } from '../../hooks/useThemeLogo'
import { useCoordSolverPolling } from '../../hooks/useCoordSolverPolling'
import CoordSolverStatusWidget from '../solver/CoordSolverStatusWidget'
import { CoordNotificationBell, ProgramChairWelcomeWizard } from './CoordOnboardingAndNotifs'
import FaqModal from '../common/FaqModal'

/* Coordinator-only addition: a minimal text subtitle shown under the logo.
   Kept clean and themed with the same meadow-green tokens as the rest
   of the app. */
const COORD_PILL_STYLE = `
  .sidebar-logo-pill {
    display: block;
    color: var(--mint);
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 1.2px;
    text-transform: uppercase;
    margin-top: 2px;
    font-family: 'Inter', sans-serif;
    opacity: 0.9;
  }
`

const NAV_SECTIONS = [
  {
    label: 'Overview',
    links: [
      {
        to: '/coordinator',
        label: 'Dashboard',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="7" height="7" rx="1.5"/>
            <rect x="14" y="3" width="7" height="7" rx="1.5"/>
            <rect x="3" y="14" width="7" height="7" rx="1.5"/>
            <rect x="14" y="14" width="7" height="7" rx="1.5"/>
          </svg>
        ),
      },
      {
        to: '/coordinator/analytics',
        label: 'Analytics',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="20" x2="18" y2="10"/>
            <line x1="12" y1="20" x2="12" y2="4"/>
            <line x1="6" y1="20" x2="6" y2="14"/>
          </svg>
        ),
      },
      {
        to: '/coordinator/activity',
        label: 'Activity Log',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <polyline points="12 6 12 12 16 14"/>
          </svg>
        ),
      },
    ],
  },
  {
    label: 'Setup',
    links: [
      {
        to: '/coordinator/courses',
        label: 'Courses',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
          </svg>
        ),
      },
      {
        to: '/coordinator/rooms',
        label: 'Rooms',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
            <polyline points="9 22 9 12 15 12 15 22"/>
          </svg>
        ),
      },
      {
        to: '/coordinator/faculty',
        label: 'Faculty',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        ),
      },
    ],
  },
  {
    label: 'Schedule',
    links: [
      {
        to: '/coordinator/scheduler',
        label: 'Scheduler',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2"/>
            <line x1="16" y1="2" x2="16" y2="6"/>
            <line x1="8" y1="2" x2="8" y2="6"/>
            <line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
        ),
      },
      {
        to: '/coordinator/schedules',
        label: 'My Schedules',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="8" y1="6" x2="21" y2="6"/>
            <line x1="8" y1="12" x2="21" y2="12"/>
            <line x1="8" y1="18" x2="21" y2="18"/>
            <line x1="3" y1="6" x2="3.01" y2="6"/>
            <line x1="3" y1="12" x2="3.01" y2="12"/>
            <line x1="3" y1="18" x2="3.01" y2="18"/>
          </svg>
        ),
      },
    ],
  },
  {
    label: 'Preferences',
    links: [
      {
        to: '/coordinator/settings',
        label: 'Settings',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="3"/>
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>
          </svg>
        ),
      },
    ],
  },
]

function useToast() {
  const [toasts, setToasts] = useState([])
  const toast = useCallback((message, type = 'info', dur = 3000) => {
    const id = Date.now() + Math.random()
    setToasts(p => [...p, { id, message, type }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), dur)
  }, [])
  return { toasts, toast }
}

function CoordToastContainer({ toasts }) {
  return (
    <div style={{ position:'fixed', bottom:24, left:'50%', transform:'translateX(-50%)', zIndex:9999, display:'flex', flexDirection:'column', gap:10, alignItems:'center', pointerEvents:'none' }}>
      {toasts.map(t => (
        <div key={t.id} style={{
          display:'flex', alignItems:'center', gap:10, padding:'12px 20px', borderRadius:12,
          fontFamily:'Inter,sans-serif', fontSize:13, fontWeight:600, whiteSpace:'nowrap',
          boxShadow:'0 8px 24px rgba(0,0,0,0.15)', pointerEvents:'auto',
          background: t.type === 'success' ? 'var(--meadow)' : 'var(--surface)',
          color: t.type === 'success' ? '#fff' : t.type === 'error' ? '#EF4444' : 'var(--meadow-deep)',
          border: t.type === 'success' ? '1px solid var(--meadow-deep)' : t.type === 'error' ? '1px solid #FECACA' : '1px solid var(--meadow-border)',
        }}>
          {t.message}
        </div>
      ))}
    </div>
  )
}

function LogoutModal({ onConfirm, onCancel }) {
  return (
    <div className="logout-modal-backdrop" onClick={onCancel}>
      <div className="logout-modal-box" onClick={e => e.stopPropagation()}>
        <div style={{ display:'flex', alignItems:'center', gap:14, marginBottom:20 }}>
          <div style={{ width:42, height:42, borderRadius:12, background:'rgba(239, 68, 68, 0.1)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
              <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </div>
          <div>
            <p style={{ fontSize:14, fontWeight:700, color: 'var(--ink)' }}>Confirm Logout</p>
            <p style={{ fontSize:12, color: 'var(--muted2)', marginTop:3 }}>Are you sure you want to exit?</p>
          </div>
        </div>
        <div style={{ display:'flex', gap:9, justifyContent:'flex-end' }}>
          <button onClick={onCancel} style={{ padding:'8px 18px', borderRadius:10, border:'1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--ink2)', fontSize:12.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
            Cancel
          </button>
          <button onClick={onConfirm} style={{ padding:'8px 18px', borderRadius:10, border:'none', background:'linear-gradient(135deg,#EF4444,#C0392B)', color: '#fff', fontSize:12.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif', boxShadow:'0 4px 14px rgba(192,57,43,0.3)' }}>
            Logout
          </button>
        </div>
      </div>
    </div>
  )
}

export default function CoordinatorLayout() {
  const { logout, user, coordinatorProgram } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { toasts, toast } = useToast()

  // Polls the coordinator's solve regardless of which coordinator page is
  // currently mounted, so the floating pill stays accurate and a Stop click
  // on any page actually reaches the running solve.
  useCoordSolverPolling(toast)

  const allLinks = NAV_SECTIONS.flatMap(s => s.links)
  const activeLink = allLinks.find(l =>
    l.to === '/coordinator'
      ? location.pathname === '/coordinator'
      : location.pathname.startsWith(l.to)
  )
  const currentPageLabel = activeLink?.label ?? 'Dashboard'
  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [showWelcomeWizard, setShowWelcomeWizard] = useState(false)
  const [showFaq, setShowFaq] = useState(false)
  const { department } = useDepartment()
  const userPhoto = useUserPhoto(user)
  const themeLogo = useThemeLogo()
  const welcomeKey = `assigna_chair_welcome_v1_${user?.uid || coordinatorProgram || 'default'}`
  useEffect(() => {
    if (!user?.uid && !coordinatorProgram) return
    try {
      if (!localStorage.getItem(welcomeKey)) {
        window.__ASSIGNA_WELCOME_WIZARD_OPEN = true
        setShowWelcomeWizard(true)
      }
    } catch {}
  }, [welcomeKey, user?.uid, coordinatorProgram])
  useEffect(() => {
    window.__ASSIGNA_WELCOME_WIZARD_OPEN = showWelcomeWizard
    if (!showWelcomeWizard) {
      window.dispatchEvent(new Event('assigna-welcome-closed'))
    }
    return () => {
      if (showWelcomeWizard) {
        window.__ASSIGNA_WELCOME_WIZARD_OPEN = false
        window.dispatchEvent(new Event('assigna-welcome-closed'))
      }
    }
  }, [showWelcomeWizard])
  const handleCloseWelcome = useCallback(() => {
    window.__ASSIGNA_WELCOME_WIZARD_OPEN = false
    setShowWelcomeWizard(false)
    try { localStorage.setItem(welcomeKey, '1') } catch {}
    window.dispatchEvent(new Event('assigna-welcome-closed'))
  }, [welcomeKey])
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768)
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768)

  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768
      setIsMobile(mobile)
      if (mobile) {
        setCollapsed(true)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    const handleTourStart = () => {
      if (isMobile) setCollapsed(true)
    }
    window.addEventListener('start-tour', handleTourStart)
    return () => window.removeEventListener('start-tour', handleTourStart)
  }, [isMobile])

  useEffect(() => {
    if (isMobile) setCollapsed(true)
  }, [location.pathname, isMobile])

  useEffect(() => {
    if (!isMobile || collapsed) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setCollapsed(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isMobile, collapsed])

  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const timeStr = now.toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })
  const dateStr = now.toLocaleDateString([], { weekday:'short', month:'short', day:'numeric' })

  async function handleLogout() { await logout(); navigate('/login/chair') }

  const initials = user?.email ? user.email.slice(0, 2).toUpperCase() : 'CO'
  const sidebarWidth = collapsed ? 58 : 220

  return (
    <div style={{ display:'flex', minHeight:'100dvh', fontFamily:"'Inter',sans-serif" }}>
      <style>{COORD_PILL_STYLE}</style>

      {/* ── Sidebar ── */}
      <aside style={{
        width: isMobile ? 248 : sidebarWidth,
        background: 'var(--sb-bg)',
        display:'flex', flexDirection:'column', flexShrink:0,
        boxShadow:'4px 0 20px rgba(15,23,42,0.22)', zIndex:110,
        position: isMobile ? 'fixed' : 'sticky', top:0, left:0, height:'100dvh', overflow:'visible',
        paddingBottom: isMobile ? 'env(safe-area-inset-bottom, 0px)' : 0,
        transition:'transform 0.25s cubic-bezier(0.4,0,0.2,1), width 0.25s cubic-bezier(0.4,0,0.2,1)',
        transform: isMobile ? (collapsed ? 'translateX(-100%)' : 'translateX(0)') : 'none',
      }}>

        {/* subtle texture */}
        <div style={{
          position:'absolute', inset:0, zIndex:0, pointerEvents:'none', overflow:'hidden',
          backgroundImage:'linear-gradient(rgba(255,255,255,0.025) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.025) 1px,transparent 1px)',
          backgroundSize:'32px 32px',
        }} />

        {!isMobile && (
          <button
            className="sidebar-toggle"
            onClick={() => setCollapsed(c => !c)}
            title={collapsed ? 'Expand' : 'Collapse'}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              {collapsed ? <polyline points="9 18 15 12 9 6"/> : <polyline points="15 18 9 12 15 6"/>}
            </svg>
          </button>
        )}

        <div style={{ position:'relative', zIndex:1, display:'flex', flexDirection:'column', flex:1, overflow:'hidden' }}>

          {/* Logo */}
          <div className="sidebar-logo-area" style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <span className="sidebar-logo-wrap">
              <img src={themeLogo} alt="Assigna" className="sidebar-logo-img no-theme-filter" />
            </span>
            {!collapsed && (
              <div>
                <span className="sidebar-logo-name">Assigna</span>
                {coordinatorProgram
                  ? <span className="sidebar-logo-pill">{(department?.displayCode || department?.code) ? `${department.displayCode || department.code} · ${coordinatorProgram}` : coordinatorProgram}</span>
                  : <span className="sidebar-logo-sub">{(department?.displayCode || department?.code) ? `${department.displayCode || department.code} · Program Chair` : 'Program Chair'}</span>}
              </div>
            )}
          </div>

          {/* Nav */}
          <nav style={{ flex:1, overflowY:'auto', overflowX:'hidden', paddingBottom:8, paddingTop:4 }}>
            {NAV_SECTIONS.map(section => (
              <div key={section.label}>
                {!collapsed && <div className="nav-section-label">{section.label}</div>}
                {collapsed && <div style={{ height:10 }} />}
                {section.links.map(({ to, label, icon }) => (
                  <NavLink
                    key={to} to={to}
                    end={to === '/coordinator'}
                    className={({ isActive }) => `sidebar-link${isActive ? ' active' : ''}`}
                    title={collapsed ? label : undefined}
                    style={{ justifyContent: collapsed ? 'center' : 'flex-start', padding: collapsed ? '9px' : '9px 14px' }}
                  >
                    {icon}
                    {!collapsed && <span className="sidebar-link-label">{label}</span>}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>

          {/* User row */}
          <div className="sidebar-user" style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <div className="sidebar-avatar" style={userPhoto ? { padding: 0, overflow: 'hidden' } : undefined}>
              {userPhoto ? (
                <img src={userPhoto} alt={user?.displayName || user?.email || 'Profile'} className="no-theme-filter" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : initials}
            </div>
            {!collapsed && (
              <>
                <div style={{ flex:1, minWidth:0 }}>
                  <div className="sidebar-user-email">{user?.email ?? 'Program Chair'}</div>
                  <div className="sidebar-user-role">{coordinatorProgram ? `${coordinatorProgram} Program Chair` : 'Program Chair'}</div>
                </div>
                <button className="sidebar-logout-btn" onClick={() => setShowLogoutModal(true)} title="Log out">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                    <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* ── Overlay for mobile when expanded ── */}
      {isMobile && !collapsed && (
        <div 
          onClick={() => setCollapsed(true)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 105, backdropFilter: 'blur(2px)' }} 
        />
      )}

      {/* ── Right panel ── */}
      <div style={{ flex:1, minWidth:0, display:'flex', flexDirection:'column', height:'100dvh', background:'var(--bg)', overflow:'hidden', marginLeft: 0 }}>
        <header className="topbar" style={{ position: 'relative' }}>
          <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: 24, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              {isMobile && (
                <button
                  className="topbar-menu-btn"
                  onClick={() => setCollapsed(false)}
                  aria-label="Open navigation menu"
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    color: 'var(--ink)', padding: '6px', marginRight: '2px',
                    borderRadius: '8px', flexShrink: 0,
                  }}
                  title="Open Menu"
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="3" y1="12" x2="21" y2="12"></line>
                    <line x1="3" y1="6" x2="21" y2="6"></line>
                    <line x1="3" y1="18" x2="21" y2="18"></line>
                  </svg>
                </button>
              )}
              <span className="topbar-title" style={{ fontSize:18, fontWeight:700, color:'var(--ink)', letterSpacing:'-.3px', fontFamily:"'Sora',sans-serif", whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currentPageLabel}
              </span>
              <button 
                onClick={() => window.dispatchEvent(new Event('start-tour'))}
                title="Page Tour / Help"
                aria-label="Page Tour and Help"
                style={{ 
                  display:'flex', alignItems:'center', justifyContent:'center', 
                  width: 24, height: 24, borderRadius: '50%', border: '1.5px solid var(--border)', 
                  background: 'var(--surface)', color: 'var(--muted)', cursor: 'pointer', transition: 'all .15s', flexShrink: 0,
                  fontSize: 13, fontWeight: 800, fontFamily: "'Inter',sans-serif", padding: 0, lineHeight: 1
                }}
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--meadow-soft)'; e.currentTarget.style.color = 'var(--meadow-text)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--hover)'; e.currentTarget.style.color = 'var(--muted)' }}
              >
                ?
              </button>
            </div>
          </div>

          {/* TELEPORT DESTINATION: Absolutely centered in the middle of the header */}
          <div id="header-stepper-portal" className="topbar-stepper-hide-mobile" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}></div>

          <div style={{ flex:1 }} />
          <div style={{ display:'flex', alignItems:'center', gap: isMobile ? 8 : 12, marginLeft: isMobile ? 8 : 16 }}>
            <button
              type="button"
              onClick={() => setShowFaq(true)}
              title="Frequently Asked Questions"
              aria-label="Frequently Asked Questions"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: isMobile ? '7px 9px' : '6px 12px', borderRadius: 9,
                border: '1.5px solid var(--meadow-border)',
                background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
                fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter,sans-serif',
                whiteSpace: 'nowrap', transition: 'all 0.15s',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"/>
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
                <line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
              {!isMobile && <span>FAQ</span>}
            </button>
            <CoordNotificationBell
              coordinatorProgram={coordinatorProgram}
              userUid={user?.uid}
              onToast={toast}
            />
            <div className="topbar-time" style={{ display:'flex', flexDirection:'column', gap:1, textAlign:'right' }}>
              <span style={{ fontSize:11.5, fontWeight:700, color: 'var(--meadow-text)', fontVariantNumeric:'tabular-nums' }}>{timeStr}</span>
              <span style={{ fontSize:10.5, fontWeight:500, color:'var(--muted2)' }}>{dateStr}</span>
            </div>
            {collapsed && (
              <button className="topbar-logout" onClick={() => setShowLogoutModal(true)}
                style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 13px', borderRadius:9, border:'1.5px solid var(--border)', background:'var(--hover)', color:'var(--muted)', fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif' }}
                onMouseEnter={e => { e.currentTarget.style.background='rgba(239, 68, 68, 0.1)'; e.currentTarget.style.color='#EF4444'; }}
                onMouseLeave={e => { e.currentTarget.style.background='var(--hover)'; e.currentTarget.style.color='var(--muted)'; }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                  <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
                Logout
              </button>
            )}
          </div>
        </header>

        <main className="app-main-scroll" style={{ flex:1, minHeight: 0, overflowY:'auto', overflowX:'hidden', display:'flex', flexDirection:'column' }}>
          <Outlet />
        </main>

        {isMobile && (
          <nav className="mobile-bottom-nav" aria-label="Primary navigation">
            <NavLink to="/coordinator" end className={({ isActive }) => `mobile-bottom-nav-item${isActive ? ' active' : ''}`}>
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>
                  <rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">Home</span>
            </NavLink>
            <NavLink to="/coordinator/schedules" className={({ isActive }) => `mobile-bottom-nav-item${isActive ? ' active' : ''}`}>
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/>
                  <line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">Schedules</span>
            </NavLink>
            <NavLink to="/coordinator/scheduler" className={({ isActive }) => `mobile-bottom-nav-item mobile-bottom-nav-center${isActive ? ' active' : ''}`}>
              <span className="mobile-bottom-nav-fab" aria-hidden="true">
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="17" rx="3"/>
                  <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
                  <line x1="3" y1="9.5" x2="21" y2="9.5"/>
                  <polyline points="12.5 12.5 10.5 15.5 13.5 15.5 11.5 18.5"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">Scheduler</span>
            </NavLink>
            <NavLink to="/coordinator/courses" className={({ isActive }) => `mobile-bottom-nav-item${isActive ? ' active' : ''}`}>
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">Courses</span>
            </NavLink>
            <button
              type="button"
              className={`mobile-bottom-nav-item${!collapsed ? ' active' : ''}`}
              onClick={() => setCollapsed(c => !c)}
              aria-label="Open full navigation menu"
              aria-expanded={!collapsed}
            >
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">More</span>
            </button>
          </nav>
        )}
      </div>

      {showLogoutModal && (
        <LogoutModal onConfirm={handleLogout} onCancel={() => setShowLogoutModal(false)} />
      )}

      <ProgramChairWelcomeWizard
        open={showWelcomeWizard}
        onClose={handleCloseWelcome}
        coordinatorProgram={coordinatorProgram}
      />
      <FaqModal
        open={showFaq}
        onClose={() => setShowFaq(false)}
        role="coordinator"
        onReplayGuide={() => setShowWelcomeWizard(true)}
      />
      <CoordSolverStatusWidget />
      <CoordToastContainer toasts={toasts} />
    </div>
  )
}