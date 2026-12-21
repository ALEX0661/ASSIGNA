import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { getSubmittedSchedules } from '../../services/api'
import WelcomeWizardModal from '../common/WelcomeWizardModal'

/* ═══════════════════════════════════════════════════════════════════════════
   1. DEAN NOTIFICATION BELL (Submitted schedules awaiting review)
   ═══════════════════════════════════════════════════════════════════════════ */
export function DeanNotificationBell({ userUid }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [submitted, setSubmitted] = useState([])
  const [loading, setLoading] = useState(false)
  const [browserPerm, setBrowserPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'))
  const wrapRef = useRef(null)
  const knownIdsRef = useRef(null)

  const storageKey = `assigna_dean_read_notifs_${userUid || 'default'}`
  const [readIds, setReadIds] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? new Set(JSON.parse(raw)) : new Set()
    } catch {
      return new Set()
    }
  })

  const persistRead = useCallback((nextSet) => {
    setReadIds(nextSet)
    try { localStorage.setItem(storageKey, JSON.stringify([...nextSet])) } catch {}
  }, [storageKey])

  const sendBrowserNotif = useCallback((title, body) => {
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body, icon: '/icon-192.png' })
      }
    } catch {}
  }, [])

  const enableBrowserAlerts = async () => {
    if (typeof Notification === 'undefined') return
    try {
      const res = await Notification.requestPermission()
      setBrowserPerm(res)
    } catch {}
  }

  const fetchNotifs = useCallback(async (silent = true) => {
    if (!silent) setLoading(true)
    try {
      const res = await getSubmittedSchedules().catch(() => ({ submitted: [] }))
      const list = Array.isArray(res) ? res : (res?.submitted || res?.schedules || [])
      setSubmitted(list.filter(s => s.status === 'submitted'))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchNotifs(false)
    // Poll every 90s while tab is visible (keeps Firestore reads minimal)
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') fetchNotifs(true)
    }, 90000)
    return () => clearInterval(id)
  }, [fetchNotifs])

  useEffect(() => {
    if (!open) return
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  const notifications = useMemo(() => (
    submitted.map(s => {
      const sid = s.scheduleId || s.id
      const prog = s.programCode || s.program || 'Program'
      const sName = s.name || `${s.semester || 'Schedule'} ${s.academicYear || ''}`.trim() || 'Schedule'
      return {
        id: `sub-${sid}-${s.submittedAt || ''}`,
        title: `${prog} submitted "${sName}"`,
        body: `Ready for your review and approval in the ${[s.semester, s.academicYear].filter(Boolean).join(' ')} queue.`,
        tag: 'Pending Review',
        href: '/dashboard/scheduler?mode=manage',
      }
    })
  ), [submitted])

  const unreadCount = useMemo(
    () => notifications.filter(n => !readIds.has(n.id)).length,
    [notifications, readIds]
  )

  useEffect(() => {
    const ids = new Set(notifications.map(n => n.id))
    if (knownIdsRef.current !== null) {
      notifications.forEach(n => {
        if (!knownIdsRef.current.has(n.id) && !readIds.has(n.id)) {
          sendBrowserNotif(`ASSIGNA — ${n.title}`, n.body)
        }
      })
    }
    knownIdsRef.current = ids
  }, [notifications, readIds, sendBrowserNotif])

  const markAllRead = () => {
    const next = new Set(readIds)
    notifications.forEach(n => next.add(n.id))
    persistRead(next)
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        title="Notifications"
        aria-label="Notifications"
        style={{
          position: 'relative',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          width: 34, height: 34, padding: 0, borderRadius: 10,
          border: `1.5px solid ${open ? 'var(--meadow)' : 'var(--border)'}`,
          background: open ? 'var(--meadow-soft)' : 'var(--surface)',
          color: open ? 'var(--meadow-text)' : 'var(--ink)',
          cursor: 'pointer', transition: 'all 0.15s', flexShrink: 0,
        }}
      >
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {unreadCount > 0 && (
          <span style={{
            position: 'absolute', top: -4, right: -4,
            minWidth: 18, height: 18, padding: '0 5px',
            borderRadius: 99, background: '#EF4444', color: '#fff',
            fontSize: 10, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '2px solid var(--surface)', boxShadow: '0 2px 6px rgba(239,68,68,0.35)',
          }}>
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 8px)', right: 0,
          width: 350, maxWidth: '92vw', maxHeight: 440,
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 14, boxShadow: 'var(--shadow-lg)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden', zIndex: 5000,
          fontFamily: "'Inter', sans-serif",
        }}>
          <div style={{
            padding: '12px 16px', borderBottom: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            background: 'var(--bg)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink)' }}>Notifications</span>
              {unreadCount > 0 && (
                <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 99, background: 'rgba(239, 68, 68, 0.12)', color: '#EF4444' }}>
                  {unreadCount} new
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {unreadCount > 0 && (
                <button type="button" onClick={markAllRead} style={{ background: 'none', border: 'none', padding: 0, fontSize: 11.5, fontWeight: 600, color: 'var(--meadow-text)', cursor: 'pointer' }}>
                  Mark all read
                </button>
              )}
              <button type="button" onClick={() => fetchNotifs(false)} title="Refresh" style={{ background: 'none', border: 'none', padding: 3, color: 'var(--muted)', cursor: 'pointer', display: 'flex' }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                </svg>
              </button>
            </div>
          </div>

          {browserPerm === 'default' && (
            <div style={{
              padding: '8px 14px', borderBottom: '1px solid var(--border)',
              background: 'var(--meadow-soft)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
            }}>
              <span style={{ fontSize: 11.5, color: 'var(--ink)', fontWeight: 500 }}>Get desktop alerts for new submissions</span>
              <button type="button" onClick={enableBrowserAlerts} style={{ padding: '4px 10px', borderRadius: 7, border: 'none', background: 'var(--meadow)', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                Enable alerts
              </button>
            </div>
          )}

          <div style={{ overflowY: 'auto', flex: 1 }}>
            {loading && notifications.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--muted)' }}>Checking notifications…</div>
            ) : notifications.length === 0 ? (
              <div style={{ padding: '32px 20px', textAlign: 'center' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>You're all caught up</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>Program Chair schedule submissions awaiting approval will appear here.</div>
              </div>
            ) : (
              notifications.map(n => {
                const isUnread = !readIds.has(n.id)
                return (
                  <div
                    key={n.id}
                    onClick={() => {
                      const next = new Set(readIds); next.add(n.id); persistRead(next)
                      setOpen(false); navigate(n.href)
                    }}
                    style={{
                      padding: '12px 16px', borderBottom: '1px solid var(--border)',
                      background: isUnread ? 'var(--meadow-soft)' : 'var(--surface)',
                      cursor: 'pointer', display: 'flex', gap: 11, alignItems: 'flex-start',
                    }}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: '50%', marginTop: 6, flexShrink: 0, background: isUnread ? 'var(--meadow)' : 'transparent' }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4, padding: '1.5px 7px', borderRadius: 99, background: 'var(--status-warn-bg)', color: 'var(--status-warn-text)', border: '1px solid var(--status-warn-border)' }}>
                        {n.tag}
                      </span>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', marginTop: 4, lineHeight: 1.35 }}>{n.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.45 }}>{n.body}</div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/* ═══════════════════════════════════════════════════════════════════════════
   2. FIRST-LOGIN STEP-BY-STEP WELCOME WIZARD FOR DEANS
   ═══════════════════════════════════════════════════════════════════════════ */
export function DeanWelcomeWizard({ open, onClose }) {
  const STEPS = [
    {
      badge: 'Welcome · Dean Quick Start',
      title: 'Welcome to ASSIGNA, Dean!',
      subtitle: 'Here is a quick 4-step overview of how to configure your department, run the scheduler, and manage Program Chair approvals.',
      points: [
        { label: '1. Set Up Faculty, Courses & Rooms', desc: 'Import your faculty specialization matrix, course list, and available lecture/lab rooms.' },
        { label: '2. Configure Scheduling Policy', desc: 'Define active days, school hours, and placement rules for GEC, Majors, NSTP, and PE.' },
        { label: '3. Generate or Open a Queue', desc: 'Run the automated CP-SAT solver directly or open a Program Chair Queue for collaborative scheduling.' },
        { label: '4. Approve, Publish & Export', desc: 'Review submitted schedules, merge into the Master Schedule, publish to faculty, and export official PDFs/Excel.' },
      ],
      cta: null,
    },
    {
      badge: 'Step 1 of 4 · Department Data',
      title: 'Manage Faculty, Courses & Rooms',
      subtitle: 'Keep your baseline data clean so the automated solver can build conflict-free schedules.',
      points: [
        { label: 'Faculty & Dual Roles', desc: 'Import faculty specializations, set deloading, and assign Program Chair or Dean + Faculty roles.' },
        { label: 'Courses & Block Counts', desc: 'Upload the curriculum Excel sheet and configure section counts per year level.' },
        { label: 'Lecture & Lab Rooms', desc: 'Maintain your room pool and assign preferred rooms to specialized courses.' },
      ],
      cta: { label: 'Open Faculty List', to: '/dashboard/faculty' },
    },
    {
      badge: 'Step 2 of 4 · Scheduling Policy',
      title: 'Tune Days, Hours & Placement Rules',
      subtitle: 'Every solver run (both Dean and Program Chair) respects your department’s Settings.',
      points: [
        { label: 'Operating Days & Hours', desc: 'Set active scheduling days and opening/closing times.' },
        { label: 'Per-Category Rules', desc: 'Control block merging, lunch rules, and day templates for GEC, Majors, NSTP, and PE.' },
      ],
      cta: { label: 'Open Settings', to: '/dashboard/settings' },
    },
    {
      badge: 'Step 3 of 4 · Scheduler & Queue',
      title: 'Generate Directly or Manage the Queue',
      subtitle: 'Choose the workflow that fits your semester under the Scheduler tab:',
      points: [
        { label: 'Direct Generation + Manual Placement', desc: 'Run Readiness Checks, optionally pin critical classes, and let the solver place the rest.' },
        { label: 'Program Chair Queue & Approvals', desc: 'Set program turn order, review submitted timetables, and merge approved schedules into the Master Schedule.' },
      ],
      cta: { label: 'Open Scheduler Hub', to: '/dashboard/scheduler' },
    },
    {
      badge: 'Step 4 of 4 · Publish & Analytics',
      title: 'Inspect, Publish & Monitor Workload',
      subtitle: 'Finalize schedules for faculty viewing and check load fairness across the department.',
      points: [
        { label: 'Schedule View & Publishing', desc: 'Drag-and-drop adjustments, conflict checks, version history, and one-click publishing.' },
        { label: 'Analytics & FAQ Anytime', desc: 'Check unit load balance and room utilization in Analytics, or click FAQ in the top bar anytime.' },
      ],
      cta: { label: 'Open Schedule View', to: '/dashboard/schedule' },
    },
  ]

  return <WelcomeWizardModal open={open} onClose={onClose} steps={STEPS} />
}
