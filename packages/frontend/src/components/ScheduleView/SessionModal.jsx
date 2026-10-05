import { useState, useMemo } from 'react'
import { overrideSession } from '../../services/api'
import {
  DAYS, YEAR_LABEL, DAY_END_HOUR, DAY_START_HOUR,
  parsePeriodRange, minutesToTimeLabel, findMergePartner,
  getEventId, findConflicts, TIME_SLOTS, programColor,
  timeOverlaps, areMergePartners,
  getFacultyPreference, checkPreferenceViolation, formatPreferenceSummary,
} from './svHelpers'
import {
  ModalOverlay, ModalHeader, RoomChip, ConflictTable, TV,
} from './svPrimitives'
import { useTour } from '../../hooks/useTour.jsx'
import FacultyInfoModal, { DeptBadge, FacultyInfoButton } from './FacultyInfoModal'
// NOTE: adjust this path if fdShared.jsx lives elsewhere relative to this file
import { getEffectiveMaxUnits, sumDeload, FULLTIME_INSIDE_EXCESS_ALLOWANCE, PARTTIME_BUFFER } from '../FacultyDetail/fdShared'

/* ── Inject styles once (or update on HMR) ─────────────────────────────────── */
let s = document.getElementById('sm-style')
if (!s) {
  s = document.createElement('style')
  s.id = 'sm-style'
  document.head.appendChild(s)
}
s.textContent = `
    @keyframes sm-in   { from{opacity:0;transform:scale(.97) translateY(8px)} to{opacity:1;transform:scale(1) translateY(0)} }
    @keyframes sm-spin { to{transform:rotate(360deg)} }

    .sm-tab {
      padding:6px 14px; border-radius:7px; border:none;
      font-family:'Inter',sans-serif; font-size:12px; font-weight:500;
      cursor:pointer; background:transparent; color:var(--muted);
      transition:all 0.14s; white-space:nowrap;
      display:flex; align-items:center; gap:5px;
    }
    .sm-tab:hover  { background:var(--hover); color:var(--ink); }
    .sm-tab.active { background:var(--meadow); color:#fff; box-shadow:0 3px 10px rgba(0,0,0,0.28); }
    .sm-tab .sm-badge {
      display:inline-flex; align-items:center; justify-content:center;
      min-width:16px; height:16px; padding:0 4px; border-radius:99px;
      font-size:9px; font-weight:700; background:var(--border); color:var(--meadow);
    }
    .sm-tab.active .sm-badge         { background:rgba(255,255,255,0.22); color:#fff; }
    .sm-tab.warn   .sm-badge         { background:#FFE8E8; color:#C0392B; }
    .sm-tab.active.warn .sm-badge    { background:rgba(255,90,90,0.28); color:#fff; }

    .sm-select {
      padding:8px 32px 8px 11px; font-size:12.5px; width:100%;
      border-radius:9px; border:1px solid var(--border); background: var(--surface);
      font-family:'Inter',sans-serif; color:var(--ink); outline:none;
      appearance:none; -webkit-appearance:none; cursor:pointer;
      transition:border-color .15s, box-shadow .15s;
      background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='11' viewBox='0 0 24 24' fill='none' stroke='%234B7060' stroke-width='2'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
      background-repeat:no-repeat; background-position:right 10px center;
    }
    .sm-select:focus { border-color:var(--mint); box-shadow:0 0 0 3px rgba(0,0,0,.12); }
    .sm-select:hover { border-color:var(--meadow-border); }

    .sm-time-row {
      padding:7px 12px; display:flex; align-items:center;
      justify-content:space-between; cursor:pointer;
      transition:background .1s; user-select:none;
    }
    .sm-time-row:hover { filter:brightness(.97); }

    .sm-fac-row {
      padding:8px 12px; display:flex; align-items:center;
      justify-content:space-between; cursor:pointer;
      transition:background .1s; user-select:none;
      border-bottom:1px solid var(--hover);
    }
    .sm-fac-row:last-child { border-bottom:none; }
    .sm-fac-row:hover { filter:brightness(.97); }

    .sm-save-btn {
      flex:1; padding:9px 16px; font-size:13px; font-weight:700;
      border:none; border-radius:9px; cursor:pointer;
      font-family:'Inter',sans-serif; transition:all .15s;
      display:flex; align-items:center; justify-content:center; gap:6px;
    }
    .sm-cancel-btn {
      padding:9px 20px; font-size:13px; font-weight:600;
      border-radius:9px; cursor:pointer;
      font-family:'Inter',sans-serif; transition:all .15s;
      background: var(--surface); color:var(--ink); border:1px solid var(--border);
    }
    .sm-cancel-btn:hover { background:var(--hover); border-color:var(--meadow-border); }

    .sm-field-label {
      font-size:10px; font-weight:700; color:var(--muted);
      text-transform:uppercase; letter-spacing:.8px; margin-bottom:8px;
      display:flex; align-items:center; gap:5px;
    }
    .sm-empty {
      display:flex; flex-direction:column; align-items:center;
      justify-content:center; padding:44px 20px; gap:10px; text-align:center;
    }
    .sm-view-link {
      background:none; border:none; font-size:11px; color:var(--meadow);
      cursor:pointer; font-family:'Inter',sans-serif; font-weight:600;
      padding:0; text-decoration:underline;
    }

    /* ── Batch tab styles ───────────────────────────────────────────────────── */
    .sm-batch-row {
      display:flex; align-items:flex-start; gap:12px; padding:11px 14px;
      border-radius:10px; border:1px solid var(--border); background: var(--surface);
      transition:border-color .14s;
    }
    .sm-batch-row.has-conflict { border-color:#fca5a5; background:rgba(239, 68, 68, 0.06); }
    .sm-batch-row.success      { border-color:var(--mint); background:var(--hover); }

    /* ── Thin custom scrollbars ─────────────────────────────────────────────── */
    .sm-scroll { scrollbar-width:thin; scrollbar-color:#C8E6C9 transparent; }
    .sm-scroll::-webkit-scrollbar { width:5px; }
    .sm-scroll::-webkit-scrollbar-track { background:transparent; }
    .sm-scroll::-webkit-scrollbar-thumb { background:#C8E6C9; border-radius:99px; }
    .sm-scroll::-webkit-scrollbar-thumb:hover { background:#81C784; }

    /* ── Batch split columns ────────────────────────────────────────────────── */
    .sm-batch-col { display:flex; flex-direction:column; min-height:0; }
    .sm-batch-col-header { flex-shrink:0; padding:16px 20px 0; }
    .sm-batch-col-body   { flex:1; overflow-y:auto; padding:12px 20px 16px; min-height:0; }
    .sm-batch-col-body.sm-scroll { scrollbar-gutter:stable; }

    /* ── Faculty toolbar: search · sort · filter ───────────────────────────── */
    .sm-select.sm-select-sm {
      height:30px; padding:0 24px 0 9px; width:auto; min-width:0; font-size:11.5px;
      border-radius:8px; background-position:right 8px center; font-weight:500;
    }
    .sm-fac-search { position:relative; flex:1; min-width:0; }
    .sm-fac-search input {
      width:100%; height:30px; box-sizing:border-box; padding:0 26px 0 28px;
      border-radius:8px; border:1px solid var(--border); background:var(--surface);
      color:var(--ink); font-family:'Inter',sans-serif; font-size:11.5px; outline:none;
      transition:border-color .15s, box-shadow .15s;
    }
    .sm-fac-search input::placeholder { color:var(--muted); }
    .sm-fac-search input:hover { border-color:var(--meadow-border); }
    .sm-fac-search input:focus { border-color:var(--mint); box-shadow:0 0 0 3px rgba(0,0,0,.08); }
    .sm-fac-search .sm-s-ico { position:absolute; left:9px; top:50%; transform:translateY(-50%); pointer-events:none; display:flex; }
    .sm-fac-search .sm-s-clear {
      position:absolute; right:5px; top:50%; transform:translateY(-50%);
      width:18px; height:18px; padding:0; border:none; border-radius:50%;
      background:var(--hover); color:var(--muted); cursor:pointer; font-size:13px; line-height:1;
      display:flex; align-items:center; justify-content:center;
    }
    .sm-fac-search .sm-s-clear:hover { background:var(--border); color:var(--ink); }
    .sm-tool-btn {
      height:30px; padding:0 10px; display:flex; align-items:center; gap:5px; flex-shrink:0;
      border-radius:8px; border:1px solid var(--border); background:var(--surface);
      color:var(--muted); font-family:'Inter',sans-serif; font-size:11.5px; font-weight:600;
      cursor:pointer; white-space:nowrap; transition:all .14s;
    }
    .sm-tool-btn:hover { background:var(--hover); color:var(--ink); border-color:var(--meadow-border); }
    .sm-tool-btn.on { background:var(--meadow-soft); border-color:var(--meadow-border); color:var(--meadow); }
    .sm-tool-btn .sm-count {
      min-width:15px; height:15px; padding:0 4px; border-radius:99px;
      background:var(--meadow); color:#fff; font-size:9px; font-weight:700;
      display:inline-flex; align-items:center; justify-content:center;
    }
    .sm-pop {
      position:absolute; top:calc(100% + 6px); right:0; z-index:30; width:240px; padding:10px;
      border-radius:11px; background:var(--surface); border:1px solid var(--border);
      box-shadow:0 12px 32px rgba(0,0,0,.18); animation:sm-in .14s ease-out;
    }
    .sm-seg { display:flex; gap:2px; padding:2px; background:var(--hover); border-radius:8px; }
    .sm-seg button {
      flex:1; border:none; background:transparent; padding:5px 0; border-radius:6px;
      font-family:'Inter',sans-serif; font-size:11px; font-weight:600; color:var(--muted); cursor:pointer;
    }
    .sm-seg button.on { background:var(--surface); color:var(--ink); box-shadow:0 1px 3px rgba(0,0,0,.14); }
    .sm-ftoggle {
      display:flex; align-items:center; gap:8px; width:100%; padding:6px 4px; border:none; border-radius:6px;
      background:transparent; cursor:pointer; text-align:left;
      font-family:'Inter',sans-serif; font-size:11.5px; color:var(--ink);
    }
    .sm-ftoggle:hover { background:var(--hover); }
    .sm-ftoggle .box {
      width:14px; height:14px; border-radius:4px; border:1.5px solid var(--border); flex-shrink:0;
      display:inline-flex; align-items:center; justify-content:center; transition:all .12s;
    }
    .sm-ftoggle.on .box { background:var(--meadow); border-color:var(--meadow); }
    `

/* ── Reusable SVG icons ───────────────────────────────────────────────────── */
const Ic = {
  Layers: ({ size=14, color='currentColor', style={} }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0, ...style}}>
      <polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>
    </svg>
  ),
  Warning: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
      <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  ),
  Link: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
    </svg>
  ),
  Scissors: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <circle cx="6" cy="6" r="3"></circle>
      <circle cx="6" cy="18" r="3"></circle>
      <line x1="20" y1="4" x2="8.12" y2="15.88"></line>
      <line x1="14.47" y1="14.48" x2="20" y2="20"></line>
      <line x1="8.12" y1="8.12" x2="12" y2="12"></line>
    </svg>
  ),
  MapPin: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/>
    </svg>
  ),
  Clock: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
    </svg>
  ),
  User: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
    </svg>
  ),
  Users: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
      <circle cx="9" cy="7" r="4"/>
      <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
      <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
    </svg>
  ),
  Calendar: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <rect x="3" y="4" width="18" height="18" rx="2"/>
      <line x1="3" y1="10" x2="21" y2="10"/>
      <line x1="16" y1="2" x2="16" y2="6"/>
      <line x1="8" y1="2" x2="8" y2="6"/>
    </svg>
  ),
  Check: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <polyline points="20 6 9 17 4 12"/>
    </svg>
  ),
  Save: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
      <polyline points="17 21 17 13 7 13 7 21"/>
      <polyline points="7 3 7 8 15 8"/>
    </svg>
  ),
  Door: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M3 21h18"/><path d="M9 3h12v18H9z"/><circle cx="15" cy="12" r="1" fill={color} stroke="none"/>
    </svg>
  ),
  AlertCircle: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
    </svg>
  ),
  CheckCircle: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
      <polyline points="22 4 12 14.01 9 11.01"/>
    </svg>
  ),
  Search: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
    </svg>
  ),
  Filter: ({ size=14, color='currentColor' }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
      <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
    </svg>
  ),
  Spin: ({ size=14, color=TV.deep }) => (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" style={{animation:'sm-spin .75s linear infinite', flexShrink:0}}>
      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
    </svg>
  ),
}



const FAC_SORTS = [
  { key:'best', label:'Best match'    },
  { key:'name', label:'Name A–Z'      },
  { key:'spec', label:'Specialization'},
  { key:'load', label:'Lowest load'   },
  { key:'free', label:'Most available'},
]
const FAC_FILTER_DEFAULTS = { status:'all', available:false, withinCap:false, inPref:false, hasSpec:false }

/* ── Theme-aware warning colours ────────────────────────────────────────────── */
// Text mixes the status hue with the theme's ink colour, so it comes out dark on
// light surfaces and light on dark ones. Fixed hexes (#92400e / #c2410c) were
// unreadable in dark mode.
const SM_AMBER_TEXT   = 'color-mix(in srgb, #F59E0B 55%, var(--ink, #1f2937))'
const SM_WARN_TEXT    = 'color-mix(in srgb, #EA580C 60%, var(--ink, #1f2937))'
const SM_WARN_ICON    = '#EA580C'
const SM_AMBER_BORDER = 'rgba(245, 158, 11, 0.4)'
const SM_WARN_BORDER  = 'rgba(234, 88, 12, 0.4)'

