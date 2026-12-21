import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import {
  coordCheckTurn, coordListSchedules, coordGetScheduleCounts, coordGetSettings,
  coordGetCourses, coordGetRooms, coordGetSelectedRooms, coordGetSubmittedSchedule,
  coordDuplicateSchedule, coordDeleteSchedule, coordRenameSchedule, coordUnsubmitSchedule,
} from '../../../services/api'
import { useTour } from '../../../hooks/useTour.jsx'
import QueueAuditTrail from '../../../components/queue/QueueAuditTrail'

// Two-speed polling: the queue/turn status is the only thing that genuinely
// needs to feel "live" (it's what tells a coordinator it's their turn), and
// it's a single cheap read. Everything else in `load()` — schedules list,
// settings, courses, rooms, submitted-master lookup — is either backed by
// an in-memory server cache or scales with how many documents this program
// has ever created, so it's polled far less often. Both intervals pause
// entirely while the tab is hidden.
export const TURN_POLL_MS = 15000
export const FULL_POLL_MS = 90000
// "Recent Schedules" only ever shows/searches the most recent handful — it
// doesn't need this program's entire schedule history re-read every poll.
// Accurate totals for the stat card come from /schedule/counts instead
// (a flat 4 reads via Firestore's count() aggregation, regardless of how
// many schedules exist).
export const RECENT_SCHEDULES_LIMIT = 30

export const G = {
  meadow: 'var(--meadow, var(--meadow))', meadowDeep: 'var(--meadow-deep)', meadowMid: 'var(--meadow-mid)',
  meadowSoft: 'var(--meadow-soft)', meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)', inkMid: 'var(--ink2)', muted: 'var(--muted, #4B7060)', muted2: 'var(--muted2, #6B8C7A)',
  border: 'var(--border)', borderLight: 'var(--hover)', bg: 'var(--bg, #F2F7F4)',
  surface: 'var(--surface, #FFFFFF)', hover: 'var(--hover)',
  amber: '#F59E0B', amberSoft: 'rgba(245, 158, 11, 0.1)', amberBorder: 'rgba(245, 158, 11, 0.25)',
  red: '#EF4444', redDeep: '#EF4444', redSoft: 'rgba(239, 68, 68, 0.05)', redBorder: 'rgba(220, 38, 38, 0.25)',
  blue: '#60A5FA', blueSoft: 'rgba(59, 130, 246, 0.1)', blueBorder: '#BFDBFE',
  violet: '#7C3AED', violetSoft: 'color-mix(in srgb, #6D28D9 15%, transparent)',
  cyan: '#0891B2', cyanSoft: '#CFFAFE',
}

export const SEM_COLORS = { '1st Semester': G.meadow, '2nd Semester': G.blue, 'Midyear': G.amber }
export const YEAR_COLORS = [G.meadow, G.blue, G.violet, G.amber]

