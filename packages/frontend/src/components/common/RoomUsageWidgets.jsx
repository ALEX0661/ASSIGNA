import { useMemo, useState } from 'react'
import ReadinessInfoBadge from './ReadinessInfoBadge'

const STATUS_META = {
  free: {
    label: 'Available',
    dot: 'var(--muted2, #6B8C7A)',
    text: 'var(--muted, #4B7060)',
    bg: 'var(--hover, #F3F6F4)',
    border: 'var(--border, #DCE5DF)',
    bar: 'var(--muted2, #94A3B8)',
  },
  light: {
    label: 'Light',
    dot: 'var(--meadow, #0F7A4A)',
    text: 'var(--meadow-text, #0B5D38)',
    bg: 'var(--meadow-soft, #ECFDF3)',
    border: 'var(--meadow-border, #BBF7D0)',
    bar: 'var(--meadow, #0F7A4A)',
  },
  busy: {
    label: 'Busy',
    dot: '#D97706',
    text: '#B45309',
    bg: 'rgba(245, 158, 11, 0.1)',
    border: 'rgba(217, 119, 6, 0.35)',
    bar: '#D97706',
  },
  overbooked: {
    label: 'Overbooked',
    dot: '#DC2626',
    text: '#B91C1C',
    bg: 'rgba(220, 38, 38, 0.08)',
    border: 'rgba(220, 38, 38, 0.32)',
    bar: '#DC2626',
  },
}

const round1 = (n) => Math.round(Number(n || 0) * 10) / 10
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100
const fmtHrs = (n) => {
  const v = round1(n)
  return Number.isInteger(v) ? `${v}h` : `${v.toFixed(1)}h`
}

/**
 * Pure summary helper used across chip badges, RoomAssignModal warnings,
 * RoomInspectModal, and RoomByRoomView.
 *
 * When semFilter is 'All' (or empty), demand is computed per semester and the
 * PEAK single semester is returned so non-concurrent semesters are never summed.
 */
export function computeRoomSummary(roomEntry, capacityHours = 78, semFilter = 'All', currentProgram = null) {
  const cap = Number(capacityHours) > 0 ? Number(capacityHours) : 78
  const selectedByPrograms = Array.isArray(roomEntry?.selectedByPrograms)
    ? [...new Set(roomEntry.selectedByPrograms.filter(Boolean))].sort()
    : []
  const allAssigned = Array.isArray(roomEntry?.assignedCourses) ? roomEntry.assignedCourses : []

  const filterActive = Boolean(semFilter && semFilter !== 'All')
  const courses = filterActive
    ? allAssigned.filter(c => String(c.semester || '') === String(semFilter))
    : allAssigned

  let exclusiveHours = 0
  let effectiveHours = 0
  let totalDemandHours = 0
  let peakSemester = filterActive ? String(semFilter) : null

  if (courses.length > 0) {
    if (filterActive) {
      exclusiveHours = round2(courses.reduce((s, c) => s + (c.isExclusive ? Number(c.weeklyHours || 0) : 0), 0))
      effectiveHours = round2(courses.reduce((s, c) => s + Number(c.effectiveHours || 0), 0))
      totalDemandHours = round2(courses.reduce((s, c) => s + Number(c.weeklyHours || 0), 0))
    } else {
      const bySem = new Map()
      for (const c of courses) {
        const key = String(c.semester || 'Unspecified')
        if (!bySem.has(key)) bySem.set(key, [])
        bySem.get(key).push(c)
      }
      let bestCount = -1
      for (const [semKey, items] of bySem.entries()) {
        const sExcl = round2(items.reduce((s, c) => s + (c.isExclusive ? Number(c.weeklyHours || 0) : 0), 0))
        const sEff = round2(items.reduce((s, c) => s + Number(c.effectiveHours || 0), 0))
        const sRaw = round2(items.reduce((s, c) => s + Number(c.weeklyHours || 0), 0))
        if (
          sEff > effectiveHours ||
          (sEff === effectiveHours && sExcl > exclusiveHours) ||
          (sEff === effectiveHours && sExcl === exclusiveHours && items.length > bestCount)
        ) {
          effectiveHours = sEff
          exclusiveHours = sExcl
          totalDemandHours = sRaw
          bestCount = items.length
          peakSemester = semKey
        }
      }
    }
  }

  const utilizationPct = cap > 0 ? round1((effectiveHours / cap) * 100) : 0
  let status = 'free'
  if (courses.length > 0) {
    if (exclusiveHours > cap || effectiveHours > cap) {
      status = 'overbooked'
    } else if (utilizationPct >= 70 || exclusiveHours >= cap * 0.7) {
      status = 'busy'
    } else {
      status = 'light'
    }
  }

  const ownCourses = currentProgram
    ? courses.filter(c => c.program === currentProgram)
    : courses
  const otherProgramCourses = currentProgram
    ? courses.filter(c => c.program !== currentProgram)
    : []
  const programs = [...new Set(courses.map(c => c.program).filter(Boolean))].sort()
  const otherPrograms = currentProgram
    ? programs.filter(p => p !== currentProgram)
    : []
  const otherSelectedPrograms = currentProgram
    ? selectedByPrograms.filter(p => p !== currentProgram)
    : []

  return {
    type: roomEntry?.type || 'lec',
    inInventory: roomEntry?.inInventory !== false,
    capacityHours: cap,
    courseCount: courses.length,
    courses,
    ownCourses,
    otherProgramCourses,
    programs,
    otherPrograms,
    selectedByPrograms,
    otherSelectedPrograms,
    exclusiveHours,
    effectiveHours,
    totalDemandHours,
    peakSemester,
    utilizationPct,
    status,
  }
}

