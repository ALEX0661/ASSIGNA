import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import ImportFacultyModal from '../../../components/faculty-detail/ImportFacultyModal'
import AddFacultyModal from '../../../components/faculty-detail/AddFacultyModal'
import { getEffectiveMaxUnits, sumDeload } from '../../../components/faculty-detail/fdShared'
import { generateExportWorkbook, downloadWorkbook } from '../../../components/faculty-detail/facultyExcelTemplate'
import { getFaculty, getArchivedFaculty, deleteFaculty, archiveFaculty, unarchiveFaculty, getCourses, listSaved, loadSaved } from '../../../services/api'
import { useScheduleStore } from '../../../store/scheduleStore'
import JSZip from 'jszip'
import { exportScheduleToExcel, buildScheduleExcelBlob } from '../../../utils/exportScheduleToExcel'
import { exportScheduleToICS, buildScheduleICSBlob } from '../../../utils/exportScheduleToICS'
import { exportFacultyLoadToPDF, buildFacultyLoadPDFBlob, mergeAndSortEvents } from '../../../utils/exportFacultyLoadToPDF'
import { maskFacultyList, maskEvents } from '../../../utils/demoMode'
import { useTour } from '../../../hooks/useTour.jsx'

/* ── Design tokens ── */
export const G = {
  meadow: 'var(--meadow, var(--meadow))',
  meadowDeep:   'var(--meadow-deep)',
  meadowMid:    'var(--meadow-mid)',
  meadowSoft:   'var(--meadow-soft)',
  meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)',
  inkMid:       'var(--ink2)',
  muted: 'var(--muted, #4B7060)',
  muted2: 'var(--muted2, #6B8C7A)',
  border:       'var(--border)',
  borderLight:  'var(--hover)',
  bg: 'var(--bg, #F2F7F4)',
  surface: 'var(--surface, #FFFFFF)',
  hover:        'var(--hover)',
}

/* ── Skeleton ── */
export function Skel({ w = '100%', h = 14, r = 7, style = {} }) {
  return <div className="fac-skeleton" style={{ width: w, height: h, borderRadius: r, flexShrink: 0, ...style }} />
}

/* ── Toast ── */
export function useToast() {
  const [toasts, setToasts] = useState([])
  const toast = useCallback((message, type = 'info', duration = 3000) => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), duration)
  }, [])
  return { toasts, toast }
}
export function ToastContainer({ toasts }) {
  const icons = {
    success: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
    error:   <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>,
    info:    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/></svg>,
  }
  return (
    <div className="fac-toast-wrap">
      {toasts.map(t => <div key={t.id} className={`fac-toast ${t.type}`}>{icons[t.type]}{t.message}</div>)}
    </div>
  )
}

/* ── Checkbox ── */
export function Checkbox({ checked, indeterminate }) {
  const active = checked || indeterminate
  return (
    <span style={{
      width: 16, height: 16, borderRadius: 4, flexShrink: 0,
      border: `1.5px solid ${active ? G.meadow : G.border}`,
      background: active ? G.meadow : 'transparent',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      transition: 'all 0.15s',
      boxShadow: active ? '0 2px 6px rgba(0,0,0,0.3)' : 'none',
      pointerEvents: 'none',
    }}>
      {indeterminate && !checked && (
        <svg width="8" height="2" viewBox="0 0 8 2" fill="none"><rect width="8" height="2" rx="1" fill="#fff"/></svg>
      )}
      {checked && (
        <svg width="9" height="7" viewBox="0 0 9 7" fill="none">
          <polyline points="1,3.5 3.5,6 8,1" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      )}
    </span>
  )
}

/* ── Toggle pill ── */
export function TogglePill({ label, active, onClick }) {
  return (
    <button onClick={onClick} style={{
      padding: '4px 12px', borderRadius: 99, fontSize: 11.5, fontWeight: active ? 600 : 500,
      background: active ? G.meadow : G.hover,
      color: active ? '#fff' : G.muted,
      border: `1.5px solid ${active ? 'transparent' : G.border}`,
      cursor: 'pointer', transition: 'all 0.15s',
      boxShadow: active ? '0 2px 8px rgba(0,0,0,0.28)' : 'none',
      whiteSpace: 'nowrap', fontFamily: "'Inter',sans-serif",
    }}>{label}</button>
  )
}

/* ── Spec helpers ── */
export function normalizeSpec(s) {
  if (!s) return null
  if (typeof s === 'object') return { code: s.courseCode, title: s.courseTitle || s.title, rating: s.rating }
  return { code: s, title: undefined, rating: undefined }
}
export function facultySpecs(faculty, courseTitleMap = {}) {
  return (faculty.specializations || [])
    .filter(s => {
      if (typeof s !== 'object') return true;
      if (!s.isUnmatched) return true;
      const code = (s.courseCode || '').toUpperCase().replace(/\s+/g, '');
      return !!courseTitleMap[code];
    })
    .map(normalizeSpec)
    .filter(s => s && (s.title || s.code))
}
export function specKey(s) { return (s.title || s.code || '').toLowerCase().trim() }

export function facultyUnits(f) {
  const u = Number(f.units)
  return Number.isFinite(u) ? u : 0
}

/* Mirrors ScheduleSection's computeUnits — time-span × day-multiplier,
   falling back to an explicit ev.units. */
export function computeEventUnits(ev) {
  let hours = 0
  if (ev.period) {
    const m = ev.period.match(/(\d+):(\d+)\s*(AM|PM)?\s*-\s*(\d+):(\d+)\s*(AM|PM)?/i)
    if (m) {
      let h1 = parseInt(m[1]), m1 = parseInt(m[2]), ap1 = (m[3] || '').toUpperCase()
      let h2 = parseInt(m[4]), m2 = parseInt(m[5]), ap2 = (m[6] || '').toUpperCase()
      if (ap1 === 'PM' && h1 !== 12) h1 += 12
      if (ap1 === 'AM' && h1 === 12) h1 = 0
      if (ap2 === 'PM' && h2 !== 12) h2 += 12
      if (ap2 === 'AM' && h2 === 12) h2 = 0
      hours = Math.max(0, (h2 * 60 + m2 - h1 * 60 - m1) / 60)
    }
  }
  const days = ev.day ? String(ev.day).trim().match(/Th|Sat|Sun|M|T|W|F/gi) : null
  const multiplier = days ? days.length : 1
  return hours > 0 ? hours * multiplier : (ev.units || 0)
}

