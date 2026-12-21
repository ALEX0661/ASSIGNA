import { useEffect, useState, useMemo } from 'react'
import { useAuth } from '../../../hooks/useAuth'
import { listSaved, loadSaved, getFaculty, getActiveSchedule } from '../../../services/api'
import { buildConflictMap, isMergedEvent } from '../../../components/schedule-view/svHelpers'
import { exportScheduleToExcel } from '../../../utils/exportScheduleToExcel'
import { exportScheduleToICS } from '../../../utils/exportScheduleToICS'
import { useTour } from '../../../hooks/useTour'
import { mergeAndSortEvents, computeCorrectUnits, splitDayTokens, exportFacultyLoadToPDF } from '../../../utils/exportFacultyLoadToPDF'

// ─── PNG Icon Imports (stat strip) ────────────────────────────────────────────
import iconClasses  from '../../../assets/CLASSES.png'
import iconDays     from '../../../assets/DAY.png'
import iconUnits    from '../../../assets/UNITS.png'
import iconSchedule from '../../../assets/SCHEDULE.png'

// ─── PNG Icon Imports (modal) ─────────────────────────────────────────────────
import iconClock    from '../../../assets/TIME.png'
import iconRoom     from '../../../assets/ROOMS.png'
import iconLab      from '../../../assets/LABROOM.png'
import iconBook     from '../../../assets/LECROOM.png'
import iconSection  from '../../../assets/BLOCKS.png'
import iconConflict from '../../../assets/CONFLICT.png'
import iconMerged   from '../../../assets/MERGED.png'

// ─── Inject Styles ────────────────────────────────────────────────────────────
export const DAY_TOKENS = { Monday: 'M', Tuesday: 'T', Wednesday: 'W', Thursday: 'Th', Friday: 'F', Saturday: 'Sat', Sunday: 'Sun' }

const FSP_STYLE_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Sora:wght@600;700;800&family=Inter:wght@400;500;600;700&display=swap');

  @keyframes fsp-shimmer  { 0%{background-position:200% 0} 100%{background-position:-200% 0} }
  @keyframes fsp-fadeUp   { from{opacity:0;transform:translateY(12px)} to{opacity:1;transform:none} }
  @keyframes fsp-fadeIn   { from{opacity:0} to{opacity:1} }
  @keyframes fsp-scaleIn  { from{opacity:0;transform:scale(0.94) translateY(12px)} to{opacity:1;transform:scale(1) translateY(0)} }
  @keyframes fsp-spin     { to{transform:rotate(360deg)} }

  .fsp-card-clickable { cursor: pointer; }
  .fsp-card-clickable:focus-visible { outline: 2px solid var(--mint); outline-offset: 2px; }

  .fsp-modal-overlay {
    position: fixed; inset: 0; z-index: 1000;
    background: rgba(0,0,0,0.72); backdrop-filter: blur(6px);
    display: flex; align-items: center; justify-content: center; padding: 20px;
    animation: fsp-fadeIn 0.18s ease;
  }
  .fsp-modal-card {
    background: var(--surface); border-radius: 20px; width: 100%; max-width: 480px;
    box-shadow: 0 32px 80px rgba(0,0,0,0.35), 0 0 0 1px rgba(110,231,183,0.15);
    animation: fsp-scaleIn 0.22s cubic-bezier(0.34,1.56,0.64,1);
    overflow: hidden; max-height: 90vh; display: flex; flex-direction: column;
  }

  .fsp-main-layout {
    display: grid;
    grid-template-columns: 256px minmax(0, 1fr);
    gap: 20px;
    align-items: start;
  }
  .fsp-sidebar {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .fsp-content {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .fsp-cards-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }
  .fsp-sidebar-card {
    background: var(--surface);
    border-radius: 16px;
    border: 1px solid var(--border);
    padding: 16px 18px;
    box-shadow: 0 1px 6px rgba(15,23,42,0.05);
  }
  .fsp-toolbar-bar {
    background: var(--surface);
    border-radius: 14px;
    border: 1px solid var(--border);
    padding: 9px 14px;
    margin-bottom: 16px;
    box-shadow: 0 1px 6px rgba(15,23,42,0.05);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: nowrap;
    animation: fsp-fadeUp 0.25s ease both;
  }
  .fsp-toolbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: nowrap;
    min-width: 0;
    flex: 1 1 auto;
  }
  .fsp-toolbar-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex-shrink: 0;
  }
  #tour-fsp-schedule {
    flex: 0 1 auto;
    min-width: 0;
  }
  .fsp-toolbar-label {
    font-size: 10px;
    font-weight: 700;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: .6px;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .fsp-toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 0 1 auto;
    min-width: 0;
  }
  .fsp-divider {
    width: 1px;
    height: 22px;
    background: var(--border);
    flex-shrink: 0;
  }
  .fsp-session-seg {
    display: inline-grid;
    grid-template-columns: repeat(3, minmax(0, auto));
    gap: 3px;
    background: var(--bg);
    padding: 3px;
    border-radius: 10px;
    border: 1px solid var(--border);
  }

  .fsp-select {
    appearance: none; border: 1px solid var(--border); box-sizing: border-box;
    border-radius: 10px; padding: 7px 30px 7px 11px;
    font-size: 12px; font-weight: 600; color: var(--ink);
    background: var(--bg); cursor: pointer; outline: none;
    font-family: 'Inter', sans-serif;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    transition: all 0.15s;
  }
  .fsp-select:hover { background: var(--hover); border-color: var(--meadow-border); }
  .fsp-select:focus { background: var(--surface); border-color: var(--meadow); box-shadow: 0 0 0 3px var(--mint-dim); }

  .fsp-search-wrapper {
    position: relative;
    display: flex;
    align-items: center;
    width: 180px;
    flex: 0 1 180px;
    max-width: 100%;
    min-width: 0;
  }
  .fsp-search-input {
    width: 100%; box-sizing: border-box;
    appearance: none; border: 1px solid var(--border);
    border-radius: 10px; padding: 7px 26px 7px 32px;
    font-size: 12px; font-weight: 500; color: var(--ink);
    background: var(--bg); outline: none;
    font-family: 'Inter', sans-serif;
    transition: all 0.2s ease;
  }
  .fsp-search-input::placeholder { color: var(--muted2); }
  .fsp-search-input:focus { border-color: var(--meadow); background: var(--surface); box-shadow: 0 0 0 3px var(--mint-dim); }

  .fsp-search-clear {
    position: absolute; right: 8px; background: none; border: none;
    cursor: pointer; color: var(--muted2); font-size: 16px; padding: 4px;
    display: flex; align-items: center; justify-content: center; line-height: 1;
  }
  .fsp-search-clear:hover { color: var(--ink); }

  .fsp-view-btn {
    padding: 7px 12px; border-radius: 7px; border: none; cursor: pointer;
    transition: all 0.15s; display: flex; align-items: center; justify-content: center;
  }

  .fsp-export-btn {
    padding: 7px 12px; border-radius: 10px; border: 1px solid var(--border);
    background: var(--surface); color: var(--meadow-text); font-size: 12px; font-weight: 600;
    cursor: pointer; display: flex; align-items: center; gap: 6px;
    transition: all 0.15s; font-family: 'Inter', sans-serif;
    box-shadow: 0 1px 4px rgba(14,42,28,0.04);
    flex-shrink: 0; box-sizing: border-box; white-space: nowrap;
  }
  .fsp-export-btn:hover:not(:disabled) {
    background: var(--hover); border-color: var(--meadow); color: var(--meadow-text-hover);
  }
  .fsp-export-btn:disabled { opacity: 0.6; cursor: default; }

  .fsp-pill {
    display: flex; align-items: center; gap: 6px;
    padding: 6px 13px; border-radius: 99px; font-size: 12px;
    font-weight: 600; cursor: pointer; border: 1.5px solid;
    background: var(--surface);
    box-shadow: 0 1px 3px rgba(15,23,42,0.04);
    font-family: 'Inter', sans-serif; transition: all 0.15s;
    white-space: nowrap;
  }

  .fsp-stat-strip {
    display: grid;
    grid-template-columns: 1fr;
    gap: 10px;
    margin-bottom: 0;
  }

  .fsp-stat-card {
    display: flex; align-items: center; gap: 13px;
    background: var(--surface); border-radius: 14px; border: 1px solid var(--border);
    padding: 13px 16px; min-width: 0;
    box-shadow: 0 1px 5px rgba(15,23,42,0.04);
    animation: fsp-fadeUp 0.3s ease both;
  }

  .fsp-list-card {
    background: var(--surface); border-radius: 14px; border: 1px solid var(--border);
    display: flex; align-items: stretch; overflow: hidden;
    transition: all 0.17s ease;
    box-shadow: 0 1px 4px rgba(14,42,28,0.04);
  }
  .fsp-list-card:hover {
    border-color: rgba(30,122,74,0.4);
    box-shadow: 0 8px 24px rgba(14,42,28,0.10);
    transform: translateY(-1px);
  }

  .fsp-grid-card {
    background: var(--surface); border-radius: 16px; border: 1px solid var(--border);
    display: flex; flex-direction: column; overflow: hidden;
    transition: all 0.18s ease;
    box-shadow: 0 2px 10px rgba(15,23,42,0.05);
  }
  .fsp-grid-card:hover {
    box-shadow: 0 12px 36px rgba(14,42,28,0.12);
    transform: translateY(-3px);
  }

  @media (max-width: 960px) {
    .fsp-main-layout { grid-template-columns: 1fr; gap: 14px; }
    .fsp-stat-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .fsp-toolbar-bar { flex-wrap: wrap; }
    .fsp-toolbar-left { flex-wrap: wrap; }
  }

  @media (max-width: 768px) {
    .fsp-page-wrap { padding: 12px 10px 24px !important; }
    .fsp-hero-wrap { padding: 14px 16px !important; border-radius: 14px !important; margin-bottom: 12px !important; }
    .fsp-hero-title { font-size: 16.5px !important; }
    .fsp-hero-avatar { width: 42px !important; height: 42px !important; font-size: 14px !important; }
    .fsp-toolbar-bar { padding: 10px 12px; gap: 8px; margin-bottom: 12px; border-radius: 12px; flex-direction: column; align-items: stretch; }
    .fsp-toolbar-left { flex-direction: column; align-items: stretch; gap: 8px; width: 100%; }
    .fsp-toolbar-group { flex-wrap: wrap; width: 100%; justify-content: space-between; }
    .fsp-published-badge { order: 2; }
    .fsp-toolbar-select-wrap { order: 3; width: 100%; max-width: none !important; }
    .fsp-session-seg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); width: 100%; }
    .fsp-toolbar-right { width: 100%; display: flex; flex-direction: row; align-items: center; gap: 8px; }
    .fsp-search-wrapper { flex: 1 1 auto; width: auto; }
    .fsp-cards-grid { grid-template-columns: 1fr; gap: 10px; }
    .fsp-stat-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin-bottom: 0; }
    .fsp-stat-card { padding: 8px 9px; gap: 7px; border-radius: 10px; }
    .fsp-stat-icon { width: 28px !important; height: 28px !important; border-radius: 8px !important; }
    .fsp-stat-icon img { width: 16px !important; height: 16px !important; }
    .fsp-stat-icon svg { width: 15px !important; height: 15px !important; }
    .fsp-stat-label { font-size: 8.5px !important; letter-spacing: 0.4px !important; margin-bottom: 1px !important; }
    .fsp-stat-val { font-size: 16px !important; }
    .fsp-sidebar-card { padding: 12px 14px; border-radius: 12px; }
    .fsp-filter-group { flex-direction: column; align-items: flex-start !important; width: 100%; gap: 6px !important; }
    .fsp-filter-group > div { width: 100%; }
    .fsp-select { width: 100% !important; min-width: 0 !important; }
    .fsp-right-controls { flex-direction: column; align-items: stretch !important; width: 100%; gap: 6px !important; }
    .fsp-search-wrapper { flex: 1 1 auto !important; width: auto !important; min-width: 0 !important; }
    .fsp-search-input { width: 100% !important; }
    .fsp-export-btn { width: auto !important; padding: 8px 12px; justify-content: center; }
    .fsp-divider { display: none !important; }
    .fsp-list-rail { width: 70px !important; padding: 10px 6px !important; }
    .fsp-list-body { padding: 12px !important; gap: 8px !important; }
    .fsp-modal-overlay { padding: 12px !important; }
    .fsp-modal-card { max-height: 92dvh !important; }
  }

  .fsp-scrollable { overflow-y: auto; }
  .fsp-scrollable::-webkit-scrollbar { width: 4px; }
  .fsp-scrollable::-webkit-scrollbar-track { background: transparent; }
  .fsp-scrollable::-webkit-scrollbar-thumb { background: #C0DFC9; border-radius: 99px; }
`

const existingFspStyle = document.getElementById('fsp-style')
if (existingFspStyle) {
  existingFspStyle.textContent = FSP_STYLE_CSS
} else {
  const s = document.createElement('style')
  s.id = 'fsp-style'
  s.textContent = FSP_STYLE_CSS
  document.head.appendChild(s)
}

// ─── Theme ────────────────────────────────────────────────────────────────────
export const T = {
  forest:      'var(--meadow)',
  forestDeep:  'var(--meadow-deep)',
  green:       'var(--meadow)',
  greenDeep:   'var(--meadow-deep)',
  greenSoft:   'var(--meadow-soft)',
  greenBorder: 'var(--meadow-border)',
  mint:        'var(--mint)',
  meadow:      'var(--meadow)',
  textMain:    'var(--ink)',
  textMid:     'var(--ink2, var(--ink))',
  textMuted:   'var(--muted)',
  textLight:   'var(--muted2)',
  border:      'var(--border)',
  borderLight: 'var(--hover)',
  bg:          'var(--surface)',
  bgAlt:       'var(--bg)',
  bgPage:      'var(--bg)',
  greenText:   'var(--meadow-text)',
  greenTextHover: 'var(--meadow-text-hover)',
}

export const DAYS      = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']
export const DAY_SHORT = { Monday:'Mon', Tuesday:'Tue', Wednesday:'Wed', Thursday:'Thu', Friday:'Fri', Saturday:'Sat', Sunday:'Sun' }
export const DAY_ABBR  = { Monday:'MO', Tuesday:'TU', Wednesday:'WE', Thursday:'TH', Friday:'FR', Saturday:'SA', Sunday:'SU' }
export const DAY_COLOR = ['#1E7A4A','#3A9CBA','#5B7FD6','#9060CD','#E11D48','#F59E0B','#6BC78A']

// ─── Helpers ──────────────────────────────────────────────────────────────────
export function parseTimeToMinutes(str = '') {
  const m = str.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i)
  if (!m) return 9999
  let h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  const ampm = (m[3] || '').toUpperCase()
  if (ampm === 'PM' && h !== 12) h += 12
  if (ampm === 'AM' && h === 12) h = 0
  return h * 60 + min
}

export function periodStartMinutes(period = '') {
  return parseTimeToMinutes(period.split(/\s*[–—\-]\s*/)[0] || '')
}

export function formatPeriodCompact(period = '') {
  const parts = period.split(/\s*[–—\-]\s*/)
  if (parts.length < 2) return [period.trim()]
  const start = parts[0].trim(), end = parts[1].trim()
  const startAmpm = start.match(/(AM|PM)$/i)?.[1]?.toUpperCase()
  const endAmpm   = end.match(/(AM|PM)$/i)?.[1]?.toUpperCase()
  const compactStart = (startAmpm && startAmpm === endAmpm) ? start.replace(/\s*(AM|PM)$/i, '') : start
  return [compactStart.trim(), end.trim()]
}

export function getAvatarColor(name = '') {
  const palette = [
    { bg:'var(--meadow-soft)', fg:'var(--meadow)' }, { bg:'rgba(59, 130, 246, 0.1)', fg:'#60A5FA' },
    { bg:'rgba(219, 39, 119, 0.1)', fg:'#DB2777' }, { bg:'color-mix(in srgb, #6D28D9 15%, transparent)', fg:'#7C3AED' },
    { bg:'rgba(245, 158, 11, 0.1)', fg:'#F59E0B' }, { bg:'rgba(225, 29, 72, 0.1)', fg:'#E11D48' },
  ]
  const code = name.split('').reduce((a, c) => a + c.charCodeAt(0), 0)
  return palette[code % palette.length]
}

export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/)
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
  return name.slice(0, 2).toUpperCase() || '?'
}

// ─── Badge ────────────────────────────────────────────────────────────────────
export function Badge({ children, type = 'default', size = 'sm' }) {
  const styles = {
    lec:     { bg:'rgba(37, 99, 235, 0.1)', color:'#60A5FA', border:'#BFDBFE' },
    lab:     { bg:'rgba(217, 119, 6, 0.05)', color:'#F59E0B', border:'rgba(245, 158, 11, 0.25)' },
    room:    { bg: T.greenSoft, color: T.greenText, border: T.greenBorder },
    merged:  { bg:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'var(--meadow-border)' },
    conflict:{ bg:'rgba(239, 68, 68, 0.05)', color:'#EF4444', border:'rgba(220, 38, 38, 0.25)' },
    default: { bg: T.bgAlt, color: T.textMid, border: T.border },
  }
  const s = styles[type] || styles.default
  const pad = size === 'lg' ? '5px 13px' : '3px 9px'
  const fs  = size === 'lg' ? 12.5 : 11
  return (
    <span style={{
      display:'inline-flex', alignItems:'center', gap:4,
      padding:pad, borderRadius:8, fontSize:fs, fontWeight:600,
      background:s.bg, color:s.color, border:`1px solid ${s.border}`,
      whiteSpace:'nowrap', letterSpacing:'0.2px', fontFamily:"'Inter',sans-serif"
    }}>{children}</span>
  )
}

// ─── Skeleton ─────────────────────────────────────────────────────────────────
export function Skel({ w = '100%', h = 14, r = 8 }) {
  return (
    <div style={{
      width:w, height:h, borderRadius:r,
      background:`linear-gradient(90deg,${T.borderLight} 25%,${T.border} 50%,${T.borderLight} 75%)`,
      backgroundSize:'200% 100%', animation:'fsp-shimmer 1.4s infinite', flexShrink:0
    }}/>
  )
}

// ─── Session Detail Modal ─────────────────────────────────────────────────────
export function SessionModal({ event, onClose }) {
  if (!event) return null
  const isMerged    = isMergedEvent?.(event) ?? false
  const timeParts   = formatPeriodCompact(event.period || '')
  const isLab       = event.session?.toLowerCase().includes('lab')
  const classLabel  = [event.program, event.year && `Year ${event.year}`, event.block].filter(Boolean).join(' · ')

  function handleOverlayClick(e) { if (e.target === e.currentTarget) onClose() }

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fsp-modal-overlay" onClick={handleOverlayClick} role="dialog" aria-modal="true">
      <div className="fsp-modal-card" style={{ background: T.bg }}>
        {/* ── Header ── */}
        <div style={{ padding: '24px 24px 20px', borderBottom: `1px solid ${T.borderLight}`, position: 'relative' }}>
          <button onClick={onClose} aria-label="Close" style={{
            position: 'absolute', top: 16, right: 16,
            width: 32, height: 32, borderRadius: 9, cursor: 'pointer',
            background: T.bgAlt, border: `1px solid ${T.border}`, color: T.textMuted,
            display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.15s'
          }}
          onMouseEnter={e => { e.currentTarget.style.background='rgba(239, 68, 68, 0.1)'; e.currentTarget.style.color='#EF4444'; e.currentTarget.style.borderColor='#FCA5A5' }}
          onMouseLeave={e => { e.currentTarget.style.background=T.bgAlt; e.currentTarget.style.color=T.textMuted; e.currentTarget.style.borderColor=T.border }}
          >
            <span style={{ fontSize: 20, lineHeight: 1, userSelect: 'none' }}>×</span>
          </button>

          <div style={{ paddingRight: 40 }}>
            <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <span style={{
                fontFamily: "'Inter',sans-serif", fontSize: 10, fontWeight: 700,
                padding: '4px 10px', borderRadius: 6, textTransform: 'uppercase', letterSpacing: '0.5px',
                background: T.greenSoft, color: T.greenText, border: `1px solid ${T.greenBorder}`,
              }}>
                {isLab ? 'Laboratory' : 'Lecture'}
              </span>
              {event.units != null && (
                 <span style={{
                    fontFamily: "'Inter',sans-serif", fontSize: 10, fontWeight: 700,
                    padding: '4px 10px', borderRadius: 6, textTransform: 'uppercase', letterSpacing: '0.5px',
                    background: T.bgAlt, color: T.textMid, border: `1px solid ${T.border}`,
                 }}>{event.units} Units</span>
              )}
              {isMerged && (
                <span style={{
                  fontFamily: "'Inter',sans-serif", fontSize: 10, fontWeight: 700, padding: '4px 10px', borderRadius: 6,
                  background: 'var(--meadow-soft)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)', display: 'flex', alignItems: 'center', gap: 4
                }}>
                  <img src={iconMerged} alt="Merged" style={{ width:10, height:10 }}/> Merged
                </span>
              )}
              {event.hasConflict && (
                <span style={{
                  fontFamily: "'Inter',sans-serif", fontSize: 10, fontWeight: 700, padding: '4px 10px', borderRadius: 6,
                  background: 'rgba(239, 68, 68, 0.05)', color: '#EF4444', border: '1px solid #FECACA', display: 'flex', alignItems: 'center', gap: 4
                }}>
                  <img src={iconConflict} alt="Conflict" style={{ width:10, height:10 }}/> Conflict
                </span>
              )}
            </div>

            <div style={{ fontFamily: "'Sora',sans-serif", fontSize: 26, fontWeight: 800, color: T.forest, lineHeight: 1.15, marginBottom: 6 }}>
              {event.courseCode || 'Course Code'}
            </div>
            <div style={{ fontFamily: "'Inter',sans-serif", fontSize: 14, color: T.textMuted, fontWeight: 500, lineHeight: 1.4 }}>
              {event.title || 'Course Description'}
            </div>
          </div>
        </div>

        {/* ── Body ── */}
        <div className="fsp-scrollable" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: 12 }}>
            {[
              { label: 'Schedule', value: `${event.day} · ${timeParts.join(' – ')}`, iconSrc: iconClock, bg: 'var(--meadow-soft)', border: 'var(--meadow-soft)' },
              { label: 'Room', value: event.room || 'TBA', iconSrc: isLab ? iconLab : iconRoom, bg: 'var(--meadow-soft)', border: 'var(--meadow-soft)' },
            ].map(({ label, value, iconSrc, bg, border }) => (
              <div key={label} style={{
                padding: '14px', borderRadius: 14, background: T.bgAlt, border: `1px solid ${T.borderLight}`,
                display: 'flex', flexDirection: 'column', gap: 10
              }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 10, background: bg, border: `1px solid ${border}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                }}>
                  <img src={iconSrc} alt={label} style={{ width: 20, height: 20, objectFit: 'contain' }} />
                </div>
                <div>
                  <div style={{ fontFamily: "'Inter',sans-serif", fontSize: 10, fontWeight: 700, color: T.textLight, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 3 }}>{label}</div>
                  <div style={{ fontFamily: "'Inter',sans-serif", fontSize: 13.5, fontWeight: 700, color: T.textMain, lineHeight: 1.3 }}>{value}</div>
                </div>
              </div>
            ))}
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', gap: 14, padding: '14px', borderRadius: 14,
            background: T.bgAlt, border: `1px solid ${T.borderLight}`
          }}>
            <div style={{
              width: 38, height: 38, borderRadius: 10, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-soft)', flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <img src={iconSection} alt="Section" style={{ width: 22, height: 22, objectFit: 'contain' }} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontFamily: "'Inter',sans-serif", fontSize: 10, fontWeight: 700, color: T.textLight, textTransform: 'uppercase', letterSpacing: '.5px', marginBottom: 2 }}>Class / Section</div>
              <div style={{ fontFamily: "'Inter',sans-serif", fontSize: 14, fontWeight: 700, color: T.textMain }}>{classLabel || '—'}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── List View Card ───────────────────────────────────────────────────────────
export function ListCard({ event, index, conflictMap, onClick }) {
  const isMerged    = isMergedEvent?.(event) ?? false
  const hasConflict = conflictMap?.has(event.schedule_id)
  
  const tokens = splitDayTokens(event.day)
  const DAY_TOKENS_REV = { 'M': 'Monday', 'T': 'Tuesday', 'W': 'Wednesday', 'Th': 'Thursday', 'F': 'Friday', 'Sat': 'Saturday', 'Sun': 'Sunday' }
  const firstDay = DAY_TOKENS_REV[tokens[0]] || 'Monday'
  const dayIdx = DAYS.indexOf(firstDay)
  const accentColor = DAY_COLOR[dayIdx] || T.green
  
  const timeParts   = formatPeriodCompact(event.period || '')

  return (
    <div
      className="fsp-list-card fsp-card-clickable"
      role="button" tabIndex={0}
      onClick={() => onClick({ ...event, hasConflict })}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onClick({ ...event, hasConflict })}
      style={{ animation:`fsp-fadeUp 0.24s ease ${index * 0.04}s both` }}
    >
      <div className="fsp-list-rail" style={{
        width:88, flexShrink:0,
        background:`${accentColor}0C`, borderRight:`2px solid ${accentColor}1A`,
        display:'flex', flexDirection:'column', alignItems:'center',
        justifyContent:'center', padding:'14px 8px', gap:4,
      }}>
        <span style={{
          fontFamily:"'Sora',sans-serif", fontSize:9, fontWeight:800,
          letterSpacing:'1.4px', color:accentColor, textTransform:'uppercase'
        }}>
          {DAY_ABBR[event.day] || event.day?.slice(0,2)?.toUpperCase()}
        </span>
        <div style={{ width:24, height:1, background:`${accentColor}35`, margin:'2px 0' }}/>
        <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:2 }}>
          {timeParts.map((t, ti) => (
            <span key={ti} style={{
              fontFamily:"'Inter',sans-serif", fontSize: ti === 0 ? 11.5 : 10.5,
              fontWeight: ti === 0 ? 700 : 500,
              color: ti === 0 ? T.textMain : T.textMuted, lineHeight:1.3, whiteSpace:'nowrap'
            }}>{t}</span>
          ))}
        </div>
      </div>

      <div className="fsp-list-body" style={{ flex:1, minWidth:0, display:'flex', alignItems:'center', gap:12, padding:'13px 18px' }}>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ display:'flex', alignItems:'baseline', gap:8, marginBottom:6 }}>
            <span style={{ fontFamily:"'Sora',sans-serif", fontSize:14.5, fontWeight:800, color:T.greenText, flexShrink:0 }}>
              {event.courseCode}
            </span>
            <span style={{ fontFamily:"'Inter',sans-serif", fontSize:12.5, fontWeight:500, color:T.textMid, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
              {event.title}
            </span>
          </div>
          <div style={{ display:'flex', gap:5, flexWrap:'wrap', alignItems:'center' }}>
            <Badge type={event.session?.toLowerCase().includes('lab') ? 'lab' : 'lec'}>
              {event.session}
            </Badge>
            {(event.program || event.year || event.block) && (
              <Badge>{[event.program, event.year && `Y${event.year}`, event.block].filter(Boolean).join(' ')}</Badge>
            )}
            {event.room && <Badge type="room">
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
              {event.room}
            </Badge>}
            {isMerged    && <Badge type="merged">Merged</Badge>}
            {hasConflict && <Badge type="conflict">Conflict</Badge>}
          </div>
        </div>

        <div style={{ flexShrink:0, display:'flex', flexDirection:'column', alignItems:'center', gap:3 }}>
          {event.units != null && (
            <>
              <div style={{
                fontSize:17, fontWeight:800, color:T.greenText, lineHeight:1,
                background:T.greenSoft, borderRadius:10, padding:'7px 11px',
                border:`1px solid ${T.greenBorder}`, minWidth:36, textAlign:'center',
                fontFamily:"'Sora',sans-serif"
              }}>{event.units}</div>
              <div style={{ fontSize:8.5, fontWeight:700, color:T.textLight, textTransform:'uppercase', letterSpacing:'.5px', fontFamily:"'Inter',sans-serif" }}>units</div>
            </>
          )}
        </div>

        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.textLight} strokeWidth="2" style={{ flexShrink:0 }}>
          <polyline points="9 18 15 12 9 6"/>
        </svg>
      </div>
    </div>
  )
}

// ─── Grid View Card ───────────────────────────────────────────────────────────
export function GridCard({ event, index, conflictMap, onClick }) {
  const isMerged    = isMergedEvent?.(event) ?? false
  const hasConflict = conflictMap?.has(event.schedule_id)
  
  const tokens = splitDayTokens(event.day)
  const DAY_TOKENS_REV = { 'M': 'Monday', 'T': 'Tuesday', 'W': 'Wednesday', 'Th': 'Thursday', 'F': 'Friday', 'Sat': 'Saturday', 'Sun': 'Sunday' }
  const firstDay = DAY_TOKENS_REV[tokens[0]] || 'Monday'
  const dayIdx = DAYS.indexOf(firstDay)
  const accentColor = DAY_COLOR[dayIdx] || T.green
  
  const isLab       = event.session?.toLowerCase().includes('lab')
  const timeParts   = formatPeriodCompact(event.period || '')
  const classTag    = [event.program, event.year && `Y${event.year}`, event.block].filter(Boolean).join(' ')

  const clockIcon = (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
      <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
    </svg>
  )
  const roomIcon = (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>
    </svg>
  )
  const sectionIcon = (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
    </svg>
  )

  return (
    <div
      className="fsp-grid-card fsp-card-clickable"
      role="button" tabIndex={0}
      onClick={() => onClick({ ...event, hasConflict })}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onClick({ ...event, hasConflict })}
      style={{ animation:`fsp-fadeUp 0.28s ease ${index * 0.045}s both` }}
    >
      {/* ── Colored Header Banner ── */}
      <div style={{
        background: `linear-gradient(135deg, ${accentColor} 0%, color-mix(in srgb, ${accentColor} 80%, #ffffff) 100%)`,
        padding: '15px 18px 14px', flexShrink: 0, position: 'relative', overflow: 'hidden'
      }}>
        <div style={{ position:'absolute', inset:0, pointerEvents:'none', backgroundImage:`radial-gradient(circle, rgba(255,255,255,0.14) 1px, transparent 1px)`, backgroundSize:'14px 14px' }}/>
        <div style={{ position:'relative', zIndex:1 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10 }}>
            <span style={{
              fontFamily:"'Sora',sans-serif", fontSize:10, fontWeight:800, letterSpacing:'0.9px',
              textTransform:'uppercase', color:'#fff', background:'rgba(255,255,255,0.20)',
              padding:'3px 10px', borderRadius:99
            }}>
              {DAY_SHORT[event.day] || event.day || '—'}
            </span>
            <span style={{
              fontFamily:"'Inter',sans-serif", fontSize:10, fontWeight:700, padding:'3px 10px', borderRadius:6,
              background: isLab ? 'rgba(180, 120, 20, 0.60)' : 'rgba(59, 130, 246, 0.52)',
              color: isLab ? '#FEF3C7' : '#EFF6FF',
              border: `1px solid ${isLab ? 'rgba(253, 230, 138, 0.48)' : 'rgba(191, 219, 254, 0.45)'}`,
              letterSpacing:'.4px'
            }}>
              {isLab ? 'LAB' : 'LEC'}
            </span>
          </div>
          <div style={{ fontFamily:"'Sora',sans-serif", fontSize:23, fontWeight:800, color:'#fff', lineHeight:1.1, letterSpacing:'-0.3px', marginBottom:4 }}>
            {event.courseCode || '—'}
          </div>
          <div style={{ fontFamily:"'Inter',sans-serif", fontSize:12.5, color:'rgba(255,255,255,0.88)', fontWeight:500, lineHeight:1.35, display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', overflow:'hidden' }}>
            {event.title}
          </div>
        </div>
      </div>

      {/* ── Body ── */}
      <div style={{ padding:'14px 16px 15px', flex:1, display:'flex', flexDirection:'column', gap:12 }}>
        {/* Row 1: Time + Room */}
        <div style={{ display:'grid', gridTemplateColumns:'minmax(0, 1.15fr) minmax(0, 0.85fr)', gap:10, alignItems:'center' }}>
          <div style={{ display:'flex', alignItems:'center', gap:9, minWidth:0 }}>
            <div style={{ width:28, height:28, borderRadius:8, flexShrink:0, background:T.bgAlt, border:`1px solid ${T.borderLight}`, display:'flex', alignItems:'center', justifyContent:'center', color:T.textMuted }}>
              {clockIcon}
            </div>
            <div style={{ minWidth:0, flex:1 }}>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:9, fontWeight:700, color:T.textLight, textTransform:'uppercase', letterSpacing:'.6px', marginBottom:1 }}>TIME</div>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:12.5, fontWeight:700, color:T.textMain, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                {timeParts.join(' – ') || '—'}
              </div>
            </div>
          </div>

          <div style={{ display:'flex', alignItems:'center', gap:9, minWidth:0 }}>
            <div style={{ width:28, height:28, borderRadius:8, flexShrink:0, background:T.bgAlt, border:`1px solid ${T.borderLight}`, display:'flex', alignItems:'center', justifyContent:'center', color:T.textMuted }}>
              {roomIcon}
            </div>
            <div style={{ minWidth:0, flex:1 }}>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:9, fontWeight:700, color:T.textLight, textTransform:'uppercase', letterSpacing:'.6px', marginBottom:1 }}>ROOM</div>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:12.5, fontWeight:700, color:T.textMain, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                {event.room || '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Row 2: Section + Units badge */}
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:10 }}>
          <div style={{ display:'flex', alignItems:'center', gap:9, minWidth:0, flex:1 }}>
            <div style={{ width:28, height:28, borderRadius:8, flexShrink:0, background:T.bgAlt, border:`1px solid ${T.borderLight}`, display:'flex', alignItems:'center', justifyContent:'center', color:T.textMuted }}>
              {sectionIcon}
            </div>
            <div style={{ minWidth:0, flex:1 }}>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:9, fontWeight:700, color:T.textLight, textTransform:'uppercase', letterSpacing:'.6px', marginBottom:1 }}>SECTION</div>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:12.5, fontWeight:700, color:T.textMain, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                {classTag || '—'}
              </div>
            </div>
          </div>

          {event.units != null && (
            <div style={{
              flexShrink:0, fontFamily:"'Sora',sans-serif", fontSize:13.5, fontWeight:800,
              color:accentColor, background:`color-mix(in srgb, ${accentColor} 11%, transparent)`,
              borderRadius:9, padding:'5px 11px',
              border:`1px solid color-mix(in srgb, ${accentColor} 26%, transparent)`
            }}>
              {event.units}<span style={{ fontSize:10, fontWeight:600, color:T.textMuted, marginLeft:2 }}>u</span>
            </div>
          )}
        </div>

        {(isMerged || hasConflict) && (
          <div style={{ display:'flex', gap:5, flexWrap:'wrap', marginTop:2 }}>
            {isMerged    && <Badge type="merged">Merged</Badge>}
            {hasConflict && <Badge type="conflict">Conflict</Badge>}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Weekly Overview ───────────────────────────────
export function WeekHeatmap({ myEvents }) {
  const dayCount = useMemo(() => {
    const map = {}

    DAYS.forEach(d => { 
      map[d] = myEvents.filter(e => splitDayTokens(e.day).includes(DAY_TOKENS[d])).length 
    })
    return map
  }, [myEvents])
  const maxCount = Math.max(...Object.values(dayCount), 1)

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:9 }}>
      {DAYS.map((d, i) => {
        const count     = dayCount[d]
        const intensity = count / maxCount
        const color     = DAY_COLOR[i]
        const hasClass  = count > 0
        return (
          <div key={d} style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ width:28, fontFamily:"'Inter',sans-serif", fontSize:10.5, fontWeight:700, color: hasClass ? T.textMid : T.textLight, textTransform:'uppercase', letterSpacing:'.4px', flexShrink:0, textAlign:'right' }}>
              {d.slice(0,3)}
            </div>
            <div style={{ flex:1, height:7.5, borderRadius:99, background:T.borderLight, overflow:'hidden', position:'relative' }}>
              {hasClass && (
                <div style={{ position:'absolute', left:0, top:0, bottom:0, borderRadius:99, width:`${Math.max(8, intensity * 100)}%`, background:`linear-gradient(90deg, ${color}CC, ${color})`, transition:'width 0.7s cubic-bezier(0.34,1.2,0.64,1)' }}/>
              )}
            </div>
            {hasClass
              ? <span style={{ fontFamily:"'Sora',sans-serif", fontSize:10.5, fontWeight:800, color, minWidth:22, textAlign:'center', flexShrink:0, background:`${color}12`, padding:'1px 6px', borderRadius:99, border:`1px solid ${color}20` }}>{count}</span>
              : <span style={{ fontFamily:"'Inter',sans-serif", fontSize:10.5, color:T.textLight, minWidth:22, textAlign:'center', flexShrink:0 }}>—</span>
            }
          </div>
        )
      })}
    </div>
  )
}

// ─── Timetable View ───────────────────────────────────────────────────────────
export function TimetableView({ events, conflictMap, onSelect }) {
  const timeSlots = useMemo(() => {
    const set = new Set(events.map(e => e.period).filter(Boolean))
    return [...set].sort((a, b) => periodStartMinutes(a) - periodStartMinutes(b))
  }, [events])
  

  const activeDays = useMemo(() => DAYS.filter(d => events.some(e => splitDayTokens(e.day).includes(DAY_TOKENS[d]))), [events])

  const cellMap = useMemo(() => {
    const m = {}
    for (const e of events) {
      const tokens = splitDayTokens(e.day)
      for (const d of DAYS) {
        if (tokens.includes(DAY_TOKENS[d])) {
          const key = `${d}||${e.period}`
          if (!m[key]) m[key] = []
          m[key].push(e)
        }
      }
    }
    return m
  }, [events])

  if (activeDays.length === 0 || timeSlots.length === 0) return null

  const TIME_W  = 72

  return (
    <div style={{ background:T.bg, borderRadius:16, border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 1px 8px rgba(15,23,42,0.06)', animation:'fsp-fadeUp 0.3s ease both' }}>
      <div className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Weekly timetable">
        <div style={{ minWidth: 560 }}>
      <div style={{ display:'flex', borderBottom:`2px solid ${T.border}`, background:T.bgAlt }}>
        <div style={{ width:TIME_W, flexShrink:0, padding:'11px 8px', borderRight:`1px solid ${T.border}`, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={T.textMuted} strokeWidth="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        </div>
        {activeDays.map((d, i) => {
          const color = DAY_COLOR[DAYS.indexOf(d)]
          return (
            <div key={d} style={{ flex:1, padding:'10px 8px', textAlign:'center', borderRight: i < activeDays.length - 1 ? `1px solid ${T.border}` : 'none', borderBottom:`3px solid ${color}` }}>
              <div style={{ fontFamily:"'Sora',sans-serif", fontSize:12, fontWeight:800, color, letterSpacing:'.5px', textTransform:'uppercase' }}>{DAY_SHORT[d]}</div>
              <div style={{ fontFamily:"'Inter',sans-serif", fontSize:10, color:T.textLight, marginTop:2 }}>{events.filter(e => splitDayTokens(e.day).includes(DAY_TOKENS[d])).length} class{events.filter(e => splitDayTokens(e.day).includes(DAY_TOKENS[d])).length !== 1 ? 'es' : ''}</div>
            </div>
          )
        })}
      </div>
      <div style={{ overflowY:'auto', maxHeight:520 }}>
        {timeSlots.map((slot, ri) => (
          <div key={slot} style={{ display:'flex', minHeight:72, borderBottom: ri < timeSlots.length - 1 ? `1px solid ${T.borderLight}` : 'none', background: ri % 2 === 0 ? T.bg : 'var(--bg)' }}>
            <div style={{ width:TIME_W, flexShrink:0, padding:'10px 6px', borderRight:`1px solid ${T.border}`, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:2 }}>
              {formatPeriodCompact(slot).map((t, ti) => (
                <span key={ti} style={{ fontFamily:"'Inter',sans-serif", fontSize: ti === 0 ? 10.5 : 9.5, fontWeight: ti === 0 ? 700 : 500, color: ti === 0 ? T.textMid : T.textMuted, lineHeight:1.3, whiteSpace:'nowrap', textAlign:'center' }}>{t}</span>
              ))}
            </div>
            {activeDays.map((d, di) => {
              const key    = `${d}||${slot}`
              const evts   = cellMap[key] || []
              const color  = DAY_COLOR[DAYS.indexOf(d)]
              return (
                <div key={d} style={{ flex:1, padding:'6px 5px', minWidth:0, borderRight: di < activeDays.length - 1 ? `1px solid ${T.borderLight}` : 'none', display:'flex', flexDirection:'column', gap:4 }}>
                  {evts.map((ev, ei) => {
                    const hasConflict = conflictMap?.has(ev.schedule_id)
                    const isLab = ev.session?.toLowerCase().includes('lab')
                    return (
                      <div key={ei} onClick={() => onSelect({ ...ev, hasConflict })} style={{ flex:1, cursor:'pointer', borderRadius:9, padding:'7px 9px', background:`${color}0F`, border:`1.5px solid ${color}28`, borderLeft:`3px solid ${color}`, transition:'all 0.15s', userSelect:'none', minHeight:56 }} onMouseEnter={e => { e.currentTarget.style.background=`${color}1A`; e.currentTarget.style.transform='scale(1.015)'; e.currentTarget.style.boxShadow=`0 4px 12px ${color}25` }} onMouseLeave={e => { e.currentTarget.style.background=`${color}0F`; e.currentTarget.style.transform='scale(1)'; e.currentTarget.style.boxShadow='none' }}>
                        <div style={{ fontFamily:"'Sora',sans-serif", fontSize:11, fontWeight:800, color, lineHeight:1.2, marginBottom:3 }}>{ev.courseCode}</div>
                        <div style={{ fontFamily:"'Inter',sans-serif", fontSize:9.5, color:T.textMuted, fontWeight:500, lineHeight:1.3, overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical' }}>{ev.title}</div>
                        <div style={{ display:'flex', gap:3, marginTop:5, flexWrap:'wrap', alignItems:'center' }}>
                          <span style={{ fontSize:8.5, fontWeight:700, padding:'1px 5px', borderRadius:4, background: isLab ? 'rgba(217, 119, 6, 0.05)' : 'rgba(37, 99, 235, 0.1)', color: isLab ? '#F59E0B' : '#60A5FA', border: `1px solid ${isLab ? 'rgba(245, 158, 11, 0.25)' : '#BFDBFE'}` }}>{isLab ? 'LAB' : 'LEC'}</span>
                          {ev.room && <span style={{ fontSize:8.5, fontWeight:600, color:T.textMuted }}>{ev.room}</span>}
                          {hasConflict && <span style={{ fontSize:8.5, fontWeight:700, color:'#EF4444', background:'rgba(239, 68, 68, 0.05)', padding:'1px 5px', borderRadius:4, border:'1px solid #FECACA' }}>!</span>}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            })}
          </div>
        ))}
      </div>
        </div>
      </div>
    </div>
  )
}

// ─── Stat Card ────────────────────────────────────────────────────────────────
export function StatCard({ label, value, color, icon, iconSrc, delay = 0 }) {
  return (
    <div className="fsp-stat-card" style={{ animationDelay:`${delay}s` }}>
      <div className="fsp-stat-icon" style={{
        width:40, height:40, borderRadius:11, flexShrink:0,
        background:`color-mix(in srgb, ${color} 11%, transparent)`,
        border:`1px solid color-mix(in srgb, ${color} 22%, transparent)`,
        color, display:'flex', alignItems:'center', justifyContent:'center'
      }}>
        {icon || (iconSrc && <img src={iconSrc} alt={label} style={{ width:22, height:22, objectFit:'contain' }} />)}
      </div>
      <div style={{ minWidth:0 }}>
        <div className="fsp-stat-label" style={{ fontFamily:"'Inter',sans-serif", fontSize:9.5, fontWeight:700, color:T.textMuted, textTransform:'uppercase', letterSpacing:'.7px', marginBottom:3 }}>{label}</div>
        <div className="fsp-stat-val" style={{ fontFamily:"'Sora',sans-serif", fontSize:22, fontWeight:800, color, lineHeight:1.05, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{value}</div>
      </div>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────
