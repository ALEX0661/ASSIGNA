import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend } from 'recharts'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import {
  coordCheckTurn, coordGenerate, coordCancelSolve,
  coordSaveSchedule, coordListSchedules, coordDeleteSchedule,
  coordRenameSchedule, coordDuplicateSchedule, coordSubmitSchedule, coordUnsubmitSchedule,
  coordGetRooms, coordGetSelectedRooms, coordSelectRooms, coordGetCourses,
  coordGetFaculty, coordGetFacultyCommitments, coordGetSelectedFaculty,
  coordGetSettings, coordGetSubmittedSchedule, getCoordSchedulePhases,
  coordGetManualRequirements, coordGetManualRecommendations,
  coordGetLoadPlan, coordSaveLoadPlan, coordSuggestLoadPlan, coordDeleteLoadPlan,
  getSchedulingPolicy, coordGetFailure, coordGetAttemptEvents,
} from '../../services/api'
import { useTour } from '../../hooks/useTour.jsx'
import { useCoordSolverStore } from '../../store/scheduleStore'
import ScheduleGeneratorLoader from '../admin/ScheduleGeneratorLoader'
import ManualPlacementModal, { MANUAL_TOUR_STEPS } from '../../components/manual-placement/ManualPlacementModal'
import LoadPlanModal from '../admin/parts/LoadPlanModal'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import SolveFailureModal from '../../components/solver/SolveFailureModal'
import PerRunRulesModal, { describeOverride } from '../../components/solver/PerRunRulesModal'
import ManualPlansPanel from '../../components/manual-placement/ManualPlansPanel'
import {
  listPlans, createPlan, updatePlan, renamePlan, deletePlan, defaultPlanName,
  listSavepoints, createSavepoint, deleteSavepoint,
} from '../../utils/manualPlans'
import * as planSync from '../../utils/manualPlansSync'
import TimeGrid from '../../components/schedule-view/TimeGrid'
import { buildConflictMap, isOnlineRoom, joinAdjacentHalves } from '../../components/schedule-view/svHelpers'
import roomsIcon from '../../assets/ROOMS.png'
import { ALL_DAYS, CATEGORY_KEYS, CATEGORY_META, LUNCH_START, LUNCH_END, describeCategory, fmtHourSlot, timeWindow } from '../../components/admin/policyHelpers'


