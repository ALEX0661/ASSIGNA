import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import gcLogo  from '../assets/GClogo.png'
import cssLogo from '../assets/CSSlogo.png'
import { getCachedDepartment } from '../hooks/useDepartment'
import { getWorkloadRules, computeEffectiveMaxUnits, fmtWindowCompact } from './workloadRules'

function formatStatus(status) {
  if (!status) return 'N/A'
  return status === 'part-time' ? 'Part-time' : 'Full-time'
}

// Falls back to parsing the schedule name when the caller didn't pass
// explicit semester/academicYear fields. Handles a wide range of formats
// since the exact naming convention used when the schedule was created can
// vary: "2024-2025 1st Sem", "SY 2024-2025 First Semester",
// "1st Semester, AY 2024-2025", "2024-2025 Midyear", "2nd Sem 2024-2025", etc.
function extractScheduleInfo(name) {
  let semester = ''
  let academicYear = ''
  if (!name) return { semester, academicYear }
  const str = String(name)

  const yearMatch = str.match(/(\d{4})\s*-\s*(\d{4})/)
  if (yearMatch) academicYear = `${yearMatch[1]}-${yearMatch[2]}`

  if (/mid\s*-?\s*year/i.test(str)) {
    semester = 'Midyear'
    return { semester, academicYear }
  }

  // "1st sem" / "2nd semester" / "3rd sem"
  let mm = str.match(/(\d)(?:st|nd|rd|th)?\s*sem/i)
  if (mm) {
    const num = mm[1]
    const suffix = num === '1' ? 'st' : num === '2' ? 'nd' : num === '3' ? 'rd' : 'th'
    semester = `${num}${suffix}`
    return { semester, academicYear }
  }

  // "First Semester" / "Second Sem" / "Third Semester"
  const wordMap = { first: '1st', second: '2nd', third: '3rd' }
  mm = str.match(/\b(first|second|third)\b\s*sem/i)
  if (mm) {
    semester = wordMap[mm[1].toLowerCase()]
    return { semester, academicYear }
  }

  // bare "Sem 1" / "Semester 2"
  mm = str.match(/sem(?:ester)?\s*\.?\s*(\d)/i)
  if (mm) {
    const num = mm[1]
    const suffix = num === '1' ? 'st' : num === '2' ? 'nd' : num === '3' ? 'rd' : 'th'
    semester = `${num}${suffix}`
  }

  return { semester, academicYear }
}

/* ── Day-token handling ───────────────────────────────────────────────────
   Normalizes any day representation ("Monday", "mon", "M", "TTh", "T,Th")
   into the standard set of tokens: M, T, W, Th, F, Sat, Sun.               */
const DAY_MAP = {
  monday: 'M', mon: 'M', m: 'M',
  tuesday: 'T', tue: 'T', tues: 'T', t: 'T',
  wednesday: 'W', wed: 'W', w: 'W',
  thursday: 'Th', thu: 'Th', thur: 'Th', thurs: 'Th', th: 'Th',
  friday: 'F', fri: 'F', f: 'F',
  saturday: 'Sat', sat: 'Sat',
  sunday: 'Sun', sun: 'Sun',
}

function normalizeDayToken(tok) {
  return DAY_MAP[tok.toLowerCase()] || tok
}

export function splitDayTokens(dayStr) {
  if (!dayStr) return []
  const str = String(dayStr).trim()
  // Comma / slash separated full or short names ("Monday, Wednesday")
  if (/[,/]/.test(str)) {
    return str.split(/[,/]/).map(s => s.trim()).filter(Boolean).map(normalizeDayToken)
  }
  // Space separated ("M W F")
  if (/\s/.test(str) && str.length > 3) {
    return str.split(/\s+/).filter(Boolean).map(normalizeDayToken)
  }
  // Compact string like "MWF", "TTh", "MTWThF" — match "Th"/"Sat"/"Sun" BEFORE
  // single letters so "Th" is never split into "T" + "h".
  const tokens = str.match(/Th|Sat|Sun|M|T|W|F/gi) || []
  return tokens.map(normalizeDayToken)
}

function formatDays(dayStr) {
  const seen = new Set()
  const out = []
  splitDayTokens(dayStr).forEach(t => {
    if (!seen.has(t)) { seen.add(t); out.push(t) }
  })
  return out.join('')
}

