import { useEffect, useRef, useState, useMemo, useCallback } from 'react'
import { getRooms, saveRooms, getCourses, bulkSetPreferredRooms } from '../../../services/api'
import { useTour } from '../../../hooks/useTour.jsx'
import { useUnsavedChangesGuard } from '../../../hooks/useUnsavedChangesGuard'
import UnsavedChangesModal from '../../../components/common/UnsavedChangesModal'
import ReadinessInfoBadge from '../../../components/common/ReadinessInfoBadge'
import {
  computeRoomSummary,
  computeSelectionWarnings,
  RoomAssignCardMeta,
  RoomUsageChipBadge,
  RoomUsageStatusPill,
} from '../../../components/common/RoomUsageWidgets'
import iconLab from '../../../assets/LABROOM.png'
import iconLec from '../../../assets/LECROOM.png'
import iconAssign from '../../../assets/ASSIGMENT.png'

export const isDark = document.documentElement.getAttribute('data-mode') === 'dark';





export const TOUR_SEEN_KEY = 'adminRooms_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}





/* ── Design tokens (Unified) ── */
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

/* ─── Styles ─────────────────────────────────────────────────────────────── */
if (!document.getElementById('rooms-page-style')) {
  const s = document.createElement('style')
  s.id = 'rooms-page-style'
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');

    @keyframes fadeIn { from{opacity:0} to{opacity:1} }
    @keyframes slideUp { from{opacity:0;transform:translateY(15px) scale(0.98)} to{opacity:1;transform:translateY(0) scale(1)} }
    @keyframes spin-r { to{transform:rotate(360deg)} }
    @keyframes cpToastIn { from{opacity:0;transform:scale(.96) translateY(12px)} to{opacity:1;transform:scale(1) translateY(0)} }
    @keyframes rmShimmer { 0% { background-position: -400px 0 } 100% { background-position:  400px 0 } }

    .rm-skeleton {
      background: linear-gradient(90deg, ${G.hover} 25%, ${G.borderLight} 50%, ${G.hover} 75%);
      background-size: 800px 100%;
      animation: rmShimmer 1.4s ease-in-out infinite;
      border-radius: 6px;
    }

    /* Toasts */
    .cp-toast-wrap { position:fixed;bottom:20px;left:50%;z-index:9999;display:flex;flex-direction:column;gap:8px;align-items:center;pointer-events:none;transform:translateX(-50%); }
    .cp-toast { display:flex;align-items:center;gap:8px;padding:12px 20px;border-radius:12px;font-family:'Inter',sans-serif;font-size:13px;font-weight:600;animation:cpToastIn .2s cubic-bezier(.4,0,.2,1);white-space:nowrap;pointer-events:auto; box-shadow: 0 8px 24px rgba(0,0,0,0.15); }
    .cp-toast.success { background:${G.meadow};color:#fff;border:1px solid ${G.meadowDeep}; }
    .cp-toast.error   { background: var(--surface);color:#DC2626;border:1px solid #FECACA; }
    .cp-toast.info    { background: var(--surface);color: var(--meadow-text);border:1px solid ${G.meadowBorder}; }

    /* Compact Layout Cards */
    .room-card { background: var(--surface); border-radius: 12px; border: 1px solid ${G.border}; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.04); display: flex; flex-direction: column; }
    .room-card-head { display: flex; align-items: center; gap: 14px; padding: 16px 20px; border-bottom: 1px solid ${G.border}; background: ${G.surface}; flex-wrap: wrap; }

    /* Ultra-Compact Draggable Chips (Updated to Green) */
    .chip-container { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .room-chip { 
      display: inline-flex; align-items: center; gap: 6px; 
      padding: 5px 8px 5px 10px; border-radius: 8px; 
      border: 1px solid ${G.meadowBorder}; background: ${G.meadowSoft}; 
      font-size: 12.5px; font-weight: 700; color: var(--meadow-text);
      cursor: grab; transition: all 0.15s; box-shadow: 0 1px 3px rgba(0,0,0,0.05);
    }
    .room-chip:hover { border-color: var(--meadow-text-hover); box-shadow: 0 3px 8px rgba(0,0,0,0.15); transform: translateY(-1px); }
    .room-chip:active { cursor: grabbing; transform: scale(0.98); }
    .room-chip.drag-over { border-color: var(--meadow-text); background: ${G.meadowBorder}; transform: scale(1.02); }
    
    .room-chip-idx { font-size: 10px; font-weight: 800; color: #fff; background: ${G.meadow}; padding: 2px 6px; border-radius: 4px; }
    
    .chip-del { display: flex; align-items: center; justify-content: center; width: 20px; height: 20px; border-radius: 5px; color: ${'var(--meadow-text-hover)'}; cursor: pointer; transition: all 0.1s; }
    .chip-del:hover { background: var(--surface); color: #DC2626; }

    /* Inline Add Input */
    .inline-add-wrap { display: inline-flex; align-items: center; gap: 8px; }
    .inline-add-input { 
      padding: 7px 12px; border-radius: 8px; border: 1px dashed ${G.border}; 
      font-family: 'Inter', sans-serif; font-size: 12px; color: ${G.ink}; 
      background: transparent; outline: none; transition: all 0.15s; width: 160px;
    }
    .inline-add-input:focus { border-color: var(--meadow-text-hover); border-style: solid; box-shadow: 0 0 0 2px rgba(0,0,0,0.1); background: var(--surface); }

    /* Buttons */
    .btn-outline { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; border: 1px solid ${G.border}; font-family: 'Inter', sans-serif; font-size: 12px; font-weight: 600; cursor: pointer; background: var(--surface); color: ${G.muted}; transition: all 0.13s; flex-shrink: 0; }
    .btn-outline:hover:not(:disabled) { background: ${G.hover}; color: ${G.ink}; border-color: ${G.meadowBorder}; }
    .btn-outline:disabled { opacity: .6; cursor: default; }

    /* Solid Green Primary Button (Fixed Hover) */
    .btn-primary { display: inline-flex; align-items: center; gap: 6px; padding: 7px 16px; border-radius: 8px; border: none; font-family: 'Inter',sans-serif; font-size: 12px; font-weight: 600; cursor: pointer; transition: all .15s; background: ${G.meadow}; color: #fff; box-shadow: 0 3px 10px rgba(0,0,0,0.25); }
    .btn-primary:hover:not(:disabled) { background: ${G.meadowDeep}; box-shadow: 0 5px 15px rgba(0,0,0,0.35); transform: translateY(-1px); }
    .btn-primary.saved { background: ${G.inkMid}; box-shadow: none; }
    .btn-primary:disabled { opacity: .6; cursor: default; }

    /* Compact Data Table */
    .cp-search { flex: 1; padding: 8px 14px 8px 36px; border-radius: 8px; border: 1px solid ${G.border}; font-family: 'Inter', sans-serif; font-size: 13px; color: ${G.ink}; background: var(--surface); outline: none; transition: all 0.15s; box-shadow: 0 1px 3px rgba(0,0,0,0.02); }
    .cp-search:focus { border-color: var(--meadow-text-hover); box-shadow: 0 0 0 2px rgba(0,0,0,0.1); }

    /* Compact single-row filter select */
    .cp-select { appearance: none; -webkit-appearance: none; padding: 8px 30px 8px 12px; border-radius: 8px; border: 1px solid ${G.border}; font-family: 'Inter', sans-serif; font-size: 12.5px; font-weight: 600; color: ${G.ink}; background: var(--surface); outline: none; cursor: pointer; transition: all 0.15s; box-shadow: 0 1px 3px rgba(0,0,0,0.02);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%236B8C7A' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
      background-repeat: no-repeat; background-position: right 8px center; background-size: 14px;
    }
    .cp-select:focus { border-color: var(--meadow-text-hover); box-shadow: 0 0 0 2px rgba(0,0,0,0.1); }
    .cp-select.active { border-color: ${G.meadowBorder}; background-color: ${G.meadowSoft}; color: var(--meadow-text); }
    
    .cp-tr-hover:hover td { background: ${G.hover}; }

    /* Tab Styles */
    .room-tabs { display: flex; gap: 4px; background: ${G.hover}; padding: 4px; border-radius: 9px; border: 1px solid ${G.border}; width: fit-content; }
    .room-tab { padding: 5px 14px; border-radius: 7px; font-size: 12px; font-weight: 600; cursor: pointer; transition: all 0.15s; border: none; background: transparent; color: ${G.muted}; font-family: 'Inter', sans-serif; }
    .room-tab.active { background: var(--surface); color: ${G.ink}; box-shadow: 0 2px 4px rgba(0,0,0,0.05); }

    /* Modal Styles */
    .rm-modal-overlay { position: fixed; inset: 0; background: var(--backdrop); backdrop-filter: blur(4px); z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 20px; animation: fadeIn 0.2s ease-out; }
    .rm-modal-box { background: var(--surface); border-radius: 16px; width: 100%; max-width: 540px; box-shadow: 0 24px 48px rgba(0,0,0,0.25); overflow: hidden; display: flex; flex-direction: column; max-height: 85vh; animation: slideUp 0.3s cubic-bezier(0.16, 1, 0.3, 1); }
    .rm-modal-head { padding: 20px 24px; border-bottom: 1px solid ${G.border}; display: flex; align-items: center; justify-content: space-between; background: var(--surface); }
    .rm-modal-body { padding: 24px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 24px; background: ${G.bg}; }
    .rm-modal-foot, .rm-modal-footer { padding: 14px 20px; border-top: 1px solid ${G.border}; display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 10px; background: var(--surface); flex-shrink: 0; }

    /* Modal Close Button (Adapted from block config modal for consistency) */
    .modal-close-btn { 
      display: inline-flex; align-items: center; justify-content: center; 
      width: 32px; height: 32px; border-radius: 8px; 
      border: 1.5px solid ${G.meadowBorder}; cursor: pointer; 
      background: ${G.meadowSoft}; color: var(--meadow-text); transition: all 0.2s; flex-shrink: 0; 
      padding: 0; 
    }
    .modal-close-btn:hover { background: #FFE8E8; border-color: #FECACA; color: #DC2626; }

    /* Modal Selectable Cards (Upgraded UI) */
    .modal-room-card { display: flex; align-items: center; justify-content: space-between; padding: 12px 16px; background: var(--surface); border: 1.5px solid ${G.border}; border-radius: 10px; cursor: pointer; transition: all 0.15s; color: ${G.ink}; box-shadow: 0 1px 2px rgba(0,0,0,0.02); }
    .modal-room-card:hover { border-color: ${G.meadowBorder}; background: ${G.surface}; transform: translateY(-1px); box-shadow: 0 4px 8px rgba(0,0,0,0.08); }
    .modal-room-card.selected { border-color: var(--meadow-text-hover); background: ${G.meadowSoft}; color: var(--meadow-text); box-shadow: 0 2px 8px rgba(0,0,0,0.15); }
    .modal-room-card-inner { display: flex; align-items: center; gap: 12px; }

    /* Green Room Pills for Table */
    .assign-trigger { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 7px; font-size: 11.5px; font-weight: 600; background: var(--surface); color: var(--meadow-text); border: 1px dashed ${'var(--meadow-text-hover)'}; cursor: pointer; transition: all 0.15s; }
    .assign-trigger:hover { background: ${G.meadowSoft}; border-style: solid; }
    
    .assigned-pill { display: inline-flex; align-items: center; gap: 5px; padding: 4px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; background: ${G.meadowSoft}; color: var(--meadow-text); border: 1px solid ${G.meadowBorder}; }

    @media (max-width: 767px) {
      .room-card-head { padding: 14px; gap: 10px; }
      .inline-add-wrap { display: flex; width: 100%; }
      .inline-add-input { flex: 1; width: auto; min-width: 0; }
      .rm-modal-overlay { padding: 10px; }
      .rm-modal-box { max-height: 92dvh; border-radius: 14px; }
      .rm-modal-head, .rm-modal-body, .rm-modal-foot { padding: 14px 16px; }
    }
  `
  document.head.appendChild(s)
}

/* ── Shared Helpers ──────────────────────────────────────────────────────────── */

export function Skel({ w = '100%', h = 14, r = 6, style = {} }) {
  return <div className="rm-skeleton" style={{ width: w, height: h, borderRadius: r, flexShrink: 0, ...style }} />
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
      width: 18, height: 18, borderRadius: 5, flexShrink: 0,
      border: `1.5px solid ${active ? G.meadow : G.muted2}`,
      background: active ? G.meadow : 'var(--surface)',
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      transition: 'all 0.15s', cursor: 'pointer',
    }}>
      {indeterminate && !checked && <svg width="10" height="2" viewBox="0 0 8 2" fill="none"><rect width="8" height="2" rx="1" fill="#fff"/></svg>}
      {checked && <svg width="12" height="10" viewBox="0 0 10 8" fill="none"><polyline points="1.5,4 4,6.5 8.5,1.5" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
    </span>
  )
}

/* ── Upgraded Modal Component ──────────────────────────────────────────────── */

export function RoomAssignModal({
  isOpen,
  onClose,
  onSave,
  title,
  initialRooms = { lec: [], lab: [] },
  lectureRooms = [],
  labRooms = [],
  course,
  isBulk,
  roomUsage = null,
  semFilter = 'All',
  currentProgram = null,
}) {
  const [selectedLec, setSelectedLec] = useState([...(initialRooms.lec || [])])
  const [selectedLab, setSelectedLab] = useState([...(initialRooms.lab || [])])
  const [showOverrideInLec, setShowOverrideInLec] = useState(false)
  const [showOverrideInLab, setShowOverrideInLab] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setSelectedLec([...(initialRooms.lec || [])])
      setSelectedLab([...(initialRooms.lab || [])])
      setShowOverrideInLec(false)
      setShowOverrideInLab(false)
    }
  }, [isOpen, initialRooms])

  if (!isOpen) return null

  const hasLec = isBulk || (course && parseFloat(course.unitsLecture || 0) > 0)
  const hasLab = isBulk || (course && parseFloat(course.unitsLab || 0) > 0)

  // Show sections based on course units
  const showLecSection = hasLec || (!hasLec && !hasLab)
  const showLabSection = hasLab || (!hasLec && !hasLab)

  const toggleLec = (r) => setSelectedLec(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r])
  const toggleLab = (r) => setSelectedLab(p => p.includes(r) ? p.filter(x => x !== r) : [...p, r])

  const effectiveSem = !isBulk && course?.semester ? String(course.semester) : semFilter
  const warnings = [
    ...computeSelectionWarnings({
      selectedRooms: selectedLec,
      sessionType: 'lec',
      roomUsage,
      semFilter: effectiveSem,
      currentProgram,
      course,
      isBulk,
    }),
    ...computeSelectionWarnings({
      selectedRooms: selectedLab,
      sessionType: 'lab',
      roomUsage,
      semFilter: effectiveSem,
      currentProgram,
      course,
      isBulk,
    }),
  ]

  const renderRoomCard = (r, isSelected, onToggle, isOverride = false, overrideLabel = '') => {
    const summary = roomUsage?.rooms?.[r]
      ? computeRoomSummary(roomUsage.rooms[r], roomUsage.capacityHours, effectiveSem, currentProgram)
      : null
    const showBadge = summary && (summary.status === 'busy' || summary.status === 'overbooked')
    return (
      <div
        key={r}
        className={`modal-room-card${isOverride ? ' override' : ''} ${isSelected ? 'selected' : ''}`}
        onClick={onToggle}
        style={isOverride ? { borderStyle: 'dashed', flexDirection: 'column', alignItems: 'stretch', gap: 5 } : { flexDirection: 'column', alignItems: 'stretch', gap: 5 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div className="modal-room-card-inner" style={{ minWidth: 0 }}>
            <Checkbox checked={isSelected} onChange={() => {}} />
            <span style={{ fontSize: 13.5, fontWeight: 700, color: isOverride ? '#EAB308' : undefined }}>
              {r}{overrideLabel}
            </span>
          </div>
          {showBadge && <RoomUsageStatusPill status={summary.status} compact />}
        </div>
        <RoomAssignCardMeta summary={summary} currentProgram={currentProgram} />
      </div>
    )
  }

  return (
    <div className="rm-modal-overlay" onMouseDown={onClose}>
      <div className="rm-modal-box" style={{ width: 600, maxHeight: '90vh' }} onMouseDown={e => e.stopPropagation()}>
        <div className="rm-modal-head">
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <h3 style={{ margin: 0, fontSize: 18, color: 'var(--text-main)', fontWeight: 800 }}>Assign Rooms</h3>
              <ReadinessInfoBadge
                label="About room labels"
                title="Understanding room labels"
                items={[
                  { key: 'selected', label: 'Selected by', text: 'Programs that enabled this room in their general Room Selection pool.' },
                  { key: 'assigned', label: 'Assigned', text: 'Programs that already have specific courses assigned here, with weekly hours.' },
                ]}
                note="Picking 2+ rooms gives the scheduler flexibility to avoid conflicts."
              />
            </div>
            {title && <span style={{ fontSize: 13, color: 'var(--meadow-text)', fontWeight: 600, marginTop: 4 }}>{title}</span>}
          </div>
          <button className="modal-close-btn" onClick={onClose} style={{ padding: 0, lineHeight: 0 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        
        <div className="rm-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 20, padding: '20px' }}>
          {warnings.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', borderRadius: 10, background: warnings.some(w => w.severity === 'error') ? 'rgba(220, 38, 38, 0.07)' : 'rgba(245, 158, 11, 0.09)', border: `1px solid ${warnings.some(w => w.severity === 'error') ? 'rgba(220, 38, 38, 0.28)' : 'rgba(217, 119, 6, 0.35)'}` }}>
              {warnings.map((w, idx) => (
                <div key={`${w.room}_${idx}`} style={{ fontSize: 12, lineHeight: 1.4, color: w.severity === 'error' ? '#B91C1C' : '#B45309', fontWeight: 500 }}>
                  {w.message}
                </div>
              ))}
            </div>
          )}
          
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {lectureRooms.map(r => renderRoomCard(r, selectedLec.includes(r), () => toggleLec(r)))}
                {showOverrideInLec && labRooms.map(r => renderRoomCard(r, selectedLec.includes(r), () => toggleLec(r), true, ' (Lab)'))}
              </div>

              {!showOverrideInLec && labRooms.length > 0 && (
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

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {labRooms.map(r => renderRoomCard(r, selectedLab.includes(r), () => toggleLab(r)))}
                {showOverrideInLab && lectureRooms.map(r => renderRoomCard(r, selectedLab.includes(r), () => toggleLab(r), true, ' (Lec)'))}
              </div>

              {!showOverrideInLab && lectureRooms.length > 0 && (
                <button onClick={() => setShowOverrideInLab(true)} style={{ marginTop: 12, background: 'none', border: 'none', color: 'var(--meadow-text)', fontSize: 11.5, fontWeight: 600, cursor: 'pointer' }}>+ Show Lecture Rooms (Override)</button>
              )}
            </div>
          )}

        </div>
        <div className="rm-modal-footer">
          <button className="btn-secondary" onClick={onClose} style={{ padding: '8px 16px', borderRadius: 8 }}>Cancel</button>
          <button className="btn-primary" onClick={() => onSave({ lec: selectedLec, lab: selectedLab })} style={{ padding: '8px 16px', borderRadius: 8 }}>Confirm Selection</button>
        </div>
      </div>
    </div>
  )
}

export function RoomChipList({
  rooms,
  setRooms,
  type,
  loading,
  inputValue,
  setInputValue,
  onAdd,
  roomUsage = null,
  semFilter = 'All',
  onInspectRoom = null,
}) {
  const dragIdx = useRef(null)
  const [overIdx, setOverIdx] = useState(null)

  function onDragStart(i) { dragIdx.current = i }
  function onDragOver(e, i) { e.preventDefault(); setOverIdx(i) }
  function onDrop(e, i) {
    e.preventDefault()
    if (dragIdx.current === null || dragIdx.current === i) { setOverIdx(null); return }
    const next = [...rooms]
    const [moved] = next.splice(dragIdx.current, 1)
    next.splice(i, 0, moved)
    setRooms(next)
    dragIdx.current = null; setOverIdx(null)
  }
  function onDragEnd() { dragIdx.current = null; setOverIdx(null) }

  if (loading) return (
    <div className="chip-container">
      {[1, 2, 3, 4, 5].map(i => <Skel key={i} w={80 + Math.random()*30} h={30} r={8} />)}
    </div>
  )

  return (
    <div className="chip-container">
      {rooms.map((r, i) => {
        const summary = roomUsage?.rooms?.[r]
          ? computeRoomSummary(roomUsage.rooms[r], roomUsage.capacityHours, semFilter, null)
          : null
        return (
          <div 
            key={r} 
            className={`room-chip${overIdx === i ? ' drag-over' : ''}`} 
            draggable 
            onDragStart={() => onDragStart(i)} 
            onDragOver={e => onDragOver(e, i)} 
            onDrop={e => onDrop(e, i)} 
            onDragEnd={onDragEnd}
            title="Drag to prioritize"
          >
            <span className="room-chip-idx">{i + 1}</span>
            {r}
            {onInspectRoom && (
              <RoomUsageChipBadge summary={summary} isProgramView={false} onInspect={() => onInspectRoom(r)} />
            )}
            <div className="chip-del" onClick={() => setRooms(rooms.filter(x => x !== r))}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </div>
          </div>
        )
      })}

      {/* Inline Add Input */}
      <div className="inline-add-wrap">
        <input 
          className="inline-add-input" 
          value={inputValue} 
          onChange={e => setInputValue(e.target.value)} 
          onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), onAdd())} 
          placeholder={`+ Add ${type === 'lec' ? 'Lecture' : 'Lab'}...`} 
        />
        {inputValue && (
          <button className="btn-primary" style={{ padding: '6px 12px', boxShadow: 'none' }} onClick={onAdd}>
            Add
          </button>
        )}
      </div>
    </div>
  )
}

/* ── Main Page ───────────────────────────────────────────────────────────────── */
