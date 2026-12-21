import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { getCourses, addCourse, deleteCourse, updateCourse } from '../../services/api'
import ImportCoursesModal from '../../components/courses/ImportCoursesModal'
import BlockConfigModal from '../../components/courses/BlockConfigModal'
import ActivityHistoryModal from '../../components/common/ActivityHistoryModal'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import * as XLSX from 'xlsx'
import iconCourses from '../../assets/COURSES.png'
import iconBlocks from '../../assets/BLOCKS.png'
import iconUnits from '../../assets/UNITS.png'
import iconPrograms from '../../assets/PROGRAMS.png'
import { useTour } from '../../hooks/useTour.jsx'
import { useIsMobile } from '../../hooks/useIsMobile'
import { G, EMPTY, YEAR_LABELS, YEAR_SHORT, SEMESTERS, SEM_SHORT, SEM_SHEET, PROGRAMS, LS_VIEW_PREFS, ExportMenuButton, Skel, useToast, ToastContainer, Checkbox, FilterPill, SectionLabel, progColor, courseIssue, WarnIcon, DeleteConfirmModal, CourseModal, StatsBar, SortTh, isCourseOnline, onlineSuggestionReason, TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted } from './parts/CourseListPage.parts'

export default function CourseListPage() {
  const { toasts, toast } = useToast()
  const isMobile = useIsMobile()

  

  

  const initialPrefs = useMemo(() => {
    try { return JSON.parse(localStorage.getItem(LS_VIEW_PREFS)) || {} } catch { return {} }
  }, [])

  const [courses,       setCourses]       = useState([])
  const [loading,       setLoading]       = useState(true)

  const { TourElement, startTour } = useTour('adminCourses', [
    {
      target: '#tour-semester-tabs',
      title: '1st Sem, 2nd Sem, Midyear',
      content: 'Courses are grouped by semester — switch tabs to see and manage the offering for each term separately.',
      disableBeacon: true,
    },
    {
      target: '#tour-block-config-btn',
      title: 'Configure Blocks',
      content: 'Set how many blocks/sections each program and year level gets — this determines how many parallel sections of a course the scheduler needs to fill.',
    },
    {
      target: '#tour-header-actions',
      title: 'Export & Import',
      content: 'Export the full course list to Excel, or bulk-upload a spreadsheet of courses instead of entering them one by one.',
    },
    {
      target: '#tour-add-course-btn',
      title: 'Add a Course',
      content: 'Manually add a single course — set its code, title, units, program, and whether it has a lab component.',
    },
    {
      target: '#tour-stats-bar',
      title: 'Semester Summary',
      content: 'A quick read on the currently selected semester — total courses, units, and how they split between lecture and lab.',
    },
    {
      target: '#tour-search-toolbar',
      title: 'Search & Filter',
      content: 'Find a course by code or title, or open advanced filters to narrow by program, year level, or lab status.',
    },
    {
      target: '#tour-courses-table-anchor',
      spotlightTarget: '#tour-courses-table',
      title: 'The Course List',
      content: 'Every course for this semester lives here. Click a row to edit its details, or use the action icons to duplicate or delete it.',
      placement: 'center',
    },
  ], !loading)
  const [search,        setSearch]        = useState('')
  const [progFilter,    setProgFilter]    = useState([])
  const [yearFilter,    setYearFilter]    = useState([])
  const [typeFilter,    setTypeFilter]    = useState('')
  const [semesterTab,   setSemesterTab]   = useState('1st Semester')
  const [sortBy,        setSortBy]        = useState(initialPrefs.sortBy || 'code')
  const [sortDir,       setSortDir]       = useState(initialPrefs.sortDir || 'asc')
  const [showImport,    setShowImport]    = useState(false)
  const [showAdd,       setShowAdd]       = useState(false)
  const [showBlockCfg,  setShowBlockCfg]  = useState(false)
  const [showHistory,   setShowHistory]   = useState(false)
  const [showFilters,   setShowFilters]   = useState(false)
  const [editTarget,    setEditTarget]    = useState(null)
  const [saving,        setSaving]        = useState(false)
  const [error,         setError]         = useState('')
  const [selected,      setSelected]      = useState(new Set())
  const [deleting,      setDeleting]      = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)

  const searchRef = useRef(null)

  async function load() {
    setLoading(true)
    try {
      setCourses(await getCourses())
      setSelected(new Set())
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, [])

  useEffect(() => {
    localStorage.setItem(LS_VIEW_PREFS, JSON.stringify({ sortBy, sortDir }))
  }, [sortBy, sortDir])

  useEffect(() => {
    function onKey(e) {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'SELECT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault()
        searchRef.current?.focus()
      }
      if (e.key === 'Escape' && document.activeElement === searchRef.current) {
        searchRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const programs = useMemo(() => Array.from(new Set(courses.map(c=>c.program).filter(Boolean))).sort(), [courses])
  const YEAR_OPTS = ['1','2','3','4']

  // Shared predicate for every non-semester filter (search, program, year, lec/lab).
  // Both the on-screen 'filtered' list and the "export all semesters" action reuse
  // this so the two can never fall out of sync with each other.
  function matchesCommonFilters(c) {
    const q = search.toLowerCase()
    const matchType = typeFilter === 'lab' ? (c.unitsLab > 0) : typeFilter === 'lec' ? (c.unitsLab === 0) : true
    return matchType
      && (!q || `${c.courseCode} ${c.title}`.toLowerCase().includes(q))
      && (progFilter.length === 0 || progFilter.includes(c.program))
      && (yearFilter.length === 0 || yearFilter.includes(String(c.yearLevel)))
  }

  function sortCourses(list) {
    const dir = sortDir === 'asc' ? 1 : -1
    const cmp = {
      code:     (a, b) => a.courseCode.localeCompare(b.courseCode),
      title:    (a, b) => a.title.localeCompare(b.title),
      program:  (a, b) => (a.program || '').localeCompare(b.program || ''),
      year:     (a, b) => Number(a.yearLevel || 0) - Number(b.yearLevel || 0),
      sections: (a, b) => (a.blocks || 0) - (b.blocks || 0),
      units:    (a, b) => ((a.unitsLecture||0)+(a.unitsLab||0)) - ((b.unitsLecture||0)+(b.unitsLab||0)),
    }[sortBy] || (() => 0)
    return [...list].sort((a, b) => cmp(a, b) * dir)
  }

  const filtered = useMemo(() => {
    const list = courses.filter(c => {
      const matchSem = (c.semester || '1st Semester') === semesterTab || (semesterTab === 'all')
      return matchSem && matchesCommonFilters(c)
    })
    return sortCourses(list)
  }, [courses, search, progFilter, yearFilter, semesterTab, typeFilter, sortBy, sortDir])

  function handleSort(field) {
    if (sortBy === field) {
      setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    } else {
      setSortBy(field)
      setSortDir('asc')
    }
  }

  const semesterCounts = useMemo(() => {
    const counts = {}
    SEMESTERS.forEach(s => { counts[s] = courses.filter(c => (c.semester || '1st Semester') === s).length })
    return counts
  }, [courses])

  const activeModalFilterCount = progFilter.length + yearFilter.length + (typeFilter ? 1 : 0)
  const hasFilter   = search || activeModalFilterCount > 0
  const filteredIds = filtered.map(c => c.id)
  const allSel      = filteredIds.length > 0 && filteredIds.every(id => selected.has(id))
  const someSel     = filteredIds.some(id => selected.has(id)) && !allSel
  const selCount    = [...selected].filter(id => filteredIds.includes(id)).length
  const selectionMode = selCount > 0

  const togProg = p => setProgFilter(v => v.includes(p) ? v.filter(x=>x!==p) : [...v,p])
  const togYear = y => setYearFilter(v => v.includes(y) ? v.filter(x=>x!==y) : [...v,y])
  const togAll  = () => allSel
    ? setSelected(p => { const n=new Set(p); filteredIds.forEach(id=>n.delete(id)); return n })
    : setSelected(p => { const n=new Set(p); filteredIds.forEach(id=>n.add(id)); return n })
  const togOne  = id => setSelected(p => { const n=new Set(p); n.has(id)?n.delete(id):n.add(id); return n })

  function resetFilters() {
    setSearch(''); setProgFilter([]); setYearFilter([]); setTypeFilter('')
  }

  async function handleAdd(data) {
    setSaving(true); setError('')
    try {
      await addCourse(data)
      setShowAdd(false)
      load()
      toast('Course added successfully', 'success')
    }
    catch(err) { setError(err.response?.data?.detail || 'Failed to add course.') }
    finally { setSaving(false) }
  }

  async function handleEdit(data) {
    setSaving(true); setError('')
    try {
      await updateCourse(editTarget.courseCode, editTarget.program, data)
      setEditTarget(null)
      load()
      toast('Course updated successfully', 'success')
    }
    catch(err) { setError(err.response?.data?.detail || 'Failed to update course.') }
    finally { setSaving(false) }
  }

  function handleDelete(code, prog) {
    setPendingDelete({ code, prog, name: code })
  }
  function handleBulkDelete() {
    const tgts = filtered.filter(c => selected.has(c.id))
    if (!tgts.length) return
    setPendingDelete({ bulk: true, count: tgts.length, targets: tgts })
  }

  async function handleConfirmDelete() {
    setDeleting(true)
    try {
      if (pendingDelete.bulk) {
        await Promise.all(pendingDelete.targets.map(c => deleteCourse(c.courseCode, c.program)))
        toast(`${pendingDelete.count} courses deleted`, 'success')
      } else {
        await deleteCourse(pendingDelete.code, pendingDelete.prog)
        toast(`Course ${pendingDelete.code} deleted`, 'success')
      }
      setPendingDelete(null)
      setSelected(new Set())
      load()
    } catch (err) {
      toast('Failed to delete course(s)', 'error')
    } finally { setDeleting(false) }
  }

  function handleExport(scope = 'current') {
    // 'current' = respects the active semester tab (same rows as the visible table)
    // 'all'     = every semester, still respecting search/program/year/lec-lab filters
    const source = scope === 'all'
      ? sortCourses(courses.filter(matchesCommonFilters))
      : filtered

    if (!source.length) return

    const headers = ['Course Code', 'Title', 'Program', 'Semester', 'Year Level', 'Sections', 'Lecture Units', 'Lab Units', 'Total Units']
    const colWidths = [
      { wch: 16 }, { wch: 38 }, { wch: 14 }, { wch: 16 },
      { wch: 12 }, { wch: 10 }, { wch: 11 }, { wch: 10 }, { wch: 12 },
    ]

    const wb = XLSX.utils.book_new()

    SEMESTERS.forEach(sem => {
      // Filter from 'source' to respect active search/filters (and scope, for 'all')
      const semCourses = source.filter(c => (c.semester || '1st Semester') === sem)
      if (!semCourses.length) return

      const rows = semCourses.map(c => [
        c.courseCode,
        c.title,
        c.program,
        c.semester || '1st Semester',
        c.yearLevel,
        c.blocks,
        c.unitsLecture,
        c.unitsLab,
        (c.unitsLecture || 0) + (c.unitsLab || 0),
      ])

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
      ws['!cols'] = colWidths
      XLSX.utils.book_append_sheet(wb, ws, SEM_SHEET[sem] || sem)
    })

    // 1. Build a dynamic filename based on active filters
    const filterParts = []

    // Flag whether this export covers one semester (current tab) or all of them
    const isAllSemesters = scope === 'all' || semesterTab === 'all'
    filterParts.push(isAllSemesters ? 'All-Semesters' : SEM_SHEET[semesterTab].replace(/\s+/g, '-'))

    if (progFilter.length > 0) {
      filterParts.push(progFilter.join('-'))
    }
    
    if (yearFilter.length > 0) {
      // Sort years ascending to keep strings tidy (e.g. '3rd-4th')
      const sortedYears = [...yearFilter].sort((a, b) => Number(a) - Number(b))
      filterParts.push(sortedYears.map(y => YEAR_SHORT[y]).join('-') + '-Year')
    }
    
    if (typeFilter === 'lec') filterParts.push('Lec-Only')
    if (typeFilter === 'lab') filterParts.push('Has-Lab')
    
    const filterSuffix = filterParts.length > 0 ? `-${filterParts.join('_')}` : ''
    const date = new Date().toISOString().slice(0, 10)
    
    // 2. Append the dynamic suffix to the exported file name
    XLSX.writeFile(wb, `Courses${filterSuffix}-${date}.xlsx`)
    toast(isAllSemesters ? 'All semesters exported successfully' : `${semesterTab} exported successfully`, 'success')
  }

  return (
    <div className="page" style={{ fontFamily:"'Inter',sans-serif", background: G.bg, minHeight: '100%', padding: '28px 32px' }}>
      {TourElement}
      {/* ── Header Row ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>

        {/* Semester Tabs - Unified with Faculty active/archived toggle */}
        <div id="tour-semester-tabs" style={{ display: 'flex', gap: 3, background: 'var(--surface)', borderRadius: 10, padding: 3, border: `1px solid ${G.border}`, flexShrink: 0, maxWidth: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
          {SEMESTERS.map(sem => {
            const isActive = semesterTab === sem
            return (
              <button
                key={sem}
                onClick={() => { setSemesterTab(sem); setSelected(new Set()) }}
                style={{
                  padding: '5px 16px', borderRadius: 7, fontSize: 12, fontWeight: isActive ? 700 : 500,
                  background: isActive ? G.meadow : 'transparent',
                  color: isActive ? '#fff' : G.muted,
                  border: isActive ? 'none' : '1px solid transparent',
                  cursor: 'pointer', transition: 'all 0.15s', fontFamily: "'Inter',sans-serif",
                  boxShadow: isActive ? '0 2px 8px rgba(0,0,0,0.28)' : 'none',
                  display: 'flex', alignItems: 'center', gap: 6
                }}
              >
                {SEM_SHORT[sem]}
                <span className="cp-sem-count" style={{
                  background: 'none',
                  color: isActive ? 'rgba(255,255,255,0.85)' : G.muted2
                }}>
                  {loading ? '…' : semesterCounts[sem] || 0}
                </span>
              </button>
            )
          })}
        </div>

        <div id="tour-header-actions" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
          <ReadinessInfoBadge
            label="About course setup"
            title="Course catalog terms"
            items={[
              { key: 'blocks', label: 'Blocks', text: 'Number of sections (A, B, C…) scheduled for each course.' },
              { key: 'online', label: 'No physical room (Online)', text: 'Practicum/OJT courses scheduled online without consuming Lecture or Lab rooms.' },
              { key: 'minor', label: 'Minor prefixes', text: 'External-department courses (e.g. GEC, PE, NSTP) handled separately from home-department auto-assignment.' },
            ]}
          />
          <button id="tour-block-config-btn" onClick={() => setShowBlockCfg(true)} title="Configure blocks per program-year"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted, cursor: 'pointer', transition: 'all .15s', padding: 0 }}
            onMouseEnter={e => { e.currentTarget.style.background = G.hover; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = G.muted }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
          </button>

          <button type="button" onClick={() => setShowHistory(true)} title="Course change history" aria-label="Course change history"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted, cursor: 'pointer', transition: 'all .15s', padding: 0 }}
            onMouseEnter={e => { e.currentTarget.style.background = G.hover; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = G.muted }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
          </button>

          {/* Export — one button, dropdown for scope (current semester vs. all) */}
          <ExportMenuButton
            onExportCurrent={() => handleExport('current')}
            onExportAll={() => handleExport('all')}
            currentLabel={semesterTab === 'all' ? 'All Semesters (current view)' : semesterTab}
            disabledCurrent={!filtered.length}
            disabledAll={!courses.filter(matchesCommonFilters).length}
          />

          {/* Import */}
          <button onClick={() => setShowImport(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 16px', borderRadius: 10, border: `1px solid ${G.border}`, fontFamily: "'Inter',sans-serif", fontSize: 12.5, fontWeight: 600, cursor: 'pointer', transition: 'all .15s', background: 'var(--surface)', color: G.muted }}
            onMouseEnter={e => { e.currentTarget.style.background = G.hover; e.currentTarget.style.borderColor = G.meadowBorder; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="17 8 12 3 7 8"/>
              <line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
            Upload Courses
          </button>

          <button id="tour-add-course-btn" onClick={() => { setShowAdd(true); setError('') }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 18px', borderRadius: 10, border: 'none', fontFamily: "'Inter',sans-serif", fontSize: 12.5, fontWeight: 600, cursor: 'pointer', transition: 'all .15s', background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, color: '#fff', boxShadow: '0 3px 12px rgba(0,0,0,0.32)' }}
            onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 5px 18px rgba(0,0,0,0.42)'; e.currentTarget.style.transform = 'translateY(-1px)' }}
            onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 3px 12px rgba(0,0,0,0.32)'; e.currentTarget.style.transform = 'none' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Add Course
          </button>
        </div>
      </div>

      {/* ── Stats Bar ── */}
      <div id="tour-stats-bar">
        <StatsBar loading={loading} filtered={filtered} isFiltered={hasFilter} />
      </div>

      {/* ── Search + Toolbar ── */}
      <div id="tour-search-toolbar" style={{ background: 'var(--surface)', borderRadius: 14, border: `1px solid ${G.border}`, padding: '10px 16px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', boxShadow: '0 2px 8px rgba(0,0,0,0.05)' }}>

        {/* Search */}
        <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 180 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input ref={searchRef} placeholder="Search course code or title…" value={search} onChange={e => setSearch(e.target.value)} className="cp-search"
            style={{ width: '100%', paddingLeft: 34, paddingRight: 10, height: 34, borderRadius: 8, border: `1.5px solid ${G.border}`, fontSize: 12.5, fontFamily: "'Inter',sans-serif", background: G.hover, outline: 'none', boxSizing: 'border-box', transition: 'all .15s', color: G.ink }}/>
          {!isMobile && !search && (
            <kbd style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 10.5, fontWeight: 700, color: G.muted2, background: 'var(--surface)', border: `1px solid ${G.border}`, borderRadius: 4, padding: '2px 5px', pointerEvents: 'none', fontFamily: "'Inter',sans-serif" }}>/</kbd>
          )}
        </div>

        <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>

        {/* Filters modal trigger */}
        <button onClick={() => setShowFilters(true)} style={{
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

        {filtered.length > 0 && (
          <>
            <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>
            <div onClick={togAll} style={{ display: 'flex', alignItems: 'center', gap: 7, cursor: 'pointer', fontSize: 12, color: G.muted, fontWeight: 500, userSelect: 'none', whiteSpace: 'nowrap' }}>
              <Checkbox checked={allSel} indeterminate={someSel}/>
              {allSel ? 'Deselect all' : 'Select all'}
            </div>
          </>
        )}

        {hasFilter && (
          <>
            <div style={{ width: 1, height: 20, background: G.border, flexShrink: 0 }}/>
            <button onClick={resetFilters} style={{ fontSize: 11.5, color: 'var(--meadow-text-hover)', background: G.meadowSoft, border: 'none', padding: '4px 11px', borderRadius: 99, cursor: 'pointer', fontWeight: 600, fontFamily: "'Inter',sans-serif", whiteSpace: 'nowrap' }}>
              Clear all
            </button>
          </>
        )}
      </div>

      {/* Active Filter Chips */}
      {activeModalFilterCount > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12, alignItems: 'center' }}>
          <span style={{ fontSize: 10.5, color: G.muted2, fontWeight: 600, marginRight: 2 }}>Active filters:</span>
          {[
            ...progFilter.map(p => ({ label: p, onRemove: () => togProg(p), color: 'var(--meadow-text-hover)' })),
            ...yearFilter.map(y => ({ label: `Year ${y}`, onRemove: () => togYear(y), color: 'var(--meadow-text-hover)' })),
            typeFilter ? { label: typeFilter === 'lab' ? 'Has Laboratory' : 'Lecture Only', onRemove: () => setTypeFilter(''), color: 'var(--meadow-text-hover)' } : null,
          ].filter(Boolean).map((chip, i) => (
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
      )}

      {/* Bulk Action Bar */}
      {selCount > 0 && (
        <div style={{ background: `linear-gradient(135deg,${G.meadowDeep},${G.inkMid})`, borderRadius: 12, padding: '10px 18px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 12, boxShadow: '0 6px 20px rgba(0,0,0,0.28)', animation: 'slideIn 0.18s ease' }}>
          <div style={{ width: 28, height: 28, borderRadius: 8, background: 'rgba(255,255,255,0.14)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
          </div>
          <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', flex: 1 }}>{selCount} course{selCount !== 1 ? 's' : ''} selected</span>
          <button onClick={() => setSelected(new Set())} style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: 'rgba(255,255,255,0.85)', fontSize: 12, padding: '5px 14px', borderRadius: 8, cursor: 'pointer', fontFamily: "'Inter',sans-serif" }}>Deselect all</button>
          <button onClick={handleBulkDelete} disabled={deleting} style={{ background: '#EF4444', border: 'none', color: '#fff', fontSize: 12, fontWeight: 600, padding: '5px 15px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontFamily: "'Inter',sans-serif", opacity: deleting ? 0.7 : 1 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
            Delete {selCount}
          </button>
        </div>
      )}

      {/* ── Content (List view only) ── */}
      {loading ? (
        <div style={{ background: 'var(--surface)', borderRadius: 12, border: `1.5px solid ${G.border}`, overflow: 'hidden' }}>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 20px', borderBottom: i < 7 ? `1px solid ${G.borderLight}` : 'none' }}>
              <Skel w={20} h={20} r={4} />
              <Skel w={80} h={16} r={4} />
              <Skel w="30%" h={16} r={4} />
              <Skel w={64} h={16} r={4} />
              <Skel w={48} h={16} r={4} />
              <Skel w={48} h={16} r={4} style={{ marginLeft: 'auto' }} />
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
            {courses.length === 0 ? 'No courses available' : 'No matches found'}
          </div>
          <div style={{ fontSize: 12.5, color: G.muted2, marginBottom: hasFilter ? 14 : 0 }}>
            {courses.length === 0 ? 'Add your first course or upload from Excel to get started.' : 'Try adjusting your search or clearing your filters.'}
          </div>
          {hasFilter && (
            <button onClick={resetFilters} style={{ padding: '8px 18px', borderRadius: 9, border: 'none', background: G.meadow, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif" }}>
              Clear all filters
            </button>
          )}
        </div>
      ) : isMobile ? (
        <div id="tour-courses-table-anchor" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div id="tour-courses-table" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {filtered.map(c => {
              const isSel = selected.has(c.id)
              const pc = progColor(c.program)
              const issue = courseIssue(c)
              return (
                <div
                  key={c.id}
                  onClick={() => { if (selectionMode) togOne(c.id); else { setEditTarget(c); setError('') } }}
                  style={{
                    background: isSel ? G.meadowSoft : 'var(--surface)',
                    border: `1.5px solid ${isSel ? G.meadow : G.border}`,
                    borderRadius: 12, padding: '12px 14px',
                    display: 'flex', flexDirection: 'column', gap: 8,
                    boxShadow: '0 1px 4px rgba(0,0,0,0.04)', cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                      <span onClick={e => { e.stopPropagation(); togOne(c.id) }} style={{ display: 'inline-flex', padding: 2 }}>
                        <Checkbox checked={isSel} />
                      </span>
                      <span style={{ padding: '3px 8px', background: G.hover, color: G.ink, borderRadius: 6, fontSize: 12.5, fontWeight: 800, border: `1px solid ${G.border}` }}>
                        {c.courseCode}
                      </span>
                      <span style={{ padding: '3px 8px', borderRadius: 6, fontSize: 11.5, fontWeight: 700, background: pc.bg, color: pc.color }}>
                        {c.program}
                      </span>
                      {issue && (
                        <span title={issue} style={{ color: '#F59E0B', display: 'inline-flex' }}><WarnIcon size={14} /></span>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0 }} onClick={e => e.stopPropagation()}>
                      <button
                        aria-label={`Edit ${c.courseCode}`}
                        onClick={() => { setEditTarget(c); setError('') }}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 8, background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, color: 'var(--meadow-text-hover)', cursor: 'pointer', padding: 0 }}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      </button>
                      <button
                        aria-label={`Delete ${c.courseCode}`}
                        onClick={() => handleDelete(c.courseCode, c.program)}
                        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 34, height: 34, borderRadius: 8, background: 'rgba(220, 38, 38, 0.1)', border: '1px solid #FFCCCC', color: '#EF4444', cursor: 'pointer', padding: 0 }}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: G.ink, lineHeight: 1.35 }}>
                    {c.title}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 11.5, color: G.muted2 }}>
                    <span>{YEAR_SHORT[c.yearLevel]} Year</span>
                    <span>·</span>
                    <span><strong style={{ color: G.ink }}>{c.blocks}</strong> {c.blocks === 1 ? 'section' : 'sections'}</span>
                    <span>·</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <strong style={{ color: G.ink }}>{(c.unitsLecture||0)+(c.unitsLab||0)} units</strong>
                      <span style={{ padding: '1px 5px', borderRadius: 4, fontSize: 10.5, fontWeight: 700, background: G.meadowSoft, color: 'var(--meadow-text)' }}>{c.unitsLecture}L</span>
                      <span style={{ padding: '1px 5px', borderRadius: 4, fontSize: 10.5, fontWeight: 700, background: 'rgba(59, 130, 246, 0.1)', color: '#38BDF8' }}>{c.unitsLab}Lab</span>
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div id="tour-courses-table-anchor" style={{ background: 'var(--surface)', borderRadius: 12, border: `1.5px solid ${G.border}`, overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}>
          <table id="tour-courses-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: G.hover, borderBottom: `1.5px solid ${G.border}` }}>
                <th style={{ width: 40, padding: '10px 14px', textAlign: 'center' }}><div onClick={togAll} style={{ cursor: 'pointer', display: 'inline-flex' }}><Checkbox checked={allSel} indeterminate={someSel}/></div></th>
                <SortTh label="Code"             field="code"     sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortTh label="Course Title"     field="title"    sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortTh label="Program"          field="program"  sortBy={sortBy} sortDir={sortDir} onSort={handleSort} />
                <SortTh label="Year"             field="year"     sortBy={sortBy} sortDir={sortDir} onSort={handleSort} center />
                <SortTh label="Sections"         field="sections" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} center />
                <SortTh
                  label={(
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      Units
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, textTransform: 'none', letterSpacing: 0, color: G.muted2 }}>
                        <span style={{ width: 6, height: 6, borderRadius: '2px', background: G.meadow, display: 'inline-block' }} />Lec
                        <span style={{ width: 6, height: 6, borderRadius: '2px', background: '#38BDF8', display: 'inline-block', marginLeft: 4 }} />Lab
                      </span>
                    </span>
                  )}
                  field="units" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} center
                />
                <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, color: G.muted2, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.7px', whiteSpace: 'nowrap' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c, i) => {
                const isSel = selected.has(c.id)
                const pc = progColor(c.program)
                const issue = courseIssue(c)
                return (
                  <tr key={c.id} className="cp-tr-hover" onClick={() => { if(selectionMode) togOne(c.id); else { setEditTarget(c); setError('') } }}
                    style={{ borderBottom: i < filtered.length - 1 ? `1px solid ${G.borderLight}` : 'none', background: isSel ? G.meadowSoft : 'transparent', cursor: 'pointer', transition: 'background .1s' }}>
                    <td style={{ padding: '10px 14px', textAlign: 'center' }} onClick={e => { e.stopPropagation(); togOne(c.id) }}><Checkbox checked={isSel}/></td>
                    <td style={{ padding: '10px 14px' }}>
                      <span style={{ display: 'inline-block', padding: '3px 8px', background: G.hover, color: G.ink, borderRadius: 6, fontSize: 12, fontWeight: 700, border: `1.5px solid ${G.border}` }}>{c.courseCode}</span>
                    </td>
                    <td style={{ padding: '10px 14px', fontWeight: 600, color: G.ink, fontSize: 13 }}>
                      <span className="cp-row-flag">
                        {c.title}
                        {isCourseOnline(c) && (
                          <span
                            title="Doesn't need a physical room (scheduled as Online)"
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: 'rgba(14,165,233,0.12)',
                              color: '#0369a1',
                              border: '1px solid rgba(14,165,233,0.3)',
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            Online
                          </span>
                        )}
                        {!isCourseOnline(c) && onlineSuggestionReason(c) && (
                          <span
                            title={onlineSuggestionReason(c)}
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: 'rgba(245,158,11,0.12)',
                              color: '#b45309',
                              border: '1px solid rgba(245,158,11,0.32)',
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            Online?
                          </span>
                        )}
                        {issue && (
                          <span title={issue} style={{ color: '#F59E0B', display: 'inline-flex', flexShrink: 0 }}><WarnIcon size={14} /></span>
                        )}
                      </span>
                    </td>
                    <td style={{ padding: '10px 14px' }}><span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 6, fontSize: 12, fontWeight: 700, background: pc.bg, color: pc.color }}>{c.program}</span></td>
                    <td style={{ padding: '10px 14px', textAlign: 'center', color: G.muted2, fontSize: 12 }}>{YEAR_SHORT[c.yearLevel]} Year</td>
                    <td style={{ padding: '10px 14px', textAlign: 'center', color: G.ink, fontWeight: 500, fontSize: 12 }}>{c.blocks}</td>
                    <td style={{ padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 700, color: G.ink, fontSize: 13 }}>{(c.unitsLecture||0)+(c.unitsLab||0)}</span>
                        <span style={{ display: 'inline-flex', minWidth: 22, justifyContent: 'center', padding: '2px 5px', borderRadius: 4, fontSize: 10.5, fontWeight: 700, background: G.meadowSoft, color: 'var(--meadow-text)' }} title="Lecture units">{c.unitsLecture}</span>
                        <span style={{ display: 'inline-flex', minWidth: 22, justifyContent: 'center', padding: '2px 5px', borderRadius: 4, fontSize: 10.5, fontWeight: 700, background: 'rgba(59, 130, 246, 0.1)', color: '#38BDF8' }} title="Lab units">{c.unitsLab}</span>
                      </div>
                    </td>
                    <td style={{ padding: '10px 14px', textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 4, justifyContent: 'flex-end' }}>
                        <button title="Edit course" onClick={() => { setEditTarget(c); setError('') }}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, color: 'var(--meadow-text-hover)', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                          onMouseEnter={e => { e.currentTarget.style.background = G.meadow; e.currentTarget.style.color = '#fff' }}
                          onMouseLeave={e => { e.currentTarget.style.background = G.meadowSoft; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                        </button>
                        <button title="Delete course" onClick={() => handleDelete(c.courseCode, c.program)}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 26, height: 26, borderRadius: 7, background: 'rgba(220, 38, 38, 0.1)', border: '1px solid #FFCCCC', color: '#EF4444', cursor: 'pointer', padding: 0, transition: 'all .14s' }}
                          onMouseEnter={e => { e.currentTarget.style.background = '#EF4444'; e.currentTarget.style.color = '#fff' }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)'; e.currentTarget.style.color = '#EF4444' }}>
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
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

      {/* ── Modals ── */}
      {showFilters && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'var(--backdrop)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }} onClick={() => setShowFilters(false)}>
          <div style={{ background: 'var(--surface)', borderRadius: 20, width: '100%', maxWidth: 500, maxHeight: '90dvh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 64px rgba(15,23,42,0.24)', overflow: 'hidden' }} onClick={e => e.stopPropagation()}>
            <div style={{ padding: '20px 24px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface)' }}>
              <div><div style={{ fontSize: 16, fontWeight: 700, color: G.ink, fontFamily: "'Inter',sans-serif" }}>Filter Courses</div></div>
              <button onClick={() => setShowFilters(false)} style={{ width: 32, height: 32, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0, transition: 'all .15s' }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'; e.currentTarget.style.color = '#EF4444' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 24 }}>
              <div>
                <SectionLabel label="Program" count={progFilter.length} onClear={() => setProgFilter([])} />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {programs.map(p => <FilterPill key={p} label={p} active={progFilter.includes(p)} onClick={() => togProg(p)} />)}
                </div>
              </div>
              <div>
                <SectionLabel label="Year Level" count={yearFilter.length} onClear={() => setYearFilter([])} />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {YEAR_OPTS.map(y => <FilterPill key={y} label={`${YEAR_SHORT[y]} Year`} active={yearFilter.includes(y)} onClick={() => togYear(y)} />)}
                </div>
              </div>
              <div>
                <SectionLabel label="Course Type" count={typeFilter ? 1 : 0} onClear={() => setTypeFilter('')} />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <FilterPill label="Any" active={typeFilter === ''} onClick={() => setTypeFilter('')} />
                  <FilterPill label="Lecture Only" active={typeFilter === 'lec'} onClick={() => setTypeFilter('lec')} icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>} />
                  <FilterPill label="Has Laboratory" active={typeFilter === 'lab'} onClick={() => setTypeFilter('lab')} icon={<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M9 2v2"/><path d="M15 2v2"/><path d="M9 22v-4h6v4"/><path d="M16 6h-8"/><path d="M8 6h.01"/><path d="M16 10h.01"/><path d="M8 10h.01"/></svg>} />
                </div>
              </div>
            </div>
            <div style={{ padding: '16px 24px', borderTop: `1px solid ${G.border}`, display: 'flex', justifyContent: 'space-between', background: 'var(--bg)' }}>
              <span style={{ fontSize: 12.5, color: G.muted2, fontWeight: 500, alignSelf: 'center' }}>{filtered.length} matches</span>
              <div style={{ display: 'flex', gap: 10 }}>
                <button onClick={resetFilters} style={{ padding: '8px 18px', borderRadius: 10, border: `1.5px solid ${G.border}`, background: 'var(--surface)', color: G.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", transition: 'all .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.05)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'; e.currentTarget.style.color = '#EF4444' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
                  Reset
                </button>
                <button onClick={() => setShowFilters(false)} style={{ padding: '8px 22px', borderRadius: 10, border: 'none', background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", boxShadow: '0 4px 14px rgba(0,0,0,0.3)', transition: 'all .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,0.4)' }}
                  onMouseLeave={e => { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,0,0,0.3)' }}>
                  Apply
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAdd && <CourseModal mode="add" initial={{...EMPTY, semester: semesterTab}} onSave={handleAdd} onClose={()=>{setShowAdd(false);setError('')}} saving={saving} error={error} />}
      {editTarget && <CourseModal mode="edit" initial={{...editTarget,yearLevel:String(editTarget.yearLevel), semester:editTarget.semester||'1st Semester'}} onSave={handleEdit} onClose={()=>{setEditTarget(null);setError('')}} saving={saving} error={error} />}

      {showImport && (
        <ImportCoursesModal
          onClose={()=>setShowImport(false)}
          onImported={()=>{ load(); setShowImport(false); toast('Courses imported successfully', 'success') }}
        />
      )}

      {showBlockCfg && (
        <BlockConfigModal semester={semesterTab} onClose={() => setShowBlockCfg(false)} onApplied={() => load()} />
      )}

      {pendingDelete && (
        <DeleteConfirmModal name={pendingDelete.name} count={pendingDelete.bulk ? pendingDelete.count : 1} deleting={deleting} onConfirm={handleConfirmDelete} onCancel={() => { if (!deleting) setPendingDelete(null) }} />
      )}

      <ActivityHistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        role="dean"
        category="courses"
        title="Course Change History"
        subtitle="Track course code renames, unit/block updates, preferred room changes, deletions, and imports."
        emptyMessage="No course changes recorded yet."
      />

      <ToastContainer toasts={toasts} />
    </div>
  )
}