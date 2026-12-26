import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import ImportFacultyModal from '../../components/faculty-detail/ImportFacultyModal'
import AddFacultyModal from '../../components/faculty-detail/AddFacultyModal'
import { getEffectiveMaxUnits, sumDeload } from '../../components/faculty-detail/fdShared'
import { generateExportWorkbook, downloadWorkbook } from '../../components/faculty-detail/facultyExcelTemplate'
import { getFaculty, getArchivedFaculty, deleteFaculty, archiveFaculty, unarchiveFaculty, getCourses, listSaved, loadSaved } from '../../services/api'
import { useScheduleStore } from '../../store/scheduleStore'
import JSZip from 'jszip'
import { exportScheduleToExcel, buildScheduleExcelBlob } from '../../utils/exportScheduleToExcel'
import { exportScheduleToICS, buildScheduleICSBlob } from '../../utils/exportScheduleToICS'
import { exportFacultyLoadToPDF, buildFacultyLoadPDFBlob, mergeAndSortEvents } from '../../utils/exportFacultyLoadToPDF'
import { maskFacultyList, maskEvents } from '../../utils/demoMode'
import { useTour } from '../../hooks/useTour.jsx'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useSchedulingPolicy } from '../../hooks/useSchedulingPolicy'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import { G, Skel, useToast, ToastContainer, Checkbox, TogglePill, normalizeSpec, facultySpecs, specKey, facultyUnits, computeEventUnits, buildFacultyLoadMap, UnitRangeSlider, isAdmin, ActiveFilterChips, ActionModal, FacultyCard, FacultyTable, FilterSectionCard, SectionLabel, FilterPill, TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted, Dropdown, BatchScheduleExportModal } from './parts/FacultyListPage.parts'

