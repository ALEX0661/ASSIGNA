import { useState, useMemo } from 'react'
import { ModalOverlay, ModalHeader, ModalFooter, Chip, TV, ConflictTable } from './svPrimitives'
import { computeEffectiveMaxUnits } from '../../utils/workloadRules'

// ── Shared: unit cap logic (synced with Settings via workloadRules) ──────────
function getEffectiveMaxUnits(status, courseCount) {
  return computeEffectiveMaxUnits(status, courseCount)
}

// ── Shared: search input ──────────────────────────────────────────────────────
function ModalSearch({ value, onChange, placeholder = 'Search…' }) {
  return (
    <div style={{ position: 'relative', marginBottom: 14 }}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={TV.muted} strokeWidth="2"
        style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%', padding: '7px 12px 7px 30px',
          border: `1px solid ${TV.border}`, borderRadius: 8,
          fontSize: 12.5, fontFamily: 'Inter, sans-serif',
          color: TV.text, background: 'var(--bg)', outline: 'none',
          boxSizing: 'border-box', transition: 'border-color .15s, background .15s',
        }}
        onFocus={e => { e.target.style.borderColor = TV.mid; e.target.style.background = 'var(--surface)' }}
        onBlur={e  => { e.target.style.borderColor = TV.border; e.target.style.background = 'var(--bg)' }}
      />
      {value && (
        <button onClick={() => onChange('')}
          style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: TV.muted, fontSize: 15, lineHeight: 1, padding: 2 }}>
          ×
        </button>
      )}
    </div>
  )
}

// ── Shared: modal shell ───────────────────────────────────────────────────────
function ModalShell({ width = 480, children }) {
  return (
    <div style={{
      background: 'var(--surface)', borderRadius: 14, padding: 'clamp(14px, 3vw, 22px)',
      width, maxWidth: '96%', maxHeight: '90%',
      display: 'flex', flexDirection: 'column',
      boxShadow: '0 24px 64px rgba(0,0,0,0.22), 0 0 0 1px rgba(0,0,0,.05)',
      border: `1px solid ${TV.border}`,
      fontFamily: 'Inter, sans-serif',
    }}>
      {children}
    </div>
  )
}

// ── Shared: "Select all / Clear" quick-action bar ─────────────────────────────
function QuickActions({ filtered, selectedSet, onToggle }) {
  const allSelected  = filtered.length > 0 && filtered.every(o => selectedSet.has(o))
  const noneSelected = filtered.every(o => !selectedSet.has(o))

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 10, color: TV.muted, fontWeight: 500, marginRight: 2 }}>
        {selectedSet.size} selected
      </span>
      <button
        onClick={() => filtered.forEach(o => { if (!selectedSet.has(o)) onToggle(o) })}
        disabled={allSelected}
        style={{
          fontSize: 10.5, fontWeight: 600, padding: '3px 10px', borderRadius: 6,
          cursor: allSelected ? 'default' : 'pointer',
          border: `1px solid ${TV.border}`,
          background: allSelected ? TV.pale : 'var(--surface)',
          color: allSelected ? TV.muted : TV.deep,
          transition: 'all .15s',
        }}
      >
        Select all
      </button>
      <button
        onClick={() => filtered.forEach(o => { if (selectedSet.has(o)) onToggle(o) })}
        disabled={noneSelected}
        style={{
          fontSize: 10.5, fontWeight: 600, padding: '3px 10px', borderRadius: 6,
          cursor: noneSelected ? 'default' : 'pointer',
          border: `1px solid ${TV.border}`,
          background: noneSelected ? TV.pale : 'var(--surface)',
          color: noneSelected ? TV.muted : '#EF4444',
          transition: 'all .15s',
        }}
      >
        Clear
      </button>
    </div>
  )
}

// ── Shared: empty state ───────────────────────────────────────────────────────
function EmptyState({ q, noun }) {
  return (
    <div style={{ textAlign: 'center', padding: '28px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={TV.border} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
      </svg>
      <p style={{ fontSize: 12.5, color: TV.muted, margin: 0 }}>
        {q ? `No ${noun} matching "${q}"` : `No ${noun} found.`}
      </p>
    </div>
  )
}

// ── Shared: stat pill ─────────────────────────────────────────────────────────
function StatPill({ label, value, color, bg, border, icon }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      fontSize: 10.5, fontWeight: 600, color,
      background: bg, border: `1px solid ${border}`,
      borderRadius: 20, padding: '3px 10px',
    }}>
      {icon && <span>{icon}</span>}
      <strong style={{ fontWeight: 800 }}>{value}</strong>
      <span style={{ opacity: .75 }}>{label}</span>
    </span>
  )
}

// ── Shared: cancel button ─────────────────────────────────────────────────────
function CancelButton({ onClick }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '8px 20px', fontSize: 12.5, fontWeight: 600,
        background: 'var(--surface)', color: TV.muted,
        border: `1.5px solid ${TV.border}`, borderRadius: 8,
        cursor: 'pointer', fontFamily: 'Inter, sans-serif', transition: 'all .15s',
      }}
      onMouseEnter={e => { e.currentTarget.style.background = TV.pale; e.currentTarget.style.color = TV.text }}
      onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)';  e.currentTarget.style.color = TV.muted }}
    >
      Cancel
    </button>
  )
}