export const STYLE_TAG_ID = 'coord-dash-style-v13'
if (!document.getElementById(STYLE_TAG_ID)) {
  document.querySelectorAll('[id^="coord-dash-style"]').forEach(el => el.remove())
  const s = document.createElement('style')
  s.id = STYLE_TAG_ID
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Sora:wght@600;700;800&display=swap');
    
    @keyframes spin-r { to{transform:rotate(360deg)} }
    @keyframes cpToastIn { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:translateY(0)} }
    @keyframes shimmer { 0%{background-position:-600px 0} 100%{background-position:600px 0} }
    @keyframes fadeUp { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
    @keyframes barIn { from{width:0} }
    @keyframes pulseGlow {
      0%, 100% { box-shadow: 0 0 0 0 rgba(255, 255, 255, 0.4); }
      50%      { box-shadow: 0 0 0 8px rgba(255, 255, 255, 0); }
    }

    * { box-sizing: border-box; }
    
    .cd-skeleton { background:linear-gradient(90deg,${G.hover} 25%,${G.borderLight} 50%,${G.hover} 75%); background-size:600px 100%; animation:shimmer 1.4s ease-in-out infinite; border-radius:7px; }
    
    .cp-toast-wrap { position:fixed; bottom:24px; left:50%; z-index:9999; display:flex; flex-direction:column; gap:8px; align-items:center; pointer-events:none; transform:translateX(-50%); }
    .cp-toast { display:flex; align-items:center; gap:9px; padding:11px 18px; border-radius:10px; font-family:'Inter',sans-serif; font-size:13px; font-weight:600; animation:cpToastIn .2s ease-out; white-space:nowrap; pointer-events:auto; background:${G.ink}; color:#fff; box-shadow:0 8px 28px rgba(0,0,0,0.18); }
    .cp-toast.error { background: var(--surface); color:${G.redDeep}; border:1.5px solid ${G.redBorder}; }
    .cp-toast.info { background: var(--surface); color:${G.ink}; border:1.5px solid ${G.border}; }
    
    .d-card { background: var(--surface); border-radius:12px; border:1px solid ${G.border}; box-shadow:0 2px 8px rgba(0,0,0,0.05); animation:fadeUp .28s ease both; overflow:hidden; }
    .d-card-hover { transition:box-shadow .15s, transform .15s; }
    .d-card-hover:hover { box-shadow:0 4px 12px rgba(0,0,0,0.08); transform:translateY(-1px); }
    
    .cd-refresh-btn { display:flex; align-items:center; gap:6px; padding:6px 12px; border-radius:8px; border:1px solid ${G.border}; background: var(--surface); color:${G.muted}; font-size:11.5px; font-weight:600; cursor:pointer; font-family:'Inter',sans-serif; transition:all .12s; }
    .cd-refresh-btn:hover { color: var(--meadow-text); background:${G.hover}; border-color:${G.meadowBorder}; }
    .cd-refresh-btn:disabled { opacity:.55; cursor:default; }
    .cd-refresh-btn.spinning svg { animation:spin-r .8s linear infinite; }
    
    .cd-sched-row { display:flex; align-items:center; gap:12px; padding:14px 20px; cursor:pointer; transition:background .12s; border-bottom:1px solid ${G.borderLight}; }
    .cd-sched-row:last-child { border-bottom:none; }
    .cd-sched-row:hover { background:${G.hover}; }
    .cd-row-actions { opacity:1; }
    
    .cd-icon-btn { width:30px; height:30px; border-radius:8px; border:1px solid ${G.border}; background: var(--surface); display:flex; align-items:center; justify-content:center; cursor:pointer; color:${G.muted} !important; transition:all .12s; flex-shrink:0; }
    .cd-icon-btn svg { fill:none !important; stroke:currentColor !important; display:block; flex-shrink:0; }
    .cd-icon-btn:hover { background:${G.hover}; color: var(--meadow-text) !important; border-color:${G.meadowBorder}; }
    .cd-icon-btn.danger:hover { background:${G.redSoft}; color:${G.redDeep} !important; border-color:${G.redBorder}; }
    .cd-icon-btn:disabled { opacity:.5; cursor:default; }
    
    
    .cd-run-btn { display:inline-flex; align-items:center; gap:7px; padding:9px 20px; border-radius:10px; border:none; background:linear-gradient(135deg,${G.meadow},${G.meadowDeep}); color:#fff; font-size:13px; font-weight:700; cursor:pointer; font-family:'Inter',sans-serif; box-shadow:0 3px 12px rgba(0,0,0,0.25); transition:transform .15s, box-shadow .15s, background .15s; }
    .cd-run-btn:hover { transform:translateY(-1px); box-shadow:0 5px 16px rgba(0,0,0,0.3); }
    
    .stat-grid { display:grid; grid-template-columns:repeat(4, 1fr); gap:12px; margin-bottom:20px; }
    @media (max-width: 900px) { .stat-grid { grid-template-columns:repeat(2, 1fr); } }

    /* Safety-net CSS for the react-joyride v3 tour tooltip, in case the
       styles/options props above ever fall out of sync with the installed
       react-joyride version — targets its stable data-action attributes. */
    [data-action="primary"] {
      background:linear-gradient(135deg,${G.meadow},${G.meadowDeep}) !important;
      border-radius:8px !important; font-family:'Inter',sans-serif !important; font-weight:700 !important;
      font-size:13px !important; padding:8px 18px !important; box-shadow:0 3px 10px rgba(0,0,0,0.3) !important; border:none !important; color:#fff !important;
    }
    [data-action="back"] { color:${G.muted} !important; font-family:'Inter',sans-serif !important; font-weight:600 !important; font-size:13px !important; }
    [data-action="skip"] { color:${G.muted2} !important; font-family:'Inter',sans-serif !important; font-weight:600 !important; font-size:12.5px !important; }
    [data-action="close"] { color:${G.muted2} !important; }



    /* Schedules/Analytics/Insights row — same reasoning. */
    .cd-bottom-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:20px; margin-bottom:24px; align-items:stretch; }
    @media (max-width: 980px) { .cd-bottom-row { grid-template-columns:1fr; } }

    /* Analytics row (Courses by Semester / Room Coverage) — full page width,
       its own row above the two-column area below, so each card gets a full
       half of the page instead of a quarter of it. */
    .cd-analytics-row { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:20px; margin-bottom:20px; }
    @media (max-width: 720px) { .cd-analytics-row { grid-template-columns:1fr; } }
    
    .stat-card { background: var(--surface); border-radius:12px; border:1px solid ${G.border}; box-shadow:0 2px 4px rgba(0,0,0,0.03); padding:16px 20px; display:flex; align-items:center; gap:14px; min-height:80px; transition:all .15s; position:relative; overflow:hidden; }
    .stat-card:hover { border-color:${G.meadowBorder}; box-shadow:0 4px 12px rgba(0,0,0,0.06); transform:translateY(-1px); }
    .stat-icon-wrap { width:44px; height:44px; border-radius:10px; display:flex; align-items:center; justify-content:center; flex-shrink:0; }
    
    .suggestion-card { border-radius:10px; padding:12px 14px; display:flex; align-items:flex-start; gap:10px; cursor:default; transition:transform .15s, box-shadow .15s; border:1px solid transparent; }
    .suggestion-card:hover { transform:translateY(-1px); box-shadow:0 4px 12px rgba(0,0,0,0.06); }
    
    .setup-row { display:flex; align-items:center; gap:16px; padding:14px 20px; cursor:default; transition:background 0.12s; }
    .setup-row:hover { background: ${G.hover} !important; }
    
    
    .cd-section-title { font-size:15px; font-weight:800; color:${G.ink}; font-family:'Sora',sans-serif; letter-spacing:-0.1px; }
    .cd-section-sub { font-size:12px; color:${G.muted2}; margin-top:2px; font-weight:500; }
    
    .cd-search-wrap { position:relative; display:flex; align-items:center; }
    .cd-search-wrap svg { position:absolute; left:12px; pointer-events:none; }
    .cd-search-input { font-family:'Inter',sans-serif; font-size:13px; font-weight:500; padding:8px 12px 8px 34px; border-radius:10px; border:1px solid ${G.border}; background: var(--surface); color:${G.ink}; width:200px; transition:border-color .12s, width .15s, box-shadow .15s; }
    .cd-search-input::placeholder { color:${G.muted2}; }
    .cd-search-input:focus { outline:none; border-color: var(--meadow-text-hover); width:240px; box-shadow:0 0 0 3px rgba(0,0,0,0.1); }
    
    .cd-filter-chip { font-family:'Inter',sans-serif; font-size:11.5px; font-weight:600; padding:5px 12px; border-radius:10px; border:1px solid ${G.border}; background: var(--surface); color:${G.muted}; cursor:pointer; transition:all .12s; white-space:nowrap; }
    .cd-filter-chip:hover { border-color:${G.meadowBorder}; color: var(--meadow-text); background:${G.hover}; }
    .cd-filter-chip.active { background:${G.meadowSoft}; border-color:${G.meadowBorder}; color: var(--meadow-text); }
    
    .cd-empty-state { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:10px; padding:40px 20px; text-align:center; }
    .cd-rename-input { font-family:'Inter',sans-serif; font-size:14px; font-weight:700; color:${G.ink}; padding:8px 12px; border-radius:8px; border:2px solid ${G.meadow}; outline:none; width:100%; max-width:300px; box-shadow:0 0 0 3px rgba(0,0,0,0.1); }
    .cd-sched-scroll { max-height: 320px; overflow-y: auto; }
    .cd-sched-scroll::-webkit-scrollbar { width: 6px; }
    .cd-sched-scroll::-webkit-scrollbar-track { background: transparent; }
    .cd-sched-scroll::-webkit-scrollbar-thumb { background: ${G.border}; border-radius: 99px; }
    .cd-sched-scroll::-webkit-scrollbar-thumb:hover { background: ${G.muted2}; }
    
    .cd-retry-btn { padding:6px 14px; border-radius:8px; border:1px solid ${G.redBorder}; background: var(--surface); color:${G.redDeep}; font-size:12px; font-weight:700; cursor:pointer; font-family:'Inter',sans-serif; flex-shrink:0; transition:background .12s; }
    .cd-retry-btn:hover { background:${G.redSoft}; }
    
    .cd-progress-ring { transform: rotate(-90deg); }
    .cd-progress-ring-circle { transition: stroke-dashoffset 0.8s cubic-bezier(0.4, 0, 0.2, 1); }

    .cd-insights-scroll { position: absolute; inset: 0; max-height: none; }
    @media (max-width: 980px) {
      .cd-insights-scroll { position: static; inset: auto; max-height: 420px; }
    }
    @media (max-width: 767px) {
      .cp-toast-wrap { bottom: calc(74px + env(safe-area-inset-bottom, 0px)); max-width: calc(100vw - 24px); }
      .cp-toast { white-space: normal; max-width: 100%; }
      .cd-search-wrap { width: 100%; }
      .cd-search-input, .cd-search-input:focus { width: 100%; }
      .cd-sched-row { flex-wrap: wrap; padding: 12px 14px; gap: 10px; }
      .setup-row { flex-wrap: wrap; padding: 12px 14px; gap: 10px; }
      .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
      .stat-card { padding: 10px 11px; gap: 8px; min-height: 0; border-radius: 10px; }
      .stat-icon-wrap { width: 32px; height: 32px; border-radius: 8px; }
      .stat-card > div:last-child > div:first-child { font-size: 9.5px !important; }
      .stat-card > div:last-child > div:nth-child(2) { font-size: 18px !important; }
    }
  `
  document.head.appendChild(s)
}

export function Skel({ w = '100%', h = 14, r = 6, style = {} }) {
  return <div className="cd-skeleton" style={{ width: w, height: h, borderRadius: r, flexShrink: 0, ...style }} />
}

export function SectionHeader({ title, sub, right }) {
  return (
    <div style={{ padding: '20px 24px', borderBottom: `1px solid ${G.borderLight}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, background: 'var(--surface)' }}>
      <div>
        <div className="cd-section-title">{title}</div>
        {sub && <div className="cd-section-sub">{sub}</div>}
      </div>
      {right && <div style={{ flexShrink: 0 }}>{right}</div>}
    </div>
  )
}

