import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import { getRooms, saveRooms, getCourses, bulkSetPreferredRooms, getRoomUsage } from '../../services/api'
import { useTour } from '../../hooks/useTour.jsx'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import UnsavedChangesModal from '../../components/common/UnsavedChangesModal'
import ActivityHistoryModal from '../../components/common/ActivityHistoryModal'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import { RoomInspectModal, RoomByRoomView } from '../../components/common/RoomUsageWidgets'
import iconLab from '../../assets/LABROOM.png'
import iconLec from '../../assets/LECROOM.png'
import iconAssign from '../../assets/ASSIGMENT.png'
import { isDark, TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted, G, Skel, useToast, ToastContainer, Checkbox, RoomAssignModal, RoomChipList } from './parts/RoomsPage.parts'

export default function RoomsPage() {
  const { toasts, toast } = useToast()
  const isMobile = useIsMobile()
  
  const [loading, setLoading] = useState(true)
  const [lecture, setLecture] = useState([])
  const [lab, setLab] = useState([])
  
  const [courses, setCourses] = useState([])
  const [assignments, setAssignments] = useState({})
  const [original, setOriginal] = useState({})
  
  // Room Config State
  const [activeTab, setActiveTab] = useState('lec')
  const [newLec, setNewLec] = useState('')
  const [newLab, setNewLab] = useState('')
  const [savingRooms, setSavingRooms] = useState(false)
  const [originalRooms, setOriginalRooms] = useState({ lecture: [], lab: [] })
  const [showHistory, setShowHistory] = useState(false)
  
  // Table State
  const [savingAssigns, setSavingAssigns] = useState(false)
  const [search, setSearch] = useState('')
  const [progFilter, setProgFilter] = useState('All')
  const [semFilter, setSemFilter] = useState('All')
  const semesters = useMemo(() => ['All', ...new Set(courses.map(c => String(c.semester || '')))].filter(x => x), [courses])
  const [statusFilter, setStatusFilter] = useState('All')
  const [selected, setSelected] = useState(new Set())

  // Modal State
  const [modalState, setModalState] = useState({ isOpen: false, targetKey: null, rooms: { lec: [], lab: [] }, title: '' })
  const [roomUsage, setRoomUsage] = useState(null)
  const [viewMode, setViewMode] = useState('by-course')
  const [inspectRoom, setInspectRoom] = useState(null)

  const refreshRoomUsage = useCallback(() => {
    return getRoomUsage().then(setRoomUsage).catch(() => {})
  }, [])

  const { TourElement, startTour } = useTour('adminRooms', [
    {
      target: '#tour-campus-rooms .room-card-head',
      title: 'Campus Rooms',
      content: 'Add every lecture and laboratory room available on campus. Drag chips to reorder — earlier chips are the scheduler\'s preferred pick when rooms are otherwise equal.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-course-filters',
      title: 'Search & Filters',
      content: 'Narrow the course list by name, assignment status, or program before assigning rooms — handy once you have more than a handful of courses.',
      placement: 'bottom',
    },
    {
      target: '#tour-course-rooms .room-card-head',
      title: 'Assign Room Pools',
      content: 'Give each course a pool of rooms it can be scheduled into. Select multiple rows with the checkboxes to assign the same pool to several courses at once.',
      placement: 'bottom',
    },
  ], !loading)

  

  // Load Data
  useEffect(() => {
    Promise.all([getRooms(), getCourses(), getRoomUsage().catch(() => null)])
      .then(([roomData, courseData, usageData]) => {
        if (usageData) setRoomUsage(usageData)
        const lec = roomData.lecture || []
        const lb = roomData.lab || []
        
        setLecture(lec)
        setLab(lb)
        setOriginalRooms({ lecture: [...lec], lab: [...lb] })
        
        setCourses(courseData)
        const init = {}
        courseData.forEach(c => {
          const key = `${c.courseCode}_${c.program}`
          // setCoursePreferredRoom (api.js) always writes preferredRoomLec /
          // preferredRoomLab and clears the old preferredRoom field to null.
          // Reading preferredRoom here means every assignment "disappears"
          // the moment you leave and come back, even though it saved fine.
          // Fall back to preferredRoom only for legacy rows that predate the
          // lec/lab split and were never resaved.
          const legacy = c.preferredRoom
            ? c.preferredRoom.split(',').map(s => s.trim()).filter(Boolean)
            : []
          init[key] = {
            lec: c.preferredRoomLec
              ? c.preferredRoomLec.split(',').map(s => s.trim()).filter(Boolean)
              : legacy,
            lab: c.preferredRoomLab
              ? c.preferredRoomLab.split(',').map(s => s.trim()).filter(Boolean)
              : [],
          }
        })
        setAssignments(init)
        setOriginal(init)
      })
      .catch(() => toast('Failed to load room data. Please refresh.', 'error'))
      .finally(() => setLoading(false))
  }, [toast])

  /* ── Room Handlers ── */
  // A room can't be added as both Lecture and Lab -- the scheduler treats
  // the two pools as disjoint, so a room in both would get double-booked
  // (assigned as someone's lecture slot and someone's lab slot at once).
  function addLecture() {
    const vals = newLec.split(',').map(v => v.trim()).filter(Boolean)
    if (!vals.length) return
    const clash = vals.filter(v => lab.includes(v))
    const valid = vals.filter(v => !lecture.includes(v) && !lab.includes(v))
    if (clash.length) {
      toast(`${clash.join(', ')} ${clash.length > 1 ? 'are' : 'is'} already a Lab room — a room can't be both. Remove ${clash.length > 1 ? 'them' : 'it'} from Lab first.`, 'error', 5000)
    }
    if (valid.length) setLecture(l => [...l, ...valid])
    setNewLec('')
  }
  
  function addLab() {
    const vals = newLab.split(',').map(v => v.trim()).filter(Boolean)
    if (!vals.length) return
    const clash = vals.filter(v => lecture.includes(v))
    const valid = vals.filter(v => !lab.includes(v) && !lecture.includes(v))
    if (clash.length) {
      toast(`${clash.join(', ')} ${clash.length > 1 ? 'are' : 'is'} already a Lecture room — a room can't be both. Remove ${clash.length > 1 ? 'them' : 'it'} from Lecture first.`, 'error', 5000)
    }
    if (valid.length) setLab(l => [...l, ...valid])
    setNewLab('')
  }

  const roomsDirty = useMemo(() => {
    return lecture.join(',') !== originalRooms.lecture.join(',') || 
           lab.join(',') !== originalRooms.lab.join(',')
  }, [lecture, lab, originalRooms])

  function discardRooms() {
    setLecture([...originalRooms.lecture])
    setLab([...originalRooms.lab])
    setNewLec('')
    setNewLab('')
  }

  async function handleSaveRooms() {
    setSavingRooms(true)
    try { 
      await saveRooms({ lecture, lab })
      setOriginalRooms({ lecture: [...lecture], lab: [...lab] })
      toast('Rooms saved successfully', 'success')
      refreshRoomUsage()
    }
    catch (err) {
      toast(err?.response?.data?.detail || 'Failed to save rooms.', 'error', 5000)
    }
    finally { setSavingRooms(false) }
  }

  /* ── Assignment Handlers ── */
  const programs = useMemo(() => ['All', ...Array.from(new Set(courses.map(c => c.program).filter(Boolean))).sort()], [courses])
  
  const dirtyKeys = useMemo(() => Object.keys(assignments).filter(k => assignments[k]?.lec?.join(',') !== original[k]?.lec?.join(',') || assignments[k]?.lab?.join(',') !== original[k]?.lab?.join(',')), [assignments, original])

  const hasUnsavedChanges = roomsDirty || dirtyKeys.length > 0

  const { pendingLeaveAction, confirmLeave, cancelLeave } = useUnsavedChangesGuard(hasUnsavedChanges, 'roomsUnsavedGuard')

  const visibleCourses = useMemo(() => {
    const q = search.toLowerCase().trim()
    return courses.filter(c => {
      const key = `${c.courseCode}_${c.program}`
      const isAssigned = assignments[key]?.lec?.length > 0 || assignments[key]?.lab?.length > 0
      
      if (progFilter !== 'All' && c.program !== progFilter) return false
        if (semFilter !== 'All' && String(c.semester || '') !== semFilter) return false
      if (statusFilter === 'Assigned' && !isAssigned) return false
      if (statusFilter === 'Unassigned' && isAssigned) return false
      if (q && !c.courseCode.toLowerCase().includes(q) && !c.title.toLowerCase().includes(q)) return false
      return true
    })
  }, [courses, search, progFilter, semFilter, statusFilter, assignments])

  const visibleKeys = visibleCourses.map(c => `${c.courseCode}_${c.program}`)
  const allSel = visibleKeys.length > 0 && visibleKeys.every(k => selected.has(k))
  const someSel = visibleKeys.some(k => selected.has(k)) && !allSel

  const togAll = () => allSel 
    ? setSelected(p => { const n = new Set(p); visibleKeys.forEach(k => n.delete(k)); return n })
    : setSelected(p => { const n = new Set(p); visibleKeys.forEach(k => n.add(k)); return n })
  const togOne = k => setSelected(p => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n })

  // Modal Openers
  const openSingleModal = (key, title, currentRooms, course) => {
    setModalState({ isOpen: true, targetKey: key, title, rooms: currentRooms, course, isBulk: false })
  }

  const openBulkModal = () => {
    setModalState({ isOpen: true, targetKey: 'BULK', title: `Bulk assign for ${selected.size} courses`, rooms: { lec: [], lab: [] } })
  }

  const handleModalSave = (selectedRooms) => {
    if (modalState.targetKey === 'BULK') {
      setAssignments(prev => {
        const next = { ...prev }
        selected.forEach(k => next[k] = selectedRooms)
        return next
      })
      setSelected(new Set())
      toast(`Updated assignments for ${selected.size} courses`, 'success')
    } else {
      setAssignments(prev => ({ ...prev, [modalState.targetKey]: selectedRooms }))
    }
    setModalState(p => ({ ...p, isOpen: false }))
  }

  function resetDirty() {
    setAssignments({ ...original })
  }

  async function handleSaveAssignments() {
    if (dirtyKeys.length === 0) return
    setSavingAssigns(true)
    const toSave = {}
    
    dirtyKeys.forEach(k => { 
      toSave[k] = assignments[k] 
    })
    
    try {
      const { committed, failed } = await bulkSetPreferredRooms(toSave)
      if (failed.length > 0) {
        toast(`Partial success: ${committed} saved, ${failed.length} failed`, 'error')
      } else {
        setOriginal(prev => ({ ...prev, ...assignments })) 
        toast('Assignments updated successfully', 'success')
        refreshRoomUsage()
      }
    } catch (err) {
      toast('Failed to save room assignments', 'error')
    } finally {
      setSavingAssigns(false)
    }
  }

  return (
    <div className="page" style={{ fontFamily:"'Inter', sans-serif", background: G.bg, minHeight: '100%', padding: '32px 40px' }}>
      {TourElement}
      {/* ── Top Row: Ultra-Compact Room Configuration ── */}
      <div id="tour-campus-rooms" className="room-card" style={{ marginBottom: 24 }}>
        <div className="room-card-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: G.meadowSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${G.meadowBorder}` }}>
              <img src={activeTab === 'lec' ? iconLec : iconLab} alt="Rooms" style={{ width: 22, height: 22, objectFit: 'contain' }} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 16, fontWeight: 800, color: G.ink }}>
                Campus Rooms
                <ReadinessInfoBadge
                  label="About room badges"
                  title="Room badges"
                  items={[
                    { key: 'programs', label: 'X programs', text: 'Programs that selected this room in their general Room Selection pool.' },
                    { key: 'courses', label: 'X courses', text: 'Specific courses explicitly assigned to this room across the department.' },
                  ]}
                  note="Click any badge inside a room chip to inspect which programs and courses use it."
                />
              </div>
              <div style={{ fontSize: 12.5, color: G.muted }}>Define and prioritize campus rooms for scheduling</div>
            </div>
          </div>
          
          {/* Header Save Bar Logic for Campus Rooms */}
          {!loading && roomsDirty ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', background: 'rgba(245, 158, 11, 0.05)', padding: '8px 16px', borderRadius: '10px', border: '1px solid #FDE68A', animation: 'fadeIn 0.2s ease-out' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 24, height: 24, borderRadius: 6, background: 'rgba(245, 158, 11, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #FCD34D' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <span style={{ fontSize: 13, color: G.ink, fontWeight: 600, fontFamily: "'Inter', sans-serif" }}>
                  <strong style={{ color: '#F59E0B' }}>Unsaved</strong> campus room changes
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn-outline" onClick={discardRooms} disabled={savingRooms} style={{ padding: '6px 12px' }}>Discard</button>
                <button className="btn-primary" onClick={handleSaveRooms} disabled={savingRooms} style={{ padding: '6px 12px' }}>
                  {savingRooms ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation:'spin-r .8s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                  )}
                  Save Changes
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div className="room-tabs">
                <button className={`room-tab ${activeTab === 'lec' ? 'active' : ''}`} onClick={() => setActiveTab('lec')}>
                  Lecture ({loading ? '...' : lecture.length})
                </button>
                <button className={`room-tab ${activeTab === 'lab' ? 'active' : ''}`} onClick={() => setActiveTab('lab')}>
                  Laboratory ({loading ? '...' : lab.length})
                </button>
              </div>
              <button
                type="button"
                className="btn-outline"
                onClick={() => setShowHistory(true)}
                title="View room change history"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', fontSize: 12 }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                </svg>
                History
              </button>
            </div>
          )}
        </div>

        <div style={{ padding: '16px 20px', background: G.surface }}>
          {activeTab === 'lec' ? (
            <RoomChipList 
              rooms={lecture} setRooms={setLecture} 
              type="lec" loading={loading} 
              inputValue={newLec} setInputValue={setNewLec} onAdd={addLecture}
              roomUsage={roomUsage} semFilter={semFilter} onInspectRoom={setInspectRoom}
            />
          ) : (
            <RoomChipList 
              rooms={lab} setRooms={setLab} 
              type="lab" loading={loading} 
              inputValue={newLab} setInputValue={setNewLab} onAdd={addLab}
              roomUsage={roomUsage} semFilter={semFilter} onInspectRoom={setInspectRoom}
            />
          )}
        </div>
      </div>

      {/* ── Bottom Row: High-Density Course Assignments ── */}
      <div id="tour-course-rooms" className="room-card" style={{ position: 'relative' }}>
        
        {/* Course Assignment Header - Now with Save/Discard Controls */}
        <div className="room-card-head" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: G.hover, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${G.border}` }}>
            <img src={iconAssign} alt="Assignments" style={{ width: 22, height: 22, objectFit: 'contain' }} />
          </div>
          <div style={{ flex: 1, minWidth: '200px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 16, fontWeight: 800, color: G.ink }}>
              Course Room Assignment Pool
              <ReadinessInfoBadge
                label="About room pools and demand"
                title="Room pools & demand"
                items={[
                  { key: 'exclusive', label: 'Exclusive pins', text: 'Single-room pools are marked Exclusive and leave less flexibility for the solver.' },
                  { key: 'peak', label: 'All semesters', text: 'Shows each room’s peak single-semester load so terms are never summed together.' },
                ]}
                note="Use By Room to inspect cross-program demand and opted-in programs."
              >
                Assign a pool of rooms per course. The scheduler chooses from that pool while avoiding conflicts.
              </ReadinessInfoBadge>
            </div>
            <div style={{ fontSize: 12.5, color: G.muted }}>
              {loading ? <Skel w={240} h={12} /> : 'Assign room pools per course or inspect demand by room.'}
            </div>
          </div>

          {!loading && (
            <div className="room-tabs" role="tablist" aria-label="Room assignment view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'by-course'}
                className={`room-tab ${viewMode === 'by-course' ? 'active' : ''}`}
                onClick={() => setViewMode('by-course')}
              >
                By Course
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'by-room'}
                className={`room-tab ${viewMode === 'by-room' ? 'active' : ''}`}
                onClick={() => setViewMode('by-room')}
              >
                By Room
              </button>
            </div>
          )}
          
          {/* Header Save Bar Logic for Assignments */}
          {!loading && dirtyKeys.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', background: 'rgba(245, 158, 11, 0.05)', padding: '8px 16px', borderRadius: '10px', border: '1px solid #FDE68A', animation: 'fadeIn 0.2s ease-out' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 24, height: 24, borderRadius: 6, background: 'rgba(245, 158, 11, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #FCD34D' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <span style={{ fontSize: 13, color: G.ink, fontWeight: 600, fontFamily: "'Inter', sans-serif" }}>
                  <strong style={{ color: '#F59E0B' }}>{dirtyKeys.length}</strong> unsaved change{dirtyKeys.length !== 1 ? 's' : ''}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn-outline" onClick={resetDirty} disabled={savingAssigns} style={{ padding: '6px 12px' }}>Discard</button>
                <button className="btn-primary" onClick={handleSaveAssignments} disabled={savingAssigns} style={{ padding: '6px 12px' }}>
                  {savingAssigns ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation:'spin-r .8s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                  )}
                  Save Changes
                </button>
              </div>
            </div>
          )}
        </div>

        {viewMode === 'by-room' ? (
          <RoomByRoomView
            roomUsage={roomUsage}
            roomsByType={{ lecture, lab }}
            semesters={semesters}
            semFilter={semFilter}
            onSemFilterChange={(v) => { setSemFilter(v); setSelected(new Set()) }}
            loading={loading}
            isMobile={isMobile}
            onInspectRoom={setInspectRoom}
            onEditCourse={(courseCode, program) => {
              const c = courses.find(x => x.courseCode === courseCode && x.program === program)
              if (!c) return
              const key = `${c.courseCode}_${c.program}`
              openSingleModal(key, `${c.courseCode} - ${c.title}`, assignments[key] || { lec: [], lab: [] }, c)
            }}
          />
        ) : (
        <>
        {/* Filters — single row */}
        <div id="tour-course-filters" style={{ padding: isMobile ? '10px 14px' : '12px 20px', borderBottom: `1px solid ${G.borderLight}`, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', background: 'var(--surface)' }}>
          <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 160 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            {loading ? <Skel w="100%" h={36} r={8} /> : <input className="cp-search" style={{ width: '100%', boxSizing: 'border-box' }} placeholder="Search course code or title…" value={search} onChange={e => setSearch(e.target.value)} />}
          </div>

          {!loading && programs.length > 1 && (
            <select
              className={`cp-select${progFilter !== 'All' ? ' active' : ''}`}
              value={progFilter}
              onChange={e => { setProgFilter(e.target.value); setSelected(new Set()) }}
            >
              {programs.map(p => <option key={p} value={p}>{p === 'All' ? 'All Programs' : p}</option>)}
            </select>
          )}

          {!loading && semesters.length > 1 && (
            <select
              className={`cp-select${semFilter !== 'All' ? ' active' : ''}`}
              value={semFilter}
              onChange={e => { setSemFilter(e.target.value); setSelected(new Set()) }}
            >
              {semesters.map(s => <option key={s} value={s}>{s === 'All' ? 'All Semesters' : s}</option>)}
            </select>
          )}

          {!loading && (
            <div style={{ display: 'flex', gap: 4, background: G.hover, padding: 4, borderRadius: 9, border: `1px solid ${G.border}`, flexShrink: 0 }}>
              {['All', 'Assigned', 'Unassigned'].map(status => (
                <button key={status} onClick={() => { setStatusFilter(status); setSelected(new Set()) }}
                  style={{ padding: '6px 14px', borderRadius: 7, fontSize: 12, fontWeight: statusFilter === status ? 700 : 600, background: statusFilter === status ? 'var(--surface)' : 'transparent', color: statusFilter === status ? (isDark ? 'var(--mint)' : 'var(--meadow-text)') : G.muted, border: 'none', cursor: 'pointer', boxShadow: statusFilter === status ? '0 1px 3px rgba(0,0,0,0.04)' : 'none', transition: 'all .15s', fontFamily: "'Inter', sans-serif" }}>
                  {status}
                </button>
              ))}
            </div>
          )}
        </div>
        {/* Bulk Action Bar */}
        {selected.size > 0 && (
          <div style={{ background: `linear-gradient(135deg,${G.meadowDeep},${G.inkMid})`, padding: '10px 20px', display: 'flex', alignItems: 'center', gap: 14, animation: 'fadeIn 0.15s ease' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', flex: 1 }}>{selected.size} course{selected.size !== 1 ? 's' : ''} selected</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button onClick={() => setSelected(new Set())} style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s' }}>Deselect</button>
              <button onClick={openBulkModal} style={{ background: 'var(--surface)', color: 'var(--meadow-text)', border: 'none', fontSize: 12, fontWeight: 700, padding: '6px 14px', borderRadius: 6, cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,0.1)' }}>Bulk Assign Rooms</button>
            </div>
          </div>
        )}

        {/* High-Density Data Table / Mobile Card List */}
        {isMobile ? (
          <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {loading ? (
              [...Array(5)].map((_, i) => (
                <div key={i} style={{ padding: 14, borderRadius: 10, border: `1px solid ${G.border}`, background: 'var(--bg)' }}>
                  <Skel w={110} h={18} r={4} style={{ marginBottom: 8 }} />
                  <Skel w="75%" h={14} r={4} style={{ marginBottom: 8 }} />
                  <Skel w="50%" h={26} r={6} />
                </div>
              ))
            ) : visibleCourses.length === 0 ? (
              <div style={{ padding: '48px 16px', textAlign: 'center' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: G.muted }}>No courses match your filters</div>
                <button onClick={() => { setSearch(''); setProgFilter('All'); setSemFilter('All'); setStatusFilter('All') }} style={{ fontSize: 12.5, color: 'var(--meadow-text-hover)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Inter', sans-serif", padding: 0, marginTop: 8, fontWeight: 600 }}>Clear all filters</button>
              </div>
            ) : (
              visibleCourses.map(course => {
                const key = `${course.courseCode}_${course.program}`
                const isSel = selected.has(key)
                const prefs = assignments[key] || { lec: [], lab: [] }
                const isDirty = prefs.lec?.join(',') !== original[key]?.lec?.join(',') || prefs.lab?.join(',') !== original[key]?.lab?.join(',')
                const hasRooms = prefs.lec?.length > 0 || prefs.lab?.length > 0
                return (
                  <div
                    key={key}
                    onClick={() => togOne(key)}
                    style={{
                      padding: '12px 14px', borderRadius: 11,
                      border: `1.5px solid ${isSel ? G.meadow : G.border}`,
                      background: isSel ? G.meadowSoft : 'var(--bg)',
                      display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
                        <span onClick={e => e.stopPropagation()} style={{ display: 'inline-flex' }}>
                          <Checkbox checked={isSel} onChange={() => togOne(key)} />
                        </span>
                        <span style={{ padding: '3px 8px', background: 'var(--surface)', color: G.ink, borderRadius: 6, fontSize: 12, fontWeight: 800, border: `1px solid ${G.border}` }}>
                          {course.courseCode}
                        </span>
                        {isDirty && <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B', flexShrink: 0 }} title="Unsaved change" />}
                      </div>
                      <div style={{ display: 'flex', gap: 6, fontSize: 11.5, fontWeight: 700 }}>
                        {course.unitsLecture > 0 && <span style={{ color: 'var(--meadow-text)' }}>{course.unitsLecture} Lec</span>}
                        {course.unitsLab > 0 && <span style={{ color: '#0284C7' }}>{course.unitsLab} Lab</span>}
                      </div>
                    </div>

                    <div style={{ fontWeight: 600, color: G.ink, fontSize: 13 }}>{course.title}</div>
                    <div style={{ fontSize: 11, color: G.muted2, fontWeight: 600 }}>
                      {course.program} · Yr {course.yearLevel} · {course.semester || '—'}
                    </div>

                    <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', paddingTop: 4, borderTop: `1px solid ${G.borderLight}` }}>
                      {hasRooms ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 180px' }}>
                          {prefs.lec?.length > 0 && (
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--muted)' }}>LEC</span>
                              {prefs.lec.map(r => <span key={`lec_${r}`} className="assigned-pill" style={{ background: 'var(--surface)', padding: '2px 6px', fontSize: 11 }}>{r}</span>)}
                            </div>
                          )}
                          {prefs.lab?.length > 0 && (
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--muted)' }}>LAB</span>
                              {prefs.lab.map(r => <span key={`lab_${r}`} className="assigned-pill" style={{ background: 'var(--surface)', padding: '2px 6px', fontSize: 11 }}>{r}</span>)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span style={{ fontSize: 11.5, color: G.muted2, fontStyle: 'italic' }}>No preferred rooms assigned</span>
                      )}
                      <button
                        type="button"
                        className="assign-trigger"
                        onClick={() => openSingleModal(key, `${course.courseCode} - ${course.title}`, prefs, course)}
                      >
                        {hasRooms ? 'Edit Rooms' : '+ Assign Pool'}
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        ) : (
        <div style={{ maxHeight: 550, overflowY: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 5, background: 'var(--surface)' }}>
              <tr>
                <th style={{ width: 48, padding: '12px 20px', borderBottom: `1.5px solid ${G.border}`, background: G.hover }}>
                  <div style={{ display: 'flex', justifyContent: 'center' }}><Checkbox checked={allSel} indeterminate={someSel} onChange={togAll}/></div>
                </th>
                <th style={{ padding: '12px 16px', textAlign: 'left', fontWeight: 700, color: G.muted2, fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.6px', borderBottom: `1.5px solid ${G.border}`, background: G.hover }}>Course Details</th>
                <th style={{ padding: '12px 16px', textAlign: 'left', fontWeight: 700, color: G.muted2, fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.6px', borderBottom: `1.5px solid ${G.border}`, background: G.hover, width: 140 }}>Units</th>
                <th style={{ padding: '12px 20px', textAlign: 'left', fontWeight: 700, color: G.muted2, fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.6px', borderBottom: `1.5px solid ${G.border}`, background: G.hover, width: '40%' }}>Assigned Room Pool</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [...Array(6)].map((_, i) => (
                  <tr key={i} style={{ borderBottom: `1px solid ${G.borderLight}` }}>
                    <td style={{ padding: '12px 20px' }}><Skel w={18} h={18} r={4} /></td>
                    <td style={{ padding: '12px 16px' }}>
                      <Skel w={100} h={20} r={4} style={{ marginBottom: 6 }} />
                      <Skel w="60%" h={14} r={4} />
                    </td>
                    <td style={{ padding: '12px 16px' }}><Skel w={70} h={16} r={4} /></td>
                    <td style={{ padding: '12px 20px' }}><Skel w={120} h={28} r={6} /></td>
                  </tr>
                ))
              ) : visibleCourses.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ padding: '80px 20px', textAlign: 'center' }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: G.muted }}>No courses match your filters</div>
                    <button onClick={() => { setSearch(''); setProgFilter('All'); setSemFilter('All'); setStatusFilter('All') }} style={{ fontSize: 12.5, color: 'var(--meadow-text-hover)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Inter', sans-serif", padding: 0, marginTop: 8, fontWeight: 600 }}>Clear all filters</button>
                  </td>
                </tr>
              ) : (
                visibleCourses.map((course, i) => {
                  const key = `${course.courseCode}_${course.program}`
                  const isSel = selected.has(key)
                  const prefs = assignments[key] || { lec: [], lab: [] }
                  const isDirty = prefs.lec?.join(',') !== original[key]?.lec?.join(',') || prefs.lab?.join(',') !== original[key]?.lab?.join(',')

                  return (
                    <tr key={key} className="cp-tr-hover" onClick={() => togOne(key)} style={{ background: isSel ? G.meadowSoft : 'transparent', borderBottom: i < visibleCourses.length - 1 ? `1px solid ${G.borderLight}` : 'none', cursor: 'pointer', transition: 'background .15s' }}>
                      <td style={{ padding: '12px 20px', textAlign: 'center', verticalAlign: 'middle' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'center' }}><Checkbox checked={isSel} onChange={() => togOne(key)}/></div>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={{ padding: '3px 8px', background: G.hover, color: G.ink, borderRadius: 6, fontSize: 12.5, fontWeight: 800, border: `1px solid ${G.border}` }}>{course.courseCode}</span>
                            <span style={{ fontWeight: 600, color: G.ink, fontSize: 13.5 }}>{course.title}</span>
                            {isDirty && <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B', flexShrink: 0, boxShadow: '0 0 0 2px #FEF3C7' }} title="Unsaved change" />}
                          </div>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 11.5, color: G.muted2, fontWeight: 600 }}>
                            <span style={{ color: G.muted }}>{course.program}</span>
                            <span style={{ width: 4, height: 4, borderRadius: '50%', background: G.muted2 }} />
                            <span>Yr {course.yearLevel}</span>
                            <span style={{ width: 4, height: 4, borderRadius: '50%', background: G.muted2 }} />
                            <span>{course.semester || '—'}</span>
                          </div>
                        </div>
                      </td>
                      <td style={{ padding: '12px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', gap: 8 }}>
                          {course.unitsLecture > 0 && <span style={{ color: 'var(--meadow-text)', fontWeight: 700, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><div style={{width:8,height:8,borderRadius:2,background:G.meadowSoft,border:`1px solid ${G.meadowBorder}`}}/> {course.unitsLecture}L</span>}
                          {course.unitsLab > 0 && <span style={{ color: '#38BDF8', fontWeight: 700, fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}><div style={{width:8,height:8,borderRadius:2,background:'rgba(59, 130, 246, 0.1)',border:`1px solid #BAE6FD`}}/> {course.unitsLab}L</span>}
                        </div>
                      </td>
                                            <td style={{ padding: '12px 20px', verticalAlign: 'middle' }} onClick={e => e.stopPropagation()}>
                        {prefs.lec?.length === 0 && prefs.lab?.length === 0 ? (
                          <button className="assign-trigger" onClick={() => openSingleModal(key, `${course.courseCode} - ${course.title}`, prefs, course)}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                            Assign Pool
                          </button>
                        ) : (
                          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                              {prefs.lec?.length > 0 && <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}><span style={{fontSize: 9, fontWeight: 800, color: 'var(--muted)'}}>LEC</span> {prefs.lec.slice(0, 3).map(r => <span key={`lec_${r}`} className="assigned-pill" style={{background: 'var(--surface)', padding: '2px 6px', fontSize: 11}}>{r}</span>)}{prefs.lec.length > 3 && <span style={{fontSize:11, color: 'var(--muted)'}}>+{prefs.lec.length-3}</span>}</div>}
                              {prefs.lab?.length > 0 && <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}><span style={{fontSize: 9, fontWeight: 800, color: 'var(--muted)'}}>LAB</span> {prefs.lab.slice(0, 3).map(r => <span key={`lab_${r}`} className="assigned-pill" style={{background: 'var(--surface)', padding: '2px 6px', fontSize: 11}}>{r}</span>)}{prefs.lab.length > 3 && <span style={{fontSize:11, color: 'var(--muted)'}}>+{prefs.lab.length-3}</span>}</div>}
                            </div>
                            <button onClick={() => openSingleModal(key, `${course.courseCode} - ${course.title}`, prefs, course)} style={{ border: '1px solid transparent', background: 'transparent', cursor: 'pointer', color: 'var(--meadow-text-hover)', display: 'flex', alignItems: 'center', padding: '5px', marginLeft: '4px', borderRadius: '6px', transition: 'all 0.15s' }} onMouseOver={e => {e.currentTarget.style.background = G.meadowSoft; e.currentTarget.style.borderColor = G.meadowBorder}} onMouseOut={e => {e.currentTarget.style.background = 'transparent'; e.currentTarget.style.borderColor = 'transparent'}} title="Edit Assigned Rooms">
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        )}
        </>
        )}
      </div>

      <RoomAssignModal 
        isOpen={modalState.isOpen} 
        onClose={() => setModalState(p => ({...p, isOpen: false}))} 
        title={modalState.title} 
        initialRooms={modalState.rooms} 
        lectureRooms={lecture} 
        labRooms={lab} 
        onSave={handleModalSave} 
        course={modalState.course}
        isBulk={modalState.isBulk}
        roomUsage={roomUsage}
        semFilter={semFilter}
      />

      <RoomInspectModal
        isOpen={Boolean(inspectRoom)}
        onClose={() => setInspectRoom(null)}
        roomName={inspectRoom}
        roomEntry={inspectRoom ? roomUsage?.rooms?.[inspectRoom] : null}
        capacityHours={roomUsage?.capacityHours}
        semFilter={semFilter}
      />

      <ToastContainer toasts={toasts} />

      <ActivityHistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        role="dean"
        category="rooms"
        title="Room Change History"
        subtitle="Track additions and removals to campus Lecture & Lab rooms and program room pools."
        emptyMessage="No room changes recorded yet."
      />

      {pendingLeaveAction && (
        <UnsavedChangesModal subject="your room assignments" onConfirm={confirmLeave} onCancel={cancelLeave} />
      )}
    </div>
  )
}