// ── Generic chip-picker modal ────────────────────────────────────────────────
export function FilterModal({ title, options, selectedSet, onToggle, onClose, searchPlaceholder }) {
  const [q, setQ] = useState('')
  const filtered  = options.filter(o => o.toString().toLowerCase().includes(q.toLowerCase()))

  return (
    <ModalOverlay onClose={onClose}>
      <ModalShell>
        <ModalHeader title={title} onClose={onClose} />
        <ModalSearch value={q} onChange={setQ} placeholder={searchPlaceholder ?? `Search ${title.toLowerCase()}…`} />
        <QuickActions filtered={filtered} selectedSet={selectedSet} onToggle={onToggle} />
        <div style={{ overflowY: 'auto', flex: 1, paddingRight: 4 }}>
          {filtered.length === 0
            ? <EmptyState q={q} noun={title.toLowerCase()} />
            : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
                {filtered.map(opt => (
                  <Chip key={opt} label={opt} active={selectedSet.has(opt)} onClick={() => onToggle(opt)} />
                ))}
              </div>
            )
          }
        </div>
        <ModalFooter selectedCount={selectedSet.size} onClose={onClose} />
      </ModalShell>
    </ModalOverlay>
  )
}

// ── Faculty filter modal with unit load bars ──────────────────────────────────
// New dedicated modal that shows each faculty's current unit load.
//
// Props:
//   options           – string[] faculty names visible in the current schedule view
//   selectedSet       – Set<string> currently selected faculty names (for filtering)
//   onToggle          – (name: string) => void
//   onClose           – () => void
//   masterFacultyList – faculty objects [{ name, status, specializations, … }]
//   allEvents         – all schedule events used to compute unit loads
export function FacultyFilterModal({
  title = 'Filter by Faculty',
  options,
  selectedSet,
  onToggle,
  onClose,
  masterFacultyList = [],
  allEvents = [],
}) {
  const [q, setQ]           = useState('')
  const [sortBy, setSortBy] = useState('name') // 'name' | 'units' | 'load'

  // ── Build per-faculty unit info ──────────────────────────────────────────
  const unitMap = useMemo(() => {
    const map      = new Map()
    const facIndex = new Map(masterFacultyList.map(f => [f.name, f]))

    options.forEach(name => {
      const facObj      = facIndex.get(name) ?? {}
      const courseCodes = new Set()
      let   usedUnits   = 0

      allEvents.forEach(ev => {
        if (ev.faculty !== name) return
        usedUnits += Number(ev.units) || 0
        if (ev.courseCode) courseCodes.add(ev.courseCode)
      })

      const courseCount = courseCodes.size
      const maxUnits    = getEffectiveMaxUnits(facObj.status, courseCount)
      const pct         = Math.min(100, Math.round((usedUnits / maxUnits) * 100))

      map.set(name, {
        usedUnits,
        maxUnits,
        pct,
        isOver:  usedUnits > maxUnits,
        isNear:  !usedUnits > maxUnits && pct >= 80,
        status:  facObj.status ?? 'full-time',
      })
    })
    return map
  }, [options, masterFacultyList, allEvents])

  // ── Sorted + filtered list ───────────────────────────────────────────────
  const filtered = useMemo(() => {
    const qLow = q.toLowerCase()
    const list  = options.filter(o => o.toLowerCase().includes(qLow))
    if (sortBy === 'units') return [...list].sort((a, b) => (unitMap.get(b)?.usedUnits ?? 0) - (unitMap.get(a)?.usedUnits ?? 0))
    if (sortBy === 'load')  return [...list].sort((a, b) => (unitMap.get(b)?.pct ?? 0)       - (unitMap.get(a)?.pct ?? 0))
    return list.sort((a, b) => a.localeCompare(b))
  }, [options, q, sortBy, unitMap])

  // ── Summary stats ────────────────────────────────────────────────────────
  const totalUnits    = [...unitMap.values()].reduce((s, v) => s + v.usedUnits, 0)
  const overloadedCnt = [...unitMap.values()].filter(v => v.isOver).length

  // Bar colour helper
  const barColor = (pct, isOver) => isOver ? '#ef4444' : pct >= 80 ? '#f59e0b' : 'var(--meadow)'

  return (
    <ModalOverlay onClose={onClose}>
      <ModalShell width={520}>
        <ModalHeader title={title} onClose={onClose} />

        {/* ── Summary strip ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 14, flexWrap: 'wrap' }}>
          <StatPill label="faculty" value={options.length} color={TV.deep}   bg={TV.pale}   border={TV.light}   />
          <StatPill label="units assigned" value={totalUnits} color='#60A5FA' bg='rgba(37, 99, 235, 0.1)' border="#bfdbfe" />
          {overloadedCnt > 0 && (
            <StatPill label="over cap" value={overloadedCnt} color='#EF4444' bg='rgba(239, 68, 68, 0.1)' border="#fca5a5" icon="⚠" />
          )}

          {/* Sort controls */}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 9.5, color: TV.muted }}>Sort by:</span>
            {[['name','Name'], ['units','Units'], ['load','Load %']].map(([val, lbl]) => (
              <button key={val} onClick={() => setSortBy(val)} style={{
                fontSize: 9.5, fontWeight: 700, padding: '2px 8px', borderRadius: 5, cursor: 'pointer',
                border:     `1px solid ${sortBy === val ? TV.deep : TV.border}`,
                background: sortBy === val ? TV.deep : 'var(--surface)',
                color: sortBy === val ? '#fff'  : TV.muted,
                textTransform: 'capitalize', transition: 'all .15s', fontFamily: 'Inter, sans-serif',
              }}>
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <ModalSearch value={q} onChange={setQ} placeholder="Search faculty…" />
        <QuickActions filtered={filtered} selectedSet={selectedSet} onToggle={onToggle} />

        {/* ── Faculty rows ── */}
        <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 5, paddingRight: 2 }}>
          {filtered.length === 0
            ? <EmptyState q={q} noun="faculty" />
            : filtered.map(name => {
                const info     = unitMap.get(name) ?? { usedUnits: 0, maxUnits: 24, pct: 0, isOver: false, status: 'full-time' }
                const isActive = selectedSet.has(name)
                const bc       = barColor(info.pct, info.isOver)

                // Border / background per state
                let rowBorder = isActive ? TV.deep : info.isOver ? '#fca5a5' : TV.border
                let rowBg     = isActive ? TV.pale  : info.isOver ? 'rgba(220, 38, 38, 0.05)' : 'var(--surface)'

                return (
                  <button
                    key={name}
                    onClick={() => onToggle(name)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 11,
                      padding: '9px 13px', borderRadius: 10, cursor: 'pointer',
                      border: `1.5px solid ${rowBorder}`,
                      background: rowBg,
                      textAlign: 'left', fontFamily: 'Inter, sans-serif',
                      transition: 'all .15s', outline: 'none',
                    }}
                    onMouseEnter={e => { if (!isActive) e.currentTarget.style.borderColor = TV.mid }}
                    onMouseLeave={e => { if (!isActive) e.currentTarget.style.borderColor = info.isOver ? '#fca5a5' : TV.border }}
                  >
                    {/* Checkbox */}
                    <span style={{
                      width: 16, height: 16, borderRadius: 5, flexShrink: 0,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      background: isActive ? TV.deep : 'var(--surface)',
                      border: `2px solid ${isActive ? TV.deep : TV.border}`,
                      transition: 'all .15s',
                    }}>
                      {isActive && (
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12"/>
                        </svg>
                      )}
                    </span>

                    {/* Name, badges, bar */}
                    <div style={{ flex: 1, minWidth: 0 }}>

                      {/* Top: name + PT/FT + OVER CAP badges */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                        <span style={{
                          fontSize: 12, fontWeight: isActive ? 700 : 500,
                          color: isActive ? TV.deep : TV.text,
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0,
                        }}>
                          {name}
                        </span>

                        {/* PT / FT badge */}
                        <span style={{
                          fontSize: 8.5, fontWeight: 700, flexShrink: 0,
                          padding: '1px 6px', borderRadius: 4,
                          textTransform: 'uppercase', letterSpacing: '.5px',
                          background: info.status === 'part-time' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(56, 189, 248, 0.15)',
                          color:      info.status === 'part-time' ? '#F59E0B' : '#38BDF8',
                          border:     `1px solid ${info.status === 'part-time' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(59, 130, 246, 0.25)'}`,
                        }}>
                          {info.status === 'part-time' ? 'PT' : 'FT'}
                        </span>

                        {/* Over cap badge */}
                        {info.isOver && (
                          <span style={{
                            fontSize: 8.5, fontWeight: 700, flexShrink: 0,
                            color: '#EF4444', background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid #fca5a5', borderRadius: 4, padding: '1px 6px',
                          }}>
                            OVER CAP
                          </span>
                        )}
                      </div>

                      {/* Bottom: unit progress bar + label */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <div style={{ flex: 1, height: 5, borderRadius: 99, background: 'var(--meadow-soft)', overflow: 'hidden' }}>
                          <div style={{
                            height: '100%', borderRadius: 99,
                            width: `${info.pct}%`,
                            background: isActive ? TV.deep : bc,
                            transition: 'width .3s ease',
                          }} />
                        </div>
                        <span style={{
                          fontSize: 9.5, fontWeight: 700, flexShrink: 0, minWidth: 64, textAlign: 'right',
                          color: isActive ? TV.deep : info.isOver ? '#EF4444' : info.pct >= 80 ? '#F59E0B' : TV.muted,
                        }}>
                          {info.usedUnits} / {info.maxUnits} units
                        </span>
                        <span style={{
                          fontSize: 9, fontWeight: 600, flexShrink: 0, minWidth: 28, textAlign: 'right',
                          color: isActive ? TV.mid : info.isOver ? '#ef4444' : info.pct >= 80 ? '#f59e0b' : TV.muted,
                        }}>
                          {info.pct}%
                        </span>
                      </div>
                    </div>
                  </button>
                )
              })
          }
        </div>

        <ModalFooter selectedCount={selectedSet.size} onClose={onClose} />
      </ModalShell>
    </ModalOverlay>
  )
}

