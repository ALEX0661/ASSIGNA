import { useState, useMemo, useEffect, useRef } from 'react'
import { useIsMobile } from '../../hooks/useIsMobile'
import { programColor, sectionColor, PROGRAM_SHADE_PALETTE } from './svHelpers'

// ── Green theme tokens (unified with other pages) ──────────────────────
export const TV = {
  deep:   'var(--meadow, var(--meadow))',
  mid:    'var(--mint)',
  light:  'var(--meadow-border)',
  pale:   'var(--meadow-soft)',
  border: 'var(--border)',
  text:   'var(--ink)',
  muted: 'var(--muted, #4B7060)',
}

// ── Modal overlay ─────────────────────────────────────────────────────────────
// z-index 9999 — safely above all session cards (max ~2000) and overlays (200)
export function ModalOverlay({ onClose, children }) {
  return (
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed', inset: 0,
        background: 'var(--backdrop)',
        backdropFilter: 'blur(3px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 'max(8px, env(safe-area-inset-top, 8px)) 8px max(8px, env(safe-area-inset-bottom, 8px))',
        zIndex: 9999,
      }}
    >
      {children}
    </div>
  )
}

export function ModalHeader({ title, subtitle, onClose, fontSize = 16 }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18 }}>
      <div>
        <p style={{ fontWeight: 700, fontSize, margin: 0, color: TV.text, letterSpacing: '-.3px' }}>{title}</p>
        {subtitle && <p style={{ fontSize: 11.5, color: TV.muted, margin: '3px 0 0' }}>{subtitle}</p>}
      </div>
      <button
        onClick={onClose}
        style={{
          background: TV.pale, border: `1px solid ${TV.border}`,
          width: 28, height: 28, borderRadius: 8,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', color: TV.muted, fontSize: 16, lineHeight: 1,
          transition: 'all .15s', flexShrink: 0,
        }}
        onMouseEnter={e => { e.currentTarget.style.background = TV.light; e.currentTarget.style.color = TV.text }}
        onMouseLeave={e => { e.currentTarget.style.background = TV.pale;  e.currentTarget.style.color = TV.muted }}
      >×</button>
    </div>
  )
}

export function ModalFooter({ selectedCount, onClose }) {
  return (
    <div style={{ marginTop: 20, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: `1px solid ${TV.border}`, paddingTop: 16 }}>
      <span style={{ fontSize: 12, color: TV.muted }}>{selectedCount} selected</span>
      <button
        onClick={onClose}
        style={{
          padding: '7px 18px', fontSize: 12.5, fontWeight: 600,
          background: 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))',
          color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer',
          fontFamily: 'Inter, sans-serif',
        }}
      >Done</button>
    </div>
  )
}

// ── Filter chip ───────────────────────────────────────────────────────────────
export function Chip({ label, active, color, onClick }) {
  const activeBg     = color?.bg     ?? TV.pale
  const activeText   = color?.text   ?? TV.deep
  const activeBorder = color?.border ?? TV.light
  return (
    <button
      onClick={onClick}
      style={{
        padding: '4px 11px', borderRadius: 20, fontSize: 11.5, cursor: 'pointer',
        fontWeight: active ? 600 : 400,
        border:     `1px solid ${active ? activeBorder : TV.border}`,
        background: active ? activeBg  : 'var(--surface)',
        color:      active ? activeText : TV.muted,
        transition: 'all .15s', whiteSpace: 'nowrap',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      {label}
    </button>
  )
}

export function FilterButton({ active, count, onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '4px 11px', borderRadius: 20, fontSize: 11.5, cursor: 'pointer',
        background: active ? TV.pale   : 'var(--surface)',
        color:      active ? TV.deep   : TV.muted,
        border:     `1px solid ${active ? TV.light : TV.border}`,
        fontWeight: active ? 600 : 400,
        fontFamily: 'Inter, sans-serif',
        transition: 'all .15s',
      }}
    >
      {count === 0 ? 'All' : `${count} Selected`}
    </button>
  )
}