/* Builds a lower-cased-name → { units, courseCount } map from a flat
   events list, deduped the same way ScheduleSection/FacultyDetailPage
   do it, so the numbers on the list page match the profile page. */
export function buildFacultyLoadMap(events) {
  const map = new Map()
  const byFaculty = new Map()
  ;(events || []).forEach(ev => {
    const name = (ev.faculty || '').trim().toLowerCase()
    if (!name) return
    if (!byFaculty.has(name)) byFaculty.set(name, [])
    byFaculty.get(name).push(ev)
  })
  byFaculty.forEach((evs, name) => {
    const merged = mergeAndSortEvents(evs)
    const seen = new Set()
    const codes = new Set()
    let units = 0
    merged.forEach(ev => {
      const room = (ev.room || '').trim(), ts = (ev.timeSlot || ev.time || ev.period || '').trim()
      const code = (ev.courseCode || ev.course_code || ev.subject || ev.course || '').trim(), day = (ev.day || '').trim()
      if (room && room.toUpperCase() !== 'TBA') {
        const key = `${day}|${room}|${ts}|${code}`
        if (seen.has(key)) return
        seen.add(key)
      }
      units += computeEventUnits(ev)
      if (code) codes.add(code.toLowerCase())
    })
    map.set(name, { units, courseCount: codes.size || merged.length })
  })
  return map
}

/* ── Unit Load filter — a simple two-handle drag slider.
   Built from plain divs (not two overlapping native <input type=range>),
   so there's no thumb stacking/z-index guessing to get wrong. Each handle
   tracks its own drag via pointer capture, and tapping anywhere on the
   track just moves whichever handle is closest. ── */
export function UnitRangeSlider({ min, max, value, onChange, matchCount, totalCount }) {
  const hasRange = max > min
  const [lo, hi] = value || [min, max]
  const trackRef = useRef(null)
  const [dragging, setDragging] = useState(null) // 'lo' | 'hi' | null
  const span = Math.max(1, max - min)
  const pct = v => hasRange ? ((v - min) / span) * 100 : 0

  const valueFromClientX = useCallback(clientX => {
    const el = trackRef.current
    if (!el) return min
    const rect = el.getBoundingClientRect()
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
    return Math.round(min + ratio * span)
  }, [min, span])

  const moveHandle = useCallback((handle, v) => {
    if (handle === 'lo') {
      const clamped = Math.min(v, hi)
      onChange(clamped <= min && hi >= max ? null : [clamped, hi])
    } else {
      const clamped = Math.max(v, lo)
      onChange(lo <= min && clamped >= max ? null : [lo, clamped])
    }
  }, [lo, hi, min, max, onChange])

  useEffect(() => {
    if (!dragging) return
    const onMove = e => {
      const clientX = e.touches ? e.touches[0].clientX : e.clientX
      moveHandle(dragging, valueFromClientX(clientX))
    }
    const onUp = () => setDragging(null)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('touchmove', onMove, { passive: false })
    window.addEventListener('touchend', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('touchmove', onMove)
      window.removeEventListener('touchend', onUp)
    }
  }, [dragging, moveHandle, valueFromClientX])

  // Nothing to filter on — every faculty member currently shown has the same load.
  if (!hasRange) {
    return (
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
        background: G.bg, border: `1px dashed ${G.borderLight}`, borderRadius: 10,
      }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2" style={{ flexShrink: 0 }}>
          <circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>
        </svg>
        <span style={{ fontSize: 12, color: G.muted2, fontWeight: 500 }}>
          All {totalCount} faculty currently carry <strong style={{ color: G.ink }}>{min}</strong> unit{min !== 1 ? 's' : ''} — nothing to narrow down yet.
        </span>
      </div>
    )
  }

  const handleStyle = left => ({
    position: 'absolute', top: '50%', left: `${left}%`, width: 18, height: 18,
    transform: 'translate(-50%, -50%)', borderRadius: '50%', background: '#fff',
    border: `2.5px solid ${G.meadow}`, boxShadow: '0 1px 4px rgba(0,0,0,0.25)',
    cursor: 'grab', touchAction: 'none',
  })

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 14 }}>
        <span style={{ fontSize: 15, fontWeight: 800, color: G.ink }}>
          {lo}<span style={{ fontSize: 11, fontWeight: 600, opacity: .5 }}> – </span>{hi}
          <span style={{ fontSize: 10.5, fontWeight: 600, opacity: .55, marginLeft: 4 }}>units</span>
        </span>
        <span style={{ fontSize: 10.5, fontWeight: 600, color: G.muted2 }}>
          {value ? <>{matchCount} of {totalCount} match</> : `Full range · ${totalCount} faculty`}
        </span>
      </div>

      <div
        ref={trackRef}
        style={{ position: 'relative', height: 22, display: 'flex', alignItems: 'center', touchAction: 'none', cursor: 'pointer' }}
        onPointerDown={e => {
          const v = valueFromClientX(e.clientX)
          const handle = Math.abs(v - lo) <= Math.abs(v - hi) ? 'lo' : 'hi'
          setDragging(handle)
          moveHandle(handle, v)
        }}
      >
        <div style={{ position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 99, background: G.borderLight }}/>
        <div style={{
          position: 'absolute', height: 4, borderRadius: 99, background: G.meadow,
          left: `${pct(lo)}%`, width: `${Math.max(0, pct(hi) - pct(lo))}%`,
        }}/>
        <div
          style={handleStyle(pct(lo))}
          onPointerDown={e => { e.stopPropagation(); setDragging('lo') }}
        />
        <div
          style={handleStyle(pct(hi))}
          onPointerDown={e => { e.stopPropagation(); setDragging('hi') }}
        />
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, fontWeight: 600, color: G.muted2, opacity: .7, marginTop: 4 }}>
        <span>{min}</span>
        <span>{max}</span>
      </div>
    </div>
  )
}

