import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useTour } from '../../hooks/useTour.jsx'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import UnsavedChangesModal from '../../components/common/UnsavedChangesModal'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import {
  coordGetCourses,
  coordGetFaculty,
  coordGetFacultyCommitments,
  coordGetSelectedFaculty,
  coordSelectFaculty,
} from '../../services/api'
import { useToast, ToastContainer, Skel } from './parts/CoordRoomsPage.parts'
import CoordFacultyManageModal from './parts/CoordFacultyManageModal'

const G = {
  ink: 'var(--ink)',
  muted: 'var(--muted)',
  muted2: 'var(--muted2)',
  border: 'var(--border)',
  hover: 'var(--hover)',
  surface: 'var(--surface)',
  bg: 'var(--bg)',
  meadow: 'var(--meadow)',
  meadowDeep: 'var(--meadow-deep)',
  meadowSoft: 'var(--meadow-soft)',
  meadowBorder: 'var(--meadow-border)',
  meadowText: 'var(--meadow-text)',
}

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

function TogglePill({ label, active, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '5px 12px',
        borderRadius: 99,
        fontSize: 11.5,
        fontWeight: active ? 700 : 500,
        background: active ? G.meadow : G.hover,
        color: active ? '#fff' : G.muted,
        border: `1.5px solid ${active ? 'transparent' : G.border}`,
        cursor: 'pointer',
        transition: 'all .15s',
        whiteSpace: 'nowrap',
        fontFamily: "'Inter', sans-serif",
        boxShadow: active ? '0 2px 8px rgba(0,0,0,0.22)' : 'none',
      }}
    >
      {label}
    </button>
  )
}

/* Matches Dean's FacultyCard (FacultyListPage.parts.jsx): rich gradient top block with avatar,
   name, rank, badges, status & cap — plus a crisp white specialization & action footer. */
