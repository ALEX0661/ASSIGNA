/**
 * Maps verbose backend/frontend readiness check details into short,
 * user-friendly one-line summaries so detailed numbers and rule math can
 * sit inside interactive `ⓘ` info badges without cluttering the page.
 */

export function summarizeReadinessCheck(chk) {
  if (!chk) return ''
  const id = String(chk.id || '')
  const status = String(chk.status || 'pass')

  if (id === 'data_completeness') {
    return status === 'pass'
      ? 'Courses, faculty, and lecture rooms are loaded.'
      : 'Missing courses, faculty, or lecture rooms.'
  }
  if (id === 'lab_rooms_present') return 'Lab rooms available for lab courses.'
  if (id === 'lab_rooms_missing') return 'No lab rooms configured for lab courses.'

  if (id === 'lecture_capacity' || id === 'cap-lec') {
    if (status === 'fail') return 'Lecture hours needed exceed room capacity.'
    if (status === 'warn') return 'Lecture room capacity is getting tight.'
    return 'Comfortable lecture room capacity.'
  }

  if (id === 'lab_capacity' || id === 'cap-lab') {
    if (status === 'fail') return 'Lab hours needed exceed lab room capacity.'
    if (status === 'warn') return 'Lab room capacity is getting tight.'
    return 'Comfortable lab room capacity.'
  }

  if (id === 'nstp_slots' || id === 'gec_slots' || id === 'pe_placement') {
    if (status === 'fail') return 'Not enough valid slots under current policy.'
    if (status === 'warn') return 'Policy slot pool is getting tight.'
    return 'Enough policy slots available.'
  }

  if (id.startsWith('strict_lunch_')) {
    if (status === 'fail') return 'No valid start times avoid the lunch window.'
    if (status === 'warn') return 'Few start times clear the lunch window.'
    return 'Valid start times clear the lunch window.'
  }

  if (id.startsWith('strict_merge_')) {
    return status === 'warn'
      ? 'Tight slot pool for merged block pairs.'
      : 'Merged block pairs have room to fit.'
  }

  if (id === 'majors_pattern') {
    return status === 'fail'
      ? 'No active days available for major courses.'
      : 'Some major day templates use off days.'
  }

  if (id === 'section_overload') {
    return status === 'warn'
      ? 'Some sections may exceed the daily session limit.'
      : 'All sections fit within the daily session limit.'
  }

  if (id === 'faculty_coverage') {
    if (status === 'warn') {
      const m = String(chk.detail || '').match(/^(\d+)/)
      const count = m ? m[1] : null
      return count
        ? `${count} course(s) need broader faculty specialization coverage.`
        : 'Some courses have thin or no specialist coverage.'
    }
    return 'Major courses covered by qualified faculty.'
  }

  if (id === 'faculty_capacity') {
    if (status === 'fail') return 'Teaching demand exceeds total faculty unit capacity.'
    if (status === 'warn') return 'Approaching total faculty teaching unit capacity.'
    return 'Within total faculty teaching unit capacity.'
  }

  if (id === 'time1') {
    return status === 'pass'
      ? 'Operating days and hours look valid.'
      : 'Operating days or hours need review.'
  }
  if (id === 'room-overlap') return 'Approved queue hours subtracted from room capacity.'
  if (id === 'c1') {
    return status === 'pass' ? 'Program courses are loaded.' : 'No courses found for this term.'
  }
  if (id === 'data1') return 'Some courses are missing lecture/lab unit values.'
  if (id === 'policy_flexible') return 'Flexible placement rules let the solver adapt.'

  const raw = String(chk.detail || '').trim()
  if (raw.length <= 72) return raw
  return `${raw.slice(0, 69).trimEnd()}…`
}

export function summarizeRecommendation(rec) {
  const body = String(rec?.body || '').trim()
  if (!body) return { short: '', hasMore: false }
  if (body.length <= 95) return { short: body, hasMore: false }

  const firstSentence = body.split(/(?<=[.!?])\s+/)[0] || body
  if (firstSentence.length <= 95) {
    return { short: firstSentence, hasMore: body.length > firstSentence.length }
  }
  return { short: `${firstSentence.slice(0, 88).trimEnd()}…`, hasMore: true }
}
