/**
 * exportScheduleToExcel.js
 *
 * Produces a styled .xlsx file matching the official Gordon College / CCS
 * schedule format (with letterhead, logos, schedule metadata, and a
 * "*** NOTHING FOLLOWS ***" footer row at the end of the list):
 *   Course Code | Course Description | Section | Session | Day | Start Time | End Time | Room | FACULTY
 */

import ExcelJS from 'exceljs'
import gcLogo  from '../assets/GClogo.png'
import cssLogo from '../assets/CSSlogo.png'
import { getCachedDepartment } from '../hooks/useDepartment'
import { mergeAndSortEvents, formatCourseCode, formatCourseTitle, formatSection } from './exportFacultyLoadToPDF'

// ── Palette ───────────────────────────────────────────────────────────────────
const HEADER_FILL  = '15803D'   // ASSIGNA forest/meadow green
const SUBHDR_FILL  = '0F5C2C'   // deeper green for FACULTY header
const BORDER_COLOR = 'BFBFBF'
const ALT_ROW_FILL = 'F3F8F4'   // soft mist green for alternating rows
const WHITE        = 'FFFFFFFF'

// ── Day metadata (abbreviation + sort order) ──────────────────────────────────
export const DAY_META = {
  Monday:    { abbr: 'M',  order: 0 },
  Tuesday:   { abbr: 'T',  order: 1 },
  Wednesday: { abbr: 'W',  order: 2 },
  Thursday:  { abbr: 'Th', order: 3 },
  Friday:    { abbr: 'F',  order: 4 },
  Saturday:  { abbr: 'S',  order: 5 },
  Sunday:    { abbr: 'Su', order: 6 },
}

// ── Time utilities ────────────────────────────────────────────────────────────
/** "7:00 AM" | "12:30PM" → minutes since midnight, or null on failure */
export function parseTime(str) {
  const m = (str || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (!m) return null
  let h = parseInt(m[1], 10)
  const min = parseInt(m[2], 10)
  const ap  = m[3].toUpperCase()
  if (ap === 'PM' && h !== 12) h += 12
  if (ap === 'AM' && h === 12) h  = 0
  return h * 60 + min
}

/** minutes since midnight → "7:00AM" */
export function formatTime(mins) {
  const h   = Math.floor(mins / 60)
  const m   = mins % 60
  const ap  = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')}${ap}`
}

function loadImageBase64(src) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined' || typeof document === 'undefined') {
      return reject(new Error('No DOM available'))
    }
    const img = new Image()
    img.crossOrigin = 'Anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        resolve(canvas.toDataURL('image/png'))
      } catch (err) {
        reject(err)
      }
    }
    img.onerror = reject
    img.src = src
  })
}

function inferTermFromSchedule(name = '', events = []) {
  let semester = ''
  let academicYear = ''
  const firstEv = events?.[0] || {}
  if (firstEv.semester) semester = firstEv.semester
  if (firstEv.academicYear || firstEv.academic_year) academicYear = firstEv.academicYear || firstEv.academic_year

  const str = String(name || '')
  if (!academicYear) {
    const ym = str.match(/(\d{4})\s*-\s*(\d{4})/)
    if (ym) academicYear = `${ym[1]}-${ym[2]}`
  }
  if (!semester) {
    if (/1st\s*sem|first\s*sem/i.test(str)) semester = '1st Semester'
    else if (/2nd\s*sem|second\s*sem/i.test(str)) semester = '2nd Semester'
    else if (/mid\s*-?\s*year|summer/i.test(str)) semester = 'Midyear'
  }
  return { semester, academicYear }
}

// ── Styling helpers ───────────────────────────────────────────────────────────
function thinBorder() {
  const side = { style: 'thin', color: { argb: 'FF' + BORDER_COLOR } }
  return { top: side, left: side, bottom: side, right: side }
}

function applyHeaderStyle(cell, bgArgb = 'FF' + HEADER_FILL) {
  cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } }
  cell.font      = { name: 'Arial', bold: true, size: 10, color: { argb: 'FFFFFFFF' } }
  cell.border    = thinBorder()
  cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }
}

function applyDataStyle(cell, rowIndex) {
  cell.fill      = { type: 'pattern', pattern: 'solid',
    fgColor: { argb: rowIndex % 2 === 0 ? 'FF' + ALT_ROW_FILL : WHITE } }
  cell.font      = { name: 'Arial', size: 10, color: { argb: 'FF0E2A20' } }
  cell.border    = thinBorder()
  cell.alignment = { vertical: 'middle', wrapText: false }
}

// ── Main export ───────────────────────────────────────────────────────────────
export function computeScheduleRows(events) {
  if (!events?.length) return []

  // Use the exact same merge logic as the frontend UI and faculty load PDF
  const merged = mergeAndSortEvents(events)

  // Map back to the fields expected by the excel export
  return merged.map(ev => {
    return {
      ...ev,
      section: formatSection(ev),
      courseCode: formatCourseCode(ev),
      description: formatCourseTitle(ev),
      session: ev.session || '',
    }
  })
}

