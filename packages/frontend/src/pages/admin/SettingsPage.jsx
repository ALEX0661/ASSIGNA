import { useEffect, useState, useMemo, useCallback } from 'react'
import { getDays, saveDays, getTime, saveTime, getSchedulingPolicy, saveSchedulingPolicy } from '../../services/api'
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard'
import { useTour } from '../../hooks/useTour.jsx'
import { emitSchedulingPolicyUpdated } from '../../hooks/useSchedulingPolicy'
import { DEFAULT_LUNCH, DEFAULT_WORKLOAD, getLunchWindow, getWorkloadRules, fmtWindowFull } from '../../utils/workloadRules'
import UnsavedChangesModal from '../../components/common/UnsavedChangesModal'
import SchedulingPolicyCard from '../../components/admin/SchedulingPolicyCard'
import DepartmentSettingsCard from '../../components/admin/DepartmentSettingsCard'
import InfoTip from '../../components/admin/InfoTip'
import { ALL_DAYS, CATEGORY_META, fmtHourSlot, validateDraft } from '../../components/admin/policyHelpers'

import iconDays from '../../assets/DAYS.png'
import iconTime from '../../assets/TIME.png'

/* ── Design tokens (unified with RoomsPage & CourseListPage) ── */
const G = {
  meadow: 'var(--meadow)',
  meadowDeep: 'var(--meadow-deep)',
  meadowSoft: 'var(--meadow-soft)',
  meadowBorder: 'var(--meadow-border)',
  ink: 'var(--ink, #0E2A20)',
  muted: 'var(--muted, #4B7060)',
  border: 'var(--border)',
  borderLight: 'var(--hover)',
  bg: 'var(--bg, #F2F7F4)',
  surface: 'var(--surface, #FFFFFF)',
  hover: 'var(--hover)',
}
const RED = '#DC2626'
const AMBER = '#B45309'

/* ─── Styles ──────────────────────────────────────────────────────────────── */
if (!document.getElementById('settings-page-style')) {
  const s = document.createElement('style')
  s.id = 'settings-page-style'
  s.textContent = `
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');

    @keyframes fadeIn { from{opacity:0} to{opacity:1} }
    @keyframes spin-r { to{transform:rotate(360deg)} }
    @keyframes cpToastIn { from{opacity:0;transform:scale(.96) translateY(12px)} to{opacity:1;transform:scale(1) translateY(0)} }
    @keyframes cpShimmer { 0%{background-position:-400px 0} 100%{background-position:400px 0} }

    .stg-skeleton {
      background: linear-gradient(90deg, ${G.hover} 25%, ${G.borderLight} 50%, ${G.hover} 75%);
      background-size: 800px 100%; animation: cpShimmer 1.4s ease-in-out infinite; border-radius: 6px;
    }

    .cp-toast-wrap { position:fixed;bottom:96px;left:50%;z-index:9999;display:flex;flex-direction:column;gap:10px;align-items:center;pointer-events:none;transform:translateX(-50%); }
    .cp-toast { display:flex;align-items:flex-start;gap:10px;padding:12px 18px;border-radius:12px;font-family:'Inter',sans-serif;font-size:13px;font-weight:600;animation:cpToastIn .22s cubic-bezier(.4,0,.2,1);max-width:min(520px,90vw);line-height:1.45;pointer-events:auto; }
    .cp-toast svg { margin-top:2px; flex-shrink:0; }
    .cp-toast.success { background:linear-gradient(135deg,${G.meadow},${G.meadowDeep});color:#fff;box-shadow:0 8px 24px rgba(0,0,0,0.3);border:1px solid ${G.meadowBorder}; }
    .cp-toast.info    { background:var(--surface);color:var(--ink);border:1px solid var(--border);box-shadow:0 8px 24px rgba(0,0,0,0.2); }
    .cp-toast.error   { background:var(--surface);color:${RED};border:1.5px solid #FECACA;box-shadow:0 8px 24px rgba(220,38,38,0.15); }

    /* overflow stays visible so help popovers are never clipped */
    .stg-card {
      background: var(--surface); border-radius: 12px; border: 1px solid ${G.border};
      box-shadow: 0 2px 8px rgba(0,0,0,0.03); display: flex; flex-direction: column; margin-bottom: 24px;
    }
    .stg-card-head {
      display: flex; align-items: center; gap: 14px; padding: 18px 24px;
      border-bottom: 1px solid ${G.border}; background: ${G.surface}; flex-wrap: wrap; border-radius: 12px 12px 0 0;
    }
    .stg-card-body { padding: 24px; }
    .stg-icon-box { width: 40px; height: 40px; border-radius: 10px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
    .stg-icon-box img { width: 22px; height: 22px; object-fit: contain; display: block; }

    .day-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .day-btn {
      flex: 1; min-width: 88px; padding: 13px 10px; border-radius: 10px;
      border: 1px solid ${G.border}; background: var(--surface); color: ${G.muted};
      font-family: 'Inter', sans-serif; cursor: pointer; transition: all 0.15s;
      display: flex; flex-direction: column; align-items: center; gap: 3px;
    }
    .day-btn:hover:not(.active) { border-color: ${G.meadowBorder}; background: ${G.hover}; color: ${G.ink}; }
    .day-btn.active { background: ${G.meadowSoft}; border-color: ${G.meadow}; color: var(--meadow-text); box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
    .day-btn-title { font-size: 13px; font-weight: 700; }
    .day-btn-sub { font-size: 10.5px; font-weight: 500; opacity: 0.8; }

    .cp-sel {
      padding: 9px 12px; border-radius: 10px; border: 1px solid ${G.border};
      font-family: 'Inter',sans-serif; font-size: 12.5px; color: ${G.ink};
      background: var(--surface); outline: none; transition: all 0.15s ease; width: 100%;
      box-sizing: border-box; appearance:none; cursor:pointer; padding-right:32px;
      background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236B8C7A' stroke-width='2.5'%3E%3Cpolyline points='6 9 12 15 18 9'/%3E%3C/svg%3E");
      background-repeat:no-repeat; background-position:right 12px center;
    }
    .cp-sel:focus { border-color: var(--meadow); box-shadow:0 0 0 3px rgba(0,0,0,0.1); }
    .cp-sel.bad { border-color: ${RED}; }
    .cp-sel:disabled { opacity: .55; cursor: default; }

    .btn-outline { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; border: 1px solid ${G.border}; font-family: 'Inter', sans-serif; font-size: 12.5px; font-weight: 600; cursor: pointer; background: var(--surface); color: ${G.muted}; transition: all 0.13s; }
    .btn-outline:hover:not(:disabled) { background: ${G.hover}; color: ${G.ink}; border-color: ${G.meadowBorder}; }
    .btn-outline:disabled { opacity: .55; cursor: not-allowed; }

    .btn-primary { display: inline-flex; align-items: center; gap: 6px; padding: 8px 20px; border-radius: 8px; border: none; font-family: 'Inter',sans-serif; font-size: 12.5px; font-weight: 700; cursor: pointer; transition: all .15s; background: linear-gradient(135deg,${G.meadow},${G.meadowDeep}); color: #fff; box-shadow: 0 3px 10px rgba(0,0,0,0.25); }
    .btn-primary:hover:not(:disabled) { box-shadow: 0 5px 14px rgba(0,0,0,0.35); transform: translateY(-1px); }
    .btn-primary:disabled { opacity: .5; cursor: not-allowed; transform: none; box-shadow: none; }

    .stg-sticky-save { position: sticky; bottom: 16px; z-index: 50; margin-top: 8px; }

    @media (max-width: 767px) {
      .stg-card-head { padding: 14px 16px; gap: 10px; }
      .stg-card-body { padding: 16px; }
      .day-btn { min-width: 68px; padding: 10px 6px; }
      .stg-sticky-save { bottom: 8px; }
    }
  `
  document.head.appendChild(s)
}

