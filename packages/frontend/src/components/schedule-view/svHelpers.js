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

// ── Reusable 6-shade color families (A lightest → D darkest, E/F cycle B/C) ──
//
// DESIGN PRINCIPLE
// ─────────────────
// The PROGRAM is identified by the card's background colour family.
// The BLOCK/SECTION is identified by two strong cues:
//   1. `accent`    — thick left-stripe colour + block-letter badge fill
//   2. `badgeText` — high-contrast text colour on the accent badge
//
const SHADE_FAMILIES = {
  purple: [
    { bg: '#E8E0FF', text: '#4C1D95', border: '#C4B5FD', accent: '#A78BFA', badgeText: '#fff' },
    { bg: '#DDD4FE', text: '#3730A3', border: '#A78BFA', accent: '#7C3AED', badgeText: '#fff' },
    { bg: '#D0C5FD', text: '#2E1065', border: '#8B5CF6', accent: '#5B21B6', badgeText: '#fff' },
    { bg: '#C4B5FD', text: '#1E1065', border: '#7C3AED', accent: '#3730A3', badgeText: '#fff' },
    { bg: '#DDD4FE', text: '#3730A3', border: '#A78BFA', accent: '#7C3AED', badgeText: '#fff' },
    { bg: '#D0C5FD', text: '#2E1065', border: '#8B5CF6', accent: '#5B21B6', badgeText: '#fff' },
  ],
  amber: [
    { bg: '#FEF0C3', text: '#92400E', border: '#FCD34D', accent: '#FBBF24', badgeText: '#78350F' },
    { bg: '#FDE68A', text: '#78350F', border: '#FBBF24', accent: '#F59E0B', badgeText: '#fff' },
    { bg: '#FDD87A', text: '#6D2503', border: '#F59E0B', accent: '#D97706', badgeText: '#fff' },
    { bg: '#FCC84A', text: '#451A03', border: '#D97706', accent: '#92400E', badgeText: '#fff' },
    { bg: '#FDE68A', text: '#78350F', border: '#FBBF24', accent: '#F59E0B', badgeText: '#fff' },
    { bg: '#FDD87A', text: '#6D2503', border: '#F59E0B', accent: '#D97706', badgeText: '#fff' },
  ],
  emerald: [
    { bg: '#D1FAE5', text: '#065F46', border: '#6EE7B7', accent: '#34D399', badgeText: '#064E3B' },
    { bg: '#A7F3D0', text: '#065F46', border: '#34D399', accent: '#10B981', badgeText: '#fff' },
    { bg: '#86EFAC', text: '#064E3B', border: '#10B981', accent: '#059669', badgeText: '#fff' },
    { bg: '#6EE7B7', text: '#022C22', border: '#059669', accent: '#047857', badgeText: '#fff' },
    { bg: '#A7F3D0', text: '#065F46', border: '#34D399', accent: '#10B981', badgeText: '#fff' },
    { bg: '#86EFAC', text: '#064E3B', border: '#10B981', accent: '#059669', badgeText: '#fff' },
  ],
  pink: [
    { bg: '#FCE7F3', text: '#9D174D', border: '#F9A8D4', accent: '#F472B6', badgeText: '#831843' },
    { bg: '#FBCFE8', text: '#831843', border: '#F472B6', accent: '#EC4899', badgeText: '#fff' },
    { bg: '#F9A8D4', text: '#701A75', border: '#EC4899', accent: '#DB2777', badgeText: '#fff' },
    { bg: '#F472B6', text: '#500724', border: '#DB2777', accent: '#9D174D', badgeText: '#fff' },
    { bg: '#FBCFE8', text: '#831843', border: '#F472B6', accent: '#EC4899', badgeText: '#fff' },
    { bg: '#F9A8D4', text: '#701A75', border: '#EC4899', accent: '#DB2777', badgeText: '#fff' },
  ],
  orange: [
    { bg: '#FFEDD5', text: '#9A3412', border: '#FDBA74', accent: '#FB923C', badgeText: '#7C2D12' },
    { bg: '#FED7AA', text: '#7C2D12', border: '#FB923C', accent: '#F97316', badgeText: '#fff' },
    { bg: '#FDBA74', text: '#7C2D12', border: '#F97316', accent: '#EA580C', badgeText: '#fff' },
    { bg: '#FB923C', text: '#431407', border: '#EA580C', accent: '#9A3412', badgeText: '#fff' },
    { bg: '#FED7AA', text: '#7C2D12', border: '#FB923C', accent: '#F97316', badgeText: '#fff' },
    { bg: '#FDBA74', text: '#7C2D12', border: '#F97316', accent: '#EA580C', badgeText: '#fff' },
  ],
  green: [
    { bg: '#DCFCE7', text: '#166534', border: '#86EFAC', accent: '#4ADE80', badgeText: '#14532D' },
    { bg: '#BBF7D0', text: '#166534', border: '#4ADE80', accent: '#22C55E', badgeText: '#fff' },
    { bg: '#86EFAC', text: '#14532D', border: '#22C55E', accent: '#16A34A', badgeText: '#fff' },
    { bg: '#4ADE80', text: '#052E16', border: '#16A34A', accent: '#15803D', badgeText: '#fff' },
    { bg: '#BBF7D0', text: '#166534', border: '#4ADE80', accent: '#22C55E', badgeText: '#fff' },
    { bg: '#86EFAC', text: '#14532D', border: '#22C55E', accent: '#16A34A', badgeText: '#fff' },
  ],
  blue: [
    { bg: '#DBEAFE', text: '#1E40AF', border: '#93C5FD', accent: '#60A5FA', badgeText: '#1E3A8A' },
    { bg: '#BFDBFE', text: '#1E3A8A', border: '#60A5FA', accent: '#3B82F6', badgeText: '#fff' },
    { bg: '#93C5FD', text: '#1E3A8A', border: '#3B82F6', accent: '#2563EB', badgeText: '#fff' },
    { bg: '#60A5FA', text: '#1E3A8A', border: '#2563EB', accent: '#1D4ED8', badgeText: '#fff' },
    { bg: '#BFDBFE', text: '#1E3A8A', border: '#60A5FA', accent: '#3B82F6', badgeText: '#fff' },
    { bg: '#93C5FD', text: '#1E3A8A', border: '#3B82F6', accent: '#2563EB', badgeText: '#fff' },
  ],
  sky: [
    { bg: '#E0F2FE', text: '#0369A1', border: '#7DD3FC', accent: '#38BDF8', badgeText: '#075985' },
    { bg: '#BAE6FD', text: '#075985', border: '#38BDF8', accent: '#0EA5E9', badgeText: '#fff' },
    { bg: '#7DD3FC', text: '#075985', border: '#0EA5E9', accent: '#0284C7', badgeText: '#fff' },
    { bg: '#38BDF8', text: '#0C4A6E', border: '#0284C7', accent: '#0369A1', badgeText: '#fff' },
    { bg: '#BAE6FD', text: '#075985', border: '#38BDF8', accent: '#0EA5E9', badgeText: '#fff' },
    { bg: '#7DD3FC', text: '#075985', border: '#0EA5E9', accent: '#0284C7', badgeText: '#fff' },
  ],
  teal: [
    { bg: '#CCFBF1', text: '#0F766E', border: '#5EEAD4', accent: '#2DD4BF', badgeText: '#134E4A' },
    { bg: '#99F6E4', text: '#0F766E', border: '#2DD4BF', accent: '#14B8A6', badgeText: '#fff' },
    { bg: '#5EEAD4', text: '#0D6C65', border: '#14B8A6', accent: '#0D9488', badgeText: '#fff' },
    { bg: '#2DD4BF', text: '#134E4A', border: '#0D9488', accent: '#0F766E', badgeText: '#fff' },
    { bg: '#99F6E4', text: '#0F766E', border: '#2DD4BF', accent: '#14B8A6', badgeText: '#fff' },
    { bg: '#5EEAD4', text: '#0D6C65', border: '#14B8A6', accent: '#0D9488', badgeText: '#fff' },
  ],
  indigo: [
    { bg: '#E0E7FF', text: '#3730A3', border: '#A5B4FC', accent: '#818CF8', badgeText: '#312E81' },
    { bg: '#C7D2FE', text: '#312E81', border: '#818CF8', accent: '#6366F1', badgeText: '#fff' },
    { bg: '#A5B4FC', text: '#312E81', border: '#6366F1', accent: '#4F46E5', badgeText: '#fff' },
    { bg: '#818CF8', text: '#1E1B4B', border: '#4F46E5', accent: '#4338CA', badgeText: '#fff' },
    { bg: '#C7D2FE', text: '#312E81', border: '#818CF8', accent: '#6366F1', badgeText: '#fff' },
    { bg: '#A5B4FC', text: '#312E81', border: '#6366F1', accent: '#4F46E5', badgeText: '#fff' },
  ],
  rose: [
    { bg: '#FFE4E6', text: '#9F1239', border: '#FDA4AF', accent: '#FB7185', badgeText: '#881337' },
    { bg: '#FECDD3', text: '#881337', border: '#FB7185', accent: '#F43F5E', badgeText: '#fff' },
    { bg: '#FDA4AF', text: '#881337', border: '#F43F5E', accent: '#E11D48', badgeText: '#fff' },
    { bg: '#FB7185', text: '#4C0519', border: '#E11D48', accent: '#BE123C', badgeText: '#fff' },
    { bg: '#FECDD3', text: '#881337', border: '#FB7185', accent: '#F43F5E', badgeText: '#fff' },
    { bg: '#FDA4AF', text: '#881337', border: '#F43F5E', accent: '#E11D48', badgeText: '#fff' },
  ],
}

