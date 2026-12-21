import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { getSchedules, saveSchedule, deleteSaved, finalizeSchedule, unfinalizeSchedule, renameAdminSchedule } from '../../../services/api'
import { buildConflictMap } from '../../../components/schedule-view/svHelpers'
import { exportScheduleToExcel } from '../../../utils/exportScheduleToExcel'
import { exportScheduleToPDF } from '../../../utils/exportScheduleToPDF'
import { Toast, ModalOverlay } from '../../../components/schedule-view/svPrimitives'
import { DeleteScheduleModal } from '../../../components/schedule-view/FilterModals'
import { useTour } from '../../../hooks/useTour.jsx'
import PublishModal, { ConfirmModal, usePublishImpact, clearPublishImpactCache } from '../../../components/schedule-view/PublishModal'

export const G = {
  meadow: 'var(--meadow, var(--meadow))', meadowDeep: 'var(--meadow-deep)', meadowMid: 'var(--meadow-mid)', meadowSoft: 'var(--meadow-soft)', meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)', inkMid: 'var(--ink, #1C3D2A)', muted: 'var(--muted, #4B7060)', muted2: 'var(--muted2, #6B8C7A)',
  border: 'var(--border)', borderLight: 'var(--hover)', bg: 'var(--bg, #F2F7F4)', hover: 'var(--hover)',
}

/* ── Page-scoped styles ────────────────────────────────────────────────────── */
{
  let s = document.getElementById('sl-page-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'sl-page-style'
    document.head.appendChild(s)
  }
  s.textContent = `
    @keyframes spin { to { transform: rotate(360deg); } }
    .sl-menu-item {
      display: flex; align-items: center; gap: 8px; width: 100%;
      padding: 9px 12px; border: none; background: transparent; cursor: pointer;
      font-family: 'Inter', sans-serif; font-size: 12.5px; font-weight: 600; text-align: left;
    }
    .sl-menu-item:hover { background: var(--hover); }
    .sl-stats-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
    .sl-filters-bar { display: flex; gap: 8px; margin-bottom: 18px; align-items: center; flex-wrap: wrap; }
    .sl-search-row, .sl-dropdowns-grid { display: contents; }
    .sl-filter-actions { display: flex; align-items: center; gap: 6px; order: 2; flex-shrink: 0; }
    .sl-clear-btn { order: 1; }
    .sl-search-input {
      width: 100%; padding: 9px 14px 9px 34px; border-radius: 8px;
      border: 1px solid var(--border); outline: none; background: var(--surface);
      color: var(--ink); font-size: 13px; font-family: 'Inter', sans-serif;
    }
    @media (max-width: 767px) {
      .sl-page-root { padding: 12px !important; }
      .sl-stats-grid { gap: 6px; margin-bottom: 12px; }
      .sl-stat-card { padding: 9px 8px !important; gap: 4px !important; border-radius: 10px !important; }
      .sl-stat-row { gap: 6px !important; }
      .sl-stat-icon { width: 28px !important; height: 28px !important; border-radius: 7px !important; }
      .sl-stat-icon svg { width: 14px; height: 14px; }
      .sl-stat-title { font-size: 9.5px !important; line-height: 1.15; }
      .sl-stat-val { font-size: 16px !important; line-height: 1.1; }
      .sl-filters-bar { display: flex; flex-direction: column; gap: 6px; margin-bottom: 12px; align-items: stretch; }
      .sl-search-row { display: flex; align-items: center; gap: 6px; width: 100%; }
      .sl-search-wrap { flex: 1 1 auto !important; min-width: 0; }
      .sl-search-input { height: 32px !important; padding: 6px 10px 6px 28px !important; font-size: 12px !important; border-radius: 7px !important; }
      .sl-search-icon { left: 9px !important; width: 13px !important; height: 13px !important; }
      .sl-filter-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; order: 0; margin-left: 0 !important; }
      .sl-icon-btn { width: 32px !important; height: 32px !important; min-height: 32px !important; min-width: 32px !important; border-radius: 7px !important; }
      .sl-icon-btn svg { width: 14px; height: 14px; }
      .sl-dropdowns-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; width: 100%; }
      .sl-dropdown-wrap { width: 100%; min-width: 0; }
      .sl-dropdown-icon { left: 8px !important; }
      .sl-dropdown-icon svg { width: 12px; height: 12px; }
      .sl-dropdown-select { width: 100%; height: 32px !important; min-height: 32px !important; padding: 5px 22px 5px 25px !important; font-size: 11.5px !important; border-radius: 7px !important; background-position: right 8px top 50% !important; background-size: 8px auto !important; text-overflow: ellipsis; }
      .sl-clear-btn { grid-column: 1 / -1; height: 28px !important; min-height: 28px !important; font-size: 11px !important; justify-content: center; order: 0; }
    }
  `
}