/* ── Load rules (mirror faculty_assigner.py / fdShared.jsx) ───────────────────
   Regular cap by prep count (24/21/18, part-time 15) minus deloading.
   Full-time: no maximum, but only FULLTIME_INSIDE_EXCESS_ALLOWANCE (6) excess
   units may sit INSIDE 8 AM-5 PM; the rest must be outside it.
   Part-time: 15 + PARTTIME_BUFFER (3) is a hard ceiling.
   A class is "outside" only if it ends by 8 AM or starts at/after 5 PM;
   touching the window counts as inside (same as the auto-assigner).
   Preps = unique course TITLES (CS101 + ITE101 'Programming 1' = 1 prep). ───── */
const SM_REGULAR_START = 8 * 60
const SM_REGULAR_END   = 17 * 60
const smRound = n => Math.round(n * 100) / 100
const smPrep  = ev => String(ev.title || ev.courseCode || '').trim().toLowerCase().replace(/\s+/g, ' ')
const smIsOutside = (start, end) => start != null && end != null && (end <= SM_REGULAR_START || start >= SM_REGULAR_END)

// Units (merge-aware), inside/outside split and preps for a set of events.
// rangeFor lets the caller override a session's time (e.g. the proposed slot).
function smLoadEntries(events, rangeFor = ev => parsePeriodRange(ev.period)) {
  const seen = new Set()
  const preps = new Set()
  let units = 0, inside = 0, outside = 0
  events.forEach(ev => {
    const prep = smPrep(ev)
    if (prep) preps.add(prep)
    const room     = (ev.room || '').trim()
    const timeSlot = (ev.timeSlot || ev.time || ev.period || '').trim()
    if (room && room.toUpperCase() !== 'TBA') {
      const key = `${ev.day}|${room}|${timeSlot}|${ev.courseCode}`
      if (seen.has(key)) return            // merged section — units already counted
      seen.add(key)
    }
    const u = Number(ev.units) || 0
    const r = rangeFor(ev)
    units += u
    if (smIsOutside(r?.start, r?.end)) outside += u; else inside += u
  })
  return { units, inside, outside, preps }
}

// Projected load for one faculty member: existing entries + the sessions being added.
function smProjectLoad(facObj, ex, add) {
  const partTime     = facObj.status === 'part-time'
  const preps        = new Set([...ex.preps, ...add.preps])
  const deload       = sumDeload(facObj.deloading)
  const cap          = getEffectiveMaxUnits(facObj.status, preps.size)        // regular cap with the projected preps
  const capNow       = getEffectiveMaxUnits(facObj.status, ex.preps.size)     // regular cap today
  const teachRegular = Math.max(0, cap - deload)
  const total        = ex.units + add.units
  const inside       = ex.inside + add.inside
  const excess       = smRound(Math.max(0, total - teachRegular))
  let insideExcess = 0, outsideExcess = excess, over = 0, wouldExceed = false
  if (partTime) {
    over        = smRound(Math.max(0, total - (teachRegular + PARTTIME_BUFFER)))
    wouldExceed = over > 0
  } else {
    insideExcess  = smRound(Math.min(excess, Math.max(0, inside - teachRegular)))
    outsideExcess = smRound(excess - insideExcess)
    over          = smRound(Math.max(0, insideExcess - FULLTIME_INSIDE_EXCESS_ALLOWANCE))
    wouldExceed   = over > 0
  }
  return {
    usedUnits:      smRound(ex.units + deload),          // teaching + deloading (same basis as the faculty page)
    maxUnits:       cap,
    sessionUnits:   smRound(add.units),
    projectedUnits: smRound(ex.units + deload + add.units),
    wouldExceed, hasExcess: excess > 0, excess, insideExcess, outsideExcess, over,
    deload, teachRegular, partTime,
    capDrop: preps.size > ex.preps.size && cap < capNow ? { from: capNow, to: cap } : null,
    status: facObj.status,
  }
}

function smLoadMessages(info) {
  if (!info) return []
  const out = []
  if (info.partTime) {
    if (info.wouldExceed) out.push({ level:'danger', text:`${info.over} unit${info.over === 1 ? '' : 's'} over the part-time maximum (${info.maxUnits + PARTTIME_BUFFER} units incl. deloading)` })
    else if (info.hasExcess) out.push({ level:'warn', text:`Uses ${info.excess} of the ${PARTTIME_BUFFER}-unit part-time buffer` })
  } else if (info.hasExcess) {
    out.push({ level:'warn', text:`Excess +${info.excess}: ${info.outsideExcess} outside 8 AM–5 PM · ${info.insideExcess} inside (max ${FULLTIME_INSIDE_EXCESS_ALLOWANCE})` })
    if (info.wouldExceed) out.push({ level:'danger', text:`${info.over} unit${info.over === 1 ? '' : 's'} over the ${FULLTIME_INSIDE_EXCESS_ALLOWANCE}-unit inside-8–5 allowance — extra excess must be outside 8 AM–5 PM` })
  }
  if (info.capDrop) out.push({ level:'warn', text:`New prep lowers the regular cap ${info.capDrop.from} → ${info.capDrop.to} units` })
  return out
}

function SmLoadNotes({ msgs, title = 'Unit load' }) {
  if (!msgs.length) return null
  const danger = msgs.some(m => m.level === 'danger')
  return (
    <div style={{ display:'flex', alignItems:'flex-start', gap:8, padding:'8px 11px', borderRadius:8, fontSize:11.5, flex:1,
      background: danger ? 'rgba(220, 38, 38, 0.06)' : 'rgba(217, 119, 6, 0.05)',
      border: `1px solid ${danger ? 'rgba(220, 38, 38, 0.35)' : SM_AMBER_BORDER}` }}>
      <span style={{ marginTop:1 }}><Ic.Warning size={12} color={danger ? '#EF4444' : SM_WARN_ICON} /></span>
      <div style={{ display:'flex', flexDirection:'column', gap:2 }}>
        <span style={{ fontWeight:700, color: danger ? '#EF4444' : SM_WARN_TEXT }}>{title}</span>
        {msgs.map((m, i) => (
          <span key={i} style={{ fontWeight:600, color: m.level === 'danger' ? '#EF4444' : SM_WARN_TEXT }}>{m.text}</span>
        ))}
      </div>
    </div>
  )
}

/* ── Department scoping (mirrors app/core/departments.py) ───────────────────── */
// Minor subjects (GEC/MAT/PE/NSTP/GE) are taught by other departments -> pick from other-dept faculty.
// Everything else -> home-department faculty only. A blank Department counts as home.
const SM_HOME_DEPT      = 'CCS'   // later: derive from the logged-in user's department
const SM_MINOR_PREFIXES = ['GEC', 'MAT', 'PE', 'NSTP', 'GE']
const smIsMinorCode = code => SM_MINOR_PREFIXES.some(p => String(code || '').toUpperCase().startsWith(p))
const smIsHomeFaculty = f => {
  const d = String(f?.Department || '').replace(/\s+/g, ' ').trim().toUpperCase()
  return !d || d === SM_HOME_DEPT
}
const smEligiblePool = (list, courseCode) =>
  list.filter(f => smIsMinorCode(courseCode) ? !smIsHomeFaculty(f) : smIsHomeFaculty(f))


function FilterToggle({ checked, onChange, label }) {
  return (
    <button type="button" className={`sm-ftoggle${checked ? ' on' : ''}`} onClick={onChange}>
      <span className="box">{checked && <Ic.Check size={9} color="#fff" />}</span>
      {label}
    </button>
  )
}