/* ── Lecture / Laboratory helpers ─────────────────────────────────────── */
function isLab(session) {
  return String(session || '').toLowerCase().startsWith('lab')
}
function isLec(session) {
  return String(session || '').toLowerCase().startsWith('lec')
}

// ASSIGNA course codes carry an A (lecture) / L (laboratory) suffix, e.g.
export function formatCourseCode(ev) {
  const raw = (ev.courseCode || ev.course_code || ev.subject || ev.course || '').toString().trim()
  if (!raw) return ''
  // Do not append A/L suffixes to minor subjects
  if (/^(MAT|PE|NSTP|GEC)/i.test(raw)) return raw
  
  if (/[AL]$/i.test(raw)) return raw.toUpperCase()
  if (isLab(ev.session)) return `${raw}L`
  if (isLec(ev.session)) return `${raw}A`
  return raw
}

export function formatCourseTitle(ev) {
  const title = ev.courseTitle || ev.title || ev.course_title || ''
  if (isLab(ev.session)) return title ? `${title} (Lab)` : '(Lab)'
  if (isLec(ev.session)) return title ? `${title} (Lec)` : '(Lec)'
  return title
}

// "BSCS 4A" style program/year/block section label.
export function formatSection(ev) {
  const program = ev.program || ''
  const year = ev.year || ''
  const block = ev.block || ''
  const yb = `${year}${block}`.trim()
  return [program, yb].filter(Boolean).join(' ').trim() || 'N/A'
}

/* ── Time / unit calculation ──────────────────────────────────────────────
   Lecture: 1 unit  = 1 hour
   Laboratory: 1 unit = 3 hours  (so 1.5 hrs lab = 0.5 units)              */
function toMinutes(timeStr) {
  const m = (timeStr || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m) return 0
  let h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  const ap = m[3].toUpperCase()
  if (ap === 'PM' && h !== 12) h += 12
  if (ap === 'AM' && h === 12) h = 0
  return h * 60 + min
}

function getPeriodHours(periodStr) {
  if (!periodStr) return 0
  const parts = periodStr.split(' - ')
  if (parts.length !== 2) return 0
  const [startStr, endStr] = parts
  try {
    const start = toMinutes(startStr)
    const end = toMinutes(endStr)
    return Math.max(0, (end - start) / 60)
  } catch {
    return 0
  }
}

function getEventPeriodStr(ev) {
  return ev.timeSlot || ev.time || ev.period || ''
}

export function computeCorrectUnits(ev) {
  const hours = getPeriodHours(getEventPeriodStr(ev))
  const multiplier = Math.max(1, splitDayTokens(ev.day).length)
  // Lecture: 1 hour = 1 unit. Laboratory: 3 hours = 1 unit.
  return (isLab(ev.session) ? hours / 3 : hours) * multiplier
}

