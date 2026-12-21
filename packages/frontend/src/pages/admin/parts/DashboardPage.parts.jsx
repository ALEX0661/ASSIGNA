import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../../hooks/useAuth'
import {
  getDashboardStats, getWorkload, listSaved, loadSaved,
  getAssignmentQuality, getScheduleDistribution,
  listQueues, getSubmittedSchedules, getMasterSchedule,
} from '../../../services/api'
import { useScheduleStore } from '../../../store/scheduleStore'
import { useTour } from '../../../hooks/useTour.jsx'
import QueueAuditTrail from '../../../components/queue/QueueAuditTrail'
import ApprovalOverview from '../../../components/admin/approval-dashboard/ApprovalOverview'
import { POLL_MS } from '../../../components/admin/approval-dashboard/constants'

export const TOUR_SEEN_KEY = 'adminDashboard_tourSeen'
export function isOnboardingCompleted() {
  try { return localStorage.getItem(TOUR_SEEN_KEY) === '1' } catch { return true }
}
export function markOnboardingCompleted() {
  try { localStorage.setItem(TOUR_SEEN_KEY, '1') } catch {}
}

/* ─── Global keyframes & utility classes ─────────────────────────────────── */
export const DASH_STYLE = `
  @keyframes shimmer {
    0%   { background-position: -600px 0 }
    100% { background-position:  600px 0 }
  }
  @keyframes barIn { from { width: 0 } }
  @keyframes spin { to { transform:rotate(360deg) } }
  @keyframes pulseGlow {
    0%,100% { box-shadow: 0 0 0 0 var(--meadow-ring) }
    50%     { box-shadow: 0 0 0 6px transparent }
  }
  .skel {
    background: linear-gradient(90deg,var(--hover) 25%,var(--border) 50%,var(--hover) 75%);
    background-size: 600px 100%;
    animation: shimmer 1.4s ease-in-out infinite;
    border-radius: 7px;
  }
  .d-card {
    background: var(--surface);
    border-radius: 14px;
    border: 1px solid var(--border);
    box-shadow: 0 1px 8px rgba(0,0,0,0.06);
    overflow: visible;
  }
  .ap-spin { animation: spin 1s linear infinite; }
  .d-row { cursor:pointer; transition:background 0.13s; }
  .d-row:hover { background: var(--hover) !important; }
  .stat-card {
    background: var(--surface);
    border-radius: 14px;
    border: 1px solid var(--border);
    box-shadow: 0 1px 8px rgba(0,0,0,0.06);
    padding: 18px 20px 16px;
    transition: box-shadow .18s, transform .18s;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    position: relative;
    overflow: hidden;
  }
  .stat-card:hover {
    box-shadow: 0 4px 18px rgba(0,0,0,0.1);
    transform: translateY(-2px);
  }
  .setup-row {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 18px;
    cursor: pointer;
    background: var(--surface);
    transition: background 0.12s;
  }
  .setup-row:hover { background: var(--hover); }
  .suggestion-card {
    border-radius: 12px;
    padding: 12px 14px;
    display: flex;
    align-items: flex-start;
    gap: 11px;
    cursor: default;
    transition: transform .15s, box-shadow .15s;
    border: 1px solid transparent;
  }
  .suggestion-card:hover {
    transform: translateY(-1px);
    box-shadow: 0 4px 14px rgba(0,0,0,0.1);
  }

  /* ── Responsive grid ── */
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 12px;
  }
  @media (max-width: 1280px) {
    .stat-grid { grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); }
  }
  @media (max-width: 767px) {
    .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px !important; }
    .stat-card { padding: 10px 11px !important; gap: 8px !important; min-height: 0 !important; border-radius: 10px !important; }
    .stat-card-icon { width: 32px !important; height: 32px !important; border-radius: 8px !important; }
    .stat-card-val { font-size: 18px !important; }
    .stat-card-label { font-size: 9.5px !important; }
    .stat-card-sub { font-size: 10px !important; }
  }
`

/* ─── Helpers ─────────────────────────────────────────────────────────────── */
export function Skel({ w = '100%', h = 14, r = 7, style = {} }) {
  return <div className="skel" style={{ width:w, height:h, borderRadius:r, flexShrink:0, ...style }} />
}

