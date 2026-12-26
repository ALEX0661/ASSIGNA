import { useEffect, useMemo, useRef, useState } from 'react'
import { ALL_DAYS, CATEGORY_KEYS, CATEGORY_META, describeCategory, setCat, short, sortDays, validateDraft } from '../admin/policyHelpers'
import { getLunchWindow, fmtWindowFull } from '../../utils/workloadRules'

/*
 * Lets a coordinator change the dean's placement rules for ONE generation. Nothing here is saved: it only
 * produces an `override` ({ GROUP: { setting: value } }) that the page sends along with that generation. The
 * next generation starts from the standard rules again unless the page keeps the override.
 *
 * Self-contained on purpose (CSS variables + inline styles). The admin rules card relies on stylesheet
 * classes (pc-*, stg-*) the coordinator page doesn't load.
 *
 * Only settings that make sense to relax for one run are editable. Weekly patterns, start times and
 * the per-day limit stay with the admin.
 */

export const EDITABLE_KEYS = ['strictLunch', 'strictMerge', 'allowRelaxation', 'edgeRule', 'allowedDays', 'timeOfDay', 'timeStrength']
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// What an override changes, in words, for the chip on the page and the "changed" notes here.
const PHRASE = {
  strictLunch: v => v ? 'lunch break kept free' : 'lunch break may be used',
  strictMerge: v => v ? 'blocks must merge' : 'blocks need not merge',
  allowRelaxation: v => v ? 'looser day patterns allowed' : 'day patterns kept strict',
  edgeRule: v => ({ prefer: 'start or end of day preferred', only: 'start or end of day only', any: 'any time of day' }[v] || String(v)),
  allowedDays: v => `days: ${sortDays(v || []).map(short).join(', ') || 'none'}`,
  timeOfDay: v => ({ any: 'any time of day', morning: 'mornings', afternoon: 'afternoons' }[v] || String(v)),
  timeStrength: v => v === 'only' ? 'time of day is a hard rule' : 'time of day is a preference',
}
export function describeOverride(override, policy) {
  const out = []
  for (const [cat, patch] of Object.entries(override || {})) {
    const title = CATEGORY_META[cat]?.title || policy?.categories?.[cat]?.label || cat
    const bits = Object.entries(patch).map(([k, v]) => (PHRASE[k] ? PHRASE[k](v) : `${k}: ${String(v)}`))
    if (bits.length) out.push(`${title}: ${bits.join(', ')}`)
  }
  return out
}

/** Keep only the editable settings that actually differ from the saved rules. null when nothing differs. */
export function diffOverride(saved, draft) {
  const out = {}
  for (const cat of CATEGORY_KEYS) {
    const s = saved?.categories?.[cat], d = draft?.categories?.[cat]
    if (!s || !d) continue
    const patch = {}
    for (const k of EDITABLE_KEYS) if (k in d && !same(s[k], d[k])) patch[k] = d[k]
    if (Object.keys(patch).length) out[cat] = patch
  }
  return Object.keys(out).length ? out : null
}

/** Merge an override onto a policy (what the solver will use). Pure; the input is untouched. */
export function applyOverride(policy, override) {
  let p = policy
  for (const [cat, patch] of Object.entries(override || {})) if (p?.categories?.[cat]) p = setCat(p, cat, patch)
  return p
}

function Check({ id, checked, onChange, label, sub, changed }) {
  return (
    <label htmlFor={id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', padding: '8px 0' }}>
      <input id={id} type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)}
        style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)', flexShrink: 0 }} />
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>
        {label}{changed && <Changed />}
        {sub && <span style={{ display: 'block', fontSize: 12, fontWeight: 500, lineHeight: 1.45, color: 'var(--muted, #4B7060)', marginTop: 2 }}>{sub}</span>}
      </span>
    </label>
  )
}

function Changed() {
  return <span style={{ marginLeft: 8, fontSize: 10.5, fontWeight: 700, padding: '1px 7px', borderRadius: 20, background: 'rgba(245,158,11,0.12)', color: '#D97706', border: '1px solid rgba(245,158,11,0.3)' }}>Changed</span>
}