export function OverrideConfirmDialog({ event, newDay, newPeriod, newRoom, newFaculty, conflicts, onConfirm, onCancel }) {
  return (
    <ModalOverlay onClose={onCancel}>
      <div style={{
        background: 'var(--surface)', borderRadius:14, padding:24,
        width:640, maxWidth:'95vw', maxHeight:'90vh', overflowY:'auto',
        boxShadow:'0 20px 60px rgba(0,0,0,0.22)',
        border:`1px solid ${TV.border}`, fontFamily:'Inter,sans-serif',
        animation:'sm-in .2s cubic-bezier(.4,0,.2,1)',
      }}>
        <ModalHeader title="Confirm Override" subtitle="This will force the change despite detected conflicts." onClose={onCancel} fontSize={15} />

        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, marginBottom:16 }}>
          <div style={{ padding:14, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:10 }}>
            <p style={{ fontSize:9.5, fontWeight:700, color:SM_WARN_TEXT, textTransform:'uppercase', letterSpacing:'.8px', margin:'0 0 8px' }}>Current</p>
            <p style={{ margin:'0 0 3px', fontWeight:700, fontSize:13, color:TV.text }}>{event.courseCode}</p>
            <p style={{ margin:0, fontSize:11.5, color:TV.muted }}>{event.day} · {event.period}</p>
            <p style={{ margin:'2px 0 0', fontSize:11.5, color:TV.muted }}>Room: {event.room || '—'} · {event.faculty || 'TBA'}</p>
          </div>
          <div style={{ padding:14, background:'var(--hover)', border:'1px solid var(--meadow-border)', borderRadius:10 }}>
            <p style={{ fontSize:9.5, fontWeight:700, color: 'var(--meadow-text)', textTransform:'uppercase', letterSpacing:'.8px', margin:'0 0 8px' }}>New</p>
            <p style={{ margin:'0 0 3px', fontWeight:700, fontSize:13, color:TV.text }}>{event.courseCode}</p>
            <p style={{ margin:0, fontSize:11.5, color:TV.muted }}>{newDay} · {newPeriod}</p>
            <p style={{ margin:'2px 0 0', fontSize:11.5, color:TV.muted }}>Room: {newRoom} · {newFaculty || 'TBA'}</p>
          </div>
        </div>

        {conflicts.length > 0 && (
          <>
            <div style={{ display:'flex', alignItems:'center', gap:6, margin:'0 0 6px', fontSize:12, fontWeight:700, color:'#EF4444' }}>
              <Ic.Warning size={13} color='#EF4444' />
              {conflicts.length} class{conflicts.length > 1 ? 'es' : ''} will conflict
            </div>
            <ConflictTable conflicts={conflicts} />
          </>
        )}

        <div style={{ display:'flex', gap:10, marginTop:20, borderTop:`1px solid ${TV.border}`, paddingTop:16 }}>
          <button onClick={onConfirm} style={{ flex:1, padding:'10px 16px', fontSize:13, fontWeight:700, background:'#EF4444', color: '#fff', border:'none', borderRadius:9, cursor:'pointer', fontFamily:'Inter,sans-serif', display:'flex', alignItems:'center', justifyContent:'center', gap:6 }}>
            <Ic.Warning size={13} color="#fff" /> Force Override
          </button>
          <button onClick={onCancel} style={{ flex:1, padding:'10px 16px', fontSize:13, fontWeight:600, background: 'var(--surface)', color:TV.text, border:`1px solid ${TV.border}`, borderRadius:9, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
            Cancel
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}

/* ════════════════════════════════════════════════════════════════════════════
   Main component
   ════════════════════════════════════════════════════════════════════════════ */
export default function SessionModal({ event, allEvents, onClose, onSaved, masterRooms, masterFacultyList, readOnly = false, overrideFn = overrideSession, onSplitEvent, onMergeEvent }) {
  const isDark = document.documentElement.getAttribute('data-mode') === 'dark'
  const originalRange = parsePeriodRange(event.period)
  const duration      = originalRange?.duration ?? 60
  const evId          = getEventId(event)
  const merged        = !!findMergePartner(event, allEvents)
  const mergePartner  = findMergePartner(event, allEvents)
  const progColor     = programColor(event.program)

  const prevEventToMerge = !readOnly ? allEvents.find(e => e.courseCode === event.courseCode && e.program === event.program && String(e.year) === String(event.year) && e.block === event.block && e.day === event.day && e.room === event.room && getEventId(e) !== evId && parsePeriodRange(e.period)?.end === originalRange?.start) : null; const canMergeNext = !readOnly && !!allEvents.find(e => e.courseCode === event.courseCode && e.program === event.program && String(e.year) === String(event.year) && e.block === event.block && e.day === event.day && e.room === event.room && getEventId(e) !== evId && parsePeriodRange(e.period)?.start === originalRange?.end); const splitKey = `${event.courseCode}|${event.program}|${event.year}|${event.block}|${event.session}`; let splitCount = 0; for (const e of allEvents) { if (`${e.courseCode}|${e.program}|${e.year}|${e.block}|${e.session}` === splitKey) splitCount++; }; const canSplit = !readOnly && duration > 30 && splitCount === 1
  const isLab         = event.session?.toUpperCase().includes('LAB')

  // ── Single-session state ──────────────────────────────────────────────────
  const [tab,         setTab]         = useState('details')

  const { TourElement, startTour } = useTour('sessionModal', [
    {
      target: '#tour-sm-header',
      title: 'Session Overview',
      content: 'This is the session you clicked from the grid. The faculty chip on the right shows who\'s currently assigned — Unassigned means TBA. A "Merged Block" tag means this session shares its room/day/time with a sibling block; drag either card to a different slot from the grid to unmerge them.',
      disableBeacon: true,
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-details',
      title: 'Details Tab',
      content: 'Edit this single session\'s day, time, and faculty directly. Changes here only apply to this one session — for a course taught across multiple blocks, this is the tab to use if you only want to change one of them.',
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-rooms',
      title: 'Rooms Tab',
      content: 'Pick a new room for this session. A red highlight on a room means moving there would create a conflict; a blue highlight means dropping into that room would instead merge this session with a sibling block.',
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-conflicts',
      title: 'Conflicts Tab',
      content: 'Lists every other session that overlaps this one in time, broken down by whether it\'s a Room, Section, or Faculty conflict, so you can see exactly what would need to change before this session can move.',
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-batch',
      title: 'Assign All — Batch Faculty Assignment',
      content: 'Assigns one faculty member to this session and every merged/sibling session at once (e.g. the same course\'s lecture and lab blocks, or every section taught across several days) instead of editing each one individually. It ranks candidates by availability and projects each one\'s resulting unit load against their cap, and flags any sibling session where that faculty member would already be double-booked — you confirm an override per conflict, the same as a normal drag-and-drop move, before anything saves. Part-time faculty whose preferred days or hours don\'t cover a session get an orange "Off-pref" flag — a warning only, it doesn\'t block the assignment.',
      isPrimary: false,
    },
  ], true, { isPrimary: false })

  const [newRoom,     setNewRoom]     = useState(event.room)
  const [newDay,      setNewDay]      = useState(event.day)
  const [newFaculty,  setNewFaculty]  = useState(event.faculty)
  const [newStart,    setNewStart]    = useState(originalRange?.start ?? DAY_START_HOUR * 60)
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState('')
  const [showConfirm, setShowConfirm] = useState(false)

  // ── Batch-assign state ────────────────────────────────────────────────────
  const [batchFaculty,  setBatchFaculty]  = useState(event.faculty && event.faculty !== 'TBA' ? event.faculty : '')
  const [batchSaving,   setBatchSaving]   = useState(false)
  const [batchError,    setBatchError]    = useState('')
  const [batchResults,  setBatchResults]  = useState(null) // null = not run yet

  // ── Faculty picker: search / sort / filter ────────────────────────────────
  const [facQuery,      setFacQuery]      = useState('')
  const [facSort,       setFacSort]       = useState('best')
  const [facFilters,    setFacFilters]    = useState(FAC_FILTER_DEFAULTS)
  const [facFilterOpen, setFacFilterOpen] = useState(false)
  const [infoFac,      setInfoFac]      = useState(null)   // faculty doc shown in the info modal

  // ── Merge state (read-only; merging is now done via drag-and-drop) ───────

  const newEnd    = newStart + duration
  const newPeriod = `${minutesToTimeLabel(newStart)} - ${minutesToTimeLabel(newEnd)}`

  /* ── Single-session conflict calculations ───────────────────────────────── */
  const currentConflicts = useMemo(() =>
    originalRange
      ? findConflicts(allEvents, { evId, day:event.day, startMin:originalRange.start, endMin:originalRange.end, room:event.room, faculty:event.faculty, program:event.program, year:event.year, block:event.block })
      : [],
  [event, allEvents, evId, originalRange])

  const previewConflicts = useMemo(() =>
    findConflicts(allEvents, { evId, day:newDay, startMin:newStart, endMin:newEnd, room:newRoom, faculty:newFaculty, program:event.program, year:event.year, block:event.block }),
  [allEvents, evId, newDay, newStart, newEnd, newRoom, newFaculty, event.program, event.year, event.block])

  /* ── Merge-partner predicate (hoisted so totalConflicts and JSX can share it) */
  // A merge partner shares courseCode / program / year but a different block —
  // their room overlap is intentional, not a real scheduling conflict.
  const isMergePartner = c =>
    c.courseCode === event.courseCode &&
    String(c.year) === String(event.year) &&
    c.program     === event.program &&
    c.block       !== event.block

  /* ── Room + time conflict maps ──────────────────────────────────────────── */
  const timeOptions  = TIME_SLOTS.filter(s => s.startMinutes <= DAY_END_HOUR * 60 - duration)
  const facPool      = smEligiblePool(masterFacultyList, event.courseCode)
  const allFacNames  = [...new Set([...facPool.map(f => f.name), event.faculty])].filter(n => n && n !== 'TBA').sort()
  const lectureRooms = masterRooms.lecture ?? []
  const labRooms     = masterRooms.lab     ?? []
  const knownRooms   = new Set([...lectureRooms, ...labRooms])
  const otherRooms   = [...new Set(allEvents.map(e => e.room).filter(r => r && r !== 'TBA' && !knownRooms.has(r)))].sort()

  /* ── Merge preview: which time slots would merge this with another event ─── */
  // Only fires when the proposed slot EXACTLY matches an existing partner's period.
  // We do NOT use areMergePartners here because its legacy -A/-B suffix rule
  // matches regardless of time, causing false positives on every overlapping slot.
  const mergePreviewMap = useMemo(() => {
    const m = new Map()
    if (!event.courseCode || !newRoom || newRoom === 'TBA') return m
    TIME_SLOTS.forEach(s => {
      if (s.startMinutes > DAY_END_HOUR * 60 - duration) return
      const sEnd = s.startMinutes + duration
      const partner = allEvents.find(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.day     !== newDay)   return false
        if (ev.room    !== newRoom)  return false
        if (ev.courseCode !== event.courseCode) return false
        if (ev.program    !== event.program)    return false
        if (String(ev.year) !== String(event.year)) return false
        if (ev.block === event.block) return false   // must be a different block
        // Exact time match — both events must occupy the same slot
        const evRange = parsePeriodRange(ev.period)
        return evRange && evRange.start === s.startMinutes && evRange.end === sEnd
      })
      if (partner) m.set(s.startMinutes, partner)
    })
    return m
  }, [allEvents, evId, event.courseCode, event.program, event.year, event.block, newRoom, newDay, duration])

  // mergePreviewRooms: for the current newStart, which rooms would cause a merge?
  const mergePreviewRooms = useMemo(() => {
    const set = new Set()
    if (!event.courseCode) return set
    const sEnd = newStart + duration
    ;[...lectureRooms, ...labRooms, ...otherRooms].forEach(r => {
      if (!r || r === 'TBA') return
      const hasMerge = allEvents.some(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.day     !== newDay) return false
        if (ev.room    !== r)      return false
        if (ev.courseCode !== event.courseCode) return false
        if (ev.program    !== event.program)    return false
        if (String(ev.year) !== String(event.year)) return false
        if (ev.block === event.block) return false
        const evRange = parsePeriodRange(ev.period)
        return evRange && evRange.start === newStart && evRange.end === sEnd
      })
      if (hasMerge) set.add(r)
    })
    return set
  }, [allEvents, evId, event.courseCode, event.program, event.year, event.block, newStart, duration, newDay, lectureRooms, labRooms, otherRooms])

  const roomConflictSet = useMemo(() => {
    const set = new Set()
    ;[...lectureRooms, ...labRooms, ...otherRooms].forEach(r => {
      const c = findConflicts(allEvents, { evId, day:newDay, startMin:newStart, endMin:newEnd, room:r, faculty:null, program:null, year:null, block:null })
      if (c.length > 0) set.add(r)
    })
    return set
  }, [allEvents, evId, newDay, newStart, newEnd])

  const timeConflictMap = useMemo(() => {
    const m = new Map()
    TIME_SLOTS.forEach(s => {
      if (s.startMinutes > DAY_END_HOUR * 60 - duration) return
      const c = findConflicts(allEvents, { evId, day:newDay, startMin:s.startMinutes, endMin:s.startMinutes + duration, room:newRoom, faculty:newFaculty, program:event.program, year:event.year, block:event.block })
      if (c.length > 0) {
        const typeSet = new Set()
        c.forEach(x => { if (x.conflictLabel) x.conflictLabel.replace(' Conflict','').split(' + ').forEach(t => typeSet.add(t)) })
        m.set(s.startMinutes, { conflicts:c, typeLabel:[...typeSet].join(' + ') || 'Conflict' })
      }
    })
    return m
  }, [allEvents, evId, newDay, newRoom, newFaculty, duration, event.program, event.year, event.block])

  /* ── Faculty availability at current selected time slot ─────────────────── */
  const facultyAvailabilityMap = useMemo(() => {
    const map = new Map()
    allFacNames.forEach(fac => {
      const conflicts = allEvents.filter(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.faculty !== fac)      return false
        if (ev.day     !== newDay)   return false
        const evRange = parsePeriodRange(ev.period)
        if (!evRange) return false
        return timeOverlaps({ start:newStart, end:newEnd }, evRange)
      })
      map.set(fac, conflicts)
    })
    return map
  }, [allFacNames, allEvents, evId, newDay, newStart, newEnd])

  /* ── Per-time-slot faculty conflict map (for time picker labels) ─────────── */
  const facultyTimeConflictMap = useMemo(() => {
    if (!newFaculty || newFaculty === 'TBA') return new Map()
    const m = new Map()
    TIME_SLOTS.forEach(s => {
      if (s.startMinutes > DAY_END_HOUR * 60 - duration) return
      const sEnd = s.startMinutes + duration
      const fc = allEvents.filter(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.faculty !== newFaculty) return false
        if (ev.day     !== newDay)     return false
        const evRange = parsePeriodRange(ev.period)
        if (!evRange) return false
        return timeOverlaps({ start:s.startMinutes, end:sEnd }, evRange)
      })
      if (fc.length > 0) m.set(s.startMinutes, fc)
    })
    return m
  }, [allEvents, evId, newDay, newFaculty, duration])

  const siblingEvents = useMemo(() => {
    const sortFn = (a, b) => {
      const dayOrder = DAYS.indexOf(a.day) - DAYS.indexOf(b.day)
      if (dayOrder !== 0) return dayOrder
      return (parsePeriodRange(a.period)?.start ?? 0) - (parsePeriodRange(b.period)?.start ?? 0)
    }

    const makeBlockKey = (e) => `${e.program}-${e.year}-${e.block}`
    const targetBlockKey = makeBlockKey(event)

    if (!merged) {
      // Not merged — return only sessions belonging to this block
      return allEvents.filter(e =>
        e.courseCode === event.courseCode &&
        makeBlockKey(e) === targetBlockKey
      ).sort(sortFn)
    }

    // Merged — include this block AND its current merge partner's block
    const relatedBlockKeys = new Set([targetBlockKey])
    if (mergePartner) relatedBlockKeys.add(makeBlockKey(mergePartner))

    return allEvents.filter(e =>
      e.courseCode === event.courseCode &&
      relatedBlockKeys.has(makeBlockKey(e))
    ).sort(sortFn)
    
  }, [allEvents, event.courseCode, event.block, event.program, event.year, merged])

  const batchConflictMap = useMemo(() => {
    if (!batchFaculty || batchFaculty === 'TBA') return new Map()
    const siblingIds = new Set(siblingEvents.map(getEventId))
    const map = new Map()
    siblingEvents.forEach(sib => {
      const sibId    = getEventId(sib)
      const sibRange = parsePeriodRange(sib.period)
      if (!sibRange) return
      const conflicts = allEvents.filter(ev => {
        if (siblingIds.has(getEventId(ev))) return false  // skip the whole sibling group
        if (ev.day !== sib.day)             return false
        if (ev.faculty !== batchFaculty)    return false
        const evRange = parsePeriodRange(ev.period)
        if (!evRange) return false
        return timeOverlaps(sibRange, evRange)
      })
      if (conflicts.length > 0) map.set(sibId, conflicts)
    })
    return map
  }, [siblingEvents, allEvents, batchFaculty])

  const batchConflictCount = batchConflictMap.size

  /* ── Batch: per-faculty aggregate availability across ALL sibling sessions ── */
  // For the current event specifically, we use newStart/newDay (the proposed time
  // from the Details tab) so the list stays live as you change the time picker.
  // For all other siblings we use their actual saved period/day.
  const batchFacultyStatusMap = useMemo(() => {
    const siblingIds = new Set(siblingEvents.map(getEventId))
    const map = new Map()
    allFacNames.forEach(fac => {
      let conflictCount = 0
      siblingEvents.forEach(sib => {
        const isCurrentEvent = getEventId(sib) === evId
        // Use proposed time for the current event, saved time for siblings
        const checkDay   = isCurrentEvent ? newDay   : sib.day
        const checkStart = isCurrentEvent ? newStart : (parsePeriodRange(sib.period)?.start ?? null)
        const checkEnd   = isCurrentEvent ? newEnd   : (parsePeriodRange(sib.period)?.end   ?? null)
        if (checkStart == null || checkEnd == null) return
        const hasConflict = allEvents.some(ev => {
          if (siblingIds.has(getEventId(ev))) return false
          if (ev.faculty !== fac || ev.day !== checkDay) return false
          const evRange = parsePeriodRange(ev.period)
          if (!evRange) return false
          return timeOverlaps({ start: checkStart, end: checkEnd }, evRange)
        })
        if (hasConflict) conflictCount++
      })
      map.set(fac, conflictCount)
    })
    return map
  }, [allFacNames, siblingEvents, allEvents, evId, newDay, newStart, newEnd])

  /* ── Part-time preference check (preferred days / hours) ───────────────── */
  // For every part-time faculty member with preferences on file, find which of
  // the affected sessions would land outside their preferred days/hours.
  // Same convention as batchFacultyStatusMap: the session being edited uses the
  // proposed day/time from the Details tab, siblings use their saved slot.
  // A soft warning only — it never forces an override.
  const facultyPrefMap = useMemo(() => {
    const map = new Map()
    masterFacultyList.forEach(facObj => {
      if (facObj.status !== 'part-time') return
      const pref = getFacultyPreference(facObj)
      if (!pref) return
      const violations = new Map()   // sibId → { dayOff, timeOff, day, start, end }
      siblingEvents.forEach(sib => {
        const sibId = getEventId(sib)
        const isCurrentEvent = sibId === evId
        const range = parsePeriodRange(sib.period)
        const v = checkPreferenceViolation(
          pref,
          isCurrentEvent ? newDay   : sib.day,
          isCurrentEvent ? newStart : (range?.start ?? null),
          isCurrentEvent ? newEnd   : (range?.end   ?? null),
        )
        if (v) violations.set(sibId, v)
      })
      map.set(facObj.name, { pref, summary: formatPreferenceSummary(pref), violations })
    })
    return map
  }, [masterFacultyList, siblingEvents, evId, newDay, newStart, newEnd])

  const selectedPref   = batchFaculty && batchFaculty !== 'TBA' ? (facultyPrefMap.get(batchFaculty) ?? null) : null
  const batchPrefCount = selectedPref?.violations.size ?? 0

  /* ── Per-faculty unit load (excludes sibling sessions being re-assigned) ───
     Projects each faculty member's load WITH the sessions being assigned, using
     the load rules above: deloading, prep-tier cap, excess split inside/outside
     8 AM-5 PM, part-time buffer. The session being edited uses its proposed time. */
  const facultyUnitMap = useMemo(() => {
    const sibIds = new Set(siblingEvents.map(getEventId))
    const add = smLoadEntries(siblingEvents, ev => (
      getEventId(ev) === evId ? { start:newStart, end:newEnd } : parsePeriodRange(ev.period)
    ))
    const map = new Map()
    masterFacultyList.forEach(facObj => {
      const mine = allEvents.filter(ev => ev.faculty === facObj.name && !sibIds.has(getEventId(ev)))
      map.set(facObj.name, smProjectLoad(facObj, smLoadEntries(mine), add))
    })
    return map
  }, [masterFacultyList, allEvents, siblingEvents, evId, newStart, newEnd])

  /* ── Specialization match map: name → rating (1-5) if they teach this course ── */
  const facultySpecMap = useMemo(() => {
    const map = new Map()
    masterFacultyList.forEach(facObj => {
      const specs = Array.isArray(facObj.specializations) ? facObj.specializations : []
      const match = specs.find(s => {
        const code = typeof s === 'string' ? s : s.courseCode
        return code && event.courseCode &&
          code.trim().toUpperCase() === event.courseCode.trim().toUpperCase()
      })
      if (match) map.set(facObj.name, typeof match === 'object' ? (match.rating ?? 3) : 3)
    })
    return map
  }, [masterFacultyList, event.courseCode])

  /* name -> full faculty document (for the department badge + info modal) */
  const facultyByName = useMemo(
    () => new Map(masterFacultyList.map(f => [f.name, f])),
    [masterFacultyList]
  )

  /* ── Details tab: load impact of moving THIS session (assigned faculty only) ── */
  const detailsLoad = useMemo(() => {
    const fac = newFaculty && newFaculty !== 'TBA' ? facultyByName.get(newFaculty) : null
    if (!fac) return null
    if (newDay === event.day && newStart === originalRange?.start && newFaculty === event.faculty) return null
    const mine = allEvents.filter(ev => ev.faculty === fac.name && getEventId(ev) !== evId)
    return smProjectLoad(fac, smLoadEntries(mine), smLoadEntries([event], () => ({ start:newStart, end:newEnd })))
  }, [facultyByName, newFaculty, newDay, newStart, newEnd, allEvents, evId, event, originalRange?.start])
  const detailsLoadMsgs = useMemo(() => smLoadMessages(detailsLoad), [detailsLoad])
  const selectedLoadMsgs = batchFaculty && batchFaculty !== 'TBA' ? smLoadMessages(facultyUnitMap.get(batchFaculty)) : []

  /* ── Ranked faculty list: best spec match first, conflicts / unit overflow last ── */
  const rankedFaculty = useMemo(() => {
    return allFacNames.slice().sort((a, b) => {
      const aSpec = facultySpecMap.get(a) ?? 0
      const bSpec = facultySpecMap.get(b) ?? 0
      const aConf = batchFacultyStatusMap.get(a) ?? 0
      const bConf = batchFacultyStatusMap.get(b) ?? 0
      const aOver = facultyUnitMap.get(a)?.wouldExceed ? 1 : facultyUnitMap.get(a)?.hasExcess ? 0.3 : 0
      const bOver = facultyUnitMap.get(b)?.wouldExceed ? 1 : facultyUnitMap.get(b)?.hasExcess ? 0.3 : 0
      const aPref = facultyPrefMap.get(a)?.violations.size ?? 0
      const bPref = facultyPrefMap.get(b)?.violations.size ?? 0
      // Higher score floats to top of list
      const score = (spec, conf, over, pref) => spec * 20 - conf * 6 - over * 10 - pref * 4
      const diff  = score(bSpec, bConf, bOver, bPref) - score(aSpec, aConf, aOver, aPref)
      return diff !== 0 ? diff : a.localeCompare(b)
    })
  }, [allFacNames, facultySpecMap, batchFacultyStatusMap, facultyUnitMap, facultyPrefMap])

  /* ── Faculty picker: apply search + filters + sort to the ranked list ─────── */
  const activeFilterCount =
    (facFilters.status !== 'all' ? 1 : 0) + (facFilters.available ? 1 : 0) +
    (facFilters.withinCap ? 1 : 0) + (facFilters.inPref ? 1 : 0) + (facFilters.hasSpec ? 1 : 0)
  const isFacFiltered = !!facQuery.trim() || activeFilterCount > 0
  const clearFacFilters = () => { setFacQuery(''); setFacFilters(FAC_FILTER_DEFAULTS) }
  const toggleFacFilter = key => setFacFilters(f => ({ ...f, [key]: !f[key] }))

  const visibleFaculty = useMemo(() => {
    const norm   = str => String(str).toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
    const tokens = norm(facQuery).split(' ').filter(Boolean)
    const list = rankedFaculty.filter(fac => {
      if (tokens.length) { const n = norm(fac); if (!tokens.every(t => n.includes(t))) return false }
      const unit = facultyUnitMap.get(fac)
      if (facFilters.status !== 'all' && unit?.status !== facFilters.status)           return false
      if (facFilters.available  && (batchFacultyStatusMap.get(fac) ?? 0) > 0)          return false
      if (facFilters.withinCap  && unit?.wouldExceed)                                  return false
      if (facFilters.inPref     && (facultyPrefMap.get(fac)?.violations.size ?? 0) > 0) return false
      if (facFilters.hasSpec    && !facultySpecMap.has(fac))                           return false
      return true
    })
    if (facSort === 'best') return list
    const rank = new Map(rankedFaculty.map((f, i) => [f, i]))
    const cmp = {
      name: (a, b) => a.localeCompare(b),
      spec: (a, b) => (facultySpecMap.get(b) ?? 0) - (facultySpecMap.get(a) ?? 0) || a.localeCompare(b),
      load: (a, b) => (facultyUnitMap.get(a)?.usedUnits ?? 0) - (facultyUnitMap.get(b)?.usedUnits ?? 0) || a.localeCompare(b),
      free: (a, b) => (batchFacultyStatusMap.get(a) ?? 0) - (batchFacultyStatusMap.get(b) ?? 0) || rank.get(a) - rank.get(b),
    }[facSort]
    return [...list].sort(cmp)
  }, [rankedFaculty, facQuery, facFilters, facSort, facultyUnitMap, batchFacultyStatusMap, facultyPrefMap, facultySpecMap])

  /* ── Merge: partner detection (when already merged) ─────────────────────── */
  async function handleBatchSave() {
    if (readOnly) return
    // Allow TBA to explicitly unassign; only block when nothing is selected at all
    const facultyValue = batchFaculty === 'TBA' ? 'TBA' : batchFaculty
    if (facultyValue === '' || facultyValue == null) {
      setBatchError('Please select a faculty member or choose Unassigned (TBA).')
      return
    }
    setBatchSaving(true); setBatchError(''); setBatchResults(null)
    const results = []
    for (const sib of siblingEvents) {
      try {
        await overrideFn({
          schedule_id:  sib.schedule_id,
          courseCode:   sib.courseCode,
          block:        sib.block,
          session:      sib.session,
          new_room:     sib.room,
          new_day:      sib.day,
          new_period:   sib.period,
          new_faculty:  facultyValue,
          force_override: (merged || batchConflictMap.has(getEventId(sib))) ? true : undefined,
        })
        results.push({ sib, ok:true })
      } catch (err) {
        const detail = err.response?.data?.detail
        const msg    = detail?.conflict
          ? `Conflict with ${detail.conflicting_event?.courseCode} ${detail.conflicting_event?.block}`
          : (typeof detail === 'string' ? detail : 'Failed')
        results.push({ sib, ok:false, error:msg })
      }
    }
    setBatchResults(results)
    setBatchSaving(false)
    const allOk = results.every(r => r.ok)
    if (allOk) {
      const updatedEvents = results.map(r => ({
        ...r.sib,
        faculty: facultyValue,
        facultyAutoAssigned: false,
        assignmentScore: null,
      }))
      onSaved(updatedEvents); onClose()
    }
  }

  /* ── Merge handler ──────────────────────────────────────────────────────── */
  const hasChanges     = newRoom !== event.room || newDay !== event.day || newStart !== originalRange?.start || newFaculty !== event.faculty
  const totalConflicts = currentConflicts.filter(c => !isMergePartner(c)).length + previewConflicts.filter(c => !isMergePartner(c)).length

  /* ── Save logic (single session) ───────────────────────────────────────── */
  async function doSave(force = false) {
    if (readOnly) return
    setSaving(true); setError('')
    try {
      await overrideFn({
        schedule_id: event.schedule_id, // <-- ADD THIS LINE
        courseCode:event.courseCode, 
        block:event.block, 
        session:event.session,
        new_room:newRoom, 
        new_day:newDay, 
        new_period:newPeriod,
        new_faculty:newFaculty !== event.faculty ? newFaculty : undefined,
        force_override:force || undefined,
      })
      // Build the updated event object and pass it up — no page reload needed
      const updatedEvent = {
        ...event,
        room:   newRoom,
        day:    newDay,
        period: newPeriod,
        ...(newFaculty !== event.faculty
          ? { faculty: newFaculty, facultyAutoAssigned: false, assignmentScore: null }
          : {}),
      }
      onSaved(updatedEvent); onClose()
    } catch (err) {
      const detail = err.response?.data?.detail
      if (detail?.conflict) {
        const ce = detail.conflicting_event
        setError(`Conflict with ${ce.courseCode} ${ce.block} (${ce.session}).`)
      } else {
        setError(typeof detail === 'string' ? detail : 'Failed to save changes.')
      }
    } finally { setSaving(false) }
  }

  function handleSave() {
    if (previewConflicts.length > 0) setShowConfirm(true)
    else doSave(false)
  }

  /* ── Tab definitions ────────────────────────────────────────────────────── */
  const TABS = [
    { key:'details',   label:'Details',    icon:<Ic.Calendar size={11} />, count:null,                    warn:false },
    { key:'rooms',     label:'Rooms',      icon:<Ic.Door     size={11} />, count:null,                    warn:roomConflictSet.has(newRoom), merge: mergePreviewRooms.has(newRoom) && !roomConflictSet.has(newRoom) },
    { key:'conflicts', label:'Conflicts',  icon:<Ic.Warning  size={11} />, count:totalConflicts||null,    warn:totalConflicts > 0 },
    { key:'batch',     label:'Assign All', icon:<Ic.Users    size={11} />, count:siblingEvents.length||null, warn:batchPrefCount > 0 },
  ]

  /* ── Combined section label: e.g. "BSCS 3-A" ───────────────────────────── */
  const sectionLabel = [
    event.program,
    event.year ? `${event.year}` : null,
    event.block ? `-${event.block}` : null,
  ].filter(Boolean).join('')

  /* ════════════════════════════════════════════════════════════════════════ */
  return (
    <>
      <ModalOverlay onClose={onClose}>
        {TourElement}
        <div style={{
          background: 'var(--surface)', borderRadius:16, width:1240, maxWidth:'98vw',
          maxHeight:'94vh', minHeight: tab === 'batch' ? 'min(800px, 92vh)' : undefined,
          display:'flex', flexDirection:'column',
          boxShadow:'0 24px 72px rgba(0,0,0,0.24)', border:`1px solid ${TV.border}`,
          fontFamily:'Inter,sans-serif', animation:'sm-in .22s cubic-bezier(.4,0,.2,1)',
          overflow:'hidden',
        }}>

          {/* ── HEADER ─────────────────────────────────────────────────────── */}
          <div id="tour-sm-header" style={{ padding:'20px 24px 0', flexShrink:0 }}>

            {/* Course identity row */}
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:16, gap:12 }}>

              {/* Left: info */}
              <div style={{ minWidth:0, flex:1 }}>
                <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:5 }}>
                  <span style={{ fontSize:18, fontWeight:800, color:TV.text, letterSpacing:'-.5px', lineHeight:1 }}>
                    {event.courseCode}
                  </span>
                  {merged && mergePartner && (
                    <span
                      style={{ position:'relative', display:'inline-flex' }}
                      onMouseEnter={e => { const t = e.currentTarget.querySelector('.sm-merge-tip'); if(t) t.style.display='block' }}
                      onMouseLeave={e => { const t = e.currentTarget.querySelector('.sm-merge-tip'); if(t) t.style.display='none' }}
                    >
                      <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:10, fontWeight:700, color:TV.deep, background:TV.pale, border:`1px solid ${TV.light}`, padding:'2px 8px', borderRadius:6, cursor:'default' }}>
                        <Ic.Layers size={9} color={TV.deep} /> Merged Block
                      </span>
                      <div className="sm-merge-tip" style={{
                        display:'none', position:'absolute', top:'calc(100% + 6px)', left:0, zIndex:20,
                        width:260, padding:'11px 13px', borderRadius:10,
                        background:'#1e293b', color: '#fff', fontSize:11, lineHeight:1.65,
                        boxShadow:'0 8px 28px rgba(0,0,0,.22)', whiteSpace:'normal',
                      }}>
                        <div style={{ fontWeight:700, color: '#fff', marginBottom:4, display:'flex', alignItems:'center', gap:5 }}>
                          <Ic.Layers size={10} color='#fff' />
                          Merged with {mergePartner.program} {mergePartner.year}-{mergePartner.block}
                        </div>
                        <div style={{ color:'#a5b4fc', fontSize:10.5 }}>
                          Both sections share the same room, day, and time.
                          Drag either card to a different slot to unmerge.
                        </div>
                        <div style={{ width:8, height:8, background:'#1e293b', transform:'rotate(45deg)', position:'absolute', top:-4, left:16 }} />
                      </div>
                    </span>
                  )}
                  {merged && !mergePartner && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:10, fontWeight:700, color:TV.deep, background:TV.pale, border:`1px solid ${TV.light}`, padding:'2px 8px', borderRadius:6 }}>
                      <Ic.Layers size={9} color={TV.deep} /> Merged Block
                    </span>
                  )}
                </div>

                {event.title && (
                  <p style={{ margin:'0 0 8px', fontSize:12, color:TV.muted, lineHeight:1.45, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:480 }}>
                    {event.title}
                  </p>
                )}

                <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
                  {event.program && (
                    <span style={{ fontSize:10, fontWeight:700, background:progColor.bg, color:progColor.text, border:`1px solid ${progColor.border}`, padding:'2px 8px', borderRadius:5 }}>
                      {sectionLabel}
                    </span>
                  )}
                  {event.session && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:10, fontWeight: isLab ? 700 : 400, padding:'2px 8px', borderRadius:5, border:`1px solid ${isLab ? TV.light : TV.border}`, background: isLab ? TV.pale : 'var(--surface)', color: isLab ? TV.deep : TV.muted }}>
                      {event.session}
                    </span>
                  )}
                  {event.room && event.room !== 'TBA' && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:10, background: 'var(--surface)', border:`1px solid ${TV.border}`, color:TV.muted, padding:'2px 8px', borderRadius:5 }}>
                      <Ic.MapPin size={9} color={TV.muted} /> {event.room}
                    </span>
                  )}
                </div>
              </div>

              {/* Right: faculty chip + close button */}
              <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0 }}>
                {onSplitEvent && canSplit && (
                  <button
                    onClick={() => { onSplitEvent(event); onClose() }}
                    style={{ background:'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:9, padding:'6px 12px', display:'flex', alignItems:'center', gap:5, cursor:'pointer', color:TV.text, fontSize:12, fontWeight:600 }}
                    title="Split into two sessions"
                  >
                    <Ic.Scissors size={13} color={TV.muted} /> Split
                  </button>
                )}
                {onMergeEvent && (canMergeNext || prevEventToMerge) && (
                  <button
                    onClick={() => { onMergeEvent(prevEventToMerge || event); onClose() }}
                    style={{ background:'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:9, padding:'6px 12px', display:'flex', alignItems:'center', gap:5, cursor:'pointer', color:TV.text, fontSize:12, fontWeight:600 }}
                    title="Link with next adjacent session"
                  >
                    <Ic.Link size={13} color={TV.muted} /> Link
                  </button>
                )}

                {newFaculty && newFaculty !== 'TBA' ? (
                  <span style={{
                    display:'inline-flex', alignItems:'center', gap:5,
                    fontSize:11, fontWeight:700, padding:'5px 11px', borderRadius:8,
                    background:'#EEF2FF', color:'#4338CA', border:'1px solid #C7D2FE',
                    maxWidth:180, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
                  }}>
                    <Ic.User size={11} color="#4338CA" />
                    {newFaculty}
                  </span>
                ) : (
                  <span style={{
                    display:'inline-flex', alignItems:'center', gap:5,
                    fontSize:11, fontWeight:600, padding:'5px 11px', borderRadius:8,
                    background:'var(--hover)', color:TV.muted, border:`1px solid ${TV.border}`,
                  }}>
                    <Ic.User size={11} color={TV.muted} />
                    Unassigned
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => startTour()}
                  title="Take the tour"
                  style={{ background:TV.pale, border:`1px solid ${TV.border}`, width:30, height:30, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', color:TV.muted, fontSize:13, fontWeight:700, flexShrink:0, fontFamily:'Inter,sans-serif' }}
                >?</button>
                <button
                  onClick={onClose}
                  style={{ background:TV.pale, border:`1px solid ${TV.border}`, width:30, height:30, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', color:TV.muted, fontSize:18, lineHeight:1, flexShrink:0, fontFamily:'inherit', transition:'all .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.background=TV.light; e.currentTarget.style.color=TV.text }}
                  onMouseLeave={e => { e.currentTarget.style.background=TV.pale;  e.currentTarget.style.color=TV.muted }}
                >×</button>
              </div>
            </div>

            {/* Tab bar */}
            <div style={{ display:'flex', gap:3, background:'var(--hover)', padding:4, borderRadius:10, width:'fit-content' }}>
              {TABS.map(t => (
                <button
                  key={t.key}
                  id={`tour-sm-tab-${t.key}`}
                  className={`sm-tab${tab === t.key ? ' active' : ''}${t.warn ? ' warn' : ''}`}
                  onClick={() => setTab(t.key)}
                  style={ t.merge && tab !== t.key ? { color:'#60A5FA' } : undefined }
                >
                  {t.icon}
                  {t.label}
                  {t.merge && tab !== t.key && (
                    <span style={{ display:'inline-flex', alignItems:'center', justifyContent:'center', minWidth:16, height:16, padding:'0 4px', borderRadius:99, fontSize:9, fontWeight:700, background:'rgba(59, 130, 246, 0.1)', color:'#60A5FA' }}>
                      ⊕
                    </span>
                  )}
                  {t.count !== null && !t.merge && <span className="sm-badge">{t.count}</span>}
                  {t.count !== null && t.merge && tab === t.key && <span className="sm-badge">{t.count}</span>}
                </button>
              ))}
            </div>

            <div style={{ height:1, background:TV.border, marginTop:12 }} />

            {readOnly && (
              <div style={{
                display:'flex', alignItems:'center', gap:8,
                background:'var(--meadow-soft)', border:`1px solid ${TV.light}`,
                borderRadius:9, padding:'8px 12px', marginTop:12,
                fontSize:11.5, color:TV.deep, fontWeight:600,
              }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
                This schedule is finalized. Unfinalize it to make changes.
              </div>
            )}
          </div>

          {/* ── TAB CONTENT ─────────────────────────────────────────────────── */}
          <div style={{
            flex:1, minHeight:0,
            overflowY: tab === 'batch' ? 'hidden' : 'auto',
            padding:   tab === 'batch' ? 0 : '20px 24px',
            display:   tab === 'batch' ? 'flex' : 'block',
            flexDirection: 'column',
          }}>

            {/* ══════════════ DETAILS TAB ══════════════ */}
            {tab === 'details' && (
              <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

                <div>
                  <p className="sm-field-label"><Ic.Calendar size={10} color={TV.muted} /> Day</p>
                  <select className="sm-select" value={newDay} onChange={e => setNewDay(e.target.value)} disabled={readOnly}>
                    {DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>

                {/* Time picker */}
                <div>
                  <p className="sm-field-label">
                    <Ic.Clock size={10} color={TV.muted} /> Time Period
                    <span style={{ fontWeight:400, fontSize:10.5, color:TV.muted, textTransform:'none', letterSpacing:0, marginLeft:4 }}>
                      — ends {minutesToTimeLabel(newEnd)}
                    </span>
                  </p>
                  <div style={{ border:`1px solid ${TV.border}`, borderRadius:10, overflow:'hidden', background: 'var(--surface)', maxHeight:224, overflowY:'auto' }}>
                    {timeOptions.map((s, idx) => {
                      const isSelected   = newStart === s.startMinutes
                      const cd           = timeConflictMap.get(s.startMinutes)
                      const fd           = facultyTimeConflictMap.get(s.startMinutes)
                      const mergePartnerAtSlot = mergePreviewMap.get(s.startMinutes)
                      const hasC         = !!cd
                      const hasF         = !!fd
                      const hasAny       = hasC || hasF
                      const isHour       = s.startMinutes % 60 === 0

                      const conflictParts = new Set()
                      if (hasC && cd.typeLabel) cd.typeLabel.split(' + ').forEach(t => conflictParts.add(t))
                      if (hasF) conflictParts.add('Faculty')
                      const combinedLabel = [...conflictParts].join(' + ') || 'Conflict'

                      let bg, color, bl
                      if (isSelected && hasAny)          { bg='#EF4444'; color='#fff'; bl='3px solid #991b1b' }
                      else if (isSelected && mergePartnerAtSlot) { bg=TV.deep; color='#fff'; bl=`3px solid ${TV.deep}` }
                      else if (isSelected)               { bg=TV.deep;   color='#fff'; bl=`3px solid ${TV.deep}` }
                      else if (mergePartnerAtSlot)       { bg='rgba(37, 99, 235, 0.1)'; color='#60A5FA'; bl='3px solid #93c5fd' }
                      else if (hasAny)                   { bg='rgba(239, 68, 68, 0.05)'; color='#EF4444'; bl='3px solid #fca5a5' }
                      else                               { bg=isHour?'var(--bg)': 'var(--surface)'; color=TV.text; bl='3px solid transparent' }

                      return (
                        <div key={s.startMinutes}
                          className="sm-time-row"
                          onClick={() => !readOnly && setNewStart(s.startMinutes)}
                          style={{
                            background:bg, color, borderLeft:bl,
                            borderBottom: idx < timeOptions.length-1 ? `1px solid ${TV.border}` : 'none',
                            fontSize: isHour ? 12 : 11,
                            fontWeight: isSelected ? 700 : isHour ? 500 : 400,
                            cursor: readOnly ? 'default' : 'pointer',
                            opacity: readOnly && !isSelected ? .6 : 1,
                          }}
                        >
                          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                            <span style={{ width:14, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
                              {isSelected && <Ic.Check size={11} color={color} />}
                            </span>
                            <span>{s.label}</span>
                            <span style={{ fontSize:9.5, opacity:.65 }}>→ {minutesToTimeLabel(s.startMinutes + duration)}</span>
                          </div>
                          {mergePartnerAtSlot && !isSelected && (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, background:'rgba(59, 130, 246, 0.1)', color:'#60A5FA', borderRadius:4, padding:'1px 6px', fontWeight:700, flexShrink:0 }}>
                              <Ic.Layers size={9} color='#60A5FA' /> Would merge · {mergePartnerAtSlot.program} {mergePartnerAtSlot.year}-{mergePartnerAtSlot.block}
                            </span>
                          )}
                          {hasAny && !isSelected && (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, background:'rgba(239, 68, 68, 0.1)', color:'#EF4444', borderRadius:4, padding:'1px 6px', fontWeight:700, flexShrink:0 }}>
                              <Ic.Warning size={9} color='#EF4444' /> {combinedLabel}
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Faculty — redirects to Assign All which is reactive to this time/day */}
                {detailsLoadMsgs.length > 0 && (
                  <SmLoadNotes msgs={detailsLoadMsgs} title={`${newFaculty} · load after this move`} />
                )}
                <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', background:'var(--hover)', border:`1px solid ${TV.border}`, borderRadius:9, fontSize:11.5, color:TV.muted }}>
                  <Ic.User size={13} color={TV.muted} />
                  <span style={{ flex:1 }}>
                    Faculty availability for <strong style={{ color:TV.text }}>{minutesToTimeLabel(newStart)}–{minutesToTimeLabel(newEnd)} on {newDay}</strong> is shown in the{' '}
                    <button className="sm-view-link" onClick={() => setTab('batch')}>Assign All tab</button>.
                  </span>
                </div>

              </div>
            )}

            {/* ══════════════ ROOMS TAB ══════════════ */}
            {tab === 'rooms' && (
              <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

                <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', background:TV.pale, borderRadius:10, border:`1px solid ${TV.light}` }}>
                  <Ic.MapPin size={13} color={TV.deep} />
                  <span style={{ fontSize:12, color:TV.muted }}>Selected:</span>
                  <span style={{ fontSize:12, fontWeight:700, color:TV.deep }}>
                    {newRoom && newRoom !== 'TBA' ? newRoom : 'None (TBA)'}
                  </span>
                  {roomConflictSet.has(newRoom) && newRoom !== 'TBA' && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:5, marginLeft:'auto', fontSize:10.5, fontWeight:700, color:'#EF4444', background:'rgba(239, 68, 68, 0.1)', border:'1px solid #fca5a5', padding:'3px 9px', borderRadius:6 }}>
                      <Ic.Warning size={10} color='#EF4444' /> Occupied at this time
                    </span>
                  )}
                  {mergePreviewRooms.has(newRoom) && newRoom !== 'TBA' && !roomConflictSet.has(newRoom) && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:5, marginLeft:'auto', fontSize:10.5, fontWeight:700, color:'#60A5FA', background:'rgba(59, 130, 246, 0.1)', border:'1px solid #93c5fd', padding:'3px 9px', borderRadius:6 }}>
                      <Ic.Layers size={10} color='#60A5FA' /> Would merge at current time
                    </span>
                  )}
                </div>

                {lectureRooms.length > 0 && (
                  <div>
                    <p className="sm-field-label"><Ic.Door size={10} color={TV.muted} /> Lecture Rooms</p>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {lectureRooms.map(r => (
                        <RoomChip key={r} room={r} selected={newRoom===r} hasRoomConflict={roomConflictSet.has(r)} hasMergePreview={mergePreviewRooms.has(r)} onClick={() => !readOnly && setNewRoom(r)} />
                      ))}
                    </div>
                  </div>
                )}

                {labRooms.length > 0 && (
                  <div>
                    <p className="sm-field-label"><Ic.Door size={10} color={TV.muted} /> Lab Rooms</p>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {labRooms.map(r => (
                        <RoomChip key={r} room={r} selected={newRoom===r} hasRoomConflict={roomConflictSet.has(r)} hasMergePreview={mergePreviewRooms.has(r)} onClick={() => !readOnly && setNewRoom(r)} />
                      ))}
                    </div>
                  </div>
                )}

                {otherRooms.length > 0 && (
                  <div>
                    <p className="sm-field-label"><Ic.Door size={10} color={TV.muted} /> Other Rooms</p>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {otherRooms.map(r => (
                        <RoomChip key={r} room={r} selected={newRoom===r} hasRoomConflict={roomConflictSet.has(r)} hasMergePreview={mergePreviewRooms.has(r)} onClick={() => !readOnly && setNewRoom(r)} />
                      ))}
                    </div>
                  </div>
                )}

                {lectureRooms.length === 0 && labRooms.length === 0 && otherRooms.length === 0 && (
                  <div className="sm-empty">
                    <div style={{ width:46, height:46, borderRadius:13, background:TV.pale, display:'flex', alignItems:'center', justifyContent:'center' }}>
                      <Ic.Door size={22} color={TV.deep} />
                    </div>
                    <p style={{ fontSize:13.5, fontWeight:700, color:TV.text, margin:0 }}>No rooms configured</p>
                    <p style={{ fontSize:12, color:TV.muted, margin:0, maxWidth:280 }}>Add rooms in Settings to enable room assignment.</p>
                  </div>
                )}
              </div>
            )}

            {/* ══════════════ CONFLICTS TAB ══════════════ */}
            {tab === 'conflicts' && (
              <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
                {(() => {
                  // Split currentConflicts into merge-partner vs real conflicts.
                  const currentMerge = currentConflicts.filter(isMergePartner)
                  const currentReal  = currentConflicts.filter(c => !isMergePartner(c))
                  const previewMerge = previewConflicts.filter(isMergePartner)
                  const previewReal  = previewConflicts.filter(c => !isMergePartner(c))

                  return (
                    <>
                      {totalConflicts === 0 && (
                        <div className="sm-empty">
                          <div style={{ width:46, height:46, borderRadius:13, background:'var(--hover)', border:'1px solid var(--meadow-border)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                            <Ic.CheckCircle size={22} color="var(--meadow)" />
                          </div>
                          <p style={{ fontSize:13.5, fontWeight:700, color:TV.text, margin:0 }}>No conflicts detected</p>
                          <p style={{ fontSize:12, color:TV.muted, margin:0, maxWidth:300 }}>This session has no room, section, or faculty conflicts with the current schedule.</p>
                        </div>
                      )}

                      {/* ── Merge-partner overlaps (current) ── */}
                      {currentMerge.length > 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 12px', background:TV.pale, border:`1px solid ${TV.light}`, borderRadius:8, fontSize:11, color:TV.muted }}>
                          <Ic.Layers size={11} color={TV.deep} />
                          <span>Shares room with merged partner <strong style={{color:TV.deep}}>{mergePartner?.program} {mergePartner?.year}-{mergePartner?.block}</strong> — expected, not a real conflict.</span>
                        </div>
                      )}

                      {/* ── Real active conflicts ── */}
                      {currentReal.length > 0 && (
                        <div>
                          <p className="sm-field-label" style={{ color:'#EF4444' }}>
                            <Ic.Warning size={10} color='#EF4444' />
                            Active Conflicts &nbsp;·&nbsp; {currentReal.length} class{currentReal.length > 1 ? 'es' : ''}
                          </p>
                          <div style={{ background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:10, padding:'10px 14px' }}>
                            <p style={{ margin:'0 0 8px', fontSize:11.5, color:'#FCA5A5' }}>
                              These conflicts exist in the current saved schedule and need to be resolved.
                            </p>
                            <ConflictTable conflicts={currentReal} />
                          </div>
                        </div>
                      )}

                      {/* ── Merge-partner overlaps (preview) ── */}
                      {previewMerge.length > 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 12px', background:TV.pale, border:`1px solid ${TV.light}`, borderRadius:8, fontSize:11, color:TV.muted }}>
                          <Ic.Layers size={11} color={TV.deep} />
                          <span>Moving here would <strong style={{color:TV.deep}}>merge</strong> this session with its block partner — both share the same room and time.</span>
                        </div>
                      )}

                      {/* ── Real proposed-slot conflicts ── */}
                      {previewReal.length > 0 && (
                        <div>
                          <p className="sm-field-label" style={{ color:SM_WARN_TEXT }}>
                            <Ic.Warning size={10} color={SM_WARN_ICON} />
                            Proposed Slot Conflicts &nbsp;·&nbsp; {previewReal.length} class{previewReal.length > 1 ? 'es' : ''}
                          </p>
                          <div style={{ background:'rgba(217, 119, 6, 0.05)', border:`1px solid ${SM_AMBER_BORDER}`, borderRadius:10, padding:'10px 14px' }}>
                            <p style={{ margin:'0 0 8px', fontSize:11.5, color:SM_AMBER_TEXT }}>
                              Your proposed changes conflict with the sessions below. Saving will force-override.
                            </p>
                            <ConflictTable conflicts={previewReal} />
                          </div>
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            )}

            {/* ══════════════ BATCH ASSIGN TAB ══════════════ */}
            {tab === 'batch' && (
              <div style={{ display:'grid', gridTemplateColumns:'1fr 380px', flex:1, minHeight:0, borderBottom:`1px solid ${TV.border}` }}>

                {/* ── LEFT COLUMN: Faculty picker ── */}
                <div className="sm-batch-col" style={{ borderRight:`1px solid ${TV.border}` }}>

                  {/* Pinned header */}
                  <div className="sm-batch-col-header">
                    <p className="sm-field-label" style={{ marginBottom:0 }}>
                      <Ic.User size={10} color={TV.muted} /> Select Faculty
                      <span style={{ fontWeight:500, fontSize:10, color:TV.muted, textTransform:'none', letterSpacing:0, marginLeft:4 }}>
                        · {siblingEvents.length} session{siblingEvents.length !== 1 ? 's' : ''}
                      </span>
                      {isFacFiltered && (
                        <span style={{ marginLeft:'auto', fontWeight:600, fontSize:10, color:TV.muted, textTransform:'none', letterSpacing:0 }}>
                          {visibleFaculty.length} of {rankedFaculty.length}
                        </span>
                      )}
                    </p>

                    {/* ── Search · Sort · Filter ── */}
                    <div style={{ position:'relative', display:'flex', alignItems:'center', gap:6, marginTop:10 }}>
                      <div className="sm-fac-search">
                        <span className="sm-s-ico"><Ic.Search size={12} color={TV.muted} /></span>
                        <input
                          type="text" value={facQuery} placeholder="Search faculty…"
                          onChange={e => setFacQuery(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Escape' && facQuery) { e.stopPropagation(); setFacQuery('') } }}
                        />
                        {facQuery && <button type="button" className="sm-s-clear" onClick={() => setFacQuery('')} title="Clear search">×</button>}
                      </div>

                      <select className="sm-select sm-select-sm" value={facSort} onChange={e => setFacSort(e.target.value)} title="Sort faculty">
                        {FAC_SORTS.map(o => <option key={o.key} value={o.key}>Sort: {o.label}</option>)}
                      </select>

                      <button
                        type="button"
                        className={`sm-tool-btn${activeFilterCount > 0 || facFilterOpen ? ' on' : ''}`}
                        onClick={() => setFacFilterOpen(o => !o)}
                      >
                        <Ic.Filter size={11} /> Filter
                        {activeFilterCount > 0 && <span className="sm-count">{activeFilterCount}</span>}
                      </button>

                      {facFilterOpen && (
                        <>
                          <div onClick={() => setFacFilterOpen(false)} style={{ position:'fixed', inset:0, zIndex:29 }} />
                          <div className="sm-pop">
                            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                              <span style={{ fontSize:10, fontWeight:700, color:TV.muted, textTransform:'uppercase', letterSpacing:'.8px' }}>Filter faculty</span>
                              {activeFilterCount > 0 && (
                                <button type="button" className="sm-view-link" onClick={() => setFacFilters(FAC_FILTER_DEFAULTS)}>Reset</button>
                              )}
                            </div>
                            <div className="sm-seg" style={{ marginBottom:6 }}>
                              {[['all','All'],['full-time','Full-time'],['part-time','Part-time']].map(([k, l]) => (
                                <button key={k} type="button" className={facFilters.status === k ? 'on' : ''}
                                  onClick={() => setFacFilters(f => ({ ...f, status:k }))}>{l}</button>
                              ))}
                            </div>
                            <FilterToggle checked={facFilters.available} onChange={() => toggleFacFilter('available')} label="No schedule overlaps" />
                            <FilterToggle checked={facFilters.withinCap} onChange={() => toggleFacFilter('withinCap')} label="Within load rules" />
                            <FilterToggle checked={facFilters.inPref}    onChange={() => toggleFacFilter('inPref')}    label="Within preferred days / hours" />
                            <FilterToggle checked={facFilters.hasSpec}   onChange={() => toggleFacFilter('hasSpec')}   label={`Specializes in ${event.courseCode}`} />
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Scrollable body */}
                  <div className="sm-batch-col-body sm-scroll">

                  <div style={{ border:`1px solid ${TV.border}`, borderRadius:10, overflow:'hidden', background: 'var(--surface)' }}>

                    {/* ── Recommended header (shown when any faculty has a spec match) ── */}
                    {(facSort !== 'best' || [...facultySpecMap.keys()].some(k => allFacNames.includes(k))) && (
                      <div style={{ display:'flex', alignItems:'center', gap:6, padding:'5px 12px', background:'var(--bg)', borderBottom:`1px solid ${TV.border}` }}>
                        <span style={{ fontSize:9, fontWeight:700, color:TV.muted, textTransform:'uppercase', letterSpacing:'.8px' }}>
                          {facSort === 'best' ? '★ Ranked by specialization & availability' : `Sorted · ${FAC_SORTS.find(o => o.key === facSort)?.label}`}
                        </span>
                        <span style={{ marginLeft:'auto', fontSize:9, color:TV.muted, fontWeight:500 }}>
                          {event.courseCode}
                        </span>
                      </div>
                    )}

                    {/* ── Unassign / TBA row ── */}
                    <div
                      className="sm-fac-row"
                      onClick={() => { setBatchFaculty('TBA'); setBatchResults(null); setBatchError('') }}
                      style={{
                        background: !batchFaculty || batchFaculty === 'TBA' ? TV.pale : 'var(--bg)',
                        color:      !batchFaculty || batchFaculty === 'TBA' ? TV.deep  : TV.muted,
                        borderLeft: !batchFaculty || batchFaculty === 'TBA' ? `3px solid ${TV.deep}` : '3px solid transparent',
                        fontSize: 11,
                      }}
                    >
                      <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                        <span style={{ width:14, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
                          {(!batchFaculty || batchFaculty === 'TBA')
                            ? <Ic.Check size={11} color={TV.deep} />
                            : <span style={{ width:7, height:7, borderRadius:'50%', background:'var(--border)', display:'inline-block' }} />
                          }
                        </span>
                        <span style={{ fontStyle:'italic' }}>Unassigned (TBA)</span>
                      </div>
                      {(!batchFaculty || batchFaculty === 'TBA') && (
                        <span style={{ fontSize:9, color:TV.muted, fontWeight:600, flexShrink:0 }}>
                          will clear faculty on all sessions
                        </span>
                      )}
                    </div>

                    {(() => {
                      const SPEC_LABELS = { 5:'Expert', 4:'Highly Proficient', 3:'Competent', 2:'Developing', 1:'Beginner' }
                      const SPEC_COLORS = { 5:'var(--meadow)', 4:'#60A5FA', 3:'var(--meadow)', 2:'#F59E0B', 1:'#EF4444' }

                      // Find the first index in the ranked list where conflicts or unit overflow begin
                      let dividerAt = -1
                      visibleFaculty.forEach((fac, idx) => {
                        if (dividerAt !== -1 || facSort !== 'best') return
                        const conf = batchFacultyStatusMap.get(fac) ?? 0
                        const over = facultyUnitMap.get(fac)?.wouldExceed
                        const pref = (facultyPrefMap.get(fac)?.violations.size ?? 0) > 0
                        if (conf > 0 || over || pref) dividerAt = idx
                      })

                      if (visibleFaculty.length === 0) return (
                        <div style={{ padding:'18px 12px', textAlign:'center', fontSize:11.5, color:TV.muted }}>
                          No faculty match
                          {facQuery.trim() && <> “<strong style={{ color:TV.text }}>{facQuery.trim()}</strong>”</>}.{' '}
                          <button type="button" className="sm-view-link" onClick={clearFacFilters}>Clear filters</button>
                        </div>
                      )

                      return visibleFaculty.map((fac, idx) => {
                        const conflictCount  = batchFacultyStatusMap.get(fac) ?? 0
                        const totalSessions  = siblingEvents.length
                        const isSelected     = batchFaculty === fac
                        const isClean        = conflictCount === 0
                        const isFullConflict = conflictCount === totalSessions && totalSessions > 0
                        const isPartial      = conflictCount > 0 && !isFullConflict
                        const facObj         = facultyByName.get(fac)
                        const specRating     = facultySpecMap.get(fac)
                        const unitInfo       = facultyUnitMap.get(fac)
                        const hasUnitInfo    = !!unitInfo
                        const wouldExceed    = unitInfo?.wouldExceed ?? false
                        const hasExcess      = unitInfo?.hasExcess ?? false
                        const prefInfo       = facultyPrefMap.get(fac)
                        const prefCount      = prefInfo?.violations.size ?? 0
                        const hasPref        = prefCount > 0
                        const softIssue      = wouldExceed || hasPref   // amber-level issues

                        // Colour scheme — cleaner, fewer colours
                        let bg, color, bl, dotColor
                        if      (isSelected && isClean && !softIssue)      { bg='var(--meadow-soft)'; color=TV.deep;    bl=`3px solid ${TV.deep}`; dotColor=TV.deep }
                        else if (isSelected && (isPartial || softIssue))   { bg='rgba(245, 158, 11, 0.1)'; color='#F59E0B';  bl='3px solid #f59e0b';    dotColor='#f59e0b' }
                        else if (isSelected)                                  { bg='rgba(239, 68, 68, 0.1)'; color='#FCA5A5';  bl='3px solid #f87171';    dotColor='#ef4444' }
                        else if (isClean && !softIssue)                    { bg='var(--surface)';    color=TV.text;    bl='3px solid transparent'; dotColor='var(--meadow)' }
                        else if (isPartial || softIssue)                   { bg='var(--surface)';    color=TV.text;    bl='3px solid #fbbf24';    dotColor='#f59e0b' }
                        else                                                  { bg='var(--surface)';    color=TV.text;    bl='3px solid #fca5a5';    dotColor='#ef4444' }

                        // Unit bar — show projected only when this row is selected
                        const displayUnits   = hasUnitInfo ? (isSelected ? unitInfo.projectedUnits : unitInfo.usedUnits) : 0
                        const unitBarPct     = hasUnitInfo ? Math.min(100, Math.round((displayUnits / unitInfo.maxUnits) * 100)) : 0
                        const unitBarColor   = (wouldExceed && isSelected) ? '#ef4444' : (hasExcess || unitBarPct > 80) ? '#f59e0b' : 'var(--meadow)'
                        const unitLabelColor = (wouldExceed && isSelected) ? '#EF4444' : (hasExcess || unitBarPct > 80) ? SM_AMBER_TEXT : TV.muted

                        return (
                          <div key={fac}>
                            {/* ── Tier divider: "conflicts/unit issues below" ── */}
                            {idx === dividerAt && (
                              <div style={{ display:'flex', alignItems:'center', gap:6, padding:'4px 12px', background:'var(--bg)', borderTop:`1px solid ${TV.border}`, borderBottom:`1px solid ${TV.border}` }}>
                                <span style={{ fontSize:9, fontWeight:600, color:TV.muted, textTransform:'uppercase', letterSpacing:'.7px' }}>
                                  Conflicts, unit or preference issues below
                                </span>
                              </div>
                            )}

                            <div
                              className="sm-fac-row"
                              onClick={() => { setBatchFaculty(fac); setBatchResults(null); setBatchError('') }}
                              style={{
                                background:bg, color, borderLeft:bl, fontSize:11.5,
                                fontWeight: isSelected ? 700 : 400,
                                flexDirection:'column', gap:5, alignItems:'stretch',
                              }}
                            >
                              {/* ── Top row: dot · name · status pill only ── */}
                              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                <span style={{ width:14, display:'inline-flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                                  {isSelected
                                    ? <Ic.Check size={11} color={color} />
                                    : <span style={{ width:8, height:8, borderRadius:'50%', background:dotColor, display:'inline-block', flexShrink:0 }} />
                                  }
                                </span>

                                <span style={{ flex:1, minWidth:0, display:'flex', alignItems:'center', gap:7 }}>
                                  <span style={{ minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', fontWeight: isSelected ? 700 : 500, fontSize:12 }}>
                                    {fac}
                                  </span>
                                  {facObj && <DeptBadge dept={facObj.Department} />}
                                  {facObj && (
                                    <span
                                      title={facObj.status === 'part-time' ? 'Part-time' : 'Full-time'}
                                      style={{
                                        fontSize:8.5, fontWeight:700, letterSpacing:'.4px', flexShrink:0,
                                        padding:'1px 5px', borderRadius:4, border:'1px solid var(--border)',
                                        color: facObj.status === 'part-time' ? '#EA580C' : TV.muted,
                                        background:'var(--surface)',
                                      }}
                                    >
                                      {facObj.status === 'part-time' ? 'PT' : 'FT'}
                                    </span>
                                  )}
                                  {facObj && <FacultyInfoButton name={fac} onClick={() => setInfoFac(facObj)} />}
                                </span>

                                {/* Single status pill */}
                                {!isSelected && isClean && !softIssue && (
                                  <span style={{ fontSize:9, fontWeight:600, color: 'var(--meadow-text)', flexShrink:0 }}>Free · all {totalSessions}</span>
                                )}
                                {!isSelected && isPartial && (
                                  <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, fontWeight:700, color:'#F59E0B', flexShrink:0 }}>
                                    <Ic.Warning size={8} color='#F59E0B' /> {conflictCount}/{totalSessions} conflict
                                  </span>
                                )}
                                {!isSelected && isFullConflict && (
                                  <span style={{ fontSize:9, fontWeight:700, color:'#EF4444', flexShrink:0 }}>Fully busy</span>
                                )}
                                {!isSelected && !isPartial && !isFullConflict && wouldExceed && (
                                  <span style={{ fontSize:9, fontWeight:700, color:'#EF4444', flexShrink:0 }}>Over limit</span>
                                )}
                                {!isSelected && !isPartial && !isFullConflict && !wouldExceed && hasExcess && (
                                  <span title="Excess units if assigned" style={{ fontSize:9, fontWeight:700, color:SM_AMBER_TEXT, flexShrink:0 }}>Excess +{unitInfo.excess}</span>
                                )}
                                {isSelected && (conflictCount > 0 || wouldExceed || hasExcess) && (
                                  <span style={{ fontSize:9, color: isPartial || wouldExceed || hasExcess ? '#F59E0B' : '#FCA5A5', fontWeight:600, flexShrink:0 }}>
                                    {conflictCount > 0 ? `${conflictCount} overlap${conflictCount > 1 ? 's' : ''}` : wouldExceed ? 'Over limit' : `Excess +${unitInfo.excess}`}
                                  </span>
                                )}
                                {isSelected && conflictCount === 0 && !wouldExceed && !hasExcess && !hasPref && (
                                  <span style={{ fontSize:9, color:TV.deep, flexShrink:0 }}>✓ All clear</span>
                                )}
                                {hasPref && (
                                  <span
                                    title={`Part-time · prefers ${prefInfo.summary}`}
                                    style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, fontWeight:700, color:'#EA580C', flexShrink:0 }}
                                  >
                                    <Ic.Clock size={8} color="#EA580C" /> Off-pref · {prefCount}/{totalSessions}
                                  </span>
                                )}
                              </div>

                              {/* ── Bottom row: spec + unit bar ── */}
                              {(hasUnitInfo || specRating) && (
                                <div style={{ display:'flex', alignItems:'center', gap:8, paddingLeft:22 }}>
                                  {specRating && (
                                    <span style={{ fontSize:9, fontWeight:600, color: SPEC_COLORS[specRating] ?? TV.deep, flexShrink:0, whiteSpace:'nowrap' }}>
                                      ★ {SPEC_LABELS[specRating]}
                                    </span>
                                  )}
                                  {hasUnitInfo && (
                                    <>
                                      <div style={{ flex:1, height:3, borderRadius:99, background:'var(--hover)', overflow:'hidden' }}>
                                        <div style={{ height:'100%', borderRadius:99, width:`${unitBarPct}%`, background:unitBarColor, transition:'width .3s ease' }} />
                                      </div>
                                      <span style={{ fontSize:9, fontWeight:600, flexShrink:0, color:unitLabelColor, whiteSpace:'nowrap' }}>
                                        {displayUnits}/{unitInfo.maxUnits} units
                                        {isSelected && unitInfo.sessionUnits > 0 && <span style={{ fontWeight:400, opacity:.7 }}> +{unitInfo.sessionUnits}</span>}
                                      </span>
                                    </>
                                  )}
                                </div>
                              )}

                              {/* ── Load notes for the selected faculty ── */}
                              {isSelected && selectedLoadMsgs.map((m, i) => (
                                <div key={i} style={{ display:'flex', alignItems:'flex-start', gap:5, paddingLeft:22, fontSize:9.5, fontWeight:600, color: m.level === 'danger' ? '#EF4444' : SM_WARN_TEXT }}>
                                  <span style={{ marginTop:1 }}><Ic.Warning size={9} color={m.level === 'danger' ? '#EF4444' : SM_WARN_ICON} /></span>
                                  <span>{m.text}</span>
                                </div>
                              ))}

                              {/* ── Preference window (selected + off-pref) ── */}
                              {isSelected && hasPref && (
                                <div style={{ display:'flex', alignItems:'center', gap:5, paddingLeft:22, fontSize:9.5, fontWeight:600, color:SM_WARN_TEXT }}>
                                  <Ic.Clock size={9} color={SM_WARN_ICON} />
                                  <span>Part-time · prefers {prefInfo.summary}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })
                    })()}
                  </div>

                </div>
                </div>

                {/* ── RIGHT COLUMN: Sessions ── */}
                <div className="sm-batch-col">

                  {/* Pinned header: label + conflict summary */}
                  <div className="sm-batch-col-header" style={{ display:'flex', flexDirection:'column', gap:10 }}>
                    <p className="sm-field-label" style={{ marginBottom:0 }}>
                      <Ic.Clock size={10} color={TV.muted} /> Affected Sessions ({siblingEvents.length})
                      {(() => {
                        const totalUnits = [...facultyUnitMap.values()][0]?.sessionUnits ?? 0
                        return totalUnits > 0 ? (
                          <span style={{
                            marginLeft:6, fontWeight:700, fontSize:9, textTransform:'none', letterSpacing:0,
                            background:TV.pale, color:TV.deep, border:`1px solid ${TV.light}`,
                            borderRadius:5, padding:'1px 7px',
                          }}>
                            {totalUnits} units total
                          </span>
                        ) : null
                      })()}
                      {!batchFaculty && (
                        <span style={{ fontWeight:500, fontSize:10, color:TV.muted, textTransform:'none', letterSpacing:0, marginLeft:4 }}>
                          — select a faculty to preview
                        </span>
                      )}
                    </p>

                    {batchFaculty && batchConflictCount > 0 && !batchResults && (
                      <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 11px', background:'rgba(217, 119, 6, 0.05)', border:`1px solid ${SM_AMBER_BORDER}`, borderRadius:8, fontSize:11.5 }}>
                        <Ic.Warning size={12} color={SM_WARN_ICON} />
                        <span style={{ fontWeight:700, color:SM_WARN_TEXT }}>{batchConflictCount} overlap{batchConflictCount > 1 ? 's' : ''}.</span>
                        <span style={{ color:SM_AMBER_TEXT }}>Will force-override on save.</span>
                      </div>
                    )}
                    {batchFaculty && batchConflictCount === 0 && siblingEvents.length > 0 && !batchResults && (
                      <div style={{ display:'flex', alignItems:'center', gap:6, padding:'8px 11px', background:'var(--hover)', border:'1px solid var(--meadow-border)', borderRadius:8, fontSize:11.5 }}>
                        <Ic.CheckCircle size={12} color="var(--meadow)" />
                        <span style={{ fontWeight:700, color: 'var(--meadow-text)' }}>No overlaps.</span>
                        <span style={{ color:'var(--meadow-text)', opacity:.85 }}>No double-booking across all {siblingEvents.length} sessions.</span>
                      </div>
                    )}
                    {batchFaculty && batchPrefCount > 0 && !batchResults && (
                      <div style={{ display:'flex', alignItems:'flex-start', gap:8, padding:'8px 11px', background:'rgba(234, 88, 12, 0.06)', border:`1px solid ${SM_WARN_BORDER}`, borderRadius:8, fontSize:11.5 }}>
                        <span style={{ marginTop:1 }}><Ic.Clock size={12} color={SM_WARN_ICON} /></span>
                        <div>
                          <span style={{ fontWeight:700, color:SM_WARN_TEXT }}>
                            Outside preferred availability · {batchPrefCount} of {siblingEvents.length}
                          </span>
                          <div style={{ color:SM_AMBER_TEXT, marginTop:2 }}>
                            Part-time · prefers {selectedPref.summary}. You can still assign.
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Scrollable session cards */}
                  <div className="sm-batch-col-body sm-scroll">

                {/* Session list */}
                {siblingEvents.length > 0 ? (
                  <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                    {siblingEvents.map(sib => {
                      const sibId          = getEventId(sib)
                      const isCurrentEvent = sibId === evId
                      const conflicts      = batchFaculty ? (batchConflictMap.get(sibId) ?? []) : []
                      const hasConflict    = conflicts.length > 0
                      const prefViolation  = batchFaculty && selectedPref ? (selectedPref.violations.get(sibId) ?? null) : null
                      const result         = batchResults?.find(r => getEventId(r.sib) === sibId)
                      // Is this sib the partner block (different from the clicked event's block)?
                      const isPartnerBlock = merged && sib.block !== event.block

                      return (
                        <div
                          key={sibId}
                          style={{
                            padding:'11px 14px', borderRadius:10,
                            border:`1px solid ${result?.ok ? 'var(--mint)' : hasConflict ? '#fca5a5' : prefViolation ? SM_WARN_BORDER : TV.border}`,
                            background: result?.ok ? 'var(--hover)' : hasConflict ? 'rgba(220, 38, 38, 0.05)' : prefViolation ? 'rgba(234, 88, 12, 0.06)' : 'var(--surface)',
                            display:'flex', alignItems:'flex-start', gap:12,
                          }}
                        >
                          {/* Status icon */}
                          <div style={{ marginTop:1, flexShrink:0 }}>
                            {result?.ok
                              ? <Ic.CheckCircle size={15} color="var(--meadow)" />
                              : result?.error
                                ? <Ic.AlertCircle size={15} color='#EF4444' />
                                : hasConflict
                                  ? <Ic.Warning size={15} color={SM_WARN_ICON} />
                                  : prefViolation
                                    ? <Ic.Clock size={15} color="#EA580C" />
                                    : <Ic.Clock size={15} color={TV.muted} />
                            }
                          </div>

                          {/* Session info */}
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ display:'flex', alignItems:'center', gap:7, flexWrap:'wrap', marginBottom:3 }}>
                              <span style={{ fontSize:12, fontWeight:700, color:TV.text }}>{sib.day}</span>
                              <span style={{ fontSize:11, color:TV.muted }}>·</span>
                              <span style={{ fontSize:11, color:TV.muted }}>{sib.period}</span>
                              {sib.room && sib.room !== 'TBA' && (
                                <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:10, color:TV.muted, background: 'var(--surface)', border:`1px solid ${TV.border}`, padding:'1px 7px', borderRadius:4 }}>
                                  <Ic.MapPin size={8} color={TV.muted} />{sib.room}
                                </span>
                              )}
                              <span style={{ fontSize:10, color:TV.muted, background: 'var(--surface)', border:`1px solid ${TV.border}`, padding:'1px 7px', borderRadius:4 }}>
                                {sib.session}
                              </span>
                              {/* Section tag — always shown, highlighted when partner block */}
                              {sib.program && (
                                <span style={{
                                  fontSize:9.5, fontWeight:700,
                                  padding:'1px 7px', borderRadius:4,
                                  background:'var(--hover)',
                                  color:TV.muted,
                                  border:`1px solid ${TV.border}`,
                                }}>
                                  {sib.program} {sib.year}-{sib.block}
                                </span>
                              )}
                              {isCurrentEvent && (
                                <span style={{ fontSize:9.5, fontWeight:700, color:TV.deep, background:TV.pale, border:`1px solid ${TV.light}`, padding:'1px 7px', borderRadius:4 }}>
                                  This session
                                </span>
                              )}
                              {sib.faculty && sib.faculty !== 'TBA' && sib.faculty !== batchFaculty && (
                                <span style={{ fontSize:9.5, fontWeight:600, color:SM_AMBER_TEXT, background:'rgba(245, 158, 11, 0.12)', border:`1px solid ${SM_AMBER_BORDER}`, padding:'1px 7px', borderRadius:4 }}>
                                  Currently: {sib.faculty}
                                </span>
                              )}
                            </div>

                            {/* Conflict details */}
                            {hasConflict && !result && (
                              <div style={{ marginTop:4 }}>
                                {conflicts.map((c, i) => (
                                  <div key={i} style={{ fontSize:10.5, color:SM_WARN_TEXT, display:'flex', alignItems:'center', gap:5 }}>
                                    <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0,opacity:.7}}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                    <span>
                                      Overlaps with <strong>{c.courseCode}</strong> {c.program} {c.year}-{c.block} ({c.period}) — will force-override
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Off-preference details (part-time faculty) */}
                            {prefViolation && !result && (
                              <div style={{ marginTop:4, fontSize:10.5, color:SM_WARN_TEXT, display:'flex', alignItems:'flex-start', gap:5 }}>
                                <span style={{ marginTop:1 }}><Ic.Clock size={10} color={SM_WARN_ICON} /></span>
                                <span>
                                  <strong>
                                    Outside preferred {prefViolation.dayOff && prefViolation.timeOff ? 'day & hours' : prefViolation.dayOff ? 'day' : 'hours'}
                                  </strong>
                                  {' '}— {String(prefViolation.day).slice(0, 3)} {minutesToTimeLabel(prefViolation.start)}–{minutesToTimeLabel(prefViolation.end)}, prefers {selectedPref.summary}
                                </span>
                              </div>
                            )}

                            {/* Save result feedback */}
                            {result?.error && (
                              <p style={{ margin:'4px 0 0', fontSize:10.5, color:'#EF4444' }}>{result.error}</p>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <div className="sm-empty">
                    <p style={{ fontSize:12, color:TV.muted, margin:0 }}>No sessions found for {event.courseCode} · {sectionLabel}.</p>
                  </div>
                )}

                  </div>
                </div>
              </div>
            )}

            {/* ── Batch tab footer ── */}
            {tab === 'batch' && (
              <div style={{ flexShrink:0, padding:'14px 20px', display:'flex', alignItems:'center', gap:10, background:'var(--bg)' }}>
                {batchError && (
                  <div style={{ display:'flex', alignItems:'center', gap:6, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:8, padding:'6px 10px', fontSize:11.5, color:'#EF4444', fontWeight:600, flex:1 }}>
                    <Ic.AlertCircle size={12} color='#EF4444' />
                    <span style={{ flex:1 }}>{batchError}</span>
                    <button onClick={() => setBatchError('')} style={{ background:'none', border:'none', color:'#EF4444', cursor:'pointer', fontSize:16, lineHeight:1, padding:0 }}>×</button>
                  </div>
                )}

                {batchPrefCount > 0 && !batchResults && !batchError && (
                  <div style={{ display:'flex', alignItems:'center', gap:6, background:'rgba(234, 88, 12, 0.06)', border:`1px solid ${SM_WARN_BORDER}`, borderRadius:8, padding:'6px 10px', fontSize:11.5, flex:1 }}>
                    <Ic.Clock size={12} color={SM_WARN_ICON} />
                    <span style={{ color:SM_WARN_TEXT, fontWeight:600 }}>
                      {batchPrefCount} session{batchPrefCount > 1 ? 's' : ''} outside preferred availability
                    </span>
                  </div>
                )}

                {selectedLoadMsgs.length > 0 && !batchResults && !batchError && (
                  <SmLoadNotes msgs={selectedLoadMsgs} title={`${batchFaculty} · projected load`} />
                )}

                {batchConflictCount > 0 && !batchResults && !batchError && (
                  <div style={{ display:'flex', alignItems:'center', gap:6, background:'rgba(217, 119, 6, 0.05)', border:`1px solid ${SM_AMBER_BORDER}`, borderRadius:8, padding:'6px 10px', fontSize:11.5, flex:1 }}>
                    <Ic.Warning size={12} color={SM_WARN_ICON} />
                    <span style={{ color:SM_WARN_TEXT, fontWeight:600 }}>
                      {batchConflictCount} overlap{batchConflictCount > 1 ? 's' : ''} — will force-override on save
                    </span>
                  </div>
                )}

                <div style={{ display:'flex', gap:8, marginLeft:'auto' }}>
                  {(() => {
                    const isTBA      = batchFaculty === 'TBA'
                    const hasChoice  = batchFaculty !== '' && batchFaculty != null
                    const btnEnabled = hasChoice && !batchSaving && !readOnly
                    const bg = !hasChoice || readOnly
                      ? 'var(--hover)'
                      : isTBA
                        ? 'linear-gradient(135deg,#6b7280,#4b5563)'
                        : batchConflictCount > 0 || batchPrefCount > 0
                          ? '#F59E0B'
                          : 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))'
                    return (
                      <button
                        className="sm-save-btn"
                        onClick={handleBatchSave}
                        disabled={!hasChoice || batchSaving || readOnly}
                        style={{
                          background: bg, flex:'none',
                          color: !hasChoice || readOnly ? TV.muted : 'var(--surface)',
                          cursor: btnEnabled ? 'pointer' : 'default',
                          opacity: batchSaving ? .7 : 1,
                          boxShadow: btnEnabled ? '0 4px 14px rgba(0,0,0,.3)' : 'none',
                        }}
                      >
                        {batchSaving
                          ? <><Ic.Spin size={13} color="#fff" /> {isTBA ? 'Clearing…' : 'Assigning…'}</>
                          : isTBA
                            ? <><Ic.User size={13} color="#fff" /> Unassign All {siblingEvents.length} Sessions</>
                            : batchConflictCount > 0
                              ? <><Ic.Warning size={13} color="#fff" /> Assign with Overrides ({siblingEvents.length})</>
                              : batchPrefCount > 0
                                ? <><Ic.Clock size={13} color="#fff" /> Assign Anyway ({batchPrefCount} off-preference)</>
                              : <><Ic.Users size={13} color={hasChoice ? 'var(--surface)' : TV.muted} /> Assign to All {siblingEvents.length} Sessions</>
                        }
                      </button>
                    )
                  })()}
                  <button className="sm-cancel-btn" onClick={onClose}>Cancel</button>
                </div>
              </div>
            )}

            {/* ── Single session tabs footer ── */}
            {tab !== 'batch' && tab !== 'merge' && (
              <>
                {error && (
                  <div style={{ display:'flex', alignItems:'center', gap:8, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:9, padding:'8px 12px', marginBottom:10, fontSize:12, color:'#EF4444', fontWeight:600 }}>
                    <Ic.AlertCircle size={13} color='#EF4444' />
                    <span style={{ flex:1 }}>{error}</span>
                    <button onClick={() => setError('')} style={{ background:'none', border:'none', color:'#EF4444', cursor:'pointer', fontSize:17, lineHeight:1, padding:0, fontFamily:'inherit' }}>×</button>
                  </div>
                )}

                {(() => {
                  const realPreviewConflicts = previewConflicts.filter(c => !isMergePartner(c))
                  const mergePreviewConflicts = previewConflicts.filter(isMergePartner)
                  return (
                    <>
                      {mergePreviewConflicts.length > 0 && realPreviewConflicts.length === 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:8, background:TV.pale, border:`1px solid ${TV.light}`, borderRadius:9, padding:'7px 12px', marginBottom:10, fontSize:11.5 }}>
                          <Ic.Layers size={12} color={TV.deep} />
                          <span style={{ color:TV.deep, fontWeight:600 }}>
                            This slot would merge with {mergePreviewConflicts.length} partner section{mergePreviewConflicts.length > 1 ? 's' : ''}
                          </span>
                          <button className="sm-view-link" onClick={() => setTab('conflicts')} style={{ marginLeft:'auto' }}>
                            View details
                          </button>
                        </div>
                      )}
                      {realPreviewConflicts.length > 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:8, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:9, padding:'7px 12px', marginBottom:10, fontSize:11.5 }}>
                          <Ic.Warning size={12} color='#EF4444' />
                          <span style={{ color:'#EF4444', fontWeight:600 }}>
                            {realPreviewConflicts.length} conflict{realPreviewConflicts.length > 1 ? 's' : ''} in proposed slot
                          </span>
                          <button className="sm-view-link" onClick={() => setTab('conflicts')} style={{ marginLeft:'auto' }}>
                            View details
                          </button>
                        </div>
                      )}
                    </>
                  )
                })()}

                <div style={{ display:'flex', gap:8 }}>
                  {(() => {
                    const realConflicts = previewConflicts.filter(c => !isMergePartner(c))
                    const hasRealConflicts = realConflicts.length > 0
                    return (
                      <button
                        className="sm-save-btn"
                        onClick={handleSave}
                        disabled={!hasChanges || saving || readOnly}
                        style={{
                          background: !hasChanges || readOnly
                            ? 'var(--hover)'
                            : hasRealConflicts
                              ? '#EF4444'
                              : 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))',
                          color: !hasChanges || readOnly ? TV.muted : 'var(--surface)',
                          cursor: hasChanges && !saving && !readOnly ? 'pointer' : 'default',
                          opacity: saving ? .7 : 1,
                          boxShadow: hasChanges && !saving && !readOnly ? '0 4px 14px rgba(0,0,0,.3)' : 'none',
                        }}
                      >
                        {saving
                          ? <><Ic.Spin size={13} color="#fff" /> Saving…</>
                          : hasRealConflicts
                            ? <><Ic.Warning size={13} color="#fff" /> Force Override</>
                            : <><Ic.Save size={13} color={hasChanges ? 'var(--surface)' : TV.muted} /> Save Changes</>
                        }
                      </button>
                    )
                  })()}
                  <button className="sm-cancel-btn" onClick={onClose}>Cancel</button>
                </div>
              </>
            )}
          </div>

        </div>
      </ModalOverlay>

      {showConfirm && (
        <OverrideConfirmDialog
          event={event} newDay={newDay} newPeriod={newPeriod}
          newRoom={newRoom} newFaculty={newFaculty} conflicts={previewConflicts}
          onConfirm={() => { setShowConfirm(false); doSave(true) }}
          onCancel={() => setShowConfirm(false)}
        />
      )}

      {infoFac && (
        <FacultyInfoModal
          faculty={infoFac}
          courseCode={event.courseCode}
          allEvents={allEvents}
          unitInfo={facultyUnitMap.get(infoFac.name)}
          availability={facultyPrefMap.get(infoFac.name)?.summary}
          isSelected={batchFaculty === infoFac.name}
          onSelect={readOnly ? undefined : () => {
            setBatchFaculty(infoFac.name); setBatchResults(null); setBatchError(''); setInfoFac(null)
          }}
          onClose={() => setInfoFac(null)}
        />
      )}
    </>
  )
}