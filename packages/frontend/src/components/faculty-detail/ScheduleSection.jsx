import { useEffect, useState, useMemo } from 'react'
import { useScheduleStore } from '../../store/scheduleStore'
import { listSaved, loadSaved, getCourses } from '../../services/api'
import { exportScheduleToExcel } from '../../utils/exportScheduleToExcel'
import { exportScheduleToICS } from '../../utils/exportScheduleToICS'
import { exportFacultyLoadToPDF, mergeAndSortEvents } from '../../utils/exportFacultyLoadToPDF'
import FacultyEventsTable from './FacultyEventsTable'
import { getEffectiveMaxUnits, sumDeload } from './fdShared'
import { useSchedulingPolicy } from '../../hooks/useSchedulingPolicy'
import { getWorkloadRules, fmtWindowCompact, fmtWindowFull } from '../../utils/workloadRules'

/* ── Regular load vs excess (full-time) ─────────────────────────────────────────
   Excess = teaching units above the regular cap (cap minus deloading), whatever
   time they are at. Which classes carry it doesn't matter for the totals, so we
   pick classes outside the standard working window first (latest first). ────── */
const round2 = n => Math.round(n * 100) / 100

function getEventMinutes(ev) {
  const src = String(ev.period || ev.timeSlot || ev.time || '')
  const m = src.match(/(\d+):(\d+)\s*(AM|PM)?\s*-\s*(\d+):(\d+)\s*(AM|PM)?/i)
  if (!m) return null
  const to24 = (h, min, ap) => {
    ap = (ap || '').toUpperCase()
    if (ap === 'PM' && h !== 12) h += 12
    if (ap === 'AM' && h === 12) h = 0
    return h * 60 + min
  }
  const ap2 = (m[6] || '').toUpperCase()
  let ap1 = (m[3] || '').toUpperCase()
  const end = to24(parseInt(m[4]), parseInt(m[5]), ap2)
  if (!ap1 && ap2) {   // "1:00 - 2:30 PM": borrow AM/PM from the second time
    ap1 = ap2
    if (to24(parseInt(m[1]), parseInt(m[2]), ap1) > end) ap1 = ap2 === 'PM' ? 'AM' : 'PM'
  }
  return { start: to24(parseInt(m[1]), parseInt(m[2]), ap1), end }
}

// 0 = fully outside regular window, 1 = crosses boundary, 2 = fully inside (or unknown)
function windowRank(ev, regStartMin, regEndMin) {
  const t = getEventMinutes(ev)
  if (!t) return 2
  const wl = regStartMin == null || regEndMin == null ? getWorkloadRules() : null
  const rs = regStartMin ?? wl.regularStart * 60
  const re = regEndMin ?? wl.regularEnd * 60
  if (t.end <= rs || t.start >= re) return 0
  if (t.start < rs || t.end > re) return 1
  return 2
}

// Same "one physical class" key used for the unit totals (merged blocks count once)
function eventKey(ev) {
  const room = (ev.room||'').trim()
  if (!room || room.toUpperCase() === 'TBA') return null
  const ts   = (ev.timeSlot||ev.time||ev.period||'').trim()
  const code = (ev.courseCode||ev.course_code||ev.subject||ev.course||'').trim()
  const day  = (ev.day||'').trim()
  return `${day}|${room}|${ts}|${code}`
}