export default function FacultyListPage() {
  useSchedulingPolicy()
  const { toasts, toast } = useToast()
  const isMobile = useIsMobile()

  

  
  const [activeFaculty,     setActiveFaculty]     = useState([])
  const [archivedFaculty,   setArchivedFaculty]   = useState([])
  const [search,            setSearch]            = useState('')
  const [statusFilter,      setStatusFilter]      = useState([])
  const [deloadFilter,      setDeloadFilter]      = useState(false)
  const [viewTab,           setViewTab]           = useState('active')
  const [viewMode,          setViewMode]          = useState('grid')   // 'grid' | 'list'
  const [loading,           setLoading]           = useState(true)
  const [showAddModal,      setShowAddModal]      = useState(false)

  const { TourElement, startTour } = useTour('adminFaculty', [
    {
      target: '#tour-faculty-tabs',
      title: 'Active vs. Archived',
      content: 'Active is your working roster — everyone eligible for scheduling. Archive a faculty member instead of deleting them to keep their history without including them in future runs.',
      disableBeacon: true,
    },
    {
      target: '#tour-faculty-actions',
      title: 'Bulk Import & Export',
      content: 'Export the current list to Excel for records or offline edits, or upload a spreadsheet to add or update many faculty members at once instead of entering them one by one.',
    },
    {
      target: '#tour-add-faculty-btn',
      title: 'Add a Faculty Member',
      content: 'Manually add one faculty member — set their department, specialization, unit cap, and availability individually.',
    },
    {
      target: '#tour-add-faculty-btn',
      title: 'Faculty from Other Departments',
      content: 'Set a faculty member to any department other than CCS and they become manual-assign only. Auto-assign uses CCS faculty exclusively, so they never appear in generated schedules. Assign them yourself from a session Assign tab, where they show up for minor subjects like GEC, MAT, PE and NSTP.',
    },
    {
      target: '#tour-faculty-search',
      title: 'Search & Filter',
      content: 'Find someone by name, department, or specialization, or open the advanced filters to narrow the list by status, load, or other criteria.',
    },
    {
      target: '#tour-faculty-view-toggle',
      title: 'Grid or List View',
      content: 'Switch between a card-based grid for browsing and a denser list view when you need to scan or compare more faculty at once.',
    },
    {
      target: '#tour-faculty-list-anchor',
      spotlightTarget: '#tour-faculty-list',
      title: 'Faculty Profiles',
      content: 'Click any faculty member to open their full profile — schedule, teaching load, availability, and preferences — and edit it from there.',
      placement: 'center',
    },
  ], !loading)
  const [selected,          setSelected]          = useState(new Set())
  const [busy,              setBusy]              = useState(false)
  const [showImport,        setShowImport]        = useState(false)
  const [showBatchExport,   setShowBatchExport]   = useState(false)
  const [pendingAction,     setPendingAction]     = useState(null)
  const [filterModalOpen,   setFilterModalOpen]   = useState(false)
  const [specQuery,         setSpecQuery]         = useState('')
  const [specMinRating,     setSpecMinRating]     = useState(0)
  const [rankFilter,        setRankFilter]        = useState([])
  const [educationFilter,   setEducationFilter]   = useState([])
  const [coordinatorFilter, setCoordinatorFilter] = useState('') // '' | 'any' | 'none'
  const [specializationFilter, setSpecializationFilter] = useState([])
  const [unitRange,         setUnitRange]         = useState(null) // [lo, hi] or null = full range
  const [sortBy,            setSortBy]            = useState('name')
  const [courseTitleMap,    setCourseTitleMap]    = useState({})
  const [globalScheduleNames, setGlobalScheduleNames] = useState([])
  // Lives in scheduleStore (see facultyListDefaultSchedule) so the pick
  // survives leaving this page (e.g. into a faculty profile) and coming
  // back — plain useState here gets reset every time this page remounts.
  const globalSelectedSchedule    = useScheduleStore(s => s.facultyListDefaultSchedule)
  const setGlobalSelectedSchedule = useScheduleStore(s => s.setFacultyListDefaultSchedule)
  const currentScheduleName = useScheduleStore(s => s.scheduleName)
  const storeEvents         = useScheduleStore(s => s.events)
  const navigate = useNavigate()

  /* ── Live unit load (mirrors FacultyDetailPage) ──
     Pulls events from whichever schedule the picker above has selected,
     so the unit numbers on each card match what you'd see on their
     profile page. */
  const [externalScheduleEvents, setExternalScheduleEvents] = useState(null)
  useEffect(() => {
    if (globalSelectedSchedule === '__current__') { setExternalScheduleEvents(null); return }
    let cancelled = false
    loadSaved(globalSelectedSchedule)
      .then(data => {
        if (cancelled) return
        const raw = Array.isArray(data.schedule) ? data.schedule : (Array.isArray(data.events) ? data.events : [])
        setExternalScheduleEvents(maskEvents(raw))
      })
      .catch(() => { if (!cancelled) setExternalScheduleEvents([]) })
    return () => { cancelled = true }
  }, [globalSelectedSchedule])

  const activeScheduleEvents = globalSelectedSchedule === '__current__' ? maskEvents(storeEvents || []) : (externalScheduleEvents || [])
  const facultyLoadMap = useMemo(() => buildFacultyLoadMap(activeScheduleEvents), [activeScheduleEvents])
  const unitsFor = useCallback(
    f => facultyLoadMap.get((f.name || '').trim().toLowerCase())?.units ?? facultyUnits(f),
    [facultyLoadMap]
  )

  useEffect(() => {
    listSaved()
      .then(res => {
        const list = Array.isArray(res) ? res : []
        setGlobalScheduleNames(list.map(item => (typeof item === 'string' ? item : item?.name)).filter(Boolean))
      })
      .catch(() => {})
  }, [])

  async function load() {
    setLoading(true)
    try {
      const [active, archived, courseList] = await Promise.all([
        getFaculty(),
        getArchivedFaculty(),
        getCourses().catch(() => []),
      ])
      setActiveFaculty(maskFacultyList(active))
      setArchivedFaculty(maskFacultyList(archived.filter(f => f.archived)))
      const titleMap = {}
      ;(Array.isArray(courseList) ? courseList : []).forEach(c => {
        const code  = (c.courseCode || '').trim()
        const title = (c.title || '').trim()
        if (code && title) { titleMap[code.toUpperCase()] = title; titleMap[code.toUpperCase().replace(/\s+/g, "")] = title }
      })
      setCourseTitleMap(titleMap)
    } finally { setLoading(false) }
    setSelected(new Set())
  }
  useEffect(() => { load() }, [])

  const tabFaculty = viewTab === 'active' ? activeFaculty : archivedFaculty

  /* Dynamic bounds for the Unit Load slider — always reflects what's
     actually rendered in the current tab/schedule, not a hardcoded range. */
  const unitExtent = useMemo(() => {
    if (!tabFaculty.length) return [0, 24]
    const vals = tabFaculty.map(unitsFor)
    const hi = Math.max(...vals)
    // Load data (schedule fetch) hasn't landed yet — everyone reads as 0 units.
    // Fall back to a sane placeholder range instead of collapsing to 0–1.
    if (!Number.isFinite(hi) || hi <= 0) return [0, 24]
    return [Math.min(...vals), hi]
  }, [tabFaculty, unitsFor])

  // Clamp/clear a stale range if the underlying data shrank (e.g. switched schedules)
  useEffect(() => {
    if (!unitRange) return
    const [emin, emax] = unitExtent
    if (unitRange[0] <= emin && unitRange[1] >= emax) { setUnitRange(null); return }
    if (unitRange[0] < emin || unitRange[1] > emax) {
      setUnitRange([Math.max(unitRange[0], emin), Math.min(unitRange[1], emax)])
    }
  }, [unitExtent]) // eslint-disable-line react-hooks/exhaustive-deps


  /* ── Derived option lists ── */
  const allEducations = useMemo(() => {
    const s = new Set()
    tabFaculty.forEach(f => { if (f.Educational_attainment) s.add(f.Educational_attainment) })
    return [...s].sort()
  }, [tabFaculty])

  /* ── Specialization index ── */
  const allSpecializations = useMemo(() => {
    const map = new Map()
    tabFaculty.forEach(f => {
      facultySpecs(f).forEach(s => {
        const resolvedTitle = s.title || courseTitleMap[(s.code || '').toUpperCase()] || ''
        const enriched = { ...s, title: resolvedTitle || undefined }
        const key = specKey(enriched)
        if (!key) return
        if (!map.has(key)) map.set(key, { key, title: resolvedTitle || undefined, code: s.code, count: 0, ratingSum: 0, ratingCount: 0 })
        const entry = map.get(key)
        entry.count += 1
        const r = Number(s.rating)
        if (s.rating != null && !isNaN(r)) { entry.ratingSum += r; entry.ratingCount += 1 }
      })
    })
    return [...map.values()].map(e => ({
      ...e,
      avgRating: e.ratingCount > 0 ? Math.round(e.ratingSum / e.ratingCount * 10) / 10 : null,
    })).sort((a, b) => (a.title || a.code || '').toLowerCase().localeCompare((b.title || b.code || '').toLowerCase()))
  }, [tabFaculty, courseTitleMap])

  const visibleSpecs = useMemo(() => {
    const q = specQuery.trim().toLowerCase()
    if (!q) return allSpecializations
    return allSpecializations.filter(s =>
      (s.title || '').toLowerCase().includes(q) || (s.code || '').toLowerCase().includes(q)
    )
  }, [allSpecializations, specQuery])

  /* ── Filtered & sorted list ── */
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = tabFaculty.filter(f => {
      const specs = facultySpecs(f)

      const matchSearch = !q
        || (f.name || '').toLowerCase().includes(q)
        || (f.AcademicRank || '').toLowerCase().includes(q)
        || (f.Department || '').toLowerCase().includes(q)
        || (f.Educational_attainment || '').toLowerCase().includes(q)
        || (f.coordinatorProgram || '').toLowerCase().includes(q)
        || (f.coordinatorProgram && 'program chair coordinator coord coor'.includes(q))
        || (isAdmin(f) && 'dean admin administrator'.includes(q))
        || specs.some(s =>
            (s.code  || '').toLowerCase().includes(q) ||
            (s.title || '').toLowerCase().includes(q) ||
            (courseTitleMap[(s.code || '').toUpperCase()] || '').toLowerCase().includes(q)
          )

      const matchStatus      = statusFilter.length === 0 || statusFilter.includes(f.status)
      const matchDeload      = !deloadFilter || sumDeload(f.deloading) > 0
      const matchRank        = rankFilter.length === 0 || rankFilter.includes(f.AcademicRank || '')
      const matchEducation   = educationFilter.length === 0 || educationFilter.includes(f.Educational_attainment || '')
      const matchCoordinator = !coordinatorFilter
        || (coordinatorFilter === 'admin' && isAdmin(f))
        || (coordinatorFilter === 'any'  && !!f.coordinatorProgram)
        || (coordinatorFilter === 'none' && !f.coordinatorProgram && !isAdmin(f))

      const matchSpec = (() => {
        const hasSF = specializationFilter.length > 0
        const hasRF = specMinRating > 0
        if (!hasSF && !hasRF) return true
        return specs.some(s => {
          const resolvedTitle = s.title || courseTitleMap[(s.code || '').toUpperCase()] || ''
          const enriched = { ...s, title: resolvedTitle || undefined }
          const courseMatch = !hasSF || specializationFilter.includes(specKey(enriched))
          const ratingMatch = !hasRF || (Number(s.rating) || 0) >= specMinRating
          return courseMatch && ratingMatch
        })
      })()

      const matchUnit = !unitRange || (unitsFor(f) >= unitRange[0] && unitsFor(f) <= unitRange[1])

      return matchSearch && matchStatus && matchDeload && matchRank && matchEducation && matchCoordinator && matchSpec && matchUnit
    })

    if (sortBy === 'name')             list = [...list].sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    else if (sortBy === 'specs-desc')  list = [...list].sort((a, b) => facultySpecs(b).length - facultySpecs(a).length)
    else if (sortBy === 'units-desc')  list = [...list].sort((a, b) => unitsFor(b) - unitsFor(a))
    else if (sortBy === 'units-asc')   list = [...list].sort((a, b) => unitsFor(a) - unitsFor(b))
    return list
  }, [tabFaculty, search, statusFilter, deloadFilter, rankFilter, educationFilter, coordinatorFilter, specializationFilter, specMinRating, unitRange, sortBy, courseTitleMap, unitsFor])

  /* ── Selection ── */
  const filteredIds  = filtered.map(f => f.id)
  const allSelected  = filteredIds.length > 0 && filteredIds.every(id => selected.has(id))
  const someSelected = filteredIds.some(id => selected.has(id)) && !allSelected
  const selectedCount = [...selected].filter(id => filteredIds.includes(id)).length
  const selectionMode = selected.size > 0

  function toggleSelectAll() {
    if (allSelected) setSelected(prev => { const n = new Set(prev); filteredIds.forEach(id => n.delete(id)); return n })
    else             setSelected(prev => { const n = new Set(prev); filteredIds.forEach(id => n.add(id)); return n })
  }
  function toggleOne(id) { setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n }) }
  function toggleSpec(key) { setSpecializationFilter(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]) }

  /* ── Actions ── */
  function handleCardArchive(id, name)   { setPendingAction({ mode: 'archive',   id, name }) }
  function handleCardUnarchive(id, name) { setPendingAction({ mode: 'unarchive', id, name }) }
  function handleCardDelete(id, name)    { setPendingAction({ mode: 'delete',    id, name }) }
  function handleBulkArchive()   { const t = filtered.filter(f => selected.has(f.id)); if (t.length) setPendingAction({ mode: 'archive',   bulk: true, count: t.length, targets: t }) }
  function handleBulkUnarchive() { const t = filtered.filter(f => selected.has(f.id)); if (t.length) setPendingAction({ mode: 'unarchive', bulk: true, count: t.length, targets: t }) }
  function handleBulkDelete()    { const t = filtered.filter(f => selected.has(f.id)); if (t.length) setPendingAction({ mode: 'delete',    bulk: true, count: t.length, targets: t }) }

  async function handleConfirm() {
    if (!pendingAction) return
    setBusy(true)
    try {
      const { mode, bulk, targets, id } = pendingAction
      if (bulk) {
        if (mode === 'archive')   { await Promise.all(targets.map(f => archiveFaculty(f.id)));   toast(`${targets.length} faculty archived`, 'success') }
        if (mode === 'unarchive') { await Promise.all(targets.map(f => unarchiveFaculty(f.id))); toast(`${targets.length} faculty restored`, 'success') }
        if (mode === 'delete')    { await Promise.all(targets.map(f => deleteFaculty(f.id)));    toast(`${targets.length} faculty deleted`, 'success') }
      } else {
        if (mode === 'archive')   { await archiveFaculty(id);   toast('Faculty archived', 'success') }
        if (mode === 'unarchive') { await unarchiveFaculty(id); toast('Faculty restored', 'success') }
        if (mode === 'delete')    { await deleteFaculty(id);    toast('Faculty deleted', 'success') }
      }
      setPendingAction(null); setSelected(new Set()); load()
    } catch { toast(`Failed to ${pendingAction.mode} faculty`, 'error') }
    finally  { setBusy(false) }
  }

  /* ── Reset all filters ── */
  function resetAllFilters() {
    setSearch(''); setStatusFilter([]); setRankFilter([]); setDeloadFilter(false)
    setEducationFilter([])
    setCoordinatorFilter('')
    setSpecializationFilter([]); setSpecQuery(''); setSpecMinRating(0)
    setUnitRange(null)
  }

  const activeModalFilterCount =
    rankFilter.length + educationFilter.length +
    specializationFilter.length + (coordinatorFilter ? 1 : 0) + (specMinRating > 0 ? 1 : 0) +
    (unitRange ? 1 : 0)

  const hasAnyFilter = search || statusFilter.length > 0 || deloadFilter || activeModalFilterCount > 0

  /* ── Human-readable summary of active filters (used by the batch export modal) ── */
  const activeFilterLabels = [
    viewTab === 'archived' ? 'Archived' : null,
    search ? `Search: "${search}"` : null,
    deloadFilter ? 'With Deloading' : null,
    ...statusFilter.map(v => v === 'full-time' ? 'Full-time' : 'Part-time'),
    ...rankFilter,
    ...educationFilter,
    coordinatorFilter === 'admin' ? 'Deans only' : coordinatorFilter === 'any' ? 'Program Chairs only' : coordinatorFilter === 'none' ? 'Regular faculty' : null,
    ...specializationFilter,
    specMinRating > 0 ? `★${specMinRating}+ rating` : null,
    unitRange ? `${unitRange[0]}–${unitRange[1]} units` : null,
  ].filter(Boolean)

  /* ── Export ── */
  async function handleExport() {
    if (!filtered.length) return

    const wb = await generateExportWorkbook(filtered, courseTitleMap)

    const filterParts = []

    if (viewTab === 'archived') filterParts.push('Archived')
    if (deloadFilter) filterParts.push('WithDeload')

    if (statusFilter.length > 0) {
      filterParts.push(statusFilter.map(s => s === 'full-time' ? 'FullTime' : 'PartTime').join('-'))
    }

    if (rankFilter.length > 0) {
      filterParts.push(rankFilter.join('-'))
    }

    if (coordinatorFilter === 'admin') filterParts.push('Deans')
    if (coordinatorFilter === 'any') filterParts.push('ProgramChairs')

    // Clean up filename parts and construct final suffix
    const safeFilterString = filterParts.join('_').replace(/[^a-zA-Z0-9_-]/g, '')
    const filterSuffix = safeFilterString ? `-${safeFilterString}` : ''

    await downloadWorkbook(wb, `Faculty-Matrix${filterSuffix}-${new Date().toISOString().slice(0, 10)}.xlsx`)
    toast('Exported successfully', 'success')
  }

  /* ──────────────────────────────────────────────────────────────
     RENDER
  ────────────────────────────────────────────────────────────── */
  return (
    <div style={{ padding: '28px 32px', fontFamily: "'Inter',sans-serif", background: G.bg, minHeight: '100%' }}>
      {TourElement}
      <style>{`
        @keyframes slideIn    { from{opacity:0;transform:translateY(-8px)} to{opacity:1;transform:translateY(0)} }
        @keyframes spin       { to{transform:rotate(360deg)} }
        @keyframes fadeIn     { from{opacity:0} to{opacity:1} }
        @keyframes facShimmer { 0%{background-position:-400px 0} 100%{background-position:400px 0} }
        .fac-skeleton { background:linear-gradient(90deg,${G.hover} 25%,${G.borderLight} 50%,${G.hover} 75%);background-size:800px 100%;animation:facShimmer 1.4s ease-in-out infinite;border-radius:7px; }
        @keyframes facToastIn { from{opacity:0;transform:scale(.96) translateY(12px)} to{opacity:1;transform:scale(1) translateY(0)} }
        .fac-toast-wrap { position:fixed;bottom:24px;left:50%;z-index:9999;display:flex;flex-direction:column;gap:10px;align-items:center;pointer-events:none;transform:translateX(-50%); }
        .fac-toast { display:flex;align-items:center;gap:10px;padding:12px 20px;border-radius:12px;font-family:'Inter',sans-serif;font-size:13px;font-weight:600;animation:facToastIn .22s cubic-bezier(.4,0,.2,1);white-space:nowrap;pointer-events:auto; }
        .fac-toast.success { background:linear-gradient(135deg,${G.meadow},${G.meadowDeep});color:#fff;box-shadow:0 8px 24px rgba(0,0,0,0.3);border:1px solid ${G.meadowBorder}; }
        .fac-toast.error   { background: var(--surface);color:#DC2626;border:1.5px solid #FECACA;box-shadow:0 8px 24px rgba(220,38,38,0.15); }
        .fac-toast.info    { background: var(--surface);color: var(--meadow-text-hover);border:1.5px solid ${G.meadowBorder};box-shadow:0 8px 24px rgba(0,0,0,0.15); }
        .fac-search:focus  { border-color: var(--meadow-text-hover)!important;box-shadow:0 0 0 3px rgba(0,0,0,0.12)!important;background: var(--surface)!important; }
        .fac-tr-hover:hover td { background:${G.hover}; }

        /* ── Segmented Button Styles (Unified with ScheduleView) ── */
        .fac-view-group { display:flex; border:1px solid ${G.border}; border-radius:8px; overflow:hidden; background: var(--surface); }
        .fac-view-btn {
          display:flex; align-items:center; gap:5px; padding:4px 9px;
          font-size:11px; font-family:'Inter',sans-serif;
          border:none; cursor:pointer; transition:all .15s; white-space:nowrap;
        }
        .fac-view-btn.active { background:${G.meadowSoft}; color: var(--meadow-text); font-weight:700; }
        .fac-view-btn:not(.active) { background:transparent; color:${G.muted2}; font-weight:400; }
        .fac-view-btn:not(.active):hover { background:${G.hover}; color: var(--meadow-text-hover); }

        /* ── Header row: keeps every action on one line without wrapping,
           but hides the scrollbar itself — the row still scrolls with a
           trackpad/shift-wheel if the window is narrow, it just doesn't
           show the ugly native scrollbar track. ── */
        .fac-header-row { scrollbar-width: none; -ms-overflow-style: none; }
        .fac-header-row::-webkit-scrollbar { display: none; height: 0; }
      `}</style>

      {/* ── Header row ── */}
      <div className="fac-header-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 10, flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: isMobile ? 'wrap' : 'nowrap', flex: isMobile ? '1 1 100%' : '0 0 auto', minWidth: 0 }}>
          <div id="tour-faculty-tabs" style={{ display: 'flex', gap: 3, background: 'var(--surface)', borderRadius: 10, padding: 3, border: `1px solid ${G.border}`, flexShrink: 0 }}>
            {[
              { key: 'active',   label: loading ? 'Active'   : `Active (${activeFaculty.length})` },
              { key: 'archived', label: loading ? 'Archived' : `Archived (${archivedFaculty.length})` },
            ].map(({ key, label }) => {
              const isActive = viewTab === key
              return (
                <button key={key} onClick={() => { setViewTab(key); setSelected(new Set()) }} style={{
                  padding: '5px 12px', borderRadius: 7, fontSize: 12, fontWeight: isActive ? 700 : 500,
                  background: isActive ? G.meadow : 'transparent',
                  color: isActive ? '#fff' : G.muted,
                  border: isActive ? 'none' : '1px solid transparent',
                  cursor: 'pointer', transition: 'all 0.15s', fontFamily: "'Inter',sans-serif",
                  boxShadow: isActive ? '0 2px 8px rgba(0,0,0,0.28)' : 'none',
                }}>{label}</button>
              )
            })}
          </div>

          <ReadinessInfoBadge
            label="About active, archived, and external faculty"
            title="Faculty roster notes"
            items={[
              { key: 'archive', label: 'Active vs. Archived', text: 'Archived faculty keep their history and past schedules, but are excluded from new solves and Load Plans.' },
              { key: 'external', label: 'Other departments', text: 'External-department instructors are manual-assign only (used for minor subjects like GEC, PE, and NSTP).' },
            ]}
          />

          <div style={{ position: 'relative', flex: isMobile ? '1 1 100%' : '0 0 auto', minWidth: 0 }}>
            <select
              value={globalSelectedSchedule}
              onChange={e => setGlobalSelectedSchedule(e.target.value)}
              title={globalSelectedSchedule === '__current__' ? (currentScheduleName ? `Current · ${currentScheduleName}` : 'Current Schedule') : globalSelectedSchedule}
              style={{
                appearance: 'none', padding: '6px 26px 6px 10px', borderRadius: 8,
                border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted2,
                fontSize: 11, fontWeight: 500, cursor: 'pointer', outline: 'none',
                fontFamily: "'Inter',sans-serif",
                width: isMobile ? '100%' : 320, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}
            >
              <option value="__current__">{currentScheduleName ? `Current · ${currentScheduleName}` : 'Current Schedule'}</option>
              {globalScheduleNames.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <div style={{ position: 'absolute', right: 9, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: G.muted2 }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 9 12 15 18 9"/></svg>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto', justifyContent: isMobile ? 'space-between' : 'flex-end' }}>
          {!isMobile && (
            <div id="tour-faculty-view-toggle" className="fac-view-group">
            {[
              ['grid', 'Grid', (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
                  <rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>
                </svg>
              )],
              ['list', 'List', (
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/>
                  <line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/>
                  <line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>
                </svg>
              )],
            ].map(([v, label, icon], i, arr) => (
              <button key={v} onClick={() => setViewMode(v)} title={`${label} view`}
                className={`fac-view-btn${viewMode===v?' active':''}`}
                style={{ borderRight: i < arr.length-1 ? `1px solid ${G.border}` : 'none' }}>
                {icon} {label}
              </button>
            ))}
            </div>
          )}

          <div id="tour-faculty-actions" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {/* Export — icon-only here; the label was the widest thing costing us space,
                and the tooltip still says exactly what it does. */}
            <button onClick={handleExport} disabled={!filtered.length} title="Export specialization matrix to Excel"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, padding: 0, flexShrink: 0, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted2, cursor: filtered.length ? 'pointer' : 'not-allowed', opacity: filtered.length ? 1 : 0.45, transition: 'all .15s' }}
              onMouseEnter={e => { if (filtered.length) { e.currentTarget.style.background = G.hover; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}}
              onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = G.muted2 }}>
             <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
            </button>

            {/* Batch export schedules */}
            <button onClick={() => setShowBatchExport(true)} disabled={!filtered.length} title="Batch export faculty schedules (PDF or Excel)"
              style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, padding: 0, flexShrink: 0, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted2, cursor: filtered.length ? 'pointer' : 'not-allowed', opacity: filtered.length ? 1 : 0.45, transition: 'all .15s' }}
              onMouseEnter={e => { if (filtered.length) { e.currentTarget.style.background = G.hover; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}}
              onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = G.muted2 }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
              </svg>
              {selectionMode && selectedCount > 0 && (
                <span style={{ position: 'absolute', top: -5, right: -5, minWidth: 15, height: 15, borderRadius: 99, background: G.meadow, color: '#fff', fontSize: 9, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px', fontFamily: "'Inter',sans-serif" }}>
                  {selectedCount}
                </span>
              )}
            </button>

            {/* Upload Faculty List */}
            <button onClick={() => setShowImport(true)} title="Upload Faculty List"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, padding: 0, flexShrink: 0, borderRadius: 8, border: `1px solid ${G.border}`, cursor: 'pointer', transition: 'all .15s', background: 'var(--surface)', color: G.muted }}
              onMouseEnter={e => { e.currentTarget.style.background = G.hover; e.currentTarget.style.borderColor = G.meadowBorder; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}
              onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/>
                <line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
            </button>
          </div>

          <button id="tour-add-faculty-btn" onClick={() => setShowAddModal(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 9, border: 'none', fontFamily: "'Inter',sans-serif", fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0, cursor: 'pointer', transition: 'all .15s', background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, color: '#fff', boxShadow: '0 3px 12px rgba(0,0,0,0.32)' }}
            onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 5px 18px rgba(0,0,0,0.42)'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 3px 12px rgba(0,0,0,0.32)'; e.currentTarget.style.transform = 'none' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Faculty
          </button>
        </div>
      </div>

      {/* ── Search + Toolbar ── */}
      <div id="tour-faculty-search" style={{ background: 'var(--surface)', borderRadius: 14, border: `1px solid ${G.border}`, padding: '10px 16px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>

        {/* Search */}
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 180 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input placeholder="Search by name, rank, department, or course…" value={search} onChange={e => setSearch(e.target.value)} className="fac-search"
            style={{ width: '100%', paddingLeft: 34, paddingRight: 10, height: 34, borderRadius: 8, border: `1.5px solid ${G.border}`, fontSize: 12.5, fontFamily: "'Inter',sans-serif", background: G.hover, outline: 'none', boxSizing: 'border-box', transition: 'all .15s', color: G.ink }}/>
        </div>

        <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>

        {/* Status quick-pills */}
        <span style={{ fontSize: 10.5, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.7px', whiteSpace: 'nowrap', flexShrink: 0 }}>Status</span>
        <div style={{ display: 'flex', gap: 5 }}>
          <TogglePill label="Full-time" active={statusFilter.includes('full-time')} onClick={() => setStatusFilter(p => p.includes('full-time') ? p.filter(x => x !== 'full-time') : [...p, 'full-time'])}/>
          <TogglePill label="Part-time" active={statusFilter.includes('part-time')} onClick={() => setStatusFilter(p => p.includes('part-time') ? p.filter(x => x !== 'part-time') : [...p, 'part-time'])}/>
          <TogglePill label="With Deloading" active={deloadFilter} onClick={() => setDeloadFilter(p => !p)} />
        </div>

        <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>

        {/* Filters modal trigger */}
        <button onClick={() => setFilterModalOpen(true)} style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 13px', borderRadius: 99, fontSize: 11.5,
          fontWeight: activeModalFilterCount ? 600 : 500,
          background: activeModalFilterCount ? G.meadow : G.hover,
          color: activeModalFilterCount ? '#fff' : G.muted,
          border: `1.5px solid ${activeModalFilterCount ? 'transparent' : G.border}`,
          cursor: 'pointer', transition: 'all .15s', whiteSpace: 'nowrap', fontFamily: "'Inter',sans-serif",
          boxShadow: activeModalFilterCount ? '0 2px 8px rgba(0,0,0,0.28)' : 'none',
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="4" y1="6" x2="20" y2="6"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="11" y1="18" x2="13" y2="18"/>
          </svg>
          Filters{activeModalFilterCount > 0 ? ` (${activeModalFilterCount})` : ''}
        </button>

        <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>

        {/* Sort */}
        <span style={{ fontSize: 10.5, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.7px', whiteSpace: 'nowrap', flexShrink: 0 }}>Sort</span>
        <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ fontSize: 11.5, fontWeight: 500, color: G.ink, background: G.hover, border: `1.5px solid ${G.border}`, borderRadius: 8, padding: '5px 8px', fontFamily: "'Inter',sans-serif", cursor: 'pointer', outline: 'none' }}>
          <option value="name">Name (A–Z)</option>
          <option value="specs-desc">Most specializations</option>
          <option value="units-desc">Units (high–low)</option>
          <option value="units-asc">Units (low–high)</option>
        </select>

        {/* Select all */}
        {filtered.length > 0 && (
          <>
            <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>
            <div onClick={toggleSelectAll} style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 12, color: G.muted, fontWeight: 500, userSelect: 'none', whiteSpace: 'nowrap' }}>
              <Checkbox checked={allSelected} indeterminate={someSelected}/>
              {allSelected ? 'Deselect all' : 'Select all'}
            </div>
          </>
        )}

        {/* Clear all filters */}
        {hasAnyFilter && (
          <>
            <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>
            <button onClick={resetAllFilters}
              style={{ fontSize: 11.5, color: 'var(--meadow-text-hover)', background: G.meadowSoft, border: 'none', padding: '4px 11px', borderRadius: 99, cursor: 'pointer', fontWeight: 600, fontFamily: "'Inter',sans-serif", whiteSpace: 'nowrap' }}>
              Clear all
            </button>
          </>
        )}
      </div>

      {/* ── Active filter chips ── */}
      <ActiveFilterChips
        statusFilter={statusFilter} rankFilter={rankFilter}
        deloadFilter={deloadFilter}
        educationFilter={educationFilter}
        coordinatorFilter={coordinatorFilter}
        specializationFilter={specializationFilter} specMinRating={specMinRating}
        unitRange={unitRange}
        onRemoveStatus={v => setStatusFilter(p => p.filter(x => x !== v))}
        onClearDeload={() => setDeloadFilter(false)}
        onRemoveRank={v => setRankFilter(p => p.filter(x => x !== v))}
        onRemoveEducation={v => setEducationFilter(p => p.filter(x => x !== v))}
        onClearCoordinator={() => setCoordinatorFilter('')}
        onRemoveSpec={v => setSpecializationFilter(p => p.filter(x => x !== v))}
        onClearRating={() => setSpecMinRating(0)}
        onClearUnit={() => setUnitRange(null)}
      />

      {/* ════════════════════════════════════════════
          FILTER MODAL (MODERNIZED & GRID LAYOUT)
      ════════════════════════════════════════════ */}
      {filterModalOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'var(--backdrop)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: isMobile ? 10 : 24 }}
          onClick={() => setFilterModalOpen(false)}>
          <div style={{ background: 'var(--surface)', borderRadius: 20, width: '100%', maxWidth: 720, maxHeight: '92dvh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 64px rgba(15,23,42,0.24)', overflow: 'hidden' }}
            onClick={e => e.stopPropagation()}>

            {/* Modal header */}
            <div style={{ padding: '20px 24px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface)' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 700, color: G.ink, fontFamily: "'Inter',sans-serif" }}>Advanced Filters</div>
                <div style={{ fontSize: 12, color: G.muted2, marginTop: 4 }}>Narrow down faculty by position, department, load, and course expertise</div>
              </div>
              <button onClick={() => setFilterModalOpen(false)} style={{ width: 32, height: 32, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0, transition: 'all .15s' }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'; e.currentTarget.style.color = '#EF4444' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            {/* Modal body — scrollable, organized into clear sections */}
            <div style={{ overflowY: 'auto', flex: 1, padding: '24px', background: 'var(--bg)' }}>

              {/* Row 1 — who they are. Flex (not grid) so cards sharing a row match height. */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>

                {/* ── Academic Position ── */}
                <FilterSectionCard style={{ flex: '1 1 260px' }}>
                  <SectionLabel
                    label="Academic Position" count={rankFilter.length} onClear={() => setRankFilter([])}
                    icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>}
                  />
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      'Instructor I', 'Instructor II', 'Instructor III',
                      'Assistant Professor I', 'Assistant Professor II',
                      'Associate Professor I', 'Associate Professor II',
                      'Professor I', 'Professor II', 'Professor III',
                      'Assistant Dean', 'Dean',
                    ].map(rank => {
                      const cnt = tabFaculty.filter(f => f.AcademicRank === rank).length
                      if (cnt === 0) return null
                      return (
                        <FilterPill key={rank} label={rank} count={cnt} active={rankFilter.includes(rank)}
                          onClick={() => setRankFilter(p => p.includes(rank) ? p.filter(r => r !== rank) : [...p, rank])}/>
                      )
                    })}
                  </div>
                </FilterSectionCard>

                {/* ── System Role ── */}
                <FilterSectionCard style={{ flex: '1 1 260px' }}>
                  <SectionLabel
                    label="System Role" count={coordinatorFilter ? 1 : 0} onClear={() => setCoordinatorFilter('')}
                    icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>}
                  />
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[
                      { v: '',       label: 'All faculty',        count: tabFaculty.length },
                      { v: 'admin',  label: 'Deans only',        count: tabFaculty.filter(f => isAdmin(f)).length, icon: <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> },
                      { v: 'any',    label: 'Program Chairs only', count: tabFaculty.filter(f => f.coordinatorProgram).length, icon: <svg width="10" height="10" viewBox="0 0 24 24" fill='#F59E0B' stroke='#F59E0B'><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg> },
                      { v: 'none',   label: 'Regular faculty',    count: tabFaculty.filter(f => !f.coordinatorProgram && !isAdmin(f)).length },
                    ].map(({ v, label, count, icon }) => (
                      <FilterPill key={v} label={label} count={count} active={coordinatorFilter === v} icon={icon}
                        onClick={() => setCoordinatorFilter(v)}/>
                    ))}
                  </div>
                </FilterSectionCard>
              </div>

              {/* Row 2 — Education */}
              {allEducations.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginBottom: 14 }}>

                {/* ── Educational Attainment ── */}
                {allEducations.length > 0 && (
                  <FilterSectionCard style={{ flex: '1 1 260px' }}>
                    <SectionLabel
                      label="Education" count={educationFilter.length} onClear={() => setEducationFilter([])}
                      icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {allEducations.map(edu => {
                        const cnt = tabFaculty.filter(f => f.Educational_attainment === edu).length
                        return (
                          <FilterPill key={edu} label={edu} count={cnt} active={educationFilter.includes(edu)}
                            onClick={() => setEducationFilter(p => p.includes(edu) ? p.filter(e => e !== edu) : [...p, edu])}/>
                        )
                      })}
                    </div>
                  </FilterSectionCard>
                )}
              </div>
              )}

              {/* Unit Load gets its own full-width block */}
              <FilterSectionCard style={{ marginBottom: 14 }}>
                <SectionLabel
                  label="Unit Load" count={unitRange ? 1 : 0} onClear={() => setUnitRange(null)}
                  icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20V10M18 20V4M6 20v-4"/></svg>}
                />
                <UnitRangeSlider
                  min={unitExtent[0]} max={unitExtent[1]} value={unitRange}
                  onChange={setUnitRange}
                  matchCount={tabFaculty.filter(f => !unitRange || (unitsFor(f) >= unitRange[0] && unitsFor(f) <= unitRange[1])).length}
                  totalCount={tabFaculty.length}
                />
              </FilterSectionCard>

              {/* ── Course Specializations & Ratings (Full Width) ── */}
              <FilterSectionCard>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
                  <SectionLabel 
                    label="Course Specializations" count={specializationFilter.length} onClear={() => setSpecializationFilter([])}
                    icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>}
                  />
                  
                  {/* Min Rating integrated next to the label */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.6px' }}>Min Rating:</span>
                    <select 
                      value={specMinRating} onChange={e => setSpecMinRating(Number(e.target.value))} 
                      style={{ fontSize: 11.5, fontWeight: 600, color: specMinRating > 0 ? 'var(--meadow-text)' : G.ink, background: specMinRating > 0 ? G.meadowSoft : 'var(--surface)', border: `1.5px solid ${specMinRating > 0 ? G.meadowBorder : G.border}`, borderRadius: 8, padding: '4px 8px', fontFamily: "'Inter',sans-serif", cursor: 'pointer', outline: 'none', transition: 'all .15s' }}
                    >
                      <option value={0}>Any</option>
                      <option value={1}>★ 1+</option>
                      <option value={2}>★★ 2+</option>
                      <option value={3}>★★★ 3+</option>
                      <option value={4}>★★★★ 4+</option>
                      <option value={5}>★★★★★ 5</option>
                    </select>
                  </div>
                </div>

                {/* Sleek Search inside modal */}
                <div style={{ position: 'relative', marginBottom: 16 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5"
                    style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
                    <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                  </svg>
                  <input placeholder="Search course title or code…" value={specQuery} onChange={e => setSpecQuery(e.target.value)}
                    style={{ width: '100%', padding: '9px 12px 9px 36px', borderRadius: 10, border: `1px solid ${G.border}`, fontSize: 12.5, fontFamily: "'Inter',sans-serif", background: 'var(--surface)', outline: 'none', boxSizing: 'border-box', color: G.ink, transition: 'all .15s', boxShadow: '0 1px 3px rgba(0,0,0,0.02)' }}
                    onFocus={e => { e.currentTarget.style.borderColor = G.meadow; e.currentTarget.style.boxShadow = '0 0 0 3px rgba(0,0,0,0.1)' }}
                    onBlur={e => { e.currentTarget.style.borderColor = G.border; e.currentTarget.style.boxShadow = '0 1px 3px rgba(0,0,0,0.02)' }}
                  />
                </div>

                {allSpecializations.length === 0 ? (
                  <div style={{ fontSize: 12, color: G.muted2, padding: '8px 0', textAlign: 'center', background: 'var(--bg)', borderRadius: 10, border: `1px dashed ${G.borderLight}` }}>No course data for {viewTab} faculty yet.</div>
                ) : visibleSpecs.length === 0 ? (
                  <div style={{ fontSize: 12, color: G.muted2, padding: '8px 0', textAlign: 'center', background: 'var(--bg)', borderRadius: 10, border: `1px dashed ${G.borderLight}` }}>No courses match "{specQuery}".</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 200, overflowY: 'auto', paddingRight: 4 }}>
                    {visibleSpecs.map(s => {
                      const active = specializationFilter.includes(s.key)
                      return (
                        <button key={s.key} onClick={() => toggleSpec(s.key)} style={{
                          padding: '6px 12px', borderRadius: 10, fontSize: 11.5, fontFamily: "'Inter',sans-serif",
                          fontWeight: active ? 600 : 500,
                          background: active ? G.meadowSoft : 'var(--surface)', color: active ? 'var(--meadow-text)' : G.ink,
                          border: `1px solid ${active ? G.meadowBorder : G.border}`,
                          cursor: 'pointer', transition: 'all .15s', display: 'flex', alignItems: 'center', gap: 6,
                          boxShadow: active ? '0 2px 8px rgba(0,0,0,0.08)' : '0 1px 2px rgba(0,0,0,0.02)'
                        }}
                        onMouseEnter={e => { if(!active) { e.currentTarget.style.borderColor = G.meadowBorder; e.currentTarget.style.color = 'var(--meadow-text-hover)' } }}
                        onMouseLeave={e => { if(!active) { e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.ink } }}
                        >
                          {active && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>}
                          <span style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title || s.code}</span>
                          <span style={{ fontSize: 10, opacity: .5, flexShrink: 0 }}>{s.count}</span>
                          {s.avgRating != null && <span style={{ fontSize: 9.5, opacity: .5, flexShrink: 0 }}>★{s.avgRating}</span>}
                        </button>
                      )
                    })}
                  </div>
                )}
              </FilterSectionCard>
            </div>

            {/* Modal footer */}
            <div style={{ padding: '14px 20px', borderTop: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, background: 'var(--bg)' }}>
              <div style={{ fontSize: 12.5, color: G.muted2, fontWeight: 500 }}>
                {(() => {
                  const total = activeModalFilterCount + statusFilter.length + (deloadFilter ? 1 : 0)
                  return total === 0
                    ? 'No filters applied'
                    : <><strong style={{ color: G.ink }}>{total}</strong> filter{total > 1 ? 's' : ''} active · <strong style={{ color: G.ink }}>{filtered.length}</strong> result{filtered.length !== 1 ? 's' : ''}</>
                })()}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={() => { setRankFilter([]); setEducationFilter([]); setCoordinatorFilter(''); setSpecializationFilter([]); setSpecQuery(''); setSpecMinRating(0); setUnitRange(null) }}
                  style={{ padding: '8px 18px', borderRadius: 10, border: `1.5px solid ${G.border}`, background: 'var(--surface)', color: G.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", transition: 'all .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.05)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'; e.currentTarget.style.color = '#EF4444' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
                  Reset All
                </button>
                <button onClick={() => setFilterModalOpen(false)}
                  style={{ padding: '8px 22px', borderRadius: 10, border: 'none', background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", boxShadow: '0 4px 14px rgba(0,0,0,0.3)', transition: 'all .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,0.4)' }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,0,0,0.3)' }}>
                  Show {filtered.length} Results
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk action bar ── */}
      {selectedCount > 0 && (
        <div style={{ background: `linear-gradient(135deg,${G.meadowDeep},${G.inkMid})`, borderRadius: 12, padding: '10px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, boxShadow: '0 6px 20px rgba(0,0,0,0.28)', animation: 'slideIn 0.18s ease' }}>
          <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(255,255,255,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', flex: 1 }}>{selectedCount} faculty member{selectedCount !== 1 ? 's' : ''} selected</span>
          <button onClick={() => setSelected(new Set())} style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.85)', fontSize: 12, padding: '5px 14px', borderRadius: 8, cursor: 'pointer', fontFamily: "'Inter',sans-serif" }}>Deselect all</button>
          <button onClick={() => setShowBatchExport(true)} style={{ background: 'rgba(255,255,255,0.14)', border: '1px solid rgba(255,255,255,0.24)', color: '#fff', fontSize: 12, fontWeight: 600, padding: '5px 14px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontFamily: "'Inter',sans-serif" }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            Export Schedules
          </button>
          {viewTab === 'active' && (
            <button onClick={handleBulkArchive} disabled={busy} style={{ background: 'linear-gradient(135deg,#D97706,#B45309)', border: 'none', color: '#fff', fontSize: 12, fontWeight: 600, padding: '5px 15px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontFamily: "'Inter',sans-serif", opacity: busy ? 0.7 : 1 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 8v13H3V8"/><path d="M23 3H1v5h22z"/><line x1="10" y1="12" x2="14" y2="12"/></svg>
              Archive {selectedCount}
            </button>
          )}
          {viewTab === 'archived' && (
            <>
              <button onClick={handleBulkUnarchive} disabled={busy} style={{ background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, border: 'none', color: '#fff', fontSize: 12, fontWeight: 600, padding: '5px 15px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontFamily: "'Inter',sans-serif", opacity: busy ? 0.7 : 1 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.5"/></svg>
                Restore {selectedCount}
              </button>
              <button onClick={handleBulkDelete} disabled={busy} style={{ background: '#EF4444', border: 'none', color: '#fff', fontSize: 12, fontWeight: 600, padding: '5px 15px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontFamily: "'Inter',sans-serif", opacity: busy ? 0.7 : 1 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                Delete {selectedCount}
              </button>
            </>
          )}
        </div>
      )}

      {/* ════════════════════════════════════════════
          CONTENT — grid or list
      ════════════════════════════════════════════ */}
      <div id="tour-faculty-list-anchor" style={{ position: 'relative' }}>
        <div id="tour-faculty-list">
          {loading ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12, animation: 'fadeIn 0.25s ease' }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} style={{ background: 'var(--surface)', borderRadius: 12, border: `1.5px solid ${G.border}`, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  {/* Header — mirrors the green card header */}
                  <div style={{ background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, padding: '14px 14px 12px', flex: 1, position: 'relative' }}>
                    {/* Name */}
                    <Skel w="68%" h={13} r={4} style={{ background: 'rgba(255,255,255,0.28)' }}/>
                    {/* Academic rank */}
                    <Skel w="48%" h={9} r={3} style={{ marginTop: 5, background: 'rgba(255,255,255,0.18)' }}/>
                    {/* Department */}
                    <Skel w="58%" h={8} r={3} style={{ marginTop: 3, background: 'rgba(255,255,255,0.12)' }}/>
                    {/* Status pill */}
                    <Skel w={72} h={18} r={99} style={{ marginTop: 12, background: 'rgba(255,255,255,0.18)' }}/>
                    {/* Checkbox placeholder */}
                    <div style={{ position: 'absolute', top: 12, right: 12, width: 16, height: 16, borderRadius: 4, background: 'rgba(255,255,255,0.18)' }}/>
                  </div>
                  {/* Footer — mirrors the white bottom */}
                  <div style={{ padding: '9px 14px 0', flexShrink: 0 }}>
                    <Skel w={80} h={11} r={4}/>
                  </div>
                  <div style={{ height: 8 }}/>
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: G.muted2, animation: 'fadeIn 0.3s' }}>
              <div style={{ width: 56, height: 56, borderRadius: '50%', background: G.hover, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 14px' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={G.border} strokeWidth="1.5">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
                </svg>
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: G.muted, marginBottom: 4 }}>
                {viewTab === 'archived'
                  ? (archivedFaculty.length === 0 ? 'No archived faculty' : 'No matches')
                  : (activeFaculty.length === 0 ? 'No faculty yet' : 'No faculty match your filters')}
              </div>
              <div style={{ fontSize: 12.5, color: G.muted2, marginBottom: hasAnyFilter ? 14 : 0 }}>
                {viewTab === 'archived'
                  ? (archivedFaculty.length === 0 ? 'Archived members appear here.' : 'Try adjusting your filters.')
                  : (activeFaculty.length === 0 ? 'Add your first faculty member to get started.' : 'Try adjusting your search or filters.')}
              </div>
              {hasAnyFilter && (
                <button onClick={resetAllFilters} style={{ padding: '8px 18px', borderRadius: 9, border: 'none', background: G.meadow, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif" }}>
                  Clear all filters
                </button>
              )}
            </div>
          ) : (!isMobile && viewMode === 'list') ? (
            <FacultyTable
              faculty={filtered}
              selected={selected}
              selectionMode={selectionMode}
              viewTab={viewTab}
              onSelect={toggleOne}
              onSelectAll={toggleSelectAll}
              allSelected={allSelected}
              someSelected={someSelected}
              onArchive={handleCardArchive}
              onUnarchive={handleCardUnarchive}
              onDelete={handleCardDelete}
              navigate={navigate}
              globalSelectedSchedule={globalSelectedSchedule}
            />
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(auto-fill, minmax(210px, 1fr))', gap: 12, animation: 'fadeIn 0.25s ease' }}>
              {filtered.map(f => (
                <FacultyCard key={f.id} faculty={f} courseTitleMap={courseTitleMap} selected={selected.has(f.id)} selectionMode={selectionMode}
                  viewTab={viewTab}
                  load={facultyLoadMap.get((f.name || '').trim().toLowerCase())}
                  onSelect={() => toggleOne(f.id)}
                  onArchive={() => handleCardArchive(f.id, f.name)}
                  onUnarchive={() => handleCardUnarchive(f.id, f.name)}
                  onDelete={() => handleCardDelete(f.id, f.name)}
                  onClick={() => { if (selectionMode) { toggleOne(f.id); return } navigate(`/dashboard/faculty/${f.id}`, { state: { selectedSchedule: globalSelectedSchedule } }) }}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {!loading && filtered.length > 0 && (
        <div style={{ marginTop: 18, fontSize: 12, color: G.muted2, textAlign: 'right' }}>
          Showing {filtered.length} of {tabFaculty.length} {viewTab} faculty
          {selectedCount > 0 && <span style={{ marginLeft: 8, color: 'var(--meadow-text-hover)', fontWeight: 600 }}>· {selectedCount} selected</span>}
        </div>
      )}

      {showAddModal && <AddFacultyModal onClose={() => setShowAddModal(false)} onSuccess={() => { load(); setShowAddModal(false); toast('Faculty created successfully', 'success') }} />}
      {showImport && <ImportFacultyModal onClose={() => setShowImport(false)} onImported={() => { load(); setShowImport(false); toast('Faculty imported', 'success') }} courses={Object.entries(courseTitleMap).filter(([k]) => !k.includes(" ")).map(([k, v]) => ({ courseCode: k, title: v }))} />}
      {pendingAction && <ActionModal mode={pendingAction.mode} name={pendingAction.name} count={pendingAction.bulk ? pendingAction.count : 1} busy={busy} onConfirm={handleConfirm} onCancel={() => { if (!busy) setPendingAction(null) }}/>}
      {showBatchExport && (
        <BatchScheduleExportModal
          facultyList={filtered}
          preselectedIds={selectionMode ? [...selected].filter(id => filteredIds.includes(id)) : filtered.map(f => f.id)}
          wasManuallySelected={selectionMode}
          totalCount={tabFaculty.length}
          activeFilterLabels={activeFilterLabels}
          onClose={() => setShowBatchExport(false)}
          toast={toast}
        />
      )}
      <ToastContainer toasts={toasts}/>
    </div>
  )
}