export function SectionHeader({ title, sub, right }) {
  return (
    <div style={{ padding:'14px 18px', borderBottom:'1px solid var(--border)', display:'flex', alignItems:'center', justifyContent:'space-between', gap:8 }}>
      <div>
        <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)' }}>{title}</div>
        {sub && <div style={{ fontSize:11, color:'var(--muted2)', marginTop:1 }}>{sub}</div>}
      </div>
      {right && <div style={{ flexShrink:0 }}>{right}</div>}
    </div>
  )
}

export function Badge({ label, color, bg }) {
  return (
    <span style={{ fontSize:10.5, fontWeight:700, padding:'3px 9px', borderRadius:99, background:bg||'var(--hover)', color:color||'var(--muted)' }}>
      {label}
    </span>
  )
}

/* ─── Animated counter ───────────────────────────────────────────────────── */
export function AnimatedNumber({ value, duration = 800 }) {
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
  }, [value])
  return <>{display}</>
}

/* ─── Donut chart (pure SVG) ─────────────────────────────────────────────── */
export function DonutChart({ segments, size = 120, stroke = 22, label, sublabel }) {
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const total = segments.reduce((s, x) => s + (x.value||0), 0) || 1
  let offset = 0
  return (
    <div style={{ position:'relative', width:size, height:size, flexShrink:0 }}>
      <svg width={size} height={size} style={{ transform:'rotate(-90deg)' }}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="var(--hover)" strokeWidth={stroke}/>
        {segments.map((seg, i) => {
          const dash = (seg.value / total) * circ
          const gap  = circ - dash
          const arc = (
            <circle key={i} cx={size/2} cy={size/2} r={r} fill="none"
              stroke={seg.color} strokeWidth={stroke}
              strokeDasharray={`${dash} ${gap}`} strokeDashoffset={-offset}
              strokeLinecap="butt"
              style={{ transition:'stroke-dasharray 0.9s cubic-bezier(.4,0,.15,1)' }}
            />
          )
          offset += dash
          return arc
        })}
      </svg>
      <div style={{ position:'absolute', inset:0, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center' }}>
        <span style={{ fontSize:22, fontWeight:800, color:'var(--ink)', lineHeight:1, fontFamily:"'Sora',sans-serif" }}>{label}</span>
        {sublabel && <span style={{ fontSize:9.5, color:'var(--muted2)', marginTop:2, fontWeight:600 }}>{sublabel}</span>}
      </div>
    </div>
  )
}

/* ─── Horizontal bar (courses / programs) ───────────────────────────────── */
export function HorizBar({ label, value, max, color, pct: pctProp }) {
  const pct = pctProp ?? (max > 0 ? Math.round(value / max * 100) : 0)
  return (
    <div style={{ marginBottom:10 }}>
      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
        <span style={{ fontSize:11.5, fontWeight:600, color:'var(--ink)' }}>{label}</span>
        <span style={{ fontSize:11, fontWeight:700, color }}>
          {value} <span style={{ fontWeight:400, color:'var(--muted2)' }}>({pct}%)</span>
        </span>
      </div>
      <div style={{ height:8, borderRadius:99, background:'var(--hover)', overflow:'hidden' }}>
        <div style={{ height:'100%', borderRadius:99, width:`${pct}%`, background:color, animation:'barIn .8s cubic-bezier(.4,0,.15,1) both' }}/>
      </div>
    </div>
  )
}

/* ─── Mini workload bar ─────────────────────────────────────────────────── */
export function MiniBar({ label, value, max, onClick, tier }) {
  const pct  = Math.min(100, Math.round((value / Math.max(max, 1)) * 100))
  const over = value > max
  const warn = pct >= 85 && !over
  const c = over ? '#EF4444' : warn ? '#F59E0B' : 'var(--meadow)'
  const b = over ? 'rgba(220, 38, 38, 0.1)' : warn ? 'rgba(217, 119, 6, 0.1)' : 'var(--meadow-soft)'
  return (
    <div className="d-row" onClick={onClick}
      style={{ display:'flex', alignItems:'center', gap:12, padding:'9px 16px', borderBottom:'1px solid var(--border)' }}>
      <div style={{ width:30, height:30, borderRadius:8, background:b, color:c, display:'flex', alignItems:'center', justifyContent:'center', fontSize:9.5, fontWeight:800, flexShrink:0, fontFamily:"'Sora',sans-serif" }}>
        {label.split(' ').map(n=>n[0]).join('').slice(0,2)}
      </div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:5 }}>
          <span style={{ fontSize:12, fontWeight:600, color:'var(--ink)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', flex:1, marginRight:8 }}>{label}</span>
          <div style={{ display:'flex', alignItems:'center', gap:5, flexShrink:0 }}>
            {tier && <span style={{ fontSize:9, fontWeight:600, color:'var(--muted2)', background:'var(--hover)', padding:'1px 6px', borderRadius:4 }}>{tier}</span>}
            <span style={{ fontSize:10.5, fontWeight:700, color:c }}>{value}/{max}u</span>
          </div>
        </div>
        <div style={{ height:5, borderRadius:99, background:'var(--hover)', overflow:'hidden' }}>
          <div style={{ height:'100%', borderRadius:99,
            background: over ? 'linear-gradient(90deg,#EF4444,#C0392B)' : warn ? 'linear-gradient(90deg,#FBBF24,#D97706)' : `linear-gradient(90deg,var(--mint),${c})`,
            width:`${pct}%`, animation:'barIn 0.8s cubic-bezier(.4,0,.15,1) both' }}/>
        </div>
      </div>
    </div>
  )
}

