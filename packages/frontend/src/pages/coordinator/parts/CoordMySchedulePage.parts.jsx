import { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  coordListSchedules, coordDeleteSchedule,
  coordRenameSchedule, coordDuplicateSchedule, coordSubmitSchedule,
  coordUnsubmitSchedule, coordCheckTurn, coordGetAnalyticsOverview, listSaved
} from '../../../services/api'
import { useTour } from '../../../hooks/useTour.jsx'
import QueueAuditTrail from '../../../components/queue/QueueAuditTrail'

// Route of CoordAnalyticsPage. It reads ?schedule=<id> to pre-select a draft.
export const ANALYTICS_PATH = '/coordinator/analytics'
// Analytics is read-only, so every schedule can be analysed. Return false to restrict it.
export const canAnalyze = () => true

export const VIEW_KEY = 'coordMySchedule_viewMode'
export const INITIAL_VISIBLE = 12 // schedules rendered per term before "Show all"

// Health (conflicts / TBA / fit) survives page navigation, so coming back to
// this page paints the numbers instantly and refreshes them in the background.
// Keyed by schedule id, so it can never show another account's numbers.
export let healthCache = {}

/* ── Design tokens (same variables as ScheduleListPage) ───────────────────── */
export const G = {
  meadow: 'var(--meadow)', meadowDeep: 'var(--meadow-deep)',
  meadowSoft: 'var(--meadow-soft)', meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)', muted: 'var(--muted, #4B7060)', muted2: 'var(--muted2, #6B8C7A)',
  border: 'var(--border)', hover: 'var(--hover)', bg: 'var(--bg, #F2F7F4)', surface: 'var(--surface, #FFFFFF)',
  amber: '#F59E0B', amberText: '#D97706', amberSoft: 'rgba(245, 158, 11, 0.1)', amberBorder: 'rgba(245, 158, 11, 0.25)',
  red: '#EF4444', redSoft: 'rgba(239, 68, 68, 0.1)', redBorder: 'rgba(239, 68, 68, 0.25)',
  blue: '#60A5FA',
}

export const BANNER_PATTERN = "data:image/svg+xml;charset=UTF-8,%3Csvg width='100%25' height='100%25' xmlns='http://www.w3.org/2000/svg'%3E%3Cdefs%3E%3Cpattern id='p' width='40' height='40' patternUnits='userSpaceOnUse'%3E%3Cpath d='M0 40L40 0H20L0 20M40 40V20L20 40' fill='%23ffffff' fill-opacity='0.1'/%3E%3C/pattern%3E%3C/defs%3E%3Crect width='100%25' height='100%25' fill='url(%23p)'/%3E%3C/svg%3E"

/* ── Styles: one button system, one card system, one table ────────────────────
   Injected once at module level (same approach as ScheduleListPage) instead of
   being re-sent through a <style> tag on every render. Fonts are inherited from
   the app, so the per-page Google Fonts @import is gone. */