function DeanStyleFacultyCard({ faculty, program, inPool, poolRestricted, programCourseCodes, commitment, onTogglePool, onManage, onViewSchedule }) {
  const [hovered, setHovered] = useState(false)
  const pt = isPartTime(faculty.status)
  const dl = deloadSum(faculty.deloading)
  const baseCap = pt ? 15 : 24
  const netRegular = Math.max(0, Math.round((baseCap - dl) * 10) / 10)
  const committedUnits = Math.round(Number(commitment?.units || 0) * 10) / 10
  const committedProgs = Array.isArray(commitment?.programs) ? commitment.programs : []
  const committedSessions = Number(commitment?.sessionCount || 0)
  const remainingRegular = Math.round((netRegular - committedUnits) * 10) / 10
  const isFull = committedUnits > 0 && remainingRegular <= 0
  const loadPct = netRegular > 0 ? Math.min(100, Math.round((committedUnits / netRegular) * 100)) : (committedUnits > 0 ? 100 : 0)
  const specs = Array.isArray(faculty.specializations) ? faculty.specializations : []
  const progSpecs = specs.filter(sp => programCourseCodes.has(String(sp?.courseCode || '').trim().toUpperCase()))

  // When a pool is active and this person isn't selected, mute the card header to slate (like Dean's archived style)
  const isMuted = poolRestricted && !inPool
  const headerBg = isMuted
    ? 'linear-gradient(135deg, #64748b, #475569)'
    : `linear-gradient(135deg, ${G.meadow}, ${G.meadowDeep})`

  const rankLine = faculty.AcademicRank || faculty.academicRank || faculty.position || ''
  const deptLine = faculty.Department || faculty.email || ''

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: G.surface,
        borderRadius: 13,
        border: `1.5px solid ${inPool ? G.meadow : hovered ? G.meadowBorder : G.border}`,
        overflow: 'hidden',
        opacity: isMuted ? 0.78 : 1,
        display: 'flex',
        flexDirection: 'column',
        boxShadow: inPool
          ? '0 0 0 2.5px rgba(22, 163, 74, 0.16), 0 4px 12px rgba(0,0,0,0.08)'
          : hovered ? '0 6px 18px rgba(0,0,0,0.10)' : '0 1px 4px rgba(0,0,0,0.05)',
        transform: hovered ? 'translateY(-2px)' : 'none',
        transition: 'all 0.16s ease',
        position: 'relative',
      }}
    >
      {/* ── Rich Dean-style Gradient Header ── */}
      <div
        onClick={onTogglePool}
        style={{
          background: headerBg,
          padding: '12px 13px 11px',
          position: 'relative',
          overflow: 'hidden',
          cursor: 'pointer',
          color: '#fff',
          display: 'flex',
          flexDirection: 'column',
          minHeight: 112,
        }}
      >
        <div style={{ position: 'absolute', top: -22, right: -22, width: 78, height: 78, borderRadius: '50%', background: 'rgba(255,255,255,0.07)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', bottom: -14, left: -10, width: 52, height: 52, borderRadius: '50%', background: 'rgba(255,255,255,0.04)', pointerEvents: 'none' }} />

        {/* Top-right pool selection checkbox */}
        <div
          style={{
            position: 'absolute', top: 10, right: 10, zIndex: 2,
            width: 22, height: 22, borderRadius: 7,
            background: inPool ? '#fff' : 'rgba(255,255,255,0.18)',
            border: inPool ? '1.5px solid #fff' : '1.5px solid rgba(255,255,255,0.55)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: G.meadowDeep,
            transition: 'all .14s',
          }}
          title={inPool ? `Selected in ${program} pool` : `Click to add to ${program} pool`}
        >
          {inPool && (
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </div>

        {/* Role & Deload badges row */}
        {(faculty.coordinatorProgram || dl > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6, paddingRight: 28, position: 'relative', zIndex: 1 }}>
            {faculty.coordinatorProgram && (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                padding: '2px 7px', borderRadius: 99,
                background: 'rgba(255,215,0,0.22)', fontSize: 9, fontWeight: 800,
                color: '#FDE047', textTransform: 'uppercase', letterSpacing: '.45px',
              }}>
                ★ {faculty.coordinatorProgram} Chair
              </span>
            )}
            {dl > 0 && (
              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 3,
                padding: '2px 7px', borderRadius: 99,
                background: 'rgba(255,255,255,0.20)', fontSize: 9, fontWeight: 700,
                color: '#fff', textTransform: 'uppercase', letterSpacing: '.45px',
              }}>
                {dl}u Deload
              </span>
            )}
          </div>
        )}

        {/* Avatar + Name */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, paddingRight: 28, position: 'relative', zIndex: 1 }}>
          {faculty.photoDataUrl ? (
            <img
              src={faculty.photoDataUrl}
              alt={faculty.name}
              style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid rgba(255,255,255,0.45)', flexShrink: 0 }}
            />
          ) : (
            <div style={{
              width: 32, height: 32, borderRadius: '50%',
              background: 'rgba(255,255,255,0.20)', border: '1.5px solid rgba(255,255,255,0.35)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 11.5, fontWeight: 800, color: '#fff', flexShrink: 0,
            }}>
              {initialsOf(faculty.name)}
            </div>
          )}
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#fff', lineHeight: 1.25, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {faculty.name}
            </div>
            {(rankLine || deptLine) && (
              <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.78)', fontWeight: 500, marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {rankLine || deptLine}
              </div>
            )}
          </div>
        </div>

        {/* Bottom row inside header: status pill + cap */}
        <div style={{ marginTop: 'auto', paddingTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, position: 'relative', zIndex: 1 }}>
          <span style={{
            padding: '2.5px 8px', borderRadius: 99, fontSize: 9.5, fontWeight: 700,
            background: 'rgba(255,255,255,0.20)', color: '#fff',
            textTransform: 'uppercase', letterSpacing: '0.5px',
          }}>
            {pt ? 'Part-time' : 'Full-time'}
          </span>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.92)' }}>
            {netRegular}u reg{pt ? ' (+3u)' : ''} · {specs.length} spec{specs.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* ── Crisp White Specialization & Action Footer ── */}
      <div style={{ padding: '10px 13px', display: 'flex', flexDirection: 'column', gap: 9, flex: 1, justifyContent: 'space-between' }}>
        {committedUnits > 0 && (
          <div style={{
            padding: '7px 9px',
            borderRadius: 9,
            background: isFull ? 'rgba(220,38,38,0.06)' : 'rgba(37,99,235,0.06)',
            border: `1px solid ${isFull ? 'rgba(220,38,38,0.24)' : 'rgba(37,99,235,0.20)'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11 }}>
              <span style={{ fontWeight: 700, color: isFull ? '#b91c1c' : '#1d4ed8' }}>
                {committedUnits}u in {committedProgs.join(', ') || 'other prog'}
              </span>
              <span style={{ fontWeight: 800, color: isFull ? '#dc2626' : remainingRegular <= 6 ? '#b45309' : G.meadowText }}>
                {remainingRegular > 0 ? `${remainingRegular}u left` : remainingRegular === 0 ? 'Full (0u left)' : `Over by ${Math.abs(remainingRegular)}u`}
              </span>
            </div>
            <div style={{ height: 5, borderRadius: 99, background: 'rgba(148,163,184,0.22)', overflow: 'hidden' }}>
              <div style={{
                width: `${loadPct}%`,
                height: '100%',
                background: isFull ? '#dc2626' : loadPct >= 75 ? '#f59e0b' : '#2563eb',
                borderRadius: 99,
              }} />
            </div>
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', minHeight: 24 }}>
          {progSpecs.length > 0 ? (
            <>
              {progSpecs.slice(0, 4).map((sp, i) => (
                <span key={i} style={{
                  fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 6,
                  background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, color: G.meadowText,
                }}>
                  {sp.courseCode} ★{sp.rating || 1}
                </span>
              ))}
              {progSpecs.length > 4 && (
                <span style={{ fontSize: 10.5, fontWeight: 700, color: G.muted }}>+{progSpecs.length - 4} more</span>
              )}
            </>
          ) : (
            <span style={{ fontSize: 11, color: G.muted2 }}>
              {specs.length > 0 ? `No ${program} courses in specializations yet` : 'No specializations assigned'}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, paddingTop: 6, borderTop: `1px solid ${G.border}`, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={onTogglePool}
            style={{
              padding: '5px 10px', borderRadius: 7,
              border: `1px solid ${inPool ? G.meadowBorder : G.border}`,
              background: inPool ? G.meadowSoft : G.bg,
              color: inPool ? G.meadowText : G.muted,
              fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            {inPool ? `✓ In ${program} Pool` : `+ Add to ${program}`}
          </button>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {committedSessions > 0 && (
              <button
                type="button"
                onClick={onViewSchedule}
                title={`View ${committedSessions} approved class${committedSessions === 1 ? '' : 'es'} in ${committedProgs.join(', ')}`}
                style={{
                  padding: '5px 8px', borderRadius: 7,
                  border: '1px solid rgba(37,99,235,0.28)',
                  background: 'rgba(37,99,235,0.08)',
                  color: '#1d4ed8',
                  fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                Schedule ({committedSessions})
              </button>
            )}
            <button
              type="button"
              onClick={onManage}
              style={{
                padding: '5px 11px', borderRadius: 7,
                border: `1px solid ${G.border}`,
                background: G.surface,
                color: G.ink,
                fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
              }}
            >
              Deload &amp; Specs
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function CoordFacultyPage() {
  const { user, coordinatorProgram } = useAuth()
  const isMobile = useIsMobile()
  const { toasts, toast } = useToast()
  const program = coordinatorProgram || user?.coordinatorProgram || ''

  const [loading, setLoading] = useState(true)
  const [savingPool, setSavingPool] = useState(false)
  const [facultyList, setFacultyList] = useState([])
  const [programCourses, setProgramCourses] = useState([])
  const [selectedSet, setSelectedSet] = useState(() => new Set())
  const [savedSnapshot, setSavedSnapshot] = useState({ faculty: [], allowMinorsDeptWide: true })
  const [allowMinorsDeptWide, setAllowMinorsDeptWide] = useState(true)
  const [poolDirty, setPoolDirty] = useState(false)

  const [rosterTab, setRosterTab] = useState('all') // 'all' | 'pool'
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState([]) // 'full-time' | 'part-time'
  const [deloadOnly, setDeloadOnly] = useState(false)
  const [hasCapacityOnly, setHasCapacityOnly] = useState(false)
  const [sortBy, setSortBy] = useState('name') // 'name' | 'pool' | 'free-desc' | 'specs-desc' | 'deload-desc'
  const [viewMode, setViewMode] = useState('grid') // 'grid' | 'list'
  const [manageTarget, setManageTarget] = useState(null) // { faculty, initialTab }
  const [commitmentsByFaculty, setCommitmentsByFaculty] = useState({})
  const [approvedPrograms, setApprovedPrograms] = useState([])

  const { pendingLeaveAction, confirmLeave, cancelLeave } = useUnsavedChangesGuard(poolDirty, 'coordFacultyGuard')

  const { TourElement } = useTour('coordFaculty', [
    {
      target: '#tour-cf-tabs',
      title: 'All Dept vs. Program Pool',
      content: `By default, ${program || 'your program'} uses all department faculty. Click any instructor card to build a dedicated ${program || 'program'} pool, then click Save Changes.`,
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-cf-coverage',
      title: 'Specialist Coverage & Minor Courses',
      content: 'Check if any major course lacks a specialist in your pool. Keep "Share minor-subject instructors" checked so GEC, PE, and NSTP can still use department specialists.',
      placement: 'bottom',
    },
    {
      target: '#tour-cf-toolbar',
      title: 'Search, Filter & View Mode',
      content: 'Filter by Full-time, Part-time, or Deloaded instructors, sort by specializations or deloading, and switch between Grid and List views.',
      placement: 'bottom',
    },
    {
      target: '#tour-cf-roster',
      title: 'Manage Deloading & Specializations',
      content: 'Click a card header to include or exclude an instructor from your pool, or click "Deload & Specs" to edit their deloading units and course specialization ratings.',
      placement: 'center',
    },
  ], !loading)

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [facs, sel, courses, commits] = await Promise.all([
        coordGetFaculty(false),
        coordGetSelectedFaculty(),
        coordGetCourses(),
        coordGetFacultyCommitments().catch(() => ({ byFaculty: {}, approvedPrograms: [] })),
      ])
      const sorted = [...(Array.isArray(facs) ? facs : [])].sort((a, b) =>
        String(a.name || '').localeCompare(String(b.name || '')),
      )
      const selArr = Array.isArray(sel?.faculty) ? sel.faculty : []
      const minorsFlag = sel?.allowMinorsDeptWide !== false
      setFacultyList(sorted)
      setSelectedSet(new Set(selArr))
      setAllowMinorsDeptWide(minorsFlag)
      setSavedSnapshot({ faculty: selArr, allowMinorsDeptWide: minorsFlag })
      setProgramCourses(Array.isArray(courses) ? courses : [])
      setCommitmentsByFaculty(commits?.byFaculty || {})
      setApprovedPrograms(Array.isArray(commits?.approvedPrograms) ? commits.approvedPrograms : [])
      setPoolDirty(false)
    } catch (err) {
      toast?.(err?.response?.data?.detail || 'Failed to load faculty pool.', 'error', 4000)
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => { loadAll() }, [loadAll])

  const programCourseCodes = useMemo(() => {
    const s = new Set()
    for (const c of programCourses) {
      const code = String(c.courseCode || '').trim().toUpperCase()
      if (code) s.add(code)
    }
    return s
  }, [programCourses])

  const toggleInPool = (name) => {
    setSelectedSet(prev => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
    setPoolDirty(true)
  }

  const discardPoolChanges = () => {
    setSelectedSet(new Set(savedSnapshot.faculty))
    setAllowMinorsDeptWide(savedSnapshot.allowMinorsDeptWide)
    setPoolDirty(false)
  }

  const handleSavePool = async () => {
    setSavingPool(true)
    try {
      const arr = Array.from(selectedSet)
      await coordSelectFaculty({ faculty: arr, allowMinorsDeptWide })
      setSavedSnapshot({ faculty: arr, allowMinorsDeptWide })
      setPoolDirty(false)
      toast?.(
        arr.length > 0
          ? `Saved ${arr.length} faculty in ${program}'s pool.`
          : `Cleared pool restriction — ${program} will use all department faculty.`,
        'success',
        3200,
      )
    } catch (err) {
      toast?.(err?.response?.data?.detail || 'Failed to save faculty pool.', 'error', 4000)
    } finally {
      setSavingPool(false)
    }
  }

  const remainingUnitsOf = useCallback((f) => {
    const pt = isPartTime(f.status)
    const baseCap = pt ? 15 : 24
    const dl = deloadSum(f.deloading)
    const used = Number(commitmentsByFaculty?.[f.name]?.units || 0)
    return Math.round((Math.max(0, baseCap - dl) - used) * 10) / 10
  }, [commitmentsByFaculty])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = facultyList.filter(f => {
      const pt = isPartTime(f.status)
      const inPool = selectedSet.has(f.name)
      const dl = deloadSum(f.deloading)
      if (rosterTab === 'pool' && !inPool) return false
      if (deloadOnly && dl <= 0) return false
      if (hasCapacityOnly && remainingUnitsOf(f) <= 0) return false
      if (statusFilter.length > 0) {
        const key = pt ? 'part-time' : 'full-time'
        if (!statusFilter.includes(key)) return false
      }
      if (q) {
        const hay = `${f.name || ''} ${f.AcademicRank || ''} ${f.academicRank || ''} ${f.position || ''} ${f.email || ''}`.toLowerCase()
        const specMatch = (f.specializations || []).some(sp =>
          String(sp?.courseCode || '').toLowerCase().includes(q) ||
          String(sp?.title || '').toLowerCase().includes(q),
        )
        if (!hay.includes(q) && !specMatch) return false
      }
      return true
    })

    const out = [...list]
    if (sortBy === 'pool') {
      out.sort((a, b) => (Number(selectedSet.has(b.name)) - Number(selectedSet.has(a.name))) || String(a.name).localeCompare(String(b.name)))
    } else if (sortBy === 'free-desc') {
      out.sort((a, b) => (remainingUnitsOf(b) - remainingUnitsOf(a)) || String(a.name).localeCompare(String(b.name)))
    } else if (sortBy === 'specs-desc') {
      out.sort((a, b) => ((b.specializations?.length || 0) - (a.specializations?.length || 0)) || String(a.name).localeCompare(String(b.name)))
    } else if (sortBy === 'deload-desc') {
      out.sort((a, b) => (deloadSum(b.deloading) - deloadSum(a.deloading)) || String(a.name).localeCompare(String(b.name)))
    } else {
      out.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
    }
    return out
  }, [facultyList, selectedSet, rosterTab, search, statusFilter, deloadOnly, hasCapacityOnly, sortBy, remainingUnitsOf])

  const uncoveredCourses = useMemo(() => {
    const poolFacs = selectedSet.size > 0
      ? facultyList.filter(f => selectedSet.has(f.name))
      : facultyList
    const covered = new Set()
    for (const f of poolFacs) {
      for (const sp of f.specializations || []) {
        const code = String(sp?.courseCode || '').trim().toUpperCase()
        if (code) covered.add(code)
      }
    }
    const missing = []
    const seen = new Set()
    for (const c of programCourses) {
      const code = String(c.courseCode || '').trim().toUpperCase()
      if (!code || seen.has(code)) continue
      if (/^(GEC|MAT|NSTP|PE|PATHFIT)/i.test(code)) continue
      seen.add(code)
      if (!covered.has(code)) missing.push(code)
    }
    return missing
  }, [facultyList, selectedSet, programCourses])

  const stats = useMemo(() => {
    const ft = facultyList.filter(f => !isPartTime(f.status)).length
    const pt = facultyList.length - ft
    const dl = facultyList.filter(f => deloadSum(f.deloading) > 0).length
    return { total: facultyList.length, ft, pt, dl }
  }, [facultyList])

  const hasAnyFilter = Boolean(search.trim() || statusFilter.length > 0 || deloadOnly || hasCapacityOnly)
  const poolRestricted = selectedSet.size > 0
  const totalCommittedUnits = useMemo(() => (
    Math.round(Object.values(commitmentsByFaculty || {}).reduce((acc, c) => acc + Number(c?.units || 0), 0) * 10) / 10
  ), [commitmentsByFaculty])

  const handleFacultyUpdated = (facId, patch) => {
    setFacultyList(prev => prev.map(f => (f.id === facId ? { ...f, ...patch } : f)))
  }

  return (
    <div style={{ padding: isMobile ? '12px 12px 28px' : '18px 26px 36px', maxWidth: 1360, margin: '0 auto', fontFamily: "'Inter', sans-serif" }}>
      {TourElement}
      {/* ── Dean-style Tab & Action Header Row (no duplicate "Faculty" heading) ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* Segmented Roster Tabs (matches Dean's Active / Archived tabs) */}
          <div id="tour-cf-tabs" style={{ display: 'inline-flex', padding: 3, borderRadius: 10, background: G.surface, border: `1px solid ${G.border}`, gap: 2 }}>
            {[
              ['all', `All Dept (${stats.total})`],
              ['pool', `${program || 'Program'} Pool (${selectedSet.size})`],
            ].map(([key, lbl]) => {
              const active = rosterTab === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setRosterTab(key)}
                  style={{
                    padding: '6px 13px',
                    borderRadius: 8,
                    border: 'none',
                    background: active ? `linear-gradient(135deg, ${G.meadow}, ${G.meadowDeep})` : 'transparent',
                    color: active ? '#fff' : G.muted,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    transition: 'all .14s',
                  }}
                >
                  {lbl}
                </button>
              )
            })}
          </div>

          <ReadinessInfoBadge
            title={`${program || 'Program'} Faculty Pool`}
            label="How the Program Faculty Pool works"
            items={[
              { label: 'No pool selected (default)', text: `When 0 instructors are checked, ${program || 'your program'} automatically uses all ${stats.total} department faculty.` },
              { label: 'Custom program pool', text: `Click any instructor card to include them in ${program || 'your program'}'s dedicated pool. Only selected instructors will be used by your solver and Load Plan.` },
              { label: 'Shared minor instructors', text: 'Keep "Share minor-subject instructors" checked so GEC, PE, and NSTP courses can still use department specialists outside your major pool.' },
              { label: 'Deloading & Specializations', text: 'Click "Deload & Specs" on any card to update administrative deloading units and course specialization ratings.' },
            ]}
          />
        </div>

        {/* Unsaved Save Bar OR Quick Actions */}
        {!loading && poolDirty ? (
          <div style={{
            display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10,
            background: 'rgba(245, 158, 11, 0.08)', padding: '7px 13px',
            borderRadius: 11, border: '1px solid rgba(245, 158, 11, 0.38)',
          }}>
            <span style={{ fontSize: 12.5, color: G.ink, fontWeight: 600 }}>
              <strong style={{ color: '#b45309' }}>Unsaved</strong> pool changes
            </span>
            <button
              type="button"
              onClick={discardPoolChanges}
              disabled={savingPool}
              style={{ padding: '5px 11px', borderRadius: 8, border: `1px solid ${G.border}`, background: G.surface, color: G.ink, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleSavePool}
              disabled={savingPool}
              style={{
                padding: '6px 14px', borderRadius: 8, border: 'none',
                background: `linear-gradient(135deg, ${G.meadow}, ${G.meadowDeep})`,
                color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                boxShadow: '0 3px 10px rgba(0,0,0,0.22)',
              }}
            >
              {savingPool ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => { setSelectedSet(new Set(facultyList.map(f => f.name))); setPoolDirty(true) }}
              disabled={loading || facultyList.length === 0}
              style={{ padding: '6px 12px', borderRadius: 9, border: `1px solid ${G.border}`, background: G.surface, color: G.ink, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              Select All
            </button>
            {selectedSet.size > 0 && (
              <button
                type="button"
                onClick={() => { setSelectedSet(new Set()); setPoolDirty(true) }}
                disabled={loading}
                style={{ padding: '6px 12px', borderRadius: 9, border: `1px solid ${G.border}`, background: G.surface, color: G.muted, fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
              >
                Reset to All Dept
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Pool Mode & Coverage Summary Strip ── */}
      <div id="tour-cf-coverage" style={{
        background: G.surface,
        borderRadius: 14,
        border: `1px solid ${G.border}`,
        padding: '11px 16px',
        marginBottom: 12,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 14,
        flexWrap: 'wrap',
        boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          {[
            { label: 'Full-Time', val: stats.ft },
            { label: 'Part-Time', val: stats.pt },
            { label: 'Deloaded', val: stats.dl },
          ].map((s, idx) => (
            <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              {idx > 0 && <div style={{ width: 1, height: 22, background: G.border }} />}
              <div>
                <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: G.muted2 }}>{s.label}</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: G.ink }}>{loading ? '—' : s.val}</div>
              </div>
            </div>
          ))}

          <div style={{ width: 1, height: 22, background: G.border }} />

          {!loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{
                fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 99,
                background: poolRestricted ? G.meadowSoft : G.hover,
                color: poolRestricted ? G.meadowText : G.muted,
                border: `1px solid ${poolRestricted ? G.meadowBorder : G.border}`,
              }}>
                {poolRestricted
                  ? `Pool active: ${selectedSet.size} instructor${selectedSet.size === 1 ? '' : 's'}`
                  : `All ${stats.total} dept faculty active (click cards to narrow)`}
              </span>
              {approvedPrograms.length > 0 && (
                <span
                  title={`Units already locked in approved schedules for ${approvedPrograms.join(', ')} in this round.`}
                  style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: 'rgba(37,99,235,0.10)', color: '#1d4ed8', border: '1px solid rgba(37,99,235,0.26)' }}
                >
                  {approvedPrograms.join(', ')} approved · {totalCommittedUnits}u committed
                </span>
              )}
              {uncoveredCourses.length > 0 ? (
                <span style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: 'rgba(245,158,11,0.13)', color: '#b45309', border: '1px solid rgba(245,158,11,0.32)' }}>
                  {uncoveredCourses.length} major course{uncoveredCourses.length === 1 ? '' : 's'} need a specialist ({uncoveredCourses.slice(0, 3).join(', ')}{uncoveredCourses.length > 3 ? '…' : ''})
                </span>
              ) : (
                <span style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: G.meadowSoft, color: G.meadowText, border: `1px solid ${G.meadowBorder}` }}>
                  ✓ All {program} majors covered
                </span>
              )}
            </div>
          )}
        </div>

        <label
          title="Keep checked so minor subjects (GEC, PE, NSTP) can still use department specialists even when your major faculty pool is narrowed."
          style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 600, color: G.ink, cursor: 'pointer' }}
        >
          <input
            type="checkbox"
            checked={allowMinorsDeptWide}
            onChange={e => { setAllowMinorsDeptWide(e.target.checked); setPoolDirty(true) }}
            style={{ accentColor: G.meadow, width: 15, height: 15 }}
          />
          Share minor-subject instructors (GEC / PE / NSTP)
        </label>
      </div>

      {/* ── Search + Filter + View Toolbar ── */}
      <div id="tour-cf-toolbar" style={{
        background: G.surface,
        borderRadius: 14,
        border: `1px solid ${G.border}`,
        padding: '10px 16px',
        marginBottom: 14,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
        boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
      }}>
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 180 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name, rank, or course code…"
            style={{
              width: '100%', paddingLeft: 34, paddingRight: 10, height: 34, borderRadius: 8,
              border: `1.5px solid ${G.border}`, fontSize: 12.5, fontFamily: 'inherit',
              background: G.hover, outline: 'none', boxSizing: 'border-box', color: G.ink,
            }}
          />
        </div>

        <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }} />

        <span style={{ fontSize: 10.5, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.7px', whiteSpace: 'nowrap' }}>Status</span>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          <TogglePill label="Full-time" active={statusFilter.includes('full-time')} onClick={() => setStatusFilter(p => p.includes('full-time') ? p.filter(x => x !== 'full-time') : [...p, 'full-time'])} />
          <TogglePill label="Part-time" active={statusFilter.includes('part-time')} onClick={() => setStatusFilter(p => p.includes('part-time') ? p.filter(x => x !== 'part-time') : [...p, 'part-time'])} />
          <TogglePill label="With Deloading" active={deloadOnly} onClick={() => setDeloadOnly(v => !v)} />
          {approvedPrograms.length > 0 && (
            <TogglePill label="Has Capacity" active={hasCapacityOnly} onClick={() => setHasCapacityOnly(v => !v)} />
          )}
        </div>

        <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }} />

        <span style={{ fontSize: 10.5, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.7px', whiteSpace: 'nowrap' }}>Sort</span>
        <select
          value={sortBy}
          onChange={e => setSortBy(e.target.value)}
          style={{ fontSize: 11.5, fontWeight: 600, color: G.ink, background: G.hover, border: `1.5px solid ${G.border}`, borderRadius: 8, padding: '5px 8px', fontFamily: 'inherit', cursor: 'pointer', outline: 'none' }}
        >
          <option value="name">Name (A–Z)</option>
          <option value="pool">In Pool first</option>
          {approvedPrograms.length > 0 && <option value="free-desc">Most free capacity</option>}
          <option value="specs-desc">Most specializations</option>
          <option value="deload-desc">Deloading (high–low)</option>
        </select>

        {hasAnyFilter && (
          <button
            type="button"
            onClick={() => { setSearch(''); setStatusFilter([]); setDeloadOnly(false); setHasCapacityOnly(false) }}
            style={{ background: 'none', border: 'none', color: G.meadowText, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', padding: '4px 6px', fontFamily: 'inherit' }}
          >
            Clear filters
          </button>
        )}

        {/* Fixed Grid / List view toggle with clear labels & visible icons */}
        <div style={{ marginLeft: 'auto', display: 'inline-flex', padding: 2, borderRadius: 9, border: `1px solid ${G.border}`, background: G.hover, gap: 2 }}>
          <button
            type="button"
            title="Grid view"
            onClick={() => setViewMode('grid')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '4px 9px', borderRadius: 7, border: 'none', cursor: 'pointer',
              background: viewMode === 'grid' ? G.surface : 'transparent',
              color: viewMode === 'grid' ? G.meadowText : G.muted,
              boxShadow: viewMode === 'grid' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              fontSize: 11.5, fontWeight: 700, fontFamily: 'inherit',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ display: 'block', flexShrink: 0 }}>
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
            </svg>
            Grid
          </button>
          <button
            type="button"
            title="List view"
            onClick={() => setViewMode('list')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '4px 9px', borderRadius: 7, border: 'none', cursor: 'pointer',
              background: viewMode === 'list' ? G.surface : 'transparent',
              color: viewMode === 'list' ? G.meadowText : G.muted,
              boxShadow: viewMode === 'list' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              fontSize: 11.5, fontWeight: 700, fontFamily: 'inherit',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ display: 'block', flexShrink: 0 }}>
              <line x1="8" y1="6" x2="21" y2="6" />
              <line x1="8" y1="12" x2="21" y2="12" />
              <line x1="8" y1="18" x2="21" y2="18" />
              <circle cx="4" cy="6" r="1" fill="currentColor" />
              <circle cx="4" cy="12" r="1" fill="currentColor" />
              <circle cx="4" cy="18" r="1" fill="currentColor" />
            </svg>
            List
          </button>
        </div>
      </div>

      {/* ── Main Roster View ── */}
      <div id="tour-cf-roster">
      {loading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
          {[1, 2, 3, 4, 5, 6].map(i => (
            <div key={i} style={{ background: G.surface, borderRadius: 13, border: `1px solid ${G.border}`, padding: 16 }}>
              <Skel w="60%" h={18} r={6} />
              <div style={{ marginTop: 10 }}><Skel w="40%" h={13} r={5} /></div>
              <div style={{ marginTop: 14 }}><Skel w="100%" h={28} r={8} /></div>
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div style={{ padding: '48px 20px', textAlign: 'center', color: G.muted, fontSize: 13, background: G.surface, borderRadius: 14, border: `1px solid ${G.border}` }}>
          {rosterTab === 'pool' && selectedSet.size === 0
            ? `No instructors are pinned to ${program}'s pool yet. Switch to "All Dept" and click cards to add instructors.`
            : 'No faculty members match your current search or filter.'}
        </div>
      ) : viewMode === 'grid' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(285px, 1fr))', gap: 14 }}>
          {filtered.map(f => (
            <DeanStyleFacultyCard
              key={f.id || f.name}
              faculty={f}
              program={program}
              inPool={selectedSet.has(f.name)}
              poolRestricted={poolRestricted}
              programCourseCodes={programCourseCodes}
              commitment={commitmentsByFaculty[f.name] || null}
              onTogglePool={() => toggleInPool(f.name)}
              onManage={() => setManageTarget({ faculty: f, initialTab: 'deload' })}
              onViewSchedule={() => setManageTarget({ faculty: f, initialTab: 'schedule' })}
            />
          ))}
        </div>
      ) : (
        <div style={{ background: G.surface, borderRadius: 14, border: `1px solid ${G.border}`, overflowX: 'auto', boxShadow: '0 2px 8px rgba(0,0,0,0.04)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: G.bg, borderBottom: `1px solid ${G.border}`, textAlign: 'left', color: G.muted2, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                <th style={{ padding: '10px 14px', width: 44 }}>Pool</th>
                <th style={{ padding: '10px 12px' }}>Faculty</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px' }}>Deloading</th>
                {approvedPrograms.length > 0 && <th style={{ padding: '10px 12px' }}>Remaining Load</th>}
                <th style={{ padding: '10px 12px' }}>{program} Specializations</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(f => {
                const inPool = selectedSet.has(f.name)
                const pt = isPartTime(f.status)
                const dl = deloadSum(f.deloading)
                const comm = commitmentsByFaculty[f.name] || null
                const usedU = Math.round(Number(comm?.units || 0) * 10) / 10
                const remU = remainingUnitsOf(f)
                const specs = Array.isArray(f.specializations) ? f.specializations : []
                const progSpecs = specs.filter(sp => programCourseCodes.has(String(sp?.courseCode || '').trim().toUpperCase()))
                return (
                  <tr key={f.id || f.name} style={{ borderBottom: `1px solid ${G.border}`, background: inPool ? 'rgba(22,163,74,0.04)' : 'transparent' }}>
                    <td style={{ padding: '10px 14px' }}>
                      <input
                        type="checkbox"
                        checked={inPool}
                        onChange={() => toggleInPool(f.name)}
                        style={{ width: 15, height: 15, accentColor: G.meadow, cursor: 'pointer' }}
                      />
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <div style={{ width: 30, height: 30, borderRadius: '50%', background: G.meadowSoft, color: G.meadowText, fontWeight: 800, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                          {initialsOf(f.name)}
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: G.ink }}>{f.name}</div>
                          {(f.AcademicRank || f.email) && <div style={{ fontSize: 11, color: G.muted }}>{f.AcademicRank || f.email}</div>}
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: G.hover, border: `1px solid ${G.border}`, color: G.ink }}>
                        {pt ? 'Part-time' : 'Full-time'}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      {dl > 0 ? (
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: 'rgba(245,158,11,0.13)', color: '#b45309' }}>
                          -{dl}u
                        </span>
                      ) : (
                        <span style={{ color: G.muted2 }}>—</span>
                      )}
                    </td>
                    {approvedPrograms.length > 0 && (
                      <td style={{ padding: '10px 12px' }}>
                        {usedU > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <span style={{ fontSize: 11.5, fontWeight: 800, color: remU <= 0 ? '#dc2626' : remU <= 6 ? '#b45309' : G.meadowText }}>
                              {remU > 0 ? `${remU}u left` : remU === 0 ? 'Full (0u)' : `Over ${Math.abs(remU)}u`}
                            </span>
                            <span style={{ fontSize: 10.5, color: '#1d4ed8', fontWeight: 600 }}>
                              {usedU}u in {(comm?.programs || []).join(', ')}
                            </span>
                          </div>
                        ) : (
                          <span style={{ fontSize: 11.5, fontWeight: 700, color: G.meadowText }}>{remU}u free</span>
                        )}
                      </td>
                    )}
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {progSpecs.slice(0, 4).map((sp, i) => (
                          <span key={i} style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 6px', borderRadius: 5, background: G.meadowSoft, color: G.meadowText }}>
                            {sp.courseCode} ★{sp.rating || 1}
                          </span>
                        ))}
                        {progSpecs.length > 4 && <span style={{ fontSize: 11, color: G.muted }}>+{progSpecs.length - 4}</span>}
                        {progSpecs.length === 0 && <span style={{ color: G.muted2, fontSize: 11.5 }}>{specs.length > 0 ? `${specs.length} other` : 'None'}</span>}
                      </div>
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        {Number(comm?.sessionCount || 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => setManageTarget({ faculty: f, initialTab: 'schedule' })}
                            style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid rgba(37,99,235,0.28)', background: 'rgba(37,99,235,0.08)', color: '#1d4ed8', fontSize: 11, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
                          >
                            Schedule ({comm.sessionCount})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setManageTarget({ faculty: f, initialTab: 'deload' })}
                          style={{ padding: '5px 11px', borderRadius: 7, border: `1px solid ${G.border}`, background: G.surface, color: G.ink, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
                        >
                          Deload &amp; Specs
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      </div>

      {manageTarget && (
        <CoordFacultyManageModal
          faculty={manageTarget.faculty}
          initialTab={manageTarget.initialTab || 'deload'}
          commitment={commitmentsByFaculty[manageTarget.faculty?.name] || null}
          program={program}
          programCourses={programCourses}
          onClose={() => setManageTarget(null)}
          onSaved={handleFacultyUpdated}
          toast={toast}
        />
      )}
      {pendingLeaveAction && (
        <UnsavedChangesModal
          subject={`${program || 'your program'}'s faculty pool`}
          onConfirm={confirmLeave}
          onCancel={cancelLeave}
        />
      )}
      <ToastContainer toasts={toasts} />
    </div>
  )
}