/* ─── Day heatmap cell ──────────────────────────────────────────────────── */
export function HeatCell({ count, max, label }) {
  const intensity = max > 0 ? count / max : 0
  const bg = intensity === 0 ? 'var(--hover)' : `rgba(0,0,0,${0.12 + intensity * 0.75})`
  const textColor = intensity > 0.5 ? 'var(--surface)' : 'var(--ink)'
  return (
    <div style={{ flex:1, display:'flex', flexDirection:'column', alignItems:'center', gap:4 }}>
      <div style={{ width:'100%', height:52, borderRadius:10, background:bg, display:'flex', alignItems:'center', justifyContent:'center', transition:'background .3s' }}>
        <span style={{ fontSize:16, fontWeight:800, color:textColor, fontFamily:"'Sora',sans-serif" }}>{count}</span>
      </div>
      <span style={{ fontSize:9.5, fontWeight:600, color:'var(--muted2)' }}>{label}</span>
    </div>
  )
}

/* ─── Score ring ─────────────────────────────────────────────────────────── */
export function ScoreRing({ score, label, color = 'var(--meadow)' }) {
  const size = 76; const stroke = 9
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const filled = (score / 100) * circ
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:5 }}>
      <div style={{ position:'relative', width:size, height:size }}>
        <svg width={size} height={size} style={{ transform:'rotate(-90deg)' }}>
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="var(--hover)" strokeWidth={stroke}/>
          <circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={stroke}
            strokeDasharray={`${filled} ${circ-filled}`} strokeLinecap="round"
            style={{ transition:'stroke-dasharray 1s cubic-bezier(.4,0,.15,1)' }}/>
        </svg>
        <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <span style={{ fontSize:15, fontWeight:800, color:'var(--ink)', fontFamily:"'Sora',sans-serif" }}>{score}%</span>
        </div>
      </div>
      <span style={{ fontSize:10, fontWeight:600, color:'var(--muted2)', textAlign:'center', lineHeight:1.3 }}>{label}</span>
    </div>
  )
}

/* ─── Suggestion card ────────────────────────────────────────────────────── */
export const SUGGESTION_STYLES = {
  error:   { bg:'rgba(220, 38, 38, 0.05)', border:'rgba(220, 38, 38, 0.25)', icon:'#EF4444', dot:'#EF4444', label:'Critical' },
  warning: { bg:'rgba(245, 158, 11, 0.05)', border:'rgba(245, 158, 11, 0.25)', icon:'#F59E0B', dot:'#F59E0B', label:'Warning'  },
  info:    { bg:'rgba(37, 99, 235, 0.1)', border:'#BFDBFE', icon:'#60A5FA', dot:'#3B82F6', label:'Info'     },
  success: { bg:'var(--meadow-soft)', border:'var(--meadow-border)', icon:'var(--meadow)', dot:'var(--meadow)', label:'Good'     },
}

export const SUGGESTION_ICONS = {
  error: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
  warning: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>,
  info: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>,
  success: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>,
}

