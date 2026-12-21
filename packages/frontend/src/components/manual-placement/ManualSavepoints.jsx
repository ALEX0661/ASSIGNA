import { useEffect, useRef, useState } from 'react'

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

/* ── Changelog: what changed between two snapshots of pins ──
   Computed from the snapshots themselves, so older savepoints get a changelog too and nothing extra is stored.
   Returns null when a snapshot has no pins downloaded yet (savepoint made on another device). */
function fmtSummary(sm) {
  if (!sm) return ''
  const days = Array.isArray(sm.days) ? sm.days.filter(d => typeof d === 'string').map(d => d.slice(0, 3)).join('/') : (typeof sm.days === 'string' ? sm.days : '')
  const period = typeof sm.period === 'string' ? sm.period : ''
  const room = typeof sm.room === 'string' ? sm.room : ''
  return [days, period, room].filter(Boolean).join(' · ')
}

const entrySig = e => JSON.stringify([e?.selection ?? null, e?.summary ?? null])

export function diffSnapshots(prev, next) {
  const p = prev?.lockedByReq
  const n = next?.lockedByReq
  if (!p || !n) return null
  const ps = prev.skippedReqs || {}
  const ns = next.skippedReqs || {}
  const changes = []
  for (const id of Object.keys(n)) {
    if (!p[id]) changes.push({ type: 'pin', id, detail: fmtSummary(n[id].summary) })
    else if (entrySig(p[id]) !== entrySig(n[id])) changes.push({ type: 'move', id, detail: fmtSummary(n[id].summary) })
  }
  for (const id of Object.keys(p)) {
    if (!n[id] && !ns[id]) changes.push({ type: 'unpin', id })
  }
  for (const id of Object.keys(ns)) {
    if (ns[id] && !ps[id]) changes.push({ type: 'skip', id })
  }
  for (const id of Object.keys(ps)) {
    if (ps[id] && !ns[id] && !n[id]) changes.push({ type: 'unskip', id })
  }
  const order = { pin: 0, move: 1, unpin: 2, skip: 3, unskip: 4 }
  return changes.sort((a, b) => order[a.type] - order[b.type])
}

const CHANGE_META = {
  pin:    { mark: '+', color: 'var(--meadow-text)', text: 'pinned' },
  move:   { mark: '↔', color: '#D97706',            text: 'moved' },
  unpin:  { mark: '−', color: '#EF4444',            text: 'unpinned' },
  skip:   { mark: '○', color: 'var(--muted)',       text: 'left to the solver' },
  unskip: { mark: '○', color: 'var(--muted)',       text: 'back in the queue' },
}

function summarize(changes) {
  const c = {}
  changes.forEach(x => { c[x.type] = (c[x.type] || 0) + 1 })
  const parts = []
  if (c.pin) parts.push(`${c.pin} pinned`)
  if (c.move) parts.push(`${c.move} moved`)
  if (c.unpin) parts.push(`${c.unpin} unpinned`)
  if (c.skip) parts.push(`${c.skip} left to solver`)
  if (c.unskip) parts.push(`${c.unskip} back in queue`)
  return parts.join(' · ')
}

const MAX_SHOWN_CHANGES = 30

function ChangeList({ changes, describeReq }) {
  const shown = changes.slice(0, MAX_SHOWN_CHANGES)
  return (
    <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 3 }}>
      {shown.map(ch => {
        const m = CHANGE_META[ch.type]
        return (
          <div key={`${ch.type}:${ch.id}`} style={{ display: 'flex', gap: 6, fontSize: 11, lineHeight: 1.4, minWidth: 0 }}>
            <span style={{ color: m.color, fontWeight: 800, width: 12, flexShrink: 0, textAlign: 'center' }}>{m.mark}</span>
            <span style={{ minWidth: 0 }}>
              <span style={{ fontWeight: 700, color: 'var(--ink)' }}>{describeReq(ch.id)}</span>
              <span style={{ color: 'var(--muted)', fontWeight: 600 }}>
                {' '}{m.text}{(ch.type === 'pin' || ch.type === 'move') && ch.detail ? ` to ${ch.detail}` : ''}
              </span>
            </span>
          </div>
        )
      })}
      {changes.length > shown.length && (
        <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, paddingLeft: 18 }}>+{changes.length - shown.length} more</div>
      )}
    </div>
  )
}