/**
 * Builds the schedule .xlsx workbook and returns it as a blob instead of
 * downloading it. Used directly by the single-schedule export (via
 * exportScheduleToExcel below) and by the batch/zip export.
 *
 * @param {object[]} events  – raw schedule events from the Zustand store
 * @param {string}   name    – schedule name used for the returned file's name
 * @param {object}   meta    – optional { academicYear, semester }
 * @returns {Promise<{ blob: Blob, filename: string }|null>}
 */
export async function buildScheduleExcelBlob(events, name = 'schedule', meta = {}) {
  if (!events?.length) return null

  const afterDayMerge = computeScheduleRows(events)
  const inferred = inferTermFromSchedule(name, events)
  const academicYear = meta?.academicYear || inferred.academicYear || 'N/A'
  const semester = meta?.semester || inferred.semester || 'N/A'

  const rows = afterDayMerge.map(ev => {
    return [
      ev.courseCode || ev.subject || '',
      ev.description || '',
      ev.section || '',
      ev.session || '',
      ev.day || '',
      ev.startMin !== undefined && ev.startMin !== null && ev.startMin !== 0 ? formatTime(ev.startMin) : (ev.period?.split(' - ')[0] || ''),
      ev.endMin   !== undefined && ev.endMin !== null && ev.endMin !== 0 ? formatTime(ev.endMin)   : (ev.period?.split(' - ')[1] || ''),
      ev.room || 'TBA',
      ev.faculty || 'TBA',
    ]
  })

  const cachedDept = getCachedDepartment()
  const deptName = cachedDept?.name || 'College of Computer Studies'
  const deptCode = cachedDept?.displayCode || cachedDept?.code || 'CCS'

  const wb = new ExcelJS.Workbook()
  wb.creator = `ASSIGNA — Gordon College ${deptCode}`
  wb.created = new Date()

  const TABLE_HEADER_ROW = 10
  const ws = wb.addWorksheet('Schedule', {
    views: [{ state: 'frozen', ySplit: TABLE_HEADER_ROW }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })

  ws.columns = [
    { key: 'code',      width: 15 },
    { key: 'desc',      width: 40 },
    { key: 'section',   width: 18 },
    { key: 'session',   width: 14 },
    { key: 'day',       width: 11 },
    { key: 'start',     width: 13 },
    { key: 'end',       width: 13 },
    { key: 'room',      width: 12 },
    { key: 'faculty',   width: 30 },
  ]

  // ── Letterhead (Rows 1–6) matching PDF export ──────────────────────────
  const letterheadLines = [
    { text: 'City of Olongapo',                                         size: 11, bold: true,  height: 16 },
    { text: 'GORDON COLLEGE',                                           size: 14, bold: true,  height: 20 },
    { text: deptName,                                                   size: 11, bold: true,  height: 16 },
    { text: 'Olongapo City Sports Complex, East Tapinac, Olongapo City', size: 9,  bold: false, height: 14 },
    { text: 'Tel. No. (047) 224-2089 loc. 314',                         size: 9,  bold: false, height: 14 },
    { text: 'www.gordoncollege.edu.ph',                                 size: 9,  bold: false, height: 16, divider: true },
  ]

  letterheadLines.forEach((line, idx) => {
    const rowNum = idx + 1
    const r = ws.getRow(rowNum)
    r.getCell(1).value = line.text
    ws.mergeCells(rowNum, 1, rowNum, 9)
    r.height = line.height
    r.getCell(1).font = { name: 'Arial', size: line.size, bold: line.bold, color: { argb: 'FF0E2A20' } }
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
    if (line.divider) {
      for (let c = 1; c <= 9; c++) {
        r.getCell(c).border = { bottom: { style: 'medium', color: { argb: 'FF15803D' } } }
      }
    }
  })

  // Embed GC & department logos in the letterhead when running in browser
  try {
    const [leftBase64, rightBase64] = await Promise.all([
      loadImageBase64(gcLogo),
      loadImageBase64(cachedDept?.logoDataUrl || (cachedDept?.code === 'CCS' ? cssLogo : gcLogo)),
    ])
    const leftId  = wb.addImage({ base64: leftBase64,  extension: 'png' })
    const rightId = wb.addImage({ base64: rightBase64, extension: 'png' })
    ws.addImage(leftId,  { tl: { col: 0.35, row: 0.2 }, ext: { width: 76, height: 76 } })
    ws.addImage(rightId, { tl: { col: 8.15, row: 0.2 }, ext: { width: 76, height: 76 } })
  } catch {
    // Non-fatal if logos cannot be loaded
  }

  // Row 7: Title
  const titleRow = ws.getRow(7)
  titleRow.getCell(1).value = `CLASS SCHEDULE — ${name}`
  ws.mergeCells(7, 1, 7, 9)
  titleRow.height = 24
  titleRow.getCell(1).font = { name: 'Arial', size: 13, bold: true, color: { argb: 'FF0A2E1C' } }
  titleRow.getCell(1).alignment = { horizontal: 'center', vertical: 'Bottom' }

  // Row 8: Subtitle (Semester / Academic Year)
  const subRow = ws.getRow(8)
  subRow.getCell(1).value = `Semester: ${semester}   |   Academic Year: ${academicYear}`
  ws.mergeCells(8, 1, 8, 9)
  subRow.height = 18
  subRow.getCell(1).font = { name: 'Arial', size: 10, bold: false, color: { argb: 'FF4B7060' } }
  subRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }

  // Row 9: Blank spacer row
  ws.getRow(9).height = 8

  // Row 10: Table Header row
  const HEADERS = [
    'Course Code', 'Course Description', 'Section', 'Session',
    'Day', 'Start Time', 'End Time', 'Room', 'FACULTY',
  ]
  const headerRow = ws.getRow(TABLE_HEADER_ROW)
  headerRow.values = HEADERS
  headerRow.height = 24
  headerRow.eachCell((cell, col) => {
    applyHeaderStyle(cell, col === 9 ? 'FF' + SUBHDR_FILL : 'FF' + HEADER_FILL)
  })

  // Data rows
  rows.forEach((rowData, idx) => {
    const dataRow = ws.addRow(rowData)
    dataRow.height = 18
    dataRow.eachCell({ includeEmpty: true }, cell => applyDataStyle(cell, idx))

    // Course Code — bold
    const codeCell = dataRow.getCell(1)
    codeCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0E2A20' } }

    // Section — bold + centered
    const sectionCell = dataRow.getCell(3)
    sectionCell.font      = { name: 'Arial', size: 10, bold: true, color: { argb: 'FF0E2A20' } }
    sectionCell.alignment = { horizontal: 'center', vertical: 'middle' }

    // Session / Day / Start / End / Room — centered
    ;[4, 5, 6, 7, 8].forEach(col => {
      dataRow.getCell(col).alignment = { horizontal: 'center', vertical: 'middle' }
    })
  })

  // ── "*** NOTHING FOLLOWS ***" + Footer Notes at the end of the list ────────
  const nfRow = ws.addRow(['*** NOTHING FOLLOWS ***'])
  const nfRowNum = nfRow.number
  ws.mergeCells(nfRowNum, 1, nfRowNum, 9)
  nfRow.height = 20
  for (let c = 1; c <= 9; c++) {
    const cell = nfRow.getCell(c)
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F2EC' } }
    cell.border = thinBorder()
  }
  nfRow.getCell(1).font = { name: 'Arial', size: 9.5, bold: true, italic: true, color: { argb: 'FF15803D' } }
  nfRow.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }

  // Blank spacer
  const spacerAfter = ws.addRow([])
  spacerAfter.height = 6

  // Summary / Note rows at the bottom
  const noteRow1 = ws.addRow([
    `Summary: ${rows.length} merged class session${rows.length === 1 ? '' : 's'}   •   Exported on ${new Date().toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' })} via ASSIGNA`
  ])
  ws.mergeCells(noteRow1.number, 1, noteRow1.number, 9)
  noteRow1.height = 16
  noteRow1.getCell(1).font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF4B7060' } }
  noteRow1.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' }

  const noteRow2 = ws.addRow([
    'Note: Suffix "A" denotes Lecture and "L" denotes Laboratory. Schedule is subject to official verification by the Program Chair and Dean.'
  ])
  ws.mergeCells(noteRow2.number, 1, noteRow2.number, 9)
  noteRow2.height = 15
  noteRow2.getCell(1).font = { name: 'Arial', size: 8.5, italic: true, color: { argb: 'FF64748B' } }
  noteRow2.getCell(1).alignment = { horizontal: 'left', vertical: 'middle' }

  // Auto-filter on table header row
  ws.autoFilter = { from: `A${TABLE_HEADER_ROW}`, to: `I${TABLE_HEADER_ROW}` }

  // Return as a blob
  const buffer = await wb.xlsx.writeBuffer()
  const blob   = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })

  return { blob, filename: `${name}_export.xlsx` }
}

/**
 * Single-schedule export — builds the workbook and immediately downloads it.
 * Batch/zip export should call buildScheduleExcelBlob directly instead.
 */
export async function exportScheduleToExcel(events, name = 'schedule', meta = {}) {
  const built = await buildScheduleExcelBlob(events, name, meta)
  if (!built) return
  const { blob, filename } = built
  const url = URL.createObjectURL(blob)
  const a   = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