export function SuggestionCard({ suggestion, onAction, delay = 0 }) {
  const navigate = useNavigate()
  const s = SUGGESTION_STYLES[suggestion.type] || SUGGESTION_STYLES.info
  const [showList, setShowList] = useState(false)
  const courseList = suggestion.courses || null

  return (
    <div className="suggestion-card"
      style={{ background:s.bg, borderColor:s.border, animationDelay:`${delay}s` }}>
      <div style={{ width:28, height:28, borderRadius:8, background: suggestion.type === 'error' ? 'rgba(220, 38, 38, 0.25)' : suggestion.type === 'warning' ? 'rgba(245, 158, 11, 0.25)' : suggestion.type === 'success' ? 'var(--meadow-border)' : '#BFDBFE',
        color:s.icon, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0, marginTop:1 }}>
        {SUGGESTION_ICONS[suggestion.type]}
      </div>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:3 }}>
          <span style={{ fontSize:12, fontWeight:700, color:'var(--ink)' }}>{suggestion.title}</span>
          <span style={{ fontSize:9.5, fontWeight:700, padding:'1px 7px', borderRadius:99, background:s.dot, color: '#fff' }}>{s.label}</span>
        </div>
        <p style={{ fontSize:11, color:'var(--muted)', margin:0, lineHeight:1.5 }}>{suggestion.body}</p>

        {courseList && courseList.length > 0 && (
          <>
            <button onClick={() => setShowList(v => !v)}
              style={{ marginTop:6, marginRight:6, padding:'4px 11px', borderRadius:7, border:`1px solid ${s.border}`, fontSize:10.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif',
                background:'transparent', color:'var(--ink)' }}>
              {showList ? 'Hide list' : `View all ${courseList.length} →`}
            </button>
            {showList && (
              <ul style={{ margin:'8px 0 0', padding:'8px 10px', listStyle:'none', borderRadius:7, background:'rgba(0,0,0,0.15)', maxHeight:180, overflowY:'auto' }}>
                {courseList.map((c, i) => (
                  <li key={c.courseCode || i} style={{ fontSize:11, color:'var(--muted)', padding:'3px 0', borderBottom: i < courseList.length - 1 ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                    <span style={{ fontWeight:600, color:'var(--ink)' }}>{c.courseCode}</span>{c.title ? ` — ${c.title}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {suggestion.action && (
          <button onClick={() => navigate(suggestion.action.href)}
            style={{ marginTop:6, padding:'4px 11px', borderRadius:7, border:'none', fontSize:10.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif',
              background: s.icon, color: '#fff', transition:'opacity .15s' }}
            onMouseEnter={e => e.currentTarget.style.opacity='.85'}
            onMouseLeave={e => e.currentTarget.style.opacity='1'}>
            {suggestion.action.label} →
          </button>
        )}
      </div>
    </div>
  )
}

/* ─── Setup Checklist ─────────────────────────────────────────────────────
   Self-contained component: always mounted, manages its own open/close
   state, and always renders SOMETHING (never returns null) so it can never
   be mistaken for "not there." Pass it `steps: [{done,title,desc,cta,href}]`.
──────────────────────────────────────────────────────────────────────────── */
export function SetupChecklist({ steps, onNavigate, loading }) {
  const [open, setOpen] = useState(false)

  if (loading) {
    return (
      <div style={{ background: 'var(--surface)', borderRadius:12, border:'1px solid var(--border)', padding:'14px 18px', display:'flex', alignItems:'center', gap:12, boxShadow:'0 1px 6px rgba(0,0,0,0.05)' }}>
        <Skel w={30} h={30} r={99}/>
        <Skel w={180} h={12} r={4}/>
      </div>
    )
  }

  const total     = steps.length
  const doneCount = steps.filter(s => s.done).length
  const nextIdx   = steps.findIndex(s => !s.done)
  const allDone   = nextIdx === -1

  if (allDone) {
    return (
      <div style={{ background:'var(--meadow-soft)', borderRadius:12, border:'1px solid var(--meadow-border)', display:'flex', alignItems:'center', gap:12, padding:'12px 18px', boxShadow:'0 1px 6px rgba(0,0,0,0.05)' }}>
        <div style={{ width:26, height:26, borderRadius:'50%', flexShrink:0, background: 'var(--meadow)', color: '#fff', display:'flex', alignItems:'center', justifyContent:'center' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
        </div>
        <div style={{ fontSize:12.5, fontWeight:700, color: 'var(--ink)' }}>Setup complete — everything is loaded and ready to schedule.</div>
      </div>
    )
  }

  return (
    <div style={{ background: 'var(--surface)', borderRadius:12, border:'1px solid var(--border)', boxShadow:'0 1px 6px rgba(0,0,0,0.05)', width:'100%' }}>
      {/* ── Toggle header ── */}
      <div
        onClick={() => setOpen(v => !v)}
        style={{ display:'flex', alignItems:'center', gap:12, padding:'13px 16px', background:'var(--meadow-soft)', cursor:'pointer', borderBottom: open ? '1px solid var(--meadow-soft)' : 'none', userSelect:'none', borderRadius: open ? '12px 12px 0 0' : 12 }}
      >
        {/* Done counter badge */}
        <div style={{ width:30, height:30, borderRadius:'50%', flexShrink:0, background: 'var(--meadow)', color: '#fff', display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:800, fontFamily:"'Sora',sans-serif" }}>
          {doneCount}/{total}
        </div>

        {/* Title + subtitle */}
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:13, fontWeight:800, color: 'var(--ink)', fontFamily:"'Sora',sans-serif" }}>Setup Checklist</div>
          <div style={{ fontSize:11, color: 'var(--meadow-text)', fontWeight:600, marginTop:1 }}>
            {open ? 'Click to collapse' : `Next: ${steps[nextIdx]?.label}`}
          </div>
        </div>

        {/* Progress bar */}
        <div style={{ width:80, height:5, borderRadius:99, background:'var(--meadow-border)', overflow:'hidden', flexShrink:0 }}>
          <div style={{ height:'100%', borderRadius:99, width:`${(doneCount/total)*100}%`, background: 'var(--meadow)', transition:'width .4s ease' }}/>
        </div>

        {/* Chevron */}
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5"
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition:'transform .2s', flexShrink:0 }}>
          <polyline points="6 9 12 15 18 9"/>
        </svg>
      </div>

      {/* ── Step rows ── */}
      {open && (
        <div style={{ borderRadius:'0 0 12px 12px', overflow:'hidden' }}>
          {steps.map((step, i) => (
            <div key={step.label}
              style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 16px', borderBottom: i < steps.length - 1 ? '1px solid var(--hover)' : 'none', background: step.done ? 'var(--hover)' : i === nextIdx ? 'var(--meadow-soft)' : 'var(--surface)' }}
            >
              {/* Circle */}
              <div style={{
                width:24, height:24, borderRadius:'50%', flexShrink:0,
                display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:10.5, fontWeight:800, fontFamily:"'Sora',sans-serif",
                background: step.done ? 'var(--meadow)' : i === nextIdx ? 'var(--meadow-soft)' : 'var(--hover)',
                color:      step.done ? '#ffffff' : i === nextIdx ? 'var(--meadow)' : 'var(--muted2)',
                border: i === nextIdx && !step.done ? '2px solid var(--meadow)' : '2px solid transparent',
              }}>
                {step.done
                  ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                  : i + 1}
              </div>

              {/* Text */}
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:12.5, fontWeight:700, color: step.done ? 'var(--muted2)' : 'var(--ink)', marginBottom:2, textDecoration: step.done ? 'line-through' : 'none' }}>
                  {step.label}
                </div>
                <div style={{ fontSize:11, color: 'var(--muted2)', lineHeight:1.45 }}>
                  {step.desc}
                </div>
              </div>

              {/* CTA button */}
              {!step.done && (
                <button
                  onClick={(e) => { e.stopPropagation(); onNavigate(step.href) }}
                  style={{ flexShrink:0, padding:'6px 13px', borderRadius:8, border:'none', background: 'var(--meadow)', color: '#fff', fontSize:11, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif", whiteSpace:'nowrap' }}
                  onMouseEnter={e => e.currentTarget.style.background='var(--meadow-deep)'}
                  onMouseLeave={e => e.currentTarget.style.background='var(--meadow)'}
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

/* ─── PROGRAM COLORS ─────────────────────────────────────────────────────── */
export const PROG_COLORS = ['var(--meadow)','#60A5FA','#7C3AED','#F59E0B','#0891B2','#EF4444','#0F766E','#9333EA']

/* ─── Main Page ──────────────────────────────────────────────────────────── */