/* ─── Helpers ─────────────────────────────────────────────────────────────── */
const fmt12 = h => fmtHourSlot(h)

function useToast() {
  const [toasts, setToasts] = useState([])
  const toast = useCallback((message, type = 'info', duration = 3500) => {
    const id = Date.now() + Math.random()
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), duration)
  }, [])
  return { toasts, toast }
}

/** Turns whatever the API threw (an axios error) into a list of readable lines. */
function errorLines(err) {
  let message = 'Something went wrong while saving. Please try again.'
  const status = err?.response?.status
  const d = err?.response?.data?.detail ?? err?.response?.data?.message
  if (typeof d === 'string' && d.trim()) message = d
  else if (Array.isArray(d)) message = d.map(x => x?.msg || String(x)).join('\n')
  else if (status === 403 || status === 401) message = 'You do not have permission to change settings. Please sign in again.'
  else if (err?.code === 'ERR_NETWORK') message = 'Could not reach the server. Check your connection and try again.'
  else if (err?.message) message = err.message
  return message.split('\n').map(x => x.trim()).filter(Boolean)
}

function Skel({ w = '100%', h = 14, r = 6, style = {} }) {
  return <div className="stg-skeleton" style={{ width: w, height: h, borderRadius: r, ...style }} />
}

const Icon = {
  alert: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>,
  check: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>,
  spin: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin-r .8s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56" /></svg>,
}

function ToastContainer({ toasts }) {
  return (
    <div className="cp-toast-wrap" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`cp-toast ${t.type}`}>
          {t.type === 'success' ? Icon.check : t.type === 'error' ? Icon.alert : null}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  )
}

/** Inline problem / heads-up lines shown right under the control that caused them. */
function Notes({ items, server = [] }) {
  if (!items.length && !server.length) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 14 }}>
      {server.length > 0 && (
        <div role="alert" style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(220,38,38,.08)', border: `1px solid ${RED}`, color: RED, fontSize: 12.5, fontWeight: 600 }}>
          <div style={{ fontWeight: 800, marginBottom: 2 }}>The server did not accept this:</div>
          {server.map((m, i) => <div key={i}>{m}</div>)}
        </div>
      )}
      {items.map(i => {
        const err = i.level === 'error'
        return (
          <div key={i.id} role={err ? 'alert' : 'status'} style={{
            padding: '10px 12px', borderRadius: 10, display: 'flex', gap: 10, alignItems: 'flex-start',
            background: err ? 'rgba(220,38,38,.07)' : 'rgba(245,158,11,.09)',
            border: `1px solid ${err ? 'rgba(220,38,38,.5)' : 'rgba(245,158,11,.55)'}`,
            color: err ? RED : AMBER,
          }}>
            <span style={{ marginTop: 1 }}>{Icon.alert}</span>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 800 }}>{i.message}</div>
              {i.hint && <div style={{ fontSize: 12, color: G.muted, fontWeight: 500, marginTop: 2, lineHeight: 1.45 }}>{i.hint}</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function SubHead({ title, tip, right, hint }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 14.5, fontWeight: 800, color: G.ink }}>{title}</span>
          {tip}
        </div>
        {hint && <div style={{ fontSize: 12.5, color: G.muted, marginTop: 3 }}>{hint}</div>}
      </div>
      {right}
    </div>
  )
}

