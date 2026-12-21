import { useState, useMemo, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { TV } from './svPrimitives'
import { getFacultyPreference, formatPreferenceSummary } from './svHelpers'
import {
  HOME_DEPT_FALLBACK, RATING, norm, deptInfo, fmtUnits, titleCase,
  initialsOf, normalizeSpecs, buildFacultySchedule, FacultySchedulePanel,
  IcInfo, IcClose, IcSearch, IcCheck, IcLock, IcCal, IcAlert,
} from './facultyInfoHelpers'

export { deptInfo }

/* ── Small pieces exported for the faculty rows ──────────────────────────── */

/** Department badge shown beside a faculty name. Purple = other department. */
export function DeptBadge({ dept, home = HOME_DEPT_FALLBACK, onDark = false, style = {} }) {
  const { label, isHome } = deptInfo(dept, home)
  const look = onDark
    ? { background: 'rgba(255,255,255,.2)', color: '#fff', border: '1px solid rgba(255,255,255,.35)' }
    : isHome
      ? { background: 'var(--meadow-soft)', color: 'var(--meadow-text, #166534)', border: '1px solid var(--meadow-border)' }
      : { background: 'rgba(139,92,246,.14)', color: '#8B5CF6', border: '1px solid rgba(139,92,246,.4)' }
  return (
    <span
      title={isHome ? `${label} faculty` : `${label} faculty · manual-assign only`}
      style={{
        display: 'inline-flex', alignItems: 'center', flexShrink: 0,
        padding: '2px 8px', borderRadius: 99, fontSize: 9, fontWeight: 800,
        letterSpacing: '.5px', textTransform: 'uppercase', lineHeight: 1.3,
        fontStyle: 'normal', ...look, ...style,
      }}
    >
      {label}
    </span>
  )
}

/** Round "i" button — opens the faculty info modal. Never selects the row. */
export function FacultyInfoButton({ onClick, name }) {
  return (
    <button
      type="button"
      className="fim-info-btn"
      title={name ? `View details for ${name}` : 'View faculty details'}
      aria-label={name ? `View details for ${name}` : 'View faculty details'}
      onClick={e => { e.stopPropagation(); onClick?.() }}
      onMouseDown={e => e.stopPropagation()}
    >
      <IcInfo size={11} />
    </button>
  )
}

/* ── The modal ───────────────────────────────────────────────────────────── */
/**
 * Props
 *   faculty      faculty document (name, AcademicRank, Department, status, email,
 *                Educational_attainment, units, max_units, specializations, ...)
 *   courseCode   course of the session being assigned (highlights the match)
 *   unitInfo     optional { usedUnits, maxUnits } from the session modal
 *   availability optional string, e.g. the part-time preference summary
 *   isSelected   true when this faculty is already the picked one
 *   onSelect     optional; when given, shows a "Select for assignment" button
 *   home         home department (default "CCS")
 *   allEvents    optional full event list; when given, a Schedule tab shows this
 *                faculty's sessions with conflict + preference checks
 *   initialTab   'overview' (default) or 'schedule'
 *   onClose      required
 */
export default function FacultyInfoModal({
  faculty, courseCode = '', unitInfo = null, availability = '',
  isSelected = false, onSelect, home = HOME_DEPT_FALLBACK, onClose,
  allEvents = null, initialTab = 'overview',
}) {
  const [q, setQ] = useState('')
  const [tab, setTab] = useState(initialTab)
  const [maxed, setMaxed] = useState(false)

  // Esc closes this modal only (capture + stop so the session modal stays open)
  useEffect(() => {
    const onKey = e => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.stopImmediatePropagation?.()
      onClose?.()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const target = norm(courseCode).toUpperCase()

  const specs = useMemo(() => {
    return normalizeSpecs(faculty?.specializations).sort((a, b) => {
      const am = target && a.code.toUpperCase() === target ? 1 : 0
      const bm = target && b.code.toUpperCase() === target ? 1 : 0
      if (am !== bm) return bm - am
      if (a.rating !== b.rating) return b.rating - a.rating
      return a.code.localeCompare(b.code)
    })
  }, [faculty, target])

  const visibleSpecs = useMemo(() => {
    const s = norm(q).toLowerCase()
    if (!s) return specs
    return specs.filter(x => x.code.toLowerCase().includes(s) || x.title.toLowerCase().includes(s))
  }, [specs, q])

  const hasSchedule = Array.isArray(allEvents)
  const pref = useMemo(() => getFacultyPreference(faculty), [faculty])
  const schedule = useMemo(
    () => (hasSchedule && faculty ? buildFacultySchedule(allEvents, faculty.name, pref) : null),
    [hasSchedule, allEvents, faculty, pref]
  )

  if (!faculty) return null

  const activeTab = hasSchedule ? tab : 'overview'
  const { label: deptLabel, isHome } = deptInfo(faculty.Department, home)
  const match     = target ? specs.find(s => s.code.toUpperCase() === target) : null
  const status    = titleCase(faculty.status || 'full-time')
  const used      = unitInfo?.usedUnits ?? faculty.units ?? 0
  const max       = unitInfo?.maxUnits  ?? faculty.max_units ?? 0
  const loadPct   = max > 0 ? Math.min(100, Math.round((Number(used) / Number(max)) * 100)) : 0
  const loadColor = loadPct > 100 ? '#EF4444' : loadPct > 80 ? '#F59E0B' : 'var(--meadow)'

  const heroBg = isHome
    ? `linear-gradient(135deg, var(--meadow), ${TV.deep})`
    : 'linear-gradient(135deg, #8B5CF6, #5B21B6)'

  const fields = [
    { label: 'Department',     value: deptLabel },
    { label: 'Employment',     value: status },
    { label: 'Academic rank',  value: norm(faculty.AcademicRank) },
    { label: 'Education',      value: norm(faculty.Educational_attainment) },
    { label: 'Email',          value: norm(faculty.email), wide: true },
  ]
  const availText = availability || formatPreferenceSummary(pref)
  if (availText) fields.push({ label: 'Preferred availability', value: availText, wide: true })

  return createPortal(
    <div
      className="fim-overlay"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose?.() }}
      style={{ '--fim-border': TV.border, '--fim-muted': TV.muted, '--fim-text': TV.text, '--fim-deep': TV.deep }}
    >
      <div className={`fim-card${activeTab === 'schedule' ? ` wide${maxed ? ' max' : ''}` : ''}`} role="dialog" aria-modal="true" aria-label={`${faculty.name} details`}>

        {/* Hero */}
        <div className={`fim-hero${activeTab === 'schedule' ? ' compact' : ''}`} style={{ background: heroBg }}>
          <button type="button" className="fim-close" onClick={onClose} aria-label="Close"><IcClose /></button>
          <div className="fim-hero-row">
            <div className="fim-avatar">{initialsOf(faculty.name)}</div>
            <div style={{ minWidth: 0, paddingRight: activeTab === 'schedule' ? 0 : 34 }}>
              <h3 className="fim-name">{faculty.name}</h3>
              <p className="fim-rank">{norm(faculty.AcademicRank) || 'Faculty member'}</p>
            </div>
          </div>
          <div className="fim-pills">
            <DeptBadge dept={faculty.Department} home={home} onDark style={{ padding: '3px 10px', fontSize: 10 }} />
            <span className="fim-pill">{status}</span>
            {!isHome && <span className="fim-pill"><IcLock size={10} /> Manual-assign only</span>}
            {match && <span className="fim-pill"><IcCheck size={10} /> Teaches {courseCode}</span>}
          </div>
        </div>

        {/* Tabs */}
        {hasSchedule && (
          <div className="fim-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={activeTab === 'overview'} className={`fim-tab${activeTab === 'overview' ? ' on' : ''}`} onClick={() => setTab('overview')}>
              Overview
            </button>
            <button type="button" role="tab" aria-selected={activeTab === 'schedule'} className={`fim-tab${activeTab === 'schedule' ? ' on' : ''}`} onClick={() => setTab('schedule')}>
              <IcCal size={13} /> Schedule
              <span className="fim-tab-badge">{schedule.groups.length}</span>
              {schedule.pairs.length > 0 && <span className="fim-tab-badge bad"><IcAlert size={9} color="#DC2626" />{schedule.pairs.length}</span>}
            </button>
          </div>
        )}

        {/* Body */}
        {activeTab === 'schedule' && schedule ? (
          <FacultySchedulePanel schedule={schedule} pref={pref} facultyName={faculty.name} maxed={maxed} onToggleMax={() => setMaxed(v => !v)} />
        ) : (
        <div className="fim-body">

          <div className="fim-tiles">
            <div className="fim-tile">
              <div className="fim-label">Current load</div>
              <div className="fim-tile-val">{fmtUnits(used)}<span style={{ fontWeight: 600, color: TV.muted, fontSize: 12 }}> / {fmtUnits(max)}</span></div>
              <div className="fim-bar"><i style={{ width: `${loadPct}%`, background: loadColor }} /></div>
            </div>
            <div className="fim-tile">
              <div className="fim-label">Specializations</div>
              <div className="fim-tile-val">{specs.length}</div>
              <div className="fim-tile-sub">{specs.length === 1 ? 'course' : 'courses'} on file</div>
            </div>
            <div className="fim-tile">
              <div className="fim-label">{courseCode ? `For ${courseCode}` : 'This course'}</div>
              <div className="fim-tile-val" style={{ fontSize: 13.5, color: match ? RATING[match.rating].color : TV.muted }}>
                {match ? RATING[match.rating].label : 'No match'}
              </div>
              <div className="fim-tile-sub">{match ? `${match.rating} of 5` : 'not specialized'}</div>
            </div>
          </div>

          <div>
            <div className="fim-section-head"><span className="fim-label">Profile</span></div>
            <div className="fim-grid">
              {fields.map(f => (
                <div key={f.label} className={`fim-field${f.wide ? ' wide' : ''}`}>
                  <div className="fim-label">{f.label}</div>
                  <div className="fim-field-val" title={f.value || ''} style={{ color: f.value ? TV.text : TV.muted }}>
                    {f.value || '—'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="fim-section-head">
              <span className="fim-label">Specializations</span>
              <span className="fim-count">{specs.length}</span>
            </div>

            {specs.length > 6 && (
              <div className="fim-search">
                <IcSearch color={TV.muted} />
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search course code or title…" />
              </div>
            )}

            <div className="fim-spec-list">
              {specs.length === 0 ? (
                <div className="fim-empty">No specializations on file for this faculty member.</div>
              ) : visibleSpecs.length === 0 ? (
                <div className="fim-empty">No specialization matches “{norm(q)}”.</div>
              ) : visibleSpecs.map(s => {
                const isMatch = target && s.code.toUpperCase() === target
                const r = RATING[s.rating]
                return (
                  <div key={`${s.code}|${s.title}`} className={`fim-spec${isMatch ? ' match' : ''}`}>
                    <span className="fim-code">{s.code || '—'}</span>
                    <span className="fim-spec-title" title={s.title}>{s.title || <span style={{ color: TV.muted }}>Untitled course</span>}</span>
                    {isMatch && <span className="fim-tag" style={{ background: 'var(--meadow)', color: '#fff' }}>This course</span>}
                    {s.unmatched && <span className="fim-tag" title="Not linked to a course in the Course List" style={{ background: 'rgba(245,158,11,.16)', color: '#B45309' }}>Unmatched</span>}
                    <div className="fim-rate">
                      <span className="fim-meter">
                        {[1, 2, 3, 4, 5].map(i => <i key={i} style={{ background: i <= s.rating ? r.color : 'var(--hover)' }} />)}
                      </span>
                      <span className="t" style={{ color: r.color }}>{r.label}</span>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <div style={{ height: 4, flexShrink: 0 }} />
        </div>
        )}

        {/* Footer */}
        <div className="fim-foot">
          <button type="button" className="fim-btn ghost" onClick={onClose}>Close</button>
          {onSelect && (
            <button type="button" className="fim-btn primary" disabled={isSelected} onClick={onSelect}>
              <IcCheck size={13} color="#fff" /> {isSelected ? 'Already selected' : 'Select for assignment'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
