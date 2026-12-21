import { useEffect, useMemo, useState } from 'react'

function timeAgo(ts) {
  if (!ts) return ''
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000))
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} hr ago`
  const d = Math.round(h / 24)
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`
  return new Date(ts).toLocaleDateString()
}

const termLabel = p => [p.academicYear ? `A.Y. ${p.academicYear}` : null, p.semester].filter(Boolean).join(' • ')

const matchesTerm = (p, term) =>
  !!term && p.semester === term.semester && (p.academicYear || '') === (term.academicYear || '')

const iconBtn = {
  width: 34, height: 34, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)',
  color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  cursor: 'pointer', padding: 0, flexShrink: 0,
}
const smallBtn = {
  padding: '6px 12px', minHeight: 34, borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
  fontFamily: "'Inter',sans-serif", border: '1px solid var(--meadow-border)',
  background: 'var(--meadow-soft)', color: 'var(--meadow-text)', whiteSpace: 'nowrap',
}

const PencilIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
)
const TrashIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" />
  </svg>
)

function PlanRow({ plan, isActive, sameTerm, busy, onResume, onRename, onDelete }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(plan.name)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!confirming) return
    const t = setTimeout(() => setConfirming(false), 3500)
    return () => clearTimeout(t)
  }, [confirming])

  const save = () => {
    const clean = draft.trim()
    if (clean && clean !== plan.name) onRename(plan.id, clean)
    setEditing(false)
  }

  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 16px',
        borderTop: '1px solid var(--border)',
        borderLeft: `3px solid ${sameTerm ? 'var(--meadow)' : 'transparent'}`,
        background: sameTerm ? 'var(--meadow-soft)' : 'transparent',
      }}
    >
      <div style={{ flex: '1 1 180px', minWidth: 0 }}>
        {editing ? (
          <input
            autoFocus
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false) }}
            onBlur={save}
            className="sch-input"
            style={{ width: '100%', height: 28, padding: '3px 10px', fontSize: 12 }}
          />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
            <span title={plan.name} style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{plan.name}</span>
            {isActive && (
              <span style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 7px', borderRadius: 99, background: 'var(--meadow)', color: '#fff', flexShrink: 0 }}>Open</span>
            )}
            {sameTerm && !isActive && (
              <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 7px', borderRadius: 99, background: 'var(--surface)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)', flexShrink: 0 }}>This term</span>
            )}
          </div>
        )}
        <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {termLabel(plan)} · {plan.pinnedCount || 0} pinned · edited {timeAgo(plan.updatedAt)}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
        <button type="button" onClick={() => onResume(plan.id)} disabled={busy} style={{ ...smallBtn, opacity: busy ? 0.5 : 1, cursor: busy ? 'not-allowed' : 'pointer' }}>
          {isActive ? 'Continue' : 'Resume'}
        </button>
        <button type="button" title="Rename" aria-label={`Rename plan ${plan.name}`} onClick={() => { setDraft(plan.name); setEditing(true) }} style={iconBtn}><PencilIcon /></button>
        <button
          type="button"
          title={confirming ? 'Click again to delete this plan' : 'Delete plan'}
          aria-label={confirming ? `Confirm delete plan ${plan.name}` : `Delete plan ${plan.name}`}
          onClick={() => (confirming ? onDelete(plan.id) : setConfirming(true))}
          style={confirming
            ? { ...iconBtn, width: 'auto', padding: '0 10px', background: '#EF4444', borderColor: '#EF4444', color: '#fff', fontSize: 11.5, fontWeight: 700 }
            : { ...iconBtn, color: '#EF4444', borderColor: '#FFD0D0', background: 'rgba(220,38,38,.08)' }}
        >
          {confirming ? 'Delete?' : <TrashIcon />}
        </button>
      </div>
    </div>
  )
}

/* Saved manual plans. Plans for the currently selected term are listed first, then the rest by most recent edit. */
export default function ManualPlansPanel({ plans, activePlanId, currentTerm, busy, onResume, onNew, onRename, onDelete }) {
  const sorted = useMemo(
    () => [...plans].sort((a, b) =>
      (Number(matchesTerm(b, currentTerm)) - Number(matchesTerm(a, currentTerm))) || ((b.updatedAt || 0) - (a.updatedAt || 0))),
    [plans, currentTerm?.semester, currentTerm?.academicYear], // eslint-disable-line react-hooks/exhaustive-deps
  )

  return (
    <div className="sch-card" id="tour-sch-manual-plans">
      <div className="sch-card-header" style={{ padding: '10px 16px', flexWrap: 'wrap', gap: 10, borderBottom: sorted.length ? undefined : 'none' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 className="sch-card-title" style={{ fontSize: 13.5 }}>
            Manual Plans
            {sorted.length > 0 && (
              <span style={{ marginLeft: 8, fontSize: 10.5, fontWeight: 800, padding: '1px 8px', borderRadius: 99, background: 'var(--meadow)', color: '#fff' }}>{sorted.length}</span>
            )}
          </h2>
          <p className="sch-card-sub">Saved automatically. Plans for the selected term are listed first.</p>
        </div>
        <button type="button" onClick={onNew} disabled={busy} style={{ ...smallBtn, opacity: busy ? 0.5 : 1, cursor: busy ? 'not-allowed' : 'pointer' }}>
          + New plan
        </button>
      </div>

      {sorted.length === 0 ? (
        <div style={{ padding: '12px 16px 14px', fontSize: 12, color: 'var(--muted)', fontWeight: 500, lineHeight: 1.5 }}>
          No manual plans yet. Press <strong>Place classes</strong> above or <strong>New plan</strong> to start one for the selected term.
        </div>
      ) : (
        <div>
          {sorted.map(p => (
            <PlanRow
              key={p.id}
              plan={p}
              isActive={p.id === activePlanId}
              sameTerm={matchesTerm(p, currentTerm)}
              busy={busy}
              onResume={onResume}
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}