/* ─── Main Page ───────────────────────────────────────────────────────────── */
export default function SettingsPage() {
  const { toasts, toast } = useToast()

  const [activeTheme, setActiveTheme] = useState('default')
  const [isDarkMode, setIsDarkMode] = useState(false)

  const availableThemes = [
    { id: 'default',    name: 'Meadow Green', color: '#15803D' },
    { id: 'ccs-orange', name: 'CCS Orange',   color: '#F97316' },
    { id: 'ceas-blue',  name: 'CEAS Blue',    color: '#0F2B6B' },
    { id: 'chtm-pink',  name: 'CHTM Pink',    color: '#EC4899' },
    { id: 'cahs-red',   name: 'CAHS Red',     color: '#DC1414' },
    { id: 'cba-yellow', name: 'CBA Yellow',   color: '#FFD426' },
    { id: 'blue',       name: 'Ocean Blue',   color: '#1D4ED8' },
    { id: 'purple',     name: 'Royal Purple', color: '#7E22CE' },
    { id: 'rose',       name: 'Rose Red',     color: '#BE123C' },
    { id: 'amber',      name: 'Sunset Amber', color: '#B45309' },
    { id: 'teal',       name: 'Teal',         color: '#0F766E' },
    { id: 'indigo',     name: 'Indigo',       color: '#4338CA' },
    { id: 'crimson',    name: 'Crimson',      color: '#B91C1C' },
    { id: 'slate',      name: 'Slate Gray',   color: '#334155' },
  ]

  useEffect(() => {
    const root = document.documentElement
    setActiveTheme(root.getAttribute('data-theme') || 'default')
    setIsDarkMode(root.getAttribute('data-mode') === 'dark')
  }, [])

  const handleModeChange = dark => {
    setIsDarkMode(dark)
    const root = document.documentElement
    if (dark) { root.setAttribute('data-mode', 'dark'); localStorage.setItem('agy-mode', 'dark') }
    else { root.removeAttribute('data-mode'); localStorage.setItem('agy-mode', 'light') }
  }

  const handleThemeChange = t => {
    setActiveTheme(t)
    localStorage.setItem('agy-theme', t)
    if (t === 'default') document.documentElement.removeAttribute('data-theme')
    else document.documentElement.setAttribute('data-theme', t)
    toast('Theme updated', 'success', 1800)
  }

  const { TourElement, startTour } = useTour('adminSettings', [
    {
      target: '#tour-stg-days .day-row',
      title: 'Active days',
      content: 'Switch on the days classes may be scheduled. At least one day must stay on. The scheduler only places sections on the days selected here.',
      disableBeacon: true,
    },
    {
      target: '#tour-stg-time .cp-sel',
      title: 'School hours',
      content: 'Set when the day opens and closes. Everything in between is split into 30-minute slots the scheduler can use.',
    },
    {
      target: '#tour-stg-lunch',
      title: 'Lunch break',
      content: 'Configure your department’s midday break (for example 11:30 AM–12:30 PM or 12:00 PM–1:00 PM). Used by the scheduler, manual placement, room usage, and policy checks.',
    },
    {
      target: '#tour-stg-unit-hours',
      title: 'Unit-to-hour conversion',
      content: 'Adjust how many weekly contact hours each lecture unit or lab unit counts for (default: 1h lecture, 3h lab). Used by the solver, Load Plan, and Readiness checks.',
    },
    {
      target: '#tour-stg-workload',
      title: 'Faculty workload caps & working hours',
      content: 'Set full-time prep tiers, part-time ceiling and buffer, inside-window excess allowance, and standard working hours. Changes sync across Dean, Program Chair, Faculty, Load Plan, and PDF exports.',
    },
    {
      target: '#tour-stg-policy',
      title: 'Placement rules',
      content: 'Choose a group (GEC, Majors, NSTP, PE) and decide which days and start times it may use. Click any small "i" for a plain explanation.',
    },
    {
      target: '#tour-stg-theme',
      title: 'Appearance',
      content: 'Pick an accent color and switch between light and dark mode. This is saved on this device only.',
    },
    {
      target: '#tour-stg-dept',
      title: 'Department profile & programs',
      content: 'Set your college\'s full name, official seal for PDF and Excel exports, and the degree programs managed by your department.',
    },
    {
      target: '#tour-stg-minor-prefixes',
      title: 'Minor / external course prefixes',
      content: 'Choose which course code prefixes (such as GEC, PE, PATHFIT, or NSTP) are treated as minor or other-department courses so they remain TBA unless a specialist is assigned.',
    },
  ])

  /* Current + original state (for dirty checking) */
  const [days, setDays] = useState(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])
  const [startHour, setStartHour] = useState(7)
  const [endHour, setEndHour] = useState(21)
  const [originalDays, setOriginalDays] = useState(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'])
  const [originalStart, setOriginalStart] = useState(7)
  const [originalEnd, setOriginalEnd] = useState(21)

  const [policy, setPolicy] = useState(null)
  const [originalPolicy, setOriginalPolicy] = useState(null)
  const [defaultPolicy, setDefaultPolicy] = useState(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [serverErrors, setServerErrors] = useState({ days: [], time: [], policy: [] })
  const [showAllIssues, setShowAllIssues] = useState(false)

  useEffect(() => {
    Promise.all([
      getDays().catch(() => null),
      getTime().catch(() => null),
      getSchedulingPolicy().catch(() => null),
    ]).then(([d, t, p]) => {
      if (Array.isArray(d?.days)) { setDays(d.days); setOriginalDays(d.days) }
      if (t?.start_time != null) { setStartHour(t.start_time); setOriginalStart(t.start_time) }
      if (t?.end_time != null) { setEndHour(t.end_time); setOriginalEnd(t.end_time) }
      if (p?.policy) {
        setPolicy(p.policy)
        setOriginalPolicy(JSON.parse(JSON.stringify(p.policy)))
        if (p.default) setDefaultPolicy(p.default)
      }
    }).finally(() => setLoading(false))
  }, [])

  function toggleDay(day) {
    setServerErrors(e => ({ ...e, days: [] }))
    setDays(prev => {
      const next = prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day]
      return next.sort((a, b) => ALL_DAYS.indexOf(a) - ALL_DAYS.indexOf(b))
    })
  }

  /* Dirty state, per section */
  const daysChanged = useMemo(() => days.join(',') !== originalDays.join(','), [days, originalDays])
  const timeChanged = useMemo(() => startHour !== originalStart || endHour !== originalEnd, [startHour, originalStart, endHour, originalEnd])
  const policyChanged = useMemo(() => !!policy && !!originalPolicy && JSON.stringify(policy) !== JSON.stringify(originalPolicy), [policy, originalPolicy])
  const hasUnsavedChanges = daysChanged || timeChanged || policyChanged
  const { pendingLeaveAction, confirmLeave, cancelLeave } = useUnsavedChangesGuard(hasUnsavedChanges, 'settingsUnsavedGuard')

  /* Live validation of the whole draft (days + hours + rules together) */
  const issues = useMemo(() => validateDraft({ policy, days, startHour, endHour }), [policy, days, startHour, endHour])
  const blocking = issues.filter(i => i.level === 'error')
  const notes = issues.filter(i => i.level === 'warn')
  const daysIssues = issues.filter(i => i.scope === 'days')
  const timeIssues = issues.filter(i => i.scope === 'time')
  const lunchIssues = issues.filter(i => i.scope === 'lunch')
  const workloadIssues = issues.filter(i => i.scope === 'workload')
  const policyIssues = issues.filter(i => i.scope === 'policy')

  const lunchChanged = useMemo(() => {
    if (!policy || !originalPolicy) return false
    return (policy.lunchStart ?? DEFAULT_LUNCH.start) !== (originalPolicy.lunchStart ?? DEFAULT_LUNCH.start)
      || (policy.lunchEnd ?? DEFAULT_LUNCH.end) !== (originalPolicy.lunchEnd ?? DEFAULT_LUNCH.end)
  }, [policy, originalPolicy])
  const workloadChanged = useMemo(() => {
    if (!policy || !originalPolicy) return false
    return JSON.stringify(getWorkloadRules(policy)) !== JSON.stringify(getWorkloadRules(originalPolicy))
  }, [policy, originalPolicy])
  const rulesOnlyChanged = policyChanged && JSON.stringify(policy?.categories) !== JSON.stringify(originalPolicy?.categories)
  const unitHoursChanged = policyChanged && (
    (policy?.lectureHoursPerUnit ?? 1) !== (originalPolicy?.lectureHoursPerUnit ?? 1)
    || (policy?.labHoursPerUnit ?? 3) !== (originalPolicy?.labHoursPerUnit ?? 3)
  )
  const dirtyLabels = [
    daysChanged && 'days',
    timeChanged && 'hours',
    lunchChanged && 'lunch break',
    unitHoursChanged && 'unit hours',
    workloadChanged && 'workload caps',
    rulesOnlyChanged && 'placement rules',
  ].filter(Boolean)

  function discardAll() {
    setDays([...originalDays])
    setStartHour(originalStart)
    setEndHour(originalEnd)
    if (originalPolicy) setPolicy(JSON.parse(JSON.stringify(originalPolicy)))
    setServerErrors({ days: [], time: [], policy: [] })
  }

  function resetPolicyToDefault() {
    if (!defaultPolicy) return
    setPolicy(JSON.parse(JSON.stringify(defaultPolicy)))
    toast('Default rules loaded. Press Save changes to apply them.', 'info')
  }

  function applyFix(issue) {
    const out = issue.fix({ policy, days })
    if (out.policy) setPolicy(out.policy)
    if (out.days) setDays(out.days)
    toast('Fixed. Review it, then save.', 'success', 2200)
  }

  async function handleSaveAll() {
    if (blocking.length) {
      setShowAllIssues(true)
      toast(`Fix ${blocking.length} problem${blocking.length === 1 ? '' : 's'} before saving.`, 'error')
      return
    }
    setSaving(true)
    setServerErrors({ days: [], time: [], policy: [] })
    const saved = []
    // Days and hours first: the rules are checked against them.
    try {
      if (daysChanged) {
        const res = await saveDays({ days })
        const clean = Array.isArray(res?.days) ? res.days : days
        setDays(clean); setOriginalDays([...clean]); saved.push('days')
      }
    } catch (err) {
      setServerErrors(e => ({ ...e, days: [] }))
      const lines = errorLines(err)
      setServerErrors({ days: lines, time: [], policy: [] })
      toast(`Days not saved: ${lines[0]}`, 'error', 6000)
      setSaving(false)
      return
    }
    try {
      if (timeChanged) {
        await saveTime({ start_time: startHour, end_time: endHour })
        setOriginalStart(startHour); setOriginalEnd(endHour); saved.push('hours')
      }
    } catch (err) {
      const lines = errorLines(err)
      setServerErrors({ days: [], time: lines, policy: [] })
      toast(`Hours not saved: ${lines[0]}`, 'error', 6000)
      setSaving(false)
      return
    }
    try {
      if (policyChanged) {
        const res = await saveSchedulingPolicy({
          policy,
          context: { days, start_time: startHour, end_time: endHour },
        })
        const final = res?.policy || policy
        setPolicy(final)
        setOriginalPolicy(JSON.parse(JSON.stringify(final)))
        emitSchedulingPolicyUpdated(final)
        saved.push('department rules')
      }
    } catch (err) {
      const lines = errorLines(err)
      setServerErrors({ days: [], time: [], policy: lines })
      toast(`Placement rules not saved: ${lines[0]}`, 'error', 6000)
      setSaving(false)
      return
    }
    toast(saved.length ? `Saved ${saved.join(', ')}.` : 'Nothing to save.', saved.length ? 'success' : 'info')
    setSaving(false)
  }

  const hourSpan = endHour - startHour
  const slots = Math.max(0, hourSpan * 2)
  const startOptions = Array.from({ length: 24 }, (_, i) => i)
  const endOptions = Array.from({ length: 23 }, (_, i) => i + 1)
  const timeBad = timeIssues.some(i => i.level === 'error')

  return (
    <div className="page stg-page" style={{ padding: 'clamp(14px, 3vw, 28px) clamp(12px, 3vw, 32px)', background: G.bg, minHeight: '100%', fontFamily: "'Inter', sans-serif", display: 'flex', flexDirection: 'column' }}>
      {TourElement}
      <div style={{ flex: 1, maxWidth: 980, width: '100%', margin: '0 auto' }}>

        {/* Needs-attention banner */}
        {!loading && (blocking.length > 0 || notes.length > 0) && (
          <div style={{
            marginBottom: 20, padding: '12px 16px', borderRadius: 12,
            background: blocking.length ? 'rgba(220,38,38,.07)' : 'rgba(245,158,11,.09)',
            border: `1px solid ${blocking.length ? 'rgba(220,38,38,.5)' : 'rgba(245,158,11,.55)'}`,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 800, color: blocking.length ? RED : AMBER }}>
                {Icon.alert}
                {blocking.length > 0
                  ? `${blocking.length} problem${blocking.length === 1 ? '' : 's'} to fix before you can save${notes.length ? `, and ${notes.length} note${notes.length === 1 ? '' : 's'}` : ''}`
                  : `${notes.length} thing${notes.length === 1 ? '' : 's'} worth a look (you can still save)`}
              </div>
              <button type="button" className="btn-outline" style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => setShowAllIssues(o => !o)}>
                {showAllIssues ? 'Hide' : 'Show'}
              </button>
            </div>
            {showAllIssues && (
              <ul style={{ margin: '10px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: G.ink }}>
                {[...blocking, ...notes].map(i => (
                  <li key={i.id}>
                    <strong style={{ color: i.level === 'error' ? RED : AMBER }}>{i.scope === 'policy' ? `${CATEGORY_META[i.cat]?.title || i.cat}: ` : i.scope === 'days' ? 'Days: ' : i.scope === 'lunch' ? 'Lunch: ' : i.scope === 'workload' ? 'Workload: ' : 'Hours: '}</strong>
                    {i.message}
                    {i.fix && <button type="button" className="pc-link" style={{ marginLeft: 8 }} onClick={() => applyFix(i)}>{i.fixLabel || 'Fix it'}</button>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* ═════════ Card 1: When can classes happen? ═════════ */}
        <div className="stg-card">
          <div className="stg-card-head">
            <div className="stg-icon-box" style={{ background: G.hover, border: `1px solid ${G.border}` }}>
              <img src={iconDays} alt="" />
            </div>
            <div style={{ flex: 1, minWidth: 220 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: G.ink }}>When can classes happen?</div>
              <div style={{ fontSize: 12.5, color: G.muted, marginTop: 2 }}>The days of the week and the hours of the day the scheduler can use.</div>
            </div>
          </div>

          <div className="stg-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            {/* Days */}
            <div id="tour-stg-days">
              <SubHead
                title="Active days"
                hint={loading ? ' ' : `${days.length} of 7 days on`}
                tip={(
                  <InfoTip title="Active days" example="Switch off Sunday if nobody holds classes then. Switch on Saturday if you run weekend classes.">
                    Only days that are switched on are used by the scheduler. Placement rules below can only use these days.
                  </InfoTip>
                )}
              />
              <div className="day-row">
                {loading
                  ? Array.from({ length: 7 }).map((_, i) => <Skel key={i} h={58} r={10} style={{ flex: 1, minWidth: 88 }} />)
                  : ALL_DAYS.map(day => {
                    const on = days.includes(day)
                    return (
                      <button key={day} type="button" aria-pressed={on} className={`day-btn ${on ? 'active' : ''}`} onClick={() => toggleDay(day)}>
                        <span className="day-btn-title">{day.slice(0, 3)}</span>
                        <span className="day-btn-sub">{on ? 'On' : 'Off'}</span>
                      </button>
                    )
                  })}
              </div>
              {!loading && <Notes items={daysIssues} server={serverErrors.days} />}
            </div>

            <div style={{ height: 1, background: G.border }} />

            {/* Hours */}
            <div id="tour-stg-time">
              <SubHead
                title="School hours"
                hint="When the day opens and closes."
                tip={(
                  <InfoTip title="School hours" example="7:00 AM to 9:00 PM is 14 hours, which gives 28 half-hour slots every day.">
                    Classes are placed in 30-minute slots between opening and closing. A short day leaves few slots, so the scheduler may not manage to fit every class.
                    Start times in the placement rules must fall inside these hours.
                  </InfoTip>
                )}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 16 }}>
                <div>
                  <label htmlFor="stg-open" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Opens at</label>
                  {loading ? <Skel h={38} r={10} /> : (
                    <select id="stg-open" className={`cp-sel${timeBad ? ' bad' : ''}`} value={startHour} onChange={e => { setServerErrors(s => ({ ...s, time: [] })); setStartHour(parseInt(e.target.value, 10)) }}>
                      {startOptions.map(h => <option key={h} value={h}>{fmt12(h)}</option>)}
                    </select>
                  )}
                </div>
                <div>
                  <label htmlFor="stg-close" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Closes at</label>
                  {loading ? <Skel h={38} r={10} /> : (
                    <select id="stg-close" className={`cp-sel${timeBad ? ' bad' : ''}`} value={endHour} onChange={e => { setServerErrors(s => ({ ...s, time: [] })); setEndHour(parseInt(e.target.value, 10)) }}>
                      {endOptions.map(h => <option key={h} value={h}>{fmt12(h)}</option>)}
                    </select>
                  )}
                </div>
              </div>
              {!loading && !timeBad && (
                <div style={{ marginTop: 14, padding: '11px 14px', borderRadius: 10, background: G.bg, border: `1px solid ${G.borderLight}`, fontSize: 12.5, color: G.muted, display: 'flex', alignItems: 'center', gap: 10 }}>
                  <img src={iconTime} alt="" style={{ width: 16, height: 16, objectFit: 'contain', opacity: 0.8 }} />
                  <span>
                    Classes run from <strong style={{ color: G.ink }}>{fmt12(startHour)}</strong> to <strong style={{ color: G.ink }}>{fmt12(endHour)}</strong>:
                    {' '}<strong style={{ color: G.ink }}>{hourSpan} hours</strong>, or <strong style={{ color: G.ink }}>{slots}</strong> half-hour slots a day.
                  </span>
                </div>
              )}
              {!loading && <Notes items={timeIssues} server={serverErrors.time} />}
            </div>

            <div style={{ height: 1, background: G.borderLight }} />

            {/* Lunch break */}
            <div id="tour-stg-lunch">
              <SubHead
                title="Lunch break"
                tip={(
                  <InfoTip title="Lunch break" example="Use 11:30 AM – 12:30 PM or 12:00 PM – 1:00 PM depending on your college schedule.">
                    Defines the midday break used by the solver (when “Never overlap lunch” is enabled), Manual Placement shading, policy audit, and room capacity estimates.
                  </InfoTip>
                )}
                right={!loading && policy && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {[[11.5, 12.5, '11:30 AM – 12:30 PM'], [12.0, 13.0, '12:00 PM – 1:00 PM']].map(([ls, le, lbl]) => {
                      const active = (policy.lunchStart ?? DEFAULT_LUNCH.start) === ls && (policy.lunchEnd ?? DEFAULT_LUNCH.end) === le
                      return (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => {
                            setServerErrors(s => ({ ...s, policy: [] }))
                            setPolicy(p => p ? { ...p, lunchStart: ls, lunchEnd: le } : p)
                          }}
                          style={{
                            padding: '5px 10px', borderRadius: 8, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                            border: `1px solid ${active ? G.meadow : G.border}`,
                            background: active ? G.meadowSoft : G.surface,
                            color: active ? 'var(--meadow-text)' : G.muted,
                          }}
                        >
                          {lbl}
                        </button>
                      )
                    })}
                  </div>
                )}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 16 }}>
                <div>
                  <label htmlFor="stg-lunch-start" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Lunch starts</label>
                  {loading || !policy ? <Skel h={38} r={10} /> : (
                    <select
                      id="stg-lunch-start"
                      className={`cp-sel${lunchIssues.some(i => i.level === 'error') ? ' bad' : ''}`}
                      value={Number(policy.lunchStart ?? DEFAULT_LUNCH.start)}
                      onChange={e => {
                        const v = parseFloat(e.target.value)
                        setServerErrors(s => ({ ...s, policy: [] }))
                        setPolicy(p => p ? { ...p, lunchStart: v } : p)
                      }}
                    >
                      {Array.from({ length: 48 }, (_, i) => i * 0.5).map(h => <option key={h} value={h}>{fmt12(h)}</option>)}
                    </select>
                  )}
                </div>
                <div>
                  <label htmlFor="stg-lunch-end" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Lunch ends</label>
                  {loading || !policy ? <Skel h={38} r={10} /> : (
                    <select
                      id="stg-lunch-end"
                      className={`cp-sel${lunchIssues.some(i => i.level === 'error') ? ' bad' : ''}`}
                      value={Number(policy.lunchEnd ?? DEFAULT_LUNCH.end)}
                      onChange={e => {
                        const v = parseFloat(e.target.value)
                        setServerErrors(s => ({ ...s, policy: [] }))
                        setPolicy(p => p ? { ...p, lunchEnd: v } : p)
                      }}
                    >
                      {Array.from({ length: 48 }, (_, i) => (i + 1) * 0.5).map(h => <option key={h} value={h}>{fmt12(h)}</option>)}
                    </select>
                  )}
                </div>
              </div>
              {!loading && policy && !lunchIssues.some(i => i.level === 'error') && (() => {
                const lw = getLunchWindow(policy)
                return (
                  <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: G.bg, border: `1px solid ${G.borderLight}`, fontSize: 12, color: G.muted }}>
                    Midday break: <strong style={{ color: G.ink }}>{fmtWindowFull(lw.start, lw.end)}</strong> ({lw.duration} {lw.duration === 1 ? 'hour' : 'hours'}).
                  </div>
                )
              })()}
              {!loading && <Notes items={lunchIssues} />}
            </div>

            <div style={{ height: 1, background: G.borderLight }} />

            <div id="tour-stg-unit-hours">
              <SubHead
                title="Unit-to-hour conversion"
                tip={(
                  <InfoTip title="Unit-to-hour conversion" example="Default: 1 lecture unit = 1 hour/week, 1 lab unit = 3 hours/week (so a 2 lec + 1 lab course = 5 hours/week).">
                    Controls how course lecture and lab units convert into weekly contact hours for the timetable solver, Manual Placement, Load Plan, and Readiness checks. Values snap to 0.5-hour slots.
                  </InfoTip>
                )}
              />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 16 }}>
                <div>
                  <label htmlFor="stg-lec-mult" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>
                    1 Lecture unit equals
                  </label>
                  {loading || !policy ? <Skel h={38} r={10} /> : (
                    <select
                      id="stg-lec-mult"
                      className="cp-sel"
                      value={Number(policy.lectureHoursPerUnit ?? 1)}
                      onChange={e => {
                        const v = parseFloat(e.target.value)
                        setServerErrors(s => ({ ...s, policy: [] }))
                        setPolicy(p => p ? { ...p, lectureHoursPerUnit: v } : p)
                      }}
                    >
                      {[0.5, 1, 1.5, 2, 2.5, 3, 4].map(h => (
                        <option key={h} value={h}>{h} {h === 1 ? 'hour' : 'hours'} / week</option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label htmlFor="stg-lab-mult" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>
                    1 Lab unit equals
                  </label>
                  {loading || !policy ? <Skel h={38} r={10} /> : (
                    <select
                      id="stg-lab-mult"
                      className="cp-sel"
                      value={Number(policy.labHoursPerUnit ?? 3)}
                      onChange={e => {
                        const v = parseFloat(e.target.value)
                        setServerErrors(s => ({ ...s, policy: [] }))
                        setPolicy(p => p ? { ...p, labHoursPerUnit: v } : p)
                      }}
                    >
                      {[0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6].map(h => (
                        <option key={h} value={h}>{h} {h === 1 ? 'hour' : 'hours'} / week</option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
              {!loading && policy && (
                <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: G.bg, border: `1px solid ${G.borderLight}`, fontSize: 12, color: G.muted, lineHeight: 1.45 }}>
                  Example: a <strong style={{ color: G.ink }}>2 lec + 1 lab</strong> course schedules as{' '}
                  <strong style={{ color: G.ink }}>
                    {Number(((2 * Number(policy.lectureHoursPerUnit ?? 1)) + Number(policy.labHoursPerUnit ?? 3)).toFixed(1))} contact hours/week
                  </strong>
                  . Faculty load caps are counted in contact hours and apply to future generations.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ═════════ Card 2: Faculty Workload Caps & Working Hours ═════════ */}
        {(() => {
          const wl = getWorkloadRules(policy)
          const rawWl = policy?.workload || DEFAULT_WORKLOAD
          const isDefaultWl = JSON.stringify(wl) === JSON.stringify({ ...DEFAULT_WORKLOAD, partTimeHardMax: DEFAULT_WORKLOAD.partTimeCap + DEFAULT_WORKLOAD.partTimeBuffer })
          const setWl = (field, value) => {
            setServerErrors(s => ({ ...s, policy: [] }))
            setPolicy(p => p ? { ...p, workload: { ...DEFAULT_WORKLOAD, ...(p.workload || {}), [field]: value } } : p)
          }
          const earlyH = Math.max(0, Math.min(endHour, wl.regularStart) - startHour)
          const lateH = Math.max(0, endHour - Math.max(startHour, wl.regularEnd))
          const dailyOutside = Math.round((earlyH + lateH) * 100) / 100
          const weeklyOutside = Math.round(dailyOutside * days.length * 100) / 100
          const wlBad = workloadIssues.some(i => i.level === 'error')
          const inputStyle = {
            width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10,
            border: `1px solid ${G.border}`, background: 'var(--surface)', color: G.ink,
            fontFamily: "'Inter', sans-serif", fontSize: 13, fontWeight: 700, outline: 'none',
          }
          return (
            <div id="tour-stg-workload" className="stg-card">
              <div className="stg-card-head">
                <div className="stg-icon-box" style={{ background: G.meadowSoft, border: `1px solid ${G.meadowBorder}`, color: 'var(--meadow-text)' }}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </svg>
                </div>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 16, fontWeight: 800, color: G.ink }}>Faculty workload caps & working hours</div>
                  <div style={{ fontSize: 12.5, color: G.muted, marginTop: 2 }}>Institutional unit limits and standard window synced across Dean, Program Chair, Faculty, Load Plan, and exports.</div>
                </div>
                {!loading && policy && !isDefaultWl && (
                  <button
                    type="button"
                    className="btn-outline"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    onClick={() => {
                      setServerErrors(s => ({ ...s, policy: [] }))
                      setPolicy(p => p ? { ...p, workload: { ...DEFAULT_WORKLOAD } } : p)
                    }}
                  >
                    Reset defaults
                  </button>
                )}
              </div>

              <div className="stg-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                {/* Full-time prep tiers */}
                <div>
                  <SubHead
                    title="Full-time regular caps (by prep count)"
                    tip={(
                      <InfoTip title="Prep tiers" example="Default: 24u (1–2 unique titles), 21u (3–4), 18u (5+). Must decrease or stay equal as preps increase.">
                        One prep equals one unique course title (not course code). Administrative deloading is subtracted from the regular cap.
                      </InfoTip>
                    )}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 14 }}>
                    {[
                      ['fullTimeTier1Cap', '1–2 preps (units)'],
                      ['fullTimeTier2Cap', '3–4 preps (units)'],
                      ['fullTimeTier3Cap', '5+ preps (units)'],
                    ].map(([field, label]) => (
                      <div key={field}>
                        <label htmlFor={`stg-wl-${field}`} style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>{label}</label>
                        {loading || !policy ? <Skel h={38} r={10} /> : (
                          <input
                            id={`stg-wl-${field}`}
                            type="number"
                            min={3}
                            max={48}
                            step={0.5}
                            style={inputStyle}
                            value={rawWl[field] ?? DEFAULT_WORKLOAD[field]}
                            onChange={e => setWl(field, e.target.value === '' ? '' : parseFloat(e.target.value))}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ height: 1, background: G.borderLight }} />

                {/* Part-time ceiling & inside excess allowance */}
                <div>
                  <SubHead
                    title="Part-time ceiling & excess allowance"
                    tip={(
                      <InfoTip title="Part-time & excess rules" example="Part-time default: 15u + 3u buffer = 18u hard ceiling. Full-time excess beyond 6u must sit outside standard hours.">
                        Part-time faculty cannot exceed their regular cap plus buffer (deloading included). Full-time faculty have no hard max, but excess past the inside allowance must go outside standard working hours.
                      </InfoTip>
                    )}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))', gap: 14 }}>
                    <div>
                      <label htmlFor="stg-wl-ptCap" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Part-time regular cap</label>
                      {loading || !policy ? <Skel h={38} r={10} /> : (
                        <input
                          id="stg-wl-ptCap"
                          type="number"
                          min={1}
                          max={36}
                          step={0.5}
                          style={inputStyle}
                          value={rawWl.partTimeCap ?? DEFAULT_WORKLOAD.partTimeCap}
                          onChange={e => setWl('partTimeCap', e.target.value === '' ? '' : parseFloat(e.target.value))}
                        />
                      )}
                    </div>
                    <div>
                      <label htmlFor="stg-wl-ptBuf" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>
                        Part-time buffer
                      </label>
                      {loading || !policy ? <Skel h={38} r={10} /> : (
                        <>
                          <input
                            id="stg-wl-ptBuf"
                            type="number"
                            min={0}
                            max={12}
                            step={0.5}
                            style={inputStyle}
                            value={rawWl.partTimeBuffer ?? DEFAULT_WORKLOAD.partTimeBuffer}
                            onChange={e => setWl('partTimeBuffer', e.target.value === '' ? '' : parseFloat(e.target.value))}
                          />
                          <div style={{ fontSize: 11.5, color: G.muted, marginTop: 5 }}>
                            Hard ceiling: <strong style={{ color: G.ink }}>{wl.partTimeHardMax}u</strong>
                          </div>
                        </>
                      )}
                    </div>
                    <div>
                      <label htmlFor="stg-wl-inAllow" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>
                        Full-time excess inside window
                      </label>
                      {loading || !policy ? <Skel h={38} r={10} /> : (
                        <input
                          id="stg-wl-inAllow"
                          type="number"
                          min={0}
                          max={24}
                          step={0.5}
                          style={inputStyle}
                          value={rawWl.fullTimeInsideExcess ?? DEFAULT_WORKLOAD.fullTimeInsideExcess}
                          onChange={e => setWl('fullTimeInsideExcess', e.target.value === '' ? '' : parseFloat(e.target.value))}
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ height: 1, background: G.borderLight }} />

                {/* Standard working window */}
                <div>
                  <SubHead
                    title="Standard working hours"
                    tip={(
                      <InfoTip title="Standard working window" example="Default: 8:00 AM to 5:00 PM. Classes ending by 8:00 AM or starting at/after 5:00 PM count as outside.">
                        Used to classify full-time excess teaching load as inside vs outside regular hours across the solver, Load Plan, Manual Placement, Faculty Profile, and PDF load sheet.
                      </InfoTip>
                    )}
                  />
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 16 }}>
                    <div>
                      <label htmlFor="stg-wl-regStart" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Starts at</label>
                      {loading || !policy ? <Skel h={38} r={10} /> : (
                        <select
                          id="stg-wl-regStart"
                          className={`cp-sel${wlBad ? ' bad' : ''}`}
                          value={Number(rawWl.regularStart ?? DEFAULT_WORKLOAD.regularStart)}
                          onChange={e => setWl('regularStart', parseFloat(e.target.value))}
                        >
                          {Array.from({ length: 48 }, (_, i) => i * 0.5).map(h => <option key={h} value={h}>{fmt12(h)}</option>)}
                        </select>
                      )}
                    </div>
                    <div>
                      <label htmlFor="stg-wl-regEnd" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: G.ink, marginBottom: 6 }}>Ends at</label>
                      {loading || !policy ? <Skel h={38} r={10} /> : (
                        <select
                          id="stg-wl-regEnd"
                          className={`cp-sel${wlBad ? ' bad' : ''}`}
                          value={Number(rawWl.regularEnd ?? DEFAULT_WORKLOAD.regularEnd)}
                          onChange={e => setWl('regularEnd', parseFloat(e.target.value))}
                        >
                          {Array.from({ length: 48 }, (_, i) => (i + 1) * 0.5).map(h => <option key={h} value={h}>{fmt12(h)}</option>)}
                        </select>
                      )}
                    </div>
                  </div>
                  {!loading && policy && !wlBad && (
                    <div style={{ marginTop: 12, padding: '10px 14px', borderRadius: 10, background: G.bg, border: `1px solid ${G.borderLight}`, fontSize: 12, color: G.muted, lineHeight: 1.45 }}>
                      Outside-window capacity:{' '}
                      <strong style={{ color: G.ink }}>{dailyOutside}h/day</strong> ({earlyH}h before {fmt12(wl.regularStart)}, {lateH}h after {fmt12(wl.regularEnd)})
                      {' '}&middot; <strong style={{ color: G.ink }}>{weeklyOutside}h/week</strong> across {days.length} active {days.length === 1 ? 'day' : 'days'}.
                    </div>
                  )}
                </div>

                {!loading && <Notes items={workloadIssues} />}
              </div>
            </div>
          )
        })()}

        {/* ═════════ Card 3: Placement rules ═════════ */}
        <SchedulingPolicyCard
          policy={policy}
          defaultPolicy={defaultPolicy}
          activeDays={days}
          startHour={startHour}
          endHour={endHour}
          loading={loading}
          issues={policyIssues}
          serverErrors={serverErrors.policy}
          onChange={p => { setServerErrors(e => ({ ...e, policy: [] })); setPolicy(p) }}
          onResetDefault={resetPolicyToDefault}
          onFix={applyFix}
        />

        {/* ═════════ Card 3: Appearance ═════════ */}
        <div id="tour-stg-theme" className="stg-card">
          <div className="stg-card-head">
            <div className="stg-icon-box" style={{ background: G.hover, border: `1px solid ${G.border}` }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".5" /><circle cx="17.5" cy="10.5" r=".5" /><circle cx="8.5" cy="7.5" r=".5" /><circle cx="6.5" cy="12.5" r=".5" /><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" /></svg>
            </div>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: G.ink }}>Appearance</div>
              <div style={{ fontSize: 12.5, color: G.muted, marginTop: 2 }}>Applies instantly and is remembered on this device only.</div>
            </div>
          </div>
          <div className="stg-card-body" style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div>
              <SubHead title="Accent color" />
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {availableThemes.map(t => {
                  const on = activeTheme === t.id
                  return (
                    <button key={t.id} type="button" onClick={() => handleThemeChange(t.id)} aria-pressed={on} title={t.name}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
                        background: on ? 'var(--meadow-soft)' : 'var(--surface)', border: `1.5px solid ${on ? 'var(--meadow)' : 'var(--border)'}`,
                        boxShadow: on ? `0 2px 8px ${t.color}33` : 'none',
                      }}>
                      <span style={{ width: 18, height: 18, borderRadius: '50%', background: t.color, boxShadow: '0 0 0 1px rgba(0,0,0,0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff' }}>
                        {on && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4"><polyline points="20 6 9 17 4 12" /></svg>}
                      </span>
                      <span style={{ fontSize: 12.5, fontWeight: on ? 700 : 500, color: on ? 'var(--meadow-text)' : G.muted }}>{t.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 16px', borderRadius: 10, background: G.bg, border: '1px solid var(--border-light, var(--border))' }}>
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: G.ink }}>Dark mode</div>
                <div style={{ fontSize: 12, color: G.muted, marginTop: 2 }}>Easier on the eyes in low light.</div>
              </div>
              <button type="button" role="switch" aria-checked={isDarkMode} aria-label="Dark mode" onClick={() => handleModeChange(!isDarkMode)}
                style={{ width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer', background: isDarkMode ? G.meadow : '#CBD5E1', position: 'relative', transition: 'background 0.2s', flexShrink: 0 }}>
                <span style={{ width: 20, height: 20, borderRadius: '50%', background: 'var(--surface, #fff)', position: 'absolute', top: 2, left: isDarkMode ? 22 : 2, transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
              </button>
            </div>
          </div>
        </div>

        {/* ═════════ Department Cover & Multi-Department Setup ═════════ */}
        <DepartmentSettingsCard />

        {/* ═════════ One save bar for everything ═════════ */}
        {!loading && hasUnsavedChanges && (
          <div className="stg-sticky-save">
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap',
              padding: '12px 18px', borderRadius: 14, background: 'var(--surface)', animation: 'fadeIn .2s ease-out',
              border: `1px solid ${blocking.length ? 'rgba(220,38,38,.55)' : '#FDE68A'}`, boxShadow: '0 12px 32px rgba(0,0,0,.22)',
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: G.ink }}>
                  <span style={{ color: blocking.length ? RED : '#D97706' }}>Unsaved changes</span> in {dirtyLabels.join(', ')}
                </div>
                {blocking.length > 0 && (
                  <div style={{ fontSize: 12, fontWeight: 600, color: RED, marginTop: 2 }}>
                    Fix {blocking.length} problem{blocking.length === 1 ? '' : 's'} to save. <button type="button" className="pc-link" style={{ color: RED }} onClick={() => { setShowAllIssues(true); window.scrollTo?.({ top: 0, behavior: 'smooth' }) }}>See what</button>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="button" className="btn-outline" onClick={discardAll} disabled={saving}>Discard</button>
                <button type="button" className="btn-primary" onClick={handleSaveAll} disabled={saving || blocking.length > 0}
                  title={blocking.length ? 'Fix the problems first' : 'Save all changes'}>
                  {saving ? Icon.spin : Icon.check}
                  {saving ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <ToastContainer toasts={toasts} />

      {pendingLeaveAction && (
        <UnsavedChangesModal subject="your settings" onConfirm={confirmLeave} onCancel={cancelLeave} />
      )}
    </div>
  )
}