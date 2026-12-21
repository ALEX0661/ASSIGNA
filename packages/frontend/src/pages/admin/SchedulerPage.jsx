import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  getCourses,
  triggerSolve, cancelSolve,
  saveSchedule, listSaved, loadSaved, deleteSaved,
  getPreDiagnostic, getDiagnostic,
  getSchedulePhases, getResult,
  getManualRequirements, getManualRecommendations,
  getSchedulingPolicy, saveSchedulingPolicy, getSolveFailure, getAttemptEvents,
  getLoadPlan,
} from '../../services/api'
import { useScheduleStore, useSolverStore } from '../../store/scheduleStore'
import ScheduleGeneratorLoader from './ScheduleGeneratorLoader'
import ManualPlacementModal from '../../components/manual-placement/ManualPlacementModal'
import SolveFailureModal from '../../components/solver/SolveFailureModal'
import ManualPlansPanel from '../../components/manual-placement/ManualPlansPanel'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import LoadPlanModal from './parts/LoadPlanModal'
import {
  listPlans, createPlan, updatePlan, renamePlan, deletePlan, defaultPlanName,
  listSavepoints, createSavepoint, deleteSavepoint,
} from '../../utils/manualPlans'
import * as planSync from '../../utils/manualPlansSync'
import PolicyComplianceBox from '../../components/schedule-view/PolicyComplianceBox'
import { auditSchedulePolicy } from '../../utils/policyAudit'
import { useTour } from '../../hooks/useTour.jsx'
import { G, PHASES, PHASE_BY_KEY, DEFAULT_PHASE_KEYS, SEMESTER_OPTIONS, RATING_LABELS, RATING_COLORS, RATING_BG, OTHER_DEPT_PREFIXES, STATUS_META, AY_OPTIONS, PRESET_NAMES, GEN_TERM_KEY, readGenTerm, writeGenTerm, VERDICT_META, CHECK_META, REC_META, Skel, parseError, ErrorBanner, useToast, ToastContainer, DeleteModal, OverwriteModal, MiniStars, FacultyPoolModal, CourseRow, WorkloadRow, PhaseTimeline, PhaseReorderList, SavedItem, CheckPanel, WizTopBar, WizMobileStepper, CalendarIcon, StepHeader, Step1Configure, MANUAL_TOUR_STEPS, TOUR_SEEN_KEY } from './parts/SchedulerPage.parts'