export function FilterRow({ label, children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 10, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.8px', whiteSpace: 'nowrap' }}>
        {label}
      </span>
      {children}
    </div>
  )
}

// ── Conflict badge ─────────────────────────────────────────────────────────────
export function ConflictBadge({ label }) {
  const isRoom = label?.includes('Room')
  const isFac  = label?.includes('Faculty')
  const isSec  = label?.includes('Section')
  const multi  = [isRoom, isFac, isSec].filter(Boolean).length > 1

  let bg = 'rgba(239, 68, 68, 0.05)', color = '#EF4444', border = 'rgba(220, 38, 38, 0.25)'
  if (multi)      { bg = 'rgba(217, 119, 6, 0.05)'; color = '#c2410c'; border = 'rgba(217, 119, 6, 0.25)' }
  else if (isFac) { bg = 'rgba(37, 99, 235, 0.1)'; color = '#60A5FA'; border = '#bfdbfe' }
  else if (isSec) { bg = '#fdf4ff'; color = '#7e22ce'; border = '#e9d5ff' }

  return (
    <span style={{
      fontSize: 9.5, fontWeight: 700,
      background: bg, color, border: `1px solid ${border}`,
      borderRadius: 4, padding: '1px 6px', whiteSpace: 'nowrap',
    }}>
      ⚠ {label || 'Conflict'}
    </span>
  )
}

export function MergedBadge() {
  return (
    <span style={{
      fontSize: 9.5, fontWeight: 700,
      background: 'var(--meadow-soft)', color: TV.deep,
      border: `1px solid ${TV.light}`,
      borderRadius: 4, padding: '1px 6px', whiteSpace: 'nowrap',
    }}>
      ⚡ Merged
    </span>
  )
}

// ── Conflict summary bar ──────────────────────────────────────────────────────
export function ConflictSummaryBar({ conflictMap, compact = false }) {
  if (conflictMap.size === 0) return null
  const vals = [...conflictMap.values()]
  const roomCount    = vals.filter(v => v.label.includes('Room')).length
  const sectionCount = vals.filter(v => v.label.includes('Section')).length
  const facultyCount = vals.filter(v => v.label.includes('Faculty')).length

  if (compact) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
        <span style={{ fontSize: 10, fontWeight: 700, color: '#FCA5A5', whiteSpace: 'nowrap' }}>⚠</span>
        {roomCount > 0 && (
          <span style={{ fontSize: 10, background: 'rgba(239, 68, 68, 0.1)', color: '#FCA5A5', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: 10, padding: '1px 7px', fontWeight: 700, whiteSpace: 'nowrap' }}>
            {roomCount}R
          </span>
        )}
        {sectionCount > 0 && (
          <span style={{ fontSize: 10, background: 'rgba(168, 85, 247, 0.1)', color: '#C084FC', border: '1px solid rgba(168, 85, 247, 0.3)', borderRadius: 10, padding: '1px 7px', fontWeight: 700, whiteSpace: 'nowrap' }}>
            {sectionCount}S
          </span>
        )}
        {facultyCount > 0 && (
          <span style={{ fontSize: 10, background: 'rgba(37, 99, 235, 0.1)', color: '#60A5FA', border: '1px solid rgba(59, 130, 246, 0.3)', borderRadius: 10, padding: '1px 7px', fontWeight: 700, whiteSpace: 'nowrap' }}>
            {facultyCount}F
          </span>
        )}
        <span style={{ fontSize: 10, color: TV.muted, whiteSpace: 'nowrap' }}>conflict{conflictMap.size !== 1 ? 's' : ''}</span>
      </div>
    )
  }

  return (
    <div style={{
      display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
      background: 'rgba(220, 38, 38, 0.05)', border: '1px solid rgba(239, 68, 68, 0.3)',
      borderRadius: 10, padding: '8px 14px', marginBottom: 12,
    }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: '#FCA5A5' }}>⚠ Conflicts today:</span>
      {roomCount    > 0 && <span style={{ fontSize: 11, background: 'rgba(239, 68, 68, 0.1)', color: '#FCA5A5', border: '1px solid rgba(239, 68, 68, 0.4)', borderRadius: 20, padding: '2px 10px', fontWeight: 600 }}>{roomCount} Room</span>}
      {sectionCount > 0 && <span style={{ fontSize: 11, background: 'rgba(168, 85, 247, 0.1)', color: '#C084FC', border: '1px solid rgba(168, 85, 247, 0.3)', borderRadius: 20, padding: '2px 10px', fontWeight: 600 }}>{sectionCount} Section</span>}
      {facultyCount > 0 && <span style={{ fontSize: 11, background: 'rgba(37, 99, 235, 0.1)', color: '#60A5FA', border: '1px solid rgba(59, 130, 246, 0.3)', borderRadius: 20, padding: '2px 10px', fontWeight: 600 }}>{facultyCount} Faculty</span>}
      <span style={{ fontSize: 11, color: TV.muted, marginLeft: 4 }}>{conflictMap.size} affected session{conflictMap.size > 1 ? 's' : ''}</span>
      <InfoBadge
        title="Conflict Breakdown"
        text="Shows overlapping sessions detected on the active day across rooms, sections, or faculty."
        items={[
          { label: 'Room', desc: 'Two non-merged classes booked in the same room at the same time.' },
          { label: 'Section', desc: 'A student block has two classes overlapping.' },
          { label: 'Faculty', desc: 'An instructor is assigned to two classes at the same time.' },
        ]}
      />
    </div>
  )
}