/**
 * Estimate weekly contact hours for a single course session type.
 * Matches backend default unit ratios (1h/lec unit, 3h/lab unit) * blocks.
 */
export function estimateCourseSessionHours(course, sessionType = 'lec') {
  if (!course || course.onlineOnly) return 0
  const blocks = Math.max(1, Number(course.blocks || 1) || 1)
  const units = sessionType === 'lab'
    ? Number(course.unitsLab || 0)
    : Number(course.unitsLecture || 0)
  if (!Number.isFinite(units) || units <= 0) return 0
  const mult = sessionType === 'lab' ? 3 : 1
  return round2(units * mult * blocks)
}

/**
 * Build concise, non-blocking inline warnings for the currently selected room
 * pool inside RoomAssignModal. Avoids double-counting the edited course when
 * it is already present in a room's saved assignedCourses list.
 */
export function computeSelectionWarnings({
  selectedRooms = [],
  sessionType = 'lec',
  roomUsage = null,
  semFilter = 'All',
  currentProgram = null,
  course = null,
  isBulk = false,
}) {
  if (!roomUsage || !Array.isArray(selectedRooms) || selectedRooms.length === 0) return []
  const cap = Number(roomUsage.capacityHours) > 0 ? Number(roomUsage.capacityHours) : 78
  const poolSize = selectedRooms.length
  const effectiveSem = !isBulk && course?.semester ? String(course.semester) : semFilter
  const courseHours = !isBulk && course ? estimateCourseSessionHours(course, sessionType) : 0
  const addedShare = poolSize > 0 ? courseHours / poolSize : 0
  const label = sessionType === 'lab' ? 'Lab' : 'Lecture'

  const warnings = []
  for (const room of selectedRooms) {
    const entry = roomUsage.rooms?.[room]
    if (!entry) continue
    const summary = computeRoomSummary(entry, cap, effectiveSem, currentProgram)

    // Subtract this course's previously saved share in this room so we don't double-count
    let existingShare = 0
    if (!isBulk && course?.courseCode) {
      const match = summary.courses.find(
        c => c.courseCode === course.courseCode &&
             (!course.program || c.program === course.program) &&
             c.sessionType === sessionType
      )
      if (match) existingShare = Number(match.effectiveHours || 0)
    }

    const projectedEff = round2(Math.max(0, summary.effectiveHours - existingShare) + addedShare)
    const isSharedWithOthers = currentProgram
      ? (summary.otherPrograms.length > 0 || summary.otherSelectedPrograms.length > 0)
      : summary.programs.length > 1

    if (summary.status === 'overbooked' || projectedEff > cap) {
      warnings.push({
        severity: 'error',
        room,
        message: `${label} room ${room} is projected at ${fmtHrs(projectedEff)} / ${fmtHrs(cap)}${summary.otherPrograms.length ? ` (shared with ${summary.otherPrograms.join(', ')})` : ''}. Consider adding another room to the pool.`,
      })
    } else if (poolSize === 1 && summary.status === 'busy') {
      warnings.push({
        severity: 'warning',
        room,
        message: `${label} room ${room} is already busy (${fmtHrs(projectedEff)} / ${fmtHrs(cap)}${summary.otherPrograms.length ? ` · ${summary.otherPrograms.join(', ')}` : ''}). Pinning only 1 room limits solver flexibility.`,
      })
    } else if (poolSize === 1 && isSharedWithOthers && summary.utilizationPct >= 50) {
      const who = currentProgram
        ? (summary.otherPrograms.length ? summary.otherPrograms.join(', ') : summary.otherSelectedPrograms.join(', '))
        : summary.programs.join(', ')
      warnings.push({
        severity: 'warning',
        room,
        message: `${label} room ${room} is shared (${who}, ${fmtHrs(summary.effectiveHours)} / ${fmtHrs(cap)}). Adding a backup room helps avoid conflicts.`,
      })
    }
  }
  return warnings
}

