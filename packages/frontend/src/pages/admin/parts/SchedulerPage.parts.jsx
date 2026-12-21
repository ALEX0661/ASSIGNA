import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useLocation } from 'react-router-dom'
import {
  getFaculty, getCourses,
  triggerSolve, cancelSolve,
  saveSchedule, listSaved, loadSaved, deleteSaved,
  getPreDiagnostic, getDiagnostic,
  getSchedulePhases, getResult,
  getManualRequirements, getManualRecommendations,
  getSchedulingPolicy, saveSchedulingPolicy, getSolveFailure, getAttemptEvents,
} from '../../../services/api'
import { useScheduleStore, useSolverStore } from '../../../store/scheduleStore'
import ScheduleGeneratorLoader from '../ScheduleGeneratorLoader'
import ManualPlacementModal from '../../../components/manual-placement/ManualPlacementModal'
import SolveFailureModal from '../../../components/solver/SolveFailureModal'
import ManualPlansPanel from '../../../components/manual-placement/ManualPlansPanel'
import {
  listPlans, createPlan, updatePlan, renamePlan, deletePlan, defaultPlanName,
  listSavepoints, createSavepoint, deleteSavepoint,
} from '../../../utils/manualPlans'
import * as planSync from '../../../utils/manualPlansSync'
import PolicyComplianceBox from '../../../components/schedule-view/PolicyComplianceBox'
import ReadinessInfoBadge from '../../../components/common/ReadinessInfoBadge'
import { summarizeReadinessCheck, summarizeRecommendation } from '../../../utils/readinessSummary'
import { DEFAULT_MINOR_PREFIXES } from '../../../utils/departments'
import { useDepartment } from '../../../hooks/useDepartment'
import { auditSchedulePolicy } from '../../../utils/policyAudit'
import { useTour } from '../../../hooks/useTour.jsx'

/* ── Design tokens (Unified Green Theme — matches Dashboard / Faculty pages) ── */
export const G = {
  meadow: 'var(--meadow, var(--meadow))',
  meadowDeep:   'var(--meadow-deep)',
  meadowMid:    'var(--meadow-mid)',
  meadowSoft:   'var(--meadow-soft)',
  meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)',
  inkMid:       'var(--ink2)',
  muted: 'var(--muted, #4B7060)',
  muted2: 'var(--muted2, #6B8C7A)',
  border:       'var(--border)',
  borderLight:  'var(--hover)',
  bg: 'var(--bg, #F2F7F4)',
  surface: 'var(--surface, #FFFFFF)',
  hover:        'var(--hover)',
}

/* ─────────────────────────── constants ─────────────────────────── */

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

export const SEMESTER_OPTIONS = ['1st Semester', '2nd Semester', 'Midyear']

export const RATING_LABELS = { 5: 'Expert', 4: 'Highly Proficient', 3: 'Competent', 2: 'Developing', 1: 'Beginner' }
export const RATING_COLORS = { 5: 'var(--meadow-mid)', 4: '#38BDF8', 3: G.meadow, 2: '#F59E0B', 1: '#EF4444' }
export const RATING_BG     = { 5: 'var(--meadow-soft)', 4: 'rgba(59, 130, 246, 0.1)', 3: G.meadowSoft, 2: 'rgba(245, 158, 11, 0.1)', 1: 'rgba(239, 68, 68, 0.1)' }

export const OTHER_DEPT_PREFIXES = DEFAULT_MINOR_PREFIXES
export function isOtherDept(courseCode = '', minorPrefixes = DEFAULT_MINOR_PREFIXES) {
  const list = Array.isArray(minorPrefixes) ? minorPrefixes : DEFAULT_MINOR_PREFIXES
  if (!list.length) return false
  const upper = courseCode.toUpperCase().trim()
  return list.some(p => upper.startsWith(String(p || '').trim().toUpperCase()))
}

export const STATUS_META = {
  no_faculty:  { label: 'No faculty',   color: '#EF4444', bg: 'rgba(239, 68, 68, 0.1)', border: 'rgba(220, 38, 38, 0.25)' },
  low_quality: { label: 'Low quality',  color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.1)', border: 'rgba(245, 158, 11, 0.25)' },
  thin:        { label: 'Thin pool',    color: '#38BDF8', bg: 'rgba(59, 130, 246, 0.1)', border: 'rgba(59, 130, 246, 0.25)' },
  ready:       { label: 'Ready',        color: 'var(--meadow-text)', bg: G.meadowSoft, border: G.meadowBorder },
  other_dept:  { label: 'Ext. managed', color: G.muted, bg: G.hover, border: G.border },
}

export const now = new Date();
export const startYear = now.getMonth() < 5 ? now.getFullYear() - 1 : now.getFullYear();

// Academic year options for the Custom dropdown — 2 years back through 4 years ahead,
// always centred on the current academic year so it stays relevant automatically.
export const AY_OPTIONS = Array.from({ length: 7 }, (_, i) => {
  const y = startYear - 1 + i
  return `${y}-${y + 1}`
})

export const PRESET_NAMES = [
  `A.Y. ${startYear}-${startYear + 1}, 1st Semester`,
  `A.Y. ${startYear}-${startYear + 1}, 2nd Semester`,
  `A.Y. ${startYear}-${startYear + 1}, Midyear`,
  `A.Y. ${startYear + 1}-${startYear + 2}, 1st Semester`,
  `A.Y. ${startYear + 1}-${startYear + 2}, 2nd Semester`,
  `A.Y. ${startYear + 1}-${startYear + 2}, Midyear`,
  'Custom...'
]

// ── Generated-term memory ─────────────────────────────────────────────────
// The term (semester / academic year / name / form selections) that the CURRENT
// solve was started for. Save + View must use THIS, never whatever the form
// happens to say at that moment -- the form state is local to this page and is
// lost when you navigate away and come back, and it flips to "Custom..." after
// an auto-rename, either of which used to silently relabel a 2nd-semester
// schedule as 1st Semester (and wipe it).
export const GEN_TERM_KEY = 'assigna.generatedTerm'
export function readGenTerm() {
  try { return JSON.parse(sessionStorage.getItem(GEN_TERM_KEY) || 'null') } catch { return null }
}
export function writeGenTerm(t) {
  try {
    if (t) sessionStorage.setItem(GEN_TERM_KEY, JSON.stringify(t))
    else sessionStorage.removeItem(GEN_TERM_KEY)
  } catch { /* storage unavailable -- in-memory state still works */ }
}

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
}
export const REC_META = {
  blocker:    { color: '#EF4444',    bg: 'rgba(239, 68, 68, 0.1)',    border: 'rgba(220, 38, 38, 0.25)' },
  warning:    { color: '#F59E0B',    bg: 'rgba(245, 158, 11, 0.05)',    border: 'rgba(245, 158, 11, 0.25)' },
  suggestion: { color: '#38BDF8',    bg: 'rgba(59, 130, 246, 0.1)',    border: 'rgba(59, 130, 246, 0.25)' },
  success:    { color: 'var(--meadow-text)', bg: G.meadowSoft, border: G.meadowBorder },
}

/* ─────────────────────────── styles ─────────────────────────── */

