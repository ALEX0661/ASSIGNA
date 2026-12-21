import { useState, useMemo } from 'react'
import { overrideSession } from '../../services/api'
import {
  DAYS, DAY_END_HOUR, DAY_START_HOUR,
  parsePeriodRange, minutesToTimeLabel, findMergePartner,
  getEventId, findConflicts, TIME_SLOTS, programColor,
  timeOverlaps,
  getFacultyPreference, checkPreferenceViolation, formatPreferenceSummary,
} from './svHelpers'
import {
  ModalOverlay, RoomChip, ConflictTable, TV,
} from './svPrimitives'
import { useTour } from '../../hooks/useTour.jsx'
import { useDepartment } from '../../hooks/useDepartment'
import FacultyInfoModal from './FacultyInfoModal'
import {
  Ic, FAC_FILTER_DEFAULTS,
  SM_AMBER_TEXT, SM_WARN_TEXT, SM_WARN_ICON, SM_AMBER_BORDER,
  smLoadEntries, smProjectLoad, smLoadMessages, SmLoadNotes,
  smEligiblePool, OverrideConfirmDialog,
} from './sessionModalHelpers'
import SessionBatchTab from './SessionBatchTab'

export { OverrideConfirmDialog }

/* ════════════════════════════════════════════════════════════════════════════
   Main component
   ════════════════════════════════════════════════════════════════════════════ */
