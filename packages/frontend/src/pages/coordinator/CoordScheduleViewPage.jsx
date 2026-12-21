import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useScheduleStore } from '../../store/scheduleStore'
import { useAuth } from '../../hooks/useAuth'
import {
  coordLoadSchedule, coordSaveScheduleInPlace, coordOverrideSession,
  coordSubmitSchedule, coordUnsubmitSchedule, coordDeleteSchedule, coordGetRooms,
  coordRestoreScheduleVersion, coordGetScheduleVersionDiff,
  coordGetSubmittedSchedule, coordListSchedules, coordCheckTurn,
  coordRenameSchedule, loadSaved, coordGetFaculty, coordGetCourses
} from '../../services/api'
import { coordGetSettings } from '../../services/api'
import { buildConflictMap, DAYS, getEventId, getMergedIds, joinAdjacentHalves, svIsOtherDept } from '../../components/schedule-view/svHelpers'
import { TV, ConflictSummaryBar, Toast, FilterButton, FilterRow, PendingChangesBar, PendingChangesModal, ProgramLegend, ModalOverlay, ModalHeader, InfoBadge } from '../../components/schedule-view/svPrimitives'
import { useFilters, useDragDrop } from '../../components/schedule-view/svHooks'
import { FilterModal, FacultyFilterModal, RoomFilterModal, OverrideConfirmModal, DeleteScheduleModal } from '../../components/schedule-view/FilterModals'
import TimeGrid from '../../components/schedule-view/TimeGrid'
import SessionModal from '../../components/schedule-view/SessionModal'
import PolicyComplianceBox from '../../components/schedule-view/PolicyComplianceBox'
import { auditSchedulePolicy } from '../../utils/policyAudit'
import VersionHistoryModal from '../../components/schedule-view/VersionHistoryModal'
import { computeRoomAvailability } from '../../utils/roomAvailability'
import { exportScheduleToExcel } from '../../utils/exportScheduleToExcel'
import { exportAvailableRoomsToExcel } from '../../utils/exportAvailableRoomsToExcel'
import { exportScheduleToPDF } from '../../utils/exportScheduleToPDF'
import { useTour } from '../../hooks/useTour.jsx'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard' // adjust path to match your project structure
import UnsavedChangesModal from '../../components/common/UnsavedChangesModal' // adjust path to match your project structure
import scheduleImage from '../../assets/SCHEDULE.png'
import { MASTER_VIEW_ID, TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted, Spinner, flashCard, EmptyState, StatsRow, SmartSaveButton, VersionHistory, parseBackendDate, formatTimeAgo, ExportMenuButton, svIsTBA } from './parts/CoordScheduleViewPage.parts'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useLandscapeMaximize } from '../../hooks/useLandscapeMaximize'

