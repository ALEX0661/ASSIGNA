import { useCallback, useEffect, useMemo, useState } from 'react'
import { useIsMobile } from '../../../hooks/useIsMobile'
import { coordUpdateFaculty } from '../../../services/api'
import UnsavedChangesModal from '../../../components/common/UnsavedChangesModal'
import {
  LEVELS,
  SEMESTERS,
  isExcludedCourse,
  SPEC_MODAL_STYLES,
  LevelBadge,
  RatingPips,
  SearchBox,
  NavBtn,
  SemesterTab,
  BrowseCourseRow,
} from '../../../components/faculty-detail/specializationHelpers'

const DELOAD_PRESETS = [
  { label: 'Program Chair', units: 3 },
  { label: 'Research', units: 3 },
  { label: 'Extension', units: 3 },
  { label: 'Admin Designation', units: 6 },
]

function isPartTime(status) {
  const s = String(status || 'full-time').toLowerCase().replace(/[^a-z]/g, '')
  return s.startsWith('part') || s === 'pt'
}

function deloadSum(deloading) {
  return Math.round(
    (Array.isArray(deloading) ? deloading : []).reduce((acc, d) => acc + Math.max(0, Number(d?.units || 0)), 0) * 100,
  ) / 100
}

function initialsOf(name) {
  const parts = String(name || '').replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function normalizeSpecs(list) {
  const seen = new Set()
  const out = []
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || typeof s !== 'object') continue
    const code = String(s.courseCode || '').trim().toUpperCase()
    const title = String(s.title || s.courseTitle || '').trim()
    if (!code && !title) continue
    const key = code || title.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      courseCode: code,
      title,
      rating: Math.max(1, Math.min(5, Number(s.rating || 3))),
      priority: Boolean(s.priority),
    })
  }
  return out
}

function normalizeDeload(list) {
  return (Array.isArray(list) ? list : [])
    .map(d => ({
      label: String(d?.label || '').trim(),
      units: Math.round(Math.max(0, Number(d?.units || 0)) * 100) / 100,
    }))
    .filter(d => d.label && d.units > 0)
}

