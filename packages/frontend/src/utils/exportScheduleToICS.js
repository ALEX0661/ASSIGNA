/**
 * exportScheduleToICS.js
 *
 * Exports schedule events as an .ics file for import into a personal
 * calendar (Google Calendar, Outlook, Apple Calendar, etc.).
 *
 * Each schedule event becomes one recurring VEVENT per day: it's anchored to
 * the next occurrence of its day-of-week and repeats weekly (RRULE) for a
 * configurable number of weeks — approximating a semester.
 *
 * Usage:
 *   await exportScheduleToICS(events, 'My Schedule')
 *   await exportScheduleToICS(events, 'My Schedule', { weeks: 18, startDate: new Date('2026-08-10') })
 */

import { splitDayTokens } from './exportFacultyLoadToPDF'

const DAY_TO_ICS = {
  Sunday: 'SU', Monday: 'MO', Tuesday: 'TU', Wednesday: 'WE',
  Thursday: 'TH', Friday: 'FR', Saturday: 'SA',
}
const DAY_INDEX = {
  Sunday: 0, Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Friday: 5, Saturday: 6,
}

// Accepts full names and common abbreviations so a token like "Mon", "Th" or
// "M" doesn't get silently dropped. Keys are lowercase.
const DAY_ALIASES = {
  su: 'Sunday', sun: 'Sunday', sunday: 'Sunday',
  m: 'Monday', mon: 'Monday', monday: 'Monday',
  t: 'Tuesday', tu: 'Tuesday', tue: 'Tuesday', tues: 'Tuesday', tuesday: 'Tuesday',
  w: 'Wednesday', wed: 'Wednesday', wednesday: 'Wednesday',
  th: 'Thursday', thu: 'Thursday', thur: 'Thursday', thurs: 'Thursday', thursday: 'Thursday',
  f: 'Friday', fri: 'Friday', friday: 'Friday',
  s: 'Saturday', sa: 'Saturday', sat: 'Saturday', saturday: 'Saturday',
}

function normalizeDayName(token) {
  return DAY_ALIASES[String(token || '').trim().toLowerCase()] ?? null
}

function pad(n) { return String(n).padStart(2, '0') }