// ── Legend ────────────────────────────────────────────────────────────────────
export function Legend() {
  const items = [
    { color: TV.muted,  border: TV.border, bg: 'var(--surface)',    label: 'Normal' },
    { color: TV.deep,   border: TV.light,  bg: TV.pale,   label: 'Merged Block' },
    { color: '#FCA5A5', border: '#fca5a5', bg: 'rgba(220, 38, 38, 0.05)', label: 'Conflict' },
  ]
  return (
    <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', fontSize: 11, color: TV.muted }}>
      {items.map(({ color, border, bg, label }) => (
        <span key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: 3, background: bg, border: `2px solid ${border}`, flexShrink: 0, display: 'inline-block' }} />
          <span style={{ fontWeight: 500 }}>{label}</span>
        </span>
      ))}
      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 9, color: TV.muted }}>· Drag cards to reschedule</span>
      </span>
    </div>
  )
}

// ── Program Color Legend ──────────────────────────────────────────────────────
// Always-visible horizontal legend.
// Shows each program's accent colours (one per block letter actually present)
// so users can immediately match card stripes to blocks.
export function ProgramLegend({ events = [] }) {
  const isMobile = useIsMobile()
  const [open, setOpen] = useState(false)
  const [isDark, setIsDark] = useState(document.documentElement.getAttribute('data-mode') === 'dark')

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.getAttribute('data-mode') === 'dark')
    })
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => observer.disconnect()
  }, [])

  // Collect programs & the block letters that are actually in the schedule
  const programBlocks = useMemo(() => {
    const map = {}
    events.forEach(e => {
      if (!e.program) return
      const prog = e.program.toUpperCase()
      if (!map[prog]) map[prog] = new Set()
      if (e.block) map[prog].add(e.block.toUpperCase())
    })
    return map
  }, [events])

  const programs = Object.keys(programBlocks).sort()
  if (programs.length === 0) return null

  return (
    <div style={{
      background: 'var(--surface)', border: `1px solid ${TV.border}`,
      borderRadius: 10, overflow: 'hidden', marginBottom: 10,
      fontFamily: 'Inter, sans-serif',
    }}>
      {/* ── Header ── */}
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: isMobile ? '7px 10px' : '8px 14px', gap: isMobile ? 8 : 10,
        borderBottom: open ? `1px solid ${TV.border}` : 'none',
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 10,
          flexWrap: isMobile ? 'nowrap' : 'wrap',
          overflowX: isMobile ? 'auto' : 'visible',
          WebkitOverflowScrolling: 'touch',
          scrollbarWidth: 'none',
          minWidth: 0, flex: 1,
        }}>
          {!isMobile && (
            <InfoBadge
              title="Program & Block Color Legend"
              text="Each program has its own color family, and each block letter (A, B, C…) gets a distinct shade stripe on its timetable cards. Click 'Details' on the right to see the full shade chart."
            />
          )}
          {/* Compact always-visible strip — one chip per program */}
          {programs.map(prog => {
            const blocks  = [...programBlocks[prog]].sort()
            const first   = sectionColor(prog, blocks[0] ?? 'A')
            return (
              <div key={prog} style={{
                display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0,
              }}>
                {/* Program label pill using base color */}
                <span style={{
                  fontSize: 9.5, fontWeight: 800,
                  background: first.bg,
                  border: `1.5px solid ${first.border}`,
                  color: first.text,
                  borderRadius: 20, padding: '1.5px 8px',
                  letterSpacing: '-.2px', whiteSpace: 'nowrap',
                }}>
                  {prog}
                </span>
                {/* Accent colour dots — hidden in collapsed header on mobile to keep strip on 1 line */}
                {!isMobile && blocks.map(bl => {
                  const c = sectionColor(prog, bl)
                  return (
                    <div
                      key={bl}
                      title={`${prog} · Block ${bl}`}
                      style={{
                        width: 18, height: 18, borderRadius: 4,
                        background: c.accent,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <span style={{ fontSize: 8, fontWeight: 900, color: c.badgeText }}>
                        {bl}
                      </span>
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>

        {/* Expand button */}
        <button
          onClick={() => setOpen(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: 4,
            background: 'transparent', border: 'none', cursor: 'pointer',
            fontSize: 10.5, fontWeight: 600, color: TV.muted, flexShrink: 0,
            padding: '2px 4px', borderRadius: 6, whiteSpace: 'nowrap',
          }}
        >
          {isMobile ? (open ? 'Hide' : 'Legend') : (open ? 'Less' : 'Details')}
          <svg
            width="11" height="11" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5"
            style={{ transform: open ? 'rotate(180deg)' : 'rotate(0)', transition: 'transform .2s' }}
          >
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </button>
      </div>

      {/* ── Expanded detail panel ── */}
      {open && (
        <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <p style={{ margin: 0, fontSize: 10, color: TV.muted, lineHeight: 1.5 }}>
            Each card's <strong style={{ color: TV.text }}>left stripe</strong> and{' '}
            <strong style={{ color: TV.text }}>block badge</strong> use the accent colour below.
            Block A is lightest, later blocks get progressively darker.
          </p>

          {/* Grid of all programs × all blocks */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
            gap: 8,
          }}>
            {programs.map(prog => {
              const blocks  = [...programBlocks[prog]].sort()
              const baseClr = programColor(prog)
              return (
                <div key={prog} style={{
                  background: isDark ? `color-mix(in srgb, ${baseClr.accent} 10%, var(--surface))` : baseClr.bg,
                  border: isDark ? `1.5px solid color-mix(in srgb, ${baseClr.accent} 25%, var(--surface))` : `1.5px solid ${baseClr.border}`,
                  borderRadius: 8, padding: '8px 10px',
                  display: 'flex', flexDirection: 'column', gap: 6,
                }}>
                  {/* Program header */}
                  <span style={{
                    fontSize: 11, fontWeight: 800, color: baseClr.text, letterSpacing: '-.3px',
                  }}>
                    {prog}
                  </span>

                  {/* Block swatches */}
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {blocks.map(bl => {
                      const c = sectionColor(prog, bl)
                      return (
                        <div key={bl} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
                          {/* Accent swatch (matches the left stripe on the card) */}
                          <div style={{
                            width: 36, height: 28,
                            background: c.accent,
                            borderRadius: 5,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            boxShadow: '0 1px 4px rgba(0,0,0,.15)',
                          }}>
                            <span style={{ fontSize: 11, fontWeight: 900, color: c.badgeText, letterSpacing: '-.3px' }}>
                              {bl}
                            </span>
                          </div>
                          {/* Card bg preview */}
                          <div style={{
                            width: 36, height: 6,
                            background: c.bg,
                            border: `1px solid ${c.border}`,
                            borderRadius: 3,
                          }} />
                          <span style={{ fontSize: 7.5, fontWeight: 700, color: baseClr.text, opacity: .7 }}>
                            Blk {bl}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Toast notification ────────────────────────────────────────────────────────
export function Toast({ message, type, onDismiss }) {
  const isErr = type === 'error'
  return (
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed', bottom: 28, right: 28, zIndex: 9999,
        padding: '12px 18px', borderRadius: 12,
        background: isErr ? 'rgba(239, 68, 68, 0.05)' : 'var(--hover)',
        border: `1px solid ${isErr ? 'rgba(220, 38, 38, 0.25)' : 'var(--meadow-border)'}`,
        color: isErr ? '#EF4444' : 'var(--meadow-mid)',
        fontSize: 13, fontWeight: 600, cursor: 'pointer',
        boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
        animation: 'svSlideIn .25s ease',
        display: 'flex', alignItems: 'center', gap: 8, maxWidth: 380,
        fontFamily: 'Inter, sans-serif',
      }}
    >
      <span>{isErr ? '⚠' : '✓'}</span>
      <span style={{ flex: 1 }}>{message}</span>
      <span style={{ opacity: .5, fontSize: 11 }}>click to dismiss</span>
    </div>
  )
}

// ── Conflict table ────────────────────────────────────────────────────────────
export function ConflictTable({ conflicts }) {
  if (!conflicts || conflicts.length === 0) return null
  return (
    <div style={{ overflowX: 'auto', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: 8, marginTop: 8 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
        <thead>
          <tr style={{ background: 'rgba(239, 68, 68, 0.05)' }}>
            {['Course', 'Section', 'Day', 'Time', 'Room', 'Faculty', 'Type'].map(h => (
              <th key={h} style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 700, color: '#FCA5A5', borderBottom: '1px solid #fecaca', whiteSpace: 'nowrap' }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {conflicts.map((c, i) => {
            const id = c.schedule_id ?? `${c.courseCode}-${c.block}-${c.session}-${c.day}`
            return (
              <tr key={id} style={{ background: i % 2 === 0 ? 'var(--surface)' : 'rgba(220, 38, 38, 0.05)' }}>
                <td style={{ padding: '5px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{c.courseCode}</td>
                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap' }}>{c.program} {c.year}-{c.block}</td>
                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap' }}>{c.day}</td>
                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap', fontSize: 10 }}>{c.period}</td>
                <td style={{ padding: '5px 8px', whiteSpace: 'nowrap' }}>{c.room || '—'}</td>
                <td style={{ padding: '5px 8px', overflow: 'hidden', maxWidth: 100, textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.faculty || 'TBA'}</td>
                <td style={{ padding: '5px 8px' }}><ConflictBadge label={c.conflictLabel} /></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ── Room chip ─────────────────────────────────────────────────────────────────
export function RoomChip({ room, selected, hasRoomConflict, hasMergePreview = false, onClick }) {
  let bg, border, color, shadow
  if (selected && hasRoomConflict) {
    bg = '#EF4444'; border = '#EF4444'; color = '#fff'; shadow = '0 0 0 2px rgba(220,38,38,.25)'
  } else if (selected && hasMergePreview) {
    bg = '#60A5FA'; border = '#60A5FA'; color = '#fff'; shadow = '0 0 0 2px rgba(37,99,235,.22)'
  } else if (selected) {
    bg = TV.deep; border = TV.deep; color = '#fff'; shadow = `0 0 0 2px rgba(0,0,0,.2)`
  } else if (hasRoomConflict) {
    bg = 'rgba(239, 68, 68, 0.05)'; border = '#fca5a5'; color = '#EF4444'; shadow = 'none'
  } else if (hasMergePreview) {
    bg = 'rgba(37, 99, 235, 0.1)'; border = '#93c5fd'; color = '#60A5FA'; shadow = '0 0 0 1.5px rgba(59,130,246,.18)'
  } else {
    bg = 'var(--bg)'; border = TV.border; color = TV.text; shadow = 'none'
  }
  return (
    <button
      onClick={onClick}
      title={
        hasRoomConflict ? '⚠ Room occupied at this time'
        : hasMergePreview ? '⊕ Would merge blocks at this time slot'
        : room
      }
      style={{
        padding: '4px 10px', borderRadius: 7, fontSize: 11,
        fontWeight: selected ? 700 : 400,
        background: bg, border: `1.5px solid ${border}`, color,
        cursor: 'pointer', transition: 'all .12s',
        whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 3,
        boxShadow: shadow, fontFamily: 'Inter, sans-serif',
      }}
    >
      {hasRoomConflict && <span style={{ fontSize: 9 }}>⚠</span>}
      {hasMergePreview && !hasRoomConflict && (
        <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
        </svg>
      )}
      {room}
    </button>
  )
}

export function PendingChangesModal({ pendingOverrides, onClose, onRevertAll, onSave, saving }) {
  const overrides = [...pendingOverrides.values()]
  return (
    <ModalOverlay onClose={onClose}>
      <div style={{
        background: 'var(--surface)', borderRadius: 14, padding: 'clamp(14px, 3vw, 22px)',
        width: 500, maxWidth: '96vw', maxHeight: '90dvh',
        display: 'flex', flexDirection: 'column',
        boxShadow: '0 20px 40px rgba(0,0,0,0.2)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--ink)' }}>Pending Changes</h2>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: 'var(--muted)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {overrides.map(o => {
            const sessType = (o.session || 'CLASS').toUpperCase();
            const progBlock = `${o.program || ''} ${o.year || ''}${o.block || ''}`.replace(/\s+/g, ' ').trim();

            // Split/Link (Merge) are structural changes recorded by
            // splitEvent/mergeWithNext in svHooks.js — they don't have
            // new_room/orig_room/etc the way a move or edit does, so the
            // generic field-diff layout below used to render a blank
            // "CLASS ()" card for them. Render their own summary instead.
            if (o.type === 'split' || o.type === 'merge') {
              return (
                <div key={o.id} style={{
                  padding: '12px 14px', borderRadius: 8, border: '1px solid var(--border)',
                  background: 'var(--hover)', display: 'flex', flexDirection: 'column', gap: 4
                }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>
                    {o.courseCode} {sessType} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)' }}>({progBlock})</span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text)', display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
                    {o.type === 'split' ? (
                      <div>
                        <span style={{color:'var(--muted)'}}>Split into:</span>{' '}
                        <span style={{fontWeight:600}}>{o.newPeriods?.[0]}</span> &amp; <span style={{fontWeight:600}}>{o.newPeriods?.[1]}</span>
                      </div>
                    ) : (
                      <div>
                        <span style={{color:'var(--muted)'}}>Linked:</span>{' '}
                        <span>{o.origPeriods?.[0]}</span> + <span>{o.origPeriods?.[1]}</span> &rarr; <span style={{fontWeight:600}}>{o.newPeriod}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            }

            return (
              <div key={o.id} style={{
                padding: '12px 14px', borderRadius: 8, border: '1px solid var(--border)',
                background: 'var(--hover)', display: 'flex', flexDirection: 'column', gap: 4
              }}>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>
                  {o.courseCode} {sessType} <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--muted)' }}>({progBlock})</span>
                </div>
              <div style={{ fontSize: 12, color: 'var(--text)', display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
                {o.new_room !== o.orig_room && <div><span style={{color:'var(--muted)'}}>Room:</span> {o.orig_room} &rarr; <span style={{fontWeight:600}}>{o.new_room}</span></div>}
                {o.new_day !== o.orig_day && <div><span style={{color:'var(--muted)'}}>Day:</span> {o.orig_day} &rarr; <span style={{fontWeight:600}}>{o.new_day}</span></div>}
                {o.new_period !== o.orig_period && <div><span style={{color:'var(--muted)'}}>Time:</span> {o.orig_period} &rarr; <span style={{fontWeight:600}}>{o.new_period}</span></div>}
                {o.new_faculty !== o.orig_faculty && <div><span style={{color:'var(--muted)'}}>Faculty:</span> {o.orig_faculty || 'TBA'} &rarr; <span style={{fontWeight:600}}>{o.new_faculty || 'TBA'}</span></div>}
              </div>
            </div>
          )})}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end', paddingTop: 16, borderTop: '1px solid var(--border)' }}>
          <button onClick={() => { onRevertAll(); onClose(); }} disabled={saving} style={{
            padding: '8px 16px', borderRadius: 8, fontWeight: 600, border: '1px solid var(--border)',
            background: 'var(--surface)', color: 'var(--text)', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.5 : 1
          }}>Revert All</button>
          <button onClick={() => { onSave(); onClose(); }} disabled={saving} style={{
            padding: '8px 16px', borderRadius: 8, fontWeight: 600, border: 'none',
            background: 'var(--meadow-mid)', color: 'white', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.5 : 1
          }}>Save Changes</button>
        </div>
      </div>
    </ModalOverlay>
  )
}

// ── Pending Changes Bar ───────────────────────────────────────────────────────
// Shows unsaved drag-drop moves with an auto-save countdown.
// autoSaveIn = number (seconds remaining) | null (no countdown active)
export function PendingChangesBar({ pendingOverrides, onSave, onRevertAll, onViewAll, saving }) {
  const count = pendingOverrides.size
  if (count === 0) return null

  const labels = [...pendingOverrides.values()].map(o => o.label)

  // Countdown ring — simple progress arc drawn in SVG
  const pct   = 0   // 5-second window
  const r     = 7, circ = 2 * Math.PI * r
  const dash  = circ * pct

  return (
    <div className="sv-pending-bar" style={{
      display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
      borderRadius: 10, padding: '8px 14px', marginBottom: 10,
      fontFamily: 'Inter, sans-serif',
    }}>
      {/* Icon + count */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <svg className="sv-pb-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5">
          <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>
          <line x1="12" y1="16" x2="12.01" y2="16"/>
        </svg>
        <span className="sv-pb-count" style={{ fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
          {count} unsaved change{count !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Scrollable change list */}
      <div style={{ flex: 1, overflow: 'hidden', minWidth: 0 }}>
        <span className="sv-pb-labels" style={{ fontSize: 10.5, opacity: .8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'block' }}>
          {labels.join(' • ')}
        </span>
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
        <button
          className="sv-pb-undo"
          onClick={onViewAll}
          disabled={saving}
          title="View all changes in detail"
          style={{
            padding: '5px 13px', fontSize: 11.5, fontWeight: 600,
            borderRadius: 7,
            cursor: saving ? 'not-allowed' : 'pointer',
            fontFamily: 'Inter, sans-serif', opacity: saving ? .5 : 1,
            transition: 'all .15s', display: 'flex', alignItems: 'center', gap: 4,
            background: 'rgba(255,255,255,0.1)', color: 'inherit', border: 'none'
          }}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
            <circle cx="12" cy="12" r="3" />
          </svg>
          View All
        </button>
        <button
          className="sv-pb-undo"
          onClick={onRevertAll}
          disabled={saving}
          title="Undo all pending moves"
          style={{
            padding: '5px 13px', fontSize: 11.5, fontWeight: 600,
            borderRadius: 7,
            cursor: saving ? 'not-allowed' : 'pointer',
            fontFamily: 'Inter, sans-serif', opacity: saving ? .5 : 1,
            transition: 'all .15s', display: 'flex', alignItems: 'center', gap: 4,
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>
          </svg>
          Undo All
        </button>
        <button
          onClick={onSave}
          disabled={saving}
          style={{
            padding: '5px 14px', fontSize: 11.5, fontWeight: 700,
            background: saving
              ? '#F59E0B'
              : 'linear-gradient(135deg,#d97706,#b45309)',
            color: '#fff', border: 'none', borderRadius: 7,
            cursor: saving ? 'not-allowed' : 'pointer',
            fontFamily: 'Inter, sans-serif',
            boxShadow: '0 3px 8px rgba(180,83,9,.30)',
            display: 'flex', alignItems: 'center', gap: 5,
            transition: 'all .15s',
          }}
        >
          {saving ? (
            <>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" style={{ animation: 'spin 1s linear infinite' }}>
                <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
              </svg>
              Saving…
            </>
          ) : (
            <>
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5">
                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
                <polyline points="17 21 17 13 7 13 7 21"/>
                <polyline points="7 3 7 8 15 8"/>
              </svg>
              Save Now
            </>
          )}
        </button>
      </div>
    </div>
  )
}


// ── Reusable Info Badge (ⓘ) with hover/click popover for Schedule View ──────
export function InfoBadge({ title, text, items = [], align = 'left', label = null }) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])

  const posStyle = align === 'right'
    ? { right: 0 }
    : align === 'center'
      ? { left: '50%', transform: 'translateX(-50%)' }
      : { left: 0 }

  return (
    <span
      ref={wrapRef}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}
    >
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(v => !v) }}
        aria-label={title || 'Section info'}
        style={{
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4,
          height: 20, minWidth: 20, padding: label ? '0 7px' : 0,
          borderRadius: 99,
          border: `1px solid ${open ? 'var(--meadow)' : 'var(--border)'}`,
          background: open ? 'var(--meadow-soft)' : 'var(--surface)',
          color: open ? 'var(--meadow)' : 'var(--muted)',
          fontSize: 10.5, fontWeight: 700, cursor: 'pointer',
          fontFamily: 'Inter, sans-serif', lineHeight: 1, transition: 'all 0.15s',
        }}
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10"/>
          <line x1="12" y1="16" x2="12" y2="12"/>
          <line x1="12" y1="8" x2="12.01" y2="8"/>
        </svg>
        {label && <span>{label}</span>}
      </button>

      {open && (
        <div
          onClick={e => e.stopPropagation()}
          style={{
            position: 'absolute', top: 'calc(100% + 7px)', ...posStyle,
            width: 280, maxWidth: '82vw',
            background: 'var(--surface)', color: 'var(--ink)',
            border: '1px solid var(--border)', borderRadius: 11,
            padding: '10px 12px',
            boxShadow: '0 12px 32px rgba(15, 23, 42, 0.2)',
            zIndex: 4500, fontFamily: 'Inter, sans-serif', textAlign: 'left',
            pointerEvents: 'auto', whiteSpace: 'normal',
          }}
        >
          {title && (
            <div style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--ink)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--meadow)', flexShrink: 0 }} />
              {title}
            </div>
          )}
          {text && (
            <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.45, fontWeight: 500 }}>
              {text}
            </div>
          )}
          {items.length > 0 && (
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4, borderTop: '1px solid var(--border)', paddingTop: 6 }}>
              {items.map((it, idx) => (
                <div key={idx} style={{ fontSize: 10.5, color: 'var(--muted)', lineHeight: 1.4 }}>
                  <strong style={{ color: 'var(--ink)' }}>{it.label}:</strong> {it.desc}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </span>
  )
}
