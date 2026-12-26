import { useState, useEffect } from 'react'
import { useTour } from '../../hooks/useTour.jsx'
import { useSchedulingPolicy } from '../../hooks/useSchedulingPolicy'
import { coordGetSettings } from '../../services/api'
import { fmtHourFull, fmtWindowFull, fmtWindowCompact } from '../../utils/workloadRules'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'

export default function CoordSettingsPage() {
  const { TourElement, startTour } = useTour('coordSettings', [
    {
      target: '#tour-stg-dept-rules',
      title: 'Department Scheduling Rules',
      content: 'View the active operating days, school hours, lunch break, unit-to-hour ratios, and faculty workload caps configured by your Dean. These rules apply to your program schedule, Load Plan, and readiness checks.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-stg-theme',
      title: 'Color Theme & Dark Mode',
      content: 'Personalize your experience by selecting a custom accent color and toggling between light and dark modes. Your preference is saved locally.',
      placement: 'bottom',
    }
  ])

  const [activeTheme, setActiveTheme] = useState('default')
  const [isDarkMode, setIsDarkMode] = useState(false)
  const { workload, lunch, policy } = useSchedulingPolicy()
  const [deptSettings, setDeptSettings] = useState(null)

  useEffect(() => {
    coordGetSettings().then(d => setDeptSettings(d || null)).catch(() => null)
  }, [])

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
    const theme = root.getAttribute('data-theme') || 'default'
    setActiveTheme(theme)
    setIsDarkMode(root.getAttribute('data-mode') === 'dark')
  }, [])

  const handleModeChange = (dark) => {
    setIsDarkMode(dark)
    const root = document.documentElement
    if (dark) {
      root.setAttribute('data-mode', 'dark')
      localStorage.setItem('agy-mode', 'dark')
    } else {
      root.removeAttribute('data-mode')
      localStorage.setItem('agy-mode', 'light')
    }
  }

  const handleThemeChange = (id) => {
    setActiveTheme(id)
    const root = document.documentElement
    if (id === 'default') root.removeAttribute('data-theme')
    else root.setAttribute('data-theme', id)
    localStorage.setItem('agy-theme', id)
  }

  return (
    <div className="page">
      {TourElement}
      <div style={{ padding: 'clamp(14px, 3vw, 22px) clamp(12px, 3vw, 28px) 40px', fontFamily: "'Inter',sans-serif", display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ maxWidth: 800, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div id="tour-stg-dept-rules" className="stg-card" style={{ background: 'var(--surface)', borderRadius: 16, border: '1px solid var(--border)', padding: 'clamp(16px, 3vw, 24px)', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)' }}>Department Scheduling Rules</div>
                <ReadinessInfoBadge
                  label="About department scheduling rules"
                  title="Department Scheduling Rules"
                  note="Need a rule adjusted? Contact your Dean to update it in Dean Settings."
                >
                  College-wide limits set by your Dean. They apply automatically to every Program Chair&apos;s queue solve, Load Plan, Manual Placement, and readiness checks.
                </ReadinessInfoBadge>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>Active institutional limits applied to your program schedule, Load Plan, and readiness checks.</div>
            </div>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px', borderRadius: 999, background: 'var(--hover)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
              Managed by Dean
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            {[
              {
                label: 'Operating days',
                val: (deptSettings?.days || []).length ? deptSettings.days.map(d => d.slice(0, 3)).join(', ') : '—',
                infoTitle: 'Operating days',
                infoBody: 'Days of the week classes can be placed by the solver and Manual Placement. Switched-off days are never used.',
              },
              {
                label: 'School hours',
                val: deptSettings?.time ? `${fmtHourFull(deptSettings.time.start_time)} – ${fmtHourFull(deptSettings.time.end_time)}` : '—',
                infoTitle: 'School hours',
                infoBody: 'Daily opening and closing hours, divided into 30-minute slots. All generated classes and fixed start times must fit within this range.',
              },
              {
                label: 'Lunch break',
                val: `${fmtWindowFull(lunch.start, lunch.end)} (${lunch.duration}h)`,
                infoTitle: 'Lunch break',
                infoBody: 'Midday break avoided by the solver (hard-blocked for course groups with “Never overlap lunch” enabled), shaded in Manual Placement, and deducted from room capacity estimates.',
              },
              {
                label: 'Unit-to-hour ratios',
                val: `${policy?.lectureHoursPerUnit ?? 1}h lec · ${policy?.labHoursPerUnit ?? 3}h lab`,
                infoTitle: 'Unit-to-hour ratios',
                infoBody: `How course units convert into weekly contact hours for the solver, Load Plan, and room demand.`,
                infoNote: `Example: a 2 lec + 1 lab course schedules as ${Number(((2 * Number(policy?.lectureHoursPerUnit ?? 1)) + Number(policy?.labHoursPerUnit ?? 3)).toFixed(1))}h/week.`,
              },
              {
                label: 'Full-time prep tiers',
                val: `${workload.fullTimeTier1Cap}u (1–2) · ${workload.fullTimeTier2Cap}u (3–4) · ${workload.fullTimeTier3Cap}u (5+)`,
                infoTitle: 'Full-time prep tiers',
                infoBody: 'Regular teaching unit cap for full-time faculty based on distinct course titles (“preps”) taught — fewer preps allow a higher regular cap.',
                infoNote: 'Administrative deloading is subtracted from the regular cap.',
              },
              {
                label: 'Part-time ceiling',
                val: `${workload.partTimeCap}u + ${workload.partTimeBuffer}u buffer (${workload.partTimeHardMax}u max)`,
                infoTitle: 'Part-time ceiling',
                infoBody: 'Regular cap plus buffer forming a strict hard maximum (including deloading). Part-time instructors cannot exceed this ceiling across all approved programs.',
              },
              {
                label: 'Standard working window',
                val: `${fmtWindowCompact(workload.regularStart, workload.regularEnd)}`,
                infoTitle: 'Standard working window',
                infoBody: 'Regular working hours used to classify full-time excess teaching load as inside vs outside standard hours.',
                infoNote: `Classes ending by ${fmtHourFull(workload.regularStart)} or starting at/after ${fmtHourFull(workload.regularEnd)} count as outside.`,
              },
              {
                label: 'Inside excess allowance',
                val: `${workload.fullTimeInsideExcess}u max inside window`,
                infoTitle: 'Inside excess allowance',
                infoBody: `Maximum excess units above a full-time instructor’s regular cap that may sit inside ${fmtWindowCompact(workload.regularStart, workload.regularEnd)}.`,
                infoNote: 'Any excess beyond this must be placed outside the standard window.',
              },
            ].map(({ label, val, infoTitle, infoBody, infoNote }) => (
              <div key={label} style={{ padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>{label}</div>
                  <ReadinessInfoBadge label={`About ${label}`} title={infoTitle} note={infoNote}>
                    {infoBody}
                  </ReadinessInfoBadge>
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', marginTop: 6 }}>{val}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="stg-card" style={{ background: 'var(--surface)', borderRadius: 16, border: '1px solid var(--border)', padding: 'clamp(16px, 3vw, 24px)', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
          <div id="tour-stg-theme" className="stg-card-head" style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20, flexWrap: 'wrap' }}>
            <div className="stg-icon-box" style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/><circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/></svg>
            </div>
            <div style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)' }}>Color Theme</div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Personalize the appearance of the application</div>
            </div>
          </div>
          <div className="stg-card-body">
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {availableThemes.map(t => (
                <button
                  key={t.id}
                  onClick={() => handleThemeChange(t.id)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px',
                    borderRadius: 10, background: activeTheme === t.id ? 'var(--meadow-soft)' : 'var(--surface)',
                    border: activeTheme === t.id ? '1.5px solid var(--meadow)' : '1px solid var(--border)',
                    cursor: 'pointer', transition: 'all 0.15s',
                    boxShadow: activeTheme === t.id ? `0 2px 8px ${t.color}33` : 'none'
                  }}
                >
                  <div style={{ width: 18, height: 18, borderRadius: '50%', background: t.color, border: '2px solid var(--surface)', boxShadow: '0 0 0 1px rgba(0,0,0,0.1)' }} />
                  <span style={{ fontSize: 13, fontWeight: activeTheme === t.id ? 700 : 500, color: activeTheme === t.id ? 'var(--meadow-text)' : 'var(--muted)' }}>
                    {t.name}
                  </span>
                </button>
              ))}
            </div>
            <div style={{ marginTop: 24, padding: '12px 16px', borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--meadow-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {isDarkMode ? (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
                  )}
                </div>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>Dark Mode</div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Switch to a darker appearance</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleModeChange(!isDarkMode)}
                style={{
                  width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
                  background: isDarkMode ? 'var(--meadow)' : '#CBD5E1', position: 'relative',
                  transition: 'background 0.2s'
                }}
              >
                <div style={{
                  width: 20, height: 20, borderRadius: '50%', background: 'var(--surface, #fff)',
                  position: 'absolute', top: 2, left: isDarkMode ? 22 : 2,
                  transition: 'left 0.2s cubic-bezier(0.34, 1.56, 0.64, 1)',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
                }} />
              </button>
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  )
}