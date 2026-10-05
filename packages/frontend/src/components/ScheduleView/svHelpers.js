// ── Constants ─────────────────────────────────────────────────────────────────
export const DAYS           = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const YEAR_LABEL     = { 1: '1st Year', 2: '2nd Year', 3: '3rd Year', 4: '4th Year' }
export const SLOT_HEIGHT    = 56
export const COMPACT_SLOT_H = 18
export const COMPACT_ROOM_W = 115
export const COMPACT_TIME_W = 44
export const COMPACT_HEADER_H = 22
export const NORMAL_HEADER_H  = 31
export const SLOT_MINUTES   = 30
export const DAY_START_HOUR = 7
export const DAY_END_HOUR   = 21

// ── Base program colors (used as fallback when no block is known) ─────────────
export const PROGRAM_COLORS = {
  BSCS:        { bg: '#EDE9FB', text: '#5b21b6', border: '#C4B8F5' },
  BSIT:        { bg: '#FEF3C7', text: '#92400e', border: '#F59E0B' },
  BSIE:        { bg: '#D1FAE5', text: '#065f46', border: '#34D399' },
  BSECE:       { bg: '#FCE7F3', text: '#9d174d', border: '#F472B6' },
  BSIS:        { bg: '#FFEDD5', text: '#9a3412', border: '#FB923C' },
  BSBA:        { bg: '#DCFCE7', text: '#166534', border: '#86EFAC' },
  BSA:         { bg: '#DBEAFE', text: '#1e40af', border: '#93C5FD' },
  'BSEMC-DAT': { bg: '#E0F2FE', text: '#0369a1', border: '#7DD3FC' },
  'BSEMC-GD':  { bg: '#CCFBF1', text: '#0f766e', border: '#5EEAD4' },
}

