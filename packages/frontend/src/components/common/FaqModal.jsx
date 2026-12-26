import { useState, useMemo, useEffect } from 'react'
import { useIsMobile } from '../../hooks/useIsMobile'
import LegalModal from './LegalModal'

const FAQ_BY_ROLE = {
  dean: [
    {
      category: 'Load Planning',
      q: 'What is the difference between "Schedule first" and "Plan loads first"?',
      a: 'Schedule first (Recommended) builds a conflict-free timetable first and then assigns the best-fit faculty automatically. Plan loads first lets you pre-assign faculty to sections in the Load Plan modal before solving; the scheduler then builds the timetable around those assignments (with automatic fallback if rooms get tight, unless Strict mode is checked).',
      path: 'Scheduler → Faculty Assignment → Open Load Plan',
    },
    {
      category: 'Load Planning',
      q: 'How does ASSIGNA calculate faculty unit caps, preparations, and deloading?',
      a: 'Full-time regular caps scale with unique course preparations (defaults: 1–2 courses = 24u, 3–4 = 21u, 5+ = 18u) minus any administrative deloading. Up to 6 excess units may be placed inside 8 AM–5 PM by default; additional excess must go outside that window. Part-time faculty default to 15u regular + 3u buffer (18u ceiling). Deans can customize these limits in Settings.',
      path: 'Faculty → Profile → Deloading & Status',
    },
    {
      category: 'Load Planning',
      q: 'What happens if I archive a faculty member who is already in a Load Plan?',
      a: 'Their existing Load Plan assignments are immediately flagged as errors with a dedicated warning banner inside the Load Plan modal. Archived instructors cannot be scheduled — you can reassign their sections individually or click "Unassign all" to release them back to the solver in one click.',
      path: 'Faculty → Archive · Scheduler → Load Plan',
    },
    {
      category: 'Manual Placement',
      q: 'How does Manual Placement work with the Load Plan and faculty assignments?',
      a: 'Keep "Load Plan: On" in the Manual Placement header to automatically pre-select each section’s planned faculty and filter recommended & auto-filled slots so instructors never double-book. Assigning a faculty member links Lecture and Lab sessions of that section together. Open the Faculty drawer to see slot-aware Best Match rankings, unit load meters, and click Info to inspect a faculty member’s live schedule and specializations.',
      path: 'Scheduler → Manual Placement → Load Plan / Faculty',
    },
    {
      category: 'Manual Placement',
      q: 'How do I resolve conflicts or protect my progress while manually plotting?',
      a: 'Drag dashed preview blocks directly on the weekly calendar to move them. Faculty, Room, Section, and Policy conflicts appear live in the status bar with exact clash details. Use Ctrl+Z / Ctrl+Y to undo or redo, Ctrl+S to save a Savepoint, and rest assured that reloading or pressing Back asks for confirmation while you have active edits.',
      path: 'Manual Placement → Weekly Preview & Savepoints',
    },
    {
      category: 'Courses & Settings',
      q: 'How do Practicum, OJT, or Online-only courses work (no physical room)?',
      a: 'In the Course List, enable "No physical room (Online)" on any course that does not need a physical classroom. ASSIGNA also flags likely candidates (such as Practicum/OJT titles or courses with 5+ lab units) with a one-click suggestion. Marked courses are scheduled online without consuming physical lecture or lab rooms.',
      path: 'Courses → Edit Course → No physical room (Online)',
    },
    {
      category: 'Courses & Settings',
      q: 'Can I customize how lecture and laboratory units convert to weekly hours?',
      a: 'Yes. Open Settings → Placement Rules to configure the department’s Unit-to-Hour Conversion (default: 1 Lecture unit = 1 hour, 1 Lab unit = 3 hours). Changes automatically apply to the solver, Manual Placement, Readiness Check, and Policy Audit.',
      path: 'Settings → Placement Rules → Unit-to-Hour Conversion',
    },
    {
      category: 'Scheduling & Queues',
      q: 'What is the difference between generating a schedule myself vs. using the Program Chair Queue?',
      a: 'You can either run the full department CP-SAT solver directly from Scheduler → Generate, or open a Program Chair Queue so each Program Chair (BSCS, BSIT, BSEMC, etc.) generates and submits their own program timetable in turn. Approved submissions are merged automatically into one conflict-free Master Schedule.',
      path: 'Scheduler → Generate / Manage Queue',
    },
    {
      category: 'Scheduling & Queues',
      q: 'How do I approve, return, or edit a Program Chair’s submitted schedule?',
      a: 'Open Scheduler → Manage Queue & Approvals (or click any notification in the bell icon). In Submissions, you can inspect the timetable, make direct edits, approve it into the Master Schedule, or return it to Draft with revision notes.',
      path: 'Scheduler → Manage Queue & Approvals',
    },
    {
      category: 'Scheduling & Queues',
      q: 'What should I do if the solver reports a schedule is infeasible?',
      a: 'Run the Readiness Check before solving to spot room, time-window, or faculty bottlenecks. You can also open Settings → Placement Rules to relax strict lunch or merge rules, mark Practicum/OJT courses as Online, or use Manual Placement to pin tricky classes first.',
      path: 'Scheduler → Readiness Check · Settings',
    },
    {
      category: 'Roles & Export',
      q: 'Can a Dean also log in as a Faculty member to view their own teaching load?',
      a: 'Yes! Open a faculty profile under Faculty → Role & Permissions and enable both Dean and Faculty. When signing in on the Login page, simply choose either the Dean or Faculty tab to enter that portal.',
      path: 'Faculty → Profile → Role & Permissions',
    },
    {
      category: 'Roles & Export',
      q: 'When can faculty members see their schedules, and what export formats are supported?',
      a: 'Faculty members only see schedules that have been Published (Finalized). You can publish a schedule from Schedule View or the Master Schedule tab, and export official Excel (.xlsx), PDF load sheets, or .ics calendar files anytime.',
      path: 'Schedules → Publish & Export',
    },
  ],
  coordinator: [
    {
      category: 'Queue & Turns',
      q: 'Why is the Generate button locked on my Scheduler page?',
      a: 'Schedules are generated one program at a time so shared rooms and faculty never double-book. You can prepare courses, rooms, and manual placement plans anytime, and once it becomes your program’s turn, the Notification Bell will alert you and unlock generation.',
      path: 'Scheduler → Queue Status',
    },
    {
      category: 'Manual Placement',
      q: 'Can I pin specific classes or faculty before running the solver?',
      a: 'Yes. Open Manual Placement to pin priority classes into exact days, times, and rooms — or use Auto-fill to place filtered classes automatically. Lecture and Lab sessions of the same section stay linked, and the solver schedules everything else around your pins.',
      path: 'Scheduler → Manual Placement',
    },
    {
      category: 'Courses & Rooms',
      q: 'How do I set blocks (sections), preferred labs, or Online-only courses?',
      a: 'Go to Courses → Configure Blocks to set how many sections (A, B, C…) each year level has, and toggle "No physical room (Online)" for Practicum/OJT courses. Use the Rooms page to choose which Lecture and Laboratory rooms the solver may use for your program.',
      path: 'Courses & Rooms',
    },
    {
      category: 'Solver & Edits',
      q: 'Can I manually adjust classes after generating a schedule?',
      a: 'Yes. Open any draft in My Schedules to view the interactive timetable, drag and drop sessions to new time slots, or click a session card to change its room or assigned faculty with live conflict checking.',
      path: 'My Schedules → Interactive Timetable',
    },
    {
      category: 'Notifications',
      q: 'How do notifications work? Can I get desktop alerts?',
      a: 'The Notification Bell checks regularly for queue turns, approvals, and revision notes from the Dean. Open the bell dropdown and click "Enable alerts" to also receive native browser notifications even when this tab is in the background.',
      path: 'Top Bar → Notification Bell',
    },
    {
      category: 'Submissions',
      q: 'What happens after I submit my schedule to the Dean?',
      a: 'Your schedule moves to "Submitted" status for the Dean’s review. If approved, it is merged into the Master Schedule. If revisions are needed, the Dean returns it to Draft with feedback that appears in your Notification Bell.',
      path: 'My Schedules → Submit for Approval',
    },
  ],
  faculty: [
    {
      category: 'Schedule Visibility',
      q: 'Why don’t I see a schedule yet for the new semester?',
      a: 'Only finalized and published schedules appear in the Faculty Portal. Once the Dean publishes the official schedule for the semester, your assigned classes will automatically appear on My Schedule.',
      path: 'My Schedule',
    },
    {
      category: 'Profile & Preferences',
      q: 'How do I update my course specializations or preferred teaching hours?',
      a: 'Open My Profile to manage your specialization ratings (1–5 stars), priority courses, preferred days/time windows, and theme color. Save your changes so the scheduler and Load Planner consider your preferences in future terms.',
      path: 'My Profile → Specializations & Preferences',
    },
    {
      category: 'Workload Rules',
      q: 'How is my teaching load and regular unit cap calculated?',
      a: 'Full-time regular caps depend on your distinct course preparations (defaults: 24u for 1–2 courses, 21u for 3–4, 18u for 5+) minus any administrative deloading. Part-time instructors default to a 15u regular load with a 3u buffer (18u max). Your Dean may adjust these limits in Settings.',
      path: 'My Schedule → Load Summary',
    },
    {
      category: 'Exports',
      q: 'Can I export my teaching schedule to my calendar or PDF?',
      a: 'Yes — use the Export menu on My Schedule to download your load as an official PDF, Excel sheet (.xlsx), or .ics calendar file for Google Calendar, Apple Calendar, or Outlook.',
      path: 'My Schedule → Export',
    },
  ],
  super_admin: [
    {
      category: 'Departments & Workspaces',
      q: 'How do isolated college workspaces work?',
      a: 'Each college (e.g. CCS, CBA, CAHS) has its own isolated data workspace covering branding, degree programs, minor course prefixes, rooms, courses, faculty, schedules, and assigned Deans — changes in one college never leak into another.',
      path: 'Departments → Colleges & Departments',
    },
    {
      category: 'Departments & Workspaces',
      q: 'How do I create a department, customize branding, or assign a Dean?',
      a: 'Click + Add Department from the Dashboard or Departments tab to pick a college preset (or custom setup) and provision its initial Dean. Open Manage on any college card to edit its acronym, accent color, logo, degree programs, or minor prefixes, or click + Dean to add another Dean login.',
      path: 'Departments → + Add Department / Manage',
    },
    {
      category: 'Account Control',
      q: 'What are the different role tiers and can someone hold multiple roles?',
      a: 'ASSIGNA supports Faculty, Program Chair (faculty + schedule drafting for one program), Dean (department admin), Dean + Faculty (teaches courses and manages the department), and Super Admin (platform-wide oversight). Use Account Control to assign or change a user’s role preset.',
      path: 'Account Control → Edit Account',
    },
    {
      category: 'Account Control',
      q: 'What is the difference between suspending an account, revoking sessions, and resetting a password?',
      a: 'Suspending disables sign-in and immediately revokes active sessions while preserving records. Revoking sessions signs the user out everywhere without disabling their account. Resetting a password issues a new or temporary password and revokes existing sessions.',
      path: 'Account Control → Row Actions',
    },
    {
      category: 'System Monitor & Caches',
      q: 'When should I use Refresh All Caches vs. Clear Event Cache?',
      a: 'Refresh All Caches reloads Firestore master data (courses, faculty, rooms, time, and days) and clears schedule event caches across all departments — useful after a fallback recovery or bulk external update. Clear Event Cache only empties cached timetable views.',
      path: 'System Monitor → Runtime Health',
    },
    {
      category: 'System Monitor & Caches',
      q: 'What does live vs. fallback cache status mean, and can I stop a live solve?',
      a: 'Live means data came directly from Firestore. Fallback means the server is temporarily serving the last disk snapshot after a quota or connectivity blip — refresh caches once Firestore stabilizes. Active CP-SAT solves appear under System Monitor with a cancel control if a job stalls.',
      path: 'System Monitor → Caches & Solvers',
    },
    {
      category: 'Audit Log & Console',
      q: 'What does the System Audit Log track and how do I export it?',
      a: 'The Audit Log records cross-department changes to courses, faculty profiles & specializations, rooms, policies, roles, schedules, accounts, departments, and system operations. Filter by category, department, or keyword and click Export CSV for a downloadable report.',
      path: 'Audit Log → Export CSV',
    },
    {
      category: 'Audit Log & Console',
      q: 'Where do I change theme/dark mode or open Quick Command?',
      a: 'Click Appearance in the left sidebar to switch between the 14 accent themes and toggle Dark Mode. Press Ctrl+K (or Cmd+K on Mac) anytime to open Quick Command for fast navigation and actions.',
      path: 'Sidebar → Appearance · Ctrl+K',
    },
  ],
}