export function RoomUsageStatusPill({ status = 'free', compact = false }) {
  const meta = STATUS_META[status] || STATUS_META.free
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: compact ? '1px 6px' : '2px 7px',
        borderRadius: 999,
        fontSize: compact ? 10 : 10.5,
        fontWeight: 700,
        lineHeight: 1.4,
        color: meta.text,
        background: meta.bg,
        border: `1px solid ${meta.border}`,
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: meta.dot, flexShrink: 0 }} />
      {meta.label}
    </span>
  )
}

/**
 * Compact clickable badge embedded inside a room chip. Clicking inspects the
 * room's cross-program usage without triggering drag or toggle selection.
 */
export function RoomUsageChipBadge({ summary, onInspect, isProgramView = false }) {
  if (!summary) return null
  const hasCourses = summary.courseCount > 0
  const progCount = isProgramView
    ? summary.otherSelectedPrograms.length
    : summary.selectedByPrograms.length
  const hasPrograms = progCount > 0
  if (!hasCourses && !hasPrograms) return null

  const meta = STATUS_META[summary.status] || STATUS_META.free
  const isElevated = summary.status === 'busy' || summary.status === 'overbooked'
  const text = hasCourses
    ? `${summary.courseCount} course${summary.courseCount !== 1 ? 's' : ''}`
    : `${progCount} program${progCount !== 1 ? 's' : ''}`

  const tooltipParts = []
  if (hasCourses) {
    tooltipParts.push(`${summary.courseCount} assigned course${summary.courseCount !== 1 ? 's' : ''} (${fmtHrs(summary.effectiveHours)} / ${fmtHrs(summary.capacityHours)})`)
    if (summary.programs.length) tooltipParts.push(`Programs: ${summary.programs.join(', ')}`)
  } else {
    const progs = isProgramView ? summary.otherSelectedPrograms : summary.selectedByPrograms
    tooltipParts.push(
      isProgramView
        ? `Also in room pool for ${progs.join(', ')}`
        : `Selected in room pool by ${progs.join(', ')}`
    )
  }
  tooltipParts.push('Click for details')

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onInspect?.()
      }}
      onMouseDown={(e) => e.stopPropagation()}
      title={tooltipParts.join(' · ')}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '1px 6px',
        borderRadius: 999,
        fontSize: 10,
        fontWeight: 700,
        lineHeight: 1.4,
        cursor: 'pointer',
        background: isElevated ? meta.bg : 'var(--surface, #FFFFFF)',
        color: isElevated ? meta.text : 'var(--muted, #4B7060)',
        border: `1px solid ${isElevated ? meta.border : 'var(--border, #DCE5DF)'}`,
        fontFamily: "'Inter', sans-serif",
        flexShrink: 0,
        whiteSpace: 'nowrap',
      }}
    >
      <span
        style={{
          width: 5,
          height: 5,
          borderRadius: '50%',
          background: isElevated ? meta.dot : (hasPrograms ? '#64748B' : 'var(--muted2, #94A3B8)'),
          flexShrink: 0,
        }}
      />
      {text}
    </button>
  )
}

/**
 * Clean, wrapping metadata layout inside RoomAssignModal room cards so long
 * program names (e.g. BSEMC-DAT, BSEMC-GD) never truncate with an ellipsis.
 */