export const CS_STYLE = `
  @keyframes csFade { from { opacity:0; transform:translateY(6px) } to { opacity:1; transform:none } }
  @keyframes csShimmer { 0% { background-position:-600px 0 } 100% { background-position:600px 0 } }
  @media (prefers-reduced-motion: reduce) { .cs-card, .cs-toast, .cs-skel { animation:none !important } }

  .cs-page { font-family:'Inter',sans-serif; background:${G.bg}; min-height:100%; padding:24px 32px; display:flex; flex-direction:column; gap:20px; box-sizing:border-box; }
  .cs-stack { display:flex; flex-direction:column; gap:20px; }
  .cs-meta { font-size:11.5px; color:${G.muted2}; }

  .cs-topbar { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }
  .cs-tabs { padding:4px; }
  .cs-tabs .cs-seg-btn { padding:7px 18px; }

  /* Buttons */
  .cs-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:32px; padding:0 14px; border-radius:6px; border:1px solid transparent; font:600 12px 'Inter',sans-serif; cursor:pointer; white-space:nowrap; transition:background .12s, border-color .12s, opacity .12s; }
  .cs-btn:disabled { opacity:.45; cursor:not-allowed; }
  .cs-btn-sm { height:28px; padding:0 10px; }
  .cs-btn-primary { background:${G.meadow}; color:#fff; }
  .cs-btn-primary:hover:not(:disabled) { opacity:.9; }
  .cs-btn-outline { background:transparent; color:${G.ink}; border-color:${G.border}; }
  .cs-btn-outline:hover:not(:disabled) { background:${G.hover}; border-color:${G.meadowBorder}; }
  .cs-btn-danger { background:${G.red}; color:#fff; }
  .cs-btn-soft-danger { background:transparent; color:${G.red}; border-color:${G.redBorder}; }
  .cs-btn-soft-danger:hover:not(:disabled) { background:${G.redSoft}; }
  .cs-btn-soft-go { background:${G.meadowSoft}; color:var(--meadow-text-hover, ${G.meadow}); border-color:${G.meadowBorder}; }
  .cs-btn-soft-go:hover:not(:disabled) { background:${G.meadowBorder}; }
  .cs-btn-soft-warn { background:${G.amberSoft}; color:${G.amberText}; border-color:${G.amberBorder}; }
  .cs-btn-soft-warn:hover:not(:disabled) { background:${G.amberBorder}; }
  .cs-btn-danger:hover:not(:disabled) { opacity:.9; }
  .cs-link { background:none; border:none; padding:0; font:600 11.5px 'Inter',sans-serif; color:${G.muted}; cursor:pointer; }
  .cs-link:hover:not(:disabled) { color:${G.ink}; text-decoration:underline; }
  .cs-link:disabled { opacity:.45; cursor:not-allowed; }
  .cs-link.go { color:var(--meadow-text, ${G.meadow}); }
  .cs-link.warn { color:${G.amberText}; }
  .cs-link.danger { color:${G.red}; }
  .cs-check { -webkit-appearance:none; appearance:none; width:16px; height:16px; margin:0; flex-shrink:0; border-radius:4px; border:1.5px solid ${G.muted2}; background:transparent center/12px no-repeat; cursor:pointer; transition:background-color .12s, border-color .12s; }
  .cs-check, .cs-check:checked, .cs-check:indeterminate { background-repeat:no-repeat !important; background-position:center !important; background-size:12px 12px !important; }
  .cs-banner .cs-check, .cs-banner .cs-check:checked { background-size:14px 14px !important; }
  .cs-check:hover { border-color:${G.meadow}; }
  .cs-check:focus-visible { outline:2px solid ${G.meadow}; outline-offset:2px; }
  .cs-check:checked { background-color:${G.meadow}; border-color:${G.meadow}; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E"); }
  .cs-check:indeterminate { background-color:${G.meadow}; border-color:${G.meadow}; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff' stroke-width='3.5' stroke-linecap='round'%3E%3Cline x1='6' y1='12' x2='18' y2='12'/%3E%3C/svg%3E"); }
  /* On the banner: white outline, turns solid white with a dark tick when selected */
  .cs-banner .cs-check { width:20px; height:20px; border-radius:5px; border:2px solid rgba(255,255,255,.9); background-color:rgba(255,255,255,.12); }
  .cs-banner .cs-check:hover { background-color:rgba(255,255,255,.25); border-color:#fff; }
  .cs-banner .cs-check:checked { background-color:#fff; border-color:#fff; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%230E2A20' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E"); }

  /* Toolbar */
  .cs-toolbar, .cs-bulk { display:flex; align-items:center; gap:10px; flex-wrap:wrap; min-height:34px; }
  .cs-grow { flex:1 1 200px; min-width:160px; }
  .cs-seg { display:inline-flex; gap:2px; padding:2px; border-radius:8px; border:1px solid ${G.border}; background:${G.surface}; flex-shrink:0; }
  .cs-seg-btn { display:inline-flex; align-items:center; gap:6px; padding:5px 12px; border:none; border-radius:6px; background:transparent; font:600 12px 'Inter',sans-serif; color:${G.muted}; cursor:pointer; }
  .cs-seg-btn i { font-style:normal; font-weight:500; font-size:11px; opacity:.75; }
  .cs-seg-btn:hover:not(.on) { color:${G.ink}; }
  .cs-seg-btn.on { background:${G.meadow}; color:#fff; box-shadow:0 2px 8px rgba(0,0,0,.22); }
  .cs-input, .cs-select { height:32px; box-sizing:border-box; padding:0 10px; border-radius:6px; border:1px solid ${G.border}; background:${G.surface}; color:${G.ink}; font:500 12.5px 'Inter',sans-serif; outline:none; }
  .cs-input { width:100%; }
  .cs-input:focus, .cs-select:focus { border-color:${G.meadow}; }
  .cs-select { padding-right:28px; appearance:none; cursor:pointer; max-width:190px;
    background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%236B8C7A' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E"); background-repeat:no-repeat; background-position:right 10px center; }
  .cs-bulk { background:${G.meadowDeep}; color:#fff; padding:6px 12px; border-radius:8px; }
  .cs-bulk-text { flex:1; font-size:13px; font-weight:600; }
  .cs-bulk .cs-btn-outline { color:#fff; border-color:rgba(255,255,255,.35); }
  .cs-bulk .cs-btn-outline:hover:not(:disabled) { background:rgba(255,255,255,.12); }

  /* Term sections */
  .cs-section { display:flex; flex-direction:column; gap:12px; }
  .cs-section-head { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .cs-section-head h2 { margin:0; font-size:14px; font-weight:800; color:${G.ink}; }
  .cs-count { font-size:11px; font-weight:700; color:${G.muted2}; background:${G.hover}; padding:1px 8px; border-radius:99px; }
  .cs-fold { display:flex; align-items:center; gap:10px; width:100%; padding:10px 14px; border-radius:10px; border:1px solid ${G.border}; background:${G.surface}; cursor:pointer; font-family:'Inter',sans-serif; text-align:left; }
  .cs-fold:hover { background:${G.hover}; }
  .cs-fold h2 { margin:0; font-size:13px; font-weight:700; color:${G.ink}; }
  .cs-fold .cs-meta { margin-left:auto; }
  .cs-caret { font-size:10px; color:${G.muted}; width:10px; }
  .cs-groups-title { font-size:12px; font-weight:700; color:${G.muted}; margin:0 0 -8px; }
  .cs-more { align-self:center; }

  /* Pills */
  .cs-pill { display:inline-block; padding:2px 8px; border-radius:99px; border:1px solid transparent; font-size:10.5px; font-weight:700; line-height:1.5; white-space:nowrap; flex-shrink:0; }
  .cs-pill.draft { background:${G.hover}; color:${G.muted}; border-color:${G.border}; }
  .cs-pill.submitted, .cs-pill.warn { background:${G.amberSoft}; color:${G.amberText}; border-color:${G.amberBorder}; }
  .cs-pill.approved, .cs-pill.ok { background:${G.meadowSoft}; color:var(--meadow-text-hover, ${G.meadow}); border-color:${G.meadowBorder}; }
  .cs-pill.bad { background:${G.redSoft}; color:${G.red}; border-color:${G.redBorder}; }

  /* Card grid */
  .cs-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(min(100%, 280px), 1fr)); gap:16px; }
  .cs-card { display:flex; flex-direction:column; overflow:hidden; background:${G.surface}; border:1px solid ${G.border}; border-radius:12px; animation:csFade .2s ease both; transition:border-color .15s, box-shadow .15s; }
  .cs-card:hover { border-color:var(--accent, ${G.border}); box-shadow:0 4px 16px rgba(0,0,0,.07); }
  .cs-card.sel { border-color:${G.meadow}; box-shadow:0 0 0 2px ${G.meadowSoft}; }
  .cs-banner { height:44px; position:relative; flex-shrink:0; display:flex; align-items:center; justify-content:space-between; padding:0 12px; background:var(--meadow-deep); }
  .cs-banner::before { content:''; position:absolute; inset:0; opacity:.3; background-image:url("${BANNER_PATTERN}"); background-size:cover; background-position:center; pointer-events:none; }
  .cs-banner > * { position:relative; }
  .cs-banner-pill { display:inline-flex; align-items:center; gap:6px; padding:3px 10px; border-radius:99px; font-size:11px; font-weight:700; color:#fff; background:rgba(255,255,255,.18); border:1px solid rgba(255,255,255,.3); }
  .cs-banner-pill i { width:7px; height:7px; border-radius:50%; background:var(--dot, #CBD5E1); }
  .cs-body { display:flex; flex-direction:column; gap:14px; padding:16px; flex:1; }
  .cs-row1 { display:flex; align-items:flex-start; gap:10px; }
  .cs-name { flex:1; min-width:0; text-align:left; padding:0; border:none; background:none; text-align:left; cursor:pointer; font:800 15px/1.25 'Inter',sans-serif; color:${G.ink}; }
  .cs-name:hover { color:var(--meadow-text-hover, ${G.meadow}); }
  .cs-meta-row { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:-6px; font-size:11.5px; color:${G.muted2}; min-height:20px; }
  .cs-note { padding:6px 10px; border-radius:6px; font-size:12px; line-height:1.45; }
  .cs-note.warn { color:${G.amberText}; background:${G.amberSoft}; border:1px solid ${G.amberBorder}; }
  .cs-note.bad { color:${G.red}; background:${G.redSoft}; border:1px solid ${G.redBorder}; }
  .cs-title-block { min-width:0; }
  .cs-term { margin-top:3px; font-size:12px; color:${G.muted2}; }
  .cs-info { display:flex; flex-direction:column; gap:7px; padding:12px 0; border-top:1px solid ${G.hover}; border-bottom:1px solid ${G.hover}; font-size:12px; color:${G.muted}; }
  .cs-info-row { display:flex; align-items:center; gap:8px; min-width:0; }
  .cs-info-row svg { flex-shrink:0; color:${G.muted2}; }
  .cs-info-row .cs-pill { margin-left:auto; }
  .cs-icon-btn { display:inline-flex; align-items:center; justify-content:center; width:30px; height:30px; padding:0; border-radius:6px; border:1px solid ${G.border}; background:transparent; color:${G.muted}; cursor:pointer; flex-shrink:0; transition:background .12s, color .12s, border-color .12s; }
  .cs-icon-btn:hover:not(:disabled) { background:${G.hover}; color:${G.ink}; border-color:${G.meadowBorder}; }
  .cs-icon-btn.danger:hover:not(:disabled) { background:${G.redSoft}; color:${G.red}; border-color:${G.redBorder}; }
  .cs-act-main { display:inline-flex; align-items:center; gap:8px; }
  .cs-act-icons { display:inline-flex; align-items:center; gap:6px; margin-left:auto; }
  .cs-lock { display:inline-flex; align-items:center; gap:6px; font-size:12px; font-weight:600; color:${G.muted2}; }
  .cs-actions { display:flex; gap:8px; }
  .cs-foot { display:flex; align-items:center; gap:8px; margin-top:auto; }
  .cs-rename { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .cs-rename .cs-input { flex:1 1 140px; }

  /* List view (table, same look as ScheduleListPage) */
  .cs-tablewrap { background:${G.surface}; border:1px solid ${G.border}; border-radius:12px; overflow-x:auto; }
  .cs-table { width:100%; border-collapse:collapse; font-size:12.5px; }
  .cs-table th { padding:10px 14px; text-align:left; font-size:10.5px; font-weight:700; letter-spacing:.5px; text-transform:uppercase; color:${G.muted}; background:${G.bg}; border-bottom:1px solid ${G.border}; white-space:nowrap; }
  .cs-table td { padding:10px 14px; border-bottom:1px solid ${G.border}; vertical-align:middle; color:${G.ink}; }
  .cs-table tbody tr:last-child td { border-bottom:none; }
  .cs-table tbody tr:nth-child(even) { background:${G.bg}; }
  .cs-table tbody tr:hover { background:${G.hover}; }
  .cs-table tbody tr.sel { background:${G.meadowSoft} !important; }
  .cs-table .cs-name { display:block; flex:none; font-size:13px; font-weight:700; }
  .cs-table .cs-note { margin-top:6px; display:inline-block; }
  .cs-num { font-weight:700; }
  .cs-row-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end; }
  .cs-row-actions .cs-btn { flex-shrink:0; }

  /* Master tab */
  .cs-sec-title { display:flex; align-items:center; justify-content:space-between; gap:8px; margin:0 0 12px; padding-bottom:8px; border-bottom:1px solid ${G.border}; font-size:14px; font-weight:800; color:${G.ink}; }
  .cs-hero { display:flex; align-items:center; gap:16px; padding:18px 20px; border-radius:12px; border:1px solid ${G.meadowBorder}; background:${G.meadowSoft}; cursor:pointer; }
  .cs-hero:hover { border-color:${G.meadow}; }
  .cs-hero-title { display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:15px; font-weight:800; color:${G.ink}; margin-bottom:3px; }

  /* States */
  .cs-empty { padding:48px 20px; text-align:center; font-size:13px; color:${G.muted2}; background:${G.surface}; border:1px dashed ${G.border}; border-radius:12px; display:flex; flex-direction:column; align-items:center; gap:14px; }
  .cs-empty.slim { padding:24px 20px; }
  .cs-skel { background:linear-gradient(90deg, ${G.hover} 25%, ${G.meadowSoft} 50%, ${G.hover} 75%); background-size:600px 100%; animation:csShimmer 1.4s ease-in-out infinite; border-radius:6px; }

  /* Toast + modal */
  .cs-toast { position:fixed; bottom:28px; right:28px; z-index:9999; display:flex; align-items:center; gap:12px; padding:11px 16px; border-radius:8px; font-size:13px; font-weight:600; box-shadow:0 8px 24px rgba(0,0,0,.14); animation:csFade .2s ease; }
  .cs-toast.ok { background:${G.meadowSoft}; color:var(--meadow); border:1px solid ${G.meadowBorder}; }
  .cs-toast.err { background:${G.redSoft}; color:${G.red}; border:1px solid ${G.redBorder}; }
  .cs-toast button { background:none; border:none; color:inherit; font-size:16px; line-height:1; padding:0; cursor:pointer; }
  .cs-overlay { position:fixed; inset:0; z-index:1100; display:flex; align-items:center; justify-content:center; padding:12px; background:var(--backdrop); }
  .cs-modal { width:100%; max-width:400px; max-height:92dvh; overflow-y:auto; padding:24px; border-radius:12px; background:${G.surface}; box-shadow:var(--shadow-lg); }
  .cs-modal h3 { margin:0 0 8px; font-size:16px; font-weight:700; color:${G.ink}; }
  .cs-modal p { margin:0 0 20px; font-size:13px; line-height:1.5; color:${G.muted}; }
  .cs-modal-actions { display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap; }

  @media (max-width: 767px) {
    .cs-page { padding:14px 12px; }
    .cs-grid { grid-template-columns:1fr; }
    .cs-select { max-width:100%; width:100%; }
    .cs-hero { flex-wrap:wrap; padding:14px 16px; gap:12px; }
    .cs-toast { bottom:calc(74px + env(safe-area-inset-bottom, 0px)); right:12px; left:12px; justify-content:space-between; max-width:calc(100vw - 24px); }
    .cs-modal { padding:18px; }
  }
`
if (typeof document !== 'undefined') {
  document.getElementById('cs-page-style')?.remove() // keeps hot-reload edits working
  const el = document.createElement('style')
  el.id = 'cs-page-style'
  el.textContent = CS_STYLE
  document.head.appendChild(el)
}