export function Badge({ label, color, bg }) {
  return (
    <span style={{ fontSize: 11.5, fontWeight: 700, padding: '4px 12px', borderRadius: 99, background: bg || G.hover, color: color || G.muted }}>
      {label}
    </span>
  )
}

export function AnimatedNumber({ value, duration = 700 }) {
  const [display, setDisplay] = useState(0)
  const raf = useRef(null)
  useEffect(() => {
    if (value === '—' || value == null) { setDisplay(value); return }
    const num = parseInt(value, 10)
    if (isNaN(num)) { setDisplay(value); return }
    const start = performance.now()
    const tick = (now) => {
      const pct = Math.min(1, (now - start) / duration)
      const ease = 1 - Math.pow(1 - pct, 3)
      setDisplay(Math.round(ease * num))
      if (pct < 1) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [value, duration])
  return <>{display}</>
}

export function DonutChart({ segments, size = 130, stroke = 24, label, sublabel }) {
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const total = segments.reduce((s, x) => s + (x.value || 0), 0) || 1
  let offset = 0
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={G.hover} strokeWidth={stroke} />
        {segments.filter(s => s.value > 0).map((seg, i) => {
          const dash = (seg.value / total) * circ
          const gap = circ - dash
          const arc = (
            <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none"
              stroke={seg.color} strokeWidth={stroke}
              strokeDasharray={`${dash} ${gap}`} strokeDashoffset={-offset}
              strokeLinecap="butt"
              style={{ transition: 'stroke-dasharray 0.9s cubic-bezier(.4,0,.15,1)' }}
            />
          )
          offset += dash
          return arc
        })}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontFamily: "'Sora',sans-serif", fontSize: 26, fontWeight: 800, color: G.ink, lineHeight: 1 }}>{label}</span>
        {sublabel && <span style={{ fontSize: 10, color: G.muted2, marginTop: 4, fontWeight: 700, letterSpacing: '0.5px', textTransform: 'uppercase' }}>{sublabel}</span>}
      </div>
    </div>
  )
}