export function RoomAssignCardMeta({ summary, currentProgram = null }) {
  if (!summary) return null
  const hasCourses = summary.courseCount > 0
  let label = ''
  let programs = []

  if (currentProgram) {
    if (summary.otherPrograms.length > 0) {
      label = 'Also used by:'
      programs = summary.otherPrograms
    } else if (summary.otherSelectedPrograms.length > 0) {
      label = 'Shared pool:'
      programs = summary.otherSelectedPrograms
    } else if (summary.programs.length > 0) {
      label = 'Used by:'
      programs = summary.programs
    }
  } else {
    if (summary.programs.length > 0) {
      label = 'Assigned:'
      programs = summary.programs
    } else if (summary.selectedByPrograms.length > 0) {
      label = 'Selected by:'
      programs = summary.selectedByPrograms
    }
  }

  if (!hasCourses && programs.length === 0) return null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingLeft: 30 }}>
      {hasCourses && (
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted, #4B7060)', lineHeight: 1.3 }}>
          {summary.courseCount} course{summary.courseCount !== 1 ? 's' : ''} · {fmtHrs(summary.effectiveHours)} / {fmtHrs(summary.capacityHours)}
        </div>
      )}
      {programs.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, lineHeight: 1.3 }}>
          <span style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--muted2, #6B8C7A)' }}>
            {label}
          </span>
          {programs.map(prog => (
            <span
              key={prog}
              style={{
                fontSize: 10,
                fontWeight: 600,
                padding: '1px 5px',
                borderRadius: 4,
                background: 'var(--hover, #F3F6F4)',
                border: '1px solid var(--border, #DCE5DF)',
                color: 'var(--muted, #4B7060)',
              }}
            >
              {prog}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function groupCoursesByProgram(courses, currentProgram) {
  const map = new Map()
  for (const c of courses) {
    const p = c.program || 'Unassigned'
    if (!map.has(p)) map.set(p, [])
    map.get(p).push(c)
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => {
      if (currentProgram) {
        if (a === currentProgram && b !== currentProgram) return -1
        if (b === currentProgram && a !== currentProgram) return 1
      }
      return a.localeCompare(b)
    })
    .map(([program, items]) => ({
      program,
      isOwn: Boolean(currentProgram && program === currentProgram),
      items: [...items].sort((x, y) => String(x.courseCode || '').localeCompare(String(y.courseCode || ''))),
    }))
}

export function RoomInspectModal({
  isOpen,
  onClose,
  roomName,
  roomEntry,
  capacityHours = 78,
  semFilter = 'All',
  currentProgram = null,
}) {
  if (!isOpen || !roomName) return null
  const summary = computeRoomSummary(roomEntry, capacityHours, semFilter, currentProgram)
  const meta = STATUS_META[summary.status] || STATUS_META.free
  const groups = groupCoursesByProgram(summary.courses, currentProgram)
  const pctClamped = Math.min(100, Math.max(0, summary.utilizationPct))
  const semLabel = semFilter && semFilter !== 'All'
    ? semFilter
    : (summary.peakSemester ? `Peak: ${summary.peakSemester}` : 'All semesters')

  return (
    <div className="rm-modal-overlay" onMouseDown={onClose} style={{ zIndex: 1100 }}>
      <div
        className="rm-modal-box"
        style={{ width: 'min(100%, 560px)', maxWidth: 560, maxHeight: '88dvh' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="rm-modal-head" style={{ padding: '16px 20px', gap: 12 }}>
          <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 800, color: 'var(--ink, #0E2A20)' }}>
                {roomName}
              </h3>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  padding: '2px 6px',
                  borderRadius: 5,
                  background: 'var(--hover, #F3F6F4)',
                  color: 'var(--muted, #4B7060)',
                  border: '1px solid var(--border, #DCE5DF)',
                }}
              >
                {summary.type === 'lab' ? 'Laboratory' : 'Lecture'}
              </span>
              <RoomUsageStatusPill status={summary.status} />
              <ReadinessInfoBadge
                label="About room usage details"
                title="How to read room usage"
                items={[
                  { key: 'pool', label: 'Selected in room pool', text: 'Programs that enabled this room in Room Selection. Their unassigned courses may be scheduled here.' },
                  { key: 'assigned', label: 'Assigned courses', text: 'Courses explicitly pinned or assigned to this room’s pool.' },
                  { key: 'hours', label: 'Assigned course hours', text: `Estimated weekly hours from assigned courses compared to your department’s ${fmtHrs(summary.capacityHours)}/week operating capacity.` },
                ]}
              />
            </div>
            <span style={{ fontSize: 12, color: 'var(--muted, #4B7060)', fontWeight: 500 }}>
              {semLabel} · {summary.courseCount} assigned course{summary.courseCount !== 1 ? 's' : ''}
            </span>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Close room usage details"
            style={{
              width: 30,
              height: 30,
              padding: 0,
              lineHeight: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: 8,
              border: '1px solid var(--border, #DCE5DF)',
              background: 'var(--surface, #FFFFFF)',
              color: 'var(--muted, #4B7060)',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="rm-modal-body" style={{ padding: '16px 20px', gap: 16 }}>
          {/* Capacity summary card */}
          <div style={{ background: 'var(--surface, #FFFFFF)', border: '1px solid var(--border, #DCE5DF)', borderRadius: 10, padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>
                Assigned course hours
              </span>
              <span style={{ fontSize: 12, fontWeight: 700, color: summary.status === 'overbooked' || summary.status === 'busy' ? meta.text : 'var(--muted, #4B7060)' }}>
                {fmtHrs(summary.effectiveHours)} / {fmtHrs(summary.capacityHours)} ({summary.utilizationPct}%)
              </span>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: 'var(--hover, #F3F6F4)', overflow: 'hidden', border: '1px solid var(--border, #DCE5DF)' }}>
              <div style={{ width: `${pctClamped}%`, height: '100%', background: meta.bar, transition: 'width .2s ease' }} />
            </div>
            {summary.exclusiveHours > 0 && (
              <div style={{ fontSize: 11.5, color: 'var(--muted, #4B7060)' }}>
                {fmtHrs(summary.exclusiveHours)} pinned exclusively to this room (1-room pool).
              </div>
            )}
          </div>

          {/* Selected in room pool */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted2, #6B8C7A)' }}>
              Selected in room pool
            </span>
            {summary.selectedByPrograms.length === 0 ? (
              <span style={{ fontSize: 12, color: 'var(--muted, #4B7060)' }}>No program chairs have selected this room yet.</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {summary.selectedByPrograms.map(prog => {
                  const isOwn = Boolean(currentProgram && prog === currentProgram)
                  return (
                    <span
                      key={prog}
                      style={{
                        fontSize: 11.5,
                        fontWeight: 600,
                        padding: '2px 8px',
                        borderRadius: 6,
                        background: isOwn ? 'var(--meadow-soft, #ECFDF3)' : 'var(--surface, #FFFFFF)',
                        color: isOwn ? 'var(--meadow-text, #0B5D38)' : 'var(--ink, #0E2A20)',
                        border: `1px solid ${isOwn ? 'var(--meadow-border, #BBF7D0)' : 'var(--border, #DCE5DF)'}`,
                      }}
                    >
                      {prog}{isOwn ? ' (you)' : ''}
                    </span>
                  )
                })}
              </div>
            )}
          </div>

          {/* Courses grouped by program */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--muted2, #6B8C7A)' }}>
              Assigned courses
            </span>
            {groups.length === 0 ? (
              <div style={{ padding: '20px 14px', textAlign: 'center', fontSize: 12.5, color: 'var(--muted, #4B7060)', background: 'var(--surface, #FFFFFF)', border: '1px dashed var(--border, #DCE5DF)', borderRadius: 10, lineHeight: 1.5 }}>
                {summary.selectedByPrograms.length > 0
                  ? `No courses specifically assigned here${semFilter && semFilter !== 'All' ? ` for ${semFilter}` : ''} yet. Unassigned courses from the programs above may still use this room.`
                  : `No courses are assigned to this room${semFilter && semFilter !== 'All' ? ` for ${semFilter}` : ''}.`}
              </div>
            ) : (
              groups.map(group => (
                <div
                  key={group.program}
                  style={{
                    background: 'var(--surface, #FFFFFF)',
                    border: '1px solid var(--border, #DCE5DF)',
                    borderRadius: 10,
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ padding: '7px 12px', background: 'var(--hover, #F3F6F4)', borderBottom: '1px solid var(--border, #DCE5DF)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>
                      {group.program}
                      {currentProgram && !group.isOwn && (
                        <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 600, color: 'var(--muted2, #6B8C7A)' }}>Other program</span>
                      )}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted, #4B7060)' }}>
                      {group.items.length} course{group.items.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {group.items.map((c, idx) => (
                      <div
                        key={`${c.courseCode}_${c.sessionType}_${c.semester}_${idx}`}
                        style={{
                          padding: '8px 12px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          borderTop: idx > 0 ? '1px solid var(--hover, #F3F6F4)' : 'none',
                        }}
                      >
                        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink, #0E2A20)' }}>{c.courseCode}</span>
                            <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted2, #6B8C7A)' }}>
                              {c.sessionType === 'lab' ? 'Lab' : 'Lec'}
                            </span>
                            {c.semester && (!semFilter || semFilter === 'All') && (
                              <span style={{ fontSize: 10.5, color: 'var(--muted2, #6B8C7A)' }}>· {c.semester}</span>
                            )}
                          </div>
                          {c.title && (
                            <span style={{ fontSize: 11.5, color: 'var(--muted, #4B7060)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {c.title}
                            </span>
                          )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                          <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted, #4B7060)' }}>
                            {c.blocks}b · {fmtHrs(c.weeklyHours)}
                          </span>
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 700,
                              padding: '1px 6px',
                              borderRadius: 5,
                              color: c.isExclusive ? '#B45309' : 'var(--muted, #4B7060)',
                              background: c.isExclusive ? 'rgba(245, 158, 11, 0.1)' : 'var(--hover, #F3F6F4)',
                              border: `1px solid ${c.isExclusive ? 'rgba(217, 119, 6, 0.3)' : 'var(--border, #DCE5DF)'}`,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {c.isExclusive ? 'Exclusive' : `Pool of ${c.poolSize}`}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rm-modal-foot" style={{ padding: '12px 20px' }}>
          <button type="button" className="btn-outline" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

export function RoomByRoomView({
  roomUsage,
  roomsByType = { lecture: [], lab: [] },
  semesters = ['All'],
  semFilter = 'All',
  onSemFilterChange,
  currentProgram = null,
  loading = false,
  isMobile = false,
  onEditCourse,
  onInspectRoom,
}) {
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [onlyBusyOrShared, setOnlyBusyOrShared] = useState(false)

  const capacityHours = Number(roomUsage?.capacityHours) > 0 ? Number(roomUsage.capacityHours) : 78

  const roomRows = useMemo(() => {
    const seen = new Set()
    const list = []
    const pushRoom = (name, fallbackType) => {
      const clean = String(name || '').trim()
      if (!clean || seen.has(clean)) return
      seen.add(clean)
      const entry = roomUsage?.rooms?.[clean] || {
        type: fallbackType,
        inInventory: true,
        selectedByPrograms: [],
        assignedCourses: [],
      }
      const summary = computeRoomSummary(entry, capacityHours, semFilter, currentProgram)
      list.push({ name: clean, entry, summary })
    }

    ;(roomsByType.lecture || []).forEach(r => pushRoom(r, 'lec'))
    ;(roomsByType.lab || []).forEach(r => pushRoom(r, 'lab'))
    Object.entries(roomUsage?.rooms || {}).forEach(([r, e]) => pushRoom(r, e?.type || 'lec'))

    const q = search.trim().toLowerCase()
    return list.filter(({ name, summary }) => {
      if (typeFilter === 'lec' && summary.type !== 'lec') return false
      if (typeFilter === 'lab' && summary.type !== 'lab') return false
      if (onlyBusyOrShared) {
        const isBusy = summary.status === 'busy' || summary.status === 'overbooked'
        const isShared = currentProgram
          ? (summary.otherPrograms.length > 0 || summary.otherSelectedPrograms.length > 0)
          : summary.programs.length > 1 || summary.selectedByPrograms.length > 1
        if (!isBusy && !isShared) return false
      }
      if (q) {
        const hitRoom = name.toLowerCase().includes(q)
        const hitProg = summary.selectedByPrograms.some(p => p.toLowerCase().includes(q)) ||
                        summary.programs.some(p => p.toLowerCase().includes(q))
        const hitCourse = summary.courses.some(
          c => String(c.courseCode || '').toLowerCase().includes(q) ||
               String(c.title || '').toLowerCase().includes(q)
        )
        if (!hitRoom && !hitProg && !hitCourse) return false
      }
      return true
    })
  }, [roomUsage, roomsByType, capacityHours, semFilter, currentProgram, search, typeFilter, onlyBusyOrShared])

  if (loading) {
    return (
      <div style={{ padding: 20, display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(320px, 1fr))', gap: 12 }}>
        {[1, 2, 3, 4].map(i => (
          <div key={i} className="rm-skeleton" style={{ height: 120, borderRadius: 10 }} />
        ))}
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {/* Filter toolbar */}
      <div style={{ padding: isMobile ? '10px 14px' : '12px 20px', borderBottom: '1px solid var(--hover, #F3F6F4)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', background: 'var(--surface, #FFFFFF)' }}>
        <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 160 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--muted2, #6B8C7A)" strokeWidth="2.5" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            className="cp-search"
            style={{ width: '100%', boxSizing: 'border-box' }}
            placeholder="Search room, program, or course…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {semesters.length > 1 && onSemFilterChange && (
          <select
            className={`cp-select${semFilter !== 'All' ? ' active' : ''}`}
            value={semFilter}
            onChange={(e) => onSemFilterChange(e.target.value)}
          >
            {semesters.map(s => (
              <option key={s} value={s}>{s === 'All' ? 'Peak Semester' : s}</option>
            ))}
          </select>
        )}

        <div style={{ display: 'flex', gap: 3, background: 'var(--hover, #F3F6F4)', padding: 3, borderRadius: 8, border: '1px solid var(--border, #DCE5DF)', flexShrink: 0 }}>
          {[
            { id: 'all', label: 'All' },
            { id: 'lec', label: 'Lecture' },
            { id: 'lab', label: 'Lab' },
          ].map(opt => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTypeFilter(opt.id)}
              style={{
                padding: '5px 11px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: typeFilter === opt.id ? 700 : 600,
                background: typeFilter === opt.id ? 'var(--surface, #FFFFFF)' : 'transparent',
                color: typeFilter === opt.id ? 'var(--ink, #0E2A20)' : 'var(--muted, #4B7060)',
                border: 'none',
                cursor: 'pointer',
                boxShadow: typeFilter === opt.id ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                fontFamily: "'Inter', sans-serif",
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setOnlyBusyOrShared(v => !v)}
          style={{
            padding: '6px 11px',
            borderRadius: 8,
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            border: `1px solid ${onlyBusyOrShared ? 'rgba(217, 119, 6, 0.45)' : 'var(--border, #DCE5DF)'}`,
            background: onlyBusyOrShared ? 'rgba(245, 158, 11, 0.1)' : 'var(--surface, #FFFFFF)',
            color: onlyBusyOrShared ? '#B45309' : 'var(--muted, #4B7060)',
            fontFamily: "'Inter', sans-serif",
            whiteSpace: 'nowrap',
          }}
        >
          Busy / shared only
        </button>
      </div>

      {/* Room cards grid */}
      <div style={{ padding: isMobile ? 12 : 16, maxHeight: 620, overflowY: 'auto', background: 'var(--bg, #F2F7F4)' }}>
        {roomRows.length === 0 ? (
          <div style={{ padding: '48px 16px', textAlign: 'center' }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--muted, #4B7060)' }}>No rooms match your filters</div>
            {(search || typeFilter !== 'all' || onlyBusyOrShared) && (
              <button
                type="button"
                onClick={() => { setSearch(''); setTypeFilter('all'); setOnlyBusyOrShared(false) }}
                style={{ marginTop: 8, fontSize: 12, fontWeight: 600, color: 'var(--meadow-text, #0B5D38)', background: 'none', border: 'none', cursor: 'pointer' }}
              >
                Clear room filters
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fill, minmax(340px, 1fr))', gap: 12 }}>
            {roomRows.map(({ name, summary }) => {
              const meta = STATUS_META[summary.status] || STATUS_META.free
              const pctClamped = Math.min(100, Math.max(0, summary.utilizationPct))
              const groups = groupCoursesByProgram(summary.courses, currentProgram)

              return (
                <div
                  key={name}
                  style={{
                    background: 'var(--surface, #FFFFFF)',
                    border: `1px solid ${summary.status === 'overbooked' ? 'rgba(220, 38, 38, 0.35)' : summary.status === 'busy' ? 'rgba(217, 119, 6, 0.3)' : 'var(--border, #DCE5DF)'}`,
                    borderRadius: 10,
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  {/* Header */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink, #0E2A20)' }}>{name}</span>
                      <span style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', padding: '1px 5px', borderRadius: 4, background: 'var(--hover, #F3F6F4)', color: 'var(--muted, #4B7060)', border: '1px solid var(--border, #DCE5DF)' }}>
                        {summary.type === 'lab' ? 'Lab' : 'Lec'}
                      </span>
                      {!summary.inInventory && (
                        <span style={{ fontSize: 9.5, fontWeight: 700, padding: '1px 5px', borderRadius: 4, color: '#B45309', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(217, 119, 6, 0.3)' }}>
                          Unlisted
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <RoomUsageStatusPill status={summary.status} compact />
                      {onInspectRoom && (
                        <button
                          type="button"
                          onClick={() => onInspectRoom(name)}
                          title={`Inspect ${name}`}
                          style={{
                            padding: '2px 6px',
                            borderRadius: 5,
                            fontSize: 10.5,
                            fontWeight: 600,
                            background: 'transparent',
                            color: 'var(--muted, #4B7060)',
                            border: '1px solid var(--border, #DCE5DF)',
                            cursor: 'pointer',
                          }}
                        >
                          Details
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Demand bar */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11, color: 'var(--muted, #4B7060)', gap: 8 }}>
                      <span>
                        <strong style={{ color: 'var(--ink, #0E2A20)' }}>{fmtHrs(summary.effectiveHours)}</strong> / {fmtHrs(summary.capacityHours)} ({summary.utilizationPct}%)
                      </span>
                      <span style={{ color: 'var(--muted2, #6B8C7A)' }}>
                        {semFilter === 'All' && summary.peakSemester ? `Peak: ${summary.peakSemester}` : `${summary.courseCount} course${summary.courseCount !== 1 ? 's' : ''}`}
                      </span>
                    </div>
                    <div style={{ height: 5, borderRadius: 999, background: 'var(--hover, #F3F6F4)', overflow: 'hidden' }}>
                      <div style={{ width: `${pctClamped}%`, height: '100%', background: meta.bar, transition: 'width .2s ease' }} />
                    </div>
                    {summary.exclusiveHours > 0 && (
                      <div style={{ fontSize: 10.5, color: 'var(--muted2, #6B8C7A)' }}>
                        {fmtHrs(summary.exclusiveHours)} pinned exclusively
                      </div>
                    )}
                  </div>

                  {/* Selected by programs */}
                  {summary.selectedByPrograms.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                      <span style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted2, #6B8C7A)', marginRight: 2 }}>
                        Selected by:
                      </span>
                      {summary.selectedByPrograms.map(prog => {
                        const isOwn = Boolean(currentProgram && prog === currentProgram)
                        return (
                          <span
                            key={prog}
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: 5,
                              background: isOwn ? 'var(--meadow-soft, #ECFDF3)' : 'var(--hover, #F3F6F4)',
                              color: isOwn ? 'var(--meadow-text, #0B5D38)' : 'var(--muted, #4B7060)',
                              border: `1px solid ${isOwn ? 'var(--meadow-border, #BBF7D0)' : 'var(--border, #DCE5DF)'}`,
                            }}
                          >
                            {prog}
                          </span>
                        )
                      })}
                    </div>
                  )}

                  {/* Grouped courses */}
                  <div style={{ borderTop: '1px solid var(--hover, #F3F6F4)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {groups.length === 0 ? (
                      <span style={{ fontSize: 11.5, color: 'var(--muted2, #6B8C7A)', fontStyle: 'italic' }}>
                        No courses assigned
                      </span>
                    ) : (
                      groups.map(group => (
                        <div key={group.program} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: currentProgram && !group.isOwn ? 'var(--muted, #4B7060)' : 'var(--ink, #0E2A20)' }}>
                              {group.program}
                            </span>
                            {currentProgram && !group.isOwn && (
                              <span style={{ fontSize: 9.5, fontWeight: 600, color: 'var(--muted2, #6B8C7A)' }}>
                                other program
                              </span>
                            )}
                          </div>
                          {group.items.map((c, idx) => {
                            const canEdit = Boolean(onEditCourse && (!currentProgram || group.isOwn))
                            return (
                              <div
                                key={`${c.courseCode}_${c.sessionType}_${c.semester}_${idx}`}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  padding: '3px 6px',
                                  borderRadius: 6,
                                  background: currentProgram && !group.isOwn ? 'var(--hover, #F8FAF9)' : 'transparent',
                                }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                                  <span style={{ fontSize: 11.5, fontWeight: 700, color: currentProgram && !group.isOwn ? 'var(--muted, #4B7060)' : 'var(--ink, #0E2A20)' }}>
                                    {c.courseCode}
                                  </span>
                                  <span style={{ fontSize: 10, color: 'var(--muted2, #6B8C7A)', whiteSpace: 'nowrap' }}>
                                    {c.blocks}b · {fmtHrs(c.weeklyHours)}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                  <span
                                    style={{
                                      fontSize: 9.5,
                                      fontWeight: 700,
                                      color: c.isExclusive ? '#B45309' : 'var(--muted2, #6B8C7A)',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {c.isExclusive ? 'Exclusive' : `Pool of ${c.poolSize}`}
                                  </span>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      onClick={() => onEditCourse(c.courseCode, c.program)}
                                      style={{
                                        padding: '1px 6px',
                                        fontSize: 10,
                                        fontWeight: 600,
                                        color: 'var(--meadow-text, #0B5D38)',
                                        background: 'transparent',
                                        border: '1px solid var(--border, #DCE5DF)',
                                        borderRadius: 4,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      Edit
                                    </button>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
