import { useState, useEffect, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { listQueues, getSubmittedSchedules } from '../../services/api'
import SchedulerPage from './SchedulerPage'
import ApprovalDashboardPage from './ApprovalDashboardPage'
import scheduleImage from '../../assets/SCHEDULE1.png'
import manageQueueImage from '../../assets/MANAGECOORQUE1.png'

/* ── Design tokens (matches SchedulerPage / ApprovalDashboardPage) ── */
const G = {
  meadow: 'var(--meadow)', meadowDeep: 'var(--meadow-deep)', meadowMid: 'var(--meadow-mid)', meadowSoft: 'var(--meadow-soft)', meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)', inkMid: 'var(--ink2, #1C3D2A)', muted: 'var(--muted, #4B7060)', muted2: 'var(--muted2, #6B8C7A)',
  border: 'var(--border)', borderLight: 'var(--border-light, #E8F0EC)', bg: 'var(--bg, #F2F7F4)', hover: 'var(--hover)',
  amber: '#F59E0B', amberSoft: 'rgba(245, 158, 11, 0.1)', amberBorder: 'rgba(245, 158, 11, 0.25)',
}

{
  let s = document.getElementById('scheduler-hub-style')
  if (!s) {
    s = document.createElement('style')
    s.id = 'scheduler-hub-style'
    document.head.appendChild(s)
  }
  s.textContent = `
    @keyframes shPulse { 0%,100%{box-shadow:0 0 0 0 rgba(217,119,6,0.35)} 50%{box-shadow:0 0 0 5px rgba(217,119,6,0)} }
    @keyframes shFadeIn { from{opacity:0;transform:translateY(8px)} to{opacity:1;transform:translateY(0)} }
    .sh-choice-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: clamp(12px, 2.5vw, 24px);
    }
    @media (max-width: 720px) {
      .sh-choice-grid { grid-template-columns: 1fr; }
    }
    .sh-choice-card {
      container-type: inline-size;
      width: 100%;
      background: var(--surface);
      border: 1px solid ${G.border};
      border-radius: 18px;
      padding: 0;
      margin: 0;
      cursor: pointer;
      transition: box-shadow .18s ease, transform .18s ease, border-color .18s ease;
      text-align: left;
      font: inherit;
      appearance: none;
      display: flex;
      flex-direction: column;
      animation: shFadeIn .35s ease both;
      font-family: 'Inter', sans-serif;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.05);
      overflow: hidden;
    }
    .sh-choice-card:hover {
      box-shadow: 0 14px 30px rgba(15, 23, 42, 0.11);
      border-color: ${G.meadowBorder};
      transform: translateY(-3px);
    }
    .sh-choice-card:active {
      transform: translateY(-1px) scale(0.992);
    }
    .sh-choice-card:focus-visible {
      outline: 2.5px solid var(--meadow);
      outline-offset: 2px;
    }
    .sh-choice-head {
      position: relative;
      overflow: hidden;
      width: 100%;
      padding: 20px 22px 18px;
      display: flex;
      flex-direction: column;
    }
    .sh-choice-head--generate {
      background: linear-gradient(135deg, var(--meadow-deep) 0%, var(--meadow) 100%);
    }
    .sh-choice-head--manage {
      background: linear-gradient(135deg, var(--meadow-mid) 0%, var(--meadow-deep) 100%);
    }
    .sh-choice-head::before {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      background: radial-gradient(circle at 88% 18%, rgba(255, 255, 255, 0.16), transparent 58%);
    }
    .sh-choice-head::after {
      content: '';
      position: absolute;
      inset: 0;
      pointer-events: none;
      background-image: linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px),
                        linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .sh-choice-head-top {
      position: relative;
      z-index: 1;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .sh-choice-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      background: rgba(255, 255, 255, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.24);
    }
    .sh-choice-badges {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }
    .sh-choice-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 99px;
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.2px;
      white-space: nowrap;
      background: rgba(255, 255, 255, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #fff;
      font-family: 'Inter', sans-serif;
    }
    .sh-choice-pill-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
      background: #fff;
    }
    .sh-choice-head-text {
      position: relative;
      z-index: 1;
      margin-top: 12px;
    }
    .sh-choice-title {
      font-size: 18px;
      font-weight: 800;
      font-family: 'Sora', 'Inter', sans-serif;
      color: #fff;
      line-height: 1.25;
      letter-spacing: -0.015em;
    }
    .sh-choice-sub {
      font-size: 12.5px;
      font-weight: 500;
      color: rgba(255, 255, 255, 0.85);
      line-height: 1.4;
      margin-top: 4px;
      text-wrap: pretty;
    }
    .sh-choice-body {
      padding: 16px 20px 18px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      flex: 1;
      width: 100%;
    }
    .sh-choice-list {
      margin: 0;
      padding: 0;
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .sh-choice-item {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      font-size: 12.5px;
      color: ${G.inkMid};
      font-weight: 500;
      line-height: 1.42;
      text-wrap: pretty;
    }
    .sh-choice-check {
      width: 18px;
      height: 18px;
      border-radius: 99px;
      background: var(--meadow-soft);
      color: var(--meadow-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      margin-top: 1px;
    }
    .sh-choice-footer {
      border-top: 1px solid ${G.borderLight};
      padding-top: 12px;
      margin-top: auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
    }
    .sh-choice-cta-label {
      font-size: 13px;
      font-weight: 700;
      color: var(--meadow-text);
      font-family: 'Inter', sans-serif;
    }
    .sh-choice-arrow {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--meadow-soft);
      color: var(--meadow-text);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: transform .18s ease, background .18s ease, color .18s ease;
    }
    .sh-choice-card:hover .sh-choice-arrow {
      transform: translateX(3px);
      background: var(--meadow);
      color: #fff;
    }
    .sh-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 19px;
      height: 21px;
      padding: 0 8px;
      border-radius: 99px;
      background: ${G.amber};
      color: #fff;
      font-size: 10.5px;
      font-weight: 800;
      font-family: 'Inter', sans-serif;
      white-space: nowrap;
      animation: shPulse 2s infinite;
    }
    .sh-back-btn,
    .sh-switch-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 11px;
      border-radius: 8px;
      border: 1.5px solid ${G.border};
      background: var(--surface);
      color: ${G.muted};
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      font-family: 'Inter', sans-serif;
      transition: all .15s;
      white-space: nowrap;
    }
    .sh-back-btn:hover,
    .sh-switch-btn:hover {
      border-color: ${G.meadowBorder};
      color: var(--meadow-text);
      background: ${G.hover};
    }
    .sh-subbar {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px clamp(12px, 3vw, 24px);
      flex-shrink: 0;
      min-height: 0;
      background: var(--surface);
      border-bottom: 1px solid ${G.borderLight};
    }
    .sh-subbar-sep {
      width: 1px;
      height: 12px;
      background: ${G.border};
      flex-shrink: 0;
    }
    .sh-subbar-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--meadow-text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      min-width: 0;
      flex: 1 1 auto;
    }
    @media (max-width: 767px) {
      .sh-subbar { padding: 6px 10px; gap: 6px; }
      .sh-back-btn, .sh-switch-btn { padding: 5px 9px; font-size: 11px; gap: 4px; flex-shrink: 0; min-height: 32px; }
      .sh-subbar-sep { display: none; }
      .sh-subbar-title { font-size: 11.5px; }
    }
    @container (inline-size < 360px) {
      .sh-choice-head { padding: 15px 16px 14px; }
      .sh-choice-icon { width: 38px; height: 38px; border-radius: 10px; }
      .sh-choice-icon img { width: 22px !important; height: 22px !important; }
      .sh-choice-head-text { margin-top: 10px; }
      .sh-choice-title { font-size: 15.5px; }
      .sh-choice-sub { font-size: 11.5px; }
      .sh-choice-body { padding: 13px 16px 14px; gap: 11px; }
      .sh-choice-list { gap: 6px; }
      .sh-choice-item { font-size: 12px; }
      .sh-choice-footer { padding-top: 10px; }
    }
  `
}

const CHOICES = [
  {
    key: 'generate',
    title: 'Generate a Schedule',
    ctaLabel: 'Open Wizard',
    who: 'For building or testing a schedule yourself.',
    features: [
      'Walks you through the 3-step wizard',
      'Runs the solver and shows live status',
      'Lets you tweak rooms, sections, and constraints',
    ],
    image: scheduleImage,
  },
  {
    key: 'manage',
    title: 'Manage Program Chair Queue',
    ctaLabel: 'Open Queue',
    who: 'For program chairs submitting schedules for your approval.',
    features: [
      'Review schedules submitted by program chairs',
      'Approve, reject, or send back for revision',
      'Track queue activity and pending counts',
    ],
    image: manageQueueImage,
  },
]

function LandingChoice({ onPick, pendingCount, queueActive }) {
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', padding: 'clamp(14px, 4vw, 48px) clamp(12px, 3.5vw, 28px) clamp(24px, 5vw, 40px)' }}>
      <div style={{ maxWidth: 880, width: '100%' }}>
        <div style={{ textAlign: 'center', marginBottom: 'clamp(16px, 3vw, 32px)' }}>
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '4px 11px',
            borderRadius: 99,
            background: G.meadowSoft,
            color: 'var(--meadow-text)',
            border: `1px solid ${G.meadowBorder}`,
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            marginBottom: 10,
            fontFamily: "'Inter', sans-serif",
          }}>
            Scheduler Workspace
          </span>
          <h1 style={{ fontSize: 'clamp(19px, 4.2vw, 26px)', fontWeight: 800, color: G.ink, fontFamily: "'Sora', 'Inter', sans-serif", letterSpacing: '-0.025em', margin: 0, textWrap: 'balance' }}>
            What do you want to do?
          </h1>
          <p style={{ fontSize: 'clamp(12.5px, 2.5vw, 14px)', color: G.muted, margin: '6px 0 0', textWrap: 'pretty' }}>
            Pick a workflow below — you can switch between them anytime.
          </p>
        </div>
        <div className="sh-choice-grid">
          {CHOICES.map((c, i) => {
            const isManage = c.key === 'manage'
            const pillLabel = isManage ? (queueActive ? 'Queue active' : 'No active queue') : '3-step wizard'
            return (
              <button
                key={c.key}
                type="button"
                className="sh-choice-card"
                onClick={() => onPick(c.key)}
                style={{ animationDelay: `${i * 0.06}s` }}
              >
                <div className={`sh-choice-head sh-choice-head--${c.key}`}>
                  <div className="sh-choice-head-top">
                    <div className="sh-choice-icon">
                      <img src={c.image} alt="" className="no-theme-filter" style={{ width: 26, height: 26, objectFit: 'contain' }} />
                    </div>
                    <div className="sh-choice-badges">
                      <span className="sh-choice-pill">
                        {isManage && <span className="sh-choice-pill-dot" style={{ opacity: queueActive ? 1 : 0.45 }} />}
                        {pillLabel}
                      </span>
                      {isManage && pendingCount > 0 && (
                        <span className="sh-badge">{pendingCount} pending</span>
                      )}
                    </div>
                  </div>
                  <div className="sh-choice-head-text">
                    <div className="sh-choice-title">{c.title}</div>
                    <div className="sh-choice-sub">{c.who}</div>
                  </div>
                </div>
                <div className="sh-choice-body">
                  <ul className="sh-choice-list">
                    {c.features.map((f, fi) => (
                      <li key={fi} className="sh-choice-item">
                        <span className="sh-choice-check" aria-hidden="true">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                        </span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="sh-choice-footer">
                    <span className="sh-choice-cta-label">{c.ctaLabel}</span>
                    <span className="sh-choice-arrow" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6"/></svg>
                    </span>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export default function SchedulerHub() {
  const [searchParams] = useSearchParams()
  const preselect = searchParams.get('mode') === 'manage' ? 'manage'
    : searchParams.get('mode') === 'generate' ? 'generate' : null
  const [mode, setMode] = useState(preselect) // null = landing choice screen
  const [pendingCount, setPendingCount] = useState(0)
  const [queueActive, setQueueActive] = useState(false)

  // Lightweight, independent of whichever screen is mounted — just enough to
  // flag the "Manage Queue" card so it's obvious something needs attention.
  const refreshBadge = useCallback(() => {
    Promise.all([
      listQueues().catch(() => []),
      getSubmittedSchedules().catch(() => []),
    ]).then(([q, s]) => {
      const qArr = Array.isArray(q) ? q : (q?.queues ?? [])
      const sArr = Array.isArray(s) ? s : (s?.schedules ?? [])
      setQueueActive(qArr.some(x => x.status === 'active') || qArr.length > 0)
      setPendingCount(sArr.filter(x => x.status === 'submitted').length)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    refreshBadge()
    const t = setInterval(refreshBadge, 20000)
    return () => clearInterval(t)
  }, [refreshBadge])

  if (mode === null) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '100%', background: G.bg }}>
        <LandingChoice onPick={setMode} pendingCount={pendingCount} queueActive={queueActive} />
      </div>
    )
  }

  const activeChoice = CHOICES.find(c => c.key === mode)
  const otherMode = mode === 'generate' ? 'manage' : 'generate'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '100%', background: G.bg }}>
      {/* Slim back bar — always visible so switching flows is one click away */}
      <div className="sh-subbar">
        <button type="button" className="sh-back-btn" onClick={() => setMode(null)}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
        <span className="sh-subbar-sep" aria-hidden="true" />
        <span className="sh-subbar-title">
          {activeChoice.title}
        </span>
        <button
          type="button"
          className="sh-switch-btn"
          style={{ marginLeft: 'auto' }}
          onClick={() => setMode(otherMode)}
        >
          <span>{mode === 'generate' ? 'Switch to Queue' : 'Switch to Generator'}</span>
          {mode === 'generate' && pendingCount > 0 && (
            <span className="sh-badge" style={{ height: 17, fontSize: 9.5, padding: '0 6px' }}>{pendingCount}</span>
          )}
        </button>
      </div>

      {/* Active screen — each page manages its own data/state, untouched */}
      <div style={{ flex: 1, overflow: 'auto', minHeight: 0 }}>
        {mode === 'generate' ? <SchedulerPage /> : <ApprovalDashboardPage />}
      </div>
    </div>
  )
}