export function HorizBar({ label, value, pct, color }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: G.ink }}>{label}</span>
        <span style={{ fontSize: 12, fontWeight: 700, color }}>
          {value} <span style={{ fontWeight: 500, color: G.muted2 }}>({pct}%)</span>
        </span>
      </div>
      <div style={{ height: 10, borderRadius: 99, background: G.hover, overflow: 'hidden' }}>
        <div style={{ height: '100%', borderRadius: 99, width: `${pct}%`, background: color, animation: 'barIn .8s cubic-bezier(.4,0,.15,1) both' }} />
      </div>
    </div>
  )
}

export function ReadinessRing({ percent, size = 64, stroke = 6 }) {
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (percent / 100) * circ

  return (
    <div style={{ position: 'relative', width: size, height: size, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg className="cd-progress-ring" width={size} height={size}>
        <circle stroke="rgba(255,255,255,0.2)" strokeWidth={stroke} fill="transparent" r={r} cx={size / 2} cy={size / 2} />
        <circle className="cd-progress-ring-circle" stroke="#fff" strokeWidth={stroke} strokeLinecap="round" fill="transparent" r={r} cx={size / 2} cy={size / 2} strokeDasharray={`${circ} ${circ}`} strokeDashoffset={offset} />
      </svg>
      <div style={{ position: 'absolute', fontFamily: "'Sora', sans-serif", fontSize: 15, fontWeight: 800, color: '#fff' }}>
        {percent}%
      </div>
    </div>
  )
}

export function SetupChecklist({ steps, onNavigate, loading }) {
  const [open, setOpen] = useState(false)

  if (loading) {
    return (
      <div className="d-card" style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', gap: 14, marginBottom: 24 }}>
        <Skel w={34} h={34} r={99} />
        <Skel w={240} h={14} r={4} />
      </div>
    )
  }

  const total = steps.length
  const doneCount = steps.filter(s => s.done).length
  const nextIdx = steps.findIndex(s => !s.done)
  const allDone = nextIdx === -1

  if (allDone) return null;

  return (
    <div className="d-card" style={{ overflow: 'hidden', marginBottom: 24 }}>
      <div onClick={() => setOpen(o => !o)}
        style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 24px', cursor: 'pointer', background: 'var(--surface)', borderBottom: open ? `1px solid ${G.meadowSoft}` : 'none' }}>
        <div style={{ width: 36, height: 36, borderRadius: '50%', flexShrink: 0, background: G.meadowSoft, color: 'var(--meadow-text)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, fontFamily: "'Sora',sans-serif" }}>
          {doneCount}/{total}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: G.ink, fontFamily: "'Sora',sans-serif" }}>Setup Checklist</div>
          <div style={{ fontSize: 12.5, color: 'var(--meadow-text)', fontWeight: 600, marginTop: 2 }}>
            {open ? 'Click to collapse' : `Next Action: ${steps[nextIdx]?.title}`}
          </div>
        </div>
        <div style={{ width: 100, height: 6, borderRadius: 99, background: G.meadowBorder, overflow: 'hidden', flexShrink: 0, marginRight: 12 }}>
          <div style={{ height: '100%', borderRadius: 99, width: `${(doneCount / total) * 100}%`, background: G.meadow, transition: 'width .4s ease' }} />
        </div>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={G.meadow} strokeWidth="2.5"
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .2s', flexShrink: 0 }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>

      {open && (
        <div style={{ background: 'var(--surface)' }}>
          {steps.map((step, i) => (
            <div key={step.title} className="setup-row"
              style={{ borderTop: i > 0 ? `1px solid ${G.borderLight}` : 'none', background: step.done ? 'var(--bg)' : i === nextIdx ? 'var(--meadow-soft)' : 'var(--surface)' }}>
              <div style={{
                width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 800, fontFamily: "'Sora',sans-serif",
                background: step.done ? G.meadow : i === nextIdx ? G.meadowSoft : G.hover,
                color: step.done ? '#fff' : i === nextIdx ? 'var(--meadow-text)' : G.muted2,
                border: i === nextIdx && !step.done ? `2px solid ${G.meadow}` : '2px solid transparent',
              }}>
                {step.done
                  ? <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                  : i + 1}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: step.done ? G.muted2 : G.ink, marginBottom: 3, textDecoration: step.done ? 'line-through' : 'none' }}>
                  {step.title}
                </div>
                <div style={{ fontSize: 12.5, color: G.muted, lineHeight: 1.5 }}>{step.desc}</div>
              </div>
              {!step.done && (
                <button
                  onClick={(e) => { e.stopPropagation(); onNavigate(step.href) }}
                  style={{ flexShrink: 0, padding: '8px 16px', borderRadius: 10, border: 'none', background: G.meadow, color: '#fff', fontSize: 12.5, fontWeight: 600, cursor: 'pointer', fontFamily: "'Inter',sans-serif", whiteSpace: 'nowrap', boxShadow: '0 2px 8px rgba(0,0,0,0.2)' }}
                  onMouseEnter={e => e.currentTarget.style.background = G.meadowDeep}
                  onMouseLeave={e => e.currentTarget.style.background = G.meadow}
                >
                  {step.cta} →
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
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
    success: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
    error: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>,
    info: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><path d="M12 8v4"/></svg>,
  }
  return (
    <div className="cp-toast-wrap">
      {toasts.map(t => <div key={t.id} className={`cp-toast ${t.type}`}>{icons[t.type]}{t.message}</div>)}
    </div>
  )
}

export const STATUS_META = {
  waiting:    { label: 'Waiting',    color: G.muted2 },
  active:     { label: 'Active',     color: 'var(--meadow-text)' },
  generating: { label: 'Generating', color: G.blue },
  submitted:  { label: 'Submitted',  color: G.amber },
  approved:   { label: 'Approved',   color: 'var(--meadow-text)' },
  skipped:    { label: 'Skipped',    color: '#C2410C' },
}

export function fmt12(h) {
  if (h === 0) return '12:00 AM'
  if (h < 12) return `${h}:00 AM`
  if (h === 12) return '12:00 PM'
  return `${h - 12}:00 PM`
}

export function SCHED_META(status) {
  const map = {
    draft:     { label: 'Draft',     color: G.muted,      bg: G.hover },
    submitted: { label: 'Submitted', color: G.amber,      bg: G.amberSoft },
    approved:  { label: 'Approved',  color: 'var(--meadow-text)', bg: G.meadowSoft },
  }
  return map[status] || map.draft
}

export function courseIssue(c) {
  const totalUnits = (c.unitsLecture || 0) + (c.unitsLab || 0)
  if (!c.blocks || c.blocks < 1) return 'No sections defined'
  if (totalUnits === 0) return 'No units assigned'
  return null
}

export function QueueLedger({ queue }) {
  if (!queue || queue.length === 0) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {queue.map((item, i) => {
        const prog = typeof item === 'string' ? item : item.program
        const status = typeof item === 'string' ? 'waiting' : (item.status || 'waiting')
        const meta = STATUS_META[status] || STATUS_META.waiting
        return (
          <div key={`${prog}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '10px 14px', borderRadius: 10, background: status === 'active' ? G.meadowSoft : 'transparent', border: status === 'active' ? `1px solid ${G.meadowBorder}` : '1px solid transparent' }}>
            <span style={{ width: 24, fontSize: 12, fontWeight: 800, color: status === 'active' ? 'var(--meadow-text)' : G.muted2, textAlign: 'right' }}>{i + 1}</span>
            <span style={{ flex: 1, fontSize: 13.5, fontWeight: status === 'active' ? 800 : 600, color: status === 'active' ? 'var(--meadow-text)' : G.ink }}>{prog}</span>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: meta.color }}>{meta.label}</span>
          </div>
        )
      })}
    </div>
  )
}

export const SUGGESTION_STYLES = {
  error:   { bg: G.redSoft,    border: G.redBorder,    icon: G.redDeep,    chip: 'rgba(220, 38, 38, 0.25)', dot: '#EF4444', label: 'Critical' },
  warning: { bg: G.amberSoft,  border: G.amberBorder,  icon: G.amber,      chip: 'rgba(245, 158, 11, 0.25)', dot: '#F59E0B', label: 'Warning'  },
  info:    { bg: G.blueSoft,   border: G.blueBorder,   icon: G.blue,       chip: '#BFDBFE', dot: '#3B82F6', label: 'Info'     },
  success: { bg: G.meadowSoft, border: G.meadowBorder, icon: G.meadowDeep, chip: 'var(--meadow-border)', dot: 'var(--meadow)', label: 'Good'     },
}
export const SUGGESTION_ICONS = {
  error:   <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
  warning: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  info:    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>,
  success: <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>,
}

export function SuggestionCard({ suggestion, navigate, delay = 0 }) {
  const s = SUGGESTION_STYLES[suggestion.type] || SUGGESTION_STYLES.info
  return (
    <div className="suggestion-card" style={{ background: s.bg, borderColor: s.border, animationDelay: `${delay}s` }}>
      <div style={{ width: 36, height: 36, borderRadius: 10, background: s.chip, color: s.icon, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 2 }}>
        {SUGGESTION_ICONS[suggestion.type]}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: G.ink }}>{suggestion.title}</span>
          <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 99, background: s.dot, color: '#fff' }}>{s.label}</span>
        </div>
        <p style={{ fontSize: 12.5, color: G.muted, margin: 0, lineHeight: 1.5 }}>{suggestion.body}</p>
        {suggestion.action && (
          <button onClick={() => navigate(suggestion.action.href)}
            style={{ marginTop: 10, padding: '6px 14px', borderRadius: 8, border: 'none', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter,sans-serif',
              background: s.icon, color: '#fff', transition: 'opacity .15s' }}
            onMouseEnter={e => e.currentTarget.style.opacity = '.85'}
            onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
            {suggestion.action.label} →
          </button>
        )}
      </div>
    </div>
  )
}

// ── Onboarding tour trigger ──────────────────────────────────────────────
// These two functions are the ONLY place that decides whether a coordinator
// has already seen the tour. Right now they just read/write localStorage as
// a stand-in. When the backend has a real `onboardingCompleted: true/false`
// field on the coordinator's profile, swap the bodies below for the actual
// API calls (e.g. `coordGetSettings()`/`coordUpdateSettings()`, or whatever
// endpoint tracks this) and nothing else in this file needs to change.
export const TOUR_SEEN_KEY = 'coordDashboard_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}
