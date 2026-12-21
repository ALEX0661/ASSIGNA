import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useIsMobile } from '../../hooks/useIsMobile'
import {
  coordGetRooms, coordSelectRooms, coordGetSelectedRooms,
  coordGetCourses, setCoursePreferredRoom, getRoomUsage
} from '../../services/api'
import { useTour } from '../../hooks/useTour.jsx'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import UnsavedChangesModal from '../../components/common/UnsavedChangesModal'
import ActivityHistoryModal from '../../components/common/ActivityHistoryModal'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import { RoomUsageChipBadge, RoomInspectModal, RoomByRoomView, computeRoomSummary } from '../../components/common/RoomUsageWidgets'
import iconLab from '../../assets/LABROOM.png'
import iconLec from '../../assets/LECROOM.png'
import iconAssign from '../../assets/ASSIGMENT.png'
import { TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted, G, Skel, useToast, ToastContainer, Checkbox, RoomAssignModal, RoomChipList } from './parts/CoordRoomsPage.parts'

export default function CoordRoomsPage() {
  const { coordinatorProgram } = useAuth()
  const isMobile = useIsMobile(767)
  const { toasts, toast } = useToast()
  
  const [loading, setLoading] = useState(true)
  const [allRooms, setAllRooms] = useState({ lecture: [], lab: [] })
  
  const [courses, setCourses] = useState([])
  const [assignments, setAssignments] = useState({})
  const [origAssign, setOrigAssign] = useState({})
  
  // Room Config State
  const [activeTab, setActiveTab] = useState('lec')
  const [savingRooms, setSavingRooms] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [selectedRooms, setSelectedRooms] = useState({ lecture: [], lab: [] })
  const [originalRooms, setOriginalRooms] = useState({ lecture: [], lab: [] })
  
  // Table State
  const [savingAssigns, setSavingAssigns] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [semFilter, setSemFilter] = useState('All')
  const semesters = useMemo(() => ['All', ...new Set(courses.map(c => String(c.semester || '')))].filter(x => x), [courses])
  const [selectedCourses, setSelectedCourses] = useState(new Set())

  // Modal State
  const [modalState, setModalState] = useState({ isOpen: false, targetKey: null, rooms: { lec: [], lab: [] }, title: '' })
  const [roomUsage, setRoomUsage] = useState(null)
  const [viewMode, setViewMode] = useState('by-course')
  const [inspectRoom, setInspectRoom] = useState(null)

  const refreshRoomUsage = useCallback(() => {
    return getRoomUsage().then(setRoomUsage).catch(() => {})
  }, [])

  const { TourElement, startTour } = useTour('coordRooms', [
    { 
      target: '.room-card-head', 
      title: 'Select Program Rooms',
      content: 'First, choose which rooms in the campus are available for your program to use. This narrows down the master list to just your spaces.',
      placement: 'bottom'
    },
    { 
      target: '#tour-assign-section .room-card-head', 
      title: 'Assign Rooms to Courses',
      content: 'Then, assign specific room pools to your courses (like a designated lab for a coding class) so the automated scheduler knows where to place them.',
      placement: 'bottom'
    },
  ], !loading)

  

  // Load Data
  useEffect(() => {
    Promise.all([
      coordGetRooms().catch(() => ({ lecture: [], lab: [] })),
      coordGetSelectedRooms().catch(() => ({ lecture: [], lab: [] })),
      coordGetCourses().catch(() => []),
      getRoomUsage().catch(() => null),
    ]).then(([all, sel, crs, usageData]) => {
      if (usageData) setRoomUsage(usageData)
      setAllRooms(all || { lecture: [], lab: [] })
      
      const selNorm = { lecture: sel?.lecture || [], lab: sel?.lab || [] }
      setSelectedRooms(selNorm)
      setOriginalRooms({ lecture: [...selNorm.lecture], lab: [...selNorm.lab] })
      
      const crsArr = Array.isArray(crs) ? crs : []
      setCourses(crsArr)
      
      const init = {}
      crsArr.forEach(c => {
        // setCoursePreferredRoom (api.js) always writes preferredRoomLec /
        // preferredRoomLab and clears the old preferredRoom field to null.
        // Reading preferredRoom here means every assignment "disappears"
        // the moment you leave and come back, even though it saved fine.
        // Fall back to preferredRoom only for legacy rows that predate the
        // lec/lab split and were never resaved.
        const legacy = c.preferredRoom
          ? c.preferredRoom.split(',').map(s => s.trim()).filter(Boolean)
          : []
        init[c.courseCode] = {
          lec: c.preferredRoomLec
            ? c.preferredRoomLec.split(',').map(s => s.trim()).filter(Boolean)
            : legacy,
          lab: c.preferredRoomLab
            ? c.preferredRoomLab.split(',').map(s => s.trim()).filter(Boolean)
            : [],
        }
      })
      setAssignments(init)
      setOrigAssign(init)
    }).catch(() => toast('Failed to load room data. Please refresh.', 'error'))
      .finally(() => setLoading(false))
  }, [toast])

  /* ── Room Handlers ── */
  const tabRooms = activeTab === 'lec' ? allRooms.lecture : allRooms.lab
  const tabSelected = activeTab === 'lec' ? selectedRooms.lecture : selectedRooms.lab

  function toggleRoom(r) {
    const key = activeTab === 'lec' ? 'lecture' : 'lab'
    setSelectedRooms(prev => {
      const cur = prev[key] || []
      const next = cur.includes(r) ? cur.filter(x => x !== r) : [...cur, r]
      return { ...prev, [key]: next }
    })
  }

  function selectAll() {
    const key = activeTab === 'lec' ? 'lecture' : 'lab'
    setSelectedRooms(prev => ({ ...prev, [key]: [...tabRooms] }))
  }

  function deselectAll() {
    const key = activeTab === 'lec' ? 'lecture' : 'lab'
    setSelectedRooms(prev => ({ ...prev, [key]: [] }))
  }

  const roomsDirty = useMemo(() => {
    return selectedRooms.lecture.join(',') !== originalRooms.lecture.join(',') || 
           selectedRooms.lab.join(',') !== originalRooms.lab.join(',')
  }, [selectedRooms, originalRooms])

  function discardRooms() {
    setSelectedRooms({ lecture: [...originalRooms.lecture], lab: [...originalRooms.lab] })
  }

  async function handleSaveRooms() {
    setSavingRooms(true)
    try { 
      await coordSelectRooms({ lecture: selectedRooms.lecture, lab: selectedRooms.lab })
      setOriginalRooms({ lecture: [...selectedRooms.lecture], lab: [...selectedRooms.lab] })
      toast('Rooms saved successfully', 'success')
      refreshRoomUsage()
    }
    catch (err) { toast('Failed to save rooms.', 'error') }
    finally { setSavingRooms(false) }
  }

  /* ── Assignment Handlers ── */
  const dirtyKeys = useMemo(() => Object.keys(assignments).filter(k => assignments[k]?.lec?.join(',') !== origAssign[k]?.lec?.join(',') || assignments[k]?.lab?.join(',') !== origAssign[k]?.lab?.join(',')), [assignments, origAssign])

  const hasUnsavedChanges = roomsDirty || dirtyKeys.length > 0

  const { pendingLeaveAction, confirmLeave, cancelLeave } = useUnsavedChangesGuard(hasUnsavedChanges, 'coordRoomsUnsavedGuard')

  const visibleCourses = useMemo(() => {
    const q = search.toLowerCase().trim()
    return courses.filter(c => {
      const isAssigned = assignments[c.courseCode]?.lec?.length > 0 || assignments[c.courseCode]?.lab?.length > 0
      
      if (semFilter !== 'All' && String(c.semester || '') !== semFilter) return false
        if (statusFilter === 'Assigned' && !isAssigned) return false
      if (statusFilter === 'Unassigned' && isAssigned) return false
      if (q && !c.courseCode.toLowerCase().includes(q) && !(c.courseTitle || c.title || '').toLowerCase().includes(q)) return false
      return true
    })
  }, [courses, search, statusFilter, assignments, semFilter])

  const visibleKeys = visibleCourses.map(c => c.courseCode)
  const allSel = visibleKeys.length > 0 && visibleKeys.every(k => selectedCourses.has(k))
  const someSel = visibleKeys.some(k => selectedCourses.has(k)) && !allSel

  const togAll = () => allSel 
    ? setSelectedCourses(p => { const n = new Set(p); visibleKeys.forEach(k => n.delete(k)); return n })
    : setSelectedCourses(p => { const n = new Set(p); visibleKeys.forEach(k => n.add(k)); return n })
  const togOne = k => setSelectedCourses(p => { const n = new Set(p); n.has(k) ? n.delete(k) : n.add(k); return n })

  // Modal Openers
  const openSingleModal = (key, title, currentRooms, course) => {
    setModalState({ isOpen: true, targetKey: key, title, rooms: currentRooms, course, isBulk: false })
  }

  const openBulkModal = () => {
    setModalState({ isOpen: true, targetKey: 'BULK', title: `Bulk assign for ${selectedCourses.size} courses`, rooms: { lec: [], lab: [] } })
  }

  const handleModalSave = (selectedModalRooms) => {
    if (modalState.targetKey === 'BULK') {
      setAssignments(prev => {
        const next = { ...prev }
        selectedCourses.forEach(k => next[k] = selectedModalRooms)
        return next
      })
      setSelectedCourses(new Set())
      toast(`Updated assignments for ${selectedCourses.size} courses`, 'success')
    } else {
      setAssignments(prev => ({ ...prev, [modalState.targetKey]: selectedModalRooms }))
    }
    setModalState(p => ({ ...p, isOpen: false }))
  }

  function resetDirty() {
    setAssignments({ ...origAssign })
  }

  async function handleSaveAssignments() {
    if (dirtyKeys.length === 0) return
    setSavingAssigns(true)
    
    try {
      await Promise.all(dirtyKeys.map(k => 
        setCoursePreferredRoom(k, coordinatorProgram, assignments[k])
      ))
      setOrigAssign(prev => ({ ...prev, ...assignments })) 
      toast('Assignments updated successfully', 'success')
      refreshRoomUsage()
    } catch (err) {
      toast('Failed to save room assignments', 'error')
    } finally {
      setSavingAssigns(false)
    }
  }

  return (
    <div className="page" style={{ fontFamily:"'Inter', sans-serif", background: G.bg, minHeight: '100%', padding: isMobile ? '14px 12px' : '32px 40px', maxWidth: '100%', boxSizing: 'border-box' }}>
      {TourElement}
      {/* ── Top Row: Ultra-Compact Room Configuration ── */}
      <div className="room-card" style={{ marginBottom: isMobile ? 16 : 24 }}>
        <div className="room-card-head" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: isMobile ? 12 : 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: G.meadowSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${G.meadowBorder}`, flexShrink: 0 }}>
              <img src={activeTab === 'lec' ? iconLec : iconLab} alt="Rooms" style={{ width: 22, height: 22, objectFit: 'contain' }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 16, fontWeight: 800, color: G.ink }}>
                Room Selection
                <ReadinessInfoBadge
                  label="About room selection badges"
                  title="Room selection badges"
                  items={[
                    { key: 'programs', label: 'X programs', text: 'Other programs that also selected this room in their general room pool (no courses pinned here yet).' },
                    { key: 'courses', label: 'X courses', text: 'Specific courses already assigned to this room across the department.' },
                  ]}
                  note="Click any badge inside a room chip to see which programs and courses use it."
                />
              </div>
              <div style={{ fontSize: 12.5, color: G.muted }}>Choose which rooms the solver can use for your program</div>
            </div>
          </div>
          
          {/* Header Save Bar Logic for Campus Rooms */}
          {!loading && roomsDirty ? (
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 10 : 16, background: 'rgba(245, 158, 11, 0.05)', padding: isMobile ? '10px 12px' : '8px 16px', borderRadius: '10px', border: '1px solid #FDE68A', animation: 'fadeIn 0.2s ease-out', width: isMobile ? '100%' : 'auto', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 24, height: 24, borderRadius: 6, background: 'rgba(245, 158, 11, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #FCD34D', flexShrink: 0 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <span style={{ fontSize: 13, color: G.ink, fontWeight: 600, fontFamily: "'Inter', sans-serif" }}>
                  <strong style={{ color: '#F59E0B' }}>Unsaved</strong> room selection changes
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 8 : 16, width: isMobile ? '100%' : 'auto' }}>
              <div className="room-tabs">
                <button className={`room-tab ${activeTab === 'lec' ? 'active' : ''}`} onClick={() => setActiveTab('lec')}>
                  Lecture ({loading ? '...' : allRooms.lecture.length})
                </button>
                <button className={`room-tab ${activeTab === 'lab' ? 'active' : ''}`} onClick={() => setActiveTab('lab')}>
                  Laboratory ({loading ? '...' : allRooms.lab.length})
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn-outline" onClick={selectAll} disabled={loading} style={{ padding: '5px 11px', fontSize: 11.5 }}>Select All</button>
                <button className="btn-outline" onClick={deselectAll} disabled={loading} style={{ padding: '5px 11px', fontSize: 11.5 }}>Deselect All</button>
                <button
                  type="button"
                  className="btn-outline"
                  onClick={() => setShowHistory(true)}
                  title="View room change history"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 11px', fontSize: 11.5 }}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />
                  </svg>
                  History
                </button>
              </div>
            </div>
          )}
        </div>

        <div style={{ padding: '16px 20px', background: G.surface }}>
          {loading ? (
            <div className="chip-container">{[1,2,3,4,5].map(i => <Skel key={i} w={90} h={32} r={8} />)}</div>
          ) : tabRooms.length === 0 ? (
            <div style={{ fontSize: 13, color: G.muted, padding: '12px', textAlign: 'center' }}>No rooms available in this category.</div>
          ) : (
            <div className="chip-container">
              {tabRooms.map(r => {
                const isSel = tabSelected.includes(r)
                const usageSummary = roomUsage?.rooms?.[r]
                  ? computeRoomSummary(roomUsage.rooms[r], roomUsage.capacityHours, semFilter, coordinatorProgram)
                  : null
                return (
                  <span key={r} className={`room-chip${isSel ? '' : ' unselected'}`} onClick={() => toggleRoom(r)}>
                    {isSel && <span className="room-chip-idx">{tabSelected.indexOf(r) + 1}</span>}
                    {r}
                    <RoomUsageChipBadge summary={usageSummary} isProgramView onInspect={() => setInspectRoom(r)} />
                    {isSel
                      ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={G.meadow} strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                      : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                    }
                  </span>
                )
              })}
            </div>
          )}
          {!loading && tabSelected.length > 0 && (
            <div style={{ marginTop: 10, fontSize: 12, color: G.muted }}>
              {tabSelected.length} of {tabRooms.length} rooms selected
            </div>
          )}
        </div>
      </div>

      {/* ── Bottom Row: High-Density Course Assignments ── */}
      <div id="tour-assign-section" className="room-card" style={{ position: 'relative' }}>
        
        {/* Course Assignment Header - Now with Save/Discard Controls */}
        <div className="room-card-head" style={{ padding: isMobile ? '14px' : '16px 20px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 12 : 16 }}>
          <div style={{ width: 40, height: 40, borderRadius: 10, background: G.hover, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${G.border}`, color: G.muted, flexShrink: 0 }}>
            <img src={iconAssign} alt="Assignments" style={{ width: 22, height: 22, objectFit: 'contain' }} />
          </div>
          <div style={{ flex: 1, minWidth: '180px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 16, fontWeight: 800, color: G.ink }}>
              Course Room Assignment Pool
              <ReadinessInfoBadge
                label="About shared room visibility"
                title="Shared room visibility"
                items={[
                  { key: 'readonly', label: 'Other programs', text: 'Appear read-only in By Room view so you can spot shared demand before pinning courses.' },
                  { key: 'peak', label: 'All semesters', text: 'Shows each room’s peak single-semester load so terms are never summed together.' },
                ]}
                note="Adding 2+ rooms to a course pool helps the solver avoid conflicts."
              >
                See which rooms other programs have opted into or assigned courses to before pinning your own.
              </ReadinessInfoBadge>
            </div>
            <div style={{ fontSize: 12.5, color: G.muted }}>
              {loading ? <Skel w={240} h={12} /> : 'Assign room pools per course or inspect shared demand by room.'}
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
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 10 : 16, background: 'rgba(245, 158, 11, 0.05)', padding: isMobile ? '10px 12px' : '8px 16px', borderRadius: '10px', border: '1px solid #FDE68A', animation: 'fadeIn 0.2s ease-out', width: isMobile ? '100%' : 'auto', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 24, height: 24, borderRadius: 6, background: 'rgba(245, 158, 11, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid #FCD34D', flexShrink: 0 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <span style={{ fontSize: 13, color: G.ink, fontWeight: 600, fontFamily: "'Inter', sans-serif" }}>
                  <strong style={{ color: '#F59E0B' }}>{dirtyKeys.length}</strong> unsaved change{dirtyKeys.length !== 1 ? 's' : ''}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
            roomsByType={allRooms}
            semesters={semesters}
            semFilter={semFilter}
            onSemFilterChange={(v) => { setSemFilter(v); setSelectedCourses(new Set()) }}
            currentProgram={coordinatorProgram}
            loading={loading}
            isMobile={isMobile}
            onInspectRoom={setInspectRoom}
            onEditCourse={(courseCode) => {
              const c = courses.find(x => x.courseCode === courseCode)
              if (!c) return
              openSingleModal(c.courseCode, `${c.courseCode} - ${c.courseTitle || c.title || ''}`, assignments[c.courseCode] || { lec: [], lab: [] }, c)
            }}
          />
        ) : (
        <>
        {/* Filters */}
        <div style={{ padding: isMobile ? '12px 14px' : '14px 20px', borderBottom: `1px solid ${G.borderLight}`, display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--surface)' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 160, width: isMobile ? '100%' : 'auto' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              {loading ? <Skel w="100%" h={36} r={8} /> : <input className="cp-search" style={{ width: '100%', boxSizing: 'border-box' }} placeholder="Search course code or title…" value={search} onChange={e => setSearch(e.target.value)} />}
            </div>
            
            {!loading && (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', background: G.hover, padding: 4, borderRadius: 9, border: `1px solid ${G.border}`, width: isMobile ? '100%' : 'auto' }}>
                {['All', 'Assigned', 'Unassigned'].map(status => (
                  <button key={status} onClick={() => { setStatusFilter(status); setSelectedCourses(new Set()) }} 
                    style={{ flex: isMobile ? 1 : 'initial', padding: '6px 14px', borderRadius: 7, fontSize: 12, fontWeight: statusFilter === status ? 700 : 600, background: statusFilter === status ? 'var(--surface)' : 'transparent', color: statusFilter === status ? 'var(--meadow-text)' : G.muted, border: 'none', cursor: 'pointer', boxShadow: statusFilter === status ? '0 1px 3px rgba(0,0,0,0.04)' : 'none', transition: 'all .15s', fontFamily: "'Inter', sans-serif" }}>
                    {status}
                  </button>
                ))}
              </div>
            )}
          </div>


        
            {!loading && semesters.length > 1 && (
              <div className="mobile-pill-scroll" style={{ display:'flex', gap:8, flexWrap: isMobile ? 'nowrap' : 'wrap', alignItems: 'center', paddingTop: 4 }}>
                <span style={{ fontSize: 11, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', marginRight: 4, flexShrink: 0 }}>Semester:</span>
                {semesters.map(s => (
                  <button key={s} 
                    onClick={() => { setSemFilter(s); setSelectedCourses(new Set()) }}
                    style={{ flexShrink: 0, padding: '5px 12px', borderRadius: 99, fontSize: 11.5, fontWeight: semFilter === s ? 700 : 600, background: semFilter === s ? G.meadowSoft : 'var(--surface)', color: semFilter === s ? 'var(--meadow-text)' : G.muted, border: `1px solid ${semFilter === s ? G.meadowBorder : G.border}`, cursor: 'pointer', transition: 'all .15s', fontFamily: "'Inter',sans-serif" }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
        </div>
          {/* Bulk Action Bar */}
        {selectedCourses.size > 0 && (
          <div style={{ background: `linear-gradient(135deg,${G.meadowDeep},${G.inkMid})`, padding: isMobile ? '10px 14px' : '10px 20px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: isMobile ? 10 : 14, animation: 'fadeIn 0.15s ease' }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#fff', flex: '1 1 140px' }}>{selectedCourses.size} course{selectedCourses.size !== 1 ? 's' : ''} selected</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button onClick={() => setSelectedCourses(new Set())} style={{ background: 'transparent', border: 'none', color: 'rgba(255,255,255,0.8)', fontSize: 12, fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s' }}>Deselect</button>
              <button onClick={openBulkModal} style={{ background: 'var(--surface)', color: 'var(--meadow-text)', border: 'none', fontSize: 12, fontWeight: 700, padding: '7px 14px', borderRadius: 6, cursor: 'pointer', boxShadow: '0 2px 6px rgba(0,0,0,0.1)' }}>Bulk Assign Rooms</button>
            </div>
          </div>
        )}

        {isMobile ? (
          <div style={{ display: 'flex', flexDirection: 'column', background: 'var(--surface)' }}>
            {!loading && visibleCourses.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: G.hover, borderBottom: `1px solid ${G.border}` }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, fontWeight: 700, color: G.muted, cursor: 'pointer' }}>
                  <Checkbox checked={allSel} indeterminate={someSel} onChange={togAll} />
                  Select all ({visibleCourses.length})
                </label>
                <span style={{ fontSize: 11.5, color: G.muted2 }}>Tap card to select</span>
              </div>
            )}
            {loading ? (
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[...Array(5)].map((_, i) => (
                  <div key={i} style={{ padding: 14, borderRadius: 10, border: `1px solid ${G.borderLight}`, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Skel w={110} h={20} r={4} />
                    <Skel w="75%" h={14} r={4} />
                    <Skel w={130} h={28} r={6} />
                  </div>
                ))}
              </div>
            ) : visibleCourses.length === 0 ? (
              <div style={{ padding: '48px 16px', textAlign: 'center' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: G.muted }}>No courses match your filters</div>
                <button onClick={() => { setSearch(''); setStatusFilter('All'); setSemFilter('All') }} style={{ fontSize: 12.5, color: 'var(--meadow-text-hover)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Inter', sans-serif", padding: 0, marginTop: 8, fontWeight: 600 }}>Clear all filters</button>
              </div>
            ) : (
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {visibleCourses.map(course => {
                  const key = course.courseCode
                  const isSel = selectedCourses.has(key)
                  const prefs = assignments[key] || { lec: [], lab: [] }
                  const isDirty = prefs.lec?.join(',') !== origAssign[key]?.lec?.join(',') || prefs.lab?.join(',') !== origAssign[key]?.lab?.join(',')
                  const title = course.courseTitle || course.title || ''

                  return (
                    <div
                      key={key}
                      onClick={() => togOne(key)}
                      style={{
                        padding: 14,
                        borderRadius: 12,
                        border: `1.5px solid ${isSel ? G.meadow : G.border}`,
                        background: isSel ? G.meadowSoft : 'var(--surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                        <div style={{ paddingTop: 2 }} onClick={e => e.stopPropagation()}>
                          <Checkbox checked={isSel} onChange={() => togOne(key)} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 4 }}>
                            <span style={{ padding: '3px 8px', background: G.hover, color: G.ink, borderRadius: 6, fontSize: 12, fontWeight: 800, border: `1px solid ${G.border}` }}>{course.courseCode}</span>
                            {isDirty && <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B', boxShadow: '0 0 0 2px #FEF3C7' }} title="Unsaved change" />}
                            {course.unitsLecture > 0 && <span style={{ color: 'var(--meadow-text)', fontWeight: 700, fontSize: 11.5 }}>{course.unitsLecture}L</span>}
                            {course.unitsLab > 0 && <span style={{ color: '#38BDF8', fontWeight: 700, fontSize: 11.5 }}>{course.unitsLab} Lab</span>}
                          </div>
                          <div style={{ fontWeight: 600, color: G.ink, fontSize: 13.5, lineHeight: 1.35 }}>{title}</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, color: G.muted2, fontWeight: 600, marginTop: 4 }}>
                            <span style={{ color: G.muted }}>{course.program || coordinatorProgram}</span>
                            <span>•</span>
                            <span>Yr {course.yearLevel || '—'}</span>
                            <span>•</span>
                            <span>{course.semester || '—'}</span>
                          </div>
                        </div>
                      </div>

                      <div onClick={e => e.stopPropagation()} style={{ paddingTop: 8, borderTop: `1px solid ${G.borderLight}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        {prefs.lec?.length === 0 && prefs.lab?.length === 0 ? (
                          <button className="assign-trigger" onClick={() => openSingleModal(key, `${course.courseCode} - ${course.title}`, prefs, course)} style={{ width: '100%', justifyContent: 'center', padding: '8px 12px' }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                            Assign Pool
                          </button>
                        ) : (
                          <>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 160px', minWidth: 0 }}>
                              {prefs.lec?.length > 0 && (
                                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                                  <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--muted)' }}>LEC</span>
                                  {prefs.lec.slice(0, 3).map(r => <span key={`lec_${r}`} className="assigned-pill" style={{ background: 'var(--surface)', padding: '2px 6px', fontSize: 11 }}>{r}</span>)}
                                  {prefs.lec.length > 3 && <span style={{ fontSize: 11, color: 'var(--muted)' }}>+{prefs.lec.length - 3}</span>}
                                </div>
                              )}
                              {prefs.lab?.length > 0 && (
                                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                                  <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--muted)' }}>LAB</span>
                                  {prefs.lab.slice(0, 3).map(r => <span key={`lab_${r}`} className="assigned-pill" style={{ background: 'var(--surface)', padding: '2px 6px', fontSize: 11 }}>{r}</span>)}
                                  {prefs.lab.length > 3 && <span style={{ fontSize: 11, color: 'var(--muted)' }}>+{prefs.lab.length - 3}</span>}
                                </div>
                              )}
                            </div>
                            <button className="btn-outline" onClick={() => openSingleModal(key, `${course.courseCode} - ${course.title}`, prefs, course)} style={{ padding: '6px 10px', fontSize: 11.5 }}>
                              Edit Rooms
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
        /* High-Density Data Table */
        <div className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Course room assignment pool" style={{ maxHeight: 550, overflowY: 'auto' }}>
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
                    <button onClick={() => { setSearch(''); setStatusFilter('All'); setSemFilter('All') }} style={{ fontSize: 12.5, color: 'var(--meadow-text-hover)', background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Inter', sans-serif", padding: 0, marginTop: 8, fontWeight: 600 }}>Clear all filters</button>
                  </td>
                </tr>
              ) : (
                visibleCourses.map((course, i) => {
                  const key = course.courseCode
                  const isSel = selectedCourses.has(key)
                  const prefs = assignments[key] || { lec: [], lab: [] }
                  const isDirty = prefs.lec?.join(',') !== origAssign[key]?.lec?.join(',') || prefs.lab?.join(',') !== origAssign[key]?.lab?.join(',')
                  const title = course.courseTitle || course.title || ''

                  return (
                    <tr key={key} className="cp-tr-hover" onClick={() => togOne(key)} style={{ background: isSel ? G.meadowSoft : 'transparent', borderBottom: i < visibleCourses.length - 1 ? `1px solid ${G.borderLight}` : 'none', cursor: 'pointer', transition: 'background .15s' }}>
                      <td style={{ padding: '12px 20px', textAlign: 'center', verticalAlign: 'middle' }} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'center' }}><Checkbox checked={isSel} onChange={() => togOne(key)}/></div>
                      </td>
                      <td style={{ padding: '12px 16px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={{ padding: '3px 8px', background: G.hover, color: G.ink, borderRadius: 6, fontSize: 12.5, fontWeight: 800, border: `1px solid ${G.border}` }}>{course.courseCode}</span>
                            <span style={{ fontWeight: 600, color: G.ink, fontSize: 13.5 }}>{title}</span>
                            {isDirty && <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#F59E0B', flexShrink: 0, boxShadow: '0 0 0 2px #FEF3C7' }} title="Unsaved change" />}
                          </div>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 11.5, color: G.muted2, fontWeight: 600 }}>
                            <span style={{ color: G.muted }}>{course.program || coordinatorProgram}</span>
                            <span style={{ width: 4, height: 4, borderRadius: '50%', background: G.muted2 }} />
                            <span>Yr {course.yearLevel || '—'}</span>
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
        lectureRooms={selectedRooms.lecture} 
        labRooms={selectedRooms.lab} 
        onSave={handleModalSave} 
        course={modalState.course}
        isBulk={modalState.isBulk}
        roomUsage={roomUsage}
        semFilter={semFilter}
        currentProgram={coordinatorProgram}
      />

      <RoomInspectModal
        isOpen={Boolean(inspectRoom)}
        onClose={() => setInspectRoom(null)}
        roomName={inspectRoom}
        roomEntry={inspectRoom ? roomUsage?.rooms?.[inspectRoom] : null}
        capacityHours={roomUsage?.capacityHours}
        semFilter={semFilter}
        currentProgram={coordinatorProgram}
      />

      <ToastContainer toasts={toasts} />

      <ActivityHistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        role="coordinator"
        category="rooms"
        title="Room Change History"
        subtitle="Track changes to campus rooms and your program's room pool selection."
        emptyMessage="No room changes recorded yet."
      />

      {pendingLeaveAction && (
        <UnsavedChangesModal subject="your room assignments" onConfirm={confirmLeave} onCancel={cancelLeave} />
      )}
    </div>
  )
}