function fmtDateLocal(d) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`
}
function fmtDateTimeLocal(d) {
  return `${fmtDateLocal(d)}T${pad(d.getHours())}${pad(d.getMinutes())}00`
}
function fmtDateTimeUTC(d) {
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
}

/** "7:00 AM" | "1:30PM" → { h, m } in 24h, or null on failure */
function parseClock(str) {
  const m = (str || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m) return null
  let h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  const ap = m[3].toUpperCase()
  if (ap === 'PM' && h !== 12) h += 12
  if (ap === 'AM' && h === 12) h = 0
  return { h, m: min }
}

/** Next date (>= from, inclusive) that falls on the given weekday name. */
function nextWeekday(from, dayName) {
  const target = DAY_INDEX[dayName]
  if (target === undefined) return new Date(from)
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const diff = (target - d.getDay() + 7) % 7
  d.setDate(d.getDate() + diff)
  return d
}

function escapeText(str = '') {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

const encoder = new TextEncoder()

/**
 * Fold lines longer than 75 octets per RFC 5545.
 * Counts UTF-8 bytes (not characters) so "·" and "—" don't overflow, and
 * never splits in the middle of a multi-byte character.
 */
function foldLine(line) {
  if (encoder.encode(line).length <= 75) return line

  const chunks = []
  let current = ''
  let bytes = 0
  let limit = 75 // first line: 75 octets; continuation lines: 74 + leading space

  for (const ch of line) {
    const size = encoder.encode(ch).length
    if (bytes + size > limit) {
      chunks.push(current)
      current = ''
      bytes = 0
      limit = 74
    }
    current += ch
    bytes += size
  }
  if (current) chunks.push(current)

  return chunks.map((c, i) => (i === 0 ? c : ' ' + c)).join('\r\n')
}

/**
 * Builds the .ics calendar body and returns it as a blob instead of
 * downloading it. Used directly by the single-schedule export (via
 * exportScheduleToICS below) and by the batch/zip export.
 *
 * @param {object[]} events  – flat schedule events (day, period, courseCode, title, room, faculty, program, year, block, session)
 * @param {string}   name    – used as the returned file's name
 * @param {object}   [opts]
 * @param {Date}     [opts.startDate] – anchor date; defaults to today
 * @param {number}   [opts.weeks]     – weeks to repeat; defaults to 15 (~1 semester)
 * @returns {Promise<{ blob: Blob, filename: string }|null>}
 */
export async function buildScheduleICSBlob(events, name = 'schedule', opts = {}) {
  if (!events?.length) return null

  const startDate = opts.startDate ?? new Date()
  const weeks     = opts.weeks ?? 15
  const dtstamp   = fmtDateTimeUTC(new Date())

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Schedule System//Export//EN',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${escapeText(name)}`,
  ]

  events.forEach((ev, idx) => {
    if (!ev.day) return

    // Time range, tolerant of "-", en dash, em dash and missing spaces
    const [rawStart = '', rawEnd = ''] = (ev.period || '').split(/\s*[-–—]\s*/)
    const startClock = parseClock(rawStart)
    const endClock   = parseClock(rawEnd)
    if (!startClock || !endClock) return // skip malformed rows (e.g. no period set yet)

    const section = [ev.program, ev.year, ev.block].filter(Boolean).join('')
    const summary = [ev.courseCode, section].filter(Boolean).join(' · ') || 'Class'

    const descParts = []
    if (ev.title)                           descParts.push(ev.title)
    if (ev.faculty && ev.faculty !== 'TBA') descParts.push(`Faculty: ${ev.faculty}`)
    if (ev.session)                         descParts.push(ev.session)

    const room = ev.room && ev.room !== 'TBA' ? ev.room : ''
    const uidBase = ev.schedule_id ?? `${ev.courseCode}-${section}-${idx}`

    // De-dupe in case the same day shows up twice in one row (e.g. "MWM")
    const seen = new Set()

    splitDayTokens(ev.day).forEach(token => {
      const dayName = normalizeDayName(token)
      if (!dayName || !DAY_TO_ICS[dayName] || seen.has(dayName)) return
      seen.add(dayName)

      const eventDate = nextWeekday(startDate, dayName)
      const dtStart = new Date(eventDate); dtStart.setHours(startClock.h, startClock.m, 0, 0)
      const dtEnd   = new Date(eventDate); dtEnd.setHours(endClock.h,   endClock.m,   0, 0)
      if (dtEnd <= dtStart) return // end before/equal start → bad data

      // One UID per day so multi-day classes (MWF) stay separate events
      const uid = `${uidBase}-${dayName}@schedule-export`

      lines.push(
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART:${fmtDateTimeLocal(dtStart)}`,
        `DTEND:${fmtDateTimeLocal(dtEnd)}`,
        `RRULE:FREQ=WEEKLY;COUNT=${weeks};BYDAY=${DAY_TO_ICS[dayName]}`,
        `SUMMARY:${escapeText(summary)}`,
        room ? `LOCATION:${escapeText(room)}` : null,
        descParts.length ? `DESCRIPTION:${escapeText(descParts.join(' — '))}` : null,
        'END:VEVENT',
      )
    })
  })

  lines.push('END:VCALENDAR')

  // Trailing CRLF after END:VCALENDAR — some strict parsers require it
  const icsBody = lines.filter(Boolean).map(foldLine).join('\r\n') + '\r\n'
  const blob = new Blob([icsBody], { type: 'text/calendar;charset=utf-8' })

  return { blob, filename: `${name}.ics` }
}

/**
 * Single-schedule export — builds the .ics file and immediately downloads it.
 * Batch/zip export should call buildScheduleICSBlob directly instead.
 */
export async function exportScheduleToICS(events, name = 'schedule', opts = {}) {
  const built = await buildScheduleICSBlob(events, name, opts)
  if (!built) return
  const { blob, filename } = built
  const url = URL.createObjectURL(blob)
  const a   = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}