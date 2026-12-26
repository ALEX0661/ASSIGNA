import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie, Legend } from 'recharts'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import {
  coordCheckTurn, coordGenerate, coordCancelSolve,
  coordSaveSchedule, coordListSchedules, coordDeleteSchedule,
  coordRenameSchedule, coordDuplicateSchedule, coordSubmitSchedule, coordUnsubmitSchedule,
  coordGetRooms, coordGetSelectedRooms, coordSelectRooms, coordGetCourses,
  coordGetFaculty, coordGetFacultyCommitments, coordGetSelectedFaculty,
  coordGetSettings, coordGetSubmittedSchedule, getCoordSchedulePhases,
  coordGetManualRequirements, coordGetManualRecommendations,
  getSchedulingPolicy, coordGetFailure, coordGetAttemptEvents,
} from '../../../services/api'
import { useTour } from '../../../hooks/useTour.jsx'
import { useCoordSolverStore } from '../../../store/scheduleStore'
import ScheduleGeneratorLoader from '../../admin/ScheduleGeneratorLoader'
import ManualPlacementModal, { MANUAL_TOUR_STEPS } from '../../../components/manual-placement/ManualPlacementModal'
import SolveFailureModal from '../../../components/solver/SolveFailureModal'
import PerRunRulesModal, { describeOverride } from '../../../components/solver/PerRunRulesModal'
import ManualPlansPanel from '../../../components/manual-placement/ManualPlansPanel'
import {
  listPlans, createPlan, updatePlan, renamePlan, deletePlan, defaultPlanName,
  listSavepoints, createSavepoint, deleteSavepoint,
} from '../../../utils/manualPlans'
import * as planSync from '../../../utils/manualPlansSync'
import TimeGrid from '../../../components/schedule-view/TimeGrid'
import { buildConflictMap, isOnlineRoom, joinAdjacentHalves } from '../../../components/schedule-view/svHelpers'
import roomsIcon from '../../../assets/ROOMS.png'
import { ALL_DAYS, CATEGORY_KEYS, CATEGORY_META, describeCategory, fmtHourSlot, timeWindow } from '../../../components/admin/policyHelpers'
import { getLunchWindow, setActiveSchedulingPolicy } from '../../../utils/workloadRules'
import ReadinessInfoBadge from '../../../components/common/ReadinessInfoBadge'
import { summarizeReadinessCheck, summarizeRecommendation } from '../../../utils/readinessSummary'

/* ─────────────────────────── CONSTANTS & SETTINGS ─────────────────────────── */

export const G = {
  meadow: 'var(--meadow, var(--meadow))', meadowDeep: 'var(--meadow-deep)', meadowMid: 'var(--meadow-mid)',
  meadowSoft: 'var(--meadow-soft)', meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)', inkMid: 'var(--ink2)', muted: 'var(--muted, #4B7060)', muted2: 'var(--muted2, #6B8C7A)',
  border: 'var(--border)', borderLight: 'var(--hover)', bg: 'var(--bg, #F2F7F4)',
  surface: 'var(--surface, #FFFFFF)', hover: 'var(--hover)', amber: '#F59E0B',
  amberSoft: 'rgba(245, 158, 11, 0.1)', amberBorder: 'rgba(245, 158, 11, 0.25)',
  blue: '#38BDF8', blueSoft: 'rgba(59, 130, 246, 0.1)', blueBorder: 'rgba(59, 130, 246, 0.25)',
  red: '#EF4444', redSoft: 'rgba(239, 68, 68, 0.1)', redBorder: 'rgba(220, 38, 38, 0.25)',
}

export const PHASES = [
  { key: 'NSTP',       label: 'NSTP',         short: 'NSTP' },
  { key: 'GEC_MAT',    label: 'GEC / MAT',    short: 'GEC'  },
  { key: 'MAJORS_Y4',  label: 'Year 4',       short: 'Y4'   },
  { key: 'MAJORS_Y3',  label: 'Year 3',       short: 'Y3'   },
  { key: 'MAJORS_Y2',  label: 'Year 2',       short: 'Y2'   },
  { key: 'MAJORS_Y1',  label: 'Year 1',       short: 'Y1'   },
  { key: 'PE',         label: 'PE / PATHFIT', short: 'PE'   },
]
export const PHASE_BY_KEY = Object.fromEntries(PHASES.map(p => [p.key, p]))
export const DEFAULT_PHASE_KEYS = PHASES.map(p => p.key)

export const VERDICT_META = {
  feasible:        { color: 'var(--meadow-text)', bg: G.meadowSoft, border: G.meadowBorder, label: 'Feasible',           icon: '✓' },
  likely_feasible: { color: '#38BDF8',    bg: 'rgba(59, 130, 246, 0.1)',    border: 'rgba(59, 130, 246, 0.25)',      label: 'Likely Feasible',    icon: '~' },
  tight:           { color: '#F59E0B',    bg: 'rgba(245, 158, 11, 0.1)',    border: 'rgba(245, 158, 11, 0.25)',      label: 'Feasible but Tight', icon: '⚠' },
  at_risk:         { color: '#EF4444',    bg: 'rgba(239, 68, 68, 0.1)',    border: 'rgba(220, 38, 38, 0.25)',      label: 'At Risk',            icon: '!' },
  infeasible:      { color: '#FCA5A5',    bg: 'rgba(239, 68, 68, 0.05)',    border: 'rgba(220, 38, 38, 0.25)',      label: 'Likely Infeasible',  icon: '✕' },
}

export const CHECK_META = {
  pass: { color: 'var(--meadow-text)', bg: G.meadowSoft, border: G.meadowBorder, dot: G.meadow,  label: 'Pass' },
  warn: { color: '#F59E0B',    bg: 'rgba(245, 158, 11, 0.05)',    border: 'rgba(245, 158, 11, 0.25)',      dot: '#F59E0B', label: 'Warn' },
  fail: { color: '#EF4444',    bg: 'rgba(239, 68, 68, 0.1)',    border: 'rgba(220, 38, 38, 0.25)',      dot: '#EF4444', label: 'Fail' },
  info: { color: G.blue,       bg: G.blueSoft,   border: G.blueBorder,   dot: G.blue,    label: 'Info' },
}

// ── Room usage from previously-approved coordinator schedules ──────────────
// Parses a saved event's "period" string ("7:00 AM - 8:30 AM") into a
// duration in hours. Returns 0 for anything that doesn't match, so a bad
// record just doesn't count instead of blowing up the summary.
export function _periodHours(period) {
  if (!period || typeof period !== 'string') return 0
  const parts = period.split(' - ')
  if (parts.length !== 2) return 0
  const toHours = str => {
    const m = str.trim().match(/^(\d{1,2}):(\d{2})\s*([AP]M)$/i)
    if (!m) return null
    let h = parseInt(m[1], 10)
    const min = parseInt(m[2], 10)
    const ampm = m[3].toUpperCase()
    if (ampm === 'PM' && h !== 12) h += 12
    if (ampm === 'AM' && h === 12) h = 0
    return h + min / 60
  }
  const start = toHours(parts[0])
  const end = toHours(parts[1])
  if (start == null || end == null || end <= start) return 0
  return end - start
}

// Total hours each room is already booked for, from a list of events —
// used both to badge room chips ("this room's filling up") and to keep the
// readiness check from double-counting hours other programs already claimed.
export function summarizeRoomHours(events) {
  const byRoom = {}
  for (const ev of (events || [])) {
    const room = ev.room
    if (!room || room === 'TBA') continue
    byRoom[room] = (byRoom[room] || 0) + _periodHours(ev.period)
  }
  return byRoom
}

export const REC_META = {
  blocker:    { color: '#EF4444',    bg: 'rgba(239, 68, 68, 0.1)',    border: 'rgba(220, 38, 38, 0.25)' },
  warning:    { color: '#F59E0B',    bg: 'rgba(245, 158, 11, 0.05)',    border: 'rgba(245, 158, 11, 0.25)' },
  suggestion: { color: '#38BDF8',    bg: 'rgba(59, 130, 246, 0.1)',    border: 'rgba(59, 130, 246, 0.25)' },
  success:    { color: 'var(--meadow-text)', bg: G.meadowSoft, border: G.meadowBorder },
}

export const Q_META = {
  waiting:    { bg: 'var(--hover)', color: 'var(--muted2)', dot: 'var(--border)', label: 'Waiting' },
  active:     { bg: G.meadowSoft, color: 'var(--meadow-text)', dot: G.meadow, label: 'Their turn' },
  generating: { bg: 'rgba(37, 99, 235, 0.1)', color: '#60A5FA', dot: '#3B82F6', label: 'Generating' },
  submitted:  { bg: G.amberSoft, color: '#92400E', dot: G.amber, label: 'Submitted' },
  approved:   { bg: G.meadowSoft, color: 'var(--meadow-text)', dot: G.meadow, label: 'Approved' },
  skipped:    { bg: 'rgba(217, 119, 6, 0.05)', color: '#C2410C', dot: '#F97316', label: 'Skipped' },
}

export const STATUS_COLORS = {
  draft:     { bg: G.hover, color: G.muted, border: G.border, label: 'Draft' },
  submitted: { bg: G.amberSoft, color: '#92400E', border: G.amberBorder, label: 'Submitted' },
  approved:  { bg: G.meadowSoft, color: 'var(--meadow-text)', border: G.meadowBorder, label: 'Approved' },
  rejected:  { bg: 'rgba(239, 68, 68, 0.1)', color: '#FCA5A5', border: 'rgba(220, 38, 38, 0.25)', label: 'Draft' },
}

export const WIZ_STEPS = [
  { n: 1, label: 'Setup' },
  { n: 2, label: 'Readiness' },
  { n: 3, label: 'Generate' },
  { n: 4, label: 'Review & Save' },
]

/* ─────────────────────────── STYLES ─────────────────────────── */