export const STATUS = {
  draft:     { label: 'Draft',     accent: 'var(--muted2)' },
  submitted: { label: 'Submitted', accent: G.amber },
  approved:  { label: 'Approved',  accent: 'var(--meadow)' },
}

/* ── Helpers ───────────────────────────────────────────────────────────────── */
export const issueCount = (h) => (h ? (h.conflicts || 0) + (h.crossConflicts || 0) + (h.tbaSessions || 0) + (h.overloaded || 0) : null)

// The backend sends timestamps like "2026-08-22T10:15:00" with no "Z". JS parses
// that as *local* time, so on a PH machine (UTC+8) a schedule saved seconds ago
// reads as 8 hours old. If there's no timezone marker we assume UTC (what the
// backend actually writes) and append "Z" before parsing.
export function toSafeDate(dateLike) {
  if (!dateLike) return null
  let val = dateLike
  if (typeof val === 'string' && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(val)) val += 'Z'
  const d = new Date(val)
  return Number.isNaN(d.getTime()) ? null : d
}

export function timeAgo(dateStr) {
  const then = toSafeDate(dateStr)
  if (!then) return ''
  const min = Math.floor((Date.now() - then.getTime()) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  const day = Math.floor(hr / 24)
  if (day < 7) return `${day}d ago`
  const wk = Math.floor(day / 7)
  if (wk < 5) return `${wk}w ago`
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export const termLabel = (s) => {
  const parts = [s.academicYear ? `A.Y. ${s.academicYear}` : null, s.semester || null].filter(Boolean)
  return parts.length ? parts.join(' • ') : null
}
// Schedules with no term metadata land in one "No term set" bucket instead of vanishing.
export const termKey = (s) => (s.academicYear || s.semester ? `${s.academicYear || '—'}||${s.semester || '—'}` : '__no_term__')

export const SEM_ORDER = { '1st semester': 0, '2nd semester': 1, 'summer': 2 }
export const semRank = (sem) => SEM_ORDER[(sem || '').trim().toLowerCase()] ?? 99

// Newest term first; the active queue's term always leads; "no term" sinks.
export function sortTermKeys(keys, activeTermKey) {
  return [...keys].sort((ka, kb) => {
    if (activeTermKey) {
      if (ka === activeTermKey) return -1
      if (kb === activeTermKey) return 1
    }
    if (ka === '__no_term__') return 1
    if (kb === '__no_term__') return -1
    const [ayA, semA] = ka.split('||')
    const [ayB, semB] = kb.split('||')
    if (ayA !== ayB) return ayB.localeCompare(ayA)
    return semRank(semB) - semRank(semA)
  })
}

export const time = (s) => toSafeDate(s.createdAt)?.getTime() || 0
export const SORTERS = {
  newest: (a, b) => time(b) - time(a),
  oldest: (a, b) => time(a) - time(b),
  name:   (a, b) => (a.name || '').localeCompare(b.name || ''),
  events: (a, b) => (b.eventCount || 0) - (a.eventCount || 0),
}

/* ── Small pieces ──────────────────────────────────────────────────────────── */
export function Toast({ msg, onClose }) {
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(onClose, 3500)
    return () => clearTimeout(t)
  }, [msg, onClose])
  if (!msg) return null
  return (
    <div className={`cs-toast ${/fail|error/i.test(msg) ? 'err' : 'ok'}`} role="status">
      {msg}
      <button onClick={onClose} aria-label="Dismiss">×</button>
    </div>
  )
}

