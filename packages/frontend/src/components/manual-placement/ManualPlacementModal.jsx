import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../../hooks/useIsMobile'
import { getLoadPlan } from '../../services/api'
import { buildSpecLookup, surnameOf } from '../../pages/admin/parts/loadPlan/loadPlanLogic'
import { getLunchWindow, fmtWindowFull } from '../../utils/workloadRules'
import ManualSavepoints from './ManualSavepoints'
import ManualFacultyPicker from './ManualFacultyPicker'
import ReadinessInfoBadge from '../common/ReadinessInfoBadge'
import {
  parsePeriodHours,
  fmtHour12,
  DAY_HEADER_PX,
  sectionLabel,
  SRC,
  srcLabel,
  sessShort,
  resolveCandidate,
  roomOverlaps,
  resolveFreeCandidate,
  freeFromCandidate,
  computeDragSel,
  findClash,
  roomStyle,
  HOUR_PX,
  applyMergeModes,
  computeLanes,
  LAYOUT_KEY,
  LEFT_DEFAULT,
  RIGHT_DEFAULT,
  clampNum,
  loadLayout,
  catName,
  STATUS_NAMES,
  dayShort,
  autoOverrideFor,
  describeAutoOverride,
  autoOptionError,
} from './manualPlacementHelpers'
import {
  Chip,
  FilterLabel,
  btnBase,
  IconBtn,
  Tip,
  AutoFillModal,
  DetailModal,
  ManualQueueColumn,
  ManualPickerColumn,
} from './manualPlacementPrimitives'

export { MANUAL_TOUR_STEPS } from './manualPlacementHelpers'

