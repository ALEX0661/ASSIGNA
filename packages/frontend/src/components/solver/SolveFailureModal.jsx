import { useEffect, useRef, useState } from 'react'

/*
 * Shown when a solve fails. Explains what went wrong and lists the fixes the
 * backend worked out (`failure.fixes`), each one a button that applies the fix
 * and, where it makes sense, runs the solver again.
 *
 * Presentational only: the page owns what a fix actually does (`onApplyFix`).
 * Styling uses the app's CSS variables with inline styles, so it does not
 * depend on a <style> tag the page might not have injected yet. The two
 * `solve-action-btn` classes come from SchedulerPage's stylesheet.
 *
 * failure = {
 *   code, title, reasons[], suggestions[], fixes[], phase_label, solver_status,
 *   timed_out, course_count, section_count, locked_count, solve_stats[]
 * }
 * fix = { id, kind, label, detail, risk: 'none'|'order'|'setting'|'move', recommended, params }
 *
 * failure.partial = { resumable, process_id, solved: [{ phase, label, events }] } describes the
 * classes the failed attempt had already placed. When resumable, a settings fix can either
 * continue from the failed phase or start over, and the footer offers both.
 *
 * failure.notes = [{ tone, title, text }] is context shown apart from the reasons, e.g. that approved
 * schedules from other programs are what's in the way.
 *
 * settingsScope: 'saved' (admin: rule fixes change the saved settings) or 'run' (coordinator: they apply to
 * this generation only and nothing is saved).
 *
 * Handlers: onApplyFix(fix, { resume }), onRetryPart(), onStartOver().
 */

const RISK = {
  none:    { text: 'Nothing is saved',        bg: 'var(--meadow-soft)',      fg: 'var(--meadow-text)', bd: 'var(--meadow-border)' },
  order:   { text: 'Changes the phase order', bg: 'rgba(245,158,11,0.12)',   fg: '#D97706',            bd: 'rgba(245,158,11,0.3)' },
  setting: { text: 'Changes a saved setting', bg: 'rgba(245,158,11,0.12)',   fg: '#D97706',            bd: 'rgba(245,158,11,0.3)' },
  move:    { text: 'Moves classes already placed', bg: 'rgba(245,158,11,0.12)', fg: '#D97706',          bd: 'rgba(245,158,11,0.3)' },
}

// Rule changes mean different things for an admin (saved) and a coordinator (this run only).
const RUN_ONLY = { text: 'This run only. Nothing is saved', bg: 'var(--meadow-soft)', fg: 'var(--meadow-text)', bd: 'var(--meadow-border)' }
const riskFor = (fix, scope) => (scope === 'run' && fix.risk === 'setting') ? RUN_ONLY : (RISK[fix.risk] || RISK.none)

const BUTTON_LABEL = {
  policy_patch:         'Apply and try again',
  reorder_phase:        'Apply and start over',
  free_phases:          'Move and continue',
  retry_without_locked: 'Try without them',
  open_manual:          'Open manual placement',
  goto:                 'Open settings',
  retry:                'Start over',
  retry_standard:       'Use the standard rules',
}

const SOLVER_STATUS = {
  INFEASIBLE:    'Proved impossible',
  UNKNOWN:       'Ran out of time',
  MODEL_INVALID: 'Model error',
}

function errorLines(err) {
  const d = err?.response?.data?.detail
  if (Array.isArray(d)) return d.map(x => x?.msg || String(x))
  if (typeof d === 'string' && d.trim()) return d.split('\n').filter(Boolean)
  return [err?.message || 'That did not work. Nothing was changed.']
}

function lead(f) {
  if (f.timed_out) return "The solver didn't prove this is impossible. It ran out of time before it found a schedule."
  if (f.code === 'infeasible') return 'The solver checked every placement the current rules allow, and none of them fit.'
  return null
}