export default function SchedulerPage() {
  const navigate  = useNavigate()
  const location  = useLocation()
  const setEvents = useScheduleStore(s => s.setEvents)
  const setName   = useScheduleStore(s => s.setName)
  const currentScheduleName = useScheduleStore(s => s.scheduleName)
  const storeEvents = useScheduleStore(s => s.events)
  const { progress, phaseIndex, phaseName, phaseKey, phaseDetail, status, processId, originalName, error, loadPlanReport, setProcessId, setStatus, setLabel, setOriginalName, reset } = useSolverStore()
  const { toasts, toast } = useToast()

  const [wizStep, setWizStep] = useState(1)
  const [slideDir, setSlideDir] = useState('enter') // 'enter' | 'back'

  // Steps depend on which wizard step is currently mounted, since each step
  // swaps out its DOM entirely (Readiness/Solve panels aren't present while
  // on Configure, and vice versa). useTour reads `steps` fresh on every
  // render, so recomputing this per wizStep lets the single header '?'
  // button show the right walkthrough wherever the admin currently is,
  // without needing a separate tour per step. Mirrors the coordinator
  // scheduler's tour (see CoordSchedulerPage.jsx) for consistency.
  const stepsForWizStep = useMemo(() => {
    if (wizStep === 1) {
      return [
        {
          target: '#tour-sch-wizard',
          title: 'Welcome to the Scheduler',
          content: 'This 3-step wizard walks you through Configuring the term, checking Readiness, and Solving to generate a timetable. Once a step is complete you can jump back to it any time.',
          skipBeacon: true,
        },
        {
          target: '#tour-sch-presets',
          title: 'Choose the Term',
          content: 'Select the semester to schedule for, or use Custom... to specify a different academic year.',
        },
        {
          target: '#tour-sch-saved-list',
          title: 'Saved Schedules',
          content: 'Or load a previously saved schedule from here instead of starting a fresh configuration.',
        },
        {
          target: '#tour-sch-next',
          title: 'Next: Readiness',
          content: 'Once you\'ve picked a term, click here to move on to the readiness check and solver.',
        },
      ]
    }
    if (wizStep === 2) {
      return [
        {
          target: '#tour-sch-checkpanel',
          title: 'Readiness Check',
          content: 'This step verifies structural feasibility and faculty pools before you spend time solving. Each check either passes, warns, or fails, along with the utilization percentage behind it — a fail here means solving won\'t produce a usable schedule, so it\'s worth fixing the underlying setup first.',
          placement: 'center',
          disableBeacon: true,
        },
        {
          target: '#tour-sch-next',
          title: 'Next: Solve',
          content: 'Once readiness looks good, continue on to run the solver.',
        },
      ]
    }
    // wizStep === 3
    return [
      {
        target: '#tour-sch-strategy',
        title: 'Faculty Assignment & Load Plan',
        content: 'Choose Schedule first to let the solver assign faculty automatically, or Plan loads first to pick instructors in the visual Load Plan before solving. Enable Strict to block any overrides, or leave it off to review a pop-up whenever relaxation is needed.',
        disableBeacon: true,
      },
      {
        target: '#tour-sch-phase-order',
        title: 'Phase Priority Order',
        content: 'Drag and drop these phases to change the order in which the solver prioritizes them. Phases scheduled earlier get first pick of available rooms and faculty.',
      },
      {
        target: '#tour-sch-mode',
        title: 'Automated or Manual',
        content: 'Automated lets the solver place everything. Manual lets you pin the classes you care about first, and the solver fills in the rest around them. Picking Manual opens the placement screen, and once you are in Manual mode the Place classes button brings it back.',
      },
      {
        target: '#tour-sch-solve-area',
        title: 'Solve & Save',
        content: 'Run the constraint solver to auto-generate a timetable for the selected term. It\'s safe to navigate away while it runs — it continues in the background.',
        placement: 'center',
        disableBeacon: true,
      },
    ]
  }, [wizStep])

  const { TourElement, startTour, run: tourRunning } = useTour('adminScheduler', stepsForWizStep)

  // When the admin advances/returns to a different wizard step while the
  // tour is actively running, stepsForWizStep swaps out entirely for that
  // step's own array. Without this, the tour's stepIndex stays wherever it
  // was in the *previous* array, which can point at a target that no
  // longer exists and cause Joyride to re-measure and re-highlight
  // whatever's still mounted (e.g. the wizard stepper) over and over.
  // Jumping to index 0 of the fresh array whenever the wizard step
  // actually changes keeps the tour moving into that step's real content.
  const prevWizStepRef = useRef(1)
  useEffect(() => {
    if (prevWizStepRef.current !== wizStep) {
      if (tourRunning) startTour()
      prevWizStepRef.current = wizStep
    }
  }, [wizStep, tourRunning, startTour])

  

  // Solver / Setup states
  // If a solve is running/finished (the solver store survives navigation but this
  // component's local state does not), restore the exact form selections it was
  // started with so the page can't drift back to the default 1st-semester preset.
  const [initialGen] = useState(() => (status === 'running' || status === 'complete') ? readGenTerm() : null)
  const [genTerm, setGenTerm] = useState(initialGen)
  const [scheduleNamePreset, setScheduleNamePreset] = useState(
    initialGen?.form && (PRESET_NAMES.includes(initialGen.form.preset)) ? initialGen.form.preset : PRESET_NAMES[0])
  const [scheduleNameCustom, setScheduleNameCustom] = useState(initialGen?.form?.custom ?? '')
  const [customSemester,     setCustomSemester]     = useState(initialGen?.form?.customSemester ?? '1st Semester')
  const [customAcademicYear, setCustomAcademicYear] = useState(initialGen?.form?.customAcademicYear ?? '')
  const [solveError,   setSolveError]   = useState(null)
  // True from the moment Stop is clicked until the backend actually confirms
  // the solve has unwound (see handleStop). The solver only checks for a
  // cancellation between CP-SAT phases, so this can lag the click by a while —
  // starting a new solve during that window is what causes the "already
  // running" 409 conflict.
  const [stopRequested, setStopRequested] = useState(false)
  const [saved,        setSaved]        = useState(false)
  const [saveLoading,  setSaveLoading]  = useState(false)
  const [termStats,    setTermStats]    = useState(null)
  const [termStatsLoading, setTermStatsLoading] = useState(false)

  // Editable solving phase order (shown on the Solve step). null = use
  // backend default order end-to-end (nothing sent to /generate).
  const [, setSchedulePhases] = useState(null)
  const [defaultPhaseOrder, setDefaultPhaseOrder] = useState(null)
  const [phaseOrder, setPhaseOrder] = useState(null)

  // Interactive / Manual placement mode state
  const [generationMode, setGenerationMode] = useState('auto') // 'auto' | 'manual'
  const [manualModalOpen, setManualModalOpen] = useState(false)

  // Optional "Plan loads first" strategy state (persisted locally; defaults to 'time_first')
  const [assignmentStrategy, setAssignmentStrategy] = useState(() => {
    try {
      const savedPref = localStorage.getItem('assigna_assignment_strategy')
      return savedPref === 'load_first' ? 'load_first' : 'time_first'
    } catch {
      return 'time_first'
    }
  })
  const [strictLoadPlan, setStrictLoadPlan] = useState(() => {
    try {
      return localStorage.getItem('assigna_strict_load_plan') === 'true'
    } catch {
      return false
    }
  })
  const toggleStrictLoadPlan = useCallback((checked) => {
    const val = Boolean(checked)
    setStrictLoadPlan(val)
    try {
      localStorage.setItem('assigna_strict_load_plan', String(val))
    } catch {
      // ignore storage errors
    }
  }, [])
  const [loadPlanModalOpen, setLoadPlanModalOpen] = useState(false)
  const [loadPlanVersion, setLoadPlanVersion] = useState(0)
  const [loadPlanMeta, setLoadPlanMeta] = useState({
    loading: false,
    plannedCount: 0,
    totalSections: 0,
    majorPlannedCount: 0,
    majorTotalSections: 0,
    errorCount: 0,
    warnCount: 0,
  })

  const selectAssignmentStrategy = useCallback((nextStrategy) => {
    const val = nextStrategy === 'load_first' ? 'load_first' : 'time_first'
    setAssignmentStrategy(val)
    try {
      localStorage.setItem('assigna_assignment_strategy', val)
    } catch {
      // ignore storage errors
    }
  }, [])
  // Separate walkthrough for the Manual Placement screen. Starts the first time the modal opens
  // (isReady = modal open) and can be replayed from the Guide button inside it.
  const { TourElement: ManualTourElement, startTour: startManualTour } = useTour('adminSchedulerManual', MANUAL_TOUR_STEPS, manualModalOpen, { isPrimary: false })
  const [manualLockedByReq, setManualLockedByReq] = useState({})
  const [manualLockedEvents, setManualLockedEvents] = useState([])
  const [manualSkipped, setManualSkipped] = useState({})          // classes left to the auto-solver
  const [manualPlans, setManualPlans] = useState(() => listPlans()) // saved manual plans (localStorage)
  const [activePlanId, setActivePlanId] = useState(null)
  const planSaveWarnedRef = useRef(false)
  const [savepoints, setSavepoints] = useState([])                 // savepoints of the open plan (localStorage)
  const [autosave, setAutosave] = useState({ state: 'saved', at: null }) // 'saved' | 'saving' | 'error'
  const pendingSaveRef = useRef(null)                              // { id, patch } waiting for the debounce
  const saveTimerRef = useRef(null)
  const [syncStatus, setSyncStatus] = useState(() => planSync.getStatus()) // cross-device sync: idle | syncing | error | offline
  const [planBusy, setPlanBusy] = useState(false)                          // downloading a plan from the server
  const activePlanIdRef = useRef(null)

  // Policy & constraint compliance audit state (for post-generation info box)
  const [schedulingPolicy, setSchedulingPolicy] = useState(null)
  const [policyLoaded, setPolicyLoaded] = useState(false)   // true once the policy request has finished (even if it failed)
  const [auditCourses, setAuditCourses] = useState([])
  const [solverCompliance, setSolverCompliance] = useState(null)
  const [fallbackResultEvents, setFallbackResultEvents] = useState([])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      getSchedulingPolicy().catch(() => null),
      getCourses().catch(() => []),
    ]).then(([pol, crs]) => {
      if (cancelled) return
      if (pol) setSchedulingPolicy(pol.policy || pol)   // endpoint answers { policy, default }
      setPolicyLoaded(true)
      if (Array.isArray(crs)) setAuditCourses(crs)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (status !== 'complete') return
    let cancelled = false
    getResult().then(r => {
      if (cancelled || !r) return
      if (r.compliance) setSolverCompliance(r.compliance)
      if (Array.isArray(r.schedule) && r.schedule.length > 0) {
        setFallbackResultEvents(r.schedule)
      }
    }).catch(() => {})
    return () => { cancelled = true }
  }, [status])

  const effectiveAuditEvents = (Array.isArray(storeEvents) && storeEvents.length > 0)
    ? storeEvents
    : fallbackResultEvents

  const policyAudit = useMemo(
    () => auditSchedulePolicy(
      effectiveAuditEvents,
      schedulingPolicy,
      auditCourses,
      solverCompliance?.relaxedPhases || []
    ),
    [effectiveAuditEvents, schedulingPolicy, auditCourses, solverCompliance]
  )

  // Fetch phase metadata + default order once on mount.
  useEffect(() => {
    let cancelled = false
    getSchedulePhases().then(res => {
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

  // Diagnostic state
  const [diagnostic, setDiagnostic] = useState(null)
  const [diagnosticLoading, setDiagnosticLoading] = useState(false)

  // Failure modal: what went wrong + the fixes the backend suggests.
  const [failure, setFailure] = useState(null)
  const [failureOpen, setFailureOpen] = useState(false)
  const [appliedFixes, setAppliedFixes] = useState([])   // saved-setting changes made from the modal (undoable)
  const lastPidRef = useRef(null)          // process id of the most recent solve this page started
  const failureShownRef = useRef(null)     // which run the modal already opened for
  const errorRef = useRef(error)           // latest solver-store error text, for the fallback message
  errorRef.current = error

  // "Place by hand" after a failed attempt: the classes it placed stay put, their phases drop out of the
  // manual list, and they count as occupied (read-only) while you place the rest. The two wrappers must
  // keep the same identity across renders (the modal refetches when fetchRequirements changes), so they
  // read refs instead of state.
  const [manualResume, setManualResume] = useState(null)   // { from, solved: [phaseKey] } | null
  const manualResumeRef = useRef(null)
  manualResumeRef.current = manualResume
  const attemptEventsRef = useRef([])
  const fetchManualRequirements = useCallback(async (sem, order) => {
    const data = await getManualRequirements(sem, order)
    const r = manualResumeRef.current
    if (!r) return data
    const done = new Set(r.solved)
    return { ...data, requirements: (data?.requirements || []).filter(q => !done.has(q.phase)) }
  }, [])
  const fetchManualRecommendations = useCallback(
    args => getManualRecommendations({ ...args, preBooked: manualResumeRef.current ? attemptEventsRef.current : [] }),
    [])

  function semesterFromPreset(preset) {
    if (preset.includes('2nd')) return '2nd Semester'
    if (preset.includes('Midyear')) return 'Midyear'
    return '1st Semester'
  }
  const targetSemester = scheduleNamePreset === 'Custom...'
    ? customSemester
    : semesterFromPreset(scheduleNamePreset)
  const formAcademicYear = scheduleNamePreset === 'Custom...'
    ? customAcademicYear.trim()
    : scheduleNamePreset.replace(/,.*$/, '').replace('A.Y. ', '').trim()
  // While a solve is running / finished, the term is whatever it was STARTED
  // for. Otherwise it's whatever the form currently says.
  const termLocked = !!genTerm && (status === 'running' || status === 'complete')
  const activeSemester     = termLocked ? genTerm.semester     : targetSemester
  const activeAcademicYear = termLocked ? genTerm.academicYear : formAcademicYear

  // Fetch term stats for Step 1 display
  useEffect(() => {
    let cancelled = false
    setTermStatsLoading(true)
    setTermStats(null)
    getPreDiagnostic(targetSemester)
      .then(data => {
        if (!cancelled && data?.summary) {
          setTermStats({
            courses: data.summary.totalCourses || 0,
            sections: data.summary.totalSections || 0,
            faculty: data.summary.totalFaculty || 0,
            lecRooms: data.summary.lectureRooms || 0,
            labRooms: data.summary.labRooms || 0,
          })
        }
      })
      .catch(() => { if (!cancelled) setTermStats(null) })
      .finally(() => { if (!cancelled) setTermStatsLoading(false) })
    return () => { cancelled = true }
  }, [targetSemester])

  const [savedList,    setSavedList]    = useState([])
  const [loadingList,  setLoadingList]  = useState(true)
  const [loadingItem,  setLoadingItem]  = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)

  useEffect(() => {
    listSaved()
      .then(data => setSavedList(Array.isArray(data) ? data : (data?.schedules ?? [])))
      .finally(() => setLoadingList(false))
  }, [])

  // Clear the generated schedule when the admin picks a DIFFERENT term after
  // generating, so a stale 1st-semester result can't be labelled/saved as 2nd
  // semester (and vice-versa). Guards:
  //  - skip the initial mount (returning to this page is not a "change")
  //  - never touch a running solve
  //  - ignore changes that still match the term that was generated (e.g. the
  //    preset -> "Custom..." switch after an auto-rename)
  const prevTargetSemester = useRef(targetSemester)
  useEffect(() => {
    if (prevTargetSemester.current === targetSemester) return
    prevTargetSemester.current = targetSemester
    if (status === 'running') return
    if (genTerm && genTerm.semester === targetSemester) return
    if (status === 'complete' || status === 'failed' || genTerm) {
      setEvents([])
      setName(null)
      reset()          // also clears processId / label / originalName
      setSaved(false)
      setGenTerm(null)
      writeGenTerm(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetSemester])

  // Preserve progress during navigation - NEVER clear data when generation is active
  // This ensures progress is maintained across all navigation during active generation
  const prevProcessId = useRef(processId)
  const prevStatus = useRef(status)
  
  useEffect(() => {
    // Only clear data when explicitly changing semesters, not during navigation
    // Don't clear if status is 'running' regardless of other conditions
    if (status === 'running') {
      return // Always preserve data during active generation
    }
    
    // Update refs for next render
    prevProcessId.current = processId
    prevStatus.current = status
  }, [processId, status])



  /* ── handlers ── */

  const effectiveScheduleName = scheduleNamePreset === 'Custom...' ? scheduleNameCustom : scheduleNamePreset;
  const canSolve = effectiveScheduleName.trim().length > 0;

  /* ── Saved manual plans ──────────────────────────────────────────────────
     A plan holds the pins, the "left to auto" classes, the phase order and the term selections it
     was made with. It autosaves while it is open, and resuming one restores the exact term, so
     nobody has to rebuild the wizard (or risk starting a new generation) to continue. */
  const activePlan = manualPlans.find(p => p.id === activePlanId) || null
  const flatPlanEvents = byReq => Object.values(byReq || {}).flatMap(e => (Array.isArray(e?.events) ? e.events : []))
  const currentPlanForm = () => ({ preset: scheduleNamePreset, custom: scheduleNameCustom, customSemester, customAcademicYear })
  const warnPlanSaveFailed = () => {
    if (planSaveWarnedRef.current) return
    planSaveWarnedRef.current = true
    toast("Couldn't save your manual plan in this browser (storage is full or blocked).", 'error', 6000)
  }

  function makePlan(extra = {}) {
    const res = createPlan({
      name: defaultPlanName(manualPlans, targetSemester, formAcademicYear),
      semester: targetSemester,
      academicYear: formAcademicYear,
      form: currentPlanForm(),
      phaseOrder,
      ...extra,
    })
    if (res.ok) planSync.schedulePush(res.plan.id)
    return res
  }

  function startNewPlan({ openModal = true } = {}) {
    if (status === 'running' || stopRequested) { toast('A schedule is generating. Try again once it finishes or is stopped.', 'error', 4000); return }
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
    if (status === 'running' || stopRequested) { toast('A schedule is generating. Try again once it finishes or is stopped.', 'error', 4000); return }
    // Take the newest copy from the server (1 request). Offline: fall back to this device's copy.
    setPlanBusy(true)
    try { plan = (await planSync.loadPlanState(id)) || null } catch { plan = listPlans().find(p => p.id === id) || null }
    setPlanBusy(false)
    setManualPlans(listPlans())
    if (!plan) { toast('That plan no longer exists.', 'error', 4000); return }
    if (plan.stub) { toast("Couldn't download this plan. Check your connection and try again.", 'error', 5000); return }
    const termChanges = plan.semester !== targetSemester || (plan.academicYear || '') !== (formAcademicYear || '')
    if (termChanges && status === 'complete' && !saved &&
        !window.confirm('Your generated schedule has not been saved. Opening a plan for a different term will discard it. Continue?')) return

    // Restore the term the plan was made for (falls back to Custom if that preset no longer exists)
    const f = plan.form || {}
    if (PRESET_NAMES.includes(f.preset) && f.preset !== 'Custom...') {
      setScheduleNamePreset(f.preset)
      setScheduleNameCustom(f.custom ?? '')
      setCustomSemester(f.customSemester ?? '1st Semester')
      setCustomAcademicYear(f.customAcademicYear ?? '')
    } else {
      setScheduleNamePreset('Custom...')
      setScheduleNameCustom(f.custom || [plan.semester, plan.academicYear].filter(Boolean).join(' '))
      setCustomSemester(plan.semester)
      setCustomAcademicYear(plan.academicYear || '')
    }
    if (termChanges) setSaved(false)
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

  // Autosave the open plan. Edits are batched (500 ms) instead of writing on every change, and anything
  // still pending is flushed when the modal closes, the tab is hidden/closed, or the page unmounts.
  // Everything here is localStorage: no API or Firestore calls.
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
    // switched plans: write the previous plan's last edits first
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

  // Cross-device sync: once on load, when the tab regains focus (at most once a minute), and when back online.
  // No polling. Local storage is always written first, so a failed sync never loses work.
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

  // Savepoints of the open plan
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

  // Savepoint made on another device: download its pins before restoring (1 request)
  const loadSavepointFull = sp => planSync.loadSavepoint(activePlanId, sp.id)

  // Picking a different term in Step 1 closes the open plan and clears the working pins
  // (the plan keeps its own copy). Pins from one term must never leak into another term's solve.
  useEffect(() => {
    if (!activePlanId) return
    const plan = manualPlans.find(p => p.id === activePlanId)
    if (plan && plan.semester === targetSemester && (plan.academicYear || '') === (formAcademicYear || '')) return
    setActivePlanId(null)
    setManualLockedByReq({})
    setManualLockedEvents([])
    setManualSkipped({})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetSemester, formAcademicYear])

  async function handleStop() {
    if (!processId) { reset(); setStatus('idle'); return }
    setStopRequested(true)
    try { await cancelSolve(processId) } catch { /* still wait for poll below */ }
    // Deliberately NOT calling reset()/setStatus('idle') here. Status stays
    // 'running' so useSolverPolling keeps polling /status — it already knows
    // how to transition to 'idle' once the backend reports the solve as
    // actually cancelled. Jumping straight to 'idle' here used to let a
    // fast "Start Solver" click race the backend's still-running process
    // and hit the 409 "already running" conflict.
  }

  // Once the backend confirms the stop (useSolverPolling sees status:
  // 'cancelled' and sets status to 'idle'), clear the "stopping" flag so the
  // Start Solver / Try Again buttons re-enable.
  useEffect(() => {
    if (stopRequested && status !== 'running') {
      setStopRequested(false)
    }
  }, [status, stopRequested])

  // Refresh lightweight Load Plan summary when Step 3 is open or semester changes
  useEffect(() => {
    if (wizStep !== 3 || !targetSemester) return undefined
    let cancelled = false
    setLoadPlanMeta(prev => ({ ...prev, loading: true }))
    getLoadPlan(targetSemester)
      .then(data => {
        if (cancelled) return
        const issues = data?.issues || []
        setLoadPlanMeta({
          loading: false,
          plannedCount: Number(data?.plannedCount || 0),
          totalSections: Number(data?.totalSections || 0),
          majorPlannedCount: Number(data?.majorPlannedCount ?? data?.plannedCount ?? 0),
          majorTotalSections: Number(data?.majorTotalSections ?? data?.totalSections ?? 0),
          errorCount: issues.filter(i => i.severity === 'error').length,
          warnCount: issues.filter(i => i.severity === 'warning').length,
        })
      })
      .catch(() => {
        if (!cancelled) setLoadPlanMeta(prev => ({ ...prev, loading: false }))
      })
    return () => { cancelled = true }
  }, [wizStep, targetSemester])

  // opts.phaseOrder: use this order for this run (state set just before the call hasn't rendered yet)
  // opts.resume: { from, freePhases } continues the failed attempt instead of starting over
  async function handleSolve(overrideLockedEvents = null, opts = {}) {
    if (!canSolve || stopRequested) return;
    const lockedToUse = Array.isArray(overrideLockedEvents) ? overrideLockedEvents : manualLockedEvents;
    if (generationMode === 'manual' && !Array.isArray(overrideLockedEvents) && lockedToUse.length === 0 && !opts?.resume) {
      openManualModal();
      return;
    }
    setSolveError('')
    setSaved(false)
    failureShownRef.current = null
    setFailureOpen(false)
    setManualResume(null)
    
    // Only clear existing schedule data when starting a NEW generation
    // Don't clear if we're resuming or retrying the same generation
    if (status !== 'running') {
      setEvents([])
      setName(null)
    }
    
    // Anything that isn't an in-flight solve is a brand-new generation. (Keying
    // this on `!processId` alone let a finished run's stale processId/label
    // survive into the next run, so Step 2/3 kept showing the old semester.)
    const isNewGeneration = !processId || status !== 'running'
    if (isNewGeneration) {
      reset()
      // Don't duplicate the semester if it's already in the schedule name
      const scheduleName = effectiveScheduleName.trim()
      const generationName = scheduleName.includes(targetSemester) 
        ? scheduleName 
        : `${scheduleName} (${targetSemester})`
      setLabel(generationName)
      setOriginalName(generationName) // Store the original name
      // Remember exactly what this run is for (used by Save + View).
      const term = {
        semester: targetSemester,
        academicYear: formAcademicYear,
        name: generationName,
        form: {
          preset: scheduleNamePreset,
          custom: scheduleNameCustom,
          customSemester,
          customAcademicYear,
        },
      }
      setGenTerm(term)
      writeGenTerm(term)
    }
    setStatus('running')
    try {
      const res = await triggerSolve(
        targetSemester,
        opts?.phaseOrder ?? phaseOrder,
        lockedToUse,
        opts?.resume ?? null,
        assignmentStrategy,
        strictLoadPlan,
      )
      lastPidRef.current = res.process_id
      setProcessId(res.process_id)
      // The backend echoes the semester it actually queued. If that ever
      // disagrees with what we asked for, trust the backend and say so.
      if (res.semester && res.semester !== targetSemester) {
        toast(`Backend queued "${res.semester}" instead of "${targetSemester}".`, 'error', 6000)
        setGenTerm(t => {
          const next = { ...(t || {}), semester: res.semester }
          writeGenTerm(next)
          return next
        })
      }
    } catch (err) {
      setStatus('failed')
      const parsed = await parseError(err, 'start the solver')
      setSolveError(parsed)
      toast(parsed.title, 'error', 5000)
      // The solver never started, so there is no backend diagnostic: explain it here.
      failureShownRef.current = '__start__'
      const gone = parsed.code === 410   // resume asked for progress the server no longer has
      setFailure({
        code: 'start_error',
        title: gone ? "That attempt can't be continued" : parsed.title,
        reasons: [parsed.message],
        suggestions: [],
        fixes: parsed.code === 409 ? [] : [{
          id: 'retry', kind: 'retry', label: gone ? 'Start over' : 'Try again', risk: 'none', recommended: true, params: {},
          detail: gone ? 'Runs everything again from the first phase.' : 'Sends the same request again. Nothing is changed.',
        }],
      })
      setFailureOpen(true)
    }
  }

  // ── Failure modal ──────────────────────────────────────────────────────────
  // Where each "Open settings" fix goes. Adjust these to match the app's router.
  const FIX_ROUTES = {
    rooms:   '/dashboard/rooms',
    hours:   '/dashboard/settings',
    policy:  '/dashboard/settings',
    courses: '/dashboard/courses',
  }

  // When the poller reports 'failed', fetch the backend's explanation and open the modal.
  useEffect(() => {
    if (status !== 'failed') return
    const pid = lastPidRef.current || processId
    if (!pid || failureShownRef.current === pid || failureShownRef.current === '__start__') return
    // The solver store outlives this page, so a failure the admin already saw must not pop up
    // again every time they come back to it.
    let seen = null
    try { seen = sessionStorage.getItem('assigna.failureSeen') } catch { /* storage blocked */ }
    if (seen === pid) { failureShownRef.current = pid; return }
    failureShownRef.current = pid
    try { sessionStorage.setItem('assigna.failureSeen', pid) } catch { /* storage blocked */ }
    ;(async () => {
      let payload = null
      try { payload = (await getSolveFailure(pid))?.failure || null } catch { /* fall back below */ }
      if (!payload) {
        payload = {
          code: 'unknown',
          title: "The schedule couldn't be generated",
          reasons: [typeof errorRef.current === 'string' && errorRef.current.trim()
            ? errorRef.current
            : 'The solver stopped without saying why.'],
          suggestions: [],
          fixes: [],
        }
      }
      setFailure(payload)
      setFailureOpen(true)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, processId])

  async function patchPolicyCategory(category, patch) {
    const cur = await getSchedulingPolicy()
    const policy = cur?.policy || cur
    const cat = policy?.categories?.[category]
    if (!cat) throw new Error(`The saved placement rules have no "${category}" group.`)
    const before = Object.fromEntries(Object.keys(patch).map(k => [k, cat[k]]))
    const next = { ...policy, categories: { ...policy.categories, [category]: { ...cat, ...patch } } }
    await saveSchedulingPolicy({ policy: next })
    setSchedulingPolicy(next)
    return before
  }

  // The failed attempt this modal is about, in the shape handleSolve's `resume` option takes.
  function resumeFrom(freePhases = []) {
    const from = failure?.partial?.process_id
    return failure?.partial?.resumable && from ? { from, freePhases } : null
  }

  async function applyFailureFix(fix, mode = {}) {
    const p = fix.params || {}
    switch (fix.kind) {
      case 'policy_patch': {
        // Resolve this before saving, so a missing attempt fails the click instead of half-applying it.
        const resume = mode.resume ? resumeFrom() : null
        if (mode.resume && !resume) throw new Error("This attempt's progress isn't available any more. Use \u201cFix and start over\u201d.")
        const before = await patchPolicyCategory(p.category, p.patch)
        setAppliedFixes(a => [...a.filter(x => x.id !== fix.id), { id: fix.id, label: fix.label, category: p.category, before }])
        setFailureOpen(false)
        toast(`${fix.label}. You can switch it back in Settings.`, 'info', 7000)
        handleSolve(null, resume ? { resume } : {})
        return
      }
      case 'free_phases': {
        const resume = resumeFrom(p.free_phases || [])
        if (!resume) throw new Error("This attempt's progress isn't available any more. Start over instead.")
        setFailureOpen(false)
        handleSolve(null, { resume })
        return
      }
      case 'reorder_phase': {
        if (!Array.isArray(p.order) || p.order.length === 0) throw new Error('This fix has no phase order to use.')
        setPhaseOrder(p.order)
        setFailureOpen(false)
        handleSolve(null, { phaseOrder: p.order })
        return
      }
      case 'retry_without_locked':
        // An empty list for this run only. The manual plan itself is untouched.
        setFailureOpen(false)
        handleSolve([])
        return
      case 'open_manual': {
        // After a partly successful attempt: keep what it placed and only ask for the rest.
        const resume = p.resumable ? resumeFrom() : null
        if (resume) {
          const att = await getAttemptEvents(resume.from)      // throws (shown on the card) if it's gone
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
        const route = FIX_ROUTES[p.target]
        if (!route) throw new Error('There is no page set up for this fix yet.')
        setFailureOpen(false)
        navigate(route)
        return
      }
      case 'retry':
        setFailureOpen(false)
        handleSolve(null)
        return
      default:
        throw new Error('This page does not know how to apply that fix.')
    }
  }

  async function undoAppliedFix(entry) {
    await patchPolicyCategory(entry.category, entry.before)
    setAppliedFixes(a => a.filter(x => x !== entry))
    toast('Setting switched back.', 'success', 3000)
  }

  async function handleSave() {
    let finalName = effectiveScheduleName.trim()
    if (!finalName) return
    
    // Apply the Dean naming convention, then make it unique to prevent overwrites
    finalName = generateUniqueName(applyDeanTag(finalName))
    
    await performSave(finalName)
  }

  async function performSave(finalName) {
    setSaveLoading(true)
    try {
      // Save under the term this schedule was GENERATED for (not the form's
      // current value), and send the events explicitly so the save never
      // depends on the server's shared in-memory schedule still being ours.
      let eventsToSave = Array.isArray(storeEvents) && storeEvents.length > 0 ? storeEvents : null
      if (!eventsToSave) {
        try {
          const r = await getResult()
          eventsToSave = Array.isArray(r?.schedule) && r.schedule.length > 0 ? r.schedule : null
        } catch { /* fall back to the server's in-memory copy */ }
      }
      await saveSchedule(
        finalName,
        { academicYear: activeAcademicYear, semester: activeSemester },
        eventsToSave,
      )
      
      // Update the displayed name if it was auto-renamed
      if (finalName !== effectiveScheduleName.trim()) {
        // Switching to "Custom..." changes which fields drive targetSemester and
        // the academic year, so carry the generated term across in the same
        // update -- otherwise both silently reset to 1st Semester / blank.
        setCustomSemester(activeSemester)
        setCustomAcademicYear(activeAcademicYear)
        setScheduleNameCustom(finalName)
        if (scheduleNamePreset !== 'Custom...') setScheduleNamePreset('Custom...')
        setGenTerm(t => {
          if (!t) return t
          const next = { ...t, name: finalName, form: { preset: 'Custom...', custom: finalName, customSemester: activeSemester, customAcademicYear: activeAcademicYear } }
          writeGenTerm(next)
          return next
        })
      }
      
      setName(finalName)
      setSaved(true)
      
      // Show different message if name was auto-changed
      if (finalName !== effectiveScheduleName.trim() && finalName !== applyDeanTag(effectiveScheduleName)) {
        toast(`Saved as "${finalName}" (auto-renamed to avoid overwrite)`, 'success')
      } else {
        toast(`Saved as "${finalName}"`, 'success')
      }
      
      const data = await listSaved()
      setSavedList(Array.isArray(data) ? data : (data?.schedules ?? []))
    } catch (err) {
      const parsed = await parseError(err, 'save schedule')
      toast(`${parsed.title} — ${parsed.message}`, 'error')
    } finally {
      setSaveLoading(false)
    }
  }

  async function handleLoad(name) {
    setLoadingItem(name)
    try {
      const data = await loadSaved(name)
      setEvents(data.schedule)
      setName(name)
      navigate(`/dashboard/schedule/${encodeURIComponent(name)}`)
    } catch (err) {
      const parsed = await parseError(err, `load "${name}"`)
      toast(`${parsed.title} — ${parsed.message}`, 'error')
    } finally {
      setLoadingItem(null)
    }
  }

  function handleDelete(name) {
    setDeleteTarget(name)
  }

  async function confirmDelete() {
    const name = deleteTarget
    setDeleteTarget(null)
    try {
      await deleteSaved(name)
      setSavedList(l => l.filter(x => (typeof x === 'string' ? x : x.name) !== name))
      toast(`"${name}" deleted.`, 'info')
    } catch (err) {
      const parsed = await parseError(err, `delete "${name}"`)
      toast(`${parsed.title} — ${parsed.message}`, 'error')
    }
  }

  // Diagnostic handler
  async function runDiagnostic() {
    setDiagnosticLoading(true)
    try {
      const result = await getDiagnostic(targetSemester)
      setDiagnostic(result)
      if (result.issues && result.issues.length > 0) {
        toast(`Found ${result.issues.length} issue(s) - check diagnostic details`, 'error', 5000)
      } else {
        toast('No issues found - solver should work', 'success')
      }
    } catch (err) {
      const parsed = await parseError(err, 'run diagnostic')
      toast(`${parsed.title} — ${parsed.message}`, 'error')
      setDiagnostic({ status: 'error', error: parsed.message })
    } finally {
      setDiagnosticLoading(false)
    }
  }

  // The wizard presets ("A.Y. 2026-2027, Midyear") carry no source tag, and a
  // typed name is sent to the backend as-is, so the naming convention
  // (schedule_naming.py) never kicks in. Add the "(Dean)" tag here for those
  // untagged presets only; custom names the dean typed are left alone.
  function applyDeanTag(name) {
    const n = (name || '').trim()
    return /^A\.Y\. [^,()/]+, [^,()/]+$/.test(n) ? `${n} (Dean)` : n
  }

  // Smart naming to prevent overwrites
  function generateUniqueName(baseName) {
    const existingNames = savedList.map(s => typeof s === 'string' ? s : s.name)
    
    if (!existingNames.includes(baseName)) {
      return baseName
    }
    
    // Same convention as the backend (schedule_naming.py):
    // "... (Dean)" -> "... (Dean v2)", "... (Dean, Label)" -> "... (Dean v2, Label)"
    const tagged = baseName.match(/^(.*) \((Dean|Coordinators|Program Chairs)((?:, .*)?)\)$/)
    if (tagged) {
      let v = 2
      let candidate
      do {
        candidate = `${tagged[1]} (${tagged[2]} v${v}${tagged[3]})`
        v++
      } while (existingNames.includes(candidate))
      return candidate
    }

    // Older / hand-typed names keep the "(1)", "(2)" suffix
    let counter = 1
    let uniqueName
    do {
      uniqueName = `${baseName} (${counter})`
      counter++
    } while (existingNames.includes(uniqueName))
    
    return uniqueName
  }

  async function handleViewSchedule() {
    // Set metadata in the schedule store before navigating
    // Use the current schedule name (which might have been auto-renamed).
    // If nothing has been saved yet there is no store name, so build the name
    // exactly the way handleSave would (Dean tag + unique version). Otherwise
    // the view page shows the raw preset, e.g. "A.Y. 2026-2027, Midyear",
    // without "(Dean)" until the schedule is saved.
    const currentName = currentScheduleName
      || generateUniqueName(applyDeanTag(effectiveScheduleName.trim()))
    
    // Store the metadata temporarily for the view page -- always the term the
    // schedule was generated for.
    const metadata = {
      academicYear: activeAcademicYear,
      semester: activeSemester,
      scheduleName: currentName,
      isUnsaved: !saved
    }
    
    // Pass metadata via state
    navigate(`/dashboard/schedule/${encodeURIComponent(currentName)}`, { state: metadata })
  }

  const activePhaseOrder = (phaseOrder && phaseOrder.length ? phaseOrder : defaultPhaseOrder) || DEFAULT_PHASE_KEYS
  const currentPhaseIdx = (() => {
    if (status === 'complete') return activePhaseOrder.length
    if (status !== 'running') return -1
    if (phaseKey === 'FACULTY' || phaseKey === 'REPAIR' || phaseKey === 'AUDIT') return activePhaseOrder.length
    if (phaseKey) {
      const idx = activePhaseOrder.indexOf(phaseKey)
      if (idx >= 0) return idx
    }
    if (typeof phaseIndex === 'number' && phaseIndex > 0) return phaseIndex - 1
    return -1
  })()

  function goStep(n) {
    setSlideDir(n > wizStep ? 'enter' : 'back')
    setWizStep(n)
  }

  // Auto-advance to step 3 when solve kicks off
  useEffect(() => {
    if (status === 'running') goStep(3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  // Handle hash-based navigation (from floating pill when complete)
  useEffect(() => {
    if (location.hash === '#step3') {
      goStep(3)
      // Clear the hash to clean up URL
      window.history.replaceState(null, null, location.pathname)
    }
  }, [location.hash, goStep])

  /* ────────────────────────── render ────────────────────────── */

  const portalTarget = document.getElementById('header-stepper-portal');

  return (
    <div className="sch-root sch-wizard-shell">
      {TourElement}
      {ManualTourElement}
      {portalTarget 
        ? createPortal(<WizTopBar step={wizStep} onStepClick={goStep} />, portalTarget) 
        : <WizTopBar step={wizStep} onStepClick={goStep} />
      }
      <WizMobileStepper step={wizStep} onStepClick={goStep} />

      <div className="wiz-body">
        <div key={wizStep} className={`wiz-slide wiz-slide-${slideDir}${(wizStep === 1 || (wizStep === 3 && status === 'running')) ? ' no-scroll' : ''}`}>

          {wizStep === 1 && (
            <Step1Configure
              scheduleNamePreset={scheduleNamePreset}
              setScheduleNamePreset={setScheduleNamePreset}
              scheduleNameCustom={scheduleNameCustom}
              setScheduleNameCustom={setScheduleNameCustom}
              customSemester={customSemester}
              setCustomSemester={setCustomSemester}
              customAcademicYear={customAcademicYear}
              setCustomAcademicYear={setCustomAcademicYear}
              setSaved={setSaved}
              targetSemester={targetSemester}
              effectiveScheduleName={effectiveScheduleName}
              status={status}
              termStats={termStats}
              termStatsLoading={termStatsLoading}
              savedList={savedList}
              loadingList={loadingList}
              loadingItem={loadingItem}
              onLoad={handleLoad}
              onDelete={handleDelete}
              currentScheduleName={currentScheduleName}
            />
          )}

          {wizStep === 2 && (
            <div>
              <StepHeader
                number={2}
                title="Check Readiness"
                subtitle={<>Verify structural feasibility and faculty pools for <strong style={{ opacity:.95 }}>{activeSemester}</strong> before solving.</>}
                badge={<div style={{ padding:'5px 14px', borderRadius:99, background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)', fontSize:12, fontWeight:700, color: '#fff', position:'relative' }}>{originalName ? originalName.replace(/[()]/g, '').trim() : effectiveScheduleName || '—'}</div>}
              />
              <div id="tour-sch-checkpanel">
                <CheckPanel semester={activeSemester} />
              </div>
            </div>
          )}

          {wizStep === 3 && (
            // flex:1 + minHeight:0 is only needed for the "running" card, which
            // must fill the available height exactly so its centered loader looks
            // right. For every other state (idle/failed/complete) this forced the
            // card into a fixed-height flex box — when its content (error banner +
            // action buttons) ran taller than that box, the overflow wasn't picked
            // up by the wiz-slide scroll container, so the buttons rendered past
            // the visible edge with no way to scroll to them. Letting those states
            // size naturally (height:auto) fixes that.
            <div id="tour-sch-solve-area" style={{ display:'flex', flexDirection:'column', gap:14, ...(status === 'running' ? { flex:1, minHeight:0 } : {}) }}>
              <StepHeader
                number={3}
                title="Solve & Save"
                subtitle={
                  <>
                    Run the constraint solver to auto-generate a timetable for{' '}
                    <strong style={{ opacity:.95 }}>
                      {/* Show original generation values when status is running/complete, otherwise show current form values */}
                      {(status === 'running' || status === 'complete') && originalName 
                        ? originalName.replace(/[()]/g, '').trim()  // Remove parentheses from stored name
                        : `${formAcademicYear} - ${targetSemester}`
                      }
                    </strong>.
                  </>
                }
              />

              {/* ── RUNNING: full-height, no-scroll state ── */}
              {status === 'running' && (
                <div className="fadein sch-card sch-running-card" style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:14, padding:'16px 28px', position:'relative', overflow:'hidden', minHeight:0 }}>
                  
                  {/* Subtle bg gradient */}
                  <div style={{ position:'absolute', inset:0, background:`linear-gradient(160deg, ${G.meadowSoft} 0%, var(--surface) 55%, ${G.bg} 100%)`, pointerEvents:'none' }} />

                  {/* Calendar widget — no message, no inner progress bar */}
                  <div style={{ position:'relative', zIndex:1, flexShrink:0 }}>
                    <ScheduleGeneratorLoader
                      message=""
                      progress={progress}
                      showProgress={false}
                      isOverlay={false}
                    />
                  </div>

                  {/* Phase timeline — single progress bar + phase dots */}
                  <div style={{ width:'100%', maxWidth:520, position:'relative', zIndex:1, flexShrink:0 }}>
                    <PhaseTimeline currentPhaseIdx={currentPhaseIdx} phaseName={phaseName} phaseDetail={phaseDetail} status={status} progress={progress}
                      order={phaseOrder || defaultPhaseOrder} defaultOrder={defaultPhaseOrder} editable={false} />
                  </div>

                  {/* Info note */}
                  <p style={{ position:'relative', zIndex:1, fontSize:12, color:G.muted, fontWeight:500, textAlign:'center', margin:0, lineHeight:1.5, flexShrink:0 }}>
                    {stopRequested
                      ? 'Stopping — the solver only checks for this between phases, so it can take a moment.'
                      : 'Running in the background — you can safely navigate away.'}
                  </p>
                </div>
              )}

              {/* ── IDLE / COMPLETE / FAILED: normal card ── */}
              {status !== 'running' && (
                <>
                <div className="sch-card">
                  <div className="sch-card-header" style={{ padding:'10px 18px', flexWrap:'wrap' }}>
                    <div style={{ flex:'1 1 200px', minWidth:0 }}>
                      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                        <h2 className="sch-card-title" style={{ margin:0 }}>Schedule Generator</h2>
                        {Object.keys(manualLockedByReq).length > 0 && (
                          <span style={{ fontSize:10.5, fontWeight:700, padding:'2px 8px', borderRadius:999, background:'var(--meadow-soft)', color:'var(--meadow-text)', border:'1px solid var(--meadow-border)', whiteSpace:'nowrap' }}>
                            {Object.keys(manualLockedByReq).length} pinned
                          </span>
                        )}
                      </div>
                      <p className="sch-card-sub sch-solve-sub">
                        Solving for <strong>{originalName ? originalName.replace(/[()]/g, '').trim() : effectiveScheduleName || targetSemester}</strong>
                      </p>
                    </div>

                    <div className="sch-solve-controls">
                      <div id="tour-sch-mode" style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', justifyContent:'flex-end' }}>
                      {/* Mode switcher: Auto vs Interactive Manual */}
                      <div style={{ display:'inline-flex', padding:2, borderRadius:9, background:'var(--bg)', border:'1px solid var(--border)' }}>
                        <button
                          type="button"
                          onClick={() => setGenerationMode('auto')}
                          style={{
                            padding:'5px 11px', borderRadius:7, border:'none', cursor:'pointer',
                            fontSize:11.5, fontWeight:700, fontFamily:"'Inter',sans-serif",
                            background: generationMode === 'auto' ? 'var(--surface)' : 'transparent',
                            color: generationMode === 'auto' ? G.ink : G.muted,
                            boxShadow: generationMode === 'auto' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                          }}
                        >
                          Automated
                        </button>
                        <button
                          type="button"
                          onClick={() => { setGenerationMode('manual'); openManualModal() }}
                          style={{
                            padding:'5px 11px', borderRadius:7, border:'none', cursor:'pointer',
                            fontSize:11.5, fontWeight:700, fontFamily:"'Inter',sans-serif",
                            background: generationMode === 'manual' ? 'var(--meadow-soft)' : 'transparent',
                            color: generationMode === 'manual' ? 'var(--meadow-text)' : G.muted,
                          }}
                        >
                          Manual
                        </button>
                      </div>

                      {/* Only in Manual mode. The Manual toggle already opens the modal the first time; this reopens it later. */}
                      {generationMode === 'manual' && (
                      <button
                        type="button"
                        onClick={openManualModal}
                        disabled={!canSolve || stopRequested}
                        style={{
                          display:'inline-flex', alignItems:'center', gap:6, padding:'7px 12px', whiteSpace:'nowrap',
                          borderRadius:8, border:'1px solid var(--meadow-border)', background:'var(--meadow-soft)',
                          color:'var(--meadow-text)', fontSize:12, fontWeight:700, cursor:'pointer',
                          opacity: (!canSolve || stopRequested) ? 0.5 : 1,
                        }}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>
                        {Object.keys(manualLockedByReq).length > 0
                          ? `Edit picks (${Object.keys(manualLockedByReq).length})`
                          : 'Place classes'}
                      </button>
                      )}
                      </div>

                      <button
                        className="action-btn solve"
                        onClick={() => handleSolve()}
                        disabled={!canSolve || stopRequested}
                        style={{ padding:'9px 20px', fontSize:13, flexShrink:0, whiteSpace:'nowrap' }}>
                        {status === 'complete'
                          ? <><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.2"/></svg> Re-generate</>
                          : <><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg> {generationMode === 'manual' && Object.keys(manualLockedByReq).length === 0 ? 'Start Manual Mode' : 'Start Solver'}</>
                        }
                      </button>
                    </div>
                  </div>

                  <div className="sch-card-body">
                    {/* Faculty Assignment Strategy strip */}
                    <div
                      id="tour-sch-strategy"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                        padding: '8px 12px',
                        marginBottom: 12,
                        borderRadius: 10,
                        border: '1px solid var(--border)',
                        background: 'var(--bg)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <span style={{ fontSize: 12, fontWeight: 800, color: G.ink, whiteSpace: 'nowrap' }}>
                            Faculty Assignment
                          </span>
                          <ReadinessInfoBadge
                            title="Schedule First vs. Plan Loads First"
                            label="About faculty assignment strategy"
                            items={[
                              { label: 'Schedule first (Recommended)', text: 'Places times and rooms first, then assigns faculty with CP-SAT and repairs stuck sections. Fastest and most flexible when rooms are tight.' },
                              { label: 'Plan loads first', text: 'Lets you control who teaches which sections (1–2 preps, deloading, outside-8–5 budget) before building the timetable around your plan.' },
                              { label: 'Strict mode vs. Approval prompt', text: 'By default, if a phase cannot fit a planned assignment, the solver pauses and asks whether you allow relaxation (your saved Load Plan is never modified). Enable Strict to stop immediately with zero overrides.' },
                            ]}
                          />
                        </div>

                        <div
                          role="radiogroup"
                          aria-label="Faculty assignment strategy"
                          style={{
                            display: 'inline-flex',
                            padding: 2,
                            borderRadius: 8,
                            background: 'var(--surface)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={assignmentStrategy === 'time_first'}
                            onClick={() => selectAssignmentStrategy('time_first')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: 11.5,
                              fontWeight: 700,
                              fontFamily: "'Inter',sans-serif",
                              background: assignmentStrategy === 'time_first' ? 'var(--meadow-soft)' : 'transparent',
                              color: assignmentStrategy === 'time_first' ? 'var(--meadow-text)' : G.muted,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            Schedule first
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={assignmentStrategy === 'load_first'}
                            onClick={() => selectAssignmentStrategy('load_first')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 6,
                              border: 'none',
                              cursor: 'pointer',
                              fontSize: 11.5,
                              fontWeight: 700,
                              fontFamily: "'Inter',sans-serif",
                              background: assignmentStrategy === 'load_first' ? 'var(--meadow-soft)' : 'transparent',
                              color: assignmentStrategy === 'load_first' ? 'var(--meadow-text)' : G.muted,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            Plan loads first
                          </button>
                        </div>
                      </div>

                      {assignmentStrategy === 'load_first' && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => setLoadPlanModalOpen(true)}
                            disabled={stopRequested}
                            title="Open Load Plan to review or fix issues"
                            style={{
                              fontSize: 11.5,
                              fontWeight: 700,
                              padding: '4px 9px',
                              borderRadius: 999,
                              border: `1px solid ${loadPlanMeta.errorCount > 0 ? 'rgba(220,38,38,0.35)' : 'var(--border)'}`,
                              background: loadPlanMeta.errorCount > 0 ? 'rgba(220,38,38,0.08)' : 'var(--surface)',
                              color: loadPlanMeta.errorCount > 0 ? '#dc2626' : G.muted,
                              whiteSpace: 'nowrap',
                              cursor: 'pointer',
                              fontFamily: "'Inter',sans-serif",
                            }}
                          >
                            {loadPlanMeta.loading
                              ? 'Checking…'
                              : `${loadPlanMeta.majorPlannedCount}/${loadPlanMeta.majorTotalSections} planned${loadPlanMeta.errorCount > 0 ? ` · ${loadPlanMeta.errorCount} err` : loadPlanMeta.warnCount > 0 ? ` · ${loadPlanMeta.warnCount} warn` : ''}`}
                          </button>

                          <label
                            title="Strict mode: stop with an error instead of overriding any planned assignment in the generated schedule"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: 11.5,
                              fontWeight: 700,
                              color: strictLoadPlan ? '#b45309' : G.muted,
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              userSelect: 'none',
                              padding: '0 2px',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={strictLoadPlan}
                              onChange={e => toggleStrictLoadPlan(e.target.checked)}
                              disabled={stopRequested}
                              style={{ margin: 0, accentColor: '#d97706', cursor: 'pointer' }}
                            />
                            Strict
                          </label>

                          <button
                            type="button"
                            onClick={() => setLoadPlanModalOpen(true)}
                            disabled={stopRequested}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              padding: '5px 11px',
                              borderRadius: 7,
                              border: '1px solid var(--meadow-border)',
                              background: 'var(--meadow-soft)',
                              color: 'var(--meadow-text)',
                              fontSize: 11.5,
                              fontWeight: 700,
                              fontFamily: "'Inter',sans-serif",
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            Open Load Plan
                          </button>
                        </div>
                      )}
                    </div>

                    <PhaseTimeline currentPhaseIdx={currentPhaseIdx} phaseName={phaseName} phaseDetail={phaseDetail} status={status} progress={progress}
                      order={phaseOrder || defaultPhaseOrder} defaultOrder={defaultPhaseOrder}
                      onReorder={reorderPhase} onReset={() => setPhaseOrder(null)} editable={status !== 'running'} />

                    {status === 'failed' && (
                      <div className="fadein solve-result failed" style={{ marginTop:14 }}>
                        <div className="solve-result-body" style={{ background: 'rgba(239, 68, 68, 0.05)' }}>
                          {solveError ? (
                            <ErrorBanner error={solveError} onDismiss={() => setSolveError(null)} />
                          ) : error ? (
                            <>
                              <div style={{ width:44, height:44, borderRadius:'50%', background:'rgba(239, 68, 68, 0.1)', border:'1.5px solid #FCA5A5', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                              </div>
                              <div>
                                <div style={{ fontSize:16, fontWeight:800, color:'#FCA5A5', marginBottom:3 }}>Could Not Generate Schedule</div>
                                <div style={{ fontSize:13.5, color:'#EF4444', fontWeight:500, whiteSpace:'pre-wrap' }}>{error}</div>
                              </div>
                            </>
                          ) : (
                            <>
                              <div style={{ width:44, height:44, borderRadius:'50%', background:'rgba(239, 68, 68, 0.1)', border:'1.5px solid #FCA5A5', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                              </div>
                              <div>
                                <div style={{ fontSize:16, fontWeight:800, color:'#FCA5A5', marginBottom:3 }}>Could Not Generate Schedule</div>
                                <div style={{ fontSize:13.5, color:'#EF4444', fontWeight:500 }}>No feasible solution found. Run diagnostics to identify the cause.</div>
                              </div>
                            </>
                          )}
                        </div>
                        <div className="solve-result-actions">
                          {failure && (
                            <button className="solve-action-btn ghost" onClick={() => setFailureOpen(true)}>
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                              See how to fix it
                            </button>
                          )}
                          <button 
                            className="solve-action-btn ghost" 
                            onClick={runDiagnostic}
                            disabled={diagnosticLoading}
                          >
                            {diagnosticLoading 
                              ? <><svg className="spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Checking...</>
                              : <><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/></svg> Run Diagnostics</>
                            }
                          </button>
                          <button className="solve-action-btn ghost" onClick={() => goStep(2)}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
                            Review Readiness
                          </button>
                          <button className="solve-action-btn primary" onClick={handleSolve} disabled={!canSolve || stopRequested}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                            Try Again
                          </button>
                        </div>
                        
                        {/* Diagnostic Results Panel */}
                        {diagnostic && (
                          <div className="fadein" style={{ marginTop:16, padding:16, borderRadius:10, border:'1px solid var(--border)', background:'var(--bg)' }}>
                            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:12 }}>
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--meadow-text)" strokeWidth="2.5">
                                <path d="M9 12l2 2 4-4"/><circle cx="12" cy="12" r="9"/>
                              </svg>
                              <span style={{ fontSize:14, fontWeight:700, color:G.ink }}>Diagnostic Results</span>
                            </div>
                            
                            {diagnostic.status === 'error' ? (
                              <div style={{ padding:12, borderRadius:8, background:'rgba(239, 68, 68, 0.1)', border:'1px solid #FECACA' }}>
                                <div style={{ fontSize:13, fontWeight:600, color:'#EF4444', marginBottom:4 }}>Diagnostic Error</div>
                                <div style={{ fontSize:12, color:'#EF4444' }}>{diagnostic.error}</div>
                              </div>
                            ) : (
                              <div>
                                {/* Summary */}
                                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(140px, 1fr))', gap:8, marginBottom:14 }}>
                                  <div style={{ padding:8, borderRadius:6, background: 'var(--surface)', border:'1px solid var(--border)', textAlign:'center' }}>
                                    <div style={{ fontSize:16, fontWeight:800, color: 'var(--meadow-text)' }}>{diagnostic.summary?.filtered_courses || 0}</div>
                                    <div style={{ fontSize:10, color:G.muted, textTransform:'uppercase', letterSpacing:'0.5px' }}>Courses</div>
                                  </div>
                                  <div style={{ padding:8, borderRadius:6, background: 'var(--surface)', border:'1px solid var(--border)', textAlign:'center' }}>
                                    <div style={{ fontSize:16, fontWeight:800, color: 'var(--meadow-text)' }}>{diagnostic.summary?.total_rooms || 0}</div>
                                    <div style={{ fontSize:10, color:G.muted, textTransform:'uppercase', letterSpacing:'0.5px' }}>Rooms</div>
                                  </div>
                                  <div style={{ padding:8, borderRadius:6, background: 'var(--surface)', border:'1px solid var(--border)', textAlign:'center' }}>
                                    <div style={{ fontSize:16, fontWeight:800, color: 'var(--meadow-text)' }}>{diagnostic.summary?.days_configured || 0}</div>
                                    <div style={{ fontSize:10, color:G.muted, textTransform:'uppercase', letterSpacing:'0.5px' }}>Days</div>
                                  </div>
                                </div>

                                {/* Issues */}
                                {diagnostic.issues && diagnostic.issues.length > 0 ? (
                                  <div style={{ marginBottom:12 }}>
                                    <div style={{ fontSize:12, fontWeight:700, color:'#EF4444', marginBottom:8, textTransform:'uppercase', letterSpacing:'0.5px' }}>Issues Found</div>
                                    {diagnostic.issues.map((issue, i) => (
                                      <div key={i} style={{ display:'flex', alignItems:'flex-start', gap:8, padding:8, borderRadius:6, background:'rgba(239, 68, 68, 0.1)', border:'1px solid #FECACA', marginBottom:6 }}>
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5" style={{ flexShrink:0, marginTop:1 }}>
                                          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                                        </svg>
                                        <span style={{ fontSize:12, color:'#EF4444', lineHeight:1.4 }}>{issue}</span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <div style={{ display:'flex', alignItems:'center', gap:8, padding:8, borderRadius:6, background:G.meadowSoft, border:`1px solid ${G.meadowBorder}`, marginBottom:12 }}>
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--meadow-text)" strokeWidth="2.5">
                                      <polyline points="20 6 9 17 4 12"/>
                                    </svg>
                                    <span style={{ fontSize:12, color: 'var(--meadow-text)', fontWeight:600 }}>No issues detected</span>
                                  </div>
                                )}

                                {/* Recommendation */}
                                <div style={{ padding:10, borderRadius:6, background:'#F0F9FF', border:'1px solid #BAE6FD' }}>
                                  <div style={{ fontSize:11, fontWeight:700, color:'#38BDF8', marginBottom:4, textTransform:'uppercase', letterSpacing:'0.5px' }}>Recommendation</div>
                                  <div style={{ fontSize:12, color:'#0C4A6E', lineHeight:1.4 }}>{diagnostic.recommendation}</div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {status === 'complete' && (
                      <>
                        <div className="fadein solve-result complete" style={{ marginTop:14 }}>
                          <div className="solve-result-body" style={{ background:'var(--meadow-soft)' }}>
                            <div style={{ width:44, height:44, borderRadius:'50%', background:'var(--meadow-soft)', border:'1.5px solid var(--mint)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                            </div>
                            <div style={{ flex:1, minWidth:0 }}>
                              <div style={{ fontSize:16, fontWeight:800, color:G.ink, marginBottom:3 }}>Schedule Generated Successfully</div>
                              <div style={{ fontSize:13.5, color:G.muted, fontWeight:500 }}>
                                <strong style={{ color: 'var(--meadow-text)' }}>"{originalName ? originalName.replace(/[()]/g, '').trim() : effectiveScheduleName}"</strong> is ready in memory.
                              </div>
                            </div>
                          </div>
                          <div className="solve-result-actions">
                            <button className="solve-action-btn primary" onClick={handleViewSchedule}>
                              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                              View Schedule
                            </button>
                          </div>
                        </div>
                        {loadPlanReport?.strategy === 'load_first' && (
                          <div
                            className="fadein"
                            style={{
                              marginTop: 12,
                              padding: '11px 14px',
                              borderRadius: 10,
                              border: `1px solid ${(loadPlanReport.released?.length > 0 || loadPlanReport.fallback_to_time_first) ? 'rgba(245,158,11,0.4)' : 'var(--meadow-border)'}`,
                              background: (loadPlanReport.released?.length > 0 || loadPlanReport.fallback_to_time_first) ? 'rgba(245,158,11,0.08)' : 'var(--meadow-soft)',
                              fontSize: 12.5,
                              color: G.ink,
                            }}
                          >
                            {loadPlanReport.fallback_to_time_first ? (
                              <div>
                                <strong>Load Plan fallback:</strong>{' '}
                                {loadPlanReport.note || 'No saved load plan found for this semester; used Schedule first.'}
                              </div>
                            ) : loadPlanReport.released?.length > 0 ? (
                              <details open>
                                <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#92400e' }}>
                                  Load Plan: kept {loadPlanReport.kept} of {loadPlanReport.planned} planned assignments · {loadPlanReport.released.length} section{loadPlanReport.released.length === 1 ? '' : 's'} reassigned automatically for this schedule (your saved Load Plan was not modified)
                                </summary>
                                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, color: G.ink, display: 'flex', flexDirection: 'column', gap: 4 }}>
                                  {loadPlanReport.released.map((item, idx) => (
                                    <li key={`${item.section}-${idx}`}>
                                      <strong>{item.section}</strong> (was {item.faculty}): {item.reason}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            ) : (
                              <div style={{ fontWeight: 700, color: 'var(--meadow-text)' }}>
                                Load Plan honored: all {loadPlanReport.kept} of {loadPlanReport.planned} planned assignments fit cleanly with zero conflicts.
                              </div>
                            )}
                          </div>
                        )}
                        {effectiveAuditEvents.length > 0 && (
                          <div className="fadein" style={{ marginTop: 12 }}>
                            <PolicyComplianceBox
                              audit={policyAudit}
                              usingDefaultPolicy={policyLoaded && policyAudit.usedDefaultPolicy}
                              variant="post-solve"
                              defaultExpanded={!policyAudit.compliant}
                            />
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Saved manual plans, plans for the selected term first */}
                <ManualPlansPanel
                  plans={manualPlans}
                  activePlanId={activePlanId}
                  currentTerm={{ semester: targetSemester, academicYear: formAcademicYear }}
                  busy={stopRequested || planBusy}
                  onResume={id => resumePlan(id)}
                  onNew={() => startNewPlan()}
                  onRename={renameManualPlan}
                  onDelete={deleteManualPlan}
                />
                </>
              )}
            </div>
          )}

        </div>
      </div>

      {/* Wizard footer nav */}
      <div className="wiz-footer">
        <div style={{ display:'flex', alignItems:'center', gap:8, minWidth:0 }}>
          {wizStep > 1 && (
            <button className="wiz-nav-btn back" onClick={() => goStep(wizStep - 1)}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
              Back
            </button>
          )}
          <span className="wiz-step-indicator" style={{ fontSize:13, color:G.muted2, fontWeight:500 }}>
            <span className="hide-mobile">Step {wizStep} of 3 — <span style={{ color:G.ink, fontWeight:700 }}>{['Configure', 'Readiness', 'Solve'][wizStep - 1]}</span></span>
            <span className="show-mobile-inline">Step <strong style={{ color:G.ink }}>{wizStep}/3</strong></span>
          </span>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
          {wizStep === 1 && (
            <button id="tour-sch-next" className="wiz-nav-btn next" onClick={() => goStep(2)} disabled={!effectiveScheduleName.trim()}>
              <span className="hide-mobile">Continue to Readiness Check</span>
              <span className="show-mobile-inline">Next: Readiness</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          )}
          {wizStep === 2 && (
            <button id="tour-sch-next" className="wiz-nav-btn next" onClick={() => goStep(3)}>
              <span className="hide-mobile">Continue to Solver</span>
              <span className="show-mobile-inline">Next: Solve</span>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          )}
          {wizStep === 3 && status === 'idle' && (
            <button className="wiz-nav-btn solve-main next" onClick={() => handleSolve()} disabled={!canSolve || stopRequested}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polygon points="5 3 19 12 5 21 5 3"/></svg>
              Start Solver
            </button>
          )}
          {wizStep === 3 && status === 'running' && (
            <div style={{ display:'flex', alignItems:'center', gap:6 }}>
              <div className="wiz-running-pill">
                <svg className="spin" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--meadow-text)" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                <span style={{ fontSize:13.5, fontWeight:700, color: 'var(--meadow-text)' }}>
                  <span className="hide-mobile">{stopRequested ? 'Stopping…' : `Solving… ${progress}%`}</span>
                  <span className="show-mobile-inline">{stopRequested ? 'Stopping…' : `${progress}%`}</span>
                </span>
              </div>
              <button
                onClick={handleStop}
                disabled={stopRequested}
                className="wiz-stop-btn"
              >
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>
                {stopRequested ? 'Stopping…' : 'Stop'}
              </button>
            </div>
          )}
          {wizStep === 3 && status === 'complete' && !saved && (
            <button className="wiz-nav-btn solve-main next" onClick={handleSave} disabled={saveLoading}>
              {saveLoading
                ? <><svg className="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Saving…</>
                : <><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/></svg>Save Schedule</>}
            </button>
          )}
          {wizStep === 3 && status === 'complete' && saved && (
            <button className="wiz-nav-btn next" onClick={handleViewSchedule}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              View Schedule
            </button>
          )}
        </div>
      </div>

      {/* Modals */}
      <ManualPlacementModal
        key={activePlanId || 'no-plan'}
        planLabel={activePlan?.name || ''}
        onStartTour={startManualTour}
        onOpenLoadPlan={() => setLoadPlanModalOpen(true)}
        loadPlanVersion={loadPlanVersion}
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
        semester={targetSemester}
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
          handleSolve(lockedEvs, r ? { resume: { from: r.from, freePhases: [] } } : {})
        }}
      />
      <LoadPlanModal
        open={loadPlanModalOpen}
        semester={targetSemester}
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
        toast={toast}
      />
      {deleteTarget && <DeleteModal name={deleteTarget} onConfirm={confirmDelete} onCancel={() => setDeleteTarget(null)} />}
      {failureOpen && failure && (
        <SolveFailureModal
          failure={failure}
          applied={appliedFixes}
          onClose={() => setFailureOpen(false)}
          onApplyFix={applyFailureFix}
          onUndo={undoAppliedFix}
          onRetryPart={failure?.partial?.resumable
            ? () => { setFailureOpen(false); handleSolve(null, { resume: resumeFrom() }) }
            : undefined}
          onStartOver={() => { setFailureOpen(false); handleSolve(null) }}
          onReview={() => { setFailureOpen(false); goStep(2) }}
        />
      )}
      <ToastContainer toasts={toasts} />
    </div>
  )
}