function Segmented({ label, value, options, onChange, changed }) {
  return (
    <div style={{ padding: '8px 0' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink, #0E2A20)', marginBottom: 6 }}>{label}{changed && <Changed />}</div>
      <div role="radiogroup" aria-label={label} style={{ display: 'inline-flex', flexWrap: 'wrap', maxWidth: '100%', padding: 2, borderRadius: 9, background: 'var(--bg, #F2F7F4)', border: '1px solid var(--border)' }}>
        {options.map(o => (
          <button key={o.v} type="button" role="radio" aria-checked={value === o.v} onClick={() => onChange(o.v)}
            style={{ padding: '6px 12px', borderRadius: 7, border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700, fontFamily: "'Inter', sans-serif",
              background: value === o.v ? 'var(--surface, #fff)' : 'transparent', color: value === o.v ? 'var(--ink, #0E2A20)' : 'var(--muted, #4B7060)',
              boxShadow: value === o.v ? '0 1px 3px rgba(0,0,0,0.08)' : 'none' }}>
            {o.l}
          </button>
        ))}
      </div>
    </div>
  )
}

function DayChips({ label, value, activeDays, onChange, changed }) {
  const toggle = d => onChange(sortDays(value.includes(d) ? value.filter(x => x !== d) : [...value, d]))
  return (
    <div style={{ padding: '8px 0' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink, #0E2A20)', marginBottom: 6 }}>{label}{changed && <Changed />}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {ALL_DAYS.map(d => {
          const on = value.includes(d), usable = activeDays.includes(d)
          return (
            <button key={d} type="button" aria-pressed={on} disabled={!usable && !on} onClick={() => toggle(d)}
              title={usable ? '' : 'This day is switched off for the school'}
              style={{ padding: '5px 11px', borderRadius: 20, fontSize: 12, fontWeight: 700, cursor: usable || on ? 'pointer' : 'not-allowed', opacity: usable || on ? 1 : 0.45,
                border: `1px solid ${on ? 'var(--meadow)' : 'var(--border)'}`, background: on ? 'var(--meadow-soft)' : 'var(--surface, #fff)', color: on ? 'var(--meadow-text)' : 'var(--muted, #4B7060)' }}>
              {short(d)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function PerRunRulesModal({ open, onClose, override, onApply, loadPolicy, activeDays, startHour, endHour }) {
  const [saved, setSaved] = useState(null)       // the dean's rules, read only
  const [draft, setDraft] = useState(null)
  const [loadError, setLoadError] = useState('')
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return
    let gone = false
    setLoadError('')
    Promise.resolve(loadPolicy()).then(res => {
      if (gone) return
      const pol = res?.policy || res
      if (!pol?.categories) { setLoadError("The standard rules couldn't be loaded."); return }
      setSaved(pol)
      setDraft(applyOverride(pol, override))
    }).catch(() => { if (!gone) setLoadError("The standard rules couldn't be loaded. Check your connection and try again.") })
    return () => { gone = true }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => { if (open) panelRef.current?.focus() }, [open, draft === null])
  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const pending = useMemo(() => (saved && draft ? diffOverride(saved, draft) : null), [saved, draft])
  const issues = useMemo(() => {
    if (!draft) return []
    try { return validateDraft({ policy: draft, days: activeDays, startHour, endHour }).filter(i => i.cat) } catch { return [] }
  }, [draft, activeDays, startHour, endHour])
  const blocking = issues.filter(i => i.level === 'error')

  if (!open) return null

  const patch = (cat, p) => setDraft(d => setCat(d, cat, p))
  const resetCat = cat => setDraft(d => setCat(d, cat, Object.fromEntries(EDITABLE_KEYS.filter(k => k in (saved.categories[cat] || {})).map(k => [k, saved.categories[cat][k]]))))
  const changedIn = (cat, k) => !same(saved?.categories?.[cat]?.[k], draft?.categories?.[cat]?.[k])

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 640, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, background: 'var(--backdrop)', backdropFilter: 'blur(4px)' }}>
      <div ref={panelRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="per-run-title" onClick={e => e.stopPropagation()}
        style={{ width: '100%', maxWidth: 680, maxHeight: '92dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--surface, #fff)', borderRadius: 16, border: '1px solid var(--border)', boxShadow: '0 24px 48px rgba(0,0,0,0.25)', outline: 'none', fontFamily: "'Inter', sans-serif" }}>

        <div style={{ padding: 'clamp(14px, 3vw, 20px) clamp(14px, 3vw, 26px) 16px', borderBottom: '1px solid var(--border)' }}>
          <h2 id="per-run-title" style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--ink, #0E2A20)' }}>Rules for this run</h2>
          <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)', fontSize: 12.5, lineHeight: 1.55, color: 'var(--meadow-text)', fontWeight: 600 }}>
            Changes here apply to this generation only. The admin's settings are never touched, and your draft will show these exceptions to the dean.
          </div>
        </div>

        <div style={{ overflowY: 'auto', flex: 1, padding: '6px clamp(12px, 3vw, 24px) 18px', background: 'var(--bg, #F2F7F4)' }}>
          {loadError && <div role="alert" style={{ marginTop: 14, fontSize: 13, color: '#EF4444' }}>{loadError}</div>}
          {!loadError && !draft && <div style={{ marginTop: 14, fontSize: 13, color: 'var(--muted, #4B7060)' }}>Loading the standard rules…</div>}

          {draft && CATEGORY_KEYS.map(cat => {
            const c = draft.categories[cat]
            if (!c) return null
            const catIssues = issues.filter(i => i.cat === cat)
            const anyChanged = EDITABLE_KEYS.some(k => changedIn(cat, k))
            return (
              <section key={cat} aria-label={CATEGORY_META[cat]?.title || cat} style={{ marginTop: 14, padding: '14px 16px', borderRadius: 12, background: 'var(--surface, #fff)', border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--ink, #0E2A20)' }}>{CATEGORY_META[cat]?.title || c.label || cat}</h3>
                  <span style={{ flex: 1 }} />
                  {anyChanged && (
                    <button type="button" onClick={() => resetCat(cat)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, fontWeight: 700, color: 'var(--meadow-text)', textDecoration: 'underline' }}>
                      Back to standard
                    </button>
                  )}
                </div>
                <div style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--muted, #4B7060)', margin: '4px 0 6px' }}>{describeCategory(c)}</div>

                <Check id={`${cat}-lunch`} checked={c.strictLunch} changed={changedIn(cat, 'strictLunch')} onChange={v => patch(cat, { strictLunch: v })}
                  label="Never overlap the lunch break" sub={`Off means classes may use ${fmtWindowFull(getLunchWindow(policy).start, getLunchWindow(policy).end)} when nothing else fits.`} />
                {c.mergeBlocks && (
                  <Check id={`${cat}-merge`} checked={c.strictMerge} changed={changedIn(cat, 'strictMerge')} onChange={v => patch(cat, { strictMerge: v })}
                    label="Back-to-back blocks must merge" sub="Off means they are still merged when possible, but it is not required." />
                )}
                {c.mode === 'templates' && (
                  <Check id={`${cat}-relax`} checked={c.allowRelaxation} changed={changedIn(cat, 'allowRelaxation')} onChange={v => patch(cat, { allowRelaxation: v })}
                    label="Allow looser day patterns" sub="When the weekly patterns don't fit, the solver may use a looser one instead of failing." />
                )}
                {cat === 'PE' && (
                  <Segmented label="Where in the day PE can go" value={c.edgeRule} changed={changedIn(cat, 'edgeRule')} onChange={v => patch(cat, { edgeRule: v })}
                    options={[{ v: 'only', l: 'Start or end only' }, { v: 'prefer', l: 'Prefer start or end' }, { v: 'any', l: 'Any time' }]} />
                )}
                {c.mode === 'flexible' && (
                  <DayChips label="Days classes can be placed on" value={c.allowedDays || []} activeDays={activeDays} changed={changedIn(cat, 'allowedDays')} onChange={v => patch(cat, { allowedDays: v })} />
                )}
                {(c.timeOfDay === 'any' || c.timeOfDay === 'morning' || c.timeOfDay === 'afternoon') && (
                  <>
                    <Segmented label="Time of day" value={c.timeOfDay} changed={changedIn(cat, 'timeOfDay')} onChange={v => patch(cat, { timeOfDay: v })}
                      options={[{ v: 'any', l: 'Any' }, { v: 'morning', l: 'Morning' }, { v: 'afternoon', l: 'Afternoon' }]} />
                    {c.timeOfDay !== 'any' && (
                      <Segmented label="How firm is it" value={c.timeStrength} changed={changedIn(cat, 'timeStrength')} onChange={v => patch(cat, { timeStrength: v })}
                        options={[{ v: 'prefer', l: 'Preference' }, { v: 'only', l: 'Hard rule' }]} />
                    )}
                  </>
                )}

                {catIssues.map((i, n) => (
                  <div key={n} role={i.level === 'error' ? 'alert' : 'note'} style={{ marginTop: 8, fontSize: 12, lineHeight: 1.5, color: i.level === 'error' ? '#EF4444' : '#D97706' }}>
                    {i.message}{i.hint ? ` ${i.hint}` : ''}
                  </div>
                ))}
              </section>
            )
          })}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center', padding: '14px clamp(12px, 3vw, 24px)', borderTop: '1px solid var(--border)', background: 'var(--surface, #fff)' }}>
          <button type="button" className="solve-action-btn ghost" onClick={() => { onApply(null); onClose() }} disabled={!override}>Use the standard rules</button>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="solve-action-btn ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="solve-action-btn primary" disabled={!draft || blocking.length > 0}
              title={blocking.length ? 'Fix the problems above first' : ''}
              onClick={() => { onApply(pending); onClose() }}>
              {pending ? 'Use for this run' : 'Use the standard rules'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