// ── Room-type icons (outline SVG, no emoji) ───────────────────────────────────
function LectureIcon({ color }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16"/>
      <path d="M15 21V9.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V21"/>
      <path d="M2 21h20"/>
      <line x1="7.5" y1="8" x2="7.5" y2="8.01"/>
      <line x1="11.5" y1="8" x2="11.5" y2="8.01"/>
      <line x1="7.5" y1="12" x2="7.5" y2="12.01"/>
      <line x1="11.5" y1="12" x2="11.5" y2="12.01"/>
      <line x1="7.5" y1="16" x2="7.5" y2="16.01"/>
      <line x1="11.5" y1="16" x2="11.5" y2="16.01"/>
    </svg>
  )
}

function LabIcon({ color }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 2h6"/>
      <path d="M10 2v6.34a2 2 0 0 1-.4 1.2L5.08 16.9a1.83 1.83 0 0 0 1.51 2.85h10.82a1.83 1.83 0 0 0 1.51-2.85L14.4 9.54a2 2 0 0 1-.4-1.2V2"/>
      <path d="M6.5 14.5h11"/>
    </svg>
  )
}

// ── Room-type accent palettes ──────────────────────────────────────────────────
const ROOM_ACCENTS = {
  lecture: { color: TV.deep,   bg: TV.pale,   border: TV.light,   solid: TV.deep   },
  lab:     { color: '#8B5CF6', bg: 'color-mix(in srgb, #8B5CF6 15%, var(--surface))', border: 'color-mix(in srgb, #8B5CF6 25%, var(--surface))',  solid: '#8B5CF6' },
}