export function Check({ checked, indeterminate, onChange, label }) {
  return (
    <input type="checkbox" className="cs-check" aria-label={label} checked={!!checked}
      ref={el => { if (el) el.indeterminate = !!indeterminate }} onChange={onChange} />
  )
}

export const StatusPill = ({ status }) => <span className={`cs-pill ${STATUS[status] ? status : 'draft'}`}>{(STATUS[status] || STATUS.draft).label}</span>

export function IssuePill({ h }) {
  if (!h) return null
  const n = issueCount(h)
  const hard = (h.conflicts || 0) + (h.crossConflicts || 0) > 0
  return <span className={`cs-pill ${n === 0 ? 'ok' : hard ? 'bad' : 'warn'}`}>{n === 0 ? 'No issues' : `${n} issue${n === 1 ? '' : 's'}`}</span>
}

// One callout per schedule, in priority order.
export function Note({ s }) {
  if (s.status === 'submitted') return <div className="cs-note warn"><b>Awaiting admin review</b></div>
  if (s.status !== 'draft') return null
  if (s.rejectionFeedback) return <div className="cs-note bad">{s.rejectionFeedback}</div>
  if (s.unfinalizedNote) return <div className="cs-note warn"><b>Note:</b> {s.unfinalizedNote}</div>
  return null
}