export default function CoordScheduleViewPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { search } = useLocation()
  const overlayId = new URLSearchParams(search).get('overlay')
  const isFinalType = new URLSearchParams(search).get('type') === 'final'
  const { coordinatorProgram } = useAuth()
  const { events:storeEvents, scheduleName:storeName, scheduleId:storeId, setEvents, setName, setId } = useScheduleStore()

  const initialEvents = storeId === id ? storeEvents : []
  const initialName   = storeId === id ? storeName : null

  const [localEvents,       setLocalEvents]   = useState(initialEvents)
  const [pristineEvents,    setPristineEvents]  = useState([])
  const [past,              setPast]          = useState([])
  const [future,            setFuture]        = useState([])
  const [masterRooms,       setMasterRooms]   = useState({ lecture:[], lab:[] })
  const [masterFacultyList, setMasterFaculty] = useState([])
  const [activeName,        setActiveName]    = useState(initialName)
  const [isEditingName,     setIsEditingName] = useState(false)
  const [tempName,          setTempName]      = useState('')
  const [renameState,       setRenameState]   = useState('idle') // 'idle' | 'saving' | 'error'
  const [schedAY,           setSchedAY]       = useState('')
  const [schedSem,          setSchedSem]      = useState('')
  const [activeDay,         setActiveDay]     = useState('Monday')
  const [initLoading,       setInitLoading]   = useState(true)
  const [loading,           setLoading]       = useState(false)
  const [saveState,         setSaveState]     = useState('idle')
  const [error,             setError]         = useState(null)
  const [selectedEvent,     setSelectedEvent] = useState(null)
  const [viewMode,          setViewMode]      = useState('grid')
  const [gridSize,          setGridSize]       = useState('normal') // 'compact' | 'normal' | 'maximize'
  const [maximizeDensity,   setMaximizeDensity] = useState('normal') // density inside fullscreen: 'compact' | 'normal'
  const [maximizeFilterOpen, setMaximizeFilterOpen] = useState(false)
  const isMobile = useIsMobile(767)
  const { overlayStyle, isCompactLandscape, enterLandscapeMaximize, exitLandscapeMaximize } = useLandscapeMaximize(gridSize === 'maximize')
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const [openModal,         setOpenModal]     = useState(null)
  const [showPendingModal,  setShowPendingModal] = useState(false)
  const [filterMerged,      setFilterMerged]  = useState(false)
  const [filterExtUnassigned, setFilterExtUnassigned] = useState(false) // TBA sessions of external-department (minor) courses
  const [filterLec,         setFilterLec]     = useState(false)
  const [filterLab,         setFilterLab]     = useState(false)
  const [showAvailableOnly, setShowAvailableOnly] = useState(false)
  const [filterPolicyNotes, setFilterPolicyNotes] = useState(false)
  const [schedulingPolicy,  setSchedulingPolicy]  = useState(null)
  const [masterCoursesList, setMasterCoursesList] = useState([])

  const { TourElement, startTour } = useTour('coordScheduleView', [
    {
      target: '#tour-sv-save',
      title: 'Saving & Schedule Actions',
      content: 'Save here once you\'ve made changes. History shows past versions you can restore, the copy icon duplicates the whole schedule, and Export downloads it as Excel.',
      disableBeacon: true,
      placement: 'bottom',
    },
    {
      target: '#tour-sv-pending',
      title: 'Pending Changes & Auto-Save',
      content: 'Every drag-and-drop move is queued here first, not saved instantly. It auto-saves 5 seconds after your last move — or click Save Now to push immediately, or Revert All to undo every queued move and go back to the last saved state.',
      placement: 'bottom',
    },
    {
      target: '#tour-sv-filters',
      title: 'Search & Filters',
      content: 'Search by course, block, or faculty, or narrow the view by program, year, block, session type, faculty, or room. Use the found counter to jump between matches, and the Conflicts, Unassigned and Ext. dept toggles to isolate sessions that need attention.',
      disableBeacon: true,
      placement: 'bottom',
    },
    {
      target: '#tour-sv-days',
      title: 'Day Selector',
      content: 'The grid, filters, and conflict count only ever show one day at a time — switch days here. The small number on each button is how many sessions fall on that day given your current filters.',
      placement: 'bottom',
    },
    {
      target: '#tour-sv-viewmode',
      title: 'Grid vs. List',
      content: 'Grid view lays sessions out spatially by room and time — best for drag-and-drop. List view is a sortable table of the same day\'s sessions — better for scanning or bulk review.',
      placement: 'bottom',
    },
    {
      target: '#tour-sv-grid',
      title: 'Interactive Grid',
      content: 'Drag and drop sessions to assign faculty, change rooms, or move timeslots. The system will warn you if you create a conflict, and you can click any card for its full details.',
      placement: 'left',
    },
    {
      target: '#tour-sv-conflicts',
      title: 'Conflict Detection',
      content: 'This summarizes every Room, Section, and Faculty conflict on the active day. Conflicts are detected automatically whenever two sessions overlap in time — a shared room, a section double-booked in two places at once, or a faculty member assigned to two sessions simultaneously.',
      disableBeacon: true,
      placement: 'bottom',
    },
    {
      target: '#tour-sv-master-overlay',
      title: 'Overlay Master Schedule',
      content: 'Toggle this to see all other approved programs\' sessions laid over your schedule in a striped/hatched style. This helps you spot room and faculty conflicts with the rest of the master schedule — any overlap will be highlighted in red. Only sessions from the same term are shown.',
      placement: 'bottom',
    },
  ], !loading)

  

  /* ── Schedule status (draft / submitted / approved) ─────────────────────── */
  const [status,            setStatus]        = useState('draft')
  const [scheduleMeta,      setScheduleMeta]  = useState(null)
  const [actionState,       setActionState]   = useState('idle') 
  const [actionError,       setActionError]   = useState('') 
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [showVersionHistory, setShowVersionHistory] = useState(false)
  
  const [roundTerm,         setRoundTerm]     = useState(null)
  const [isMyTurn,          setIsMyTurn]      = useState(true) // true until loaded, so we don't flash a false block

  useEffect(() => {
    coordCheckTurn().then(t => {
      if (t) {
        setRoundTerm({ academicYear: t.academicYear, semester: t.semester })
        setIsMyTurn(Boolean(t.isMyTurn))
      }
    }).catch(() => {})
  }, [])

  const isMasterView = id === MASTER_VIEW_ID
  const locked = (isMasterView && !overlayId) || isFinalType || status !== 'draft'

  const isActiveTerm = Boolean(roundTerm && schedAY === roundTerm.academicYear && schedSem === roundTerm.semester)
  const canSubmit = isActiveTerm && isMyTurn
  const [globalStartHour,   setGlobalStartHour] = useState(7)
  const [globalEndHour,     setGlobalEndHour]   = useState(21)

  /* ── Bootstrap ──────────────────────────────────────────────────────────── */
  useEffect(() => {
    Promise.all([
      coordGetRooms(),
      coordGetFaculty(),
      coordGetSettings().catch(() => null),
      coordGetCourses ? coordGetCourses().catch(() => []) : Promise.resolve([]),
    ])
      .then(([r, f, t, crs]) => { 
        setMasterRooms(r); 
        setMasterFaculty(f);
        if (t && t.time) {
          if (t.time.start_time != null) setGlobalStartHour(Number(t.time.start_time));
          if (t.time.end_time != null) setGlobalEndHour(Number(t.time.end_time));
        }
        if (t && t.schedulingPolicy) setSchedulingPolicy(t.schedulingPolicy.policy ?? t.schedulingPolicy);
        if (Array.isArray(crs)) setMasterCoursesList(crs);
      })
      .catch(() => {})
      .finally(() => setInitLoading(false))
  }, [])

  /* ── Load schedule (pinned to the route's :id — no schedule switcher) ─────
     :id === 'master' is a special case: instead of one draft/submitted doc,
     it pulls the merged events from every program already approved ahead of
     this coordinator in the queue. There's no doc behind it, so it's always
     rendered read-only (status is forced to 'approved', which the header/
     save/submit logic below already treats as locked). */
  async function loadSchedule() {
    if (!id) return
    // Snapshot which id this call is for. The page stays mounted across
    // /coordinator/schedules/:id navigations (only the param changes), so
    // if the user views schedule A then quickly views schedule B, both
    // requests can be in flight at once. Without this guard, whichever
    // response happens to resolve LAST wins and gets painted onto the
    // screen — even if it's the stale one for A while the URL (and `id`)
    // has already moved on to B. Every state-writing branch below checks
    // `requestId !== id` right before committing and bails out if this
    // call has been superseded by a newer navigation.
    const requestId = id
    setLoading(true); setError(null); setSaveState('idle')
    try {
      if (isFinalType) {
        const data = await loadSaved(id).catch(() => null)
        if (requestId !== id) return
        const evs = joinAdjacentHalves(data?.schedule || [])
        setLocalEvents(evs)
        setEvents(evs); setPristineEvents(evs);
        setId(id)
        setPast([]); setFuture([])
        
        setActiveName(data?.name || id); setName(data?.name || id)
        setSchedAY(data?.academicYear || ''); setSchedSem(data?.semester || '')
        setStatus('approved')
        setHasUnsavedChanges(false)
        setScheduleMeta({
          version: data?.version || 1, savedAt: data?.updatedAt || data?.createdAt || null, eventCount: evs.length,
          versionHistory: data?.versionHistory || [], restoredFromVersion: null, restoredAt: null,
        })
      } else if (isMasterView) {
        // The queue endpoint only returns programs already approved *ahead*
        // of this coordinator — it never includes this coordinator's own
        // schedule, even once it's approved too. Pull that in separately
        // and merge it in so "Combined Schedule (Approved So Far)" actually
        // includes your own approved schedule once you have one. Scoped to
        // the *active queue's* academic term only — a coordinator can have
        // approved schedules from unrelated past/future terms sitting in
        // "My Schedules", and those must never bleed into this term's view.
        const [data, mine, turn] = await Promise.all([
          coordGetSubmittedSchedule(true).catch(() => null),
          coordListSchedules().catch(() => []),
          coordCheckTurn().catch(() => null),
        ])
        if (requestId !== id) return // superseded by a newer navigation — drop this stale response
        const queueEvents = data?.schedule || []
        const approvedInMaster = data?.approvedPrograms || []
        const roundAY = turn?.academicYear
        const roundSem = turn?.semester
        const myProgram = turn?.queue?.find(q =>
          (typeof q === 'string' ? q : q.program) === (coordinatorProgram || '')
        )
        const myProgramInMaster = approvedInMaster.includes(coordinatorProgram || '')
        const myApproved = myProgramInMaster ? [] : (Array.isArray(mine) ? mine : []).filter(s =>
          s.status === 'approved' &&
          (!roundAY || s.academicYear === roundAY) &&
          (!roundSem || s.semester === roundSem)
        )
        const myApprovedEvents = myApproved.length
          ? (await Promise.all(myApproved.map(s => coordLoadSchedule(s.id).catch(() => null))))
              .filter(Boolean)
              .flatMap(d => d.schedule || [])
          : []
        if (requestId !== id) return // superseded by a newer navigation — drop this stale response

        let overlayEvents = []
        let overlayData = null
        if (overlayId) {
          overlayData = await coordLoadSchedule(overlayId).catch(() => null)
          if (requestId !== id) return // superseded by a newer navigation — drop this stale response
          overlayEvents = overlayData?.schedule || []
        }
        
        // Mark events appropriately
        const myProgramName = coordinatorProgram || ''
        const overEvents = overlayEvents.map(e => ({ ...e, _isOtherProgram: false, _isReadonly: false }))
        
        const progToExclude = overlayId ? (overlayEvents[0]?.program || myProgramName) : null
        
        const qEvents = queueEvents
          .filter(e => !progToExclude || e.program !== progToExclude)
          .map(e => ({ ...e, _isOtherProgram: e.program !== myProgramName, _isReadonly: true }))
          
        const myApprEvents = myApprovedEvents
          .filter(e => !progToExclude || e.program !== progToExclude)
          .map(e => ({ ...e, _isOtherProgram: false, _isReadonly: true }))
        
        const events = [...qEvents, ...myApprEvents, ...overEvents]
        if (requestId !== id) return // superseded by a newer navigation — drop this stale response
        setLocalEvents(events); setEvents(events); setPristineEvents(events); setId(id)
        setPast([]); setFuture([])
        
        const finalName = overlayId ? 'Combined Schedule (with Draft Overlay)' : 'Combined Schedule (Approved So Far)'
        setActiveName(finalName); setName(finalName)
        setSchedAY(roundAY || ''); setSchedSem(roundSem || '')
        setStatus(overlayId ? (overlayData?.status || 'draft') : 'approved')
        setHasUnsavedChanges(false)
        setScheduleMeta({
          version: overlayData?.version || 1, savedAt: overlayData?.updatedAt || overlayData?.createdAt || null, eventCount: events.length,
          versionHistory: overlayData?.versionHistory || [], restoredFromVersion: null, restoredAt: null,
        })
      } else {
        const [data, masterData] = await Promise.all([
          coordLoadSchedule(id),
          coordGetSubmittedSchedule(true).catch(() => ({ schedule: [] }))
        ])
        if (requestId !== id) return // superseded by a newer navigation — drop this stale response
        const evs = joinAdjacentHalves(data?.schedule || [])
        setLocalEvents(evs); setEvents(evs); setPristineEvents(evs); setId(id)
        setPast([]); setFuture([])
        setMasterEvents(masterData?.schedule || [])
        setActiveName(data.name || 'Schedule'); setName(data.name || 'Schedule')
        setSchedAY(data.academicYear || ''); setSchedSem(data.semester || '')
        setStatus(data.status || 'draft')
        setHasUnsavedChanges(false)
        setScheduleMeta({
          version:        data.version || 1,
          savedAt:        data.updatedAt || data.createdAt,
          eventCount:     evs.length,
          versionHistory: data.versionHistory || [],
          restoredFromVersion: data.restoredFromVersion || null,
          restoredAt:          data.restoredAt || null,
        })
      }
    } catch {
      if (requestId === id) setError(isMasterView ? 'Failed to load the combined schedule.' : 'Failed to load this schedule.')
    } finally {
      if (requestId === id) setLoading(false)
    }
  }

  useEffect(() => {
    if (!initLoading) loadSchedule()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initLoading, id])

  /* ── Override calls scoped to THIS schedule doc ──────────────────────────
     Injected into useDragDrop / SessionModal below so drag-and-drop and the
     session editor hit the coordinator-scoped endpoint (ownership + draft-
     only checked server-side) instead of the admin-only one they default to. */
  const overrideFn = useCallback(payload => {
    if (isMasterView && !overlayId) return Promise.reject(new Error('read-only'))
    const targetId = (isMasterView && overlayId) ? overlayId : id
    return coordOverrideSession(targetId, payload)
  }, [id, isMasterView, overlayId])

  /* ── Save (in place) ──────────────────────────────────────────────────────
     Unlike the admin page's Save (which mints a new numbered version), this
     coordinator schedule has no versioning — it just persists the current
     board back onto the same draft doc. */
  async function handleSave() {
    const targetId = (isMasterView && overlayId) ? overlayId : id
    if (!targetId || (isMasterView && !overlayId) || saveState === 'saving' || locked) return
    setSaveState('saving')
    try {
      // Same reasoning as the admin page: flush any drag-and-drop moves still
      // sitting in dd.pendingOverrides before saving, or they won't be
      // reflected in what actually gets persisted.
      if (dd.pendingOverrides && dd.pendingOverrides.size > 0) {
        const { failed } = await dd.saveAllOverrides()
        if (failed && failed.length > 0) {
          setSaveState('error')
          setTimeout(() => setSaveState('idle'), 2200)
          return
        }
      }
      const response = await coordSaveScheduleInPlace(targetId, allEvents)
      // Reload so versionHistory reflects the authoritative backend copy.
      const fresh = await coordLoadSchedule(targetId)
      setScheduleMeta({
        version:        fresh.version || response?.version || 1,
        savedAt:        fresh.updatedAt || response?.savedAt,
        eventCount:     fresh.schedule?.length ?? allEvents.length,
        versionHistory: fresh.versionHistory || [],
        restoredFromVersion: null,
        restoredAt:          null,
      })
      setSaveState('saved')
      setHasUnsavedChanges(false); setPristineEvents(allEvents);
      setTimeout(() => setSaveState('idle'), 2500)
    } catch {
      setSaveState('error')
      setTimeout(() => setSaveState('idle'), 2200)
    }
  }

  /* ── Submit / Unsubmit (replaces Finalize / Unfinalize) ──────────────────── */
  async function handleSubmit() {
    if (!id || isMasterView || actionState === 'working') return
    setActionState('working')
    setActionError('')
    try {
      if (dd.pendingOverrides && dd.pendingOverrides.size > 0) {
        const { failed } = await dd.saveAllOverrides()
        if (failed && failed.length > 0) {
          setActionState('error')
          setActionError('Some changes failed to save — try again.')
          setTimeout(() => setActionState('idle'), 2200)
          return
        }
      }
      // Make sure what gets submitted for review matches what's on screen.
      if (hasUnsavedChanges) await coordSaveScheduleInPlace(id, allEvents)
      await coordSubmitSchedule(id)
      setStatus('submitted')
      setActionState('done')
      setTimeout(() => setActionState('idle'), 2500)
    } catch (e) {
      // A 409 here means the term already has a submitted/approved schedule
      // for this program — only one submission per academic term is allowed.
      setActionState('error')
      setActionError(e?.response?.data?.detail || 'Submit failed — please try again.')
      setTimeout(() => setActionState('idle'), 2200)
    }
  }

  async function handleUnsubmit() {
    if (!id || isMasterView || actionState === 'working') return
    setActionState('working')
    setActionError('')
    try {
      await coordUnsubmitSchedule(id)
      setStatus('draft')
      setActionState('done')
      setTimeout(() => setActionState('idle'), 2500)
    } catch (e) {
      setActionState('error')
      setActionError(e?.response?.data?.detail || 'Unsubmit failed — please try again.')
      setTimeout(() => setActionState('idle'), 2200)
    }
  }

  const [deletingState, setDeletingState] = useState('idle')
  const [showDeleteModal, setShowDeleteModal] = useState(false)

  async function confirmDeleteSchedule() {
    if (!id || isMasterView) return
    setDeletingState('working')
    try {
      await coordDeleteSchedule(id)
      setDeletingState('idle')
      setShowDeleteModal(false)
      // Redirect back to dashboard
      navigate('/coordinator')
    } catch (e) {
      setDeletingState('error')
      setTimeout(() => setDeletingState('idle'), 2200)
    }
  }

  /* ── Rename ──────────────────────────────────────────────────────────────
     Unlike the admin page (which just holds the new name locally and lets
     the next Save persist it), the coordinator's schedule name is renamed
     via its own endpoint so it takes effect immediately — matching the
     behavior of the rename action on the My Schedules list page. */
  async function handleSaveName() {
    const next = tempName.trim()
    if (!next || next === activeName || !id || isMasterView) { setIsEditingName(false); return }
    setRenameState('saving')
    try {
      await coordRenameSchedule(id, { name: next })
      setActiveName(next); setName(next)
      setIsEditingName(false)
      setRenameState('idle')
    } catch {
      setRenameState('error')
      setTimeout(() => setRenameState('idle'), 2200)
    }
  }

  /* ── Shared: apply active filters across ALL days (day filter intentionally excluded) ── */
  function getFilteredExportEvents() {
    const q = filters.searchQuery.trim().toLowerCase()
    const exportEvents = allEvents.filter(ev => {
      if (q) {
        const ok = (ev.courseCode||'').toLowerCase().includes(q)
          || (ev.block||'').toLowerCase().includes(q)
          || (ev.faculty||'').toLowerCase().includes(q)
          || (q.length >= 3 && (ev.title||'').toLowerCase().includes(q))
        if (!ok) return false
      }
      if (filterFac.size      > 0 && !filterFac.has(ev.faculty))       return false
      if (filterPrograms.size > 0 && !filterPrograms.has(ev.program))  return false
      if (filterYears.size    > 0 && !filterYears.has(ev.year))        return false
      if (filterRooms.size    > 0 && !filterRooms.has(ev.room))        return false
      if (filterBlocks.size   > 0 && !filterBlocks.has(ev.block))      return false
      if (filterSessions.size > 0 && !filterSessions.has(ev.session))  return false
      if (filterConflicts && !buildConflictMap(allEvents.filter(e => e.day === ev.day)).has(
        ev.schedule_id ?? `${ev.courseCode}-${ev.block}-${ev.session}-${ev.day}`
      )) return false
      if (filterUnassigned && (ev.faculty && ev.faculty !== 'TBA'))    return false
      if (filterExtUnassigned && !(svIsTBA(ev) && svIsOtherDept(ev.courseCode))) return false
      if (filterMerged && !mergedIds.has(getEventId(ev)))              return false
      if (filterLec && !filterLab && ev.session?.toUpperCase().includes('LAB'))  return false
      if (filterLab && !filterLec && !ev.session?.toUpperCase().includes('LAB')) return false
      return true
    })

    // Build filter suffix for the file name
    const filterParts = []
    if (q)                  filterParts.push(`Search-${q}`)
    if (filterPrograms.size > 0) filterParts.push(`Program-${[...filterPrograms].join('-')}`)
    if (filterYears.size    > 0) filterParts.push(`Year-${[...filterYears].map(y => `Y${y}`).join('-')}`)
    if (filterBlocks.size   > 0) filterParts.push(`Block-${[...filterBlocks].join('-')}`)
    if (filterFac.size      > 0) filterParts.push(`Faculty-${[...filterFac].map(f => f.split(' ').pop()).join('-')}`)
    if (filterRooms.size    > 0) filterParts.push(`Room-${[...filterRooms].join('-')}`)
    if (filterSessions.size > 0) filterParts.push(`Session-${[...filterSessions].join('-')}`)
    if (filterLec && !filterLab) filterParts.push('LEC-only')
    if (filterLab && !filterLec) filterParts.push('LAB-only')
    if (filterMerged)       filterParts.push('Merged-only')
    if (filterConflicts)    filterParts.push('Conflicts-only')
    if (filterUnassigned)   filterParts.push('Unassigned-only')
    if (filterExtUnassigned) filterParts.push('ExtDept-unassigned-only')

    const safePart = filterParts.join('_').replace(/[\\/:*?"<>|]+/g, '').trim()
    const exportName = safePart ? `${activeName}_${safePart}` : activeName

    return { exportEvents, exportName }
  }

  /* ── Export to Excel ──────────────────────────────────────────────────────── */
  async function handleExport() {
    if (!allEvents.length) return
    const { exportEvents, exportName } = getFilteredExportEvents()
    await exportScheduleToExcel(exportEvents, exportName, { academicYear: schedAY, semester: schedSem })
  }

  /* ── Export room availability ────────────────────────────────────────────── */
  // Deliberately uses ALL events (unfiltered) — availability is a fact about
  // the room, not about whatever section/faculty filters happen to be on.
  async function handleExportAvailableRooms() {
    if (!allEvents.length) return
    await exportAvailableRoomsToExcel(allEvents, masterRooms, activeName)
  }

  // Schedule list as PDF — same filtered rows/merge rules as the Excel export.
  async function handleExportSchedulePdf() {
    if (!allEvents.length) return
    const { exportEvents, exportName } = getFilteredExportEvents()
    if (!exportEvents.length) return
    await exportScheduleToPDF(exportEvents, exportName, { academicYear: schedAY, semester: schedSem })
  }

  /* ── Undo / Redo ────────────────────────────────────────────────────────── */
  // Pending changes must travel with undo/redo. Every events array remembers the
  // pending-overrides Map that was live while it was the current state, so stepping
  // to that array restores the matching pending list. Keyed by array identity, so
  // the existing past/future stacks and their resets are untouched.
  const ddRef = useRef(null)
  const pendingByEvents = useRef(new WeakMap())
  const rememberPending = evs => {
    const pending = ddRef.current?.pendingOverrides
    if (evs && pending) pendingByEvents.current.set(evs, pending)
  }
  const restorePending = evs => {
    const snap = pendingByEvents.current.get(evs)
    if (snap) ddRef.current?.setPendingOverrides(snap)
  }

  const syncLocalEvents = useCallback(updated => {
    rememberPending(localEvents)   // pending as it was BEFORE this change lands
    setPast(p => [...p, localEvents])
    setFuture([])
    setEvents(updated)
    setHasUnsavedChanges(true)
    setLocalEvents(updated)
  }, [localEvents, setEvents])

  const undo = () => {
    if (past.length === 0) return
    const previous = past[past.length - 1]
    rememberPending(localEvents)
    setPast(past.slice(0, -1))
    setFuture(f => [localEvents, ...f])
    setEvents(previous)
    setHasUnsavedChanges(true)
    setLocalEvents(previous)
    restorePending(previous)
  }

  const redo = () => {
    if (future.length === 0) return
    const next = future[0]
    rememberPending(localEvents)
    setFuture(future.slice(1))
    setPast(p => [...p, localEvents])
    setEvents(next)
    setHasUnsavedChanges(true)
    setLocalEvents(next)
    restorePending(next)
  }

  // Keyboard shortcuts: Ctrl+S (Save), Ctrl+Z (Undo), Ctrl+Y / Ctrl+Shift+Z (Redo)
  const shortcutRef = useRef({})
  shortcutRef.current = { undo, redo, handleSave, locked: !!locked, hasModal: !!(selectedEvent || openModal || showPendingModal) }
  useEffect(() => {
    const onKeyDown = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const key = e.key.toLowerCase()
      const tag = (e.target?.tagName || '').toLowerCase()
      const isEditing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable
      if (key === 's') {
        e.preventDefault()
        if (!shortcutRef.current.locked) shortcutRef.current.handleSave()
        return
      }
      if (isEditing || shortcutRef.current.hasModal || shortcutRef.current.locked) return
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        shortcutRef.current.undo()
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault()
        shortcutRef.current.redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])


  /* ── Derived data ───────────────────────────────────────────────────────── */
  const [showMasterOverlay, setShowMasterOverlay] = useState(false)
  const [masterEvents, setMasterEvents] = useState([])

  const termFilteredMaster = useMemo(() => {
    if (!masterEvents || masterEvents.length === 0) return []
    if (roundTerm) {
      if (schedAY && roundTerm.academicYear && roundTerm.academicYear !== schedAY) return []
      if (schedSem && roundTerm.semester && roundTerm.semester !== schedSem) return []
    }
    return masterEvents
  }, [masterEvents, roundTerm, schedAY, schedSem])

  const allEvents = useMemo(() => {
    let base = localEvents
    if (showMasterOverlay && termFilteredMaster && termFilteredMaster.length > 0) {
      const otherProgramEvents = coordinatorProgram
        ? termFilteredMaster.filter(e => e.program !== coordinatorProgram)
        : termFilteredMaster
      return [
        ...base,
        ...otherProgramEvents.map(e => ({ ...e, _isOtherProgram: true }))
      ]
    }
    return base
  }, [localEvents, showMasterOverlay, termFilteredMaster, coordinatorProgram])
  const conflictMap = useMemo(() => buildConflictMap(allEvents.filter(e => e.day === activeDay)), [allEvents, activeDay])

  const filters = useFilters(allEvents, masterFacultyList, masterRooms, activeDay)
  const {
    dayEvents: rawDayEvents, options, searchQuery, setSearchQuery,
    filterFac, filterPrograms, filterRooms, filterYears, filterBlocks, filterSessions,
    filterConflicts, filterUnassigned,
    toggles, hasFilters, clearFilters,
  } = filters

  // Derived from ALL events — never filtered — so badges are always accurate
  const mergedIds = useMemo(() => getMergedIds(allEvents), [allEvents])

  // Policy & constraint compliance audit across current schedule events
  const policyAudit = useMemo(
    () => auditSchedulePolicy(
      allEvents.filter(e => !e._isOtherProgram),
      schedulingPolicy,
      masterCoursesList
    ),
    [allEvents, schedulingPolicy, masterCoursesList]
  )

  // Locate on Grid (Policy notes). Audit items carry `eventKey` / `eventRef`, not
  // `eventId`, so resolve the id from whichever is present. The effect below waits
  // for the right day to render (and clears filters if they hide the card), then
  // scrolls to it and pulses a ring on it.
  const [locateTarget, setLocateTarget] = useState(null)
  const handleLocatePolicyEvent = useCallback((item) => {
    const id = item.eventId ?? item.eventKey ?? (item.eventRef ? getEventId(item.eventRef) : null)
    if (id == null) return
    const ev = allEvents.find(e => String(getEventId(e)) === String(id)) || item.eventRef
    const day = (ev && DAYS.includes(ev.day) && ev.day) || (DAYS.includes(item.day) ? item.day : null)
    if (day) setActiveDay(day)
    setLocateTarget({ id: String(id), day, cleared: false })
  }, [allEvents])

  const dayEvents = useMemo(() => {
    let evs = rawDayEvents
    if (filterMerged) evs = evs.filter(e => mergedIds.has(getEventId(e)))
    if (filterExtUnassigned) evs = evs.filter(e => svIsTBA(e) && svIsOtherDept(e.courseCode))
    if (filterPolicyNotes) evs = evs.filter(e => policyAudit.byEventId.has(getEventId(e)))
    if (filterLec && !filterLab) evs = evs.filter(e => !e.session?.toUpperCase().includes('LAB'))
    if (filterLab && !filterLec) evs = evs.filter(e =>  e.session?.toUpperCase().includes('LAB'))
    return evs
  }, [rawDayEvents, filterMerged, filterExtUnassigned, filterPolicyNotes, policyAudit, filterLec, filterLab, mergedIds])

  const localHasFilters = hasFilters || filterMerged || filterExtUnassigned || filterPolicyNotes || filterLec || filterLab || showAvailableOnly
  const handleClearAll  = () => { clearFilters(); setFilterMerged(false); setFilterExtUnassigned(false); setFilterPolicyNotes(false); setFilterLec(false); setFilterLab(false); setShowAvailableOnly(false) }

  /* ── Drag & drop — now with pending overrides + conflict ids ──────────── */
  const dd = useDragDrop(allEvents, activeDay, syncLocalEvents, setEvents, storeEvents, locked, overrideFn)
  ddRef.current = dd

  // Prevent accidental exit (reload, back button, and links) — shared
  // across pages instead of a hand-rolled copy of the same logic.
  const { pendingLeaveAction, confirmLeave, cancelLeave, guardedNavigate } =
    useUnsavedChangesGuard(hasUnsavedChanges || (dd && dd.pendingOverrides.size > 0), 'scheduleView')

  const allDayRooms = useMemo(() => {
    const occupied = new Set(dayEvents.map(e => e.room).filter(Boolean))
    const master   = [...masterRooms.lecture, ...masterRooms.lab]
    const merged   = master.length > 0 ? master.filter(r => occupied.has(r) || master.includes(r)) : [...occupied]
    const extra    = [...occupied].filter(r => r !== 'TBA' && !merged.includes(r))
    return [...merged, ...extra].filter(r => r && r !== 'TBA')
  }, [dayEvents, masterRooms])

  // Room availability is always computed from ALL events for the day (not
  // dayEvents/allDayRooms, which reflect active filters) so "available"
  // stays correct no matter what program/year/faculty filters are on.
  const dayAvailability = useMemo(
    () => computeRoomAvailability(allEvents, masterRooms, activeDay),
    [allEvents, masterRooms, activeDay]
  )
  // "Available" = has at least one open gap today, not "empty the whole day".
  // On a real schedule almost every room gets booked at some point, so
  // requiring the room to be fully empty made this set (and the toggle
  // below) come up empty basically always.
  const availableRoomSet = useMemo(
    () => new Set(dayAvailability.filter(r => r.free.length > 0).map(r => r.room)),
    [dayAvailability]
  )

  // Room → true free ranges, for glowing actual open slots in the TimeGrid.
  // Built from dayAvailability (already computed from unfiltered allEvents above),
  // so the glow stays correct even while a session/program/faculty filter is
  // hiding the event that's actually occupying a given slot.
  const availabilityMap = useMemo(
    () => new Map(dayAvailability.map(r => [r.room, r.free])),
    [dayAvailability]
  )

  // Room → session count for the active day, unaffected by active filters
  // (same "all events for the day" basis as availableRoomSet above), used
  // to show a simple per-room session tally in the room filter modal.
  const roomSessionCounts = useMemo(() => {
    const counts = new Map()
    for (const ev of allEvents) {
      if (ev.day !== activeDay || !ev.room || ev.room === 'TBA') continue
      counts.set(ev.room, (counts.get(ev.room) ?? 0) + 1)
    }
    return counts
  }, [allEvents, activeDay])

  const visibleRooms = useMemo(() => {
    let rooms
    if (filterRooms.size > 0) {
      rooms = options.allRooms.filter(r => filterRooms.has(r))
    } else {
      rooms = allDayRooms
    }
    if (showAvailableOnly) rooms = rooms.filter(r => availableRoomSet.has(r))
    
    // Ensure the dragged event's original room column stays mounted 
    // even if we switch to a day where that room normally has no events.
    if (dd.draggedEvent?.room && dd.draggedEvent.room !== 'TBA') {
      if (!rooms.includes(dd.draggedEvent.room)) {
        rooms = [...rooms, dd.draggedEvent.room]
      }
    }
    return rooms
  }, [allDayRooms, filterRooms, showAvailableOnly, availableRoomSet, options.allRooms, dd.draggedEvent])

  const activeDayEvents = useMemo(() => {
    if (!dd.draggedEvent) return dayEvents
    if (dayEvents.some(e => getEventId(e) === getEventId(dd.draggedEvent))) return dayEvents
    // If the dragged event is not naturally in this day's events, append it as a ghost 
    // so its DOM node stays alive and the native drag doesn't abort when switching days!
    return [...dayEvents, { ...dd.draggedEvent, _isDragGhost: true }]
  }, [dayEvents, dd.draggedEvent])

  const dayCounts = useMemo(() => {
    const m = {}
    DAYS.forEach(d => { m[d] = allEvents.filter(e => e.day === d).length })
    return m
  }, [allEvents])

  // Per-day badge counts while ANY filter is on (search, program, year, block, session,
  // faculty, room, conflicts, unassigned, merged, ext. unassigned, policy notes, LEC/LAB).
  // Same predicate as the export filter, applied to every day instead of only activeDay.
  const filteredDayCounts = useMemo(() => {
    const q = (searchQuery || "").trim().toLowerCase()
    const anyOn = !!q || filterFac.size > 0 || filterPrograms.size > 0 || filterYears.size > 0
      || filterRooms.size > 0 || filterBlocks.size > 0 || filterSessions.size > 0
      || filterConflicts || filterUnassigned || filterMerged || filterExtUnassigned
      || filterPolicyNotes || filterLec || filterLab
    if (!anyOn) return null
    const conflictIds = new Set()
    if (filterConflicts) {
      DAYS.forEach(d => {
        for (const k of buildConflictMap(allEvents.filter(e => e.day === d)).keys()) conflictIds.add(k)
      })
    }
    const m = {}
    DAYS.forEach(d => { m[d] = 0 })
    for (const ev of allEvents) {
      if (!(ev.day in m)) continue
      if (q) {
        const ok = (ev.courseCode || "").toLowerCase().includes(q)
          || (ev.block || "").toLowerCase().includes(q)
          || (ev.faculty || "").toLowerCase().includes(q)
          || (q.length >= 3 && (ev.title || "").toLowerCase().includes(q))
        if (!ok) continue
      }
      if (filterFac.size      > 0 && !filterFac.has(ev.faculty))       continue
      if (filterPrograms.size > 0 && !filterPrograms.has(ev.program))  continue
      if (filterYears.size    > 0 && !filterYears.has(ev.year))        continue
      if (filterRooms.size    > 0 && !filterRooms.has(ev.room))        continue
      if (filterBlocks.size   > 0 && !filterBlocks.has(ev.block))      continue
      if (filterSessions.size > 0 && !filterSessions.has(ev.session))  continue
      if (filterConflicts && !conflictIds.has(getEventId(ev)))         continue
      if (filterUnassigned && (ev.faculty && ev.faculty !== "TBA"))    continue
      const id = getEventId(ev)
      if (filterMerged && !mergedIds.has(id))                          continue
      if (filterExtUnassigned && !(svIsTBA(ev) && svIsOtherDept(ev.courseCode))) continue
      if (filterPolicyNotes && !policyAudit.byEventId.has(id))         continue
      const isLab = ev.session?.toUpperCase().includes("LAB")
      if (filterLec && !filterLab && isLab)                            continue
      if (filterLab && !filterLec && !isLab)                           continue
      m[ev.day]++
    }
    return m
  }, [allEvents, mergedIds, policyAudit, searchQuery, filterFac, filterPrograms, filterYears, filterRooms,
      filterBlocks, filterSessions, filterConflicts, filterUnassigned, filterMerged, filterExtUnassigned,
      filterPolicyNotes, filterLec, filterLab])

  const renderDayBadge = (d) => {
    if (filteredDayCounts) {
      const n = filteredDayCounts[d] || 0
      const on = activeDay === d
      return (
        <span title={`${n} of ${dayCounts[d] || 0} sessions match the filters`}
          style={{
            display: "inline-block", marginLeft: 6, minWidth: 18, height: 16, lineHeight: "16px",
            padding: "0 6px", borderRadius: 999, textAlign: "center", fontSize: 10, fontWeight: 700,
            fontVariantNumeric: "tabular-nums", letterSpacing: ".2px",
            background: on ? "rgba(255,255,255,.22)" : n ? TV.pale : "transparent",
            color: on ? "#fff" : TV.deep,
            boxShadow: !on && n ? `inset 0 0 0 1px ${TV.light}` : "none",
            opacity: n || on ? 1 : .4,
          }}>
          {n}
        </span>
      )
    }
    return dayCounts[d] > 0 ? (
      <span style={{ marginLeft: 4, fontSize: 9.5, fontWeight: 700, opacity: activeDay === d ? 1 : .6 }}>{dayCounts[d]}</span>
    ) : null
  }

  useEffect(() => {
    if (!locateTarget) return
    if (locateTarget.day && activeDay !== locateTarget.day) return
    const t = setTimeout(() => {
      const el = document.getElementById(`card-${locateTarget.id}`)
      if (el) { flashCard(el); setLocateTarget(null); return }
      if (!locateTarget.cleared) {
        handleClearAll()
        setLocateTarget(p => (p ? { ...p, cleared: true } : p))
      } else {
        setLocateTarget(null)
      }
    }, 150)
    return () => clearTimeout(t)
  }, [locateTarget, activeDay, dayEvents]) // eslint-disable-line react-hooks/exhaustive-deps

  const [currentFindIndex, setCurrentFindIndex] = useState(0)

  const findMatches = useMemo(() => {
    if (!localHasFilters) return []
    return activeDayEvents.map(e => getEventId(e))
  }, [localHasFilters, activeDayEvents])

  useEffect(() => {
    if (findMatches.length === 0) setCurrentFindIndex(0)
    else if (currentFindIndex >= findMatches.length) setCurrentFindIndex(0)
  }, [findMatches, currentFindIndex])

  const scrollToMatch = useCallback((index) => {
    if (!findMatches[index]) return
    const id = findMatches[index]
    const el = document.getElementById(`card-${id}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' })
      el.style.transition = 'box-shadow 0.2s'
      el.style.boxShadow = '0 0 0 4px var(--mint)'
      setTimeout(() => { el.style.boxShadow = '' }, 1500)
    }
  }, [findMatches])

  const nextFind = useCallback(() => {
    if (!findMatches.length) return
    const nextIdx = (currentFindIndex + 1) % findMatches.length
    setCurrentFindIndex(nextIdx)
    scrollToMatch(nextIdx)
  }, [findMatches, currentFindIndex, scrollToMatch])

  const prevFind = useCallback(() => {
    if (!findMatches.length) return
    const prevIdx = (currentFindIndex - 1 + findMatches.length) % findMatches.length
    setCurrentFindIndex(prevIdx)
    scrollToMatch(prevIdx)
  }, [findMatches, currentFindIndex, scrollToMatch])

  // FIX: exclude GEC/MAT/NSTP/PATHFIT/PE — always TBA, managed externally
  const unassignedCount = dayEvents.filter(e => (!e.faculty || e.faculty === 'TBA') && !svIsOtherDept(e.courseCode)).length
  // External-department (GEC/MAT/PE/NSTP...) sessions still without an instructor.
  // The auto-assigner never fills these, so they are shown separately from 'Unassigned'.
  const extUnassignedCount = dayEvents.filter(e => svIsTBA(e) && svIsOtherDept(e.courseCode)).length
  const extUnassignedTotal = allEvents.filter(e => !e._isOtherProgram && svIsTBA(e) && svIsOtherDept(e.courseCode)).length
  const hasNoSchedule   = allEvents.length === 0 && !loading

  const statItems = [
    { label:'Sessions',      value: dayEvents.length,    sub: `on ${activeDay}` },
    { label:'Total overall', value: allEvents.length,    sub: 'all days', accent: 'var(--mint)' },
    { label:'Conflicts',     value: conflictMap.size,    accent: conflictMap.size  > 0 ? '#ef4444' : TV.deep, sub: 'detected'   },
    { label:'Unassigned',    value: unassignedCount,     accent: unassignedCount   > 0 ? '#f59e0b' : TV.deep, sub: 'dept courses only' },
    { label:'Ext. dept',     value: extUnassignedCount,  accent: extUnassignedCount > 0 ? '#f59e0b' : TV.deep, sub: `${extUnassignedTotal} unassigned overall` },
    { label:'Faculty',       value: new Set(dayEvents.map(e => e.faculty).filter(f => f && f !== 'TBA')).size, sub: 'teaching' },
    { label:'Rooms',         value: visibleRooms.length, sub: 'in use' },
    // ── New: pending changes count in stats
    ...(dd.pendingOverrides.size > 0 ? [{ label:'Pending', value: dd.pendingOverrides.size, accent: '#F59E0B', sub: 'unsaved' }] : []),
  ]

  const Sep = () => <div className="hide-mobile" style={{ width:1, height:20, background:TV.border, flexShrink:0 }} />

  /* ════════════════════ RENDER ════════════════════════════════════════════ */
  if (initLoading) {
    return (
      <div className="page" style={{ height:'100dvh', display:'flex', flexDirection:'column' }}>
        <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center' }}><div className="co-spinner" /></div>
      </div>
    )
  }

  return (
    <div className="page" style={{ padding: isMobile ? '10px 10px 24px' : '15px 15px 30px', overflowX:'hidden', width:'100%', minWidth:0 }}>
      {TourElement}
      {/* ── Header + day tabs, one single row that scrolls horizontally
             instead of wrapping when it doesn't all fit ─────────────────── */}
      <div className="sv-header-row">
        <div className="sv-header-cluster">
          <button
            onClick={() => guardedNavigate('/coordinator/schedules')}
            className="sv-icon-btn"
            title="Back to My Schedules"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"><polyline points="15 18 9 12 15 6"/></svg>
          </button>

          {isEditingName ? (
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <input
                autoFocus value={tempName}
                onChange={e => setTempName(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleSaveName(); if (e.key === 'Escape') setIsEditingName(false) }}
                disabled={renameState === 'saving'}
                style={{ fontSize:15, fontWeight:700, padding:'4px 10px', borderRadius:8, border:`2px solid ${TV.mid}`, outline:'none', width:200, fontFamily:'Inter,sans-serif' }}
              />
              <button onClick={handleSaveName} disabled={renameState === 'saving'}
                style={{ padding:'5px 12px', background:TV.deep, color: '#fff', border:'none', borderRadius:8, fontWeight:600, fontSize:12, cursor:'pointer', fontFamily:'Inter,sans-serif', whiteSpace:'nowrap' }}>
                {renameState === 'saving' ? 'Saving…' : 'Save'}
              </button>
              <button onClick={() => setIsEditingName(false)} disabled={renameState === 'saving'}
                style={{ padding:'5px 12px', background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:8, fontWeight:600, fontSize:12, cursor:'pointer', fontFamily:'Inter,sans-serif', whiteSpace:'nowrap' }}>
                Cancel
              </button>
              {renameState === 'error' && (
                <span style={{ fontSize:11, color:'#EF4444', fontWeight:600, whiteSpace:'nowrap' }}>Rename failed — try again</span>
              )}
            </div>
          ) : (
            <div style={{ minWidth:0, flex:'1 1 auto', display:'flex', alignItems:'center', gap:5 }}>
              <div style={{ minWidth:0 }}>
                <h1 className="page-title" style={{ margin:0, fontSize:15, fontWeight:700, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:'min(20ch, 100%)' }}>
                  {activeName || 'Schedule'}
                </h1>
                {(schedAY || schedSem) && (
                  <div style={{ fontSize:10.5, marginTop:1, color:'var(--muted2)', fontWeight:500, whiteSpace:'nowrap' }}>
                    {[schedAY, schedSem].filter(Boolean).join(' • ')}
                  </div>
                )}
              </div>
              {activeName && !isMasterView && (
                <button
                  onClick={() => { setTempName(activeName); setIsEditingName(true) }}
                  style={{ background:'transparent', border:'none', cursor:'pointer', color:'var(--muted2)', display:'flex', alignItems:'center', padding:4, borderRadius:6, flexShrink:0 }}
                  title="Rename"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                  </svg>
                </button>
              )}
            </div>
          )}

          {/* Submit/Unsubmit and Delete — same row as title, replaces admin's Finalize/Unfinalize */}
          {!isEditingName && allEvents.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              {status === 'submitted' ? (
                <>
                  <span style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'5px 12px', borderRadius:99, fontSize:11.5, fontWeight:700, background:'rgba(245, 158, 11, 0.1)', color:'#F59E0B', border:'1px solid rgba(245, 158, 11, 0.3)', whiteSpace:'nowrap' }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    Submitted
                  </span>
                  <button onClick={handleUnsubmit} disabled={actionState === 'working'}
                    style={{ padding:'6px 14px', borderRadius:8, border:'1.5px solid var(--border)', background:'var(--surface)', color:'var(--ink)', fontSize:11.5, fontWeight:600, cursor: actionState === 'working' ? 'default' : 'pointer', fontFamily:'Inter,sans-serif', transition:'all 0.15s', whiteSpace:'nowrap' }}>
                    {actionState === 'working' ? 'Withdrawing…' : 'Unsubmit'}
                  </button>
                </>
              ) : status === 'approved' ? (
                <span style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'5px 12px', borderRadius:99, fontSize:11.5, fontWeight:700, background:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'1px solid var(--meadow-border)', whiteSpace:'nowrap' }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                  Approved
                </span>
              ) : (
                <button onClick={handleSubmit} disabled={actionState === 'working' || !canSubmit}
                  title={!isActiveTerm ? 'You can only submit schedules for the active scheduling queue term' : !isMyTurn ? "It's not your turn to submit yet" : ''}
                  style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'6px 14px', borderRadius:8, border:'none', background:'var(--meadow)', color: '#fff', fontSize:11.5, fontWeight:600, cursor: (actionState === 'working' || !canSubmit) ? 'default' : 'pointer', opacity: (actionState === 'working' || !canSubmit) ? 0.6 : 1, fontFamily:'Inter,sans-serif', whiteSpace:'nowrap', transition:'all 0.15s' }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                  {actionState === 'working' ? 'Submitting…' : 'Submit'}
                </button>
              )}
              
              {status !== 'submitted' && status !== 'approved' && (
                <button onClick={() => setShowDeleteModal(true)} disabled={deletingState === 'working'}
                  style={{ padding:'6px 14px', borderRadius:8, border:'1.5px solid var(--border)', background:'var(--surface)', color:'var(--red)', fontSize:11.5, fontWeight:600, cursor: deletingState === 'working' ? 'default' : 'pointer', fontFamily:'Inter,sans-serif', display: 'inline-flex', alignItems: 'center', gap: 5, transition: 'all 0.15s', whiteSpace:'nowrap' }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                  {deletingState === 'working' ? 'Deleting…' : 'Delete'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Day tabs moved down to the view-toggles row (with Undo/Redo).
            Everything below is pushed to the right edge via the row's
            justify-content:space-between. */}
        <div id="tour-sv-save" className="sv-header-cluster">
          {activeName && !locked && <SmartSaveButton state={saveState} onClick={handleSave} hasUnsavedChanges={hasUnsavedChanges} scheduleMeta={scheduleMeta} activeName={activeName} />}
          {activeName && scheduleMeta && scheduleMeta.versionHistory && scheduleMeta.versionHistory.length > 0 && (
            <button
              onClick={() => setShowVersionHistory(true)}
              className="sv-save-btn"
              title={`View ${scheduleMeta.versionHistory.length} previous version${scheduleMeta.versionHistory.length !== 1 ? 's' : ''}`}
              style={{ minWidth:'auto', padding:'6px 9px', fontSize:12 }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="1 4 1 10 7 10"/>
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
              </svg>
              <span>History ({scheduleMeta.versionHistory.length})</span>
            </button>
          )}
          {allEvents.length > 0 && (
            <ExportMenuButton onExportSchedule={handleExport} onExportRooms={handleExportAvailableRooms} onExportSchedulePdf={handleExportSchedulePdf} />
          )}
          {!isMobile && (
          <InfoBadge
            align="right"
            title="Schedule Actions & Export"
            text="Manage your draft, restore earlier versions, or export formatted timetables."
            items={[
              { label: 'Submit / Unsubmit', desc: 'Send your draft to the Dean when it is your turn in the queue, or withdraw it to make edits.' },
              { label: 'Save & History', desc: 'Persist manual drag-and-drop or modal changes and compare/restore previous versions.' },
              { label: 'Export', desc: 'Download official Gordon College / CCS Excel (.xlsx), PDF, or Available Rooms spreadsheets.' },
            ]}
          />
          )}
        </div>
      </div>

      {/* ── Submit error banner — e.g. term already has a submission ───────── */}
      {actionError && (
        <div style={{
          display:'flex', alignItems:'flex-start', gap:10, marginBottom:16,
          padding:'12px 14px', borderRadius:12, background:'rgba(239, 68, 68, 0.05)',
          border:'1px solid #FECACA', animation:'svSlideIn .22s ease',
        }}>
          <div style={{
            width:26, height:26, borderRadius:8, background:'rgba(239, 68, 68, 0.1)', color:'#EF4444',
            display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginTop:1,
          }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:12.5, fontWeight:700, color:'#FCA5A5', marginBottom:2 }}>
              Couldn't submit this schedule
            </div>
            <div style={{ fontSize:12, color:'#EF4444', lineHeight:1.45 }}>
              {actionError}
            </div>
          </div>
          <button
            onClick={() => setActionError('')}
            title="Dismiss"
            style={{
              display:'flex', alignItems:'center', justifyContent:'center',
              width:22, height:22, borderRadius:6, border:'none', background:'transparent',
              color:'#EF4444', cursor:'pointer', flexShrink:0, opacity:.7, transition:'opacity .15s, background .15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.opacity = 1; e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)' }}
            onMouseLeave={e => { e.currentTarget.style.opacity = .7; e.currentTarget.style.background = 'transparent' }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      )}

      {/* ── Stats ────────────────────────────────────────────────────────── */}
      {allEvents.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <div style={{ flex: 1, minWidth: 0 }}><StatsRow items={statItems} /></div>
          {!isMobile && (
          <InfoBadge
            align="right"
            title="Schedule Overview Metrics"
            text="Live counts for the currently loaded schedule."
            items={[
              { label: 'Total Sessions', desc: 'All class meetings placed in this schedule.' },
              { label: 'Rooms & Faculty', desc: 'Distinct rooms and instructors utilized.' },
              { label: 'Conflicts & Unassigned', desc: 'Overlapping sessions or classes still marked TBA.' },
            ]}
          />
          )}
        </div>
      )}

      {/* ── Pending changes bar ───────────────────────────────────────────── */}
      {/* Appears below stats, above day selector — amber, prominent */}
    {!locked && (
      <div id="tour-sv-pending">
        <PendingChangesBar
          pendingOverrides={dd.pendingOverrides}
          onSave={handleSave}
          onRevertAll={() => {
              dd.revertAllOverrides()
              setLocalEvents(pristineEvents)
              setEvents(pristineEvents)
              setPast([])
              setFuture([])
              setHasUnsavedChanges(false)
            }}
          onViewAll={() => setShowPendingModal(true)}
          saving={dd.saving}
        />
        {showPendingModal && (
          <PendingChangesModal
            pendingOverrides={dd.pendingOverrides}
            onClose={() => setShowPendingModal(false)}
            onSave={handleSave}
            onRevertAll={() => {
              dd.revertAllOverrides()
              setLocalEvents(pristineEvents)
              setEvents(pristineEvents)
              setPast([])
              setFuture([])
              setHasUnsavedChanges(false)
            }}
            saving={dd.saving}
          />
        )}
      </div>
    )}
 

       {/* ── Program color legend ─────────────────────────────────────────── */}
      {allEvents.length > 0 && (
        <ProgramLegend events={allEvents} />
      )}
 
      {/* ── Filters bar ──────────────────────────────────────────────────── */}
      {allEvents.length > 0 && (
        <div id="tour-sv-filters" style={{ background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:12, padding: isMobile ? '8px 10px' : '11px 14px', marginBottom: isMobile ? 10 : 14, display:'flex', flexDirection:'column', gap: isMobile ? 8 : 10 }}>
          <div style={{ display:'flex', alignItems:'center', gap: isMobile ? 6 : 8, flexWrap:'wrap' }}>
            {!isMobile && (
            <InfoBadge
              title="Search & Filters"
              text="Narrow down visible classes on the grid or list. Active filters also apply when you export to Excel or PDF."
              items={[
                { label: 'Search & Arrows', desc: 'Type a course, section, or instructor and step through matches.' },
                { label: 'Program / Year / Block / Session', desc: 'Filter by curriculum group or Lecture vs. Laboratory.' },
                { label: 'Quick Toggles', desc: 'Isolate Conflicts, Merged blocks, Unassigned (TBA) classes, or highlight Available Rooms.' },
              ]}
            />
            )}
            <div style={{ position:'relative', flex: isMobile ? '1 1 130px' : '0 0 auto', minWidth: 0 }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={TV.muted} strokeWidth="2"
                style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}>
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
              <input
                className="sv-search"
                placeholder="Course, block, faculty…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={isMobile ? { width: '100%' } : undefined}
              />
            </div>

            {localHasFilters && (
              <div style={{ display:'flex', alignItems:'center', background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:20, overflow: 'hidden', height: 31, padding: '0 4px 0 12px' }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: TV.deep, marginRight: 8 }}>
                  {activeDayEvents.length} found
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <span style={{ fontSize: 11, color: TV.muted, minWidth: 28, textAlign: 'center', opacity: 0.8 }}>
                     {activeDayEvents.length > 0 ? `${currentFindIndex + 1}/${activeDayEvents.length}` : '0/0'}
                  </span>
                  <button onClick={prevFind} disabled={!activeDayEvents.length} style={{ border: 'none', background: 'transparent', cursor: activeDayEvents.length ? 'pointer' : 'default', opacity: activeDayEvents.length ? 1 : 0.4, padding: 2, display: 'flex', color: TV.deep }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                  </button>
                  <button onClick={nextFind} disabled={!activeDayEvents.length} style={{ border: 'none', background: 'transparent', cursor: activeDayEvents.length ? 'pointer' : 'default', opacity: activeDayEvents.length ? 1 : 0.4, padding: 2, display: 'flex', color: TV.deep }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                  </button>
                </div>
              </div>
            )}

            {isMobile && (() => {
              const activeCount = filterPrograms.size + filterYears.size + filterBlocks.size + filterFac.size + filterRooms.size + (filterConflicts ? 1 : 0) + (filterMerged ? 1 : 0) + (filterUnassigned ? 1 : 0) + (filterExtUnassigned ? 1 : 0) + (filterLec ? 1 : 0) + (filterLab ? 1 : 0) + (showAvailableOnly ? 1 : 0)
              return (
                <div style={{ display:'flex', alignItems:'center', gap:6, flexShrink:0 }}>
                  <button
                    type="button"
                    onClick={() => setMobileFiltersOpen(v => !v)}
                    style={{
                      display:'inline-flex', alignItems:'center', gap:5,
                      padding:'6px 10px', borderRadius:8, fontSize:12, fontWeight:600,
                      fontFamily:'Inter,sans-serif', cursor:'pointer',
                      background: (mobileFiltersOpen || activeCount > 0) ? TV.accentBg : 'var(--surface)',
                      color: (mobileFiltersOpen || activeCount > 0) ? TV.accent : TV.navy,
                      border: `1px solid ${(mobileFiltersOpen || activeCount > 0) ? TV.accentBorder : TV.border}`,
                      whiteSpace:'nowrap',
                    }}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
                    </svg>
                    Filters
                    {activeCount > 0 && (
                      <span style={{
                        display:'inline-flex', alignItems:'center', justifyContent:'center',
                        minWidth:16, height:16, padding:'0 4px', borderRadius:99,
                        background:TV.accent, color:'#fff', fontSize:10, fontWeight:700,
                      }}>{activeCount}</span>
                    )}
                  </button>
                  {localHasFilters && (
                    <button
                      type="button"
                      onClick={handleClearAll}
                      title="Clear all filters"
                      style={{
                        padding:'6px 8px', borderRadius:8, fontSize:11.5, fontWeight:600,
                        color:'#EF4444', background:'rgba(220, 38, 38, 0.05)',
                        border:'1px solid #fecaca', cursor:'pointer',
                        fontFamily:'Inter,sans-serif', lineHeight:1,
                      }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              )
            })()}
            {(!isMobile || mobileFiltersOpen) && (<>
            <Sep />
            <FilterRow label="Program">
              <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
                {options.allPrograms.map(p => (
                  <button key={p} className={`sv-chip${filterPrograms.has(p)?' active':''}`} onClick={() => toggles.program(p)}>
                    {p}
                  </button>
                ))}
              </div>
            </FilterRow>
            <Sep />
            <FilterRow label="Year">
              {options.allYears.map(y => (
                <button key={y} className={`sv-chip${filterYears.has(y)?' active':''}`} onClick={() => toggles.year(y)}>
                  Yr {y}
                </button>
              ))}
            </FilterRow>
            <Sep />
            <FilterRow label="Block">
              {options.allBlocks.map(b => (
                <button key={b} className={`sv-chip${filterBlocks.has(b)?' active':''}`} onClick={() => toggles.block(b)}>
                  {b}
                </button>
              ))}
            </FilterRow>
            <FilterRow label="Session">
              <button className={`sv-chip${filterLec?' active':''}`} onClick={() => setFilterLec(!filterLec)}>
                Lecture
              </button>
              <button className={`sv-chip${filterLab?' active':''}`} onClick={() => setFilterLab(!filterLab)}>
                Laboratory
              </button>
            </FilterRow>
            <Sep />
            <FilterRow label="Faculty">
              <FilterButton active={filterFac.size > 0} count={filterFac.size} onClick={() => setOpenModal('faculty')} />
            </FilterRow>
            <FilterRow label="Room">
              <FilterButton active={filterRooms.size > 0} count={filterRooms.size} onClick={() => setOpenModal('room')} />
            </FilterRow>
            <Sep />
            <button onClick={toggles.conflicts} style={{
              display:'inline-flex', alignItems:'center', gap:4,
              padding:'3px 10px', borderRadius:20, fontSize:11, cursor:'pointer',
              fontFamily:'Inter,sans-serif', transition:'all .15s',
              fontWeight: filterConflicts ? 700 : 400,
              border: `1px solid ${filterConflicts ? '#fca5a5' : TV.border}`,
              background: filterConflicts ? 'rgba(239, 68, 68, 0.05)' : 'var(--surface)',
              color: filterConflicts ? '#EF4444' : TV.muted,
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
              Conflicts
            </button>
            <button onClick={() => setFilterMerged(!filterMerged)} style={{
              display:'inline-flex', alignItems:'center', gap:4,
              padding:'3px 10px', borderRadius:20, fontSize:11, cursor:'pointer',
              fontFamily:'Inter,sans-serif', transition:'all .15s',
              fontWeight: filterMerged ? 700 : 400,
              border: `1px solid ${filterMerged ? TV.light : TV.border}`,
              background: filterMerged ? TV.pale : 'var(--surface)',
              color: filterMerged ? TV.deep : TV.muted,
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg> Merged
            </button>
            <button onClick={toggles.unassigned} style={{
              display:'inline-flex', alignItems:'center', gap:4,
              padding:'3px 10px', borderRadius:20, fontSize:11, cursor:'pointer',
              fontFamily:'Inter,sans-serif', transition:'all .15s',
              fontWeight: filterUnassigned ? 700 : 400,
              border: `1px solid ${filterUnassigned ? 'rgba(245, 158, 11, 0.35)' : TV.border}`,
              background: filterUnassigned ? 'rgba(245, 158, 11, 0.05)' : 'var(--surface)',
              color: filterUnassigned ? '#92400e' : TV.muted,
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
              </svg>
              Unassigned
            </button>
            <button onClick={() => setFilterExtUnassigned(v => !v)}
              title="Show only external-department subjects (GEC, MAT, PE, NSTP...) that still have no instructor. The auto-assigner never fills these."
              style={{
              display:'inline-flex', alignItems:'center', gap:4,
              padding:'3px 10px', borderRadius:20, fontSize:11, cursor:'pointer',
              fontFamily:'Inter,sans-serif', transition:'all .15s',
              fontWeight: filterExtUnassigned ? 700 : 400,
              border: `1px solid ${filterExtUnassigned ? 'rgba(245, 158, 11, 0.35)' : TV.border}`,
              background: filterExtUnassigned ? 'rgba(245, 158, 11, 0.05)' : 'var(--surface)',
              color: filterExtUnassigned ? '#92400e' : TV.muted,
            }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
              </svg>
              Ext. dept unassigned{extUnassignedTotal > 0 ? ` (${extUnassignedTotal})` : ''}
            </button>
            <button
              onClick={() => setShowAvailableOnly(v => !v)}
              title="Show only rooms with open time today, and glow their genuinely free slots green — computed from every session, unaffected by other filters"
              style={{
                display:'inline-flex', alignItems:'center', gap:4,
                padding:'3px 10px', borderRadius:20, fontSize:11, cursor:'pointer',
                fontFamily:'Inter,sans-serif', transition:'all .15s',
                fontWeight: showAvailableOnly ? 700 : 400,
                border: `1px solid ${showAvailableOnly ? 'var(--meadow-border)' : TV.border}`,
                background: showAvailableOnly ? 'var(--meadow-soft)' : 'var(--surface)',
                color: showAvailableOnly ? 'var(--meadow)' : TV.muted,
              }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 6 9 17l-5-5"/>
              </svg>
              Available Rooms
            </button>
            {/* Only show the master overlay toggle when the schedule being viewed belongs to the
                same academic term as the currently active queue round. Showing it for a schedule
                from a completely different term (e.g. a 1st-Sem-2022 draft when the active queue
                is 2nd-Sem-2026) would be misleading — the master would be irrelevant context. */}
            {termFilteredMaster && termFilteredMaster.length > 0 && !isMasterView && (
              <button
                id="tour-sv-master-overlay"
                onClick={() => setShowMasterOverlay(v => !v)}
                title="Show all finalized events from other programs underneath your schedule to check for overlap."
                style={{
                  display:'inline-flex', alignItems:'center', gap:4,
                  padding:'3px 10px', borderRadius:20, fontSize:11, cursor:'pointer',
                  fontFamily:'Inter,sans-serif', transition:'all .15s',
                  fontWeight: showMasterOverlay ? 700 : 400,
                  border: `1px solid ${showMasterOverlay ? '#3B82F6' : TV.border}`,
                  background: showMasterOverlay ? '#EFF6FF' : 'var(--surface)',
                  color: showMasterOverlay ? '#2563EB' : TV.muted,
                }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                  <line x1="3" y1="9" x2="21" y2="9" />
                  <line x1="9" y1="21" x2="9" y2="9" />
                </svg>
                Overlay Master Schedule
              </button>
            )}
            {termFilteredMaster && termFilteredMaster.length > 0 && !isMasterView && (
              <InfoBadge
                align="right"
                title="Master Schedule Overlay"
                text="Displays approved schedules from other programs in the active queue underneath your classes as read-only cards so you can verify there are no shared room or faculty clashes."
              />
            )}
            {localHasFilters && (
              <button onClick={handleClearAll} style={{
                fontSize:11.5, color:'#EF4444', background:'rgba(220, 38, 38, 0.05)',
                border:'1px solid #fecaca', borderRadius:8, padding:'4px 10px',
                cursor:'pointer', fontFamily:'Inter,sans-serif', fontWeight:600,
                flexShrink:0, marginLeft:'auto',
              }}>
                ✕ Clear all
              </button>
            )}
            </>)}
          </div>

          {/* Legend */}
          <div style={{ display: isMobile && !mobileFiltersOpen ? 'none' : 'flex', alignItems:'center', gap:14, paddingTop:10, borderTop:`1px solid ${TV.border}`, flexWrap:'wrap' }}>
            <InfoBadge
              title="Session Card Status Legend"
              text="Visual indicators shown on timetable cards:"
              items={[
                { label: 'Normal', desc: 'Standard conflict-free class session.' },
                { label: 'Merged Block', desc: 'Two sections intentionally sharing the same room and time.' },
                { label: 'Conflict', desc: 'Overlapping room, faculty, or student section that needs resolution.' },
                { label: 'Unassigned', desc: 'Session without an assigned instructor (TBA).' },
              ]}
            />
            {[
              { bg: 'var(--surface)', border:TV.border, label:'Normal', color:'var(--muted2)' },
              { bg:TV.pale, border:TV.light, label:'Merged Block', color:TV.deep,
                icon: <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg> },
              { bg:'rgba(239, 68, 68, 0.05)', border:'rgba(220, 38, 38, 0.25)', label:'Conflict', color:'#EF4444',
                icon: <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> },
              { bg:'rgba(245, 158, 11, 0.05)', border:'rgba(245, 158, 11, 0.35)', label:'Unassigned', color:'#92400e',
                icon: <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/></svg> },
            ].map(({ bg, border, label, color, icon }) => (
              <div key={label} style={{ display:'flex', alignItems:'center', gap:6 }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'center', width:14, height:14, border:`1.5px solid ${border}`, borderRadius:3, background:bg, color, flexShrink:0 }}>
                  {icon ?? null}
                </div>
                <span style={{ fontSize:11, color, fontWeight: icon ? 600 : 500 }}>{label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

{/* ── View toggles — day tabs on the left, everything else on the right ── */}
      {allEvents.length > 0 && (
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:8, marginBottom: isMobile ? 10 : 16, flexWrap:'wrap', rowGap:8 }}>
          <div id="tour-sv-days" style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
            {!isMobile && (
            <InfoBadge
              title="Day Selector & Cross-Day Drag"
              text="Click a day tab to view its timetable. While dragging a session card, hover over another day tab to switch days and drop the class onto that day."
            />
            )}
            {DAYS.map(d => (
              <button key={d} onClick={() => setActiveDay(d)}
                onDragEnter={() => setActiveDay(d)}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
                onDrop={(e) => dd.handleDayDrop(e, d)}
                className={`sv-day-btn${activeDay===d?' active':''}`}>
                {d.slice(0,3)}
                {renderDayBadge(d)}
              </button>
            ))}
          </div>

          <div id="tour-sv-viewmode" style={{ display:'flex', gap:6, alignItems:'center', flexShrink:0, flexWrap:'wrap' }}>
            {!isMobile && (
            <InfoBadge
              align="right"
              title="View Mode, Density & History"
              text="Customize how the schedule is displayed:"
              items={[
                { label: 'Undo / Redo', desc: 'Step backward or forward through your recent edits.' },
                { label: 'Grid vs. List', desc: 'Switch between the room-by-time visual matrix and a sortable list.' },
                { label: 'Compact / Normal / Maximize', desc: 'Adjust row height or open fullscreen Maximize mode.' },
              ]}
            />
            )}
            <div style={{ display:'flex', gap:6, alignItems:'center', borderRight: `1px solid ${TV.border}`, paddingRight: 8, marginRight: 2 }}>
              <button onClick={undo} disabled={past.length === 0} className="sv-icon-btn" title="Undo (Ctrl+Z)" style={{ opacity: past.length === 0 ? 0.4 : 1, cursor: past.length === 0 ? 'not-allowed' : 'pointer' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>
                </svg>
              </button>
              <button onClick={redo} disabled={future.length === 0} className="sv-icon-btn" title="Redo (Ctrl+Y)" style={{ opacity: future.length === 0 ? 0.4 : 1, cursor: future.length === 0 ? 'not-allowed' : 'pointer' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>
                </svg>
              </button>
            </div>
            <div className="sv-view-group">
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
                  className={`sv-view-btn${viewMode===v?' active':''}`}
                  style={{ borderRight: i < arr.length-1 ? `1px solid ${TV.border}` : 'none' }}>
                  {icon} {label}
                </button>
              ))}
            </div>
            {isMobile && (
              <button
                onClick={() => {
                  setViewMode('grid')
                  setMaximizeDensity('compact')
                  enterLandscapeMaximize(() => setGridSize('maximize'))
                }}
                title="Maximize grid in landscape"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  padding: '5px 10px', borderRadius: 8,
                  border: '1px solid var(--meadow-border)',
                  background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
                  fontSize: 11.5, fontWeight: 700, cursor: 'pointer',
                  fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
                }}
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                  <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
                  <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
                </svg>
                Maximize
              </button>
            )}
            <div className="sv-view-group" style={{ display: isMobile ? 'none' : undefined }}>
              {[
                ['compact',  'Compact',  (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="3" y1="5" x2="21" y2="5"/><line x1="3" y1="9" x2="21" y2="9"/>
                    <line x1="3" y1="13" x2="21" y2="13"/><line x1="3" y1="17" x2="21" y2="17"/><line x1="3" y1="21" x2="21" y2="21"/>
                  </svg>
                )],
                ['normal',   'Normal',   (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="3" y1="5" x2="21" y2="5"/><line x1="3" y1="11" x2="21" y2="11"/>
                    <line x1="3" y1="17" x2="21" y2="17"/>
                  </svg>
                )],
                ['maximize', 'Maximize', (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
                    <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
                  </svg>
                )],
              ].map(([size, label, icon], i, arr) => (
                <button key={size}
                  onClick={() => size === 'maximize' ? enterLandscapeMaximize(() => setGridSize('maximize')) : setGridSize(size)}
                  title={`${label} density`}
                  className={`sv-view-btn${gridSize === size ? ' active' : ''}`}
                  style={{ borderRight: i < arr.length - 1 ? `1px solid ${TV.border}` : 'none' }}
                >
                  {icon} {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Main content ─────────────────────────────────────────────────── */}
      {loading ? (
        <Spinner full />
      ) : hasNoSchedule ? (
        <div style={{ background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:14, padding:48, textAlign:'center' }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 16px' }}>
            <img src={scheduleImage} alt="No Schedule Loaded" style={{ width: 120, height: 'auto' }} />
          </div>
          <p style={{ fontSize:15, fontWeight:700, color:TV.text, marginBottom:6 }}>No Schedule Loaded</p>
          <p style={{ fontSize:13, color:'var(--muted2)' }}>
            {error || 'This schedule has no events yet.'}
          </p>
        </div>
      ) : viewMode === 'list' ? (
        <ListView
          dayEvents={dayEvents} 
          conflictMap={conflictMap}
          hasFilters={localHasFilters} 
          clearFilters={handleClearAll}
          onCardClick={setSelectedEvent} onMergeEvent={dd.mergeWithNext} onSplitEvent={dd.splitEvent}
          mergedIds={mergedIds}
        />
      ) : gridSize === 'maximize' ? (
        /* ── Fullscreen overlay for maximize mode (landscape on portrait devices) ── */
        <div style={overlayStyle}>

          {/* ── Top bar: Unified Header (Name + Days + Controls) ── */}
          <div style={{
            flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: isCompactLandscape ? '0 max(8px, env(safe-area-inset-top, 0px))' : '0 16px',
            height: isCompactLandscape ? 42 : 56,
            gap: isCompactLandscape ? 6 : 10,
            overflow: 'hidden', flexWrap: 'nowrap',
            borderBottom: `1px solid ${TV.border}`,
            background: 'linear-gradient(to bottom,var(--surface),var(--bg))',
          }}>
            
            {/* Left: name + stats + conflict */}
            {(!isCompactLandscape || conflictMap.size > 0) && (
              <div style={{ display: 'flex', alignItems: 'center', gap: isCompactLandscape ? 6 : 12, minWidth: 0, flex: isCompactLandscape ? '0 0 auto' : 1 }}>
                {!isCompactLandscape && (
                  <>
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: TV.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 180 }}>
                      {activeName || 'Schedule'}
                    </span>
                    <div style={{ width: 1, height: 16, background: TV.border }} />
                    <span style={{ fontSize: 11, color: TV.muted, whiteSpace: 'nowrap', flexShrink: 0, fontWeight: 600 }}>
                      {dayEvents.length} session{dayEvents.length !== 1 ? 's' : ''}
                    </span>
                  </>
                )}
                <ConflictSummaryBar conflictMap={conflictMap} compact />
              </div>
            )}

            {/* Center: Day Switcher (sole horizontally scrollable strip in compact landscape) */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: isCompactLandscape ? 4 : 5,
              flex: isCompactLandscape ? '1 1 auto' : '0 0 auto', minWidth: 0,
              overflowX: isCompactLandscape ? 'auto' : 'visible',
              WebkitOverflowScrolling: 'touch', scrollbarWidth: 'none', padding: '2px 0',
            }}>
              {DAYS.map(d => (
                <button key={d} onClick={() => setActiveDay(d)}
                  onDragEnter={() => setActiveDay(d)}
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
                  onDrop={(e) => dd.handleDayDrop(e, d)}
                  className={`sv-day-btn${activeDay === d ? ' active' : ''}`}
                  style={{ padding: isCompactLandscape ? '4px 9px' : '5px 12px', fontSize: isCompactLandscape ? 10.5 : 11, flexShrink: 0 }}>
                  {d.slice(0, 3)}
                  {renderDayBadge(d)}
                </button>
              ))}
            </div>

            {/* Right: undo/redo + density + filter + exit (always pinned and reachable) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: isCompactLandscape ? 5 : 8, flexShrink: 0, flex: isCompactLandscape ? '0 0 auto' : 1, justifyContent: 'flex-end' }}>
              
              {!isCompactLandscape && (
                <div style={{ display:'flex', gap: 6, alignItems:'center', borderRight: `1px solid ${TV.border}`, paddingRight: 8 }}>
                  <button onClick={undo} disabled={past.length === 0} className="sv-icon-btn" title="Undo (Ctrl+Z)" style={{ opacity: past.length === 0 ? 0.4 : 1, cursor: past.length === 0 ? 'not-allowed' : 'pointer', width: 28, height: 28 }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>
                    </svg>
                  </button>
                  <button onClick={redo} disabled={future.length === 0} className="sv-icon-btn" title="Redo (Ctrl+Y)" style={{ opacity: future.length === 0 ? 0.4 : 1, cursor: future.length === 0 ? 'not-allowed' : 'pointer', width: 28, height: 28 }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>
                    </svg>
                  </button>
                </div>
              )}

              {isCompactLandscape ? (
                <button
                  type="button"
                  onClick={() => setMaximizeDensity(d => d === 'compact' ? 'normal' : 'compact')}
                  title="Switch grid density"
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0,
                    padding: '4px 8px', borderRadius: 7, border: `1px solid ${TV.border}`,
                    background: 'var(--surface)', color: TV.text, fontSize: 10.5, fontWeight: 600,
                    cursor: 'pointer', fontFamily: 'Inter, sans-serif', whiteSpace: 'nowrap',
                  }}
                >
                  {maximizeDensity === 'compact' ? 'Compact' : 'Normal'}
                </button>
              ) : (
                <div className="sv-view-group" style={{ flexShrink: 0 }}>
                  {[
                    ['compact', 'Compact', (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="3" y1="5" x2="21" y2="5"/><line x1="3" y1="9" x2="21" y2="9"/>
                        <line x1="3" y1="13" x2="21" y2="13"/><line x1="3" y1="17" x2="21" y2="17"/><line x1="3" y1="21" x2="21" y2="21"/>
                      </svg>
                    )],
                    ['normal', 'Normal', (
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <line x1="3" y1="5" x2="21" y2="5"/><line x1="3" y1="11" x2="21" y2="11"/>
                        <line x1="3" y1="17" x2="21" y2="17"/>
                      </svg>
                    )],
                  ].map(([density, label, icon], i, arr) => (
                    <button key={density} onClick={() => setMaximizeDensity(density)}
                      className={`sv-view-btn${maximizeDensity === density ? ' active' : ''}`}
                      style={{ borderRight: i < arr.length - 1 ? `1px solid ${TV.border}` : 'none' }}>
                      {icon} {label}
                    </button>
                  ))}
                </div>
              )}

              {!isCompactLandscape && localHasFilters && (
                <div style={{ transform: 'scale(0.85)', transformOrigin: 'right center', display:'flex', alignItems:'center', background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:20, overflow: 'hidden', height: 31, padding: '0 4px 0 12px' }}>
                  <span style={{ fontSize: 11, fontWeight: 600, color: TV.deep, marginRight: 8, whiteSpace: 'nowrap' }}>
                    {activeDayEvents.length} found
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    <span style={{ fontSize: 11, color: TV.muted, minWidth: 28, textAlign: 'center', opacity: 0.8 }}>
                       {activeDayEvents.length > 0 ? `${currentFindIndex + 1}/${activeDayEvents.length}` : '0/0'}
                    </span>
                    <button onClick={prevFind} disabled={!activeDayEvents.length} style={{ border: 'none', background: 'transparent', cursor: activeDayEvents.length ? 'pointer' : 'default', opacity: activeDayEvents.length ? 1 : 0.4, padding: 2, display: 'flex', color: TV.deep }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
                    </button>
                    <button onClick={nextFind} disabled={!activeDayEvents.length} style={{ border: 'none', background: 'transparent', cursor: activeDayEvents.length ? 'pointer' : 'default', opacity: activeDayEvents.length ? 1 : 0.4, padding: 2, display: 'flex', color: TV.deep }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                    </button>
                  </div>
                </div>
              )}

              <button onClick={() => setMaximizeFilterOpen(true)} style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                  padding: isCompactLandscape ? '4px 8px' : '5px 12px', borderRadius: 8,
                  border: `1px solid ${localHasFilters ? TV.mid : TV.border}`,
                  background: localHasFilters ? TV.pale : 'var(--surface)',
                  color: localHasFilters ? TV.deep : TV.muted,
                  fontSize: isCompactLandscape ? 10.5 : 12, fontWeight: localHasFilters ? 700 : 500,
                  cursor: 'pointer', fontFamily: 'Inter, sans-serif',
                  transition: 'all .15s',
                }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
                </svg>
                Filters
                {localHasFilters && (
                  <span style={{ background: TV.deep, color: '#fff', borderRadius: 10, fontSize: 9, fontWeight: 800, padding: '1px 5px', lineHeight: 1.4 }}>
                    ON
                  </span>
                )}
              </button>

              <button onClick={() => exitLandscapeMaximize(() => setGridSize('normal'))} style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0,
                  padding: isCompactLandscape ? '4px 10px' : '5px 12px', borderRadius: 8,
                  border: isCompactLandscape ? 'none' : `1px solid ${TV.border}`,
                  background: isCompactLandscape ? 'var(--meadow)' : 'var(--surface)',
                  color: isCompactLandscape ? '#fff' : TV.deep,
                  fontSize: isCompactLandscape ? 11 : 12, fontWeight: 700,
                  cursor: 'pointer', fontFamily: 'Inter, sans-serif', transition: 'all .15s',
                }}
                onMouseEnter={e => { if (!isCompactLandscape) { e.currentTarget.style.background = TV.pale; e.currentTarget.style.borderColor = TV.mid } }}
                onMouseLeave={e => { if (!isCompactLandscape) { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = TV.border } }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/>
                  <line x1="10" y1="14" x2="21" y2="3"/><line x1="3" y1="21" x2="14" y2="10"/>
                </svg>
                Exit
              </button>
            </div>
          </div>

          {/* ── Grid fills remaining space ── */}
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', padding: isCompactLandscape ? '0 6px' : '0 16px' }}>
            {visibleRooms.length === 0
              ? <EmptyState hasFilters={localHasFilters} onClear={handleClearAll} />
              : (
                <TimeGrid
                  propStartHour={globalStartHour} propEndHour={globalEndHour}
                  activeDay={activeDay}
                  rooms={visibleRooms} dayEvents={activeDayEvents} conflictMap={conflictMap}
                  draggedEvent={dd.draggedEvent} hoveredCell={dd.hoveredCell} getDropConflict={dd.getDropConflict}
                  onDragStart={dd.handleDragStart} onDragEnd={dd.handleDragEnd} onDragOver={dd.handleDragOver}
                  onDragLeave={dd.handleDragLeave} onDrop={dd.handleDrop} onCardClick={setSelectedEvent} onMergeEvent={dd.mergeWithNext} onSplitEvent={dd.splitEvent}
                  locked={locked}
                  gridSize={maximizeDensity} fullscreen={true} conflictingDragIds={dd.conflictingDragIds}
                  ambientConflictIds={dd.ambientConflictIds}
                  ambientMergeIds={dd.ambientMergeIds}
                  dragConflictBands={dd.dragConflictBands}
                  mergedIds={mergedIds}
                  allEvents={allEvents}
                  availabilityMap={availabilityMap}
                  highlightAvailable={showAvailableOnly}
                  policyMap={policyAudit.byEventId}
                />
              )
            }
          </div>

          {/* ── Compact Fullscreen filter modal ── */}
          {maximizeFilterOpen && (
            <ModalOverlay onClose={() => setMaximizeFilterOpen(false)}>
              <div style={{
                background: 'var(--surface)', borderRadius: 14,
                width: isCompactLandscape ? 'min(660px, 94%)' : 680,
                maxWidth: '96%',
                maxHeight: '94%',
                minHeight: 0,
                display: 'flex', flexDirection: 'column',
                boxShadow: '0 24px 64px rgba(0,0,0,0.22)',
                border: `1px solid ${TV.border}`,
                fontFamily: 'Inter, sans-serif',
                overflow: 'hidden',
              }}>
                <div style={{ padding: isCompactLandscape ? '10px 14px 0' : '16px 20px 0' }}>
                  <ModalHeader
                    title="Filters"
                    subtitle={isCompactLandscape ? undefined : (localHasFilters ? 'Some filters are active' : 'Narrow down what you see in the grid')}
                    fontSize={isCompactLandscape ? 14 : 16}
                    onClose={() => setMaximizeFilterOpen(false)}
                  />
                </div>

                <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: isCompactLandscape ? '8px 14px 12px' : '12px 20px 20px', display: 'flex', flexDirection: 'column', gap: isCompactLandscape ? 10 : 18 }}>

                  {/* Row 1: Search & Quick Filters */}
                  <div style={{ display: 'grid', gridTemplateColumns: isCompactLandscape ? 'minmax(160px, 0.9fr) 1.5fr' : '1fr 1.2fr', gap: isCompactLandscape ? 10 : 20 }}>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Search</p>
                      <div style={{ position: 'relative' }}>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={TV.muted} strokeWidth="2" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
                          <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                        </svg>
                        <input className="sv-search" placeholder="Course, block, faculty…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }} />
                      </div>
                    </div>

                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Quick Filters</p>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button onClick={toggles.conflicts} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, fontSize: 11, cursor: 'pointer', fontFamily: 'Inter,sans-serif', transition: 'all .15s',
                          fontWeight: filterConflicts ? 700 : 400, border: `1px solid ${filterConflicts ? '#fca5a5' : TV.border}`, background: filterConflicts ? 'rgba(239, 68, 68, 0.05)' : 'var(--surface)', color: filterConflicts ? '#EF4444' : TV.muted,
                        }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                          Conflicts only
                        </button>
                        <button onClick={() => setFilterMerged(!filterMerged)} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, fontSize: 11, cursor: 'pointer', fontFamily: 'Inter,sans-serif', transition: 'all .15s',
                          fontWeight: filterMerged ? 700 : 400, border: `1px solid ${filterMerged ? TV.light : TV.border}`, background: filterMerged ? TV.pale : 'var(--surface)', color: filterMerged ? TV.deep : TV.muted,
                        }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg> Merged only
                        </button>
                        <button onClick={toggles.unassigned} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, fontSize: 11, cursor: 'pointer', fontFamily: 'Inter,sans-serif', transition: 'all .15s',
                          fontWeight: filterUnassigned ? 700 : 400, border: `1px solid ${filterUnassigned ? 'rgba(245, 158, 11, 0.35)' : TV.border}`, background: filterUnassigned ? 'rgba(245, 158, 11, 0.05)' : 'var(--surface)', color: filterUnassigned ? '#92400e' : TV.muted,
                        }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/></svg>
                          Unassigned only
                        </button>
                        <button onClick={() => setFilterExtUnassigned(v => !v)} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, fontSize: 11, cursor: 'pointer', fontFamily: 'Inter,sans-serif', transition: 'all .15s',
                          fontWeight: filterExtUnassigned ? 700 : 400, border: `1px solid ${filterExtUnassigned ? 'rgba(245, 158, 11, 0.35)' : TV.border}`, background: filterExtUnassigned ? 'rgba(245, 158, 11, 0.05)' : 'var(--surface)', color: filterExtUnassigned ? '#92400e' : TV.muted,
                        }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                          Ext. dept unassigned{extUnassignedTotal > 0 ? ` (${extUnassignedTotal})` : ''}
                        </button>
                        <button onClick={() => setShowAvailableOnly(v => !v)} style={{
                          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, fontSize: 11, cursor: 'pointer', fontFamily: 'Inter,sans-serif', transition: 'all .15s',
                          fontWeight: showAvailableOnly ? 700 : 400, border: `1px solid ${showAvailableOnly ? 'var(--meadow-border)' : TV.border}`, background: showAvailableOnly ? 'var(--meadow-soft)' : 'var(--surface)', color: showAvailableOnly ? 'var(--meadow)' : TV.muted,
                        }}>
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
                          Available rooms only
                        </button>
                      </div>
                    </div>
                  </div>

                  <div style={{ height: 1, background: TV.border, width: '100%' }} />

                  {/* Row 2: Program, Year, Block */}
                  <div style={{ display: 'grid', gridTemplateColumns: isCompactLandscape ? 'repeat(3, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: isCompactLandscape ? 10 : 16 }}>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Program</p>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {options.allPrograms.map(p => (<button key={p} className={`sv-chip${filterPrograms.has(p) ? ' active' : ''}`} onClick={() => toggles.program(p)}>{p}</button>))}
                      </div>
                    </div>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Year</p>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {options.allYears.map(y => (<button key={y} className={`sv-chip${filterYears.has(y) ? ' active' : ''}`} onClick={() => toggles.year(y)}>Yr {y}</button>))}
                      </div>
                    </div>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Block</p>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        {options.allBlocks.map(b => (<button key={b} className={`sv-chip${filterBlocks.has(b) ? ' active' : ''}`} onClick={() => toggles.block(b)}>{b}</button>))}
                      </div>
                    </div>
                  </div>

                  <div style={{ height: 1, background: TV.border, width: '100%' }} />

                  {/* Row 3: Faculty, Room, Session Modal Triggers */}
                  <div style={{ display: 'grid', gridTemplateColumns: isCompactLandscape ? 'repeat(3, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: isCompactLandscape ? 10 : 16 }}>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Faculty</p>
                      <FilterButton active={filterFac.size > 0} count={filterFac.size} onClick={() => { setMaximizeFilterOpen(false); setOpenModal('faculty') }} />
                    </div>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Room</p>
                      <FilterButton active={filterRooms.size > 0} count={filterRooms.size} onClick={() => { setMaximizeFilterOpen(false); setOpenModal('room') }} />
                    </div>
                    <div>
                      <p style={{ fontSize: 9.5, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px', marginBottom: 6 }}>Session</p>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <button className={`sv-chip${filterLec ? ' active' : ''}`} onClick={() => setFilterLec(!filterLec)}>Lecture</button>
                        <button className={`sv-chip${filterLab ? ' active' : ''}`} onClick={() => setFilterLab(!filterLab)}>Laboratory</button>
                      </div>
                    </div>
                  </div>

                </div>

                {/* Footer */}
                <div style={{
                  flexShrink: 0, padding: isCompactLandscape ? '8px 14px' : '12px 20px', borderTop: `1px solid ${TV.border}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg)',
                }}>
                  <span style={{ fontSize: 11.5, color: TV.muted, fontWeight: 500 }}>
                    {dayEvents.length} session{dayEvents.length !== 1 ? 's' : ''} shown
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {localHasFilters && (
                      <button onClick={() => { handleClearAll(); }} style={{
                        padding: '6px 14px', borderRadius: 8, fontSize: 11.5, fontWeight: 600,
                        border: '1px solid #fecaca', background: 'rgba(220, 38, 38, 0.05)', color: '#EF4444',
                        cursor: 'pointer', fontFamily: 'Inter,sans-serif',
                      }}>
                        ✕ Clear all
                      </button>
                    )}
                    <button onClick={() => setMaximizeFilterOpen(false)} style={{
                      padding: '6px 18px', borderRadius: 8, fontSize: 11.5, fontWeight: 600,
                      border: 'none', background: TV.deep, color: '#fff',
                      cursor: 'pointer', fontFamily: 'Inter,sans-serif',
                    }}>
                      Done
                    </button>
                  </div>
                </div>
              </div>
            </ModalOverlay>
          )}
        </div>
      ) : (
        <div id="tour-sv-grid" style={{
          background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:14,
          overflow:'hidden', boxShadow:'0 1px 4px rgba(0,0,0,.07)',
          display:'flex', flexDirection:'column', width:'100%', minWidth:0,
          padding:'12px 14px 0',
        }}>
          <div id="tour-sv-conflicts"><ConflictSummaryBar conflictMap={conflictMap} /></div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, padding: '4px 2px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, fontWeight: 600, color: TV.muted }}>
              <InfoBadge
                title="Interactive Timetable Grid"
                text="How to work with sessions on the timetable grid:"
                items={[
                  { label: 'Click a Card', desc: 'Open the session editor to change faculty, room, day, or time.' },
                  { label: 'Drag & Drop', desc: 'Drag any editable card to a new room column or time slot.' },
                  { label: 'Merge / Split', desc: 'Combine adjacent halves or split a multi-hour session.' },
                ]}
              />
              <span>Timetable Grid · {activeDay} ({activeDayEvents.length} session{activeDayEvents.length === 1 ? '' : 's'})</span>
            </div>
          </div>
          <PolicyComplianceBox
            audit={policyAudit}
            variant="grid-banner"
            activeDay={activeDay}
            filterPolicyOnly={filterPolicyNotes}
            onToggleFilterPolicy={() => setFilterPolicyNotes(v => !v)}
            onLocateEvent={handleLocatePolicyEvent}
          />
          {visibleRooms.length === 0
            ? <EmptyState hasFilters={localHasFilters} onClear={handleClearAll} />
            : (
              <TimeGrid
                propStartHour={globalStartHour} propEndHour={globalEndHour}
                activeDay={activeDay}
                rooms={visibleRooms}
                dayEvents={activeDayEvents}
                conflictMap={conflictMap}
                draggedEvent={dd.draggedEvent}
                hoveredCell={dd.hoveredCell}
                getDropConflict={dd.getDropConflict}
                onDragStart={dd.handleDragStart}
                onDragEnd={dd.handleDragEnd}
                onDragOver={dd.handleDragOver}
                onDragLeave={dd.handleDragLeave}
                onDrop={dd.handleDrop}
                onCardClick={setSelectedEvent} onMergeEvent={dd.mergeWithNext} onSplitEvent={dd.splitEvent}
                locked={locked}
                gridSize={gridSize}
                conflictingDragIds={dd.conflictingDragIds}
                ambientConflictIds={dd.ambientConflictIds}
                ambientMergeIds={dd.ambientMergeIds}
                dragConflictBands={dd.dragConflictBands}
                mergedIds={mergedIds}
                allEvents={allEvents}
                availabilityMap={availabilityMap}
                highlightAvailable={showAvailableOnly}
                onMergeEvent={dd.mergeWithNext}
                policyMap={policyAudit.byEventId}
              />
            )
          }
        </div>
      )}

      {/* ── Modals ───────────────────────────────────────────────────────── */}
      {selectedEvent && (
        <SessionModal
          event={selectedEvent}
          allEvents={allEvents}
          onClose={() => setSelectedEvent(null)}
          masterRooms={masterRooms}
          masterFacultyList={masterFacultyList}
          readOnly={locked || selectedEvent._isReadonly}
          policyInfo={policyAudit.byEventId.get(getEventId(selectedEvent)) ?? null}
          overrideFn={overrideFn}
          onSplitEvent={dd.splitEvent}
          onMergeEvent={dd.mergeWithNext}
          onSaved={(updates) => {
            setSelectedEvent(null)
            if (!updates) return
            dd.applyEdits(updates)
          }}
        />
      )}
      {openModal === 'faculty' && (
        <FacultyFilterModal title="Filter by Faculty" options={options.allFaculty}
          selectedSet={filterFac} onToggle={toggles.faculty} onClose={() => setOpenModal(null)}
          masterFacultyList={masterFacultyList}
          allEvents={allEvents}
          
          />
          
      )}
      {openModal === 'room' && (
        <RoomFilterModal title="Filter by Room" options={options.allRooms}
          selectedSet={filterRooms} onToggle={toggles.room}
          masterRooms={masterRooms} availableRooms={availableRoomSet}
          sessionCounts={roomSessionCounts}
          onClose={() => setOpenModal(null)} />

      )}

      {/* ── Override confirmation modal ────────────────────────────────── */}
      {/* Shown instead of blocking when a conflicting drop is attempted    */}
      <OverrideConfirmModal
        pendingDrop={dd.pendingDrop}
        onConfirm={dd.confirmDrop}
        onCancel={dd.cancelDrop}
      />

      {showDeleteModal && (
        <DeleteScheduleModal 
          scheduleName={activeName}
          isMaster={false}
          onConfirm={confirmDeleteSchedule}
          onCancel={() => setShowDeleteModal(false)}
          deletingState={deletingState}
        />
      )}

      {dd.toast && (
        <Toast
          type={dd.toast.type}
          onDismiss={() => dd.setToast(null)}
          message={
            <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}>
              {dd.toast.icon === 'link' && (
                <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
                </svg>
              )}
              {dd.toast.icon === 'unlink' && (
                <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
                  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
                  <line x1="2" y1="2" x2="22" y2="22"/>
                </svg>
              )}
              {dd.toast.message}
            </span>
          }
        />
      )}

      {/* ── Version History Modal ─────────────────────────────────────────── */}
      {showVersionHistory && (
        <VersionHistoryModal
          versionHistory={scheduleMeta?.versionHistory || []}
          currentVersion={scheduleMeta?.restoredFromVersion ?? scheduleMeta?.version ?? 1}
          currentSavedAt={scheduleMeta?.restoredAt ?? scheduleMeta?.savedAt}
          isRestoredPreview={!!scheduleMeta?.restoredFromVersion}
          scheduleName={activeName}
          onClose={() => setShowVersionHistory(false)}
          restoreFn={(version) => coordRestoreScheduleVersion(id, version)}
          diffFn={(version) => coordGetScheduleVersionDiff(id, version)}
          onRestore={async (restoreResult) => {
            // A restore replaces the whole schedule — any local overrides
            // still queued from drag-and-drop reference the pre-restore
            // events and would otherwise sit around and get silently
            // auto-saved on top of the restored data a few seconds later.
            dd.revertAllOverrides()
            await loadSchedule()
            setHasUnsavedChanges(true)
          }}
        />
      )}

      {/* ── Unsaved changes — confirm before leaving the page ─────────────── */}
      {pendingLeaveAction && (
        <UnsavedChangesModal subject={activeName} onConfirm={confirmLeave} onCancel={cancelLeave} />
      )}
    </div>
  )
}