const toggleBtn = {
  background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit',
  fontSize: 11, fontWeight: 700, color: 'var(--meadow-text)', textAlign: 'left',
}

const btn = {
  height: 28, padding: '0 11px', borderRadius: 8, fontSize: 11.5, fontWeight: 700, cursor: 'pointer',
  fontFamily: 'inherit', whiteSpace: 'nowrap', border: '1px solid var(--meadow-border)',
  background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
}

/* Autosave status + savepoints dropdown for the Manual Placement top bar.
   status:  { state: 'saved' | 'saving' | 'error', at: timestamp | null }
   onCreate(label) -> { ok, duplicate? }     onRestore(savepoint)     onDelete(id)
   current:      { lockedByReq, skippedReqs } right now, used for the "since your last savepoint" changelog
   describeReq:  reqId -> readable name (e.g. "CS 101 Lec") for the changelog */
export default function ManualSavepoints({ status, sync = null, savepoints = [], onCreate, onRestore, onDelete, current = null, describeReq = id => id }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState('')
  const [msg, setMsg] = useState(null) // { text, error }
  const [confirmId, setConfirmId] = useState(null)
  const [loadingId, setLoadingId] = useState(null)
  const [expandedId, setExpandedId] = useState(null) // which changelog is open ('unsaved' or a savepoint id)
  const [, tick] = useState(0)
  const wrapRef = useRef(null)

  // keep "2 min ago" fresh
  useEffect(() => {
    const t = setInterval(() => tick(n => n + 1), 30000)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    if (!open) return
    const onDown = e => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  useEffect(() => {
    if (!confirmId) return
    const t = setTimeout(() => setConfirmId(null), 3500)
    return () => clearTimeout(t)
  }, [confirmId])

  // Local save state first, then sync state (when the page passes `sync`)
  const state = status?.state || 'saved'
  const syncState = sync?.state
  let statusText
  let statusColor = 'var(--muted)'
  if (state === 'error') { statusText = 'Not saved: browser storage is full or blocked'; statusColor = '#EF4444' }
  else if (sync && (syncState === 'error' || syncState === 'offline')) { statusText = 'Saved on this device. Not synced yet, retrying'; statusColor = '#D97706' }
  else if (state === 'saving' || (sync && (syncState === 'syncing' || sync.dirty))) statusText = syncState === 'syncing' ? 'Syncing…' : 'Saving…'
  else statusText = status?.at ? `${sync ? 'Synced' : 'Saved'} ${timeAgo(status.at)}` : (sync ? 'Synced' : 'Saved')

  const latest = savepoints[0]
  const unsaved = current && latest?.lockedByReq ? diffSnapshots(latest, current) : null

  const save = () => {
    const res = onCreate ? onCreate(label) : { ok: false }
    if (!res.ok) setMsg({ text: 'Could not save: browser storage is full or blocked.', error: true })
    else if (res.duplicate) setMsg({ text: 'Nothing has changed since your last savepoint.', error: false })
    else { setMsg({ text: `Saved "${res.savepoint.label}".`, error: false }); setLabel('') }
  }

  const restore = async sp => {
    if (loadingId) return
    if (confirmId !== `r:${sp.id}`) { setConfirmId(`r:${sp.id}`); return }
    setConfirmId(null)
    setLoadingId(sp.id)
    let ok = true
    try { ok = (await onRestore(sp)) !== false } catch { ok = false }
    setLoadingId(null)
    if (ok) setOpen(false)
    else setMsg({ text: "Couldn't load that savepoint. Check your connection and try again.", error: true })
  }

  const remove = sp => {
    if (confirmId !== `d:${sp.id}`) { setConfirmId(`d:${sp.id}`); return }
    onDelete(sp.id)
    setConfirmId(null)
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ fontSize: 11.5, fontWeight: 600, color: statusColor, whiteSpace: 'nowrap' }}>
        {statusText}
      </span>
      <button type="button" onClick={() => { setOpen(o => !o); setMsg(null) }} style={btn} title="Savepoints. Ctrl+S saves one right away">
        Savepoints{savepoints.length ? ` (${savepoints.length})` : ''}
      </button>

      {open && (
        <div
          style={{
            position: 'absolute', top: 36, right: 0, width: 360, zIndex: 30,
            background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,.14)', overflow: 'hidden',
          }}
        >
          <div style={{ padding: 12, borderBottom: '1px solid var(--border)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, lineHeight: 1.45, marginBottom: 8 }}>
              Your work is saved automatically. A savepoint is a named copy of your pins you can come back to.
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                value={label}
                onChange={e => setLabel(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') save() }}
                placeholder="Name (optional)"
                maxLength={60}
                className="sch-input"
                style={{ flex: 1, minWidth: 0, height: 28, padding: '3px 10px', fontSize: 12 }}
              />
              <button type="button" onClick={save} style={btn} title="Save a savepoint (Ctrl+S)">Save point</button>
            </div>
            {msg && (
              <div style={{ marginTop: 6, fontSize: 11.5, fontWeight: 600, color: msg.error ? '#EF4444' : 'var(--meadow-text)' }}>{msg.text}</div>
            )}
          </div>

          {unsaved && (
            <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', background: 'var(--bg)' }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 3 }}>
                Since your last savepoint
              </div>
              {unsaved.length === 0 ? (
                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>No unsaved changes</span>
              ) : (
                <>
                  <button type="button" onClick={() => setExpandedId(x => (x === 'unsaved' ? null : 'unsaved'))} aria-expanded={expandedId === 'unsaved'} style={toggleBtn}>
                    {summarize(unsaved)} {expandedId === 'unsaved' ? '▴' : '▾'}
                  </button>
                  {expandedId === 'unsaved' && <ChangeList changes={unsaved} describeReq={describeReq} />}
                </>
              )}
            </div>
          )}

          <div style={{ maxHeight: 340, overflowY: 'auto' }}>
            {savepoints.length === 0 ? (
              <div style={{ padding: '14px 12px', fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>No savepoints yet.</div>
            ) : savepoints.map((sp, i) => {
              // Changelog = this savepoint compared with the one saved just before it (the oldest starts from nothing)
              const older = savepoints[i + 1]
              const changes = sp.lockedByReq ? diffSnapshots(older || { lockedByReq: {}, skippedReqs: {} }, sp) : null
              return (
              <div key={sp.id} style={{ padding: '8px 12px', borderTop: i ? '1px solid var(--border)' : 'none' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                    <span title={sp.label} style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sp.label}</span>
                    {sp.kind === 'auto' && (
                      <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 6px', borderRadius: 99, border: '1px solid var(--border)', color: 'var(--muted)', flexShrink: 0 }}>Auto</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, marginTop: 1 }}>
                    {sp.pinnedCount || 0} pinned · {timeAgo(sp.createdAt)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => restore(sp)}
                  style={confirmId === `r:${sp.id}` ? { ...btn, background: 'var(--meadow)', color: '#fff', borderColor: 'var(--meadow)' } : btn}
                  title="Replace your current pins with this savepoint (you can undo with Ctrl+Z)"
                >
                  {loadingId === sp.id ? 'Loading…' : confirmId === `r:${sp.id}` ? 'Restore?' : 'Restore'}
                </button>
                <button
                  type="button"
                  onClick={() => remove(sp)}
                  title={confirmId === `d:${sp.id}` ? 'Click again to delete' : 'Delete savepoint'}
                  style={confirmId === `d:${sp.id}`
                    ? { ...btn, background: '#EF4444', borderColor: '#EF4444', color: '#fff' }
                    : { ...btn, background: 'transparent', borderColor: 'var(--border)', color: '#EF4444', padding: '0 9px' }}
                >
                  {confirmId === `d:${sp.id}` ? 'Delete?' : '×'}
                </button>
              </div>
              {changes && (
                <div style={{ marginTop: 5 }}>
                  {changes.length === 0 ? (
                    <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>No changes from the one before</span>
                  ) : (
                    <>
                      <button type="button" onClick={() => setExpandedId(x => (x === sp.id ? null : sp.id))} aria-expanded={expandedId === sp.id} style={toggleBtn}>
                        Changes: {summarize(changes)} {expandedId === sp.id ? '▴' : '▾'}
                      </button>
                      {expandedId === sp.id && <ChangeList changes={changes} describeReq={describeReq} />}
                    </>
                  )}
                </div>
              )}
              </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}