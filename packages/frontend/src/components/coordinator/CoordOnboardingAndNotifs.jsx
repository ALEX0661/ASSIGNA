import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { coordCheckTurn, coordListSchedules } from '../../services/api'
import WelcomeWizardModal from '../common/WelcomeWizardModal'

/* ═══════════════════════════════════════════════════════════════════════════
   1. PROGRAM CHAIR NOTIFICATION BELL
   ═══════════════════════════════════════════════════════════════════════════ */
export function CoordNotificationBell({ coordinatorProgram, userUid, onToast }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [turnData, setTurnData] = useState(null)
  const [schedules, setSchedules] = useState([])
  const [loading, setLoading] = useState(false)
  const wrapRef = useRef(null)
  const prevTurnRef = useRef(null)

  const storageKey = `assigna_chair_read_notifs_${userUid || coordinatorProgram || 'default'}`
  const [readIds, setReadIds] = useState(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? new Set(JSON.parse(raw)) : new Set()
    } catch {
      return new Set()
    }
  })

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      setReadIds(raw ? new Set(JSON.parse(raw)) : new Set())
    } catch {
      setReadIds(new Set())
    }
  }, [storageKey])

  const persistRead = useCallback((nextSet) => {
    setReadIds(nextSet)
    try {
      localStorage.setItem(storageKey, JSON.stringify([...nextSet]))
    } catch {}
  }, [storageKey])

  const [browserPerm, setBrowserPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'))
  const knownIdsRef = useRef(null)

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
      if (res === 'granted' && onToast) {
        onToast('Browser notifications enabled!', 'success', 3000)
      }
    } catch {}
  }

  const fetchNotifData = useCallback(async (silent = true) => {
    if (!silent) setLoading(true)
    try {
      const [turnRes, schedRes] = await Promise.all([
        coordCheckTurn().catch(() => null),
        coordListSchedules(25).catch(() => ({ schedules: [] })),
      ])
      if (turnRes) {
        const nowMyTurn = !!(turnRes.isMyTurn ?? turnRes.is_my_turn)
        if (prevTurnRef.current === false && nowMyTurn) {
          const msg = `It's now ${coordinatorProgram || 'your'}'s turn in the scheduling queue!`
          if (onToast) onToast(msg, 'success', 4500)
          sendBrowserNotif('ASSIGNA — Your Turn to Schedule', msg)
        }
        prevTurnRef.current = nowMyTurn
        setTurnData(turnRes)
      }
      const list = Array.isArray(schedRes) ? schedRes : (schedRes?.schedules || [])
      setSchedules(list)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [coordinatorProgram, onToast, sendBrowserNotif])

  useEffect(() => {
    fetchNotifData(false)
    // Poll every 90s while tab is visible (keeps Firestore reads minimal)
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') fetchNotifData(true)
    }, 90000)
    const onRefresh = () => fetchNotifData(true)
    window.addEventListener('coord-refresh-notifs', onRefresh)
    return () => {
      clearInterval(id)
      window.removeEventListener('coord-refresh-notifs', onRefresh)
    }
  }, [fetchNotifData])

  useEffect(() => {
    if (!open) return
    const handleOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  const notifications = useMemo(() => {
    const items = []
    const hasQueue = !!(turnData && (turnData.queueId || turnData.queue_id || turnData.hasActiveQueue || turnData.status === 'active' || (turnData.queueOrder || turnData.order)?.length))
    const isMyTurn = !!(turnData?.isMyTurn ?? turnData?.is_my_turn)
    const currentProg = turnData?.currentProgram ?? turnData?.current_program ?? ''
    const sem = turnData?.semester || ''
    const ay = turnData?.academicYear || turnData?.academic_year || ''
    const qId = turnData?.queueId || turnData?.queue_id || `${sem}-${ay}`

    if (hasQueue && isMyTurn) {
      items.push({
        id: `turn-active-${qId}-${coordinatorProgram}`,
        kind: 'turn',
        title: "It's your turn to schedule!",
        body: `${coordinatorProgram || 'Your program'} is active in the ${[sem, ay].filter(Boolean).join(' ')} queue. Open the Scheduler to generate and submit your schedule.`,
        tag: 'Your Turn',
        href: '/coordinator/scheduler',
      })
    } else if (hasQueue && currentProg && currentProg !== coordinatorProgram) {
      items.push({
        id: `queue-waiting-${qId}-${currentProg}`,
        kind: 'info',
        title: `Queue Active · ${currentProg} is up`,
        body: `Currently waiting on ${currentProg} in the ${[sem, ay].filter(Boolean).join(' ')} scheduling queue. You can still prepare courses and rooms.`,
        tag: 'Queue',
        href: '/coordinator/scheduler',
      })
    }

    schedules.forEach(s => {
      const sName = s.name || `${s.semester || 'Schedule'} ${s.academicYear || ''}`.trim() || 'Schedule'
      const stamp = s.updatedAt || s.approvedAt || s.submittedAt || ''
      if (s.status === 'draft' && s.rejectionFeedback) {
        items.push({
          id: `feedback-${s.id}-${s.rejectionFeedback.slice(0, 24)}`,
          kind: 'feedback',
          title: `Note on "${sName}"`,
          body: s.rejectionFeedback,
          tag: 'Needs Revision',
          time: stamp,
          href: `/coordinator/schedules/${s.id}`,
        })
      } else if (s.status === 'draft' && s.unfinalizedNote) {
        items.push({
          id: `unfinalized-${s.id}-${s.unfinalizedNote.slice(0, 24)}`,
          kind: 'warning',
          title: `Returned to Draft: "${sName}"`,
          body: s.unfinalizedNote,
          tag: 'Returned',
          time: stamp,
          href: `/coordinator/schedules/${s.id}`,
        })
      } else if (s.status === 'approved') {
        items.push({
          id: `approved-${s.id}`,
          kind: 'approved',
          title: `Schedule Approved: "${sName}"`,
          body: `Approved by the Dean and merged into the ${[s.semester, s.academicYear].filter(Boolean).join(' ')} Master Schedule.`,
          tag: 'Approved',
          time: s.approvedAt || stamp,
          href: `/coordinator/schedules/${s.id}`,
        })
      } else if (s.status === 'submitted') {
        items.push({
          id: `submitted-${s.id}`,
          kind: 'submitted',
          title: `Awaiting Review: "${sName}"`,
          body: 'Submitted to the Dean for review.',
          tag: 'Submitted',
          time: s.submittedAt || stamp,
          href: `/coordinator/schedules/${s.id}`,
        })
      }
    })

    return items
  }, [turnData, schedules, coordinatorProgram])

  const unreadCount = useMemo(
    () => notifications.filter(n => !readIds.has(n.id)).length,
    [notifications, readIds]
  )

  useEffect(() => {
    const ids = new Set(notifications.map(n => n.id))
    if (knownIdsRef.current !== null) {
      notifications.forEach(n => {
        if (!knownIdsRef.current.has(n.id) && !readIds.has(n.id) && n.kind !== 'turn') {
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

  const handleItemClick = (n) => {
    const next = new Set(readIds)
    next.add(n.id)
    persistRead(next)
    setOpen(false)
    if (n.href) navigate(n.href)
  }

  const KIND_STYLE = {
    turn:      { bg: 'rgba(22, 163, 74, 0.12)', color: '#15803D', border: 'rgba(22, 163, 74, 0.3)' },
    approved:  { bg: 'rgba(22, 163, 74, 0.12)', color: '#15803D', border: 'rgba(22, 163, 74, 0.3)' },
    feedback:  { bg: 'rgba(239, 68, 68, 0.1)',  color: '#DC2626', border: 'rgba(239, 68, 68, 0.28)' },
    warning:   { bg: 'rgba(245, 158, 11, 0.12)', color: '#D97706', border: 'rgba(245, 158, 11, 0.3)' },
    submitted: { bg: 'rgba(245, 158, 11, 0.1)',  color: '#B45309', border: 'rgba(245, 158, 11, 0.25)' },
    info:      { bg: 'rgba(37, 99, 235, 0.1)',   color: '#2563EB', border: 'rgba(37, 99, 235, 0.25)' },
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
          width: 360, maxWidth: '92vw', maxHeight: 460,
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 14, boxShadow: '0 18px 48px rgba(15,23,42,0.2)',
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
                <span style={{
                  fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 99,
                  background: 'rgba(239, 68, 68, 0.12)', color: '#EF4444',
                }}>
                  {unreadCount} new
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  style={{
                    background: 'none', border: 'none', padding: 0,
                    fontSize: 11.5, fontWeight: 600, color: 'var(--meadow-text)', cursor: 'pointer',
                  }}
                >
                  Mark all read
                </button>
              )}
              <button
                type="button"
                onClick={() => fetchNotifData(false)}
                title="Refresh"
                style={{
                  background: 'none', border: 'none', padding: 3,
                  color: 'var(--muted)', cursor: 'pointer', display: 'flex',
                }}
              >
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
              background: 'var(--meadow-soft)', display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', gap: 10,
            }}>
              <span style={{ fontSize: 11.5, color: 'var(--ink)', fontWeight: 500 }}>
                Get desktop alerts when updates arrive
              </span>
              <button
                type="button"
                onClick={enableBrowserAlerts}
                style={{
                  padding: '4px 10px', borderRadius: 7, border: 'none',
                  background: 'var(--meadow)', color: '#fff', fontSize: 11, fontWeight: 700,
                  cursor: 'pointer', whiteSpace: 'nowrap',
                }}
              >
                Enable alerts
              </button>
            </div>
          )}

          <div style={{ overflowY: 'auto', flex: 1 }}>
            {loading && notifications.length === 0 ? (
              <div style={{ padding: 28, textAlign: 'center', fontSize: 12.5, color: 'var(--muted)' }}>
                Checking notifications…
              </div>
            ) : notifications.length === 0 ? (
              <div style={{ padding: '32px 20px', textAlign: 'center' }}>
                <div style={{
                  width: 38, height: 38, borderRadius: '50%', background: 'var(--hover)',
                  color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  margin: '0 auto 10px',
                }}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                </div>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>You're all caught up</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 3 }}>
                  Queue turns, schedule approvals, and revision notes will appear here.
                </div>
              </div>
            ) : (
              notifications.map(n => {
                const isUnread = !readIds.has(n.id)
                const st = KIND_STYLE[n.kind] || KIND_STYLE.info
                return (
                  <div
                    key={n.id}
                    onClick={() => handleItemClick(n)}
                    style={{
                      padding: '12px 16px',
                      borderBottom: '1px solid var(--border)',
                      background: isUnread ? 'var(--meadow-soft, rgba(22,163,74,0.05))' : 'var(--surface)',
                      cursor: 'pointer',
                      display: 'flex', gap: 11, alignItems: 'flex-start',
                      transition: 'background 0.15s',
                    }}
                  >
                    <span style={{
                      width: 8, height: 8, borderRadius: '50%', marginTop: 6, flexShrink: 0,
                      background: isUnread ? st.color : 'transparent',
                    }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 3 }}>
                        <span style={{
                          fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4,
                          padding: '1.5px 7px', borderRadius: 99,
                          background: st.bg, color: st.color, border: `1px solid ${st.border}`,
                        }}>
                          {n.tag}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.35 }}>
                        {n.title}
                      </div>
                      <div style={{
                        fontSize: 11.5, color: n.kind === 'feedback' ? '#DC2626' : 'var(--muted)',
                        marginTop: 3, lineHeight: 1.45,
                        padding: n.kind === 'feedback' ? '6px 9px' : 0,
                        borderRadius: n.kind === 'feedback' ? 7 : 0,
                        background: n.kind === 'feedback' ? 'rgba(239, 68, 68, 0.08)' : 'transparent',
                        border: n.kind === 'feedback' ? '1px solid rgba(239, 68, 68, 0.22)' : 'none',
                      }}>
                        {n.body}
                      </div>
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
   2. FIRST-LOGIN STEP-BY-STEP WELCOME WIZARD FOR PROGRAM CHAIRS
   ═══════════════════════════════════════════════════════════════════════════ */
export function ProgramChairWelcomeWizard({ open, onClose, coordinatorProgram }) {
  const progLabel = coordinatorProgram || 'your program'

  const STEPS = [
    {
      badge: 'Welcome · Step-by-Step Guide',
      title: `Welcome, ${progLabel} Program Chair!`,
      subtitle: 'Here is a quick 4-step walkthrough of how scheduling works in ASSIGNA so you can build and submit conflict-free timetables with confidence.',
      points: [
        { label: '1. Review Courses & Sections', desc: 'Verify your curriculum, units, and number of student blocks per year level.' },
        { label: '2. Select Program Rooms', desc: 'Choose which Lecture and Laboratory rooms your program will use.' },
        { label: '3. Generate When It’s Your Turn', desc: 'Run the automated CP-SAT solver during your program’s turn in the queue.' },
        { label: '4. Fine-Tune & Submit to Dean', desc: 'Inspect your timetable, make drag-and-drop adjustments if needed, and submit for approval.' },
      ],
      cta: null,
    },
    {
      badge: 'Step 1 of 4 · Curriculum & Blocks',
      title: 'Prepare Your Courses & Block Counts',
      subtitle: `Before generating a schedule, check that ${progLabel}'s courses for the semester are complete.`,
      points: [
        { label: 'Check Course Units & Lab Hours', desc: 'Ensure Lecture and Lab units are accurate so the solver allocates the right session durations.' },
        { label: 'Set Block Counts per Year Level', desc: 'Use "Configure Blocks" on the Courses page to set how many sections (A, B, C…) each year level has.' },
        { label: 'Optional Preferred Rooms', desc: 'Lock specific courses to specialized labs if needed.' },
      ],
      cta: { label: 'Open Courses Page', to: '/coordinator/courses' },
    },
    {
      badge: 'Step 2 of 4 · Room Pool',
      title: 'Select Rooms for Your Program',
      subtitle: `Pick which Lecture and Laboratory rooms the solver is allowed to use for ${progLabel}.`,
      points: [
        { label: 'Lecture & Lab Room Selection', desc: 'If your semester includes laboratory courses, make sure at least one Lab room is selected.' },
        { label: 'Shared Room Awareness', desc: 'Rooms already booked by programs ahead of you in the queue are automatically respected by the solver.' },
      ],
      cta: { label: 'Open Rooms Page', to: '/coordinator/rooms' },
    },
    {
      badge: 'Step 3 of 4 · Automated Solver Wizard',
      title: 'Generate Your Schedule in 4 Stages',
      subtitle: 'When the Dean opens a scheduling queue and it becomes your turn, head to the Scheduler page:',
      points: [
        { label: 'Stage 1 — Setup', desc: 'Confirm your turn status and room pool for the active semester.' },
        { label: 'Stage 2 — Readiness Check', desc: 'Automatic diagnostic verifies courses, room capacity, and faculty availability before solving.' },
        { label: 'Stage 3 — Generate', desc: 'Run the constraint solver (or adjust per-run rules if capacity is tight).' },
        { label: 'Stage 4 — Review & Save Draft', desc: 'Preview the generated events and save them as a draft schedule.' },
      ],
      cta: { label: 'Open Scheduler Wizard', to: '/coordinator/scheduler' },
    },
    {
      badge: 'Step 4 of 4 · Review, Export & Submit',
      title: 'Inspect, Export & Submit for Approval',
      subtitle: 'Manage all your drafts and official schedules in My Schedules and Schedule View:',
      points: [
        { label: 'Interactive Schedule View', desc: 'Drag and drop cards to move sessions, toggle the Master Schedule overlay, and hover the ⓘ badges on each section for tips.' },
        { label: 'Official Excel & PDF Exports', desc: 'Export schedules with the Gordon College / CCS letterhead anytime.' },
        { label: 'Submit & Track via Notification Bell', desc: 'Submit your best draft to the Dean. Watch the Notification Bell (top right) for approvals or revision notes!' },
      ],
      cta: { label: 'Open My Schedules', to: '/coordinator/schedules' },
    },
  ]

  return <WelcomeWizardModal open={open} onClose={onClose} steps={STEPS} />
}