{
  let s = document.getElementById('scheduler-page-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'scheduler-page-style'
    document.head.appendChild(s)
  }
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Poppins:wght@500;600;700&display=swap');

    .sch-root { display:flex; flex-direction:column; gap:0; padding:0; background:${G.bg}; min-height:100%; font-family:'Inter',sans-serif; overflow:hidden; }
    .sch-wizard-shell { display:flex; flex-direction:column; height:100%; overflow:hidden; }

    /* ── Wizard top bar (Slimmer Pill Stepper) ── */
    .wiz-topbar { display:flex; align-items:center; justify-content:center; padding:0; background:transparent; border:none; flex-shrink:0; z-index:10; }
    .wiz-steps { display:flex; align-items:center; gap:4px; position:relative; background: var(--surface); padding:6px 12px; border-radius:99px; border:1px solid ${G.border}; box-shadow:0 2px 8px rgba(0,0,0,0.04); }
    .wiz-step-node { display:flex; align-items:center; gap:6px; padding:4px 12px; border-radius:99px; transition:all .2s; cursor:pointer; }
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

    /* ── Wizard body (the sliding area) ── */
    .wiz-body { flex:1; overflow:hidden; position:relative; }
    .wiz-slide { position:absolute; inset:0; overflow-y:auto; padding:16px 28px 24px; display:flex; flex-direction:column; gap:14px; }
    .wiz-slide-enter  { animation:wizSlideIn .32s cubic-bezier(0.16,1,0.3,1) both; }
    .wiz-slide-back   { animation:wizSlideBack .32s cubic-bezier(0.16,1,0.3,1) both; }
    @keyframes wizSlideIn  { from { opacity:0; transform:translateX(48px) scale(0.98); } to { opacity:1; transform:translateX(0) scale(1); } }
    @keyframes wizSlideBack { from { opacity:0; transform:translateX(-48px) scale(0.98); } to { opacity:1; transform:translateX(0) scale(1); } }
    /* Step 3 running: no scroll, flex fill */
    .wiz-slide.no-scroll { overflow-y:hidden; }

    /* Mobile top stepper bar (hidden on desktop where portal stepper renders in header) */
    .wiz-mobile-stepper { display:none; }
    .wiz-mobile-step-btn {
      flex: 1 1 0; min-width: 0; min-height: 36px;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 4px 6px; border-radius: 99px; border: 1px solid transparent;
      background: transparent; cursor: default; font-family: 'Inter', sans-serif;
      transition: background .16s ease, border-color .16s ease;
    }
    .wiz-mobile-step-btn.done { cursor: pointer; }
    .wiz-mobile-step-btn.done:hover { background: ${G.hover}; }
    .wiz-mobile-step-btn.active { background: ${G.meadowSoft}; border-color: ${G.meadowBorder}; }
    .wiz-mobile-step-btn:focus-visible { outline: 2px solid ${G.meadow}; outline-offset: 2px; }
    .wiz-mobile-step-div { width: 12px; height: 2px; border-radius: 99px; background: ${G.border}; flex-shrink: 0; }
    .wiz-mobile-step-div.done { background: ${G.meadowBorder}; }

    /* Panel body — the expandable content area inside CheckPanel and other cards */
    .panel-body { padding:16px 18px; display:flex; flex-direction:column; gap:0; }

    /* Card shell (consistent across panels) */
    .sch-card { background: var(--surface); border-radius:12px; border:1px solid ${G.border}; box-shadow:0 2px 12px rgba(0,0,0,0.03); overflow:hidden; }
    .sch-card-header { display:flex; align-items:center; gap:12px; padding:12px 18px; border-bottom:1px solid ${G.border}; }
    .sch-card-title { font-size:14px; font-weight:800; color:${G.ink}; margin:0; letter-spacing:-0.1px; }
    .sch-card-sub { font-size:11.5px; color:${G.muted}; margin-top:1px; font-weight:500; }
    .sch-card-body { padding:16px 18px; }

    /* Step 1 layout shells */
    .sch-step1-wrap { display:flex; flex-direction:column; height:100%; min-height:0; }
    .sch-step1-grid { display:grid; gap:14px; flex:1; min-height:0; }
    .sch-step1-col { display:flex; flex-direction:column; gap:12px; min-height:0; overflow-y:auto; }
    .sch-step1-col > .sch-card { flex-shrink:0; }
    .sch-saved-card { align-self:stretch; display:flex; flex-direction:column; min-height:0; }
    .sch-saved-scroll { flex:1; overflow-y:auto; min-height:0; overscroll-behavior:contain; }
    .sch-term-preview { display:flex; align-items:center; gap:14px; padding:14px 18px; border-radius:12px; }
    .sch-term-data { padding:14px 18px; display:flex; align-items:center; gap:18px; }
    .sch-term-data-div { width:1px; height:24px; background:${G.border}; flex-shrink:0; }
    .sch-term-data-stats { display:flex; gap:20px; flex:1; flex-wrap:wrap; }
    .sch-term-stat { display:flex; align-items:center; gap:6px; }
    .sch-solve-controls { display:flex; align-items:center; gap:8px; flex-wrap:wrap; justify-content:flex-end; }
    .sch-solve-sub { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .sch-verdict-banner { padding:14px 16px; border-radius:10px; display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; margin-bottom:12px; }
    .sch-verdict-stats { display:flex; gap:16px; flex-shrink:0; flex-wrap:wrap; }
    .sch-inner-tabs { display:flex; gap:8px; margin-bottom:14px; align-items:center; flex-wrap:wrap; }
    .sch-pools-toolbar { display:flex; gap:12px; margin-bottom:16px; align-items:center; flex-wrap:wrap; }
    .sch-pools-table-inner { min-width:480px; }
    .sch-pools-table-head { display:grid; grid-template-columns:24px 1fr 110px 110px 24px; gap:14px; padding:12px 20px; background:${G.hover}; border-bottom:1px solid ${G.border}; position:sticky; top:0; z-index:1; align-items:center; }

    /* Wizard bottom nav */
    .wiz-footer { position:sticky; bottom:0; display:flex; align-items:center; justify-content:space-between; padding:10px 28px; background:var(--surface); backdrop-filter:blur(12px); border-top:1px solid ${G.border}; z-index:40; flex-shrink:0; }
    .wiz-nav-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:11px 24px; border-radius:10px; font-family:'Inter',sans-serif; font-size:13.5px; font-weight:700; cursor:pointer; transition:all .18s; }
    .wiz-nav-btn.back { background: var(--surface); color:${G.muted}; border:1px solid ${G.border}; }
    .wiz-nav-btn.back:hover { background:${G.hover}; color:${G.ink}; border-color:${G.meadowBorder}; }
    .wiz-nav-btn.next { background:${G.meadow}; color:#fff; border:none; box-shadow:0 4px 14px rgba(0,0,0,0.2); }
    .wiz-nav-btn.next:hover { background:${G.meadowDeep}; transform:translateY(-1px); box-shadow:0 6px 20px rgba(0,0,0,0.3); }
    .wiz-nav-btn.next:disabled { opacity:.5; cursor:not-allowed; transform:none; box-shadow:none; }
    .wiz-nav-btn.solve-main { background:${G.meadow}; color:#fff; border:none; box-shadow:0 4px 20px rgba(0,0,0,0.3); padding:13px 32px; font-size:14.5px; }
    .wiz-running-pill { display:flex; align-items:center; gap:8px; padding:10px 18px; border-radius:10px; background:${G.meadowSoft}; border:1px solid ${G.meadowBorder}; }
    .wiz-stop-btn { display:inline-flex; align-items:center; gap:7px; padding:10px 18px; border-radius:10px; border:1.5px solid #FECACA; background:rgba(220, 38, 38, 0.05); color:#EF4444; font-size:13px; font-weight:700; cursor:pointer; font-family:'Inter',sans-serif; transition:all .15s; white-space:nowrap; }
    .wiz-stop-btn:hover:not(:disabled) { background:rgba(239, 68, 68, 0.1); }
    .wiz-stop-btn:disabled { cursor:default; opacity:0.6; }

    .sch-select { padding:9px 36px 9px 14px; border-radius:8px; border:1px solid ${G.border}; background: var(--surface); color:${G.ink}; font-size:13px; font-weight:600; font-family:'Inter',sans-serif; appearance:none; cursor:pointer; outline:none; transition:all .15s; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%234B7060' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E"); background-repeat:no-repeat; background-position:right 12px center; box-shadow:0 1px 3px rgba(0,0,0,0.02); }
    .sch-select:focus, .sch-input:focus { border-color: var(--meadow-text-hover); box-shadow:0 0 0 3px rgba(0,0,0,0.1); }

    .sch-input { padding:9px 14px; border-radius:8px; border:1px solid ${G.border}; background: var(--surface); color:${G.ink}; font-size:13px; font-weight:600; font-family:'Inter',sans-serif; outline:none; transition:all .15s; }
    .sch-input::placeholder { color:${G.muted2}; font-weight:500; }

    .saved-item { display:flex; align-items:center; gap:14px; padding:14px 18px; cursor:pointer; transition:background .15s, border-color .15s; border-bottom:1px solid ${G.borderLight}; background: var(--surface); }
    .saved-item:last-child { border-bottom:none; }
    .saved-item:hover { background:${G.hover}; border-bottom-color:${G.meadowBorder}; }
    .saved-item:hover .saved-name { color: var(--meadow-text); }
    .saved-item:hover .saved-chevron { color: var(--meadow-text); }
    .saved-name-block { flex:1; min-width:0; }
    .saved-name { font-size:13.5px; font-weight:700; color:${G.ink}; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; display:block; transition:color .15s; }
    .saved-sub { font-size:11.5px; color:${G.muted}; font-weight:500; margin-top:2px; display:block; }
    .saved-actions { display:flex; gap:8px; margin-left:auto; flex-shrink:0; align-items:center; }
    .saved-load-btn { display:inline-flex; align-items:center; gap:6px; padding:7px 14px; border-radius:8px; font-size:12.5px; font-weight:700; cursor:pointer; font-family:'Inter',sans-serif; transition:all .15s; background:${G.meadowSoft}; color: var(--meadow-text); border:1px solid ${G.meadowBorder}; }
    .saved-load-btn:hover:not(:disabled) { background:${G.meadow}; color:#fff; border-color: var(--meadow-text); }
    .saved-load-btn:disabled { opacity:.5; cursor:not-allowed; }
    .saved-del-btn { width:32px; height:32px; display:inline-flex; align-items:center; justify-content:center; border-radius:8px; cursor:pointer; font-family:'Inter',sans-serif; transition:all .15s; background:#FEF2F2; color:#DC2626; border:1px solid #FECACA; flex-shrink:0; }
    .saved-del-btn:hover:not(:disabled) { background:#FEE2E2; border-color:#FCA5A5; }
    .saved-del-btn:disabled { opacity:.4; cursor:not-allowed; }
    .saved-chevron { color:${G.muted2}; transition:color .15s; flex-shrink:0; }
    .saved-current-badge { font-size:10px; font-weight:800; padding:2px 8px; border-radius:99px; background:${G.meadow}; color:#fff; letter-spacing:.3px; text-transform:uppercase; flex-shrink:0; }

    .r-tab { display:inline-flex; align-items:center; gap:5px; padding:8px 16px; border-radius:8px; font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600; cursor:pointer; transition:all .15s; border:1px solid ${G.border}; background: var(--surface); color:${G.muted}; box-shadow:0 1px 2px rgba(0,0,0,0.02); }
    .r-tab.active { background:${G.meadow}; color:#fff; border-color: var(--meadow-text); box-shadow:0 3px 10px rgba(0,0,0,0.25); }
    .r-tab:hover:not(.active) { background:${G.hover}; border-color:${G.meadowBorder}; color:${G.ink}; }

    .r-stat { flex:1; display:flex; flex-direction:column; align-items:center; padding:10px 8px; border-radius:10px; border:1px solid; transition:transform .15s, box-shadow .15s; background: var(--surface); }
    .r-stat.clickable { cursor:pointer; }
    .r-stat.clickable:hover { transform:translateY(-2px); box-shadow:0 6px 16px rgba(0,0,0,0.06); }

    .course-row { border-bottom:1px solid ${G.borderLight}; transition:background .15s; cursor:pointer; background: var(--surface); }
    .course-row:hover { background:${G.hover}; }
    .course-row:last-child { border-bottom:none; }
    .course-row-main { display:flex; align-items:center; gap:12px; padding:10px 16px; }
    .course-row-dot { width:10px; height:10px; border-radius:50%; flex-shrink:0; }
    .course-row-info { flex:1; min-width:0; }
    .course-row-rating { display:flex; flex-direction:column; align-items:flex-end; gap:8px; flex-shrink:0; width:100px; }
    .course-row-status { width:110px; display:flex; justify-content:flex-end; flex-shrink:0; }
    .course-row-chev { width:18px; display:flex; justify-content:flex-end; flex-shrink:0; }

    .star-fill  { fill:${G.meadow}; stroke:${G.meadow}; }
    .star-empty { fill:none; stroke:${G.border}; }

    /* Faculty pool modal */
    .fp-modal-backdrop { position:fixed; inset:0; background:var(--backdrop); display:flex; align-items:center; justify-content:center; z-index:600; backdrop-filter:blur(4px); padding:24px; animation:fadeIn 0.2s ease-out; }
    .fp-modal { background: var(--surface); border-radius:16px; width:100%; max-width:520px; max-height:92dvh; display:flex; flex-direction:column; box-shadow:0 24px 48px rgba(0,0,0,0.25); border:1px solid ${G.border}; animation:slideUp .25s cubic-bezier(0.16, 1, 0.3, 1); overflow:hidden; }
    .fp-modal-head { padding:24px 28px 20px; border-bottom:1px solid ${G.border}; flex-shrink:0; background: var(--surface); }
    .fp-modal-body { overflow-y:auto; flex:1; padding:0 28px 24px; background:${G.bg}; }
    @media (max-width: 900px) {
      .wiz-slide.no-scroll { overflow-y: auto; }
      .sch-step1-wrap { height: auto; min-height: auto; }
      .sch-step1-grid { grid-template-columns: 1fr !important; flex: none; min-height: auto; }
      .sch-step1-col { overflow: visible; flex: none; }
      .sch-saved-card { max-height: 360px; }
    }
    @media (max-width: 767px) {
      .wiz-mobile-stepper {
        display: flex; align-items: center; justify-content: space-between; gap: 4px;
        padding: 6px 10px; background: var(--surface); border-bottom: 1px solid ${G.border};
        flex-shrink: 0; z-index: 15;
      }
      .wiz-mobile-stepper .wiz-step-circle { width: 18px; height: 18px; font-size: 9.5px; }
      .wiz-mobile-stepper .wiz-step-label { font-size: 11px; }
      .wiz-slide { padding: 12px 12px 28px; scroll-padding-bottom: 84px; }
      .wiz-footer {
        padding: 9px 12px 22px; gap: 8px;
        box-shadow: 0 -4px 16px rgba(15, 23, 42, 0.06);
      }
      .wiz-nav-btn, .wiz-nav-btn.solve-main {
        min-height: 40px; padding: 8px 13px; font-size: 12.5px; gap: 5px;
        border-radius: 10px; white-space: nowrap;
      }
      .wiz-running-pill { padding: 7px 10px; gap: 6px; min-height: 38px; font-size: 12px; }
      .wiz-running-pill span { font-size: 12px !important; }
      .wiz-stop-btn { padding: 7px 11px; min-height: 38px; font-size: 12px; gap: 5px; }
      .wiz-step-indicator { font-size: 11.5px !important; white-space: nowrap; }
      .sch-step-header { padding: 11px 13px !important; margin-bottom: 6px !important; border-radius: 11px !important; }
      .sch-step-badge { max-width: 100%; }
      .sch-step-badge > div, .sch-step-badge > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px !important; padding: 3px 10px !important; display: inline-block; }
      .sch-card-header { padding: 11px 13px; flex-wrap: wrap; gap: 8px; }
      .sch-card-body, .panel-body { padding: 12px; }
      .sch-term-preview { padding: 11px 12px; gap: 10px; flex-wrap: wrap; }
      .sch-term-data { flex-direction: column; align-items: stretch; gap: 10px; padding: 12px 13px; }
      .sch-term-data-div { display: none; }
      .sch-term-data-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(84px, 1fr)); gap: 8px; }
      .sch-term-stat {
        flex-direction: column; align-items: flex-start; gap: 2px;
        padding: 8px 10px; border-radius: 8px; background: ${G.bg}; border: 1px solid ${G.borderLight};
      }
      .sch-term-stat-val { font-size: 16px !important; }
      .saved-item { padding: 11px 13px; gap: 10px; }
      .sch-verdict-banner { flex-direction: column; align-items: stretch; gap: 12px; padding: 12px 13px; }
      .sch-verdict-stats {
        display: grid; grid-template-columns: repeat(auto-fit, minmax(64px, 1fr)); gap: 8px;
        padding-top: 10px; border-top: 1px solid ${G.borderLight}; width: 100%;
      }
      .sch-inner-tabs { gap: 6px; }
      .sch-inner-tabs .sch-tabs-spacer { display: none; }
      .r-tab { padding: 7px 11px; font-size: 11.5px; }
      .subtab-btn { padding: 7px 8px; font-size: 11.5px; gap: 5px; }
      .sch-pools-toolbar { gap: 8px; }
      .sch-solve-sub { white-space: normal; overflow: visible; text-overflow: clip; }
      .sch-solve-controls { width: 100%; justify-content: flex-start; }
      .sch-running-card { min-height: 290px !important; padding: 18px 14px !important; }
      .solve-result-body { padding: 14px; align-items: flex-start; flex-wrap: wrap; gap: 12px; }
      .solve-result-actions { padding: 12px 14px; justify-content: stretch; }
      .solve-action-btn { flex: 1 1 130px; justify-content: center; padding: 9px 14px; font-size: 12.5px; }
      .fp-modal-backdrop { padding: 10px; }
      .fp-modal-head { padding: 16px 16px 14px; }
      .fp-modal-body { padding: 0 16px 18px; }
      .fp-frow { flex-wrap: wrap; padding: 12px; }
    }
    @media (max-width: 767px) and (pointer: coarse) {
      .wiz-mobile-step-btn { min-height: 44px; }
      .wiz-nav-btn, .wiz-nav-btn.solve-main, .wiz-stop-btn { min-height: 44px; }
    }
    @media (max-width: 640px) {
      .sch-pools-table-inner { min-width: 0 !important; }
      .sch-pools-table-head { display: none !important; }
      .course-row-main {
        display: grid;
        grid-template-columns: 10px minmax(0, 1fr) auto auto;
        grid-template-areas:
          "dot info status chev"
          ".   rating rating .";
        align-items: center;
        gap: 6px 8px;
        padding: 11px 12px;
      }
      .course-row-dot { grid-area: dot; align-self: start; margin-top: 5px; }
      .course-row-info { grid-area: info; }
      .course-row-status { grid-area: status; width: auto; }
      .course-row-chev { grid-area: chev; width: auto; }
      .course-row-rating {
        grid-area: rating; width: 100%; flex-direction: row; align-items: center; gap: 10px;
      }
      .course-row-rating-bar { flex: 1; min-width: 60px; }
    }
    .fp-frow { display:flex; align-items:center; gap:14px; padding:14px 16px; border-bottom:1px solid ${G.borderLight}; background: var(--surface); border-radius:10px; margin-top:10px; border:1px solid ${G.border}; box-shadow:0 1px 2px rgba(0,0,0,0.02); }
    .fp-frow:last-child { border-bottom:1px solid ${G.border}; }
    .fp-avatar { width:36px; height:36px; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:700; flex-shrink:0; border:1px solid rgba(0,0,0,0.05); }
    .fp-ubar-wrap { flex:1; height:6px; background:${G.borderLight}; border-radius:99px; overflow:hidden; }
    .fp-ubar-fill { height:100%; border-radius:99px; transition:width .5s; }

    .wl-bar-wrap { flex:1; height:6px; background:${G.borderLight}; border-radius:99px; overflow:hidden; }
    .wl-bar-fill { height:100%; border-radius:99px; transition:width .5s; }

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

    .action-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:10px 24px; border-radius:8px; font-family:'Inter',sans-serif; font-size:13px; font-weight:600; cursor:pointer; transition:all .2s; border:none; }
    .action-btn.solve { background:${G.meadow}; color:#fff; box-shadow:0 4px 12px rgba(0,0,0,0.2); }
    .action-btn.solve:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 6px 16px rgba(0,0,0,0.3); background:${G.meadowDeep}; }
    .action-btn.solve:disabled { opacity:0.5; cursor:not-allowed; transform:none; box-shadow:none; }
    .action-btn.save { background:${G.inkMid}; color:#fff; box-shadow:0 4px 12px rgba(0,0,0,0.2); }
    .action-btn.save:hover:not(:disabled) { transform:translateY(-1px); background:${G.ink}; box-shadow:0 6px 16px rgba(0,0,0,0.3); }
    .action-btn.save:disabled { opacity:0.5; cursor:not-allowed; }
    .action-btn.view { background: var(--surface); color:${G.ink}; border:1px solid ${G.border}; box-shadow:0 1px 3px rgba(0,0,0,0.02); }
    .action-btn.view:hover { background:${G.hover}; border-color:${G.meadowBorder}; color: var(--meadow-text); }

    .status-strip { display:flex; align-items:center; gap:12px; padding:14px 20px; border-radius:10px; font-size:13.5px; font-weight:600; font-family:'Inter', sans-serif; }
    .status-strip.running  { background:${G.meadowSoft}; color: var(--meadow-text); border:1px solid ${G.meadowBorder}; }
    .status-strip.complete { background:var(--meadow-soft); color:var(--meadow-deep); border:1px solid var(--meadow-border); }
    .status-strip.failed   { background:rgba(239, 68, 68, 0.1); color:#EF4444; border:1px solid rgba(239, 68, 68, 0.3); }

    /* Step 3 result block */
    .solve-result { border-radius:12px; overflow:hidden; border:1px solid; margin-top:14px; box-shadow: 0 4px 12px rgba(0,0,0,0.05); }
    .solve-result.complete { border-color:${G.meadowBorder}; }
    .solve-result.failed   { border-color:rgba(239, 68, 68, 0.3); }
    .solve-result-body { display:flex; align-items:center; gap:16px; padding:24px 28px; }
    .solve-result-actions { display:flex; flex-wrap:wrap; gap:10px; padding:16px 28px; border-top:1px solid; background: var(--surface); justify-content:flex-end; }
    .solve-result.complete .solve-result-actions { border-color:${G.meadowBorder}; background:var(--bg); }
    .solve-result.failed   .solve-result-actions { border-color:rgba(239, 68, 68, 0.3); background:rgba(239, 68, 68, 0.05); }
    .solve-action-btn { display:inline-flex; align-items:center; gap:8px; padding:10px 20px; border-radius:9px; font-family:'Inter',sans-serif; font-size:13px; font-weight:700; cursor:pointer; transition:all .2s; }
    .solve-action-btn.primary { background:${G.meadow}; color:#fff; border:none; box-shadow:0 4px 12px rgba(0,0,0,0.2); }
    .solve-action-btn.primary:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 6px 16px rgba(0,0,0,0.3); background:${G.meadowDeep}; }
    .solve-action-btn.primary:disabled { opacity:.5; cursor:not-allowed; transform:none; box-shadow:none; }
    .solve-action-btn.ghost { background: var(--surface); color:${G.ink}; border:1px solid ${G.border}; }
    .solve-action-btn.ghost:hover { background:${G.bg}; border-color:${G.meadowBorder}; color: var(--meadow-text); }
    
    .check-btn { display:inline-flex; align-items:center; gap:8px; padding:9px 16px; border-radius:8px; border:1px solid ${G.border}; background: var(--surface); color:${G.ink}; font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600; cursor:pointer; transition:all .15s; box-shadow:0 1px 2px rgba(0,0,0,0.02); white-space:nowrap; }
    .check-btn:hover:not(:disabled) { background:${G.hover}; color: var(--meadow-text); border-color:${G.meadowBorder}; }
    .check-btn:disabled { opacity:.6; cursor:not-allowed; }

    @keyframes pulseGlow { 0% { opacity: 0.3; transform: translate(-50%, -50%) scale(0.95); } 100% { opacity: 0.6; transform: translate(-50%, -50%) scale(1.05); } }
    @keyframes sch-spin { to { transform:rotate(360deg) } }
    @keyframes slideUp { from{opacity:0;transform:translateY(15px) scale(0.98)} to{opacity:1;transform:translateY(0) scale(1)} }
    @keyframes fadeIn { from{opacity:0} to{opacity:1} }
    @keyframes schShimmer { 0%{background-position:-800px 0} 100%{background-position:800px 0} }

    .spin   { animation:sch-spin 1s linear infinite; }
    .fadein { animation:fadeIn .25s cubic-bezier(0.2, 0.8, 0.2, 1) both; }

    /* Sub-tabs inside the Check card (Diagnostic / Faculty Pools / Workload) */
    .subtab-row { display:flex; gap:4px; padding:3px; background:${G.hover}; border-radius:9px; border:1px solid ${G.border}; }
    .subtab-btn { flex:1; display:flex; align-items:center; justify-content:center; gap:6px; padding:7px 12px; border-radius:7px; font-family:'Inter',sans-serif; font-size:12px; font-weight:700; cursor:pointer; transition:all .15s; border:none; background:transparent; color:${G.muted}; }
    .subtab-btn.active { background: var(--surface); color: var(--meadow-text); box-shadow:0 2px 6px rgba(0,0,0,0.08); }
    .subtab-btn:hover:not(.active) { color:${G.ink}; }
    .subtab-count { font-size:10.5px; font-weight:800; padding:1px 7px; border-radius:99; background:${G.borderLight}; color:${G.muted2}; }
    .subtab-btn.active .subtab-count { background:${G.meadowSoft}; color: var(--meadow-text); }

    .diag-check-row { display:flex; align-items:flex-start; gap:12px; padding:10px 0; border-bottom:1px solid ${G.borderLight}; }
    .diag-check-row:last-child { border-bottom:none; }
    .diag-rec { padding:12px 16px; border-radius:10px; display:flex; gap:12px; align-items:flex-start; border:1px solid transparent; transition:transform .15s; }
    .diag-rec:hover { transform:translateY(-1px); }
    @keyframes diag-bar { from { width:0 } }

    /* Toast Notifications — centered within main content area, not full viewport */
    .sch-toast-wrap { 
      position: fixed; 
      bottom: 24px; 
      left: 50%; 
      transform: translateX(-50%);
      /* Offset by sidebar width to center within main content */
      margin-left: 110px; /* Half of normal sidebar width (220px / 2) */
      z-index: 9999; 
      display: flex; 
      flex-direction: column; 
      gap: 10px; 
      align-items: center; 
      pointer-events: none; 
    }
    .sch-toast { display:flex; align-items:center; gap:10px; padding:14px 22px; border-radius:12px; font-family:'Inter',sans-serif; font-size:13.5px; font-weight:600; animation:slideUp .25s cubic-bezier(.4,0,.2,1); white-space:nowrap; pointer-events:auto; box-shadow:0 8px 24px rgba(0,0,0,0.15); }
    .sch-toast.success { background:${G.meadow}; color:#fff; border:1px solid ${G.meadowBorder}; }
    .sch-toast.error   { background: var(--surface); color:#DC2626; border:1px solid #FECACA; }
    .sch-toast.info    { background: var(--surface); color: var(--meadow-text); border:1px solid ${G.meadowBorder}; }

    /* Search */
    .sch-search { padding:9px 14px 9px 36px; border-radius:8px; border:1px solid ${G.border}; font-family:'Inter',sans-serif; font-size:13px; background: var(--surface); color:${G.ink}; outline:none; transition:all .15s; width:100%; box-sizing:border-box; box-shadow:0 1px 3px rgba(0,0,0,0.02); }
    .sch-search:focus { border-color: var(--meadow-text-hover); box-shadow:0 0 0 3px rgba(0,0,0,0.1); }

    /* Delete modal */
    .del-modal-backdrop { position:fixed; inset:0; background:var(--backdrop); display:flex; align-items:center; justify-content:center; z-index:500; backdrop-filter:blur(4px); padding:14px; }
    .del-modal-box { background: var(--surface); border-radius:16px; width:min(100%, 380px); max-height:92dvh; overflow-y:auto; padding:28px; box-shadow:0 24px 48px rgba(0,0,0,0.25); border:1px solid ${G.border}; animation:slideUp .25s cubic-bezier(0.16, 1, 0.3, 1); }
    @media (max-width: 767px) {
      .sch-toast-wrap { margin-left: 0; bottom: calc(82px + env(safe-area-inset-bottom, 0px)); max-width: calc(100dvw - 24px); }
      .sch-toast { white-space: normal; max-width: 100%; font-size: 12.5px; padding: 10px 14px; }
      .del-modal-box { padding: 20px; }
    }

    /* Skeleton */
    .sch-skeleton { background:linear-gradient(90deg, ${G.hover} 25%, ${G.borderLight} 50%, ${G.hover} 75%); background-size:800px 100%; animation:schShimmer 1.4s ease-in-out infinite; border-radius:8px; }
  `
}

/* ─────────────────────────── pure helpers ─────────────────────────── */

export function Skel({ w = '100%', h = 14, r = 7, style = {} }) {
  return <div className="sch-skeleton" style={{ width: w, height: h, borderRadius: r, flexShrink: 0, ...style }} />
}

/* ─────────────────────────── error helpers ─────────────────────────── */

export async function parseError(err, action) {
  let title   = `Failed to ${action}`
  let message = 'An unexpected error occurred. Please try again.'
  let code    = null

  if (err instanceof Response || err?.status) {
    code = err.status ?? null
    const causeMap = {
      400: `Failed to ${action} — invalid request`,
      401: `Failed to ${action} — not authenticated`,
      403: `Failed to ${action} — access denied`,
      404: `Failed to ${action} — endpoint not found`,
      408: `Failed to ${action} — request timed out`,
      409: `Failed to ${action} — data conflict`,
      422: `Failed to ${action} — validation error`,
      429: `Failed to ${action} — too many requests`,
      500: `Failed to ${action} — backend error`,
      502: `Failed to ${action} — bad gateway`,
      503: `Failed to ${action} — server unavailable`,
      504: `Failed to ${action} — gateway timeout`,
    }
    title = causeMap[code] ?? `Failed to ${action} — server error (${code})`
    const detailMap = {
      400: 'The request was rejected as invalid. Check your inputs and try again.',
      401: 'Your session may have expired. Please refresh the page and log in again.',
      403: 'You don\'t have the required permissions to perform this action.',
      404: 'The server endpoint could not be found. The API may have changed.',
      408: 'The server took too long to respond. Check your connection and retry.',
      409: 'This change conflicts with existing data on the server.',
      422: 'Some fields failed validation. Double-check the values you entered.',
      429: 'Too many requests sent in a short time. Wait a moment and try again.',
      500: 'The server ran into an internal error. Try again shortly.',
      502: 'The server gateway is currently misbehaving. Try again shortly.',
      503: 'The service is temporarily unavailable. Try again shortly.',
      504: 'The server took too long to respond. Try again shortly.',
    }
    message = detailMap[code] ?? message
    try {
      const data = err?.response?.data ?? (err.json ? await err.json() : null)
      if (data?.detail) message = data.detail
    } catch { /* ignore */ }
    if (err?.response?.data?.detail) message = err.response.data.detail
  } else if (err instanceof TypeError && err.message.includes('fetch')) {
    title   = `Failed to ${action} — no connection`
    message = 'Could not reach the server. Check your internet connection and try again.'
  } else if (err instanceof Error && err.message) {
    title   = `Failed to ${action} — unexpected error`
    message = err.message
  }

  return { title, message, code }
}

export function ErrorBanner({ error, onDismiss }) {
  if (!error) return null
  return (
    <div className="fadein" style={{
      display: 'flex', alignItems: 'flex-start', gap: 12,
      padding: '14px 16px', borderRadius: 10,
      background: 'rgba(239, 68, 68, 0.05)', border: '1px solid #FECACA',
    }}>
      <div style={{
        width: 32, height: 32, borderRadius: 8, background: 'rgba(239, 68, 68, 0.1)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
      }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#FCA5A5' }}>{error.title}</span>
          {error.code && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'rgba(239, 68, 68, 0.1)', color: '#EF4444', border: '1px solid #FECACA' }}>
              {error.code}
            </span>
          )}
        </div>
        <div style={{ fontSize: 12.5, color: '#EF4444', lineHeight: 1.5 }}>{error.message}</div>
      </div>
      {onDismiss && (
        <button onClick={onDismiss} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#FCA5A5', padding: 4, lineHeight: 0, borderRadius: 6, flexShrink: 0 }}
          onMouseEnter={e => e.currentTarget.style.color = '#EF4444'}
          onMouseLeave={e => e.currentTarget.style.color = '#FCA5A5'}
          title="Dismiss"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      )}
    </div>
  )
}

export function buildReadinessReport(courses, facultyList, minorPrefixes = DEFAULT_MINOR_PREFIXES) {
  const poolMap = {}
  for (const f of facultyList) {
    for (const spec of (f.specializations || [])) {
      const code = (spec.courseCode || '').trim().toUpperCase()
      if (!code) continue
      if (!poolMap[code]) poolMap[code] = []
      poolMap[code].push({ name: f.name || 'Unknown', rating: spec.rating || 1, units: f.units || 0, max_units: f.max_units || 21 })
    }
  }

  const seen = new Map()
  for (const c of courses) {
    const key = (c.courseCode || '').trim().toUpperCase()
    if (key && !seen.has(key)) seen.set(key, c)
  }

  return [...seen.values()].map(c => {
    const code           = (c.courseCode || '').trim().toUpperCase()
    const otherDept      = isOtherDept(code, minorPrefixes)
    const pool           = (poolMap[code] || []).sort((a, b) => b.rating - a.rating)
    const poolSize       = pool.length
    const bestRating     = poolSize > 0 ? pool[0].rating : 0
    const qualifiedPool  = pool.filter(f => f.rating >= 3)
    const qualifiedCount = qualifiedPool.length
    const availablePool  = qualifiedPool.filter(f => f.units < f.max_units)
    const availableCount = availablePool.length

    const ratingDist = {}
    for (const f of pool) ratingDist[f.rating] = (ratingDist[f.rating] || 0) + 1

    const status = otherDept
      ? 'other_dept'
      : poolSize === 0  ? 'no_faculty'
      : bestRating <= 2 ? 'low_quality'
      : qualifiedCount <= 1 ? 'thin'
      : 'ready'

    return { courseCode: c.courseCode, title: c.title, program: c.program, yearLevel: c.yearLevel,
             pool, poolSize, bestRating, qualifiedCount, availableCount, status, otherDept, ratingDist }
  })
}

export function buildWorkloadReport(facultyList) {
  return facultyList
    .map(f => ({
      name: f.name || 'Unknown', units: f.units || 0, max_units: f.max_units || 21,
      pct: Math.min(100, Math.round(((f.units || 0) / (f.max_units || 21)) * 100)),
      status: (f.units || 0) >= (f.max_units || 21) ? 'full' : (f.units || 0) >= (f.max_units || 21) * 0.8 ? 'near' : 'ok',
    }))
    .sort((a, b) => b.pct - a.pct)
}

/* ─────────────────────────── Toast system ─────────────────────────── */

export function useToast() {
  const [toasts, setToasts] = useState([])
  const toast = useCallback((message, type = 'info', duration = 3000) => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), duration)
  }, [])
  return { toasts, toast }
}

export function ToastContainer({ toasts }) {
  const icons = {
    success: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
    error:   <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>,
    info:    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/></svg>,
  }
  return (
    <div className="sch-toast-wrap">
      {toasts.map(t => (
        <div key={t.id} className={`sch-toast ${t.type}`}>
          {icons[t.type]}
          {t.message}
        </div>
      ))}
    </div>
  )
}

/* ─────────────────────────── Delete confirm modal ─────────────────────────── */

export function DeleteModal({ name, onConfirm, onCancel }) {
  return (
    <div className="del-modal-backdrop" onClick={onCancel}>
      <div className="del-modal-box" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 24 }}>
          <div style={{ width: 48, height: 48, borderRadius: 12, background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, border: '1px solid #FECACA' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>
            </svg>
          </div>
          <div>
            <p style={{ fontSize: 18, fontWeight: 800, color: G.ink, margin: 0 }}>Delete schedule?</p>
            <p style={{ fontSize: 13.5, color: G.muted, marginTop: 4 }}>This action cannot be undone.</p>
          </div>
        </div>
        <div style={{ background: G.bg, borderRadius: 10, padding: '14px 16px', marginBottom: 24, border:`1px solid ${G.border}` }}>
          <p style={{ fontSize: 14, color: G.ink, fontWeight: 700, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>"{name}"</p>
        </div>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
          <button onClick={onCancel} style={{ padding: '10px 20px', borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted, fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", transition: 'all .15s' }}
            onMouseOver={e => {e.currentTarget.style.background = G.hover; e.currentTarget.style.color = G.ink}}
            onMouseOut={e => {e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = G.muted}}>
            Cancel
          </button>
          <button onClick={onConfirm} style={{ padding: '10px 20px', borderRadius: 8, border: 'none', background: '#EF4444', color: '#fff', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", boxShadow: '0 4px 12px rgba(220,38,38,0.25)', transition: 'all .15s' }}
            onMouseOver={e => {e.currentTarget.style.background = '#EF4444'; e.currentTarget.style.transform = 'translateY(-1px)'}}
            onMouseOut={e => {e.currentTarget.style.background = '#EF4444'; e.currentTarget.style.transform = 'none'}}>
            Yes, Delete
          </button>
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────── Overwrite confirm modal ───────────────────────── */

export function OverwriteModal({ name, onOverwrite, onRename, onCancel }) {
  const [newName, setNewName] = useState(name + ' (2)')
  const [mode, setMode]       = useState('choice') // 'choice' | 'rename'

  return (
    <div className="del-modal-backdrop" onClick={onCancel}>
      <div className="del-modal-box" onClick={e => e.stopPropagation()}>

        {mode === 'choice' ? (
          <>
            <div style={{ display:'flex', alignItems:'center', gap:16, marginBottom:22 }}>
              <div style={{ width:48, height:48, borderRadius:12, background:'rgba(245, 158, 11, 0.1)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, border:'1px solid #FDE68A' }}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                  <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                </svg>
              </div>
              <div>
                <p style={{ fontSize:17, fontWeight:800, color:G.ink, margin:0 }}>Name already exists</p>
                <p style={{ fontSize:13, color:G.muted, marginTop:4 }}>A schedule named <strong style={{ color:G.ink }}>"{name}"</strong> already exists.</p>
              </div>
            </div>

            <div style={{ display:'flex', flexDirection:'column', gap:10, marginBottom:24 }}>
              <button
                onClick={onOverwrite}
                style={{ display:'flex', alignItems:'center', gap:14, padding:'14px 16px', borderRadius:10, border:`1.5px solid #FECACA`, background:'rgba(220, 38, 38, 0.05)', cursor:'pointer', fontFamily:"'Inter',sans-serif", textAlign:'left', transition:'all .15s' }}
                onMouseEnter={e => { e.currentTarget.style.borderColor='#FCA5A5'; e.currentTarget.style.background='rgba(239, 68, 68, 0.1)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor='rgba(220, 38, 38, 0.25)'; e.currentTarget.style.background='rgba(220, 38, 38, 0.05)' }}
              >
                <div style={{ width:36, height:36, borderRadius:9, background:'rgba(239, 68, 68, 0.1)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2.5"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/></svg>
                </div>
                <div>
                  <div style={{ fontSize:13.5, fontWeight:700, color:'#EF4444' }}>Overwrite</div>
                  <div style={{ fontSize:12, color:G.muted, marginTop:1 }}>Replace the existing schedule — this cannot be undone.</div>
                </div>
              </button>

              <button
                onClick={() => setMode('rename')}
                style={{ display:'flex', alignItems:'center', gap:14, padding:'14px 16px', borderRadius:10, border:`1.5px solid ${G.meadowBorder}`, background:G.meadowSoft, cursor:'pointer', fontFamily:"'Inter',sans-serif", textAlign:'left', transition:'all .15s' }}
                onMouseEnter={e => { e.currentTarget.style.borderColor=G.meadow; e.currentTarget.style.background='var(--meadow-border)' }}
                onMouseLeave={e => { e.currentTarget.style.borderColor=G.meadowBorder; e.currentTarget.style.background=G.meadowSoft }}
              >
                <div style={{ width:36, height:36, borderRadius:9, background:'var(--meadow-border)', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--meadow-text)" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </div>
                <div>
                  <div style={{ fontSize:13.5, fontWeight:700, color: 'var(--meadow-text)' }}>Save with a new name</div>
                  <div style={{ fontSize:12, color:G.muted, marginTop:1 }}>Keep the existing schedule and save this one separately.</div>
                </div>
              </button>
            </div>

            <div style={{ display:'flex', justifyContent:'flex-end' }}>
              <button onClick={onCancel}
                style={{ padding:'9px 20px', borderRadius:8, border:`1px solid ${G.border}`, background: 'var(--surface)', color:G.muted, fontSize:13, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif" }}>
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:20 }}>
              <button onClick={() => setMode('choice')} style={{ background:'none', border:'none', cursor:'pointer', color:G.muted, display:'flex', padding:4, borderRadius:6 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
              </button>
              <p style={{ fontSize:16, fontWeight:800, color:G.ink, margin:0 }}>Save with new name</p>
            </div>

            <label style={{ fontSize:11.5, fontWeight:700, color:G.muted2, textTransform:'uppercase', letterSpacing:'.6px', display:'block', marginBottom:7 }}>
              Schedule Name
            </label>
            <input
              autoFocus
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && newName.trim() && onRename(newName.trim())}
              style={{ width:'100%', padding:'10px 13px', borderRadius:9, border:`1.5px solid ${G.border}`, fontSize:13.5, fontFamily:"'Inter',sans-serif", outline:'none', boxSizing:'border-box', marginBottom:20, transition:'border-color .15s' }}
              onFocus={e => e.target.style.borderColor = G.meadow}
              onBlur={e => e.target.style.borderColor = G.border}
            />

            <div style={{ display:'flex', gap:10, justifyContent:'flex-end' }}>
              <button onClick={onCancel}
                style={{ padding:'9px 20px', borderRadius:8, border:`1px solid ${G.border}`, background: 'var(--surface)', color:G.muted, fontSize:13, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif" }}>
                Cancel
              </button>
              <button onClick={() => newName.trim() && onRename(newName.trim())} disabled={!newName.trim()}
                style={{ padding:'9px 22px', borderRadius:8, border:'none', background:G.meadow, color: '#fff', fontSize:13, fontWeight:700, cursor:'pointer', fontFamily:"'Inter',sans-serif", boxShadow:`0 3px 12px rgba(0,0,0,.25)`, opacity: newName.trim() ? 1 : 0.5 }}>
                Save
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function MiniStars({ rating, size = 12 }) {
  return (
    <span style={{ display:'inline-flex', gap:2 }}>
      {[1,2,3,4,5].map(s => (
        <svg key={s} width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.5" className={s <= rating ? 'star-fill' : 'star-empty'}>
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
        </svg>
      ))}
    </span>
  )
}

export function FacultyPoolModal({ item, onClose }) {
  if (!item) return null
  const meta = STATUS_META[item.status]
  const qualified   = item.pool.filter(f => f.rating >= 3)
  const unqualified = item.pool.filter(f => f.rating < 3)

  const mkIni = name => (name || '').split(/\s+/).filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()

  return (
    <div className="fp-modal-backdrop" onClick={onClose}>
      <div className="fp-modal" onClick={e => e.stopPropagation()}>
        <div className="fp-modal-head">
          <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:14 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom:8 }}>
                <span style={{ fontFamily:'monospace', fontSize:15, fontWeight:800, color:G.ink }}>{item.courseCode}</span>
                <span style={{ fontSize:11.5, fontWeight:700, padding:'3px 10px', borderRadius:99, background:meta.bg, color:meta.color, border:`1px solid ${meta.border}`, flexShrink:0 }}>{meta.label}</span>
              </div>
              <p style={{ fontSize:16, fontWeight:600, color:G.ink, marginBottom:16, lineHeight:1.4 }}>{item.title || '—'}</p>
              <div style={{ display:'flex', gap:24 }}>
                {[
                  { val: item.poolSize,       label: 'in pool',          c: G.inkMid },
                  { val: item.qualifiedCount,  label: 'qualified (≥ 3)',  c: G.meadow },
                  { val: item.availableCount,  label: 'available',        c: '#38BDF8' },
                ].map(s => (
                  <div key={s.label}>
                    <span style={{ fontSize:22, fontWeight:800, color:s.c, lineHeight:1 }}>{s.val}</span>
                    <span style={{ fontSize:12, color:G.muted, marginLeft:6, fontWeight:600 }}>{s.label}</span>
                  </div>
                ))}
              </div>
            </div>
            <button onClick={onClose} style={{ width:36, height:36, borderRadius:10, border:`1px solid ${G.border}`, background: 'var(--surface)', cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', fontSize:20, flexShrink:0, lineHeight:0, transition:'all .15s' }}
              onMouseOver={e => {e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'}}
              onMouseOut={e => {e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border}}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>

        <div className="fp-modal-body">
          {item.pool.length === 0 ? (
            <div style={{ textAlign:'center', padding:'40px 0', color:G.muted, fontSize:14, fontWeight: 500 }}>No faculty assigned to this course yet.</div>
          ) : (
            <>
              {qualified.length > 0 && (
                <div style={{ marginTop:24 }}>
                  <p style={{ fontSize:11.5, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'.8px', marginBottom:12 }}>Qualified faculty — eligible for assignment</p>
                  {qualified.map((f, i) => {
                    const isFull = f.units >= f.max_units
                    const pct    = Math.min(100, Math.round((f.units / f.max_units) * 100))
                    const barCol = isFull ? '#EF4444' : pct > 80 ? '#F59E0B' : G.meadow
                    return (
                      <div key={i} className="fp-frow" style={{ opacity: isFull ? 0.6 : 1 }}>
                        <div className="fp-avatar" style={{ background:RATING_BG[f.rating], color:RATING_COLORS[f.rating] }}>{mkIni(f.name)}</div>
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                            <span style={{ fontSize:13.5, fontWeight:700, color:G.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{f.name}</span>
                            <div style={{ display:'flex', alignItems:'center', gap:10, flexShrink:0, marginLeft:8 }}>
                              {isFull && <span style={{ fontSize:10.5, fontWeight:800, padding:'2px 8px', borderRadius:99, background:'rgba(239, 68, 68, 0.1)', color:'#EF4444', border: '1px solid #FECACA' }}>At cap</span>}
                              <span style={{ fontSize:11.5, fontWeight:700, padding:'3px 10px', borderRadius:99, background:RATING_BG[f.rating], color:RATING_COLORS[f.rating], border: `1px solid ${RATING_COLORS[f.rating]}30` }}>{RATING_LABELS[f.rating]}</span>
                              <MiniStars rating={f.rating} size={12} />
                            </div>
                          </div>
                          <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                            <div className="fp-ubar-wrap"><div className="fp-ubar-fill" style={{ width:`${pct}%`, background:barCol }} /></div>
                            <span style={{ fontSize:11.5, fontWeight:700, color:barCol, whiteSpace:'nowrap' }}>{f.units}/{f.max_units} units</span>
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {unqualified.length > 0 && (
                <div style={{ marginTop:28 }}>
                  <p style={{ fontSize:11.5, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'.8px', marginBottom:12 }}>Below threshold — not eligible</p>
                  {unqualified.map((f, i) => (
                    <div key={i} className="fp-frow" style={{ opacity:0.6, background: G.hover, borderColor: G.borderLight, boxShadow: 'none' }}>
                      <div className="fp-avatar" style={{ background: 'var(--surface)', color:G.muted2, border: `1px solid ${G.border}` }}>{mkIni(f.name)}</div>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                          <span style={{ fontSize:13.5, fontWeight:600, color:G.muted, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{f.name}</span>
                          <span style={{ fontSize:11.5, fontWeight:700, padding:'3px 10px', borderRadius:99, background: 'var(--surface)', color:G.muted2, flexShrink:0, marginLeft:8, border: `1px solid ${G.border}` }}>{RATING_LABELS[f.rating]}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                  <p style={{ fontSize:12, color:G.muted, marginTop:16, lineHeight:1.5, background:G.bg, padding:'12px 16px', borderRadius:10, border: `1px dashed ${G.border}` }}>
                    Faculty need a rating of Competent (3) or above to be auto-scheduled. They can still be manually assigned later.
                  </p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function CourseRow({ item, onOpenModal }) {
  const meta = STATUS_META[item.status]

  const canOpen = item.poolSize > 0 && !item.otherDept
  const total = item.poolSize || 1
  const ratingSegs = [5,4,3,2,1].filter(r => item.ratingDist?.[r])

  return (
    <div className="course-row">
      <div className="course-row-main"
        onClick={() => canOpen && onOpenModal(item)}
        style={{ cursor: canOpen ? 'pointer' : 'default' }}>

        <div className="course-row-dot" style={{ background:meta.color, boxShadow:`0 0 0 2px ${meta.bg}` }} />

        <div className="course-row-info">
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:6, flexWrap:'wrap' }}>
            <span style={{ fontSize:14, fontWeight:800, color:G.ink, fontFamily:'monospace' }}>{item.courseCode}</span>
            {item.otherDept && <span style={{ fontSize:10.5, fontWeight:700, padding:'2px 8px', borderRadius:99, background:G.hover, color:G.muted2, border: `1px solid ${G.border}` }}>Ext. dept</span>}
          </div>
          <span style={{ fontSize:13, color:G.muted, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', display:'block', fontWeight:500 }}>{item.title || '—'}</span>
        </div>

        {!item.otherDept && (
          <div className="course-row-rating">
            <div className="course-row-rating-bar" style={{ display:'flex', height:6, borderRadius:99, overflow:'hidden', gap:2, width:'100%', background: G.borderLight }}>
              {ratingSegs.length === 0
                ? <div style={{ flex:1, background:G.borderLight, borderRadius:99 }} />
                : ratingSegs.map(r => (
                    <div key={r} style={{ flex: item.ratingDist[r] / total, background: r >= 3 ? RATING_COLORS[r] : '#E5E7EB', borderRadius:99 }}
                      title={`${item.ratingDist[r]}× ${RATING_LABELS[r]}`} />
                  ))
              }
            </div>
            <span style={{ fontSize:11.5, fontWeight:600, color:G.muted2, whiteSpace:'nowrap', flexShrink:0 }}>
              {item.qualifiedCount}/{item.poolSize} qual.
            </span>
          </div>
        )}

        <div className="course-row-status">
          <span style={{ fontSize:11.5, fontWeight:700, padding:'5px 12px', borderRadius:99, whiteSpace:'nowrap', background:meta.bg, color:meta.color, border:`1px solid ${meta.border}` }}>{meta.label}</span>
        </div>

        <div className="course-row-chev">
          {canOpen && (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          )}
        </div>
      </div>
    </div>
  )
}

export function WorkloadRow({ f }) {
  const barColor = f.status === 'full' ? '#EF4444' : f.status === 'near' ? '#F59E0B' : G.meadow
  return (
    <div style={{ display:'flex', alignItems:'center', gap:14, padding:'12px 0', borderBottom:`1px solid ${G.borderLight}` }}>
      <div style={{ width:32, height:32, borderRadius:'50%', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:700,
        background: f.status === 'full' ? 'rgba(239, 68, 68, 0.1)' : f.status === 'near' ? 'rgba(245, 158, 11, 0.1)' : G.meadowSoft, color: barColor, border: `1px solid ${f.status === 'full' ? 'rgba(220, 38, 38, 0.25)' : f.status === 'near' ? 'rgba(245, 158, 11, 0.25)' : G.meadowBorder}` }}>
        {f.name.split(' ').map(n => n[0]).join('').slice(0,2).toUpperCase()}
      </div>
      <span style={{ fontSize:13.5, fontWeight:600, color:G.ink, flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', minWidth:0 }}>{f.name}</span>
      <div className="wl-bar-wrap" style={{ maxWidth:100, height: 8 }}><div className="wl-bar-fill" style={{ width:`${f.pct}%`, background:barColor }} /></div>
      <span style={{ fontSize:13, fontWeight:700, color:barColor, whiteSpace:'nowrap', minWidth:46, textAlign:'right' }}>{f.units}/{f.max_units}</span>
    </div>
  )
}

export function PhaseTimeline({ currentPhaseIdx, phaseName, phaseDetail, status, progress, order, defaultOrder, onReorder, onReset, editable }) {
  const idle = status === 'idle', done = status === 'complete', running = status === 'running'
  const phaseKeys = (order && order.length ? order : DEFAULT_PHASE_KEYS)
  const phases = phaseKeys.map(k => PHASE_BY_KEY[k]).filter(Boolean)
  const isDefaultOrder = !defaultOrder || (phaseKeys.length === defaultOrder.length && phaseKeys.every((k, i) => k === defaultOrder[i]))
  const canEdit = !!editable

  const activeStepLabel = currentPhaseIdx >= 0 && currentPhaseIdx < phases.length
    ? `Phase ${currentPhaseIdx + 1} of ${phases.length} — ${phaseName || phases[currentPhaseIdx]?.label}`
    : (phaseName || 'Preparing solver…')

  return (
    <div className="fadein">
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:10, gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ display:'flex', alignItems:'center', gap:7 }}>
            {running && (
              <span style={{ width:8, height:8, borderRadius:'50%', background:G.meadow, flexShrink:0, boxShadow:`0 0 0 3px ${G.meadowSoft}` }} />
            )}
            <span style={{ fontSize:13.5, fontWeight:700, color: idle ? G.muted2 : G.ink }}>
              {idle ? `${phases.length} scheduling phases` : done ? 'All phases complete' : activeStepLabel}
            </span>
          </div>
          {running && phaseDetail && (
            <div style={{ fontSize:12, color:G.muted, fontWeight:500, marginTop:3 }}>
              {phaseDetail}
            </div>
          )}
        </div>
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
                    : phaseActive ? <div style={{ width:10, height:10, borderRadius:'50%', background:"var(--meadow-text)" }} /> : null}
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
   - Mouse/touch: grab the handle and drag; a live insertion line previews
     where the phase will land, and the list reorders as you pass over rows.
   - Keyboard: focus the handle, press Enter/Space to "pick up" the row,
     Arrow Up/Down to move it, Enter/Space again (or Escape) to drop it. */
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

export function SavedItem({ name, academicYear, semester, finalized, onLoad, onDelete, loading, isCurrent }) {
  // Subtitle comes from the schedule's actual stored metadata (academicYear /
  // semester), not from parsing an "A.Y. XXXX-XXXX, ..." prefix out of the
  // name. That parsing approach silently dropped the subtitle for any
  // schedule saved under a raw name (e.g. "test1") that never had the A.Y.
  // baked into it, even though the metadata existed in Firestore all along.
  const subLine = [
    academicYear ? `A.Y. ${academicYear}` : null,
    semester || null,
  ].filter(Boolean).join(' • ') || null

  return (
    <div className="saved-item fadein" onClick={() => onLoad(name)}>
      <div className="saved-name-block">
        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom: subLine ? 2 : 0 }}>
          <span className="saved-name">{name}</span>
          {isCurrent && <span className="saved-current-badge">Active</span>}
          {finalized && (
            <span style={{ display:'inline-flex', alignItems:'center', gap:3, padding:'1px 7px', borderRadius:99, fontSize:9.5, fontWeight:700, background:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'1px solid var(--meadow-border)', flexShrink:0 }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
              Finalized
            </span>
          )}
        </div>
        {subLine && <span className="saved-sub">{subLine}</span>}
      </div>
      <div className="saved-actions">
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(name); }}
          disabled={loading}
          title="Delete schedule"
          style={{ width:30, height:30, borderRadius:8, border:'1.5px solid #FFD0D0', background:'rgba(220, 38, 38, 0.1)', color:'#EF4444', display:'inline-flex', alignItems:'center', justifyContent:'center', cursor:'pointer', padding:0, flexShrink:0, transition:'background .15s, color .15s', opacity: loading ? 0.4 : 1 }}
          onMouseEnter={e => { e.currentTarget.style.background='#EF4444'; e.currentTarget.style.color='#fff' }}
          onMouseLeave={e => { e.currentTarget.style.background='rgba(220, 38, 38, 0.1)'; e.currentTarget.style.color='#EF4444' }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
            <path d="M10 11v6M14 11v6"/>
          </svg>
        </button>
        {loading
          ? <svg className="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--meadow-text)" strokeWidth="2.5" style={{ marginLeft: 4, flexShrink:0 }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
          : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5" style={{ marginLeft: 4, flexShrink:0 }}><polyline points="9 18 15 12 9 6"/></svg>
        }
      </div>
    </div>
  )
}

export function CheckPanel({ semester }) {
  const { department } = useDepartment()
  const minorPrefixes = useMemo(
    () => (Array.isArray(department?.minorPrefixes) ? department.minorPrefixes : DEFAULT_MINOR_PREFIXES),
    [department]
  )
  const [expanded, setExpanded] = useState(true)
  const [subtab, setSubtab] = useState('diagnostic')

  const [diag,        setDiag]        = useState(null)
  const [diagLoading,  setDiagLoading]  = useState(false)
  const [diagError,    setDiagError]    = useState(null)
  const [diagTab,      setDiagTab]      = useState('checks')
  const [diagSemester,  setDiagSemester] = useState(null)

  const [readiness,    setReadiness]    = useState(null)
  const [workload,     setWorkload]     = useState(null)
  const [poolLoading,  setPoolLoading]  = useState(false)
  const [poolError,    setPoolError]    = useState(null)
  const [poolSemester, setPoolSemester] = useState(null)
  const [filterTab,    setFilterTab]    = useState('all')
  const [showOtherDept, setShowOtherDept] = useState(false)
  const [modalItem,    setModalItem]     = useState(null)
  const [courseSearch, setCourseSearch] = useState('')

  async function runDiagnostic() {
    setDiagLoading(true); setDiagError(null)
    try {
      const data = await getPreDiagnostic(semester)
      setDiag(data)
      setDiagSemester(semester)
    } catch (err) {
      setDiagError(await parseError(err, 'run pre-diagnostic check'))
    } finally {
      setDiagLoading(false)
    }
  }

  async function runPoolCheck() {
    setPoolLoading(true); setPoolError(null)
    try {
      const [facultyList, courseList] = await Promise.all([getFaculty(), getCourses(semester)])
      setReadiness(buildReadinessReport(courseList, facultyList, minorPrefixes))
      setWorkload(buildWorkloadReport(facultyList))
      setPoolSemester(semester)
      setFilterTab('all')
      setCourseSearch('')
    } catch (err) {
      setPoolError(await parseError(err, 'load readiness data'))
    } finally {
      setPoolLoading(false)
    }
  }

  useEffect(() => {
    if (semester) runDiagnostic()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [semester])

  const diagStale = diag && diagSemester !== semester
  const poolStale = readiness && poolSemester !== semester

  const verdict = diag ? (VERDICT_META[diag.verdict] || VERDICT_META.likely_feasible) : null
  const nFail   = diag?.summary?.failCount || 0
  const nWarn   = diag?.summary?.warnCount || 0

  const summary = useMemo(() => {
    if (!readiness) return null
    const myDept = readiness.filter(r => !r.otherDept)
    return {
      ready:       myDept.filter(r => r.status === 'ready').length,
      thin:        myDept.filter(r => r.status === 'thin').length,
      low_quality: myDept.filter(r => r.status === 'low_quality').length,
      no_faculty:  myDept.filter(r => r.status === 'no_faculty').length,
      total:       myDept.length,
      otherDept:   readiness.filter(r => r.otherDept).length,
    }
  }, [readiness])

  const filteredReadiness = useMemo(() => {
    if (!readiness) return []
    const q = courseSearch.toLowerCase().trim()
    return readiness.filter(r => {
      if (r.otherDept) return false
      const matchTab = filterTab === 'issues' ? r.status !== 'ready' : filterTab === 'ready' ? r.status === 'ready' : true
      const matchSearch = !q || r.courseCode.toLowerCase().includes(q) || (r.title || '').toLowerCase().includes(q)
      return matchTab && matchSearch
    })
  }, [readiness, filterTab, courseSearch])

  const otherDeptReadiness = useMemo(() => {
    if (!readiness) return []
    const q = courseSearch.toLowerCase().trim()
    return readiness.filter(r => r.otherDept && (!q || r.courseCode.toLowerCase().includes(q) || (r.title || '').toLowerCase().includes(q)))
  }, [readiness, courseSearch])

  const issueCount      = summary ? summary.thin + summary.low_quality + summary.no_faculty : 0
  const overloadedCount = workload ? workload.filter(f => f.status === 'full').length : 0

  const rollup = (() => {
    if (diagLoading) return { label: 'Checking…', color: G.muted2, bg: G.hover, border: G.border, spin: true }
    if (diagError)   return { label: 'Check failed', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.1)', border: 'rgba(220, 38, 38, 0.25)' }
    if (!diag)       return null
    return { label: verdict.label, color: verdict.color, bg: verdict.bg, border: verdict.border, icon: verdict.icon }
  })()

  return (
    <div className="sch-card fadein">
      <div className="sch-card-header" onClick={() => setExpanded(v => !v)} style={{ cursor: 'pointer' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 className="sch-card-title">Check Readiness</h2>
            <ReadinessInfoBadge
              title="About Check Readiness"
              label="What Check Readiness checks"
            >
              Verifies that courses, operating hours, lecture/lab rooms, scheduling policy pools, and qualified faculty are ready before running the solver.
            </ReadinessInfoBadge>
          </div>
          <p className="sch-card-sub">Pre-solve feasibility &amp; faculty pool summary</p>
        </div>
        {rollup && (
          <div className="fadein" style={{ display:'flex', alignItems:'center', gap:8, padding:'7px 14px', borderRadius:99, background:rollup.bg, border:`1px solid ${rollup.border}`, flexShrink:0 }}>
            {rollup.spin
              ? <svg className="spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={rollup.color} strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
              : rollup.icon && <span style={{ fontSize:13, fontWeight:800, color:rollup.color }}>{rollup.icon}</span>
            }
            <span style={{ fontSize:12.5, fontWeight:700, color:rollup.color, whiteSpace:'nowrap' }}>{rollup.label}</span>
            {(nFail > 0 || nWarn > 0) && (
              <span style={{ fontSize:11, color:rollup.color, fontWeight:600, opacity: 0.75 }}>
                {nFail > 0 && `${nFail} fail`}{nFail > 0 && nWarn > 0 && ' · '}{nWarn > 0 && `${nWarn} warn`}
              </span>
            )}
          </div>
        )}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5" style={{ flexShrink: 0, transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </div>

      {expanded && (
      <div className="panel-body">
        {/* Sub-tabs */}
        <div className="subtab-row" style={{ marginBottom: 12 }}>
          <button className={`subtab-btn${subtab === 'diagnostic' ? ' active' : ''}`} onClick={() => setSubtab('diagnostic')}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>
            Feasibility
            {diag && <span className="subtab-count">{nFail + nWarn || 'OK'}</span>}
          </button>
          <button className={`subtab-btn${subtab === 'pools' ? ' active' : ''}`} onClick={() => setSubtab('pools')}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
            Faculty Pools
            {summary && <span className="subtab-count">{issueCount}</span>}
          </button>
        </div>

        {/* ── Feasibility (diagnostic) ── */}
        {subtab === 'diagnostic' && (
          <div className="fadein">
            {diagStale && (
              <div style={{ marginBottom: 14, display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, background:'rgba(245, 158, 11, 0.05)', border:'1px solid #FDE68A' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                <span style={{ fontSize:12.5, color:'#92400E', fontWeight:600, flex:1 }}>This result is for a different term. Re-run to refresh.</span>
                <button className="check-btn" onClick={runDiagnostic} disabled={diagLoading} style={{ padding:'6px 12px' }}>Refresh</button>
              </div>
            )}

            {diagLoading && !diag && (
              <div style={{ display:'flex', flexDirection:'column', gap:10, padding:'8px 0' }}>
                <Skel h={56} r={10} /><Skel h={56} r={10} /><Skel h={56} r={10} />
              </div>
            )}

            {diagError && !diagLoading && (
              <div>
                <ErrorBanner error={diagError} onDismiss={() => setDiagError(null)} />
                <button onClick={runDiagnostic} style={{ marginTop: 10, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--meadow-text)', fontSize: 13, fontWeight: 700, fontFamily: "'Inter',sans-serif", padding: 0 }}>
                  Retry check →
                </button>
              </div>
            )}

            {diag && !diagLoading && (
              <div>
                {/* Verdict header */}
                <div className="sch-verdict-banner" style={{ background: verdict.bg, border: `1px solid ${verdict.border}` }}>
                  <div style={{ display:'flex', alignItems:'center', gap:14, minWidth:0 }}>
                    <div style={{ width:44, height:44, borderRadius:11, background:verdict.color, color: '#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, fontWeight:800, flexShrink:0, boxShadow: '0 2px 8px rgba(0,0,0,0.1)' }}>
                      {verdict.icon}
                    </div>
                    <div style={{ minWidth:0 }}>
                      <div style={{ fontSize:15, fontWeight:800, color:verdict.color }}>{verdict.label}</div>
                      <div style={{ fontSize:12.5, color:G.ink, marginTop:2, maxWidth:480, fontWeight: 500 }}>{diag.verdictDetail}</div>
                    </div>
                  </div>
                  <div className="sch-verdict-stats">
                    {[
                      { val:diag.summary.totalCourses,  label:'Courses'  },
                      { val:diag.summary.totalSections, label:'Sections' },
                      { val:diag.summary.totalFaculty,  label:'Faculty'  },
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
                      chipText={`Policy · max ${diag.policy.maxSessionsPerDay}/day`}
                      title="Active Scheduling Policy"
                      items={diag.policy.rules.map(r => ({ key: r.key, label: r.label, text: r.summary }))}
                      note={`Max ${diag.policy.maxSessionsPerDay} physical sessions per day per section (Settings → Scheduling policy).`}
                    />
                  )}
                  <ReadinessInfoBadge
                    chipText="About this check"
                    title="Static Pre-Diagnostic Scope"
                  >
                    Static structural check — catches room, slot pool, and unit shortfalls accurately, while multi-constraint interactions are resolved during the actual solve.
                  </ReadinessInfoBadge>
                </div>

                {/* Inner tabs */}
                <div className="sch-inner-tabs">
                  {[
                    { key:'checks', label:`Checks (${diag.checks.length})` },
                    { key:'recs',   label:`Recommendations (${diag.recommendations.length})` },
                  ].map(t => (
                    <button key={t.key} onClick={() => setDiagTab(t.key)} className={`r-tab ${diagTab === t.key ? 'active' : ''}`}>{t.label}</button>
                  ))}
                  <span className="sch-tabs-spacer" style={{ flex: 1 }} />
                  <button className="check-btn" onClick={runDiagnostic} disabled={diagLoading} style={{ padding: '7px 12px', marginLeft: 'auto' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.2"/></svg>
                    Refresh
                  </button>
                </div>

                {diagTab === 'checks' && (
                  <div>
                    {diag.checks.map((chk, i) => {
                      const cm = CHECK_META[chk.status] || CHECK_META.pass
                      const shortSummary = summarizeReadinessCheck(chk)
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
                                <ReadinessInfoBadge
                                  title={chk.label}
                                  label={`Details for ${chk.label}`}
                                >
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
                    {diag.recommendations.length === 0 && (
                      <div style={{ textAlign:'center', padding:'24px 0', color:G.muted, fontSize:13, fontWeight:500 }}>No recommendations — everything looks good.</div>
                    )}
                    {diag.recommendations.map((rec, i) => {
                      const rm = REC_META[rec.type] || REC_META.suggestion
                      const { short, hasMore } = summarizeRecommendation(rec)
                      const icons = {
                        blocker:    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
                        warning:    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
                        suggestion: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>,
                        success:    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
                      }
                      return (
                        <div key={i} className="diag-rec" style={{ background:rm.bg, borderColor:rm.border, animationDelay:`${i*0.05}s` }}>
                          <div style={{ width:32, height:32, borderRadius:8, background:rm.border, color:rm.color, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginTop:2 }}>
                            {icons[rec.type]}
                          </div>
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
              </div>
            )}
          </div>
        )}

        {/* ── Faculty Pools ── */}
        {subtab === 'pools' && (
          <div className="fadein">
            {poolStale && readiness && (
              <div style={{ marginBottom: 14, display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:8, background:'rgba(245, 158, 11, 0.05)', border:'1px solid #FDE68A' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                <span style={{ fontSize:12.5, color:'#92400E', fontWeight:600, flex:1 }}>This result is for a different term. Re-run to refresh.</span>
                <button className="check-btn" onClick={runPoolCheck} disabled={poolLoading} style={{ padding:'6px 12px' }}>Refresh</button>
              </div>
            )}

            {poolError && (
              <div style={{ marginBottom: 20 }}>
                <ErrorBanner error={poolError} onDismiss={() => setPoolError(null)} />
                <button onClick={runPoolCheck} style={{ marginTop: 10, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--meadow-text)', fontSize: 13, fontWeight: 700, fontFamily: "'Inter',sans-serif", padding: 0 }}>
                  Retry check →
                </button>
              </div>
            )}

            {!readiness && !poolLoading && !poolError && (
              <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:14, padding:'40px 24px', textAlign:'center', background: G.bg, borderRadius: 12, border: `1px dashed ${G.border}` }}>
                <div style={{ width:56, height:56, borderRadius:'50%', background:G.hover, display:'flex', alignItems:'center', justifyContent:'center', border:`1px solid ${G.borderLight}` }}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>
                </div>
                <p style={{ fontSize:14.5, fontWeight:800, color:G.ink, margin:0 }}>Check faculty pools per course</p>
                <p style={{ fontSize:13, color:G.muted, maxWidth:340, lineHeight:1.5, margin:0 }}>See which courses have enough qualified faculty before you solve.</p>
                <button className="check-btn" onClick={runPoolCheck} disabled={poolLoading} style={{ marginTop: 4 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
                  Run check
                </button>
              </div>
            )}

            {poolLoading && !readiness && (
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                <Skel h={70} r={10} /><Skel h={56} r={10} /><Skel h={56} r={10} /><Skel h={56} r={10} />
              </div>
            )}

            {readiness && summary && (
              <div>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:10, flexWrap:'wrap', marginBottom: 14 }}>
                  <ReadinessInfoBadge
                    chipText="Pool status guide"
                    title="Faculty Pool Status Guide"
                    items={[
                      { key: 'ready', label: 'Ready', text: '2 or more qualified specialist faculty available.' },
                      { key: 'thin', label: 'Thin pool', text: 'Only 1 matching specialist — tight if unavailable.' },
                      { key: 'low', label: 'Low quality', text: 'Available faculty have low proficiency ratings.' },
                      { key: 'none', label: 'No faculty', text: 'No faculty currently tagged for this course.' },
                    ]}
                  />
                  <button className="check-btn" onClick={runPoolCheck} disabled={poolLoading}>
                    {poolLoading
                      ? <><svg className="spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Checking…</>
                      : <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-4.2"/></svg>Recheck</>
                    }
                  </button>
                </div>

                {/* Summary tiles */}
                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 110px), 1fr))', gap:10, marginBottom:16 }}>
                  {[
                    { key:'ready',       label:'Ready' },
                    { key:'thin',        label:'Thin pool' },
                    { key:'low_quality', label:'Low quality' },
                    { key:'no_faculty',  label:'No faculty' },
                  ].map(({ key, label }) => {
                    const meta = STATUS_META[key], count = summary[key]
                    const active = count > 0
                    return (
                      <div key={key}
                        className={`r-stat${active ? ' clickable' : ''}`}
                        onClick={() => active && setFilterTab(key === 'ready' ? 'ready' : 'issues')}
                        style={{ background:meta.bg, borderColor: active ? meta.border : G.borderLight, opacity: active ? 1 : 0.5 }}>
                        <span style={{ fontSize:26, fontWeight:800, color:meta.color, lineHeight:1 }}>{count}</span>
                        <span style={{ fontSize:10.5, fontWeight:800, color:meta.color, textAlign:'center', marginTop:4, textTransform:'uppercase', letterSpacing:'0.5px' }}>{label}</span>
                      </div>
                    )
                  })}
                </div>

                {/* Filter tabs + search */}
                <div className="sch-pools-toolbar">
                  <div style={{ display:'flex', gap:6, flexWrap:'wrap', background:G.hover, padding:5, borderRadius:10, border:`1px solid ${G.border}`, flex:'1 1 auto' }}>
                    {[
                      { key:'all',    label:`All (${summary.total})` },
                      ...(issueCount > 0 ? [{ key:'issues', label:`Issues (${issueCount})` }] : []),
                      { key:'ready',  label:`Ready (${summary.ready})` },
                    ].map(t => (
                      <button key={t.key} className={`r-tab${filterTab === t.key ? ' active' : ''}`} onClick={() => setFilterTab(t.key)}>{t.label}</button>
                    ))}
                  </div>
                  <div style={{ position:'relative', flex:'1 1 200px', minWidth:0 }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5"
                      style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}>
                      <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                    </svg>
                    <input className="sch-search" type="text" placeholder="Search by course..." value={courseSearch} onChange={e => setCourseSearch(e.target.value)} />
                  </div>
                </div>

                {/* Course table */}
                <div className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Course faculty readiness pool" style={{ borderRadius:10, border:`1px solid ${G.border}`, maxHeight:340, overflow:'auto', boxShadow:'0 2px 6px rgba(0,0,0,0.04)', background: 'var(--surface)' }}>
                  <div className="sch-pools-table-inner">
                    <div className="sch-pools-table-head">
                      <span />
                      <span style={{ fontSize:11.5, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'.8px' }}>Course</span>
                      <span style={{ fontSize:11.5, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'.8px', textAlign:'right' }}>Pool rating</span>
                      <span style={{ fontSize:11.5, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'.8px', textAlign:'right' }}>Status</span>
                      <span />
                    </div>
                    {filteredReadiness.length === 0
                      ? <div style={{ padding:'40px 20px', textAlign:'center', color:G.muted, fontSize:13.5, fontWeight: 500 }}>
                          {courseSearch ? `No courses match "${courseSearch}".` : 'No courses match this filter.'}
                        </div>
                      : filteredReadiness.map(item => <CourseRow key={item.courseCode} item={item} onOpenModal={setModalItem} />)
                    }
                  </div>
                </div>

                {/* Externally managed courses */}
                {summary.otherDept > 0 && (
                  <div style={{ marginTop:20, borderRadius:12, border:`1px solid ${G.border}`, overflow:'hidden' }}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setShowOtherDept(v => !v)}
                      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowOtherDept(v => !v) } }}
                      style={{ width:'100%', padding:'14px 18px', background:G.hover, cursor:'pointer', display:'flex', alignItems:'center', gap:10, fontFamily:"'Inter',sans-serif" }}>
                      <div style={{ width:30, height:30, borderRadius:8, background:G.borderLight, display:'flex', alignItems:'center', justifyContent:'center', color:G.inkMid, border: `1px solid ${G.border}`, flexShrink:0 }}>
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                          <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
                          <rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>
                        </svg>
                      </div>
                      <span style={{ fontSize:13.5, fontWeight:700, color:G.ink, flex:1, textAlign:'left', minWidth:0 }}>Externally Managed Courses</span>
                      <ReadinessInfoBadge
                        title="Externally Managed Courses"
                        label="About externally managed courses"
                      >
                        {minorPrefixes.length
                          ? `${minorPrefixes.join(', ')} courses are staffed by other departments and skipped by the department faculty assigner.`
                          : 'No minor-course prefixes are configured for this department.'}
                      </ReadinessInfoBadge>
                      <span style={{ fontSize:11.5, padding:'3px 10px', borderRadius:99, background:G.borderLight, color:G.inkMid, fontWeight:800, border: `1px solid ${G.border}` }}>{summary.otherDept}</span>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={G.muted2} strokeWidth="2.5"
                        style={{ flexShrink:0, transform: showOtherDept ? 'rotate(180deg)' : 'none', transition:'transform 0.18s', marginLeft:2 }}>
                        <polyline points="6 9 12 15 18 9"/>
                      </svg>
                    </div>
                    {showOtherDept && (
                      <div className="fadein" style={{ borderTop:`1px solid ${G.border}`, maxHeight:320, overflowY:'auto', background: 'var(--surface)' }}>
                        {otherDeptReadiness.map(item => <CourseRow key={item.courseCode} item={item} onOpenModal={setModalItem} />)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {modalItem && <FacultyPoolModal item={modalItem} onClose={() => setModalItem(null)} />}
    </div>
  )
}

/* ─────────────────────────── Wizard top bar ─────────────────────────── */

export function WizTopBar({ step, onStepClick }) {
  const steps = [
    { n: 1, label: 'Configure' },
    { n: 2, label: 'Readiness' },
    { n: 3, label: 'Solve' },
  ]
  return (
    <div className="wiz-topbar">
      <div id="tour-sch-wizard" className="wiz-steps fadein">
        {steps.map((s, i) => {
          const state = s.n < step ? 'done' : s.n === step ? 'active' : 'todo'
          return (
            <div key={s.n} style={{ display:'flex', alignItems:'center', gap:4 }}>
              <div className={`wiz-step-node ${state}`} onClick={() => state === 'done' && onStepClick(s.n)}>
                <div className={`wiz-step-circle ${state}`}>
                  {state === 'done'
                    ? <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                    : s.n}
                </div>
                <span className={`wiz-step-label ${state}`}>{s.label}</span>
              </div>
              {i < steps.length - 1 && <div className={`wiz-step-div${state === 'done' ? ' done' : ''}`} />}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function WizMobileStepper({ step, onStepClick }) {
  const steps = [
    { n: 1, label: 'Configure' },
    { n: 2, label: 'Readiness' },
    { n: 3, label: 'Solve' },
  ]
  return (
    <nav className="wiz-mobile-stepper" aria-label="Wizard steps">
      {steps.map((s, i) => {
        const state = s.n < step ? 'done' : s.n === step ? 'active' : 'todo'
        return (
          <div key={s.n} style={{ display:'flex', alignItems:'center', flex: i < steps.length - 1 ? 1 : '0 1 auto', minWidth:0, gap:4 }}>
            <button
              type="button"
              className={`wiz-mobile-step-btn ${state}`}
              disabled={state !== 'done'}
              aria-current={state === 'active' ? 'step' : undefined}
              onClick={() => state === 'done' && onStepClick(s.n)}
            >
              <span className={`wiz-step-circle ${state}`} aria-hidden="true">
                {state === 'done'
                  ? <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                  : s.n}
              </span>
              <span className={`wiz-step-label ${state}`}>{s.label}</span>
            </button>
            {i < steps.length - 1 && <span className={`wiz-mobile-step-div${state === 'done' ? ' done' : ''}`} aria-hidden="true" />}
          </div>
        )
      })}
    </nav>
  )
}

/* ────────────────────── compact step header + generic icon ────────────────────── */

export function CalendarIcon({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/>
      <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
    </svg>
  )
}

export function StepHeader({ number, title, subtitle, badge }) {
  return (
    <div className="sch-step-header" style={{ display:'flex', alignItems:'center', flexWrap:'wrap', gap:'8px 12px', padding:'16px 22px', borderRadius:14,
      background: `linear-gradient(135deg, ${G.meadowDeep}, ${G.meadow})`, 
      boxShadow: '0 4px 14px rgba(0,0,0,0.15)',
      marginBottom:16, position:'relative', overflow:'hidden', flexShrink: 0 }}>
      
      {/* Decorative background circle */}
      <div style={{ position:'absolute', top:-30, right:-20, width:100, height:100, borderRadius:'50%', background:'rgba(255,255,255,0.05)', pointerEvents:'none' }} />
      
      <div style={{ width:32, height:32, borderRadius:'50%', background: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.3)',
        display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, fontWeight:800, color: '#fff', flexShrink:0, zIndex: 1 }}>
        {number}
      </div>
      <div style={{ flex:'1 1 180px', minWidth:0, zIndex: 1 }}>
        <div style={{ fontSize:16, fontWeight:800, color: '#fff', letterSpacing:'-0.3px', fontFamily:"'Poppins',sans-serif" }}>{title}</div>
        <div style={{ fontSize:12.5, color: 'rgba(255,255,255,0.8)', fontWeight:500, marginTop:2 }}>{subtitle}</div>
      </div>
      {badge && <div className="sch-step-badge" style={{ zIndex: 1, maxWidth: '100%' }}>{badge}</div>}
    </div>
  )
}

/* ─────────────────────────── Step 1 slide ─────────────────────────── */

export function Step1Configure({ scheduleNamePreset, setScheduleNamePreset, scheduleNameCustom, setScheduleNameCustom,
  customSemester, setCustomSemester, customAcademicYear, setCustomAcademicYear,
  setSaved, targetSemester, effectiveScheduleName, status,
  termStats, termStatsLoading, savedList, loadingList, loadingItem, onLoad, currentScheduleName, onDelete }) {

  const sc = { from: G.meadowDeep, to: G.meadow }
  
  // Display all saved lists instead of capping at 5, since the main drawer was removed.
  const allSaved = savedList || []

  return (
    <div className="sch-step1-wrap">
      {/* Compact step header */}
      <StepHeader
        number={1}
        title="Configure the Term"
        subtitle="Choose the academic year and semester for this schedule."
      />

      {/* Main content: 2-column layout */}
      <div className="sch-step1-grid" style={{ gridTemplateColumns: allSaved.length > 0 || loadingList ? '1fr 340px' : '1fr' }}>
      <div className="sch-step1-col">

      {/* Term selector card */}
      <div id="tour-sch-presets" className="sch-card">
        <div className="sch-card-header">
          <div style={{ flex:1, minWidth:0 }}>
            <h2 className="sch-card-title">Academic Term</h2>
            <p className="sch-card-sub">Select a preset or enter a custom name.</p>
          </div>
        </div>
        <div className="sch-card-body" style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <div style={{ display:'flex', flexWrap:'wrap', gap:12 }}>
            <div style={{ display:'flex', flexDirection:'column', gap:6, flex: '1 1 200px', minWidth: 0 }}>
              <span style={{ fontSize:11, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'0.8px' }}>Academic Term</span>
              <select className="sch-select" value={scheduleNamePreset}
                onChange={e => { setScheduleNamePreset(e.target.value); setSaved(false) }}
                disabled={status === 'running'} style={{ width: '100%' }}>
                {PRESET_NAMES.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            {scheduleNamePreset === 'Custom...' && (
              <>
                <div style={{ display:'flex', flexDirection:'column', gap:6, flex: '1 1 180px', minWidth: 0 }} className="fadein">
                  <span style={{ fontSize:11, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'0.8px' }}>Schedule Name</span>
                  <input className="sch-input" placeholder="e.g. Summer 2026" value={scheduleNameCustom}
                    onChange={e => { setScheduleNameCustom(e.target.value); setSaved(false) }}
                    disabled={status === 'running'} style={{ width: '100%' }} />
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:6, flex: '1 1 120px', minWidth: 0 }} className="fadein">
                  <span style={{ fontSize:11, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'0.8px' }}>Academic Year</span>
                  <select className="sch-select" value={customAcademicYear}
                    onChange={e => { setCustomAcademicYear(e.target.value); setSaved(false) }}
                    disabled={status === 'running'} style={{ width: '100%' }}>
                    <option value="">— Select —</option>
                    {AY_OPTIONS.map(ay => (
                      <option key={ay} value={ay}>{ay}</option>
                    ))}
                  </select>
                </div>
                <div style={{ display:'flex', flexDirection:'column', gap:6, flex: '1 1 140px', minWidth: 0 }} className="fadein">
                  <span style={{ fontSize:11, fontWeight:800, color:G.muted2, textTransform:'uppercase', letterSpacing:'0.8px' }}>Semester</span>
                  <select className="sch-select" value={customSemester}
                    onChange={e => setCustomSemester(e.target.value)}
                    disabled={status === 'running'} style={{ width: '100%' }}>
                    {SEMESTER_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </>
            )}
          </div>

          {/* Preview strip */}
          {effectiveScheduleName.trim() && (
            <div className="fadein sch-term-preview" style={{
              background:`linear-gradient(135deg,${sc.from}08,${sc.to}18)`, border:`1px solid ${sc.from}30` }}>
              <div style={{ width:36, height:36, borderRadius:10, background:`linear-gradient(135deg,${sc.from},${sc.to})`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, color: '#fff', boxShadow:`0 3px 10px ${sc.from}40` }}><CalendarIcon size={16} /></div>
              <div style={{ flex:'1 1 160px', minWidth:0 }}>
                <div style={{ fontSize:14.5, fontWeight:800, color:G.ink, letterSpacing:'-0.2px', overflowWrap:'break-word' }}>{effectiveScheduleName.trim()}</div>
                <div style={{ fontSize:12, color:G.muted, fontWeight:500, marginTop:2 }}>Will load <strong style={{ color:'var(--meadow-text)' }}>{targetSemester}</strong> course list</div>
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:6, padding:'5px 12px', borderRadius:99, background:'var(--surface)', border:`1px solid ${sc.from}30`, flexShrink:0 }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={sc.from} strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                <span style={{ fontSize:11.5, fontWeight:700, color:'var(--meadow-text)' }}>Ready</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Live term stats strip */}
      <div className="sch-card" style={{ borderTop: `3px solid ${sc.from}` }}>
        <div className="sch-term-data">
          <span style={{ fontSize:12, fontWeight:700, color:G.muted2, textTransform:'uppercase', letterSpacing:'0.5px', flexShrink:0 }}>Term Data</span>
          <div className="sch-term-data-div" />
          {termStatsLoading ? (
            <div style={{ display:'flex', gap:16, flex:1, flexWrap:'wrap' }}>
              <Skel w={80} h={16} r={6} /><Skel w={80} h={16} r={6} /><Skel w={80} h={16} r={6} />
            </div>
          ) : termStats ? (
            <div className="sch-term-data-stats">
              {[
                { val: termStats.courses, label: 'Courses', color: 'var(--meadow-text)' },
                { val: termStats.sections, label: 'Sections', color: G.inkMid },
                { val: termStats.faculty, label: 'Faculty', color: '#38BDF8' },
                { val: termStats.lecRooms, label: 'Lec Rooms', color: '#7C3AED' },
                { val: termStats.labRooms, label: 'Lab Rooms', color: '#F59E0B' },
              ].map(s => (
                <div key={s.label} className="sch-term-stat">
                  <span className="sch-term-stat-val" style={{ fontSize:18, fontWeight:800, color:s.color, lineHeight:1 }}>{s.val}</span>
                  <span style={{ fontSize:11, fontWeight:600, color:G.muted2 }}>{s.label}</span>
                </div>
              ))}
            </div>
          ) : (
            <span style={{ fontSize:12.5, color:G.muted, fontWeight:500 }}>Loading term data…</span>
          )}
        </div>
      </div>

      </div>{/* close left column */}

      {/* Right column: All saved schedules */}
      {(allSaved.length > 0 || loadingList) && (
        <div id="tour-sch-saved-list" className="sch-card sch-saved-card">
          <div className="sch-card-header" style={{ padding:'14px 18px', flexShrink: 0 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <h2 className="sch-card-title" style={{ fontSize:13.5 }}>Saved Schedules</h2>
            </div>
            {!loadingList && savedList.length > 0 && (
              <span style={{ fontSize:10.5, fontWeight:800, padding:'2px 8px', borderRadius:99, background:G.meadow, color: '#fff' }}>{savedList.length}</span>
            )}
          </div>
          <div className="sch-saved-scroll">
            {loadingList ? (
              <div style={{ padding:'12px 18px', display:'flex', flexDirection:'column', gap:10 }}>
                <Skel h={44} r={8} /><Skel h={44} r={8} /><Skel h={44} r={8} />
              </div>
            ) : allSaved.length === 0 ? (
              <div style={{ padding:'24px 18px', textAlign:'center', color:G.muted, fontSize:13 }}>No saved schedules yet.</div>
            ) : (
              allSaved.map(s => {
                const sName = typeof s === 'string' ? s : (s.name || s.id || '')
                const sFinalized = typeof s === 'object' ? !!s.finalized : false
                const sAcademicYear = typeof s === 'object' ? s.academicYear : null
                const sSemester = typeof s === 'object' ? s.semester : null
                return (
                  <SavedItem 
                    key={sName} 
                    name={sName}
                    academicYear={sAcademicYear}
                    semester={sSemester}
                    finalized={sFinalized}
                    onLoad={onLoad} 
                    onDelete={onDelete} 
                    loading={loadingItem === sName} 
                    isCurrent={sName === currentScheduleName} 
                  />
                )
              })
            )}
          </div>
        </div>
      )}
      </div>{/* close grid */}
    </div>
  )
}

/* ─────────────────────────── main page ─────────────────────────── */



export const MANUAL_TOUR_STEPS = [
  {
    target: '#tour-mpm-progress',
    title: 'Manual Placement',
    content: 'Pin only the classes you care about. This bar shows how many are pinned and how many are left for the auto-solver. Your work saves automatically, so you can leave and come back. Press Ctrl+S (Cmd+S on Mac) any time to save a savepoint you can restore later.',
    skipBeacon: true,
  },
  {
    target: '#tour-mpm-queue',
    title: 'Class Queue',
    content: 'Every class that still needs a slot. Search or filter the list, then click a class to work on it.',
  },
  {
    target: '#tour-mpm-autofill',
    title: 'Auto-fill',
    content: 'Places the unpinned classes currently shown in the list into the best free slots in one go. You can still edit each one afterwards.',
  },
  {
    target: '#tour-mpm-preview',
    title: 'Weekly Preview',
    content: 'See the week for the selected class, along with anything already pinned and any conflicts. The small button in the grid\'s top left corner shows only the calendar, and Esc brings everything back.',
  },
  {
    target: '#tour-mpm-picker',
    title: 'Pick a Slot',
    content: 'Recommended days, times, and rooms for the selected class. Click one to preview it and change the room if you need to. Turn on Outside policy only when you need times beyond the normal rules.',
  },
  {
    target: '#tour-mpm-pin',
    title: 'Pin It',
    content: 'Pins the previewed slot so the solver keeps it exactly as is. Courses with more than one session also get a button to pin them together.',
  },
  {
    target: '#tour-mpm-nav',
    title: 'Move Through Classes',
    content: 'Go to the previous or next class. Use Skip if you want the solver to place that one for you.',
  },
  {
    target: '#tour-mpm-finish',
    title: 'Generate',
    content: 'When you are done, the solver places everything you skipped around your pinned slots.',
    placement: 'top',
  },
]

export const TOUR_SEEN_KEY = 'adminScheduler_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}