/* ── List view ───────────────────────────────────────────────────────────── */
function ListView({ dayEvents, conflictMap, hasFilters, clearFilters, onCardClick, mergedIds }) {
  if (dayEvents.length === 0) return <EmptyState hasFilters={hasFilters} onClear={clearFilters} />
  return (
    <div style={{ background: 'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:14, overflow:'hidden' }}>
      <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12.5 }}>
        <thead>
          <tr style={{ background:'var(--bg)' }}>
            {['Time','Course','Section','Type','Faculty','Room','Status'].map(h => (
              <th key={h} style={{ padding:'10px 14px', textAlign:'left', fontSize:10.5, fontWeight:700, color:'var(--muted2)', textTransform:'uppercase', letterSpacing:'.6px', borderBottom:`1px solid ${TV.border}`, whiteSpace:'nowrap' }}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dayEvents.map((ev, i) => {
            const evId     = `${ev.schedule_id ?? `${ev.courseCode}-${ev.block}-${ev.session}-${ev.day}`}`
            const conf     = conflictMap.get(evId)
            const merged   = mergedIds.has(evId)
            const noFaculty = (!ev.faculty || ev.faculty === 'TBA') && !svIsOtherDept(ev.courseCode)
            const isExtManaged = (!ev.faculty || ev.faculty === 'TBA') && svIsOtherDept(ev.courseCode)
            const isLab    = ev.session?.toUpperCase().includes('LAB')
            const sessionType = isLab ? 'LAB' : 'LEC'
            return (
              <tr key={evId}
                id={`card-${evId}`}
                onClick={() => onCardClick(ev)}
                style={{ borderBottom:`1px solid ${TV.border}`, cursor:'pointer', background:i%2===0? 'var(--surface)':'var(--bg)', transition:'background .12s' }}
                onMouseEnter={e => e.currentTarget.style.background = TV.pale}
                onMouseLeave={e => e.currentTarget.style.background = i%2===0? 'var(--surface)':'var(--bg)'}
              >
                <td style={{ padding:'10px 14px', whiteSpace:'nowrap', fontSize:11.5, color:'var(--muted2)' }}>{ev.period}</td>
                <td style={{ padding:'10px 14px' }}>
                  <span style={{ fontWeight:700, color:TV.text }}>{ev.courseCode}</span>
                  {ev.title && <span style={{ display:'block', fontSize:10.5, color:'var(--muted2)', marginTop:1, maxWidth:180, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{ev.title}</span>}
                </td>
                <td style={{ padding:'10px 14px', whiteSpace:'nowrap' }}>
                  <span style={{ fontSize:11.5, fontWeight:600, color:TV.deep, background:TV.pale, padding:'2px 7px', borderRadius:5, border:`1px solid ${TV.light}` }}>
                    {ev.program}{ev.year}{ev.block}
                  </span>
                </td>
                <td style={{ padding:'10px 14px', whiteSpace:'nowrap' }}>
                  <span style={{ fontSize:9, fontWeight:800, letterSpacing:'0.5px', color:isLab?TV.deep:TV.text, background:isLab?`rgba(0,0,0,.12)`:`rgba(0,0,0,.04)`, border:`1px solid ${isLab?TV.mid:TV.border}`, padding:'2px 6px', borderRadius:4 }}>
                    {sessionType}
                  </span>
                </td>
                <td style={{ padding:'10px 14px', fontSize:12, maxWidth:150, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                  {isExtManaged ? <span style={{ color:'var(--mint)', fontWeight:500 }}>Ext. managed</span> : noFaculty ? <span style={{ color:'#f59e0b', fontWeight:600 }}>Unassigned</span> : <span style={{ color:TV.text }}>{ev.faculty}</span>}
                </td>
                <td style={{ padding:'10px 14px', fontSize:12, color:TV.text, whiteSpace:'nowrap' }}>
                  {ev.room && ev.room !== 'TBA' ? ev.room : <span style={{ color:'var(--muted2)' }}>TBA</span>}
                </td>
                <td style={{ padding:'10px 14px' }}>
                  <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
                    {/* Only show a conflict badge if the session isn't merged,
                        OR if it's merged but the conflict is NOT just a room
                        overlap with the merge partner (e.g. it also has a
                        faculty / section conflict). */}
                    {conf && !(merged && conf.label === 'Room Conflict') && (
                      <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:9.5, fontWeight:700, background:'rgba(239, 68, 68, 0.05)', color:'#EF4444', border:'1px solid #fecaca', borderRadius:4, padding:'2px 6px' }}>
                        <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                        {conf.label}
                      </span>
                    )}
                    {merged && (
                      <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:9.5, fontWeight:700, background:TV.pale, color:TV.deep, border:`1px solid ${TV.light}`, borderRadius:4, padding:'2px 6px' }}>
                        <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                        Link
                      </span>
                    )}
                    {isExtManaged && <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:9.5, fontWeight:600, background:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'1px solid var(--meadow-border)', borderRadius:4, padding:'2px 6px' }}>Ext. managed</span>}
                    {noFaculty && !isExtManaged && <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:9.5, fontWeight:700, background:'rgba(245, 158, 11, 0.05)', color:'#92400e', border:'1px solid #fcd34d', borderRadius:4, padding:'2px 6px' }}>Unassigned</span>}
                    {!conf && !merged && !noFaculty && <span style={{ fontSize:9.5, color:'var(--muted2)' }}>—</span>}
                    {/* Edge case: merged but also has a real non-room conflict */}
                    {conf && merged && conf.label === 'Room Conflict' && (
                      // Already suppressed above — merge badge above covers this
                      null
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