/* ── Export menu button — same choice of formats as the Schedule View page ──
   The menu is portaled to document.body and positioned from the button's
   own bounding rect. Both ScheduleCard and the list table wrap this button
   in a container with `overflow: hidden` (needed for their rounded
   corners) — a plain position:absolute dropdown would render but be
   invisible, clipped by that ancestor the instant it opened. Portaling
   escapes that clipping context entirely. */
export function ExportMenuButton({ onExportExcel, onExportPdf, iconOnly, size = 26 }) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState(null)
  const btnRef = useRef(null)
  const itemStyle = {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%',
    padding: '9px 14px', fontSize: 12.5, fontWeight: 600, color: G.ink,
    background: 'transparent', border: 'none', cursor: 'pointer',
    fontFamily: 'Inter, sans-serif', textAlign: 'left',
  }

  const toggleOpen = (e) => {
    e.stopPropagation()
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setMenuPos({ top: r.bottom + 6, right: window.innerWidth - r.right })
    }
    setOpen(o => !o)
  }

  // A fixed-position menu doesn't move with the page, so if the user
  // scrolls or resizes while it's open it'd end up floating away from the
  // button that opened it — just close it instead of trying to re-track.
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <button
        ref={btnRef}
        onClick={toggleOpen}
        title="Export"
        style={iconOnly
          ? { width: size, height: size, padding: 0, border: `1px solid ${G.border}`, background: 'transparent', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.muted }
          : { display: 'flex', alignItems: 'center', gap: 4, padding: '6px 0', background: 'var(--surface)', border: `1px solid ${G.border}`, color: G.ink, borderRadius: 6, fontWeight: 600, cursor: 'pointer', justifyContent: 'center', fontSize: 12, flex: 1 }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        {!iconOnly && 'Export'}
      </button>
      {open && menuPos && createPortal(
        <>
          <div onClick={(e) => { e.stopPropagation(); setOpen(false) }} style={{ position: 'fixed', inset: 0, zIndex: 99998 }} />
          <div style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 99999, background: 'var(--surface)', border: `1px solid ${G.border}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,.16)', minWidth: 180, overflow: 'hidden' }}>
            <button
              onClick={(e) => { e.stopPropagation(); setOpen(false); onExportExcel() }}
              className="sl-menu-item"
              style={{ ...itemStyle, borderBottom: `1px solid ${G.border}` }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              Schedule (.xlsx)
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); setOpen(false); onExportPdf() }}
              className="sl-menu-item"
              style={itemStyle}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/><line x1="9" y1="11" x2="15" y2="11"/></svg>
              Schedule (.pdf)
            </button>
          </div>
        </>,
        document.body
      )}
    </div>
  )
}

export function RenameScheduleModal({ schedule, onConfirm, onCancel, renamingState, error }) {
  const [tempName, setTempName] = useState(schedule?.name || '')
  return (
    <ModalOverlay onClose={renamingState === 'working' ? null : onCancel}>
      <div style={{ background: 'var(--surface)', width: 'min(100%, 400px)', maxHeight: '92dvh', overflowY: 'auto', borderRadius: 16, boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 8px 10px -6px rgba(0,0,0,0.1)' }} onClick={e => e.stopPropagation()}>
        <div style={{ padding: '24px 24px 20px' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: 18, color: G.ink, fontWeight: 700, fontFamily: 'Inter,sans-serif' }}>Rename Schedule</h2>
          <input
            autoFocus
            value={tempName}
            onChange={e => { setTempName(e.target.value) }}
            disabled={renamingState === 'working'}
            onKeyDown={e => { if (e.key === 'Enter' && tempName.trim() && tempName.trim() !== schedule?.name && renamingState !== 'working') onConfirm(tempName.trim()) }}
            style={{ width: '100%', boxSizing: 'border-box', fontSize: 15, padding: '10px 14px', borderRadius: 8, border: error ? `2px solid ${G.red}` : `2px solid ${G.meadow}`, outline: 'none', color: G.ink, fontWeight: 500, fontFamily: 'Inter,sans-serif' }}
          />
          {error && (
            <div style={{ marginTop: 10, fontSize: 13, color: G.red, display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              {error}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 12, padding: '16px 24px', background: G.hover, borderTop: `1px solid ${G.border}`, justifyContent: 'flex-end' }}>
          <button onClick={onCancel} disabled={renamingState === 'working'} style={{ padding: '8px 16px', borderRadius: 8, border: `1.5px solid ${G.border}`, background: 'var(--surface)', color: G.ink, fontSize: 13, fontWeight: 600, cursor: renamingState === 'working' ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif' }}>Cancel</button>
          <button onClick={() => onConfirm(tempName.trim())} disabled={renamingState === 'working' || !tempName.trim() || tempName.trim() === schedule?.name} style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: G.meadow, color: '#fff', fontSize: 13, fontWeight: 600, cursor: renamingState === 'working' || !tempName.trim() || tempName.trim() === schedule?.name ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif' }}>
            {renamingState === 'working' ? 'Saving...' : 'Save Name'}
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}


export function StatCard({ icon, title, value, trend, trendColor = 'var(--meadow)', iconBg = 'var(--meadow-soft)' }) {
  return (
    <div className="sl-stat-card" style={{ background: 'var(--surface)', borderRadius: 12, padding: 16, border: `1px solid ${G.border}`, display: 'flex', flexDirection: 'column', gap: 10, position: 'relative', overflow: 'hidden', minWidth: 0 }}>
      <div className="sl-stat-row" style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        <div className="sl-stat-icon" style={{ width: 40, height: 40, borderRadius: 10, background: iconBg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
          {icon}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span className="sl-stat-title" style={{ fontSize: 12, fontWeight: 600, color: G.ink }}>{title}</span>
          <span className="sl-stat-val" style={{ fontSize: 20, fontWeight: 700, color: G.ink }}>{value}</span>
        </div>
      </div>
      {trend && (
        <div style={{ fontSize: 11, fontWeight: 600, color: trendColor, zIndex: 1 }}>
          ↑ {trend}
        </div>
      )}
      {/* Decorative wave */}
      <svg width="100%" height="40" style={{ position: 'absolute', bottom: 0, right: 0, opacity: 0.2 }} viewBox="0 0 100 40" preserveAspectRatio="none">
        <path d="M0 40 Q 25 10, 50 25 T 100 10 L 100 40 Z" fill={trendColor} />
      </svg>
    </div>
  )
}

// Shared by both the grid card and the list row so the "fetch this
// schedule's events and derive course/faculty/room/conflict counts" logic
// only lives in one place.

export function computeStatsFromEvents(events = []) {
  const isAssigned = (val) => {
    if (!val) return false
    const v = String(val).trim().toUpperCase()
    return v !== '' && v !== 'TBA' && v !== 'UNASSIGNED' && v !== 'NONE' && v !== 'N/A'
  }

  const facultySet = new Set()
  const roomSet = new Set()

  for (const ev of events) {
    const fac = ev.faculty || ev.facultyName || ev.instructor || ev.teacher
    const rm = ev.room || ev.roomName || ev.venue
    if (isAssigned(fac)) facultySet.add(String(fac).trim())
    if (isAssigned(rm)) roomSet.add(String(rm).trim())
  }

  const conflictMap = buildConflictMap ? buildConflictMap(events) : null
  const conflicts =
    conflictMap instanceof Map
      ? conflictMap.size
      : conflictMap && typeof conflictMap === 'object'
      ? Object.keys(conflictMap).length
      : 0

  return {
    classes: events.length,
    courses: events.length,
    faculty: facultySet.size,
    rooms: roomSet.size,
    conflicts,
  }
}

export function useScheduleStats(schedule) {
  const hasPrecomputedStats =
    schedule.stats != null ||
    schedule.facultyCount != null ||
    schedule.roomCount != null ||
    schedule.conflictCount != null

  const [stats, setStats] = useState(() => {
    if (schedule.stats) {
      return { ...schedule.stats, loading: false, events: schedule.events || null }
    }
    if (Array.isArray(schedule.events) && schedule.events.length > 0) {
      return {
        ...computeStatsFromEvents(schedule.events),
        loading: false,
        events: schedule.events,
      }
    }
    return {
      classes: schedule.eventCount || schedule.courseCount || 0,
      courses: schedule.courseCount || schedule.eventCount || 0,
      faculty: schedule.facultyCount || 0,
      rooms: schedule.roomCount || 0,
      conflicts: schedule.conflictCount || 0,
      loading: !hasPrecomputedStats,
      events: null,
    }
  })

  useEffect(() => {
    let cancelled = false

    if (schedule.stats) {
      setStats({ ...schedule.stats, loading: false, events: schedule.events || null })
      return
    }

    if (Array.isArray(schedule.events) && schedule.events.length > 0) {
      setStats({
        ...computeStatsFromEvents(schedule.events),
        loading: false,
        events: schedule.events,
      })
      return
    }

    const idOrName = schedule.name || schedule.id
    if (!idOrName) return

    setStats(prev => ({ ...prev, loading: true }))
    getSchedules(idOrName)
      .then(res => {
        if (cancelled) return
        const events = res?.events || (Array.isArray(res) ? res : [])
        setStats({
          ...computeStatsFromEvents(events),
          loading: false,
          events,
        })
      })
      .catch(err => {
        console.error('Failed to load schedule metadata:', err)
        if (!cancelled) setStats(prev => ({ ...prev, loading: false }))
      })

    return () => {
      cancelled = true
    }
  }, [schedule.id, schedule.name, schedule.lastModified, schedule.savedAt, schedule.stats, schedule.events])

  return stats
}

export function ScheduleCard({ schedule, onClick, onDuplicate, onDelete, onDownloadExcel, onDownloadPdf, onTogglePublish, onRename }) {
  const stats = useScheduleStats(schedule)

  const ay = schedule.academicYear || 'No A.Y.'
  const sem = schedule.semester || 'No Semester'
  const isFinalized = schedule.finalized || false
  const scheduleImage = "data:image/svg+xml;charset=UTF-8,%3Csvg width='100%25' height='100%25' xmlns='http://www.w3.org/2000/svg'%3E%3Cdefs%3E%3Cpattern id='p' width='40' height='40' patternUnits='userSpaceOnUse'%3E%3Cpath d='M0 40L40 0H20L0 20M40 40V20L20 40' fill='%23ffffff' fill-opacity='0.1'/%3E%3C/pattern%3E%3C/defs%3E%3Crect width='100%25' height='100%25' fill='url(%23p)'/%3E%3C/svg%3E"
  
  const classesCount = schedule.eventCount || stats.classes || stats.events?.length || 0
  const faculty = stats.faculty
  const rooms = stats.rooms
  const conflicts = stats.conflicts
  const name = schedule.name || 'Untitled Schedule'
  const updated = new Date(schedule.lastModified || schedule.savedAt || schedule.createdAt || 0).toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true
  }).replace(',', '')
  
  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, overflow: 'hidden', border: `1px solid ${G.border}`, display: 'flex', flexDirection: 'column' }}>
      <div style={{ height: 48, background: 'var(--meadow-deep)', position: 'relative' }}>
        {/* Placeholder for header background image */}
        <div style={{ position: 'absolute', inset: 0, opacity: 0.3, backgroundImage: `url(${scheduleImage})`, backgroundPosition: 'center', backgroundSize: 'cover' }} />
      </div>
      
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: G.ink, marginBottom: 2, lineHeight: 1.2 }}>{name}</div>
            <div style={{ fontSize: 11, color: G.muted }}>{ay} • {sem}</div>
          </div>
          <button
            onClick={() => onTogglePublish && onTogglePublish()}
            title={isFinalized ? 'Click to move back to Draft' : 'Click to Publish'}
            style={{
              padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700,
              background: isFinalized ? 'var(--meadow-soft)' : '#F3F4F6',
              color: isFinalized ? 'var(--meadow)' : '#6B7280',
              display: 'inline-flex', alignItems: 'center', gap: 4,
              border: `1px solid ${isFinalized ? 'var(--meadow-border)' : '#E5E7EB'}`, cursor: 'pointer',
              flexShrink: 0, whiteSpace: 'nowrap', fontFamily: 'inherit',
            }}
          >
            {isFinalized ? (
              <><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg> Published</>
            ) : (
              <><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/></svg> Draft</>
            )}
          </button>
        </div>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16, paddingTop: 16, borderTop: `1px solid ${G.borderLight}` }}>
          <Stat icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>} val={stats.loading && !schedule.eventCount ? '—' : classesCount} label="Classes" />
          <Stat icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>} val={stats.loading ? '—' : faculty} label="Faculty" />
          <Stat icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>} val={stats.loading ? '—' : rooms} label="Rooms" />
          <Stat icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>} val={stats.loading ? '—' : conflicts} label="Conflicts" />
        </div>
        
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, fontSize: 10, color: G.muted }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            Last updated {updated}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            By {schedule.user || schedule.author || 'Dean'}
          </div>
        </div>
        
        <div style={{ display: 'flex', gap: 6, marginTop: 16 }}>
          <button onClick={onClick} style={{ flex: 1, padding: '6px 0', background: 'var(--meadow)', color: '#fff', border: 'none', borderRadius: 6, fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, fontSize: 12 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            View Schedule
          </button>
          <button onClick={() => onDuplicate && onDuplicate(stats.events)} style={{ width: 28, height: 28, padding: 0, border: `1px solid ${G.border}`, background: 'transparent', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.muted }} title="Duplicate">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
          <ExportMenuButton
            iconOnly
            size={28}
            onExportExcel={() => onDownloadExcel && onDownloadExcel(stats.events)}
            onExportPdf={() => onDownloadPdf && onDownloadPdf(stats.events)}
          />
          <button onClick={() => typeof onRename === 'function' && onRename()} style={{ width: 28, height: 28, padding: 0, border: `1px solid ${G.border}`, background: 'transparent', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.muted }} title="Rename">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button onClick={() => onDelete && onDelete()} style={{ width: 28, height: 28, padding: 0, border: `1px solid ${G.border}`, background: 'transparent', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.muted }} title="Delete">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
          </button>
        </div>
      </div>
    </div>
  )
}

export function Stat({ icon, val, label }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 13, fontWeight: 700, color: G.ink }}>
        <span style={{ color: G.muted, display: 'flex' }}>{icon}</span>
        {val}
      </div>
      <div style={{ fontSize: 10, color: G.muted, fontWeight: 600 }}>{label}</div>
    </div>
  )
}

export function Dropdown({ icon, text, value, onChange, options = [] }) {
  return (
    <div className="sl-dropdown-wrap" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      <span className="sl-dropdown-icon" style={{ position: 'absolute', left: 12, color: G.muted, display: 'flex', alignItems: 'center', pointerEvents: 'none' }}>{icon}</span>
      <select 
        className="sl-dropdown-select"
        value={value}
        onChange={onChange}
        style={{ 
          padding: '9px 30px 9px 34px', 
          borderRadius: 8, 
          border: `1px solid ${G.border}`, 
          background: 'var(--surface)', 
          appearance: 'none', 
          backgroundImage: 'url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%231C3D2A%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")', 
          backgroundRepeat: 'no-repeat', 
          backgroundPosition: 'right 12px top 50%', 
          backgroundSize: '10px auto', 
          color: G.ink, 
          fontSize: 13, 
          fontWeight: 500,
          cursor: 'pointer'
        }}
      >
        <option value="">{text}</option>
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>{opt.label}</option>
        ))}
      </select>
    </div>
  )
}

/* ── List view: a compact table, better for scanning many schedules at
   once than the card grid. Uses the same useScheduleStats hook and the
   same action handlers as ScheduleCard so behavior stays identical
   between the two view modes. ── */
export function ScheduleListTable({ schedules, onView, onDuplicate, onDelete, onRename, onDownloadExcel, onDownloadPdf, onTogglePublish }) {
  return (
    <div className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Saved schedules list" style={{ background: 'var(--surface)', borderRadius: 12, border: `1px solid ${G.border}`, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead>
          <tr style={{ background: G.bg }}>
            {['Name', 'Term', 'Status', 'Classes', 'Faculty', 'Rooms', 'Conflicts', 'Last Updated', ''].map(h => (
              <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: 10.5, fontWeight: 700, color: G.muted, textTransform: 'uppercase', letterSpacing: '.5px', borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {schedules.map((s, i) => (
            <ScheduleListRow
              key={s.id || s.name}
              schedule={s}
              striped={i % 2 === 1}
              onView={() => onView(s)}
              onDuplicate={(events) => onDuplicate(s, events)}
              onDelete={() => onDelete(s)}
              onRename={() => onRename && onRename(s)}
              onDownloadExcel={(events) => onDownloadExcel(s, events)}
              onDownloadPdf={(events) => onDownloadPdf(s, events)}
              onTogglePublish={() => onTogglePublish(s)}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ScheduleListRow({ schedule, striped, onView, onDuplicate, onDelete, onRename, onDownloadExcel, onDownloadPdf, onTogglePublish }) {
  const stats = useScheduleStats(schedule)
  const [menuOpen, setMenuOpen] = useState(false)

  const name = schedule.name || 'Untitled Schedule'
  const ay = schedule.academicYear || 'No A.Y.'
  const sem = schedule.semester || 'No Semester'
  const isFinalized = schedule.finalized || false
  const updated = new Date(schedule.lastModified || schedule.savedAt || schedule.createdAt || 0).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric'
  })

  return (
    <tr style={{ background: striped ? G.bg : 'var(--surface)', borderBottom: `1px solid ${G.border}` }}>
      <td style={{ padding: '10px 14px', fontWeight: 700, color: G.ink, cursor: 'pointer' }} onClick={onView}>{name}</td>
      <td style={{ padding: '10px 14px', color: G.muted, whiteSpace: 'nowrap' }}>{ay} • {sem}</td>
      <td style={{ padding: '10px 14px' }}>
        <button
          onClick={onTogglePublish}
          title={isFinalized ? 'Click to move back to Draft' : 'Click to Publish'}
          style={{
            padding: '2px 8px', borderRadius: 99, fontSize: 10, fontWeight: 700,
            background: isFinalized ? 'var(--meadow-soft)' : '#F3F4F6',
            color: isFinalized ? 'var(--meadow)' : '#6B7280',
            border: `1px solid ${isFinalized ? 'var(--meadow-border)' : '#E5E7EB'}`, cursor: 'pointer', fontFamily: 'inherit',
          }}
        >
          {isFinalized ? 'Published' : 'Draft'}
        </button>
      </td>
      <td style={{ padding: '10px 14px', color: G.ink }}>{(stats.loading && !schedule.eventCount) ? '—' : (schedule.eventCount || stats.classes || stats.events?.length || 0)}</td>
      <td style={{ padding: '10px 14px', color: G.ink }}>{stats.loading ? '—' : stats.faculty}</td>
      <td style={{ padding: '10px 14px', color: G.ink }}>{stats.loading ? '—' : stats.rooms}</td>
      <td style={{ padding: '10px 14px', color: stats.conflicts > 0 ? '#dc2626' : G.ink, fontWeight: stats.conflicts > 0 ? 700 : 400 }}>{stats.loading ? '—' : stats.conflicts}</td>
      <td style={{ padding: '10px 14px', color: G.muted, whiteSpace: 'nowrap' }}>{updated}</td>
      <td style={{ padding: '10px 14px', position: 'relative' }}>
        <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
          <button onClick={onView} title="View" style={{ width: 26, height: 26, padding: 0, border: `1px solid ${G.border}`, background: 'transparent', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.muted }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          </button>
          <ExportMenuButton
            iconOnly
            size={26}
            onExportExcel={() => onDownloadExcel(stats.events)}
            onExportPdf={() => onDownloadPdf(stats.events)}
          />
          <button onClick={() => setMenuOpen(o => !o)} title="More options" style={{ width: 26, height: 26, padding: 0, border: `1px solid ${G.border}`, background: 'transparent', borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.muted }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
          </button>
          {menuOpen && (
            <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 10 }} onClick={() => setMenuOpen(false)} />
              <div style={{ position: 'absolute', top: 30, right: 0, background: 'var(--surface)', border: `1px solid ${G.border}`, borderRadius: 8, boxShadow: '0 10px 28px rgba(0,0,0,0.2)', minWidth: 150, zIndex: 20, overflow: 'hidden' }}>
                <button className="sl-menu-item" onClick={() => { setMenuOpen(false); if(typeof onRename === 'function') onRename() }} style={{ color: G.ink }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  Rename
                </button>
                <button className="sl-menu-item" onClick={() => { setMenuOpen(false); onDuplicate(stats.events) }} style={{ color: G.ink }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                  Duplicate
                </button>
                <button className="sl-menu-item" onClick={() => { setMenuOpen(false); onDelete() }} style={{ color: '#dc2626' }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  Delete
                </button>
              </div>
            </>
          )}
        </div>
      </td>
    </tr>
  )
}