// Rename state lives with the card, so typing never re-renders the whole page.
export function useRename(s, actions) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  return {
    editing, value, setValue,
    start: () => { setValue(s.name || ''); setEditing(true) },
    cancel: () => setEditing(false),
    save: async () => { if (value.trim() && await actions.rename(s.id, value.trim())) setEditing(false) },
  }
}

export function RenameForm({ r }) {
  return (
    <div className="cs-rename">
      <input className="cs-input" value={r.value} autoFocus onChange={e => r.setValue(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter') r.save(); if (e.key === 'Escape') r.cancel() }} />
      <button className="cs-btn cs-btn-primary cs-btn-sm" onClick={r.save}>Save</button>
      <button className="cs-btn cs-btn-outline cs-btn-sm" onClick={r.cancel}>Cancel</button>
    </div>
  )
}

/* ── Icons (small, stroke-only, inherit colour) ───────────────────────────── */
export const Ico = ({ children, size = 14 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
export const IcoCalendar = (p) => <Ico {...p}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></Ico>
export const IcoClock = (p) => <Ico {...p}><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></Ico>
export const IcoSend = (p) => <Ico {...p}><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></Ico>
export const IcoUndo = (p) => <Ico {...p}><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></Ico>
export const IcoLock = (p) => <Ico {...p}><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></Ico>
export const IcoEdit = (p) => <Ico {...p}><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></Ico>
export const IcoCopy = (p) => <Ico {...p}><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></Ico>
export const IcoTrash = (p) => <Ico {...p}><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/></Ico>

// Left side of the action row: the one workflow action for this status.
export function ActionMain({ s, submit, actions, size = 'sm' }) {
  const cls = size === 'sm' ? 'cs-btn cs-btn-sm' : 'cs-btn'
  if (s.status === 'draft') {
    if (submit.pastTerm) return <span className="cs-act-main"><span className="cs-lock" title="Only schedules for the active queue term can be submitted">Past term</span></span>
    return (
      <span className="cs-act-main">
        <button className={`${cls} cs-btn-soft-go tour-btn-submit`} disabled={submit.blocked} title={submit.title}
          onClick={() => !submit.blocked && actions.confirm({ action: 'submit', id: s.id })}><IcoSend size={13} />Submit</button>
      </span>
    )
  }
  if (s.status === 'submitted') {
    return <span className="cs-act-main"><button className={`${cls} cs-btn-soft-warn`} title="Withdraw from review" onClick={() => actions.unsubmit(s.id)}><IcoUndo size={13} />Withdraw</button></span>
  }
  return <span className="cs-act-main"><span className="cs-lock" title="Approved schedules are locked"><IcoLock size={13} />Locked</span></span>
}

// Right side: quiet icon buttons (labels live in the tooltip).
export function ActionIcons({ s, actions, r }) {
  return (
    <span className="cs-act-icons">
      {s.status === 'draft' && <button className="cs-icon-btn tour-btn-rename" title="Rename" aria-label="Rename" onClick={r.start}><IcoEdit /></button>}
      <button className="cs-icon-btn tour-btn-duplicate" title="Duplicate" aria-label="Duplicate" onClick={() => actions.confirm({ action: 'duplicate', id: s.id, name: s.name })}><IcoCopy /></button>
      {s.status === 'draft' && <button className="cs-icon-btn danger tour-btn-delete" title="Delete" aria-label="Delete" onClick={() => actions.confirm({ action: 'delete', id: s.id })}><IcoTrash /></button>}
    </span>
  )
}

export const BANNER_DOT = { draft: '#CBD5E1', submitted: '#FBBF24', approved: '#4ADE80' }

/* ── Schedule card (grid view) ─────────────────────────────────────────────────
   banner (select + status) → name & term → info → open/analytics → workflow + tools */
export const ScheduleCard = memo(function ScheduleCard({ s, h, selected, submit, onToggle, actions }) {
  const r = useRename(s, actions)
  const st = STATUS[s.status] || STATUS.draft
  const created = toSafeDate(s.createdAt)
  const sameYear = created && created.getFullYear() === new Date().getFullYear()
  const updated = created
    ? created.toLocaleString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit', hour12: true }).replace(',', sameYear ? ',' : '')
    : ''
  const sessions = s.eventCount ?? 0
  return (
    <div className={`cs-card${selected ? ' sel' : ''}`} style={{ '--accent': st.accent }}>
      <div className="cs-banner">
        {s.status === 'draft'
          ? <Check checked={selected} onChange={() => onToggle(s.id)} label="Select schedule" />
          : <span />}
        <span className="cs-banner-pill" style={{ '--dot': BANNER_DOT[s.status] || BANNER_DOT.draft }}><i />{st.label}</span>
      </div>
      <div className="cs-body">
        {r.editing ? <RenameForm r={r} /> : (
          <>
            <div className="cs-title-block">
              <button type="button" className="cs-name" title="Open schedule" onClick={() => actions.open(s.id)}>{s.name}</button>
              <div className="cs-term">{termLabel(s) || 'No term set'}</div>
            </div>
            <Note s={s} />
            <div className="cs-info">
              <div className="cs-info-row">
                <IcoCalendar size={13} />
                <span>{sessions} session{sessions === 1 ? '' : 's'}</span>
                <IssuePill h={h} />
              </div>
              <div className="cs-info-row" title={created ? created.toLocaleString() : ''}>
                <IcoClock size={13} />
                <span>Updated {updated || timeAgo(s.createdAt)}</span>
              </div>
            </div>
            <div className="cs-actions">
              <button className="cs-btn cs-btn-primary tour-btn-view" style={{ flex: 1 }} onClick={() => actions.open(s.id)}>View Schedule</button>
              {canAnalyze(s) && (
                <button className="cs-btn cs-btn-outline tour-btn-analytics" style={{ flex: 1 }} title="Analytics for this schedule" onClick={() => actions.analytics(s.id)}>Analytics</button>
              )}
            </div>
            <div className="cs-foot">
              <ActionMain s={s} submit={submit} actions={actions} />
              <ActionIcons s={s} actions={actions} r={r} />
            </div>
          </>
        )}
      </div>
    </div>
  )
})

/* ── Schedule row (list view): same columns as ScheduleListPage's table ────── */
export const ScheduleRow = memo(function ScheduleRow({ s, h, selected, submit, onToggle, actions }) {
  const r = useRename(s, actions)
  const created = toSafeDate(s.createdAt)
  const updated = created ? created.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''
  return (
    <tr className={selected ? 'sel' : ''}>
      <td style={{ width: 36 }}>{s.status === 'draft' && <Check checked={selected} onChange={() => onToggle(s.id)} label="Select schedule" />}</td>
      <td>
        {r.editing ? <RenameForm r={r} /> : (
          <>
            <button type="button" className="cs-name" onClick={() => actions.open(s.id)}>{s.name}</button>
            <Note s={s} />
          </>
        )}
      </td>
      <td style={{ whiteSpace: 'nowrap', color: G.muted }}>{termLabel(s) || 'No term set'}</td>
      <td><StatusPill status={s.status} /> <IssuePill h={h} /></td>
      <td>{s.eventCount ?? 0}</td>
      <td style={{ whiteSpace: 'nowrap', color: G.muted }} title={created ? created.toLocaleString() : ''}>{updated}</td>
      <td>
        {!r.editing && (
          <div className="cs-row-actions">
            <button className="cs-btn cs-btn-primary cs-btn-sm tour-btn-view" onClick={() => actions.open(s.id)}>View</button>
            {canAnalyze(s) && <button className="cs-btn cs-btn-outline cs-btn-sm tour-btn-analytics" onClick={() => actions.analytics(s.id)}>Analytics</button>}
            <ActionMain s={s} submit={submit} actions={actions} />
            <ActionIcons s={s} actions={actions} r={r} />
          </div>
        )}
      </td>
    </tr>
  )
})

/* ── One term's schedules, in grid or list ─────────────────────────────────── */
export function Collection({ rows, mode, health, selected, submitInfo, onToggle, onToggleMany, actions }) {
  const props = (s) => ({ s, h: health[s.id], selected: selected.has(s.id), submit: submitInfo[s.id], onToggle, actions })
  if (mode === 'grid') return <div className="cs-grid">{rows.map(s => <ScheduleCard key={s.id} {...props(s)} />)}</div>

  const draftIds = rows.filter(s => s.status === 'draft').map(s => s.id)
  const on = draftIds.filter(id => selected.has(id)).length
  return (
    <div className="cs-tablewrap" role="region" tabIndex={0} aria-label="Schedules list">
      <table className="cs-table">
        <thead>
          <tr>
            <th style={{ width: 36 }}>
              {draftIds.length > 0 && <Check checked={on === draftIds.length} indeterminate={on > 0 && on < draftIds.length} label="Select all drafts in this term"
                onChange={() => onToggleMany(draftIds, on !== draftIds.length)} />}
            </th>
            {['Name', 'Term', 'Status', 'Sessions', 'Last Updated', ''].map(t => <th key={t || 'x'}>{t}</th>)}
          </tr>
        </thead>
        <tbody>{rows.map(s => <ScheduleRow key={s.id} {...props(s)} />)}</tbody>
      </table>
    </div>
  )
}

export function ConfirmDialog({ modal, count, busy, onCancel, onConfirm }) {
  if (!modal) return null
  const plural = count > 1 ? 's' : ''
  const cfg = {
    submit: { title: 'Submit schedule?', desc: 'This sends the schedule to the admin for approval. You will not be able to edit it unless the admin recalls it.', ok: 'Submit', working: 'Submitting…' },
    duplicate: { title: 'Duplicate schedule?', desc: `This will create a copy of "${modal.name}" as a new draft.`, ok: 'Duplicate', working: 'Duplicating…' },
    bulkDelete: { title: `Delete ${count} schedule${plural}?`, desc: `This cannot be undone. The ${count} selected schedule${plural} will be removed for good.`, ok: `Delete ${count}`, working: 'Deleting…', danger: true },
    delete: { title: 'Delete schedule?', desc: 'This cannot be undone. The schedule will be removed for good.', ok: 'Delete', working: 'Deleting…', danger: true },
  }[modal.action]
  return (
    <div className="cs-overlay" onClick={() => !busy && onCancel()}>
      <div className="cs-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <h3>{cfg.title}</h3>
        <p>{cfg.desc}</p>
        <div className="cs-modal-actions">
          <button className="cs-btn cs-btn-outline" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className={`cs-btn ${cfg.danger ? 'cs-btn-danger' : 'cs-btn-primary'}`} disabled={busy} onClick={onConfirm}>{busy ? cfg.working : cfg.ok}</button>
        </div>
      </div>
    </div>
  )
}

/* ── Master schedules tab ─────────────────────────────────────────────────── */
export function MasterSchedulesTab({ navigate, roundTerm, hasQueue }) {
  const [loading, setLoading] = useState(true)
  const [masters, setMasters] = useState([])

  useEffect(() => {
    let alive = true
    listSaved()
      .then(res => { if (alive) setMasters(Array.isArray(res) ? res : (res.schedules || [])) })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  if (loading) {
    return <div className="cs-grid">{[...Array(3)].map((_, i) => <div key={i} className="cs-skel" style={{ height: 130, borderRadius: 12 }} />)}</div>
  }
  const finalized = masters.filter(m => m.finalized)

  return (
    <div className="cs-stack" style={{ gap: 28 }}>
      {hasQueue && (
        <div data-tour="master-active-queue">
          <h2 className="cs-sec-title">Active Queue Master Schedule</h2>
          <div className="cs-hero" role="button" tabIndex={0} onClick={() => navigate('/coordinator/schedules/master')}
            onKeyDown={e => e.key === 'Enter' && navigate('/coordinator/schedules/master')}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="cs-hero-title">
                {roundTerm ? `Combined master, ${roundTerm.semester} ${roundTerm.academicYear}` : 'Combined master schedule'}
                <span className="cs-pill ok">Live</span>
              </div>
              <div className="cs-meta">Includes every program currently approved in the queue.</div>
            </div>
            <span className="cs-btn cs-btn-primary">Open</span>
          </div>
        </div>
      )}

      <div data-tour="master-finalized">
        <h2 className="cs-sec-title">Finalized master schedules <span className="cs-meta" style={{ fontWeight: 600 }}>{finalized.length} finalized</span></h2>
        {finalized.length === 0 ? (
          <div className="cs-empty slim">No finalized master schedules yet.</div>
        ) : (
          <div className="cs-grid">
            {finalized.map(m => (
              <div key={m.name} className="cs-card" style={{ cursor: 'pointer', '--accent': 'var(--meadow)' }}
                onClick={() => navigate(`/coordinator/schedules/${encodeURIComponent(m.name)}?type=final`)}>
                <div className="cs-banner" />
                <div className="cs-body">
                  <div className="cs-row1">
                    <div className="cs-name" style={{ cursor: 'pointer' }}>{m.name}</div>
                    <span className="cs-pill ok">Finalized</span>
                  </div>
                  <div className="cs-meta-row"><span>{m.semester && m.academicYear ? `${m.semester} • A.Y. ${m.academicYear}` : 'No term set'}</span></div>
                  <div className="cs-foot" style={{ justifyContent: 'space-between' }}>
                    <span className="cs-meta">{m.eventCount || 0} sessions</span>
                    <span className="cs-btn cs-btn-outline cs-btn-sm">Open</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/* ── Page ─────────────────────────────────────────────────────────────────── */