function minutesToTime(mins) {
  const h   = Math.floor(mins / 60)
  const m   = mins % 60
  const ap  = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`
}

export function mergeAndSortEvents(events) {
  // 1. explode into single days
  const flat = []
  events.forEach(ev => {
    const days = splitDayTokens(ev.day)
    if (days.length === 0) flat.push({ ...ev })
    else days.forEach(d => flat.push({ ...ev, day: d }))
  })

  // 2. map to start/end min
  const withTimes = flat.map(ev => {
    const period = getEventPeriodStr(ev)
    let startMin = 0, endMin = 0
    if (period) {
      const parts = period.split(' - ')
      if (parts.length === 2) {
        startMin = toMinutes(parts[0])
        endMin = toMinutes(parts[1])
      }
    }
    return { ...ev, startMin, endMin }
  })

  // 3. merge consecutive times
  const groups = new Map()
  withTimes.forEach(ev => {
    const key = [
      formatCourseCode(ev),
      formatSection(ev),
      ev.room || 'TBA',
      ev.session || '',
      ev.day
    ].join('|')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(ev)
  })

  const afterTimeMerge = []
  groups.forEach(group => {
    group.sort((a, b) => a.startMin - b.startMin)
    const merged = [{ ...group[0] }]
    for (let i = 1; i < group.length; i++) {
      const last = merged[merged.length - 1]
      const curr = group[i]
      if (last.endMin !== 0 && curr.startMin !== 0 && curr.startMin === last.endMin) {
        last.endMin = curr.endMin
      } else {
        merged.push({ ...curr })
      }
    }
    afterTimeMerge.push(...merged)
  })

  // 4. merge across days
  const timeGroups = new Map()
  afterTimeMerge.forEach(ev => {
    const key = [
      formatCourseCode(ev),
      formatSection(ev),
      ev.room || 'TBA',
      ev.session || '',
      ev.startMin,
      ev.endMin
    ].join('|')
    if (!timeGroups.has(key)) {
      timeGroups.set(key, { ...ev, _dayTokens: new Set([ev.day]) })
    } else {
      timeGroups.get(key)._dayTokens.add(ev.day)
    }
  })

  // 5. Build final rows and sort
  const dayOrder = { M: 1, T: 2, W: 3, Th: 4, F: 5, Sat: 6, Sun: 7 }
  const finalRows = [...timeGroups.values()].map(entry => {
    const sortedDays = Array.from(entry._dayTokens)
      .filter(Boolean)
      .sort((a, b) => (dayOrder[a] || 9) - (dayOrder[b] || 9))
    
    let timeSlot = getEventPeriodStr(entry)
    if (entry.startMin && entry.endMin) {
      const startStr = minutesToTime(entry.startMin)
      const endStr = minutesToTime(entry.endMin)
      timeSlot = `${startStr} - ${endStr}`
    }

    const { _dayTokens, startMin, endMin, ...rest } = entry
    return { ...rest, day: sortedDays.join(''), timeSlot, time: timeSlot, period: timeSlot, _startMin: startMin }
  })

  finalRows.sort((a, b) => {
    const dayA = splitDayTokens(a.day)[0]
    const dayB = splitDayTokens(b.day)[0]
    const ordA = dayOrder[dayA] || 9
    const ordB = dayOrder[dayB] || 9
    if (ordA !== ordB) return ordA - ordB
    
    return (a._startMin || 0) - (b._startMin || 0)
  })

  return finalRows
}

/* ── Logo → data URL, so jsPDF can embed it ─────────────────────────────── */
function getDataUrl(img) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  canvas.width = img.width
  canvas.height = img.height
  ctx.drawImage(img, 0, 0)
  return canvas.toDataURL('image/png')
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'Anonymous'
    img.onload = () => resolve(getDataUrl(img))
    img.onerror = reject
    img.src = src
  })
}

/* ── Load model (mirrors ScheduleSection.jsx / fdShared.jsx) ──────────────────
   Inlined on purpose so this util has no UI imports. Keep in sync with
   getEffectiveMaxUnits / sumDeload in fdShared.jsx.
   • Regular cap by prep count (24 / 21 / 18, part-time 15) minus deloading.
   • Excess = teaching units above that cap. Full-time only. Which classes carry
     it: fully outside 8 AM-5 PM first (latest first), then crossing, then inside.
   • Merged sections (same day/room/time/course) count their units once.        */
const FULL_DAY = { M: 'Monday', T: 'Tuesday', W: 'Wednesday', Th: 'Thursday', F: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }
const DAY_ORDER = ['M', 'T', 'W', 'Th', 'F', 'Sat', 'Sun']

const round2 = n => Math.round(n * 100) / 100
const fmtUnits = n => String(round2(n))
const fmtHours = n => (Math.round(n * 10) / 10).toFixed(1)

function capForPreps(status, preps) {
  return computeEffectiveMaxUnits(status, preps)
}
const sumDeloadUnits = items => (items || []).reduce((n, d) => n + Math.max(0, Number(d?.units) || 0), 0)

function rangeOf(ev) {
  const p = getEventPeriodStr(ev).split(' - ')
  if (p.length !== 2) return null
  const start = toMinutes(p[0]), end = toMinutes(p[1])
  return end > start ? { start, end } : null
}

// 0 = fully outside regular window, 1 = crosses boundary, 2 = fully inside (or unknown)
function windowRank(range) {
  if (!range) return 2
  const wl = getWorkloadRules()
  const regStart = wl.regularStart * 60
  const regEnd = wl.regularEnd * 60
  if (range.end <= regStart || range.start >= regEnd) return 0
  if (range.start < regStart || range.end > regEnd) return 1
  return 2
}

function prepKey(ev) {
  return String(ev.courseTitle || ev.title || ev.course_title || ev.courseCode || '')
    .trim().toLowerCase().replace(/\s+/g, ' ')
}

function buildLoadModel(mergedEvents, faculty) {
  const status   = faculty.status || faculty.Status || 'full-time'
  const partTime = status === 'part-time'

  const seen = new Set()
  const rows = mergedEvents.map(ev => {
    const room = (ev.room || '').trim()
    const ts   = getEventPeriodStr(ev).trim()
    const key  = room && room.toUpperCase() !== 'TBA' ? `${ev.day}|${room}|${ts}|${ev.courseCode || ''}` : null
    let counted = true
    if (key) { if (seen.has(key)) counted = false; else seen.add(key) }
    const days = Math.max(1, splitDayTokens(ev.day).length)
    return {
      ev, key, counted,
      units: counted ? computeCorrectUnits(ev) : 0,
      hours: counted ? getPeriodHours(ts) * days : 0,
      range: rangeOf(ev),
    }
  })

  const prepSet = new Set(mergedEvents.map(prepKey).filter(Boolean))
  const preps = prepSet.size || mergedEvents.length

  const deloadUnits  = sumDeloadUnits(faculty.deloading)
  const teachRegular = Math.max(0, capForPreps(status, preps) - deloadUnits)
  const totalUnits   = rows.reduce((n, r) => n + r.units, 0)
  const excessTarget = partTime ? 0 : round2(Math.max(0, totalUnits - teachRegular))

  // Hand the excess to classes in order: outside 8-5 first, latest first
  const take = new Array(rows.length).fill(0)
  const order = rows.map((_, i) => i).filter(i => rows[i].counted && rows[i].units > 0)
  order.sort((a, b) => {
    const ra = windowRank(rows[a].range), rb = windowRank(rows[b].range)
    if (ra !== rb) return ra - rb
    return (rows[b].range?.start ?? -1) - (rows[a].range?.start ?? -1)
  })
  let remaining = excessTarget
  for (const i of order) {
    if (remaining <= 1e-9) break
    take[i] = Math.min(rows[i].units, remaining)
    remaining -= take[i]
  }

  const fracByKey = new Map()
  const regularRows = [], excessRows = []
  const regular = { units: 0, hours: 0 }
  const excess  = { units: 0, hours: 0, inside: 0, outside: 0 }
  rows.forEach((r, i) => {
    let f = r.counted ? (r.units > 0 ? take[i] / r.units : 0) : (fracByKey.get(r.key) ?? 0)
    if (f < 1e-9) f = 0
    if (f > 1 - 1e-9) f = 1
    if (r.counted && r.key) fracByKey.set(r.key, f)
    if (f < 1) {
      const row = { ...r, units: r.units * (1 - f), hours: r.hours * (1 - f) }
      regularRows.push(row); regular.units += row.units; regular.hours += row.hours
    }
    if (f > 0) {
      const row = { ...r, units: r.units * f, hours: r.hours * f }
      excessRows.push(row); excess.units += row.units; excess.hours += row.hours
      if (windowRank(r.range) === 0) excess.outside += row.units; else excess.inside += row.units
    }
  })

  return { rows, regularRows, excessRows, regular, excess, preps, deloadUnits, partTime }
}

/* ── Text helpers for the info block ──────────────────────────────────────── */
// "9:00 AM - 10:00 AM" -> "9:00AM-10:00AM" (as on the printed form)
function compactTime(ev) {
  return getEventPeriodStr(ev).replace(/\s*-\s*/, '-').replace(/\s+(AM|PM)/gi, '$1')
}

const hhmm = mins => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`

// Earliest class start to latest class end for each day worked
function officialTimeText(rows) {
  const span = {}
  rows.forEach(r => {
    if (!r.range) return
    splitDayTokens(r.ev.day).forEach(d => {
      const c = span[d]
      span[d] = c ? { s: Math.min(c.s, r.range.start), e: Math.max(c.e, r.range.end) } : { s: r.range.start, e: r.range.end }
    })
  })
  return DAY_ORDER.filter(d => span[d]).map(d => `${FULL_DAY[d]}: ${hhmm(span[d].s)}-${hhmm(span[d].e)}`).join('; ')
}

// Accepts a string, or an array of strings / { day, start, end } objects
function consultationText(faculty) {
  const raw = faculty.consultationHours ?? faculty.consultation_hours ?? faculty.consultation
  if (!raw) return ''
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) {
    return raw.map(c => {
      if (typeof c === 'string') return c
      const d = FULL_DAY[normalizeDayToken(String(c?.day || ''))] || c?.day || ''
      return `${d}: ${c?.start || c?.from || ''}-${c?.end || c?.to || ''}`
    }).join('; ')
  }
  return ''
}

