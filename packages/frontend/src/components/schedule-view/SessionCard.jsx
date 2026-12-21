import { useState, memo } from 'react'
import { sectionColor, getEventStyle, SLOT_HEIGHT, getEventId } from './svHelpers'
import { TV } from './svPrimitives'

// Module level on purpose: when this was declared inside SessionCard, every render
// created a new component type, so React unmounted and remounted the dot each time.
function UnassignedDot({ compact }) {
  return (
    <span
      title="Faculty unassigned"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: compact ? 8 : 12, height: compact ? 8 : 12,
        borderRadius: '50%',
        background: 'rgba(245,158,11,.18)',
        border: '1px solid #f59e0b',
        flexShrink: 0,
      }}
    >
      <svg
        width={compact ? 5 : 7} height={compact ? 5 : 7}
        viewBox="0 0 24 24" fill="none"
        stroke='#F59E0B' strokeWidth="2.5"
        strokeLinecap="round" strokeLinejoin="round"
      >
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
        <circle cx="12" cy="7" r="4"/>
        <line x1="12" y1="23" x2="12.01" y2="23"/>
      </svg>
    </span>
  )
}

const SessionCard = memo(function SessionCard({
  event, onClick, conflictInfo, isDragging, isDimmed,
  onDragStart, onDragEnd, compact, slotH = SLOT_HEIGHT, gridStart, overlapIndex = 0,
  spreadOffset = 0,
  isInHoveredGroup = false,
  onHoverChange,
  isMerged = false,
  isConflictTarget = false,
  isPotentialConflict = false,
  isPotentialMerge = false,
  onDropOnCard,
  locked = false,
  isAmbient = false,
  canMergeNext = false,
  prevEventToMerge = null,
  onMergeEvent = null,
  canSplit = false,
  onSplitEvent = null,
  policyInfo = null,
}) {
  const [isHovered,     setIsHovered]     = useState(false)
  const [isStackTarget, setIsStackTarget] = useState(false)

  // ── Policy compliance notes (from live policyMap or backend event.policyNotes) ──
  const fallbackNotes = Array.isArray(event?.policyNotes)
    ? event.policyNotes.filter(n => n.type !== 'daily_limit')
    : []
  const effectivePolicyInfo = policyInfo || (fallbackNotes.length > 0
    ? {
        notes: fallbackNotes,
        hasWarn: fallbackNotes.some(n => n.severity === 'warn'),
        primaryLabel: fallbackNotes[0]?.label || 'Policy Note',
      }
    : null)
  const hasPolicyNotes = !!effectivePolicyInfo && effectivePolicyInfo.notes.length > 0
  const policyTooltip = hasPolicyNotes
    ? effectivePolicyInfo.notes
        .map(n => `• ${n.label || 'Policy Note'}: ${n.message}${n.expected ? ` (Rule: ${n.expected})` : ''}`)
        .join('\n')
    : ''

  // ── Use section-aware color — block A = shade 0, B = shade 1, etc. ─────────
  const clr    = sectionColor(event.program, event.block)
  // `accent` is the vivid left-stripe colour (bold, clearly different per block).
  // `border` is the subtle card outline. Fall back gracefully if palette is old.
  const accent = clr?.accent || clr?.border || TV.accentDefault
  const border = clr?.border || clr?.accent || TV.border
  const stripeColor = accent

  const { top, height } = getEventStyle(event.period, slotH, gridStart)
  const merged = isMerged

  // ── Unassigned faculty detection ─────────────────────────────────────────
  const isUnassigned = !event.faculty || event.faculty === 'TBA'
  const isDark = document.documentElement.getAttribute('data-mode') === 'dark'

  // ── THEME — solid, saturated card fills ────────────────────────────────────
  let accentColor, bgGradient, borderColor, badgeBg, textColor, glowColor

  if (isStackTarget) {
    accentColor = 'var(--meadow)'
    bgGradient  = isDark ? `linear-gradient(160deg,color-mix(in srgb, var(--meadow) 15%, var(--surface)) 0%,color-mix(in srgb, var(--meadow) 8%, var(--surface)) 100%)` : 'linear-gradient(160deg,var(--meadow-soft) 0%,var(--hover) 100%)'
    borderColor = isDark ? `color-mix(in srgb, var(--meadow) 30%, var(--surface))` : 'var(--mint)'
    badgeBg     = isDark ? `color-mix(in srgb, var(--meadow) 20%, var(--surface))` : 'var(--meadow-soft)'
    textColor   = isDark ? 'var(--meadow)' : 'var(--meadow-deep)'
    glowColor   = 'var(--meadow-shadow)'
  } else if (isConflictTarget && !isDragging) {
    accentColor = '#EF4444'
    bgGradient  = isDark ? `linear-gradient(160deg,color-mix(in srgb, #EF4444 15%, var(--surface)) 0%,color-mix(in srgb, #EF4444 8%, var(--surface)) 100%)` : 'linear-gradient(160deg,#fee2e2 0%,#fff5f5 100%)'
    borderColor = isDark ? `color-mix(in srgb, #EF4444 30%, var(--surface))` : '#fca5a5'
    badgeBg     = isDark ? `color-mix(in srgb, #EF4444 20%, var(--surface))` : 'rgba(239,68,68,.10)'
    textColor   = isDark ? '#FCA5A5' : '#EF4444'
    glowColor   = 'rgba(239,68,68,.45)'
  } else if (isPotentialMerge && !isDragging) {
    accentColor = '#3B82F6'
    bgGradient  = isDark ? `linear-gradient(160deg,color-mix(in srgb, #3B82F6 15%, var(--surface)) 0%,color-mix(in srgb, #3B82F6 8%, var(--surface)) 100%)` : 'linear-gradient(160deg,#dbeafe 0%,#eff6ff 100%)'
    borderColor = isDark ? `color-mix(in srgb, #3B82F6 30%, var(--surface))` : '#93c5fd'
    badgeBg     = isDark ? `color-mix(in srgb, #3B82F6 20%, var(--surface))` : 'rgba(37,99,235,.10)'
    textColor   = isDark ? '#93C5FD' : '#1e40af'
    glowColor   = 'rgba(59,130,246,.40)'
  } else if (isPotentialConflict && !isDragging) {
    accentColor = '#EF4444'
    bgGradient  = isDark ? `linear-gradient(160deg,color-mix(in srgb, #EF4444 15%, var(--surface)) 0%,color-mix(in srgb, #EF4444 8%, var(--surface)) 100%)` : 'linear-gradient(160deg,#fee2e2 0%,#fff5f5 100%)'
    borderColor = isDark ? `color-mix(in srgb, #EF4444 30%, var(--surface))` : '#fca5a5'
    badgeBg     = isDark ? `color-mix(in srgb, #EF4444 20%, var(--surface))` : 'rgba(239,68,68,.08)'
    textColor   = isDark ? '#FCA5A5' : '#EF4444'
    glowColor   = 'rgba(239,68,68,.32)'
  } else if (conflictInfo) {
    accentColor = '#ef4444'
    bgGradient  = isDark ? `linear-gradient(160deg,color-mix(in srgb, #EF4444 15%, var(--surface)) 0%,color-mix(in srgb, #EF4444 8%, var(--surface)) 100%)` : 'linear-gradient(160deg,#fee2e2 0%,#fff5f5 100%)'
    borderColor = isDark ? `color-mix(in srgb, #EF4444 30%, var(--surface))` : '#fca5a5'
    badgeBg     = isDark ? `color-mix(in srgb, #EF4444 20%, var(--surface))` : 'rgba(239,68,68,.10)'
    textColor   = isDark ? '#FCA5A5' : '#EF4444'
    glowColor   = 'rgba(239,68,68,.30)'
  } else if (event._isOtherProgram) {
    // Striped background to indicate "locked/background" from other programs
    accentColor = isDark ? `color-mix(in srgb, ${stripeColor} 40%, var(--surface))` : `color-mix(in srgb, ${stripeColor} 40%, white)`
    bgGradient = isDark 
       ? `repeating-linear-gradient(45deg, var(--surface), var(--surface) 4px, color-mix(in srgb, ${stripeColor} 10%, var(--surface)) 4px, color-mix(in srgb, ${stripeColor} 10%, var(--surface)) 8px)`
       : `repeating-linear-gradient(45deg, #ffffff, #ffffff 4px, ${clr.bg} 4px, ${clr.bg} 8px)`
    borderColor = isDark ? `color-mix(in srgb, ${stripeColor} 20%, var(--surface))` : clr.border
    badgeBg     = isDark ? `color-mix(in srgb, ${stripeColor} 15%, var(--surface))` : `${clr.accent}10`
    textColor   = isDark ? `color-mix(in srgb, ${stripeColor} 70%, var(--surface))` : clr.text
    glowColor   = 'transparent'
  } else {
    // Normal state - solid saturated program tint, adapt to dark mode
    accentColor = stripeColor
    bgGradient  = isDark ? `linear-gradient(160deg, color-mix(in srgb, ${stripeColor} 15%, var(--surface)) 0%, color-mix(in srgb, ${stripeColor} 8%, var(--surface)) 100%)` : `linear-gradient(160deg,${clr.bg} 0%,${clr.bg}ee 100%)`
    borderColor = isDark ? `color-mix(in srgb, ${stripeColor} 30%, var(--surface))` : clr.border
    badgeBg     = isDark ? `color-mix(in srgb, ${stripeColor} 20%, var(--surface))` : `${clr.accent}18`
    textColor   = isDark ? stripeColor : clr.text
    glowColor   = `${stripeColor}55`
  }


  const noSelect = {
    userSelect: 'none', WebkitUserSelect: 'none',
    WebkitTapHighlightColor: 'transparent', outline: 'none',
  }

  const sectionStr = event.program && event.year && event.block
    ? `${event.program} ${event.year}-${event.block}`
    : event.block || ''
  const isLab = event.session?.toUpperCase().includes('LAB')
  const sessionType = isLab ? 'LAB' : 'LEC'

  const hOffset = overlapIndex * 10
  const vOffset = overlapIndex * 4

  let tx = 0, ty = 0, sc = 1
  if (isStackTarget) {
    sc = 1.03; ty = -3
  } else if (isInHoveredGroup && !isDragging) {
    tx = spreadOffset
    ty = isHovered ? -4 : -1
    sc = isHovered ? 1.02 : 1.005
  } else if (isDragging) {
    sc = 0.95
  }
  // 'none' when at rest: any real transform value turns every card into its own
  // paint layer, which is what makes hit testing and layerize so expensive.
  const transform = (tx === 0 && ty === 0 && sc === 1) ? 'none' : `translate(${tx}px,${ty}px) scale(${sc})`
  const cardH     = Math.max(height - vOffset, 24)

  // Normal-mode layout tiers. Everything keys off the real rendered height so that
  // content is dropped or condensed before it can spill past the card edge.
  const slim       = cardH < 74                         // badges in a row, compact footer
  const tiny       = cardH < 34                         // course code line only
  const showFooter = cardH >= 42                        // time (+ faculty)
  const showTitle  = !!event.title && cardH >= 60
  const titleLines = cardH >= 84 ? 2 : 1

  const handleEnter = () => { setIsHovered(true);  onHoverChange?.(true)  }
  const handleLeave = () => { setIsHovered(false); onHoverChange?.(false) }

  const handleDragOverCard = e => {
    if (!onDropOnCard || locked) return
    e.preventDefault()
    e.stopPropagation()
    setIsStackTarget(true)
  }
  const handleDragLeaveCard = () => setIsStackTarget(false)
  const handleDropOnCard = e => {
    if (!onDropOnCard || locked) return
    e.preventDefault()
    e.stopPropagation()
    setIsStackTarget(false)
    onDropOnCard(e, event)
  }

  const zIndex = isDragging ? 2000 : isHovered ? 1200 : isConflictTarget ? 1100 : isStackTarget ? 1150 : isInHoveredGroup ? 900 : 10 + overlapIndex

  const baseShadow   = `0 1px 3px rgba(0,0,0,.10), 0 0 0 0.5px ${borderColor}88`
  const hoverShadow  = `0 6px 16px ${glowColor}, 0 0 0 2px ${accentColor}66`
  const groupShadow  = `0 3px 10px ${glowColor}, 0 0 0 1.5px ${borderColor}99`
  const conflictRing = `0 0 0 2.5px #dc2626, 0 0 0 5px rgba(220,38,38,.28), 0 4px 14px rgba(239,68,68,.45)`
  const stackRing    = `0 0 0 2.5px var(--meadow), 0 0 0 5px var(--meadow-ring), 0 4px 14px var(--meadow-shadow)`
  const ambientConflictRing = `0 0 0 1.5px #fca5a5, 0 0 0 3.5px rgba(220,38,38,.18)`
  const ambientMergeRing    = `0 0 0 1.5px #93c5fd, 0 0 0 3.5px rgba(59,130,246,.18)`

  function computeShadow() {
    if (isAmbient) return 'none'
    if (isStackTarget)                        return stackRing
    if (isConflictTarget && !isDragging)      return conflictRing
    if (isPotentialMerge && !isDragging)      return isHovered ? `0 0 0 2px #3b82f6, 0 0 0 5px rgba(59,130,246,.28), 0 4px 14px rgba(37,99,235,.40)` : ambientMergeRing
    if (isPotentialConflict && !isDragging)   return isHovered ? conflictRing : ambientConflictRing
    if (isHovered)                            return hoverShadow
    if (isInHoveredGroup)                     return groupShadow
    return baseShadow
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ── COMPACT MODE — ultra-tight, single-row layout ───────────────────────
  if (compact) {
    const compactCardH = Math.max(height - vOffset - 2, 16)
    const isTiny = compactCardH < 24
    return (
      <div
        id={`card-${getEventId(event)}`}
        className={`tg-card${isDragging ? ' tg-card-drag' : ''}${event._isDragGhost ? ' tg-card-ghost' : ''}`}
        draggable={!locked}
        onDragStart={locked ? undefined : e => onDragStart(e, event)}
        onDragEnd={locked ? undefined : onDragEnd}
        onDragOver={handleDragOverCard}
        onDragLeave={handleDragLeaveCard}
        onDrop={handleDropOnCard}
        onClick={() => onClick(event)}
        onMouseEnter={handleEnter} onMouseLeave={handleLeave}
        style={{
          ...noSelect, position: 'absolute',
          left: `calc(${hOffset}px + 2px)`,
          width: `calc(100% - ${hOffset + 4}px)`,
          top: top + vOffset,
          height: compactCardH,
          background: bgGradient,
          border: `1px solid ${borderColor}`,
          borderLeft: `3px solid ${accentColor}`,
          borderRadius: 4,
          display: 'flex', alignItems: 'center',
          gap: 3,
          padding: isTiny ? '0 4px' : '1px 5px',
          cursor: locked ? 'default' : 'grab', overflow: 'visible',
          boxShadow: computeShadow(),
          transform,
          // No transitions while another card is being dragged: 200+ cards animating
          // shadow/opacity at once on every drag start/hover is pure main-thread cost.
          transition: 'transform .15s ease-out, box-shadow .15s ease-out',
          zIndex,
        }}
      >
        {isStackTarget && (
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 4,
            background: 'var(--meadow-soft)',
            border: '2px dashed var(--meadow)',
            pointerEvents: 'none', zIndex: 1,
          }} />
        )}

        {/* Course code — always visible */}
        <span style={{
          fontSize: isTiny ? 8.5 : 10, fontWeight: 800, color: textColor,
          letterSpacing: '-0.3px', lineHeight: 1, whiteSpace: 'nowrap', flexShrink: 0,
        }}>
          {event.courseCode}
        </span>

        {/* Section — shrink-to-fit */}
        {sectionStr && !isTiny && (
          <span style={{
            fontSize: 7.5, fontWeight: 600, color: textColor, opacity: 0.6,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            lineHeight: 1, flex: 1, minWidth: 0,
          }}>
            {sectionStr}
          </span>
        )}

        {/* Right-side info cluster */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {hasPolicyNotes && (
            <span
              title={policyTooltip}
              style={{
                fontSize: 6.5, fontWeight: 800,
                color: effectivePolicyInfo.hasWarn ? '#b45309' : '#0369a1',
                background: effectivePolicyInfo.hasWarn ? '#fef3c7' : '#e0f2fe',
                border: `1px solid ${effectivePolicyInfo.hasWarn ? '#fcd34d' : '#7dd3fc'}`,
                borderRadius: 2, padding: '0 2.5px', flexShrink: 0, lineHeight: 1.3,
              }}
            >
              ⚑{effectivePolicyInfo.notes.length > 1 ? effectivePolicyInfo.notes.length : ''}
            </span>
          )}
          {isUnassigned && <UnassignedDot compact />}
          {event.block && (
            <span style={{
              fontSize: 6, fontWeight: 900,
              background: accentColor,
              color: clr.badgeText ?? '#fff',
              borderRadius: 2, padding: '0 3px', lineHeight: 1.4, flexShrink: 0,
            }}>
              {event.block}
            </span>
          )}
          <span style={{
            fontSize: 6, fontWeight: 800, letterSpacing: '0.3px',
            color: isLab ? '#fff' : textColor,
            background: isLab ? TV.deep : badgeBg,
            border: isLab ? 'none' : `1px solid ${borderColor}`,
            padding: '0 3px', borderRadius: 2, lineHeight: 1.4, flexShrink: 0,
          }}>
            {sessionType}
          </span>
        </div>

        {isHovered && canSplit && onSplitEvent && (
          <button
            className="tg-action-btn"
            onClick={(e) => { e.stopPropagation(); onSplitEvent(event); }}
            style={{
              position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
              background: 'var(--surface)', border: `1px solid ${borderColor}`,
              borderRadius: 6, padding: '4px 10px', fontSize: 10, fontWeight: 700,
              color: textColor, cursor: 'pointer', zIndex: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex', alignItems: 'center', gap: 4
            }}
          >
            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>
            Split
          </button>
        )}

        {isHovered && prevEventToMerge && onMergeEvent && (
          <button
            className="tg-action-btn"
            onClick={(e) => { e.stopPropagation(); onMergeEvent(prevEventToMerge); }}
            style={{
              position: 'absolute', top: '0%', left: '50%', transform: 'translate(-50%, -50%)',
              background: 'var(--surface)', border: `1px solid ${borderColor}`,
              borderRadius: 6, padding: '4px 10px', fontSize: 10, fontWeight: 700,
              color: textColor, cursor: 'pointer', zIndex: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex', alignItems: 'center', gap: 4
            }}
          >
            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            Link
          </button>
        )}

        {isHovered && canMergeNext && onMergeEvent && (
          <button
            className="tg-action-btn"
            onClick={(e) => { e.stopPropagation(); onMergeEvent(event); }}
            style={{
              position: 'absolute', top: '100%', left: '50%', transform: 'translate(-50%, -50%)',
              background: 'var(--surface)', border: `1px solid ${borderColor}`,
              borderRadius: 6, padding: '4px 10px', fontSize: 10, fontWeight: 700,
              color: textColor, cursor: 'pointer', zIndex: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex', alignItems: 'center', gap: 4
            }}
          >
            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            Link
          </button>
        )}

      </div>
    )
  }

  // ─────────────────────────────────────────────────────────────────────────
  // ── NORMAL / MAXIMIZE MODE — rich, solid cards ──────────────────────────
  return (
    <div
      id={`card-${getEventId(event)}`}
      className={`tg-card${isDragging ? ' tg-card-drag' : ''}${event._isDragGhost ? ' tg-card-ghost' : ''}`}
      draggable={!locked}
      onDragStart={locked ? undefined : e => onDragStart(e, event)}
      onDragEnd={locked ? undefined : onDragEnd}
      onDragOver={handleDragOverCard}
      onDragLeave={handleDragLeaveCard}
      onDrop={handleDropOnCard}
      onClick={() => onClick(event)}
      onMouseEnter={handleEnter} onMouseLeave={handleLeave}
      style={{
        ...noSelect, position: 'absolute',
        left: `calc(${hOffset}px + 4px)`,
        width: `calc(100% - ${hOffset + 8}px)`,
        top: top + vOffset,
        height: cardH,
        background: bgGradient,
        border: `1px solid ${borderColor}`,
        borderLeft: `4px solid ${accentColor}`,
        borderRadius: 7,
        padding: cardH < 44 ? '3px 8px' : '5px 8px 4px',
        cursor: locked ? 'default' : isDragging ? 'grabbing' : 'grab',
        overflow: 'visible',
        boxShadow: computeShadow(),
        transform,
        // See compact branch: transitions are off while another card is being dragged.
        transition: 'transform .18s ease-out, box-shadow .18s ease-out',
        zIndex,
        display: 'flex', flexDirection: 'column', gap: 0,
      }}
    >
      {/* Conflict-target overlay stripe */}
      {isConflictTarget && !isDragging && (
        <div style={{
          position: 'absolute', inset: 0, borderRadius: 7,
          background: 'rgba(220,38,38,.04)',
          pointerEvents: 'none', zIndex: 1,
        }} />
      )}

      {/* Stack-target overlay stripe */}
      {isStackTarget && (
        <div style={{
          position: 'absolute', inset: 0, borderRadius: 7,
          background: 'var(--meadow-soft)',
          border: '2px dashed var(--meadow)',
          pointerEvents: 'none', zIndex: 1,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <span style={{
            fontSize: 8, fontWeight: 800, color: 'var(--meadow-text)',
            background: 'var(--surface)', padding: '2px 8px', borderRadius: 4,
            boxShadow: '0 2px 6px rgba(0,0,0,.08)',
          }}>
            ⊕ Stack here
          </span>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 4, minHeight: 0, overflow: 'hidden', flexShrink: 1 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0, minWidth: 0, flex: 1 }}>
          <span style={{
            fontSize: 11.5, fontWeight: 800, color: textColor,
            letterSpacing: '-0.4px', lineHeight: 1.05,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {event.courseCode}
          </span>
          {sectionStr && !tiny && (
            <span style={{
              fontSize: 7.5, fontWeight: 700, color: textColor,
              opacity: 0.6, lineHeight: 1.1, marginTop: 1,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', letterSpacing: '0.1px',
            }}>
              {sectionStr}
            </span>
          )}
          {showTitle && (
            <span style={{
              fontSize: 8.5, fontWeight: 500, color: textColor, opacity: 0.70,
              lineHeight: 1.25, marginTop: 2, overflow: 'hidden',
              display: '-webkit-box', WebkitLineClamp: titleLines, WebkitBoxOrient: 'vertical',
            }}>
              {event.title}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: slim ? 'row' : 'column', alignItems: slim ? 'center' : 'flex-end', gap: 3, flexShrink: 0 }}>
          {/* Session type badge */}
          <span style={{
            fontSize: 6.5, fontWeight: 800, letterSpacing: '0.7px',
            background: isLab ? TV.deep : badgeBg,
            border: isLab ? 'none' : `1px solid ${borderColor}`,
            color: isLab ? '#fff' : textColor,
            padding: slim ? '1px 4px' : '1.5px 5px', borderRadius: 4, lineHeight: slim ? 1.3 : undefined,
          }}>
            {sessionType}
          </span>
          {/* Block letter badge — filled with the accent stripe colour */}
          {event.block && (
            <span style={{
              fontSize: 7.5, fontWeight: 900, letterSpacing: '0.3px',
              background: accentColor,
              color: clr.badgeText ?? '#fff',
              padding: slim ? '1px 5px' : '1px 6px', borderRadius: 4,
              lineHeight: slim ? 1.3 : 1.4, flexShrink: 0,
            }}>
              {event.block}
            </span>
          )}
          <div style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
            {hasPolicyNotes && (
              <span
                title={policyTooltip}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 2,
                  fontSize: 7, fontWeight: 800,
                  background: effectivePolicyInfo.hasWarn ? 'rgba(245,158,11,0.16)' : 'rgba(14,165,233,0.14)',
                  color: effectivePolicyInfo.hasWarn ? '#b45309' : '#0369a1',
                  border: `1px solid ${effectivePolicyInfo.hasWarn ? '#fcd34d' : '#7dd3fc'}`,
                  borderRadius: 3, padding: '0 4px', flexShrink: 0, lineHeight: 1.35,
                  cursor: 'help',
                }}
              >
                ⚑{effectivePolicyInfo.notes.length > 1 ? ` ${effectivePolicyInfo.notes.length}` : ''}
              </span>
            )}
            {isUnassigned && <UnassignedDot />}

            {merged && (
              <span title="Merged Block" style={{ color: accentColor, display: 'flex' }}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 2 7 12 12 22 7 12 2"/>
                  <polyline points="2 17 12 22 22 17"/>
                  <polyline points="2 12 12 17 22 12"/>
                </svg>
              </span>
            )}
            {isPotentialMerge && !isDragging && (
              <span title="Could merge with dragged card" style={{ color: '#60A5FA', display: 'flex' }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 2 7 12 12 22 7 12 2"/>
                  <polyline points="2 17 12 22 22 17"/>
                  <polyline points="2 12 12 17 22 12"/>
                </svg>
              </span>
            )}
            {(isConflictTarget || isPotentialConflict) && !isDragging && (
              <span title={isConflictTarget ? "Would conflict with dragged card" : "Potential conflict with dragged card"} style={{ color: '#EF4444', display: 'flex' }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </span>
            )}
            {conflictInfo && !isConflictTarget && !isPotentialConflict && (
              <span title={`Conflict: ${conflictInfo.label}`} style={{ color: '#ef4444', display: 'flex' }}>
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" /><line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── FOOTER ── */}
      <div style={{
        marginTop: !slim ? 'auto' : showFooter ? 2 : 0,
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        paddingTop: !slim ? 4 : 0,
        borderTop: !slim ? `1px solid ${accentColor}22` : 'none',
        gap: 6, flexShrink: 0,
      }}>
        {showFooter && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0, overflow: 'hidden' }}>
          {!slim && (
            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke={textColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: .55, flexShrink: 0 }}>
              <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
            </svg>
          )}
          <span style={{ fontSize: !slim ? 8 : 7.5, fontWeight: 600, color: textColor, opacity: !slim ? .7 : .8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {!slim ? event.period : event.period?.replace(/\s*[AP]M/g, '').trim()}
          </span>
        </div>
        )}

        {showFooter && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 3, minWidth: 0, overflow: 'hidden' }}>
            {isUnassigned ? (
              <span style={{
                fontSize: !slim ? 8 : 7.5, fontWeight: 700,
                color: '#F59E0B', opacity: 0.9,
                whiteSpace: 'nowrap',
              }}>
                Unassigned
              </span>
            ) : (
              <>
                {!slim && (
                  <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke={textColor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: .55, flexShrink: 0 }}>
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>
                  </svg>
                )}
                <span style={{ fontSize: !slim ? 8 : 7.5, fontWeight: 600, color: textColor, opacity: !slim ? .65 : .6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {!slim ? event.faculty : event.faculty?.split(' ').pop()}
        </span>
              </>
            )}
          </div>
        )}

        {isHovered && canSplit && onSplitEvent && (
          <button
            className="tg-action-btn"
            onClick={(e) => { e.stopPropagation(); onSplitEvent(event); }}
            style={{
              position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
              background: 'var(--surface)', border: `1px solid ${borderColor}`,
              borderRadius: 6, padding: '4px 10px', fontSize: 10, fontWeight: 700,
              color: textColor, cursor: 'pointer', zIndex: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex', alignItems: 'center', gap: 4
            }}
          >
            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 3h5v5"/><path d="M4 20L21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/></svg>
            Split
          </button>
        )}

        {isHovered && prevEventToMerge && onMergeEvent && (
          <button
            className="tg-action-btn"
            onClick={(e) => { e.stopPropagation(); onMergeEvent(prevEventToMerge); }}
            style={{
              position: 'absolute', top: '0%', left: '50%', transform: 'translate(-50%, -50%)',
              background: 'var(--surface)', border: `1px solid ${borderColor}`,
              borderRadius: 6, padding: '4px 10px', fontSize: 10, fontWeight: 700,
              color: textColor, cursor: 'pointer', zIndex: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex', alignItems: 'center', gap: 4
            }}
          >
            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            Link
          </button>
        )}

        {isHovered && canMergeNext && onMergeEvent && (
          <button
            className="tg-action-btn"
            onClick={(e) => { e.stopPropagation(); onMergeEvent(event); }}
            style={{
              position: 'absolute', top: '100%', left: '50%', transform: 'translate(-50%, -50%)',
              background: 'var(--surface)', border: `1px solid ${borderColor}`,
              borderRadius: 6, padding: '4px 10px', fontSize: 10, fontWeight: 700,
              color: textColor, cursor: 'pointer', zIndex: 10,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              display: 'flex', alignItems: 'center', gap: 4
            }}
          >
            <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
            Link
          </button>
        )}

      </div>
    </div>
  )
})

export default SessionCard