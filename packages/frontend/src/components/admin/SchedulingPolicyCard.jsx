import { useMemo, useRef, useState, useEffect } from 'react'
import InfoTip from './InfoTip'
import {
  ALL_DAYS, CATEGORY_KEYS, CATEGORY_META, MAJORS_TEMPLATES, CLASSIC_GEC_TIMES, NSTP_TIMES,
  short, sortDays, fmtHourSlot, describeCategory, modeBadge, setCat, TIME_OF_DAY,
} from './policyHelpers'
import { getLunchWindow } from '../../utils/workloadRules'

// Other files import this from here, so keep the re-export.
export { fmtHourSlot } from './policyHelpers'

/* ── tiny style kit ───────────────────────────────────────────────────────── */
if (typeof document !== 'undefined' && !document.getElementById('policy-card-style')) {
  const s = document.createElement('style')
  s.id = 'policy-card-style'
  s.textContent = `
    .pc-tab { text-align:left; padding:12px 14px; border-radius:10px; cursor:pointer; font-family:inherit;
      border:1.5px solid var(--border); background:var(--surface); color:var(--ink); transition:all .15s;
      display:flex; flex-direction:column; gap:3px; min-width:0; position:relative; }
    .pc-tab:hover { border-color: var(--meadow-border); }
    .pc-tab.on { border-color: var(--meadow); background: var(--meadow-soft); }
    .pc-choice { text-align:left; padding:14px 16px; border-radius:10px; cursor:pointer; font-family:inherit; color:var(--ink);
      border:1.5px solid var(--border); background:var(--surface); transition:all .15s; display:flex; gap:12px; align-items:flex-start; }
    .pc-choice:hover { border-color: var(--meadow-border); }
    .pc-choice.on { border-color: var(--meadow); background: var(--meadow-soft); }
    .pc-radio { width:16px; height:16px; border-radius:50%; border:2px solid var(--border); flex-shrink:0; margin-top:2px; box-sizing:border-box; }
    .pc-choice.on .pc-radio { border:5px solid var(--meadow); }
    .pc-day { min-width:62px; padding:9px 10px; border-radius:8px; font-family:inherit; font-size:12.5px; cursor:pointer;
      border:1px solid var(--border); background:var(--surface); color:var(--muted); font-weight:500;
      display:flex; flex-direction:column; align-items:center; gap:1px; transition:all .12s; }
    .pc-day:hover { border-color: var(--meadow-border); color: var(--ink); }
    .pc-day.on { border-color: var(--meadow-border); background: var(--meadow-soft); color: var(--meadow-text); font-weight:700; }
    .pc-day.off { border-style:dashed; }
    .pc-pill { display:inline-flex; align-items:center; gap:8px; padding:6px 8px 6px 12px; border-radius:8px; font-size:12.5px; font-weight:700;
      background:var(--surface); border:1px solid var(--meadow-border); color:var(--ink); }
    .pc-pill.warn { border-color:#F59E0B; background:rgba(245,158,11,.08); }
    .pc-x { border:none; background:transparent; color:var(--muted); cursor:pointer; font-size:16px; line-height:1; padding:0 4px; border-radius:4px; }
    .pc-x:hover { color:#DC2626; background:rgba(220,38,38,.1); }
    .pc-seg { display:inline-flex; padding:3px; border-radius:10px; background:var(--hover); border:1px solid var(--border); gap:2px; }
    .pc-seg button { padding:7px 14px; border-radius:7px; border:none; background:transparent; color:var(--muted); font-family:inherit;
      font-size:12.5px; font-weight:700; cursor:pointer; }
    .pc-seg button.on { background:var(--surface); color:var(--meadow-text); box-shadow:0 1px 3px rgba(0,0,0,.12); }
    .pc-input { padding:8px 11px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--ink);
      font-family:inherit; font-size:12.5px; outline:none; min-width:0; }
    .pc-input:focus { border-color:var(--meadow); box-shadow:0 0 0 3px rgba(0,0,0,.08); }
    .pc-input.bad { border-color:#DC2626; }
    .pc-link { background:none; border:none; padding:0; font-family:inherit; font-size:12.5px; font-weight:700; color:var(--meadow-text); cursor:pointer; }
    .pc-link:hover { text-decoration:underline; }
    .pc-menu-item { display:block; width:100%; text-align:left; padding:10px 12px; border:none; background:transparent; border-radius:8px;
      cursor:pointer; font-family:inherit; color:var(--ink); }
    .pc-menu-item:hover { background: var(--hover); }
    @media (max-width: 720px) { .pc-two { grid-template-columns: 1fr !important; } }
    .pc-tod { text-align:left; padding:11px 13px; border-radius:10px; cursor:pointer; font-family:inherit; color:var(--ink); border:1.5px solid var(--border); background:var(--surface); transition:all .15s; }
    .pc-tod:hover { border-color: var(--meadow-border); }
    .pc-tod.on { border-color: var(--meadow); background: var(--meadow-soft); }
    .pc-rule { border:1px solid var(--border); border-radius:12px; background:var(--surface); padding:14px 16px; display:flex; flex-direction:column; gap:11px; transition:border-color .15s; }
    .pc-rule.on { border-color: var(--meadow-border); }
    .pc-rule-row { display:flex; gap:10px; align-items:flex-start; cursor:pointer; font-size:13px; color:var(--ink); line-height:1.45; }
    .pc-rule-row.disabled { cursor:not-allowed; opacity:.55; }
    .pc-rule-sub { margin-left:26px; padding-left:14px; border-left:2px solid var(--border); display:flex; flex-direction:column; gap:10px; }
    .pc-strict-badge { display:inline-block; margin-left:8px; padding:1px 7px; border-radius:6px; font-size:10.5px; font-weight:800; letter-spacing:.04em;
      text-transform:uppercase; color:#B45309; background:rgba(245,158,11,.14); border:1px solid rgba(245,158,11,.4); vertical-align:1px; }
    .pc-explain { border:1px solid var(--meadow-border); background:var(--meadow-soft); border-radius:10px; padding:10px 13px; font-size:12.5px; line-height:1.55; color:var(--ink); }
    .pc-explain dl { margin:0; display:grid; grid-template-columns:auto 1fr; gap:3px 10px; }
    .pc-explain dt { font-weight:800; color:var(--meadow-text); white-space:nowrap; }
    .pc-explain dd { margin:0; color:var(--ink); }
    .pc-caution { display:flex; gap:10px; align-items:flex-start; border:1px solid rgba(245,158,11,.5); background:rgba(245,158,11,.09);
      border-radius:10px; padding:11px 13px; font-size:12.5px; line-height:1.5; color:var(--ink); }
    .pc-caution strong.pc-caution-title { display:block; font-weight:800; margin-bottom:2px; }
    .pc-caution ul { margin:5px 0 0; padding-left:18px; display:flex; flex-direction:column; gap:3px; }
    .pc-panel { border-radius:12px; border:1px solid var(--border); background:var(--surface); padding:22px 24px; display:flex; flex-direction:column; gap:20px; }
    @media (max-width: 767px) {
      .pc-panel { padding: 14px 12px; gap: 16px; }
      .pc-rule-sub { margin-left: 10px; padding-left: 10px; }
      .pc-day { min-width: 48px; padding: 8px 6px; font-size: 12px; }
      .pc-explain dl { grid-template-columns: 1fr; gap: 2px; }
      .pc-explain dt { margin-top: 4px; }
      .pc-seg { flex-wrap: wrap; max-width: 100%; }
      .pc-seg button { padding: 6px 10px; font-size: 12px; }
    }
  `
  document.head.appendChild(s)
}