export function isAdmin(f) {
  if (typeof f.isAdmin === 'boolean') return f.isAdmin;
  const r = f.role;
  if (Array.isArray(r)) return r.includes('admin');
  if (typeof r === 'string') return r.split(',').map(s=>s.trim()).includes('admin');
  return false;
}


export function ActiveFilterChips({
  statusFilter, rankFilter, educationFilter, deloadFilter,
  coordinatorFilter, specializationFilter, specMinRating, unitRange,
  onRemoveStatus, onRemoveRank, onRemoveEducation, onClearDeload,
  onClearCoordinator, onRemoveSpec, onClearRating, onClearUnit,
}) {
  const chips = [
    ...statusFilter.map(v => ({ label: v === 'full-time' ? 'Full-time' : 'Part-time', onRemove: () => onRemoveStatus(v), color: 'var(--meadow-text-hover)' })),
    deloadFilter ? { label: 'With Deloading', onRemove: onClearDeload, color: 'var(--meadow-text-hover)' } : null,
    ...rankFilter.map(v => ({ label: v, onRemove: () => onRemoveRank(v), color: 'var(--meadow-text-hover)' })),
    ...educationFilter.map(v => ({ label: v, onRemove: () => onRemoveEducation(v), color: 'var(--meadow-text-hover)' })),
    unitRange ? { label: `${unitRange[0]}–${unitRange[1]} units`, onRemove: onClearUnit, color: 'var(--meadow-text-hover)' } : null,
    coordinatorFilter ? { label: coordinatorFilter === 'admin' ? 'Deans only' : coordinatorFilter === 'any' ? 'Program Chairs only' : 'Regular faculty', onRemove: onClearCoordinator, color: 'var(--meadow-text-hover)' } : null,
    ...specializationFilter.map(v => ({ label: v, onRemove: () => onRemoveSpec(v), color: 'var(--meadow-text-hover)' })),
    specMinRating > 0 ? { label: `★${specMinRating}+ rating`, onRemove: onClearRating, color: '#F59E0B' } : null,
  ].filter(Boolean)

  if (!chips.length) return null

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, alignItems: 'center' }}>
      <span style={{ fontSize: 10.5, color: G.muted2, fontWeight: 600, marginRight: 2 }}>Active filters:</span>
      {chips.map((chip, i) => (
        <span key={i} style={{
          display: 'inline-flex', alignItems: 'center', gap: 5,
          padding: '3px 6px 3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 600,
          background: chip.color === 'var(--meadow-text-hover)' ? G.meadowSoft : chip.color + '18', 
          color: chip.color, 
          border: `1px solid ${chip.color === 'var(--meadow-text-hover)' ? G.meadowBorder : chip.color + '33'}`,
        }}>
          {chip.label}
          <button onClick={chip.onRemove} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 14, height: 14, borderRadius: '50%',
            background: 'transparent', border: 'none', cursor: 'pointer',
            padding: 0, color: chip.color,
          }}>
            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </span>
      ))}
    </div>
  )
}