export default function ManualPlacementModal({
  open,
  onClose,
  semester,
  phaseOrder,
  fetchRequirements,
  fetchRecommendations,
  onFinishAndSolve,
  initialLockedByReq = {},
  onLockedByReqChange,
  initialSkippedReqs = {},
  onSkippedReqsChange,
  planLabel = '',
  savepoints = [],
  onCreateSavepoint,
  onDeleteSavepoint,
  onLoadSavepoint,
  autosave = null,
  sync = null,
  onStartTour = null,
  onOpenLoadPlan = null,
  loadPlanVersion = 0,
  fetchLoadPlan = getLoadPlan,
}) {
  const [loadingReqs, setLoadingReqs] = useState(false)
  const [reqError, setReqError] = useState(null)
  const [baseRequirements, setBaseRequirements] = useState([])
  const [policy, setPolicy] = useState(null) // the dean's scheduling policy, read-only here
  const [mergeModes, setMergeModes] = useState({}) // category -> null (Settings) | true (merge) | false (split)
  const requirements = useMemo(() => applyMergeModes(baseRequirements, mergeModes), [baseRequirements, mergeModes])
  const [days, setDays] = useState(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'])
  const [timeCfg, setTimeCfg] = useState({ start_time: 7, end_time: 21, slots_per_day: 28 })

  const [lockedByReq, setLockedByReq] = useState(initialLockedByReq || {})
  const [skippedReqs, setSkippedReqs] = useState(initialSkippedReqs || {})

  const [activeIdx, setActiveIdx] = useState(0)

  // Queue filters
  const [searchQuery, setSearchQuery] = useState('')
  const [catFilter, setCatFilter] = useState('ALL')
  const [programFilter, setProgramFilter] = useState('ALL')
  const [yearFilter, setYearFilter] = useState('ALL')
  const [typeFilter, setTypeFilter] = useState('ALL') // ALL | LEC | LAB
  const [statusFilter, setStatusFilter] = useState('ALL') // ALL | UNPINNED | TODO | LOCKED | AUTO
  const [blockFilter, setBlockFilter] = useState('ALL') // ALL | A | B | C ...
  const [filtersOpen, setFiltersOpen] = useState(false) // filter popover in the queue column
  const filterWrapRef = useRef(null)
  const [layout, setLayout] = useState(loadLayout) // { leftW, rightW, leftCollapsed, rightCollapsed }
  const [focusMode, setFocusMode] = useState(false) // maximized calendar: both side panels hidden
  const [infoOpen, setInfoOpen] = useState(false) // legend / drag-help popover in the preview header
  const [statusOpen, setStatusOpen] = useState(false) // 'why?' details under the option status strip
  const [rulesOpen, setRulesOpen] = useState(false) // 'rules for this class' in the picker header
  const infoRef = useRef(null)
  const [autoAdv, setAutoAdv] = useState({ outside: false, byCat: {} }) // Auto-fill > Advanced options (this run only)
  const [autoAdvOpen, setAutoAdvOpen] = useState(false)
  const [autoListOpen, setAutoListOpen] = useState(false)
  const [autoFill, setAutoFill] = useState(null) // { phase: 'confirm'|'running'|'done', total, done, placed, failed[], cancelled }
  const autoCancelRef = useRef(false)
  const [roomViewPref, setRoomViewPref] = useState('ALL') // weekly preview: show only this room's classes
  const [roomMenuOpen, setRoomMenuOpen] = useState(false)
  const [showGhosts, setShowGhosts] = useState(true) // gray hatched blocks: other sections using the room being placed into
  const previewScrollRef = useRef(null)
  const scrolledForRef = useRef(null)
  const roomMenuRef = useRef(null)
  const [roomPools, setRoomPools] = useState({ lecture: [], lab: [] }) // which rooms are lecture rooms / lab rooms

  const [pickerTab, setPickerTab] = useState('recommended')
  const [includeCustom, setIncludeCustom] = useState(false)
  const [patternFilter, setPatternFilter] = useState('ALL')
  const [roomPref, setRoomPref] = useState('ANY') // room the recommendations should be built around
  const [freeByReq, setFreeByReq] = useState({}) // reqId -> { parts:[{dayIdx, offset}], locked:[bool,bool], room } (free split) or null

  const [loadingRec, setLoadingRec] = useState(false)
  const [recData, setRecData] = useState(null)

  // Smart faculty assignment state (linked per section group across Lecture + Lab)
  const [facultyList, setFacultyList] = useState([])
  const [loadPlanEntries, setLoadPlanEntries] = useState({})
  const [facultyByGroup, setFacultyByGroup] = useState({})
  const [useLoadPlan, setUseLoadPlan] = useState(() => {
    try {
      const saved = localStorage.getItem('assigna_manual_use_load_plan')
      return saved === null ? true : saved === 'true'
    } catch {
      return true
    }
  })
  const specLookup = useMemo(() => buildSpecLookup(facultyList), [facultyList])
  const loadPlanCount = useMemo(() => Object.keys(loadPlanEntries || {}).length, [loadPlanEntries])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    fetchLoadPlan(semester)
      .then(data => {
        if (cancelled) return
        setFacultyList(data?.faculty || [])
        setLoadPlanEntries(data?.plan?.entries || {})
      })
      .catch(() => {
        if (!cancelled) {
          setFacultyList([])
          setLoadPlanEntries({})
        }
      })
    return () => { cancelled = true }
  }, [open, semester, loadPlanVersion, fetchLoadPlan])

  // Explicit picks per class that are not pinned yet: reqId -> { sel, candidate }
  const [picksByReq, setPicksByReq] = useState({})
  const [drag, setDrag] = useState(null) // { sel } while a preview block is being dragged
  const [notice, setNotice] = useState('')
  const [saveToast, setSaveToast] = useState('')   // brief confirmation after Ctrl+S
  const saveToastTimerRef = useRef(null)
  const saveActionRef = useRef(null)
  const [history, setHistory] = useState({ past: [], future: [] }) // undo / redo of pins, skips, picks and moves
  const [detail, setDetail] = useState(null) // { kind: 'candidate' } | { kind: 'class'|'ghost'|'pinned', ev }
  const [confirmClearPins, setConfirmClearPins] = useState(false)
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false)

  // Guard against reload / tab close and browser Back button while editing in Manual Placement
  const hasManualEdits = Boolean(
    open && (
      history.past.length > 0 ||
      Object.keys(picksByReq).length > 0 ||
      Object.keys(facultyByGroup).length > 0 ||
      Object.keys(lockedByReq).length > 0 ||
      sync?.dirty ||
      autosave?.state === 'saving'
    ),
  )
  const mpGuardPushedRef = useRef(false)
  const mpSkipPopRef = useRef(false)
  const mpHasEditsRef = useRef(false)
  useEffect(() => { mpHasEditsRef.current = hasManualEdits }, [hasManualEdits])

  useEffect(() => {
    if (!hasManualEdits) return undefined
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasManualEdits])

  useEffect(() => {
    if (hasManualEdits && !mpGuardPushedRef.current) {
      window.history.pushState({ manualPlacementGuard: true }, '')
      mpGuardPushedRef.current = true
    } else if (!hasManualEdits && mpGuardPushedRef.current) {
      mpSkipPopRef.current = true
      window.history.back()
      mpGuardPushedRef.current = false
    }
  }, [hasManualEdits])

  useEffect(() => {
    const onPopState = () => {
      if (mpSkipPopRef.current) { mpSkipPopRef.current = false; return }
      if (!mpGuardPushedRef.current) return
      mpGuardPushedRef.current = false
      if (mpHasEditsRef.current) {
        window.history.pushState({ manualPlacementGuard: true }, '')
        mpGuardPushedRef.current = true
        setConfirmLeaveOpen(true)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', onPopState)
      if (mpGuardPushedRef.current) {
        mpSkipPopRef.current = true
        window.history.back()
        mpGuardPushedRef.current = false
      }
    }
  }, [])

  useEffect(() => {
    if (!confirmClearPins && !confirmLeaveOpen) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setConfirmClearPins(false)
        setConfirmLeaveOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [confirmClearPins, confirmLeaveOpen])

  const requestCloseManual = useCallback(() => {
    if (hasManualEdits) {
      setConfirmLeaveOpen(true)
    } else {
      onClose?.()
    }
  }, [hasManualEdits, onClose])

  const confirmLeaveManual = useCallback(() => {
    setConfirmLeaveOpen(false)
    if (mpGuardPushedRef.current) {
      mpSkipPopRef.current = true
      window.history.back()
      mpGuardPushedRef.current = false
    }
    onClose?.()
  }, [onClose])
  const gridRef = useRef(null)
  const dragRef = useRef(null)
  const dragCtx = useRef({})
  const effectiveSelRef = useRef(null)
  const historyActionsRef = useRef({})

  const allLockedEvents = useMemo(() => {
    const out = []
    for (const entry of Object.values(lockedByReq)) {
      if (Array.isArray(entry?.events)) out.push(...entry.events)
    }
    return out
  }, [lockedByReq])

  useEffect(() => {
    if (onLockedByReqChange) onLockedByReqChange(lockedByReq, allLockedEvents)
  }, [lockedByReq, allLockedEvents, onLockedByReqChange])

  // Keep the parent's copy of the "left to auto" classes in sync (saved with the plan)
  useEffect(() => {
    if (onSkippedReqsChange) onSkippedReqsChange(skippedReqs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skippedReqs])

  // Load requirements when opened
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoadingReqs(true)
    setReqError(null)
    fetchRequirements(semester, phaseOrder)
      .then(res => {
        if (cancelled) return
        const reqs = Array.isArray(res?.requirements) ? res.requirements : []
        setBaseRequirements(reqs)
        setMergeModes({})
        setPolicy(res?.policy || null)
        if (Array.isArray(res?.days) && res.days.length) setDays(res.days)
        if (res?.time) setTimeCfg(res.time)
        if (res?.rooms) setRoomPools({ lecture: res.rooms.lecture || [], lab: res.rooms.lab || [] })
        setActiveIdx(0)
        setPicksByReq({})
        setHistory({ past: [], future: [] })
      })
      .catch(err => {
        if (cancelled) return
        setReqError(err?.response?.data?.detail || err?.message || 'Failed to load course requirements.')
      })
      .finally(() => {
        if (!cancelled) setLoadingReqs(false)
      })
    return () => { cancelled = true }
  }, [open, semester, phaseOrder, fetchRequirements])

  // Lock page scroll while the workspace is open
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [open])

  const activeReq = requirements[activeIdx] || null

  const isLabReq = r => /lab/i.test(r.sessionLabel || '')
  const sessionShort = r => (isLabReq(r) ? 'Lab' : /prac/i.test(r.sessionLabel || '') ? 'Practicum' : 'Lec')

  // Sessions of the same course that share a block with the active class (Lec / Lab)
  const siblingReqs = activeReq
    ? requirements
        .map((r, index) => ({ r, index }))
        .filter(({ r }) =>
          r.courseCode === activeReq.courseCode && r.program === activeReq.program &&
          String(r.year) === String(activeReq.year) &&
          (r.blocks || []).some(b => (activeReq.blocks || []).includes(b)))
    : []

  // Picks for the other session that are not pinned yet. They count as busy time so Lec and Lab never clash.
  const siblingDraftEvents = []
  for (const { r } of siblingReqs) {
    if (r.reqId === activeReq.reqId || lockedByReq[r.reqId]) continue
    const pk = picksByReq[r.reqId]
    if (pk?.candidate?.conflictFree) pk.candidate.events.forEach(ev => siblingDraftEvents.push({ ...ev, _draft: true }))
  }
  const siblingDraftKey = JSON.stringify(siblingDraftEvents.map(e => [e.reqId, e.block, e.day, e.period, e.room]))
  const siblingDraftRef = useRef([])
  siblingDraftRef.current = siblingDraftEvents

  const sectionGroupKey = useCallback((r) => {
    if (!r) return ''
    const blks = [...(r.blocks || ['A'])].sort().join('+')
    return `${r.program}|${r.courseCode}|${blks}`
  }, [])

  const loadPlanFacultyForReq = useCallback((r) => {
    if (!r || !useLoadPlan) return ''
    const blks = r.blocks || ['A']
    for (const blk of blks) {
      const f = loadPlanEntries?.[`${r.program}|${r.courseCode}|${blk}`]?.faculty
      if (f && f !== 'TBA') return f
    }
    return ''
  }, [loadPlanEntries, useLoadPlan])

  const handleToggleUseLoadPlan = useCallback(() => {
    setUseLoadPlan(prev => {
      const next = !prev
      try { localStorage.setItem('assigna_manual_use_load_plan', String(next)) } catch { /* ignore */ }
      return next
    })
    // Clear unpinned preview picks so classes immediately snap to conflict-free slots for the updated faculty mode
    setPicksByReq({})
    setFreeByReq({})
  }, [])

  const facultyForReq = useCallback((r) => {
    if (!r) return ''
    const gKey = sectionGroupKey(r)
    if (Object.prototype.hasOwnProperty.call(facultyByGroup, gKey)) {
      return facultyByGroup[gKey] || ''
    }
    // Check if any sibling session (Lec/Lab) is already pinned with a faculty
    for (const reqItem of requirements) {
      if (sectionGroupKey(reqItem) !== gKey) continue
      const evs = lockedByReq[reqItem.reqId]?.events || []
      const found = evs.find(e => e.faculty && e.faculty !== 'TBA')?.faculty
      if (found) return found
    }
    return loadPlanFacultyForReq(r)
  }, [sectionGroupKey, facultyByGroup, requirements, lockedByReq, loadPlanFacultyForReq])

  const activeFaculty = activeReq ? facultyForReq(activeReq) : ''
  const activeLoadPlanFaculty = activeReq ? loadPlanFacultyForReq(activeReq) : ''

  const handleChangeFaculty = useCallback((nextFac) => {
    if (!activeReq) return
    const gKey = sectionGroupKey(activeReq)
    setFacultyByGroup(prev => ({ ...prev, [gKey]: nextFac || '' }))
    // Propagate single-faculty assignment to all already-pinned sibling sessions (Lec + Lab / merged)
    const siblingIds = new Set(
      requirements.filter(r => sectionGroupKey(r) === gKey).map(r => r.reqId),
    )
    // Clear unpinned preview picks for this section group so the class snaps to a conflict-free slot for nextFac
    setPicksByReq(prev => {
      let changed = false
      const next = { ...prev }
      for (const sid of siblingIds) {
        if (sid in next && !lockedByReq[sid]) {
          delete next[sid]
          changed = true
        }
      }
      return changed ? next : prev
    })
    setFreeByReq(prev => {
      let changed = false
      const next = { ...prev }
      for (const sid of siblingIds) {
        if (sid in next && !lockedByReq[sid]) {
          delete next[sid]
          changed = true
        }
      }
      return changed ? next : prev
    })
    setLockedByReq(prev => {
      let changed = false
      const next = { ...prev }
      for (const sid of siblingIds) {
        const entry = prev[sid]
        if (!entry?.events?.length) continue
        changed = true
        next[sid] = {
          ...entry,
          events: entry.events.map(ev => {
            if (nextFac) return { ...ev, faculty: nextFac }
            const copy = { ...ev }
            delete copy.faculty
            return copy
          }),
        }
      }
      return changed ? next : prev
    })
  }, [activeReq, sectionGroupKey, requirements, lockedByReq])

  const loadRecommendations = useCallback(() => {
    if (!open || !activeReq) return
    let cancelled = false
    setLoadingRec(true)
    fetchRecommendations({
      requirement: activeReq,
      lockedEvents: [...allLockedEvents, ...siblingDraftRef.current],
      semester,
      includeCustom,
      faculty: activeFaculty || null,
    })
      .then(data => {
        if (cancelled) return
        setRecData(data)
        setPatternFilter('ALL')
      })
      .catch(() => {
        if (!cancelled) setRecData({ reqId: activeReq.reqId, topRecommendations: [], patterns: [], allPatterns: [], sectionSchedule: [], totalOptions: 0 })
      })
      .finally(() => {
        if (!cancelled) setLoadingRec(false)
      })
    return () => { cancelled = true }
    // siblingDraftKey triggers reload when siblingDraftRef.current changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeReq, allLockedEvents, siblingDraftKey, semester, includeCustom, activeFaculty, fetchRecommendations])

  useEffect(() => {
    const cleanup = loadRecommendations()
    return cleanup
  }, [loadRecommendations])

  // Only use rec data that belongs to the class on screen
  const rd = recData && activeReq && recData.reqId === activeReq.reqId ? recData : null
  const allPatterns = rd?.allPatterns || []

  const pinnedEntry = activeReq ? lockedByReq[activeReq.reqId] : null
  const defaultSel = (() => {
    if (!rd) return null
    if (pinnedEntry?.selection) return pinnedEntry.selection
    const top = rd.topRecommendations?.[0]
    return top ? { patternId: top.patternId, offset: top.offset, room: top.room } : null
  })()
  const effectiveSel = (activeReq && picksByReq[activeReq.reqId]?.sel) || defaultSel
  effectiveSelRef.current = effectiveSel
  const displaySel = drag?.sel || effectiveSel
  const selKey = displaySel ? `${displaySel.patternId}|${displaySel.offset}|${displaySel.room}` : ''

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const baseCandidate = useMemo(() => resolveCandidate({ rd, req: activeReq, sel: displaySel, timeCfg }), [rd, activeReq, selKey, timeCfg])
  const activeFree = activeReq
    ? (drag?.free || (activeReq.reqId in freeByReq ? freeByReq[activeReq.reqId] : pinnedEntry?.free) || null)
    : null
  const freeKey = activeFree ? JSON.stringify(activeFree) : ''
  const activeCandidate = useMemo(
    () => (baseCandidate && baseCandidate.layout === 'mirrored' && activeFree
      ? resolveFreeCandidate({ rd, req: activeReq, base: baseCandidate, free: activeFree, days, timeCfg })
      : baseCandidate),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseCandidate, freeKey, days])

  const pinnedSame = !!(pinnedEntry?.selection && activeCandidate &&
    pinnedEntry.selection.patternId === activeCandidate.patternId &&
    pinnedEntry.selection.offset === activeCandidate.offset &&
    pinnedEntry.selection.room === activeCandidate.room &&
    JSON.stringify(pinnedEntry.free?.parts || null) === JSON.stringify(activeCandidate.custom ? activeCandidate.parts : null))

  /* ───── undo / redo ───── */
  function recordHistory() {
    const snap = { lockedByReq, skippedReqs, picksByReq, freeByReq, activeIdx }
    setHistory(h => {
      const last = h.past[h.past.length - 1]
      // same handler calling twice (e.g. commitFree -> choose): keep one entry
      if (last && last.lockedByReq === snap.lockedByReq && last.skippedReqs === snap.skippedReqs &&
          last.picksByReq === snap.picksByReq && last.freeByReq === snap.freeByReq) return h
      return { past: [...h.past.slice(-99), snap], future: [] }
    })
  }

  function restoreSnapshot(sn) {
    setLockedByReq(sn.lockedByReq)
    setSkippedReqs(sn.skippedReqs)
    setPicksByReq(sn.picksByReq)
    setFreeByReq(sn.freeByReq)
    setActiveIdx(Math.min(sn.activeIdx, Math.max(0, requirements.length - 1)))
    setDrag(null)
    setNotice('')
  }

  function handleUndo() {
    const prev = history.past[history.past.length - 1]
    if (!prev) return
    const now = { lockedByReq, skippedReqs, picksByReq, freeByReq, activeIdx }
    setHistory({ past: history.past.slice(0, -1), future: [now, ...history.future] })
    restoreSnapshot(prev)
  }

  function handleRedo() {
    const next = history.future[0]
    if (!next) return
    const now = { lockedByReq, skippedReqs, picksByReq, freeByReq, activeIdx }
    setHistory({ past: [...history.past, now], future: history.future.slice(1) })
    restoreSnapshot(next)
  }

  function handleClearAllPins() {
    recordHistory()
    setLockedByReq({})
    setConfirmClearPins(false)
  }

  // Savepoints: restoring first stores the current pins as an automatic savepoint and also lands in undo/redo
  function handleCreateSavepoint(label) {
    return onCreateSavepoint ? onCreateSavepoint(label, { lockedByReq, skippedReqs }, 'manual') : { ok: false }
  }

  // Ctrl+S / Cmd+S: save a savepoint of the current pins right now
  function handleSaveShortcut() {
    if (!planLabel || !onCreateSavepoint) return
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    const res = handleCreateSavepoint(`Saved ${time}`)
    const msg = !res?.ok ? 'Could not save a savepoint' : res.duplicate ? 'Already saved, nothing has changed' : 'Savepoint saved'
    setSaveToast(msg)
    clearTimeout(saveToastTimerRef.current)
    saveToastTimerRef.current = setTimeout(() => setSaveToast(''), 2200)
  }

  // A savepoint made on another device only has its label until it is downloaded (1 request)
  async function handleRestoreSavepoint(sp) {
    if (!sp) return false
    let full = sp
    if (!sp.lockedByReq) {
      try { full = onLoadSavepoint ? await onLoadSavepoint(sp) : null } catch { full = null }
      if (!full?.lockedByReq) return false
    }
    if (onCreateSavepoint) onCreateSavepoint('Before restore', { lockedByReq, skippedReqs }, 'auto')
    recordHistory()
    setLockedByReq(full.lockedByReq || {})
    setSkippedReqs(full.skippedReqs || {})
    setPicksByReq({})
    setFreeByReq({})
    setDrag(null)
    setNotice('')
    return true
  }

  historyActionsRef.current = { undo: handleUndo, redo: handleRedo }
  saveActionRef.current = handleSaveShortcut

  function choose(patch) {
    if (!activeReq || !rd) return
    recordHistory()
    const sel = { ...(effectiveSel || {}), ...patch }
    const candidate = resolveCandidate({ rd, req: activeReq, sel, timeCfg })
    setPicksByReq(prev => ({ ...prev, [activeReq.reqId]: { sel, candidate } }))
    setFreeByReq(prev => ({ ...prev, [activeReq.reqId]: null }))
    setNotice('')
  }

  // Custom splits only exist outside the policy, so drop unpinned ones when that option is turned off
  useEffect(() => {
    if (includeCustom) return
    setFreeByReq(prev => (Object.values(prev).some(Boolean) ? {} : prev))
    setPicksByReq(prev => {
      const next = {}
      let changed = false
      for (const [k, v] of Object.entries(prev)) {
        if (v?.candidate?.custom) { changed = true; continue }
        next[k] = v
      }
      return changed ? next : prev
    })
  }, [includeCustom])

  // Place the halves of a split on their own days/times (and optionally fix one of them)
  function commitFree(free) {
    if (!activeReq || !rd || !baseCandidate || !effectiveSel) return
    recordHistory()
    const dur = (rd.allPatterns || []).find(p => p.patternId === baseCandidate.patternId)?.durationSlots
    const [a, b] = free.parts
    // If both halves ended up on a template day pair at the same time, use the real pattern
    if (a && b && a.offset === b.offset && !(free.locked || []).some(Boolean)) {
      const key = [a.dayIdx, b.dayIdx].sort((x, y) => x - y).join(',')
      const meta = (rd.allPatterns || []).find(p =>
        p.layout === 'mirrored' && p.durationSlots === dur &&
        [...(p.dayIndices || [])].sort((x, y) => x - y).join(',') === key &&
        (rd.patterns || []).some(x => x.patternId === p.patternId && x.times?.some(t => t.offset === a.offset)))
      if (meta) {
        const t = (rd.patterns || []).find(x => x.patternId === meta.patternId).times.find(x => x.offset === a.offset)
        choose({ patternId: meta.patternId, offset: a.offset, room: free.room && t.eventsByRoom?.[free.room] ? free.room : t.bestRoom })
        return
      }
    }
    const cand = resolveFreeCandidate({ rd, req: activeReq, base: baseCandidate, free, days, timeCfg })
    setFreeByReq(prev => ({ ...prev, [activeReq.reqId]: free }))
    setPicksByReq(prev => ({ ...prev, [activeReq.reqId]: { sel: effectiveSel, candidate: cand } }))
    setNotice('')
  }

  function pinEntries(entries) {
    const ok = entries.filter(e => e.candidate?.conflictFree && e.candidate.events?.length)
    if (!ok.length) return
    recordHistory()
    setLockedByReq(prev => {
      const next = { ...prev }
      for (const { req, candidate } of ok) {
        const chosenFac = facultyForReq(req)
        const stampedEvents = chosenFac
          ? candidate.events.map(ev => ({ ...ev, faculty: chosenFac }))
          : candidate.events
        next[req.reqId] = {
          events: stampedEvents,
          summary: { patternLabel: candidate.patternLabel, days: candidate.days, period: candidate.periodLabel || candidate.period, room: candidate.room },
          selection: { patternId: candidate.patternId, offset: candidate.offset, room: candidate.room },
          ...(candidate.custom ? { free: { parts: candidate.parts, locked: candidate.locked, room: candidate.room } } : {}),
        }
      }
      return next
    })
    setSkippedReqs(prev => {
      const n = { ...prev }
      ok.forEach(({ req }) => delete n[req.reqId])
      return n
    })
    setNotice('')
  }

  // Pins ONLY the session on screen. It does not jump to another class.
  function handlePinCurrent(candidate = activeCandidate) {
    if (!activeReq || !candidate) return
    pinEntries([{ req: activeReq, candidate }])
  }

  const pendingSiblings = siblingReqs.filter(({ r }) => r.reqId !== activeReq?.reqId && !lockedByReq[r.reqId])
  const missingSiblings = pendingSiblings.filter(({ r }) => !picksByReq[r.reqId]?.candidate?.conflictFree)
  const canPinBoth = pendingSiblings.length > 0 && !!activeCandidate?.conflictFree && missingSiblings.length === 0

  // Pins this session plus the other session(s) you already picked a slot for
  function handlePinAll() {
    if (!activeReq || !activeCandidate?.conflictFree || !canPinBoth) return
    const entries = [{ req: activeReq, candidate: activeCandidate }]
    for (const { r } of pendingSiblings) entries.push({ req: r, candidate: picksByReq[r.reqId].candidate })
    const clash = findClash(entries)
    if (clash) { setNotice(clash); return }
    pinEntries(entries)
  }

  function advanceToNext(fromIdx = activeIdx, updatedLocked = lockedByReq, updatedSkipped = skippedReqs) {
    const total = requirements.length
    if (!total) return
    for (let step = 1; step <= total; step++) {
      const idx = (fromIdx + step) % total
      const r = requirements[idx]
      if (!updatedLocked[r.reqId] && !updatedSkipped[r.reqId]) {
        setActiveIdx(idx)
        return
      }
    }
    if (fromIdx + 1 < total) setActiveIdx(fromIdx + 1)
  }

  function handleUnlockReq(reqId, e) {
    if (e) e.stopPropagation()
    recordHistory()
    setLockedByReq(prev => {
      const next = { ...prev }
      delete next[reqId]
      return next
    })
  }

  function handleUnpinMany(ids) {
    recordHistory()
    setLockedByReq(prev => {
      const next = { ...prev }
      ids.forEach(id => delete next[id])
      return next
    })
    setNotice('')
  }

  const pinnedSiblings = siblingReqs.filter(({ r }) => lockedByReq[r.reqId])

  function handleSkipCurrent() {
    if (!activeReq) return
    recordHistory()
    const nextSkipped = { ...skippedReqs, [activeReq.reqId]: true }
    setSkippedReqs(nextSkipped)
    advanceToNext(activeIdx, lockedByReq, nextSkipped)
  }

  /* ───── drag and drop on the weekly preview ───── */
  dragCtx.current = {
    allPatterns, days, timeCfg, choose, commitFree,
    durationSlots: (rd?.allPatterns || []).find(p => p.patternId === baseCandidate?.patternId)?.durationSlots || 1,
  }

  function startDrag(e, partIdx) {
    if (!effectiveSel || !activeCandidate) return
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    if (includeCustom && activeCandidate.layout === 'mirrored' && (activeCandidate.dayIndices || []).length === 2) {
      // Outside policy is on: the split moves as one block to any day and time (Fix holds one half), to any day and time
      const baseFree = freeFromCandidate(activeCandidate)
      if (baseFree.locked?.[partIdx]) { setNotice('That block is fixed. Unfix it to move it.'); return }
      dragRef.current = { isFree: true, partIdx, grabY: e.clientY - box.top, baseFree, free: baseFree, sx: e.clientX, sy: e.clientY, moved: false }
      setDrag({ sel: effectiveSel, free: baseFree })
      return
    }
    dragRef.current = { partIdx, grabY: e.clientY - box.top, base: effectiveSel, sel: effectiveSel, sx: e.clientX, sy: e.clientY, moved: false }
    setDrag({ sel: effectiveSel })
  }

  function handleDragMove(e) {
    const d = dragRef.current
    const c = dragCtx.current
    const grid = gridRef.current
    if (!d || !grid) return
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) d.moved = true
    const rect = grid.getBoundingClientRect()
    const nDays = c.days.length
    const dayIdx = Math.max(0, Math.min(nDays - 1, Math.floor((e.clientX - rect.left) / (rect.width / nDays))))
    const spd = Number(c.timeCfg?.slots_per_day || 28)
    const hrs = Math.max(1, Number(c.timeCfg?.end_time ?? 21) - Number(c.timeCfg?.start_time ?? 7))
    const slotPx = (hrs * HOUR_PX) / spd
    const rawOff = Math.round((e.clientY - d.grabY - (rect.top + DAY_HEADER_PX)) / slotPx)
    if (d.isFree) {
      // Both halves move as one block (same day shift, same time shift). A fixed half stays put.
      const dur = c.durationSlots || 1
      const base = d.baseFree.parts
      const moving = base.map((_, i) => i === d.partIdx || !d.baseFree.locked?.[i])
      let dDay = dayIdx - base[d.partIdx].dayIdx
      let dOff = rawOff - base[d.partIdx].offset
      base.forEach((pt, i) => {
        if (!moving[i]) return
        dDay = Math.max(-pt.dayIdx, Math.min(nDays - 1 - pt.dayIdx, dDay))
        dOff = Math.max(-pt.offset, Math.min(spd - dur - pt.offset, dOff))
      })
      const parts = base.map((pt, i) => (moving[i] ? { dayIdx: pt.dayIdx + dDay, offset: pt.offset + dOff } : pt))
      const same = parts.every((pt, i) => pt.dayIdx === d.free.parts[i].dayIdx && pt.offset === d.free.parts[i].offset)
      if (!same) {
        d.free = { ...d.baseFree, parts }
        setDrag({ sel: effectiveSelRef.current, free: d.free })
      }
      return
    }
    const next = computeDragSel({ base: d.base, partIdx: d.partIdx, dayIdx, rawOff, allPatterns: c.allPatterns })
    if (next.patternId !== d.sel.patternId || next.offset !== d.sel.offset) {
      d.sel = next
      setDrag({ sel: next })
    }
  }

  function handleDragEnd() {
    const d = dragRef.current
    dragRef.current = null
    setDrag(null)
    if (d && !d.moved) { setDetail({ kind: 'candidate' }); return } // a plain click opens the details
    if (d?.isFree) { if (d.free !== d.baseFree) dragCtx.current.commitFree(d.free); return }
    if (d && d.sel && (d.sel.patternId !== d.base.patternId || d.sel.offset !== d.base.offset)) {
      dragCtx.current.choose(d.sel)
    }
  }

  const dragging = drag !== null
  useEffect(() => {
    if (!dragging) return
    window.addEventListener('pointermove', handleDragMove)
    window.addEventListener('pointerup', handleDragEnd)
    window.addEventListener('pointercancel', handleDragEnd)
    return () => {
      window.removeEventListener('pointermove', handleDragMove)
      window.removeEventListener('pointerup', handleDragEnd)
      window.removeEventListener('pointercancel', handleDragEnd)
    }
  }, [dragging])

  useEffect(() => {
    if (!detail) return
    const onKey = e => { if (e.key === 'Escape') setDetail(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detail])

  const sessionToggle = siblingReqs.length > 1 ? (
    <div style={{ display: 'inline-flex', padding: 3, gap: 3, borderRadius: 10, background: 'var(--hover)', border: '1px solid var(--border)' }}>
      {siblingReqs.map(({ r, index }) => {
        const active = index === activeIdx
        const pinned = !!lockedByReq[r.reqId]
        const drafted = !pinned && !!picksByReq[r.reqId]?.candidate?.conflictFree
        const dup = siblingReqs.filter(x => sessionShort(x.r) === sessionShort(r)).length > 1
        return (
          <button
            key={r.reqId}
            type="button"
            onClick={() => setActiveIdx(index)}
            title={pinned ? `${r.sessionLabel} is pinned` : drafted ? `${r.sessionLabel} has a pick that is not pinned yet` : `Switch to ${r.sessionLabel}`}
            style={{
              padding: '6px 14px', borderRadius: 8, border: 'none', cursor: 'pointer',
              fontSize: 12, fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 6,
              background: active ? 'var(--meadow)' : 'transparent',
              color: active ? '#fff' : 'var(--muted)',
            }}
          >
            {sessionShort(r)}{dup ? ` ${(r.blocks || []).join('+')}` : ''}
            <span style={{ fontSize: 10, fontWeight: 700, opacity: 0.85 }}>{r.units}h</span>
            {pinned && <span style={{ fontSize: 11 }}>✓</span>}
            {drafted && <span title="picked, not pinned" style={{ fontSize: 14, lineHeight: 0, color: active ? '#fff' : '#F59E0B' }}>●</span>}
          </button>
        )
      })}
    </div>
  ) : null


  // Switch the active class between one full block (one day) and a split (two days)
  const layoutOptions = useMemo(() => {
    const has = l => allPatterns.some(p => p.layout === l && (rd?.patterns || []).some(x => x.patternId === p.patternId && x.times?.length))
    return { full: has('full'), mirrored: has('mirrored') }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rd])

  function switchLayout(target) {
    if (!rd || !activeCandidate || activeCandidate.layout === target) return
    const usable = allPatterns.filter(p =>
      p.layout === target && (rd.patterns || []).some(x => x.patternId === p.patternId && x.times?.length))
    if (!usable.length) return
    const curDays = activeCandidate.dayIndices || []
    const score = p => (p.dayIndices || []).filter(d => curDays.includes(d)).length * 2 + (p.policyCompliant ? 1 : 0)
    const best = list => [...list].sort((a, b) => score(b) - score(a))[0]
    const isAdjacent = p => (p.dayIndices || []).length === 2 && Math.abs(p.dayIndices[0] - p.dayIndices[1]) === 1
    let meta = null

    if (target === 'mirrored') {
      // The two halves of a split should sit on neighbouring days (e.g. Thu + Fri), around the day the class is on now
      const adj = usable.filter(isAdjacent)
      const adjHere = adj.filter(p => p.dayIndices.some(d => curDays.includes(d)))
      meta = adjHere.length ? best(adjHere) : null
      if (!meta && includeCustom) {
        const baseMeta = best(usable)
        const spd = Number(timeCfg?.slots_per_day || 28)
        const c0 = curDays[0] ?? 0
        let da = c0 > 0 ? c0 - 1 : c0
        let db = c0 > 0 ? c0 : c0 + 1
        if (db >= days.length) { da = c0 - 1; db = c0 }
        if (da < 0 || db >= days.length) return
        const offset = Math.max(0, Math.min(spd - baseMeta.durationSlots, activeCandidate.offset))
        const room = activeCandidate.room
        const sel = { patternId: baseMeta.patternId, offset, room }
        const cand0 = resolveCandidate({ rd, req: activeReq, sel, timeCfg })
        if (!cand0) return
        const free = { parts: [{ dayIdx: da, offset }, { dayIdx: db, offset }], locked: [false, false], room }
        const cand = resolveFreeCandidate({ rd, req: activeReq, base: cand0, free, days, timeCfg })
        recordHistory()
        setPicksByReq(prev => ({ ...prev, [activeReq.reqId]: { sel, candidate: cand } }))
        setFreeByReq(prev => ({ ...prev, [activeReq.reqId]: free }))
        setNotice('')
        return
      }
      if (!meta) meta = adj.length ? best(adj) : null
    }

    if (!meta) meta = best(usable)
    const pat = (rd.patterns || []).find(x => x.patternId === meta.patternId)
    const t = pat.times.find(x => x.offset === activeCandidate.offset) || pat.times[0]
    choose({ patternId: meta.patternId, offset: t.offset, room: t.bestRoom })
  }

  function toggleFix(partIdx) {
    if (!activeCandidate) return
    const f = freeFromCandidate(activeCandidate)
    const locked = [...(f.locked || [false, false])]
    locked[partIdx] = !locked[partIdx]
    commitFree({ ...f, locked })
  }

  const layoutToggle = activeCandidate && layoutOptions.full && layoutOptions.mirrored ? (
    <div style={{ display: 'inline-flex', padding: 3, gap: 3, borderRadius: 10, background: 'var(--hover)', border: '1px solid var(--border)' }}>
      {[['full', 'Full block', 'One day, one long block'], ['mirrored', 'Split', 'Two days, shorter blocks']].map(([key, label, tip]) => {
        const active = activeCandidate.layout === key
        return (
          <button
            key={key}
            type="button"
            title={tip}
            onClick={() => switchLayout(key)}
            style={{
              padding: '6px 12px', borderRadius: 8, border: 'none', cursor: 'pointer',
              fontSize: 12, fontWeight: 800,
              background: active ? 'var(--meadow)' : 'transparent',
              color: active ? '#fff' : 'var(--muted)',
            }}
          >
            {label}
          </button>
        )
      })}
    </div>
  ) : null

  // Filter option lists
  const programs = useMemo(() => Array.from(new Set(requirements.map(r => r.program))).filter(Boolean).sort(), [requirements])
  const years = useMemo(() => Array.from(new Set(requirements.map(r => String(r.year)))).filter(Boolean).sort(), [requirements])
  useEffect(() => {
    if (!open) return
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k !== 'z' && k !== 'y') return
      const t = e.target
      const typing = t?.isContentEditable || t?.tagName === 'TEXTAREA' ||
        (t?.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(t.type))
      if (typing || dragRef.current) return // let text boxes keep their own undo
      e.preventDefault()
      if (k === 'y' || e.shiftKey) historyActionsRef.current.redo?.()
      else historyActionsRef.current.undo?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  // Ctrl+S / Cmd+S saves a savepoint (and stops the browser's own "Save page" dialog)
  useEffect(() => {
    if (!open) return
    const onKey = e => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
      if (e.key.toLowerCase() !== 's') return
      e.preventDefault()
      if (e.repeat) return
      saveActionRef.current?.()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(saveToastTimerRef.current)
    }
  }, [open])

  const blockOptions = useMemo(() => Array.from(new Set(requirements.flatMap(r => r.blocks || []))).filter(Boolean).sort(), [requirements])
  const categories = useMemo(() => Array.from(new Set(requirements.map(r => r.category))).filter(Boolean), [requirements])

  const filteredReqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return requirements
      .map((r, index) => ({ r, index }))
      .filter(({ r }) => {
        if (catFilter !== 'ALL' && r.category !== catFilter) return false
        if (programFilter !== 'ALL' && r.program !== programFilter) return false
        if (yearFilter !== 'ALL' && String(r.year) !== yearFilter) return false
        if (blockFilter !== 'ALL' && !(r.blocks || []).includes(blockFilter)) return false
        if (typeFilter === 'LAB' && !isLabReq(r)) return false
        if (typeFilter === 'LEC' && isLabReq(r)) return false
        const locked = !!lockedByReq[r.reqId]
        const skipped = !!skippedReqs[r.reqId]
        if (statusFilter === 'LOCKED' && !locked) return false
        if (statusFilter === 'UNPINNED' && locked) return false
        if (statusFilter === 'AUTO' && !skipped) return false
        if (statusFilter === 'TODO' && (locked || skipped)) return false
        if (!q) return true
        return (
          r.courseCode.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          r.program.toLowerCase().includes(q) ||
          r.blockLabel.toLowerCase().includes(q)
        )
      })
  }, [requirements, searchQuery, catFilter, programFilter, yearFilter, blockFilter, typeFilter, statusFilter, lockedByReq, skippedReqs])

  const hasQueueFilters =
    searchQuery || catFilter !== 'ALL' || programFilter !== 'ALL' || yearFilter !== 'ALL' || blockFilter !== 'ALL' || typeFilter !== 'ALL' || statusFilter !== 'ALL'

  function clearQueueFilters() {
    setSearchQuery(''); setCatFilter('ALL'); setProgramFilter('ALL'); setYearFilter('ALL'); setBlockFilter('ALL'); setTypeFilter('ALL'); setStatusFilter('ALL')
  }

  /* ───── partial auto-fill: place only the unpinned classes the filters currently show ─────
     Greedy, one class at a time in queue order: ask for the best conflict-free slot around everything
     already pinned (including the classes placed a moment ago), then pin it. The result is normal pins,
     so every class can still be moved, unpinned or re-picked. One Undo reverts the whole batch. */
  const autoTargets = filteredReqs.filter(({ r }) => !lockedByReq[r.reqId]).map(({ r }) => r)

  // Which filters are on, in words. Shown on the queue and again in the Auto-fill dialog.
  const filterChips = []
  if (searchQuery.trim()) filterChips.push({ key: 'q', label: `Search \u201c${searchQuery.trim()}\u201d`, clear: () => setSearchQuery('') })
  if (catFilter !== 'ALL') filterChips.push({ key: 'cat', label: catName(catFilter), clear: () => setCatFilter('ALL') })
  if (programFilter !== 'ALL') filterChips.push({ key: 'prog', label: programFilter, clear: () => setProgramFilter('ALL') })
  if (yearFilter !== 'ALL') filterChips.push({ key: 'yr', label: `Year ${yearFilter}`, clear: () => setYearFilter('ALL') })
  if (blockFilter !== 'ALL') filterChips.push({ key: 'blk', label: `Section ${blockFilter}`, clear: () => setBlockFilter('ALL') })
  if (typeFilter !== 'ALL') filterChips.push({ key: 'type', label: typeFilter === 'LAB' ? 'Labs only' : 'Lectures only', clear: () => setTypeFilter('ALL') })
  if (statusFilter !== 'ALL') filterChips.push({ key: 'status', label: STATUS_NAMES[statusFilter] || statusFilter, clear: () => setStatusFilter('ALL') })

  // What the targets are made of, and which rules each group follows today
  const autoByCat = {}
  const autoPolicyText = {}
  autoTargets.forEach(r => {
    autoByCat[r.category] = (autoByCat[r.category] || 0) + 1
    if (r.policySummary && !autoPolicyText[r.category]) autoPolicyText[r.category] = r.policySummary
  })
  const autoLabCount = autoTargets.filter(isLabReq).length
  const autoCatKeys = Object.keys(autoByCat)
  const autoCustomLines = autoCatKeys.flatMap(k => [
    ...describeAutoOverride(autoAdv.byCat[k]),
    ...(mergeModes[k] === true ? ['Blocks merged (A + B)'] : mergeModes[k] === false ? ['Blocks split'] : []),
  ].map(t => `${catName(k)}: ${t}`))
  const autoOptionsInvalid = autoCatKeys.some(k => autoOptionError(autoAdv.byCat[k]))

  function setAutoCat(k, v) {
    setAutoAdv(a => {
      const byCat = { ...a.byCat }
      if (v) byCat[k] = v; else delete byCat[k]
      return { ...a, byCat }
    })
  }

  function openAutoFill() {
    if (!autoTargets.length) return
    setAutoListOpen(false)
    setAutoFill({ phase: 'confirm', total: autoTargets.length, done: 0, placed: 0, failed: [] })
  }

  async function runAutoFill() {
    const targets = autoTargets
    if (!targets.length) return
    autoCancelRef.current = false
    if (onCreateSavepoint) onCreateSavepoint('Before auto-fill', { lockedByReq, skippedReqs }, 'auto')

    const locked = { ...lockedByReq }
    let events = Object.values(locked).flatMap(e => (Array.isArray(e?.events) ? e.events : []))
    const failed = []
    let placed = 0
    let outsideRules = 0
    const allowOutside = !!autoAdv.outside
    const usedOptions = autoCustomLines
    // Stages = runs of classes from the same group, in the order they are placed
    const stageOf = []
    const stageStart = []
    const stages = []
    targets.forEach((r, i) => {
      if (i === 0 || r.category !== targets[i - 1].category) {
        stages.push({ name: catName(r.category), total: 0 })
        stageStart.push(i)
      }
      stageOf.push(stages.length - 1)
      stages[stages.length - 1].total++
    })
    setAutoFill({ phase: 'running', total: targets.length, done: 0, placed: 0, failed: [], usedOptions, stages, current: null, log: [], outsideRules: 0 })

    for (let i = 0; i < targets.length; i++) {
      if (autoCancelRef.current) break
      const req = targets[i]
      const label = `${req.courseCode} ${sessionShort(req)} · ${req.program} ${req.year}${(req.blocks || []).join('+')}`
      const stage = stageOf[i]
      setAutoFill(a => (a ? { ...a, current: { label, title: req.title, stage, inStage: i - stageStart[stage] + 1 } } : a))
      let rec = null
      const chosenFac = facultyForReq(req)
      try {
        const ov = autoOverrideFor(autoAdv.byCat[req.category])
        const data = await fetchRecommendations({
          requirement: ov ? { ...req, policyOverride: { [req.category]: ov } } : req,
          lockedEvents: events,
          semester,
          includeCustom: allowOutside,
          faculty: chosenFac || null,
        })
        // Without "Allow slots outside the rules", only slots that follow the rules (or the
        // rules' own relaxed full-day option) may be pinned. A custom day/time is never auto-picked.
        const ok = r => allowOutside || r.policyCompliant !== false || r.tier === 1
        rec = (data?.topRecommendations || []).find(ok) || null
      } catch {
        rec = null
      }
      if (rec?.events?.length) {
        const stampedEvents = chosenFac
          ? rec.events.map(ev => ({ ...ev, faculty: chosenFac }))
          : rec.events
        locked[req.reqId] = {
          events: stampedEvents,
          summary: { patternLabel: rec.patternLabel, days: rec.days, period: rec.period, room: rec.room },
          selection: { patternId: rec.patternId, offset: rec.offset, room: rec.room },
        }
        events = [...events, ...stampedEvents]
        placed++
        if (rec.policyCompliant === false && rec.tier !== 1) outsideRules++
      } else {
        failed.push(label)
      }
      const entry = rec?.events?.length
        ? {
            ok: true,
            label,
            detail: [
              Array.isArray(rec.days) ? rec.days.map(dayShort).join(' + ') : '',
              rec.period,
              rec.room,
            ].filter(Boolean).join(' · '),
            note: rec.policyCompliant === false && rec.tier !== 1 ? 'Outside the dean\'s rules' : '',
          }
        : { ok: false, label, detail: 'No free slot that fits', note: '' }
      setAutoFill(a => (a ? { ...a, done: i + 1, placed, failed: [...failed], outsideRules, log: [entry, ...(a.log || [])].slice(0, 5) } : a))
    }

    if (placed > 0) {
      recordHistory()
      setLockedByReq(locked)
      const drop = prev => { const n = { ...prev }; Object.keys(locked).forEach(k => delete n[k]); return n }
      setSkippedReqs(drop)
      setPicksByReq(drop)
      setFreeByReq(drop)
      setNotice('')
    }
    setAutoFill(a => (a ? { ...a, phase: 'done', cancelled: autoCancelRef.current } : a))
  }

  // Number of dropdown filters in use (search is visible on its own, so it is not counted)
  const activeFilterCount = [catFilter, programFilter, yearFilter, blockFilter, typeFilter, statusFilter].filter(v => v !== 'ALL').length

  // Close the filter popover on outside click or Escape
  useEffect(() => {
    if (!filtersOpen) return
    const onDown = e => { if (filterWrapRef.current && !filterWrapRef.current.contains(e.target)) setFiltersOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setFiltersOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [filtersOpen])

  /* ───── side panels: resize, collapse, maximize calendar ───── */
  const isNarrow = useIsMobile(900)
  const [mobilePane, setMobilePane] = useState('queue')
  const showLeft = !layout.leftCollapsed && !focusMode
  const showRight = !layout.rightCollapsed && !focusMode

  useEffect(() => {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)) } catch { /* storage blocked: layout just isn't remembered */ }
  }, [layout])

  useEffect(() => { if (!open) { setFocusMode(false); setInfoOpen(false) } }, [open])

  useEffect(() => {
    if (!infoOpen) return
    const onDown = e => { if (infoRef.current && !infoRef.current.contains(e.target)) setInfoOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setInfoOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [infoOpen])

  useEffect(() => {
    if (!roomMenuOpen) return
    const onDown = e => { if (roomMenuRef.current && !roomMenuRef.current.contains(e.target)) setRoomMenuOpen(false) }
    const onKey = e => { if (e.key === 'Escape') setRoomMenuOpen(false) }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [roomMenuOpen])

  // When a different class is selected, scroll the calendar so its block is in view
  useEffect(() => {
    if (!activeReq || !activeCandidate) return
    if (scrolledForRef.current === activeReq.reqId) return
    scrolledForRef.current = activeReq.reqId
    const el = previewScrollRef.current
    if (!el) return
    const { start } = parsePeriodHours(activeCandidate.partPeriods?.[0] || activeCandidate.period)
    const top = (start - Number(timeCfg?.start_time ?? 7)) * HOUR_PX
    el.scrollTo({ top: Math.max(0, top - 70), behavior: 'smooth' })
  }, [activeReq, activeCandidate, timeCfg])

  useEffect(() => {
    if (!focusMode) return
    const onKey = e => { if (e.key === 'Escape') setFocusMode(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focusMode])

  useEffect(() => { setStatusOpen(false); setRulesOpen(false) }, [activeIdx])

  function startResize(side, e) {
    e.preventDefault()
    const startX = e.clientX
    const startW = side === 'left' ? layout.leftW : layout.rightW
    const onMove = ev => {
      const dx = ev.clientX - startX
      setLayout(l => (side === 'left'
        ? { ...l, leftW: clampNum(startW + dx, 220, 520) }
        : { ...l, rightW: clampNum(startW - dx, 300, 620) }))
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      document.body.style.cursor = ''
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    document.body.style.cursor = 'col-resize'
  }

  const resizeHandleStyle = {
    cursor: 'col-resize', touchAction: 'none',
    background: 'linear-gradient(to right, transparent 2px, var(--border) 2px, var(--border) 4px, transparent 4px)',
  }

  // Kinds of classes from outside this schedule currently on screen, for the key above the preview.
  const sourceKinds = new Set([...(rd?.roomEvents || []), ...(rd?.sectionSchedule || [])].map(e => e.source).filter(Boolean))

  // Every hook has to run on every render, including while the modal is closed. This one used to sit below
  // the early return, so closing the modal rendered fewer hooks than the render before and React crashed.
  const mergeCats = useMemo(
    () => Array.from(new Set(baseRequirements.filter(r => r.reqType === 'lecture').map(r => r.category))).filter(Boolean),
    [baseRequirements],
  )

  if (!open) return null

  const lockedCount = Object.keys(lockedByReq).length
  const skippedCount = Object.keys(skippedReqs).filter(k => !lockedByReq[k]).length
  const remainingCount = Math.max(0, requirements.length - lockedCount)
  const mergeLockedFor = c => requirements.some(r => r.category === c && r.reqType === 'lecture' && lockedByReq[r.reqId])
  const setMergeMode = (cat, v) => {
    if (mergeLockedFor(cat)) return
    const nextModes = { ...mergeModes, [cat]: v }
    const ids = new Set(applyMergeModes(baseRequirements, nextModes).map(r => r.reqId))
    setMergeModes(nextModes)
    setPicksByReq({})
    setSkippedReqs(prev => Object.fromEntries(Object.entries(prev || {}).filter(([k]) => ids.has(k))))
    setHistory({ past: [], future: [] })
    setActiveIdx(0)
  }
  const progressPct = requirements.length ? Math.round((lockedCount / requirements.length) * 100) : 0
  const startHr = Number(timeCfg?.start_time ?? 7)
  const endHr = Number(timeCfg?.end_time ?? 21)
  const totalHrs = Math.max(1, endHr - startHr)

  const selectedGuidedPattern = (rd?.patterns || []).find(p => p.patternId === effectiveSel?.patternId) || null
  const selectedGuidedTime = (selectedGuidedPattern?.times || []).find(t => t.offset === effectiveSel?.offset) || null

  const topRecs = rd?.topRecommendations || []

  // Every room that is still free somewhere for this class (after pinned classes), with how many slots it has
  const roomSlotCounts = {}
  for (const pat of rd?.patterns || []) {
    for (const t of pat.times || []) {
      for (const rm of Object.keys(t.eventsByRoom || {})) roomSlotCounts[rm] = (roomSlotCounts[rm] || 0) + 1
    }
  }
  const roomChoices = Object.keys(roomSlotCounts).sort()
  const activeRoomPref = roomChoices.includes(roomPref) ? roomPref : 'ANY'

  // Every room this class could use, free ones first, busy ones flagged with who is using them
  const roomOptions = (() => {
    if (!activeCandidate) return []
    const freeNames = (activeCandidate.rooms || []).map(r => r.name)
    const trustFree = !activeCandidate.custom && freeNames.length > 0 // custom splits: rely on overlap check only
    const names = Array.from(new Set([...freeNames, ...roomChoices, activeCandidate.wantedRoom, activeCandidate.room].filter(Boolean)))
    const opts = names.map(name => {
      const hits = roomOverlaps({ rd, room: name, candidate: activeCandidate })
      const busy = hits.length > 0 || (trustFree && !freeNames.includes(name))
      const first = hits[0]
      const busyText = !busy ? '' : first
        ? `${first.ev.courseCode} ${first.day.slice(0, 3)} ${String(first.ev.period).replace(/:00/g, '')}${hits.length > 1 ? ` +${hits.length - 1} more` : ''}`
        : 'not available'
      const preferred = !!(activeCandidate.rooms || []).find(r => r.name === name)?.preferred
      return { name, busy, busyText, preferred }
    })
    // free rooms keep their usual order, busy ones go after them
    return [...opts.filter(o => !o.busy), ...opts.filter(o => o.busy)]
  })()

  // With a room picked: keep the server's ranking for slots where that room is free, then fill in
  // the remaining free slots for that room (policy-friendly and no-lunch-clash first).
  let roomRecs = null
  if (activeRoomPref !== 'ANY') {
    const seen = new Set()
    const first = []
    for (const rec of topRecs) {
      if ((rec.availableRooms || []).includes(activeRoomPref)) {
        first.push({ ...rec, room: activeRoomPref })
        seen.add(`${rec.patternId}|${rec.offset}`)
      }
    }
    const extra = []
    for (const pat of rd?.patterns || []) {
      for (const t of pat.times || []) {
        const k = `${pat.patternId}|${t.offset}`
        if (!t.eventsByRoom?.[activeRoomPref] || seen.has(k)) continue
        extra.push({
          recId: `room-${k}`, patternId: pat.patternId, offset: t.offset, room: activeRoomPref,
          availableRooms: Object.keys(t.eventsByRoom || {}), period: t.period, patternLabel: pat.label,
          reasons: t.reasons || [],
          _policy: (t.policyCompliant ?? pat.policyCompliant) !== false, _noLunch: !!t.noLunch,
        })
      }
    }
    extra.sort((a, b) => (Number(b._policy) - Number(a._policy)) || (Number(b._noLunch) - Number(a._noLunch)) || (a.offset - b.offset))
    roomRecs = [...first, ...extra].slice(0, 12)
  }
  const recsList = roomRecs || topRecs
  const recPatterns = Array.from(new Set(recsList.map(r => r.patternLabel)))
  const visibleRecs = recsList
    .map((rec, idx) => ({ rec, idx }))
    .filter(({ rec }) => patternFilter === 'ALL' || rec.patternLabel === patternFilter)

  // Rooms present in the preview (for legend)
  const previewRooms = Array.from(new Set([
    ...(rd?.sectionSchedule || []).map(e => e.room).filter(Boolean),
    activeCandidate?.room,
  ].filter(Boolean)))

  // Falls back to "all rooms" when the chosen room is not part of the class on screen
  const roomView = previewRooms.includes(roomViewPref) ? roomViewPref : 'ALL'

  // Split a list of room names into Lecture / Laboratory / Other, using the room pools from the settings
  const labSet = new Set(roomPools.lab || [])
  const lecSet = new Set(roomPools.lecture || [])
  const groupRooms = names => [
    ['Lecture rooms', names.filter(n => lecSet.has(n) && !labSet.has(n))],
    ['Laboratory rooms', names.filter(n => labSet.has(n))],
    ['Other', names.filter(n => !lecSet.has(n) && !labSet.has(n))],
  ].filter(([, list]) => list.length)
  const onlyOther = groups => groups.length <= 1 && (!groups.length || groups[0][0] === 'Other')

  const selectStyle = {
    width: '100%',
    padding: '7px 9px',
    borderRadius: 8,
    border: '1px solid var(--border)',
    background: 'var(--surface)',
    color: 'var(--ink)',
    fontSize: 12,
    outline: 'none',
    fontWeight: 600,
  }
  const footBtn = isNarrow ? { ...btnBase, padding: '7px 10px', fontSize: 11.5 } : btnBase

  // Details shown in the simple modal when a calendar block is clicked
  let detailInfo = null
  if (detail) {
    const fmtDur = period => {
      const { start, end } = parsePeriodHours(period)
      const h = end - start
      return `${Number.isInteger(h) ? h : h.toFixed(1)} hr${h === 1 ? '' : 's'}`
    }
    if (detail.kind === 'candidate' && activeCandidate && activeReq) {
      detailInfo = {
        title: activeReq.courseCode,
        subtitle: activeReq.title,
        chip: activeCandidate.conflictFree ? 'Option you are looking at' : activeCandidate.conflictLabel,
        bad: !activeCandidate.conflictFree,
        rows: [
          ['Session', activeReq.sessionLabel],
          ['Section', `${activeReq.program} ${activeReq.year}${(activeReq.blocks || []).join('+')}`],
          ['Days', activeCandidate.days.join(' + ')],
          ['Time', activeCandidate.partPeriods && activeCandidate.periodLabel !== activeCandidate.period ? activeCandidate.periodLabel : `${activeCandidate.period} (${fmtDur(activeCandidate.period)} per day)`],
          ['Room', activeCandidate.room || 'None free'],
          ['Layout', activeCandidate.layout === 'full' ? 'Full (one day)' : activeCandidate.layout === 'mirrored' ? 'Split (two days)' : 'Block'],
        ],
        notes: activeCandidate.conflictFree ? [] : activeCandidate.conflicts.map(c => `${c.type}: ${c.text}`),
        action: activeCandidate.conflictFree && !pinnedSame
          ? { label: `Pin ${sessionShort(activeReq)}`, run: () => { handlePinCurrent(activeCandidate); setDetail(null) } }
          : null,
      }
    } else if (detail.ev) {
      const ev = detail.ev
      const pinned = !!(ev.reqId && lockedByReq[ev.reqId])
      const status =
        ev.source === 'approved' ? `Approved by ${ev.program} (fixed)`
        : ev.source === 'attempt' ? 'Kept from the earlier attempt'
        : detail.kind === 'ghost' ? (pinned ? 'Pinned, other section' : 'Scheduled, other section')
        : detail.kind === 'pinned' ? 'Pinned by you'
        : ev.draft ? 'Picked, not pinned yet'
        : pinned ? 'Pinned by you' : 'Already scheduled'
      detailInfo = {
        title: ev.courseCode,
        subtitle: ev.title && ev.title !== ev.courseCode ? ev.title : '',
        chip: status,
        bad: false,
        rows: [
          ['Session', ev.session || 'Lecture'],
          ['Section', sectionLabel(ev)],
          ['Day', ev.day],
          ['Time', `${ev.period} (${fmtDur(ev.period)})`],
          ['Room', ev.room || 'TBA'],
        ],
        notes: [],
        action: pinned ? { label: `Unpin ${ev.courseCode}`, danger: true, run: () => { handleUnlockReq(ev.reqId); setDetail(null) } } : null,
        // Jump to this block's class so its placement shows up in the preview and picker, ready to change
        edit: (() => {
          const idx = ev.reqId ? requirements.findIndex(r => r.reqId === ev.reqId) : -1
          if (idx < 0) return null
          return {
            label: `Select & edit ${ev.courseCode} ${sessShort(ev)}`.trim(),
            run: () => {
              setActiveIdx(idx)
              setFocusMode(false)
              setMobilePane('picker')
              setLayout(l => (l.rightCollapsed ? { ...l, rightCollapsed: false } : l))
              setDetail(null)
            },
          }
        })(),
        hint: ev.reqId ? '' : 'Already scheduled outside this plan, so it cannot be edited here.',
      }
    }
  }

  const content = (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        height: '100dvh',
        background: 'var(--bg)',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: "'Inter', sans-serif",
        color: 'var(--ink)',
      }}
    >
      <style>{`
        .mpm-narrow #tour-mpm-queue,
        .mpm-narrow #tour-mpm-preview,
        .mpm-narrow #tour-mpm-picker {
          display: none !important;
        }
        .mpm-narrow.mpm-pane-queue #tour-mpm-queue,
        .mpm-narrow.mpm-pane-preview #tour-mpm-preview,
        .mpm-narrow.mpm-pane-picker #tour-mpm-picker {
          display: flex !important;
          visibility: visible !important;
          border-right: none !important;
          width: 100%;
          min-width: 0;
        }
      `}</style>
      {/* ════════ Top bar ════════ */}
      <div
        style={{
          padding: isNarrow ? '8px 10px' : '8px 14px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)',
          display: focusMode ? 'none' : 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: isNarrow ? 6 : 8,
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={requestCloseManual}
          style={{ ...btnBase, padding: '5px 9px', fontSize: 12, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)', display: 'inline-flex', alignItems: 'center', gap: 5 }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><polyline points="15 18 9 12 15 6" /></svg>
          Back
        </button>

        <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ fontSize: 14.5, fontWeight: 800, letterSpacing: '-.2px', whiteSpace: 'nowrap' }}>Manual Placement</span>
          {planLabel && (
            <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'var(--meadow-soft)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)', whiteSpace: 'nowrap', maxWidth: 210, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {planLabel}
            </span>
          )}
          <ReadinessInfoBadge
            title="Manual Placement Guide"
            label="Manual placement tips and shortcuts"
            items={[
              { label: 'Load Plan sync', text: 'When Load Plan is On, classes pre-select their planned faculty and automatically adjust recommended & auto-filled slots to avoid faculty overlaps. Toggle Off to plot freely.' },
              { label: 'Linked faculty (Lec + Lab)', text: 'Assigning an instructor links all sessions of that section together. Click Info on any faculty to inspect their live schedule and specializations.' },
              { label: 'Drag & live clashes', text: 'Drag dashed preview blocks on the calendar to move them. Faculty, Room, Section, and Policy conflicts are detected automatically.' },
              { label: 'Shortcuts & safety', text: 'Use Ctrl+Z / Ctrl+Y to undo/redo and Ctrl+S for a savepoint. Reloading or pressing Back asks for confirmation while editing.' },
            ]}
            note="Anything you leave unpinned will be placed automatically around your pins when you click Generate."
          />
        </div>

        <div style={{ flex: 1, minWidth: 8 }} />

        {/* progress */}
        <div id="tour-mpm-progress" style={{ minWidth: isNarrow ? 120 : 170, flex: isNarrow ? '1 1 120px' : undefined }} title={`${lockedCount} pinned · ${remainingCount} left for the auto-solver · ${requirements.length} total`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 10.5, fontWeight: 700, marginBottom: 3, whiteSpace: 'nowrap' }}>
            <span>{lockedCount} pinned</span>
            <span style={{ color: 'var(--muted)' }}>{remainingCount} auto · {requirements.length}</span>
          </div>
          <div style={{ height: 5, borderRadius: 99, background: 'var(--hover)', overflow: 'hidden' }}>
            <div style={{ width: `${progressPct}%`, height: '100%', background: 'var(--meadow)', transition: 'width .25s' }} />
          </div>
        </div>

        {!isNarrow && <div style={{ width: 1, height: 22, background: 'var(--border)', flexShrink: 0 }} />}

        {/* Load Plan base toggle + quick open */}
        <div
          id="tour-mpm-loadplan"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            borderRadius: 8,
            border: `1px solid ${useLoadPlan && loadPlanCount > 0 ? 'var(--meadow-border)' : 'var(--border)'}`,
            background: useLoadPlan && loadPlanCount > 0 ? 'var(--meadow-soft)' : 'var(--surface)',
            overflow: 'hidden',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={handleToggleUseLoadPlan}
            title={useLoadPlan
              ? 'Using saved Load Plan: classes pre-select their planned faculty and adjust slots to avoid faculty overlaps. Click to disregard Load Plan.'
              : 'Disregarding Load Plan: classes stay Auto unless you assign a faculty manually. Click to use Load Plan as base.'}
            style={{
              ...btnBase,
              borderRadius: 0,
              border: 'none',
              padding: '5px 8px',
              fontSize: 11.5,
              background: 'transparent',
              color: useLoadPlan && loadPlanCount > 0 ? 'var(--meadow-text)' : 'var(--muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              whiteSpace: 'nowrap',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: useLoadPlan ? (loadPlanCount > 0 ? 'var(--meadow)' : '#f59e0b') : 'var(--muted)',
                opacity: useLoadPlan ? 1 : 0.45,
              }}
            />
            {useLoadPlan
              ? (loadPlanCount > 0 ? `Load Plan: On (${loadPlanCount})` : 'Load Plan: On')
              : 'Load Plan: Off'}
          </button>
          {onOpenLoadPlan && (
            <button
              type="button"
              onClick={onOpenLoadPlan}
              title="Open Load Planner to view or edit faculty assignments"
              style={{
                ...btnBase,
                borderRadius: 0,
                border: 'none',
                borderLeft: `1px solid ${useLoadPlan && loadPlanCount > 0 ? 'var(--meadow-border)' : 'var(--border)'}`,
                padding: '5px 8px',
                fontSize: 11.5,
                background: 'var(--surface)',
                color: 'var(--ink)',
                whiteSpace: 'nowrap',
              }}
            >
              Open
            </button>
          )}
        </div>

        {planLabel && onCreateSavepoint && (
          <ManualSavepoints
            status={autosave}
            sync={sync}
            savepoints={savepoints}
            onCreate={handleCreateSavepoint}
            onRestore={handleRestoreSavepoint}
            onDelete={onDeleteSavepoint}
            current={{ lockedByReq, skippedReqs }}
            describeReq={id => {
              const r = requirements.find(x => x.reqId === id)
              return r ? `${r.courseCode} ${sessionShort(r)}` : 'Removed class'
            }}
          />
        )}

        {onStartTour && (
          <button
            type="button"
            onClick={onStartTour}
            title="Show the guided tour"
            style={{ ...btnBase, padding: '5px 9px', fontSize: 11.5, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)', display: 'inline-flex', alignItems: 'center', gap: 5, whiteSpace: 'nowrap' }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
            Guide
          </button>
        )}

        <div style={{ display: 'inline-flex', borderRadius: 8, border: '1px solid var(--border)', overflow: 'hidden', background: 'var(--surface)', flexShrink: 0 }}>
          {[
            { key: 'undo', label: 'Undo', title: 'Undo (Ctrl+Z)', on: history.past.length > 0, run: handleUndo,
              icon: <><polyline points="9 14 4 9 9 4" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></> },
            { key: 'redo', label: 'Redo', title: 'Redo (Ctrl+Shift+Z or Ctrl+Y)', on: history.future.length > 0, run: handleRedo,
              icon: <><polyline points="15 14 20 9 15 4" /><path d="M4 20v-7a4 4 0 0 1 4-4h12" /></> },
          ].map((b, bi) => (
            <button
              key={b.key}
              type="button"
              onClick={b.run}
              disabled={!b.on}
              title={b.title}
              aria-label={b.label}
              style={{
                ...btnBase,
                borderRadius: 0,
                border: 'none',
                borderLeft: bi > 0 ? '1px solid var(--border)' : 'none',
                padding: '5px 8px',
                background: 'transparent',
                color: 'var(--ink)',
                display: 'inline-flex',
                alignItems: 'center',
                opacity: b.on ? 1 : 0.4,
                cursor: b.on ? 'pointer' : 'not-allowed',
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">{b.icon}</svg>
            </button>
          ))}
        </div>

        {lockedCount > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearPins(true)}
            style={{ ...btnBase, padding: '5px 9px', fontSize: 11.5, border: '1px solid rgba(239,68,68,0.28)', background: 'rgba(239,68,68,0.06)', color: '#DC2626', whiteSpace: 'nowrap' }}
          >
            Clear pins
          </button>
        )}
      </div>

      {/* ════════ Mobile Pane Switcher ════════ */}
      {isNarrow && !focusMode && !loadingReqs && !reqError && (
        <div
          role="tablist"
          aria-label="Manual placement views"
          style={{
            display: 'flex',
            gap: 4,
            padding: '6px 10px',
            background: 'var(--surface)',
            borderBottom: '1px solid var(--border)',
            flexShrink: 0,
          }}
        >
          {[
            { id: 'queue', label: `Queue (${requirements.length})` },
            { id: 'preview', label: 'Schedule' },
            { id: 'picker', label: 'Slot Picker' },
          ].map(tab => {
            const active = mobilePane === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMobilePane(tab.id)}
                style={{
                  flex: 1,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: `1px solid ${active ? 'var(--meadow-border)' : 'var(--border)'}`,
                  background: active ? 'var(--meadow-soft)' : 'var(--bg)',
                  color: active ? 'var(--meadow-text)' : 'var(--muted)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  whiteSpace: 'nowrap',
                }}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      )}

      {/* ════════ Body ════════ */}
      {loadingReqs ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)', fontSize: 14 }}>
          Loading courses and scheduling rules…
        </div>
      ) : reqError ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#EF4444' }}>{reqError}</div>
          <button type="button" onClick={onClose} style={{ ...btnBase, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}>
            Close
          </button>
        </div>
      ) : (
        <div
          className={isNarrow ? `mpm-narrow mpm-pane-${mobilePane}` : undefined}
          style={{
            flex: 1, display: 'grid', minHeight: 0,
            gridTemplateColumns: isNarrow
              ? 'minmax(0, 1fr)'
              : `${showLeft ? layout.leftW : 0}px ${showLeft ? 6 : 0}px minmax(0, 1fr) ${showRight ? 6 : 0}px ${showRight ? layout.rightW : 0}px`,
            ...(isNarrow ? { gridTemplateRows: 'minmax(0, 1fr)' } : {}),
          }}
        >
          {/* ───────── Column 1: Queue ───────── */}
          <ManualQueueColumn
            showLeft={showLeft}
            filterWrapRef={filterWrapRef}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            selectStyle={selectStyle}
            filtersOpen={filtersOpen}
            setFiltersOpen={setFiltersOpen}
            activeFilterCount={activeFilterCount}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            filteredReqs={filteredReqs}
            requirements={requirements}
            hasQueueFilters={hasQueueFilters}
            clearQueueFilters={clearQueueFilters}
            filterChips={filterChips}
            openAutoFill={openAutoFill}
            autoTargets={autoTargets}
            programFilter={programFilter}
            setProgramFilter={setProgramFilter}
            programs={programs}
            yearFilter={yearFilter}
            setYearFilter={setYearFilter}
            years={years}
            blockOptions={blockOptions}
            blockFilter={blockFilter}
            setBlockFilter={setBlockFilter}
            catFilter={catFilter}
            setCatFilter={setCatFilter}
            categories={categories}
            typeFilter={typeFilter}
            setTypeFilter={setTypeFilter}
            mergeCats={mergeCats}
            mergeLockedFor={mergeLockedFor}
            mergeModes={mergeModes}
            setMergeMode={setMergeMode}
            lockedCount={lockedCount}
            skippedCount={skippedCount}
            activeIdx={activeIdx}
            setActiveIdx={setActiveIdx}
            lockedByReq={lockedByReq}
            skippedReqs={skippedReqs}
            handleUnlockReq={handleUnlockReq}
          />

          {/* ───────── Column 2: Preview ───────── */}
          <div
            onPointerDown={e => showLeft && startResize('left', e)}
            onDoubleClick={() => setLayout(l => ({ ...l, leftW: LEFT_DEFAULT }))}
            title="Drag to resize · double-click to reset"
            style={{ ...resizeHandleStyle, overflow: 'hidden', display: isNarrow ? 'none' : 'block', visibility: showLeft ? 'visible' : 'hidden' }}
          />
          <div id="tour-mpm-preview" style={{ borderRight: '1px solid var(--border)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0 }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: focusMode ? 'none' : 'flex', flexDirection: 'column', gap: 12 }}>
              {/* Row 1: panels, help, view options */}
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 34 }}>
                {!isNarrow && (
                  <IconBtn
                    title={layout.leftCollapsed ? 'Show class list' : 'Hide class list'}
                    active={showLeft}
                    disabled={focusMode}
                    onClick={() => setLayout(l => ({ ...l, leftCollapsed: !l.leftCollapsed }))}
                  >
                    <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="9" y1="4" x2="9" y2="20" />
                  </IconBtn>
                )}
                <div style={{ fontSize: 13.5, fontWeight: 800, whiteSpace: 'nowrap' }}>Weekly preview</div>
                <Tip title="Reading the preview" width={320}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div><strong>Solid</strong> blocks are already in this section's timetable.</div>
                    <div><strong>Dashed</strong> block is the option you're looking at. Drag it to move it.</div>
                    <div><strong>Gray hatched</strong> blocks mean that room is used by another class. Press × on one to unpin it.</div>
                    {sourceKinds.has('approved') && (
                      <div><strong style={{ color: '#4F46E5' }}>Indigo hatched</strong> blocks are approved schedules of other programs. They are fixed and can't be changed here.</div>
                    )}
                    {sourceKinds.has('attempt') && (
                      <div><strong style={{ color: 'var(--meadow-text)' }}>Green dotted</strong> blocks were placed earlier in this attempt and are kept.</div>
                    )}
                    <div style={{ paddingTop: 8, borderTop: '1px solid var(--border)', color: 'var(--muted)', fontWeight: 600 }}>
                      {!includeCustom
                        ? 'Dragging snaps to the days and times the dean\'s rules allow. Turn on "Outside policy" to place a split on any days and times.'
                        : activeCandidate?.layout === 'mirrored'
                          ? 'Outside policy is on: both halves of a split move together. Press Fix on one half to hold it while you move the other.'
                          : 'Outside policy is on: you can drop the block on any day and time.'}
                    </div>
                  </div>
                </Tip>
                <div style={{ flex: 1 }} />
                {layoutToggle}

                {/* View options: room filter + other sections */}
                <div ref={roomMenuRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setRoomMenuOpen(o => !o)}
                    aria-expanded={roomMenuOpen}
                    style={{
                      padding: '6px 11px', borderRadius: 8, fontSize: 12, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      border: `1px solid ${roomMenuOpen || roomView !== 'ALL' || !showGhosts ? 'var(--meadow)' : 'var(--border)'}`,
                      background: roomMenuOpen || roomView !== 'ALL' || !showGhosts ? 'var(--meadow-soft)' : 'var(--surface)',
                      color: roomMenuOpen || roomView !== 'ALL' || !showGhosts ? 'var(--meadow-text)' : 'var(--ink)',
                    }}
                  >
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" /><line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /></svg>
                    View
                    {(roomView !== 'ALL' || !showGhosts) && <span style={{ width: 7, height: 7, borderRadius: 999, background: 'var(--meadow)' }} />}
                  </button>
                  {roomMenuOpen && (
                    <div
                      style={{
                        position: 'absolute', top: '100%', right: 0, marginTop: 6, zIndex: 30, width: 340, maxWidth: '90vw',
                        maxHeight: 420, overflowY: 'auto', padding: 16, borderRadius: 12,
                        background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 14px 36px rgba(0,0,0,.28)',
                        display: 'flex', flexDirection: 'column', gap: 16,
                      }}
                    >
                      <div>
                        <FilterLabel>Show classes from</FilterLabel>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                          <Chip active={roomView === 'ALL'} onClick={() => setRoomViewPref('ALL')}>All rooms ({previewRooms.length})</Chip>
                        </div>
                      </div>
                      {groupRooms(previewRooms).map(([label, names]) => (
                        <div key={label}>
                          <FilterLabel>{label} · {names.length}</FilterLabel>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                            {names.map(rm => {
                              const on = roomView === rm
                              return (
                                <button
                                  key={rm}
                                  type="button"
                                  onClick={() => setRoomViewPref(on ? 'ALL' : rm)}
                                  style={{
                                    display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 8,
                                    fontSize: 11.5, fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer',
                                    border: `1px solid ${on ? roomStyle(rm).border : 'var(--border)'}`,
                                    background: on ? roomStyle(rm).bg : 'var(--bg)', color: 'var(--ink)',
                                  }}
                                >
                                  <span style={{ width: 9, height: 9, borderRadius: 3, background: roomStyle(rm).dot }} />
                                  {rm}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      ))}
                      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                        <input type="checkbox" checked={showGhosts} onChange={e => setShowGhosts(e.target.checked)} style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)' }} />
                        <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                          Show other sections in this room
                          <span style={{ display: 'block', fontSize: 11.5, fontWeight: 500, color: 'var(--muted)', marginTop: 2, lineHeight: 1.45 }}>
                            Gray hatched blocks show who else is using the room you are placing into.
                          </span>
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                {!isNarrow && (
                  <IconBtn
                    title={layout.rightCollapsed ? 'Show slot picker' : 'Hide slot picker'}
                    active={showRight}
                    disabled={focusMode}
                    onClick={() => setLayout(l => ({ ...l, rightCollapsed: !l.rightCollapsed }))}
                  >
                    <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="15" y1="4" x2="15" y2="20" />
                  </IconBtn>
                )}
              </div>

              {/* Key: this schedule vs. what other programs (or an earlier attempt) already hold */}
              {sourceKinds.size > 0 && (
                <div role="group" aria-label="What the colors mean" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 16px', fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span aria-hidden="true" style={{ width: 16, height: 12, borderRadius: 3, background: 'var(--meadow-soft)', border: '2px solid var(--meadow)' }} />
                    This schedule
                  </span>
                  {sourceKinds.has('attempt') && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span aria-hidden="true" style={{ width: 16, height: 12, borderRadius: 3, background: SRC.attempt.bg, border: SRC.attempt.border }} />
                      Kept from the earlier attempt
                    </span>
                  )}
                  {sourceKinds.has('approved') && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <span aria-hidden="true" style={{ width: 16, height: 12, borderRadius: 3, background: SRC.approved.bg, border: SRC.approved.border }} />
                      Approved by other programs (fixed)
                    </span>
                  )}
                </div>
              )}

              {/* Row 2: which class is being placed */}
              {activeReq && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {activeReq.courseCode}
                      <span style={{ fontWeight: 600, color: 'var(--muted)', fontSize: 13 }}> · {activeReq.title}</span>
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginTop: 2 }}>
                      {activeReq.program} {activeReq.year}-{activeReq.blocks.join('/')} · {activeReq.sessionLabel} · {activeReq.units}h a week
                    </div>
                  </div>
                  {sessionToggle}
                </div>
              )}

              {/* Row 3: status of the option on screen (details open on demand, so nothing is crammed) */}
              {activeCandidate ? (() => {
                const c = activeCandidate
                const notes = [
                  ...(c.roomSwitched ? [`${c.wantedRoom} is in use at this time, so ${c.room} is selected instead.`] : []),
                  ...(c.conflictFree && c.policyCompliant === false ? ['This option is outside your placement rules. You can still pin it.'] : []),
                ]
                const bad = !c.conflictFree
                const tone = bad ? '#DC2626' : notes.length ? '#D97706' : 'var(--meadow-text)'
                const canExpand = bad || notes.length > 0
                return (
                  <div style={{ position: 'relative' }}>
                    <div
                      style={{
                        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 10, minHeight: 56, boxSizing: 'border-box',
                        border: `1px solid ${bad ? '#EF4444' : notes.length ? '#F59E0B' : 'var(--meadow-border)'}`,
                        background: bad ? 'rgba(239,68,68,.08)' : notes.length ? 'rgba(245,158,11,.08)' : 'var(--meadow-soft)',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 170 }}>
                        <div style={{ fontSize: 13, fontWeight: 800 }}>
                          {c.days.map(d => d.slice(0, 3)).join(' + ')} · {c.periodLabel || c.period}
                        </div>
                        <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', marginTop: 1 }}>
                          {c.layout === 'full' ? 'One long block' : c.layout === 'mirrored' ? (c.custom ? 'Split over two days (custom)' : 'Split over two days') : 'Single block'}
                        </div>
                      </div>

                      {canExpand ? (
                        <button
                          type="button"
                          onClick={() => setStatusOpen(o => !o)}
                          aria-expanded={statusOpen}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 800, background: bad ? '#DC2626' : '#D97706', color: '#fff' }}
                        >
                          {bad ? `${c.conflicts.length} clash${c.conflicts.length === 1 ? '' : 'es'} · Can't pin here` : `${notes.length} note${notes.length === 1 ? '' : 's'}`}
                          <span style={{ opacity: 0.9, fontWeight: 700 }}>{statusOpen ? 'Hide' : 'Why?'}</span>
                        </button>
                      ) : (
                        <span style={{ fontSize: 12, fontWeight: 800, color: tone }}>Free to pin</span>
                      )}

                      {roomOptions.length > 0 && (
                        <select
                          aria-label="Room"
                          value={c.room}
                          onChange={e => (c.custom ? commitFree({ ...freeFromCandidate(c), room: e.target.value }) : choose({ room: e.target.value }))}
                          style={{ ...selectStyle, width: 'auto', minWidth: 120, padding: '6px 9px' }}
                        >
                          {(() => {
                            const byName = new Map(roomOptions.map(o => [o.name, o]))
                            const opt = o => <option key={o.name} value={o.name}>{o.busy ? `${o.name} · busy (${o.busyText})` : o.name}</option>
                            const groups = groupRooms(roomOptions.map(o => o.name))
                            if (onlyOther(groups)) return roomOptions.map(opt)
                            return groups.map(([label, names]) => (
                              <optgroup key={label} label={label}>{names.map(n => opt(byName.get(n)))}</optgroup>
                            ))
                          })()}
                        </select>
                      )}
                    </div>

                    {statusOpen && canExpand && (
                      <div
                        style={{
                          position: 'absolute', top: '100%', left: 0, right: 0, marginTop: 6, zIndex: 25, padding: '14px 16px', borderRadius: 12,
                          background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 14px 36px rgba(0,0,0,.28)',
                          display: 'flex', flexDirection: 'column', gap: 10,
                        }}
                      >
                        {bad ? (
                          <>
                            <div style={{ fontSize: 12.5, fontWeight: 800, color: '#DC2626' }}>{c.conflictLabel}</div>
                            {c.conflicts.map((cf, i) => (
                              <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>
                                <span
                                  style={{
                                    fontSize: 10, fontWeight: 800, padding: '2px 7px', borderRadius: 4, flexShrink: 0,
                                    background: cf.type === 'Section' ? 'rgba(220,38,38,.14)' : cf.type === 'Room' ? 'rgba(234,88,12,.16)' : 'rgba(217,119,6,.16)',
                                    color: cf.type === 'Section' ? '#DC2626' : cf.type === 'Room' ? '#EA580C' : '#B45309',
                                  }}
                                >
                                  {cf.type}
                                </span>
                                <span>{cf.text}</span>
                              </div>
                            ))}
                            <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                              Try another time or room, or pick one of the recommended options on the right.
                            </div>
                          </>
                        ) : notes.map((n, i) => (
                          <div key={i} style={{ fontSize: 12.5, fontWeight: 600, lineHeight: 1.5 }}>{n}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })() : (
                <div
                  style={{
                    height: 56, boxSizing: 'border-box', borderRadius: 10, border: '1px dashed var(--border)', background: 'var(--bg)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, color: 'var(--muted)',
                  }}
                >
                  {activeReq ? (loadingRec || !rd ? 'Checking this class…' : 'No free option to preview') : ''}
                </div>
              )}
            </div>

            <div ref={previewScrollRef} className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Manual placement weekly timetable" style={{ flex: 1, overflow: 'auto', overflowAnchor: 'none', padding: '12px 14px 18px' }}>
              <div style={{ display: 'flex', minWidth: 52 + days.length * 96, opacity: rd ? 1 : 0.5, transition: 'opacity .15s' }}>
                {/* hour labels */}
                <div style={{ width: 46, flexShrink: 0 }}>
                  {/* Maximize calendar: small button in the grid's own corner, above the first hour label so it covers nothing */}
                  <div style={{ position: 'sticky', top: 0, zIndex: 4, height: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface)' }}>
                    <button
                      type="button"
                      title={focusMode ? 'Restore (Esc)' : 'Maximize calendar'}
                      aria-label={focusMode ? 'Restore panels' : 'Maximize calendar'}
                      onClick={() => setFocusMode(f => !f)}
                      style={{
                        width: 22, height: 22, borderRadius: 6, padding: 0, cursor: 'pointer',
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        border: `1px solid ${focusMode ? 'var(--meadow)' : 'var(--border)'}`,
                        background: focusMode ? 'var(--meadow-soft)' : 'var(--surface)',
                        color: focusMode ? 'var(--meadow-text)' : 'var(--muted)',
                      }}
                    >
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                        {focusMode
                          ? <><polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><line x1="14" y1="10" x2="21" y2="3" /><line x1="3" y1="21" x2="10" y2="14" /></>
                          : <><polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" /></>}
                      </svg>
                    </button>
                  </div>
                  <div style={{ position: 'relative', height: totalHrs * HOUR_PX, marginTop: 6 }}>
                    {Array.from({ length: totalHrs + 1 }, (_, i) => startHr + i).map(hr => (
                      <div
                        key={hr}
                        style={{ position: 'absolute', top: (hr - startHr) * HOUR_PX - 7, right: 8, fontSize: 10.5, fontWeight: 600, color: 'var(--muted)' }}
                      >
                        {fmtHour12(hr).replace(':00 ', '')}
                      </div>
                    ))}
                  </div>
                </div>

                {/* day columns */}
                <div ref={gridRef} style={{ display: 'flex', flex: 1, minWidth: 0 }}>
                {days.map((dayName, di) => {
                  const dayExisting = (rd?.sectionSchedule || []).filter(e => e.day === dayName)
                  const partIdxs = activeCandidate ? activeCandidate.days.map((d, i) => (d === dayName ? i : -1)).filter(i => i >= 0) : []
                  const isPreviewDay = partIdxs.length > 0
                  const periodOfPart = pi => activeCandidate?.partPeriods?.[pi] || activeCandidate?.period
                  const bad = !!activeCandidate && !activeCandidate.conflictFree
                  const conflictKeys = new Set((activeCandidate?.conflicts || []).map(c => c.key))
                  const ownPinnedDay = pinnedEntry && !pinnedSame ? (pinnedEntry.events || []).filter(e => e.day === dayName) : []
                  const ghostRooms = activeCandidate ? [activeCandidate.wantedRoom, activeCandidate.room].filter(Boolean) : []
                  const ghostDay = (rd?.roomEvents || []).filter(e => e.day === dayName && ghostRooms.includes(e.room))

                  // Overlapping blocks share the column side by side instead of stacking on top of each other
                  const clashExisting = ev => conflictKeys.has(`${ev.courseCode}|${ev.day}|${ev.period}`)
                  const clashGhost = ev => {
                    if (!activeCandidate || ev.room !== activeCandidate.wantedRoom) return false
                    const q = parsePeriodHours(ev.period)
                    return partIdxs.some(pi => { const b = parsePeriodHours(periodOfPart(pi)); return b.start < q.end && q.start < b.end })
                  }
                  const laneItems = []
                  dayExisting.forEach((ev, i) => {
                    if (roomView !== 'ALL' && ev.room !== roomView && !clashExisting(ev)) return
                    laneItems.push({ id: `e${i}`, ...parsePeriodHours(ev.period) })
                  })
                  ghostDay.forEach((ev, i) => {
                    const c = clashGhost(ev)
                    if (roomView !== 'ALL' && ev.room !== roomView && !c) return
                    if (!showGhosts && !c) return
                    laneItems.push({ id: `g${i}`, ...parsePeriodHours(ev.period) })
                  })
                  const lanes = computeLanes(laneItems)
                  const laneStyle = id => {
                    const l = lanes[id]
                    if (!l || l.count <= 1) return { left: 3, right: 3 }
                    return { left: `calc(3px + (100% - 6px) * ${l.lane} / ${l.count})`, width: `calc((100% - 6px) / ${l.count} - 2px)` }
                  }
                  return (
                    <div key={dayName} style={{ flex: 1, minWidth: 92, borderLeft: '1px solid var(--border)', borderRight: di === days.length - 1 ? '1px solid var(--border)' : 'none' }}>
                      <div
                        style={{
                          height: DAY_HEADER_PX, display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 11.5, fontWeight: 800,
                          color: isPreviewDay ? (bad ? '#DC2626' : 'var(--meadow-text)') : 'var(--muted)',
                          background: isPreviewDay ? (bad ? 'rgba(239,68,68,.1)' : 'var(--meadow-soft)') : 'transparent',
                          borderBottom: '1px solid var(--border)',
                          borderTop: '1px solid var(--border)',
                        }}
                      >
                        {dayName.slice(0, 3)}
                      </div>
                      <div style={{ position: 'relative', height: totalHrs * HOUR_PX, background: di % 2 ? 'var(--bg)' : 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
                        {Array.from({ length: totalHrs * 2 }, (_, i) => i).map(i => (
                          <div
                            key={i}
                            style={{
                              position: 'absolute', top: (i * HOUR_PX) / 2, left: 0, right: 0,
                              borderTop: i === 0 ? 'none' : i % 2 === 0 ? '1px solid var(--border)' : '1px dotted var(--border)',
                              opacity: i % 2 === 0 ? 1 : 0.55,
                            }}
                          />
                        ))}

                        {(() => {
                          const lw = getLunchWindow(rd?.policy)
                          if (!(lw.start >= startHr && lw.end <= endHr)) return null
                          return (
                            <div
                              title={`Lunch break (${fmtWindowFull(lw.start, lw.end)})`}
                              style={{
                                position: 'absolute', top: (lw.start - startHr) * HOUR_PX, height: Math.max(12, lw.duration * HOUR_PX), left: 0, right: 0,
                                background: 'repeating-linear-gradient(135deg, rgba(245,158,11,.10), rgba(245,158,11,.10) 5px, transparent 5px, transparent 10px)',
                              }}
                            />
                          )
                        })()}

                        {dayExisting.map((ev, i) => {
                          const { start, end } = parsePeriodHours(ev.period)
                          const rs = roomStyle(ev.room)
                          const clash = conflictKeys.has(`${ev.courseCode}|${ev.day}|${ev.period}`)
                          if (roomView !== 'ALL' && ev.room !== roomView && !clash) return null // room filter (conflicts always stay visible)
                          const sess = /lab/i.test(ev.session || '') ? 'Lab' : /lec/i.test(ev.session || '') ? 'Lec' : ev.session
                          const kept = ev.source === 'attempt'
                          const edge = clash ? '2px solid #EF4444' : kept ? SRC.attempt.border : `1px ${ev.draft ? 'dashed' : 'solid'} ${rs.border}`
                          return (
                            <div
                              key={i}
                              title={`${ev.courseCode} ${ev.session || ''} (${ev.block}) · ${ev.period} · ${ev.room}${ev.draft ? ' · picked, not pinned' : ''}${kept ? ' · kept from the earlier attempt' : ''}`}
                              style={{
                                position: 'absolute',
                                top: Math.max(0, (start - startHr) * HOUR_PX) + 1,
                                height: Math.max(22, (end - start) * HOUR_PX - 2),
                                ...laneStyle(`e${i}`),
                                borderRadius: 6,
                                background: rs.bg,
                                borderTop: edge, borderRight: edge, borderBottom: edge,
                                borderLeft: clash ? '4px solid #EF4444' : `4px ${kept ? 'dotted' : ev.draft ? 'dashed' : 'solid'} ${kept ? 'var(--meadow)' : rs.border}`,
                                opacity: ev.draft ? 0.8 : 1,
                                padding: '3px 6px',
                                overflow: 'hidden',
                                fontSize: 11, fontWeight: 800, lineHeight: 1.3,
                                cursor: 'pointer',
                              }}
                              onClick={() => setDetail({ kind: 'class', ev })}
                            >
                              {kept && <div style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--meadow-text)' }}>Kept</div>}
                              <div>{ev.courseCode}{sess ? ` · ${sess}` : ''}{ev.draft ? ' (draft)' : ''}</div>
                              <div style={{ fontSize: 10, fontWeight: 700 }}>{sectionLabel(ev)}</div>
                              <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {ev.room}{ev.faculty ? ` · ${surnameOf(ev.faculty)}` : ''}
                              </div>
                              {ev.reqId && lockedByReq[ev.reqId] && (
                                <button
                                  type="button"
                                  title={`Unpin ${ev.courseCode} ${sess || ''}`}
                                  onPointerDown={e => e.stopPropagation()}
                                  onClick={e => handleUnlockReq(ev.reqId, e)}
                                  style={{ position: 'absolute', top: 2, right: 2, width: 16, height: 16, lineHeight: '14px', padding: 0, borderRadius: 999, border: 'none', background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', pointerEvents: 'auto' }}
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          )
                        })}

                        {ghostDay.map((ev, i) => {
                          const { start, end } = parsePeriodHours(ev.period)
                          const clash = !!activeCandidate && ev.room === activeCandidate.wantedRoom &&
                            partIdxs.some(pi => { const b = parsePeriodHours(periodOfPart(pi)); return b.start < end && start < b.end })
                          const mine = ev.reqId && lockedByReq[ev.reqId]
                          const src = SRC[ev.source]
                          if (roomView !== 'ALL' && ev.room !== roomView && !clash) return null // room filter (conflicts always stay visible)
                          if (!showGhosts && !clash) return null
                          return (
                            <div
                              key={`ghost-${i}`}
                              title={`${clash ? 'Room Conflict' : src ? src.hint : 'Room in use'}: ${ev.courseCode} (${ev.program} ${ev.year}${ev.block}) · ${ev.period} · ${ev.room}`}
                              style={{
                                position: 'absolute',
                                top: Math.max(0, (start - startHr) * HOUR_PX) + 1,
                                height: Math.max(22, (end - start) * HOUR_PX - 2),
                                ...laneStyle(`g${i}`), borderRadius: 6,
                                background: clash
                                  ? 'repeating-linear-gradient(135deg, rgba(239,68,68,.20), rgba(239,68,68,.20) 5px, rgba(239,68,68,.06) 5px, rgba(239,68,68,.06) 10px)'
                                  : src ? src.bg
                                  : 'repeating-linear-gradient(135deg, rgba(128,128,128,.22), rgba(128,128,128,.22) 5px, rgba(128,128,128,.06) 5px, rgba(128,128,128,.06) 10px)',
                                border: clash ? '1px dashed #EF4444' : src ? src.border : '1px dashed var(--muted)',
                                padding: '3px 6px', overflow: 'hidden',
                                fontSize: 10, fontWeight: 800, lineHeight: 1.25,
                                color: clash ? '#DC2626' : src ? src.color : 'var(--muted)',
                                cursor: 'pointer', zIndex: 1,
                              }}
                              onClick={() => setDetail({ kind: 'ghost', ev })}
                            >
                              {src && <div style={{ fontSize: 9.5, fontWeight: 800 }}>{srcLabel(ev)}</div>}
                              <div>{ev.courseCode}{sessShort(ev) ? ` · ${sessShort(ev)}` : ''}</div>
                              <div style={{ fontSize: 10, fontWeight: 700 }}>{sectionLabel(ev)}</div>
                              <div style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {ev.room}{ev.faculty ? ` · ${surnameOf(ev.faculty)}` : ''}
                              </div>
                              {mine && (
                                <button
                                  type="button"
                                  title={`Unpin ${ev.courseCode} to free ${ev.room}`}
                                  onPointerDown={e => e.stopPropagation()}
                                  onClick={e => handleUnlockReq(ev.reqId, e)}
                                  style={{ position: 'absolute', top: 2, right: 2, width: 16, height: 16, lineHeight: '14px', padding: 0, borderRadius: 999, border: 'none', background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', pointerEvents: 'auto' }}
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          )
                        })}

                        {ownPinnedDay.map((ev, i) => {
                          const { start, end } = parsePeriodHours(ev.period)
                          return (
                            <div
                              key={`own-${i}`}
                              title={`Currently pinned: ${ev.period} · ${ev.room}`}
                              style={{
                                position: 'absolute',
                                top: Math.max(0, (start - startHr) * HOUR_PX) + 1,
                                height: Math.max(22, (end - start) * HOUR_PX - 2),
                                left: 3, right: 3, borderRadius: 6,
                                background: 'var(--meadow-soft)',
                                border: '2px solid var(--meadow)',
                                padding: '3px 6px', overflow: 'hidden',
                                fontSize: 11, fontWeight: 800, lineHeight: 1.3, color: 'var(--meadow-text)',
                                cursor: 'pointer', opacity: 0.9,
                              }}
                              onClick={() => setDetail({ kind: 'pinned', ev })}
                            >
                              <div>Pinned · {ev.courseCode}</div>
                              <div style={{ fontSize: 10, fontWeight: 700 }}>{sectionLabel(ev)}</div>
                              <div style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {ev.room}{ev.faculty ? ` · ${surnameOf(ev.faculty)}` : ''}
                              </div>
                              <button
                                type="button"
                                title="Unpin this session"
                                onPointerDown={e => e.stopPropagation()}
                                onClick={e => handleUnlockReq(activeReq.reqId, e)}
                                style={{ position: 'absolute', top: 2, right: 2, width: 16, height: 16, lineHeight: '14px', padding: 0, borderRadius: 999, border: 'none', background: 'rgba(0,0,0,.55)', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer', pointerEvents: 'auto' }}
                              >
                                ×
                              </button>
                            </div>
                          )
                        })}

                        {partIdxs.map(partIdx => {
                          const previewBounds = parsePeriodHours(periodOfPart(partIdx))
                          const isSplit = includeCustom && activeCandidate.layout === 'mirrored' && (activeCandidate.dayIndices || []).length === 2
                          const fixed = !!activeCandidate.locked?.[partIdx]
                          return (
                            <div
                              key={`prev-${partIdx}`}
                              onPointerDown={e => startDrag(e, partIdx)}
                              title={isSplit ? (fixed ? 'This block is fixed. Click Unfix to move it.' : 'Drag to any day or time (both halves move together unless one is fixed). Click for details.') : 'Drag to move (snaps to the policy template). Click for details.'}
                              style={{
                                position: 'absolute',
                                top: Math.max(0, (previewBounds.start - startHr) * HOUR_PX) + 1,
                                height: Math.max(24, (previewBounds.end - previewBounds.start) * HOUR_PX - 2),
                                left: 3, right: 3,
                                borderRadius: 6,
                                background: bad
                                  ? 'repeating-linear-gradient(135deg, rgba(239,68,68,.24), rgba(239,68,68,.24) 6px, rgba(239,68,68,.10) 6px, rgba(239,68,68,.10) 12px), var(--surface)'
                                  : `linear-gradient(${roomStyle(activeCandidate.room).bg}, ${roomStyle(activeCandidate.room).bg}), var(--surface)`,
                                border: `2px ${fixed ? 'solid' : 'dashed'} ${bad ? '#EF4444' : roomStyle(activeCandidate.room).border}`,
                                padding: '3px 6px',
                                overflow: 'hidden',
                                fontSize: 11, fontWeight: 800, lineHeight: 1.25,
                                boxShadow: dragging
                                  ? '0 8px 20px rgba(0,0,0,.28)'
                                  : `0 0 0 3px ${bad ? '#EF4444' : 'var(--meadow)'}, 0 3px 10px rgba(0,0,0,.2)`, // ring = the class you selected
                                zIndex: 3,
                                cursor: fixed ? 'not-allowed' : dragging ? 'grabbing' : 'grab',
                                touchAction: 'none',
                                userSelect: 'none',
                              }}
                            >
                              <div>{activeReq?.courseCode}{activeReq ? ` · ${sessionShort(activeReq)}` : ''}</div>
                              <div style={{ fontSize: 10, fontWeight: 700 }}>{activeReq?.program} {activeReq?.year}{(activeReq?.blocks || []).join('+')}</div>
                              <div style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {activeCandidate?.room || 'No room'}{activeFaculty ? ` · ${surnameOf(activeFaculty)}` : ''}
                              </div>
                              <div style={{ fontSize: 9.5, fontWeight: 700, opacity: 0.85 }}>{periodOfPart(partIdx).replace(/:00/g, '')}</div>
                              {isSplit && (
                                <button
                                  type="button"
                                  title={fixed ? 'Unfix this block' : 'Fix this block so it stays put while you move the other'}
                                  onPointerDown={e => e.stopPropagation()}
                                  onClick={e => { e.stopPropagation(); toggleFix(partIdx) }}
                                  style={{
                                    position: 'absolute', top: 2, right: 2, padding: '1px 6px', borderRadius: 999, border: 'none',
                                    background: fixed ? 'var(--meadow)' : 'rgba(0,0,0,.55)', color: '#fff',
                                    fontSize: 9.5, fontWeight: 800, cursor: 'pointer',
                                  }}
                                >
                                  {fixed ? 'Fixed' : 'Fix'}
                                </button>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                </div>
              </div>
            </div>
          </div>
          {/* ───────── Column 3: Picker ───────── */}
          <div
            onPointerDown={e => showRight && startResize('right', e)}
            onDoubleClick={() => setLayout(l => ({ ...l, rightW: RIGHT_DEFAULT }))}
            title="Drag to resize · double-click to reset"
            style={{ ...resizeHandleStyle, overflow: 'hidden', display: isNarrow ? 'none' : 'block', visibility: showRight ? 'visible' : 'hidden' }}
          />
          <ManualPickerColumn
            showRight={showRight}
            activeReq={activeReq}
            activeIdx={activeIdx}
            requirements={requirements}
            sessionToggle={sessionToggle}
            facultyPicker={(
              <ManualFacultyPicker
                activeReq={activeReq}
                siblingReqs={siblingReqs}
                facultyList={facultyList}
                specLookup={specLookup}
                selectedFaculty={activeFaculty}
                loadPlanFaculty={activeLoadPlanFaculty}
                allLockedEvents={allLockedEvents}
                rd={rd}
                activeCandidate={activeCandidate}
                onChangeFaculty={handleChangeFaculty}
              />
            )}
            rulesOpen={rulesOpen}
            setRulesOpen={setRulesOpen}
            topRecs={topRecs}
            rd={rd}
            pickerTab={pickerTab}
            setPickerTab={setPickerTab}
            includeCustom={includeCustom}
            setIncludeCustom={setIncludeCustom}
            loadingRec={loadingRec}
            roomChoices={roomChoices}
            activeRoomPref={activeRoomPref}
            setRoomPref={setRoomPref}
            setPatternFilter={setPatternFilter}
            selectStyle={selectStyle}
            roomSlotCounts={roomSlotCounts}
            groupRooms={groupRooms}
            onlyOther={onlyOther}
            recPatterns={recPatterns}
            patternFilter={patternFilter}
            recsList={recsList}
            siblingReqs={siblingReqs}
            lockedByReq={lockedByReq}
            picksByReq={picksByReq}
            visibleRecs={visibleRecs}
            effectiveSel={effectiveSel}
            activeCandidate={activeCandidate}
            choose={choose}
            handlePinCurrent={handlePinCurrent}
            timeCfg={timeCfg}
            sessionShort={sessionShort}
            selectedGuidedPattern={selectedGuidedPattern}
            selectedGuidedTime={selectedGuidedTime}
            roomOptions={roomOptions}
          />
        </div>
      )}

      {notice && (
        <div role="alert" style={{ position: 'absolute', left: '50%', bottom: 132, transform: 'translateX(-50%)', zIndex: 60, maxWidth: 'min(560px, 92vw)', padding: '10px 16px', borderRadius: 10, background: 'var(--surface)', color: '#DC2626', border: '1.5px solid #FECACA', boxShadow: '0 10px 28px rgba(0,0,0,.25)', fontSize: 12.5, fontWeight: 700, lineHeight: 1.45 }}>
          {notice}
        </div>
      )}

      {/* ════════ Footer ════════ */}
      <div
        style={{
          padding: isNarrow ? '10px 12px calc(10px + env(safe-area-inset-bottom, 0px))' : '12px 24px',
          borderTop: '1px solid var(--border)',
          background: 'var(--surface)',
          display: focusMode ? 'none' : 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: isNarrow ? 8 : 12,
          flexWrap: 'wrap',
          flexShrink: 0,
        }}
      >
        <div id="tour-mpm-nav" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            onClick={() => setActiveIdx(i => Math.max(0, i - 1))}
            disabled={activeIdx <= 0}
            style={{ ...footBtn, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)', opacity: activeIdx <= 0 ? 0.5 : 1, cursor: activeIdx <= 0 ? 'not-allowed' : 'pointer' }}
          >
            ← Previous
          </button>
          <button
            type="button"
            onClick={() => setActiveIdx(i => Math.min(requirements.length - 1, i + 1))}
            disabled={activeIdx >= requirements.length - 1}
            style={{ ...footBtn, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)', opacity: activeIdx >= requirements.length - 1 ? 0.5 : 1, cursor: activeIdx >= requirements.length - 1 ? 'not-allowed' : 'pointer' }}
          >
            Next →
          </button>
          <button
            type="button"
            onClick={handleSkipCurrent}
            title="Leave this class unpinned. The automatic scheduler will place it when you generate."
            style={{ ...footBtn, border: 'none', background: 'transparent', color: 'var(--muted)', textDecoration: 'underline' }}
          >
            Skip, let solver place it
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: isNarrow ? 6 : 10, flexWrap: 'wrap' }}>
          {pinnedEntry && activeReq && (
            <button
              type="button"
              onClick={() => handleUnlockReq(activeReq.reqId)}
              title="Removes the pin for this session only"
              style={{ ...footBtn, border: 'none', background: 'transparent', color: '#EF4444' }}
            >
              Unpin {sessionShort(activeReq)}
            </button>
          )}
          {pinnedSiblings.length > 1 && (
            <button
              type="button"
              onClick={() => handleUnpinMany(pinnedSiblings.map(({ r }) => r.reqId))}
              title="Removes the pins for every pinned session of this course"
              style={{ ...footBtn, border: 'none', background: 'transparent', color: '#EF4444' }}
            >
              Unpin {pinnedSiblings.map(({ r }) => sessionShort(r)).join(' + ')}
            </button>
          )}
          <button
            id="tour-mpm-pin"
            type="button"
            onClick={() => handlePinCurrent(activeCandidate)}
            disabled={!activeCandidate?.conflictFree || pinnedSame}
            title={!activeCandidate?.conflictFree ? 'This spot overlaps something. Move it first.' : 'Pins only this session. Stays on this class.'}
            style={{
              ...footBtn,
              border: '1px solid var(--meadow-border)',
              background: 'var(--meadow-soft)',
              color: 'var(--meadow-text)',
              opacity: !activeCandidate?.conflictFree || pinnedSame ? 0.55 : 1,
              cursor: !activeCandidate?.conflictFree || pinnedSame ? 'not-allowed' : 'pointer',
            }}
          >
            {pinnedSame ? `${activeReq ? sessionShort(activeReq) : 'Slot'} pinned ✓` : `Pin ${activeReq ? sessionShort(activeReq) : 'slot'}`}
          </button>
          {pendingSiblings.length > 0 && (
            <button
              type="button"
              onClick={handlePinAll}
              disabled={!canPinBoth}
              title={
                canPinBoth
                  ? 'Pins this session and the other session you picked'
                  : missingSiblings.length
                    ? `Pick a slot for ${missingSiblings.map(({ r }) => sessionShort(r)).join(' and ')} first (click a recommendation)`
                    : 'This spot overlaps something. Move it first.'
              }
              style={{
                ...footBtn,
                border: '1px solid var(--meadow)',
                background: 'transparent',
                color: 'var(--meadow-text)',
                opacity: canPinBoth ? 1 : 0.55,
                cursor: canPinBoth ? 'pointer' : 'not-allowed',
              }}
            >
              Pin {siblingReqs.map(({ r }) => sessionShort(r)).join(' + ')}
            </button>
          )}
          {!isNarrow && <span aria-hidden="true" style={{ width: 1, height: 28, background: 'var(--border)', margin: '0 4px' }} />}
          <button
            id="tour-mpm-finish"
            type="button"
            onClick={() => onFinishAndSolve(allLockedEvents)}
            style={{ ...footBtn, padding: isNarrow ? '8px 14px' : '10px 22px', fontSize: isNarrow ? 12 : 13, border: 'none', background: 'var(--meadow)', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 14px rgba(0,0,0,.22)' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><polygon points="5 3 19 12 5 21 5 3" /></svg>
            {remainingCount > 0 ? `Auto-place remaining ${remainingCount} & generate` : 'Generate with pinned slots'}
          </button>
        </div>
      </div>

      {saveToast && (
        <div
          role="status"
          style={{ position: 'fixed', left: '50%', bottom: 84, transform: 'translateX(-50%)', zIndex: 10002, padding: '9px 16px', borderRadius: 10, background: 'var(--ink)', color: 'var(--surface)', fontSize: 12.5, fontWeight: 700, boxShadow: '0 8px 24px rgba(0,0,0,.3)', pointerEvents: 'none' }}
        >
          {saveToast}
        </div>
      )}

      <AutoFillModal
        autoFill={autoFill}
        setAutoFill={setAutoFill}
        filterChips={filterChips}
        autoCatKeys={autoCatKeys}
        autoByCat={autoByCat}
        autoTargets={autoTargets}
        autoLabCount={autoLabCount}
        autoListOpen={autoListOpen}
        setAutoListOpen={setAutoListOpen}
        setFiltersOpen={setFiltersOpen}
        sessionShort={sessionShort}
        autoAdvOpen={autoAdvOpen}
        setAutoAdvOpen={setAutoAdvOpen}
        autoCustomLines={autoCustomLines}
        autoAdv={autoAdv}
        setAutoAdv={setAutoAdv}
        autoPolicyText={autoPolicyText}
        setAutoCat={setAutoCat}
        days={days}
        timeCfg={timeCfg}
        selectStyle={selectStyle}
        mergeCats={mergeCats}
        mergeModes={mergeModes}
        setMergeMode={setMergeMode}
        mergeLockedFor={mergeLockedFor}
        policy={policy}
        autoOptionsInvalid={autoOptionsInvalid}
        runAutoFill={runAutoFill}
        autoCancelRef={autoCancelRef}
      />

      <DetailModal detailInfo={detailInfo} onClose={() => setDetail(null)} />

      {confirmClearPins && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mp-clear-pins-title"
          onClick={e => { if (e.target === e.currentTarget) setConfirmClearPins(false) }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10030,
            background: 'rgba(10, 22, 16, 0.48)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            fontFamily: "'Inter', sans-serif",
          }}
        >
          <div
            style={{
              width: 'min(420px, 100%)',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 14,
              boxShadow: '0 20px 50px rgba(10, 22, 16, 0.28)',
              padding: '18px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h2 id="mp-clear-pins-title" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>
              Clear all pinned classes?
            </h2>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--muted)' }}>
              This will unpin all <strong style={{ color: 'var(--ink)' }}>{lockedCount}</strong> pinned class{lockedCount === 1 ? '' : 'es'} in this plan. You can still undo right after with <strong style={{ color: 'var(--ink)' }}>Ctrl+Z</strong>.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setConfirmClearPins(false)}
                style={{ ...btnBase, padding: '7px 12px', fontSize: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}
              >
                Keep pins
              </button>
              <button
                type="button"
                onClick={handleClearAllPins}
                style={{ ...btnBase, padding: '7px 13px', fontSize: 12, border: '1px solid #dc2626', background: '#dc2626', color: '#fff' }}
              >
                Yes, clear all ({lockedCount})
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmLeaveOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="mp-leave-title"
          onClick={e => { if (e.target === e.currentTarget) setConfirmLeaveOpen(false) }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10035,
            background: 'rgba(10, 22, 16, 0.48)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            fontFamily: "'Inter', sans-serif",
          }}
        >
          <div
            style={{
              width: 'min(420px, 100%)',
              background: 'var(--surface)',
              border: '1px solid var(--border)',
              borderRadius: 14,
              boxShadow: '0 20px 50px rgba(10, 22, 16, 0.28)',
              padding: '18px 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h2 id="mp-leave-title" style={{ margin: 0, fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>
              Leave Manual Placement?
            </h2>
            <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--muted)' }}>
              You made changes in this session ({lockedCount} pinned class{lockedCount === 1 ? '' : 'es'}). Your progress will be saved when you go back, or you can stay and continue editing.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                style={{ ...btnBase, padding: '7px 13px', fontSize: 12, border: '1px solid var(--meadow)', background: 'var(--meadow)', color: '#fff' }}
              >
                Continue editing
              </button>
              <button
                type="button"
                onClick={confirmLeaveManual}
                style={{ ...btnBase, padding: '7px 13px', fontSize: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)' }}
              >
                Save &amp; Go Back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  return createPortal(content, document.body)
}