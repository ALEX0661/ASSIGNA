import { useState, useMemo } from 'react'
import { DEVIATION_META } from '../../utils/policyAudit'

function PolicyComplianceBoxInner({
  audit,
  variant = 'grid-banner', // 'post-solve' | 'grid-banner'
  activeDay = null,
  filterPolicyOnly = false,
  onToggleFilterPolicy = null,
  onLocateEvent = null,
  defaultExpanded = false,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [typeFilter, setTypeFilter] = useState('all')
  const [search, setSearch] = useState('')

  const items = audit?.items || []
  const countsByType = audit?.countsByType || {}
  const totalCount = items.length
  const warnCount = audit?.warnCount || 0
  const infoCount = audit?.infoCount || 0

  const dayItemCount = useMemo(() => {
    if (!activeDay) return 0
    return items.filter(it => it.day === activeDay).length
  }, [items, activeDay])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter(it => {
      if (typeFilter !== 'all' && it.type !== typeFilter) return false
      if (!q) return true
      return (
        String(it.courseCode || '').toLowerCase().includes(q) ||
        String(it.section || '').toLowerCase().includes(q) ||
        String(it.reason || '').toLowerCase().includes(q) ||
        String(it.day || '').toLowerCase().includes(q) ||
        String(it.room || '').toLowerCase().includes(q)
      )
    })
  }, [items, typeFilter, search])

  if (!audit || (audit.totalEvents === 0 && totalCount === 0)) return null

  // ── 100% Compliant State ──────────────────────────────────────────────────
  if (totalCount === 0) {
    if (variant === 'grid-banner') {
      return (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            padding: '7px 14px',
            marginBottom: 12,
            borderRadius: 10,
            background: 'var(--meadow-soft)',
            border: '1px solid var(--meadow-border)',
            fontFamily: "'Inter', sans-serif",
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span
              style={{
                width: 20,
                height: 20,
                borderRadius: '50%',
                background: 'var(--meadow)',
                color: '#fff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)' }}>
              Policy & Constraints Followed
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500 }}>
              All {audit.totalEvents} sessions strictly match the active day patterns, start times, block merging, preferred rooms, and daily limits.
            </span>
          </div>
        </div>
      )
    }

    return (
      <div
        style={{
          marginTop: 12,
          padding: '14px 16px',
          borderRadius: 12,
          background: 'var(--meadow-soft)',
          border: '1px solid var(--meadow-border)',
          fontFamily: "'Inter', sans-serif",
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: 'var(--meadow)',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink)' }}>
                100% Policy & Constraint Compliant
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 1, fontWeight: 500 }}>
                Every generated class followed your configured category patterns, start times, block merges, and daily limits without relaxation.
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {['Day Patterns ✓', 'Start Times ✓', 'Block Merging ✓', 'Daily Cap ✓', 'Preferred Rooms ✓'].map(lbl => (
              <span
                key={lbl}
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: 99,
                  background: 'var(--surface)',
                  color: 'var(--meadow-text, var(--meadow))',
                  border: '1px solid var(--meadow-border)',
                }}
              >
                {lbl}
              </span>
            ))}
          </div>
        </div>
      </div>
    )
  }

  // ── Has Policy / Constraint Deviations ────────────────────────────────────
  const typeEntries = Object.entries(countsByType).filter(([, c]) => c > 0)

  return (
    <div
      style={{
        marginTop: variant === 'post-solve' ? 12 : 0,
        marginBottom: variant === 'grid-banner' ? 12 : 0,
        borderRadius: 12,
        background: 'var(--surface)',
        border: `1.5px solid ${warnCount > 0 ? 'rgba(245, 158, 11, 0.42)' : 'rgba(14, 165, 233, 0.35)'}`,
        boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
        overflow: 'hidden',
        fontFamily: "'Inter', sans-serif",
      }}
    >
      {/* Summary Header Bar */}
      <div
        onClick={() => setExpanded(v => !v)}
        style={{
          padding: variant === 'grid-banner' ? '10px 14px' : '13px 16px',
          background:
            warnCount > 0
              ? 'linear-gradient(90deg, rgba(245, 158, 11, 0.11), rgba(245, 158, 11, 0.04))'
              : 'linear-gradient(90deg, rgba(14, 165, 233, 0.10), rgba(14, 165, 233, 0.03))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
          cursor: 'pointer',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220, flex: 1 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 9,
              background: warnCount > 0 ? 'rgba(245, 158, 11, 0.18)' : 'rgba(14, 165, 233, 0.16)',
              border: `1px solid ${warnCount > 0 ? 'rgba(245, 158, 11, 0.45)' : 'rgba(14, 165, 233, 0.4)'}`,
              color: warnCount > 0 ? '#D97706' : '#0284C7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)' }}>
                Policy & Constraint Notes ({totalCount})
              </span>
              {warnCount > 0 && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 800,
                    padding: '1.5px 8px',
                    borderRadius: 99,
                    background: 'rgba(245, 158, 11, 0.16)',
                    color: '#B45309',
                    border: '1px solid rgba(245, 158, 11, 0.38)',
                  }}
                >
                  {warnCount} rule relaxation{warnCount === 1 ? '' : 's'}
                </span>
              )}
              {infoCount > 0 && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '1.5px 8px',
                    borderRadius: 99,
                    background: 'rgba(14, 165, 233, 0.14)',
                    color: '#0369A1',
                    border: '1px solid rgba(14, 165, 233, 0.32)',
                  }}
                >
                  {infoCount} lunch fallback{infoCount === 1 ? '' : 's'}
                </span>
              )}
              {activeDay && dayItemCount > 0 && (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '1.5px 8px',
                    borderRadius: 99,
                    background: 'var(--surface)',
                    color: 'var(--ink)',
                    border: '1px solid var(--border)',
                  }}
                >
                  {dayItemCount} on {activeDay}
                </span>
              )}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2, fontWeight: 500 }}>
              Some classes used relaxed placement, fallback slots, or manual overrides where strict policy rules could not all be met simultaneously.
            </div>
          </div>
        </div>

        {/* Category breakdown pills & controls */}
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
          onClick={e => e.stopPropagation()}
        >
          {typeEntries.map(([tKey, cnt]) => {
            const meta = DEVIATION_META[tKey] || {
              shortLabel: tKey,
              color: '#D97706',
              bg: 'rgba(245,158,11,0.1)',
              border: 'rgba(245,158,11,0.3)',
            }
            const isActive = expanded && typeFilter === tKey
            return (
              <button
                key={tKey}
                type="button"
                onClick={() => {
                  if (!expanded) setExpanded(true)
                  setTypeFilter(prev => (prev === tKey ? 'all' : tKey))
                }}
                style={{
                  padding: '3px 9px',
                  borderRadius: 99,
                  fontSize: 10.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: isActive ? meta.color : meta.bg,
                  color: isActive ? '#fff' : meta.color,
                  border: `1px solid ${meta.border}`,
                  fontFamily: "'Inter', sans-serif",
                  transition: 'all .14s',
                }}
                title={`Filter by ${meta.label || meta.shortLabel}`}
              >
                {cnt} {meta.shortLabel}
              </button>
            )
          })}

          {onToggleFilterPolicy && (
            <button
              type="button"
              onClick={onToggleFilterPolicy}
              style={{
                padding: '4px 10px',
                borderRadius: 8,
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
                background: filterPolicyOnly ? '#D97706' : 'var(--surface)',
                color: filterPolicyOnly ? '#fff' : '#B45309',
                border: '1px solid rgba(245, 158, 11, 0.45)',
                fontFamily: "'Inter', sans-serif",
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </svg>
              {filterPolicyOnly ? 'Showing Policy Notes Only' : 'Filter Grid'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded(v => !v)}
            style={{
              padding: '4px 10px',
              borderRadius: 8,
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              background: 'var(--surface)',
              color: 'var(--ink)',
              border: '1px solid var(--border)',
              fontFamily: "'Inter', sans-serif",
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            {expanded ? 'Hide Details' : 'View Details'}
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .18s' }}
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>
      </div>

      {/* Expandable Detail Drawer */}
      {expanded && (
        <div style={{ borderTop: '1px solid var(--border)', padding: '12px 14px', background: 'var(--surface)' }}>
          {/* Filter + Search Bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 10,
            }}
          >
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                style={{
                  padding: '4px 10px',
                  borderRadius: 99,
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  border: '1px solid var(--border)',
                  background: typeFilter === 'all' ? 'var(--ink)' : 'var(--bg)',
                  color: typeFilter === 'all' ? 'var(--surface)' : 'var(--muted)',
                  fontFamily: "'Inter', sans-serif",
                }}
              >
                All ({totalCount})
              </button>
              {typeEntries.map(([tKey, cnt]) => {
                const meta = DEVIATION_META[tKey] || { shortLabel: tKey, color: '#D97706' }
                const active = typeFilter === tKey
                return (
                  <button
                    key={tKey}
                    type="button"
                    onClick={() => setTypeFilter(active ? 'all' : tKey)}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 99,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1px solid ${active ? meta.color : 'var(--border)'}`,
                      background: active ? meta.bg : 'var(--bg)',
                      color: active ? meta.color : 'var(--muted)',
                      fontFamily: "'Inter', sans-serif",
                    }}
                  >
                    {meta.shortLabel} ({cnt})
                  </button>
                )
              })}
            </div>

            <input
              type="text"
              placeholder="Search course, section, day, or reason..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                padding: '5px 11px',
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                color: 'var(--ink)',
                fontSize: 11.5,
                width: 240,
                outline: 'none',
                fontFamily: "'Inter', sans-serif",
              }}
            />
          </div>

          {/* Items List */}
          <div
            style={{
              maxHeight: 270,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
              paddingRight: 2,
            }}
          >
            {filteredItems.length === 0 ? (
              <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
                No policy notes match the current filter.
              </div>
            ) : (
              filteredItems.map(item => {
                const meta = DEVIATION_META[item.type] || {
                  shortLabel: item.type,
                  color: '#D97706',
                  bg: 'rgba(245,158,11,0.1)',
                  border: 'rgba(245,158,11,0.3)',
                }
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                      padding: '9px 12px',
                      borderRadius: 9,
                      background: 'var(--bg)',
                      border: `1px solid ${meta.border}`,
                      borderLeft: `3.5px solid ${meta.color}`,
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', marginBottom: 3 }}>
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 800,
                            padding: '1.5px 7px',
                            borderRadius: 5,
                            background: meta.bg,
                            color: meta.color,
                            border: `1px solid ${meta.border}`,
                            textTransform: 'uppercase',
                            letterSpacing: '0.3px',
                          }}
                        >
                          {meta.shortLabel}
                        </span>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--ink)' }}>
                          {item.courseCode}
                        </span>
                        {item.section && (
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '1px 7px',
                              borderRadius: 5,
                              background: 'var(--surface)',
                              color: 'var(--muted)',
                              border: '1px solid var(--border)',
                            }}
                          >
                            {item.section}
                          </span>
                        )}
                        {item.day && item.day !== '—' && (
                          <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                            {item.day.slice(0, 3)} · {item.period}
                            {item.room && item.room !== '—' ? ` · ${item.room}` : ''}
                          </span>
                        )}
                        {item.manualLocked && (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              padding: '1px 6px',
                              borderRadius: 5,
                              background: 'var(--meadow-soft)',
                              color: 'var(--meadow-text, var(--meadow))',
                              border: '1px solid var(--meadow-border)',
                            }}
                          >
                            Manual Pick
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: 11.5, color: 'var(--ink)', lineHeight: 1.45, fontWeight: 500 }}>
                        {item.reason}
                      </div>

                      {(item.expected || item.actual) && (
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4, fontSize: 10.5 }}>
                          {item.expected && (
                            <span style={{ color: 'var(--muted)' }}>
                              <strong style={{ color: 'var(--ink)' }}>Policy Rule:</strong> {item.expected}
                            </span>
                          )}
                          {item.actual && (
                            <span style={{ color: meta.color, fontWeight: 600 }}>
                              <strong>Placed:</strong> {item.actual}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {onLocateEvent && item.day && item.day !== '—' && (
                      <button
                        type="button"
                        onClick={() => onLocateEvent(item)}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 7,
                          border: '1px solid var(--border)',
                          background: 'var(--surface)',
                          color: 'var(--ink)',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                          flexShrink: 0,
                          fontFamily: "'Inter', sans-serif",
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        Locate on Grid →
                      </button>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Shown when no saved policy could be read, so the checks above ran against the
 * built-in defaults instead of the rules set in Settings. Without this the box
 * would report "violations" of rules nobody chose, with no hint why.
 */
function DefaultPolicyNotice({ variant }) {
  return (
    <div
      role="status"
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 8,
        padding: '8px 12px', marginTop: variant === 'grid-banner' ? 0 : 12, marginBottom: variant === 'grid-banner' ? 8 : 0,
        borderRadius: 10, fontSize: 12, lineHeight: 1.5,
        background: 'rgba(245, 158, 11, 0.10)', border: '1px solid rgba(245, 158, 11, 0.35)', color: 'var(--ink)',
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.4" style={{ marginTop: 2, flexShrink: 0 }}>
        <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
      <span>
        <strong>Checked against the built-in default rules.</strong> Your saved scheduling policy could not be loaded,
        so the notes below may not match what you set in Settings. Reload the page, or check that you are signed in.
      </span>
    </div>
  )
}

export default function PolicyComplianceBox({ usingDefaultPolicy = false, ...props }) {
  const show = usingDefaultPolicy && props.audit && props.audit.totalEvents > 0
  return (
    <>
      {show && <DefaultPolicyNotice variant={props.variant || 'grid-banner'} />}
      <PolicyComplianceBoxInner {...props} />
    </>
  )
}