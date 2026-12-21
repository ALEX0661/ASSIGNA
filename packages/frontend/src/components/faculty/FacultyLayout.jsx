import { useState, useEffect } from 'react'
import { Outlet, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useDepartment } from '../../hooks/useDepartment'
import { useUserPhoto } from '../../hooks/useUserPhoto'
import { useThemeLogo } from '../../hooks/useThemeLogo'
import FaqModal from '../common/FaqModal'

/* ── Nav definition ── */
const FACULTY_NAV = [
  {
    label: 'My Portal',
    links: [
      {
        to: '/schedule',
        label: 'My Schedule',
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
        to: '/profile',
        label: 'My Profile',
        icon: (
          <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
            <circle cx="12" cy="7" r="4"/>
          </svg>
        ),
      },
    ],
  },
]

/* ── Helpers ── */
function getInitials(email = '', displayName = '') {
  if (displayName) {
    const parts = displayName.trim().split(/\s+/)
    if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    return displayName.slice(0, 2).toUpperCase()
  }
  return email.slice(0, 2).toUpperCase() || 'FA'
}

/* ── Logout Modal — identical to AdminLayout ── */
function LogoutModal({ onConfirm, onCancel }) {
  return (
    <div className="logout-modal-backdrop" onClick={onCancel}>
      <div className="logout-modal-box" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
          <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
              <polyline points="16 17 21 12 16 7"/>
              <line x1="21" y1="12" x2="9" y2="12"/>
            </svg>
          </div>
          <div>
            <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>Confirm Logout</p>
            <p style={{ fontSize: 12, color: 'var(--muted2)', marginTop: 3 }}>Are you sure you want to exit?</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 9, justifyContent: 'flex-end' }}>
          <button onClick={onCancel} style={{ padding: '8px 18px', borderRadius: 10, border: '1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--ink2)', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}>
            Cancel
          </button>
          <button onClick={onConfirm} style={{ padding: '8px 18px', borderRadius: 10, border: 'none', background: 'linear-gradient(135deg,#EF4444,#C0392B)', color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif', boxShadow: '0 4px 14px rgba(192,57,43,0.3)' }}>
            Logout
          </button>
        </div>
      </div>
    </div>
  )
}

/* ── FacultyLayout ── */
export default function FacultyLayout() {
  const { logout, user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const allLinks = FACULTY_NAV.flatMap(s => s.links)
  const activeLink = allLinks.find(l => location.pathname.startsWith(l.to))
  const currentPageLabel = activeLink?.label ?? 'Faculty Portal'

  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [showFaq, setShowFaq] = useState(false)
  const { department } = useDepartment()
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768)
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768)
  const [panelColor, setPanelColor] = useState(() => localStorage.getItem('facultyPanelColor'))
  const photoDataUrl = useUserPhoto(user)
  const themeLogo = useThemeLogo()

  useEffect(() => {
    const applyTheme = (themeId) => {
      if (themeId && themeId !== 'default') {
        document.documentElement.setAttribute('data-theme', themeId)
      } else {
        document.documentElement.removeAttribute('data-theme')
      }
    }

    // Apply immediately on mount
    applyTheme(panelColor)

    const handleStorage = () => {
      const updatedColor = localStorage.getItem('facultyPanelColor')
      setPanelColor(updatedColor)
      applyTheme(updatedColor)
    }
    
    window.addEventListener('storage', handleStorage)
    window.addEventListener('facultyColorChanged', handleStorage)
    return () => {
      window.removeEventListener('storage', handleStorage)
      window.removeEventListener('facultyColorChanged', handleStorage)
      // Cleanup theme on unmount if needed (though it's fine to leave since they are logged in)
    }
  }, [panelColor])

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

  const initials  = getInitials(user?.email, user?.displayName)
  const shortName = user?.displayName || user?.email?.split('@')[0] || 'Faculty'
  const sidebarWidth = collapsed ? 58 : 220

  useEffect(() => {
    const handleTourStart = () => {
      if (isMobile) setCollapsed(true)
    }
    // 'tour-started' fires whenever any tour actually begins running,
    // including a page's own auto-start on load — 'start-tour' alone only
    // covers the header "?" button, which auto-started tours never fire.
    window.addEventListener('tour-started', handleTourStart)
    return () => window.removeEventListener('tour-started', handleTourStart)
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
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })

  async function handleLogout() { await logout(); navigate('/login/faculty') }

  return (
    <div style={{ display: 'flex', minHeight: '100dvh', fontFamily: "'Inter',sans-serif" }}>

      {/* ── Sidebar — identical structure & classes to AdminLayout ── */}
      <aside style={{
        width: isMobile ? 248 : sidebarWidth,
        background: 'var(--sb-bg)',
        display: 'flex', flexDirection: 'column', flexShrink: 0,
        boxShadow: '4px 0 20px rgba(15,23,42,0.22)', zIndex: 110,
        position: isMobile ? 'fixed' : 'sticky', top: 0, left: 0, height: '100dvh', overflow: 'visible',
        paddingBottom: isMobile ? 'env(safe-area-inset-bottom, 0px)' : 0,
        transition: 'transform 0.25s cubic-bezier(0.4,0,0.2,1), width 0.25s cubic-bezier(0.4,0,0.2,1)',
        transform: isMobile ? (collapsed ? 'translateX(-100%)' : 'translateX(0)') : 'none',
      }}>

        {/* Grid texture overlay */}
        <div style={{
          position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden',
          backgroundImage: 'linear-gradient(rgba(255,255,255,0.025) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.025) 1px,transparent 1px)',
          backgroundSize: '32px 32px',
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

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>

          {/* Logo */}
          <div className="sidebar-logo-area" style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <span className="sidebar-logo-wrap">
              <img src={themeLogo} alt="Assigna" className="sidebar-logo-img no-theme-filter" />
            </span>
            {!collapsed && (
              <div>
                <span className="sidebar-logo-name">Assigna</span>
                <span className="sidebar-logo-sub">{(department?.displayCode || department?.code) ? `${department.displayCode || department.code} · Faculty Portal` : 'Faculty Portal'}</span>
              </div>
            )}
          </div>

          {/* Nav */}
          <nav style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', paddingBottom: 8, paddingTop: 4 }}>
            {FACULTY_NAV.map(section => (
              <div key={section.label}>
                {!collapsed && <div className="nav-section-label">{section.label}</div>}
                {collapsed && <div style={{ height: 10 }} />}
                {section.links.map(({ to, label, icon }) => (
                  <NavLink
                    key={to} to={to}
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
            <div className="sidebar-avatar" style={photoDataUrl ? { padding: 0, overflow: 'hidden' } : undefined}>
              {photoDataUrl ? (
                <img src={photoDataUrl} alt={shortName} className="no-theme-filter" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : initials}
            </div>
            {!collapsed && (
              <>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="sidebar-user-email">{shortName}</div>
                  <div className="sidebar-user-role">Faculty</div>
                </div>
                <button className="sidebar-logout-btn" onClick={() => setShowLogoutModal(true)} title="Log out">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                    <polyline points="16 17 21 12 16 7"/>
                    <line x1="21" y1="12" x2="9" y2="12"/>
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
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100dvh', background: 'var(--bg)', overflow: 'hidden', marginLeft: 0 }}>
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
              <span className="topbar-title" style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)', letterSpacing: '-.3px', fontFamily: "'Sora',sans-serif", whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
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
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = 'var(--muted)' }}
              >
                ?
              </button>
            </div>
            <span className="topbar-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 99, background: 'var(--hover)', border: '1px solid var(--border)', fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', letterSpacing: '.3px', whiteSpace: 'nowrap' }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              Faculty
            </span>
          </div>
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12, marginLeft: isMobile ? 8 : 16 }}>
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
            <div className="topbar-time" style={{ display: 'flex', flexDirection: 'column', gap: 1, textAlign: 'right' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text)', fontVariantNumeric: 'tabular-nums' }}>{timeStr}</span>
              <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--muted2)' }}>{dateStr}</span>
            </div>
            {collapsed && (
              <button className="topbar-logout" onClick={() => setShowLogoutModal(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 13px', borderRadius: 9, border: '1.5px solid var(--border)', background: 'var(--hover)', color: 'var(--muted)', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif' }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'; e.currentTarget.style.color = '#EF4444' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--hover)'; e.currentTarget.style.color = 'var(--muted)' }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                  <polyline points="16 17 21 12 16 7"/>
                  <line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
                Logout
              </button>
            )}
          </div>
        </header>

        <main className="app-main-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <Outlet />
        </main>

        {isMobile && (
          <nav className="mobile-bottom-nav" aria-label="Primary navigation">
            <NavLink to="/schedule" className={({ isActive }) => `mobile-bottom-nav-item${isActive ? ' active' : ''}`}>
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">My Schedule</span>
            </NavLink>
            <NavLink to="/profile" className={({ isActive }) => `mobile-bottom-nav-item${isActive ? ' active' : ''}`}>
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">My Profile</span>
            </NavLink>
            <button
              type="button"
              className={`mobile-bottom-nav-item${!collapsed ? ' active' : ''}`}
              onClick={() => setCollapsed(c => !c)}
              aria-label="Open menu"
              aria-expanded={!collapsed}
            >
              <span className="mobile-bottom-nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/>
                </svg>
              </span>
              <span className="mobile-bottom-nav-label">Menu</span>
            </button>
          </nav>
        )}
      </div>

      {showLogoutModal && (
        <LogoutModal onConfirm={handleLogout} onCancel={() => setShowLogoutModal(false)} />
      )}
      <FaqModal open={showFaq} onClose={() => setShowFaq(false)} role="faculty" />
    </div>
  )
}