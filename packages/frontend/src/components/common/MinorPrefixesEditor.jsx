import { useState } from 'react'
import { DEFAULT_MINOR_PREFIXES, normalizeMinorPrefixes } from '../../utils/departments'

const PREFIX_RE = /^[A-Z0-9_-]{1,20}$/

/**
 * Reusable chip/tag editor for a department's minor / external-department course prefixes.
 */
export default function MinorPrefixesEditor({ prefixes = [], onChange, compact = false }) {
  const [input, setInput] = useState('')
  const [err, setErr] = useState('')

  const list = normalizeMinorPrefixes(Array.isArray(prefixes) ? prefixes : [])

  function handleAdd() {
    const tokens = input
      .split(/[,;\n\s]+/)
      .map(s => s.trim().toUpperCase())
      .filter(Boolean)

    if (!tokens.length) {
      setErr('Enter a course prefix (e.g. GEC, FIL, PATHFIT).')
      return
    }

    const next = [...list]
    const seen = new Set(next)
    for (const token of tokens) {
      if (!PREFIX_RE.test(token)) {
        setErr(`Invalid prefix "${token}". Use letters, numbers, "-" or "_" only.`)
        return
      }
      if (!seen.has(token)) {
        seen.add(token)
        next.push(token)
      }
    }

    if (next.length === list.length) {
      setErr(`${tokens[0]} is already in the list.`)
      return
    }

    onChange?.(next)
    setInput('')
    setErr('')
  }

  function handleRemove(token) {
    onChange?.(list.filter(p => p !== token))
    setErr('')
  }

  function handleResetDefaults() {
    onChange?.([...DEFAULT_MINOR_PREFIXES])
    setErr('')
  }

  const inputStyle = {
    padding: compact ? '7px 9px' : '8px 10px',
    borderRadius: 8,
    border: '1.5px solid var(--border)',
    background: 'var(--surface)',
    color: 'var(--ink)',
    fontSize: 12,
    fontFamily: 'Inter, sans-serif',
    outline: 'none',
    boxSizing: 'border-box',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center',
        padding: '8px 10px', borderRadius: 10,
        border: '1px solid var(--border)', background: 'var(--bg)',
        minHeight: compact ? 38 : 42,
      }}>
        {list.length > 0 ? list.map(p => (
          <span
            key={p}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '3px 8px 3px 9px', borderRadius: 99,
              background: 'var(--meadow-soft)', border: '1px solid var(--meadow-border)',
              color: 'var(--meadow-text)', fontSize: 11.5, fontWeight: 700,
              letterSpacing: '0.03em',
            }}
          >
            {p}
            <button
              type="button"
              onClick={() => handleRemove(p)}
              aria-label={`Remove ${p}`}
              title={`Remove ${p}`}
              className="sa-compact-chip"
              style={{
                width: 16, height: 16, borderRadius: '50%',
                border: 'none', background: 'transparent',
                color: 'var(--meadow-text)', fontSize: 14, lineHeight: 1, fontWeight: 700,
                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                padding: 0,
              }}
            >
              ×
            </button>
          </span>
        )) : (
          <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
            No minor course prefixes configured — all courses will be treated as major courses.
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <input
          style={{ ...inputStyle, flex: '1 1 180px', minWidth: 150 }}
          value={input}
          onChange={e => { setInput(e.target.value.toUpperCase()); if (err) setErr('') }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleAdd()
            }
          }}
          placeholder="Add prefix (e.g. GEC, FIL, PATHFIT)"
        />
        <button
          type="button"
          onClick={handleAdd}
          style={{
            padding: compact ? '7px 12px' : '8px 14px', borderRadius: 8,
            border: '1px solid var(--meadow-border)', background: 'var(--meadow-soft)',
            color: 'var(--meadow-text)', fontSize: 12, fontWeight: 700,
            cursor: 'pointer', whiteSpace: 'nowrap',
          }}
        >
          + Add
        </button>
        <button
          type="button"
          onClick={handleResetDefaults}
          style={{
            padding: compact ? '7px 10px' : '8px 12px', borderRadius: 8,
            border: '1px solid var(--border)', background: 'var(--bg)',
            color: 'var(--muted)', fontSize: 11.5, fontWeight: 600,
            cursor: 'pointer', whiteSpace: 'nowrap',
          }}
        >
          Reset defaults
        </button>
      </div>

      <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.45 }}>
        Courses starting with these prefixes are treated as minor / external-department subjects (requiring explicit specialization for auto-assign and listing external faculty first during manual assignment).
      </div>

      {err && <div style={{ fontSize: 11.5, color: '#DC2626', fontWeight: 600 }}>{err}</div>}
    </div>
  )
}
