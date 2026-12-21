import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useAuth } from '../../../hooks/useAuth'
import { coordGetCourses, addCourse, deleteCourse, updateCourse, coordGetSelectedRooms } from '../../../services/api'
import ImportCoursesModal from '../../../components/courses/ImportCoursesModal'
import BlockConfigModal from '../../../components/courses/BlockConfigModal'
import { useTour } from '../../../hooks/useTour.jsx'
import * as XLSX from 'xlsx'
import iconCourses from '../../../assets/COURSES.png'
import iconBlocks from '../../../assets/BLOCKS.png'
import iconUnits from '../../../assets/UNITS.png'

/* ── Design tokens (unified with CourseListPage) ── */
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
  amber:        '#F59E0B',
  amberSoft:    'rgba(245, 158, 11, 0.1)',
  amberBorder:  'rgba(245, 158, 11, 0.25)',
}

export const EMPTY = { courseCode: '', title: '', yearLevel: '1', blocks: 1, unitsLecture: 3, unitsLab: 0, semester: '1st Semester', preferredRoom: '' }
export const YEAR_LABELS = { '1': '1st Year', '2': '2nd Year', '3': '3rd Year', '4': '4th Year' }
export const YEAR_SHORT  = { '1': '1st', '2': '2nd', '3': '3rd', '4': '4th' }
export const SEMESTERS = ['1st Semester', '2nd Semester', 'Midyear']
export const SEM_SHORT = { '1st Semester': '1st Sem', '2nd Semester': '2nd Sem', 'Midyear': 'Midyear' }
export const SEM_SHEET = { '1st Semester': 'First Semester', '2nd Semester': 'Second Semester', 'Midyear': 'Midyear' }

export const LS_VIEW_PREFS = 'cc-view-prefs'

// ── Onboarding tour trigger ──────────────────────────────────────────────
// Same pattern as the Dashboard tour: these two functions are the only place
// that decides whether a coordinator has already seen this page's tour.
// They're a localStorage stand-in for now — swap the bodies for a real
// `onboardingCompleted: true/false` API call when the backend has one, and
// nothing else on this page needs to change.
export const TOUR_SEEN_KEY = 'coordCourses_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}

