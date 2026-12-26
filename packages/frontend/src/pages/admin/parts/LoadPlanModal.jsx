import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  getLoadPlan,
  saveLoadPlan,
  suggestLoadPlan,
  deleteLoadPlan,
} from '../../../services/api'
import ReadinessInfoBadge from '../../../components/common/ReadinessInfoBadge'
import { buildSpecLookup, computeLocalState } from './loadPlan/loadPlanLogic'
import CourseAssignView from './loadPlan/CourseAssignView'
import FacultyBoardView from './loadPlan/FacultyBoardView'

const LOAD_PLAN_CSS = `
dialog.lp-dialog {
  position: relative;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  color: var(--ink);
  width: min(1240px, calc(100dvw - 28px));
  height: min(90dvh, 880px);
  max-width: calc(100dvw - 28px);
  max-height: 92dvh;
  margin: auto;
  box-shadow: 0 24px 64px rgba(10, 28, 18, 0.28);
  font-family: 'Inter', sans-serif;
  overflow: hidden;
}

dialog.lp-dialog[open] {
  display: flex;
  flex-direction: column;
}

dialog.lp-dialog:modal {
  overscroll-behavior: contain;
}

dialog.lp-dialog::backdrop {
  background: var(--backdrop, rgba(10, 22, 16, 0.56));
  backdrop-filter: blur(4px);
  overflow: hidden;
  overscroll-behavior: contain;
}

@media (max-width: 640px) {
  dialog.lp-dialog {
    width: 100dvw;
    height: 100dvh;
    max-width: 100dvw;
    max-height: 100dvh;
    border-radius: 0;
    border: none;
  }
}

.lp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  flex-shrink: 0;
}

.lp-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.lp-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 800;
  color: var(--ink);
  letter-spacing: -0.02em;
}

.lp-pill {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg);
  color: var(--muted);
  border: 1px solid var(--border);
  white-space: nowrap;
}

.lp-pill.green {
  background: var(--meadow-soft);
  color: var(--meadow-text);
  border-color: var(--meadow-border);
}

.lp-pill.amber {
  background: rgba(245, 158, 11, 0.14);
  color: #b45309;
  border-color: rgba(245, 158, 11, 0.34);
}

.lp-pill.red {
  background: rgba(220, 38, 38, 0.1);
  color: #b91c1c;
  border-color: rgba(220, 38, 38, 0.28);
}

.lp-pill-btn {
  cursor: pointer;
  font-family: 'Inter', sans-serif;
  transition: filter 0.12s ease;
}

.lp-pill-btn:hover {
  filter: brightness(0.95);
}

.lp-head-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.lp-view-tabs {
  display: inline-flex;
  align-items: center;
  background: var(--bg);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 2px;
  gap: 2px;
}

.lp-view-tab {
  padding: 4px 10px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
  white-space: nowrap;
}

.lp-view-tab[aria-selected="true"] {
  background: var(--surface);
  color: var(--meadow-text);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.lp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
  white-space: nowrap;
}

.lp-confirm-backdrop {
  position: absolute;
  inset: 0;
  z-index: 60;
  background: rgba(10, 22, 16, 0.48);
  backdrop-filter: blur(2px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.lp-confirm-card {
  width: min(420px, 100%);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: 0 20px 50px rgba(10, 22, 16, 0.28);
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.lp-confirm-title {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  color: var(--ink);
}

.lp-confirm-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--muted);
}

.lp-confirm-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
  flex-wrap: wrap;
}

.lp-btn:hover:not(:disabled) {
  background: var(--bg);
}

.lp-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.lp-btn.primary {
  background: var(--meadow);
  border-color: var(--meadow);
  color: #fff;
}

.lp-btn.primary:hover:not(:disabled) {
  filter: brightness(0.94);
  background: var(--meadow);
}

.lp-btn.soft {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

.lp-btn.soft:hover:not(:disabled) {
  filter: brightness(0.96);
}

.lp-btn.danger {
  background: rgba(220, 38, 38, 0.08);
  border-color: rgba(220, 38, 38, 0.3);
  color: #dc2626;
}

.lp-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 7px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--bg);
  flex-shrink: 0;
}

.lp-goal-text {
  font-size: 12px;
  color: var(--muted);
  font-weight: 500;
}

.lp-goal-text strong {
  color: var(--ink);
  font-weight: 700;
}

.lp-subbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.lp-chip-group {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.lp-chip {
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}

.lp-chip.active {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

.lp-discard-bar {
  display: none;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 9px 16px;
  background: rgba(245, 158, 11, 0.12);
  border-bottom: 1px solid rgba(245, 158, 11, 0.32);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  flex-shrink: 0;
}

.lp-discard-bar.visible {
  display: flex;
}

.lp-issues-drawer {
  flex-shrink: 0;
  max-height: 170px;
  overflow-y: auto;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lp-issue-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--bg);
  line-height: 1.4;
}

.lp-issue-row.error {
  border-color: rgba(220, 38, 38, 0.35);
  background: rgba(220, 38, 38, 0.06);
  color: #b91c1c;
}

.lp-issue-row.warning {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.08);
  color: #92400e;
}

.lp-workspace {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  background: var(--surface);
}

/* Shared load bar + board card styles used by FacultyBoardView */
.lp-bar-track {
  position: relative;
  height: 7px;
  border-radius: 999px;
  background: var(--bg);
  border: 1px solid var(--border);
  overflow: hidden;
  display: flex;
}

.lp-seg-deload { background: #64748b; height: 100%; }
.lp-seg-regular { background: var(--meadow); height: 100%; }
.lp-seg-allow { background: #f59e0b; height: 100%; }
.lp-seg-outside { background: #dc2626; height: 100%; }

.lp-bar-legend {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--muted);
  font-weight: 600;
  flex-wrap: wrap;
}

.lp-tag {
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--muted);
}

.lp-tag.green {
  background: rgba(22, 163, 74, 0.11);
  border-color: rgba(22, 163, 74, 0.28);
  color: #15803d;
}

.lp-tag.meadow {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

.lp-tag.amber {
  background: rgba(245, 158, 11, 0.13);
  border-color: rgba(245, 158, 11, 0.34);
  color: #b45309;
}

.lp-tag.red {
  background: rgba(220, 38, 38, 0.11);
  border-color: rgba(220, 38, 38, 0.3);
  color: #dc2626;
}

.lp-faculty-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}

.lp-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 11px;
  padding: 12px 13px;
  display: flex;
  flex-direction: column;
  gap: 9px;
  transition: border-color 0.14s ease, box-shadow 0.14s ease;
}

.lp-card.has-error {
  border-color: rgba(220, 38, 38, 0.45);
}

.lp-card.drop-hover {
  border-color: var(--meadow);
  box-shadow: 0 0 0 2px var(--meadow-soft);
}

.lp-card-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.lp-fac-name {
  font-size: 13px;
  font-weight: 800;
  color: var(--ink);
  line-height: 1.25;
}

.lp-fac-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-top: 3px;
}

.lp-sec-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.lp-sec-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  cursor: grab;
}

.lp-sec-row.dragging {
  opacity: 0.45;
  cursor: grabbing;
}

.lp-grip {
  color: var(--muted);
  font-size: 12px;
  line-height: 1;
  flex-shrink: 0;
  -webkit-user-select: none;
  user-select: none;
}

.lp-sec-main {
  min-width: 0;
  flex: 1;
}

.lp-sec-code {
  font-size: 12px;
  font-weight: 800;
  color: var(--ink);
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.lp-sec-title {
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 1px;
}

.lp-sec-controls {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.lp-pin-btn, .lp-move-btn, .lp-x-btn {
  padding: 3px 7px;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  font-size: 10.5px;
  font-weight: 700;
  cursor: pointer;
}

.lp-pin-btn.pinned {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

.lp-move-btn:hover {
  border-color: var(--meadow);
  color: var(--meadow-text);
}

.lp-x-btn:hover {
  border-color: rgba(220, 38, 38, 0.35);
  color: #dc2626;
}

.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
`