/* ── Confirm modal ── */
export function ActionModal({ mode, name, count, onConfirm, onCancel, busy }) {
  const isBulk = count > 1
  const cfg = {
    archive: {
      iconBg: 'rgba(217, 119, 6, 0.1)', iconStroke: '#F59E0B',
      iconPath: <><path d="M21 8v13H3V8"/><path d="M23 3H1v5h22z"/><line x1="10" y1="12" x2="14" y2="12"/></>,
      title: isBulk ? `Archive ${count} Faculty Members?` : 'Archive Faculty Member?',
      body: isBulk ? `These ${count} members will be hidden from active scheduling but can be restored at any time.`
                   : `${name} will be hidden from active scheduling. You can restore them at any time.`,
      btnBg: 'linear-gradient(135deg,#D97706,#B45309)', btnLabel: busy ? 'Archiving…' : isBulk ? `Archive ${count}` : 'Archive',
    },
    unarchive: {
      iconBg: 'var(--meadow-soft)', iconStroke: 'var(--meadow)',
      iconPath: <><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.5"/></>,
      title: isBulk ? `Restore ${count} Faculty Members?` : 'Restore Faculty Member?',
      body: isBulk ? `These ${count} members will be moved back to the active roster.`
                   : `${name} will be moved back to the active roster and included in scheduling.`,
      btnBg: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, btnLabel: busy ? 'Restoring…' : isBulk ? `Restore ${count}` : 'Restore',
    },
    delete: {
      iconBg: 'rgba(220, 38, 38, 0.1)', iconStroke: '#EF4444',
      iconPath: <><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></>,
      title: isBulk ? `Permanently Delete ${count} Faculty Members?` : 'Permanently Delete?',
      body: isBulk ? `This cannot be undone. All ${count} members and their login accounts will be removed forever.`
                   : `This cannot be undone. ${name} and their login account will be removed forever.`,
      btnBg: '#EF4444', btnLabel: busy ? 'Deleting…' : isBulk ? `Delete ${count}` : 'Yes, Delete',
    },
  }
  const c = cfg[mode] || cfg.delete
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'var(--backdrop)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ background: 'var(--surface)', borderRadius: 18, padding: '28px 28px 24px', maxWidth: 400, width: '100%', boxShadow: '0 20px 60px rgba(15,23,42,0.22)', textAlign: 'center' }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: c.iconBg, margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={c.iconStroke} strokeWidth="2">{c.iconPath}</svg>
        </div>
        <div style={{ fontSize: 16, fontWeight: 700, color: G.ink, marginBottom: 8 }}>{c.title}</div>
        <div style={{ fontSize: 13, color: G.muted2, marginBottom: 24, lineHeight: 1.5 }}>{c.body}</div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} disabled={busy} style={{ flex: 1, padding: '10px', borderRadius: 9, border: `1.5px solid ${G.border}`, background: 'var(--surface)', fontSize: 13, fontWeight: 600, color: G.muted, cursor: busy ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif' }}>Cancel</button>
          <button onClick={onConfirm} disabled={busy} style={{ flex: 1, padding: '10px', borderRadius: 9, border: 'none', background: c.btnBg, fontSize: 13, fontWeight: 700, color: '#fff', cursor: busy ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif', opacity: busy ? 0.7 : 1 }}>{c.btnLabel}</button>
        </div>
      </div>
    </div>
  )
}

/* ── Faculty Card (enhanced) ── */
export function FacultyCard({ faculty, courseTitleMap, selected, onSelect, onClick, onArchive, onUnarchive, onDelete, selectionMode, viewTab, load }) {
  const [hovered, setHovered] = useState(false)
  const isArchived = !!faculty.archived
  const isFullTime = faculty.status === 'full-time'
  const specs      = useMemo(() => facultySpecs(faculty, courseTitleMap), [faculty, courseTitleMap])
  const specCount  = specs.length
  const isCoord    = !!faculty.coordinatorProgram
  const unitCount  = load ? load.units : facultyUnits(faculty)
  const unitCap    = getEffectiveMaxUnits(faculty.status, load ? load.courseCount : 0)
  const unitPct    = unitCap > 0 ? Math.min(100, (unitCount / unitCap) * 100) : 0
  const unitOver   = unitCount > unitCap
  const deloadU    = sumDeload(faculty.deloading)

  const headerBg = isArchived
    ? 'linear-gradient(135deg, #7A9488, #5A7268)'
    : `linear-gradient(135deg, ${G.meadow}, ${G.meadowDeep})`
  const statusLabel = isArchived ? 'Archived' : isFullTime ? 'Full-time' : 'Part-time'

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={onClick}
      style={{
        background: 'var(--surface)', borderRadius: 12,
        border: `1.5px solid ${selected ? G.meadow : hovered ? G.meadowBorder : G.border}`,
        cursor: 'pointer', overflow: 'hidden',
        opacity: isArchived ? 0.85 : 1,
        display: 'flex', flexDirection: 'column',
        boxShadow: selected
          ? `0 0 0 3px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.08)`
          : hovered ? `0 4px 16px rgba(0,0,0,0.10)` : `0 1px 4px rgba(0,0,0,0.05)`,
        transform: hovered && !selected ? 'translateY(-2px)' : 'none',
        transition: 'all 0.15s ease',
        position: 'relative',
      }}
    >
      {/* ── Green header ── */}
      <div style={{ background: headerBg, padding: '10px 11px 9px', position: 'relative', overflow: 'hidden', flex: 1, display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{ position: 'absolute', top: -20, right: -20, width: 70, height: 70, borderRadius: '50%', background: 'rgba(255,255,255,0.06)', pointerEvents: 'none' }}/>
        <div style={{ position: 'absolute', bottom: -12, left: -8, width: 48, height: 48, borderRadius: '50%', background: 'rgba(255,255,255,0.04)', pointerEvents: 'none' }}/>

        {/* Dean / Coordinator / Deload badges — wrapped together so both sit in one tidy row */}
        {(isAdmin(faculty) || isCoord || deloadU > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 5, position: 'relative', zIndex: 1 }}>
            {isAdmin(faculty) && (
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                padding: '2px 6px', borderRadius: 99,
                background: 'rgba(255,255,255,0.2)', fontSize: 8.5, fontWeight: 700,
                color: '#fff', textTransform: 'uppercase', letterSpacing: '.5px', maxWidth: '100%',
              }}>
                <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0 }}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                Dean
              </div>
            )}

            {isCoord && (
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                padding: '2px 6px', borderRadius: 99,
                background: 'rgba(255,215,0,0.22)', fontSize: 8.5, fontWeight: 700,
                color: '#FFD700', textTransform: 'uppercase', letterSpacing: '.5px', maxWidth: '100%', overflow: 'hidden',
              }}>
                <svg width="7" height="7" viewBox="0 0 24 24" fill="#FFD700" stroke="#FFD700" strokeWidth="1" style={{ flexShrink: 0 }}>
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
                </svg>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Program Chair · {faculty.coordinatorProgram}</span>
              </div>
            )}

            {deloadU > 0 && (
              <div style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                padding: '2px 6px', borderRadius: 99,
                background: 'rgba(255,255,255,0.2)', fontSize: 8.5, fontWeight: 700,
                color: '#fff', textTransform: 'uppercase', letterSpacing: '.5px', maxWidth: '100%',
              }}>
                <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0 }}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
                {deloadU}u Deload
              </div>
            )}
          </div>
        )}

        {/* Name (+ optional profile avatar) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingRight: 26, position: 'relative', zIndex: 1 }}>
          {faculty.photoDataUrl && (
            <img
              src={faculty.photoDataUrl}
              alt={faculty.name}
              className="no-theme-filter"
              style={{ width: 26, height: 26, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid rgba(255,255,255,0.45)', flexShrink: 0 }}
            />
          )}
          <div style={{ fontSize: 12.5, fontWeight: 700, color: '#fff', lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {faculty.name}
          </div>
        </div>

        {/* Rank */}
        {faculty.AcademicRank && (
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.75)', fontWeight: 500, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', position: 'relative', zIndex: 1 }}>
            {faculty.AcademicRank}
          </div>
        )}

        {/* Department */}
        {faculty.Department && (
          <div style={{ fontSize: 9.5, color: 'rgba(255,255,255,0.55)', fontWeight: 400, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', position: 'relative', zIndex: 1 }}>
            {faculty.Department}
          </div>
        )}

        {/* Status pill + unit load — pinned to the bottom of the header
            regardless of how much (or little) sits above it */}
        <div style={{ marginTop: 'auto', paddingTop: 8, position: 'relative', zIndex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 5 }}>
            <span style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              padding: '2.5px 8px', borderRadius: 99, fontSize: 9, fontWeight: 700,
              background: 'rgba(255,255,255,0.18)', color: '#fff',
              textTransform: 'uppercase', letterSpacing: '0.6px', flexShrink: 0,
            }}>
              <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'rgba(255,255,255,0.85)', flexShrink: 0 }}/>
              {statusLabel}
              {isArchived && faculty.status && <> · <span style={{ textTransform: 'uppercase', opacity: .7 }}>{faculty.status}</span></>}
            </span>
            <span title={`${unitCount} / ${unitCap} units`} style={{
              fontSize: 10.5, fontWeight: 800, flexShrink: 0, letterSpacing: '.2px',
              color: unitOver ? '#FFDCDC' : '#fff',
            }}>
              {unitCount}<span style={{ opacity: .65, fontWeight: 600, fontSize: 9.5 }}>/{unitCap} units</span>
            </span>
          </div>
          <div style={{ height: 6, borderRadius: 99, background: 'rgba(0,0,0,0.28)', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.2)', overflow: 'hidden' }}>
            <div style={{
              height: '100%', borderRadius: 99, width: `${Math.max(unitPct, unitCount > 0 ? 4 : 0)}%`,
              background: unitOver ? '#EF4444' : '#fff',
              boxShadow: unitOver ? '0 0 6px rgba(239,68,68,0.6)' : '0 0 4px rgba(255,255,255,0.5)',
              transition: 'width .2s',
            }}/>
          </div>
        </div>

        {/* Checkbox */}
        <div onClick={e => { e.stopPropagation(); onSelect() }}
          style={{ position: 'absolute', top: 10, right: 10, opacity: selected ? 1 : hovered || selectionMode ? 0.9 : 0.22, transition: 'opacity 0.15s', zIndex: 2 }}>
          <Checkbox checked={selected}/>
        </div>
      </div>

      {/* ── White bottom ── */}
      <div style={{ padding: '7px 11px 0', flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
          {specCount > 0 ? (
            <span style={{ fontSize: 10.5, fontWeight: 600, color: G.muted2, display: 'flex', alignItems: 'center', gap: 4 }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
              {specCount} {specCount === 1 ? 'course' : 'courses'}
            </span>
          ) : (
            <span style={{ fontSize: 10, color: G.border, fontStyle: 'italic' }}>No specializations</span>
          )}
        </div>
      </div>
      <div style={{ height: 6 }}/>

      {/* ── Hover action bar ── */}
      {hovered && !selectionMode && (
        <div style={{
          position: 'absolute', bottom: 0, left: 0, right: 0,
          background: 'var(--surface)',
          borderTop: `1px solid ${G.borderLight}`, height: 32,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 11px', animation: 'fadeIn 0.13s ease',
        }}>
          <span style={{ fontSize: 10, color: 'var(--meadow-text-hover)', fontWeight: 600 }}>View &amp; edit</span>
          <div style={{ display: 'flex', gap: 4 }}>
            {viewTab === 'active' && (
              <button onClick={e => { e.stopPropagation(); onArchive() }} title="Archive"
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: 'rgba(217, 119, 6, 0.1)', border: '1px solid #FDE68A', color: '#F59E0B', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                onMouseEnter={e => { e.currentTarget.style.background = '#F59E0B'; e.currentTarget.style.color = '#fff' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'rgba(217, 119, 6, 0.1)'; e.currentTarget.style.color = '#F59E0B' }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 8v13H3V8"/><path d="M23 3H1v5h22z"/><line x1="10" y1="12" x2="14" y2="12"/></svg>
              </button>
            )}
            {viewTab === 'archived' && (
              <>
                <button onClick={e => { e.stopPropagation(); onUnarchive() }} title="Restore"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, color: 'var(--meadow-text-hover)', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = G.meadow; e.currentTarget.style.color = '#fff' }}
                  onMouseLeave={e => { e.currentTarget.style.background = G.meadowSoft; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.5"/></svg>
                </button>
                <button onClick={e => { e.stopPropagation(); onDelete() }} title="Delete permanently"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: 'rgba(220, 38, 38, 0.1)', border: '1px solid #FFCCCC', color: '#EF4444', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = '#EF4444'; e.currentTarget.style.color = '#fff' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)'; e.currentTarget.style.color = '#EF4444' }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/* ── Faculty Table (list view) ── */
export function FacultyTable({ faculty, selected, selectionMode, viewTab, onSelect, onSelectAll, allSelected, someSelected, onArchive, onUnarchive, onDelete, navigate, globalSelectedSchedule }) {
  return (
    <div style={{ background: 'var(--surface)', borderRadius: 12, border: `1.5px solid ${G.border}`, overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead>
          <tr style={{ background: G.hover, borderBottom: `1.5px solid ${G.border}` }}>
            <th style={{ width: 40, padding: '10px 14px', textAlign: 'center' }}>
              <div onClick={onSelectAll} style={{ cursor: 'pointer', display: 'inline-flex' }}>
                <Checkbox checked={allSelected} indeterminate={someSelected}/>
              </div>
            </th>
            {[
              { label: 'Name' },
              { label: 'Department' },
              { label: 'Rank / Education' },
              { label: 'Status' },
              { label: 'Courses' },
              { label: 'Actions', right: true },
            ].map(col => (
              <th key={col.label} style={{
                padding: '10px 14px', textAlign: col.right ? 'right' : 'left',
                fontWeight: 700, color: G.muted2, fontSize: 10.5,
                textTransform: 'uppercase', letterSpacing: '.7px', whiteSpace: 'nowrap',
              }}>{col.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {faculty.map((f, i) => {
            const isSel  = selected.has(f.id)
            const specs  = facultySpecs(f)

            return (
              <tr key={f.id}
                onClick={() => navigate(`/dashboard/faculty/${f.id}`, { state: { selectedSchedule: globalSelectedSchedule } })}
                onMouseEnter={e => { if (!isSel) e.currentTarget.style.background = G.hover }}
                onMouseLeave={e => { if (!isSel) e.currentTarget.style.background = 'transparent' }}
                style={{
                  borderBottom: i < faculty.length - 1 ? `1px solid ${G.borderLight}` : 'none',
                  background: isSel ? G.meadowSoft : 'transparent',
                  cursor: 'pointer', transition: 'background .1s',
                }}>

                {/* Checkbox */}
                <td style={{ padding: '10px 14px', textAlign: 'center' }} onClick={e => { e.stopPropagation(); onSelect(f.id) }}>
                  <Checkbox checked={isSel}/>
                </td>

                {/* Name */}
                <td style={{ padding: '10px 14px' }}>
                  <div style={{ fontWeight: 600, color: G.ink, fontSize: 13 }}>{f.name}</div>
                  {isAdmin(f) && (
                    <div style={{ fontSize: 10, color: 'var(--meadow-text-hover)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3, marginTop: 2 }}>
                      <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                      Dean
                    </div>
                  )}
                  {f.coordinatorProgram && (
                    <div style={{ fontSize: 10, color: '#F59E0B', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3, marginTop: 2 }}>
                      <svg width="8" height="8" viewBox="0 0 24 24" fill='#F59E0B'><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                      Program Chair · {f.coordinatorProgram}
                    </div>
                  )}
                </td>

                {/* Department */}
                <td style={{ padding: '10px 14px', color: G.muted2, fontSize: 12 }}>{f.Department || <span style={{ color: G.border }}>—</span>}</td>

                {/* Rank / Education */}
                <td style={{ padding: '10px 14px' }}>
                  {f.AcademicRank && <div style={{ color: G.ink, fontWeight: 500, fontSize: 12 }}>{f.AcademicRank}</div>}
                  {f.Educational_attainment && <div style={{ color: G.muted2, fontSize: 10.5, marginTop: 1 }}>{f.Educational_attainment}</div>}
                  {!f.AcademicRank && !f.Educational_attainment && <span style={{ color: G.border }}>—</span>}
                </td>

                {/* Status */}
                <td style={{ padding: '10px 14px' }}>
                  <span style={{
                    padding: '3px 9px', borderRadius: 99, fontSize: 10.5, fontWeight: 600,
                    background: f.status === 'full-time' ? G.meadowSoft : G.hover,
                    color: f.status === 'full-time' ? 'var(--meadow-text-hover)' : G.muted,
                  }}>
                    {f.status === 'full-time' ? 'Full-time' : 'Part-time'}
                  </span>
                  {f.archived && (
                    <span style={{ marginLeft: 5, padding: '3px 9px', borderRadius: 99, fontSize: 10.5, fontWeight: 600, background: 'rgba(217, 119, 6, 0.1)', color: '#F59E0B' }}>Archived</span>
                  )}
                </td>

                {/* Courses */}
                <td style={{ padding: '10px 14px', color: G.muted2, fontSize: 12 }}>
                  {specs.length > 0 ? (
                    <span style={{ fontWeight: 600, color: G.muted }}>{specs.length} courses</span>
                  ) : <span style={{ color: G.border }}>—</span>}
                </td>

                {/* Actions */}
                <td style={{ padding: '10px 14px', textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                  <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                    {viewTab === 'active' && (
                      <button onClick={() => onArchive(f.id, f.name)} title="Archive"
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: 'rgba(217, 119, 6, 0.1)', border: '1px solid #FDE68A', color: '#F59E0B', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                        onMouseEnter={e => { e.currentTarget.style.background = '#F59E0B'; e.currentTarget.style.color = '#fff' }}
                        onMouseLeave={e => { e.currentTarget.style.background = 'rgba(217, 119, 6, 0.1)'; e.currentTarget.style.color = '#F59E0B' }}>
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 8v13H3V8"/><path d="M23 3H1v5h22z"/><line x1="10" y1="12" x2="14" y2="12"/></svg>
                      </button>
                    )}
                    {viewTab === 'archived' && (
                      <>
                        <button onClick={() => onUnarchive(f.id, f.name)} title="Restore"
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, color: 'var(--meadow-text-hover)', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                          onMouseEnter={e => { e.currentTarget.style.background = G.meadow; e.currentTarget.style.color = '#fff' }}
                          onMouseLeave={e => { e.currentTarget.style.background = G.meadowSoft; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.5"/></svg>
                        </button>
                        <button onClick={() => onDelete(f.id, f.name)} title="Delete permanently"
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: 'rgba(220, 38, 38, 0.1)', border: '1px solid #FFCCCC', color: '#EF4444', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                          onMouseEnter={e => { e.currentTarget.style.background = '#EF4444'; e.currentTarget.style.color = '#fff' }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)'; e.currentTarget.style.color = '#EF4444' }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/* ── Filter modal section card wrapper — gives every filter group a
   consistent bordered container so the modal reads as clear sections
   instead of loosely spread-out chip rows ── */
export function FilterSectionCard({ children, style }) {
  return (
    <div style={{
      border: `1px solid ${G.borderLight}`, borderRadius: 14,
      background: 'var(--surface)', padding: '14px 16px',
      ...style,
    }}>
      {children}
    </div>
  )
}

/* ── Filter modal section header ── */
export function SectionLabel({ label, count, onClear, icon }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {icon && <div style={{ color: G.muted2, display: 'flex' }}>{icon}</div>}
        <span style={{ fontSize: 13, fontWeight: 600, color: G.ink }}>{label}</span>
        {count > 0 && (
          <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: G.meadowSoft, color: 'var(--meadow-text-hover)' }}>{count}</span>
        )}
      </div>
      {count > 0 && (
        <button onClick={onClear} style={{ fontSize: 11.5, color: G.muted2, background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Inter',sans-serif", fontWeight: 500, transition: 'color .15s' }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--meadow-text-hover)'}
          onMouseLeave={e => e.currentTarget.style.color = G.muted2}>
          Clear
        </button>
      )}
    </div>
  )
}

/* ── New Modern Filter pill ── */
export function FilterPill({ label, count, active, onClick, icon }) {
  return (
    <button onClick={onClick} style={{
      padding: '6px 14px', borderRadius: 10, fontSize: 12,
      fontFamily: "'Inter',sans-serif", fontWeight: active ? 600 : 500,
      background: active ? 'var(--meadow-soft)' : 'var(--surface)',
      color: active ? 'var(--meadow-text)' : G.muted,
      border: `1px solid ${active ? G.meadowBorder : G.border}`,
      cursor: 'pointer', transition: 'all .15s',
      display: 'flex', alignItems: 'center', gap: 6,
      boxShadow: active ? '0 2px 8px rgba(0,0,0,0.08)' : '0 1px 2px rgba(0,0,0,0.02)'
    }}
    onMouseEnter={e => { if(!active) { e.currentTarget.style.borderColor = G.meadowBorder; e.currentTarget.style.color = 'var(--meadow-text-hover)' } }}
    onMouseLeave={e => { if(!active) { e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted } }}
    >
      {active && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>}
      {icon && !active && icon}
      <span style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      {count != null && <span style={{ fontSize: 10.5, opacity: active ? 0.8 : 0.5, flexShrink: 0 }}>{count}</span>}
    </button>
  )
}



export const TOUR_SEEN_KEY = 'adminFaculty_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}

/* ═══════════════════════════════════════════════════════════════
   MAIN PAGE
═══════════════════════════════════════════════════════════════ */
/* ── Themed dropdown (replaces native <select>, which renders with the OS's
   light popup and can look disconnected/clipped inside dark modals) ── */
export function Dropdown({ value, onChange, options, disabled }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function handler(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  const current = options.find(o => o.value === value)

  return (
    <div ref={ref} style={{ position: 'relative', flex: 1, minWidth: 0 }}>
      <button type="button" disabled={disabled} onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', minWidth: 0, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
          padding: '8px 10px', borderRadius: 8, border: `1.5px solid ${open ? G.meadow : G.border}`,
          background: 'var(--surface)', color: G.ink, fontSize: 12.5, fontWeight: 500,
          fontFamily: "'Inter',sans-serif", cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.6 : 1, transition: 'border-color .15s',
        }}>
        <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{current?.label ?? ''}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
          style={{ flexShrink: 0, color: G.muted2, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </button>
      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 4px)', left: 0, right: 0, zIndex: 1300,
          background: 'var(--surface)', border: `1.5px solid ${G.border}`, borderRadius: 10,
          boxShadow: '0 12px 32px rgba(0,0,0,0.45)', maxHeight: 220, overflowY: 'auto', padding: 4,
        }}>
          {options.map(o => {
            const active = o.value === value
            return (
              <div key={o.value} onClick={() => { onChange(o.value); setOpen(false) }}
                style={{
                  padding: '8px 10px', borderRadius: 7, fontSize: 12.5, fontFamily: "'Inter',sans-serif",
                  cursor: 'pointer', color: active ? '#fff' : G.ink,
                  background: active ? G.meadow : 'transparent', fontWeight: active ? 600 : 500,
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = G.hover }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>
                {o.label}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* ── Batch Schedule Export Modal ──
   Lets the user pick a saved schedule, an export format, and which of the
   passed-in faculty to include, then exports one file per faculty
   sequentially (reusing the same per-faculty export utilities used on
   FacultyDetailPage's ScheduleSection). */
export function BatchScheduleExportModal({ facultyList, preselectedIds, wasManuallySelected, totalCount, activeFilterLabels = [], onClose, toast }) {
  const storeEvents       = useScheduleStore(s => s.events)
  const scheduleName      = useScheduleStore(s => s.scheduleName)
  const storeAcademicYear = useScheduleStore(s => s.academicYear)
  const storeSemester     = useScheduleStore(s => s.semester)

  const [scheduleNames,   setScheduleNames]   = useState([])
  const [selectedSchedule, setSelectedSchedule] = useState('__current__')
  const [format,          setFormat]          = useState('pdf') // 'pdf' | 'excel'
  const [checked,         setChecked]         = useState(() => new Set(preselectedIds))
  const [listLoading,     setListLoading]     = useState(true)
  const [exporting,       setExporting]       = useState(false)
  const [progress,        setProgress]        = useState({ done: 0, total: 0, label: '' })
  const [result,          setResult]          = useState(null) // { exported, skipped }

  useEffect(() => {
    listSaved()
      .then(res => {
        const list = Array.isArray(res) ? res : []
        setScheduleNames(list.map(item => (typeof item === 'string' ? item : item?.name)).filter(Boolean))
      })
      .catch(() => {})
      .finally(() => setListLoading(false))
  }, [])

  function computeUnits(ev) {
    if (ev.units != null) return ev.units
    if (ev.period) {
      const m = ev.period.match(/(\d+):(\d+)\s*-\s*(\d+):(\d+)/)
      if (m) return Math.round((parseInt(m[3]) * 60 + parseInt(m[4]) - parseInt(m[1]) * 60 - parseInt(m[2])) / 60)
    }
    return 0
  }

  function toggle(id) { setChecked(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n }) }
  function toggleAll() { setChecked(prev => prev.size === facultyList.length ? new Set() : new Set(facultyList.map(f => f.id))) }

  async function handleRun() {
    if (!checked.size || exporting) return
    setExporting(true); setResult(null)
    try {
      let events, meta
      if (selectedSchedule === '__current__') {
        events = storeEvents || []
        meta = { name: scheduleName || 'current', academicYear: storeAcademicYear || '', semester: storeSemester || '' }
      } else {
        const data = await loadSaved(selectedSchedule)
        events = maskEvents(Array.isArray(data.schedule) ? data.schedule : (Array.isArray(data.events) ? data.events : []))
        meta = { name: selectedSchedule, academicYear: data.academicYear || data.academic_year || '', semester: data.semester || '' }
      }

      const targets = facultyList.filter(f => checked.has(f.id))
      let exported = 0
      const skipped = []
      const zip = new JSZip()
      const usedNames = new Set() // guards against two faculty producing the same filename inside the zip

      for (let i = 0; i < targets.length; i++) {
        const f = targets[i]
        setProgress({ done: i, total: targets.length, label: f.name })
        const fEvents = events.filter(e => (e.faculty || '').toLowerCase() === (f.name || '').toLowerCase())
        if (!fEvents.length) { skipped.push(f.name); continue }
        const safeName = (f.name || 'Faculty').replace(/[^a-zA-Z0-9\s-]/g, '').trim()

        let built = null
        if (format === 'pdf') {
          built = await buildFacultyLoadPDFBlob(fEvents, f, meta, computeUnits)
        } else if (format === 'excel') {
          built = await buildScheduleExcelBlob(fEvents, `${safeName} - ${meta.name}`)
        } else if (format === 'ics') {
          built = await buildScheduleICSBlob(fEvents, `${safeName} - ${meta.name}`)
        }
        if (!built) { skipped.push(f.name); continue }

        let { filename } = built
        if (usedNames.has(filename)) {
          const dot = filename.lastIndexOf('.')
          filename = dot === -1 ? `${filename}_${f.id}` : `${filename.slice(0, dot)}_${f.id}${filename.slice(dot)}`
        }
        usedNames.add(filename)
        zip.file(filename, built.blob)
        exported++
      }

      setProgress({ done: targets.length, total: targets.length, label: '' })

      if (exported > 0) {
        const zipBlob = await zip.generateAsync({ type: 'blob' })
        const safeSched = (meta.name || 'schedule').replace(/[^a-zA-Z0-9\s-]/g, '').trim()
        const url = URL.createObjectURL(zipBlob)
        const a = Object.assign(document.createElement('a'), { href: url, download: `${safeSched}_schedules.zip` })
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        URL.revokeObjectURL(url)
      }

      setResult({ exported, skipped })
      if (exported > 0) toast(`Exported ${exported} schedule${exported !== 1 ? 's' : ''} as a zip`, 'success')
      if (skipped.length) toast(`${skipped.length} faculty had no classes in that schedule`, 'info')
    } catch {
      toast('Batch export failed', 'error')
    } finally {
      setExporting(false)
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'var(--backdrop)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ background: 'var(--surface)', borderRadius: 18, padding: '24px 26px', maxWidth: 460, width: '100%', maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(15,23,42,0.22)' }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: G.ink, marginBottom: 4 }}>Batch Export Schedules</div>
        <div style={{ fontSize: 12.5, color: G.muted2, marginBottom: 10 }}>Choose a schedule, a format, and which faculty to include.</div>

        {/* Filter / selection context banner */}
        {wasManuallySelected ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--meadow-text-hover)', background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, borderRadius: 8, padding: '6px 10px', marginBottom: 14, fontWeight: 600 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12"/></svg>
            Using your {preselectedIds.length} manually selected faculty
          </div>
        ) : activeFilterLabels.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, fontSize: 11.5, color: 'var(--meadow-text-hover)', background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, borderRadius: 8, padding: '6px 10px', marginBottom: 14, fontWeight: 600 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0 }}>
              <line x1="4" y1="6" x2="20" y2="6"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="11" y1="18" x2="13" y2="18"/>
            </svg>
            <span>Filtered — {facultyList.length} of {totalCount}:</span>
            {activeFilterLabels.map((label, i) => (
              <span key={i} style={{ background: 'var(--surface)', border: `1px solid ${G.meadowBorder}`, borderRadius: 99, padding: '1px 8px', fontWeight: 600 }}>{label}</span>
            ))}
          </div>
        ) : null}

        {/* Schedule + format row */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
          <Dropdown
            value={selectedSchedule}
            onChange={setSelectedSchedule}
            disabled={listLoading || exporting}
            options={[{ value: '__current__', label: 'Current schedule' }, ...scheduleNames.map(n => ({ value: n, label: n }))]}
          />
          <Dropdown
            value={format}
            onChange={setFormat}
            disabled={exporting}
            options={[{ value: 'pdf', label: 'PDF (Load & Schedule)' }, { value: 'excel', label: 'Excel' }, { value: 'ics', label: 'ICS (Calendar)' }]}
          />
        </div>

        {/* Faculty checklist */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.6px' }}>
            Faculty ({checked.size}/{facultyList.length})
          </span>
          <button onClick={toggleAll} disabled={exporting} style={{ fontSize: 11.5, color: 'var(--meadow-text-hover)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, fontFamily: "'Inter',sans-serif" }}>
            {checked.size === facultyList.length ? 'Deselect all' : 'Select all'}
          </button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', border: `1px solid ${G.borderLight}`, borderRadius: 10, marginBottom: 16, minHeight: 120, maxHeight: 240 }}>
          {facultyList.map(f => (
            <div key={f.id} onClick={() => !exporting && toggle(f.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '8px 12px', cursor: exporting ? 'default' : 'pointer', borderBottom: `1px solid ${G.borderLight}` }}>
              <Checkbox checked={checked.has(f.id)}/>
              <span style={{ fontSize: 12.5, color: G.ink, fontWeight: 500 }}>{f.name}</span>
            </div>
          ))}
        </div>

        {/* Progress / result */}
        {exporting && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 11.5, color: G.muted2, marginBottom: 6 }}>
              Exporting {Math.min(progress.done + 1, progress.total)} of {progress.total} — {progress.label}…
            </div>
            <div style={{ height: 6, borderRadius: 99, background: G.hover, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`, background: G.meadow, transition: 'width .2s' }}/>
            </div>
          </div>
        )}
        {result && !exporting && (
          <div style={{ fontSize: 12, color: G.muted2, marginBottom: 14 }}>
            Done — {result.exported} exported{result.skipped.length ? `, ${result.skipped.length} skipped (no classes in that schedule)` : ''}.
          </div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onClose} disabled={exporting} style={{ flex: 1, padding: '10px', borderRadius: 9, border: `1.5px solid ${G.border}`, background: 'var(--surface)', fontSize: 13, fontWeight: 600, color: G.muted, cursor: exporting ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif' }}>
            {result ? 'Close' : 'Cancel'}
          </button>
          <button onClick={handleRun} disabled={exporting || !checked.size} style={{ flex: 1, padding: '10px', borderRadius: 9, border: 'none', background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, fontSize: 13, fontWeight: 700, color: '#fff', cursor: exporting || !checked.size ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif', opacity: exporting || !checked.size ? 0.6 : 1 }}>
            {exporting ? 'Exporting…' : `Export ${checked.size || ''}`}
          </button>
        </div>
      </div>
    </div>
  )
}