const SHADE_FAMILY_LIST = Object.values(SHADE_FAMILIES)

// Curated assignments so programs within each Gordon College department
// always have visually distinct, non-colliding color families.
export const PROGRAM_SHADE_PALETTE = {
  // CCS
  BSCS:        SHADE_FAMILIES.purple,
  BSIT:        SHADE_FAMILIES.amber,
  'BSEMC-DAT': SHADE_FAMILIES.sky,
  'BSEMC-GD':  SHADE_FAMILIES.teal,
  // CAHS
  BSN:         SHADE_FAMILIES.emerald,
  BSM:         SHADE_FAMILIES.pink,
  // CBA
  BSA:         SHADE_FAMILIES.blue,
  BSCA:        SHADE_FAMILIES.indigo,
  'BSBA-FM':   SHADE_FAMILIES.amber,
  'BSBA-HRM':  SHADE_FAMILIES.pink,
  'BSBA-MM':   SHADE_FAMILIES.orange,
  BSBA:        SHADE_FAMILIES.green,
  // CEAS
  BEED:        SHADE_FAMILIES.emerald,
  'BSED-ENG':  SHADE_FAMILIES.purple,
  'BSED-FIL':  SHADE_FAMILIES.rose,
  'BSED-MATH': SHADE_FAMILIES.blue,
  'BSED-SCI':  SHADE_FAMILIES.teal,
  // CHTM
  BSHM:        SHADE_FAMILIES.orange,
  BSTM:        SHADE_FAMILIES.sky,
  // Legacy / Other
  BSIE:        SHADE_FAMILIES.emerald,
  BSECE:       SHADE_FAMILIES.pink,
  BSIS:        SHADE_FAMILIES.orange,
}