export default function CoordFacultyManageModal({
  faculty,
  initialTab = 'deload',
  commitment = null,
  program = '',
  programCourses = [],
  onClose,
  onSaved,
  toast,
}) {
  const isMobile = useIsMobile()
  const [tab, setTab] = useState(initialTab || 'deload') // 'deload' | 'assigned' | 'browse' | 'schedule'
  const [saving, setSaving] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)

  const committedUnits = Math.round(Number(commitment?.units || 0) * 10) / 10
  const committedProgs = Array.isArray(commitment?.programs) ? commitment.programs : []
  const committedSessions = useMemo(
    () => (Array.isArray(commitment?.sessions) ? commitment.sessions : []),
    [commitment],
  )
  const sessionsByDay = useMemo(() => {
    const order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
    const map = new Map()
    for (const s of committedSessions) {
      const d = s.day || 'Unscheduled'
      if (!map.has(d)) map.set(d, [])
      map.get(d).push(s)
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ia = order.indexOf(a[0])
      const ib = order.indexOf(b[0])
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  }, [committedSessions])

  // Baseline snapshots for dirty detection
  const initialDeload = useMemo(() => normalizeDeload(faculty?.deloading), [faculty])
  const initialSpecs = useMemo(() => normalizeSpecs(faculty?.specializations), [faculty])

  // Deloading state
  const [deloading, setDeloading] = useState(() => initialDeload)
  const [newLabel, setNewLabel] = useState('')
  const [newUnits, setNewUnits] = useState('3')

  // Specializations state
  const [specs, setSpecs] = useState(() => initialSpecs)
  const [assignedQ, setAssignedQ] = useState('')
  const [levelFilter, setLevelFilter] = useState('All')

  // Browse Catalog state (mirrors SpecializationModal)
  const [browseQ, setBrowseQ] = useState('')
  const [activeSem, setActiveSem] = useState('All')
  const [hideAssigned, setHideAssigned] = useState(false)
  const [pending, setPending] = useState({}) // { courseCode: { rating, title } }

  // Normalize catalog courses (program courses, excluding minor prefixes)
  const catalogCourses = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const c of programCourses || []) {
      const code = String(c.courseCode || c.course_code || c.code || '').trim().toUpperCase()
      const title = String(c.title || c.Title || c.name || '').trim()
      const semester = c.semester || '1st Semester'
      if (!code || isExcludedCourse(code)) continue
      const key = code.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ courseCode: code, title, semester, program: c.program || program })
    }
    out.sort((a, b) => a.courseCode.localeCompare(b.courseCode))
    return out
  }, [programCourses, program])

  const courseTitleMap = useMemo(() => {
    const m = {}
    for (const c of programCourses || []) {
      const code = String(c.courseCode || '').trim().toUpperCase()
      if (code && c.title) m[code] = c.title
    }
    return m
  }, [programCourses])

  const existingCodes = useMemo(
    () => new Set(specs.map(s => (s.courseCode || '').toUpperCase().trim())),
    [specs],
  )

  const pendingList = useMemo(
    () => Object.entries(pending).map(([code, info]) => ({ code, ...info })),
    [pending],
  )
  const pendingCount = pendingList.length

  const hasUnsavedChanges = useMemo(() => (
    JSON.stringify(normalizeDeload(deloading)) !== JSON.stringify(initialDeload) ||
    JSON.stringify(normalizeSpecs(specs)) !== JSON.stringify(initialSpecs) ||
    pendingCount > 0
  ), [deloading, initialDeload, specs, initialSpecs, pendingCount])

  const requestClose = useCallback(() => {
    if (saving) return
    if (hasUnsavedChanges) setConfirmClose(true)
    else onClose()
  }, [saving, hasUnsavedChanges, onClose])

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (confirmClose) setConfirmClose(false)
        else requestClose()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmClose, requestClose])

  const partTime = isPartTime(faculty?.status)
  const totalDeload = deloadSum(deloading)
  const baseCap = partTime ? 15 : 24
  const netRegular = Math.max(0, Math.round((baseCap - totalDeload) * 10) / 10)
  const deloadPct = Math.min(100, Math.round((totalDeload / Math.max(1, baseCap)) * 100))

  // Filtered Assigned Specs
  const filteredAssigned = useMemo(() => {
    const q = assignedQ.trim().toLowerCase()
    return specs.filter(s => {
      if (levelFilter !== 'All' && (s.rating || 3) !== levelFilter) return false
      if (!q) return true
      const code = (s.courseCode || '').toLowerCase()
      const title = (s.title || courseTitleMap[s.courseCode] || '').toLowerCase()
      return code.includes(q) || title.includes(q)
    })
  }, [specs, assignedQ, levelFilter, courseTitleMap])

  // Filtered Browse Catalog
  const coursesBySem = useMemo(() => {
    const map = { All: catalogCourses }
    SEMESTERS.slice(1).forEach(sem => {
      map[sem] = catalogCourses.filter(c => c.semester === sem)
    })
    return map
  }, [catalogCourses])

  const filteredBrowse = useMemo(() => {
    const q = browseQ.trim().toLowerCase()
    const base = coursesBySem[activeSem] || catalogCourses
    return base.filter(c => {
      if (hideAssigned && existingCodes.has(c.courseCode.toUpperCase())) return false
      if (!q) return true
      return c.courseCode.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)
    })
  }, [coursesBySem, activeSem, catalogCourses, hideAssigned, existingCodes, browseQ])

  const addDeloadItem = (label, units) => {
    const cleanLabel = String(label || '').trim()
    const num = Math.round(Math.max(0, Number(units || 0)) * 10) / 10
    if (!cleanLabel || num <= 0) return
    setDeloading(prev => [...prev, { label: cleanLabel, units: num }])
  }

  const togglePending = useCallback((course, rating) => {
    const code = course.courseCode
    setPending(prev => {
      if (prev[code]?.rating === rating) {
        const next = { ...prev }
        delete next[code]
        return next
      }
      return { ...prev, [code]: { rating, title: course.title } }
    })
  }, [])

  const commitPending = () => {
    if (!pendingList.length) return
    setSpecs(prev => {
      const next = [...prev]
      for (const p of pendingList) {
        if (!existingCodes.has(p.code.toUpperCase())) {
          next.unshift({
            courseCode: p.code.toUpperCase(),
            title: p.title || courseTitleMap[p.code.toUpperCase()] || '',
            rating: p.rating,
            priority: false,
          })
        }
      }
      return normalizeSpecs(next)
    })
    setPending({})
    setTab('assigned')
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      // Auto-commit any staged courses before saving so nothing is lost
      let finalSpecs = [...specs]
      if (pendingList.length > 0) {
        for (const p of pendingList) {
          if (!existingCodes.has(p.code.toUpperCase())) {
            finalSpecs.unshift({
              courseCode: p.code.toUpperCase(),
              title: p.title || courseTitleMap[p.code.toUpperCase()] || '',
              rating: p.rating,
              priority: false,
            })
          }
        }
        finalSpecs = normalizeSpecs(finalSpecs)
      }
      const cleanDeload = normalizeDeload(deloading)
      const res = await coordUpdateFaculty(faculty.id, {
        deloading: cleanDeload,
        specializations: finalSpecs,
      })
      toast?.(`Saved deloading & specializations for ${faculty.name}.`, 'success', 3200)
      onSaved(faculty.id, {
        deloading: res.deloading ?? cleanDeload,
        specializations: res.specializations ?? finalSpecs,
      })
      onClose()
    } catch (err) {
      toast?.(err?.response?.data?.detail || err?.message || 'Failed to save faculty changes.', 'error', 4000)
    } finally {
      setSaving(false)
    }
  }

  const breakdown = useMemo(() => {
    const counts = {}
    specs.forEach(s => { const r = s.rating || 3; counts[r] = (counts[r] || 0) + 1 })
    return LEVELS.slice().reverse().filter(l => counts[l.rating]).map(l => ({ ...l, count: counts[l.rating] }))
  }, [specs])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cf-manage-title"
      onClick={e => { if (e.target === e.currentTarget) requestClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10020,
        background: 'rgba(10, 22, 16, 0.52)', backdropFilter: 'blur(3px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isMobile ? 8 : 16,
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <style>{SPEC_MODAL_STYLES}</style>
      <div
        style={{
          width: 'min(880px, 100%)',
          height: isMobile ? '92dvh' : 'min(660px, 90dvh)',
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: isMobile ? 14 : 18,
          boxShadow: '0 24px 64px rgba(10, 22, 16, 0.30)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* ── Header ── */}
        <div style={{
          flexShrink: 0,
          padding: isMobile ? '13px 14px' : '15px 20px',
          background: 'linear-gradient(135deg, var(--meadow), var(--meadow-deep))',
          color: '#fff',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            {faculty.photoDataUrl ? (
              <img src={faculty.photoDataUrl} alt="" style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover', border: '2px solid rgba(255,255,255,0.4)', flexShrink: 0 }} />
            ) : (
              <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'rgba(255,255,255,0.2)', border: '1.5px solid rgba(255,255,255,0.38)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 14, flexShrink: 0 }}>
                {initialsOf(faculty.name)}
              </div>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 id="cf-manage-title" style={{ margin: 0, fontSize: isMobile ? 15 : 16.5, fontWeight: 800, fontFamily: "'Sora', sans-serif", whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {faculty.name}
                </h2>
                <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: 'rgba(255,255,255,0.2)' }}>
                  {partTime ? 'Part-Time' : 'Full-Time'}
                </span>
                {hasUnsavedChanges && (
                  <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 99, background: '#FEF3C7', color: '#92400E' }}>
                    Unsaved
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 2 }}>
                {netRegular}u regular teaching room ({baseCap}u base − {totalDeload}u deload) · {specs.length} specialization{specs.length === 1 ? '' : 's'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close"
            style={{
              width: 32, height: 32, padding: 0, borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.32)', background: 'rgba(255,255,255,0.16)',
              color: '#fff', fontSize: 18, fontWeight: 700, lineHeight: 1, cursor: 'pointer', flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            ×
          </button>
        </div>

        {/* ── Main Split Body (Sidebar Nav + Right Workspace, matching SpecializationModal) ── */}
        <div style={{ flex: '1 1 0', minHeight: 0, display: 'flex', flexDirection: isMobile ? 'column' : 'row', overflow: 'hidden' }}>
          {/* Left Navigation Sidebar */}
          <div style={{
            width: isMobile ? '100%' : 210,
            flexShrink: 0,
            borderRight: isMobile ? 'none' : '1px solid var(--border)',
            borderBottom: isMobile ? '1px solid var(--border)' : 'none',
            background: 'var(--bg)',
            padding: isMobile ? '8px 10px' : '14px 10px',
            display: 'flex',
            flexDirection: isMobile ? 'row' : 'column',
            gap: 6,
            overflowX: isMobile ? 'auto' : 'visible',
          }}>
            <NavBtn
              active={tab === 'deload'}
              onClick={() => setTab('deload')}
              label="Deloading"
              badge={`${totalDeload}u`}
              icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 20V10" /><path d="M18 20V4" /><path d="M6 20v-4" /></svg>}
            />
            <NavBtn
              active={tab === 'assigned'}
              onClick={() => setTab('assigned')}
              label="Assigned Specs"
              badge={specs.length}
              icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>}
            />
            <NavBtn
              active={tab === 'browse'}
              onClick={() => setTab('browse')}
              label="Browse Catalog"
              badge={pendingCount > 0 ? `+${pendingCount}` : catalogCourses.length}
              icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></svg>}
            />
            <NavBtn
              active={tab === 'schedule'}
              onClick={() => setTab('schedule')}
              label="Current Schedule"
              badge={committedSessions.length}
              icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></svg>}
            />

            {!isMobile && (() => {
              const remainingAfterOther = Math.round((netRegular - committedUnits) * 10) / 10
              const usedPct = baseCap > 0 ? Math.min(100, Math.round((committedUnits / baseCap) * 100)) : 0
              const freePct = Math.max(0, 100 - deloadPct - usedPct)
              return (
                <div style={{ marginTop: 'auto', padding: '10px 10px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 7 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted2)' }}>
                    Capacity Summary
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Base cap</span>
                    <strong style={{ color: 'var(--ink)' }}>{baseCap}u</strong>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between' }}>
                    <span>Deloading</span>
                    <strong style={{ color: totalDeload > 0 ? '#b45309' : 'var(--ink)' }}>−{totalDeload}u</strong>
                  </div>
                  {committedUnits > 0 && (
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', justifyContent: 'space-between' }}>
                      <span>{committedProgs.join(', ') || 'Other progs'}</span>
                      <strong style={{ color: '#1d4ed8' }}>−{committedUnits}u</strong>
                    </div>
                  )}
                  <div style={{ height: 5, borderRadius: 99, background: 'var(--hover)', overflow: 'hidden', display: 'flex' }}>
                    {deloadPct > 0 && <div style={{ width: `${deloadPct}%`, height: '100%', background: '#64748b' }} />}
                    {usedPct > 0 && <div style={{ width: `${usedPct}%`, height: '100%', background: '#2563eb' }} />}
                    {freePct > 0 && <div style={{ width: `${freePct}%`, height: '100%', background: 'var(--meadow)' }} />}
                  </div>
                  <div style={{ fontSize: 11.5, color: committedUnits > 0 && remainingAfterOther <= 0 ? '#dc2626' : 'var(--meadow-text)', fontWeight: 800, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{committedUnits > 0 ? 'Remaining room' : 'Teaching room'}</span>
                    <span>{committedUnits > 0 ? (remainingAfterOther > 0 ? `${remainingAfterOther}u` : `${remainingAfterOther}u`) : `${netRegular}u`}</span>
                  </div>

                  {breakdown.length > 0 && (
                    <div style={{ borderTop: '1px solid var(--border)', paddingTop: 7, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                      {breakdown.map(b => (
                        <span key={b.rating} style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: b.bg, color: b.color }}>
                          ★{b.rating} · {b.count}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )
            })()}
          </div>

          {/* Right Workspace */}
          <div style={{ flex: '1 1 0', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {tab === 'deload' && (
              <div style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', padding: isMobile ? '14px' : '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: 'var(--ink)' }}>Administrative &amp; Designation Deloading</h3>
                  <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                    Deloading units subtract directly from {faculty.name}&apos;s regular teaching cap ({baseCap}u → <strong>{netRegular}u</strong>).
                  </p>
                </div>

                {/* Quick Presets */}
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>Quick presets:</span>
                  {DELOAD_PRESETS.map(p => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => addDeloadItem(p.label, p.units)}
                      style={{
                        padding: '4px 10px', borderRadius: 999,
                        border: '1px solid var(--meadow-border)', background: 'var(--meadow-soft)',
                        color: 'var(--meadow-text)', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                      }}
                    >
                      + {p.label} ({p.units}u)
                    </button>
                  ))}
                </div>

                {/* Add custom deload row */}
                <div style={{ padding: '12px 14px', borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="text"
                    value={newLabel}
                    onChange={e => setNewLabel(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && newLabel.trim() && Number(newUnits) > 0) {
                        addDeloadItem(newLabel, newUnits)
                        setNewLabel('')
                        setNewUnits('3')
                      }
                    }}
                    placeholder="Designation or reason (e.g. Research Lead, Coordinator)…"
                    style={{ flex: '1 1 220px', padding: '8px 11px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)', fontSize: 12.5, fontFamily: 'inherit' }}
                  />
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <input
                      type="number"
                      min="0.5"
                      max="24"
                      step="0.5"
                      value={newUnits}
                      onChange={e => setNewUnits(e.target.value)}
                      style={{ width: 76, padding: '8px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)', fontSize: 12.5, fontFamily: 'inherit' }}
                    />
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>units</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newLabel.trim() || Number(newUnits) <= 0) return
                      addDeloadItem(newLabel, newUnits)
                      setNewLabel('')
                      setNewUnits('3')
                    }}
                    style={{ padding: '8px 15px', borderRadius: 8, border: 'none', background: 'linear-gradient(135deg, var(--meadow), var(--meadow-deep))', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
                  >
                    + Add
                  </button>
                </div>

                {/* Active deload list */}
                {deloading.length === 0 ? (
                  <div style={{ padding: '32px 16px', textAlign: 'center', fontSize: 12.5, color: 'var(--muted)', borderRadius: 12, border: '1.5px dashed var(--border)', background: 'var(--bg)' }}>
                    No deloading items assigned. Use a quick preset or add one above.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    {deloading.map((d, idx) => (
                      <div
                        key={`${d.label}-${idx}`}
                        style={{
                          padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--surface)',
                          display: 'flex', alignItems: 'center', gap: 8,
                        }}
                      >
                        <input
                          type="text"
                          value={d.label}
                          onChange={e => setDeloading(prev => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                          style={{ flex: 1, minWidth: 0, padding: '6px 9px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)', fontSize: 12.5, fontWeight: 600, fontFamily: 'inherit' }}
                        />
                        <input
                          type="number"
                          min="0.5"
                          max="24"
                          step="0.5"
                          value={d.units}
                          onChange={e => setDeloading(prev => prev.map((x, i) => (i === idx ? { ...x, units: Number(e.target.value) } : x)))}
                          style={{ width: 72, padding: '6px 8px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)', fontSize: 12.5, fontWeight: 700, fontFamily: 'inherit' }}
                        />
                        <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>u</span>
                        <button
                          type="button"
                          onClick={() => setDeloading(prev => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove deloading item"
                          style={{ width: 28, height: 28, padding: 0, borderRadius: 7, border: '1px solid rgba(220,38,38,0.28)', background: 'rgba(220,38,38,0.06)', color: '#dc2626', fontSize: 15, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'assigned' && (
              <>
                <div style={{ flexShrink: 0, padding: '12px 18px', borderBottom: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 220px' }}>
                      <SearchBox value={assignedQ} onChange={setAssignedQ} placeholder="Search assigned courses by code or title…" />
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('browse')}
                      style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid var(--meadow-border)', background: 'var(--meadow-soft)', color: 'var(--meadow-text)', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}
                    >
                      + Browse Catalog
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                    {['All', 5, 4, 3, 2, 1].map(lvl => {
                      const active = levelFilter === lvl
                      const meta = typeof lvl === 'number' ? LEVELS.find(l => l.rating === lvl) : null
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setLevelFilter(lvl)}
                          style={{
                            padding: '3px 9px', borderRadius: 999,
                            border: `1px solid ${active ? 'var(--meadow-border)' : 'var(--border)'}`,
                            background: active ? 'var(--meadow-soft)' : 'var(--surface)',
                            color: active ? 'var(--meadow-text)' : 'var(--muted)',
                            fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                          }}
                        >
                          {lvl === 'All' ? `All (${specs.length})` : `★${lvl} ${meta?.label || ''}`}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 7 }}>
                  {filteredAssigned.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                      {specs.length === 0
                        ? 'No specializations assigned yet. Click "Browse Catalog" to rate and add courses.'
                        : 'No assigned courses match your filter.'}
                    </div>
                  ) : (
                    filteredAssigned.map((sp) => (
                      <div
                        key={sp.courseCode}
                        style={{
                          padding: '10px 12px', borderRadius: 11,
                          border: `1px solid ${sp.priority ? 'rgba(245,158,11,0.4)' : 'var(--border)'}`,
                          background: sp.priority ? 'rgba(245,158,11,0.04)' : 'var(--surface)',
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
                        }}
                      >
                        <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)' }}>{sp.courseCode}</span>
                            <LevelBadge rating={sp.rating} />
                          </div>
                          {(sp.title || courseTitleMap[sp.courseCode]) && (
                            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {sp.title || courseTitleMap[sp.courseCode]}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <RatingPips
                            value={sp.rating}
                            onChange={r => setSpecs(prev => prev.map(x => (x.courseCode === sp.courseCode ? { ...x, rating: r } : x)))}
                            size="sm"
                          />
                          <button
                            type="button"
                            onClick={() => setSpecs(prev => prev.map(x => (x.courseCode === sp.courseCode ? { ...x, priority: !x.priority } : x)))}
                            title="Flag as priority course for this instructor"
                            style={{
                              padding: '4px 8px', borderRadius: 7,
                              border: `1px solid ${sp.priority ? 'rgba(245,158,11,0.45)' : 'var(--border)'}`,
                              background: sp.priority ? 'rgba(245,158,11,0.14)' : 'var(--bg)',
                              color: sp.priority ? '#b45309' : 'var(--muted)',
                              fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                            }}
                          >
                            ★ Priority
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpecs(prev => prev.filter(x => x.courseCode !== sp.courseCode))}
                            aria-label={`Remove ${sp.courseCode}`}
                            style={{ width: 26, height: 26, padding: 0, borderRadius: 7, border: '1px solid rgba(220,38,38,0.28)', background: 'rgba(220,38,38,0.06)', color: '#dc2626', fontSize: 14, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                          >
                            ×
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {tab === 'browse' && (
              <>
                <div style={{ flexShrink: 0, padding: '12px 18px', borderBottom: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 220px' }}>
                      <SearchBox value={browseQ} onChange={setBrowseQ} placeholder={`Search ${program || 'program'} courses to rate & add…`} />
                    </div>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 600, color: 'var(--ink)', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                      <input type="checkbox" checked={hideAssigned} onChange={e => setHideAssigned(e.target.checked)} style={{ accentColor: 'var(--meadow)' }} />
                      Hide assigned
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {SEMESTERS.map(sem => (
                      <SemesterTab
                        key={sem}
                        label={sem}
                        active={activeSem === sem}
                        count={(coursesBySem[sem] || []).length}
                        onClick={() => setActiveSem(sem)}
                      />
                    ))}
                  </div>
                </div>

                <div style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', padding: '10px 18px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {filteredBrowse.length === 0 ? (
                    <div style={{ padding: '36px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                      No courses match your search or semester filter.
                    </div>
                  ) : (
                    filteredBrowse.map(c => (
                      <BrowseCourseRow
                        key={c.courseCode}
                        course={c}
                        already={existingCodes.has(c.courseCode.toUpperCase())}
                        staged={pending[c.courseCode] || null}
                        onRate={(rating) => togglePending(c, rating)}
                      />
                    ))
                  )}
                </div>

                {pendingCount > 0 && (
                  <div style={{
                    flexShrink: 0,
                    padding: '9px 18px',
                    borderTop: '1px solid var(--meadow-border)',
                    background: 'var(--meadow-soft)',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
                  }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--meadow-text)' }}>
                      {pendingCount} course{pendingCount === 1 ? '' : 's'} rated &amp; ready to add
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setPending({})}
                        style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--muted)', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={commitPending}
                        style={{ padding: '5px 12px', borderRadius: 7, border: 'none', background: 'var(--meadow)', color: '#fff', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
                      >
                        Add {pendingCount} Course{pendingCount === 1 ? '' : 's'}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {tab === 'schedule' && (
              <div style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', padding: isMobile ? '14px' : '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: 'var(--ink)' }}>
                      Approved Classes in Other Programs
                    </h3>
                    <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                      The solver automatically blocks these times and counts these units so {faculty.name} will never be double-booked.
                    </p>
                  </div>
                  {committedUnits > 0 && (
                    <span style={{
                      padding: '5px 11px', borderRadius: 99, fontSize: 11.5, fontWeight: 800,
                      background: 'rgba(37,99,235,0.10)', color: '#1d4ed8', border: '1px solid rgba(37,99,235,0.25)',
                    }}>
                      {committedUnits}u committed · {Math.max(0, Math.round((netRegular - committedUnits) * 10) / 10)}u regular left
                    </span>
                  )}
                </div>

                {committedSessions.length === 0 ? (
                  <div style={{ padding: '32px 18px', borderRadius: 12, border: '1px dashed var(--border)', textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                    No approved classes in other programs for this round yet — {faculty.name} has all <strong>{netRegular}u</strong> regular capacity open.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {sessionsByDay.map(([day, list]) => (
                      <div key={day} style={{ borderRadius: 11, border: '1px solid var(--border)', overflow: 'hidden', background: 'var(--surface)' }}>
                        <div style={{
                          padding: '7px 12px', background: 'var(--bg)', borderBottom: '1px solid var(--border)',
                          fontSize: 11.5, fontWeight: 800, color: 'var(--ink)',
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        }}>
                          <span>{day}</span>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>
                            {list.length} session{list.length === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                          {list.map((s, idx) => (
                            <div
                              key={`${day}-${idx}-${s.courseCode}-${s.period}`}
                              style={{
                                padding: '9px 12px',
                                borderTop: idx > 0 ? '1px solid var(--border)' : 'none',
                                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink)' }}>{s.courseCode}</span>
                                  <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 99, background: 'rgba(37,99,235,0.10)', color: '#1d4ed8' }}>
                                    {s.program}{s.year ? ` Y${s.year}` : ''}{s.blocks?.length ? ` · ${s.blocks.join('+')}` : ''}
                                  </span>
                                  {s.session && (
                                    <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 99, background: 'var(--hover)', color: 'var(--muted)' }}>
                                      {s.session}
                                    </span>
                                  )}
                                </div>
                                {s.title && (
                                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>{s.title}</div>
                                )}
                              </div>
                              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>{s.period || 'TBA'}</div>
                                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                  {s.room || 'TBA'}{s.units > 0 ? ` · ${s.units}u` : ''}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── Footer ── */}
        <div style={{
          flexShrink: 0,
          padding: '11px 20px',
          borderTop: '1px solid var(--border)',
          background: 'var(--bg)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
        }}>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>
            {hasUnsavedChanges
              ? 'You have unsaved changes — click Save Changes to apply.'
              : 'All changes saved.'}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || !hasUnsavedChanges}
              style={{
                padding: '7px 18px', borderRadius: 8, border: 'none',
                background: hasUnsavedChanges ? 'linear-gradient(135deg, var(--meadow), var(--meadow-deep))' : 'var(--border)',
                color: hasUnsavedChanges ? '#fff' : 'var(--muted)',
                fontSize: 12, fontWeight: 700,
                cursor: hasUnsavedChanges && !saving ? 'pointer' : 'not-allowed',
                fontFamily: 'inherit',
                boxShadow: hasUnsavedChanges ? '0 3px 10px rgba(0,0,0,0.2)' : 'none',
              }}
            >
              {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </div>
      </div>

      {confirmClose && (
        <UnsavedChangesModal
          subject={`${faculty.name}'s deloading & specializations`}
          onConfirm={() => { setConfirmClose(false); onClose() }}
          onCancel={() => setConfirmClose(false)}
        />
      )}
    </div>
  )
}