/* ─── Styles ─────────────────────────────────────────────────────────────── */
{
  let s = document.getElementById('coord-courses-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'coord-courses-style'
    document.head.appendChild(s)
  }
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');

    @keyframes slideIn    { from{opacity:0;transform:translateY(-8px)} to{opacity:1;transform:translateY(0)} }
    @keyframes fadeIn     { from{opacity:0} to{opacity:1} }
    @keyframes cpSpin     { to{transform:rotate(360deg)} }
    @keyframes cpShimmer  { 0%{background-position:-400px 0} 100%{background-position:400px 0} }
    @keyframes cpToastIn  { from{opacity:0;transform:scale(.96) translateY(12px)} to{opacity:1;transform:scale(1) translateY(0)} }

    .cp-skeleton { background:linear-gradient(90deg,${G.hover} 25%,${G.borderLight} 50%,${G.hover} 75%);background-size:800px 100%;animation:cpShimmer 1.4s ease-in-out infinite;border-radius:7px; }

    .cp-toast-wrap { position:fixed;bottom:24px;left:50%;z-index:9999;display:flex;flex-direction:column;gap:10px;align-items:center;pointer-events:none;transform:translateX(-50%); }
    .cp-toast { display:flex;align-items:center;gap:10px;padding:12px 20px;border-radius:12px;font-family:'Inter',sans-serif;font-size:13px;font-weight:600;animation:cpToastIn .22s cubic-bezier(.4,0,.2,1);white-space:nowrap;pointer-events:auto; }
    .cp-toast.success { background:linear-gradient(135deg,${G.meadow},${G.meadowDeep});color:#fff;box-shadow:0 8px 24px rgba(0,0,0,0.3);border:1px solid ${G.meadowBorder}; }
    .cp-toast.error   { background: var(--surface);color:#DC2626;border:1.5px solid #FECACA;box-shadow:0 8px 24px rgba(220,38,38,0.15); }
    .cp-toast.info    { background: var(--surface);color: var(--meadow-text-hover);border:1.5px solid ${G.meadowBorder};box-shadow:0 8px 24px rgba(0,0,0,0.15); }

    .cp-search:focus  { border-color: var(--meadow-text-hover)!important;box-shadow:0 0 0 3px rgba(0,0,0,0.12)!important;background: var(--surface)!important; }
    .cp-tr-hover:hover td { background:${G.hover}; }

    .cp-inp, .cp-sel { padding: 9px 12px; border-radius: 10px; border: 1px solid ${G.border}; font-family: 'Inter',sans-serif; font-size: 12.5px; color: ${G.ink}; background: var(--surface); outline: none; transition: all 0.15s ease; width: 100%; box-sizing: border-box; box-shadow: 0 1px 3px rgba(0,0,0,0.02); }
    .cp-inp:focus,.cp-sel:focus { border-color: var(--meadow-text-hover); box-shadow:0 0 0 3px rgba(0,0,0,0.1); }
    .cp-sel { appearance:none; cursor:pointer; padding-right:32px; background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236B8C7A' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E"); background-repeat:no-repeat; background-position:right 12px center; }

    .cp-menu-item { display:flex; align-items:center; gap:8px; width:100%; padding:9px 14px; border:none; background:transparent; cursor:pointer; font-family:'Inter',sans-serif; font-size:12.5px; font-weight:600; color:${G.ink}; text-align:left; }
    .cp-menu-item:hover { background:${G.hover}; }

    .cp-th-sort { cursor:pointer; user-select:none; transition: color .15s; }
    .cp-th-sort:hover { color: var(--meadow-text)!important; }
    .cp-th-sort .cp-sort-arrow { display:inline-block; margin-left:4px; opacity:0; transition: opacity .15s; }
    .cp-th-sort.active .cp-sort-arrow { opacity:1; }
    .cp-th-sort:hover .cp-sort-arrow { opacity:0.6; }

    .cp-stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
    .cp-stat-card { background: var(--surface); border:1px solid ${G.border}; border-radius:12px; padding:12px 14px; display:flex; align-items:center; gap:14px; transition: all .15s ease; box-shadow: 0 2px 4px rgba(0,0,0,0.03); position: relative; overflow: hidden; }
    .cp-stat-card:hover { border-color: ${G.meadowBorder}; box-shadow: 0 4px 12px rgba(0,0,0,0.06); transform: translateY(-1px); }
    .cp-stat-card.warn { border-color:${G.amberBorder}; background:${G.amberSoft}; }
    .cp-stat-card.warn:hover { border-color:${G.amber}; box-shadow: 0 4px 12px rgba(217,119,6,0.1); }
    .cp-stat-icon-wrap { width: 46px; height: 46px; border-radius: 10px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    @media (max-width: 767px) {
      .cp-stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px !important; }
      .cp-stats-grid > .cp-stat-card:last-child:nth-child(odd) { grid-column: 1 / -1; }
      .cp-stat-card { padding: 9px 10px !important; gap: 8px !important; border-radius: 10px !important; }
      .cp-stat-icon-wrap { width: 32px !important; height: 32px !important; border-radius: 8px !important; }
      .cp-stat-icon-wrap img { width: 18px !important; height: 18px !important; }
      .cp-stat-label { font-size: 9px !important; letter-spacing: 0.3px !important; line-height: 1.2 !important; }
      .cp-stat-val { font-size: 16px !important; }
    }

    .cp-sem-count { margin-left: 2px; font-size: 10.5px; font-weight: 700; }

    .assigned-pill { display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:6px;font-size:11px;font-weight:700;background:${G.meadowSoft};color: var(--meadow-text);border:1px solid ${G.meadowBorder}; }
    .assign-trigger { display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:6px;font-size:11px;font-weight:600;background: var(--surface);color: var(--meadow-text-hover);border:1px dashed ${G.meadow};cursor:pointer;transition:all .13s; }
    .assign-trigger:hover { background:${G.meadowSoft};border-style:solid; }

    /* Modal Selectable Cards */
    .modal-room-card { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--surface); border: 1.5px solid ${G.border}; border-radius: 10px; cursor: pointer; transition: all 0.15s; color: ${G.ink}; box-shadow: 0 1px 2px rgba(0,0,0,0.02); }
    .modal-room-card:hover { border-color: ${G.meadowBorder}; background: ${G.surface}; transform: translateY(-1px); box-shadow: 0 4px 8px rgba(0,0,0,0.08); }
    .modal-room-card.selected { border-color: var(--meadow-text-hover); background: ${G.meadowSoft}; color: var(--meadow-text); box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
    .modal-room-card-inner { display: flex; align-items: center; gap: 12px; }

    /* Buttons */
    .btn-outline { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; border: 1px solid ${G.border}; font-family: 'Inter', sans-serif; font-size: 12px; font-weight: 600; cursor: pointer; background: var(--surface); color: ${G.muted}; transition: all 0.13s; flex-shrink: 0; }
    .btn-outline:hover:not(:disabled) { background: ${G.hover}; color: ${G.ink}; border-color: ${G.meadowBorder}; }
    .btn-outline:disabled { opacity: .6; cursor: default; }

    .btn-primary { display: inline-flex; align-items: center; gap: 6px; padding: 7px 16px; border-radius: 8px; border: none; font-family: 'Inter',sans-serif; font-size: 12px; font-weight: 600; cursor: pointer; transition: all .15s; background: ${G.meadow}; color: #fff; box-shadow: 0 3px 10px rgba(0,0,0,0.25); }
    .btn-primary:hover:not(:disabled) { background: ${G.meadowDeep}; box-shadow: 0 5px 15px rgba(0,0,0,0.35); transform: translateY(-1px); }
    .btn-primary:disabled { opacity: .6; cursor: default; }

    .rm-modal-overlay { position: fixed; inset: 0; background: var(--backdrop); backdrop-filter: blur(4px); z-index: 1100; display: flex; align-items: center; justify-content: center; padding: 12px; animation: fadeIn 0.2s ease-out; }
    .rm-modal-box { background: var(--surface); border-radius: 16px; width: 100%; max-width: 540px; box-shadow: 0 24px 48px rgba(0,0,0,0.25); overflow: hidden; display: flex; flex-direction: column; max-height: 92dvh; }
    .rm-modal-head { padding: 16px 20px; border-bottom: 1px solid ${G.border}; display: flex; align-items: center; justify-content: space-between; background: var(--surface); }
    .rm-modal-body { padding: 18px 20px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 20px; background: ${G.bg}; }
    .rm-modal-foot, .rm-modal-footer { padding: 14px 20px; border-top: 1px solid ${G.border}; display: flex; justify-content: flex-end; gap: 10px; background: var(--surface); flex-wrap: wrap; }
    @media (max-width: 767px) {
      .cp-toast-wrap { bottom: calc(74px + env(safe-area-inset-bottom, 0px)); max-width: calc(100vw - 24px); }
      .cp-toast { white-space: normal; font-size: 12.5px; }
    }

    .modal-close-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: 8px; border: 1.5px solid ${G.meadowBorder}; cursor: pointer; background: ${G.meadowSoft}; color: var(--meadow-text); transition: all 0.2s; flex-shrink: 0; padding: 0; }
    .modal-close-btn:hover { background: #FFE8E8; border-color: #FECACA; color: #DC2626; }
  `
}

/* ─── Shared components (mirrors CourseListPage) ─────────────────────────── */
/* ── Export menu button — one "Export" control with a dropdown for scope
   (current semester vs. all), instead of two separate buttons. Portaled to
   document.body and positioned from the button's own rect so it isn't
   clipped by any ancestor's overflow:hidden. ── */
export function ExportMenuButton({ onExportCurrent, onExportAll, currentLabel, disabledCurrent, disabledAll }) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState(null)
  const btnRef = useRef(null)

  const toggleOpen = (e) => {
    e.stopPropagation()
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect()
      setMenuPos({ top: r.bottom + 6, right: window.innerWidth - r.right })
    }
    setOpen(o => !o)
  }

  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <button ref={btnRef} onClick={toggleOpen} title="Export to Excel" className="tour-btn-export"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.muted2, fontSize: 11.5, fontWeight: 500, cursor: 'pointer', transition: 'all .15s', fontFamily: "'Inter',sans-serif" }}
        onMouseEnter={e => { e.currentTarget.style.background = G.hover; e.currentTarget.style.color = 'var(--meadow-text-hover)' }}
        onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = G.muted2 }}>
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        Export
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginLeft: 1 }}><polyline points="6 9 12 15 18 9"/></svg>
      </button>
      {open && menuPos && createPortal(
        <>
          <div onClick={(e) => { e.stopPropagation(); setOpen(false) }} style={{ position: 'fixed', inset: 0, zIndex: 99998 }} />
          <div style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 99999, background: 'var(--surface)', border: `1px solid ${G.border}`, borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,.16)', minWidth: 200, overflow: 'hidden' }}>
            <button
              onClick={(e) => { e.stopPropagation(); setOpen(false); onExportCurrent() }}
              className="cp-menu-item"
              disabled={disabledCurrent}
              style={{ borderBottom: `1px solid ${G.border}`, opacity: disabledCurrent ? 0.45 : 1, cursor: disabledCurrent ? 'not-allowed' : 'pointer' }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              {currentLabel}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); setOpen(false); onExportAll() }}
              className="cp-menu-item"
              disabled={disabledAll}
              style={{ opacity: disabledAll ? 0.45 : 1, cursor: disabledAll ? 'not-allowed' : 'pointer' }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>
              All Semesters
            </button>
          </div>
        </>,
        document.body
      )}
    </div>
  )
}

export function Skel({ w = '100%', h = 14, r = 6, style = {} }) {
  return <div className="cp-skeleton" style={{ width: w, height: h, borderRadius: r, flexShrink: 0, ...style }} />
}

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
    success: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
    error:   <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>,
    info:    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/></svg>,
  }
  return (
    <div className="cp-toast-wrap">
      {toasts.map(t => <div key={t.id} className={`cp-toast ${t.type}`}>{icons[t.type]}{t.message}</div>)}
    </div>
  )
}

export function Checkbox({ checked, indeterminate, onChange }) {
  const active = checked || indeterminate
  return (
    <span onClick={onChange} style={{
      width: 16, height: 16, borderRadius: 4, flexShrink: 0,
      border: `1.5px solid ${active ? G.meadow : G.border}`,
      background: active ? G.meadow : 'transparent',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      transition: 'all 0.15s', cursor: 'pointer',
      boxShadow: active ? '0 2px 6px rgba(0,0,0,0.3)' : 'none',
    }}>
      {indeterminate && !checked && <svg width="8" height="2" viewBox="0 0 8 2" fill="none"><rect width="8" height="2" rx="1" fill="#fff"/></svg>}
      {checked && <svg width="9" height="7" viewBox="0 0 9 7" fill="none"><polyline points="1,3.5 3.5,6 8,1" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/></svg>}
    </span>
  )
}

export function FilterPill({ label, count, active, onClick, icon }) {
  return (
    <button onClick={onClick} style={{
      padding: '6px 14px', borderRadius: 10, fontSize: 11.5,
      fontFamily: "'Inter',sans-serif", fontWeight: active ? 600 : 500,
      background: active ? 'var(--meadow-soft)' : 'var(--surface)',
      color: active ? 'var(--meadow-text)' : G.muted,
      border: `1px solid ${active ? G.meadowBorder : G.border}`,
      cursor: 'pointer', transition: 'all .15s',
      display: 'flex', alignItems: 'center', gap: 6,
      boxShadow: active ? '0 2px 8px rgba(0,0,0,0.08)' : '0 1px 2px rgba(0,0,0,0.02)'
    }}
    onMouseEnter={e => { if(!active) { e.currentTarget.style.borderColor = G.meadowBorder; e.currentTarget.style.color = 'var(--meadow-text-hover)' } }}
    onMouseLeave={e => { if(!active) { e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted } }}
    >
      {active && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>}
      {icon && !active && icon}
      <span style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
      {count != null && <span style={{ fontSize: 10.5, opacity: active ? 0.8 : 0.5, flexShrink: 0 }}>{count}</span>}
    </button>
  )
}

export function SectionLabel({ label, count, onClear, icon }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {icon && <div style={{ color: G.muted2, display: 'flex' }}>{icon}</div>}
        <span style={{ fontSize: 13, fontWeight: 600, color: G.ink }}>{label}</span>
        {count > 0 && (
          <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: G.meadowSoft, color: 'var(--meadow-text-hover)' }}>{count}</span>
        )}
      </div>
      {count > 0 && (
        <button onClick={onClear} style={{ fontSize: 11.5, color: G.muted2, background: 'none', border: 'none', cursor: 'pointer', fontFamily: "'Inter',sans-serif", fontWeight: 500, transition: 'color .15s' }}
          onMouseEnter={e => e.currentTarget.style.color = 'var(--meadow-text-hover)'}
          onMouseLeave={e => { e.currentTarget.style.color = G.muted2 }}>
          Clear
        </button>
      )}
    </div>
  )
}

export function courseIssue(c) {
  const totalUnits = (c.unitsLecture || 0) + (c.unitsLab || 0)
  if (!c.blocks || c.blocks < 1) return 'No sections defined'
  if (totalUnits === 0) return 'No units assigned'
  return null
}

export function WarnIcon({ size = 14 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
}

/* ─── Modals ─────────────────────────────────────────────────────────────── */
export function DeleteConfirmModal({ name, count, onConfirm, onCancel, deleting }) {
  const isBulk   = count > 1
  const title    = isBulk ? `Permanently Delete ${count} Courses?` : 'Permanently Delete?'
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'var(--backdrop)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div style={{ background: 'var(--surface)', borderRadius: 18, padding: '24px 20px 20px', maxWidth: 400, width: '100%', maxHeight: '92dvh', overflowY: 'auto', boxShadow: '0 20px 60px rgba(15,23,42,0.22)', textAlign: 'center' }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(220, 38, 38, 0.1)', margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4h6v2"/></svg>
        </div>
        <div style={{ fontSize: 16, fontWeight: 700, color: G.ink, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13, color: G.muted2, marginBottom: 24, lineHeight: 1.5 }}>
          {isBulk ? `This cannot be undone. All ${count} courses will be removed forever.` : `This cannot be undone. ${name} will be removed forever.`}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} disabled={deleting} style={{ flex: 1, padding: '10px', borderRadius: 9, border: `1.5px solid ${G.border}`, background: 'var(--surface)', fontSize: 13, fontWeight: 600, color: G.muted, cursor: deleting ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif' }}>Cancel</button>
          <button onClick={onConfirm} disabled={deleting} style={{ flex: 1, padding: '10px', borderRadius: 9, border: 'none', background: '#EF4444', fontSize: 13, fontWeight: 700, color: '#fff', cursor: deleting ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif', opacity: deleting ? 0.7 : 1 }}>
            {deleting ? 'Deleting...' : isBulk ? `Delete ${count}` : 'Yes, Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* Quick room-assignment popup — Updated to match RoomsPage modal */
export function QuickAssignRoomModal({ course, rooms, onSave, onClose, saving }) {
  const initialLec = course.preferredRoomLec ? course.preferredRoomLec.split(',').map(s => s.trim()).filter(Boolean) : []
  const initialLab = course.preferredRoomLab ? course.preferredRoomLab.split(',').map(s => s.trim()).filter(Boolean) : []
  
  // Legacy upgrade
  const legacy = course.preferredRoom ? course.preferredRoom.split(',').map(s => s.trim()).filter(Boolean) : []
  if (initialLec.length === 0 && initialLab.length === 0 && legacy.length > 0) {
    legacy.forEach(r => {
      if (rooms.lab?.includes(r)) initialLab.push(r)
      else initialLec.push(r)
    })
  }

  const [selectedLec, setSelectedLec] = useState(initialLec)
  const [selectedLab, setSelectedLab] = useState(initialLab)
  const [showOverrideInLec, setShowOverrideInLec] = useState(false)
  const [showOverrideInLab, setShowOverrideInLab] = useState(false)

  const hasLec = parseFloat(course.unitsLecture || 0) > 0
  const hasLab = parseFloat(course.unitsLab || 0) > 0
  const showLecSection = hasLec || (!hasLec && !hasLab)
  const showLabSection = hasLab || (!hasLec && !hasLab)

  const toggleLec = (r) => setSelectedLec(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r])
  const toggleLab = (r) => setSelectedLab(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r])

  return (
    <div className="rm-modal-overlay" onMouseDown={onClose}>
      <div className="rm-modal-box" style={{ maxWidth: 600, maxHeight: '92dvh' }} onMouseDown={e => e.stopPropagation()}>
        <div className="rm-modal-head">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <h3 style={{ margin: 0, fontSize: 18, color: 'var(--text-main)', fontWeight: 800 }}>Assign Room Pool</h3>
            <span style={{ fontSize: 13, color: 'var(--meadow-text)', fontWeight: 600, marginTop: 4 }}>{course.courseCode} — {course.title}</span>
          </div>
          <button className="modal-close-btn" onClick={onClose} disabled={saving}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        
        <div className="rm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 24, padding: '24px 20px' }}>
          {showLecSection && (
            <div style={{ background: 'var(--surface)', padding: 16, borderRadius: 12, border: `1px solid ${showOverrideInLec ? '#EAB308' : 'var(--meadow-border)'}`, position: 'relative' }}>
              <div style={{ position: 'absolute', top: -10, left: 16, background: 'var(--surface)', padding: '0 8px', fontSize: 11.5, fontWeight: 800, color: showOverrideInLec ? '#EAB308' : 'var(--meadow-text)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Lecture Unit Rooms
              </div>
              
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {selectedLec.length === 0 && <span style={{ fontSize: 13, color: 'var(--muted)', fontStyle: 'italic' }}>No rooms selected.</span>}
                {selectedLec.map(r => (
                  <span key={r} className="assigned-pill" style={{ padding: '4px 8px', fontSize: 12, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)' }}>
                    {r} <svg onClick={() => toggleLec(r)} style={{ cursor: 'pointer', marginLeft: 4, opacity: 0.7 }} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </span>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10 }}>
                {(rooms.lecture || []).map(r => (
                  <div key={r} className={`modal-room-card ${selectedLec.includes(r) ? 'selected' : ''}`} onClick={() => toggleLec(r)}>
                    <div className="modal-room-card-inner">
                      <Checkbox checked={selectedLec.includes(r)} onChange={() => {}} /> <span style={{ fontSize: 14, fontWeight: 700 }}>{r}</span>
                    </div>
                  </div>
                ))}
                {showOverrideInLec && (rooms.lab || []).map(r => (
                  <div key={r} className={`modal-room-card override ${selectedLec.includes(r) ? 'selected' : ''}`} onClick={() => toggleLec(r)} style={{ borderStyle: 'dashed' }}>
                    <div className="modal-room-card-inner">
                      <Checkbox checked={selectedLec.includes(r)} onChange={() => {}} /> <span style={{ fontSize: 14, fontWeight: 700, color: '#EAB308' }}>{r} (Lab)</span>
                    </div>
                  </div>
                ))}
              </div>

              {!showOverrideInLec && (rooms.lab || []).length > 0 && (
                <button onClick={() => setShowOverrideInLec(true)} style={{ marginTop: 12, background: 'none', border: 'none', color: 'var(--meadow-text)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}>+ Show Lab Rooms (Override)</button>
              )}
            </div>
          )}

          {showLabSection && (
            <div style={{ background: 'var(--surface)', padding: 16, borderRadius: 12, border: `1px solid ${showOverrideInLab ? '#EAB308' : 'var(--meadow-border)'}`, position: 'relative' }}>
              <div style={{ position: 'absolute', top: -10, left: 16, background: 'var(--surface)', padding: '0 8px', fontSize: 11.5, fontWeight: 800, color: showOverrideInLab ? '#EAB308' : 'var(--meadow-text)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Lab Unit Rooms
              </div>
              
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                {selectedLab.length === 0 && <span style={{ fontSize: 13, color: 'var(--muted)', fontStyle: 'italic' }}>No rooms selected.</span>}
                {selectedLab.map(r => (
                  <span key={r} className="assigned-pill" style={{ padding: '4px 8px', fontSize: 12, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)' }}>
                    {r} <svg onClick={() => toggleLab(r)} style={{ cursor: 'pointer', marginLeft: 4, opacity: 0.7 }} width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </span>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 10 }}>
                {(rooms.lab || []).map(r => (
                  <div key={r} className={`modal-room-card ${selectedLab.includes(r) ? 'selected' : ''}`} onClick={() => toggleLab(r)}>
                    <div className="modal-room-card-inner">
                      <Checkbox checked={selectedLab.includes(r)} onChange={() => {}} /> <span style={{ fontSize: 14, fontWeight: 700 }}>{r}</span>
                    </div>
                  </div>
                ))}
                {showOverrideInLab && (rooms.lecture || []).map(r => (
                  <div key={r} className={`modal-room-card override ${selectedLab.includes(r) ? 'selected' : ''}`} onClick={() => toggleLab(r)} style={{ borderStyle: 'dashed' }}>
                    <div className="modal-room-card-inner">
                      <Checkbox checked={selectedLab.includes(r)} onChange={() => {}} /> <span style={{ fontSize: 14, fontWeight: 700, color: '#EAB308' }}>{r} (Lec)</span>
                    </div>
                  </div>
                ))}
              </div>

              {!showOverrideInLab && (rooms.lecture || []).length > 0 && (
                <button onClick={() => setShowOverrideInLab(true)} style={{ marginTop: 12, background: 'none', border: 'none', color: 'var(--meadow-text)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}>+ Show Lecture Rooms (Override)</button>
              )}
            </div>
          )}
        </div>
        <div className="rm-modal-footer">
          <button className="btn-secondary" onClick={onClose} disabled={saving} style={{ padding: '8px 16px', borderRadius: 8 }}>Cancel</button>
          <button className="btn-primary" onClick={() => onSave({ lec: selectedLec, lab: selectedLab })} disabled={saving} style={{ padding: '8px 16px', borderRadius: 8 }}>
            {saving ? 'Saving...' : 'Confirm Selection'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function CourseModal({ mode, initial, program, rooms, onSave, onClose, saving, error }) {
  const [form, setForm] = useState(initial || EMPTY)
  const isEdit = mode === 'edit'
  const isDuplicate = mode === 'duplicate'
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const canSave = form.courseCode.trim() && !form.courseCode.includes('-COPY') && form.title.trim()

  function submit() {
    onSave({
      ...form,
      program,
      yearLevel: Number(form.yearLevel),
      blocks: Number(form.blocks),
      unitsLecture: Number(form.unitsLecture),
      unitsLab: Number(form.unitsLab),
      semester: form.semester,
      preferredRoom: form.preferredRoom || null,
    })
  }

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'var(--backdrop)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div style={{ background: 'var(--surface)', borderRadius: 20, width: '100%', maxWidth: 560, maxHeight: '92dvh', overflowY: 'auto', boxShadow: '0 24px 64px rgba(15,23,42,0.24)' }}>
        <div style={{ padding: '20px 24px', borderBottom: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--surface)' }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: G.ink, fontFamily: "'Inter',sans-serif" }}>
              {isEdit ? 'Edit Course' : 'Add New Course'}
            </div>
            <div style={{ fontSize: 12, color: G.muted2, marginTop: 4 }}>
              {isEdit ? `Modifying ${initial?.courseCode}` : isDuplicate ? `Copying from ${initial?.courseCode} ΓÇö adjust the code and save` : `Adding to ${program}`}
            </div>
          </div>
          <button onClick={onClose} style={{ width: 32, height: 32, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', padding: 0, transition: 'all .15s' }}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.1)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'; e.currentTarget.style.color = '#EF4444' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Course Code *</label>
              <input className="cp-inp" value={form.courseCode} onChange={e => set('courseCode', e.target.value)} placeholder="e.g. CS 101" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Program</label>
              <input className="cp-inp" value={program} readOnly style={{ background: G.hover, color: G.muted }} title="Courses you manage are locked to your assigned program" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Course Title *</label>
              <input className="cp-inp" value={form.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Introduction to Computing" />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Year Level</label>
              <select className="cp-sel" value={form.yearLevel} onChange={e => set('yearLevel', e.target.value)}>
                {Object.entries(YEAR_LABELS).map(([v,l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Sections / Blocks</label>
              <input className="cp-inp" type="number" min={1} value={form.blocks} onChange={e => set('blocks', e.target.value)} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Lecture Units</label>
              <input className="cp-inp" type="number" min={0} value={form.unitsLecture} onChange={e => set('unitsLecture', e.target.value)} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Lab Units</label>
              <input className="cp-inp" type="number" min={0} value={form.unitsLab} onChange={e => set('unitsLab', e.target.value)} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: '1 / -1' }}>
              <label style={{ fontSize: 11.5, fontWeight: 600, color: G.ink }}>Semester</label>
              <select className="cp-sel" value={form.semester} onChange={e => set('semester', e.target.value)}>
                {SEMESTERS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, background: 'var(--bg)', border: `1px solid ${G.borderLight}` }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: G.meadow, flexShrink: 0 }} />
            <span style={{ fontSize: 11.5, color: G.muted }}>
              Total units: <strong style={{ color: G.ink }}>{Number(form.unitsLecture)+Number(form.unitsLab)}</strong>
              <span style={{ marginLeft: 16 }}>Program: <strong style={{ color: G.ink }}>{program}</strong></span>
            </span>
          </div>

          {error && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderRadius: 8, background: 'rgba(239, 68, 68, 0.05)', border: '1px solid #FECACA', fontSize: 11.5, color: '#EF4444' }}>
              <WarnIcon size={16} />
              {error}
            </div>
          )}
        </div>

        <div style={{ padding: '16px 24px', borderTop: `1px solid ${G.border}`, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, background: 'var(--bg)' }}>
          <button onClick={onClose} style={{ padding: '8px 18px', borderRadius: 10, border: `1.5px solid ${G.border}`, background: 'var(--surface)', color: G.muted, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", transition: 'all .15s' }}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(220, 38, 38, 0.05)'; e.currentTarget.style.borderColor = 'rgba(220, 38, 38, 0.25)'; e.currentTarget.style.color = '#EF4444' }}
            onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.borderColor = G.border; e.currentTarget.style.color = G.muted }}>
            Cancel
          </button>
          <button onClick={submit} disabled={saving || !canSave} style={{ padding: '8px 22px', borderRadius: 10, border: 'none', background: `linear-gradient(135deg,${G.meadow},${G.meadowDeep})`, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", transition: 'all .15s', display: 'flex', alignItems: 'center', gap: 8, opacity: (saving || !canSave) ? 0.6 : 1, boxShadow: '0 4px 14px rgba(0,0,0,0.3)' }}
            onMouseEnter={e => { if(!saving && canSave) { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 20px rgba(0,0,0,0.4)' } }}
            onMouseLeave={e => { if(!saving && canSave) { e.currentTarget.style.transform = 'none'; e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,0,0,0.3)' } }}>
            {saving ? <span style={{ animation: 'cpSpin .8s linear infinite' }}>Γå╗</span> : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>}
            {isEdit ? 'Save Changes' : 'Add Course'}
          </button>
        </div>
      </div>
    </div>
  )
}

/* ΓöÇΓöÇΓöÇ Stats Bar ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ */
export function StatsBar({ loading, filtered, isFiltered }) {
  const stats = useMemo(() => {
    const totalLec = filtered.reduce((s, c) => s + (c.unitsLecture || 0), 0)
    const totalLab = filtered.reduce((s, c) => s + (c.unitsLab || 0), 0)
    const totalSections = filtered.reduce((s, c) => s + (c.blocks || 0), 0)
    const issues = filtered.filter(c => courseIssue(c)).length
    return { count: filtered.length, totalLec, totalLab, totalUnits: totalLec + totalLab, totalSections, issues }
  }, [filtered])

  const items = [
    {
      label: 'Total Courses',
      value: stats.count,
      icon: <img src={iconCourses} alt="Courses" style={{ width: 26, height: 26, objectFit: 'contain' }} />,
      color: 'var(--meadow-text-hover)',
      bg: G.meadowSoft
    },
    {
      label: 'Active Sections',
      value: stats.totalSections,
      icon: <img src={iconBlocks} alt="Blocks" style={{ width: 26, height: 26, objectFit: 'contain' }} />,
      color: 'var(--meadow-text-hover)',
      bg: G.meadowSoft
    },
    {
      label: 'Combined Units',
      value: stats.totalUnits,
      subtitle: (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <span style={{ width: 6, height: 6, borderRadius: '2px', background: G.meadow, display: 'inline-block' }} />
            <span style={{ fontSize: 10.5, color: G.muted, fontWeight: 600 }}>{stats.totalLec} Lec</span>
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
            <span style={{ width: 6, height: 6, borderRadius: '2px', background: '#38BDF8', display: 'inline-block' }} />
            <span style={{ fontSize: 10.5, color: G.muted, fontWeight: 600 }}>{stats.totalLab} Lab</span>
          </span>
        </span>
      ),
      icon: <img src={iconUnits} alt="Units" style={{ width: 26, height: 26, objectFit: 'contain' }} />,
      color: 'var(--meadow-text-hover)',
      bg: G.meadowSoft,
    },
  ]

  return (
    <div style={{ marginBottom: isFiltered ? 8 : 16 }}>
      <div className="cp-stats-grid">
        {items.map(it => (
          <div key={it.label} className="cp-stat-card">
            <div className="cp-stat-icon-wrap" style={{ background: it.bg, color: it.color }}>{it.icon}</div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="cp-stat-label" style={{ fontSize: 11, fontWeight: 600, color: G.muted2, marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{it.label}</div>
              {loading ? <Skel w={40} h={18} r={4} /> : <div className="cp-stat-val" style={{ fontSize: 18, fontWeight: 700, color: G.ink, lineHeight: 1.1 }}>{it.value}</div>}
              {it.subtitle && !loading && it.subtitle}
            </div>
            {it.color && (
              <svg width="100%" height="40" style={{ position: 'absolute', bottom: 0, right: 0, opacity: 0.12, zIndex: 0, pointerEvents: 'none' }} viewBox="0 0 100 40" preserveAspectRatio="none">
                <path d="M0 40 Q 25 10, 50 25 T 100 10 L 100 40 Z" fill={it.color} />
              </svg>
            )}
          </div>
        ))}
        {!loading && stats.issues > 0 && (
          <div className="cp-stat-card warn">
            <div className="cp-stat-icon-wrap" style={{ background: 'rgba(245, 158, 11, 0.1)', color: '#F59E0B' }}><WarnIcon size={16} /></div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="cp-stat-label" style={{ fontSize: 11, fontWeight: 600, color: '#F59E0B', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Needs Attention</div>
              <div className="cp-stat-val" style={{ fontSize: 18, fontWeight: 700, color: '#F59E0B', lineHeight: 1.1 }}>{stats.issues}</div>
            </div>
            <svg width="100%" height="40" style={{ position: 'absolute', bottom: 0, right: 0, opacity: 0.12, zIndex: 0, pointerEvents: 'none' }} viewBox="0 0 100 40" preserveAspectRatio="none">
              <path d="M0 40 Q 25 10, 50 25 T 100 10 L 100 40 Z" fill="#F59E0B" />
            </svg>
          </div>
        )}
      </div>
      {!loading && isFiltered && (
        <div style={{ fontSize: 11.5, color: G.muted, marginTop: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          Metrics reflect current search and filter selections
        </div>
      )}
    </div>
  )
}

/* ΓöÇΓöÇΓöÇ Sortable column header ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ */
export function SortTh({ label, field, sortBy, sortDir, onSort, center, right, width }) {
  const active = sortBy === field
  return (
    <th
      className={`cp-th-sort${active ? ' active' : ''}`}
      onClick={() => onSort(field)}
      style={{
        width, padding: '10px 14px', textAlign: center ? 'center' : right ? 'right' : 'left',
        fontWeight: 700, color: G.muted2, fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '.7px',
        borderBottom: `1.5px solid ${G.border}`, whiteSpace: 'nowrap',
      }}
    >
      {label}
      <span className="cp-sort-arrow">{sortDir === 'asc' ? 'Γåæ' : 'Γåô'}</span>
    </th>
  )
}

/* ΓöÇΓöÇΓöÇ Main Page ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ */
