import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { useParams, useNavigate, useLocation } from 'react-router-dom'
import { useScheduleStore } from '../../../store/scheduleStore'
import { useAuth } from '../../../hooks/useAuth'
import {
  coordLoadSchedule, coordSaveScheduleInPlace, coordOverrideSession,
  coordSubmitSchedule, coordUnsubmitSchedule, coordDeleteSchedule, coordGetRooms,
  coordRestoreScheduleVersion, coordGetScheduleVersionDiff,
  coordGetSubmittedSchedule, coordListSchedules, coordCheckTurn,
  coordRenameSchedule, loadSaved, coordGetFaculty, coordGetCourses
} from '../../../services/api'
import { coordGetSettings } from '../../../services/api'
import { buildConflictMap, DAYS, getEventId, getMergedIds, joinAdjacentHalves, svIsOtherDept } from '../../../components/schedule-view/svHelpers'
import { TV, ConflictSummaryBar, Toast, FilterButton, FilterRow, PendingChangesBar, PendingChangesModal, ProgramLegend, ModalOverlay, ModalHeader, InfoBadge } from '../../../components/schedule-view/svPrimitives'
import { useFilters, useDragDrop } from '../../../components/schedule-view/svHooks'
import { FilterModal, FacultyFilterModal, RoomFilterModal, OverrideConfirmModal, DeleteScheduleModal } from '../../../components/schedule-view/FilterModals'
import TimeGrid from '../../../components/schedule-view/TimeGrid'
import SessionModal from '../../../components/schedule-view/SessionModal'
import PolicyComplianceBox from '../../../components/schedule-view/PolicyComplianceBox'
import { auditSchedulePolicy } from '../../../utils/policyAudit'
import VersionHistoryModal from '../../../components/schedule-view/VersionHistoryModal'
import { computeRoomAvailability } from '../../../utils/roomAvailability'
import { exportScheduleToExcel } from '../../../utils/exportScheduleToExcel'
import { exportAvailableRoomsToExcel } from '../../../utils/exportAvailableRoomsToExcel'
import { exportScheduleToPDF } from '../../../utils/exportScheduleToPDF'
import { useTour } from '../../../hooks/useTour.jsx'
import { useUnsavedChangesGuard } from '../../../hooks/useUnsavedChangesGuard' // adjust path to match your project structure
import UnsavedChangesModal from '../../../components/common/UnsavedChangesModal' // adjust path to match your project structure
import scheduleImage from '../../../assets/SCHEDULE.png'

// Special :id value used for the read-only "combined schedule so far" view —
// there's no single schedule doc behind it, just the merged events from
// whichever programs ahead in the queue have already been approved.
export const MASTER_VIEW_ID = 'master'
















export const TOUR_SEEN_KEY = 'coordScheduleView_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}

/* ── Page-scoped styles ────────────────────────────────────────────────────── */
// IMPORTANT: this must upsert (create-or-update), never "insert once and
// skip". A style tag with this id survives client-side route changes for
// the lifetime of the tab, so a guard like `if (!document.getElementById(...))`
// means any CSS added or changed here in a later edit is silently ignored
// for as long as that old tag is still sitting in <head> — the elements
// still get the right classNames, they just render with whatever CSS
// happened to load first (in practice: unstyled block divs stacking
// vertically instead of the intended flex row, and inputs overflowing
// their container uncontained instead of being scrollable/contained).
// Always overwrite textContent so a code change here always takes effect.
{
  let s = document.getElementById('sv-page-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'sv-page-style'
    document.head.appendChild(s)
  }
  s.textContent = `
    @keyframes svSlideIn   { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
    @keyframes svFadeIn    { from{opacity:0} to{opacity:1} }
    @keyframes svSpinAnim  { to{transform:rotate(360deg)} }
    @keyframes spin        { to{transform:rotate(360deg)} }
    @keyframes svPulse     { 0%,100%{opacity:1} 50%{opacity:.35} }
    @keyframes svShimmer   { 0%{background-position:-400px 0} 100%{background-position:400px 0} }

    .sv-day-btn {
      padding:6px 13px; border-radius:20px; font-size:12px; font-weight:500;
      cursor:pointer; border:1px solid var(--border); background: var(--surface); color:var(--muted);
      transition:all .15s; font-family:'Inter',sans-serif; white-space:nowrap;
    }
    .sv-day-btn:hover  { background:var(--hover); color:var(--ink); }
    .sv-day-btn.active {
      background:var(--meadow); color:#fff;
      border-color:transparent; box-shadow:0 2px 8px var(--meadow-border);
    }

    .sv-icon-btn {
      display:inline-flex; align-items:center; justify-content:center;
      width:30px; height:30px; border-radius:8px; border:1px solid var(--border);
      background: var(--surface); color:var(--muted); cursor:pointer; transition:all .15s;
      flex-shrink:0; padding:0;
    }
    .sv-icon-btn:hover:not(:disabled)  { background:var(--meadow-soft); color:var(--meadow); border-color:var(--meadow-border); }
    .sv-icon-btn.active { background:var(--meadow-soft); border-color:var(--mint); color:var(--ink); }

    .sv-search {
      padding:7px 12px 7px 32px; border-radius:20px; border:1px solid var(--border);
      font-size:12.5px; font-family:'Inter',sans-serif; color:var(--ink);
      background: var(--surface); outline:none; width:190px; transition:all .15s;
    }
    .sv-search:focus { border-color:var(--mint); box-shadow:0 0 0 3px rgba(0,0,0,.12); width:220px; }
    .sv-search::placeholder { color:#6B8C7A; }

    .sv-chip {
      padding:3px 10px; border-radius:20px; font-size:11px; cursor:pointer;
      border:1px solid var(--border); background: var(--surface); color:var(--muted); font-weight:400;
      font-family:'Inter',sans-serif; transition:all .15s; white-space:nowrap;
    }
    .sv-chip:hover  { background:var(--hover); color:var(--ink); border-color:var(--meadow-border); }
    .sv-chip.active { border-color:var(--mint); background:var(--meadow-soft); color:var(--ink); font-weight:600; }

    .sv-sched-wrap { position:relative; display:inline-flex; align-items:center; }
    .sv-sched-select {
      appearance:none; -webkit-appearance:none;
      padding:6px 28px 6px 30px; border-radius:9px;
      border:1.5px solid var(--border); font-size:12px;
      font-family:'Inter',sans-serif; color:var(--ink);
      background: var(--surface); cursor:pointer; outline:none;
      font-weight:500; transition:border-color .15s, box-shadow .15s;
      min-width:140px; max-width:210px;
    }
    .sv-sched-select:hover  { border-color:var(--meadow-border); }
    .sv-sched-select:focus  { border-color:var(--mint); box-shadow:0 0 0 3px rgba(0,0,0,.12); }
    .sv-sched-select:disabled { opacity:.6; cursor:default; }

    .sv-save-btn {
      display:inline-flex; align-items:center; gap:5px;
      padding:6px 10px; border-radius:9px; border:1.5px solid var(--border);
      background: var(--surface); color:var(--ink); font-size:12px; font-weight:600;
      font-family:'Inter',sans-serif; cursor:pointer; transition:all .2s;
      white-space:nowrap; flex-shrink:0;
    }
    .sv-save-btn:hover:not(:disabled) { background:var(--meadow-soft); border-color:var(--mint); }
    .sv-save-btn:disabled { opacity:.65; cursor:default; }
    .sv-save-btn.saved  { background:var(--meadow-soft); border-color:var(--mint); color:var(--meadow); }
    .sv-save-btn.failed { background:#fff8f8; border-color:#fca5a5; color:#dc2626; }
    .sv-save-btn.unsaved { background:#fffbeb; border-color:#fde68a; color:#d97706; }

    .sv-view-group { display:flex; border:1px solid var(--border); border-radius:8px; overflow:hidden; background: var(--surface); }
    .sv-view-btn {
      display:flex; align-items:center; gap:5px; padding:5px 11px;
      font-size:11.5px; font-family:'Inter',sans-serif;
      border:none; cursor:pointer; transition:all .15s; white-space:nowrap;
    }
    .sv-view-btn.active { background:var(--meadow-soft); color:var(--ink); font-weight:700; }
    .sv-view-btn:not(.active) { background:transparent; color:var(--muted); font-weight:400; }
    .sv-view-btn:not(.active):hover { background:var(--hover); color:var(--ink); }

    /* Header toolbar — back/name/status on the left, schedule actions
       (Approved So Far / Save / History / Export) pinned to the right via
       space-between. No overflow clipping here: an overflow value other
       than visible on this row would clip the Export dropdown's menu
       (it's an absolutely-positioned child that opens below the row's own
       height), so this row wraps to a second line instead of scrolling
       if it ever gets too narrow to fit on one. */
    .sv-header-row {
      display:flex; align-items:center; justify-content:space-between;
      gap:10px; flex-wrap:wrap; row-gap:8px; margin-bottom:12px;
    }
    .sv-header-cluster { display:flex; align-items:center; gap:10px; flex-shrink:0; white-space:nowrap; }
    .sv-header-sep { width:1px; align-self:stretch; background:var(--border); flex-shrink:0; margin:2px 0; }

    .sv-shimmer {
      background: linear-gradient(90deg,var(--hover) 25%,var(--border) 50%,var(--hover) 75%);
      background-size: 400px 100%;
      animation: svShimmer 1.2s ease-in-out infinite;
      border-radius:6px;
    }

    .sv-stats-row {
      display:flex; background: var(--surface); border:1px solid var(--border);
      border-radius:10px; overflow:hidden;
      box-shadow:0 1px 4px rgba(0,0,0,.06);
      margin-bottom:14px;
    }
    .sv-stat-cell {
      flex:1; padding:9px 14px; min-width:0;
      border-right:1px solid var(--border);
      display:flex; flex-direction:column; gap:1px;
    }
    .sv-stat-cell:last-child { border-right:none; }

    .sv-save-status-saved { background:var(--meadow-soft); border-color:var(--mint); }
    .sv-save-status-saving { background:#fffbeb; border-color:#fde68a; }
    .sv-save-status-unsaved { background:#fef2f2; border-color:#fecaca; }
    .sv-save-status-ready { background:var(--surface); border-color:var(--border); }
    
    /* Smart save button styles */
    .sv-smart-save-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 9px;
      border: 1.5px solid;
      font-family: 'Inter', sans-serif;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: all .2s;
      white-space: nowrap;
      flex-shrink: 0;
      min-width: auto;
    }
    .sv-smart-save-btn:disabled {
      opacity: .65;
      cursor: default;
    }
    .sv-smart-save-btn.sv-save-status-saved {
      background: var(--meadow-soft);
      border-color: var(--mint);
      color: var(--meadow);
    }
    .sv-smart-save-btn.sv-save-status-saving {
      background: #fffbeb;
      border-color: #fde68a;
      color: #d97706;
    }
    .sv-smart-save-btn.sv-save-status-unsaved {
      background: #fef2f2;
      border-color: #fecaca;
      color: #dc2626;
    }
    .sv-smart-save-btn.sv-save-status-ready {
      background: var(--surface);
      border-color: #d1d5db;
      color: var(--muted);
    }
    .sv-smart-save-btn:hover:not(:disabled) {
      transform: translateY(-1px);
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
    }
    .sv-smart-save-icon {
      flex-shrink: 0;
      display: flex;
      align-items: center;
    }
    .sv-smart-save-text {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
    }
    .sv-smart-save-label {
      font-weight: 600;
      line-height: 1;
    }
    .sv-smart-save-subtitle {
      font-size: 10px;
      opacity: 0.7;
      font-weight: 500;
      line-height: 1;
    }
    
    /* Version History Modal */
    .sv-version-modal {
      position: fixed;
      inset: 0;
      background: rgba(0,0,0,0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      animation: svFadeIn 0.2s ease;
    }
    .sv-version-content {
      background: white;
      border-radius: 12px;
      width: 90%;
      max-width: 400px;
      max-height: 80vh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 20px 40px rgba(0,0,0,0.2);
      animation: svSlideIn 0.25s ease;
    }
    .sv-version-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 20px;
      border-bottom: 1px solid #e5e7eb;
    }
    .sv-version-header h3 {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      color: var(--ink);
    }
    .sv-version-close {
      background: none;
      border: none;
      font-size: 24px;
      cursor: pointer;
      color: #6b7280;
      padding: 4px;
      line-height: 1;
    }
    .sv-version-close:hover {
      color: var(--ink);
    }
    .sv-version-list {
      overflow-y: auto;
      flex: 1;
      padding: 8px 20px 20px;
    }
    .sv-version-item {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 12px 0;
      border-bottom: 1px solid #f3f4f6;
    }
    .sv-version-item:last-child {
      border-bottom: none;
    }
    .sv-version-item.current {
      background: rgba(34, 197, 94, 0.05);
      margin: 0 -20px 8px;
      padding: 12px 20px;
      border-radius: 8px;
      border-bottom: 1px solid var(--meadow-border);
    }
    .sv-version-badge {
      background: #f3f4f6;
      color: #6b7280;
      padding: 4px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      font-family: monospace;
      flex-shrink: 0;
    }
    .sv-version-item.current .sv-version-badge {
      background: var(--meadow);
      color: white;
    }
    .sv-version-details {
      flex: 1;
      min-width: 0;
    }
    .sv-version-label {
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
    }
    .sv-version-meta {
      font-size: 11px;
      color: #6b7280;
      margin-top: 2px;
    }

    @media (max-width: 767px) {
      .sv-header-cluster {
        flex-wrap: wrap;
        white-space: normal;
        max-width: 100%;
      }
      .sv-stats-row {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        margin-bottom: 10px;
      }
      .sv-stat-cell {
        padding: 6px 6px;
        border-bottom: none;
      }
      .sv-stat-cell:nth-child(4n) {
        border-right: none;
      }
      .sv-stat-cell:nth-child(-n+4) {
        border-bottom: 1px solid var(--border);
      }
      .sv-stat-label {
        font-size: 8px !important;
        letter-spacing: 0.2px !important;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sv-stat-val {
        font-size: 14.5px !important;
      }
      .sv-stat-sub {
        display: none !important;
      }
      .sv-day-btn {
        padding: 4px 10px;
        font-size: 11.5px;
      }
      .sv-save-btn,
      .sv-smart-save-btn {
        padding: 5px 8px;
        font-size: 11.5px;
      }
      .sv-search,
      .sv-search:focus {
        width: 100%;
        min-width: 0;
      }
      .sv-sched-wrap {
        width: 100%;
        max-width: 100%;
        min-width: 0;
        flex: 1 1 100%;
      }
      .sv-sched-select {
        width: 100%;
        max-width: 100%;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #tour-sv-days {
        overflow-x: auto;
        flex-wrap: nowrap !important;
        max-width: 100%;
        padding-bottom: 4px;
        -webkit-overflow-scrolling: touch;
      }
    }
  `
}

/* ── Inline spinner ──────────────────────────────────────────────────────── */
export function Spinner({ full = false }) {
  const svg = (
    <svg
      width={full ? 30 : 14} height={full ? 30 : 14}
      viewBox="0 0 24 24" fill="none"
      stroke={full ? 'var(--meadow)' : TV.deep} strokeWidth="2.2"
      style={{ animation: 'svSpinAnim .75s linear infinite', flexShrink: 0 }}
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
    </svg>
  )
  if (!full) return svg
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:'100%', minHeight:300, gap:12 }}>
      {svg}
      <span style={{ fontSize:13, color:'var(--muted2)', fontFamily:'Inter,sans-serif' }}>Loading schedule…</span>
    </div>
  )
}

/* ── Empty state ─────────────────────────────────────────────────────────── */
// Locate-on-grid highlight: scroll the card into view, then pulse an amber ring on it.
export function flashCard(el) {
  el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" })
  try {
    el.animate([
      { boxShadow: "0 0 0 0 rgba(245,158,11,0)", zIndex: 60 },
      { boxShadow: "0 0 0 4px #F59E0B, 0 0 22px 8px rgba(245,158,11,.55)", zIndex: 60, offset: 0.35 },
      { boxShadow: "0 0 0 0 rgba(245,158,11,0)", zIndex: 60 },
    ], { duration: 900, iterations: 3, easing: "ease-in-out" })
  } catch { /* Web Animations unsupported: scroll only */ }
}

export function EmptyState({ hasFilters, onClear }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:280, gap:12 }}>
      <div style={{ display:'flex', alignItems:'center', justifyContent:'center', marginBottom: 8 }}>
        <img src={scheduleImage} alt="Empty Sessions" style={{ width: 80, height: 'auto', opacity: 0.9 }} />
      </div>
      <div style={{ textAlign:'center' }}>
        <p style={{ fontSize:13.5, fontWeight:600, color:TV.text, marginBottom:4 }}>No sessions found</p>
        <p style={{ fontSize:12, color:'var(--muted2)' }}>
          {hasFilters ? 'Try adjusting your filters.' : 'No events scheduled for this day.'}
        </p>
      </div>
      {hasFilters && (
        <button onClick={onClear} style={{ padding:'7px 16px', fontSize:12, fontWeight:600, borderRadius:8, border:`1px solid ${TV.border}`, background: 'var(--surface)', color:TV.deep, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
          Clear Filters
        </button>
      )}
    </div>
  )
}

/* ── Stats row ───────────────────────────────────────────────────────────── */
export function StatsRow({ items }) {
  return (
    <div className="sv-stats-row">
      {items.map(s => (
        <div key={s.label} className="sv-stat-cell">
          <span className="sv-stat-label" style={{ fontSize:9, fontWeight:700, color:'var(--muted2)', textTransform:'uppercase', letterSpacing:'.8px', whiteSpace:'nowrap' }}>
            {s.label}
          </span>
          <div style={{ display:'flex', alignItems:'baseline', gap:4 }}>
            <span className="sv-stat-val" style={{ fontSize:19, fontWeight:800, color:s.accent || TV.deep, lineHeight:1.15 }}>
              {s.value}
            </span>
            {s.sub && (
              <span className="sv-stat-sub" style={{ fontSize:9.5, color:'var(--muted2)', whiteSpace:'nowrap' }}>{s.sub}</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/* ── Smart save component with integrated status ──────────────────────────── */
export function SmartSaveButton({ 
  state, 
  onClick, 
  hasUnsavedChanges, 
  scheduleMeta, 
  activeName,
  className = ""
}) {
  const getContent = () => {
    switch (state) {
      case 'saving':
        return {
          icon: <Spinner />,
          label: 'Saving…',
          subtitle: null,
          bgClass: 'sv-save-status-saving',
          disabled: true
        }
      case 'saved':
        if (!hasUnsavedChanges) {
          const lastSaved = scheduleMeta?.savedAt
          const timeAgo = lastSaved ? formatTimeAgo(lastSaved) : null
          return {
            icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
            label: 'Saved',
            subtitle: timeAgo || null,
            bgClass: 'sv-save-status-saved',
            disabled: false
          }
        }
        // Fall through to unsaved if there are changes
      case 'idle':
      default:
        if (hasUnsavedChanges) {
          return {
            icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>,
            label: 'Save Changes',
            subtitle: 'Click to save',
            bgClass: 'sv-save-status-unsaved',
            disabled: false
          }
        } else {
          // If we're viewing a restored preview, the doc's `version` field is
          // stale (it still reflects the pre-restore save) — show the
          // version that's actually loaded instead.
          const version = scheduleMeta?.restoredFromVersion ?? scheduleMeta?.version
          const lastSaved = scheduleMeta?.restoredAt ?? scheduleMeta?.savedAt
          const timeAgo = lastSaved ? formatTimeAgo(lastSaved) : null
          const sub = [version > 1 ? `v${version}` : null, timeAgo].filter(Boolean).join(' · ')
          return {
            icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>,
            label: 'Save',
            subtitle: sub || null,
            bgClass: 'sv-save-status-ready',
            disabled: false
          }
        }
    }
  }

  const { icon, label, subtitle, bgClass, disabled } = getContent()

  return (
    <button
      className={`sv-smart-save-btn ${bgClass} ${className}`}
      onClick={onClick}
      disabled={disabled}
      title={hasUnsavedChanges ? 'You have unsaved changes' : 'Save schedule'}
    >
      <div className="sv-smart-save-icon">{icon}</div>
      <div className="sv-smart-save-text">
        <div className="sv-smart-save-label">{label}</div>
        {subtitle && <div className="sv-smart-save-subtitle">{subtitle}</div>}
      </div>
    </button>
  )
}

/* ── Version History Component ──────────────────────────────────────────── */
export function VersionHistory({ versionHistory, currentVersion, onClose }) {
  if (!versionHistory || versionHistory.length === 0) {
    return (
      <div className="sv-version-modal">
        <div className="sv-version-content">
          <div className="sv-version-header">
            <h3>Version History</h3>
            <button onClick={onClose} className="sv-version-close">×</button>
          </div>
          <div style={{ padding: '20px', textAlign: 'center', color: TV.muted }}>
            No previous versions found
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="sv-version-modal" onClick={onClose}>
      <div className="sv-version-content" onClick={e => e.stopPropagation()}>
        <div className="sv-version-header">
          <h3>Version History</h3>
          <button onClick={onClose} className="sv-version-close">×</button>
        </div>
        <div className="sv-version-list">
          {/* Current version */}
          <div className="sv-version-item current">
            <div className="sv-version-badge">v{currentVersion}</div>
            <div className="sv-version-details">
              <div className="sv-version-label">Current Version</div>
              <div className="sv-version-meta">Active • In memory</div>
            </div>
          </div>
          
          {/* Previous versions */}
          {versionHistory.map((version, index) => (
            <div key={index} className="sv-version-item">
              <div className="sv-version-badge">v{version.version}</div>
              <div className="sv-version-details">
                <div className="sv-version-label">
                  Saved {formatTimeAgo(version.savedAt)}
                </div>
                <div className="sv-version-meta">
                  {parseBackendDate(version.savedAt)?.toLocaleString('en-PH', { timeZone:'Asia/Manila', month:'short', day:'numeric', year:'numeric', hour:'numeric', minute:'2-digit', hour12:true })}
                  {version.eventCount ? ` · ${version.eventCount} events` : ''}
                  {version.user ? ` · ${version.user}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
// Backend timestamps are meant to be UTC ISO strings, but a naive string with
// no trailing "Z" or "+HH:MM" offset (e.g. "2026-08-28T14:30:00", or a
// Firestore-style "2026-08-28 14:30:00") gets parsed as LOCAL browser time by
// `new Date()`, not UTC. In Manila (UTC+8) that silently shifts every elapsed-
// time calculation by 8 hours — "Saved 2m ago" can render as "Saved 8h ago"
// or even show a negative/near-zero diff right after saving. Force UTC
// whenever the string has no explicit offset so the math is always right,
// then let toLocaleString below handle the Asia/Manila *display* separately.
export function parseBackendDate(dateInput) {
  if (!dateInput) return null
  if (dateInput instanceof Date) return dateInput
  if (typeof dateInput !== 'string') return new Date(dateInput)
  const hasOffset = /Z$|[+-]\d{2}:?\d{2}$/.test(dateInput)
  const normalized = hasOffset ? dateInput : `${dateInput.replace(' ', 'T')}Z`
  return new Date(normalized)
}

export function formatTimeAgo(dateInput) {
  if (!dateInput) return null
  const date = parseBackendDate(dateInput)
  if (!date || isNaN(date.getTime())) return null
  const diff = Date.now() - date.getTime()
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(diff / (1000 * 60))
  const hours   = Math.floor(diff / (1000 * 60 * 60))
  const days    = Math.floor(diff / (1000 * 60 * 60 * 24))

  if (seconds < 10) return 'just now'
  if (seconds < 60) return `${seconds}s ago`
  if (minutes === 1) return '1 min ago'
  if (minutes < 60) return `${minutes}m ago`
  if (hours === 1)  return '1 hr ago'
  if (hours < 24)   return `${hours}h ago`
  if (days === 1)   return '1 day ago'
  if (days < 7)     return `${days}d ago`
  return date.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' })
}

/* ── Export menu button — one button, choice of what to export ─────────────── */
export function ExportMenuButton({ onExportSchedule, onExportRooms, onExportSchedulePdf, disabled }) {
  const [open, setOpen] = useState(false)
  const itemStyle = {
    display: 'flex', alignItems: 'center', gap: 8, width: '100%',
    padding: '9px 14px', fontSize: 12.5, fontWeight: 600, color: 'var(--ink)',
    background: 'var(--surface)', border: 'none', cursor: 'pointer',
    fontFamily: 'Inter, sans-serif', textAlign: 'left',
    borderRadius: 0, outline: 'none', boxShadow: 'none', appearance: 'none', WebkitAppearance: 'none',
  }
  return (
    <div style={{ position: 'relative', flexShrink: 0 }}>
      <button
        className="sv-save-btn"
        onClick={() => setOpen(o => !o)}
        disabled={disabled}
        title="Export"
      >
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
          <polyline points="7 10 12 15 17 10"/>
          <line x1="12" y1="15" x2="12" y2="3"/>
        </svg>
        Export
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
          style={{ marginLeft: 1, transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </button>
      {open && (
        <>
          {/* Click-outside catcher */}
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 998 }} />
          <div style={{
            position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 999,
            background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10,
            boxShadow: '0 12px 32px rgba(0,0,0,.16)', minWidth: 210, overflow: 'hidden',
          }}>
            <button
              onClick={() => { setOpen(false); onExportSchedule() }}
              style={{ ...itemStyle, borderBottom: '1px solid var(--border)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--meadow-soft)'}
              onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              Schedule (.xlsx)
            </button>
            <button
              onClick={() => { setOpen(false); onExportSchedulePdf() }}
              style={{ ...itemStyle, borderBottom: '1px solid var(--border)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--meadow-soft)'}
              onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/>
                <line x1="9" y1="15" x2="15" y2="15"/><line x1="9" y1="11" x2="15" y2="11"/>
              </svg>
              Schedule (.pdf)
            </button>
            <button
              onClick={() => { setOpen(false); onExportRooms() }}
              style={itemStyle}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--meadow-soft)'}
              onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/>
                <path d="M9 9v.01"/><path d="M9 12v.01"/><path d="M9 15v.01"/><path d="M9 18v.01"/>
              </svg>
              Available Rooms (.xlsx)
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// True when a session has no instructor yet (blank or TBA)
export const svIsTBA = ev => !ev.faculty || ev.faculty === 'TBA'

/* ════════════════════════════════════════════════════════════════════════════
   Main page
   ════════════════════════════════════════════════════════════════════════════ */