function ensureStyles() {
  if (typeof document === 'undefined') return
  let el = document.getElementById('load-plan-modal-style')
  if (!el) {
    el = document.createElement('style')
    el.id = 'load-plan-modal-style'
    document.head.appendChild(el)
  }
  if (el.textContent !== LOAD_PLAN_CSS) el.textContent = LOAD_PLAN_CSS
}

export default function LoadPlanModal({ open, semester, onClose, onSaved, toast, api = null, programLabel = '' }) {
  ensureStyles()
  const lpGet = api?.getLoadPlan || getLoadPlan
  const lpSave = api?.saveLoadPlan || saveLoadPlan
  const lpSuggest = api?.suggestLoadPlan || suggestLoadPlan
  const lpDelete = api?.deleteLoadPlan || deleteLoadPlan
  const dialogRef = useRef(null)
  const discardBtnRef = useRef(null)
  const pressedOutsideRef = useRef(false)
  const titleId = useId()
  const discardMsgId = useId()

  const [loading, setLoading] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  const [sections, setSections] = useState([])
  const [faculty, setFaculty] = useState([])
  const [gridCapacity, setGridCapacity] = useState(null)
  const [entries, setEntries] = useState({})
  const [targetPreps, setTargetPreps] = useState(2)
  const [dirty, setDirty] = useState(false)
  const [showDiscardGuard, setShowDiscardGuard] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [showIssues, setShowIssues] = useState(false)

  const [viewMode, setViewMode] = useState('course') // 'course' | 'board'
  const [focusSectionId, setFocusSectionId] = useState(null)
  const [liveMsg, setLiveMsg] = useState('')

  // Guard against browser reload / tab close and browser Back button while editing with unsaved changes
  const lpGuardPushedRef = useRef(false)
  const lpSkipPopRef = useRef(false)
  const lpDirtyRef = useRef(false)
  useEffect(() => { lpDirtyRef.current = Boolean(open && dirty) }, [open, dirty])

  useEffect(() => {
    if (!open || !dirty) return undefined
    const onBeforeUnload = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [open, dirty])

  useEffect(() => {
    if (open && dirty && !lpGuardPushedRef.current) {
      window.history.pushState({ loadPlanModalGuard: true }, '')
      lpGuardPushedRef.current = true
    } else if ((!open || !dirty) && lpGuardPushedRef.current) {
      lpSkipPopRef.current = true
      window.history.back()
      lpGuardPushedRef.current = false
    }
  }, [open, dirty])

  useEffect(() => {
    const onPopState = () => {
      if (lpSkipPopRef.current) { lpSkipPopRef.current = false; return }
      if (!lpGuardPushedRef.current) return
      lpGuardPushedRef.current = false
      if (lpDirtyRef.current) {
        window.history.pushState({ loadPlanModalGuard: true }, '')
        lpGuardPushedRef.current = true
        setShowDiscardGuard(true)
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => {
      window.removeEventListener('popstate', onPopState)
      if (lpGuardPushedRef.current) {
        lpSkipPopRef.current = true
        window.history.back()
        lpGuardPushedRef.current = false
      }
    }
  }, [])

  const loadData = useCallback(async () => {
    setLoading(true)
    setErrorMsg('')
    try {
      const data = await lpGet(semester)
      setSections(data.sections || [])
      setFaculty(data.faculty || [])
      setGridCapacity(data.gridCapacity || null)
      setEntries(data.plan?.entries || {})
      setTargetPreps(Number(data.plan?.target_preps || 2))
      setDirty(false)
      setShowDiscardGuard(false)
      setConfirmClear(false)
      setFocusSectionId(null)
      setShowIssues(false)
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Failed to load plan data.')
    } finally {
      setLoading(false)
    }
  }, [semester, lpGet])

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (open) {
      if (!dlg.open) dlg.showModal()
      loadData()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [open, loadData])

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return

    const onCancel = (e) => {
      if (dirty) {
        e.preventDefault()
        setShowDiscardGuard(true)
        requestAnimationFrame(() => discardBtnRef.current?.focus())
      }
    }

    const onCloseEvent = () => {
      dlg.returnValue = ''
      setShowDiscardGuard(false)
      setConfirmClear(false)
      if (open) onClose?.()
    }

    const isOutside = (e) => {
      const r = dlg.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }

    const hasNativeClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype
    const onPointerDown = (e) => {
      pressedOutsideRef.current = !dirty && isOutside(e)
    }
    const onPointerUp = (e) => {
      if (!dirty && pressedOutsideRef.current && isOutside(e)) {
        dlg.close()
      }
      pressedOutsideRef.current = false
    }

    dlg.addEventListener('cancel', onCancel)
    dlg.addEventListener('close', onCloseEvent)
    if (!hasNativeClosedBy) {
      dlg.addEventListener('pointerdown', onPointerDown)
      dlg.addEventListener('pointerup', onPointerUp)
    }
    return () => {
      dlg.removeEventListener('cancel', onCancel)
      dlg.removeEventListener('close', onCloseEvent)
      if (!hasNativeClosedBy) {
        dlg.removeEventListener('pointerdown', onPointerDown)
        dlg.removeEventListener('pointerup', onPointerUp)
      }
    }
  }, [dirty, open, onClose])

  const requestClose = () => {
    if (dirty) {
      setShowDiscardGuard(true)
      requestAnimationFrame(() => discardBtnRef.current?.focus())
      return
    }
    dialogRef.current?.close()
  }

  const discardAndClose = () => {
    setDirty(false)
    setShowDiscardGuard(false)
    dialogRef.current?.close()
  }

  const {
    summary,
    issues,
    majorTotal,
    majorPlanned,
    majorUnassigned,
  } = useMemo(
    () => computeLocalState(sections, faculty, entries, targetPreps, gridCapacity),
    [sections, faculty, entries, targetPreps, gridCapacity],
  )

  const summaryByName = useMemo(() => new Map(summary.map(r => [r.name, r])), [summary])
  const specLookup = useMemo(() => buildSpecLookup(faculty), [faculty])
  const outsideCapacity = Number(gridCapacity?.weekly_outside_hours ?? 30)

  const assignSections = useCallback((ids, facName) => {
    if (!Array.isArray(ids) || !ids.length || !facName) return
    setEntries(prev => {
      const next = { ...prev }
      for (const sid of ids) {
        next[sid] = { faculty: facName, mode: 'locked' }
      }
      return next
    })
    setDirty(true)
    setShowDiscardGuard(false)
    setLiveMsg(`Assigned ${ids.length} section${ids.length === 1 ? '' : 's'} to ${facName}`)
  }, [])

  const unassignSection = useCallback((sid) => {
    setEntries(prev => {
      if (!prev[sid]) return prev
      const next = { ...prev }
      delete next[sid]
      return next
    })
    setDirty(true)
    setShowDiscardGuard(false)
    setLiveMsg('Released section back to automatic solver assignment')
  }, [])

  const togglePin = useCallback((sid) => {
    setEntries(prev => {
      const cur = prev[sid]
      if (!cur?.faculty) return prev
      const nextMode = cur.mode === 'locked' ? 'suggested' : 'locked'
      return { ...prev, [sid]: { ...cur, mode: nextMode } }
    })
    setDirty(true)
  }, [])

  const handleMoveRequest = useCallback((sid) => {
    setFocusSectionId(sid)
    setViewMode('course')
  }, [])

  const handleSuggest = async () => {
    setSuggesting(true)
    setErrorMsg('')
    try {
      const res = await lpSuggest({
        semester,
        target_preps: targetPreps,
        entries,
      })
      setEntries(res.entries || {})
      setDirty(true)
      setLiveMsg('Auto-filled remaining sections')
      toast?.('Auto-filled open sections — review and click Save Plan to keep.', 'success', 3600)
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Failed to auto-fill load plan.')
    } finally {
      setSuggesting(false)
    }
  }

  const handleSave = async (closeAfter = false) => {
    setSaving(true)
    setErrorMsg('')
    try {
      const res = await lpSave({
        semester,
        target_preps: targetPreps,
        entries,
      })
      setDirty(false)
      setShowDiscardGuard(false)
      onSaved?.({
        entries: res.plan?.entries || entries,
        target_preps: targetPreps,
        plannedCount: majorPlanned,
        totalSections: majorTotal,
        issues: res.issues || issues,
      })
      toast?.('Faculty load plan saved.', 'success', 3200)
      if (closeAfter) onClose?.()
      return true
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Failed to save load plan.')
      return false
    } finally {
      setSaving(false)
    }
  }

  const handleClearAll = async () => {
    setSaving(true)
    setErrorMsg('')
    try {
      await lpDelete(semester)
      setEntries({})
      setDirty(false)
      setConfirmClear(false)
      setShowDiscardGuard(false)
      onSaved?.({
        entries: {},
        target_preps: targetPreps,
        plannedCount: 0,
        totalSections: majorTotal,
        issues: [],
      })
      toast?.('Load plan cleared.', 'info', 3000)
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || err?.message || 'Failed to clear load plan.')
    } finally {
      setSaving(false)
    }
  }

  const errorIssues = useMemo(() => issues.filter(i => i.severity === 'error'), [issues])
  const warnIssues = useMemo(() => issues.filter(i => i.severity === 'warning'), [issues])
  const actionableIssues = useMemo(() => [...errorIssues, ...warnIssues], [errorIssues, warnIssues])
  const archivedIssues = useMemo(() => issues.filter(i => i.kind === 'unknown_faculty'), [issues])
  const archivedFacNames = useMemo(() => [...new Set(archivedIssues.map(i => i.faculty).filter(Boolean))], [archivedIssues])
  const issueFacultySet = useMemo(() => new Set(actionableIssues.filter(i => i.faculty).map(i => i.faculty)), [actionableIssues])

  const clearArchivedAssignments = useCallback(() => {
    if (!archivedIssues.length) return
    const secIds = new Set(archivedIssues.map(i => i.section).filter(Boolean))
    setEntries(prev => {
      const next = { ...prev }
      for (const sid of secIds) {
        delete next[sid]
      }
      return next
    })
    setDirty(true)
    setShowDiscardGuard(false)
    const msg = `Unassigned ${secIds.size} section${secIds.size === 1 ? '' : 's'} from archived faculty — reassign or click Auto-Fill, then Save Plan.`
    setLiveMsg(msg)
    toast?.(msg, 'info', 4000)
  }, [archivedIssues, toast])

  const handleTabKeyDown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      setFocusSectionId(null)
      setViewMode(prev => (prev === 'course' ? 'board' : 'course'))
    }
  }

  const allMajorDone = majorTotal > 0 && majorUnassigned === 0

  return (
    <dialog
      ref={dialogRef}
      className="lp-dialog"
      aria-labelledby={titleId}
      closedby={dirty ? 'none' : 'any'}
    >
      <div className="visually-hidden" aria-live="polite">{liveMsg}</div>

      {/* Compact single-row header */}
      <div className="lp-head">
        <div className="lp-head-left">
          <h1 id={titleId} className="lp-title">
            {programLabel ? `${programLabel} Load Plan` : 'Faculty Load Plan'}
          </h1>
          {semester && <span className="lp-pill green">{semester}</span>}
          <span className={`lp-pill${allMajorDone ? ' green' : ''}`}>
            {majorPlanned} / {majorTotal} sections
          </span>
          {dirty && <span className="lp-pill amber">Unsaved</span>}
          {actionableIssues.length > 0 && (
            <button
              type="button"
              className={`lp-pill lp-pill-btn ${errorIssues.length > 0 ? 'red' : 'amber'}`}
              onClick={() => setShowIssues(v => !v)}
              aria-expanded={showIssues}
            >
              {errorIssues.length > 0
                ? `${errorIssues.length} error${errorIssues.length === 1 ? '' : 's'}`
                : `${warnIssues.length} notice${warnIssues.length === 1 ? '' : 's'}`}
              {showIssues ? ' ▴' : ' ▾'}
            </button>
          )}
        </div>

        <div className="lp-head-right">
          <div
            className="lp-view-tabs"
            role="tablist"
            aria-label="Load planning view"
            onKeyDown={handleTabKeyDown}
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'course'}
              className="lp-view-tab"
              onClick={() => { setFocusSectionId(null); setViewMode('course') }}
            >
              By Course
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'board'}
              className="lp-view-tab"
              onClick={() => { setFocusSectionId(null); setViewMode('board') }}
            >
              By Faculty
            </button>
          </div>

          <button
            type="button"
            className="lp-btn soft"
            onClick={handleSuggest}
            disabled={loading || suggesting || saving || sections.length === 0}
          >
            {suggesting ? 'Auto-Filling…' : 'Auto-Fill'}
          </button>
          <button
            type="button"
            className="lp-btn primary"
            onClick={() => handleSave(false)}
            disabled={loading || suggesting || saving || !dirty}
          >
            {saving ? 'Saving…' : 'Save Plan'}
          </button>
          <button
            type="button"
            className="lp-btn"
            onClick={() => setConfirmClear(true)}
            disabled={loading || suggesting || saving || Object.keys(entries).length === 0}
          >
            Clear
          </button>
          <button type="button" className="lp-btn" onClick={requestClose} aria-label="Close load plan">
            Close
          </button>
        </div>
      </div>

      {/* Slim goal + target-courses sub-bar */}
      <div className="lp-subbar">
        <span className="lp-goal-text">
          {viewMode === 'course' ? (
            <>Pick a course on the left, then click <strong>Assign</strong> on a faculty member to place each section one by one.</>
          ) : (
            <>Review each faculty member&apos;s load. Drag sections between cards or click <strong>Move</strong> to reassign.</>
          )}
        </span>
        <div className="lp-subbar-right">
          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>Target:</span>
          <div className="lp-chip-group" role="group" aria-label="Target distinct courses per faculty">
            {[1, 2, 3].map(n => (
              <button
                key={n}
                type="button"
                className={`lp-chip${targetPreps === n ? ' active' : ''}`}
                onClick={() => { setTargetPreps(n); setDirty(true) }}
              >
                {n === 1 ? '1 course' : `1–${n} courses`}
              </button>
            ))}
          </div>
          <ReadinessInfoBadge
            title="Faculty Load Rules"
            label="Load plan rules"
            items={[
              { label: 'One section at a time', text: 'Select a course and click Assign on the best-fit instructor — the active section advances automatically so you can distribute sections quickly.' },
              { label: 'Full-Time prep tiers', text: 'Regular caps scale with unique course preparations (configured in Settings, default 24u / 21u / 18u minus deloading).' },
              { label: 'Outside-window rule', text: 'Excess units above the inside allowance (configured in Settings, default 6u) require slots outside standard working hours.' },
              { label: 'Part-Time cap', text: 'Regular cap + buffer ceiling (configured in Settings, default 15u + 3u = 18u max).' },
            ]}
            note="You can also click Auto-Fill to pre-assign open sections, then adjust individual sections."
          />
        </div>
      </div>

      {/* Dedicated warning banner for sections assigned to archived/removed faculty */}
      {!loading && archivedIssues.length > 0 && (
        <div
          role="alert"
          style={{
            flexShrink: 0,
            padding: '9px 16px',
            borderBottom: '1px solid rgba(220, 38, 38, 0.28)',
            background: 'rgba(220, 38, 38, 0.07)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            fontSize: 12,
            color: '#991b1b',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span
              style={{
                width: 20,
                height: 20,
                borderRadius: 999,
                background: 'rgba(220, 38, 38, 0.16)',
                color: '#dc2626',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 900,
                fontSize: 12,
                flexShrink: 0,
              }}
              aria-hidden="true"
            >
              !
            </span>
            <span>
              <strong>
                {archivedIssues.length} section{archivedIssues.length === 1 ? '' : 's'} assigned to archived faculty
              </strong>
              {archivedFacNames.length > 0 ? ` (${archivedFacNames.slice(0, 3).join(', ')}${archivedFacNames.length > 3 ? ` +${archivedFacNames.length - 3} more` : ''})` : ''}
              . Archived instructors cannot be scheduled — reassign them or unassign all below.
            </span>
          </div>
          <button
            type="button"
            className="lp-btn danger"
            onClick={clearArchivedAssignments}
          >
            Unassign all ({archivedIssues.length})
          </button>
        </div>
      )}

      {/* Error banner */}
      {errorMsg && (
        <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          <div className="lp-issue-row error" role="alert">
            <strong>Error:</strong> <span>{errorMsg}</span>
          </div>
        </div>
      )}

      {/* Collapsible actionable issues drawer (only when toggled) */}
      {showIssues && actionableIssues.length > 0 && (
        <div className="lp-issues-drawer">
          {actionableIssues.map((iss, idx) => (
            <div key={`${iss.kind}-${idx}`} className={`lp-issue-row ${iss.severity}`}>
              <strong style={{ textTransform: 'uppercase', fontSize: 10, flexShrink: 0, marginTop: 1 }}>
                {iss.severity === 'error' ? 'Error' : 'Notice'}
              </strong>
              <span>{iss.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Full-height workspace (no outer scrollbar) */}
      <div className="lp-workspace">
        {loading ? (
          <div style={{ margin: 'auto', color: 'var(--muted)', fontSize: 13.5, fontWeight: 600 }}>
            Loading department sections and faculty…
          </div>
        ) : viewMode === 'course' ? (
          <CourseAssignView
            sections={sections}
            faculty={faculty}
            entries={entries}
            summaryByName={summaryByName}
            specLookup={specLookup}
            targetPreps={targetPreps}
            outsideCapacity={outsideCapacity}
            onAssign={assignSections}
            onUnassign={unassignSection}
            focusSectionId={focusSectionId}
          />
        ) : (
          <FacultyBoardView
            summary={summary}
            sections={sections}
            entries={entries}
            specLookup={specLookup}
            issueFacultySet={issueFacultySet}
            onAssign={assignSections}
            onUnassign={unassignSection}
            onTogglePin={togglePin}
            onMoveRequest={handleMoveRequest}
          />
        )}
      </div>

      {/* Confirmation modal: Clear Load Plan */}
      {confirmClear && (
        <div
          className="lp-confirm-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lp-confirm-clear-title"
          onClick={e => { if (e.target === e.currentTarget && !saving) setConfirmClear(false) }}
        >
          <div className="lp-confirm-card">
            <h2 id="lp-confirm-clear-title" className="lp-confirm-title">
              Clear all load plan assignments?
            </h2>
            <p className="lp-confirm-text">
              This will remove all <strong>{Object.keys(entries).length}</strong> faculty assignment{Object.keys(entries).length === 1 ? '' : 's'}
              {semester ? ` for ${semester}` : ''} and delete the saved plan.
            </p>
            <div className="lp-confirm-actions">
              <button
                type="button"
                className="lp-btn"
                onClick={() => setConfirmClear(false)}
                disabled={saving}
              >
                Keep Plan
              </button>
              <button
                type="button"
                className="lp-btn danger"
                onClick={handleClearAll}
                disabled={saving}
                style={{ background: '#dc2626', borderColor: '#dc2626', color: '#fff' }}
              >
                {saving ? 'Clearing…' : 'Yes, Clear Plan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation modal: Unsaved Changes on Close */}
      {showDiscardGuard && (
        <div
          className="lp-confirm-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="lp-discard-title"
          aria-describedby={discardMsgId}
          onClick={e => { if (e.target === e.currentTarget && !saving) setShowDiscardGuard(false) }}
        >
          <div className="lp-confirm-card">
            <h2 id="lp-discard-title" className="lp-confirm-title">
              Unsaved changes
            </h2>
            <p id={discardMsgId} className="lp-confirm-text">
              You have unsaved load-plan edits. Save your changes before closing, or discard them?
            </p>
            <div className="lp-confirm-actions">
              <button
                type="button"
                className="lp-btn"
                onClick={() => setShowDiscardGuard(false)}
                disabled={saving}
              >
                Continue editing
              </button>
              <button
                ref={discardBtnRef}
                type="button"
                className="lp-btn danger"
                onClick={discardAndClose}
                disabled={saving}
              >
                Discard &amp; Close
              </button>
              <button
                type="button"
                className="lp-btn primary"
                onClick={() => handleSave(true)}
                disabled={saving}
              >
                {saving ? 'Saving…' : 'Save & Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  )
}
