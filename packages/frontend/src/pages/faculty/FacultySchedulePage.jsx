import { useEffect, useState, useMemo } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { listSaved, loadSaved, getMyFacultyProfile, getActiveSchedule } from '../../services/api'
import { buildConflictMap, isMergedEvent } from '../../components/schedule-view/svHelpers'
import { exportScheduleToExcel } from '../../utils/exportScheduleToExcel'
import { exportScheduleToICS } from '../../utils/exportScheduleToICS'
import { useTour } from '../../hooks/useTour'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import { mergeAndSortEvents, computeCorrectUnits, splitDayTokens, exportFacultyLoadToPDF } from '../../utils/exportFacultyLoadToPDF'

import { DAY_TOKENS, T, DAYS, DAY_COLOR, periodStartMinutes, getInitials, Skel, SessionModal, ListCard, GridCard, WeekHeatmap, TimetableView, StatCard } from './parts/FacultySchedulePage.parts'

export default function FacultySchedulePage() {
  const { user } = useAuth()

  const [schedulesMeta,    setSchedulesMeta]    = useState([])   // full metadata objects
  const [selectedSchedule, setSelectedSchedule] = useState('')   // schedule id/name
  const [finalizedMeta,    setFinalizedMeta]    = useState(null) // the finalized schedule meta, if any
  const [events,           setEvents]           = useState([])
  const [facultyName,      setFacultyName]      = useState('')
  const [facultyMeta,      setFacultyMeta]      = useState({})

  const [viewMode,         setViewMode]         = useState('grid')
  const [activeDay,        setActiveDay]        = useState('All')
  const [sessionFilter,    setSessionFilter]    = useState('All')
  const [searchQuery,      setSearchQuery]      = useState('')
  const [selectedEvent,    setSelectedEvent]    = useState(null)

  const [listLoading,   setListLoading]   = useState(true)
  const [eventsLoading, setEventsLoading] = useState(false)
  const [exporting,     setExporting]     = useState(false)
  const [exportingIcs,  setExportingIcs]  = useState(false)
  const [exportingPdf,  setExportingPdf]  = useState(false)
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [error,         setError]         = useState('')

  // Derive a stable list — faculty only sees finalized schedules
  const finalizedSchedules = useMemo(() =>
    schedulesMeta.filter(s => s.finalized),
  [schedulesMeta])

  const scheduleNames = useMemo(() =>
    finalizedSchedules.map(s => s.id || s.name).filter(Boolean),
  [finalizedSchedules])

  // Label helper for dropdown options
  function scheduleLabel(idOrName) {
    const meta = finalizedSchedules.find(s => (s.id || s.name) === idOrName)
    if (!meta) return idOrName
    const parts = [meta.name || idOrName]
    
    let sourceTag = ''
    if (meta.source === 'queue') sourceTag = ' (Official Queue)'
    else if (meta.source === 'admin') sourceTag = ' (Dean)'
    
    return parts.join(' • ') + sourceTag
  }

  useEffect(() => {
    if (!user) return
    async function init() {
      try {
        let resolvedName = user.displayName || user.email || ''
        try {
          const me = await getMyFacultyProfile()
          if (me) {
            if (me.name) resolvedName = me.name
            setFacultyMeta({ rank:me.AcademicRank||'', department:me.Department||'', status:me.status||'full-time', panelColor:me.panelColor||null })
            
            // Sync to layout
            if (me.panelColor) localStorage.setItem('facultyPanelColor', me.panelColor)
            else localStorage.removeItem('facultyPanelColor')
            window.dispatchEvent(new Event('facultyColorChanged'))
          }
        } catch {}
        setFacultyName(resolvedName)

        const raw = await listSaved()
        const arr = Array.isArray(raw) ? raw : (raw?.schedules || [])
        setSchedulesMeta(arr)

        // Faculty only sees finalized schedules — auto-select the most recent one
        const finalized = arr.filter(s => s.finalized)
        if (finalized.length > 0) {
          const latest = finalized[finalized.length - 1]
          setFinalizedMeta(latest)
          setSelectedSchedule(latest.id || latest.name)
        }
      } catch {
        setError('Could not load schedule data.')
      } finally {
        setListLoading(false)
      }
    }
    init()
  }, [user])

  useEffect(() => {
    if (!selectedSchedule) return
    setEventsLoading(true)
    loadSaved(selectedSchedule)
      .then(data => {
        setEvents(data.schedule || data.events || [])
        // Keep finalizedMeta in sync when user manually switches schedules
        const meta = schedulesMeta.find(s => (s.id || s.name) === selectedSchedule)
        setFinalizedMeta(meta?.finalized ? meta : null)
      })
      .catch(() => setError(`Could not load "${selectedSchedule}".`))
      .finally(() => setEventsLoading(false))
  }, [selectedSchedule])

  const myEvents = useMemo(() => {
    if (!facultyName && !user?.email) return []
    const filtered = events.filter(e => (facultyName && e.faculty === facultyName) || (user?.email && e.faculty === user.email))
    const merged = mergeAndSortEvents(filtered)
    return merged.map(ev => ({
      ...ev,
      units: computeCorrectUnits(ev)
    }))
  }, [events, facultyName, user])

  const conflictMap  = useMemo(() => buildConflictMap?.(myEvents) || new Map(), [myEvents])

  const teachingDays = useMemo(() => DAYS.filter(d => myEvents.some(e => splitDayTokens(e.day).includes(DAY_TOKENS[d]))), [myEvents])
  
  const displayedEvents = useMemo(() => {
    let arr = [...myEvents]
    
    // Filter by Day
    if (activeDay !== 'All') {
      arr = arr.filter(e => splitDayTokens(e.day).includes(DAY_TOKENS[activeDay]))
    }
    
    // Filter by Session Type
    if (sessionFilter === 'Lecture') arr = arr.filter(e => !e.session?.toLowerCase().includes('lab'))
    if (sessionFilter === 'Lab') arr = arr.filter(e => e.session?.toLowerCase().includes('lab'))
    
    // Filter by Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      arr = arr.filter(e => 
        (e.courseCode && e.courseCode.toLowerCase().includes(q)) ||
        (e.title && e.title.toLowerCase().includes(q)) ||
        (e.room && e.room.toLowerCase().includes(q))
      )
    }

    const DAY_TOKENS_REV = { 'M': 'Monday', 'T': 'Tuesday', 'W': 'Wednesday', 'Th': 'Thursday', 'F': 'Friday', 'Sat': 'Saturday', 'Sun': 'Sunday' }
    arr.sort((a, b) => {
      const aFirst = DAY_TOKENS_REV[splitDayTokens(a.day)[0]] || 'Monday'
      const bFirst = DAY_TOKENS_REV[splitDayTokens(b.day)[0]] || 'Monday'
      const da = DAYS.indexOf(aFirst), db = DAYS.indexOf(bFirst)
      if (da !== db) return da - db
      return periodStartMinutes(a.period) - periodStartMinutes(b.period)
    })
    return arr
  }, [myEvents, activeDay, sessionFilter, searchQuery])

  const totalUnits  = useMemo(() => myEvents.reduce((s, e) => s + (e.units || 0), 0), [myEvents])
  const loading     = listLoading || eventsLoading
  const initials    = useMemo(() => getInitials(facultyName), [facultyName])

  async function handleExport() {
    if (!displayedEvents?.length || exporting) return
    setExporting(true)
    try {
      const schedLabel = selectedSchedule || 'Schedule'
      const safeName   = (facultyName || 'Faculty').replace(/[^a-zA-Z0-9\s-]/g, '').trim()

      // Describe whatever filters are actually active instead of a generic
      // "(Filtered)" tag — e.g. "Monday", "Lab", "Search-calculus".
      const filterParts = []
      if (activeDay !== 'All')     filterParts.push(activeDay)
      if (sessionFilter !== 'All') filterParts.push(sessionFilter)
      if (searchQuery.trim())      filterParts.push(`Search-${searchQuery.trim()}`)
      const safeFilterPart = filterParts.join('_').replace(/[\\/:*?"<>|]+/g, '').trim()

      const exportName = safeFilterPart
        ? `${safeName} - ${schedLabel} - ${safeFilterPart}`
        : `${safeName} - ${schedLabel}`

      await exportScheduleToExcel(displayedEvents, exportName)
    } finally {
      setExporting(false)
    }
  }

  // Uses the full myEvents (not displayedEvents) — a personal calendar import
  // should carry the whole teaching schedule, not whatever day/session filter
  // happens to be active in the view right now.
  async function handleExportIcs() {
    if (!myEvents?.length || exportingIcs) return
    setExportingIcs(true)
    try {
      const schedLabel = selectedSchedule || 'Schedule'
      const safeName   = (facultyName || 'Faculty').replace(/[^a-zA-Z0-9\s-]/g, '').trim()
      await exportScheduleToICS(myEvents, `${safeName} - ${schedLabel}`)
    } finally {
      setExportingIcs(false)
    }
  }

  async function handleExportPdf() {
    if (!displayedEvents?.length || exportingPdf || !facultyMeta) return
    setExportingPdf(true)
    try {
      const schedLabel = selectedSchedule || 'Schedule'
      // Pass the faculty object required by exportFacultyLoadToPDF
      const facultyObj = {
        name: facultyName,
        status: facultyMeta.status,
        department: facultyMeta.department
      }
      await exportFacultyLoadToPDF(displayedEvents, facultyObj, { name: schedLabel, ...finalizedMeta }, computeCorrectUnits)
    } finally {
      setExportingPdf(false)
    }
  }

  // Tour setup
  const tourSteps = useMemo(() => {
    if (loading) return []
    const steps = [
      { target: '#tour-fsp-views', title: 'Schedule Views', content: "Toggle between List, Grid, or Timetable views to see your schedule exactly how you want it.", placement: 'bottom' }
    ]
    if (scheduleNames.length > 0) {
      steps.push({ target: '#tour-fsp-schedule', title: 'Published Schedules', content: "If you teach in multiple programs (like CCS and CAST), you can switch between your published schedules here.", placement: 'bottom' })
    }
    steps.push({ target: '#tour-fsp-export', title: 'Export & Sync', content: "Print your schedule, export it to Excel, or sync it with your phone using Apple/Google Calendar.", placement: 'left' })
    return steps
  }, [loading, scheduleNames.length])

  const { TourElement } = useTour('facultySchedule', tourSteps, !loading)


  return (
    <div className="fsp-page-wrap" style={{ fontFamily:"'Inter',sans-serif", color:T.textMain, minHeight:'100%', background:T.bgPage, padding:'28px 28px 48px' }}>
      {TourElement}
      
      {/* ══ MODAL ══ */}
      {selectedEvent && (
        <SessionModal event={selectedEvent} onClose={() => setSelectedEvent(null)} />
      )}

      {/* ══ HERO HEADER ══ */}
      <div className="fsp-hero-wrap" style={{
        background: 'linear-gradient(135deg, var(--meadow) 0%, var(--meadow-deep) 100%)',
        borderRadius:20, padding:'22px 26px',
        marginBottom:20, position:'relative', overflow:'hidden',
        boxShadow:'0 6px 24px var(--meadow-shadow)',
        animation:'fsp-fadeUp 0.3s ease both'
      }}>
        {/* Grid overlay */}
        <div style={{ position:'absolute', inset:0, zIndex:0, pointerEvents:'none', backgroundImage:`linear-gradient(rgba(255,255,255,0.06) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.06) 1px,transparent 1px)`, backgroundSize:'32px 32px' }}/>
        <div style={{ position:'absolute', bottom:-60, right:-60, width:280, height:280, background:'radial-gradient(ellipse,rgba(255,255,255,0.08) 0%,transparent 65%)', pointerEvents:'none', zIndex:0 }}/>

        <div style={{ position:'relative', zIndex:1, display:'flex', alignItems:'center', justifyContent:'space-between', gap:16, flexWrap:'wrap' }}>

          {/* Faculty identity */}
          <div style={{ display:'flex', alignItems:'center', gap:16 }}>
            <div className="fsp-hero-avatar" style={{
              width:54, height:54, borderRadius:14, flexShrink:0,
              background: 'color-mix(in oklab, var(--mint) 48%, #ffffff)',
              color: 'var(--meadow-deep)',
              display:'flex', alignItems:'center', justifyContent:'center',
              fontSize:18, fontWeight:800, letterSpacing:'-0.5px', fontFamily:"'Sora',sans-serif",
              border:'2px solid rgba(255,255,255,0.45)',
              boxShadow:'0 4px 14px rgba(0,0,0,0.16)'
            }}>
              {listLoading ? <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> : initials}
            </div>

            <div>
              <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
                <span style={{ fontFamily:"'Inter',sans-serif", fontSize:10, fontWeight:700, color:'rgba(255,255,255,0.85)', textTransform:'uppercase', letterSpacing:'1px' }}>
                  My Schedule
                </span>
                {facultyMeta.status && (
                  <span style={{
                    fontSize:10, fontWeight:700, padding:'2px 9px', borderRadius:99,
                    background: facultyMeta.status === 'full-time' ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.10)',
                    color: '#fff',
                    border: `1px solid ${facultyMeta.status === 'full-time' ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.18)'}`,
                    fontFamily:"'Inter',sans-serif"
                  }}>
                    {facultyMeta.status === 'full-time' ? 'Full-Time' : 'Part-Time'}
                  </span>
                )}
              </div>
              <h1 className="fsp-hero-title" style={{ fontFamily:"'Sora',sans-serif", fontSize:23, fontWeight:800, color: '#fff', margin:0, lineHeight:1.15, letterSpacing:'-.4px' }}>
                {listLoading ? '…' : facultyName || 'Faculty Schedule'}
              </h1>
              {(facultyMeta.rank || facultyMeta.department) && (
                <p style={{ fontFamily:"'Inter',sans-serif", fontSize:12.5, color:'rgba(255,255,255,0.78)', margin:'4px 0 0', fontWeight:500 }}>
                  {[facultyMeta.rank, facultyMeta.department].filter(Boolean).join(' · ')}
                </p>
              )}
            </div>
          </div>

          {/* Controls - View Toggle Only */}
          <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
            <div id="tour-fsp-views" style={{
              display:'flex', background:'rgba(255,255,255,0.12)',
              border:'1.5px solid rgba(255,255,255,0.22)', borderRadius:11, padding:3, gap:2
            }}>
              {[
                { mode:'list', title:'List', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg> },
                { mode:'grid', title:'Cards', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg> },
                { mode:'timetable', title:'Timetable', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/></svg> },
              ].map(({ mode, icon, title }) => (
                <button key={mode} className="fsp-view-btn"
                  title={title}
                  onClick={() => setViewMode(mode)}
                  style={{
                    background: viewMode === mode ? 'rgba(255,255,255,0.26)' : 'transparent',
                    color: viewMode === mode ? '#fff' : 'rgba(255,255,255,0.62)',
                    boxShadow:  viewMode === mode ? '0 1px 4px rgba(0,0,0,0.15)' : 'none',
                  }}
                >{icon}</button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ══ LOADING SKELETONS ══ */}
      {loading && (
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          <div style={{ background:T.bg, borderRadius:14, border:`1px solid ${T.border}`, padding:20, marginBottom:10 }}>
            <Skel w="100%" h={60} r={10}/>
          </div>
          {[1,2,3].map(i => (
            <div key={i} style={{ background:T.bg, borderRadius:14, border:`1px solid ${T.border}`, display:'flex', overflow:'hidden' }}>
              <div style={{ width:88, background:T.bgAlt, padding:20 }}><Skel w="100%" h={56} r={8}/></div>
              <div style={{ flex:1, padding:'18px 20px', display:'flex', flexDirection:'column', gap:10 }}>
                <Skel w="48%" h={16}/>
                <Skel w="30%" h={11}/>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ══ NO SCHEDULES ══ */}
      {!loading && scheduleNames.length === 0 && (
        <div style={{
          background:T.bg, borderRadius:18, padding:'60px 32px', border:`2px dashed ${T.border}`,
          display:'flex', flexDirection:'column', alignItems:'center', gap:18, textAlign:'center',
          animation:'fsp-fadeUp 0.3s ease both'
        }}>
          <div style={{ width:64, height:64, borderRadius:18, background:T.greenSoft, border:`1px solid ${T.greenBorder}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={T.green} strokeWidth="1.7"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          </div>
          <div>
            <p style={{ fontFamily:"'Sora',sans-serif", fontSize:17, fontWeight:800, color:T.textMain, margin:'0 0 9px' }}>No published schedules yet</p>
            <p style={{ fontFamily:"'Inter',sans-serif", fontSize:13.5, color:T.textMuted, maxWidth:340, lineHeight:1.75, margin:0 }}>Once administration finalizes and publishes a schedule, your classes will appear here.</p>
          </div>
        </div>
      )}

      {/* ══ CONTROLS TOOLBAR ROW ══ */}
      {!loading && scheduleNames.length > 0 && (
        <>
          <div className="fsp-toolbar-bar">
            <div className="fsp-toolbar-left">
              {/* Schedule Selector */}
              <div id="tour-fsp-schedule" className="fsp-toolbar-group">
                <span className="fsp-toolbar-label">Schedule</span>
                <div className="fsp-toolbar-select-wrap" style={{ position:'relative', flex: '0 1 250px', minWidth: 145, maxWidth: 260 }}>
                  <select
                    value={selectedSchedule}
                    onChange={e => setSelectedSchedule(e.target.value)}
                    title={scheduleLabel(selectedSchedule)}
                    className="fsp-select"
                    style={{ width:'100%' }}
                  >
                    {scheduleNames.map(id => (
                      <option key={id} value={id}>{scheduleLabel(id)}</option>
                    ))}
                  </select>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={T.textMuted} strokeWidth="2.5" style={{ position:'absolute', right:12, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}><polyline points="6 9 12 15 18 9"/></svg>
                </div>
                <span className="fsp-published-badge" style={{
                  display:'inline-flex', alignItems:'center', gap:4,
                  padding:'2px 8px', borderRadius:99, fontSize:9.5, fontWeight:700,
                  background:'var(--meadow-soft)', color:'var(--meadow-text)', border:'1px solid var(--meadow-border)',
                  whiteSpace:'nowrap', flexShrink: 0
                }}>
                  <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                  Published
                </span>
              </div>

              <div className="fsp-divider" />

              {/* Session Type Segmented Filter */}
              <div className="fsp-toolbar-group">
                <span className="fsp-toolbar-label">Session</span>
                <div className="fsp-session-seg">
                  {[
                    { value:'All', label:'All' },
                    { value:'Lecture', label:'Lecture' },
                    { value:'Lab', label:'Lab' },
                  ].map(({ value, label }) => {
                    const active = sessionFilter === value
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setSessionFilter(value)}
                        style={{
                          border:'none', borderRadius:7, padding:'4px 9px', cursor:'pointer',
                          fontSize:11.5, fontWeight: active ? 700 : 600,
                          fontFamily:"'Inter',sans-serif", transition:'all 0.15s',
                          background: active ? 'var(--surface)' : 'transparent',
                          color: active ? T.greenText : T.textMuted,
                          boxShadow: active ? '0 1px 4px rgba(15,23,42,0.08)' : 'none',
                        }}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="fsp-toolbar-right">
              {/* Search Input */}
              <div className="fsp-search-wrapper">
                <input
                  type="text"
                  placeholder="Search class or room..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="fsp-search-input"
                />
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--muted2)" strokeWidth="2.5"
                  style={{ position:'absolute', left:11, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}>
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery('')} className="fsp-search-clear">×</button>
                )}
              </div>

              {/* Export Dropdown */}
              <div id="tour-fsp-export" style={{ position:'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  onClick={() => setShowExportMenu(!showExportMenu)}
                  onBlur={() => setTimeout(() => setShowExportMenu(false), 150)}
                  disabled={exporting || exportingIcs || exportingPdf || myEvents.length === 0}
                  className="fsp-export-btn"
                  title="Export options"
                >
                  {(exporting || exportingIcs || exportingPdf) ? (
                     <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'fsp-spin 0.8s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  ) : (
                     <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  )}
                  {(exporting || exportingIcs || exportingPdf) ? 'Exporting…' : 'Export'}
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginLeft: 2, transform: showExportMenu ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}><polyline points="6 9 12 15 18 9"/></svg>
                </button>

                {showExportMenu && (
                  <div style={{
                    position:'absolute', top:'100%', right:0, minWidth:175, marginTop:6,
                    background:'var(--surface)', border:'1px solid var(--border)',
                    borderRadius:10, boxShadow:'0 8px 24px rgba(0,0,0,0.12)',
                    zIndex:50, overflow:'hidden',
                    display:'flex', flexDirection:'column'
                  }}>
                    <button
                      onClick={() => { setShowExportMenu(false); handleExport() }}
                      style={{ padding: '10px 14px', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: 12, color: 'var(--ink)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--hover)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                      Export XLSX
                    </button>

                    <button
                      onClick={() => { setShowExportMenu(false); handleExportIcs() }}
                      style={{ padding: '10px 14px', textAlign: 'left', background: 'transparent', border: 'none', borderBottom: '1px solid var(--border)', cursor: 'pointer', fontSize: 12, color: 'var(--ink)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--hover)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="14" x2="12" y2="18"/><line x1="10" y1="16" x2="14" y2="16"/></svg>
                      Add to Calendar
                    </button>

                    <button
                      onClick={() => { setShowExportMenu(false); handleExportPdf() }}
                      style={{ padding: '10px 14px', textAlign: 'left', background: 'transparent', border: 'none', cursor: 'pointer', fontSize: 12, color: 'var(--ink)', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8 }}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--hover)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/><line x1="9" y1="11" x2="12" y2="11"/></svg>
                      Export PDF
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="fsp-main-layout">

          {/* ── LEFT SIDEBAR ── */}
          <aside className="fsp-sidebar">

            {/* Stat Cards */}
            {myEvents.length > 0 && (
              <div className="fsp-stat-strip">
                <StatCard
                  delay={0.0}
                  label="Total Classes"
                  value={myEvents.length}
                  color={T.green}
                  icon={
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/><line x1="8" y1="16" x2="12" y2="16"/>
                    </svg>
                  }
                />
                <StatCard
                  delay={0.05}
                  label="Teaching Days"
                  value={teachingDays.length}
                  color="#3A9CBA"
                  icon={
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                    </svg>
                  }
                />
                <StatCard
                  delay={0.10}
                  label="Total Units"
                  value={totalUnits}
                  color="#2DA88E"
                  icon={
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                      <polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>
                    </svg>
                  }
                />
              </div>
            )}

            {/* Weekly Overview */}
            {myEvents.length > 0 && (
              <div className="fsp-sidebar-card" style={{ animation:'fsp-fadeUp 0.3s ease 0.05s both' }}>
                <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:14 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={T.green} strokeWidth="2.3">
                    <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
                  </svg>
                  <span style={{ fontFamily:"'Inter',sans-serif", fontSize:10, fontWeight:700, color:T.textMuted, textTransform:'uppercase', letterSpacing:'.85px' }}>
                    Weekly Overview
                  </span>
                  <ReadinessInfoBadge
                    label="About published schedules and unit load caps"
                    title="Schedule & load notes"
                    items={[
                      { key: 'pub', label: 'Published schedules', text: 'Only finalized schedules published by your Dean appear here.' },
                      { key: 'caps', label: 'Unit load caps', text: 'Full-Time caps scale by unique course preps (24u for 0–2, 21u for 3–4, 18u for 5+); Part-Time is 15u + 3u buffer.' },
                    ]}
                  />
                </div>
                <WeekHeatmap myEvents={myEvents} />
              </div>
            )}

          </aside>

          {/* ── RIGHT CONTENT ── */}
          <section className="fsp-content">
            {myEvents.length > 0 ? (
              <>
                {/* DAY PILLS ROW */}
                <div style={{ display:'flex', gap:7, flexWrap:'wrap', alignItems:'center' }}>
                  <button
                    onClick={() => setActiveDay('All')}
                    className="fsp-pill"
                    style={{
                      background: activeDay === 'All' ? T.greenSoft : T.bg,
                      borderColor: activeDay === 'All' ? T.greenBorder : T.border,
                      color: activeDay === 'All' ? T.greenText : T.textMuted,
                    }}
                  >
                    All Days
                    <span style={{
                      fontSize:10, fontWeight:800, padding:'1px 7px', borderRadius:99,
                      background: activeDay === 'All' ? T.bg : T.bgAlt,
                      color: activeDay === 'All' ? T.greenText : T.textMuted,
                      border:`1px solid ${activeDay === 'All' ? T.greenBorder : T.border}`
                    }}>{myEvents.length}</span>
                  </button>

                  {teachingDays.map(day => {
                    const count  = myEvents.filter(e => splitDayTokens(e.day).includes(DAY_TOKENS[day])).length
                    const active = activeDay === day
                    const color  = DAY_COLOR[DAYS.indexOf(day)]
                    return (
                      <button
                        key={day}
                        className="fsp-pill"
                        onClick={() => setActiveDay(active ? 'All' : day)}
                        style={{
                          background: active ? `${color}12` : T.bg,
                          borderColor: active ? `${color}50` : T.border,
                          color: active ? color : T.textMuted,
                        }}
                      >
                        {active && <div style={{ width:6, height:6, borderRadius:'50%', background:color, flexShrink:0 }}/>}
                        {day}
                        <span style={{
                          fontSize:10, fontWeight:800, padding:'1px 7px', borderRadius:99,
                          background: active ? T.bg : T.bgAlt,
                          color: active ? color : T.textMuted,
                          border:`1px solid ${active ? color + '40' : T.border}`
                        }}>{count}</span>
                      </button>
                    )
                  })}
                </div>

                {/* Fallback for no search results */}
                {displayedEvents.length === 0 && (searchQuery || sessionFilter !== 'All') && (
                  <div className="fsp-sidebar-card" style={{ padding:'40px 20px', textAlign:'center', color:T.textMuted, fontSize:14 }}>
                    No classes match your current filters.
                  </div>
                )}

                {/* Cards / List / Timetable */}
                {displayedEvents.length > 0 && (
                  viewMode === 'list' ? (
                    <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                      {displayedEvents.map((e, i) => (
                        <ListCard key={e.schedule_id ?? `${e.courseCode}-${e.day}-${e.period}-${i}`} event={e} index={i} conflictMap={conflictMap} onClick={setSelectedEvent} />
                      ))}
                    </div>
                  ) : viewMode === 'grid' ? (
                    <div className="fsp-cards-grid">
                      {displayedEvents.map((e, i) => (
                        <GridCard key={e.schedule_id ?? `${e.courseCode}-${e.day}-${e.period}-${i}`} event={e} index={i} conflictMap={conflictMap} onClick={setSelectedEvent} />
                      ))}
                    </div>
                  ) : (
                    <TimetableView events={displayedEvents} conflictMap={conflictMap} onSelect={setSelectedEvent} />
                  )
                )}
              </>
            ) : (
              /* ══ NO ASSIGNMENTS IN THIS SCHEDULE ══ */
              <div style={{
                background:T.bg, borderRadius:18, padding:'52px 32px', border:`2px dashed ${T.border}`,
                display:'flex', flexDirection:'column', alignItems:'center', gap:16, textAlign:'center',
                animation:'fsp-fadeUp 0.3s ease both'
              }}>
                <div style={{ width:58, height:58, borderRadius:16, background:T.bgAlt, border:`1px solid ${T.border}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={T.textMuted} strokeWidth="1.8"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <div>
                  <p style={{ fontFamily:"'Sora',sans-serif", fontSize:16, fontWeight:800, color:T.textMain, margin:'0 0 8px' }}>No classes assigned</p>
                  <p style={{ fontFamily:"'Inter',sans-serif", fontSize:13.5, color:T.textMuted, maxWidth:340, lineHeight:1.75, margin:0 }}>You have no teaching assignments in <strong style={{ color:T.textMain }}>{schedulesMeta.find(s=>(s.id||s.name)===selectedSchedule)?.name || selectedSchedule}</strong>.</p>
                </div>
              </div>
            )}
          </section>
        </div>
        </>
      )}

      {/* ══ ERROR ══ */}
      {error && (
        <div style={{ background:'rgba(239, 68, 68, 0.1)', border:'1px solid rgba(239, 68, 68, 0.25)', borderRadius:12, padding:'14px 18px', fontSize:13, color:'#EF4444', marginTop:16, display:'flex', gap:10, alignItems:'center', fontFamily:"'Inter',sans-serif" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          {error}
        </div>
      )}
    </div>
  )
}