function Chip({ children, tone }) {
  const t = tone === 'warn'
    ? { bg: 'rgba(239,68,68,0.1)', fg: '#EF4444', bd: 'rgba(239,68,68,0.25)' }
    : { bg: 'var(--bg, #F2F7F4)', fg: 'var(--muted, #4B7060)', bd: 'var(--border)' }
  return (
    <span style={{ fontSize: 11.5, fontWeight: 600, padding: '3px 10px', borderRadius: 20, background: t.bg, color: t.fg, border: `1px solid ${t.bd}` }}>
      {children}
    </span>
  )
}

function Spinner() {
  return (
    <svg className="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  )
}

function FixCard({ fix, busyKey, error, onRun, scope }) {
  const risk = riskFor(fix, scope)
  // policy_patch can continue from the failed phase or start over; free_phases is always a continue.
  const canChoose = fix.kind === 'policy_patch' && fix.params?.resumable
  const buttons = canChoose
    ? [{ resume: true,  label: 'Fix and continue',   primary: fix.recommended },
       { resume: false, label: 'Fix and start over', primary: false }]
    : fix.kind === 'free_phases'
      ? [{ resume: true,  label: BUTTON_LABEL.free_phases, primary: fix.recommended }]
      : [{ resume: false, label: BUTTON_LABEL[fix.kind] || 'Apply', primary: fix.recommended }]
  return (
    <div style={{
      background: 'var(--surface, #fff)', borderRadius: 12, padding: '14px 16px',
      border: `1px solid ${fix.recommended ? 'var(--meadow-border)' : 'var(--border)'}`,
      boxShadow: fix.recommended ? '0 0 0 3px var(--meadow-soft)' : 'none',
    }}>
      <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>{fix.label}</span>
            {fix.recommended && (
              <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 20, background: 'var(--meadow)', color: '#fff' }}>
                Try this first
              </span>
            )}
          </div>
          <div style={{ fontSize: 12.5, lineHeight: 1.55, color: 'var(--muted, #4B7060)' }}>{fix.detail}</div>
          <div style={{ marginTop: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 20, background: risk.bg, color: risk.fg, border: `1px solid ${risk.bd}` }}>
              {risk.text}
            </span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
          {buttons.map(b => {
            const key = `${fix.id}|${b.resume ? 'resume' : 'fresh'}`
            return (
              <button
                key={key}
                className={`solve-action-btn ${b.primary ? 'primary' : 'ghost'}`}
                style={{ padding: '8px 14px', fontSize: 12.5, justifyContent: 'center' }}
                disabled={!!busyKey}
                onClick={() => onRun(fix, b.resume)}
              >
                {busyKey === key ? <><Spinner /> Working…</> : b.label}
              </button>
            )
          })}
        </div>
      </div>
      {error && (
        <div role="alert" style={{ marginTop: 10, padding: '8px 10px', borderRadius: 8, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
          {error.map((l, i) => <div key={i} style={{ fontSize: 12, color: '#EF4444', lineHeight: 1.5 }}>{l}</div>)}
        </div>
      )}
    </div>
  )
}

export default function SolveFailureModal({ failure, applied = [], settingsScope = 'saved', onClose, onApplyFix, onUndo, onRetryPart, onStartOver, onReview }) {
  const [busyId, setBusyId] = useState(null)   // a fix card's `${id}|${resume|fresh}`, or `undo:${id}`
  const [errors, setErrors] = useState({})
  const panelRef = useRef(null)

  // Focus the dialog when it opens and hand focus back when it closes.
  useEffect(() => {
    const prev = document.activeElement
    panelRef.current?.focus()
    return () => { try { prev?.focus?.() } catch { /* element is gone */ } }
  }, [])

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !busyId) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busyId, onClose])

  if (!failure) return null

  const fixes = failure.fixes || []
  const reasons = failure.reasons || []
  // Backend suggestions that a fix card already covers would just repeat it.
  const extras = (failure.suggestions || []).filter(Boolean)
  const stats = failure.solve_stats || []
  const reduceMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const leadText = lead(failure)
  const partial = failure.partial
  const canResume = !!(partial?.resumable && onRetryPart)
  const where = failure.phase_label || 'the failed phase'

  async function run(fix, resume) {
    setBusyId(`${fix.id}|${resume ? 'resume' : 'fresh'}`)
    setErrors(e => ({ ...e, [fix.id]: null }))
    try {
      await onApplyFix(fix, { resume: !!resume })
    } catch (err) {
      setErrors(e => ({ ...e, [fix.id]: errorLines(err) }))
    } finally {
      setBusyId(null)
    }
  }

  async function undo(entry) {
    setBusyId(`undo:${entry.id}`)
    try { await onUndo(entry) }
    catch (err) { setErrors(e => ({ ...e, [`undo:${entry.id}`]: errorLines(err) })) }
    finally { setBusyId(null) }
  }

  return (
    <div
      onClick={() => { if (!busyId) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 650, display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 12, background: 'var(--backdrop)', backdropFilter: 'blur(4px)',
        animation: reduceMotion ? 'none' : 'fadeIn 0.2s ease-out',
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="solve-failure-title"
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 660, maxHeight: '92dvh', display: 'flex', flexDirection: 'column', overflow: 'hidden',
          background: 'var(--surface, #fff)', borderRadius: 16, border: '1px solid var(--border)',
          boxShadow: '0 24px 48px rgba(0,0,0,0.25)', outline: 'none',
          animation: reduceMotion ? 'none' : 'slideUp .25s cubic-bezier(0.16, 1, 0.3, 1)',
          fontFamily: "'Inter', sans-serif",
        }}
      >
        {/* header */}
        <div style={{ padding: '22px 26px 18px', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
            <div style={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0, background: 'rgba(239,68,68,0.1)', border: '1.5px solid #FCA5A5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#EF4444" strokeWidth="2.5" aria-hidden="true">
                <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 id="solve-failure-title" style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--ink, #0E2A20)', lineHeight: 1.3 }}>
                {failure.title || "The schedule couldn't be generated"}
              </h2>
              {leadText && <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.55, color: 'var(--muted, #4B7060)' }}>{leadText}</p>}
              {(failure.phase_label || failure.solver_status || failure.section_count > 0 || failure.locked_count > 0) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  {failure.phase_label && <Chip>{failure.phase_label}</Chip>}
                  {failure.solver_status && <Chip tone="warn">{SOLVER_STATUS[failure.solver_status] || failure.solver_status}</Chip>}
                  {failure.section_count > 0 && <Chip>{failure.section_count} section{failure.section_count !== 1 ? 's' : ''} in this phase</Chip>}
                  {failure.locked_count > 0 && <Chip>{failure.locked_count} manual placement{failure.locked_count !== 1 ? 's' : ''}</Chip>}
                </div>
              )}
            </div>
            <button
              onClick={onClose} disabled={!!busyId} title="Close" aria-label="Close"
              style={{ background: 'none', border: 'none', cursor: busyId ? 'not-allowed' : 'pointer', color: 'var(--muted, #4B7060)', padding: 4, lineHeight: 0, borderRadius: 6, flexShrink: 0 }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          </div>
        </div>

        {/* body */}
        <div style={{ overflowY: 'auto', flex: 1, padding: '18px 26px 22px', background: 'var(--bg, #F2F7F4)' }}>
          {reasons.length > 0 && (
            <section style={{ marginBottom: 20 }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>What went wrong</h3>
              <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {reasons.map((r, i) => (
                  <li key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13, lineHeight: 1.55, color: 'var(--ink, #0E2A20)' }}>
                    <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: '50%', background: '#EF4444', flexShrink: 0, marginTop: 7 }} />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(failure.notes || []).map((n, i) => (
            <section key={i} role="note" style={{ marginBottom: 20, padding: '12px 14px', borderRadius: 12, background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.3)' }}>
              {n.title && <h3 style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 700, color: '#4F46E5' }}>{n.title}</h3>}
              <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--ink, #0E2A20)' }}>{n.text}</p>
            </section>
          ))}

          {canResume && (
            <section style={{ marginBottom: 20, padding: '12px 14px', borderRadius: 12, background: 'var(--surface, #fff)', border: '1px solid var(--border)' }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 13, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>Already placed in this attempt</h3>
              <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.55, color: 'var(--muted, #4B7060)' }}>
                {partial.solved.map(s => `${s.label} (${s.events} ${s.events === 1 ? 'class' : 'classes'})`).join(', ')}.
                {' '}None of this is saved yet. You can continue from {where} and keep it, or start over.
              </p>
            </section>
          )}

          {applied.length > 0 && (
            <section style={{ marginBottom: 20, padding: '12px 14px', borderRadius: 12, background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: 'var(--meadow-text)' }}>{settingsScope === 'run' ? 'Changed for this run only' : 'Changed during this session'}</h3>
              {applied.map(a => (
                <div key={a.id + a.category} style={{ marginTop: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ flex: 1, fontSize: 12.5, color: 'var(--ink, #0E2A20)' }}>{a.label}</span>
                    <button
                      className="solve-action-btn ghost" style={{ padding: '5px 10px', fontSize: 12 }}
                      disabled={!!busyId} onClick={() => undo(a)}
                    >
                      {busyId === `undo:${a.id}` ? <><Spinner /> Undoing…</> : 'Undo'}
                    </button>
                  </div>
                  {errors[`undo:${a.id}`] && errors[`undo:${a.id}`].map((l, i) => <div key={i} role="alert" style={{ fontSize: 12, color: '#EF4444', marginTop: 4 }}>{l}</div>)}
                </div>
              ))}
            </section>
          )}

          <section>
            <h3 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>Ways to fix it</h3>
            {fixes.length === 0 ? (
              <div style={{ padding: '14px 16px', borderRadius: 12, background: 'var(--surface, #fff)', border: '1px solid var(--border)', fontSize: 13, lineHeight: 1.55, color: 'var(--muted, #4B7060)' }}>
                There's no automatic fix for this one. Review readiness to see what's missing, or run the solver again.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {fixes.map(f => <FixCard key={f.id} fix={f} busyKey={busyId} error={errors[f.id]} onRun={run} scope={settingsScope} />)}
              </div>
            )}
          </section>

          {extras.length > 0 && (
            <details style={{ marginTop: 18 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: 'var(--muted, #4B7060)' }}>Other things to check</summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12.5, lineHeight: 1.6, color: 'var(--muted, #4B7060)' }}>
                {extras.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </details>
          )}

          {stats.length > 0 && (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 600, color: 'var(--muted, #4B7060)' }}>Solver details</summary>
              <pre style={{ margin: '8px 0 0', padding: 12, borderRadius: 8, background: 'var(--surface, #fff)', border: '1px solid var(--border)', fontSize: 11.5, lineHeight: 1.5, fontFamily: "'IBM Plex Mono', monospace", color: 'var(--muted, #4B7060)', overflowX: 'auto' }}>
                {JSON.stringify(stats, null, 2)}
              </pre>
            </details>
          )}
        </div>

        {/* footer */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', padding: '14px 26px', borderTop: '1px solid var(--border)', background: 'var(--surface, #fff)', flexShrink: 0 }}>
          <button className="solve-action-btn ghost" disabled={!!busyId} onClick={onReview}>Review readiness</button>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="solve-action-btn ghost" disabled={!!busyId} onClick={onClose}>Close</button>
            {canResume && (
              <button className="solve-action-btn ghost" disabled={!!busyId} onClick={onRetryPart}>Retry {where} only</button>
            )}
            <button className="solve-action-btn primary" disabled={!!busyId} onClick={onStartOver}>{canResume ? 'Start over' : 'Try again'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}