// ── Per-section shade palettes ────────────────────────────────────────────────
//
// DESIGN PRINCIPLE
// ─────────────────
// The PROGRAM is identified by the card's background colour family.
// The BLOCK/SECTION is identified by two strong cues:
//   1. `accent`  — the thick left-stripe colour  (changes dramatically A→F)
//   2. `badgeText` / badge background             (block letter pill on card)
//
// Each entry:
//   bg        – card background  (light, consistent within a program)
//   text      – body text colour
//   border    – subtle card outline
//   accent    – LEFT STRIPE + block-letter badge fill (bold, clearly different per block)
//   badgeText – text colour on the accent badge  (white for dark accents)
//
// Accent hues are chosen at 4 clearly visible stops within each programme's hue
// family.  Blocks E-F cycle back to C-D so 6-block sections still look good.
//
export const PROGRAM_SHADE_PALETTE = {
  // Purple family ──────────────────────────────────────────────
  BSCS: [
    { bg: '#E8E0FF', text: '#4C1D95', border: '#C4B5FD', accent: '#A78BFA', badgeText: '#fff' }, // A — soft violet
    { bg: '#DDD4FE', text: '#3730A3', border: '#A78BFA', accent: '#7C3AED', badgeText: '#fff' }, // B — medium violet
    { bg: '#D0C5FD', text: '#2E1065', border: '#8B5CF6', accent: '#5B21B6', badgeText: '#fff' }, // C — deep violet
    { bg: '#C4B5FD', text: '#1E1065', border: '#7C3AED', accent: '#3730A3', badgeText: '#fff' }, // D — indigo
    { bg: '#DDD4FE', text: '#3730A3', border: '#A78BFA', accent: '#7C3AED', badgeText: '#fff' }, // E (≡ B)
    { bg: '#D0C5FD', text: '#2E1065', border: '#8B5CF6', accent: '#5B21B6', badgeText: '#fff' }, // F (≡ C)
  ],
  // Amber family ───────────────────────────────────────────────
  BSIT: [
    { bg: '#FEF0C3', text: '#92400E', border: '#FCD34D', accent: '#FBBF24', badgeText: '#78350F' }, // A — gold
    { bg: '#FDE68A', text: '#78350F', border: '#FBBF24', accent: '#F59E0B', badgeText: '#fff'   }, // B — amber
    { bg: '#FDD87A', text: '#6D2503', border: '#F59E0B', accent: '#D97706', badgeText: '#fff'   }, // C — deep amber
    { bg: '#FCC84A', text: '#451A03', border: '#D97706', accent: '#92400E', badgeText: '#fff'   }, // D — dark brown
    { bg: '#FDE68A', text: '#78350F', border: '#FBBF24', accent: '#F59E0B', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#FDD87A', text: '#6D2503', border: '#F59E0B', accent: '#D97706', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Emerald family ─────────────────────────────────────────────
  BSIE: [
    { bg: '#D1FAE5', text: '#065F46', border: '#6EE7B7', accent: '#34D399', badgeText: '#064E3B' }, // A — mint
    { bg: '#A7F3D0', text: '#065F46', border: '#34D399', accent: '#10B981', badgeText: '#fff'   }, // B — emerald
    { bg: '#86EFAC', text: '#064E3B', border: '#10B981', accent: '#059669', badgeText: '#fff'   }, // C — deep emerald
    { bg: '#6EE7B7', text: '#022C22', border: '#059669', accent: '#047857', badgeText: '#fff'   }, // D — forest
    { bg: '#A7F3D0', text: '#065F46', border: '#34D399', accent: '#10B981', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#86EFAC', text: '#064E3B', border: '#10B981', accent: '#059669', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Pink family ────────────────────────────────────────────────
  BSECE: [
    { bg: '#FCE7F3', text: '#9D174D', border: '#F9A8D4', accent: '#F472B6', badgeText: '#831843' }, // A — light pink
    { bg: '#FBCFE8', text: '#831843', border: '#F472B6', accent: '#EC4899', badgeText: '#fff'   }, // B — hot pink
    { bg: '#F9A8D4', text: '#701A75', border: '#EC4899', accent: '#DB2777', badgeText: '#fff'   }, // C — deep pink
    { bg: '#F472B6', text: '#500724', border: '#DB2777', accent: '#9D174D', badgeText: '#fff'   }, // D — burgundy
    { bg: '#FBCFE8', text: '#831843', border: '#F472B6', accent: '#EC4899', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#F9A8D4', text: '#701A75', border: '#EC4899', accent: '#DB2777', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Orange family ──────────────────────────────────────────────
  BSIS: [
    { bg: '#FFEDD5', text: '#9A3412', border: '#FDBA74', accent: '#FB923C', badgeText: '#7C2D12' }, // A — peach
    { bg: '#FED7AA', text: '#7C2D12', border: '#FB923C', accent: '#F97316', badgeText: '#fff'   }, // B — orange
    { bg: '#FDBA74', text: '#7C2D12', border: '#F97316', accent: '#EA580C', badgeText: '#fff'   }, // C — deep orange
    { bg: '#FB923C', text: '#431407', border: '#EA580C', accent: '#9A3412', badgeText: '#fff'   }, // D — brick
    { bg: '#FED7AA', text: '#7C2D12', border: '#FB923C', accent: '#F97316', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#FDBA74', text: '#7C2D12', border: '#F97316', accent: '#EA580C', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Green family ───────────────────────────────────────────────
  BSBA: [
    { bg: '#DCFCE7', text: '#166534', border: '#86EFAC', accent: '#4ADE80', badgeText: '#14532D' }, // A — light green
    { bg: '#BBF7D0', text: '#166534', border: '#4ADE80', accent: '#22C55E', badgeText: '#fff'   }, // B — green
    { bg: '#86EFAC', text: '#14532D', border: '#22C55E', accent: '#16A34A', badgeText: '#fff'   }, // C — deep green
    { bg: '#4ADE80', text: '#052E16', border: '#16A34A', accent: '#15803D', badgeText: '#fff'   }, // D — forest green
    { bg: '#BBF7D0', text: '#166534', border: '#4ADE80', accent: '#22C55E', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#86EFAC', text: '#14532D', border: '#22C55E', accent: '#16A34A', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Blue family ────────────────────────────────────────────────
  BSA: [
    { bg: '#DBEAFE', text: '#1E40AF', border: '#93C5FD', accent: '#60A5FA', badgeText: '#1E3A8A' }, // A — sky
    { bg: '#BFDBFE', text: '#1E3A8A', border: '#60A5FA', accent: '#3B82F6', badgeText: '#fff'   }, // B — blue
    { bg: '#93C5FD', text: '#1E3A8A', border: '#3B82F6', accent: '#2563EB', badgeText: '#fff'   }, // C — deep blue
    { bg: '#60A5FA', text: '#1E3A8A', border: '#2563EB', accent: '#1D4ED8', badgeText: '#fff'   }, // D — navy
    { bg: '#BFDBFE', text: '#1E3A8A', border: '#60A5FA', accent: '#3B82F6', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#93C5FD', text: '#1E3A8A', border: '#3B82F6', accent: '#2563EB', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Sky / cyan family ──────────────────────────────────────────
  'BSEMC-DAT': [
    { bg: '#E0F2FE', text: '#0369A1', border: '#7DD3FC', accent: '#38BDF8', badgeText: '#075985' }, // A — sky
    { bg: '#BAE6FD', text: '#075985', border: '#38BDF8', accent: '#0EA5E9', badgeText: '#fff'   }, // B — cerulean
    { bg: '#7DD3FC', text: '#075985', border: '#0EA5E9', accent: '#0284C7', badgeText: '#fff'   }, // C — deep sky
    { bg: '#38BDF8', text: '#0C4A6E', border: '#0284C7', accent: '#0369A1', badgeText: '#fff'   }, // D — dark sky
    { bg: '#BAE6FD', text: '#075985', border: '#38BDF8', accent: '#0EA5E9', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#7DD3FC', text: '#075985', border: '#0EA5E9', accent: '#0284C7', badgeText: '#fff'   }, // F (≡ C)
  ],
  // Teal family ────────────────────────────────────────────────
  'BSEMC-GD': [
    { bg: '#CCFBF1', text: '#0F766E', border: '#5EEAD4', accent: '#2DD4BF', badgeText: '#134E4A' }, // A — light teal
    { bg: '#99F6E4', text: '#0F766E', border: '#2DD4BF', accent: '#14B8A6', badgeText: '#fff'   }, // B — teal
    { bg: '#5EEAD4', text: '#0D6C65', border: '#14B8A6', accent: '#0D9488', badgeText: '#fff'   }, // C — deep teal
    { bg: '#2DD4BF', text: '#134E4A', border: '#0D9488', accent: '#0F766E', badgeText: '#fff'   }, // D — forest teal
    { bg: '#99F6E4', text: '#0F766E', border: '#2DD4BF', accent: '#14B8A6', badgeText: '#fff'   }, // E (≡ B)
    { bg: '#5EEAD4', text: '#0D6C65', border: '#14B8A6', accent: '#0D9488', badgeText: '#fff'   }, // F (≡ C)
  ],
}

/**
 * Returns the color palette entry for a specific program + block combination.
 * Block 'A' → shade 0 (lightest), 'B' → shade 1, etc., cycling if > 6 blocks.
 * Falls back to the flat programColor() when no palette exists for the program.
 */
export function sectionColor(program, block) {
  const key     = program?.toUpperCase()
  const palette = PROGRAM_SHADE_PALETTE[key]
  if (!palette) return programColor(program)
  const letter = (block || 'A').toString().toUpperCase()
  const idx    = Math.max(0, letter.charCodeAt(0) - 65) % palette.length
  return palette[idx]
}

export function programColor(program) {
  const key = program?.toUpperCase()
  return PROGRAM_COLORS[key] ?? { bg: '#f3f4f6', text: '#374151', border: '#9ca3af' }
}

// ── Room helpers ──────────────────────────────────────────────────────────────
/**
 * Returns true for rooms that should never generate a "Room" conflict.
 * Online/virtual rooms can host unlimited simultaneous sessions.
 */
export function isOnlineRoom(room) {
  if (!room) return false
  const r = room.trim().toLowerCase()
  return r === 'online' || r === 'virtual' || r === 'online/virtual'
}

// ── Time helpers ──────────────────────────────────────────────────────────────
export function parseTimeToMinutes(timeStr) {
  if (!timeStr) return 0
  const m = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i)
  if (!m) return 0
  let h = parseInt(m[1])
  const min  = parseInt(m[2])
  const ampm = m[3]?.toUpperCase()
  if (ampm === 'PM' && h !== 12) h += 12
  if (ampm === 'AM' && h === 12) h = 0
  return h * 60 + min
}

// Period strings repeat heavily across a schedule (dozens of sections share the
// same "8:00 AM - 9:30 AM" slot), but this function used to be called tens of
// thousands of times per drag interaction (once per event in every overlap /
// conflict / pre-glow loop), re-running the same regex parse every time.
// Caching by the exact string turns all repeat calls into a Map lookup.
// NOTE: the returned object is shared across callers for the same period
// string — treat it as read-only, never mutate a parsePeriodRange() result.
const _periodRangeCache = new Map()
export function parsePeriodRange(period) {
  if (!period) return null
  const cached = _periodRangeCache.get(period)
  if (cached !== undefined) return cached
  const parts = period.split(' - ')
  if (parts.length < 2) {
    _periodRangeCache.set(period, null)
    return null
  }
  const start = parseTimeToMinutes(parts[0].trim())
  const end   = parseTimeToMinutes(parts[1].trim())
  const result = { start, end, duration: end - start }
  _periodRangeCache.set(period, result)
  return result
}

export function minutesToTimeLabel(minutes) {
  const h       = Math.floor(minutes / 60)
  const m       = minutes % 60
  const ampm    = h >= 12 ? 'PM' : 'AM'
  const displayH = h > 12 ? h - 12 : h === 0 ? 12 : h
  return `${displayH}:${m.toString().padStart(2, '0')} ${ampm}`
}

export function buildTimeSlots(startHour = DAY_START_HOUR, endHour = DAY_END_HOUR) {
  const slots = []
  for (let m = startHour * 60; m < endHour * 60; m += SLOT_MINUTES)
    slots.push({ startMinutes: m, label: minutesToTimeLabel(m) })
  return slots
}

export const TIME_SLOTS = buildTimeSlots()
export const GRID_START = DAY_START_HOUR * 60

export function getEventStyle(period, slotH = SLOT_HEIGHT, gridStart = GRID_START) {
  const range = parsePeriodRange(period)
  if (!range) return { top: 0, height: slotH }
  const top    = ((range.start - gridStart) / SLOT_MINUTES) * slotH
  const height = Math.max((range.duration / SLOT_MINUTES) * slotH, slotH * 0.8)
  return { top, height }
}

// ── Merged helpers ────────────────────────────────────────────────────────────
/** @deprecated legacy — use areMergePartners / findMergePartner instead */
export function isMergedEvent(event) {
  if (!event?.schedule_id) return false
  return /\-[A-Z]$/.test(String(event.schedule_id))
}

/** @deprecated legacy */
export function getBaseMergedId(scheduleId) {
  return String(scheduleId).replace(/\-[A-Z]$/, '')
}

/** @deprecated legacy */
export function getMergeSuffix(scheduleId) {
  const m = String(scheduleId ?? '').match(/\-([A-Z])$/)
  return m ? m[1] : null
}

export function areMergePartners(ea, eb) {
  if (!ea || !eb) return false
  if (getEventId(ea) === getEventId(eb)) return false

  if (
    ea.courseCode && eb.courseCode === ea.courseCode &&
    ea.program    && ea.program    === eb.program    &&
    ea.year !== undefined && String(ea.year) === String(eb.year) &&
    ea.block !== eb.block &&
    ea.room && ea.room !== 'TBA' && ea.room === eb.room &&
    ea.day  && ea.day  === eb.day  &&
    ea.period && ea.period === eb.period
  ) return true

  if (isMergedEvent(ea) && isMergedEvent(eb) &&
      getBaseMergedId(ea.schedule_id) === getBaseMergedId(eb.schedule_id))
    return true

  return false
}

export function findMergePartner(event, allEvents) {
  if (!event || !allEvents) return null
  return allEvents.find(ev => areMergePartners(event, ev)) ?? null
}

export function getMergedIds(allEvents) {
  const ids = new Set()
  for (let i = 0; i < allEvents.length; i++) {
    if (ids.has(getEventId(allEvents[i]))) continue
    for (let j = i + 1; j < allEvents.length; j++) {
      if (areMergePartners(allEvents[i], allEvents[j])) {
        ids.add(getEventId(allEvents[i]))
        ids.add(getEventId(allEvents[j]))
      }
    }
  }
  return ids
}

// ── Conflict helpers ──────────────────────────────────────────────────────────
export function getEventId(event) {
  return event.schedule_id ?? `${event.courseCode}-${event.block}-${event.session}-${event.day}`
}

export function timeOverlaps(a, b) {
  return a.start < b.end && a.end > b.start
}

export function getConflictTypes(ea, eb) {
  const types = []
  if (ea.room && ea.room !== 'TBA' && !isOnlineRoom(ea.room) &&
      eb.room && eb.room !== 'TBA' && !isOnlineRoom(eb.room) &&
      ea.room === eb.room)
    types.push('Room')
  if (ea.program && ea.year && ea.block &&
      ea.program === eb.program &&
      String(ea.year) === String(eb.year) &&
      ea.block === eb.block)
    types.push('Section')
  if (ea.faculty && ea.faculty !== 'TBA' && eb.faculty && eb.faculty !== 'TBA' && ea.faculty === eb.faculty)
    types.push('Faculty')
  return types
}

export function buildConflictMap(events) {
  const map = new Map()
  for (let i = 0; i < events.length; i++) {
    for (let j = i + 1; j < events.length; j++) {
      const ea = events[i], eb = events[j]
      if (ea.day !== eb.day) continue
      const ra = parsePeriodRange(ea.period), rb = parsePeriodRange(eb.period)
      if (!ra || !rb || !timeOverlaps(ra, rb)) continue
      if (areMergePartners(ea, eb)) continue
      const types = getConflictTypes(ea, eb)
      if (types.length === 0) continue
      const conflictLabel = types.join(' + ') + ' Conflict'
      const addEntry = (ev, peer) => {
        const id = getEventId(ev)
        if (!map.has(id)) map.set(id, { label: conflictLabel, peers: [] })
        const entry = map.get(id)
        const existingTypes = new Set(entry.label.replace(' Conflict', '').split(' + '))
        types.forEach(t => existingTypes.add(t))
        entry.label = [...existingTypes].join(' + ') + ' Conflict'
        if (!entry.peers.find(p => getEventId(p.event) === getEventId(peer)))
          entry.peers.push({ event: peer, conflictLabel })
      }
      addEntry(ea, eb); addEntry(eb, ea)
    }
  }
  return map
}

export function findConflicts(allEvents, { evId, day, startMin, endMin, room, faculty, program, year, block }) {
  const proposed  = { start: startMin, end: endMin }
  const results   = []

  for (const ev of allEvents) {
    const candidateId = getEventId(ev)
    if (candidateId === evId) continue
    if (ev.day !== day)      continue
    if (areMergePartners({ schedule_id: evId, program, year, block, room, day }, ev)) continue

    const r = parsePeriodRange(ev.period)
    if (!r || !timeOverlaps(proposed, r)) continue

    const types = []
    if (room    && room    !== 'TBA' && !isOnlineRoom(room) && ev.room === room)    types.push('Room')
    if (faculty && faculty !== 'TBA' && ev.faculty === faculty) types.push('Faculty')
    if (program && year !== undefined && block &&
        ev.program === program &&
        String(ev.year) === String(year) &&
        ev.block === block)                                      types.push('Section')
    if (types.length > 0) results.push({ ...ev, conflictLabel: types.join(' + ') + ' Conflict' })
  }
  return results
}

// ── Faculty preference helpers (part-time preferred days / hours) ─────────────
// Faculty docs carry preferredDays, preferredTimeStart and preferredTimeEnd
// (see PUT /faculty/preferences/{id}). These helpers are deliberately tolerant
// about the stored shape: days may be an array or a comma-separated string of
// full names / abbreviations, and times may be "HH:MM" (24h), "H:MM AM/PM",
// a bare hour, or a number.
const _DAY_KEYS = DAYS.map(d => d.slice(0, 3).toLowerCase())

function _dayKey(d) {
  if (d == null) return null
  const k = String(d).trim().slice(0, 3).toLowerCase()
  return _DAY_KEYS.includes(k) ? k : null
}

function _prefTimeToMinutes(v) {
  if (v == null || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? (v <= 24 ? v * 60 : v) : null
  const m = String(v).trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i)
  if (!m) return null
  let h = parseInt(m[1], 10)
  const min  = m[2] ? parseInt(m[2], 10) : 0
  const ampm = m[3]?.toLowerCase()
  if (ampm === 'pm' && h !== 12) h += 12
  if (ampm === 'am' && h === 12) h = 0
  if (h > 24 || min > 59) return null
  return h * 60 + min
}

/**
 * Normalises a faculty record's preference fields.
 * Returns null when the faculty has no usable preference on file (nothing to check).
 */
export function getFacultyPreference(fac) {
  if (!fac) return null
  const rawDays = Array.isArray(fac.preferredDays)
    ? fac.preferredDays
    : typeof fac.preferredDays === 'string' ? fac.preferredDays.split(/[,;/]+/) : []
  const dayKeys = new Set(rawDays.map(_dayKey).filter(Boolean))

  let start = _prefTimeToMinutes(fac.preferredTimeStart)
  let end   = _prefTimeToMinutes(fac.preferredTimeEnd)
  if (start != null && end != null && end <= start) { start = null; end = null } // bad data — ignore window

  const hasDays = dayKeys.size > 0
  const hasTime = start != null || end != null
  if (!hasDays && !hasTime) return null
  return {
    dayKeys,
    days: DAYS.filter(d => dayKeys.has(d.slice(0, 3).toLowerCase())),
    start, end, hasDays, hasTime,
  }
}

/**
 * Checks one session slot against a preference from getFacultyPreference().
 * Returns null when the slot is fine, otherwise
 * { dayOff, timeOff, day, start, end } describing what falls outside.
 */
export function checkPreferenceViolation(pref, day, startMin, endMin) {
  if (!pref) return null
  const dayOff = !!(pref.hasDays && day && !pref.dayKeys.has(String(day).slice(0, 3).toLowerCase()))
  const timeOff = !!(pref.hasTime && startMin != null && endMin != null &&
    ((pref.start != null && startMin < pref.start) || (pref.end != null && endMin > pref.end)))
  return dayOff || timeOff ? { dayOff, timeOff, day, start: startMin, end: endMin } : null
}

/** Human-readable summary, e.g. "Mon, Wed · 8:00 AM – 12:00 PM". */
export function formatPreferenceSummary(pref) {
  if (!pref) return ''
  const days = pref.hasDays ? pref.days.map(d => d.slice(0, 3)).join(', ') : 'Any day'
  let time = 'any time'
  if (pref.start != null && pref.end != null) time = `${minutesToTimeLabel(pref.start)} – ${minutesToTimeLabel(pref.end)}`
  else if (pref.start != null)                time = `from ${minutesToTimeLabel(pref.start)}`
  else if (pref.end != null)                  time = `until ${minutesToTimeLabel(pref.end)}`
  return `${days} · ${time}`
}

// ── Department scoping (implemented in src/utils/departments.js) ──────────────
export {
  HOME_DEPT, MINOR_ALLOW_HOME, isMinorCode, isHomeFaculty, isOtherDept,
  eligiblePool, eligiblePoolInfo,
} from '../../utils/departments'

const _SV_OTHER_PREFIXES = ["GEC", "MAT", "MATH", "NSTP", "PATHFIT", "PE"]
export function svIsOtherDept(courseCode = "") {
  const upper = courseCode.toUpperCase().trim()
  return _SV_OTHER_PREFIXES.some(p => upper.startsWith(p))
}