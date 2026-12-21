// src/utils/departments.js
// ─────────────────────────────────────────────────────────────────────────────
// Single source of truth (frontend) for department scoping.
//   • Auto-assign only ever uses HOME_DEPT faculty (enforced in the backend).
//   • Other-department faculty are manual-assign only.
//   • Blank / missing Department counts as the home department.
// Keep MINOR_PREFIXES in sync with app/core/departments.py.
// ─────────────────────────────────────────────────────────────────────────────

export const HOME_DEPT = 'CCS'   // later: derive from the logged-in user's department

// If the dean ever needs home-department instructors on minors in the session
// modal, flip this to true (everyone is then listed for minors).
export const MINOR_ALLOW_HOME = false

export const DEFAULT_MINOR_PREFIXES = ['GEC', 'GE', 'MAT', 'PE', 'PATHFIT', 'NSTP']

export function normalizeMinorPrefixes(raw) {
  if (!Array.isArray(raw)) return [...DEFAULT_MINOR_PREFIXES]
  const out = []
  const seen = new Set()
  for (const item of raw) {
    const code = String(item || '').replace(/\s+/g, '').trim().toUpperCase()
    if (code && !seen.has(code)) {
      seen.add(code)
      out.push(code)
    }
  }
  return out
}

const resolvePrefixes = (prefixesOrDept) => {
  if (Array.isArray(prefixesOrDept)) return normalizeMinorPrefixes(prefixesOrDept)
  if (prefixesOrDept && Array.isArray(prefixesOrDept.minorPrefixes)) {
    return normalizeMinorPrefixes(prefixesOrDept.minorPrefixes)
  }
  return DEFAULT_MINOR_PREFIXES
}

const normDept = v => String(v || '').replace(/\s+/g, ' ').trim().toUpperCase()

export const isMinorCode = (code, prefixesOrDept = DEFAULT_MINOR_PREFIXES) => {
  const list = resolvePrefixes(prefixesOrDept)
  if (!list.length) return false
  const upper = String(code || '').trim().toUpperCase()
  return list.some(p => upper.startsWith(p))
}

export const isHomeFaculty = (f, home = HOME_DEPT) => {
  const d = normDept(f?.Department)
  return !d || d === normDept(home)
}

export const isOtherDept = (f, home = HOME_DEPT) => !isHomeFaculty(f, home)

/**
 * Which faculty the session modal should offer for a course.
 *   minor course -> other-department faculty only
 *   major course -> home-department faculty only
 * Safety net: if a minor has NO other-department faculty yet, list everyone so
 * the dean is never left with an empty picker (scope === 'fallback').
 */
export function eligiblePoolInfo(facultyList, courseCode, home = HOME_DEPT, minorPrefixes = DEFAULT_MINOR_PREFIXES) {
  const list = Array.isArray(facultyList) ? facultyList : []
  if (isMinorCode(courseCode, minorPrefixes)) {
    if (MINOR_ALLOW_HOME) return { pool: list, scope: 'all' }
    const other = list.filter(f => isOtherDept(f, home))
    return other.length
      ? { pool: other, scope: 'other-dept' }
      : { pool: list,  scope: 'fallback' }
  }
  return { pool: list.filter(f => isHomeFaculty(f, home)), scope: 'home' }
}

export const eligiblePool = (facultyList, courseCode, home = HOME_DEPT, minorPrefixes = DEFAULT_MINOR_PREFIXES) =>
  eligiblePoolInfo(facultyList, courseCode, home, minorPrefixes).pool