import { G, PHASES, PHASE_BY_KEY, DEFAULT_PHASE_KEYS, VERDICT_META, CHECK_META, _periodHours, summarizeRoomHours, REC_META, Q_META, STATUS_COLORS, WIZ_STEPS, Skel, useToast, ToastContainer, StatusBadge, RoundBadge, QueueRail, RoomGroup, WizTopBar, WizMobileStepper, StepHeader, PhaseTimeline, PhaseReorderList, MasterScheduleModal, CoordinatorAnalytics, POLICY_CAT_ORDER, classifyCode, policyPool, CoordinatorCheckPanel } from './parts/CoordSchedulerPage.parts'

      export default function CoordSchedulerPage() {
  const { coordinatorProgram } = useAuth()
  const navigate = useNavigate()
  const { toasts, toast } = useToast()

  const [wizStep, setWizStep] = useState(1)
  const [maxReached, setMaxReached] = useState(1)
  const [slideDir, setSlideDir] = useState('enter')

  // Steps depend on which wizard step is currently mounted, since every
  // step swaps out its DOM entirely (Readiness/Generate/Review are not
  // present while on Setup, and vice versa). useTour reads `steps` fresh
  // on every render, so recomputing this per wizStep is enough to make
  // the single header '?' button show the right walkthrough wherever the
  // coordinator currently is, without needing a separate tour per step.
  const stepsForWizStep = useMemo(() => {
    if (wizStep === 1) {
      return [
        {
          target: '#tour-wiz-nav',
          title: 'Welcome to the Scheduler',
          content: 'This 4-step wizard walks you through Queue & Room Setup, Readiness checks, Generating, and finally Reviewing & Saving your schedule. Once a step is complete you can jump back to it any time by clicking its label here.',
          disableBeacon: true,
        },
        {
          target: '#tour-queue-card',
          title: 'Queue Status',
          content: 'Schedules are generated one program at a time. This card shows whose turn it is and where you sit in line — feel free to look around while you wait, but the solver stays locked until it\'s your turn.',
        },
        {
          target: '#tour-room-selection',
          title: 'Room Selection',
          content: 'Pick the lecture and lab rooms your program is allowed to use. Only rooms checked here are available to the solver, so leaving one unchecked means it will never be scheduled into it. Don\'t forget to save your selection — "Continue to Readiness" stays disabled until you do.',
          placement: 'top',
        },
        {
          target: '#tour-room-usage-legend',
          title: 'Reading the Room Badges',
          content: 'The % badge on a room shows how full it already is from programs approved ahead of you in the queue — green is mostly free, amber is filling up, red is nearly booked out. Picking a room that\'s already near capacity leaves the solver less room to work with.',
          placement: 'top',
        },
        {
          target: '#tour-my-schedules',
          title: 'My Schedules',
          content: 'Every schedule you\'ve generated and saved shows up here. A draft can be viewed, renamed, or submitted for the admin\'s approval, and a submitted schedule can still be recalled if you need to make changes.',
          // This card sits near the top of the page, so the default
          // bottom/top placement had nowhere to flip to without clipping
          // above the viewport. Anchoring to its left keeps the tooltip
          // fully on-screen regardless of scroll position.
          placement: 'left',
        },
        {
          target: '#tour-wiz-next',
          title: 'Next: Readiness',
          content: 'Once your rooms are saved, click here to move on. The steps ahead let you run the readiness check, start the solver, and review the generated timetable before saving it as a new draft.',
          placement: 'top',
        },
      ]
    }
    if (wizStep === 2) {
      return [
        {
          target: '#tour-readiness-panel',
          title: 'Readiness Check',
          content: 'This step checks whether your course and room setup can structurally support a schedule before you spend time generating one. Each check either passes, warns, or fails, and includes the underlying utilization percentage — e.g. how much of your lecture or lab room capacity is already demanded. A fail here means generating won\'t produce a usable schedule, so it\'s worth fixing the underlying course or room setup first. Hit Refresh after making changes elsewhere to re-run these checks.',
          placement: 'center',
          disableBeacon: true,
        },
        {
          target: '#tour-wiz-next',
          title: 'Next: Generate',
          content: 'Once you\'re satisfied with readiness, continue on to Generate. Note that generating itself stays locked until it\'s your turn in the queue.',
          placement: 'top',
        },
      ]
    }
    if (wizStep === 3) {
      return [
        {
          target: '#tour-solver-engine',
          title: 'Generate',
          content: 'This is the Generate step, where the constraint solver actually builds a timetable for your program using the rooms you selected earlier. Hit Start Solver to run it — it\'s safe to navigate away while it runs since it continues in the background.',
          placement: 'center',
          disableBeacon: true,
        },
        {
          target: '#tour-sch-phase-order',
          title: 'Phase Priority Order',
          content: 'New! You can now drag and drop these phases to change the order in which the solver prioritizes them. Phases scheduled earlier get first pick of available rooms and faculty.',
          placement: 'top',
        },
      ]
    }
    // wizStep === 4
    return [
      {
        target: '#tour-review-result',
        title: 'Review & Save',
        content: 'Check the generated timetable over before committing it as a draft. Every event the solver placed shows up here — switch views, filter, or search to check for anything that looks off before saving. You can still re-generate from the Generate step if something needs fixing.',
        placement: 'center',
        disableBeacon: true,
      },
      {
        target: '#tour-save-schedule',
        title: 'Save as Draft',
        content: 'Give this run a name and save it as a draft. It won\'t be submitted for approval automatically — you can find it later under My Schedules to submit whenever you\'re ready.',
        placement: 'top',
      },
    ]
  }, [wizStep])

  const { TourComponent, startTour, run: tourRunning } = useTour('coordScheduler', stepsForWizStep)

  // When the coordinator advances/returns to a different wizard step while
  // the main tour is actively running, `stepsForWizStep` above swaps out
  // entirely for that step's own array. Without this, the tour's stepIndex
  // stays wherever it was in the *previous* array (often past the end of
  // the new, shorter one), which made Joyride re-measure against
  // '#tour-wiz-nav' over and over — the "keeps re-highlighting the
  // stepper" loop. Jumping back to index 0 of the fresh array whenever the
  // wizard step actually changes (not on every render) keeps the tour
  // moving forward into that step's real content instead.
  const prevWizStepRef = useRef(wizStep)
  useEffect(() => {
    if (prevWizStepRef.current !== wizStep) {
      if (tourRunning) startTour()
      prevWizStepRef.current = wizStep
    }
  }, [wizStep, tourRunning, startTour])

  const [turnData, setTurnData] = useState(null)
  const [schedules, setSchedules] = useState([])
  const [loadingInit, setLoadingInit] = useState(true)

  const [courses, setCourses] = useState([])
  const [allRooms, setAllRooms] = useState({ lecture: [], lab: [] })
  const [selLecture, setSelLecture] = useState([])
  const [selLab, setSelLab] = useState([])
  const [roomsLoading, setRoomsLoading] = useState(true)
  const [roomsSaving, setRoomsSaving] = useState(false)
  const [roomsDirty, setRoomsDirty] = useState(false)
  const [showRoomWarningModal, setShowRoomWarningModal] = useState(false)

  // Events from every program already approved ahead of this coordinator in
  // the queue — used to show which rooms are filling up before generating,
  // and fed to the readiness checker so it doesn't count hours other
  // programs already claimed as still "available".
  const [masterEvents, setMasterEvents] = useState([])
  const [globalSettings, setGlobalSettings] = useState(null)

  // Editable solving phase order (shown on the Solve step). null = use
  // backend default order end-to-end (nothing sent to /generate).
  const [schedulePhases, setSchedulePhases] = useState(null)
  const [defaultPhaseOrder, setDefaultPhaseOrder] = useState(null)
  const [phaseOrder, setPhaseOrder] = useState(null)

  useEffect(() => {
    let cancelled = false
    getCoordSchedulePhases().then(res => {
      if (cancelled) return
      setSchedulePhases(res.phases || [])
      setDefaultPhaseOrder(res.default || null)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  // Moves the phase at fromIndex to toIndex (arbitrary distance — used by
  // both drag-and-drop and the arrow-button fallback, which just passes
  // toIndex = fromIndex ± 1).
  function reorderPhase(fromIndex, toIndex) {
    const current = (phaseOrder && phaseOrder.length ? phaseOrder : defaultPhaseOrder) || DEFAULT_PHASE_KEYS
    if (toIndex < 0 || toIndex >= current.length || fromIndex === toIndex) return
    const next = current.slice()
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setPhaseOrder(next)
  }

  const roomUsage = useMemo(() => {
    const hours = summarizeRoomHours(masterEvents)
    const activeDays = (globalSettings?.days || []).length || 6
    const startT = Number(globalSettings?.time?.start_time) || 7
    const endT = Number(globalSettings?.time?.end_time) || 21
    const weeklyCap = Math.max(1, activeDays * (endT - startT))
    const out = {}
    for (const [room, h] of Object.entries(hours)) {
      out[room] = { hours: h, pct: Math.min(100, Math.round((h / weeklyCap) * 100)) }
    }
    return out
  }, [masterEvents, globalSettings])

  const {
    processId, progress, status: statusState, result,
    error: genError, errorKind: genErrorKind,
    setProcessId, setProgress, setStatus, setLabel, setResult,
    setError, setErrorKind,
  } = useCoordSolverStore()

  // Format the rich error detail if passed as an object
  const genErrorDetails = typeof genError === 'object' ? genError : {
    failedPhase: 'Unknown Phase',
    reasons: [typeof genError === 'string' ? genError : 'Unspecified constraint failure.'],
    suggestions: ['Check your room selection and time constraints.']
  };

  // Failure modal, per-run rules and "place by hand after a failure". The same flow as the admin page,
  // except rule changes here live in React state only and are sent with that one generation.
  const [failure, setFailure] = useState(null)
  const [failureOpen, setFailureOpen] = useState(false)
  const [policyOverride, setPolicyOverride] = useState(null)   // { GROUP: { setting: value } } | null. Never saved.
  const [rulesOpen, setRulesOpen] = useState(false)
  const [appliedFixes, setAppliedFixes] = useState([])         // rule changes made from the failure modal (undoable)
  const lastPidRef = useRef(null)                              // process id of the latest generation from this page
  const failureShownRef = useRef(null)                         // which run the modal already opened for
  const errorRef = useRef(genError)
  errorRef.current = genError
  const [manualResume, setManualResume] = useState(null)       // { from, solved: [phaseKey] } | null
  const manualResumeRef = useRef(null)
  manualResumeRef.current = manualResume
  const attemptEventsRef = useRef([])
  // Both wrappers must keep one identity across renders (the modal refetches when fetchRequirements
  // changes), so they read refs instead of state.
  const fetchManualRequirements = useCallback(async (sem, order) => {
    const data = await coordGetManualRequirements(sem, order)
    const r = manualResumeRef.current
    if (!r) return data
    const done = new Set(r.solved)
    return { ...data, requirements: (data?.requirements || []).filter(q => !done.has(q.phase)) }
  }, [])
  const fetchManualRecommendations = useCallback(
    args => coordGetManualRecommendations({ ...args, preBooked: manualResumeRef.current ? attemptEventsRef.current : [] }),
    [])

  // Program-scoped Load Plan state
  const [assignmentStrategy, setAssignmentStrategy] = useState(() => {
    try { return localStorage.getItem('assigna_coord_assignment_strategy') === 'load_first' ? 'load_first' : 'time_first' } catch { return 'time_first' }
  })
  const [strictLoadPlan, setStrictLoadPlan] = useState(false)
  const [loadPlanModalOpen, setLoadPlanModalOpen] = useState(false)
  const [loadPlanVersion, setLoadPlanVersion] = useState(0)
  const [deptFaculty, setDeptFaculty] = useState([])
  const [selectedFacultyPool, setSelectedFacultyPool] = useState([])
  const [facultyCommitments, setFacultyCommitments] = useState({})
  const [coordPolicy, setCoordPolicy] = useState(null)
  const [loadPlanMeta, setLoadPlanMeta] = useState({
    loading: false,
    plannedCount: 0,
    totalSections: 0,
    majorPlannedCount: 0,
    majorTotalSections: 0,
    errorCount: 0,
    warnCount: 0,
  })
  const coordLoadPlanApi = useMemo(() => ({
    getLoadPlan: coordGetLoadPlan,
    saveLoadPlan: coordSaveLoadPlan,
    suggestLoadPlan: coordSuggestLoadPlan,
    deleteLoadPlan: coordDeleteLoadPlan,
  }), [])

  const selectAssignmentStrategy = useCallback((nextVal) => {
    const v = nextVal === 'load_first' ? 'load_first' : 'time_first'
    setAssignmentStrategy(v)
    try { localStorage.setItem('assigna_coord_assignment_strategy', v) } catch { /* ignore */ }
  }, [])

  const unselectedPreAssignedRooms = useMemo(() => {
    const missing = [];
    const selLecSet = new Set(selLecture);
    const selLabSet = new Set(selLab);
    const activeCourses = courses || [];

    for (const c of activeCourses) {
      if (!c.preferredRoom) continue;
      const prefs = c.preferredRoom.split(',').map(s => s.trim()).filter(Boolean);
      const isLec = (Number(c.unitsLecture) || 0) > 0;
      const isLab = (Number(c.unitsLab) || 0) > 0;
      
      const missingForCourse = [];
      for (const pref of prefs) {
         let found = false;
         // We consider it "found" if it's selected in any of the lists required by the course
         if (isLec && selLecSet.has(pref)) found = true;
         if (isLab && selLabSet.has(pref)) found = true;
         if (!found) missingForCourse.push(pref);
      }
      
      if (missingForCourse.length > 0) {
        missing.push({
          course: c.courseCode,
          rooms: missingForCourse
        });
      }
    }
    return missing;
  }, [courses, selLecture, selLab]);

    const [saveName, setSaveName] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [savedScheduleId, setSavedScheduleId] = useState(null)
  const [resultSearch, setResultSearch] = useState('')
  // True from the moment Stop is clicked until the backend actually confirms
  // the solve has unwound (see handleCancel). The solver only checks for a
  // cancellation between phases, so this can lag the click by a while —
  // starting a new solve during that window is what causes the "already
  // running" 409 conflict.
  const [stopRequested, setStopRequested] = useState(false)
  const [activeDay, setActiveDay] = useState('Monday')
  const [reviewViewMode, setReviewViewMode] = useState('grid')

  const [renameId, setRenameId] = useState(null)
  const [renameTmp, setRenameTmp] = useState('')
  const [actionLoading, setActionLoading] = useState(null)

  const isMyTurn = turnData?.isMyTurn

  // Separate one-time guide for the moment a coordinator first reaches
  // Step 3 while it's actually their turn. Uses its own tourId so it has
  // its own localStorage "seen" flag, independent of the Step-1 intro
  // tour above. isReady is only true while both conditions hold, so
  // useTour's internal effect re-checks (and can auto-arm) the moment
  // isMyTurn flips true via the 15s poll while already sitting on Step 3.
  const { TourComponent: TurnTourComponent } = useTour(
    'coordSchedulerYourTurn',
    [
      {
        target: '#tour-wiz-next',
        title: "It's Your Turn",
        content: "You can now run the solver — hit Start Solver whenever you're ready. It runs in the background, so it's safe to navigate away while it works.",
        disableBeacon: true,
      },
    ],
    isMyTurn && wizStep === 3,
    { isPrimary: false }
  )

  const currentProg = turnData?.currentProgram
  const myPos = turnData?.myPosition
  const qLen = turnData?.queueLength
  // Backend sometimes sends -1 (or 0) as a "position unknown" sentinel instead
  // of omitting the field entirely — guard against rendering that raw.
  const myPosDisplay = (typeof myPos === 'number' && myPos > 0) ? myPos : '–'
  const qLenDisplay = (typeof qLen === 'number' && qLen > 0) ? qLen : '–'
  const queueList = turnData?.queue || []
  const hasQueue = turnData?.queueId != null
  const roundSemester = turnData?.semester
  const roundAY = turnData?.academicYear

  useEffect(() => {
    let cancelled = false
    Promise.all([
      coordGetFaculty(false).catch(() => []),
      coordGetSelectedFaculty().catch(() => ({ faculty: [] })),
      getSchedulingPolicy().catch(() => null),
      coordGetFacultyCommitments().catch(() => ({ byFaculty: {} })),
    ]).then(([facs, sel, polRes, commitsRes]) => {
      if (cancelled) return
      setDeptFaculty(Array.isArray(facs) ? facs : [])
      setSelectedFacultyPool(Array.isArray(sel?.faculty) ? sel.faculty : [])
      setCoordPolicy(polRes?.policy || polRes || null)
      setFacultyCommitments(commitsRes?.byFaculty || {})
    })
    return () => { cancelled = true }
  }, [loadPlanVersion])

  const facultyPoolHealth = useMemo(() => {
    const semNorm = String(roundSemester || '').trim().toLowerCase()
    const semCourses = (courses || []).filter(c => {
      if (!semNorm) return true
      return String(c.semester || '1st Semester').trim().toLowerCase() === semNorm
    })
    const majors = semCourses.filter(c => !/^(GEC|MAT|NSTP|PE|PATHFIT)/i.test(String(c.courseCode || '').trim()))
    const lecMult = Number(coordPolicy?.lectureHoursPerUnit || 1.0)
    const labMult = Number(coordPolicy?.labHoursPerUnit || 3.0)
    let demandUnits = 0
    majors.forEach(c => {
      const blks = Math.max(1, Number(c.blocks) || 1)
      demandUnits += ((Number(c.unitsLecture) || 0) * lecMult + (Number(c.unitsLab) || 0) * labMult) * blks
    })
    demandUnits = Math.round(demandUnits * 10) / 10

    const restricted = selectedFacultyPool.length > 0
    const pool = restricted ? deptFaculty.filter(f => selectedFacultyPool.includes(f.name)) : deptFaculty
    let regCap = 0
    let maxCap = 0
    const covered = new Set()
    pool.forEach(f => {
      const st = String(f.status || 'full-time').toLowerCase().replace(/[^a-z]/g, '')
      const pt = st.startsWith('part') || st === 'pt'
      const dl = (Array.isArray(f.deloading) ? f.deloading : []).reduce((acc, d) => acc + Math.max(0, Number(d?.units || 0)), 0)
      const usedOther = Math.max(0, Number(facultyCommitments?.[f.name]?.units || 0))
      regCap += Math.max(0, (pt ? 15 : 24) - dl - usedOther)
      maxCap += Math.max(0, (pt ? 18 : 30) - dl - usedOther)
      ;(f.specializations || []).forEach(sp => {
        const code = String(sp?.courseCode || '').trim().toUpperCase()
        if (code) covered.add(code)
      })
    })
    regCap = Math.round(regCap * 10) / 10
    maxCap = Math.round(maxCap * 10) / 10

    const uncoveredMajors = Array.from(new Set(
      majors.map(c => String(c.courseCode || '').trim().toUpperCase()).filter(code => code && !covered.has(code)),
    ))
    const shortUnits = Math.max(0, Math.round((demandUnits - maxCap) * 10) / 10)
    const overRegularUnits = Math.max(0, Math.round((demandUnits - regCap) * 10) / 10)
    const suggestedAdd = shortUnits > 0
      ? Math.max(1, Math.ceil(shortUnits / 21))
      : overRegularUnits > 0
        ? Math.max(1, Math.ceil(overRegularUnits / 21))
        : 0

    return {
      restricted,
      poolCount: pool.length,
      totalDept: deptFaculty.length,
      demandUnits,
      regCap,
      maxCap,
      shortUnits,
      overRegularUnits,
      suggestedAdd,
      uncoveredMajors,
      isShort: demandUnits > 0 && (pool.length === 0 || shortUnits > 0),
      isTight: demandUnits > 0 && shortUnits === 0 && overRegularUnits > 0,
    }
  }, [courses, roundSemester, coordPolicy, deptFaculty, selectedFacultyPool, facultyCommitments])

  useEffect(() => {
    if (!roundSemester) return
    let cancelled = false
    setLoadPlanMeta(m => ({ ...m, loading: true }))
    coordGetLoadPlan(roundSemester)
      .then(res => {
        if (cancelled) return
        const issues = res?.issues || []
        setLoadPlanMeta({
          loading: false,
          plannedCount: Number(res?.plannedCount || 0),
          totalSections: Number(res?.totalSections || 0),
          majorPlannedCount: Number(res?.majorPlannedCount ?? res?.plannedCount ?? 0),
          majorTotalSections: Number(res?.majorTotalSections ?? res?.totalSections ?? 0),
          errorCount: issues.filter(i => i.severity === 'error').length,
          warnCount: issues.filter(i => i.severity === 'warning').length,
        })
      })
      .catch(() => {
        if (!cancelled) setLoadPlanMeta(m => ({ ...m, loading: false }))
      })
    return () => { cancelled = true }
  }, [roundSemester, loadPlanVersion])

  // When the backend has no "turn" left to report for this coordinator, it
  // just omits queueId — which used to render as "No active queue", the same
  // message shown before a queue ever existed. But "no turn left" usually
  // means the coordinator already finished this round (schedule submitted
  // or approved), not that nothing has happened yet. Tell those two apart
  // using their own schedule history so a done coordinator sees "you're
  // done", not a message implying they still need to wait on the admin.
  const latestActiveSchedule = !hasQueue
    ? [...schedules]
        .filter(s => s.status === 'submitted' || s.status === 'approved')
        .sort((a, b) => (new Date(b.createdAt || 0)) - (new Date(a.createdAt || 0)))[0]
    : null
  const doneStatus = latestActiveSchedule?.status || null // 'approved' | 'submitted' | null
  function doneTermLabel(s) {
    const parts = [s?.academicYear ? `A.Y. ${s.academicYear}` : null, s?.semester || null].filter(Boolean)
    return parts.length ? parts.join(' • ') : null
  }

  useEffect(() => { loadAll() }, [])

  // The queue rail (who's waiting/active/generating/submitted) was only ever
  // fetched once on page load, so a coordinator sitting on Setup/Readiness
  // had no way to see the active program start generating or finish without
  // refreshing the page. Poll just the turn/queue snapshot in the background —
  // but only while the tab is actually visible, so a coordinator who leaves
  // this tab open in the background all day isn't silently burning a read
  // every 10s for a screen nobody's looking at.
  useEffect(() => {
    let id = null
    function start() {
      if (id) return
      id = setInterval(() => {
        coordCheckTurn().then(t => t && setTurnData(t)).catch(() => {})
      }, 15000)
    }
    function stop() {
      if (id) { clearInterval(id); id = null }
    }
    function onVisibility() {
      if (document.hidden) stop(); else start()
    }
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => { stop(); document.removeEventListener('visibilitychange', onVisibility) }
  }, [])

  // If the admin deletes the queue and creates a new one while the coordinator
  // is on Step 4, we shouldn't let them save the old generated events under the
  // new queue's context. Wipe the state if the queue changes underneath us.
  const prevQueueId = useRef(turnData?.queueId || null)
  useEffect(() => {
    if (turnData !== undefined) {
      const qid = turnData?.queueId || null
      if (prevQueueId.current !== undefined && prevQueueId.current !== qid) {
        setResult(null)
        setStatus('idle')
        setWizStep(1)
        setMaxReached(1)
      }
      prevQueueId.current = qid
    }
  }, [turnData?.queueId])

  function loadAll() {
    setLoadingInit(true)
    setRoomsLoading(true)
    Promise.all([
      coordCheckTurn().catch(() => null),
      coordListSchedules().catch(() => []),
      coordGetCourses ? coordGetCourses().catch(() => []) : Promise.resolve([]),
        coordGetRooms ? coordGetRooms().catch(() => ({ lecture: [], lab: [] })) : Promise.resolve({ lecture: [], lab: [] }),
      coordGetSelectedRooms ? coordGetSelectedRooms().catch(() => ({ lecture: [], lab: [] })) : Promise.resolve({ lecture: [], lab: [] }),
      // Needs the actual sessions (not just approvedPrograms) to run the
      // room/faculty conflict checks in CoordinatorCheckPanel below.
      coordGetSubmittedSchedule ? coordGetSubmittedSchedule(true).catch(() => ({ schedule: [] })) : Promise.resolve({ schedule: [] }),
      coordGetSettings ? coordGetSettings().catch(() => null) : Promise.resolve(null),
    ]).then(([t, s, fetchedCourses, rooms, selected, master, settings]) => {
      setTurnData(t)
      setSchedules(Array.isArray(s) ? s : [])
      setCourses(fetchedCourses || [])
        setAllRooms({ lecture: rooms?.lecture || [], lab: rooms?.lab || [] })
      setSelLecture(selected?.lecture || [])
      setSelLab(selected?.lab || [])
      setMasterEvents(joinAdjacentHalves(master?.schedule || []))
      setGlobalSettings(settings)
    }).finally(() => { setLoadingInit(false); setRoomsLoading(false) })
  }

  function toggleRoom(type, room) {
    const setter = type === 'lecture' ? setSelLecture : setSelLab
    setter(prev => prev.includes(room) ? prev.filter(r => r !== room) : [...prev, room])
    setRoomsDirty(true)
  }

  function selectAllRooms(type) {
    const setter = type === 'lecture' ? setSelLecture : setSelLab
    setter([...(type === 'lecture' ? allRooms.lecture : allRooms.lab)])
    setRoomsDirty(true)
  }

  function clearRooms(type) {
    const setter = type === 'lecture' ? setSelLecture : setSelLab
    setter([])
    setRoomsDirty(true)
  }

  async function handleSaveRooms() {
    setRoomsSaving(true)
    try {
      await coordSelectRooms({ lecture: selLecture, lab: selLab })
      setRoomsDirty(false)
      toast('Room selection saved', 'success')
    } catch {
      toast('Failed to save room selection', 'error')
    } finally {
      setRoomsSaving(false)
    }
  }

  useEffect(() => {
    if (statusState === 'running') {
      setMaxReached(m => Math.max(m, 3))
      goStep(3)
    }
  }, [statusState])

  useEffect(() => {
    if (statusState === 'complete' && result) {
      setSaved(false)
      setSavedScheduleId(null)
      setMaxReached(m => Math.max(m, 4))
      goStep(4)
      setSaveName(prev => prev || [roundSemester, roundAY].filter(Boolean).join(' ').trim())
    }
  }, [statusState, result])

  // Belt-and-suspenders: pre-fill the save name with the academic term
  // whenever step 4 is actually reached, not just on the fresh-solve path
  // above (e.g. if the user lands on Review & Save some other way). Only
  // fills in a still-empty field — never overwrites something the
  // coordinator already typed.
  useEffect(() => {
    if (wizStep === 4 && !saveName) {
      const suggested = [roundSemester, roundAY].filter(Boolean).join(' ').trim()
      if (suggested) setSaveName(suggested)
    }
  }, [wizStep, roundSemester, roundAY])

  /* ── Interactive / Manual placement ──────────────────────────────────────
     Same flow as the admin generator, scoped to this coordinator's program and to the round the
     queue is on. A plan holds the pins, the "left to auto" classes and the phase order. It autosaves
     while open (localStorage first, then synced across devices) and its pins are only sent to the
     solver in Manual mode. The term is fixed by the queue, so a plan made for another term is listed
     but cannot be resumed. */
  const [generationMode, setGenerationMode] = useState('auto') // 'auto' | 'manual'
  const [manualModalOpen, setManualModalOpen] = useState(false)
  const { TourComponent: ManualTourComponent, startTour: startManualTour } = useTour('coordSchedulerManual', MANUAL_TOUR_STEPS, manualModalOpen, { isPrimary: false })
  const [manualLockedByReq, setManualLockedByReq] = useState({})
  const [manualLockedEvents, setManualLockedEvents] = useState([])
  const [manualSkipped, setManualSkipped] = useState({})
  const [manualPlans, setManualPlans] = useState(() => listPlans())
  const [activePlanId, setActivePlanId] = useState(null)
  const planSaveWarnedRef = useRef(false)
  const [savepoints, setSavepoints] = useState([])
  const [autosave, setAutosave] = useState({ state: 'saved', at: null })
  const pendingSaveRef = useRef(null)
  const saveTimerRef = useRef(null)
  const [syncStatus, setSyncStatus] = useState(() => planSync.getStatus())
  const [planBusy, setPlanBusy] = useState(false)
  const activePlanIdRef = useRef(null)

  const pinnedCount = Object.keys(manualLockedByReq).length
  const activePlan = manualPlans.find(p => p.id === activePlanId) || null
  const flatPlanEvents = byReq => Object.values(byReq || {}).flatMap(e => (Array.isArray(e?.events) ? e.events : []))
  const warnPlanSaveFailed = () => {
    if (planSaveWarnedRef.current) return
    planSaveWarnedRef.current = true
    toast("Couldn't save your manual plan in this browser (storage is full or blocked).", 'error', 6000)
  }
  const planBlocked = () => {
    if (statusState === 'running' || stopRequested) { toast('A schedule is generating. Try again once it finishes or is stopped.', 'error', 4000); return true }
    if (!isMyTurn) { toast("Manual placement opens when it's your program's turn.", 'info', 4000); return true }
    if (!roundSemester) { toast('No active round yet.', 'error', 4000); return true }
    return false
  }

  function makePlan(extra = {}) {
    const res = createPlan({
      name: defaultPlanName(manualPlans, roundSemester, roundAY),
      semester: roundSemester,
      academicYear: roundAY || '',
      form: null,
      phaseOrder,
      ...extra,
    })
    if (res.ok) planSync.schedulePush(res.plan.id)
    return res
  }

  function startNewPlan({ openModal = true } = {}) {
    if (planBlocked()) return
    const res = makePlan({ lockedByReq: {}, skippedReqs: {} })
    setManualPlans(res.plans)
    if (!res.ok) warnPlanSaveFailed()
    setManualLockedByReq({})
    setManualLockedEvents([])
    setManualSkipped({})
    setActivePlanId(res.plan.id)
    setGenerationMode('manual')
    if (openModal) { goStep(3); setManualModalOpen(true) }
  }

  async function resumePlan(id, { openModal = true } = {}) {
    let plan = manualPlans.find(p => p.id === id)
    if (!plan) return
    if (planBlocked()) return
    if (plan.semester !== roundSemester || (plan.academicYear || '') !== (roundAY || '')) {
      toast(`That plan is for ${[plan.semester, plan.academicYear].filter(Boolean).join(' ')}. Your current round is ${[roundSemester, roundAY].filter(Boolean).join(' ')}.`, 'error', 5000)
      return
    }
    setPlanBusy(true)
    try { plan = (await planSync.loadPlanState(id)) || null } catch { plan = listPlans().find(p => p.id === id) || null }
    setPlanBusy(false)
    setManualPlans(listPlans())
    if (!plan) { toast('That plan no longer exists.', 'error', 4000); return }
    if (plan.stub) { toast("Couldn't download this plan. Check your connection and try again.", 'error', 5000); return }
    setPhaseOrder(plan.phaseOrder || null)
    setManualLockedByReq(plan.lockedByReq || {})
    setManualLockedEvents(flatPlanEvents(plan.lockedByReq))
    setManualSkipped(plan.skippedReqs || {})
    setGenerationMode('manual')
    setActivePlanId(plan.id)
    if (openModal) { goStep(3); setManualModalOpen(true) }
  }

  // Every way into the modal goes through here, so work is never left without a plan to save into
  function openManualModal() {
    if (planBlocked()) return
    if (!activePlanId) {
      const res = makePlan({ lockedByReq: manualLockedByReq, skippedReqs: manualSkipped })
      setManualPlans(res.plans)
      if (res.ok) setActivePlanId(res.plan.id)
      else warnPlanSaveFailed()
    }
    setManualModalOpen(true)
  }

  function renameManualPlan(id, name) {
    const res = renamePlan(id, name)
    if (res) { setManualPlans(res.plans); if (!res.ok) warnPlanSaveFailed(); if (res.changed) planSync.schedulePush(id, 800) }
  }

  function deleteManualPlan(id) {
    setManualPlans(deletePlan(id))
    planSync.pushPending().catch(() => {})
    if (id === activePlanId) {
      setActivePlanId(null)
      setManualLockedByReq({})
      setManualLockedEvents([])
      setManualSkipped({})
    }
  }

  // Autosave the open plan: batched (500 ms), flushed when the modal closes, the tab hides, or the page unmounts.
  const flushPlanSave = useCallback(() => {
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = null
    const p = pendingSaveRef.current
    if (!p) return
    pendingSaveRef.current = null
    const res = updatePlan(p.id, p.patch)
    if (res.changed) { setManualPlans(res.plans); planSync.schedulePush(p.id) }
    if (res.ok) setAutosave({ state: 'saved', at: Date.now() })
    else if (res.changed) { warnPlanSaveFailed(); setAutosave({ state: 'error', at: null }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!activePlanId) return
    if (pendingSaveRef.current && pendingSaveRef.current.id !== activePlanId) flushPlanSave()
    pendingSaveRef.current = { id: activePlanId, patch: { lockedByReq: manualLockedByReq, skippedReqs: manualSkipped, phaseOrder } }
    setAutosave(a => (a.state === 'saving' ? a : { ...a, state: 'saving' }))
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(flushPlanSave, 500)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePlanId, manualLockedByReq, manualSkipped, phaseOrder])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') { flushPlanSave(); planSync.pushPending().catch(() => {}) } }
    window.addEventListener('beforeunload', flushPlanSave)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', flushPlanSave)
      document.removeEventListener('visibilitychange', onHide)
      flushPlanSave()
    }
  }, [flushPlanSave])

  // Cross-device sync: once on load, on tab focus (at most once a minute) and when back online. No polling.
  activePlanIdRef.current = activePlanId
  useEffect(() => {
    const unsub = planSync.subscribe(st => {
      setSyncStatus(st)
      const all = listPlans()
      setManualPlans(all)
      const openId = activePlanIdRef.current
      if (openId) {
        if (!all.some(p => p.id === openId)) {
          setActivePlanId(null)
          toast('This plan was deleted on another device.', 'info', 5000)
        } else {
          setSavepoints(listSavepoints(openId))
        }
      }
      if (st.conflict) {
        toast('Another device changed this plan. Its version was kept as a savepoint.', 'info', 7000)
        planSync.clearConflict()
      }
    })
    planSync.syncAll().catch(() => {})
    const onFocus = () => planSync.syncOnFocus()
    const onOnline = () => planSync.syncAll().catch(() => {})
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    return () => {
      unsub()
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    setSavepoints(activePlanId ? listSavepoints(activePlanId) : [])
  }, [activePlanId])

  function addSavepoint(label, snap, kind = 'manual') {
    if (!activePlanId) return { ok: false, savepoints: [] }
    const res = createSavepoint(activePlanId, {
      label,
      kind,
      lockedByReq: snap?.lockedByReq ?? manualLockedByReq,
      skippedReqs: snap?.skippedReqs ?? manualSkipped,
    })
    setSavepoints(res.savepoints)
    if (res.ok && !res.duplicate) planSync.schedulePush(activePlanId, 0)
    return res
  }

  function removeSavepoint(id) {
    if (activePlanId) {
      setSavepoints(deleteSavepoint(activePlanId, id))
      planSync.pushPending().catch(() => {})
    }
  }

  const loadSavepointFull = sp => planSync.loadSavepoint(activePlanId, sp.id)

  // If the queue moves to another round, close the open plan and clear the working pins:
  // pins from one term must never leak into another term's solve.
  useEffect(() => {
    if (!activePlanId) return
    const plan = manualPlans.find(p => p.id === activePlanId)
    if (plan && plan.semester === roundSemester && (plan.academicYear || '') === (roundAY || '')) return
    setActivePlanId(null)
    setManualLockedByReq({})
    setManualLockedEvents([])
    setManualSkipped({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundSemester, roundAY])

  // opts.phaseOrder: use this order for this run (state set just before the call hasn't rendered yet)
  // opts.resume: { from, freePhases } continues the failed attempt instead of starting over
  // opts.policyOverride: the rule changes for this run (defaults to the ones in state)
  async function handleGenerate(overrideLockedEvents = null, opts = {}) {
    if (!isMyTurn) return
    const lockedToUse = Array.isArray(overrideLockedEvents) ? overrideLockedEvents : manualLockedEvents
    if (generationMode === 'manual' && !Array.isArray(overrideLockedEvents) && lockedToUse.length === 0 && !opts?.resume) {
      openManualModal()
      return
    }
    setStatus('running')
    setError(null)
    setErrorKind(null)
    setResult(null)
    setSaved(false)
    setSavedScheduleId(null)
    setProgress(0)
    failureShownRef.current = null
    setFailureOpen(false)
    setManualResume(null)
    const rules = opts?.policyOverride !== undefined ? opts.policyOverride : policyOverride
    try {
      const r = await coordGenerate(
        roundSemester, opts?.phaseOrder ?? phaseOrder, generationMode === 'manual' ? lockedToUse : null,
        {
          resume: opts?.resume ?? null,
          policyOverride: rules,
          assignmentStrategy,
          strictLoadPlan: assignmentStrategy === 'load_first' && strictLoadPlan,
        },
      )
      lastPidRef.current = r.processId || r.process_id
      setProcessId(r.processId || r.process_id)
      setLabel([coordinatorProgram, roundSemester].filter(Boolean).join(' — '))
    } catch (err) {
      const raw = err?.response?.data?.detail || 'Failed to start solver.'
      const detail = Array.isArray(raw) ? raw.map(x => x?.msg || String(x)).join('\n') : String(raw)
      const busy = /already running/i.test(detail)
      setStatus('failed')
      setError(detail)
      setErrorKind(busy ? 'busy' : 'error')
      if (!busy) {
        // The solver never started, so there is no backend diagnostic: explain it here.
        const code = err?.response?.status
        failureShownRef.current = '__start__'
        const lines = detail.split('\n').filter(Boolean)
        const standard = { id: 'standard', kind: 'retry_standard', label: 'Run with the standard rules', risk: 'none', params: {},
          detail: 'Drops the rule changes for this run and generates with the dean\u2019s rules.' }
        const editRules = { id: 'edit_rules', kind: 'goto', label: 'Change the rule changes', risk: 'none', recommended: true, params: { target: 'policy' },
          detail: 'Opens the rules for this run so you can fix what\u2019s listed.' }
        setFailure(
          code === 410 ? { code: 'start_error', title: "That attempt can't be continued", reasons: lines, notes: [], fixes: [
            { id: 'retry', kind: 'retry', label: 'Start over', risk: 'none', recommended: true, params: {}, detail: 'Runs everything again from the first phase.' }] }
          : code === 400 && rules ? { code: 'bad_rules', title: "These rule changes can't be used", reasons: lines, notes: [], fixes: [editRules, standard] }
          : { code: 'start_error', title: "The solver couldn't start", reasons: lines, notes: [], fixes: [
            { id: 'retry', kind: 'retry', label: 'Try again', risk: 'none', recommended: true, params: {}, detail: 'Sends the same request again. Nothing is changed.' }] },
        )
        setFailureOpen(true)
      }
    }
  }

  // ── Failure modal ──────────────────────────────────────────────────────────
  // The backend writes one set of fixes for admins and coordinators. Coordinators can't change the school's
  // hours or courses, and their rule changes are for this run only, so adjust what they're shown.
  function forCoordinator(p) {
    if (!p) return p
    const fixes = (p.fixes || [])
      .filter(f => !(f.kind === 'goto' && ['hours', 'courses'].includes(f.params?.target)))
      .map(f => f.kind === 'policy_patch'
        ? { ...f, detail: String(f.detail || '').replace(' You can switch them back on in Settings afterwards.', ' This applies to this run only. Nothing is saved to the admin settings.') }
        : f)
    return { ...p, fixes }
  }

  // When the poller reports 'failed', fetch the backend's explanation and open the modal.
  useEffect(() => {
    if (statusState !== 'failed' || genErrorKind === 'busy') return
    const pid = lastPidRef.current || processId
    if (!pid || failureShownRef.current === pid || failureShownRef.current === '__start__') return
    // The solver store outlives this page, so a failure the coordinator already saw must not pop up again
    // every time they come back to it.
    let seen = null
    try { seen = sessionStorage.getItem('assigna.coordFailureSeen') } catch { /* storage blocked */ }
    if (seen === pid) { failureShownRef.current = pid; return }
    failureShownRef.current = pid
    try { sessionStorage.setItem('assigna.coordFailureSeen', pid) } catch { /* storage blocked */ }
    ;(async () => {
      let payload = null
      try { payload = (await coordGetFailure(pid))?.failure || null } catch { /* fall back below */ }
      if (!payload) {
        const e = errorRef.current
        payload = {
          code: 'unknown', title: "The schedule couldn't be generated", notes: [], suggestions: [], fixes: [],
          reasons: (e && typeof e === 'object' && e.reasons?.length) ? e.reasons : [typeof e === 'string' && e.trim() ? e : 'The solver stopped without saying why.'],
        }
      }
      setFailure(forCoordinator(payload))
      setFailureOpen(true)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusState, processId])

  // The failed attempt this modal is about, in the shape handleGenerate's `resume` option takes.
  function resumeFrom(freePhases = []) {
    const from = failure?.partial?.process_id
    return failure?.partial?.resumable && from ? { from, freePhases } : null
  }

  const mergeOverride = (prev, cat, patch) => ({ ...(prev || {}), [cat]: { ...((prev || {})[cat] || {}), ...patch } })

  async function applyFailureFix(fix, mode = {}) {
    const p = fix.params || {}
    switch (fix.kind) {
      case 'policy_patch': {
        // Resolve this before changing anything, so a missing attempt fails the click instead of half-applying it.
        const resume = mode.resume ? resumeFrom() : null
        if (mode.resume && !resume) throw new Error("This attempt's progress isn't available any more. Use \u201cFix and start over\u201d.")
        const next = mergeOverride(policyOverride, p.category, p.patch)
        setPolicyOverride(next)           // React state only: nothing is sent to the admin settings
        setAppliedFixes(a => [...a.filter(x => x.id !== fix.id), { id: fix.id, label: fix.label, category: p.category, keys: Object.keys(p.patch) }])
        setFailureOpen(false)
        toast(`${fix.label}. For this run only.`, 'info', 6000)
        handleGenerate(null, { resume: resume || undefined, policyOverride: next })
        return
      }
      case 'free_phases': {
        const resume = resumeFrom(p.free_phases || [])
        if (!resume) throw new Error("This attempt's progress isn't available any more. Start over instead.")
        setFailureOpen(false)
        handleGenerate(null, { resume })
        return
      }
      case 'reorder_phase': {
        if (!Array.isArray(p.order) || p.order.length === 0) throw new Error('This fix has no phase order to use.')
        setPhaseOrder(p.order)
        setFailureOpen(false)
        handleGenerate(null, { phaseOrder: p.order })
        return
      }
      case 'retry_without_locked':
        // An empty list for this run only. The manual plan itself is untouched.
        setFailureOpen(false)
        handleGenerate([])
        return
      case 'open_manual': {
        // After a partly successful attempt: keep what it placed and only ask for the rest.
        const resume = p.resumable ? resumeFrom() : null
        if (resume) {
          const att = await coordGetAttemptEvents(resume.from)   // throws (shown on the card) if it's gone
          attemptEventsRef.current = att?.events || []
          const solved = failure.partial.solved || []
          setManualResume({ from: resume.from, solved: solved.map(s => s.phase) })
          const n = solved.reduce((t, s) => t + s.events, 0)
          toast(`${n} class${n !== 1 ? 'es' : ''} from the failed attempt stay in place. You'll only see what's left.`, 'info', 7000)
        } else {
          setManualResume(null)
        }
        setGenerationMode('manual')
        setFailureOpen(false)
        openManualModal()
        return
      }
      case 'goto': {
        setFailureOpen(false)
        if (p.target === 'rooms') { goStep(1); return }
        if (p.target === 'policy') { setRulesOpen(true); return }
        throw new Error('That setting is managed by your admin.')
      }
      case 'retry_standard':
        setPolicyOverride(null)
        setAppliedFixes([])
        setFailureOpen(false)
        handleGenerate(null, { policyOverride: null })
        return
      case 'retry':
        setFailureOpen(false)
        handleGenerate(null)
        return
      default:
        throw new Error('This page does not know how to apply that fix.')
    }
  }

  async function undoAppliedFix(entry) {
    setPolicyOverride(prev => {
      const cat = { ...((prev || {})[entry.category] || {}) }
      entry.keys.forEach(k => { delete cat[k] })
      const next = { ...(prev || {}) }
      if (Object.keys(cat).length) next[entry.category] = cat
      else delete next[entry.category]
      return Object.keys(next).length ? next : null
    })
    setAppliedFixes(a => a.filter(x => x !== entry))
    toast('Back to the standard rule for this run.', 'success', 3000)
  }

  async function handleCancel() {
    if (!processId) return
    setStopRequested(true)
    try {
      await coordCancelSolve(processId)
      toast('Stopping solver…', 'info')
    } catch {
      toast('Cancel request failed to reach the server — it may keep running in the background', 'error')
    }
    // Deliberately NOT calling setStatus('idle')/setProcessId(null) here.
    // Status stays 'running' so useCoordSolverPolling keeps polling — it
    // already knows how to transition to 'idle' once the backend reports
    // the solve as actually cancelled. Jumping straight to 'idle' here used
    // to let a fast "Start Solver" click race the backend's still-running
    // process and hit the 409 "already running" conflict.
  }

  // Once the backend confirms the stop (useCoordSolverPolling sees status:
  // 'cancelled' and sets status to 'idle'), clear the "stopping" flag so the
  // Start Solver / Try Again buttons re-enable.
  useEffect(() => {
    if (stopRequested && statusState !== 'running') {
      setStopRequested(false)
    }
  }, [statusState, stopRequested])

  async function handleSaveSchedule() {
    if (!result) return
    setSaving(true)
    try {
      const savedName = saveName || 'My Schedule'
      // coordSaveSchedule just proxies whatever the backend returns for
      // POST /coordinator/schedule/save, and that shape isn't something we
      // can rely on from the frontend. Instead of guessing at response
      // fields, diff the schedule list before/after the save: whichever
      // draft is new and has the name we just saved under is the one we
      // just created. This works regardless of list ordering or how the
      // backend responds to the save call itself.
      const prevIds = new Set(schedules.map(s => s.id))
      await coordSaveSchedule({ name: savedName })
      toast('Schedule saved!', 'success')
      setSaved(true)

      const list = await coordListSchedules().catch(() => null)
      if (Array.isArray(list)) {
        setSchedules(list)
        const freshMatch = list.find(s => !prevIds.has(s.id) && s.name === savedName)
        const anyMatch = freshMatch || [...list].reverse().find(s => s.name === savedName)
        setSavedScheduleId(anyMatch?.id ?? null)
      } else {
        setSavedScheduleId(null)
        loadAll()
      }
    } catch (err) {
      toast(err?.response?.data?.detail || 'Failed to save schedule.', 'error')
    } finally {
      setSaving(false)
    }
  }

  async function handleRename(id) {
    if (!renameTmp.trim()) return
    setActionLoading(id + '_rename')
    try {
      await coordRenameSchedule(id, { name: renameTmp.trim() })
      setSchedules(p => p.map(s => s.id === id ? { ...s, name: renameTmp.trim() } : s))
      setRenameId(null)
      toast('Renamed', 'success')
    } catch { toast('Failed to rename', 'error') }
    finally { setActionLoading(null) }
  }

  const [deleteTarget, setDeleteTarget] = useState(null)

  async function confirmDelete(id) {
    if (!id) return
    setActionLoading(id + '_del')
    try {
      await coordDeleteSchedule(id)
      setSchedules(p => p.filter(s => s.id !== id))
      toast('Deleted', 'success')
      setDeleteTarget(null)
    } catch { toast('Failed to delete', 'error') }
    finally { setActionLoading(null) }
  }

  async function handleDuplicate(id, name) {
    const newName = `${name} (copy)`
    setActionLoading(id + '_dup')
    try {
      await coordDuplicateSchedule(id, { name: newName })
      toast('Duplicated', 'success')
      loadAll()
    } catch { toast('Failed to duplicate', 'error') }
    finally { setActionLoading(null) }
  }

  async function handleSubmit(id) {
    setActionLoading(id + '_sub')
    try {
      await coordSubmitSchedule(id)
      setSchedules(p => p.map(s => s.id === id ? { ...s, status: 'submitted' } : s))
      toast('Submitted for approval', 'success')
    } catch { toast('Failed to submit', 'error') }
    finally { setActionLoading(null) }
  }

  async function handleUnsubmit(id) {
    setActionLoading(id + '_unsub')
    try {
      await coordUnsubmitSchedule(id)
      setSchedules(p => p.map(s => s.id === id ? { ...s, status: 'draft' } : s))
      toast('Recalled from submission', 'info')
    } catch { toast('Failed to unsubmit', 'error') }
    finally { setActionLoading(null) }
  }

  function goStep(n) {
    setSlideDir(n > wizStep ? 'enter' : 'back')
    setWizStep(n)
    setMaxReached(m => Math.max(m, n))
  }

  const [overlayMaster, setOverlayMaster] = useState(false)
  const [isMaximized, setIsMaximized] = useState(false)
  
  // Back-to-back halves of one class show as one block
  const events = useMemo(() => joinAdjacentHalves(result?.schedule || result?.events || []), [result])
  
  const combinedEventsForGrid = useMemo(() => {
    if (!overlayMaster) return events
    const masterOthers = masterEvents
      .filter(e => e.program !== coordinatorProgram)
      .map(e => ({ ...e, _isOtherProgram: true }))
    return [...events, ...masterOthers]
  }, [events, overlayMaster, masterEvents, coordinatorProgram])

  const gridDayEvents = useMemo(() => combinedEventsForGrid.filter(e => e.day === activeDay), [combinedEventsForGrid, activeDay])
  const gridUniqueRooms = useMemo(() => Array.from(new Set(combinedEventsForGrid.map(e => e.room))).sort(), [combinedEventsForGrid])
  const filteredEvents = useMemo(() => {
    if (!resultSearch.trim()) return events
    const q = resultSearch.toLowerCase()
    return events.filter(e =>
      (e.courseCode || '').toLowerCase().includes(q) ||
      (e.day || '').toLowerCase().includes(q) ||
      (e.room || '').toLowerCase().includes(q) ||
      `${e.program}-${e.year}${e.block}`.toLowerCase().includes(q)
    )
  }, [events, resultSearch])

  const resultStats = useMemo(() => {
    if (!events.length) return null
    return {
      courses: new Set(events.map(e => e.courseCode)).size,
      rooms: new Set(events.map(e => e.room)).size,
      days: new Set(events.map(e => e.day)).size,
      sections: new Set(events.map(e => `${e.program}-${e.year}${e.block}`)).size,
    }
  }, [events])

  const totalRoomsPicked = selLecture.length + selLab.length
  const canGenerate = isMyTurn && statusState !== 'running' && !stopRequested
  const portalTarget = document.getElementById('header-stepper-portal');

  return (
    <div className="sch-root sch-wizard-shell">
      <TourComponent />
      <TurnTourComponent />

      {portalTarget 
        ? createPortal(<div id="tour-wiz-nav" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><WizTopBar step={wizStep} maxReached={maxReached} onStepClick={goStep} /></div>, portalTarget) 
        : <div id="tour-wiz-nav" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><WizTopBar step={wizStep} maxReached={maxReached} onStepClick={goStep} /></div>
      }
      <WizMobileStepper step={wizStep} maxReached={maxReached} onStepClick={goStep} />

      <div className="wiz-body">
        <div key={wizStep} className={`wiz-slide wiz-slide-${slideDir}${(wizStep === 3 && statusState === 'running') ? ' no-scroll' : ''}${wizStep === 1 ? ' step1-slide' : ''}`}>

          {wizStep === 1 && (
            <div className="sch-step1-wrap">
              <StepHeader
                number={1}
                title="Queue & Room Setup"
                subtitle={
                  hasQueue
                    ? <>Check your turn status and pick which rooms {coordinatorProgram} can use before generating.</>
                    : doneStatus === 'approved'
                      ? <>Your {doneTermLabel(latestActiveSchedule) || 'latest'} schedule was approved — nothing to do until the next round opens.</>
                      : doneStatus === 'submitted'
                        ? <>Your {doneTermLabel(latestActiveSchedule) || 'latest'} schedule is submitted — waiting on the admin's review.</>
                        : <>Waiting for the admin to open a scheduling queue.</>
                }
                badge={hasQueue && <RoundBadge semester={roundSemester} academicYear={roundAY} light />}
              />
              
              <div className="step1-grid">
                <div className="step1-col">
                  <div className="queue-card" id="tour-queue-card">
                    <div className="queue-head">
                      <div style={{ minWidth: 0 }}>
                        <div className="queue-head-title">
                          {loadingInit ? '\u00A0'
                            : !hasQueue
                              ? (doneStatus === 'approved' ? "You're done — approved" : doneStatus === 'submitted' ? 'Submitted — awaiting review' : 'No active queue')
                              : isMyTurn ? "It's your turn" : 'Waiting in line'}
                        </div>
                        <div className="queue-head-sub">
                          {loadingInit ? '\u00A0'
                            : !hasQueue
                              ? (doneStatus === 'approved'
                                  ? <>The admin approved your {doneTermLabel(latestActiveSchedule) || 'schedule'} — you're all set for this round.</>
                                  : doneStatus === 'submitted'
                                    ? <>Sit tight — the admin hasn't reviewed your {doneTermLabel(latestActiveSchedule) || 'schedule'} yet.</>
                                    : 'The admin hasn\'t opened a scheduling queue yet.')
                              : isMyTurn
                                ? 'Pick your rooms below, then continue.'
                                : <>Currently serving <strong>{currentProg}</strong> — you're up after them.</>}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                        {loadingInit ? null
                          : !hasQueue
                            ? (doneStatus === 'approved'
                                ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                                : doneStatus === 'submitted'
                                  ? <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                                  : null)
                            : isMyTurn ? (
                          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                        ) : (
                          <span>
                            <span className="queue-head-num">{myPosDisplay}</span>
                            <span className="queue-head-of">of {qLenDisplay}</span>
                          </span>
                        )}
                        <button onClick={loadAll} title="Refresh" className="qt-refresh">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"/></svg>
                        </button>
                      </div>
                    </div>

                    {hasQueue && queueList.length > 0 ? (
                      <div className="qt-rail-wrap">
                        <div style={{ fontSize: 10, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>Queue order</div>
                        <QueueRail queue={queueList} myProgram={coordinatorProgram} currentProgram={currentProg} />
                      </div>
                    ) : !hasQueue && !loadingInit && doneStatus ? (
                      <div className="qt-empty-note" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                        <span>{doneStatus === 'approved' ? 'You can review your approved schedule any time.' : 'You can still edit or withdraw it while it waits.'}</span>
                        <button onClick={() => navigate('/coordinator/schedules')}
                          style={{ background: 'none', border: 'none', fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text-hover)', cursor: 'pointer', fontFamily: 'Inter,sans-serif', display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', padding: 0, flexShrink: 0 }}>
                          View schedule →
                        </button>
                      </div>
                    ) : !hasQueue && !loadingInit ? (
                      <div className="qt-empty-note">You'll see the queue order here once the admin opens it.</div>
                    ) : null}
                  </div>

                  <div id="tour-room-selection" style={{ background: 'var(--surface)', border: `1px solid ${G.border}`, borderRadius: 12, overflow: 'hidden', boxShadow: '0 2px 12px rgba(0,0,0,0.03)', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
                    <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, flexShrink: 0 }}>
                       <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 34, height: 34, borderRadius: 9, background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px solid ${G.border}`, overflow: 'hidden', flexShrink: 0 }}>
                             <img src={roomsIcon} alt="" style={{ width: 20, height: 20, objectFit: 'contain' }} />
                          </div>
                          <div>
                             <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                 <div style={{ fontSize: 14, fontWeight: 800, color: G.ink }}>Room Selection</div>
                                 {unselectedPreAssignedRooms.length > 0 && (
                                   <div 
                                     onClick={() => setShowRoomWarningModal(true)}
                                     title="Some pre-assigned rooms are not selected. Click for details."
                                     style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 22, height: 22, borderRadius: '50%', background: G.amberSoft, cursor: 'pointer', color: '#92400E', border: '1px solid #FDE68A' }}>
                                     <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                                   </div>
                                 )}
                               </div>
                             <div style={{ fontSize: 11.5, color: G.muted, marginTop: 1 }}>Only these rooms will be used when generating</div>
                          </div>
                       </div>
                       {!roomsLoading && (
                         <div style={{ padding: '5px 12px', background: totalRoomsPicked ? 'var(--meadow-soft)' : G.amberSoft, color: totalRoomsPicked ? 'var(--meadow-deep)' : '#92400E', fontSize: 11.5, fontWeight: 700, borderRadius: 99, flexShrink: 0 }}>
                           {totalRoomsPicked} selected
                         </div>
                       )}
                    </div>

                    {!roomsLoading && (
                      <div style={{ padding: '0 16px 10px', flexShrink: 0 }}>
                        <div style={{ height: 4, background: G.borderLight, borderRadius: 99, overflow: 'hidden' }}>
                          <div style={{
                            height: '100%', borderRadius: 99, transition: 'width .3s',
                            width: `${(allRooms.lecture.length + allRooms.lab.length) ? (totalRoomsPicked / (allRooms.lecture.length + allRooms.lab.length)) * 100 : 0}%`,
                            background: totalRoomsPicked ? `linear-gradient(90deg, ${G.meadowBorder}, ${G.meadow})` : G.amber,
                          }} />
                        </div>
                      </div>
                    )}
                    
                    <div style={{ padding: '14px 16px 16px', borderTop: `1px solid ${G.border}`, flex: 1, minHeight: 0, overflowY: 'auto' }}>
                      {roomsLoading ? (
                        <div style={{ display: 'flex', gap: 20 }}>
                          <Skel h={60} style={{ flex: 1 }} /><Skel h={60} style={{ flex: 1 }} />
                        </div>
                      ) : (
                        <>
                          {totalRoomsPicked === 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 7, background: G.amberSoft, border: `1px solid ${G.amberBorder}`, fontSize: 11.5, color: '#92400E', fontWeight: 600, marginTop: 8, marginBottom: 12 }}>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                              No rooms selected — the solver will fall back to every room in the system.
                            </div>
                          )}
                          {(() => {
                            const hasLec = allRooms.lecture.length > 0
                            const hasLab = allRooms.lab.length > 0
                            const bothPresent = hasLec && hasLab
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 4 }}>
                                
                                <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap' }}>
                                  {(bothPresent || hasLec) && (
                                    <RoomGroup title="Lecture Rooms" all={allRooms.lecture} selected={selLecture} onToggle={r => toggleRoom('lecture', r)} onSelectAll={() => selectAllRooms('lecture')} onClear={() => clearRooms('lecture')} usage={roomUsage} />
                                  )}
                                  {bothPresent && (
                                    <RoomGroup title="Lab Rooms" all={allRooms.lab} selected={selLab} onToggle={r => toggleRoom('lab', r)} onSelectAll={() => selectAllRooms('lab')} onClear={() => clearRooms('lab')} usage={roomUsage} />
                                  )}
                                  {hasLab && !hasLec && (
                                    <RoomGroup title="Lab Rooms" all={allRooms.lab} selected={selLab} onToggle={r => toggleRoom('lab', r)} onSelectAll={() => selectAllRooms('lab')} onClear={() => clearRooms('lab')} usage={roomUsage} />
                                  )}
                                </div>
                                {!bothPresent && hasLec && (
                                  <RoomGroup title="Lab Rooms" all={allRooms.lab} compact />
                                )}
                                {!bothPresent && hasLab && (
                                  <RoomGroup title="Lecture Rooms" all={allRooms.lecture} compact />
                                )}
                                {!hasLec && !hasLab && (
                                  <>
                                    <RoomGroup title="Lecture Rooms" all={allRooms.lecture} compact />
                                    <RoomGroup title="Lab Rooms" all={allRooms.lab} compact />
                                  </>
                                )}
                              </div>
                            )
                          })()}
                        </>
                      )}
                    </div>
                    
                    <div style={{ padding: '10px 16px', borderTop: `1px solid ${G.border}`, display: 'flex', justifyContent: 'flex-end', background: 'var(--surface)', flexShrink: 0 }}>
                       <button className="btn-primary" onClick={handleSaveRooms} disabled={roomsSaving || !roomsDirty} style={{ padding: '8px 20px', fontSize: 12.5 }}>
                          {roomsSaving ? <svg className="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> : null}
                          {roomsDirty ? 'Save Room Selection' : 'Room Selection Saved'}
                       </button>
                    </div>
                  </div>
                </div>

                <div className="sch-card" id="tour-my-schedules" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                  <div className="sch-card-header" style={{ padding: '16px 20px', flexShrink: 0, justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <h2 className="sch-card-title" style={{ fontSize: 14 }}>My Schedules</h2>
                      {!loadingInit && <span style={{ padding: '2px 8px', borderRadius: 6, fontSize: 10.5, fontWeight: 700, background: G.meadowSoft, color: 'var(--meadow-text)' }}>{schedules.length}</span>}
                    </div>
                    <button onClick={() => navigate('/coordinator/schedules')} style={{ background: 'none', border: 'none', fontSize: 12, fontWeight: 700, color: 'var(--meadow-text-hover)', cursor: 'pointer', fontFamily: 'Inter,sans-serif', display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
                      View All
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6"/></svg>
                    </button>
                  </div>
                  <div style={{ flex: 1, overflowY: 'auto', minHeight: 0, background: 'var(--surface)' }}>
                    {loadingInit ? (
                      <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {[1, 2, 3].map(i => <Skel key={i} h={56} r={8} />)}
                      </div>
                    ) : schedules.length === 0 ? (
                      <div style={{ padding: '40px 20px', textAlign: 'center', color: G.muted, fontSize: 13.5, fontWeight: 500 }}>No saved schedules yet. Generate one to get started!</div>
                    ) : (
                      schedules.slice(0, 8).map((sch) => {
                        const isRenaming = renameId === sch.id
                        const loading = actionLoading && actionLoading.startsWith(sch.id)
                        const schSemester = sch.semester || roundSemester
                        const schAY = sch.academicYear || roundAY
                        const subLine = [schSemester || null, schAY ? `A.Y. ${schAY}` : null].filter(Boolean).join(' • ') || null
                        
                        return (
                          <div key={sch.id} className="saved-item">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              {isRenaming ? (
                                <div style={{ display: 'flex', gap: 7, alignItems: 'center', marginBottom: 6 }} onClick={e => e.stopPropagation()}>
                                  <input autoFocus value={renameTmp} onChange={e => setRenameTmp(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleRename(sch.id)}
                                    style={{ padding: '6px 10px', borderRadius: 7, border: `1.5px solid ${G.meadow}`, fontSize: 12.5, fontFamily: 'Inter,sans-serif', color: G.ink, outline: 'none', width: '100%' }} />
                                  <button className="btn-primary" onClick={() => handleRename(sch.id)} style={{ padding: '6px 10px', fontSize: 11 }}>Save</button>
                                  <button className="btn-outline" onClick={() => setRenameId(null)} style={{ padding: '6px 9px', fontSize: 11 }}>Cancel</button>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                                  <span className="saved-name">{sch.name}</span>
                                  <StatusBadge status={sch.status} />
                                </div>
                              )}
                              {subLine && <span className="saved-sub">{subLine}</span>}
                              
                              <div style={{ fontSize: 11.5, color: G.muted, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
                                {sch.eventCount != null && <span style={{ fontWeight: 600 }}>{sch.eventCount} events</span>}
                              </div>
                              {sch.status === 'draft' && sch.rejectionFeedback && (
                                <div style={{ marginTop: 7, padding: '6px 10px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(220, 38, 38, 0.28)', color: '#B91C1C', fontSize: 11.5, fontWeight: 500, lineHeight: 1.4 }}>
                                  {sch.rejectionFeedback}
                                </div>
                              )}
                              
                              {sch.status === 'draft' && !isRenaming && (
                                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                                  <button className="btn-outline" style={{ padding: '5px 12px', fontSize: 11 }} onClick={() => navigate(`/coordinator/schedules/${sch.id}`)}>View</button>
                                  <button className="btn-outline" style={{ padding: '5px 12px', fontSize: 11 }} onClick={() => { setRenameId(sch.id); setRenameTmp(sch.name) }}>Rename</button>
                                  <button className="btn-primary" style={{ padding: '5px 12px', fontSize: 11 }} onClick={() => handleSubmit(sch.id)} disabled={!!loading}>Submit</button>
                                </div>
                              )}
                              {sch.status === 'submitted' && (
                                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                                  <button className="btn-outline" style={{ padding: '5px 12px', fontSize: 11 }} onClick={() => navigate(`/coordinator/schedules/${sch.id}`)}>View</button>
                                  <button className="btn-outline" style={{ padding: '5px 12px', fontSize: 11 }} onClick={() => handleUnsubmit(sch.id)} disabled={!!loading}>Recall</button>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {wizStep === 2 && (
            <div id="tour-readiness-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <StepHeader
                number={2}
                title="Check Readiness"
                subtitle={<>Verify structural feasibility and course setup for <strong style={{ opacity: .95 }}>{coordinatorProgram}</strong> before generating.</>}
                badge={<RoundBadge semester={roundSemester} academicYear={roundAY} light />}
              />
              {hasQueue && !isMyTurn && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 10, background: G.amberSoft, border: `1px solid ${G.amberBorder}`, fontSize: 12.5, color: '#92400E', fontWeight: 600 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                  It's not your turn yet — you can review readiness now, but generating will stay locked until <strong>{currentProg || 'the current program'}</strong> finishes.
                </div>
              )}
              <CoordinatorCheckPanel semester={roundSemester} masterEvents={masterEvents} />
            </div>
          )}

          {wizStep === 3 && (
            // flex:1 + minHeight:0 is only needed for the "running" card, which
            // must fill the available height exactly so its centered loader
            // looks right. For every other state (idle/failed/complete) this
            // forced the card into a fixed-height flex box — when its content
            // (error banner + action buttons) ran taller than that box, the
            // overflow wasn't picked up by the wiz-slide scroll container, so
            // the buttons could render past the visible edge with no way to
            // scroll to them. Letting those states size naturally (height:auto)
            // fixes that.
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, ...(statusState === 'running' ? { flex: 1, minHeight: 0 } : {}) }}>
              <StepHeader
                number={3}
                title="Generate Schedule"
                subtitle={<>Run the constraint solver for <strong style={{ opacity: .95 }}>{coordinatorProgram}</strong> using your selected rooms.</>}
                badge={<RoundBadge semester={roundSemester} academicYear={roundAY} light />}
              />

              {statusState === 'running' && (
                <div className="fadein sch-card sch-running-card" style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:14, padding:'16px 28px', position:'relative', overflow:'hidden', minHeight:0 }}>
                  <div style={{ position:'absolute', inset:0, background:`linear-gradient(160deg, ${G.meadowSoft} 0%, var(--surface) 55%, ${G.bg} 100%)`, pointerEvents:'none' }} />

                  <div style={{ position:'relative', zIndex:1, flexShrink:0 }}>
                    <ScheduleGeneratorLoader message="" progress={progress} showProgress={false} isOverlay={false} />
                  </div>

                  <div style={{ width:'100%', maxWidth:520, position:'relative', zIndex:1, flexShrink:0 }}>
                    <PhaseTimeline currentPhaseIdx={Math.floor((progress / 100) * 7)} status={statusState} progress={progress}
                      order={phaseOrder || defaultPhaseOrder} defaultOrder={defaultPhaseOrder} editable={false} />
                  </div>

                  <p style={{ position:'relative', zIndex:1, fontSize:12, color:G.muted, fontWeight:500, textAlign:'center', margin:0, lineHeight:1.5, flexShrink:0 }}>
                    {stopRequested
                      ? 'Stopping — the solver only checks for this between phases, so it can take a moment.'
                      : 'Running in the background — you can safely navigate away.'}
                  </p>
                </div>
              )}

              {statusState !== 'running' && (
                <>
                <div className="sch-card" id="tour-solver-engine">
                  <div className="sch-card-header">
                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                        <h2 className="sch-card-title" style={{ margin:0 }}>Solver engine</h2>
                        {pinnedCount > 0 && (
                          <span style={{ fontSize:10.5, fontWeight:700, padding:'2px 8px', borderRadius:999, background:'var(--meadow-soft)', color:'var(--meadow-text)', border:'1px solid var(--meadow-border)', whiteSpace:'nowrap' }}>
                            {pinnedCount} pinned
                          </span>
                        )}
                      </div>
                      <p className="sch-card-sub" style={{ marginTop: 0 }}>{totalRoomsPicked} room{totalRoomsPicked === 1 ? '' : 's'} selected to evaluate.</p>
                    </div>
                    <div className="sch-solve-controls">
                      <div id="tour-solver-mode" style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', justifyContent:'flex-start' }}>
                      <div style={{ display:'inline-flex', padding:2, borderRadius:9, background:'var(--bg)', border:'1px solid var(--border)' }}>
                        <button type="button" onClick={() => setGenerationMode('auto')}
                          style={{ padding:'5px 11px', borderRadius:7, border:'none', cursor:'pointer', fontSize:11.5, fontWeight:700, fontFamily:"'Inter',sans-serif",
                            background: generationMode === 'auto' ? 'var(--surface)' : 'transparent', color: generationMode === 'auto' ? G.ink : G.muted,
                            boxShadow: generationMode === 'auto' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none' }}>
                          Automated
                        </button>
                        <button type="button" disabled={!canGenerate} onClick={() => { setGenerationMode('manual'); openManualModal() }}
                          style={{ padding:'5px 11px', borderRadius:7, border:'none', cursor: canGenerate ? 'pointer' : 'not-allowed', fontSize:11.5, fontWeight:700, fontFamily:"'Inter',sans-serif",
                            background: generationMode === 'manual' ? 'var(--meadow-soft)' : 'transparent', color: generationMode === 'manual' ? 'var(--meadow-text)' : G.muted,
                            opacity: canGenerate ? 1 : 0.5 }}>
                          Manual
                        </button>
                      </div>
                      {generationMode === 'manual' && (
                        <button type="button" onClick={openManualModal} disabled={!canGenerate}
                          style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'7px 12px', whiteSpace:'nowrap', borderRadius:8,
                            border:'1px solid var(--meadow-border)', background:'var(--meadow-soft)', color:'var(--meadow-text)', fontSize:12, fontWeight:700,
                            cursor: canGenerate ? 'pointer' : 'not-allowed', opacity: canGenerate ? 1 : 0.5 }}>
                          {pinnedCount > 0 ? `Edit picks (${pinnedCount})` : 'Place classes'}
                        </button>
                      )}
                      <button type="button" onClick={() => setRulesOpen(true)} disabled={!canGenerate}
                        title="Change the placement rules for this generation only. Nothing is saved."
                        style={{ display:'inline-flex', alignItems:'center', gap:6, padding:'7px 12px', whiteSpace:'nowrap', borderRadius:8,
                          border: `1px solid ${policyOverride ? 'var(--meadow-border)' : 'var(--border)'}`,
                          background: policyOverride ? 'var(--meadow-soft)' : 'var(--surface)', color: policyOverride ? 'var(--meadow-text)' : G.muted,
                          fontSize:12, fontWeight:700, cursor: canGenerate ? 'pointer' : 'not-allowed', opacity: canGenerate ? 1 : 0.5 }}>
                        {policyOverride ? 'Rules for this run (changed)' : 'Rules for this run'}
                      </button>
                    </div>
                    <button className="action-btn solve" onClick={handleGenerate} disabled={!canGenerate} style={{ padding:'10px 22px', fontSize:13, flexShrink:0, whiteSpace:'nowrap' }}>
                      {statusState === 'complete' || statusState === 'failed'
                        ? <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.2"/></svg> Re-generate</>
                        : <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg> {generationMode === 'manual' && pinnedCount === 0 ? 'Place classes' : 'Start Solver'}</>
                      }
                    </button>
                    </div>
                  </div>

                  {policyOverride && (
                    <div role="status" style={{ display:'flex', flexWrap:'wrap', alignItems:'center', gap:10, padding:'10px 20px', background:'var(--meadow-soft)', borderBottom:`1px solid ${G.meadowBorder}`, fontSize:12.5, color:'var(--meadow-text)', fontWeight:600 }}>
                      <span style={{ fontWeight:800 }}>Rules changed for this run only</span>
                      <span style={{ flex:1, minWidth:200 }}>{describeOverride(policyOverride).join(' · ')}</span>
                      <button type="button" className="solve-action-btn ghost" style={{ padding:'5px 11px', fontSize:12 }} onClick={() => setRulesOpen(true)}>Edit</button>
                      <button type="button" className="solve-action-btn ghost" style={{ padding:'5px 11px', fontSize:12 }} onClick={() => { setPolicyOverride(null); setAppliedFixes([]) }}>Use the standard rules</button>
                    </div>
                  )}

                  <div className="sch-card-body">
                    <div id="tour-phase-timeline">
                      <PhaseTimeline currentPhaseIdx={Math.floor((progress / 100) * 7)} status={statusState} progress={progress}
                        order={phaseOrder || defaultPhaseOrder} defaultOrder={defaultPhaseOrder}
                        onReorder={reorderPhase} onReset={() => setPhaseOrder(null)} editable />
                    </div>

                    {!isMyTurn && statusState === 'idle' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', borderRadius: 9, background: G.amberSoft, border: `1px solid ${G.amberBorder}`, fontSize: 12.5, color: '#92400E', fontWeight: 600, marginTop: 14 }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                        Generation is locked — it's not your turn yet.
                      </div>
                    )}

                    {statusState === 'failed' && genErrorKind === 'busy' && (
                      <div className="fadein solve-result" style={{ marginTop:14 }}>
                        <div className="solve-result-body" style={{ background: G.amberSoft }}>
                          <div style={{ width:44, height:44, borderRadius:'50%', background:'rgba(245, 158, 11, 0.1)', border:'1.5px solid #FDE68A', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                          </div>
                          <div>
                            <div style={{ fontSize:16, fontWeight:800, color:'#92400E', marginBottom:3 }}>Solver Is Busy</div>
                            <div style={{ fontSize:13.5, color:'#92400E', fontWeight:500 }}>Only one schedule can be generated system-wide at a time — another program chair (or the Dean) currently has the solver running. Your room selection is unaffected — wait a bit and try again.</div>
                          </div>
                        </div>
                        <div className="solve-result-actions">
                          <button className="solve-action-btn primary" onClick={handleGenerate} disabled={!canGenerate}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.2"/></svg>
                            Try Again
                          </button>
                        </div>
                      </div>
                    )}

                    {statusState === 'failed' && genErrorKind !== 'busy' && (
                      <div className="fadein solve-result failed" style={{ marginTop: 14 }}>
                        <div className="solve-result-body" style={{ background: 'rgba(239, 68, 68, 0.05)', padding: '20px' }}>
                          <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'rgba(239, 68, 68, 0.1)', border: '1.5px solid #FCA5A5', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 16, fontWeight: 800, color: '#FCA5A5', marginBottom: 4 }}>
                              Generation Failed in Phase: {genErrorDetails?.failedPhase || 'Constraint Solving'}
                            </div>

                            <div style={{ maxHeight: 260, overflowY: 'auto', paddingRight: 6 }}>
                              {/* Cause */}
                              {genErrorDetails?.reasons?.map((reason, idx) => (
                                <p key={idx} style={{ fontSize: 13, color: '#EF4444', margin: '4px 0', fontWeight: 500 }}>
                                  • {reason}
                                </p>
                              ))}

                              {/* Actionable Suggestions */}
                              {genErrorDetails?.suggestions?.length > 0 && (
                                <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 8, background: 'var(--surface)', border: '1px solid #FECACA' }}>
                                  <div style={{ fontSize: 12, fontWeight: 800, color: '#FCA5A5', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 4 }}>
                                    Suggested Actions:
                                  </div>
                                  {genErrorDetails.suggestions.map((sug, idx) => (
                                    <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12.5, color: '#7F1D1D', marginTop: 4 }}>
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5" style={{ flexShrink: 0, marginTop: 2 }}><polyline points="9 18 15 12 9 6"/></svg>
                                      <span>{sug}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="solve-result-actions">
                          {failure && (
                            <button className="solve-action-btn ghost" onClick={() => setFailureOpen(true)}>
                              See how to fix it
                            </button>
                          )}
                          <button className="solve-action-btn ghost" onClick={() => goStep(1)}>
                            Adjust Room Selection
                          </button>
                          <button className="solve-action-btn primary" onClick={handleGenerate} disabled={!canGenerate}>
                            Try Again
                          </button>
                        </div>
                      </div>
                    )}

                    {statusState === 'complete' && (
                      <div className="fadein solve-result complete" style={{ marginTop:14 }}>
                        <div className="solve-result-body" style={{ background:'var(--meadow-soft)' }}>
                          <div style={{ width:44, height:44, borderRadius:'50%', background:'var(--meadow-soft)', border:'1.5px solid var(--mint)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                          </div>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:16, fontWeight:800, color:G.ink, marginBottom:3 }}>Schedule Generated Successfully</div>
                            <div style={{ fontSize:13.5, color:G.muted, fontWeight:500 }}>
                              Your generated schedule is ready in memory.
                            </div>
                          </div>
                        </div>
                        <div className="solve-result-actions">
                          <button className="solve-action-btn primary" onClick={() => goStep(4)}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            View Result
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Program-scoped Faculty Assignment & Load Plan card (matches Solver engine card) */}
                <div className="sch-card" style={{ marginTop: 14 }}>
                  <div className="sch-card-header" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <div className="sch-card-title">Faculty Assignment</div>
                        <span style={{
                          fontSize: 10.5, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
                          background: 'var(--meadow-soft)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)',
                        }}>
                          {coordinatorProgram} Load Plan
                        </span>
                        <ReadinessInfoBadge
                          title="Schedule First vs. Plan Loads First"
                          label="How Faculty Assignment works"
                          items={[
                            { label: 'Schedule first (Recommended)', text: 'Places class times and rooms first, then automatically assigns the best-fit teachers from your Faculty Pool.' },
                            { label: 'Plan loads first', text: `Lets you decide who teaches each ${coordinatorProgram} section ahead of time, then builds the timetable around your Load Plan.` },
                            { label: 'Strict mode', text: 'By default, if a room or time slot is too tight, the solver asks before adjusting a planned assignment. Turn on Strict mode to stop instead of changing any planned teacher.' },
                          ]}
                        />
                      </div>
                      <div className="sch-card-sub">
                        {assignmentStrategy === 'load_first'
                          ? `Builds the timetable around ${coordinatorProgram}'s saved Load Plan.`
                          : 'Builds the timetable first, then assigns the best-fit teachers from your Faculty Pool.'}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <div
                        role="radiogroup"
                        aria-label="Faculty assignment strategy"
                        style={{ display: 'inline-flex', padding: 2, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', gap: 2 }}
                      >
                        {[
                          ['time_first', 'Schedule first'],
                          ['load_first', 'Plan loads first'],
                        ].map(([key, lbl]) => {
                          const active = assignmentStrategy === key
                          return (
                            <button
                              key={key}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => selectAssignmentStrategy(key)}
                              style={{
                                padding: '5px 11px',
                                borderRadius: 6,
                                border: 'none',
                                background: active ? 'var(--meadow-soft)' : 'transparent',
                                color: active ? 'var(--meadow-text)' : 'var(--muted)',
                                fontSize: 12,
                                fontWeight: 700,
                                cursor: 'pointer',
                                fontFamily: 'inherit',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {lbl}
                            </button>
                          )
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setLoadPlanModalOpen(true)}
                        disabled={stopRequested}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '7px 13px',
                          borderRadius: 8,
                          border: assignmentStrategy === 'load_first' ? 'none' : '1px solid var(--meadow-border)',
                          background: assignmentStrategy === 'load_first'
                            ? 'linear-gradient(135deg, var(--meadow), var(--meadow-deep))'
                            : 'var(--meadow-soft)',
                          color: assignmentStrategy === 'load_first' ? '#fff' : 'var(--meadow-text)',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: stopRequested ? 'not-allowed' : 'pointer',
                          fontFamily: 'inherit',
                          whiteSpace: 'nowrap',
                          boxShadow: assignmentStrategy === 'load_first' ? '0 2px 8px rgba(0,0,0,0.18)' : 'none',
                        }}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                          <rect x="3" y="4" width="18" height="16" rx="2" />
                          <line x1="8" y1="9" x2="16" y2="9" />
                          <line x1="8" y1="13" x2="14" y2="13" />
                        </svg>
                        Open Load Plan
                      </button>
                    </div>
                  </div>

                  <div className="sch-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {/* Compact 2-tile status strip: Faculty Pool + Load Plan progress */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                      {/* Pool tile */}
                      <div style={{
                        padding: '10px 13px',
                        borderRadius: 10,
                        border: '1px solid var(--border)',
                        background: 'var(--bg)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                      }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted2)' }}>
                            Faculty Pool
                          </div>
                          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)', marginTop: 2 }}>
                            {facultyPoolHealth.restricted
                              ? `${facultyPoolHealth.poolCount} selected teachers`
                              : `All ${facultyPoolHealth.totalDept} dept teachers`}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>
                            {facultyPoolHealth.regCap}u remaining regular capacity
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/coordinator/faculty')}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 7,
                            border: '1px solid var(--border)',
                            background: 'var(--surface)',
                            color: 'var(--ink)',
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            fontFamily: 'inherit',
                          }}
                        >
                          Manage →
                        </button>
                      </div>

                      {/* Load Plan progress tile */}
                      {(() => {
                        const totalMaj = loadPlanMeta.majorTotalSections || 0
                        const plannedMaj = loadPlanMeta.majorPlannedCount || 0
                        const pct = totalMaj > 0 ? Math.min(100, Math.round((plannedMaj / totalMaj) * 100)) : 0
                        return (
                          <div style={{
                            padding: '10px 13px',
                            borderRadius: 10,
                            border: `1px solid ${loadPlanMeta.errorCount > 0 ? 'rgba(220,38,38,0.30)' : 'var(--border)'}`,
                            background: 'var(--bg)',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            gap: 6,
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted2)' }}>
                                Saved Load Plan
                              </span>
                              <span style={{ fontSize: 11.5, fontWeight: 800, color: loadPlanMeta.errorCount > 0 ? '#dc2626' : plannedMaj > 0 ? 'var(--meadow-text)' : 'var(--muted)' }}>
                                {loadPlanMeta.loading
                                  ? 'Checking…'
                                  : totalMaj > 0
                                    ? `${plannedMaj} / ${totalMaj} majors planned${loadPlanMeta.errorCount > 0 ? ` · ${loadPlanMeta.errorCount} err` : ''}`
                                    : 'No majors yet'}
                              </span>
                            </div>
                            <div style={{ height: 5, borderRadius: 99, background: 'var(--hover)', overflow: 'hidden' }}>
                              <div style={{
                                width: `${pct}%`,
                                height: '100%',
                                background: loadPlanMeta.errorCount > 0 ? '#dc2626' : 'var(--meadow)',
                                borderRadius: 99,
                                transition: 'width .2s ease',
                              }} />
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 11, color: 'var(--muted)' }}>
                              <span>
                                {assignmentStrategy === 'load_first'
                                  ? (plannedMaj > 0 ? 'Active for this generation' : 'Open Load Plan to assign teachers first')
                                  : 'Optional — switch to "Plan loads first" to enforce'}
                              </span>
                              {assignmentStrategy === 'load_first' && (
                                <label
                                  title="Strict mode stops with an error instead of changing any planned teacher assignment."
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: strictLoadPlan ? '#b45309' : 'var(--ink)', cursor: 'pointer', whiteSpace: 'nowrap' }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={strictLoadPlan}
                                    onChange={e => setStrictLoadPlan(e.target.checked)}
                                    style={{ accentColor: 'var(--meadow)' }}
                                  />
                                  Strict mode
                                </label>
                              )}
                            </div>
                          </div>
                        )
                      })()}
                    </div>

                    {/* Live Faculty Pool sufficiency warning & suggestion */}
                    {(facultyPoolHealth.isShort || facultyPoolHealth.isTight || facultyPoolHealth.uncoveredMajors.length > 0) && (
                      <div
                        role="alert"
                        style={{
                          padding: '10px 13px',
                          borderRadius: 9,
                          border: `1px solid ${facultyPoolHealth.isShort ? 'rgba(220,38,38,0.32)' : 'rgba(245,158,11,0.38)'}`,
                          background: facultyPoolHealth.isShort ? 'rgba(220,38,38,0.06)' : 'rgba(245,158,11,0.08)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          flexWrap: 'wrap',
                          fontSize: 12,
                          color: facultyPoolHealth.isShort ? '#991b1b' : '#92400e',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, flex: '1 1 260px' }}>
                          {facultyPoolHealth.isShort ? (
                            <div>
                              <strong>Not enough teachers selected:</strong> {facultyPoolHealth.poolCount} teacher{facultyPoolHealth.poolCount === 1 ? '' : 's'} can&apos;t cover all {facultyPoolHealth.demandUnits} units of classes. Add about <strong>{facultyPoolHealth.suggestedAdd} more teacher{facultyPoolHealth.suggestedAdd === 1 ? '' : 's'}</strong> on the Faculty page so no class is left unassigned.
                            </div>
                          ) : facultyPoolHealth.isTight ? (
                            <div>
                              <strong>Teacher load is tight:</strong> Some teachers will need extra load to cover all classes. Adding <strong>{facultyPoolHealth.suggestedAdd}+ teacher{facultyPoolHealth.suggestedAdd === 1 ? '' : 's'}</strong> will keep everyone within normal hours.
                            </div>
                          ) : null}
                          {facultyPoolHealth.uncoveredMajors.length > 0 && (
                            <div>
                              <strong>Subjects without a teacher tagged:</strong> {facultyPoolHealth.uncoveredMajors.length} subject{facultyPoolHealth.uncoveredMajors.length === 1 ? '' : 's'} ({facultyPoolHealth.uncoveredMajors.slice(0, 4).join(', ')}{facultyPoolHealth.uncoveredMajors.length > 4 ? '…' : ''}) need a specialist tagged in Faculty → Deload &amp; Specs.
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/coordinator/faculty')}
                          style={{
                            padding: '6px 11px',
                            borderRadius: 7,
                            border: `1px solid ${facultyPoolHealth.isShort ? 'rgba(220,38,38,0.35)' : 'rgba(245,158,11,0.45)'}`,
                            background: 'var(--surface)',
                            color: facultyPoolHealth.isShort ? '#dc2626' : '#b45309',
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            fontFamily: 'inherit',
                          }}
                        >
                          Go to Faculty →
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Saved manual plans, plans for this round first */}
                <ManualPlansPanel
                  plans={manualPlans}
                  activePlanId={activePlanId}
                  currentTerm={{ semester: roundSemester, academicYear: roundAY || '' }}
                  busy={stopRequested || planBusy || !isMyTurn}
                  onResume={id => resumePlan(id)}
                  onNew={() => startNewPlan()}
                  onRename={renameManualPlan}
                  onDelete={deleteManualPlan}
                />
                </>
              )}
            </div>
          )}

          {wizStep === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <StepHeader
                number={4}
                title="Review & Save"
                subtitle={result ? <>{events.length} events generated for <strong style={{ opacity: .95 }}>{coordinatorProgram}</strong> — check them over, then save as a draft.</> : <>Generate a schedule in Step 3 first.</>}
                badge={<RoundBadge semester={roundSemester} academicYear={roundAY} light />}
              />

              {!result ? (
                <div className="sch-card" style={{ padding: '60px 20px', textAlign: 'center' }}>
                  <div style={{ fontSize: 14, color: G.muted, marginBottom: 16, fontWeight: 500 }}>No generated schedule yet.</div>
                  <button className="btn-primary" onClick={() => goStep(3)} style={{ padding: '10px 20px', fontSize: 13 }}>Go to Generate step</button>
                </div>
              ) : (
                <>
                  {resultStats && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 110px), 1fr))', gap: 10 }}>
                      {[
                        { val: events.length, label: 'Total Events' },
                        { val: resultStats.courses, label: 'Courses' },
                        { val: resultStats.sections, label: 'Sections' },
                        { val: resultStats.rooms, label: 'Rooms Used' },
                        { val: resultStats.days, label: 'Days Used' },
                      ].map(s => (
                        <div key={s.label} style={{ background: 'var(--surface)', border: `1px solid ${G.border}`, borderRadius: 10, padding: '12px 14px', boxShadow: '0 1px 6px rgba(0,0,0,0.03)' }}>
                          <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--meadow-text)', lineHeight: 1 }}>{s.val}</div>
                          <div style={{ fontSize: 10.5, color: G.muted, fontWeight: 700, marginTop: 5, textTransform: 'uppercase', letterSpacing: '.4px' }}>{s.label}</div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="sch-card" id="tour-review-result">
                    <div className="sch-card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
                      <div style={{ flex: '1 1 160px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, minWidth: 0 }}>
                        <h2 className="sch-card-title">Generated Result</h2>
                        <span style={{ padding: '3px 10px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: G.meadowSoft, color: 'var(--meadow-text)' }}>{filteredEvents.length} of {events.length} shown</span>
                      </div>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', flex: '1 1 220px', minWidth: 0, justifyContent: 'flex-end' }}>
                        <div style={{ display: 'flex', background: G.hover, borderRadius: 8, padding: 4 }}>
                          <button onClick={() => setReviewViewMode('grid')}
                            style={{ padding: '6px 12px', fontSize: 11, fontWeight: 600, borderRadius: 6, cursor: 'pointer', border: 'none', background: reviewViewMode === 'grid' ? 'var(--surface)' : 'transparent', color: reviewViewMode === 'grid' ? G.ink : G.muted2, boxShadow: reviewViewMode === 'grid' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
                            Grid
                          </button>
                          <button onClick={() => setReviewViewMode('table')}
                            style={{ padding: '6px 12px', fontSize: 11, fontWeight: 600, borderRadius: 6, cursor: 'pointer', border: 'none', background: reviewViewMode === 'table' ? 'var(--surface)' : 'transparent', color: reviewViewMode === 'table' ? G.ink : G.muted2, boxShadow: reviewViewMode === 'table' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none' }}>
                            List
                          </button>
                        </div>
                        <div style={{ position: 'relative', flex: '1 1 160px', maxWidth: 240 }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
                            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                          </svg>
                          <input className="cp-inp" placeholder="Search events..." value={resultSearch} onChange={e => setResultSearch(e.target.value)} style={{ width: '100%', padding: '8px 10px 8px 32px', fontSize: 12 }} />
                        </div>
                        <button className="btn-danger" onClick={() => { setResult(null); goStep(3) }} style={{ padding: '8px 14px', fontSize: 12 }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                          Discard
                        </button>
                      </div>
                    </div>
                    <div className="csh-table-wrap" role="region" tabIndex={0} aria-label="Generated schedule events" style={{ maxHeight: reviewViewMode === 'grid' ? 500 : 380, overflowY: 'auto', overflowX: 'auto' }}>
                      {reviewViewMode === 'table' ? (
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                          <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
                            <tr style={{ background: G.hover }}>
                              {['Course', 'Section', 'Session', 'Day', 'Period', 'Room'].map(h => (
                                <th key={h} style={{ padding: '12px 20px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: G.muted2, textTransform: 'uppercase', letterSpacing: '0.8px', borderBottom: `1px solid ${G.border}`, whiteSpace: 'nowrap' }}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {filteredEvents.length === 0 ? (
                              <tr><td colSpan={6} style={{ padding: '32px', textAlign: 'center', fontSize: 13, color: G.muted, fontWeight: 500 }}>No events match "{resultSearch}"</td></tr>
                            ) : filteredEvents.map((e, i) => (
                              <tr key={i} className="cp-tr-hover">
                                <td style={{ padding: '10px 20px', fontSize: 12.5, fontWeight: 700, color: G.ink, borderBottom: `1px solid ${G.borderLight}` }}>{e.courseCode}</td>
                                <td style={{ padding: '10px 20px', fontSize: 12.5, color: G.muted, borderBottom: `1px solid ${G.borderLight}` }}>{e.program}-{e.year}{e.block}</td>
                                <td style={{ padding: '10px 20px', fontSize: 12, color: G.muted, borderBottom: `1px solid ${G.borderLight}` }}>{e.session}</td>
                                <td style={{ padding: '10px 20px', fontSize: 12, color: G.muted, borderBottom: `1px solid ${G.borderLight}` }}>{e.day}</td>
                                <td style={{ padding: '10px 20px', fontSize: 12, color: G.muted, whiteSpace: 'nowrap', borderBottom: `1px solid ${G.borderLight}` }}>{e.period}</td>
                                <td style={{ padding: '10px 20px', fontSize: 12, color: G.muted, borderBottom: `1px solid ${G.borderLight}` }}>{e.room}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      ) : (
                        (() => {
                          const gridViewContent = (
                            <div style={{
                              display: 'flex', flexDirection: 'column', height: '100%', minHeight: 450, padding: '12px 16px',
                              ...(isMaximized ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'var(--surface)', zIndex: 9999, height: '100dvh', padding: '24px 32px', overflow: 'hidden' } : {})
                            }}>
                              <div style={{ display: 'flex', gap: 12, marginBottom: 16, overflowX: 'auto', paddingBottom: 4, alignItems: 'center' }}>
                                <div style={{ display: 'flex', gap: 6 }}>
                                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(d => (
                                    <button key={d} onClick={() => setActiveDay(d)} 
                                      style={{
                                        padding: '6px 13px', borderRadius: 20, fontSize: 12, fontWeight: 500,
                                        cursor: 'pointer', border: '1px solid var(--border)',
                                        background: activeDay === d ? `linear-gradient(135deg, ${G.meadow}, ${G.meadowDeep})` : 'var(--surface)',
                                        color: activeDay === d ? '#fff' : G.muted,
                                        transition: 'all .15s', whiteSpace: 'nowrap',
                                        boxShadow: activeDay === d ? '0 2px 8px rgba(0,0,0,.3)' : 'none'
                                      }}>
                                      {d}
                                    </button>
                                  ))}
                                </div>
                                <div style={{ flex: 1 }} />
                                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, fontWeight: 600, color: G.muted2, cursor: 'pointer', background: 'var(--bg)', padding: '6px 12px', borderRadius: 8, border: `1px solid ${G.border}` }}>
                                  <input type="checkbox" checked={overlayMaster} onChange={e => setOverlayMaster(e.target.checked)} style={{ cursor: 'pointer' }} />
                                  Show Other Programs (Background)
                                </label>
                                <button onClick={() => setIsMaximized(m => !m)} title={isMaximized ? "Restore size" : "Maximize"}
                                  style={{ padding: '6px', borderRadius: 8, background: 'var(--bg)', border: `1px solid ${G.border}`, color: G.muted, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {isMaximized ? (
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>
                                  ) : (
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                                  )}
                                </button>
                              </div>
                              <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                                <TimeGrid 
                                  propStartHour={Number(globalSettings?.time?.start_time) || 7}
                                  propEndHour={Number(globalSettings?.time?.end_time) || 21}
                                  rooms={gridUniqueRooms} dayEvents={gridDayEvents} conflictMap={buildConflictMap(gridDayEvents)}
                                  locked={true} gridSize="normal" fullscreen={isMaximized}
                                  ambientConflictIds={new Set()} ambientMergeIds={new Set()}
                                  conflictingDragIds={new Set()} dragConflictBands={[]}
                                  mergedIds={new Set()} allEvents={combinedEventsForGrid} availabilityMap={new Map()}
                                />
                              </div>
                            </div>
                          )
                          return isMaximized ? createPortal(gridViewContent, document.body) : gridViewContent
                        })()
                      )}
                    </div>
                    <div id="tour-save-schedule" style={{ padding: '16px 18px', borderTop: `1px solid ${G.border}`, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', background: 'var(--bg)' }}>
                      <div style={{ width: 38, height: 38, borderRadius: 10, background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={G.meadowDeep} strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
                      </div>
                      <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                        <label style={{ fontSize: 11.5, fontWeight: 700, color: G.muted2, display: 'block', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Save As</label>
                        <input className="cp-inp" value={saveName} onChange={e => setSaveName(e.target.value)} placeholder="e.g. 1st Sem Draft A"
                          onKeyDown={e => e.key === 'Enter' && saveName.trim() && handleSaveSchedule()} style={{ fontSize: 13.5 }} />
                      </div>
                      <button className="btn-primary" onClick={handleSaveSchedule} disabled={saving || !saveName.trim() || saved}
                        style={{ padding: '10px 24px', flexShrink: 0, fontSize: 13.5 }}>
                        {saving
                          ? <svg className="spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                          : saved ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg> : null}
                        {saved ? 'Saved' : 'Save Schedule'}
                      </button>
                    </div>
                  </div>

                  {saved && (
                    <div className="fadein sch-card" style={{ padding: '16px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, background: G.meadowSoft, border: `1px solid ${G.meadowBorder}` }}>
                      <div style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--meadow-soft)', border: '1.5px solid var(--mint)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                      </div>
                      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--meadow-text)', marginBottom: 2 }}>Saved as a draft</div>
                        <div style={{ fontSize: 13, color: 'var(--meadow-text)', opacity: 0.8, fontWeight: 500 }}>Your schedule is safe. You can find it in your My Schedules list to submit for approval when you're ready.</div>
                      </div>
                      <div style={{ display: 'flex', gap: 10, flexShrink: 0, flexWrap: 'wrap' }}>
                        {savedScheduleId && (
                          <button
                            className="btn-primary"
                            onClick={() => navigate(`/coordinator/schedules/${savedScheduleId}`)}
                            style={{ padding: '10px 20px', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            View & Edit Schedule
                          </button>
                        )}
                        <button className="btn-outline" onClick={() => navigate('/coordinator/schedules')} style={{ padding: '10px 20px', fontSize: 13, background: 'var(--surface)' }}>Go to My Schedules</button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="wiz-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {wizStep > 1 && (
            <button className="wiz-nav-btn back" onClick={() => goStep(wizStep - 1)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
              Back
            </button>
          )}
          <span className="wiz-step-indicator" style={{ fontSize: 13, color: G.muted2, fontWeight: 500 }}>
            <span className="hide-mobile">Step {wizStep} of 4 — <span style={{ color: G.ink, fontWeight: 700 }}>{WIZ_STEPS[wizStep - 1].label}</span></span>
            <span className="show-mobile-inline">Step <strong style={{ color: G.ink }}>{wizStep}/4</strong></span>
          </span>
        </div>
        <div style={{ flexShrink: 0 }}>
          {wizStep === 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {roomsDirty && (
                <span className="hide-mobile" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#92400E' }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                  Save your room selection to continue
                </span>
              )}
              <button
                id="tour-wiz-next"
                className="wiz-nav-btn next"
                onClick={() => goStep(2)}
                disabled={roomsDirty}
                title={roomsDirty ? 'Save your room selection before continuing' : undefined}
              >
                <span className="hide-mobile">Continue to Readiness</span>
                <span className="show-mobile-inline">Next: Readiness</span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
              </button>
            </div>
          )}
          {wizStep === 2 && (
            <button id="tour-wiz-next" className="wiz-nav-btn next" onClick={() => goStep(3)}>
              <span className="hide-mobile">Continue to Generate</span>
              <span className="show-mobile-inline">Next: Generate</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          )}
          {wizStep === 3 && statusState === 'idle' && (
            <button id="tour-wiz-next" className="wiz-nav-btn solve-main next" onClick={handleGenerate} disabled={!canGenerate}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              {generationMode === 'manual' && pinnedCount === 0 ? 'Place classes' : 'Start Solver'}
            </button>
          )}
          {wizStep === 3 && statusState === 'running' && (
            <div style={{ display:'flex', alignItems:'center', gap:6 }}>
              <div className="wiz-running-pill">
                <svg className="spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={G.meadowDeep} strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                <span style={{ fontSize:13.5, fontWeight:700, color: 'var(--meadow-text)' }}>
                  <span className="hide-mobile">{stopRequested ? 'Stopping…' : `Solving… ${progress}%`}</span>
                  <span className="show-mobile-inline">{stopRequested ? 'Stopping…' : `${progress}%`}</span>
                </span>
              </div>
              <button
                onClick={handleCancel}
                disabled={stopRequested}
                className="wiz-stop-btn"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
                {stopRequested ? 'Stopping…' : 'Stop'}
              </button>
            </div>
          )}
          {wizStep === 3 && statusState === 'complete' && (
            <button className="wiz-nav-btn next" onClick={() => goStep(4)}>
              <span className="hide-mobile">Continue to Review</span>
              <span className="show-mobile-inline">Next: Review</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          )}
        </div>
      </div>

      {showRoomWarningModal && (
        <div style={{ position: "fixed", inset: 0, background: "var(--backdrop)", backdropFilter: "blur(4px)", zIndex: 1100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={() => setShowRoomWarningModal(false)}>
          <div onClick={e => e.stopPropagation()} style={{ background: "var(--surface)", borderRadius: 16, boxShadow: "0 20px 40px rgba(0,0,0,0.15)", maxWidth: 450, width: "100%", padding: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 40, height: 40, borderRadius: '50%', background: G.amberSoft, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: '1px solid #FDE68A' }}>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#92400E" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: G.ink }}>Unselected Preferred Rooms</h3>
                <p style={{ margin: '4px 0 0 0', fontSize: 13, color: G.muted }}>You assigned specific rooms to some courses, but didn't select those rooms here.</p>
              </div>
            </div>
            <div style={{ fontSize: 13, color: G.ink, lineHeight: 1.5, background: G.hover, padding: 12, borderRadius: 8, border: `1px solid ${G.border}`, marginBottom: 16 }}>
              <strong>Note:</strong> The solver will automatically assign these courses to any available <em>selected</em> room to ensure they get scheduled.
            </div>
            <div style={{ maxHeight: 200, overflowY: 'auto', border: `1px solid ${G.border}`, borderRadius: 8, background: 'var(--bg)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead style={{ position: 'sticky', top: 0, background: G.hover }}>
                  <tr>
                    <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: G.muted2, borderBottom: `1px solid ${G.border}` }}>COURSE</th>
                    <th style={{ padding: '8px 12px', textAlign: 'left', fontSize: 11, fontWeight: 700, color: G.muted2, borderBottom: `1px solid ${G.border}` }}>MISSING ROOMS</th>
                  </tr>
                </thead>
                <tbody>
                  {unselectedPreAssignedRooms.map(item => (
                    <tr key={item.course}>
                      <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: G.ink, borderBottom: `1px solid ${G.borderLight}` }}>{item.course}</td>
                      <td style={{ padding: '8px 12px', fontSize: 12, color: '#DC2626', fontWeight: 500, borderBottom: `1px solid ${G.borderLight}` }}>{item.rooms.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24 }}>
              <button className="btn-primary" onClick={() => setShowRoomWarningModal(false)}>Got it</button>
            </div>
          </div>
        </div>
      )}

      <ManualTourComponent />
      <ManualPlacementModal
        key={activePlanId || 'no-plan'}
        planLabel={activePlan?.name || ''}
        onStartTour={startManualTour}
        onOpenLoadPlan={() => setLoadPlanModalOpen(true)}
        loadPlanVersion={loadPlanVersion}
        fetchLoadPlan={coordGetLoadPlan}
        savepoints={savepoints}
        onCreateSavepoint={addSavepoint}
        onDeleteSavepoint={removeSavepoint}
        onLoadSavepoint={loadSavepointFull}
        sync={{ state: syncStatus.state, dirty: !!(activePlan?.dirty || activePlan?.metaDirty) }}
        autosave={{ state: autosave.state, at: autosave.at || activePlan?.updatedAt || null }}
        initialSkippedReqs={manualSkipped}
        onSkippedReqsChange={setManualSkipped}
        open={manualModalOpen}
        onClose={() => { flushPlanSave(); setManualModalOpen(false); setManualResume(null) }}
        semester={roundSemester}
        phaseOrder={phaseOrder}
        fetchRequirements={fetchManualRequirements}
        fetchRecommendations={fetchManualRecommendations}
        initialLockedByReq={manualLockedByReq}
        onLockedByReqChange={(byReq, flatEvs) => {
          setManualLockedByReq(byReq)
          setManualLockedEvents(flatEvs)
        }}
        onFinishAndSolve={lockedEvs => {
          flushPlanSave()
          addSavepoint('Before solve', null, 'auto')
          setManualModalOpen(false)
          const r = manualResumeRef.current
          handleGenerate(lockedEvs, r ? { resume: { from: r.from, freePhases: [] } } : {})
        }}
      />
      <LoadPlanModal
        open={loadPlanModalOpen}
        semester={roundSemester}
        programLabel={coordinatorProgram}
        api={coordLoadPlanApi}
        onClose={() => setLoadPlanModalOpen(false)}
        onSaved={(res) => {
          const issues = res?.issues || []
          setLoadPlanMeta({
            loading: false,
            plannedCount: Number(res?.plannedCount || 0),
            totalSections: Number(res?.totalSections ?? loadPlanMeta.totalSections),
            majorPlannedCount: Number(res?.majorPlannedCount ?? res?.plannedCount ?? 0),
            majorTotalSections: Number(res?.majorTotalSections ?? res?.totalSections ?? loadPlanMeta.majorTotalSections),
            errorCount: issues.filter(i => i.severity === 'error').length,
            warnCount: issues.filter(i => i.severity === 'warning').length,
          })
          setLoadPlanVersion(v => v + 1)
        }}
      />
      {failureOpen && failure && (
        <SolveFailureModal
          failure={failure}
          applied={appliedFixes}
          settingsScope="run"
          onClose={() => setFailureOpen(false)}
          onApplyFix={applyFailureFix}
          onUndo={undoAppliedFix}
          onRetryPart={failure?.partial?.resumable
            ? () => { setFailureOpen(false); handleGenerate(null, { resume: resumeFrom() }) }
            : undefined}
          onStartOver={() => { setFailureOpen(false); handleGenerate(null) }}
          onReview={() => { setFailureOpen(false); goStep(1) }}
        />
      )}
      <PerRunRulesModal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        override={policyOverride}
        onApply={o => { setPolicyOverride(o); setAppliedFixes([]) }}
        loadPolicy={getSchedulingPolicy}
        activeDays={(globalSettings?.days || []).length ? globalSettings.days : ALL_DAYS.slice(0, 6)}
        startHour={Number(globalSettings?.time?.start_time) || 7}
        endHour={Number(globalSettings?.time?.end_time) || 21}
      />
      <ToastContainer toasts={toasts} />
    </div>
  )
}