// Base program colors (derived from shade 1 for crisp contrast)
export const PROGRAM_COLORS = Object.fromEntries(
  Object.entries(PROGRAM_SHADE_PALETTE).map(([k, pal]) => [
    k,
    { bg: pal[0].bg, text: pal[0].text, border: pal[0].border, accent: pal[1].accent, badgeText: pal[1].badgeText },
  ])
)

function hashProgramCode(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function getPaletteForProgram(program) {
  const key = (program || '').toString().trim().toUpperCase()
  if (!key) return SHADE_FAMILIES.emerald
  if (PROGRAM_SHADE_PALETTE[key]) return PROGRAM_SHADE_PALETTE[key]
  // Deterministic fallback so any custom program in any college gets a full 6-shade palette
  return SHADE_FAMILY_LIST[hashProgramCode(key) % SHADE_FAMILY_LIST.length]
}

/**
 * Returns the color palette entry for a specific program + block combination.
 * Block 'A' → shade 0 (lightest), 'B' → shade 1, etc., cycling if > 6 blocks.
 * Works automatically for every program in any department (curated or custom).
 */
export function sectionColor(program, block) {
  const palette = getPaletteForProgram(program)
  const letter  = (block || 'A').toString().toUpperCase()
  const idx     = Math.max(0, letter.charCodeAt(0) - 65) % palette.length
  return palette[idx]
}

export function programColor(program) {
  const key = (program || '').toString().trim().toUpperCase()
  if (PROGRAM_COLORS[key]) return PROGRAM_COLORS[key]
  const pal = getPaletteForProgram(key)
  return { bg: pal[0].bg, text: pal[0].text, border: pal[0].border, accent: pal[1].accent, badgeText: pal[1].badgeText }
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

  // Optional per-day time windows: { mon: { start, end }, sat: { start, end }, ... }
  const dayWindows = {}
  if (fac.preferredDayTimes && typeof fac.preferredDayTimes === 'object') {
    for (const [dName, bounds] of Object.entries(fac.preferredDayTimes)) {
      if (!bounds || typeof bounds !== 'object') continue
      const dk = _dayKey(dName)
      if (!dk) continue
      const ds = _prefTimeToMinutes(bounds.start)
      const de = _prefTimeToMinutes(bounds.end)
      if (ds != null && de != null && de > ds) {
        dayWindows[dk] = { start: ds, end: de }
      }
    }
  }

  const hasDays = dayKeys.size > 0
  const hasDayTimes = Object.keys(dayWindows).length > 0
  const hasTime = start != null || end != null || hasDayTimes
  if (!hasDays && !hasTime) return null
  return {
    dayKeys,
    days: DAYS.filter(d => dayKeys.has(d.slice(0, 3).toLowerCase())),
    start, end, dayWindows, hasDays, hasTime, hasDayTimes,
  }
}

/**
 * Checks one session slot against a preference from getFacultyPreference().
 * Returns null when the slot is fine, otherwise
 * { dayOff, timeOff, day, start, end } describing what falls outside.
 */
export function checkPreferenceViolation(pref, day, startMin, endMin) {
  if (!pref) return null
  const dk = day ? String(day).slice(0, 3).toLowerCase() : ''
  const dayOff = !!(pref.hasDays && dk && !pref.dayKeys.has(dk))
  const win = (dk && pref.dayWindows?.[dk]) || { start: pref.start, end: pref.end }
  const timeOff = !!(pref.hasTime && startMin != null && endMin != null &&
    ((win.start != null && startMin < win.start) || (win.end != null && endMin > win.end)))
  return dayOff || timeOff ? { dayOff, timeOff, day, start: startMin, end: endMin } : null
}

/** Human-readable summary, e.g. "Mon (5:00 PM – 9:00 PM), Sat (7:00 AM – 3:00 PM)". */
export function formatPreferenceSummary(pref) {
  if (!pref) return ''
  if (pref.hasDayTimes && pref.days.length > 0) {
    const parts = pref.days.map(d => {
      const dk = d.slice(0, 3).toLowerCase()
      const w = pref.dayWindows?.[dk]
      if (w) return `${d.slice(0, 3)} ${minutesToTimeLabel(w.start)}–${minutesToTimeLabel(w.end)}`
      return d.slice(0, 3)
    })
    return parts.join(', ')
  }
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

// ── Join back-to-back halves of ONE requirement into a single event ───────────
// A 3-hr class held as 4:00-5:30 + 5:30-7:00 (same section, course, session,
// day, room and faculty) is one block to students. Older schedules, and any
// path that never tagged the halves as one requirement, still contain them as
// two cards. Only EXACTLY touching halves join. A gap, a different room, a
// different faculty or a different day all stay separate. The first half keeps
// its schedule_id, so -A/-B block partners still line up (both get joined the
// same way and keep identical periods).
export function joinAdjacentHalves(events) {
  if (!Array.isArray(events) || events.length < 2) return events
  const groups = new Map()
  events.forEach((ev, idx) => {
    if (!ev || ev._isOtherProgram) return
    const rng = parsePeriodRange(ev.period)
    const day = String(ev.day || '').trim()
    if (!rng || !day || rng.duration <= 0) return
    const key = [
      ev.program, ev.year, ev.block, ev.courseCode || ev.baseCourseCode,
      ev.session || 'Lecture', day, ev.room, ev.faculty,
    ].map(v => String(v ?? '').trim().toLowerCase()).join('|')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ idx, start: rng.start, end: rng.end })
  })

  const drop = new Set()
  const replace = new Map()
  for (const list of groups.values()) {
    if (list.length < 2) continue
    list.sort((a, b) => a.start - b.start)
    let run = [list[0]]
    const flush = () => {
      if (run.length > 1) {
        const first = events[run[0].idx]
        const start = run[0].start
        const end = run[run.length - 1].end
        const merged = {
          ...first,
          period: `${minutesToTimeLabel(start)} - ${minutesToTimeLabel(end)}`,
          manualLocked: run.some(r => Boolean(events[r.idx].manualLocked)) || first.manualLocked,
        }
        if (run.every(r => Number.isFinite(Number(events[r.idx].units)))) {
          merged.units = run.reduce((t, r) => t + Number(events[r.idx].units), 0)
        }
        if (run.every(r => Number.isFinite(Number(events[r.idx]._duration)))) {
          merged._duration = run.reduce((t, r) => t + Number(events[r.idx]._duration), 0)
        }
        replace.set(run[0].idx, merged)
        run.slice(1).forEach(r => drop.add(r.idx))
      }
    }
    for (let i = 1; i < list.length; i++) {
      if (list[i].start === run[run.length - 1].end) run.push(list[i])
      else { flush(); run = [list[i]] }
    }
    flush()
  }
  if (!replace.size) return events
  return events.flatMap((ev, idx) => (drop.has(idx) ? [] : [replace.get(idx) || ev]))
}