import { parsePeriodRange } from './svHelpers'
import { ModalOverlay, ModalHeader, ConflictTable, TV } from './svPrimitives'
import { getEffectiveMaxUnits, sumDeload } from '../faculty-detail/fdShared'
import { getWorkloadRules, fmtWindowCompact } from '../../utils/workloadRules'
import { DEFAULT_MINOR_PREFIXES, normalizeMinorPrefixes } from '../../utils/departments'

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

    .sm-tab-body { padding: 20px 24px; }
    .sm-footer { flex-shrink: 0; padding: 12px 24px; border-top: 1px solid var(--border); background: var(--bg); }
    .sm-batch-toolbar { position: relative; display: flex; align-items: center; gap: 6px; margin-top: 10px; }
    .sm-batch-footer { flex-shrink: 0; padding: 14px 20px; display: flex; align-items: center; gap: 10px; background: var(--bg); border-top: 1px solid var(--border); }
    .sm-batch-footer-actions { display: flex; gap: 8px; margin-left: auto; flex-shrink: 0; }
    .sm-fac-top { display: flex; align-items: center; gap: 8px; }
    .sm-mobile-pane-bar { display: none; }

    /* ── Batch tab styles ───────────────────────────────────────────────────── */
    .sm-batch-row {
      display:flex; align-items:flex-start; gap:12px; padding:11px 14px;
      border-radius:10px; border:1px solid var(--border); background: var(--surface);
      transition:border-color .14s;
    }
    .sm-batch-row.has-conflict { border-color:#fca5a5; background:rgba(239, 68, 68, 0.06); }
    .sm-batch-row.success      { border-color:var(--mint); background:var(--hover); }

    .sm-batch-grid {
      display: grid;
      grid-template-columns: 1fr 380px;
      flex: 1;
      min-height: 0;
    }
    .sm-tabbar {
      display: flex;
      gap: 3px;
      background: var(--hover);
      padding: 4px;
      border-radius: 10px;
      width: fit-content;
      max-width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    @media (max-width: 767px) {
      .sm-modal-shell {
        width: 100% !important;
        max-width: 100% !important;
        height: 92dvh;
        max-height: 92dvh !important;
        min-height: 0 !important;
        border-radius: 14px !important;
      }
      .sm-modal-header {
        padding: 12px 14px 0 !important;
      }
      .sm-tabbar {
        width: 100% !important;
        gap: 2px;
        padding: 3px;
      }
      .sm-tab {
        flex: 1 1 0;
        justify-content: center;
        padding: 6px 4px;
        font-size: 11px;
        gap: 3px;
      }
      .sm-tab .sm-badge {
        min-width: 14px;
        height: 14px;
        font-size: 8.5px;
      }
      .sm-tab-body { padding: 12px 14px !important; }
      .sm-footer { padding: 10px 14px !important; }
      .sm-time-row { flex-wrap: wrap; gap: 4px 8px; padding: 6px 10px; }
      .sm-mobile-pane-bar {
        display: flex;
        gap: 4px;
        padding: 8px 12px 0;
        flex-shrink: 0;
      }
      .sm-mobile-pane-btn {
        flex: 1 1 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 7px 10px;
        border-radius: 9px;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--muted);
        font-family: 'Inter', sans-serif;
        transition: all .14s;
      }
      .sm-mobile-pane-btn.active {
        background: var(--meadow-soft);
        border-color: var(--meadow-border);
        color: var(--meadow);
      }
      .sm-batch-grid {
        grid-template-columns: 1fr !important;
        grid-template-rows: minmax(0, 1fr);
        overflow: hidden;
        flex: 1;
        min-height: 0;
        border-bottom: none;
      }
      .sm-batch-grid > :first-child {
        border-right: none !important;
        border-bottom: none;
        max-height: none;
      }
      .sm-batch-col-header { padding: 10px 12px 0 !important; }
      .sm-batch-col-body { padding: 10px 12px 12px !important; }
      .sm-batch-toolbar { flex-wrap: wrap; margin-top: 8px; }
      .sm-batch-toolbar .sm-fac-search { flex: 1 1 100%; }
      .sm-batch-toolbar .sm-select-sm { flex: 1 1 0; min-width: 0; }
      .sm-fac-top { flex-wrap: wrap; gap: 4px 6px; }
      .sm-batch-footer {
        flex-direction: column;
        align-items: stretch;
        padding: 10px 12px;
        gap: 8px;
      }
      .sm-batch-footer-actions {
        margin-left: 0;
        width: 100%;
      }
      .sm-batch-footer-actions .sm-save-btn {
        flex: 1 !important;
        padding: 9px 10px;
        font-size: 12px;
      }
      .sm-batch-footer-actions .sm-cancel-btn {
        padding: 9px 14px;
        font-size: 12px;
      }
      .sm-save-btn { padding: 9px 12px; font-size: 12px; }
      .sm-cancel-btn { padding: 9px 14px; font-size: 12px; }
    }

    /* ── Thin custom scrollbars ─────────────────────────────────────────────── */
    .sm-scroll { scrollbar-width:thin; scrollbar-color:var(--border) transparent; }
    .sm-scroll::-webkit-scrollbar { width:5px; }
    .sm-scroll::-webkit-scrollbar-track { background:transparent; }
    .sm-scroll::-webkit-scrollbar-thumb { background:var(--border); border-radius:99px; }
    .sm-scroll::-webkit-scrollbar-thumb:hover { background:var(--muted); }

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
      position:absolute; top:calc(100% + 6px); right:0; z-index:30; width:240px; max-width:calc(100vw - 32px); padding:10px;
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
export const Ic = {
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

export const FAC_SORTS = [
  { key:'best', label:'Best match'    },
  { key:'name', label:'Name A–Z'      },
  { key:'spec', label:'Specialization'},
  { key:'load', label:'Lowest load'   },
  { key:'free', label:'Most available'},
]
export const FAC_FILTER_DEFAULTS = { status:'all', available:false, withinCap:false, inPref:false, hasSpec:false }

/* ── Theme-aware warning colours ────────────────────────────────────────────── */
// Text mixes the status hue with the theme's ink colour, so it comes out dark on
// light surfaces and light on dark ones. Fixed hexes (#92400e / #c2410c) were
// unreadable in dark mode.
export const SM_AMBER_TEXT   = 'color-mix(in srgb, #F59E0B 55%, var(--ink, #1f2937))'
export const SM_WARN_TEXT    = 'color-mix(in srgb, #EA580C 60%, var(--ink, #1f2937))'
export const SM_WARN_ICON    = '#EA580C'
export const SM_AMBER_BORDER = 'rgba(245, 158, 11, 0.4)'
export const SM_WARN_BORDER  = 'rgba(234, 88, 12, 0.4)'

/* ── Load rules (mirror faculty_assigner.py / fdShared.jsx) ───────────────────
   Regular cap by prep count (24/21/18, part-time 15) minus deloading.
   Full-time: no maximum, but only FULLTIME_INSIDE_EXCESS_ALLOWANCE (6) excess
   units may sit INSIDE 8 AM-5 PM; the rest must be outside it.
   Part-time: 15 + PARTTIME_BUFFER (3) is a hard ceiling.
   A class is "outside" only if it ends by 8 AM or starts at/after 5 PM;
   touching the window counts as inside (same as the auto-assigner).
   Preps = unique course TITLES (CS101 + ITE101 'Programming 1' = 1 prep). ───── */
const smRound = n => Math.round(n * 100) / 100
const smPrep  = ev => String(ev.title || ev.courseCode || '').trim().toLowerCase().replace(/\s+/g, ' ')
const smIsOutside = (start, end) => {
  if (start == null || end == null) return false
  const wl = getWorkloadRules()
  return end <= wl.regularStart * 60 || start >= wl.regularEnd * 60
}

// Units (merge-aware), inside/outside split and preps for a set of events.
// rangeFor lets the caller override a session's time (e.g. the proposed slot).
export function smLoadEntries(events, rangeFor = ev => parsePeriodRange(ev.period)) {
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
export function smProjectLoad(facObj, ex, add) {
  const wl           = getWorkloadRules()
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
    over        = smRound(Math.max(0, total - (teachRegular + wl.partTimeBuffer)))
    wouldExceed = over > 0
  } else {
    insideExcess  = smRound(Math.min(excess, Math.max(0, inside - teachRegular)))
    outsideExcess = smRound(excess - insideExcess)
    over          = smRound(Math.max(0, insideExcess - wl.fullTimeInsideExcess))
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

export function smLoadMessages(info) {
  if (!info) return []
  const wl = getWorkloadRules()
  const winLabel = fmtWindowCompact(wl.regularStart, wl.regularEnd)
  const out = []
  if (info.partTime) {
    if (info.wouldExceed) out.push({ level:'danger', text:`${info.over} unit${info.over === 1 ? '' : 's'} over the part-time maximum (${info.maxUnits + wl.partTimeBuffer} units incl. deloading)` })
    else if (info.hasExcess) out.push({ level:'warn', text:`Uses ${info.excess} of the ${wl.partTimeBuffer}-unit part-time buffer` })
  } else if (info.hasExcess) {
    out.push({ level:'warn', text:`Excess +${info.excess}: ${info.outsideExcess} outside ${winLabel} · ${info.insideExcess} inside (max ${wl.fullTimeInsideExcess})` })
    if (info.wouldExceed) out.push({ level:'danger', text:`${info.over} unit${info.over === 1 ? '' : 's'} over the ${wl.fullTimeInsideExcess}-unit inside-window allowance — extra excess must be outside ${winLabel}` })
  }
  if (info.capDrop) out.push({ level:'warn', text:`New prep lowers the regular cap ${info.capDrop.from} → ${info.capDrop.to} units` })
  return out
}

export function SmLoadNotes({ msgs, title = 'Unit load' }) {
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
// Minor subjects (department-configurable prefixes) are taught by other departments -> pick from other-dept faculty.
// Everything else -> home-department faculty only. A blank Department counts as home.
const SM_HOME_DEPT      = 'CCS'
export const smIsMinorCode = (code, minorPrefixes = DEFAULT_MINOR_PREFIXES) => {
  const list = Array.isArray(minorPrefixes) ? normalizeMinorPrefixes(minorPrefixes) : DEFAULT_MINOR_PREFIXES
  if (!list.length) return false
  const upper = String(code || '').trim().toUpperCase()
  return list.some(p => upper.startsWith(p))
}
export const smIsHomeFaculty = (f, homeDept = SM_HOME_DEPT) => {
  const d = String(f?.Department || '').replace(/\s+/g, ' ').trim().toUpperCase()
  const home = String(homeDept || SM_HOME_DEPT).replace(/\s+/g, ' ').trim().toUpperCase()
  return !d || d === home
}
export const smEligiblePool = (list, courseCode, homeDept = SM_HOME_DEPT, minorPrefixes = DEFAULT_MINOR_PREFIXES) =>
  list.filter(f => smIsMinorCode(courseCode, minorPrefixes) ? !smIsHomeFaculty(f, homeDept) : smIsHomeFaculty(f, homeDept))


export function FilterToggle({ checked, onChange, label }) {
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
        background: 'var(--surface)', borderRadius:14, padding:'clamp(14px, 3vw, 24px)',
        width:640, maxWidth:'95vw', maxHeight:'90dvh', overflowY:'auto',
        boxShadow:'0 20px 60px rgba(0,0,0,0.22)',
        border:`1px solid ${TV.border}`, fontFamily:'Inter,sans-serif',
        animation:'sm-in .2s cubic-bezier(.4,0,.2,1)',
      }}>
        <ModalHeader title="Confirm Override" subtitle="This will force the change despite detected conflicts." onClose={onCancel} fontSize={15} />

        <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap:10, marginBottom:16 }}>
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

        <div style={{ display:'flex', flexWrap:'wrap', gap:10, marginTop:20, borderTop:`1px solid ${TV.border}`, paddingTop:16 }}>
          <button onClick={onConfirm} style={{ flex:'1 1 130px', padding:'10px 16px', fontSize:13, fontWeight:700, background:'#EF4444', color: '#fff', border:'none', borderRadius:9, cursor:'pointer', fontFamily:'Inter,sans-serif', display:'flex', alignItems:'center', justifyContent:'center', gap:6 }}>
            <Ic.Warning size={13} color="#fff" /> Force Override
          </button>
          <button onClick={onCancel} style={{ flex:'1 1 110px', padding:'10px 16px', fontSize:13, fontWeight:600, background: 'var(--surface)', color:TV.text, border:`1px solid ${TV.border}`, borderRadius:9, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
            Cancel
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}