const bad = '#DC2626'
const amber = '#B45309'

function Block({ title, tip, hint, right, children }) {
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 20, borderTop: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800, color: 'var(--ink)' }}>{title}</h3>
            {tip}
          </div>
          {hint && <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3, lineHeight: 1.5 }}>{hint}</div>}
        </div>
        {right}
      </div>
      {children}
    </section>
  )
}

function Pill({ children, onRemove, warn, title, removeLabel }) {
  return (
    <span className={`pc-pill${warn ? ' warn' : ''}`} title={title}>
      {children}
      {onRemove && (
        <button type="button" className="pc-x" onClick={onRemove} aria-label={removeLabel || 'Remove'}>×</button>
      )}
    </span>
  )
}

function FieldNote({ children, tone = 'bad' }) {
  if (!children) return null
  return (
    <div role="alert" style={{ fontSize: 12, fontWeight: 600, color: tone === 'bad' ? bad : amber, marginTop: 6, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ marginTop: 2, flexShrink: 0 }}><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
      <span>{children}</span>
    </div>
  )
}

/** One tickbox line. `sub` is a short grey explanation under the title. */
function CheckRow({ id, checked, disabled, onChange, title, badge, tip, sub }) {
  return (
    <label htmlFor={id} className={`pc-rule-row${disabled ? ' disabled' : ''}`}>
      <input id={id} type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)}
        style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)', flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong>{title}</strong>
        {badge && <span className="pc-strict-badge">{badge}</span>}
        {tip && <span style={{ marginLeft: 8 }}>{tip}</span>}
        {sub && <span style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{sub}</span>}
      </span>
    </label>
  )
}