export default function FaqModal({ open, onClose, role = 'dean', onReplayGuide, replayLabel = 'Replay Welcome Walkthrough' }) {
  const isMobile = useIsMobile()
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('All')
  // null means "auto-open the first visible item"; a Set holds explicit user toggles
  const [openKeys, setOpenKeys] = useState(null)
  const [legalType, setLegalType] = useState(null)

  const items = FAQ_BY_ROLE[role] || FAQ_BY_ROLE.dean

  const categories = useMemo(() => {
    const seen = []
    for (const it of items) {
      if (!seen.includes(it.category)) seen.push(it.category)
    }
    return ['All', ...seen]
  }, [items])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter(it => {
      if (activeCategory !== 'All' && it.category !== activeCategory) return false
      if (!q) return true
      return (
        it.q.toLowerCase().includes(q) ||
        it.a.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        (it.path && it.path.toLowerCase().includes(q))
      )
    })
  }, [items, activeCategory, query])

  const effectiveOpenKeys = useMemo(() => {
    if (openKeys !== null) return openKeys
    return filtered.length > 0 ? new Set([filtered[0].q]) : new Set()
  }, [openKeys, filtered])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'Escape' && !legalType) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, legalType, onClose])

  if (!open) return null

  const roleTitle =
    role === 'super_admin' ? 'System Admin'
    : role === 'dean' ? 'Dean'
    : role === 'coordinator' ? 'Program Chair'
    : 'Faculty'
  const allExpanded = filtered.length > 0 && filtered.every(it => effectiveOpenKeys.has(it.q))

  const toggleItem = (qKey) => {
    const base = openKeys !== null ? openKeys : effectiveOpenKeys
    const next = new Set(base)
    if (next.has(qKey)) next.delete(qKey)
    else next.add(qKey)
    setOpenKeys(next)
  }

  const toggleExpandAll = () => {
    if (allExpanded) setOpenKeys(new Set())
    else setOpenKeys(new Set(filtered.map(it => it.q)))
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="faq-modal-title"
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 10000,
        background: 'var(--backdrop)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isMobile ? 10 : 16,
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 680, maxWidth: '100%', maxHeight: isMobile ? '92dvh' : '88vh',
          background: 'var(--surface)', borderRadius: isMobile ? 16 : 20,
          border: '1px solid var(--border)', boxShadow: 'var(--shadow-lg)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div style={{
          flexShrink: 0,
          padding: isMobile ? '14px 16px 12px' : '18px 24px 16px',
          background: 'linear-gradient(135deg, var(--meadow-mid) 0%, var(--meadow-deep) 100%)',
          color: '#fff',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div>
              <span style={{
                fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.9,
                padding: '2px 9px', borderRadius: 99, background: 'rgba(255,255,255,0.18)', color: '#fff',
              }}>
                {roleTitle} Help Center · {items.length} topics
              </span>
              <h2 id="faq-modal-title" style={{ margin: '7px 0 0', fontSize: isMobile ? 18 : 21, fontWeight: 800, fontFamily: "'Sora', sans-serif" }}>
                Frequently Asked Questions
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close FAQ"
              style={{
                width: 30, height: 30, padding: 0, borderRadius: 8, flexShrink: 0,
                border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.15)',
                color: '#fff', cursor: 'pointer', fontSize: 16, fontWeight: 700,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              ×
            </button>
          </div>

          {/* Search input */}
          <div style={{ marginTop: isMobile ? 10 : 13, position: 'relative' }}>
            <style>{`
              .faq-search-input::placeholder { color: rgba(255, 255, 255, 0.78) !important; opacity: 1; }
              .faq-search-input:focus {
                background: rgba(255, 255, 255, 0.22) !important;
                border-color: rgba(255, 255, 255, 0.65) !important;
                box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.18) !important;
                color: #FFFFFF !important;
              }
            `}</style>
            <svg
              width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.85)"
              strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
              style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            >
              <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              className="faq-search-input"
              value={query}
              onChange={e => { setQuery(e.target.value); setOpenKeys(null) }}
              placeholder="Search topics (e.g. load plan, manual, online, units, archive, export)..."
              aria-label="Search frequently asked questions"
              style={{
                width: '100%', boxSizing: 'border-box',
                padding: isMobile ? '8px 34px 8px 34px' : '9px 36px 9px 36px',
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.34)',
                background: 'rgba(255,255,255,0.16)', color: '#FFFFFF',
                fontSize: 12.5, outline: 'none',
              }}
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                style={{
                  position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                  width: 22, height: 22, borderRadius: 6, border: 'none',
                  background: 'rgba(255,255,255,0.2)', color: '#fff',
                  fontSize: 13, fontWeight: 700, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Category filter bar + expand/collapse control */}
        <div style={{
          flexShrink: 0,
          padding: isMobile ? '9px 14px' : '10px 22px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--bg)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
            {categories.map(cat => {
              const active = activeCategory === cat
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => { setActiveCategory(cat); setOpenKeys(null) }}
                  style={{
                    padding: '4px 10px',
                    borderRadius: 999,
                    border: `1px solid ${active ? 'var(--meadow-border)' : 'var(--border)'}`,
                    background: active ? 'var(--meadow-soft)' : 'var(--surface)',
                    color: active ? 'var(--meadow-text)' : 'var(--muted)',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                  }}
                >
                  {cat}
                </button>
              )
            })}
          </div>
          {filtered.length > 1 && (
            <button
              type="button"
              onClick={toggleExpandAll}
              style={{
                background: 'none', border: 'none', padding: '3px 6px',
                fontSize: 11, fontWeight: 700, color: 'var(--meadow-text)',
                cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
              }}
            >
              {allExpanded ? 'Collapse all' : 'Expand all'}
            </button>
          )}
        </div>

        {/* Body */}
        <div style={{
          padding: isMobile ? '12px 14px' : '16px 22px',
          overflowY: 'auto', WebkitOverflowScrolling: 'touch',
          flex: 1, minHeight: 0,
          display: 'flex', flexDirection: 'column', gap: isMobile ? 8 : 9,
        }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
              <div style={{ fontWeight: 700, color: 'var(--ink)', marginBottom: 4 }}>
                No matching questions found
              </div>
              <div>
                Try another keyword or{' '}
                <button
                  type="button"
                  onClick={() => { setQuery(''); setActiveCategory('All') }}
                  style={{ background: 'none', border: 'none', padding: 0, color: 'var(--meadow-text)', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}
                >
                  show all topics
                </button>.
              </div>
            </div>
          ) : (
            filtered.map((item) => {
              const isOpen = effectiveOpenKeys.has(item.q)
              return (
                <div
                  key={item.q}
                  style={{
                    flexShrink: 0,
                    borderRadius: 12,
                    border: `1px solid ${isOpen ? 'var(--meadow-border)' : 'var(--border)'}`,
                    background: isOpen ? 'var(--meadow-soft)' : 'var(--bg)',
                    overflow: 'hidden', transition: 'border-color 0.15s, background 0.15s',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggleItem(item.q)}
                    aria-expanded={isOpen}
                    style={{
                      width: '100%', textAlign: 'left', padding: isMobile ? '11px 13px' : '13px 16px',
                      background: 'transparent', border: 'none', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
                      fontFamily: 'inherit',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <span style={{
                        fontSize: 9.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.6,
                        color: 'var(--meadow-text)', display: 'block', marginBottom: 2,
                      }}>
                        {item.category}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.38 }}>
                        {item.q}
                      </span>
                    </div>
                    <svg
                      width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--muted)"
                      strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"
                      style={{ flexShrink: 0, transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}
                    >
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </button>
                  {isOpen && (
                    <div style={{
                      padding: isMobile ? '0 13px 12px' : '0 16px 14px',
                      fontSize: 12.5, color: 'var(--ink2)', lineHeight: 1.6,
                      display: 'flex', flexDirection: 'column', gap: 8,
                    }}>
                      <div>{item.a}</div>
                      {item.path && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{
                            fontSize: 10.5, fontWeight: 700,
                            padding: '2px 8px', borderRadius: 6,
                            background: 'var(--surface)', border: '1px solid var(--border)',
                            color: 'var(--muted)',
                          }}>
                            Where to find it: <strong style={{ color: 'var(--ink)' }}>{item.path}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>

        {/* Footer */}
        <div style={{
          flexShrink: 0,
          padding: isMobile ? '10px 14px' : '12px 22px',
          borderTop: '1px solid var(--border)', background: 'var(--bg)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: isMobile ? 8 : 10, flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 10, flexWrap: 'wrap', minWidth: 0 }}>
            {onReplayGuide && (
              <button
                type="button"
                onClick={() => { onClose(); onReplayGuide() }}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: isMobile ? '6px 10px' : '7px 13px', borderRadius: 8,
                  border: '1px solid var(--meadow-border)', background: 'var(--meadow-soft)',
                  color: 'var(--meadow-text)', fontSize: isMobile ? 11.5 : 12, fontWeight: 700, cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                {replayLabel}
              </button>
            )}
            <button type="button" onClick={() => setLegalType('terms')} style={{ background: 'none', border: 'none', padding: '4px 6px', fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit' }}>
              Terms
            </button>
            <button type="button" onClick={() => setLegalType('privacy')} style={{ background: 'none', border: 'none', padding: '4px 6px', fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit' }}>
              Privacy Policy
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              marginLeft: 'auto',
              padding: isMobile ? '7px 16px' : '8px 20px', borderRadius: 8, border: 'none',
              background: 'var(--meadow)', color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Done
          </button>
        </div>
      </div>
      <LegalModal type={legalType} onClose={() => setLegalType(null)} />
    </div>
  )
}