export default function SessionModal({ event, allEvents, onClose, onSaved, masterRooms, masterFacultyList, readOnly = false, overrideFn = overrideSession, onSplitEvent, onMergeEvent, policyInfo = null }) {
  const isDark = document.documentElement.getAttribute('data-mode') === 'dark'
  const originalRange = parsePeriodRange(event.period)
  const duration      = originalRange?.duration ?? 60
  const evId          = getEventId(event)
  const merged        = !!findMergePartner(event, allEvents)
  const mergePartner  = findMergePartner(event, allEvents)
  const progColor     = programColor(event.program)

  const prevEventToMerge = !readOnly ? allEvents.find(e => e.courseCode === event.courseCode && e.program === event.program && String(e.year) === String(event.year) && e.block === event.block && e.day === event.day && e.room === event.room && getEventId(e) !== evId && parsePeriodRange(e.period)?.end === originalRange?.start) : null; const canMergeNext = !readOnly && !!allEvents.find(e => e.courseCode === event.courseCode && e.program === event.program && String(e.year) === String(event.year) && e.block === event.block && e.day === event.day && e.room === event.room && getEventId(e) !== evId && parsePeriodRange(e.period)?.start === originalRange?.end); const splitKey = `${event.courseCode}|${event.program}|${event.year}|${event.block}|${event.session}`; let splitCount = 0; for (const e of allEvents) { if (`${e.courseCode}|${e.program}|${e.year}|${e.block}|${e.session}` === splitKey) splitCount++; }; const canSplit = !readOnly && duration > 30 && splitCount === 1
  const isLab         = event.session?.toUpperCase().includes('LAB')

  // ── Single-session state ──────────────────────────────────────────────────
  const [tab,         setTab]         = useState('details')

  const { TourElement, startTour } = useTour('sessionModal', [
    {
      target: '#tour-sm-header',
      title: 'Session Overview',
      content: 'This is the session you clicked from the grid. The faculty chip on the right shows who\'s currently assigned — Unassigned means TBA. A "Merged Block" tag means this session shares its room/day/time with a sibling block; drag either card to a different slot from the grid to unmerge them.',
      disableBeacon: true,
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-details',
      title: 'Details Tab',
      content: 'Edit this single session\'s day, time, and faculty directly. Changes here only apply to this one session — for a course taught across multiple blocks, this is the tab to use if you only want to change one of them.',
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-rooms',
      title: 'Rooms Tab',
      content: 'Pick a new room for this session. A red highlight on a room means moving there would create a conflict; a blue highlight means dropping into that room would instead merge this session with a sibling block.',
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-conflicts',
      title: 'Conflicts Tab',
      content: 'Lists every other session that overlaps this one in time, broken down by whether it\'s a Room, Section, or Faculty conflict, so you can see exactly what would need to change before this session can move.',
      isPrimary: false,
    },
    {
      target: '#tour-sm-tab-batch',
      title: 'Assign All — Batch Faculty Assignment',
      content: 'Assigns one faculty member to this session and every merged/sibling session at once (e.g. the same course\'s lecture and lab blocks, or every section taught across several days) instead of editing each one individually. It ranks candidates by availability and projects each one\'s resulting unit load against their cap, and flags any sibling session where that faculty member would already be double-booked — you confirm an override per conflict, the same as a normal drag-and-drop move, before anything saves. Part-time faculty whose preferred days or hours don\'t cover a session get an orange "Off-pref" flag — a warning only, it doesn\'t block the assignment.',
      isPrimary: false,
    },
  ], true, { isPrimary: false })

  const [newRoom,     setNewRoom]     = useState(event.room)
  const [newDay,      setNewDay]      = useState(event.day)
  const [newFaculty,  setNewFaculty]  = useState(event.faculty)
  const [newStart,    setNewStart]    = useState(originalRange?.start ?? DAY_START_HOUR * 60)
  const [saving,      setSaving]      = useState(false)
  const [error,       setError]       = useState('')
  const [showConfirm, setShowConfirm] = useState(false)

  // ── Batch-assign state ────────────────────────────────────────────────────
  const [batchFaculty,  setBatchFaculty]  = useState(event.faculty && event.faculty !== 'TBA' ? event.faculty : '')
  const [batchSaving,   setBatchSaving]   = useState(false)
  const [batchError,    setBatchError]    = useState('')
  const [batchResults,  setBatchResults]  = useState(null) // null = not run yet

  // ── Faculty picker: search / sort / filter ────────────────────────────────
  const [facQuery,      setFacQuery]      = useState('')
  const [facSort,       setFacSort]       = useState('best')
  const [facFilters,    setFacFilters]    = useState(FAC_FILTER_DEFAULTS)
  const [facFilterOpen, setFacFilterOpen] = useState(false)
  const [infoFac,      setInfoFac]      = useState(null)   // faculty doc shown in the info modal

  // ── Merge state (read-only; merging is now done via drag-and-drop) ───────

  const newEnd    = newStart + duration
  const newPeriod = `${minutesToTimeLabel(newStart)} - ${minutesToTimeLabel(newEnd)}`

  /* ── Single-session conflict calculations ───────────────────────────────── */
  const currentConflicts = useMemo(() =>
    originalRange
      ? findConflicts(allEvents, { evId, day:event.day, startMin:originalRange.start, endMin:originalRange.end, room:event.room, faculty:event.faculty, program:event.program, year:event.year, block:event.block })
      : [],
  [event, allEvents, evId, originalRange])

  const previewConflicts = useMemo(() =>
    findConflicts(allEvents, { evId, day:newDay, startMin:newStart, endMin:newEnd, room:newRoom, faculty:newFaculty, program:event.program, year:event.year, block:event.block }),
  [allEvents, evId, newDay, newStart, newEnd, newRoom, newFaculty, event.program, event.year, event.block])

  /* ── Merge-partner predicate (hoisted so totalConflicts and JSX can share it) */
  // A merge partner shares courseCode / program / year but a different block —
  // their room overlap is intentional, not a real scheduling conflict.
  const isMergePartner = c =>
    c.courseCode === event.courseCode &&
    String(c.year) === String(event.year) &&
    c.program     === event.program &&
    c.block       !== event.block

  /* ── Room + time conflict maps ──────────────────────────────────────────── */
  const { department } = useDepartment()
  const homeDept      = department?.code || 'CCS'
  const minorPrefixes = Array.isArray(department?.minorPrefixes) ? department.minorPrefixes : undefined
  const timeOptions   = TIME_SLOTS.filter(s => s.startMinutes <= DAY_END_HOUR * 60 - duration)
  const facPool       = smEligiblePool(masterFacultyList, event.courseCode, homeDept, minorPrefixes)
  const allFacNames  = [...new Set([...facPool.map(f => f.name), event.faculty])].filter(n => n && n !== 'TBA').sort()
  const lectureRooms = masterRooms.lecture ?? []
  const labRooms     = masterRooms.lab     ?? []
  const knownRooms   = new Set([...lectureRooms, ...labRooms])
  const otherRooms   = [...new Set(allEvents.map(e => e.room).filter(r => r && r !== 'TBA' && !knownRooms.has(r)))].sort()

  /* ── Merge preview: which time slots would merge this with another event ─── */
  // Only fires when the proposed slot EXACTLY matches an existing partner's period.
  // We do NOT use areMergePartners here because its legacy -A/-B suffix rule
  // matches regardless of time, causing false positives on every overlapping slot.
  const mergePreviewMap = useMemo(() => {
    const m = new Map()
    if (!event.courseCode || !newRoom || newRoom === 'TBA') return m
    TIME_SLOTS.forEach(s => {
      if (s.startMinutes > DAY_END_HOUR * 60 - duration) return
      const sEnd = s.startMinutes + duration
      const partner = allEvents.find(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.day     !== newDay)   return false
        if (ev.room    !== newRoom)  return false
        if (ev.courseCode !== event.courseCode) return false
        if (ev.program    !== event.program)    return false
        if (String(ev.year) !== String(event.year)) return false
        if (ev.block === event.block) return false   // must be a different block
        // Exact time match — both events must occupy the same slot
        const evRange = parsePeriodRange(ev.period)
        return evRange && evRange.start === s.startMinutes && evRange.end === sEnd
      })
      if (partner) m.set(s.startMinutes, partner)
    })
    return m
  }, [allEvents, evId, event.courseCode, event.program, event.year, event.block, newRoom, newDay, duration])

  // mergePreviewRooms: for the current newStart, which rooms would cause a merge?
  const mergePreviewRooms = useMemo(() => {
    const set = new Set()
    if (!event.courseCode) return set
    const sEnd = newStart + duration
    ;[...lectureRooms, ...labRooms, ...otherRooms].forEach(r => {
      if (!r || r === 'TBA') return
      const hasMerge = allEvents.some(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.day     !== newDay) return false
        if (ev.room    !== r)      return false
        if (ev.courseCode !== event.courseCode) return false
        if (ev.program    !== event.program)    return false
        if (String(ev.year) !== String(event.year)) return false
        if (ev.block === event.block) return false
        const evRange = parsePeriodRange(ev.period)
        return evRange && evRange.start === newStart && evRange.end === sEnd
      })
      if (hasMerge) set.add(r)
    })
    return set
  }, [allEvents, evId, event.courseCode, event.program, event.year, event.block, newStart, duration, newDay, lectureRooms, labRooms, otherRooms])

  const roomConflictSet = useMemo(() => {
    const set = new Set()
    ;[...lectureRooms, ...labRooms, ...otherRooms].forEach(r => {
      const c = findConflicts(allEvents, { evId, day:newDay, startMin:newStart, endMin:newEnd, room:r, faculty:null, program:null, year:null, block:null })
      if (c.length > 0) set.add(r)
    })
    return set
  }, [allEvents, evId, newDay, newStart, newEnd])

  const timeConflictMap = useMemo(() => {
    const m = new Map()
    TIME_SLOTS.forEach(s => {
      if (s.startMinutes > DAY_END_HOUR * 60 - duration) return
      const c = findConflicts(allEvents, { evId, day:newDay, startMin:s.startMinutes, endMin:s.startMinutes + duration, room:newRoom, faculty:newFaculty, program:event.program, year:event.year, block:event.block })
      if (c.length > 0) {
        const typeSet = new Set()
        c.forEach(x => { if (x.conflictLabel) x.conflictLabel.replace(' Conflict','').split(' + ').forEach(t => typeSet.add(t)) })
        m.set(s.startMinutes, { conflicts:c, typeLabel:[...typeSet].join(' + ') || 'Conflict' })
      }
    })
    return m
  }, [allEvents, evId, newDay, newRoom, newFaculty, duration, event.program, event.year, event.block])

  /* ── Faculty availability at current selected time slot ─────────────────── */
  const facultyAvailabilityMap = useMemo(() => {
    const map = new Map()
    allFacNames.forEach(fac => {
      const conflicts = allEvents.filter(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.faculty !== fac)      return false
        if (ev.day     !== newDay)   return false
        const evRange = parsePeriodRange(ev.period)
        if (!evRange) return false
        return timeOverlaps({ start:newStart, end:newEnd }, evRange)
      })
      map.set(fac, conflicts)
    })
    return map
  }, [allFacNames, allEvents, evId, newDay, newStart, newEnd])

  /* ── Per-time-slot faculty conflict map (for time picker labels) ─────────── */
  const facultyTimeConflictMap = useMemo(() => {
    if (!newFaculty || newFaculty === 'TBA') return new Map()
    const m = new Map()
    TIME_SLOTS.forEach(s => {
      if (s.startMinutes > DAY_END_HOUR * 60 - duration) return
      const sEnd = s.startMinutes + duration
      const fc = allEvents.filter(ev => {
        if (getEventId(ev) === evId) return false
        if (ev.faculty !== newFaculty) return false
        if (ev.day     !== newDay)     return false
        const evRange = parsePeriodRange(ev.period)
        if (!evRange) return false
        return timeOverlaps({ start:s.startMinutes, end:sEnd }, evRange)
      })
      if (fc.length > 0) m.set(s.startMinutes, fc)
    })
    return m
  }, [allEvents, evId, newDay, newFaculty, duration])

  const siblingEvents = useMemo(() => {
    const sortFn = (a, b) => {
      const dayOrder = DAYS.indexOf(a.day) - DAYS.indexOf(b.day)
      if (dayOrder !== 0) return dayOrder
      return (parsePeriodRange(a.period)?.start ?? 0) - (parsePeriodRange(b.period)?.start ?? 0)
    }

    const makeBlockKey = (e) => `${e.program}-${e.year}-${e.block}`
    const targetBlockKey = makeBlockKey(event)

    if (!merged) {
      // Not merged — return only sessions belonging to this block
      return allEvents.filter(e =>
        e.courseCode === event.courseCode &&
        makeBlockKey(e) === targetBlockKey
      ).sort(sortFn)
    }

    // Merged — include this block AND its current merge partner's block
    const relatedBlockKeys = new Set([targetBlockKey])
    if (mergePartner) relatedBlockKeys.add(makeBlockKey(mergePartner))

    return allEvents.filter(e =>
      e.courseCode === event.courseCode &&
      relatedBlockKeys.has(makeBlockKey(e))
    ).sort(sortFn)
    
  }, [allEvents, event.courseCode, event.block, event.program, event.year, merged])

  const batchConflictMap = useMemo(() => {
    if (!batchFaculty || batchFaculty === 'TBA') return new Map()
    const siblingIds = new Set(siblingEvents.map(getEventId))
    const map = new Map()
    siblingEvents.forEach(sib => {
      const sibId    = getEventId(sib)
      const sibRange = parsePeriodRange(sib.period)
      if (!sibRange) return
      const conflicts = allEvents.filter(ev => {
        if (siblingIds.has(getEventId(ev))) return false  // skip the whole sibling group
        if (ev.day !== sib.day)             return false
        if (ev.faculty !== batchFaculty)    return false
        const evRange = parsePeriodRange(ev.period)
        if (!evRange) return false
        return timeOverlaps(sibRange, evRange)
      })
      if (conflicts.length > 0) map.set(sibId, conflicts)
    })
    return map
  }, [siblingEvents, allEvents, batchFaculty])

  const batchConflictCount = batchConflictMap.size

  /* ── Batch: per-faculty aggregate availability across ALL sibling sessions ── */
  // For the current event specifically, we use newStart/newDay (the proposed time
  // from the Details tab) so the list stays live as you change the time picker.
  // For all other siblings we use their actual saved period/day.
  const batchFacultyStatusMap = useMemo(() => {
    const siblingIds = new Set(siblingEvents.map(getEventId))
    const map = new Map()
    allFacNames.forEach(fac => {
      let conflictCount = 0
      siblingEvents.forEach(sib => {
        const isCurrentEvent = getEventId(sib) === evId
        // Use proposed time for the current event, saved time for siblings
        const checkDay   = isCurrentEvent ? newDay   : sib.day
        const checkStart = isCurrentEvent ? newStart : (parsePeriodRange(sib.period)?.start ?? null)
        const checkEnd   = isCurrentEvent ? newEnd   : (parsePeriodRange(sib.period)?.end   ?? null)
        if (checkStart == null || checkEnd == null) return
        const hasConflict = allEvents.some(ev => {
          if (siblingIds.has(getEventId(ev))) return false
          if (ev.faculty !== fac || ev.day !== checkDay) return false
          const evRange = parsePeriodRange(ev.period)
          if (!evRange) return false
          return timeOverlaps({ start: checkStart, end: checkEnd }, evRange)
        })
        if (hasConflict) conflictCount++
      })
      map.set(fac, conflictCount)
    })
    return map
  }, [allFacNames, siblingEvents, allEvents, evId, newDay, newStart, newEnd])

  /* ── Part-time preference check (preferred days / hours) ───────────────── */
  // For every part-time faculty member with preferences on file, find which of
  // the affected sessions would land outside their preferred days/hours.
  // Same convention as batchFacultyStatusMap: the session being edited uses the
  // proposed day/time from the Details tab, siblings use their saved slot.
  // A soft warning only — it never forces an override.
  const facultyPrefMap = useMemo(() => {
    const map = new Map()
    masterFacultyList.forEach(facObj => {
      if (facObj.status !== 'part-time') return
      const pref = getFacultyPreference(facObj)
      if (!pref) return
      const violations = new Map()   // sibId → { dayOff, timeOff, day, start, end }
      siblingEvents.forEach(sib => {
        const sibId = getEventId(sib)
        const isCurrentEvent = sibId === evId
        const range = parsePeriodRange(sib.period)
        const v = checkPreferenceViolation(
          pref,
          isCurrentEvent ? newDay   : sib.day,
          isCurrentEvent ? newStart : (range?.start ?? null),
          isCurrentEvent ? newEnd   : (range?.end   ?? null),
        )
        if (v) violations.set(sibId, v)
      })
      map.set(facObj.name, { pref, summary: formatPreferenceSummary(pref), violations })
    })
    return map
  }, [masterFacultyList, siblingEvents, evId, newDay, newStart, newEnd])

  const selectedPref   = batchFaculty && batchFaculty !== 'TBA' ? (facultyPrefMap.get(batchFaculty) ?? null) : null
  const batchPrefCount = selectedPref?.violations.size ?? 0

  /* ── Per-faculty unit load (excludes sibling sessions being re-assigned) ───
     Projects each faculty member's load WITH the sessions being assigned, using
     the load rules above: deloading, prep-tier cap, excess split inside/outside
     8 AM-5 PM, part-time buffer. The session being edited uses its proposed time. */
  const facultyUnitMap = useMemo(() => {
    const sibIds = new Set(siblingEvents.map(getEventId))
    const add = smLoadEntries(siblingEvents, ev => (
      getEventId(ev) === evId ? { start:newStart, end:newEnd } : parsePeriodRange(ev.period)
    ))
    const map = new Map()
    masterFacultyList.forEach(facObj => {
      const mine = allEvents.filter(ev => ev.faculty === facObj.name && !sibIds.has(getEventId(ev)))
      map.set(facObj.name, smProjectLoad(facObj, smLoadEntries(mine), add))
    })
    return map
  }, [masterFacultyList, allEvents, siblingEvents, evId, newStart, newEnd])

  /* ── Specialization match map: name → rating (1-5) if they teach this course ── */
  const facultySpecMap = useMemo(() => {
    const map = new Map()
    masterFacultyList.forEach(facObj => {
      const specs = Array.isArray(facObj.specializations) ? facObj.specializations : []
      const match = specs.find(s => {
        const code = typeof s === 'string' ? s : s.courseCode
        return code && event.courseCode &&
          code.trim().toUpperCase() === event.courseCode.trim().toUpperCase()
      })
      if (match) map.set(facObj.name, typeof match === 'object' ? (match.rating ?? 3) : 3)
    })
    return map
  }, [masterFacultyList, event.courseCode])

  /* name -> full faculty document (for the department badge + info modal) */
  const facultyByName = useMemo(
    () => new Map(masterFacultyList.map(f => [f.name, f])),
    [masterFacultyList]
  )

  /* ── Details tab: load impact of moving THIS session (assigned faculty only) ── */
  const detailsLoad = useMemo(() => {
    const fac = newFaculty && newFaculty !== 'TBA' ? facultyByName.get(newFaculty) : null
    if (!fac) return null
    if (newDay === event.day && newStart === originalRange?.start && newFaculty === event.faculty) return null
    const mine = allEvents.filter(ev => ev.faculty === fac.name && getEventId(ev) !== evId)
    return smProjectLoad(fac, smLoadEntries(mine), smLoadEntries([event], () => ({ start:newStart, end:newEnd })))
  }, [facultyByName, newFaculty, newDay, newStart, newEnd, allEvents, evId, event, originalRange?.start])
  const detailsLoadMsgs = useMemo(() => smLoadMessages(detailsLoad), [detailsLoad])
  const selectedLoadMsgs = batchFaculty && batchFaculty !== 'TBA' ? smLoadMessages(facultyUnitMap.get(batchFaculty)) : []

  /* ── Ranked faculty list: best spec match first, conflicts / unit overflow last ── */
  const rankedFaculty = useMemo(() => {
    return allFacNames.slice().sort((a, b) => {
      const aSpec = facultySpecMap.get(a) ?? 0
      const bSpec = facultySpecMap.get(b) ?? 0
      const aConf = batchFacultyStatusMap.get(a) ?? 0
      const bConf = batchFacultyStatusMap.get(b) ?? 0
      const aOver = facultyUnitMap.get(a)?.wouldExceed ? 1 : facultyUnitMap.get(a)?.hasExcess ? 0.3 : 0
      const bOver = facultyUnitMap.get(b)?.wouldExceed ? 1 : facultyUnitMap.get(b)?.hasExcess ? 0.3 : 0
      const aPref = facultyPrefMap.get(a)?.violations.size ?? 0
      const bPref = facultyPrefMap.get(b)?.violations.size ?? 0
      // Higher score floats to top of list
      const score = (spec, conf, over, pref) => spec * 20 - conf * 6 - over * 10 - pref * 4
      const diff  = score(bSpec, bConf, bOver, bPref) - score(aSpec, aConf, aOver, aPref)
      return diff !== 0 ? diff : a.localeCompare(b)
    })
  }, [allFacNames, facultySpecMap, batchFacultyStatusMap, facultyUnitMap, facultyPrefMap])

  /* ── Faculty picker: apply search + filters + sort to the ranked list ─────── */
  const activeFilterCount =
    (facFilters.status !== 'all' ? 1 : 0) + (facFilters.available ? 1 : 0) +
    (facFilters.withinCap ? 1 : 0) + (facFilters.inPref ? 1 : 0) + (facFilters.hasSpec ? 1 : 0)
  const isFacFiltered = !!facQuery.trim() || activeFilterCount > 0
  const clearFacFilters = () => { setFacQuery(''); setFacFilters(FAC_FILTER_DEFAULTS) }
  const toggleFacFilter = key => setFacFilters(f => ({ ...f, [key]: !f[key] }))

  const visibleFaculty = useMemo(() => {
    const norm   = str => String(str).toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim()
    const tokens = norm(facQuery).split(' ').filter(Boolean)
    const list = rankedFaculty.filter(fac => {
      if (tokens.length) { const n = norm(fac); if (!tokens.every(t => n.includes(t))) return false }
      const unit = facultyUnitMap.get(fac)
      if (facFilters.status !== 'all' && unit?.status !== facFilters.status)           return false
      if (facFilters.available  && (batchFacultyStatusMap.get(fac) ?? 0) > 0)          return false
      if (facFilters.withinCap  && unit?.wouldExceed)                                  return false
      if (facFilters.inPref     && (facultyPrefMap.get(fac)?.violations.size ?? 0) > 0) return false
      if (facFilters.hasSpec    && !facultySpecMap.has(fac))                           return false
      return true
    })
    if (facSort === 'best') return list
    const rank = new Map(rankedFaculty.map((f, i) => [f, i]))
    const cmp = {
      name: (a, b) => a.localeCompare(b),
      spec: (a, b) => (facultySpecMap.get(b) ?? 0) - (facultySpecMap.get(a) ?? 0) || a.localeCompare(b),
      load: (a, b) => (facultyUnitMap.get(a)?.usedUnits ?? 0) - (facultyUnitMap.get(b)?.usedUnits ?? 0) || a.localeCompare(b),
      free: (a, b) => (batchFacultyStatusMap.get(a) ?? 0) - (batchFacultyStatusMap.get(b) ?? 0) || rank.get(a) - rank.get(b),
    }[facSort]
    return [...list].sort(cmp)
  }, [rankedFaculty, facQuery, facFilters, facSort, facultyUnitMap, batchFacultyStatusMap, facultyPrefMap, facultySpecMap])

  /* ── Merge: partner detection (when already merged) ─────────────────────── */
  async function handleBatchSave() {
    if (readOnly) return
    // Allow TBA to explicitly unassign; only block when nothing is selected at all
    const facultyValue = batchFaculty === 'TBA' ? 'TBA' : batchFaculty
    if (facultyValue === '' || facultyValue == null) {
      setBatchError('Please select a faculty member or choose Unassigned (TBA).')
      return
    }
    setBatchSaving(true); setBatchError(''); setBatchResults(null)
    const results = []
    for (const sib of siblingEvents) {
      try {
        await overrideFn({
          schedule_id:  sib.schedule_id,
          courseCode:   sib.courseCode,
          block:        sib.block,
          session:      sib.session,
          new_room:     sib.room,
          new_day:      sib.day,
          new_period:   sib.period,
          new_faculty:  facultyValue,
          force_override: (merged || batchConflictMap.has(getEventId(sib))) ? true : undefined,
        })
        results.push({ sib, ok:true })
      } catch (err) {
        const detail = err.response?.data?.detail
        const msg    = detail?.conflict
          ? `Conflict with ${detail.conflicting_event?.courseCode} ${detail.conflicting_event?.block}`
          : (typeof detail === 'string' ? detail : 'Failed')
        results.push({ sib, ok:false, error:msg })
      }
    }
    setBatchResults(results)
    setBatchSaving(false)
    const allOk = results.every(r => r.ok)
    if (allOk) {
      const updatedEvents = results.map(r => ({
        ...r.sib,
        faculty: facultyValue,
        facultyAutoAssigned: false,
        assignmentScore: null,
      }))
      onSaved(updatedEvents); onClose()
    }
  }

  /* ── Merge handler ──────────────────────────────────────────────────────── */
  const hasChanges     = newRoom !== event.room || newDay !== event.day || newStart !== originalRange?.start || newFaculty !== event.faculty
  const totalConflicts = currentConflicts.filter(c => !isMergePartner(c)).length + previewConflicts.filter(c => !isMergePartner(c)).length

  /* ── Save logic (single session) ───────────────────────────────────────── */
  async function doSave(force = false) {
    if (readOnly) return
    setSaving(true); setError('')
    try {
      await overrideFn({
        schedule_id: event.schedule_id, // <-- ADD THIS LINE
        courseCode:event.courseCode, 
        block:event.block, 
        session:event.session,
        new_room:newRoom, 
        new_day:newDay, 
        new_period:newPeriod,
        new_faculty:newFaculty !== event.faculty ? newFaculty : undefined,
        force_override:force || undefined,
      })
      // Build the updated event object and pass it up — no page reload needed
      const updatedEvent = {
        ...event,
        room:   newRoom,
        day:    newDay,
        period: newPeriod,
        ...(newFaculty !== event.faculty
          ? { faculty: newFaculty, facultyAutoAssigned: false, assignmentScore: null }
          : {}),
      }
      onSaved(updatedEvent); onClose()
    } catch (err) {
      const detail = err.response?.data?.detail
      if (detail?.conflict) {
        const ce = detail.conflicting_event
        setError(`Conflict with ${ce.courseCode} ${ce.block} (${ce.session}).`)
      } else {
        setError(typeof detail === 'string' ? detail : 'Failed to save changes.')
      }
    } finally { setSaving(false) }
  }

  function handleSave() {
    if (previewConflicts.length > 0) setShowConfirm(true)
    else doSave(false)
  }

  /* ── Tab definitions ────────────────────────────────────────────────────── */
  const TABS = [
    { key:'details',   label:'Details',    icon:<Ic.Calendar size={11} />, count:null,                    warn:false },
    { key:'rooms',     label:'Rooms',      icon:<Ic.Door     size={11} />, count:null,                    warn:roomConflictSet.has(newRoom), merge: mergePreviewRooms.has(newRoom) && !roomConflictSet.has(newRoom) },
    { key:'conflicts', label:'Conflicts',  icon:<Ic.Warning  size={11} />, count:totalConflicts||null,    warn:totalConflicts > 0 },
    { key:'batch',     label:'Assign All', icon:<Ic.Users    size={11} />, count:siblingEvents.length||null, warn:batchPrefCount > 0 },
  ]

  /* ── Combined section label: e.g. "BSCS 3-A" ───────────────────────────── */
  const sectionLabel = [
    event.program,
    event.year ? `${event.year}` : null,
    event.block ? `-${event.block}` : null,
  ].filter(Boolean).join('')

  /* ════════════════════════════════════════════════════════════════════════ */
  return (
    <>
      <ModalOverlay onClose={onClose}>
        {TourElement}
        <div className="sm-modal-shell" style={{
          background: 'var(--surface)', borderRadius:16, width:1240, maxWidth:'98vw',
          maxHeight:'94dvh', minHeight: tab === 'batch' ? 'min(800px, 92dvh)' : undefined,
          display:'flex', flexDirection:'column',
          boxShadow:'0 24px 72px rgba(0,0,0,0.24)', border:`1px solid ${TV.border}`,
          fontFamily:'Inter,sans-serif', animation:'sm-in .22s cubic-bezier(.4,0,.2,1)',
          overflow:'hidden',
        }}>

          {/* ── HEADER ─────────────────────────────────────────────────────── */}
          <div id="tour-sm-header" className="sm-modal-header" style={{ padding:'20px 24px 0', flexShrink:0 }}>

            {/* Course identity row */}
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', flexWrap:'wrap', marginBottom:14, gap:10 }}>

              {/* Left: info */}
              <div style={{ minWidth:0, flex:1 }}>
                <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', marginBottom:5 }}>
                  <span style={{ fontSize:18, fontWeight:800, color:TV.text, letterSpacing:'-.5px', lineHeight:1 }}>
                    {event.courseCode}
                  </span>
                  {merged && mergePartner && (
                    <span
                      style={{ position:'relative', display:'inline-flex' }}
                      onMouseEnter={e => { const t = e.currentTarget.querySelector('.sm-merge-tip'); if(t) t.style.display='block' }}
                      onMouseLeave={e => { const t = e.currentTarget.querySelector('.sm-merge-tip'); if(t) t.style.display='none' }}
                    >
                      <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:10, fontWeight:700, color:TV.deep, background:TV.pale, border:`1px solid ${TV.light}`, padding:'2px 8px', borderRadius:6, cursor:'default' }}>
                        <Ic.Layers size={9} color={TV.deep} /> Merged Block
                      </span>
                      <div className="sm-merge-tip" style={{
                        display:'none', position:'absolute', top:'calc(100% + 6px)', left:0, zIndex:20,
                        width:260, padding:'11px 13px', borderRadius:10,
                        background:'#1e293b', color: '#fff', fontSize:11, lineHeight:1.65,
                        boxShadow:'0 8px 28px rgba(0,0,0,.22)', whiteSpace:'normal',
                      }}>
                        <div style={{ fontWeight:700, color: '#fff', marginBottom:4, display:'flex', alignItems:'center', gap:5 }}>
                          <Ic.Layers size={10} color='#fff' />
                          Merged with {mergePartner.program} {mergePartner.year}-{mergePartner.block}
                        </div>
                        <div style={{ color:'#a5b4fc', fontSize:10.5 }}>
                          Both sections share the same room, day, and time.
                          Drag either card to a different slot to unmerge.
                        </div>
                        <div style={{ width:8, height:8, background:'#1e293b', transform:'rotate(45deg)', position:'absolute', top:-4, left:16 }} />
                      </div>
                    </span>
                  )}
                  {merged && !mergePartner && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:10, fontWeight:700, color:TV.deep, background:TV.pale, border:`1px solid ${TV.light}`, padding:'2px 8px', borderRadius:6 }}>
                      <Ic.Layers size={9} color={TV.deep} /> Merged Block
                    </span>
                  )}
                </div>

                {event.title && (
                  <p style={{ margin:'0 0 8px', fontSize:12, color:TV.muted, lineHeight:1.45, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:'100%' }}>
                    {event.title}
                  </p>
                )}

                <div style={{ display:'flex', gap:5, flexWrap:'wrap' }}>
                  {event.program && (
                    <span style={{ fontSize:10, fontWeight:700, background:progColor.bg, color:progColor.text, border:`1px solid ${progColor.border}`, padding:'2px 8px', borderRadius:5 }}>
                      {sectionLabel}
                    </span>
                  )}
                  {event.session && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:10, fontWeight: isLab ? 700 : 400, padding:'2px 8px', borderRadius:5, border:`1px solid ${isLab ? TV.light : TV.border}`, background: isLab ? TV.pale : 'var(--surface)', color: isLab ? TV.deep : TV.muted }}>
                      {event.session}
                    </span>
                  )}
                  {event.room && event.room !== 'TBA' && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:4, fontSize:10, background: 'var(--surface)', border:`1px solid ${TV.border}`, color:TV.muted, padding:'2px 8px', borderRadius:5 }}>
                      <Ic.MapPin size={9} color={TV.muted} /> {event.room}
                    </span>
                  )}
                </div>
              </div>

              {/* Right: faculty chip + close button */}
              <div style={{ display:'flex', alignItems:'center', gap:8, flexShrink:0, flexWrap:'wrap', justifyContent:'flex-end', maxWidth:'100%' }}>
                {onSplitEvent && canSplit && (
                  <button
                    onClick={() => { onSplitEvent(event); onClose() }}
                    style={{ background:'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:9, padding:'6px 12px', display:'flex', alignItems:'center', gap:5, cursor:'pointer', color:TV.text, fontSize:12, fontWeight:600 }}
                    title="Split into two sessions"
                  >
                    <Ic.Scissors size={13} color={TV.muted} /> Split
                  </button>
                )}
                {onMergeEvent && (canMergeNext || prevEventToMerge) && (
                  <button
                    onClick={() => { onMergeEvent(prevEventToMerge || event); onClose() }}
                    style={{ background:'var(--surface)', border:`1px solid ${TV.border}`, borderRadius:9, padding:'6px 12px', display:'flex', alignItems:'center', gap:5, cursor:'pointer', color:TV.text, fontSize:12, fontWeight:600 }}
                    title="Link with next adjacent session"
                  >
                    <Ic.Link size={13} color={TV.muted} /> Link
                  </button>
                )}

                {newFaculty && newFaculty !== 'TBA' ? (
                  <span style={{
                    display:'inline-flex', alignItems:'center', gap:5,
                    fontSize:11, fontWeight:700, padding:'5px 11px', borderRadius:8,
                    background:'#EEF2FF', color:'#4338CA', border:'1px solid #C7D2FE',
                    maxWidth:180, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
                  }}>
                    <Ic.User size={11} color="#4338CA" />
                    {newFaculty}
                  </span>
                ) : (
                  <span style={{
                    display:'inline-flex', alignItems:'center', gap:5,
                    fontSize:11, fontWeight:600, padding:'5px 11px', borderRadius:8,
                    background:'var(--hover)', color:TV.muted, border:`1px solid ${TV.border}`,
                  }}>
                    <Ic.User size={11} color={TV.muted} />
                    Unassigned
                  </span>
                )}

                <button
                  type="button"
                  onClick={() => startTour()}
                  title="Take the tour"
                  style={{ background:TV.pale, border:`1px solid ${TV.border}`, width:30, height:30, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', color:TV.muted, fontSize:13, fontWeight:700, flexShrink:0, fontFamily:'Inter,sans-serif' }}
                >?</button>
                <button
                  onClick={onClose}
                  style={{ background:TV.pale, border:`1px solid ${TV.border}`, width:30, height:30, borderRadius:9, display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer', color:TV.muted, fontSize:18, lineHeight:1, flexShrink:0, fontFamily:'inherit', transition:'all .15s' }}
                  onMouseEnter={e => { e.currentTarget.style.background=TV.light; e.currentTarget.style.color=TV.text }}
                  onMouseLeave={e => { e.currentTarget.style.background=TV.pale;  e.currentTarget.style.color=TV.muted }}
                >×</button>
              </div>
            </div>

            {/* Tab bar */}
            <div className="sm-tabbar">
              {TABS.map(t => (
                <button
                  key={t.key}
                  id={`tour-sm-tab-${t.key}`}
                  className={`sm-tab${tab === t.key ? ' active' : ''}${t.warn ? ' warn' : ''}`}
                  onClick={() => setTab(t.key)}
                  style={ t.merge && tab !== t.key ? { color:'#60A5FA' } : undefined }
                >
                  {t.icon}
                  {t.label}
                  {t.merge && tab !== t.key && (
                    <span style={{ display:'inline-flex', alignItems:'center', justifyContent:'center', minWidth:16, height:16, padding:'0 4px', borderRadius:99, fontSize:9, fontWeight:700, background:'rgba(59, 130, 246, 0.1)', color:'#60A5FA' }}>
                      ⊕
                    </span>
                  )}
                  {t.count !== null && !t.merge && <span className="sm-badge">{t.count}</span>}
                  {t.count !== null && t.merge && tab === t.key && <span className="sm-badge">{t.count}</span>}
                </button>
              ))}
            </div>

            <div style={{ height:1, background:TV.border, marginTop:12 }} />

            {readOnly && (
              <div style={{
                display:'flex', alignItems:'center', gap:8,
                background:'var(--meadow-soft)', border:`1px solid ${TV.light}`,
                borderRadius:9, padding:'8px 12px', marginTop:12,
                fontSize:11.5, color:TV.deep, fontWeight:600,
              }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
                </svg>
                This schedule is finalized. Unfinalize it to make changes.
              </div>
            )}

            {/* Policy & Constraint Notes Alert Box */}
            {(() => {
              const rawNotes = policyInfo?.notes || (Array.isArray(event?.policyNotes) ? event.policyNotes : [])
              const pNotes = rawNotes.filter(n => n.type !== 'daily_limit')
              if (!pNotes.length && !event?.manualLocked) return null
              const hasWarn = pNotes.some(n => n.severity === 'warn')
              return (
                <div style={{
                  marginTop: 12,
                  padding: '10px 13px',
                  borderRadius: 10,
                  background: hasWarn ? 'rgba(245, 158, 11, 0.08)' : 'rgba(14, 165, 233, 0.08)',
                  border: `1px solid ${hasWarn ? 'rgba(245, 158, 11, 0.35)' : 'rgba(14, 165, 233, 0.32)'}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{
                      fontSize: 11, fontWeight: 800,
                      color: hasWarn ? '#b45309' : '#0369a1',
                      display: 'inline-flex', alignItems: 'center', gap: 5,
                      textTransform: 'uppercase', letterSpacing: '0.4px',
                    }}>
                      <span>⚑</span>
                      {pNotes.length > 0
                        ? `Policy & Constraint Notes (${pNotes.length})`
                        : 'Manually Pinned Session'}
                    </span>
                    {event?.manualLocked && (
                      <span style={{
                        fontSize: 9.5, fontWeight: 700, padding: '1px 7px', borderRadius: 99,
                        background: 'var(--meadow-soft)', color: TV.deep, border: `1px solid ${TV.light}`,
                      }}>
                        📌 Manually Placed
                      </span>
                    )}
                  </div>
                  {pNotes.map((n, idx) => (
                    <div key={idx} style={{
                      fontSize: 11.5, color: TV.text, lineHeight: 1.45,
                      paddingTop: idx > 0 ? 5 : 0,
                      borderTop: idx > 0 ? '1px dashed rgba(148,163,184,0.25)' : 'none',
                    }}>
                      <div style={{ fontWeight: 600 }}>
                        <span style={{
                          fontSize: 9.5, fontWeight: 800, padding: '1px 6px', borderRadius: 4, marginRight: 6,
                          background: n.severity === 'warn' ? '#fef3c7' : '#e0f2fe',
                          color: n.severity === 'warn' ? '#b45309' : '#0369a1',
                          border: `1px solid ${n.severity === 'warn' ? '#fcd34d' : '#7dd3fc'}`,
                        }}>
                          {n.label || 'Policy Note'}
                        </span>
                        {n.message}
                      </div>
                      {(n.expected || n.actual) && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, fontSize: 10 }}>
                          {n.expected && (
                            <span style={{ padding: '1px 6px', borderRadius: 4, background: 'var(--surface)', border: `1px solid ${TV.border}`, color: TV.muted }}>
                              Rule: <strong style={{ color: TV.text }}>{n.expected}</strong>
                            </span>
                          )}
                          {n.actual && (
                            <span style={{ padding: '1px 6px', borderRadius: 4, background: 'var(--surface)', border: `1px solid ${TV.border}`, color: '#b45309' }}>
                              Placed: <strong>{n.actual}</strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )
            })()}
          </div>

          {/* ── TAB CONTENT ─────────────────────────────────────────────────── */}
          <div
            className={tab === 'batch' ? undefined : 'sm-tab-body'}
            style={{
              flex:1, minHeight:0,
              overflowY: tab === 'batch' ? 'hidden' : 'auto',
              padding:   tab === 'batch' ? 0 : undefined,
              display:   tab === 'batch' ? 'flex' : 'block',
              flexDirection: 'column',
            }}
          >

            {/* ══════════════ DETAILS TAB ══════════════ */}
            {tab === 'details' && (
              <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

                <div>
                  <p className="sm-field-label"><Ic.Calendar size={10} color={TV.muted} /> Day</p>
                  <select className="sm-select" value={newDay} onChange={e => setNewDay(e.target.value)} disabled={readOnly}>
                    {DAYS.map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>

                {/* Time picker */}
                <div>
                  <p className="sm-field-label">
                    <Ic.Clock size={10} color={TV.muted} /> Time Period
                    <span style={{ fontWeight:400, fontSize:10.5, color:TV.muted, textTransform:'none', letterSpacing:0, marginLeft:4 }}>
                      — ends {minutesToTimeLabel(newEnd)}
                    </span>
                  </p>
                  <div style={{ border:`1px solid ${TV.border}`, borderRadius:10, overflow:'hidden', background: 'var(--surface)', maxHeight:224, overflowY:'auto' }}>
                    {timeOptions.map((s, idx) => {
                      const isSelected   = newStart === s.startMinutes
                      const cd           = timeConflictMap.get(s.startMinutes)
                      const fd           = facultyTimeConflictMap.get(s.startMinutes)
                      const mergePartnerAtSlot = mergePreviewMap.get(s.startMinutes)
                      const hasC         = !!cd
                      const hasF         = !!fd
                      const hasAny       = hasC || hasF
                      const isHour       = s.startMinutes % 60 === 0

                      const conflictParts = new Set()
                      if (hasC && cd.typeLabel) cd.typeLabel.split(' + ').forEach(t => conflictParts.add(t))
                      if (hasF) conflictParts.add('Faculty')
                      const combinedLabel = [...conflictParts].join(' + ') || 'Conflict'

                      let bg, color, bl
                      if (isSelected && hasAny)          { bg='#EF4444'; color='#fff'; bl='3px solid #991b1b' }
                      else if (isSelected && mergePartnerAtSlot) { bg=TV.deep; color='#fff'; bl=`3px solid ${TV.deep}` }
                      else if (isSelected)               { bg=TV.deep;   color='#fff'; bl=`3px solid ${TV.deep}` }
                      else if (mergePartnerAtSlot)       { bg='rgba(37, 99, 235, 0.1)'; color='#60A5FA'; bl='3px solid #93c5fd' }
                      else if (hasAny)                   { bg='rgba(239, 68, 68, 0.05)'; color='#EF4444'; bl='3px solid #fca5a5' }
                      else                               { bg=isHour?'var(--bg)': 'var(--surface)'; color=TV.text; bl='3px solid transparent' }

                      return (
                        <div key={s.startMinutes}
                          className="sm-time-row"
                          onClick={() => !readOnly && setNewStart(s.startMinutes)}
                          style={{
                            background:bg, color, borderLeft:bl,
                            borderBottom: idx < timeOptions.length-1 ? `1px solid ${TV.border}` : 'none',
                            fontSize: isHour ? 12 : 11,
                            fontWeight: isSelected ? 700 : isHour ? 500 : 400,
                            cursor: readOnly ? 'default' : 'pointer',
                            opacity: readOnly && !isSelected ? .6 : 1,
                          }}
                        >
                          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                            <span style={{ width:14, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
                              {isSelected && <Ic.Check size={11} color={color} />}
                            </span>
                            <span>{s.label}</span>
                            <span style={{ fontSize:9.5, opacity:.65 }}>→ {minutesToTimeLabel(s.startMinutes + duration)}</span>
                          </div>
                          {mergePartnerAtSlot && !isSelected && (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, background:'rgba(59, 130, 246, 0.1)', color:'#60A5FA', borderRadius:4, padding:'1px 6px', fontWeight:700, flexShrink:0 }}>
                              <Ic.Layers size={9} color='#60A5FA' /> Would merge · {mergePartnerAtSlot.program} {mergePartnerAtSlot.year}-{mergePartnerAtSlot.block}
                            </span>
                          )}
                          {hasAny && !isSelected && (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, background:'rgba(239, 68, 68, 0.1)', color:'#EF4444', borderRadius:4, padding:'1px 6px', fontWeight:700, flexShrink:0 }}>
                              <Ic.Warning size={9} color='#EF4444' /> {combinedLabel}
                            </span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Faculty — redirects to Assign All which is reactive to this time/day */}
                {detailsLoadMsgs.length > 0 && (
                  <SmLoadNotes msgs={detailsLoadMsgs} title={`${newFaculty} · load after this move`} />
                )}
                <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', background:'var(--hover)', border:`1px solid ${TV.border}`, borderRadius:9, fontSize:11.5, color:TV.muted }}>
                  <Ic.User size={13} color={TV.muted} />
                  <span style={{ flex:1 }}>
                    Faculty availability for <strong style={{ color:TV.text }}>{minutesToTimeLabel(newStart)}–{minutesToTimeLabel(newEnd)} on {newDay}</strong> is shown in the{' '}
                    <button className="sm-view-link" onClick={() => setTab('batch')}>Assign All tab</button>.
                  </span>
                </div>

              </div>
            )}

            {/* ══════════════ ROOMS TAB ══════════════ */}
            {tab === 'rooms' && (
              <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

                <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', padding:'10px 14px', background:TV.pale, borderRadius:10, border:`1px solid ${TV.light}` }}>
                  <Ic.MapPin size={13} color={TV.deep} />
                  <span style={{ fontSize:12, color:TV.muted }}>Selected:</span>
                  <span style={{ fontSize:12, fontWeight:700, color:TV.deep }}>
                    {newRoom && newRoom !== 'TBA' ? newRoom : 'None (TBA)'}
                  </span>
                  {roomConflictSet.has(newRoom) && newRoom !== 'TBA' && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:5, marginLeft:'auto', fontSize:10.5, fontWeight:700, color:'#EF4444', background:'rgba(239, 68, 68, 0.1)', border:'1px solid #fca5a5', padding:'3px 9px', borderRadius:6 }}>
                      <Ic.Warning size={10} color='#EF4444' /> Occupied at this time
                    </span>
                  )}
                  {mergePreviewRooms.has(newRoom) && newRoom !== 'TBA' && !roomConflictSet.has(newRoom) && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:5, marginLeft:'auto', fontSize:10.5, fontWeight:700, color:'#60A5FA', background:'rgba(59, 130, 246, 0.1)', border:'1px solid #93c5fd', padding:'3px 9px', borderRadius:6 }}>
                      <Ic.Layers size={10} color='#60A5FA' /> Would merge at current time
                    </span>
                  )}
                </div>

                {lectureRooms.length > 0 && (
                  <div>
                    <p className="sm-field-label"><Ic.Door size={10} color={TV.muted} /> Lecture Rooms</p>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {lectureRooms.map(r => (
                        <RoomChip key={r} room={r} selected={newRoom===r} hasRoomConflict={roomConflictSet.has(r)} hasMergePreview={mergePreviewRooms.has(r)} onClick={() => !readOnly && setNewRoom(r)} />
                      ))}
                    </div>
                  </div>
                )}

                {labRooms.length > 0 && (
                  <div>
                    <p className="sm-field-label"><Ic.Door size={10} color={TV.muted} /> Lab Rooms</p>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {labRooms.map(r => (
                        <RoomChip key={r} room={r} selected={newRoom===r} hasRoomConflict={roomConflictSet.has(r)} hasMergePreview={mergePreviewRooms.has(r)} onClick={() => !readOnly && setNewRoom(r)} />
                      ))}
                    </div>
                  </div>
                )}

                {otherRooms.length > 0 && (
                  <div>
                    <p className="sm-field-label"><Ic.Door size={10} color={TV.muted} /> Other Rooms</p>
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {otherRooms.map(r => (
                        <RoomChip key={r} room={r} selected={newRoom===r} hasRoomConflict={roomConflictSet.has(r)} hasMergePreview={mergePreviewRooms.has(r)} onClick={() => !readOnly && setNewRoom(r)} />
                      ))}
                    </div>
                  </div>
                )}

                {lectureRooms.length === 0 && labRooms.length === 0 && otherRooms.length === 0 && (
                  <div className="sm-empty">
                    <div style={{ width:46, height:46, borderRadius:13, background:TV.pale, display:'flex', alignItems:'center', justifyContent:'center' }}>
                      <Ic.Door size={22} color={TV.deep} />
                    </div>
                    <p style={{ fontSize:13.5, fontWeight:700, color:TV.text, margin:0 }}>No rooms configured</p>
                    <p style={{ fontSize:12, color:TV.muted, margin:0, maxWidth:280 }}>Add rooms in Settings to enable room assignment.</p>
                  </div>
                )}
              </div>
            )}

            {/* ══════════════ CONFLICTS TAB ══════════════ */}
            {tab === 'conflicts' && (
              <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
                {(() => {
                  // Split currentConflicts into merge-partner vs real conflicts.
                  const currentMerge = currentConflicts.filter(isMergePartner)
                  const currentReal  = currentConflicts.filter(c => !isMergePartner(c))
                  const previewMerge = previewConflicts.filter(isMergePartner)
                  const previewReal  = previewConflicts.filter(c => !isMergePartner(c))

                  return (
                    <>
                      {totalConflicts === 0 && (
                        <div className="sm-empty">
                          <div style={{ width:46, height:46, borderRadius:13, background:'var(--hover)', border:'1px solid var(--meadow-border)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                            <Ic.CheckCircle size={22} color="var(--meadow)" />
                          </div>
                          <p style={{ fontSize:13.5, fontWeight:700, color:TV.text, margin:0 }}>No conflicts detected</p>
                          <p style={{ fontSize:12, color:TV.muted, margin:0, maxWidth:300 }}>This session has no room, section, or faculty conflicts with the current schedule.</p>
                        </div>
                      )}

                      {/* ── Merge-partner overlaps (current) ── */}
                      {currentMerge.length > 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 12px', background:TV.pale, border:`1px solid ${TV.light}`, borderRadius:8, fontSize:11, color:TV.muted }}>
                          <Ic.Layers size={11} color={TV.deep} />
                          <span>Shares room with merged partner <strong style={{color:TV.deep}}>{mergePartner?.program} {mergePartner?.year}-{mergePartner?.block}</strong> — expected, not a real conflict.</span>
                        </div>
                      )}

                      {/* ── Real active conflicts ── */}
                      {currentReal.length > 0 && (
                        <div>
                          <p className="sm-field-label" style={{ color:'#EF4444' }}>
                            <Ic.Warning size={10} color='#EF4444' />
                            Active Conflicts &nbsp;·&nbsp; {currentReal.length} class{currentReal.length > 1 ? 'es' : ''}
                          </p>
                          <div style={{ background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:10, padding:'10px 14px' }}>
                            <p style={{ margin:'0 0 8px', fontSize:11.5, color:'#FCA5A5' }}>
                              These conflicts exist in the current saved schedule and need to be resolved.
                            </p>
                            <ConflictTable conflicts={currentReal} />
                          </div>
                        </div>
                      )}

                      {/* ── Merge-partner overlaps (preview) ── */}
                      {previewMerge.length > 0 && (
                        <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 12px', background:TV.pale, border:`1px solid ${TV.light}`, borderRadius:8, fontSize:11, color:TV.muted }}>
                          <Ic.Layers size={11} color={TV.deep} />
                          <span>Moving here would <strong style={{color:TV.deep}}>merge</strong> this session with its block partner — both share the same room and time.</span>
                        </div>
                      )}

                      {/* ── Real proposed-slot conflicts ── */}
                      {previewReal.length > 0 && (
                        <div>
                          <p className="sm-field-label" style={{ color:SM_WARN_TEXT }}>
                            <Ic.Warning size={10} color={SM_WARN_ICON} />
                            Proposed Slot Conflicts &nbsp;·&nbsp; {previewReal.length} class{previewReal.length > 1 ? 'es' : ''}
                          </p>
                          <div style={{ background:'rgba(217, 119, 6, 0.05)', border:`1px solid ${SM_AMBER_BORDER}`, borderRadius:10, padding:'10px 14px' }}>
                            <p style={{ margin:'0 0 8px', fontSize:11.5, color:SM_AMBER_TEXT }}>
                              Your proposed changes conflict with the sessions below. Saving will force-override.
                            </p>
                            <ConflictTable conflicts={previewReal} />
                          </div>
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>
            )}

            {/* ══════════════ BATCH ASSIGN TAB ══════════════ */}
            {tab === 'batch' && (
              <SessionBatchTab
                event={event}
                evId={evId}
                merged={merged}
                readOnly={readOnly}
                onClose={onClose}
                sectionLabel={sectionLabel}
                siblingEvents={siblingEvents}
                allFacNames={allFacNames}
                rankedFaculty={rankedFaculty}
                visibleFaculty={visibleFaculty}
                isFacFiltered={isFacFiltered}
                activeFilterCount={activeFilterCount}
                facQuery={facQuery}
                setFacQuery={setFacQuery}
                facSort={facSort}
                setFacSort={setFacSort}
                facFilters={facFilters}
                setFacFilters={setFacFilters}
                facFilterOpen={facFilterOpen}
                setFacFilterOpen={setFacFilterOpen}
                clearFacFilters={clearFacFilters}
                toggleFacFilter={toggleFacFilter}
                batchFaculty={batchFaculty}
                setBatchFaculty={setBatchFaculty}
                batchSaving={batchSaving}
                batchError={batchError}
                setBatchError={setBatchError}
                batchResults={batchResults}
                setBatchResults={setBatchResults}
                handleBatchSave={handleBatchSave}
                batchConflictMap={batchConflictMap}
                batchConflictCount={batchConflictCount}
                batchFacultyStatusMap={batchFacultyStatusMap}
                facultyPrefMap={facultyPrefMap}
                selectedPref={selectedPref}
                batchPrefCount={batchPrefCount}
                facultyUnitMap={facultyUnitMap}
                facultySpecMap={facultySpecMap}
                facultyByName={facultyByName}
                homeDept={homeDept}
                selectedLoadMsgs={selectedLoadMsgs}
                setInfoFac={setInfoFac}
              />
            )}
          </div>

          {/* ── Single session tabs footer ── */}
          {tab !== 'batch' && tab !== 'merge' && (
            <div className="sm-footer">
              {error && (
                <div style={{ display:'flex', alignItems:'center', gap:8, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:9, padding:'8px 12px', marginBottom:10, fontSize:12, color:'#EF4444', fontWeight:600 }}>
                  <Ic.AlertCircle size={13} color='#EF4444' />
                  <span style={{ flex:1 }}>{error}</span>
                  <button onClick={() => setError('')} style={{ background:'none', border:'none', color:'#EF4444', cursor:'pointer', fontSize:17, lineHeight:1, padding:0, fontFamily:'inherit' }}>×</button>
                </div>
              )}

              {(() => {
                const realPreviewConflicts = previewConflicts.filter(c => !isMergePartner(c))
                const mergePreviewConflicts = previewConflicts.filter(isMergePartner)
                return (
                  <>
                    {mergePreviewConflicts.length > 0 && realPreviewConflicts.length === 0 && (
                      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', background:TV.pale, border:`1px solid ${TV.light}`, borderRadius:9, padding:'7px 12px', marginBottom:10, fontSize:11.5 }}>
                        <Ic.Layers size={12} color={TV.deep} />
                        <span style={{ color:TV.deep, fontWeight:600 }}>
                          This slot would merge with {mergePreviewConflicts.length} partner section{mergePreviewConflicts.length > 1 ? 's' : ''}
                        </span>
                        <button className="sm-view-link" onClick={() => setTab('conflicts')} style={{ marginLeft:'auto' }}>
                          View details
                        </button>
                      </div>
                    )}
                    {realPreviewConflicts.length > 0 && (
                      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap', background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:9, padding:'7px 12px', marginBottom:10, fontSize:11.5 }}>
                        <Ic.Warning size={12} color='#EF4444' />
                        <span style={{ color:'#EF4444', fontWeight:600 }}>
                          {realPreviewConflicts.length} conflict{realPreviewConflicts.length > 1 ? 's' : ''} in proposed slot
                        </span>
                        <button className="sm-view-link" onClick={() => setTab('conflicts')} style={{ marginLeft:'auto' }}>
                          View details
                        </button>
                      </div>
                    )}
                  </>
                )
              })()}

              <div style={{ display:'flex', gap:8 }}>
                {(() => {
                  const realConflicts = previewConflicts.filter(c => !isMergePartner(c))
                  const hasRealConflicts = realConflicts.length > 0
                  return (
                    <button
                      className="sm-save-btn"
                      onClick={handleSave}
                      disabled={!hasChanges || saving || readOnly}
                      style={{
                        background: !hasChanges || readOnly
                          ? 'var(--hover)'
                          : hasRealConflicts
                            ? '#EF4444'
                            : 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))',
                        color: !hasChanges || readOnly ? TV.muted : 'var(--surface)',
                        cursor: hasChanges && !saving && !readOnly ? 'pointer' : 'default',
                        opacity: saving ? .7 : 1,
                        boxShadow: hasChanges && !saving && !readOnly ? '0 4px 14px rgba(0,0,0,.3)' : 'none',
                      }}
                    >
                      {saving
                        ? <><Ic.Spin size={13} color="#fff" /> Saving…</>
                        : hasRealConflicts
                          ? <><Ic.Warning size={13} color="#fff" /> Force Override</>
                          : <><Ic.Save size={13} color={hasChanges ? 'var(--surface)' : TV.muted} /> Save Changes</>
                      }
                    </button>
                  )
                })()}
                <button className="sm-cancel-btn" onClick={onClose}>Cancel</button>
              </div>
            </div>
          )}

        </div>
      </ModalOverlay>

      {showConfirm && (
        <OverrideConfirmDialog
          event={event} newDay={newDay} newPeriod={newPeriod}
          newRoom={newRoom} newFaculty={newFaculty} conflicts={previewConflicts}
          onConfirm={() => { setShowConfirm(false); doSave(true) }}
          onCancel={() => setShowConfirm(false)}
        />
      )}

      {infoFac && (
        <FacultyInfoModal
          faculty={infoFac}
          home={homeDept}
          courseCode={event.courseCode}
          allEvents={allEvents}
          unitInfo={facultyUnitMap.get(infoFac.name)}
          availability={facultyPrefMap.get(infoFac.name)?.summary}
          isSelected={batchFaculty === infoFac.name}
          onSelect={readOnly ? undefined : () => {
            setBatchFaculty(infoFac.name); setBatchResults(null); setBatchError(''); setInfoFac(null)
          }}
          onClose={() => setInfoFac(null)}
        />
      )}
    </>
  )
}