/** Green "what does this do" box: rows of [label, text]. */
function ExplainBox({ rows }) {
  return (
    <div className="pc-explain">
      <dl>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Amber warning box. Only shown while the strict rule is ticked. */
function CautionBox({ title = 'Be careful with this one', children }) {
  return (
    <div className="pc-caution" role="note">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" style={{ marginTop: 1, flexShrink: 0 }} aria-hidden="true">
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
      <div style={{ minWidth: 0 }}>
        <strong className="pc-caution-title">{title}</strong>
        {children}
      </div>
    </div>
  )
}

/** Seven small boxes that show, at a glance, which days a category uses. */
function WeekStrip({ cat, activeDays }) {
  const used = useMemo(() => {
    const m = {}
    if (cat.mode === 'templates') {
      for (const t of cat.templates || []) for (const d of t.days) m[d] = t.layout === 'mirrored' ? 'pair' : 'full'
    } else {
      for (const d of cat.allowedDays || []) m[d] = 'day'
    }
    return m
  }, [cat])
  const tone = {
    day: { bg: 'var(--meadow-soft)', bd: 'var(--meadow-border)', fg: 'var(--meadow-text)' },
    pair: { bg: 'var(--meadow-soft)', bd: 'var(--meadow-border)', fg: 'var(--meadow-text)' },
    full: { bg: 'rgba(59,130,246,.12)', bd: 'rgba(59,130,246,.45)', fg: '#2563EB' },
  }
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
        {ALL_DAYS.map(d => {
          const u = used[d]
          const off = !activeDays.includes(d)
          const t = u ? tone[u] : null
          return (
            <div
              key={d}
              title={off ? `${d} is switched off in Active days` : u ? `${d}: used` : `${d}: not used`}
              style={{
                textAlign: 'center', padding: '8px 0 7px', borderRadius: 8, fontSize: 12, fontWeight: u ? 800 : 600,
                border: `1px ${off ? 'dashed' : 'solid'} ${t ? t.bd : 'var(--border)'}`,
                background: t ? t.bg : 'var(--hover)', color: t ? t.fg : 'var(--muted)',
                opacity: off ? 0.55 : 1,
              }}
            >
              {short(d)}
              <div style={{ fontSize: 9.5, fontWeight: 700, marginTop: 1, minHeight: 12 }}>
                {off ? 'off' : u === 'pair' ? 'pair' : u === 'full' ? 'long' : ''}
              </div>
            </div>
          )
        })}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
        Shaded days are used. Dashed days are switched off in Active days above.
      </div>
    </div>
  )
}

export default function SchedulingPolicyCard({
  policy,
  defaultPolicy,
  activeDays = ALL_DAYS,
  startHour = 7,
  endHour = 21,
  loading = false,
  issues = [],
  serverErrors = [],
  onChange,
  onResetDefault,
  onFix,
}) {
  const [activeCat, setActiveCat] = useState('GEC')
  const [quickOpen, setQuickOpen] = useState(false)
  const [matchOpen, setMatchOpen] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  const [tplType, setTplType] = useState('mirrored')
  const [tplD1, setTplD1] = useState('Monday')
  const [tplD2, setTplD2] = useState('Tuesday')
  const [pairD1, setPairD1] = useState('Monday')
  const [pairD2, setPairD2] = useState('Tuesday')
  const [newTime, setNewTime] = useState(null)
  const [prefix, setPrefix] = useState('')
  const [contains, setContains] = useState('')
  const [matchErr, setMatchErr] = useState('')

  const quickRef = useRef(null)
  useEffect(() => {
    if (!quickOpen) return undefined
    const onDown = e => { if (quickRef.current && !quickRef.current.contains(e.target)) setQuickOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [quickOpen])

  const cat = policy?.categories?.[activeCat] || null
  const meta = CATEGORY_META[activeCat]
  const lunchWin = getLunchWindow(policy)
  const lunchLabel = `${fmtHourSlot(lunchWin.start)} to ${fmtHourSlot(lunchWin.end)}`

  const catIssues = useMemo(() => issues.filter(i => i.cat === activeCat), [issues, activeCat])
  const countsByCat = useMemo(() => {
    const out = {}
    for (const i of issues) {
      if (!i.cat) continue
      out[i.cat] = out[i.cat] || { error: 0, warn: 0 }
      out[i.cat][i.level] += 1
    }
    return out
  }, [issues])

  const halfHours = useMemo(() => {
    const out = []
    for (let h = startHour; h < endHour; h += 0.5) out.push(Math.round(h * 2) / 2)
    return out
  }, [startHour, endHour])

  function upd(patch) {
    if (!policy) return
    onChange(setCat(policy, activeCat, patch))
  }

  function switchCat(key) {
    setActiveCat(key)
    setMatchOpen(false)
    setMatchErr('')
    setConfirmReset(false)
  }

  /* ── quick setups ─────────────────────────────────────────────────────── */
  const quickSetups = [
    {
      id: 'majors', title: 'Weekly patterns (like Majors)',
      desc: 'Mon + Tue together, Wed alone, Thu + Fri together, Sat alone.',
      run: () => upd({ mode: 'templates', templates: MAJORS_TEMPLATES.map(t => ({ ...t, days: [...t.days] })), startTimes: [], allowRelaxation: true }),
    },
    {
      id: 'classic', title: 'Classic Mon–Thu pairs',
      desc: 'Mon + Tue and Wed + Thu, at the usual bell-schedule start times.',
      run: () => upd({ mode: 'flexible', allowedDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'], dayPairs: [['Monday', 'Tuesday'], ['Wednesday', 'Thursday']], startTimes: [...CLASSIC_GEC_TIMES], allowRelaxation: false }),
    },
    {
      id: 'frisat', title: 'Fri and Sat only',
      desc: 'Weekend-style schedule with three fixed start times.',
      run: () => upd({ mode: 'flexible', allowedDays: ['Friday', 'Saturday'], dayPairs: [], startTimes: [...NSTP_TIMES], allowRelaxation: false }),
    },
    {
      id: 'open', title: 'Any day, any time',
      desc: 'No day or time restrictions. The scheduler decides.',
      run: () => upd({ mode: 'flexible', allowedDays: [...ALL_DAYS], dayPairs: [], startTimes: [], allowRelaxation: true }),
    },
  ]

  // Layouts that touch several groups at once (e.g. GEC in the morning, Majors in the afternoon)
  const layoutSetups = [
    {
      id: 'am-pm', title: 'GEC mornings, Majors afternoons',
      desc: 'Prefers GEC & MAT before noon and Major courses from noon. Flexible: the scheduler bends if it must.',
      run: () => {
        let p = setCat(policy, 'GEC', { timeOfDay: 'morning', timeStrength: 'prefer' })
        p = setCat(p, 'MAJORS', { timeOfDay: 'afternoon', timeStrength: 'prefer' })
        onChange(p)
      },
    },
    {
      id: 'clear-tod', title: 'No time-of-day rules',
      desc: 'Clears the morning/afternoon rule on every group.',
      run: () => {
        let p = policy
        for (const k of CATEGORY_KEYS) p = setCat(p, k, { timeOfDay: 'any' })
        onChange(p)
      },
    },
  ]

  /* ── time of day ──────────────────────────────────────────────────────── */
  const tod = cat?.timeOfDay || 'any'
  const todStrict = cat?.timeStrength === 'only'
  const todChoices = [...halfHours, endHour]
  function setTod(patch) { upd(patch) }
  function pickTod(id) {
    if (id === 'custom') {
      const from = cat.timeFrom != null && cat.timeFrom >= startHour && cat.timeFrom < endHour ? cat.timeFrom : Math.min(Math.max(12, startHour), endHour - 0.5)
      const to = cat.timeTo != null && cat.timeTo > from && cat.timeTo <= endHour ? cat.timeTo : endHour
      setTod({ timeOfDay: id, timeFrom: from, timeTo: to })
    } else {
      setTod({ timeOfDay: id })
    }
  }

  /* ── days ─────────────────────────────────────────────────────────────── */
  function toggleDay(d) {
    const list = cat.allowedDays || []
    upd({ allowedDays: sortDays(list.includes(d) ? list.filter(x => x !== d) : [...list, d]) })
  }

  const pairSorted = sortDays([pairD1, pairD2])
  let pairProblem = ''
  if (cat) {
    if (pairD1 === pairD2) pairProblem = 'Pick two different days.'
    else if ((cat.dayPairs || []).some(p => p[0] === pairSorted[0] && p[1] === pairSorted[1])) pairProblem = 'That pair is already in the list.'
  }
  function addPair() {
    if (pairProblem) return
    const allowed = new Set([...(cat.allowedDays || []), ...pairSorted])
    upd({ dayPairs: [...(cat.dayPairs || []), pairSorted], allowedDays: ALL_DAYS.filter(d => allowed.has(d)) })
  }

  const tplSorted = tplType === 'mirrored' ? sortDays([tplD1, tplD2]) : [tplD1]
  let tplProblem = ''
  if (cat) {
    if (tplType === 'mirrored' && tplD1 === tplD2) tplProblem = 'Pick two different days.'
    else if ((cat.templates || []).some(t => t.layout === tplType && t.days.join() === tplSorted.join())) tplProblem = 'That pattern is already in the list.'
  }
  function addTemplate() {
    if (tplProblem) return
    upd({ templates: [...(cat.templates || []), { days: tplSorted, layout: tplType }] })
  }

  /* ── start times ──────────────────────────────────────────────────────── */
  const fixedTimes = cat?.startTimes || []
  const timeChoices = halfHours.filter(h => !fixedTimes.includes(h))
  const timeToAdd = timeChoices.includes(newTime) ? newTime : timeChoices[0]
  function addTime() {
    if (timeToAdd == null) return
    upd({ startTimes: Array.from(new Set([...fixedTimes, timeToAdd])).sort((a, b) => a - b) })
  }
  function useAnyTime() { upd({ startTimes: [] }) }
  function useFixedTimes() {
    if (fixedTimes.length) return
    const preset = activeCat === 'NSTP' ? NSTP_TIMES : CLASSIC_GEC_TIMES
    const inside = preset.filter(t => t >= startHour && t < endHour)
    upd({ startTimes: inside.length ? [...inside] : timeChoices.slice(0, 1) })
  }

  /* ── course matchers ──────────────────────────────────────────────────── */
  function addMatcher(field, raw, clear) {
    const v = (raw || '').trim().toUpperCase()
    if (!v) { setMatchErr('Type a course code first, for example GEC.'); return }
    if (!/^[A-Z0-9_-]+$/.test(v)) { setMatchErr('Use letters, digits, - or _ only (no spaces).'); return }
    const m = cat.match || { prefixes: [], contains: [] }
    if ((m[field] || []).includes(v)) { setMatchErr(`\u201c${v}\u201d is already in the list.`); return }
    const other = CATEGORY_KEYS.find(k => k !== activeCat && k !== 'MAJORS' && (policy.categories[k]?.match?.[field] || []).includes(v))
    upd({ match: { ...m, [field]: [...(m[field] || []), v] } })
    clear('')
    setMatchErr(other ? `Added. Note: \u201c${v}\u201d also matches ${CATEGORY_META[other].title}, and the earlier group wins.` : '')
  }
  function removeMatcher(field, v) {
    const m = cat.match || { prefixes: [], contains: [] }
    upd({ match: { ...m, [field]: (m[field] || []).filter(x => x !== v) } })
  }

  const matchIsNote = /^Added/.test(matchErr)

  /* ── render ───────────────────────────────────────────────────────────── */
  return (
    <div id="tour-stg-policy" className="stg-card">
      <div className="stg-card-head">
        <div className="stg-icon-box" style={{ background: 'var(--hover)', border: '1px solid var(--border)' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="4" y1="21" x2="4" y2="14" /><line x1="4" y1="10" x2="4" y2="3" /><line x1="12" y1="21" x2="12" y2="12" /><line x1="12" y1="8" x2="12" y2="3" />
            <line x1="20" y1="21" x2="20" y2="16" /><line x1="20" y1="12" x2="20" y2="3" /><line x1="1" y1="14" x2="7" y2="14" /><line x1="9" y1="8" x2="15" y2="8" /><line x1="17" y1="16" x2="23" y2="16" />
          </svg>
        </div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)' }}>Placement rules</span>
            <InfoTip title="What are placement rules?" width={320}>
              These tell the scheduler <strong>which days and times</strong> each kind of course may use.
              Courses are sorted into four groups by their course code (NSTP, GEC &amp; MAT, PE, and everything else = Majors).
              Pick a group below and adjust it. Nothing changes until you press <strong>Save changes</strong> at the bottom.
            </InfoTip>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
            Choose a group of courses, then decide which days and start times it may use.
          </div>
        </div>
        {!loading && defaultPolicy && (
          confirmReset ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)' }}>Replace all rules with the defaults?</span>
              <button type="button" className="btn-outline" style={{ padding: '6px 12px' }} onClick={() => setConfirmReset(false)}>Cancel</button>
              <button type="button" className="btn-primary" style={{ padding: '6px 12px' }} onClick={() => { setConfirmReset(false); onResetDefault() }}>Yes, reset</button>
            </div>
          ) : (
            <button type="button" className="btn-outline" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => setConfirmReset(true)}>
              Reset to defaults
            </button>
          )
        )}
      </div>

      <div className="stg-card-body">
        {loading || !policy || !cat ? (
          <div style={{ padding: '20px 0', color: 'var(--muted)', fontSize: 13 }}>Loading placement rules…</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

            {serverErrors.length > 0 && (
              <div role="alert" style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(220,38,38,.08)', border: `1px solid ${bad}`, color: bad, fontSize: 12.5, fontWeight: 600 }}>
                <div style={{ fontWeight: 800, marginBottom: 4 }}>The server did not accept these rules:</div>
                <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {serverErrors.map((m, i) => <li key={i}>{m}</li>)}
                </ul>
              </div>
            )}

            {/* Group tabs */}
            <div role="tablist" aria-label="Course groups" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              {CATEGORY_KEYS.map(key => {
                const c = policy.categories?.[key]
                const n = countsByCat[key]
                const on = key === activeCat
                return (
                  <button key={key} type="button" role="tab" aria-selected={on} className={`pc-tab${on ? ' on' : ''}`} onClick={() => switchCat(key)}>
                    <span style={{ fontSize: 14, fontWeight: 800, color: on ? 'var(--meadow-text)' : 'var(--ink)' }}>{CATEGORY_META[key].title}</span>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>{modeBadge(c)}</span>
                    {n && (
                      <span
                        title={n.error ? `${n.error} problem${n.error === 1 ? '' : 's'} to fix` : `${n.warn} note${n.warn === 1 ? '' : 's'}`}
                        style={{ position: 'absolute', top: 10, right: 10, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, fontSize: 10.5, fontWeight: 800, color: '#fff',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: n.error ? bad : '#F59E0B' }}
                      >
                        {n.error || n.warn}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {/* Selected group */}
            <div role="tabpanel" className="pc-panel">
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 17, fontWeight: 800, color: 'var(--ink)' }}>{meta.title}</span>
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6, background: 'var(--hover)', color: 'var(--muted)' }}>{meta.phase}</span>
                    <InfoTip title="Placement order" width={290}>
                      The scheduler places one group at a time: NSTP first, then GEC &amp; MAT, then Majors, and PE last.
                      Groups placed earlier get first pick of rooms and times.
                    </InfoTip>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 3 }}>{meta.blurb}</div>
                </div>

                <div ref={quickRef} style={{ position: 'relative' }}>
                  <button type="button" className="btn-outline" onClick={() => setQuickOpen(o => !o)} aria-expanded={quickOpen} style={{ padding: '7px 12px' }}>
                    Quick setup
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: quickOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><polyline points="6 9 12 15 18 9" /></svg>
                  </button>
                  {quickOpen && (
                    <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 6, zIndex: 40, width: 320, maxWidth: '86vw', padding: 6, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 16px 40px rgba(0,0,0,.28)' }}>
                      <div style={{ padding: '8px 12px 6px', fontSize: 11.5, color: 'var(--muted)', fontWeight: 600, lineHeight: 1.45 }}>
                        Fills in the settings below for {meta.title}. You can still change anything afterwards.
                      </div>
                      {quickSetups.map(q => (
                        <button key={q.id} type="button" className="pc-menu-item" onClick={() => { q.run(); setQuickOpen(false) }}>
                          <div style={{ fontSize: 13, fontWeight: 800 }}>{q.title}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>{q.desc}</div>
                        </button>
                      ))}
                      <div style={{ margin: '6px 0', borderTop: '1px solid var(--border)' }} />
                      <div style={{ padding: '6px 12px 4px', fontSize: 11.5, color: 'var(--muted)', fontWeight: 700 }}>
                        Whole timetable (changes several groups)
                      </div>
                      {layoutSetups.map(q => (
                        <button key={q.id} type="button" className="pc-menu-item" onClick={() => { q.run(); setQuickOpen(false) }}>
                          <div style={{ fontSize: 13, fontWeight: 800 }}>{q.title}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>{q.desc}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Plain-words summary */}
              <div style={{ padding: '12px 14px', borderRadius: 10, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)', fontSize: 13, lineHeight: 1.55, color: 'var(--ink)' }}>
                <span style={{ fontWeight: 800, color: 'var(--meadow-text)' }}>In plain words: </span>{describeCategory(cat)}
              </div>

              {/* Problems for this group */}
              {catIssues.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {catIssues.map(i => {
                    const isErr = i.level === 'error'
                    return (
                      <div key={i.id} role={isErr ? 'alert' : 'status'} style={{
                        padding: '10px 12px', borderRadius: 10, display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap',
                        background: isErr ? 'rgba(220,38,38,.07)' : 'rgba(245,158,11,.09)',
                        border: `1px solid ${isErr ? 'rgba(220,38,38,.5)' : 'rgba(245,158,11,.55)'}`,
                      }}>
                        <div style={{ flex: 1, minWidth: 200 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 800, color: isErr ? bad : amber }}>
                            {isErr ? 'Needs fixing: ' : 'Heads up: '}{i.message}
                          </div>
                          {i.hint && <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, lineHeight: 1.45 }}>{i.hint}</div>}
                        </div>
                        {i.fix && onFix && (
                          <button type="button" className="btn-outline" style={{ padding: '5px 11px', fontSize: 12 }} onClick={() => onFix(i)}>{i.fixLabel || 'Fix it'}</button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* 1. Which courses */}
              <Block
                title="Which courses?"
                tip={activeCat !== 'MAJORS' && (
                  <InfoTip title="How courses are matched" width={310} example={'The prefix GEC catches GEC101, GEC 102\u2026 The \u201ccontains\u201d word PE catches any code with PE inside it.'}>
                    A course joins this group when its code <strong>starts with</strong> one of the prefixes, or <strong>contains</strong> one of the words.
                    If a code fits several groups, the earlier group in the order wins.
                  </InfoTip>
                )}
                right={activeCat !== 'MAJORS' && (
                  <button type="button" className="pc-link" onClick={() => setMatchOpen(o => !o)}>{matchOpen ? 'Done' : 'Change'}</button>
                )}
              >
                {activeCat === 'MAJORS' ? (
                  <div style={{ fontSize: 13, color: 'var(--ink)' }}>Every course that does not belong to NSTP, GEC &amp; MAT or PE.</div>
                ) : (
                  <>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      {(cat.match?.prefixes || []).map(p => (
                        <Pill key={`p${p}`} onRemove={matchOpen ? () => removeMatcher('prefixes', p) : null} removeLabel={`Remove ${p}`}>starts with {p}</Pill>
                      ))}
                      {(cat.match?.contains || []).map(p => (
                        <Pill key={`c${p}`} onRemove={matchOpen ? () => removeMatcher('contains', p) : null} removeLabel={`Remove ${p}`}>contains {p}</Pill>
                      ))}
                      {!(cat.match?.prefixes || []).length && !(cat.match?.contains || []).length && (
                        <span style={{ fontSize: 12.5, color: 'var(--muted)', fontStyle: 'italic' }}>No course codes yet.</span>
                      )}
                    </div>
                    {matchOpen && (
                      <div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <input className={`pc-input${matchErr && !matchIsNote ? ' bad' : ''}`} style={{ width: 160 }} placeholder="Starts with… e.g. GEC" value={prefix}
                              onChange={e => { setPrefix(e.target.value); setMatchErr('') }}
                              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMatcher('prefixes', prefix, setPrefix) } }} />
                            <button type="button" className="btn-outline" style={{ padding: '7px 12px' }} onClick={() => addMatcher('prefixes', prefix, setPrefix)}>Add</button>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <input className={`pc-input${matchErr && !matchIsNote ? ' bad' : ''}`} style={{ width: 160 }} placeholder="Contains… e.g. PE" value={contains}
                              onChange={e => { setContains(e.target.value); setMatchErr('') }}
                              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addMatcher('contains', contains, setContains) } }} />
                            <button type="button" className="btn-outline" style={{ padding: '7px 12px' }} onClick={() => addMatcher('contains', contains, setContains)}>Add</button>
                          </div>
                        </div>
                        <FieldNote tone={matchIsNote ? 'warn' : 'bad'}>{matchErr}</FieldNote>
                      </div>
                    )}
                  </>
                )}
              </Block>

              {/* 2. Days */}
              <Block
                title="Which days?"
                hint="Decide how this group is spread over the week."
                tip={(
                  <InfoTip title="Two ways to choose days" width={340} example="GEC on Mon + Tue at 8:30 AM is a pair. A 3-hour lab on Saturday alone is a long block.">
                    <strong>Allowed days</strong>: tick the days that are fine. Optionally add <em>pairs</em> so a class that meets twice a week
                    uses both days at the same time.<br /><br />
                    <strong>Weekly patterns</strong>: spell out the exact shapes allowed, such as a two-day mirrored pair or one long block on a single day.
                  </InfoTip>
                )}
              >
                <div className="pc-two" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <button type="button" className={`pc-choice${cat.mode === 'flexible' ? ' on' : ''}`} onClick={() => upd({ mode: 'flexible' })}>
                    <span className="pc-radio" />
                    <span>
                      <div style={{ fontSize: 13.5, fontWeight: 800 }}>Pick from allowed days</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3, lineHeight: 1.45 }}>Tick days. Add pairs if you want two-part classes to meet on matching days.</div>
                    </span>
                  </button>
                  <button type="button" className={`pc-choice${cat.mode === 'templates' ? ' on' : ''}`} onClick={() => upd({ mode: 'templates' })}>
                    <span className="pc-radio" />
                    <span>
                      <div style={{ fontSize: 13.5, fontWeight: 800 }}>Weekly patterns</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3, lineHeight: 1.45 }}>Fixed shapes, such as Mon + Tue together or one long block on Wednesday.</div>
                    </span>
                  </button>
                </div>

                <WeekStrip cat={cat} activeDays={activeDays} />

                {cat.mode === 'flexible' ? (
                  <>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', marginBottom: 8 }}>Allowed days</div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {ALL_DAYS.map(d => {
                          const on = (cat.allowedDays || []).includes(d)
                          const off = !activeDays.includes(d)
                          return (
                            <button key={d} type="button" aria-pressed={on} className={`pc-day${on ? ' on' : ''}${off ? ' off' : ''}`} onClick={() => toggleDay(d)}
                              title={off ? `${d} is switched off in Active days, so it can't be used yet` : d}>
                              {short(d)}
                              {off && <span style={{ fontSize: 9.5, fontWeight: 700 }}>off</span>}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>Day pairs <span style={{ color: 'var(--muted)', fontWeight: 600 }}>(optional)</span></span>
                        <InfoTip title="Day pairs" width={300} example="Pair Mon + Tue: a class that meets twice a week sits at the same time on both days.">
                          When a class is split into two sessions, it must use one of these pairs, at the identical time.
                          With no pairs, a split class may use any two allowed days.
                        </InfoTip>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, minHeight: 32, alignItems: 'center' }}>
                        {(cat.dayPairs || []).length === 0 && <span style={{ fontSize: 12.5, color: 'var(--muted)', fontStyle: 'italic' }}>No pairs. Split classes can use any two allowed days.</span>}
                        {(cat.dayPairs || []).map((p, idx) => (
                          <Pill key={idx} onRemove={() => upd({ dayPairs: cat.dayPairs.filter((_, i) => i !== idx) })} removeLabel={`Remove pair ${p[0]} and ${p[1]}`}>
                            {short(p[0])} + {short(p[1])}
                          </Pill>
                        ))}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <select className="cp-sel" aria-label="First day" style={{ width: 'auto', minWidth: 120 }} value={pairD1} onChange={e => setPairD1(e.target.value)}>
                          {ALL_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                        <span style={{ fontWeight: 800, color: 'var(--muted)' }}>+</span>
                        <select className="cp-sel" aria-label="Second day" style={{ width: 'auto', minWidth: 120 }} value={pairD2} onChange={e => setPairD2(e.target.value)}>
                          {ALL_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                        <button type="button" className="btn-outline" disabled={!!pairProblem} onClick={addPair} style={{ padding: '8px 14px' }}>Add pair</button>
                      </div>
                      <FieldNote>{pairProblem}</FieldNote>
                    </div>

                    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', fontSize: 13, color: 'var(--ink)' }}>
                      <input type="checkbox" checked={!!cat.spreadDays} onChange={e => upd({ spreadDays: e.target.checked })} style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)' }} />
                      <span>
                        <strong>Spread classes evenly across the pairs</strong>
                        <span style={{ marginLeft: 8 }}>
                          <InfoTip title="Why do classes pile up on Mon + Tue?" width={330} example="With pairs Mon + Tue and Wed + Thu, half the sections go Mon + Tue and half go Wed + Thu.">
                            Without this, the scheduler is free to fill the first pair completely before it ever touches the next one.
                            Turn this on to balance sections across the available pairs so students and rooms are not crammed into two days.
                          </InfoTip>
                        </span>
                      </span>
                    </label>
                  </>
                ) : (
                  <>
                    <div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', marginBottom: 8 }}>Patterns in use</div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', minHeight: 32, alignItems: 'center' }}>
                        {(cat.templates || []).length === 0 && <span style={{ fontSize: 12.5, color: bad, fontWeight: 600 }}>None yet. Add one below.</span>}
                        {(cat.templates || []).map((t, idx) => {
                          const off = t.days.some(d => !activeDays.includes(d))
                          return (
                            <Pill key={idx} warn={off} title={off ? 'A day in this pattern is switched off in Active days' : undefined}
                              onRemove={() => upd({ templates: cat.templates.filter((_, i) => i !== idx) })}
                              removeLabel={`Remove pattern ${t.days.join(' and ')}`}>
                              <span style={{ fontSize: 10, fontWeight: 800, padding: '2px 6px', borderRadius: 4, background: t.layout === 'mirrored' ? 'var(--meadow-soft)' : 'rgba(59,130,246,.12)', color: t.layout === 'mirrored' ? 'var(--meadow-text)' : '#2563EB' }}>
                                {t.layout === 'mirrored' ? 'PAIR' : 'LONG'}
                              </span>
                              {t.layout === 'mirrored' ? `${short(t.days[0])} + ${short(t.days[1])}` : `${short(t.days[0])} alone`}
                              {off && <span style={{ fontSize: 11, color: amber }}>(day off)</span>}
                            </Pill>
                          )
                        })}
                      </div>
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>Add a pattern</span>
                        <InfoTip title="Pair or long block?" width={320} example="A 3-hour class can be 1.5 h on Mon + 1.5 h on Tue (pair), or 3 h straight on Wednesday (long block).">
                          A <strong>pair</strong> splits the class in two, at the same time on two different days.
                          A <strong>long block</strong> keeps the whole class on one day.
                        </InfoTip>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <select className="cp-sel" aria-label="Pattern type" style={{ width: 'auto', minWidth: 150 }} value={tplType} onChange={e => setTplType(e.target.value)}>
                          <option value="mirrored">Pair (two days)</option>
                          <option value="full">Long block (one day)</option>
                        </select>
                        <select className="cp-sel" aria-label="Day" style={{ width: 'auto', minWidth: 120 }} value={tplD1} onChange={e => setTplD1(e.target.value)}>
                          {ALL_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                        {tplType === 'mirrored' && (
                          <>
                            <span style={{ fontWeight: 800, color: 'var(--muted)' }}>+</span>
                            <select className="cp-sel" aria-label="Second day" style={{ width: 'auto', minWidth: 120 }} value={tplD2} onChange={e => setTplD2(e.target.value)}>
                              {ALL_DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                            </select>
                          </>
                        )}
                        <button type="button" className="btn-outline" disabled={!!tplProblem} onClick={addTemplate} style={{ padding: '8px 14px' }}>Add pattern</button>
                      </div>
                      <FieldNote>{tplProblem}</FieldNote>
                    </div>

                    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', fontSize: 13, color: 'var(--ink)' }}>
                      <input type="checkbox" checked={!!cat.spreadDays} onChange={e => upd({ spreadDays: e.target.checked })} style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)' }} />
                      <span>
                        <strong>Spread classes evenly across the patterns</strong>
                        <span style={{ marginLeft: 8 }}>
                          <InfoTip title="Why do classes pile up on Mon + Tue?" width={330}>
                            Without this, the scheduler may fill the first pattern before using the others. Turn this on to balance sections across all usable patterns.
                          </InfoTip>
                        </span>
                      </span>
                    </label>
                  </>
                )}
              </Block>

              {/* 3. Time of day */}
              <Block
                title="What time of day?"
                hint="Keep this group in the morning or the afternoon."
                tip={(
                  <InfoTip title="Morning or afternoon" width={340} example="Set GEC to Morning and Majors to Afternoon: GEC lectures start before noon, Major courses from noon onward.">
                    <strong>Morning</strong> means a class <em>starts</em> before 12:00 PM. <strong>Afternoon</strong> means it starts at 12:00 PM or later.
                    Use <strong>Custom</strong> for your own window.<br /><br />
                    <strong>Prefer</strong> is flexible: the scheduler tries your choice first, but will use other times if the timetable does not fit.<br />
                    <strong>Only</strong> is strict: classes are never placed outside it, and scheduling can fail if there is not enough room.
                  </InfoTip>
                )}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 10 }}>
                  {TIME_OF_DAY.map(o => (
                    <button key={o.id} type="button" aria-pressed={tod === o.id} className={`pc-tod${tod === o.id ? ' on' : ''}`} onClick={() => pickTod(o.id)}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: tod === o.id ? 'var(--meadow-text)' : 'var(--ink)' }}>{o.label}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, lineHeight: 1.4 }}>{o.desc}</div>
                    </button>
                  ))}
                </div>

                {tod === 'custom' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>Start between</span>
                    <select className={`cp-sel${(cat.timeTo ?? 0) <= (cat.timeFrom ?? 0) ? ' bad' : ''}`} aria-label="Earliest start" style={{ width: 'auto', minWidth: 130 }} value={cat.timeFrom ?? ''} onChange={e => setTod({ timeFrom: parseFloat(e.target.value) })}>
                      {halfHours.map(h => <option key={h} value={h}>{fmtHourSlot(h)}</option>)}
                    </select>
                    <span style={{ fontSize: 12.5, fontWeight: 700 }}>and</span>
                    <select className={`cp-sel${(cat.timeTo ?? 0) <= (cat.timeFrom ?? 0) ? ' bad' : ''}`} aria-label="Latest start" style={{ width: 'auto', minWidth: 130 }} value={cat.timeTo ?? ''} onChange={e => setTod({ timeTo: parseFloat(e.target.value) })}>
                      {todChoices.map(h => <option key={h} value={h}>{fmtHourSlot(h)}</option>)}
                    </select>
                  </div>
                )}
                {tod === 'custom' && (cat.timeTo ?? 0) <= (cat.timeFrom ?? 0) && (
                  <FieldNote>The window must end after it starts.</FieldNote>
                )}

                {tod !== 'any' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <div className="pc-seg" role="group" aria-label="How strict">
                      <button type="button" className={!todStrict ? 'on' : ''} onClick={() => setTod({ timeStrength: 'prefer' })}>Prefer</button>
                      <button type="button" className={todStrict ? 'on' : ''} onClick={() => setTod({ timeStrength: 'only' })}>Only</button>
                    </div>
                    <span style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.45, flex: 1, minWidth: 200 }}>
                      {todStrict
                        ? 'Strict: classes are never placed outside this time of day.'
                        : 'Flexible: tries this first, but uses other times if everything else will not fit.'}
                    </span>
                  </div>
                )}
              </Block>

              {/* 4. Start times */}
              <Block
                title="What start times?"
                hint="Either any 30-minute slot, or only set times such as a bell schedule."
                tip={(
                  <InfoTip title="Set start times" width={330} example="Only 7:00, 8:30 and 10:00 AM means no class can begin at 9:15 or 11:00.">
                    With <strong>Any time</strong>, a class can start at every 30-minute mark inside opening hours.
                    With <strong>Only at set times</strong>, classes may begin only at the times you list.
                    Choose <em>Any time</em> if you do not want this restriction.
                  </InfoTip>
                )}
                right={(
                  <div className="pc-seg" role="group" aria-label="Start time rule">
                    <button type="button" className={!fixedTimes.length ? 'on' : ''} onClick={useAnyTime}>Any time</button>
                    <button type="button" className={fixedTimes.length ? 'on' : ''} onClick={useFixedTimes}>Only at set times</button>
                  </div>
                )}
              >
                {fixedTimes.length > 0 ? (
                  <>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {fixedTimes.map(t => {
                        const outside = !(t >= startHour && t < endHour)
                        return (
                          <Pill key={t} warn={outside} title={outside ? 'Outside opening hours. This time will be ignored.' : undefined}
                            onRemove={() => upd({ startTimes: fixedTimes.filter(x => x !== t) })} removeLabel={`Remove ${fmtHourSlot(t)}`}>
                            {fmtHourSlot(t)}{outside && <span style={{ fontSize: 11, color: amber }}>(closed)</span>}
                          </Pill>
                        )
                      })}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <select className="cp-sel" aria-label="Start time to add" style={{ width: 'auto', minWidth: 140 }} value={timeToAdd ?? ''} disabled={!timeChoices.length} onChange={e => setNewTime(parseFloat(e.target.value))}>
                        {timeChoices.map(h => <option key={h} value={h}>{fmtHourSlot(h)}</option>)}
                      </select>
                      <button type="button" className="btn-outline" disabled={timeToAdd == null} onClick={addTime} style={{ padding: '8px 14px' }}>Add time</button>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>Only times between {fmtHourSlot(startHour)} and {fmtHourSlot(endHour)} are offered.</span>
                    </div>
                    {!timeChoices.length && <FieldNote tone="warn">Every 30-minute slot in opening hours is already in the list.</FieldNote>}
                  </>
                ) : (
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Classes in this group can start at any 30-minute slot inside opening hours.</div>
                )}
              </Block>

              {/* 5. Merging and lunch */}
              <Block
                title="Merging and lunch"
                hint="Two rules you can keep flexible (the default) or make strict."
                tip={(
                  <InfoTip title="Flexible or strict?" width={340}>
                    <strong>Flexible</strong> is the default. The scheduler tries hard to follow the rule, but if a class cannot fit it bends the rule
                    rather than leave the class out.<br /><br />
                    <strong>Strict</strong> is never bent. If a class cannot be placed without breaking it, that class is <em>not scheduled</em>, and the
                    generate report says which rule stopped it. Strict rules can make a schedule impossible, so turn one on only if you really need it.
                  </InfoTip>
                )}
              >
                {/* — block merging — */}
                <div className={`pc-rule${cat.mergeBlocks ? ' on' : ''}`}>
                  <CheckRow
                    id={`pc-merge-${activeCat}`}
                    checked={cat.mergeBlocks}
                    onChange={v => upd(v ? { mergeBlocks: true } : { mergeBlocks: false, strictMerge: false })}
                    title="Combine Block A + B into one shared lecture"
                    tip={(
                      <InfoTip title="Merged blocks" width={310} example="BSCS 1A and 1B attend the same GEC lecture in the same room, at the same time.">
                        Sections that are paired (A with B, C with D) share one lecture session instead of each getting their own.
                        This saves rooms and teacher time.
                      </InfoTip>
                    )}
                  />
                  <div className="pc-rule-sub">
                    <ExplainBox rows={[
                      ['Off', 'Every block gets its own lecture session.'],
                      ['On (flexible)', 'A and B share one lecture whenever they can. If they cannot share a time and room, they are scheduled separately.'],
                      ['On + strict', 'A and B must share. If they cannot, that course is left unscheduled instead of being split.'],
                    ]} />
                    <CheckRow
                      id={`pc-strictmerge-${activeCat}`}
                      checked={cat.mergeBlocks && cat.strictMerge}
                      disabled={!cat.mergeBlocks}
                      onChange={v => upd({ strictMerge: v })}
                      title="Blocks must merge"
                      badge="Strict"
                      sub={cat.mergeBlocks ? 'Never schedule paired blocks separately.' : 'Turn on \u201cCombine Block A + B\u201d first.'}
                    />
                    {cat.mergeBlocks && cat.strictMerge && (
                      <CautionBox title="Before you keep this on">
                        <ul>
                          <li>If two blocks cannot get one shared time <em>and</em> room, the whole course is left unscheduled. You will see it in the generate report.</li>
                          <li>It needs a room that fits both blocks at once, and a time when both blocks and the teacher are free.</li>
                          <li>Lectures only. A course with an odd number of blocks (for example 3) still keeps its last block on its own.</li>
                          <li>Manual placement is not blocked. A block you place alone is flagged in the policy check instead.</li>
                        </ul>
                      </CautionBox>
                    )}
                  </div>
                </div>

                {/* — lunch — */}
                <div className={`pc-rule${cat.strictLunch ? ' on' : ''}`}>
                  <CheckRow
                    id={`pc-strictlunch-${activeCat}`}
                    checked={cat.strictLunch}
                    onChange={v => upd({ strictLunch: v })}
                    title={`Never let a class overlap lunch (${lunchLabel})`}
                    badge="Strict"
                    tip={(
                      <InfoTip title="Lunch break" width={320} example={`With this on, no class may touch ${lunchLabel}. Adjust the lunch window above in School hours if your college uses a different break.`}>
                        Lunch is currently set to {lunchLabel}. A class overlaps it if any part of the class falls inside that window.
                      </InfoTip>
                    )}
                  />
                  <div className="pc-rule-sub">
                    <ExplainBox rows={[
                      ['Off', 'Lunch is only a preference. The scheduler avoids it when it can, and may cross it to fit a class. The policy check shows a small note.'],
                      ['Strict', `No ${meta.title} class can start, end or run through lunch. A long one-day block must finish by ${fmtHourSlot(lunchWin.start)} or begin at ${fmtHourSlot(lunchWin.end)}.`],
                    ]} />
                    {cat.strictLunch && (
                      <CautionBox title="Before you keep this on">
                        <ul>
                          <li>It takes a full hour out of the middle of every day. Long one-day blocks (about 3 hours) can then only run in the morning or the afternoon, so room and teacher clashes become much more likely.</li>
                          <li>With few rooms, a short day, or a narrow time of day, generating may fail or take longer. The report lists the classes it could not place.</li>
                          <li>It is never relaxed, even if “Bend the patterns if nothing else fits” is on.</li>
                          <li>It applies to {meta.title} only. Open the other groups to set them separately.</li>
                          <li>Manual placement is not blocked. A class you place over lunch is flagged in the policy check instead.</li>
                        </ul>
                      </CautionBox>
                    )}
                  </div>
                </div>

                {/* — start or end of the day (PE only) — */}
                {activeCat === 'PE' && (
                  <div className={`pc-rule${cat.edgeRule === 'only' ? ' on' : ''}`}>
                    <div style={{ fontSize: 13, color: 'var(--ink)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
                      Place at the start or end of a section&apos;s day
                      <InfoTip title="Start or end of the day" width={320} example="A section has classes from 8:00 to 12:00. A PE class goes at 7:00 (right before) or at 12:00 (right after), not in the middle. On a free day it goes first thing.">
                        PE classes are normally fitted around a section&apos;s other classes so they do not split up the day.
                      </InfoTip>
                    </div>
                    <div className="pc-seg" role="group" aria-label="Start or end of the day">
                      <button type="button" className={(cat.edgeRule || 'prefer') === 'prefer' ? 'on' : ''} onClick={() => upd({ edgeRule: 'prefer' })}>Prefer</button>
                      <button type="button" className={cat.edgeRule === 'only' ? 'on' : ''} onClick={() => upd({ edgeRule: 'only' })}>Only</button>
                      <button type="button" className={cat.edgeRule === 'any' ? 'on' : ''} onClick={() => upd({ edgeRule: 'any' })}>Any time</button>
                    </div>
                    <div className="pc-rule-sub">
                      <ExplainBox rows={[
                        ['Prefer', 'The scheduler tries the start or end of the day first, but may use another time if that is all that is free. This is how PE has always worked.'],
                        ['Only', 'PE is never placed in the middle of a section\'s day. A class may be left unplaced if no start or end slot is free.'],
                        ['Any time', 'No preference. PE can go anywhere that is free.'],
                      ]} />
                      {cat.edgeRule === 'only' && (
                        <CautionBox title="Before you keep this on">
                          <ul>
                            <li>It is never relaxed. If a section has no free slot right before or after its classes, that PE class is reported as not placed.</li>
                            <li>It works badly with fixed start times, because a fixed time rarely lines up with the edge of a day.</li>
                            <li>Manual placement can still override it for a single run.</li>
                          </ul>
                        </CautionBox>
                      )}
                    </div>
                  </div>
                )}
              </Block>

              {/* 6. More options (weekly patterns only) */}
              {cat.mode === 'templates' && (
                <section style={{ paddingTop: 16, borderTop: '1px solid var(--border)' }}>
                  <button type="button" onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen}
                    style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'inherit', fontSize: 14, fontWeight: 800, color: 'var(--ink)' }}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: moreOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><polyline points="9 18 15 12 9 6" /></svg>
                    More options
                  </button>
                  {moreOpen && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
                      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', fontSize: 13, color: 'var(--ink)' }}>
                        <input type="checkbox" checked={!!cat.allowRelaxation} onChange={e => upd({ allowRelaxation: e.target.checked })} style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)' }} />
                        <span>
                          <strong>Bend the patterns if nothing else fits</strong>
                          <span style={{ marginLeft: 8 }}>
                            <InfoTip title="Automatic relaxation" width={310}>
                              If the strict patterns cannot fit every section, the scheduler may place a class as a long block on another active day
                              instead of giving up. Turn off if you would rather get an error than a bent pattern.
                            </InfoTip>
                          </span>
                        </span>
                      </label>
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}