// Deloading rows are the designation / other assignments
function designationText(faculty) {
  const items = (faculty.deloading || [])
    .filter(d => d?.label || Number(d?.units) > 0)
    .map(d => `${d.label || 'Designation'}${Number(d.units) > 0 ? ` (${fmtUnits(Number(d.units))} units)` : ''}`)
  if (faculty.designation) items.unshift(String(faculty.designation))
  return items.join('; ')
}

/**
 * Builds the "Individual Faculty Load and Schedule" PDF and returns it as a
 * blob instead of downloading it. Used directly by the single-faculty export
 * (via exportFacultyLoadToPDF below) and by the batch/zip export, which needs
 * the raw bytes rather than a triggered download per faculty.
 *
 * @param {object[]} events        - this faculty member's schedule events
 * @param {object}   faculty       - faculty record (name, SexAtBirth, specializations, status, Educational_attainment, AcademicRank, Department)
 * @param {object}   scheduleMeta  - { name, academicYear, semester } — the real fields ASSIGNA tracks per saved schedule
 * @param {function} [computeUnits] - optional (event) => number override. When omitted, units are
 *                                     computed correctly in-house: 1 hr = 1 unit for Lecture,
 *                                     3 hrs = 1 unit for Laboratory.
 * @returns {Promise<{ blob: Blob, filename: string }|null>}
 */