export default function ScheduleSection({ facultyName, faculty, initialSchedule, onUnitsLoaded, onAssignmentsLoaded, onExcessSplitLoaded }) {
  const { workload }     = useSchedulingPolicy()
  const insideAllow      = workload.fullTimeInsideExcess
  const regStartMin      = workload.regularStart * 60
  const regEndMin        = workload.regularEnd * 60
  const winCompact       = fmtWindowCompact(workload.regularStart, workload.regularEnd)
  const winFull          = fmtWindowFull(workload.regularStart, workload.regularEnd)
  const storeEvents      = useScheduleStore(s => s.events)
  const scheduleName     = useScheduleStore(s => s.scheduleName)
  const storeAcademicYear = useScheduleStore(s => s.academicYear)
  const storeSemester     = useScheduleStore(s => s.semester)

  const [scheduleNames,    setScheduleNames]    = useState([])
  // Opens on whatever schedule was picked on the faculty list page, if any.
  // This is only the INITIAL value — changing the dropdown below only ever
  // touches this component's own state, so it never leaks back to the list
  // page or to any other faculty's page.
  // NOTE: relies on the parent giving this component a fresh `key` whenever
  // `initialSchedule` should change (different faculty, or a new pick made on
  // the faculty list page) — see FacultyDetailPage.jsx. useState's initial
  // value only runs once per mount, so without that key this would get stuck
  // on the very first `initialSchedule` it ever saw.
  const [selectedSchedule, setSelectedSchedule] = useState(initialSchedule || '__current__')
  const [allEvents,        setAllEvents]        = useState([])
  const [scheduleMeta,     setScheduleMeta]     = useState({ academicYear: '', semester: '' })
  const [listLoading,      setListLoading]      = useState(true)
  const [eventsLoading,    setEventsLoading]    = useState(false)
  const [fetchError,       setFetchError]       = useState(false)
  const [exporting,        setExporting]        = useState(false)
  const [exportingIcs,     setExportingIcs]      = useState(false)
  const [exportingPdf,     setExportingPdf]      = useState(false)
  const [showExportMenu,   setShowExportMenu]    = useState(false)
  const [separateExcess,   setSeparateExcess]    = useState(false) // false = one list; true = regular load, then excess underneath

  useEffect(() => {
    listSaved()
      .then(res => {
        const list = Array.isArray(res) ? res : []
        // listSaved() returns schedule objects ({id, name, ...}), not plain name strings
        const names = list.map(item => (typeof item === 'string' ? item : item?.name)).filter(Boolean)
        setScheduleNames(names)
      })
      .catch(() => setFetchError(true))
      .finally(() => setListLoading(false))
  }, [])

  useEffect(() => {
    if (!selectedSchedule) return
    if (selectedSchedule === '__current__') {
      const raw = storeEvents || []
      setAllEvents(facultyName ? raw.filter(e => (e.faculty||'').toLowerCase() === facultyName.toLowerCase()) : raw)
      setScheduleMeta({ academicYear: storeAcademicYear || '', semester: storeSemester || '' })
      setEventsLoading(false)
      return
    }
    setEventsLoading(true); setFetchError(false)
    loadSaved(selectedSchedule)
      .then(data => {
        const raw = Array.isArray(data.schedule) ? data.schedule : (Array.isArray(data.events) ? data.events : [])
        setAllEvents(facultyName ? raw.filter(e => (e.faculty||'').toLowerCase() === facultyName.toLowerCase()) : raw)
        setScheduleMeta({ academicYear: data.academicYear || data.academic_year || '', semester: data.semester || '' })
      })
      .catch(() => setFetchError(true))
      .finally(() => setEventsLoading(false))
  }, [selectedSchedule, facultyName, storeEvents, storeAcademicYear, storeSemester])

  function computeUnits(ev) {
    let hours = 0;
    if (ev.period) {
      const m = ev.period.match(/(\d+):(\d+)\s*(AM|PM)?\s*-\s*(\d+):(\d+)\s*(AM|PM)?/i)
      if (m) {
        let h1 = parseInt(m[1]), m1 = parseInt(m[2]), ap1 = (m[3]||'').toUpperCase()
        let h2 = parseInt(m[4]), m2 = parseInt(m[5]), ap2 = (m[6]||'').toUpperCase()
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

  const mergedAllEvents = useMemo(() => mergeAndSortEvents(allEvents), [allEvents])

  // One row per event; merged-block duplicates count 0 (same de-dupe as before).
  const loadRows = useMemo(() => {
    const seen = new Set()
    return mergedAllEvents.map(ev => {
      const key = eventKey(ev)
      let counted = true
      if (key) { if (seen.has(key)) counted = false; else seen.add(key) }
      const u = counted ? computeUnits(ev) : 0
      return { ev, key, counted, units: typeof u === 'number' ? u : 0 }
    })
  }, [mergedAllEvents])

  const { totalUnits, physicalClassCount } = useMemo(() => ({
    totalUnits: round2(loadRows.reduce((n, r) => n + r.units, 0)),
    physicalClassCount: loadRows.filter(r => r.counted).length,
  }), [loadRows])

  // Preps = unique course TITLES (CS101 and ITE101 both "Programming 1" = 1 prep).
  const [titleByCode, setTitleByCode] = useState({})
  useEffect(() => {
    getCourses().then(list => {
      const m = {}
      ;(list || []).forEach(c => {
        const k = (c.courseCode || '').trim().toLowerCase()
        if (k && c.title) m[k] = c.title.trim().toLowerCase().replace(/\s+/g, ' ')
      })
      setTitleByCode(m)
    }).catch(() => {})
  }, [])

  const distinctCourseCount = useMemo(() => {
    const preps = new Set()
    mergedAllEvents.forEach(e => {
      const c = (e.courseCode||e.course_code||e.subject||e.course||'').trim().toLowerCase()
      if (c) preps.add(titleByCode[c] || c)
    })
    return preps.size > 0 ? preps.size : mergedAllEvents.length
  }, [mergedAllEvents, titleByCode])

  /* ── Regular load vs excess (full-time only; part-time has no 8-5 rule) ──── */
  const canSplitLoad  = !!faculty && faculty.status !== 'part-time'
  const regularCap    = getEffectiveMaxUnits(faculty?.status || 'full-time', distinctCourseCount)
  const deloadUnits   = sumDeload(faculty?.deloading)
  const teachRegular  = Math.max(0, regularCap - deloadUnits)
  const excessTarget  = canSplitLoad ? round2(Math.max(0, totalUnits - teachRegular)) : 0

  const split = useMemo(() => {
    const take = new Array(loadRows.length).fill(0)
    const order = loadRows.map((_, i) => i).filter(i => loadRows[i].counted && loadRows[i].units > 0)
    order.sort((a, b) => {
      const ra = windowRank(loadRows[a].ev, regStartMin, regEndMin), rb = windowRank(loadRows[b].ev, regStartMin, regEndMin)
      if (ra !== rb) return ra - rb
      return (getEventMinutes(loadRows[b].ev)?.start ?? -1) - (getEventMinutes(loadRows[a].ev)?.start ?? -1)
    })
    let remaining = excessTarget
    for (const i of order) {
      if (remaining <= 1e-9) break
      take[i] = Math.min(loadRows[i].units, remaining)
      remaining -= take[i]
    }
    const frac = new Map(), fracByKey = new Map()
    const regularEvents = [], excessEvents = []
    const excessOutsideEvents = [], excessInsideEvents = []
    let eOutCount = 0, eInCount = 0
    let rUnits = 0, eUnits = 0, rCount = 0, eCount = 0
    let eOutside = 0, eInside = 0
    loadRows.forEach((r, i) => {
      let f = r.counted ? (r.units > 0 ? take[i] / r.units : 0) : (fracByKey.get(r.key) ?? 0)
      if (f < 1e-9) f = 0; if (f > 1 - 1e-9) f = 1
      frac.set(r.ev, f)
      if (r.counted && r.key) fracByKey.set(r.key, f)
      if (f < 1) regularEvents.push(r.ev)
      if (f > 0) {
        excessEvents.push(r.ev)
        const out = windowRank(r.ev, regStartMin, regEndMin) === 0
        ;(out ? excessOutsideEvents : excessInsideEvents).push(r.ev)
        if (r.counted) { if (out) eOutCount++; else eInCount++ }
      }
      eUnits += r.units * f; rUnits += r.units * (1 - f)
      if (f > 0) { if (windowRank(r.ev, regStartMin, regEndMin) === 0) eOutside += r.units * f; else eInside += r.units * f }
      if (r.counted) { if (f > 0) eCount++; if (f < 1) rCount++ }
    })
    return {
      frac, fracByKey, regularEvents, excessEvents, excessOutsideEvents, excessInsideEvents,
      excessOutsideCount: eOutCount, excessInsideCount: eInCount,
      regularStats: { units: round2(rUnits), count: rCount },
      excessStats:  { units: round2(eUnits), count: eCount },
      excessOutside: round2(eOutside),
      excessInside:  round2(eInside),
    }
  }, [loadRows, excessTarget, regStartMin, regEndMin])

  // Toggle only applies to full-time faculty that actually have excess
  const showSplit = canSplitLoad && excessTarget > 0 && separateExcess
  // Per-part units: a class that carries part of the excess shows its regular part in
  // the regular table and its excess part in the excess table.
  const partComputeUnits = isExcess => (ev => {
    const base = computeUnits(ev)
    if (typeof base !== 'number') return base
    const k = eventKey(ev)
    const f = split.frac.get(ev) ?? (k ? split.fracByKey.get(k) : undefined) ?? 0
    return round2(base * (isExcess ? f : 1 - f))
  })
  const regularComputeUnits = useMemo(() => partComputeUnits(false), [split])
  const excessComputeUnits  = useMemo(() => partComputeUnits(true),  [split])

  useEffect(() => { onUnitsLoaded?.(totalUnits) },            [totalUnits])
  useEffect(() => { onAssignmentsLoaded?.(distinctCourseCount) }, [distinctCourseCount])
  // Tell the parent how the excess splits so the Unit Load card can show it
  useEffect(() => {
    onExcessSplitLoaded?.({ excess: excessTarget, inside: split.excessInside, outside: split.excessOutside })
  }, [excessTarget, split.excessInside, split.excessOutside])

  /* ── Export ─────────────────────────────────────────────────────────────── */
  async function handleExport(eventsToExport) {
    if (!eventsToExport?.length || exporting) return
    setExporting(true)
    try {
      const schedLabel = selectedSchedule === '__current__'
        ? (scheduleName || 'current')
        : selectedSchedule
      const safeName   = (facultyName || 'Faculty').replace(/[^a-zA-Z0-9\s-]/g, '').trim()
      await exportScheduleToExcel(eventsToExport, `${safeName} - ${schedLabel}`)
    } finally {
      setExporting(false)
    }
  }

  /* ── Calendar export (.ics) — for import into Google/Outlook/Apple Calendar ── */
  async function handleExportIcs(eventsToExport) {
    if (!eventsToExport?.length || exportingIcs) return
    setExportingIcs(true)
    try {
      const schedLabel = selectedSchedule === '__current__'
        ? (scheduleName || 'current')
        : selectedSchedule
      const safeName   = (facultyName || 'Faculty').replace(/[^a-zA-Z0-9\s-]/g, '').trim()
      await exportScheduleToICS(eventsToExport, `${safeName} - ${schedLabel}`)
    } finally {
      setExportingIcs(false)
    }
  }

  /* ── PDF export — Individual Faculty Load and Schedule form ─────────────── */
  async function handleExportPdf(eventsToExport) {
    if (!eventsToExport?.length || exportingPdf || !faculty) return
    setExportingPdf(true)
    try {
      const schedLabel = selectedSchedule === '__current__'
        ? (scheduleName || 'current')
        : selectedSchedule
      await exportFacultyLoadToPDF(eventsToExport, faculty, { name: schedLabel, ...scheduleMeta }, computeUnits)
    } finally {
      setExportingPdf(false)
    }
  }

  const loading  = listLoading || eventsLoading
  const classLbl = physicalClassCount === 1 ? '1 Class' : `${physicalClassCount} Classes`

  /* ── Export icon SVG ─────────────────────────────────────────────────────── */
  const ExportIcon = ({ spinning }) => spinning
    ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ animation: 'spin 0.8s linear infinite', flexShrink: 0 }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
    : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>

  const CalendarIcon = ({ spinning }) => spinning
    ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ animation: 'spin 0.8s linear infinite', flexShrink: 0 }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
    : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="14" x2="12" y2="18"/><line x1="10" y1="16" x2="14" y2="16"/></svg>

  const PdfIcon = ({ spinning }) => spinning
    ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ animation: 'spin 0.8s linear infinite', flexShrink: 0 }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
    : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/><line x1="9" y1="11" x2="12" y2="11"/></svg>

  return (
    <div style={{ 
      background: 'var(--surface)', 
      borderRadius: '16px', 
      border: '1px solid var(--border)', 
      boxShadow: '0 4px 20px rgba(0,0,0,0.06)',
      overflow: 'hidden',
      fontFamily: "'Inter', sans-serif"
    }}>
      <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>

      {/* Header */}
      <div id="tour-fac-schedule-header" style={{ 
        padding: '12px 14px', 
        borderBottom: '1.5px solid var(--meadow-border)', 
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px 12px',
        background: 'var(--meadow-soft)'
      }}>
        {/* Left: title + stats */}
        <div style={{ flex: '1 1 110px', minWidth: 110 }}>
          <h2 style={{ fontSize:13.5, fontWeight:700, color: 'var(--ink)', margin:0, fontFamily:"'Sora',sans-serif", whiteSpace:'nowrap' }}>Schedule</h2>
          {!loading && !fetchError && selectedSchedule && mergedAllEvents.length > 0 && (
            <div style={{ display:'flex', alignItems:'center', flexWrap:'wrap', gap:'4px 8px', marginTop:2 }}>
              <span style={{ fontSize:11, color: 'var(--muted)', fontWeight:500 }}>
                <strong style={{ color: 'var(--meadow-text)' }}>{physicalClassCount}</strong> {physicalClassCount === 1 ? 'class' : 'classes'}
              </span>
              {totalUnits > 0 && (
                <>
                  <span style={{ width:3, height:3, borderRadius:'50%', background:'var(--meadow-border)', display:'inline-block' }}/>
                  <span style={{ fontSize:11, color: 'var(--muted)', fontWeight:500 }}>
                    <strong style={{ color: 'var(--meadow-text)' }}>{totalUnits}</strong> units
                  </span>
                </>
              )}
              {canSplitLoad && excessTarget > 0 && (
                <>
                  <span style={{ width:3, height:3, borderRadius:'50%', background:'var(--meadow-border)', display:'inline-block' }}/>
                  <span style={{ fontSize:11, fontWeight:700, color:'#B45309' }}>
                    {excessTarget} excess · {split.excessOutside} outside {winCompact} · <span style={{ color: split.excessInside > insideAllow ? '#DC2626' : '#B45309' }}>{split.excessInside} inside</span>
                  </span>
                </>
              )}
            </div>
          )}
        </div>
        
        {/* Right: schedule selector + export button */}
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, flex: '1 1 200px', maxWidth: '100%', justifyContent: 'flex-end' }}>

          {/* Schedule dropdown */}
          <div style={{ position: 'relative', flex: '1 1 150px', minWidth: 0, maxWidth: '100%' }}>
            <select 
              value={selectedSchedule} 
              onChange={e => setSelectedSchedule(e.target.value)} 
              style={{ 
                appearance: 'none',
                width: '100%', maxWidth: '100%', boxSizing: 'border-box',
                textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap',
                padding: '7px 30px 7px 11px', 
                borderRadius: '8px', 
                border: '1.5px solid var(--border)', 
                fontSize: 12, fontWeight: 600,
                background: 'var(--surface)', color: 'var(--ink)', 
                cursor: 'pointer', outline: 'none',
                fontFamily: "'Inter', sans-serif",
                transition: 'all 0.2s'
              }}
              onFocus={e => e.target.style.borderColor='var(--meadow)'}
              onBlur={e => e.target.style.borderColor='var(--border)'}
            >
              <option value="__current__">{scheduleName ? `Current · ${scheduleName}` : 'Current Schedule'}</option>
              {scheduleNames.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
            <div style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--meadow-text)' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </div>
          </div>

          {/* Export Dropdown */}
          {!loading && mergedAllEvents.length > 0 && (
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => setShowExportMenu(!showExportMenu)}
                onBlur={() => setTimeout(() => setShowExportMenu(false), 150)}
                disabled={exporting || exportingIcs || exportingPdf}
                title={`Export options`}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '7px 11px', borderRadius: '8px', whiteSpace: 'nowrap', flexShrink: 0,
                  border: '1.5px solid var(--border)',
                  background: (exporting || exportingIcs || exportingPdf) ? 'var(--hover)' : (showExportMenu ? 'var(--meadow-soft)' : 'var(--surface)'),
                  color: (exporting || exportingIcs || exportingPdf) ? 'var(--muted)' : 'var(--meadow)',
                  fontSize: 12, fontWeight: 600,
                  cursor: (exporting || exportingIcs || exportingPdf) ? 'default' : 'pointer',
                  fontFamily: "'Inter', sans-serif",
                  transition: 'all 0.2s',
                  borderColor: showExportMenu ? 'var(--meadow)' : 'var(--border)'
                }}
                onMouseEnter={e => { if (!(exporting || exportingIcs || exportingPdf)) { e.currentTarget.style.background = 'var(--meadow-soft)'; e.currentTarget.style.borderColor='var(--meadow)' } }}
                onMouseLeave={e => { if (!(exporting || exportingIcs || exportingPdf)) { e.currentTarget.style.background = showExportMenu ? 'var(--meadow-soft)' : 'var(--surface)'; e.currentTarget.style.borderColor = showExportMenu ? 'var(--meadow)' : 'var(--border)' } }}
              >
                <ExportIcon spinning={exporting || exportingIcs || exportingPdf} />
                {(exporting || exportingIcs || exportingPdf) ? 'Exporting…' : 'Export'}
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 2, transform: showExportMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}><polyline points="6 9 12 15 18 9"/></svg>
              </button>

              {showExportMenu && (
                <div style={{
                  position: 'absolute', top: '100%', right: 0, marginTop: 4,
                  background: 'var(--surface)', border: '1px solid var(--border)',
                  borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                  zIndex: 50, minWidth: 160, overflow: 'hidden',
                  display: 'flex', flexDirection: 'column'
                }}>
                  <button
                    onClick={() => { setShowExportMenu(false); handleExport(mergedAllEvents) }}
                    style={{ padding: '10px 14px', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: 12, color: 'var(--ink)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--hover)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  ><ExportIcon spinning={false} /> Export XLSX</button>
                  
                  <button
                    onClick={() => { setShowExportMenu(false); handleExportIcs(mergedAllEvents) }}
                    style={{ padding: '10px 14px', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: 12, color: 'var(--ink)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--hover)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  ><CalendarIcon spinning={false} /> Add to Calendar</button>
                  
                  {faculty && (
                    <button
                      onClick={() => { setShowExportMenu(false); handleExportPdf(mergedAllEvents) }}
                      style={{ padding: '10px 14px', textAlign: 'left', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--ink)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--hover)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    ><PdfIcon spinning={false} /> Export PDF</button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Separate-excess toggle (full-time only, only when there is excess) */}
      {!loading && !fetchError && canSplitLoad && mergedAllEvents.length > 0 && (
        <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {excessTarget > 0 && (
            <button
              type="button"
              role="switch"
              aria-checked={separateExcess}
              onClick={() => setSeparateExcess(v => !v)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 4px 4px 12px', borderRadius: 99, cursor: 'pointer',
                fontSize: 12, fontWeight: 600, fontFamily: "'Inter', sans-serif",
                border: `1.5px solid ${separateExcess ? '#F59E0B' : 'var(--border)'}`,
                background: separateExcess ? 'rgba(245, 158, 11, 0.12)' : 'var(--surface)',
                color: separateExcess ? '#B45309' : 'var(--muted)', transition: 'all 0.15s' }}
            >
              Separate excess
              <span style={{ width: 34, height: 20, borderRadius: 99, position: 'relative', background: separateExcess ? '#F59E0B' : 'var(--border)', transition: 'background 0.15s' }}>
                <span style={{ position: 'absolute', top: 2, left: separateExcess ? 16 : 2, width: 16, height: 16, borderRadius: '50%', background: '#fff', transition: 'left 0.15s' }}/>
              </span>
            </button>
          )}
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--muted)', fontWeight: 500 }}>
            Regular cap {teachRegular} units
            {excessTarget > 0
              ? <> · Excess {excessTarget}: <strong>{split.excessOutside}</strong> outside {winFull} + <strong style={{ color: split.excessInside > insideAllow ? '#DC2626' : 'inherit' }}>{split.excessInside}</strong> inside (max {insideAllow})</>
              : ' · no excess'}
          </span>
        </div>
      )}

      {/* Main content */}
      <div>
        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '64px 20px', gap: 10, color: 'var(--muted)', fontSize: 14, fontWeight: 500 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
            {listLoading ? 'Loading schedule list...' : 'Fetching events...'}
          </div>
        ) : mergedAllEvents.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '64px 20px', color: 'var(--muted)' }}>
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="var(--border)" strokeWidth="1.5" style={{ marginBottom: 12 }}>
              <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
              <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
            </svg>
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink2)' }}>No classes found</span>
            <span style={{ fontSize: 13, marginTop: 4, color: 'var(--muted)' }}>There are no events in the selected schedule.</span>
          </div>
        ) : showSplit ? (
          <>
            {split.regularEvents.length > 0 && (
              <>
                <div style={{ padding: '10px 20px', fontSize: 12, fontWeight: 700, color: 'var(--meadow-text)', background: 'var(--meadow-soft)', borderBottom: '1px solid var(--border)' }}>
                  Regular load · {split.regularStats.count} {split.regularStats.count === 1 ? 'class' : 'classes'} · {split.regularStats.units} units
                </div>
                <FacultyEventsTable
                  events={split.regularEvents}
                  computeUnits={regularComputeUnits}
                  fetchError={fetchError}
                  onExport={handleExport}
                />
              </>
            )}
            <div style={{ padding: '10px 20px', fontSize: 12, fontWeight: 700, color: '#B45309', background: 'rgba(245, 158, 11, 0.12)', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: '4px 10px' }}>
              <span>Excess · {split.excessStats.count} {split.excessStats.count === 1 ? 'class' : 'classes'} · {split.excessStats.units} units</span>
              <span style={{ fontWeight: 500 }}>
                {split.excessOutside} outside {winFull} · <span style={{ color: split.excessInside > insideAllow ? '#DC2626' : 'inherit' }}>{split.excessInside} inside (max {insideAllow})</span>
              </span>
            </div>
            {/* Excess groups: inside regular window first, then outside */}
            {[
              { key: 'inside',  label: `Inside ${winFull}`,  events: split.excessInsideEvents,  count: split.excessInsideCount,  units: split.excessInside,  note: `max ${insideAllow}`, over: split.excessInside > insideAllow },
              { key: 'outside', label: `Outside ${winFull}`, events: split.excessOutsideEvents, count: split.excessOutsideCount, units: split.excessOutside },
            ].filter(g => g.events.length > 0).map((g, i) => (
              <div key={g.key}>
                <div style={{ padding: '7px 20px', fontSize: 11.5, fontWeight: 600, color: g.over ? '#DC2626' : 'var(--muted)', borderTop: i > 0 ? '2px solid var(--border)' : 'none', borderBottom: '1px solid var(--border)', background: 'var(--surface)' }}>
                  <strong style={{ color: g.over ? '#DC2626' : '#B45309' }}>{g.label}</strong>
                  {' · '}{g.count} {g.count === 1 ? 'class' : 'classes'} · {g.units} units{g.note ? ` (${g.note})` : ''}
                </div>
                <FacultyEventsTable
                  events={g.events}
                  computeUnits={excessComputeUnits}
                  fetchError={fetchError}
                  onExport={handleExport}
                />
              </div>
            ))}
          </>
        ) : (
          <FacultyEventsTable
            events={mergedAllEvents}
            computeUnits={computeUnits}
            fetchError={fetchError}
            onExport={handleExport}
          />
        )}
      </div>
    </div>
  )
}