{
  let s = document.getElementById('coord-scheduler-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'coord-scheduler-style'
    document.head.appendChild(s)
  }
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Poppins:wght@600;700;800&family=IBM+Plex+Mono:wght@500;600;700&display=swap');
    
    .sch-root { display:flex; flex-direction:column; gap:0; padding:0; background:${G.bg}; min-height:100%; font-family:'Inter',sans-serif; overflow:hidden; }
    .sch-wizard-shell { display:flex; flex-direction:column; height:100%; overflow:hidden; }

    .wiz-topbar { display:flex; align-items:center; justify-content:center; padding:0; background:transparent; border:none; flex-shrink:0; z-index:10; }
    .wiz-steps { display:flex; align-items:center; gap:4px; position:relative; background: var(--surface); padding:6px 12px; border-radius:99px; border:1px solid ${G.border}; box-shadow:0 2px 8px rgba(0,0,0,0.04); }
    .wiz-step-node { display:flex; align-items:center; gap:6px; padding:4px 12px; border-radius:99px; transition:all .2s; }
    .wiz-step-node.active { background:${G.meadowSoft}; }
    .wiz-step-node.done { cursor:pointer; }
    .wiz-step-node.done:hover { background:${G.hover}; }
    .wiz-step-circle { width:20px; height:20px; border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:10.5px; font-weight:800; flex-shrink:0; transition:all .2s; border:2px solid transparent; }
    .wiz-step-circle.done   { background:${G.meadow}; color:#fff; }
    .wiz-step-circle.active { background:${G.meadow}; color:#fff; border-color:${G.meadowBorder}; box-shadow:0 0 0 3px rgba(0,0,0,0.15); }
    .wiz-step-circle.todo   { background:${G.hover}; color:${G.muted2}; border-color:${G.border}; }
    .wiz-step-label { font-size:11.5px; font-weight:700; transition:color .2s; white-space:nowrap; }
    .wiz-step-label.active { color: var(--meadow-text); }
    .wiz-step-label.done   { color:${G.ink}; }
    .wiz-step-label.todo   { color:${G.muted}; }
    .wiz-step-div { width:16px; height:2px; background:${G.border}; border-radius:99px; flex-shrink:0; }
    .wiz-step-div.done { background:${G.meadowBorder}; }

    .wiz-body { flex:1; overflow:hidden; position:relative; }
    .wiz-slide { position:absolute; inset:0; overflow-y:auto; padding:16px 28px 40px; display:flex; flex-direction:column; gap:14px; }
    .wiz-slide-enter  { animation:wizSlideIn .32s cubic-bezier(0.16,1,0.3,1) both; }
    .wiz-slide-back   { animation:wizSlideBack .32s cubic-bezier(0.16,1,0.3,1) both; }
    @keyframes wizSlideIn  { from { opacity:0; transform:translateX(48px) scale(0.98); } to { opacity:1; transform:translateX(0) scale(1); } }
    @keyframes wizSlideBack { from { opacity:0; transform:translateX(-48px) scale(0.98); } to { opacity:1; transform:translateX(0) scale(1); } }
    .wiz-slide.no-scroll { overflow-y:hidden; }

    .wiz-mobile-stepper { display:none; }
    .wiz-mobile-step-btn {
      flex: 1 1 0; min-width: 0; min-height: 36px;
      display: inline-flex; align-items: center; justify-content: center; gap: 4px;
      padding: 4px; border-radius: 99px; border: 1px solid transparent;
      background: transparent; cursor: default; font-family: 'Inter', sans-serif;
      transition: background .16s ease, border-color .16s ease;
    }
    .wiz-mobile-step-btn.done { cursor: pointer; }
    .wiz-mobile-step-btn.done:hover { background: ${G.hover}; }
    .wiz-mobile-step-btn.active { background: ${G.meadowSoft}; border-color: ${G.meadowBorder}; }
    .wiz-mobile-step-btn:focus-visible { outline: 2px solid ${G.meadow}; outline-offset: 2px; }
    .wiz-mobile-step-div { width: 8px; height: 2px; border-radius: 99px; background: ${G.border}; flex-shrink: 0; }
    .wiz-mobile-step-div.done { background: ${G.meadowBorder}; }

    .sch-card { background: var(--surface); border-radius:12px; border:1px solid ${G.border}; box-shadow:0 2px 12px rgba(0,0,0,0.03); overflow:hidden; }
    .sch-card-header { display:flex; align-items:center; flex-wrap:wrap; gap:12px; padding:16px 20px; border-bottom:1px solid ${G.border}; }
    .sch-card-title { font-size:15px; font-weight:800; color:${G.ink}; margin:0; letter-spacing:-0.1px; }
    .sch-card-sub { font-size:11.5px; color:${G.muted}; margin-top:2px; font-weight:500; }
    .sch-card-body { padding:16px 20px; }
    .sch-step1-wrap { display:flex; flex-direction:column; height:100%; }

    /* Step 1's two-column layout (setup column + My Schedules rail) used a
       hard 340px side column that had nowhere to go on a narrower window —
       it either got squeezed illegibly thin or pushed off-screen. Below
       980px it drops to a single stacked column instead.

       On wider screens, step 1 no longer scrolls as a whole page — the
       queue/room column is short enough to just fit, and "My Schedules"
       already has its own internal scroll body, so letting the whole
       slide scroll too just meant two scrollbars fighting for attention.
       Above 980px the slide's own scroll is turned off and the grid is
       height-locked to the available space so only the My Schedules list
       scrolls. Below 980px (where content stacks and needs more room
       than the screen has anyway) the normal whole-page scroll returns. */
    .step1-grid { display:grid; grid-template-columns: 1fr 340px; gap:20px; align-items:start; }
    @media (min-width: 980px) {
      .wiz-slide.step1-slide { overflow-y:hidden; padding-bottom:16px; }
      .step1-grid { flex:1; min-height:0; align-items:stretch; grid-template-rows:minmax(0,1fr); }
    }
    @media (max-width: 980px) {
      .wiz-slide.no-scroll { overflow-y: auto; }
      .step1-grid { grid-template-columns: 1fr; }
      .sch-step1-wrap { height: auto; }
      .step1-col { flex: none; }
      #tour-my-schedules { max-height: 380px; }
    }
    .step1-col { display:flex; flex-direction:column; gap:16px; min-height:0; }
    .sch-verdict-banner { padding:14px 16px; border-radius:10px; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; margin-bottom:12px; }
    .sch-verdict-stats { display:flex; gap:18px; flex-shrink:0; flex-wrap:wrap; }
    .sch-inner-tabs { display:flex; gap:8px; margin-bottom:14px; align-items:center; flex-wrap:wrap; }
    .sch-solve-controls { display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:flex-end; }

    /* Queue status card — a small green header (same gradient as the
       step header up top) always on, since "waiting your turn" and "your
       turn now" are both normal, current states of one queue, not a
       warning vs. an all-clear. The queue order rail is the card's main
       content: it spreads across the full card width on its own equal-
       width columns instead of being squeezed into a narrow strip. */
    .queue-card { background: var(--surface); border-radius:12px; border:1px solid ${G.border}; box-shadow:0 1px 3px rgba(0,0,0,0.04); overflow:hidden; flex-shrink:0; }

    .queue-head { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:9px 16px; background:linear-gradient(135deg, ${G.meadowDeep}, ${G.meadow}); color:#fff; }
    .queue-head-title { font-size:12px; font-weight:800; letter-spacing:-.1px; line-height:1.3; }
    .queue-head-sub { font-size:10.5px; font-weight:500; color:rgba(255,255,255,0.82); margin-top:1px; line-height:1.3; }
    .queue-head-sub strong { color:#fff; font-weight:700; }
    .queue-head-num { font-family:'IBM Plex Mono',monospace; font-size:15px; font-weight:800; flex-shrink:0; }
    .queue-head-of { font-size:9px; font-weight:600; color:rgba(255,255,255,0.75); margin-left:2px; }

    .qt-refresh { width:26px; height:26px; border-radius:7px; border:1px solid rgba(255,255,255,0.35); background:rgba(255,255,255,0.14); display:flex; align-items:center; justify-content:center; color:#fff; cursor:pointer; flex-shrink:0; padding:0; transition:background .15s; }
    .qt-refresh:hover { background:rgba(255,255,255,0.26); }

    .qt-rail-wrap { padding:10px 16px 12px; }
    .qt-empty-note { padding:14px 16px; font-size:11.5px; color:${G.muted}; font-weight:500; }

    .wiz-footer { position:sticky; bottom:0; display:flex; align-items:center; justify-content:space-between; padding:12px 28px; background:var(--surface); backdrop-filter:blur(12px); border-top:1px solid ${G.border}; z-index:40; flex-shrink:0; }
    .wiz-nav-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:11px 24px; border-radius:10px; font-family:'Inter',sans-serif; font-size:13.5px; font-weight:700; cursor:pointer; transition:all .18s; }
    .wiz-nav-btn.back { background: var(--surface); color:${G.muted}; border:1px solid ${G.border}; }
    .wiz-nav-btn.back:hover { background:${G.hover}; color:${G.ink}; border-color:${G.meadowBorder}; }
    .wiz-nav-btn.next { background:${G.meadow}; color:#fff; border:none; box-shadow:0 4px 14px rgba(0,0,0,0.2); }
    .wiz-nav-btn.next:hover:not(:disabled) { background:${G.meadowDeep}; transform:translateY(-1px); box-shadow:0 6px 20px rgba(0,0,0,0.3); }
    .wiz-nav-btn.next:disabled { opacity:.5; cursor:not-allowed; transform:none; box-shadow:none; }
    .wiz-nav-btn.solve-main { background:${G.meadow}; color:#fff; border:none; box-shadow:0 4px 20px rgba(0,0,0,0.3); padding:13px 32px; font-size:14.5px; }
    .wiz-running-pill { display:flex; align-items:center; gap:8px; padding:10px 18px; border-radius:10px; background:${G.meadowSoft}; border:1px solid ${G.meadowBorder}; }
    .wiz-stop-btn { display:inline-flex; align-items:center; gap:7px; padding:10px 18px; border-radius:10px; border:1.5px solid #FECACA; background:rgba(220, 38, 38, 0.05); color:#EF4444; font-size:13px; font-weight:700; cursor:pointer; font-family:'Inter',sans-serif; transition:all .15s; white-space:nowrap; }
    .wiz-stop-btn:hover:not(:disabled) { background:rgba(239, 68, 68, 0.1); }
    .wiz-stop-btn:disabled { cursor:default; opacity:0.6; }

    .cp-inp, .cp-sel { padding:9px 12px; border-radius:10px; border:1px solid ${G.border}; font-family:'Inter',sans-serif; font-size:12.5px; color:${G.ink}; background: var(--surface); outline:none; transition:all .15s; width:100%; box-sizing:border-box; }
    .cp-inp:focus, .cp-sel:focus { border-color: var(--meadow-text-hover); box-shadow:0 0 0 3px rgba(0,0,0,0.1); }
    
    .btn-outline { display:inline-flex; align-items:center; gap:6px; padding:7px 14px; border-radius:8px; border:1px solid ${G.border}; font-family:'Inter',sans-serif; font-size:12px; font-weight:600; cursor:pointer; background: var(--surface); color:${G.muted}; transition:all .13s; }
    .btn-outline:hover:not(:disabled) { background:${G.hover}; color:${G.ink}; border-color:${G.meadowBorder}; }
    .btn-primary { display:inline-flex; align-items:center; gap:6px; padding:7px 16px; border-radius:8px; border:none; font-family:'Inter',sans-serif; font-size:12px; font-weight:600; cursor:pointer; transition:all .15s; background:${G.meadow}; color:#fff; box-shadow:0 3px 10px rgba(0,0,0,0.25); }
    .btn-primary:hover:not(:disabled) { background:${G.meadowDeep}; transform:translateY(-1px); }
    .btn-danger { display:inline-flex; align-items:center; gap:6px; padding:7px 14px; border-radius:8px; border:1px solid #FECACA; font-family:'Inter',sans-serif; font-size:12px; font-weight:600; cursor:pointer; background: var(--surface); color:#DC2626; transition:all .13s; }
    .btn-danger:hover:not(:disabled) { background:#FEF2F2; border-color:#DC2626; }
    
    .csh-prog-chip { display:inline-flex; align-items:center; gap:6px; padding:5px 11px; border-radius:7px; font-size:11.5px; font-weight:700; border:1px solid transparent; }
    
    .csh-room-chip { display:inline-flex; align-items:center; justify-content:center; gap:4px; padding:3px 9px; border-radius:6px; font-size:11px; font-weight:600; cursor:pointer; border:1px solid ${G.border}; background: var(--surface); color:${G.muted}; transition:all .13s; user-select:none; min-width: 40px; }
    .csh-room-chip:hover { border-color:${G.meadowBorder}; background:${G.hover}; }
    .csh-room-chip.picked { background:var(--meadow-soft); border-color: var(--meadow-text-hover); color: var(--meadow-text); }
    
    .saved-item { display:flex; align-items:flex-start; gap:12px; padding:16px 20px; border-bottom:1px solid ${G.borderLight}; background: var(--surface); transition:background .15s; }
    .saved-item:last-child { border-bottom:none; }
    .saved-item:hover { background:${G.hover}; }
    .saved-name { font-size:13.5px; font-weight:700; color:${G.ink}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:block; }
    .saved-sub { font-size:11.5px; color:${G.muted}; font-weight:500; margin-top:3px; display:block; }

    .check-btn { display:inline-flex; align-items:center; gap:8px; padding:9px 16px; border-radius:8px; border:1px solid ${G.border}; background: var(--surface); color:${G.ink}; font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600; cursor:pointer; transition:all .15s; box-shadow:0 1px 2px rgba(0,0,0,0.02); white-space:nowrap; }
    .check-btn:hover:not(:disabled) { background:${G.hover}; color: var(--meadow-text); border-color:${G.meadowBorder}; }
    
    .diag-check-row { display:flex; align-items:flex-start; gap:12px; padding:10px 0; border-bottom:1px solid ${G.borderLight}; }
    .diag-check-row:last-child { border-bottom:none; }
    .diag-rec { padding:12px 16px; border-radius:10px; display:flex; gap:12px; align-items:flex-start; border:1px solid transparent; transition:transform .15s; margin-bottom:12px; }
    
    .r-tab { display:inline-flex; align-items:center; gap:5px; padding:8px 16px; border-radius:8px; font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600; cursor:pointer; transition:all .15s; border:1px solid ${G.border}; background: var(--surface); color:${G.muted}; box-shadow:0 1px 2px rgba(0,0,0,0.02); }
    .r-tab.active { background:${G.meadow}; color:#fff; border-color: var(--meadow-text); box-shadow:0 3px 10px rgba(0,0,0,0.25); }
    .r-tab:hover:not(.active) { background:${G.hover}; border-color:${G.meadowBorder}; color:${G.ink}; }

    .phase-track { display:flex; align-items:flex-start; gap:0; margin-top:12px; width: 100%; }
    .phase-step  { flex:1; display:flex; flex-direction:column; align-items:center; position:relative; }
    .phase-connector { position:absolute; top:10px; left:50%; width:100%; height:2px; transition:background .4s; z-index:0; }
    .phase-dot   { width:22px; height:22px; border-radius:50%; z-index:1; display:flex; align-items:center; justify-content:center; transition:all .35s ease; }
    .phase-label { font-size:10px; margin-top:5px; font-weight:700; text-align:center; letter-spacing:0.5px; transition:color .3s; text-transform:uppercase; }

    /* ── Reorderable phase list (editable priority order) — horizontal ── */
    .phase-reorder-hint { display:flex; align-items:center; gap:6px; font-size:11.5px; color:${G.muted2}; font-weight:600; margin-bottom:14px; }
    .phase-reorder-track { display:flex; align-items:flex-start; gap:0; width:100%; }
    .phase-reorder-step { flex:1; display:flex; flex-direction:column; align-items:center; position:relative; min-width:0; }
    .phase-reorder-connector { position:absolute; top:15px; left:50%; width:100%; height:2px; background:${G.border}; z-index:0; transition:background .2s; }
    .phase-chip {
      display:flex; flex-direction:column; align-items:center; gap:6px; width:100%;
      cursor:grab; user-select:none; touch-action:none; position:relative; z-index:1;
      transition:transform .15s cubic-bezier(.2,.8,.2,1);
    }
    .phase-chip:active { cursor:grabbing; }
    .phase-chip.dragging { opacity:0.35; }
    .phase-chip.drop-before::before,
    .phase-chip.drop-after::after {
      content:''; position:absolute; top:2px; width:3px; height:26px; border-radius:99px; background:${G.meadow};
      box-shadow:0 0 0 3px rgba(0,0,0,0.15);
    }
    .phase-chip.drop-before::before { left:-2px; }
    .phase-chip.drop-after::after   { right:-2px; }
    .phase-chip.keyboard-grabbed .phase-chip-dot { border-color: var(--meadow-text-hover) !important; box-shadow:0 0 0 4px rgba(0,0,0,0.18); }
    .phase-chip-dot {
      width:34px; height:34px; border-radius:50%; flex-shrink:0; display:flex; align-items:center; justify-content:center;
      font-size:9.5px; font-weight:800; letter-spacing:-0.2px; background:${G.meadowSoft}; color: var(--meadow-text); border:2px solid ${G.meadowBorder};
      transition:all .15s; position:relative;
    }
    .phase-chip:hover .phase-chip-dot { background:${G.meadow}; color:#fff; border-color: var(--meadow-text); transform:scale(1.08); }
    .phase-chip-order {
      position:absolute; top:-5px; right:-5px; width:15px; height:15px; border-radius:50%; background: var(--surface);
      border:1.5px solid ${G.border}; color:${G.muted2}; font-size:8.5px; font-weight:800;
      display:flex; align-items:center; justify-content:center; transition:all .15s;
    }
    .phase-chip:hover .phase-chip-order { border-color: var(--meadow-text); color: var(--meadow-text); }
    .phase-chip-label { font-size:10.5px; font-weight:700; text-align:center; letter-spacing:0.4px; text-transform:uppercase; color:${G.ink}; line-height:1.3; max-width:100%; }
    .phase-chip-handle { display:flex; align-items:center; justify-content:center; color:${G.muted2}; opacity:0; transition:opacity .15s; margin-top:-2px; }
    .phase-chip:hover .phase-chip-handle, .phase-chip:focus-within .phase-chip-handle { opacity:1; }
    .phase-chip-arrows { display:flex; gap:3px; margin-top:2px; opacity:0; transition:opacity .15s; }
    .phase-chip:hover .phase-chip-arrows, .phase-chip:focus-within .phase-chip-arrows { opacity:1; }
    .phase-chip-arrow { width:18px; height:18px; padding:0; border-radius:5px; border:1px solid ${G.border}; background: var(--surface); display:flex; align-items:center; justify-content:center; cursor:pointer; color:${G.muted2}; transition:all .15s; }
    .phase-chip-arrow:hover:not(:disabled) { background:${G.meadowSoft}; border-color:${G.meadowBorder}; color: var(--meadow-text); }
    .phase-chip-arrow:disabled { opacity:0.25; cursor:default; }
    @media (max-width: 767px) {
      .phase-track { overflow-x: auto; padding-bottom: 4px; -webkit-overflow-scrolling: touch; }
      .phase-step { min-width: 46px; }
      .phase-reorder-track { flex-direction: column; gap: 6px; }
      .phase-reorder-step { flex: none; width: 100%; align-items: stretch; }
      .phase-reorder-connector { display: none; }
      .phase-chip {
        flex-direction: row; align-items: center; gap: 10px;
        padding: 7px 10px; border-radius: 10px;
        background: var(--surface); border: 1px solid var(--border);
        box-sizing: border-box;
        touch-action: pan-y;
      }
      .phase-chip-dot { width: 32px; height: 32px; font-size: 9px; }
      .phase-chip-label { text-align: left; flex: 1; min-width: 0; font-size: 11.5px; }
      .phase-chip-handle { display: none; }
      .phase-chip-arrows { opacity: 1 !important; margin-top: 0; gap: 5px; flex-shrink: 0; }
      .phase-chip-arrow { width: 28px; height: 28px; border-radius: 7px; }
      .phase-chip-arrow svg { transform: rotate(90deg); width: 11px; height: 11px; }
      .phase-chip.drop-before::before { left: 0; right: 0; top: -4px; width: auto; height: 3px; }
      .phase-chip.drop-after::after { left: 0; right: 0; bottom: -4px; top: auto; width: auto; height: 3px; }
    }

    .prog-bar-wrap { height:6px; background:${G.borderLight}; border-radius:99px; overflow:hidden; margin-top:10px; box-shadow:inset 0 1px 2px rgba(0,0,0,0.05); width: 100%; }
    .prog-bar-fill { height:100%; border-radius:99px; transition:width .6s cubic-bezier(.4,0,.2,1); }

    @keyframes spin-r { to{transform:rotate(360deg)} }
    .qr-gen-spin { animation: spin-r .9s linear infinite; transform-origin: center; }
    @keyframes cshShimmer { 0%{background-position:-600px 0} 100%{background-position:600px 0} }
    @keyframes cpToastIn { from{opacity:0;transform:scale(.96) translateY(12px)} to{opacity:1;transform:scale(1) translateY(0)} }
    @keyframes cshFadeIn { from{opacity:0} to{opacity:1} }
    @keyframes diag-bar { from { width:0 } }
    
    .csh-skeleton { background:linear-gradient(90deg,${G.hover} 25%,${G.borderLight} 50%,${G.hover} 75%); background-size:600px 100%; animation:cshShimmer 1.4s ease-in-out infinite; border-radius:7px; }
    .cp-toast-wrap { position:fixed; bottom:24px; left:50%; z-index:9999; display:flex; flex-direction:column; gap:10px; align-items:center; pointer-events:none; transform:translateX(-50%); margin-left: 110px; }
    .cp-toast { display:flex; align-items:center; gap:10px; padding:14px 22px; border-radius:12px; font-family:'Inter',sans-serif; font-size:13.5px; font-weight:600; animation:cpToastIn .25s cubic-bezier(.4,0,.2,1); white-space:nowrap; pointer-events:auto; box-shadow:0 8px 24px rgba(0,0,0,0.15); }
    .cp-toast.success { background:${G.meadow}; color:#fff; border:1px solid ${G.meadowBorder}; }
    .cp-toast.error { background: var(--surface); color:#DC2626; border:1px solid #FECACA; }
    .cp-toast.info { background: var(--surface); color: var(--meadow-text); border:1px solid ${G.meadowBorder}; }
    
    .cp-tr-hover:nth-child(even) { background: ${G.bg}; }
    .cp-tr-hover:hover { background: ${G.meadowSoft} !important; }

    .csh-table-wrap::-webkit-scrollbar { width: 6px; height: 6px; }
    .csh-table-wrap::-webkit-scrollbar-track { background: transparent; }
    .csh-table-wrap::-webkit-scrollbar-thumb { background: ${G.border}; border-radius: 8px; }
    .csh-table-wrap::-webkit-scrollbar-thumb:hover { background: ${G.muted2}; }

    /* Failure Result UI */
    .solve-result { border-radius:12px; border:1px solid ${G.border}; overflow:hidden; }
    .solve-result.failed { border-color:${G.redBorder}; }
    .solve-result-body { display:flex; align-items:flex-start; gap:14px; padding:18px 20px; }
    .solve-result-body > div:last-child { flex:1; min-width:0; }
    .solve-result-body p, .solve-result-body div { overflow-wrap:break-word; word-break:break-word; }
    .solve-result-actions { display:flex; flex-wrap:wrap; gap:10px; padding:16px 28px; border-top:1px solid ${G.border}; background:var(--surface); justify-content:flex-end; }
    .solve-result.failed   .solve-result-actions { border-color:${G.redBorder}; background:${G.redSoft}; }
    .solve-result.complete .solve-result-actions { border-color:${G.meadowBorder}; background:var(--bg); }
    .solve-action-btn { display:inline-flex; align-items:center; gap:8px; padding:10px 20px; border-radius:9px; font-family:'Inter',sans-serif; font-size:13px; font-weight:700; cursor:pointer; transition:all .2s; }
    .solve-action-btn.primary { background:${G.meadow}; color:#fff; border:none; box-shadow:0 4px 12px rgba(0,0,0,0.2); }
    .solve-action-btn.primary:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 6px 16px rgba(0,0,0,0.3); background:${G.meadowDeep}; }
    .solve-action-btn.primary:disabled { opacity:.5; cursor:not-allowed; transform:none; box-shadow:none; }
    .solve-action-btn.ghost { background: var(--surface); color:${G.ink}; border:1px solid ${G.border}; }
    .solve-action-btn.ghost:hover { background:${G.bg}; border-color:${G.meadowBorder}; color: var(--meadow-text); }

    @media (max-width: 767px) {
      .wiz-mobile-stepper {
        display: flex; align-items: center; justify-content: space-between; gap: 2px;
        padding: 6px 8px; background: var(--surface); border-bottom: 1px solid ${G.border};
        flex-shrink: 0; z-index: 15;
      }
      .wiz-mobile-stepper .wiz-step-circle { width: 18px; height: 18px; font-size: 9.5px; }
      .wiz-mobile-stepper .wiz-step-label { font-size: 11px; }
      .wiz-mobile-stepper--4 { padding: 6px 8px; gap: 2px; }
      .wiz-mobile-stepper--4 .wiz-step-circle { width: 17px; height: 17px; font-size: 9px; }
      .wiz-mobile-stepper--4 .wiz-step-label { font-size: 10px; }
      .wiz-mobile-stepper--4 .wiz-mobile-step-btn { padding: 4px 3px; gap: 3px; }
      .wiz-mobile-stepper--4 .wiz-mobile-step-div { width: 6px; }
      .wiz-slide { padding: 12px 12px 28px; scroll-padding-bottom: 84px; }
      .wiz-footer { padding: 9px 12px 22px; gap: 8px; box-shadow: 0 -4px 16px rgba(15, 23, 42, 0.06); }
      .wiz-nav-btn, .wiz-nav-btn.solve-main { min-height: 40px; padding: 8px 13px; font-size: 12.5px; gap: 5px; border-radius: 10px; white-space: nowrap; }
      .wiz-running-pill { padding: 7px 10px; gap: 6px; min-height: 38px; font-size: 12px; }
      .wiz-running-pill span { font-size: 12px !important; }
      .wiz-stop-btn { padding: 7px 11px; min-height: 38px; font-size: 12px; gap: 5px; }
      .wiz-step-indicator { font-size: 11.5px !important; white-space: nowrap; }
      .sch-step-header { padding: 11px 13px !important; margin-bottom: 6px !important; border-radius: 11px !important; }
      .sch-step-badge { max-width: 100%; }
      .sch-step-badge > div, .sch-step-badge > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px !important; padding: 3px 10px !important; display: inline-block; }
      .sch-card-header { padding: 11px 13px; gap: 8px; }
      .sch-card-body { padding: 12px; }
      .queue-head { flex-wrap: wrap; padding: 11px 13px; }
      .sch-verdict-banner { flex-direction: column; align-items: stretch; gap: 12px; padding: 12px 13px; }
      .sch-verdict-stats {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(64px, 1fr)); gap: 8px;
        padding-top: 10px; border-top: 1px solid ${G.borderLight}; width: 100%;
      }
      .sch-inner-tabs { gap: 6px; }
      .sch-inner-tabs .sch-tabs-spacer { display: none; }
      .r-tab { padding: 7px 11px; font-size: 11.5px; }
      .sch-solve-controls { width: 100%; justify-content: flex-start; }
      .sch-running-card { min-height: 290px !important; padding: 18px 14px !important; }
      .solve-result-body { padding: 14px; gap: 10px; align-items: flex-start; flex-wrap: wrap; }
      .solve-result-actions { padding: 12px 14px; justify-content: stretch; }
      .solve-action-btn { flex: 1 1 130px; justify-content: center; padding: 9px 14px; font-size: 12.5px; }
      .cp-toast-wrap { margin-left: 0; bottom: calc(82px + env(safe-area-inset-bottom, 0px)); max-width: calc(100dvw - 24px); }
      .cp-toast { white-space: normal; max-width: 100%; padding: 11px 15px; font-size: 12.5px; }
    }
    @media (max-width: 767px) and (pointer: coarse) {
      .wiz-mobile-step-btn { min-height: 44px; }
      .wiz-nav-btn, .wiz-nav-btn.solve-main, .wiz-stop-btn { min-height: 44px; }
    }
  `
  document.head.appendChild(s)
}

/* ─────────────────────────── HELPERS ─────────────────────────── */

export function Skel({ w = '100%', h = 14, r = 7, style = {} }) {
  return <div className="csh-skeleton" style={{ width: w, height: h, borderRadius: r, flexShrink: 0, ...style }} />
}

export function useToast() {
  const [toasts, setToasts] = useState([])
  const toast = useCallback((msg, type = 'info', dur = 3000) => {
    const id = Date.now() + Math.random()
    setToasts(p => [...p, { id, message: msg, type }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), dur)
  }, [])
  return { toasts, toast }
}

export function ToastContainer({ toasts }) {
  const icons = {
    success: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
    error: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>,
    info: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/></svg>,
  }
  return <div className="cp-toast-wrap">{toasts.map(t => <div key={t.id} className={`cp-toast ${t.type}`}>{icons[t.type]}{t.message}</div>)}</div>
}

export function StatusBadge({ status }) {
  const m = STATUS_COLORS[status] || STATUS_COLORS.draft
  return <span style={{ padding: '3px 9px', borderRadius: 6, fontSize: 10.5, fontWeight: 700, background: m.bg, color: m.color, border: `1px solid ${m.border}` }}>{m.label}</span>
}

export function RoundBadge({ semester, academicYear, light }) {
  if (!semester) return null
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 13px',
      borderRadius: 99, fontSize: 12, fontWeight: 700,
      background: light ? 'rgba(255,255,255,0.2)' : G.hover,
      color: light ? '#fff' : G.inkMid,
      border: light ? '1px solid rgba(255,255,255,0.3)' : `1px solid ${G.border}`,
    }}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={light ? '#fff' : G.muted} strokeWidth="2.5"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/></svg>
      {semester}{academicYear ? ` · ${academicYear}` : ''}
    </span>
  )
}

export function QueueRail({ queue, myProgram, currentProgram }) {
  const isDark = document.documentElement.getAttribute('data-mode') === 'dark'
  if (!queue || queue.length === 0) return null
  const items = queue.map((item, i) => {
    const prog = typeof item === 'string' ? item : item.program
    const status = typeof item === 'object' ? (item.status || 'waiting') : (prog === currentProgram ? 'active' : 'waiting')
    return { prog, status, meta: Q_META[status] || Q_META.waiting, isMine: prog === myProgram }
  })
  // Equal-width flex columns (not fixed px) so the rail spreads across
  // the whole card instead of clumping on one side with the rest left
  // empty. Each column holds both its circle and its label, so they
  // can't drift apart the way they used to when the connector line and
  // the circle shared one box. Connector segments are drawn separately,
  // positioned in percent between circle centers, so they still land
  // exactly regardless of how wide each column ends up.
  const n = items.length
  const CIRCLE = 24
  const MIN_COL = 42
  return (
    <div style={{ width: '100%', overflowX: 'auto' }}>
      <div style={{ position: 'relative', minWidth: n * MIN_COL }}>
        {n > 1 && (
          <div style={{ position: 'absolute', top: CIRCLE / 2 - 1, left: `${50 / n}%`, right: `${50 / n}%`, height: 2 }}>
            {items.slice(0, -1).map((it, i) => (
              <div key={it.prog} style={{
                position: 'absolute', left: `${(i / (n - 1)) * 100}%`, width: `${100 / (n - 1)}%`, height: 2, borderRadius: 99,
                background: (it.status === 'active' || it.status === 'approved') ? G.meadowBorder : G.border,
              }} />
            ))}
          </div>
        )}
        <div style={{ display: 'flex', position: 'relative' }}>
          {items.map(({ prog, status, meta, isMine }) => (
            <div key={prog} style={{ flex: `1 1 0`, minWidth: MIN_COL, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <div style={{
                width: CIRCLE, height: CIRCLE, borderRadius: '50%', flexShrink: 0,
                background: status === 'active' ? G.meadow : meta.bg,
                border: isMine ? `2.5px solid ${G.meadowDeep}` : `1.5px solid ${meta.dot}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: status === 'active' ? '0 0 0 4px rgba(0,0,0,0.15)' : isMine ? '0 0 0 3px rgba(0,0,0,0.12)' : 'none',
                transition: 'all .25s',
              }}>
                {status === 'approved'
                  ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={G.meadowDeep} strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                  : status === 'generating'
                    ? <svg className="qr-gen-spin" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke='#60A5FA' strokeWidth="3"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                    : status === 'active'
                      ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                      : <span style={{ width: 6, height: 6, borderRadius: '50%', background: meta.dot }} />
                }
              </div>
              <div style={{ marginTop: 6, textAlign: 'center' }}>
                <div style={{ fontSize: 11, fontWeight: isMine ? 800 : 700, color: isMine ? 'var(--meadow-text)' : G.ink, whiteSpace: 'nowrap' }}>{prog}</div>
                <div style={{ fontSize: 8.5, fontWeight: 800, color: isMine ? 'var(--meadow-text-hover)' : meta.color, letterSpacing: '.4px', textTransform: 'uppercase', whiteSpace: 'nowrap', marginTop: 2 }}>
                  {isMine ? 'You' : meta.label}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function RoomGroup({ title, all, selected, onToggle, onSelectAll, onClear, compact, usage }) {
  if (!all || all.length === 0) {
    return compact ? (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: G.hover, borderRadius: 8, border: `1px dashed ${G.border}` }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: G.muted2 }}>{title}:</span>
        <span style={{ fontSize: 12, color: G.muted }}>None configured by the admin yet</span>
      </div>
    ) : (
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: G.ink, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 12, color: G.muted, padding: '10px 12px', background: G.hover, borderRadius: 8 }}>No {title.toLowerCase()} configured by the admin yet.</div>
      </div>
    )
  }
  const allPicked = selected.length === all.length
  return (
    <div style={{ flex: 1, minWidth: 220 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 13, fontWeight: 800, color: G.ink }}>{title}</span>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--meadow-text)', background: G.meadowSoft, padding: '1.5px 8px', borderRadius: 99 }}>{selected.length}/{all.length}</span>
        </div>
        <button
          onClick={() => (allPicked ? onClear() : onSelectAll())}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text-hover)', fontFamily: "'Inter',sans-serif", padding: 0 }}
        >
          {allPicked ? 'Clear' : 'Select all'}
        </button>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
        {all.map(room => {
          const picked = selected.includes(room)
          const u = usage?.[room]
          const badge = u && u.hours > 0.05
            ? (u.pct >= 85 ? { bg: 'rgba(239, 68, 68, 0.1)', color: '#EF4444' } : u.pct >= 50 ? { bg: 'rgba(245, 158, 11, 0.1)', color: '#92400E' } : { bg: G.meadowSoft, color: 'var(--meadow-text)' })
            : null
          return (
            <span key={room} className={`csh-room-chip${picked ? ' picked' : ''}`} onClick={() => onToggle(room)}
              title={badge ? `${u.hours.toFixed(1)}h/week already booked by previously-approved programs (~${u.pct}% of this room's weekly capacity)` : 'Not used by any previously-approved program yet'}>
              {picked && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>}
              {room}
              {badge && (
                <span style={{ marginLeft: 5, fontSize: 9.5, fontWeight: 800, padding: '1px 5px', borderRadius: 99, background: badge.bg, color: badge.color }}>
                  {u.pct}%
                </span>
              )}
            </span>
          )
        })}
      </div>
      {usage && Object.keys(usage).length > 0 && (
        <div id="tour-room-usage-legend" style={{ fontSize: 10.5, color: G.muted2, marginTop: 7, display: 'flex', alignItems: 'center', gap: 5 }}>
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
          % shown is how full that room already is from programs approved ahead of you in the queue.
        </div>
      )}
    </div>
  )
}

export function WizTopBar({ step, maxReached, onStepClick }) {
  return (
    <div className="wiz-topbar">
      <div className="wiz-steps" style={{ animation: 'cshFadeIn .3s' }}>
        {WIZ_STEPS.map((s, i) => {
          const state = s.n < step ? 'done' : s.n === step ? 'active' : 'todo'
          const clickable = s.n <= maxReached && s.n !== step
          return (
            <div key={s.n} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <div className={`wiz-step-node ${state}`} onClick={() => clickable && onStepClick(s.n)} style={{ cursor: clickable ? 'pointer' : 'default' }}>
                <div className={`wiz-step-circle ${state}`}>
                  {state === 'done'
                    ? <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                    : s.n}
                </div>
                <span className={`wiz-step-label ${state}`}>{s.label}</span>
              </div>
              {i < WIZ_STEPS.length - 1 && <div className={`wiz-step-div${state === 'done' ? ' done' : ''}`} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function WizMobileStepper({ step, maxReached, onStepClick }) {
  const shortLabels = { 4: 'Review' }
  return (
    <nav className="wiz-mobile-stepper wiz-mobile-stepper--4" aria-label="Wizard steps">
      {WIZ_STEPS.map((s, i) => {
        const state = s.n < step ? 'done' : s.n === step ? 'active' : 'todo'
        const clickable = s.n <= maxReached && s.n !== step
        return (
          <div key={s.n} style={{ display: 'flex', alignItems: 'center', flex: i < WIZ_STEPS.length - 1 ? 1 : '0 1 auto', minWidth: 0, gap: 2 }}>
            <button
              type="button"
              className={`wiz-mobile-step-btn ${state}${clickable ? ' done' : ''}`}
              disabled={!clickable}
              aria-current={state === 'active' ? 'step' : undefined}
              onClick={() => clickable && onStepClick(s.n)}
            >
              <span className={`wiz-step-circle ${state}`} aria-hidden="true">
                {state === 'done'
                  ? <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                  : s.n}
              </span>
              <span className={`wiz-step-label ${state}`}>{shortLabels[s.n] || s.label}</span>
            </button>
            {i < WIZ_STEPS.length - 1 && <span className={`wiz-mobile-step-div${state === 'done' ? ' done' : ''}`} aria-hidden="true" />}
          </div>
        )
      })}
    </nav>
  )
}

export function StepHeader({ number, title, subtitle, badge }) {
  return (
    <div className="sch-step-header" style={{ display:'flex', alignItems:'center', flexWrap:'wrap', gap:'8px 12px', padding:'16px 22px', borderRadius:14,
      background: `linear-gradient(135deg, ${G.meadowDeep}, ${G.meadow})`, 
      boxShadow: '0 4px 14px rgba(0,0,0,0.15)',
      marginBottom:16, position:'relative', overflow:'hidden', flexShrink: 0 }}>
      <div style={{ position:'absolute', top:-30, right:-20, width:100, height:100, borderRadius:'50%', background:'rgba(255,255,255,0.05)', pointerEvents:'none' }} />
      <div style={{ width:32, height:32, borderRadius:'50%', background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)',
        display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, fontWeight:800, color: '#fff', flexShrink:0, zIndex: 1 }}>
        {number}
      </div>
      <div style={{ flex:'1 1 180px', minWidth:0, zIndex: 1 }}>
        <div style={{ fontSize:16, fontWeight:800, color: '#fff', letterSpacing:'-0.3px', fontFamily:"'Poppins',sans-serif" }}>{title}</div>
        <div style={{ fontSize:12.5, color: 'rgba(255,255,255,0.85)', fontWeight:500, marginTop:2 }}>{subtitle}</div>
      </div>
      {badge && <div className="sch-step-badge" style={{ zIndex: 1, maxWidth: '100%' }}>{badge}</div>}
    </div>
  )
}

export function PhaseTimeline({ currentPhaseIdx, status, progress, order, defaultOrder, onReorder, onReset, editable }) {
  const idle = status === 'idle', done = status === 'complete'
  const phaseKeys = (order && order.length ? order : DEFAULT_PHASE_KEYS)
  const phases = phaseKeys.map(k => PHASE_BY_KEY[k]).filter(Boolean)
  const isDefaultOrder = !defaultOrder || (phaseKeys.length === defaultOrder.length && phaseKeys.every((k, i) => k === defaultOrder[i]))
  const canEdit = !!editable

  return (
    <div className="fadein">
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10, gap:12 }}>
        <span style={{ fontSize:13.5, fontWeight:700, color: idle ? G.muted2 : G.ink }}>
          {idle ? '7 scheduling phases' : done ? 'All phases complete' : `Phase ${Math.min(currentPhaseIdx + 1, 7)} of 7 — ${phases[Math.min(currentPhaseIdx, 6)]?.label}`}
        </span>
        <div style={{ display:'flex', alignItems:'center', gap:12, flexShrink:0 }}>
          {canEdit && (
            <button
              type="button"
              onClick={onReset}
              disabled={isDefaultOrder}
              style={{ background:'none', border:'none', padding:0, fontSize:11.5, fontWeight:700, color: isDefaultOrder ? G.muted2 : 'var(--meadow-text)', cursor: isDefaultOrder ? 'default' : 'pointer', opacity: isDefaultOrder ? 0.5 : 1 }}>
              Reset to Default
            </button>
          )}
          <span style={{ fontSize:14, fontWeight:800, color: idle ? G.muted2 : done ? 'var(--meadow-text-hover)' : 'var(--meadow-text)' }}>{idle ? '—' : `${progress}%`}</span>
        </div>
      </div>
      <div className="prog-bar-wrap">
        <div className="prog-bar-fill" style={{ width:`${idle ? 0 : progress}%`, background: done ? `linear-gradient(90deg,${G.meadowSoft},${G.meadow})` : `linear-gradient(90deg,${G.meadowBorder},${G.meadowDeep})` }} />
      </div>

      {canEdit ? (
        <PhaseReorderList phases={phases} onReorder={onReorder} />
      ) : (
        <div className="phase-track">
          {phases.map((ph, i) => {
            const phaseDone = done || i < currentPhaseIdx, phaseActive = !done && !idle && i === currentPhaseIdx
            return (
              <div key={ph.key} className="phase-step">
                {i < phases.length - 1 && <div className="phase-connector" style={{ background: (phaseDone && !idle) ? G.meadow : G.border }} />}
                <div className="phase-dot" style={{ background: idle ? G.hover : phaseDone ? G.meadow : phaseActive ? 'var(--surface)' : G.bg, border: idle ? `2px solid ${G.border}` : phaseActive ? `2.5px solid ${G.meadowDeep}` : phaseDone ? 'none' : `2px solid ${G.border}`, boxShadow: phaseActive ? `0 0 0 4px rgba(0,0,0,0.15)` : 'none' }}>
                  {phaseDone && !idle ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                    : phaseActive ? <div style={{ width:10, height:10, borderRadius:'50%', background:G.meadowDeep }} /> : null}
                </div>
                <span className="phase-label" style={{ color: idle ? G.muted2 : phaseDone ? 'var(--meadow-text-hover)' : phaseActive ? G.ink : G.muted2 }}>{ph.short}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/* Drag-and-drop (+ keyboard) reorderable list of scheduling phases.
   - Mouse/touch: grab a phase and drag; a thin green marker previews where
     it will land, and the phase fades while it's being dragged.
   - Keyboard: tab to the handle, press Enter/Space to "pick up" the phase,
     Arrow Up/Down to move it, Enter/Space again (or Escape) to drop it.
   Each dot shows the phase's short name (e.g. "Y1") with its position
   number as a small badge, so the order is readable at a glance while
   still keying the badge to the arrow buttons underneath. */
export function PhaseReorderList({ phases, onReorder }) {
  const [dragIndex, setDragIndex] = useState(null)
  const [overIndex, setOverIndex] = useState(null)
  const [grabbedIndex, setGrabbedIndex] = useState(null) // keyboard mode
  const dragImgRef = useRef(null)

  function handleDragStart(e, index) {
    setDragIndex(index)
    // Use a transparent 1px drag image so the browser's default ghost
    // doesn't fight with our own CSS-driven "dragging" opacity state.
    if (dragImgRef.current) e.dataTransfer.setDragImage(dragImgRef.current, 0, 0)
    e.dataTransfer.effectAllowed = 'move'
  }

  function handleDragOver(e, index) {
    e.preventDefault()
    if (dragIndex === null || index === dragIndex) { setOverIndex(null); return }
    setOverIndex(index)
  }

  function handleDrop(e, index) {
    e.preventDefault()
    if (dragIndex !== null && index !== dragIndex) onReorder(dragIndex, index)
    setDragIndex(null); setOverIndex(null)
  }

  function handleDragEnd() {
    setDragIndex(null); setOverIndex(null)
  }

  function handleHandleKeyDown(e, index) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      setGrabbedIndex(g => (g === index ? null : index))
    } else if (e.key === 'Escape' && grabbedIndex !== null) {
      e.preventDefault()
      setGrabbedIndex(null)
    } else if (grabbedIndex === index && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault()
      const target = index + (e.key === 'ArrowUp' ? -1 : 1)
      if (target < 0 || target >= phases.length) return
      onReorder(index, target)
      setGrabbedIndex(target)
    }
  }

  return (
    <div role="listbox" aria-label="Scheduling phase order" id="tour-sch-phase-order">
      {/* invisible 0x0 image used to suppress the native drag ghost */}
      <div ref={dragImgRef} style={{ width:1, height:1, opacity:0, position:'absolute' }} />

      <div className="phase-reorder-hint">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="9" cy="6" r="1.3"/><circle cx="9" cy="12" r="1.3"/><circle cx="9" cy="18" r="1.3"/><circle cx="15" cy="6" r="1.3"/><circle cx="15" cy="12" r="1.3"/><circle cx="15" cy="18" r="1.3"/></svg>
        Drag a phase to reorder — earlier phases get first pick of rooms and faculty
      </div>

      <div className="phase-reorder-track">
        {phases.map((ph, i) => {
          const isDragging = dragIndex === i
          const isGrabbed = grabbedIndex === i
          const dropClass = overIndex === i ? (overIndex > dragIndex ? 'drop-after' : 'drop-before') : ''
          return (
            <div key={ph.key} className="phase-reorder-step">
              {i < phases.length - 1 && <div className="phase-reorder-connector" />}
              <div
                className={`phase-chip${isDragging ? ' dragging' : ''}${isGrabbed ? ' keyboard-grabbed' : ''}${dropClass ? ' ' + dropClass : ''}`}
                draggable
                role="option"
                aria-selected={isGrabbed}
                onDragStart={e => handleDragStart(e, i)}
                onDragOver={e => handleDragOver(e, i)}
                onDrop={e => handleDrop(e, i)}
                onDragEnd={handleDragEnd}
              >
                <div className="phase-chip-dot">
                  {ph.short}
                  <span className="phase-chip-order">{i + 1}</span>
                </div>
                <span className="phase-chip-label">{ph.label}</span>
                <button
                  type="button"
                  className="phase-chip-handle"
                  tabIndex={0}
                  aria-label={`${ph.label}. Position ${i + 1} of ${phases.length}. Press Enter to pick up, then arrow keys to move.`}
                  onKeyDown={e => handleHandleKeyDown(e, i)}
                >
                  <svg width="14" height="8" viewBox="0 0 14 8" fill="currentColor"><circle cx="2" cy="2" r="1.3"/><circle cx="7" cy="2" r="1.3"/><circle cx="12" cy="2" r="1.3"/><circle cx="2" cy="6" r="1.3"/><circle cx="7" cy="6" r="1.3"/><circle cx="12" cy="6" r="1.3"/></svg>
                </button>
                <div className="phase-chip-arrows">
                  <button
                    type="button"
                    className="phase-chip-arrow"
                    onClick={() => onReorder(i, i - 1)}
                    disabled={i === 0}
                    aria-label={`Move ${ph.label} earlier`}>
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="15 18 9 12 15 6"/></svg>
                  </button>
                  <button
                    type="button"
                    className="phase-chip-arrow"
                    onClick={() => onReorder(i, i + 1)}
                    disabled={i === phases.length - 1}
                    aria-label={`Move ${ph.label} later`}>
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="9 18 15 12 9 6"/></svg>
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
export function MasterScheduleModal({ onClose, masterEvents }) {
  const [activeDay, setActiveDay] = useState('Monday')
  
  const gridDayEvents = useMemo(() => masterEvents.filter(e => e.day === activeDay), [masterEvents, activeDay])
  const gridUniqueRooms = useMemo(() => Array.from(new Set(masterEvents.map(e => e.room))).sort(), [masterEvents])

  const content = (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'var(--bg)', zIndex: 9999, height: '100dvh', padding: '24px 32px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, alignItems: 'center' }}>
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 800, margin: 0, color: G.ink }}>Master Schedule Grid</h2>
          <p style={{ fontSize: 13, margin: '4px 0 0', color: G.muted }}>Live approved queue events</p>
        </div>
        <div style={{ flex: 1 }} />
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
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
        <button onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8, background: 'var(--surface)', border: `1px solid ${G.border}`, color: G.ink, cursor: 'pointer', fontWeight: 600 }}>
          Close Grid
        </button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: 'auto', background: 'var(--surface)', borderRadius: 12, border: `1px solid ${G.border}` }}>
        <TimeGrid 
          propStartHour={Number(globalSettings?.time?.start_time) || 7}
          propEndHour={Number(globalSettings?.time?.end_time) || 21}
          rooms={gridUniqueRooms} dayEvents={gridDayEvents} conflictMap={buildConflictMap(gridDayEvents)}
          locked={true} gridSize="normal" fullscreen={true}
          ambientConflictIds={new Set()} ambientMergeIds={new Set()}
          conflictingDragIds={new Set()} dragConflictBands={[]}
          mergedIds={new Set()} allEvents={masterEvents} availabilityMap={new Map()}
        />
      </div>
    </div>
  )
  
  return createPortal(content, document.body)
}

// ── Master Schedule Analytics Panel ──
export function CoordinatorAnalytics({ masterEvents }) {
  const [showGrid, setShowGrid] = useState(false);
  
  const roomProgramUsage = useMemo(() => {
    const data = {};
    const programs = new Set();
    let maxHours = 0;

    for (const ev of masterEvents) {
      if (!ev.room || ev.room === 'TBA') continue;
      if (!ev.program) continue;

      const h = _periodHours(ev.period) || 0;
      if (h <= 0) continue;
      
      if (!data[ev.room]) data[ev.room] = { room: ev.room, total: 0 };
      data[ev.room][ev.program] = (data[ev.room][ev.program] || 0) + h;
      data[ev.room].total += h;
      programs.add(ev.program);
    }
    
    // Sort alphabetically by room name so it's easy to read
    const arr = Object.values(data).sort((a,b) => a.room.localeCompare(b.room));
    arr.forEach(d => { if(d.total > maxHours) maxHours = d.total });

    return { data: arr, programs: Array.from(programs).sort(), maxHours };
  }, [masterEvents]);

  const dayCoverage = useMemo(() => {
    const counts = {};
    for (const ev of masterEvents) {
      if (!ev.day || ev.day === 'TBA') continue;
      counts[ev.day] = (counts[ev.day] || 0) + 1;
    }
    const daysOrder = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    return daysOrder.filter(d => counts[d] !== undefined).map(d => ({ day: d, events: counts[d] }));
  }, [masterEvents]);
  
  const programHours = useMemo(() => {
    const counts = {};
    for (const ev of masterEvents) {
      if (!ev.program) continue;
      counts[ev.program] = (counts[ev.program] || 0) + (_periodHours(ev.period) || 0);
    }
    return Object.entries(counts).map(([prog, h]) => ({ program: prog, hours: h })).sort((a,b) => b.hours - a.hours);
  }, [masterEvents]);

  const sessionTypeData = useMemo(() => {
    let lec = 0, lab = 0;
    for (const ev of masterEvents) {
      const t = (ev.session || 'lecture').toLowerCase();
      if (t === 'lab' || t === 'laboratory') lab++;
      else lec++; // 'practicum' and everything else just grouped under Lecture
    }
    const res = [];
    if (lec > 0) res.push({ name: 'Lecture', value: lec });
    if (lab > 0) res.push({ name: 'Lab', value: lab });
    return res;
  }, [masterEvents]);

  const COLORS = ['#10B981', '#38BDF8', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#6366F1', '#14B8A6', '#F43F5E'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {showGrid && <MasterScheduleModal onClose={() => setShowGrid(false)} masterEvents={masterEvents} />}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h3 style={{ fontSize: 15, fontWeight: 800, margin: 0, color: G.ink }}>Live Queue Analytics</h3>
          <p style={{ fontSize: 12.5, color: G.muted, margin: '4px 0 0' }}>
            Detailed breakdown of the {masterEvents.length} events from previously approved programs in the live queue.
          </p>
        </div>
        <button className="btn-primary" onClick={() => setShowGrid(true)} style={{ padding: '8px 16px', fontSize: 12 }}>
          View Live Queue Grid
        </button>
      </div>

      {masterEvents.length === 0 ? (
        <div style={{ padding: '40px', textAlign: 'center', background: G.hover, borderRadius: 12, border: `1px solid ${G.border}` }}>
          <p style={{ fontSize: 13, color: G.muted, margin: 0, fontWeight: 600 }}>No approved schedules yet to analyze.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(450px, 1fr))', gap: 16 }}>
          
          <div className="sch-card" style={{ padding: 16, gridColumn: '1 / -1' }}>
            <h4 style={{ fontSize: 13, fontWeight: 800, color: G.ink, margin: '0 0 4px 0' }}>Room Occupancy by Program (All Rooms)</h4>
            <p style={{ fontSize: 11.5, color: G.muted, margin: '0 0 16px 0' }}>Shows how many hours each room is booked for, broken down by program. TBA events are excluded.</p>
            <div style={{ height: Math.max(300, roomProgramUsage.data.length * 36), overflowY: 'auto', paddingRight: 8 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={roomProgramUsage.data} layout="vertical" margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                  <XAxis type="number" tick={{ fontSize: 11, fill: G.muted }} axisLine={false} tickLine={false} domain={[0, Math.ceil(roomProgramUsage.maxHours + 5)]} />
                  <YAxis type="category" dataKey="room" tick={{ fontSize: 11, fill: G.ink, fontWeight: 700 }} axisLine={false} tickLine={false} width={100} />
                  <Tooltip cursor={{ fill: G.hover }} contentStyle={{ borderRadius: 8, border: `1px solid ${G.border}`, fontSize: 12, fontWeight: 600 }} />
                  <Legend wrapperStyle={{ fontSize: 11, fontWeight: 600, color: G.ink }} />
                  {roomProgramUsage.programs.map((prog, i) => (
                    <Bar key={prog} dataKey={prog} stackId="a" fill={COLORS[i % COLORS.length]} maxBarSize={24} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="sch-card" style={{ padding: 16, gridColumn: '1 / -1' }}>
            <h4 style={{ fontSize: 13, fontWeight: 800, color: G.ink, margin: '0 0 4px 0' }}>Events per Day</h4>
            <p style={{ fontSize: 11.5, color: G.muted, margin: '0 0 16px 0' }}>Distribution of scheduled events across the week.</p>
            <div style={{ height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dayCoverage} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: G.muted }} axisLine={false} tickLine={false} interval={0} />
                  <YAxis tick={{ fontSize: 11, fill: G.muted }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: G.hover }} contentStyle={{ borderRadius: 8, border: `1px solid ${G.border}`, fontSize: 12, fontWeight: 600 }} />
                  <Bar dataKey="events" fill="#38BDF8" radius={[4, 4, 0, 0]} maxBarSize={40} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="sch-card" style={{ padding: 16 }}>
            <h4 style={{ fontSize: 13, fontWeight: 800, color: G.ink, margin: '0 0 4px 0' }}>Total Hours Generated</h4>
            <p style={{ fontSize: 11.5, color: G.muted, margin: '0 0 16px 0' }}>Total scheduled hours produced by each program.</p>
            <div style={{ height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={programHours} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <XAxis dataKey="program" tick={{ fontSize: 11, fill: G.muted }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: G.muted }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: G.hover }} contentStyle={{ borderRadius: 8, border: `1px solid ${G.border}`, fontSize: 12, fontWeight: 600 }} />
                  <Bar dataKey="hours" radius={[4, 4, 0, 0]} maxBarSize={40}>
                    {programHours.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="sch-card" style={{ padding: 16 }}>
            <h4 style={{ fontSize: 13, fontWeight: 800, color: G.ink, margin: '0 0 4px 0' }}>Event Session Types</h4>
            <p style={{ fontSize: 11.5, color: G.muted, margin: '0 0 16px 0' }}>Proportion of Lecture vs Lab events across the live queue.</p>
            <div style={{ height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={sessionTypeData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={3}
                    dataKey="value"
                    nameKey="name"
                  >
                    {sessionTypeData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[(index + 3) % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 8, border: `1px solid ${G.border}`, fontSize: 12, fontWeight: 600 }} />
                  <Legend wrapperStyle={{ fontSize: 11, fontWeight: 600, color: G.ink }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

        </div>
      )}
    </div>
  );
}

/* Ports of classify_course_code and _policy_pool (backend analytics.py), so the coordinator's
   readiness judges slots the same way the admin's does. */
export const POLICY_CAT_ORDER = ['NSTP', 'GEC', 'PE', 'MAJORS'];
export function classifyCode(code, policy) {
  const up = String(code || '').toUpperCase();
  for (const key of POLICY_CAT_ORDER) {
    if (key === 'MAJORS') break;
    const m = policy?.categories?.[key]?.match || {};
    if ((m.prefixes || []).some(p => up.startsWith(p))) return key;
    if ((m.contains || []).some(x => up.includes(x))) return key;
  }
  return 'MAJORS';
}

export function policyPool(cat, activeDays, startT, endT, nRooms, durSlots, lunchStart = 11.5, lunchEnd = 12.5) {
  const durH = Math.max(1, durSlots) / 2;
  let days;
  if (cat.mode === 'templates') {
    const usable = (cat.templates || []).filter(t => t.days.every(d => activeDays.includes(d)));
    days = ALL_DAYS.filter(d => usable.some(t => t.days.includes(d)));
  } else {
    days = (cat.allowedDays || []).filter(d => activeDays.includes(d));
  }
  const fixed = !!(cat.startTimes && cat.startTimes.length);
  let base = fixed
    ? cat.startTimes.filter(t => startT <= t && t < endT)
    : Array.from({ length: Math.round((endT - startT) * 2) }, (_, i) => startT + i * 0.5);
  base = base.filter(t => t + durH <= endT + 1e-9);
  const win = timeWindow(cat, startT, endT);
  if (win && cat.timeStrength === 'only') base = base.filter(t => win[0] <= t && t < win[1]);
  let after = base;
  if (cat.strictLunch) after = base.filter(t => t + durH <= lunchStart + 1e-9 || t >= lunchEnd - 1e-9);
  let perDay = 0;
  if (fixed) {
    perDay = after.length;
  } else {
    let nxt = null;
    [...after].sort((a, b) => a - b).forEach(t => {
      if (nxt === null || t >= nxt - 1e-9) { perDay++; nxt = t + durH; }
    });
  }
  let why = null;
  if (!days.length) why = 'none of its allowed days or day templates are active this term';
  else if (!base.length) why = 'no start time fits inside the operating hours and its time-of-day rule';
  else if (!after.length) why = `every start time runs into the ${fmtHourSlot(lunchStart)} to ${fmtHourSlot(lunchEnd)} lunch break and \u201cnever overlap lunch\u201d is on`;
  return { days, startsAll: base, starts: after, perDay, positions: days.length * perDay * Math.max(nRooms, 1), why };
}

export function CoordinatorCheckPanel({ semester, masterEvents }) {
  const [diag, setDiag] = useState(null)
  const [diagLoading, setDiagLoading] = useState(false)
  const [diagError, setDiagError] = useState(null)
  const [diagTab, setDiagTab] = useState('checks')
  const { coordinatorProgram } = useAuth()

  async function runDiagnostic() {
    setDiagLoading(true); setDiagError(null);
    try {
      // masterEvents comes from the parent page, which already fetched it
      // once in loadAll() — reading it again here would double the cost of
      // an already-expensive call (the master schedule's events live one
      // doc per session in Firestore, so this is O(sessions) reads, not 1).
      const [courses, selectedRooms, settings, policyRes, allFaculty, selectedFacRes, commitsRes] = await Promise.all([
        coordGetCourses(),
        coordGetSelectedRooms(),
        coordGetSettings(),
        // Same Settings > Scheduling policy the solver uses. If this account cannot read it,
        // the readiness check still runs, it just skips the policy parts.
        getSchedulingPolicy().catch(() => null),
        coordGetFaculty(false).catch(() => []),
        coordGetSelectedFaculty().catch(() => ({ faculty: [], allowMinorsDeptWide: true })),
        coordGetFacultyCommitments().catch(() => ({ byFaculty: {}, approvedPrograms: [] })),
      ]);
      const commitsByFac = commitsRes?.byFaculty || {};
      const committedProgs = Array.isArray(commitsRes?.approvedPrograms) ? commitsRes.approvedPrograms : [];
      const policy = policyRes?.policy || policyRes || settings?.policy || null;
      if (policy) setActiveSchedulingPolicy(policy);
      const lunchWin = getLunchWindow(policy);
      const policyCats = policy?.categories || null;
      const roomHoursBooked = summarizeRoomHours(masterEvents);

      const checks = [];
      const recs = [];
      let failCount = 0;
      let warnCount = 0;

      const selectedLec = selectedRooms?.lecture || [];
      const selectedLab = selectedRooms?.lab || [];
      const courseList = courses || [];

      // ── Per-Type Demand Math (lecture and lab are NOT interchangeable rooms) ──
      // Mirrors the admin pre-diagnostic model:
      //  - 1 lecture unit ≈ 1 contact hour/week
      //  - 1 lab unit ≈ 3 contact hours/week (split into two sessions by the solver)
      //  - NSTP/GEC blocks are merged in pairs by the solver — two blocks share
      //    one room slot, so their real room demand is roughly half the naive total
      let lecDemandHours = 0;
      let labDemandHours = 0;
      let incompleteCourses = 0;
      courseList.forEach(c => {
        const hasLecField = c.unitsLecture !== undefined && c.unitsLecture !== null;
        const hasLabField = c.unitsLab !== undefined && c.unitsLab !== null;
        if (!hasLecField && !hasLabField) incompleteCourses++;

        const lec = Number(c.unitsLecture) || 0;
        const lab = Number(c.unitsLab) || 0;
        const blocks = Number(c.blocks) || 1;
        const code = (c.courseCode || '').toUpperCase();
        const isMergedType = policyCats
          ? !!(policyCats[classifyCode(code, policy)]?.mergeBlocks)
          : (code.includes('NSTP') || code.startsWith('GEC') || (code.startsWith('MAT') && !code.startsWith('MATH')));
        const lecBlocks = isMergedType ? Math.ceil(blocks / 2) : blocks;

        lecDemandHours += lec * lecBlocks;
        labDemandHours += (lab * 3) * blocks;
      });

      // ── Per-category demand, grouped by the Scheduling policy (same grouping as admin) ──
      const catStats = {};
      if (policyCats) {
        courseList.forEach(c => {
          const key = classifyCode(c.courseCode, policy);
          const cfg = policyCats[key] || policyCats.MAJORS || {};
          const merges = !!cfg.mergeBlocks;
          const lecU = Number(c.unitsLecture) || 0;
          const blocks = Number(c.blocks) || 1;
          const st = catStats[key] || (catStats[key] = { blocks: 0, needed: 0, durs: [], maxTotal: 0, pairs: 0, unpaired: 0, lecDemand: 0 });
          const eff = merges ? Math.ceil(blocks / 2) : blocks;
          st.blocks += blocks;
          st.needed += eff;
          if (merges && lecU > 0) { st.pairs += Math.floor(blocks / 2); st.unpaired += blocks % 2; }
          if (lecU > 0) {
            const total = Math.trunc(lecU * 2);
            const nSess = total > 3 && key !== 'NSTP' ? 2 : 1;
            const dur = nSess > 1 ? Math.floor(total / nSess) : total;
            st.lecDemand += dur * nSess * eff;
            st.durs.push(dur);
            st.maxTotal = Math.max(st.maxTotal, total);
          }
        });
      }
      // Lunch only blocks real room time for groups whose "never overlap lunch" rule is on
      const totalLecSlots = Object.values(catStats).reduce((a, st) => a + st.lecDemand, 0);
      const strictLecShare = totalLecSlots
        ? Object.entries(catStats).reduce((a, [k, st]) => a + (policyCats?.[k]?.strictLunch ? st.lecDemand : 0), 0) / totalLecSlots
        : 0;

      // Settings
      const activeDays = (settings?.days || []).length || 6;
      const startT = Number(settings?.time?.start_time) || 7;
      const endT = Number(settings?.time?.end_time) || 21;
      const hoursPerDay = endT - startT;

      // ── Time Window Settings ──
      if (!(settings?.days || []).length || hoursPerDay <= 0) {
        checks.push({ id: 'time1', label: 'Time Window Settings', status: 'fail', detail: `Scheduling window looks misconfigured (${activeDays} day(s), ${hoursPerDay} hour(s)/day) — capacity can't be computed reliably.` });
        failCount++;
        recs.push({ type: 'blocker', title: 'Invalid Time Window', body: 'Ask the admin to double-check the configured operating days and start/end times before generating.' });
      } else {
        checks.push({ id: 'time1', label: 'Time Window Settings', status: 'pass', detail: `${activeDays} operating day(s), ${hoursPerDay} hour(s)/day (${startT}:00–${endT}:00).` });
      }

      // ── Scheduling Policy ── (the same rules the solver applies to your program)
      const policyRules = policyCats
        ? CATEGORY_KEYS.filter(k => policyCats[k]).map(k => ({ key: k, label: CATEGORY_META[k]?.title || k, summary: describeCategory(policyCats[k]) }))
        : [];

      // System-wide fallback names, used only when the coordinator hasn't explicitly picked rooms of that type
      const systemLecRoomNames = settings?.rooms?.lecture || [];
      const systemLabRoomNames = settings?.rooms?.lab || [];
      const systemLecRooms = systemLecRoomNames.length;
      const systemLabRooms = systemLabRoomNames.length;
      const effectiveLecRoomNames = selectedLec.length > 0 ? selectedLec : systemLecRoomNames;
      const effectiveLabRoomNames = selectedLab.length > 0 ? selectedLab : systemLabRoomNames;
      const effectiveLecRooms = effectiveLecRoomNames.length;
      const effectiveLabRooms = effectiveLabRoomNames.length;
      const usableLecHours = Math.max(1, hoursPerDay - lunchWin.duration * strictLecShare);
      const usableLabHours = Math.max(1, hoursPerDay - (policyCats?.MAJORS?.strictLunch ? lunchWin.duration : 0));
      const lecCapacityHours = effectiveLecRooms * activeDays * usableLecHours;
      const labCapacityHours = effectiveLabRooms * activeDays * usableLabHours;
      const lecFallback = selectedLec.length === 0 && systemLecRooms > 0;
      const labFallback = selectedLab.length === 0 && systemLabRooms > 0;

      // ── Hours other, already-approved programs have claimed in these same
      // rooms — the merge injects these as pre-bookings before your solve
      // runs, so they're not actually free capacity even though nothing
      // you've generated yet uses them. Net them out before judging whether
      // your demand fits, or "capacity" here would overstate what's real.
      const lecBookedHours = effectiveLecRoomNames.reduce((sum, r) => sum + (roomHoursBooked[r] || 0), 0);
      const labBookedHours = effectiveLabRoomNames.reduce((sum, r) => sum + (roomHoursBooked[r] || 0), 0);
      const lecAvailableHours = Math.max(0, lecCapacityHours - lecBookedHours);
      const labAvailableHours = Math.max(0, labCapacityHours - labBookedHours);

      if (lecBookedHours > 0 || labBookedHours > 0) {
        checks.push({
          id: 'room-overlap',
          label: 'Room Overlap — Other Programs',
          status: 'info',
          detail: `Programs already approved ahead of you in the queue occupy ${lecBookedHours.toFixed(1)}h of lecture time and ${labBookedHours.toFixed(1)}h of lab time in your selected rooms. That's already subtracted from the capacity checks below, so the merge won't double-book those slots.`
        });
      }

      // ── Courses ──
      if (courseList.length === 0) {
        checks.push({ id: 'c1', label: 'Courses', status: 'fail', detail: `No courses found for ${coordinatorProgram} in ${semester}.` });
        failCount++;
        recs.push({ type: 'blocker', title: 'Missing Course Data', body: 'The admin has not uploaded courses for your program. Contact the administrator before generating.' });
      } else {
        checks.push({ id: 'c1', label: 'Courses', status: 'pass', detail: `${courseList.length} courses loaded for ${coordinatorProgram}.` });
      }

      // ── Course Data Completeness ──
      if (incompleteCourses > 0) {
        checks.push({ id: 'data1', label: 'Course Data Completeness', status: 'warn', detail: `${incompleteCourses} course(s) have no lecture/lab unit values set and were counted as 0 hours — demand totals below may be understated.` });
        warnCount++;
        recs.push({ type: 'warning', title: 'Incomplete Course Data', body: `${incompleteCourses} course(s) are missing unitsLecture/unitsLab. Ask the admin to verify them — otherwise the readiness numbers may look better than reality.` });
      }

      // ── Lecture Room Capacity ── (compared against hours actually still
      // free — i.e. after subtracting what other approved programs already
      // hold in these rooms — not the room's raw theoretical capacity)
      const lecCourses = courseList.filter(c => (Number(c.unitsLecture) || 0) > 0);
      const lecBookedNote = lecBookedHours > 0 ? ` (${lecCapacityHours}h raw − ${lecBookedHours.toFixed(1)}h already booked by other programs)` : '';
      if (lecDemandHours > 0 && effectiveLecRooms === 0) {
        checks.push({ id: 'cap-lec', label: 'Lecture Room Capacity', status: 'fail', detail: `${lecCourses.length} course(s) need ${lecDemandHours}h of lecture time, but no lecture room is selected or configured.` });
        failCount++;
        recs.push({ type: 'blocker', title: 'No Lecture Rooms Available', body: 'Select at least one lecture room in Step 1, or ask the admin to configure lecture rooms for your program.' });
      } else if (lecDemandHours > lecAvailableHours) {
        const short = lecDemandHours - lecAvailableHours;
        checks.push({ id: 'cap-lec', label: 'Lecture Room Capacity', status: 'fail', detail: `Lecture demand is ${lecDemandHours}h, but only ${lecAvailableHours.toFixed(1)}h is actually free in your ${effectiveLecRooms} lecture room(s)${lecBookedNote} — short by ${short.toFixed(1)}h.` });
        failCount++;
        recs.push({ type: 'blocker', title: 'Insufficient Lecture Capacity', body: `You're short ${short.toFixed(1)} lecture-hour(s)${lecBookedHours > 0 ? ', partly because other approved programs already hold time in these rooms' : ''}. Select more (or different, less-contested) lecture rooms in Step 1.` });
      } else {
        const util = lecAvailableHours ? Math.round((lecDemandHours / lecAvailableHours) * 100) : 0;
        if (lecDemandHours > 0 && util >= 85) {
          checks.push({ id: 'cap-lec', label: 'Lecture Room Capacity', status: 'warn', detail: `Lecture rooms are ${util}% utilized (${lecDemandHours}h of ${lecAvailableHours.toFixed(1)}h actually free${lecBookedNote})${lecFallback ? ' — using system rooms since none are explicitly selected' : ''} — tight, but should fit.` });
          warnCount++;
          if (lecFallback) recs.push({ type: 'warning', title: 'Lecture Rooms Not Explicitly Selected', body: 'Utilization is already tight and you\'re relying on system-wide lecture rooms, which may get contested by other programs. Select specific lecture rooms in Step 1.' });
        } else {
          checks.push({ id: 'cap-lec', label: 'Lecture Room Capacity', status: 'pass', detail: lecDemandHours > 0 ? `Lecture demand is ${lecDemandHours}h, within ${lecAvailableHours.toFixed(1)}h actually free (${util}% utilized)${lecBookedNote}${lecFallback ? ', using system rooms' : ''}.` : 'No courses in this program require dedicated lecture sessions.' });
        }
      }

      // ── Lab Room Capacity (kept separate — a lab room shortfall can't be papered over with extra lecture rooms) ──
      const labCourses = courseList.filter(c => (Number(c.unitsLab) || 0) > 0);
      const labBookedNote = labBookedHours > 0 ? ` (${labCapacityHours}h raw − ${labBookedHours.toFixed(1)}h already booked by other programs)` : '';
      if (labDemandHours > 0 && effectiveLabRooms === 0) {
        checks.push({ id: 'cap-lab', label: 'Lab Room Capacity', status: 'fail', detail: `${labCourses.length} course(s) require ${labDemandHours}h of lab time, but no lab room exists or is selected for ${coordinatorProgram}.` });
        failCount++;
        recs.push({ type: 'blocker', title: 'No Lab Rooms Available', body: 'The solver has no lab room to place required lab sessions in — extra lecture rooms will NOT fix this. Select lab rooms in Step 1, or ask the admin to configure lab rooms.' });
      } else if (labDemandHours > labAvailableHours) {
        const short = labDemandHours - labAvailableHours;
        checks.push({ id: 'cap-lab', label: 'Lab Room Capacity', status: 'fail', detail: `Lab demand is ${labDemandHours}h, but only ${labAvailableHours.toFixed(1)}h is actually free in your ${effectiveLabRooms} lab room(s)${labBookedNote} — short by ${short.toFixed(1)}h.` });
        failCount++;
        recs.push({ type: 'blocker', title: 'Insufficient Lab Capacity', body: `You're short ${short.toFixed(1)} lab-hour(s)${labBookedHours > 0 ? ', partly because other approved programs already hold time in these rooms' : ''}. Select more (or different, less-contested) lab rooms in Step 1.` });
      } else {
        const util = labAvailableHours ? Math.round((labDemandHours / labAvailableHours) * 100) : 0;
        if (labDemandHours > 0 && util >= 85) {
          checks.push({ id: 'cap-lab', label: 'Lab Room Capacity', status: 'warn', detail: `Lab rooms are ${util}% utilized (${labDemandHours}h of ${labAvailableHours.toFixed(1)}h actually free${labBookedNote})${labFallback ? ' — using system rooms since none are explicitly selected' : ''} — tight, but should fit.` });
          warnCount++;
          if (labFallback) recs.push({ type: 'warning', title: 'Lab Rooms Not Explicitly Selected', body: 'Utilization is already tight and you\'re relying on system-wide lab rooms, which may get contested by other programs. Select specific lab rooms in Step 1.' });
        } else {
          checks.push({ id: 'cap-lab', label: 'Lab Room Capacity', status: 'pass', detail: labDemandHours > 0 ? `Lab demand is ${labDemandHours}h, within ${labAvailableHours.toFixed(1)}h actually free (${util}% utilized)${labBookedNote}${labFallback ? ', using system rooms' : ''}.` : 'No courses in this program require dedicated lab sessions.' });
        }
      }

      // ── Faculty Pool Capacity & Specialist Coverage ──
      const deptFaculty = Array.isArray(allFaculty) ? allFaculty : [];
      const selectedNames = Array.isArray(selectedFacRes?.faculty) ? selectedFacRes.faculty : [];
      const poolRestricted = selectedNames.length > 0;
      const activePool = poolRestricted
        ? deptFaculty.filter(f => selectedNames.includes(f.name))
        : deptFaculty;

      const lecMult = Number(policy?.lectureHoursPerUnit || 1.0);
      const labMult = Number(policy?.labHoursPerUnit || 3.0);
      const semNorm = String(semester || '').trim().toLowerCase();
      const semCourses = courseList.filter(c => {
        if (!semNorm) return true;
        const cSem = String(c.semester || '1st Semester').trim().toLowerCase();
        return cSem === semNorm;
      });
      const majorCourses = semCourses.filter(c => {
        const code = String(c.courseCode || '').trim().toUpperCase();
        if (policyCats) return classifyCode(code, policy) === 'MAJORS';
        return !/^(GEC|MAT|NSTP|PE|PATHFIT)/i.test(code);
      });

      let majorDemandUnits = 0;
      majorCourses.forEach(c => {
        const lecU = Number(c.unitsLecture) || 0;
        const labU = Number(c.unitsLab) || 0;
        const blks = Math.max(1, Number(c.blocks) || 1);
        majorDemandUnits += (lecU * lecMult + labU * labMult) * blks;
      });
      majorDemandUnits = Math.round(majorDemandUnits * 10) / 10;

      let poolRegularCap = 0;
      let poolMaxCap = 0;
      let poolCommittedUnits = 0;
      const coveredCodes = new Set();
      activePool.forEach(f => {
        const st = String(f.status || 'full-time').toLowerCase().replace(/[^a-z]/g, '');
        const pt = st.startsWith('part') || st === 'pt';
        const dl = (Array.isArray(f.deloading) ? f.deloading : []).reduce((acc, d) => acc + Math.max(0, Number(d?.units || 0)), 0);
        const usedOther = Math.max(0, Number(commitsByFac?.[f.name]?.units || 0));
        poolCommittedUnits += usedOther;
        poolRegularCap += Math.max(0, (pt ? 15 : 24) - dl - usedOther);
        poolMaxCap += Math.max(0, (pt ? 18 : 30) - dl - usedOther);
        (f.specializations || []).forEach(sp => {
          const code = String(sp?.courseCode || '').trim().toUpperCase();
          if (code) coveredCodes.add(code);
        });
      });
      poolRegularCap = Math.round(poolRegularCap * 10) / 10;
      poolMaxCap = Math.round(poolMaxCap * 10) / 10;
      poolCommittedUnits = Math.round(poolCommittedUnits * 10) / 10;
      const priorNote = poolCommittedUnits > 0
        ? ` (after subtracting ${poolCommittedUnits} units already assigned in ${committedProgs.join(', ') || 'other programs'})`
        : '';

      const uncoveredMajors = Array.from(new Set(
        majorCourses
          .map(c => String(c.courseCode || '').trim().toUpperCase())
          .filter(code => code && !coveredCodes.has(code)),
      ));

      const poolLabel = poolRestricted
        ? `${activePool.length} selected teacher${activePool.length === 1 ? '' : 's'}`
        : `all ${activePool.length} department teacher${activePool.length === 1 ? '' : 's'}`;

      if (majorDemandUnits > 0 && activePool.length === 0) {
        checks.push({
          id: 'cap-faculty',
          label: 'Available Teachers',
          status: 'fail',
          summary: 'No teachers selected yet — pick teachers on the Faculty page.',
          detail: `Your major classes need ${majorDemandUnits} teaching units, but no active teachers are selected yet. Open the Faculty page to choose who can teach for ${coordinatorProgram}.`,
        });
        failCount++;
        recs.push({
          type: 'blocker',
          title: 'No Teachers Selected',
          body: `Go to the Faculty page and select teachers for ${coordinatorProgram}, or click "Reset to All Dept" to allow all department teachers.`,
        });
      } else if (majorDemandUnits > poolMaxCap) {
        const shortU = Math.round((majorDemandUnits - poolMaxCap) * 10) / 10;
        const neededMore = Math.max(1, Math.ceil(shortU / 21));
        checks.push({
          id: 'cap-faculty',
          label: 'Available Teachers',
          status: 'fail',
          summary: `Not enough free teacher capacity (${activePool.length} teachers) — add about ${neededMore} more.`,
          detail: `Your major classes need ${majorDemandUnits} units, but ${poolLabel} only have ${poolMaxCap} units remaining${priorNote} even with extra load. Add at least ${neededMore} more teacher${neededMore === 1 ? '' : 's'} with free capacity on the Faculty page so classes aren't left unassigned.`,
        });
        failCount++;
        recs.push({
          type: 'blocker',
          title: 'Add More Teachers',
          body: `You need about ${neededMore} more teacher${neededMore === 1 ? '' : 's'} to cover all classes without leaving any TBA. Open the Faculty page to add teachers who still have free load.`,
        });
      } else if (majorDemandUnits > poolRegularCap) {
        const overU = Math.round((majorDemandUnits - poolRegularCap) * 10) / 10;
        const neededMore = Math.max(1, Math.ceil(overU / 21));
        checks.push({
          id: 'cap-faculty',
          label: 'Available Teachers',
          status: 'warn',
          summary: `${activePool.length} teachers — some will need extra load.`,
          detail: `Your major classes need ${majorDemandUnits} units, which is ${overU} units above the ${poolRegularCap} regular units remaining${priorNote} for ${poolLabel}. Classes will still fit, but adding ${neededMore} more teacher${neededMore === 1 ? '' : 's'} will prevent overload.`,
        });
        warnCount++;
        recs.push({
          type: 'warning',
          title: 'Some Teachers Will Have Extra Load',
          body: `Adding ${neededMore} more teacher${neededMore === 1 ? '' : 's'} on the Faculty page will keep everyone within their normal teaching hours.`,
        });
      } else if (majorDemandUnits > 0) {
        const facUtil = poolRegularCap > 0 ? Math.round((majorDemandUnits / poolRegularCap) * 100) : 0;
        if (facUtil >= 85) {
          checks.push({
            id: 'cap-faculty',
            label: 'Available Teachers',
            status: 'warn',
            summary: `${activePool.length} teachers available — nearly full (${facUtil}%).`,
            detail: `Your major classes use ${facUtil}% of the remaining regular capacity (${majorDemandUnits} of ${poolRegularCap} units)${priorNote} across ${poolLabel}. Adding 1–2 extra teachers gives safer breathing room.`,
          });
          warnCount++;
          recs.push({
            type: 'warning',
            title: 'Teacher Load Is Getting Tight',
            body: `Your selected teachers are at ${facUtil}% of their remaining normal load. Consider adding 1–2 more teachers on the Faculty page for extra flexibility.`,
          });
        } else {
          checks.push({
            id: 'cap-faculty',
            label: 'Available Teachers',
            status: 'pass',
            summary: `${activePool.length} teachers available — plenty of room (${facUtil}% used).`,
            detail: `Your major classes need ${majorDemandUnits} units, and ${poolLabel} still have ${poolRegularCap} regular units available${priorNote}.`,
          });
        }
      }

      if (majorCourses.length > 0) {
        if (uncoveredMajors.length > 0) {
          const sample = uncoveredMajors.slice(0, 4).join(', ') + (uncoveredMajors.length > 4 ? ` +${uncoveredMajors.length - 4} more` : '');
          checks.push({
            id: 'spec-faculty',
            label: 'Subject Specialists',
            status: 'warn',
            summary: `${uncoveredMajors.length} subject${uncoveredMajors.length === 1 ? '' : 's'} have no teacher tagged yet (${uncoveredMajors.slice(0, 2).join(', ')}${uncoveredMajors.length > 2 ? '…' : ''}).`,
            detail: `No teacher in your list is marked as a specialist for: ${sample}. Go to Faculty → Deload & Specs to tag who can teach these subjects.`,
          });
          warnCount++;
          recs.push({
            type: 'warning',
            title: 'Tag Teachers for Missing Subjects',
            body: `These subjects don't have a specialist tagged yet: ${sample}. Open Faculty → Deload & Specs to assign who can teach them.`,
          });
        } else {
          checks.push({
            id: 'spec-faculty',
            label: 'Subject Specialists',
            status: 'pass',
            summary: 'Every major subject has a teacher who can teach it.',
            detail: `All ${new Set(majorCourses.map(c => c.courseCode)).size} major subjects have at least one tagged specialist ready in your list.`,
          });
        }
      }

      // ── Policy checks (ported from the admin readiness) ──
      if (policyCats) {
        const nLecRooms = Math.max(effectiveLecRooms, 1);
        const lunchTxt = `${fmtHourSlot(lunchWin.start)} to ${fmtHourSlot(lunchWin.end)}`;
        const poolCache = {};
        const poolPct = {};
        const poolIds = { NSTP: 'nstp_slots', GEC: 'gec_slots', PE: 'pe_placement' };

        // Slot pool per category (NSTP / GEC & MAT / PE)
        ['NSTP', 'GEC', 'PE'].forEach(key => {
          const st = catStats[key];
          if (!st || !st.blocks) return;
          const cat = policyCats[key];
          if (!cat) return;
          const label = cat.label || CATEGORY_META[key]?.title || key;
          const durs = st.durs.length ? st.durs : [3];
          const typ = Math.max(1, Math.round(durs.reduce((a, b) => a + b, 0) / durs.length));
          const pool = policyPool(cat, settings?.days?.length ? settings.days : ALL_DAYS.slice(0, 6), startT, endT, nLecRooms, typ, lunchWin.start, lunchWin.end);
          poolCache[key] = pool;
          const needed = st.needed;
          const positions = pool.positions;
          const pct = Math.round((needed / Math.max(positions, 1)) * 1000) / 10;
          poolPct[key] = pct;
          const dead = positions === 0;
          const status = key === 'PE'
            ? ((dead || needed > positions) ? 'fail' : 'pass')
            : ((dead || pct > 90 || positions < needed) ? 'fail' : pct > 70 ? 'warn' : 'pass');
          const daysTxt = pool.days.map(d => d.slice(0, 3)).join('/') || 'none';
          let detail;
          if (dead) {
            detail = `${label}: ${pool.why}. These classes cannot be placed. Ask the admin to change this in Settings → Scheduling policy.`;
          } else {
            detail = `${label}: ${describeCategory(cat)} ${pool.days.length} active day(s) (${daysTxt}) × ${pool.perDay} start position(s) a day × ${nLecRooms} lecture room(s) = ${positions} positions. ${st.blocks} block(s) → ${needed} slot(s) needed${cat.mergeBlocks ? ' (blocks pair up, so demand is halved)' : ' (blocks are placed separately)'}, ${pct}% of the pool.`
              + (key === 'PE' ? ' PE is placed last at the edges of the day, so this cannot be fully predicted before solving.' : '')
              + (status === 'fail' ? ' Pool nearly exhausted or insufficient, high risk of failure.' : status === 'warn' ? ' Pool is getting tight.' : (key !== 'PE' ? ' Pool has sufficient headroom.' : ''));
          }
          checks.push({ id: poolIds[key], label: key === 'PE' ? `${label} placement` : `${label} slot pool`, status, detail, metric: dead ? undefined : { value: pct, unit: '%', label: `${label} pool usage` } });
          if (status === 'fail') {
            failCount++;
            recs.push({ type: 'blocker', title: `${label} cannot be placed with the current policy`, body: 'Ask the admin to open Settings → Scheduling policy and allow another day, add a start time, or relax the rule.' });
          } else if (status === 'warn') {
            warnCount++;
          }
        });

        // Strict "never overlap lunch"
        Object.entries(policyCats).forEach(([key, cat]) => {
          if (!cat?.strictLunch) return;
          const st = catStats[key];
          if (!st || !st.blocks) return;
          const label = cat.label || CATEGORY_META[key]?.title || key;
          const durs = st.durs.length ? st.durs : [3];
          const typ = Math.max(1, Math.round(durs.reduce((a, b) => a + b, 0) / durs.length));
          const pool = poolCache[key] || policyPool(cat, settings?.days?.length ? settings.days : ALL_DAYS.slice(0, 6), startT, endT, nLecRooms, typ, lunchWin.start, lunchWin.end);
          const before = pool.startsAll.length;
          const after = pool.starts.length;
          const hasFull = cat.mode === 'templates' && (cat.templates || []).some(t => t.layout === 'full');
          let longAfter = null;
          if (hasFull && st.maxTotal) {
            const longH = st.maxTotal / 2;
            longAfter = pool.startsAll.filter(t => t + longH <= lunchWin.start + 1e-9 || t >= lunchWin.end - 1e-9).length;
          }
          let status, detail;
          if (after === 0) {
            status = 'fail';
            detail = `${label}: “never overlap lunch” is on, but no start time clears ${lunchTxt} for a typical ${typ / 2}-hour class. Ask the admin to add a start time outside lunch or turn the rule off.`;
          } else if (longAfter === 0) {
            status = 'warn';
            detail = `${label}: “never overlap lunch” is on and short classes fit (${after} of ${before} start times), but a full-day block of ${st.maxTotal / 2} hours cannot avoid lunch. Those courses will not be placed on a full-day template.`;
          } else if (before && after < Math.max(2, Math.ceil(before * 0.4))) {
            status = 'warn';
            detail = `${label}: “never overlap lunch” leaves only ${after} of ${before} start times for a typical ${typ / 2}-hour class. Placement will be tight.`;
          } else {
            status = 'pass';
            detail = `${label}: “never overlap lunch” is on. ${after} of ${before} start times clear ${lunchTxt} for a typical ${typ / 2}-hour class.`;
          }
          checks.push({ id: `strict_lunch_${key}`, label: `Lunch rule: ${label}`, status, detail, metric: { value: before ? Math.round((after / before) * 100) : 0, unit: '%', label: 'start times clear of lunch' } });
          if (status === 'fail') failCount++;
          else if (status === 'warn') warnCount++;
        });

        // Strict "blocks must merge"
        Object.entries(policyCats).forEach(([key, cat]) => {
          if (!(cat?.mergeBlocks && cat?.strictMerge)) return;
          const st = catStats[key];
          if (!st || !st.pairs) return;
          const label = cat.label || CATEGORY_META[key]?.title || key;
          const lecUtilPct = lecAvailableHours ? Math.round((lecDemandHours / lecAvailableHours) * 1000) / 10 : 999;
          const pct = poolPct[key] ?? lecUtilPct;
          const status = (pct > 60 || effectiveLecRooms === 0) ? 'warn' : 'pass';
          checks.push({
            id: `strict_merge_${key}`, label: `Merge rule: ${label}`, status,
            detail: `${label}: “blocks must merge” is on. ${st.pairs} block pair(s) must share one room and time`
              + (st.unpaired ? `; ${st.unpaired} odd block(s) have no partner and are placed alone` : '')
              + `. If a pair cannot find a common slot the course is left unscheduled instead of splitting. `
              + (status === 'warn' ? `The pool is at ${pct}%, so some pairs may not fit.` : `The pool is at ${pct}%, so pairs should fit.`),
            metric: { value: Math.min(100, pct), unit: '%', label: 'pool used by merged pairs' },
          });
          if (status === 'warn') warnCount++;
        });

        if (Object.values(catStats).some(st => st.blocks) && !checks.some(c => /^strict_/.test(c.id))) {
          // nothing strict is on: say so once, so the coordinator knows the solver may bend rules
          checks.push({ id: 'policy_flexible', label: 'Scheduling policy', status: 'pass', detail: 'No strict rules are on, so the solver can bend a rule instead of leaving a class out.' });
        }
      }

      const addMetric = (id, demand, avail) => {
        const chk = checks.find(c => c.id === id);
        if (chk && demand > 0) chk.metric = { value: avail > 0 ? Math.round((demand / avail) * 100) : 100, unit: '%', label: 'utilized' };
      };
      addMetric('cap-lec', lecDemandHours, lecAvailableHours);
      addMetric('cap-lab', labDemandHours, labAvailableHours);

      const verdict = failCount > 0 ? 'infeasible' : warnCount >= 2 ? 'at_risk' : warnCount > 0 ? 'tight' : 'feasible';
      const verdictDetail = failCount > 0
        ? 'Cannot generate until the blocking issue(s) above are resolved.'
        : warnCount >= 2
          ? 'Several warnings found — review the recommendations before generating.'
          : warnCount > 0
            ? 'Proceed with caution — one item may need attention.'
            : 'All structural checks passed.';

      const sectionCount = new Set(courseList.map(c => `${c.courseCode}__${c.blocks ?? ''}__${c.yearLevel ?? ''}`)).size;

      setDiag({
        verdict, verdictDetail,
        summary: { failCount, warnCount, totalCourses: courseList.length, totalSections: sectionCount, lectureRooms: selectedLec.length, labRooms: selectedLab.length },
        checks,
        recommendations: recs,
        policy: policyCats ? { maxSessionsPerDay: policy.maxSessionsPerDay, rules: policyRules } : null,
        accuracy_note: 'This check catches definite resource shortfalls with high accuracy but cannot predict interaction effects between multiple constraints or edge cases in the solver. A "feasible" verdict does not guarantee a perfect schedule — always review the result after solving.'
      });
    } catch (err) {
      setDiagError({ title: 'Failed to run readiness check', message: err.message || 'An unexpected error occurred.' });
    } finally {
      setDiagLoading(false);
    }
  }

  useEffect(() => {
    if (semester && coordinatorProgram) runDiagnostic()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semester, masterEvents, coordinatorProgram])

  if (!semester) {
    return (
      <div className="sch-card" style={{ padding: '40px 20px', textAlign: 'center', background: 'var(--bg)' }}>
        <div style={{ fontSize: 13, color: G.muted, fontWeight: 500 }}>Waiting for the active queue to determine the academic term...</div>
      </div>
    )
  }

  const verdict = diag ? (VERDICT_META[diag.verdict] || VERDICT_META.likely_feasible) : null

  return (
    <div className="sch-card" style={{ padding: '20px' }}>
      <div style={{ animation: 'cshFadeIn .3s' }}>
        {diagLoading && !diag && (
          <div style={{ display:'flex', flexDirection:'column', gap:10, padding:'8px 0' }}>
            <Skel h={56} r={10} /><Skel h={56} r={10} /><Skel h={56} r={10} />
          </div>
        )}

        {diagError && !diagLoading && (
          <div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 16px', borderRadius: 10, background: 'rgba(239, 68, 68, 0.05)', border: '1px solid #FECACA' }}>
              <div style={{ width: 32, height: 32, borderRadius: 8, background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: '#FCA5A5', marginBottom: 4 }}>{diagError.title}</div>
                <div style={{ fontSize: 12.5, color: '#EF4444', lineHeight: 1.5 }}>{diagError.message}</div>
              </div>
            </div>
            <button onClick={runDiagnostic} style={{ marginTop: 10, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--meadow-text)', fontSize: 13, fontWeight: 700, fontFamily: "'Inter',sans-serif", padding: 0 }}>Retry check →</button>
          </div>
        )}

        {diag && !diagLoading && (
          <div>
            <div className="sch-verdict-banner" style={{ background: verdict.bg, border: `1px solid ${verdict.border}` }}>
              <div style={{ display:'flex', alignItems:'center', gap:14, minWidth:0 }}>
                <div style={{ width:44, height:44, borderRadius:11, background:verdict.color, color: '#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, fontWeight:800, flexShrink:0, boxShadow: '0 2px 8px rgba(0,0,0,0.1)' }}>{verdict.icon}</div>
                <div style={{ minWidth:0 }}>
                  <div style={{ fontSize:15, fontWeight:800, color:verdict.color }}>{verdict.label}</div>
                  <div style={{ fontSize:12.5, color:G.ink, marginTop:2, maxWidth:480, fontWeight: 500 }}>{diag.verdictDetail}</div>
                </div>
              </div>
              <div className="sch-verdict-stats">
                {[
                  { val:diag.summary.totalCourses,  label:'Courses'  },
                  { val:diag.summary.totalSections, label:'Sections'},
                  { val:diag.summary.lectureRooms,  label:'Lec Rooms'},
                  { val:diag.summary.labRooms,      label:'Lab Rooms'},
                ].map(s => (
                  <div key={s.label} style={{ textAlign:'center' }}>
                    <div style={{ fontSize:18, fontWeight:800, color:verdict.color, lineHeight:1 }}>{s.val}</div>
                    <div style={{ fontSize:10, color:G.muted2, marginTop:4, fontWeight:700, textTransform:'uppercase', letterSpacing:'.5px' }}>{s.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Compact interactive info badges replacing heavy inline policy/disclaimer text */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 14 }}>
              {diag.policy?.rules?.length > 0 && (
                <ReadinessInfoBadge
                  chipText={`Policy${diag.policy.maxSessionsPerDay ? ` · max ${diag.policy.maxSessionsPerDay}/day` : ''}`}
                  title="Active Scheduling Policy"
                  items={diag.policy.rules.map(r => ({ key: r.key, label: r.label, text: r.summary }))}
                  note={diag.policy.maxSessionsPerDay ? `Max ${diag.policy.maxSessionsPerDay} physical sessions per day per section.` : undefined}
                />
              )}
              <ReadinessInfoBadge
                chipText="About this check"
                title="Static Pre-Diagnostic Scope"
              >
                Static structural check — catches room, slot pool, and overlap shortfalls accurately, while multi-constraint interactions are resolved during solving.
              </ReadinessInfoBadge>
            </div>

            <div className="sch-inner-tabs">
              <button onClick={() => setDiagTab('checks')} className={`r-tab ${diagTab === 'checks' ? 'active' : ''}`}>Checks ({diag.checks.length})</button>
              <button onClick={() => setDiagTab('recs')} className={`r-tab ${diagTab === 'recs' ? 'active' : ''}`}>Recommendations ({diag.recommendations.length})</button>
              <button onClick={() => setDiagTab('analytics')} className={`r-tab ${diagTab === 'analytics' ? 'active' : ''}`}>Analytics</button>
              <span className="sch-tabs-spacer" style={{ flex: 1 }} />
              <button className="check-btn" onClick={runDiagnostic} disabled={diagLoading} style={{ marginLeft: 'auto' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.2"/></svg> Refresh
              </button>
            </div>

            {diagTab === 'checks' && (
              <div>
                {diag.checks.map((chk, i) => {
                  const cm = CHECK_META[chk.status] || CHECK_META.pass
                  const shortSummary = chk.summary || summarizeReadinessCheck(chk)
                  return (
                    <div key={chk.id} className="diag-check-row" style={{ animationDelay:`${i*0.04}s` }}>
                      <div style={{ width:28, height:28, borderRadius:8, background:cm.bg, border:`1px solid ${cm.border}`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginTop:2 }}>
                        <div style={{ width:10, height:10, borderRadius:'50%', background:cm.dot }}/>
                      </div>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:'flex', alignItems:'center', flexWrap:'wrap', gap:'6px 8px', marginBottom:3 }}>
                          <span style={{ fontSize:13.5, fontWeight:700, color:G.ink }}>{chk.label}</span>
                          <span style={{ fontSize:11, fontWeight:700, padding:'2px 10px', borderRadius:99, background:cm.bg, color:cm.color, border:`1px solid ${cm.border}` }}>{cm.label}</span>
                          {chk.detail && (
                            <ReadinessInfoBadge title={chk.label} label={`Details for ${chk.label}`}>
                              {chk.detail}
                            </ReadinessInfoBadge>
                          )}
                        </div>
                        <p style={{ fontSize:12.5, color:G.muted, margin:0, lineHeight:1.45 }}>{shortSummary}</p>
                        {chk.metric && (
                          <div style={{ marginTop:8, display:'flex', alignItems:'center', flexWrap:'wrap', gap:'6px 10px' }}>
                            <div style={{ flex:'1 1 140px', height:6, borderRadius:99, background:G.borderLight, overflow:'hidden', maxWidth:240 }}>
                              <div style={{
                                height:'100%', borderRadius:99, transition:'width .8s ease',
                                width:`${Math.min(100, chk.metric.value)}%`,
                                background: chk.status === 'fail' ? 'linear-gradient(90deg,#EF4444,#DC2626)' :
                                            chk.status === 'warn' ? 'linear-gradient(90deg,#F59E0B,#D97706)' :
                                            `linear-gradient(90deg,${G.meadowBorder},${G.meadow})`,
                                animation: 'diag-bar .8s ease both',
                              }}/>
                            </div>
                            <span style={{ fontSize:12, fontWeight:700, color:cm.color }}>{chk.metric.value}{chk.metric.unit} {chk.metric.label}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {diagTab === 'recs' && (
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                {diag.recommendations.length === 0 && <div style={{ textAlign:'center', padding:'24px 0', color:G.muted, fontSize:13, fontWeight:500 }}>No recommendations — everything looks good.</div>}
                {diag.recommendations.map((rec, i) => {
                  const rm = REC_META[rec.type] || REC_META.suggestion
                  const { short, hasMore } = summarizeRecommendation(rec)
                  const icons = { blocker: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>, warning: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>, suggestion: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>, success: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg> }
                  return (
                    <div key={i} className="diag-rec" style={{ background:rm.bg, borderColor:rm.border }}>
                      <div style={{ width:32, height:32, borderRadius:8, background:rm.border, color:rm.color, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginTop:2 }}>{icons[rec.type]}</div>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:3 }}>
                          <span style={{ fontSize:13.5, fontWeight:700, color:G.ink }}>{rec.title}</span>
                          {hasMore && (
                            <ReadinessInfoBadge title={rec.title} label={`Full details for ${rec.title}`}>
                              {rec.body}
                            </ReadinessInfoBadge>
                          )}
                        </div>
                        <p style={{ fontSize:12.5, color:G.muted, margin:0, lineHeight:1.45 }}>{short}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            
            {diagTab === 'analytics' && (
              <CoordinatorAnalytics masterEvents={masterEvents} />
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ─────────────────────────── PAGE EXPORT ─────────────────────────── */