// ── Room-type group header ──────────────────────────────────────────────────────
function RoomGroupHeader({ icon, label, count, accent }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <span style={{
        width: 20, height: 20, borderRadius: 6, flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: accent.bg, border: `1px solid ${accent.border}`,
      }}>
        {icon}
      </span>
      <span style={{ fontSize: 11, fontWeight: 700, color: TV.text }}>{label}</span>
      <span style={{
        fontSize: 9.5, fontWeight: 700, color: accent.color,
        background: accent.bg, border: `1px solid ${accent.border}`,
        borderRadius: 10, padding: '1px 7px', marginLeft: 2,
      }}>
        {count}
      </span>
      <div style={{ flex: 1, height: 1, background: TV.border, marginLeft: 4 }} />
    </div>
  )
}

// ── Room card — label + session count + checkbox, one clear row/tile ───
function RoomButton({ label, active, available, sessionCount, accent, onClick }) {
  return (
    <button
      onClick={onClick}
      title={label}
      style={{
        display: 'flex', alignItems: 'center', gap: 9,
        padding: '9px 11px', borderRadius: 10,
        border: `1.5px solid ${active ? accent.solid : TV.border}`,
        background: active ? accent.bg : 'var(--surface)',
        cursor: 'pointer', fontFamily: 'Inter, sans-serif',
        transition: 'all .15s', width: '100%', boxSizing: 'border-box',
        textAlign: 'left', outline: 'none',
      }}
      onMouseEnter={e => { if (!active) { e.currentTarget.style.borderColor = accent.border; e.currentTarget.style.background = 'var(--bg)' } }}
      onMouseLeave={e => { if (!active) { e.currentTarget.style.borderColor = TV.border;      e.currentTarget.style.background = 'var(--surface)' } }}
    >
      {/* Label */}
      <span style={{
        flex: 1, minWidth: 0,
        fontSize: 12.5, fontWeight: active ? 700 : 500,
        color: active ? accent.color : TV.text,
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        {label}
      </span>

      {/* Session count badge */}
      <span title={`${sessionCount} session${sessionCount !== 1 ? 's' : ''} today`} style={{
        fontSize: 9.5, fontWeight: 700, flexShrink: 0,
        padding: '1px 6px', borderRadius: 10,
        color:      active ? accent.color : TV.muted,
        background: active ? 'var(--surface)' : 'var(--bg)',
        border: `1px solid ${active ? accent.border : TV.border}`,
      }}>
        {sessionCount}
      </span>

      {/* Checkbox */}
      <span style={{
        width: 15, height: 15, borderRadius: 4, flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        background: active ? accent.solid : 'var(--surface)',
        border: `2px solid ${active ? accent.solid : TV.border}`,
        transition: 'all .15s',
      }}>
        {active && (
          <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        )}
      </span>
    </button>
  )
}

// ── Room picker modal with lecture / lab grouping ────────────────────────────
export function RoomFilterModal({ title, options, selectedSet, onToggle, onClose, masterRooms, availableRooms, sessionCounts }) {
  const [q, setQ]         = useState('')
  const [typeTab, setTypeTab] = useState('all') // 'all' | 'lecture' | 'lab'

  const labSet   = new Set(masterRooms.lab)
  const lecSet   = new Set(masterRooms.lecture)
  const labRooms = options.filter(r => labSet.has(r) || (!lecSet.has(r) && r.toLowerCase().includes('lab')))
  const lecRooms = options.filter(r => lecSet.has(r) || (!labSet.has(r) && !r.toLowerCase().includes('lab')))

  function filterGroup(rooms) {
    return q ? rooms.filter(r => r.toLowerCase().includes(q.toLowerCase())) : rooms
  }

  const visibleLec = typeTab === 'lab'     ? [] : filterGroup(lecRooms)
  const visibleLab = typeTab === 'lecture' ? [] : filterGroup(labRooms)
  const allFiltered = [...visibleLec, ...visibleLab]

  const RoomGroup = ({ groupTitle, rooms, icon, accentKey }) => {
    if (rooms.length === 0) return null
    const accent = ROOM_ACCENTS[accentKey]
    return (
      <div style={{ marginBottom: 18 }}>
        <RoomGroupHeader icon={icon} label={groupTitle} count={rooms.length} accent={accent} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
          {rooms.map(rm => (
            <RoomButton
              key={rm}
              label={rm}
              active={selectedSet.has(rm)}
              available={availableRooms?.has(rm)}
              sessionCount={sessionCounts?.get(rm) ?? 0}
              accent={accent}
              onClick={() => onToggle(rm)}
            />
          ))}
        </div>
      </div>
    )
  }

  const availableCnt = availableRooms ? options.filter(r => availableRooms.has(r)).length : 0

  const selectAvailableOnly = () => {
    allFiltered.forEach(r => {
      const shouldBeSelected = availableRooms?.has(r)
      const isSelected       = selectedSet.has(r)
      if (shouldBeSelected && !isSelected) onToggle(r)
      if (!shouldBeSelected && isSelected) onToggle(r)
    })
  }

  const TABS = [
    ['all',     'All',      options.length],
    ['lecture', 'Lecture',  lecRooms.length],
    ['lab',     'Lab',      labRooms.length],
  ]

  return (
    <ModalOverlay onClose={onClose}>
      <ModalShell width={560}>
        <ModalHeader title={title} onClose={onClose} />

        {/* ── Summary strip ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 14, flexWrap: 'wrap' }}>
          <StatPill label="rooms"   value={options.length}  color={TV.deep} bg={TV.pale}  border={TV.light} />
          {availableRooms && (
            <StatPill label="open now" value={availableCnt} color="var(--meadow)" bg="var(--meadow-soft)" border="var(--mint)" />
          )}
          {availableRooms && (
            <button
              onClick={selectAvailableOnly}
              disabled={availableRooms.size === 0}
              style={{
                marginLeft: 'auto',
                fontSize: 10.5, fontWeight: 600, padding: '4px 11px', borderRadius: 20,
                cursor: availableRooms.size === 0 ? 'default' : 'pointer',
                border: '1px solid var(--mint)', background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
                opacity: availableRooms.size === 0 ? 0.5 : 1,
                fontFamily: 'Inter, sans-serif', transition: 'all .15s', flexShrink: 0,
              }}
            >
              Select available only
            </button>
          )}
        </div>

        <ModalSearch value={q} onChange={setQ} placeholder="Search rooms…" />

        {/* ── Type tabs ── */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 12, background: 'var(--bg)', border: `1px solid `, borderRadius: 9, padding: 3, width: 'fit-content' }}>
          {TABS.map(([val, lbl, count]) => (
            <button key={val} onClick={() => setTypeTab(val)} style={{
              fontSize: 11, fontWeight: 700, padding: '5px 12px', borderRadius: 7, cursor: 'pointer',
              border: 'none',
              background: typeTab === val ? 'var(--surface)' : 'transparent',
              color:      typeTab === val ? TV.deep : TV.muted,
              boxShadow:  typeTab === val ? '0 1px 3px rgba(0,0,0,.08)' : 'none',
              fontFamily: 'Inter, sans-serif', transition: 'all .15s',
              display: 'inline-flex', alignItems: 'center', gap: 5,
            }}>
              {lbl} <span style={{ opacity: .6, fontWeight: 600 }}>{count}</span>
            </button>
          ))}
        </div>

        <QuickActions filtered={allFiltered} selectedSet={selectedSet} onToggle={onToggle} />

        <div style={{ overflowY: 'auto', flex: 1, paddingRight: 4 }}>
          {allFiltered.length === 0
            ? <EmptyState q={q} noun="rooms" />
            : <>
                <RoomGroup groupTitle="Lecture Rooms"    rooms={visibleLec} icon={<LectureIcon color={TV.deep} />} accentKey="lecture" />
                <RoomGroup groupTitle="Laboratory Rooms" rooms={visibleLab} icon={<LabIcon color="#7C3AED" />}      accentKey="lab" />
              </>
          }
        </div>
        <ModalFooter selectedCount={selectedSet.size} onClose={onClose} />
      </ModalShell>
    </ModalOverlay>
  )
}

// ── Session picker modal with lecture / lab grouping ─────────────────────────
export function SessionFilterModal({ title, options, selectedSet, onToggle, onClose }) {
  const [q, setQ] = useState('')

  const labSessions = options.filter(s => s?.toUpperCase().includes('LAB'))
  const lecSessions = options.filter(s => !s?.toUpperCase().includes('LAB'))

  function filterGroup(sessions) {
    return q ? sessions.filter(s => s.toLowerCase().includes(q.toLowerCase())) : sessions
  }

  const SessionGroup = ({ groupTitle, sessions, accent }) => {
    const visible = filterGroup(sessions)
    if (visible.length === 0) return null
    const theme = accent === 'lab' ? ROOM_ACCENTS.lab : ROOM_ACCENTS.lecture
    return (
      <div style={{ marginBottom: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
          <span style={{
            fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.8px',
            color: theme.color, background: theme.bg, border: `1px solid ${theme.border}`,
            borderRadius: 4, padding: '2px 7px',
          }}>
            {accent === 'lab' ? 'LAB' : 'LEC'}
          </span>
          <span style={{ fontSize: 10, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.8px' }}>
            {groupTitle}
          </span>
          <span style={{ fontSize: 9.5, color: TV.muted }}>{visible.length} total</span>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
          {visible.map(s => (
            <Chip key={s} label={s} active={selectedSet.has(s)} onClick={() => onToggle(s)} />
          ))}
        </div>
      </div>
    )
  }

  const allFiltered = [...filterGroup(lecSessions), ...filterGroup(labSessions)]

  return (
    <ModalOverlay onClose={onClose}>
      <ModalShell width={500}>
        <ModalHeader title={title} onClose={onClose} />
        <ModalSearch value={q} onChange={setQ} placeholder="Search sessions…" />
        <QuickActions filtered={allFiltered} selectedSet={selectedSet} onToggle={onToggle} />
        <div style={{ overflowY: 'auto', flex: 1, paddingRight: 4 }}>
          {options.length === 0
            ? <EmptyState q={q} noun="sessions" />
            : <>
                <SessionGroup groupTitle="Lecture Sessions"    sessions={lecSessions} accent="lec" />
                <SessionGroup groupTitle="Laboratory Sessions" sessions={labSessions} accent="lab" />
              </>
          }
        </div>
        <ModalFooter selectedCount={selectedSet.size} onClose={onClose} />
      </ModalShell>
    </ModalOverlay>
  )
}

// ── Override confirmation modal ───────────────────────────────────────────────
export function OverrideConfirmModal({ pendingDrop, onConfirm, onCancel }) {
  if (!pendingDrop) return null
  const { draggedEvent, targetRoom, newPeriod, conflicts } = pendingDrop

  const conflictTypes = new Set(conflicts.flatMap(c => c.conflictLabel.replace(' Conflict', '').split(' + ')))
  const typeColors = {
    Room:    { bg: 'rgba(239, 68, 68, 0.05)', text: '#EF4444', border: 'rgba(220, 38, 38, 0.25)' },
    Section: { bg: '#fdf4ff', text: '#7e22ce', border: '#e9d5ff' },
    Faculty: { bg: 'rgba(37, 99, 235, 0.1)', text: '#60A5FA', border: '#bfdbfe' },
  }

  return (
    <ModalOverlay onClose={onCancel}>
      <div style={{
        background: 'var(--surface)', borderRadius: 14, padding: 'clamp(14px, 3vw, 24px)',
        width: 560, maxWidth: '94vw', maxHeight: '92dvh',
        display: 'flex', flexDirection: 'column',
        boxShadow: '0 24px 72px rgba(0,0,0,0.24), 0 0 0 1px rgba(0,0,0,.06)',
        border: `1px solid ${TV.border}`,
        fontFamily: 'Inter, sans-serif',
      }}>
        <ModalHeader
          title="Confirm Schedule Override"
          subtitle="This move will create one or more conflicts. You can still apply it."
          onClose={onCancel}
        />

        <div style={{
          background: TV.pale, border: `1px solid ${TV.border}`,
          borderRadius: 10, padding: '12px 16px', marginBottom: 14,
          display: 'flex', flexDirection: 'column', gap: 4,
        }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.7px' }}>
            Moving
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 800, color: TV.text, letterSpacing: '-0.3px' }}>
              {draggedEvent.courseCode}
            </span>
            <span style={{ fontSize: 11, color: TV.muted }}>
              {draggedEvent.program} {draggedEvent.year}-{draggedEvent.block}
            </span>
            <span style={{ fontSize: 9, color: TV.muted }}>→</span>
            <span style={{ fontSize: 12, fontWeight: 700, color: TV.deep }}>{targetRoom}</span>
            <span style={{ fontSize: 11, color: TV.muted }}>{newPeriod}</span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: '#EF4444', alignSelf: 'center' }}>
            ⚠ {conflicts.length} conflict{conflicts.length !== 1 ? 's' : ''}:
          </span>
          {[...conflictTypes].map(t => {
            const c = typeColors[t] ?? typeColors.Room
            return (
              <span key={t} style={{
                fontSize: 10, fontWeight: 700, padding: '2px 9px',
                background: c.bg, color: c.text, border: `1px solid ${c.border}`,
                borderRadius: 20,
              }}>
                {t}
              </span>
            )
          })}
        </div>

        <div style={{ overflowY: 'auto', flex: 1 }}>
          <ConflictTable conflicts={conflicts} />
        </div>

        <p style={{ fontSize: 10.5, color: TV.muted, margin: '12px 0 0', lineHeight: 1.5 }}>
          Overrides are queued locally. Use <strong>Save Changes</strong> in the toolbar to persist them to the server.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end', marginTop: 16, paddingTop: 16, borderTop: `1px solid ${TV.border}` }}>
          <CancelButton onClick={onCancel} />
          <button
            onClick={onConfirm}
            style={{
              padding: '8px 20px', fontSize: 12.5, fontWeight: 700,
              background: 'linear-gradient(135deg,#dc2626,#b91c1c)',
              color: '#fff', border: 'none', borderRadius: 8,
              cursor: 'pointer', fontFamily: 'Inter, sans-serif',
              boxShadow: '0 4px 12px rgba(220,38,38,.30)',
              display: 'flex', alignItems: 'center', gap: 6, transition: 'all .15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 18px rgba(220,38,38,.40)' }}
            onMouseLeave={e => { e.currentTarget.style.transform = '';                e.currentTarget.style.boxShadow = '0 4px 12px rgba(220,38,38,.30)' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
              <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
            Override Anyway
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}

// ── Stack sessions confirmation modal ─────────────────────────────────────────
export function StackConfirmModal({ pendingStack, onConfirm, onCancel }) {
  if (!pendingStack) return null
  const { draggedEvent: src, targetEvent: tgt } = pendingStack

  const srcSection = src.program && src.year && src.block
    ? `${src.program} ${src.year}-${src.block}` : src.block || ''
  const tgtSection = tgt.program && tgt.year && tgt.block
    ? `${tgt.program} ${tgt.year}-${tgt.block}` : tgt.block || ''

  const isSameRoom   = src.room   === tgt.room
  const isSamePeriod = src.period === tgt.period

  function EventPill({ event, section, label, accent }) {
    return (
      <div style={{
        flex: '1 1 180px', minWidth: 0,
        background: accent === 'src' ? TV.pale : 'var(--hover)',
        border: `1.5px solid ${accent === 'src' ? TV.light : 'var(--mint)'}`,
        borderRadius: 10, padding: '10px 14px',
        display: 'flex', flexDirection: 'column', gap: 3,
      }}>
        <span style={{ fontSize: 9, fontWeight: 700, color: TV.muted, textTransform: 'uppercase', letterSpacing: '.6px' }}>
          {label}
        </span>
        <span style={{ fontSize: 15, fontWeight: 800, color: TV.text, letterSpacing: '-0.4px', lineHeight: 1 }}>
          {event.courseCode}
        </span>
        {section && (
          <span style={{ fontSize: 10.5, fontWeight: 600, color: TV.deep }}>{section}</span>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, marginTop: 2 }}>
          <span style={{ fontSize: 10, color: TV.muted }}>📍 {event.room || 'TBA'}</span>
          <span style={{ fontSize: 10, color: TV.muted }}>🕐 {event.period || '—'}</span>
          {event.faculty && event.faculty !== 'TBA' && (
            <span style={{ fontSize: 10, color: TV.muted }}>👤 {event.faculty}</span>
          )}
        </div>
      </div>
    )
  }

  return (
    <ModalOverlay onClose={onCancel}>
      <div style={{
        background: 'var(--surface)', borderRadius: 14, padding: 'clamp(14px, 3vw, 24px)',
        width: 540, maxWidth: '94vw', maxHeight: '92dvh', overflowY: 'auto',
        display: 'flex', flexDirection: 'column',
        boxShadow: '0 24px 72px var(--meadow-ring), 0 0 0 1px rgba(0,0,0,.06)',
        border: '1px solid var(--meadow-soft)',
        fontFamily: 'Inter, sans-serif',
      }}>
        <ModalHeader
          title="Stack Sessions Together?"
          subtitle="This will place both sessions in the same room at the same time."
          onClose={onCancel}
        />

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 16, alignItems: 'stretch' }}>
          <EventPill event={src} section={srcSection} label="Moving"        accent="src" />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="5" y1="12" x2="19" y2="12"/>
              <polyline points="12 5 19 12 12 19"/>
            </svg>
          </div>
          <EventPill event={tgt} section={tgtSection} label="Stacking with" accent="tgt" />
        </div>

        <div style={{
          background: 'var(--hover)', border: '1.5px solid var(--mint)',
          borderRadius: 10, padding: '12px 16px', marginBottom: 14,
          display: 'flex', flexDirection: 'column', gap: 6,
        }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--meadow-text)', textTransform: 'uppercase', letterSpacing: '.7px' }}>
            After stacking
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Pill icon="📍" label={`Room: ${tgt.room || 'TBA'}`} color="var(--meadow)" bg="var(--meadow-soft)" border="var(--mint)" />
            <Pill icon="🕐" label={`Time: ${tgt.period || '—'}`}  color="var(--meadow)" bg="var(--meadow-soft)" border="var(--mint)" />
          </div>
          {!isSameRoom   && <Notice text={`${src.courseCode} will move from ${src.room} → ${tgt.room}`} />}
          {!isSamePeriod && <Notice text={`${src.courseCode} will shift to ${tgt.period}`} />}
        </div>

        <div style={{
          background: 'rgba(245, 158, 11, 0.05)', border: '1px solid #fcd34d',
          borderRadius: 8, padding: '10px 14px',
          display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 16,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
          <p style={{ fontSize: 11, color: '#D97706', margin: 0, lineHeight: 1.55 }}>
            Stacked sessions share the same room and timeslot. This will appear as a{' '}
            <strong>Room Conflict</strong> unless your system treats overlapping sections as merged.
            The change is queued locally — use <strong>Save Changes</strong> to persist.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'flex-end', paddingTop: 16, borderTop: `1px solid ${TV.border}` }}>
          <CancelButton onClick={onCancel} />
          <button
            onClick={onConfirm}
            style={{
              padding: '8px 20px', fontSize: 12.5, fontWeight: 700,
              background: 'linear-gradient(135deg,var(--meadow),var(--meadow-mid))',
              color: '#fff', border: 'none', borderRadius: 8,
              cursor: 'pointer', fontFamily: 'Inter, sans-serif',
              boxShadow: '0 4px 12px var(--meadow-shadow)',
              display: 'flex', alignItems: 'center', gap: 6, transition: 'all .15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.transform = 'translateY(-1px)'; e.currentTarget.style.boxShadow = '0 6px 18px var(--meadow-shadow)' }}
            onMouseLeave={e => { e.currentTarget.style.transform = '';                e.currentTarget.style.boxShadow = '0 4px 12px var(--meadow-shadow)' }}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/>
              <path d="M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>
            </svg>
            Stack Sessions
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}

// ── Stack-modal small helpers ─────────────────────────────────────────────────
function Pill({ icon, label, color, bg, border }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: 10.5, fontWeight: 600, color,
      background: bg, border: `1px solid ${border}`,
      borderRadius: 20, padding: '2px 10px',
    }}>
      {icon} {label}
    </span>
  )
}

function Notice({ text }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
      <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--meadow)', flexShrink: 0 }} />
      <span style={{ fontSize: 10.5, color: 'var(--meadow-mid)' }}>{text}</span>
    </div>
  )
}
export function DiscardChangesModal({ onConfirm, onCancel }) {
  return (
    <ModalOverlay onClose={onCancel}>
      <div onClick={e => e.stopPropagation()} style={{ 
        width: 400, maxWidth: '94vw', maxHeight: '90dvh', overflowY: 'auto',
        padding: 'clamp(16px, 4vw, 24px)', 
        textAlign: 'center',
        background: 'var(--surface)',
        borderRadius: 16,
        boxShadow: '0 24px 64px rgba(0,0,0,0.22), 0 0 0 1px rgba(0,0,0,.05)'
      }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(245, 158, 11, 0.1)', margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <h3 style={{ fontSize: 18, color: 'var(--ink)', margin: '0 0 8px 0' }}>Discard Unsaved Changes?</h3>
        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 24px 0', lineHeight: 1.5 }}>
          You have unsaved changes. Are you sure you want to discard them? This action cannot be undone.
        </p>
        
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
          <button onClick={onCancel} style={{ flex: 1, padding: '10px 0', borderRadius: 8, border: '1px solid var(--border)', background: 'transparent', color: 'var(--ink)', fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif' }}>
            Cancel
          </button>
          <button onClick={onConfirm} style={{ flex: 1, padding: '10px 0', borderRadius: 8, border: 'none', background: '#F59E0B', color: '#fff', fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter, sans-serif' }}>
            Discard Changes
          </button>
        </div>
      </div>
    </ModalOverlay>
  )
}

export function DeleteScheduleModal({ scheduleName, isMaster, onConfirm, onCancel, deletingState }) {
  return (
    <ModalOverlay onClose={onCancel}>
      <style>{`
        @keyframes svSpin { to { transform: rotate(360deg) } }
        .sv-spin { animation: svSpin .6s linear infinite; }
        @keyframes popIn {
          0% { opacity: 0; transform: scale(0.92) translateY(8px); }
          100% { opacity: 1; transform: scale(1) translateY(0); }
        }
        .pop-in { animation: popIn 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        @keyframes drawCheck {
          0% { stroke-dasharray: 0, 100; stroke-dashoffset: 0; opacity: 0; }
          100% { stroke-dasharray: 100, 0; stroke-dashoffset: 0; opacity: 1; }
        }
        .draw-check { animation: drawCheck 0.5s cubic-bezier(0.65, 0, 0.45, 1) 0.1s both; }
      `}</style>
      <div onClick={e => e.stopPropagation()} style={{ 
        width: 400, maxWidth: '94vw', maxHeight: '90dvh', overflowY: 'auto',
        padding: 'clamp(16px, 4vw, 24px)', 
        textAlign: 'center',
        background: 'var(--surface)',
        borderRadius: 16,
        boxShadow: '0 24px 64px rgba(0,0,0,0.22), 0 0 0 1px rgba(0,0,0,.05)',
        transition: 'all 0.3s ease'
      }}>
        {deletingState === 'success' ? (
          <div className="pop-in">
            <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--meadow-soft)', border: '1.5px solid var(--mint)', margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline className="draw-check" points="20 6 9 17 4 12"/></svg>
            </div>
            <h3 style={{ fontSize: 18, color: 'var(--ink)', margin: '0 0 8px 0' }}>Schedule Deleted</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 24px 0', lineHeight: 1.5 }}>
              <strong>{scheduleName}</strong> was successfully deleted.
            </p>
            <button 
              onClick={onCancel}
              style={{ width: '100%', padding: '10px', borderRadius: 8, border: 'none', background: 'var(--meadow)', color: '#fff', fontWeight: 600, cursor: 'pointer', fontSize: 13, fontFamily: 'Inter,sans-serif', transition: 'background 0.2s' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--meadow-hover)'}
              onMouseLeave={e => e.currentTarget.style.background = 'var(--meadow)'}
            >
              Done
            </button>
          </div>
        ) : (
          <div className="pop-in">
            <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'rgba(220, 38, 38, 0.1)', margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#DC2626" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            </div>
            <h3 style={{ fontSize: 18, color: 'var(--ink)', margin: '0 0 8px 0' }}>Delete Schedule?</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 16px 0', lineHeight: 1.5 }}>
              Are you sure you want to delete <strong>{scheduleName}</strong>? This action cannot be undone.
            </p>
            
            {isMaster && (
              <div style={{ background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.2)', padding: '12px', borderRadius: 8, marginBottom: 20, textAlign: 'left' }}>
                <div style={{ color: '#D97706', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                   <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                   Important Note
                </div>
                <div style={{ color: '#D97706', fontSize: 12, lineHeight: 1.5 }}>
                  Deleting this Final Master Schedule will automatically revert all associated program chair submissions for this term back to <strong>Draft</strong> status, requiring them to be re-approved.
                </div>
              </div>
            )}
    
            <div style={{ display: 'flex', gap: 10 }}>
              <button 
                onClick={onCancel}
                disabled={deletingState === 'working'}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--ink)', fontWeight: 600, cursor: 'pointer', fontSize: 13, fontFamily: 'Inter,sans-serif' }}>
                Cancel
              </button>
              <button 
                onClick={onConfirm}
                disabled={deletingState === 'working'}
                style={{ flex: 1, padding: '10px', borderRadius: 8, border: 'none', background: '#DC2626', color: '#fff', fontWeight: 600, cursor: deletingState === 'working' ? 'default' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontSize: 13, fontFamily: 'Inter,sans-serif', opacity: deletingState === 'working' ? 0.7 : 1 }}>
                {deletingState === 'working' ? (
                  <>
                    <svg className="sv-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.22-8.56"/></svg>
                    Deleting...
                  </>
                ) : 'Delete'}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalOverlay>
  )
}