export async function buildFacultyLoadPDFBlob(events, faculty, scheduleMeta = {}, computeUnits) {
  if (!faculty || !events?.length) return null
  const {
    name: scheduleName = '',
    academicYear: metaAY = '',
    semester: metaSem = '',
    // tolerate alternate key names different callers in the codebase might use
    ay: metaAY2 = '',
    year: metaAY3 = '',
    term: metaSem2 = '',
  } = scheduleMeta
  const rawAY = metaAY || metaAY2 || metaAY3 || ''
  const rawSem = metaSem || metaSem2 || ''
  const parsed = (!rawAY || !rawSem) ? extractScheduleInfo(scheduleName) : {}
  const semester = rawSem || parsed.semester || ''
  const academicYear = rawAY || parsed.academicYear || ''

  // Combine rows that share the same course/section/room/time but differ
  // only in which day of the week they occur on.
  const mergedEvents = mergeAndSortEvents(events)

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'letter' })
  const w = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const m = 12
  const model = buildLoadModel(mergedEvents, faculty)

  // ── Letterhead ────────────────────────────────────────────────────────
  const dept = getCachedDepartment()
  const deptName = dept?.name || 'College of Computer Studies'
  try {
    const deptLogo = dept?.logoDataUrl || (dept?.code === 'CCS' ? cssLogo : gcLogo)
    const [leftData, rightData] = await Promise.all([loadImage(gcLogo), loadImage(deptLogo)])
    doc.addImage(leftData, 'PNG', m, m, 28, 28)
    doc.addImage(rightData, 'PNG', w - m - 28, m, 28, 28)
  } catch (e) {
    console.warn('Logo load failed', e)
  }

  doc.setFont('helvetica', 'bold').setFontSize(12)
    .text('City of Olongapo', w / 2, m + 5, { align: 'center' })
    .setFont('helvetica', 'bold').setFontSize(14)
    .text('GORDON COLLEGE', w / 2, m + 12, { align: 'center' })
    .setFont('helvetica', 'bold').setFontSize(12)
    .text(deptName, w / 2, m + 18, { align: 'center' })
  doc.setFont('helvetica', 'normal').setFontSize(9)
    .text('Olongapo City Sports Complex, Donor St., East Tapinac, Olongapo City', w / 2, m + 24, { align: 'center' })
    .text('Tel. No. (047) 224-2089 loc. 314', w / 2, m + 28.5, { align: 'center' })
    .text('www.gordoncollege.edu.ph', w / 2, m + 33, { align: 'center' })
  doc.setDrawColor(0).setLineWidth(0.4).line(m, m + 37, w - m, m + 37)

  // ── Title ─────────────────────────────────────────────────────────────
  let y = m + 44
  doc.setFont('helvetica', 'bold').setFontSize(14)
    .text('INDIVIDUAL FACULTY LOAD AND SCHEDULE', w / 2, y, { align: 'center' })
  doc.setFont('helvetica', 'bold').setFontSize(10.5)
    .text(`Semester: ${semester || 'N/A'}, Academic Year: ${academicYear || 'N/A'}`, w / 2, y + 6, { align: 'center' })

  // ── Faculty info block (label column, bold value column) ──────────────
  y += 15
  const valueX = m + 62
  const rowH = 5.2
  const specField = faculty.FieldOfSpecialization || faculty.fieldOfSpecialization || faculty.Field_of_specialization || faculty.field_of_specialization || 'N/A'
  const leftRows = [
    ['Name of Professor/Instructor', faculty.name || 'N/A'],
    ['Field of Specialization',      specField],
    ['Educational Attainment',       faculty.Educational_attainment || 'N/A'],
    ['Academic Rank',                faculty.AcademicRank || 'N/A'],
    ['College/Department',           faculty.Department || 'N/A'],
  ]
  doc.setFontSize(9.5)
  leftRows.forEach(([label, value], i) => {
    doc.setFont('helvetica', 'normal').text(label, m, y + i * rowH)
    doc.setFont('helvetica', 'bold').text(String(value), valueX, y + i * rowH)
  })
  // Sex / Status sit on the right of the first two rows
  const rightLabelX = 140, rightValueX = 156
  ;[
    ['Sex',    faculty.SexAtBirth || faculty.Sex || 'N/A'],
    ['Status', formatStatus(faculty.status || faculty.Status)],
  ].forEach(([label, value], i) => {
    doc.setFont('helvetica', 'normal').text(label, rightLabelX, y + i * rowH)
    doc.setFont('helvetica', 'bold').text(String(value), rightValueX, y + i * rowH)
  })
  y += leftRows.length * rowH

  // Wrapped rows: designation, consultation hours, official time in/out
  const wrapW = w - m - valueX
  ;[
    ['Designation and Other Assignments', designationText(faculty)],
    ['Consultation Hours for Students',   consultationText(faculty)],
    ['Official Time In and Out',          officialTimeText(model.rows)],
  ].forEach(([label, value]) => {
    doc.setFont('helvetica', 'normal').setFontSize(9.5).text(label, m, y)
    doc.setFont('helvetica', 'bold').setFontSize(8.5)
    const lines = doc.splitTextToSize(value || '', wrapW)
    if (lines.length) doc.text(lines, valueX, y)
    y += Math.max(1, lines.length) * 4.2 + 1
  })
  y += 3

  // ── Tables ────────────────────────────────────────────────────────────
  const head = [['Course\nCode', 'Course Title', 'Section', 'Day', 'Time', 'Room', 'Units', 'Hours']]
  const toBody = r => [
    formatCourseCode(r.ev),
    formatCourseTitle(r.ev),
    formatSection(r.ev),
    formatDays(r.ev.day),
    compactTime(r.ev),
    r.ev.room || 'TBA',
    fmtUnits(r.units),
    fmtHours(r.hours),
  ]
  const totalFoot = tot => [[
    { content: 'Total', colSpan: 6, styles: { halign: 'right' } },
    fmtUnits(tot.units), fmtHours(tot.hours),
  ]]
  const tableOpts = {
    theme: 'grid',
    showFoot: 'lastPage',
    styles: {
      fontSize: 8, textColor: [0, 0, 0],
      cellPadding: { top: 1.5, right: 1.8, bottom: 1.5, left: 1.8 },
      lineColor: [0, 0, 0], lineWidth: 0.15, valign: 'middle',
    },
    tableWidth: w - 2 * m,
    margin: { left: m, right: m },
    headStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center', fontSize: 8.5 },
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center', fontSize: 8.5 },
    columnStyles: {
      0: { cellWidth: 19, halign: 'center' },   // Course Code
      1: { cellWidth: 'auto' },                 // Course Title
      2: { cellWidth: 26 },                     // Section
      3: { cellWidth: 13, halign: 'center' },   // Day
      4: { cellWidth: 33, halign: 'center' },   // Time
      5: { cellWidth: 12, halign: 'center' },   // Room
      6: { cellWidth: 12, halign: 'center' },   // Units
      7: { cellWidth: 13, halign: 'center' },   // Hours
    },
  }

  autoTable(doc, { ...tableOpts, head, body: model.regularRows.map(toBody), foot: totalFoot(model.regular), startY: y })
  y = doc.lastAutoTable.finalY + 6

  // Excess load is its own table, below the regular load
  if (model.excessRows.length) {
    if (y + 30 > pageH - m) { doc.addPage(); y = m }
    doc.setFont('helvetica', 'bold').setFontSize(10).text('EXCESS LOAD', m, y)
    autoTable(doc, { ...tableOpts, head, body: model.excessRows.map(toBody), foot: totalFoot(model.excess), startY: y + 2 })
    y = doc.lastAutoTable.finalY + 6
  }

  // ── Summary of academic load ──────────────────────────────────────────
  const designationHours = model.deloadUnits   // deloading counts 1 unit = 1 hour
  const regularTotalUnits = model.regular.units + model.deloadUnits
  const regularTotalHours = model.regular.hours + designationHours
  const lh = (u, h) => `${fmtUnits(u)} units/${fmtUnits(h)} hours`
  const summaryRows = [
    ['Designation/Assignments',        model.deloadUnits > 0 ? lh(model.deloadUnits, designationHours) : ''],
    ['Teaching Load',                  lh(model.regular.units, model.regular.hours)],
    ['TOTAL REGULAR LOAD',             lh(regularTotalUnits, regularTotalHours)],
    ['Excess Teaching Load',           lh(model.excess.units, model.excess.hours)],
    ['Total Number of Preparations',   String(model.preps)],
  ]
  const summaryH = 8 + summaryRows.length * 5 + (model.excess.units > 0 ? 4 : 0)
  if (y + summaryH + 32 > pageH - m) { doc.addPage(); y = m }

  doc.setFont('helvetica', 'bold').setFontSize(10).text('SUMMARY OF ACADEMIC LOAD', m, y)
  let sy = y + 6
  summaryRows.forEach(([label, value]) => {
    doc.setFont('helvetica', 'normal').setFontSize(9).text(label, m + 3, sy)
    doc.setFont('helvetica', 'bold').text(value, m + 62, sy)
    sy += 5
    if (label === 'Excess Teaching Load' && model.excess.units > 0) {
      // Where the excess sits relative to the regular working window
      const _wl = getWorkloadRules()
      const _winLbl = fmtWindowCompact(_wl.regularStart, _wl.regularEnd)
      doc.setFont('helvetica', 'normal').setFontSize(7.5)
        .text(`${fmtUnits(model.excess.outside)} units outside ${_winLbl}, ${fmtUnits(model.excess.inside)} units inside`, m + 62, sy - 1.2)
      sy += 3
    }
  })

  // Professor's signature, to the right of the summary
  const sigX = w - m - 38
  doc.setFont('helvetica', 'bold').setFontSize(10).text(faculty.name || '', sigX, y + 24, { align: 'center' })
  doc.setDrawColor(0).setLineWidth(0.2).line(sigX - 36, y + 25.5, sigX + 36, y + 25.5)
  doc.setFont('helvetica', 'normal').setFontSize(8).text('Signature of Professor/Instructor', sigX, y + 29.5, { align: 'center' })

  const safeSem  = (semester || 'schedule').toString().replace(/[^a-zA-Z0-9]+/g, '_')
  const safeAY   = (academicYear || '').toString().replace(/[^a-zA-Z0-9]+/g, '_')
  const safeName = (faculty.name || 'Faculty').replace(/[^a-zA-Z0-9\s-]/g, '').trim()
  const filename = `Faculty_Load_${safeName}_${safeSem}${safeAY ? `_${safeAY}` : ''}.pdf`

  return { blob: doc.output('blob'), filename }
}

/**
 * Single-faculty export — builds the PDF and immediately downloads it.
 * Batch/zip export should call buildFacultyLoadPDFBlob directly instead.
 */
export async function exportFacultyLoadToPDF(events, faculty, scheduleMeta = {}, computeUnits) {
  const built = await buildFacultyLoadPDFBlob(events, faculty, scheduleMeta, computeUnits)
  if (!built) return
  const { blob, filename } = built
  const url = URL.createObjectURL(blob)
  const a   = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}