import { useState } from 'react'

/**
 * Structured editor for a department's programs: [{ code, name }, ...].
 * Supports adding, inline editing (code & full degree name), duplicate checks, and removal.
 */
export default function ProgramListEditor({ items = [], onChange, compact = false }) {
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState('')

  const [editingIdx, setEditingIdx] = useState(null)
  const [editCode, setEditCode] = useState('')
  const [editName, setEditName] = useState('')

  function handleAdd() {
    const cleanCode = code.trim().toUpperCase().replace(/\s+/g, '-')
    const cleanName = name.trim()
    if (!cleanCode) {
      setErr('Enter a program code (e.g. BSA).')
      return
    }
    if (items.some(p => p.code.toUpperCase() === cleanCode)) {
      setErr(`${cleanCode} is already in the list.`)
      return
    }
    onChange([...items, { code: cleanCode, name: cleanName || cleanCode }])
    setCode('')
    setName('')
    setErr('')
  }

  function startEdit(idx) {
    setEditingIdx(idx)
    setEditCode(items[idx].code)
    setEditName(items[idx].name || '')
    setErr('')
  }

  function cancelEdit() {
    setEditingIdx(null)
    setEditCode('')
    setEditName('')
    setErr('')
  }

  function saveEdit(idx) {
    const cleanCode = editCode.trim().toUpperCase().replace(/\s+/g, '-')
    const cleanName = editName.trim()
    if (!cleanCode) {
      setErr('Program code cannot be empty.')
      return
    }
    const conflict = items.some((p, i) => i !== idx && p.code.toUpperCase() === cleanCode)
    if (conflict) {
      setErr(`${cleanCode} is already in the list.`)
      return
    }
    const next = items.map((p, i) => (i === idx ? { code: cleanCode, name: cleanName || cleanCode } : p))
    onChange(next)
    cancelEdit()
  }

  function handleRemove(idx) {
    if (editingIdx === idx) cancelEdit()
    else if (editingIdx !== null && idx < editingIdx) setEditingIdx(editingIdx - 1)
    onChange(items.filter((_, i) => i !== idx))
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
    width: '100%',
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {items.length > 0 ? (
        <div style={{
          display: 'flex', flexDirection: 'column', gap: 6,
          maxHeight: compact ? 250 : 300, overflowY: 'auto',
          padding: 8, borderRadius: 10,
          border: '1px solid var(--border)', background: 'var(--bg)',
        }}>
          {items.map((p, idx) => {
            if (editingIdx === idx) {
              return (
                <div
                  key={`${p.code}-${idx}`}
                  style={{
                    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 110px), 1fr))', gap: 6, alignItems: 'center',
                    padding: '6px 7px', borderRadius: 8,
                    background: 'var(--surface)', border: '1.5px solid var(--meadow)',
                  }}
                >
                  <input
                    style={{ ...inputStyle, padding: '5px 7px', fontWeight: 700 }}
                    value={editCode}
                    onChange={e => setEditCode(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveEdit(idx) } if (e.key === 'Escape') cancelEdit() }}
                    placeholder="Code"
                    autoFocus
                  />
                  <input
                    style={{ ...inputStyle, padding: '5px 8px' }}
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveEdit(idx) } if (e.key === 'Escape') cancelEdit() }}
                    placeholder="Full degree name"
                  />
                  <button
                    type="button"
                    onClick={() => saveEdit(idx)}
                    style={{
                      padding: '5px 9px', borderRadius: 6, border: 'none',
                      background: 'var(--meadow)', color: '#fff',
                      fontSize: 11.5, fontWeight: 700, cursor: 'pointer',
                    }}
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={cancelEdit}
                    style={{
                      padding: '5px 8px', borderRadius: 6, border: '1px solid var(--border)',
                      background: 'var(--bg)', color: 'var(--muted)',
                      fontSize: 11.5, fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              )
            }

            return (
              <div
                key={`${p.code}-${idx}`}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8,
                  padding: '6px 9px', borderRadius: 8,
                  background: 'var(--surface)', border: '1px solid var(--border)',
                }}
              >
                <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
                  <span style={{
                    fontSize: 11, fontWeight: 800, padding: '3px 8px', borderRadius: 6,
                    background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
                    flexShrink: 0, letterSpacing: '0.03em',
                  }}>
                    {p.code}
                  </span>
                  <span style={{
                    fontSize: 12.5, color: 'var(--ink)', fontWeight: 500,
                    lineHeight: 1.35, wordBreak: 'break-word',
                  }}>
                    {p.name || p.code}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => startEdit(idx)}
                    title={`Edit ${p.code}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 4,
                      padding: '4px 8px', borderRadius: 6,
                      border: '1px solid var(--border)', background: 'var(--bg)',
                      color: 'var(--ink)', fontSize: 11, fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                    </svg>
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(idx)}
                    title={`Remove ${p.code}`}
                    aria-label={`Remove ${p.code}`}
                    style={{
                      width: 26, height: 26, borderRadius: 6,
                      border: '1px solid transparent', background: 'transparent',
                      color: 'var(--muted)', fontSize: 15, fontWeight: 700, cursor: 'pointer',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div style={{
          padding: '12px', borderRadius: 9, border: '1px dashed var(--border)',
          fontSize: 11.5, color: 'var(--muted)', textAlign: 'center',
        }}>
          No programs added yet. Add one below.
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <input
          style={{ ...inputStyle, flex: '0 1 110px', minWidth: 96 }}
          value={code}
          onChange={e => { setCode(e.target.value); if (err) setErr('') }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAdd() } }}
          placeholder="Code (BSA)"
        />
        <input
          style={{ ...inputStyle, flex: '1 1 200px', minWidth: 160 }}
          value={name}
          onChange={e => { setName(e.target.value); if (err) setErr('') }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); handleAdd() } }}
          placeholder="Full degree name (e.g. Bachelor of Science in Accountancy)"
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
      </div>

      {err && <div style={{ fontSize: 11.5, color: '#DC2626', fontWeight: 600 }}>{err}</div>}
    </div>
  )
}
