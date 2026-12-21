/* ─────────────────────────── helpers ─────────────────────────── */

export function parseTimeStr(tStr) {
  if (!tStr) return 7
  const parts = tStr.trim().split(/\s+/)
  if (parts.length !== 2) return 7
  const [hm, ampm] = parts
  let [h, m] = hm.split(':').map(Number)
  if (ampm.toUpperCase() === 'PM' && h !== 12) h += 12
  if (ampm.toUpperCase() === 'AM' && h === 12) h = 0
  return h + (m || 0) / 60
}

export function parsePeriodHours(period) {
  if (!period) return { start: 7, end: 8.5 }
  const parts = period.split(' - ')
  if (parts.length !== 2) return { start: 7, end: 8.5 }
  return { start: parseTimeStr(parts[0]), end: parseTimeStr(parts[1]) }
}

export function fmtHour12(h) {
  const total = Math.round(h * 60)
  const hr = Math.floor(total / 60)
  const m = total % 60
  const ap = hr < 12 ? 'AM' : 'PM'
  const h12 = hr % 12 || 12
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`
}

export const DAY_HEADER_PX = 30
export const sectionLabel = ev => `${ev.program} ${ev.year}${ev.block}`

// Where a class on the preview came from. A class with a `source` belongs to something other than the
// schedule being built right now, so it is drawn differently from this schedule's own classes:
//   approved: another program's approved schedule. Fixed, can't be moved from here.
//   attempt:  placed earlier in a failed attempt and kept in place.
export const SRC = {
  approved: {
    color: '#4F46E5', border: '1.5px solid #6366F1',
    bg: 'repeating-linear-gradient(135deg, rgba(99,102,241,.24), rgba(99,102,241,.24) 5px, rgba(99,102,241,.08) 5px, rgba(99,102,241,.08) 10px)',
    hint: "Approved by another program. It's fixed and can't be moved from here",
  },
  attempt: {
    color: 'var(--meadow-text)', border: '1.5px dotted var(--meadow)',
    bg: 'repeating-linear-gradient(135deg, var(--meadow-soft), var(--meadow-soft) 5px, transparent 5px, transparent 10px)',
    hint: 'Placed earlier in this attempt and kept in place',
  },
}
export const srcLabel = ev => ev?.source === 'approved' ? `Approved · ${ev.program}` : ev?.source === 'attempt' ? 'Kept from earlier attempt' : null
export const sessShort = ev => (/lab/i.test(ev.session || '') ? 'Lab' : /lec/i.test(ev.session || '') ? 'Lec' : ev.session || '')

/* Turn a selection {patternId, offset, room} into a full candidate: events, room list,
   and any overlap with what is already pinned in this section. */
export function resolveCandidate({ rd, req, sel, timeCfg }) {
  if (!rd || !req || !sel) return null
  const meta = (rd.allPatterns || []).find(p => p.patternId === sel.patternId)
  if (!meta) return null
  const spd = Number(timeCfg?.slots_per_day || 28)
  const startHr = Number(timeCfg?.start_time ?? 7)
  const endHr = Number(timeCfg?.end_time ?? 21)
  const incHr = (endHr - startHr) / spd
  const pat = (rd.patterns || []).find(p => p.patternId === sel.patternId)
  const timeObj = pat?.times?.find(t => t.offset === sel.offset) || null
  const st = startHr + sel.offset * incHr
  const period = timeObj ? timeObj.period : `${fmtHour12(st)} - ${fmtHour12(st + meta.durationSlots * incHr)}`
  // Keep the room the user picked even if it is busy at this time (the overlap is shown below);
  // only fall back to the server's best room when no room was picked.
  const room = timeObj ? (sel.room || timeObj.bestRoom) : (sel.room || '')
  const { start, end } = parsePeriodHours(period)

  const conflicts = []
  for (const day of meta.days) {
    for (const ev of rd.sectionSchedule || []) {
      if (ev.day !== day) continue
      const p = parsePeriodHours(ev.period)
      if (start < p.end && p.start < end) {
        conflicts.push({
          type: 'Section',
          key: `${ev.courseCode}|${ev.day}|${ev.period}`,
          text: `Overlaps ${ev.courseCode}${ev.session ? ` ${ev.session}` : ''}${ev.draft ? ' (draft)' : ''} on ${day.slice(0, 3)} ${ev.period}`,
        })
      }
    }
  }
  // Room overlap with classes of OTHER sections (pinned or pre-booked)
  const wantedRoom = sel.room || ''
  if (wantedRoom && !/^(online|tba)$/i.test(wantedRoom)) {
    for (const day of meta.days) {
      for (const ev of rd.roomEvents || []) {
        if (ev.day !== day || ev.room !== wantedRoom) continue
        const p = parsePeriodHours(ev.period)
        if (start < p.end && p.start < end) {
          if (timeObj && timeObj.eventsByRoom?.[wantedRoom]) continue // listed as free, trust the server
          conflicts.push({
            type: 'Room',
            key: `${ev.courseCode}|${ev.day}|${ev.period}|${ev.room}`,
            text: `Room ${wantedRoom} is in use by ${ev.courseCode} (${ev.program} ${ev.year}${ev.block}) on ${day.slice(0, 3)} ${ev.period}`,
          })
        }
      }
    }
  }
  // Faculty overlap with another pinned/pre-booked class taught by the selected instructor
  for (const day of meta.days) {
    for (const ev of rd.facultySchedule || []) {
      if (ev.day !== day) continue
      const p = parsePeriodHours(ev.period)
      if (start < p.end && p.start < end) {
        conflicts.push({
          type: 'Faculty',
          key: `${ev.courseCode}|${ev.day}|${ev.period}|${ev.faculty || ''}`,
          text: `${ev.faculty || 'Selected faculty'} is already teaching ${ev.courseCode} (${ev.program} ${ev.year}${ev.block}) on ${day.slice(0, 3)} ${ev.period}`,
        })
      }
    }
  }
  if (timeObj && wantedRoom && !/^(online|tba)$/i.test(wantedRoom) && !timeObj.eventsByRoom?.[wantedRoom] &&
      !conflicts.some(c => c.type === 'Room')) {
    conflicts.push({ type: 'Room', key: '', text: `Room ${wantedRoom} is not available at this time` })
  }
  if (!timeObj && conflicts.length === 0) {
    const offPolicy = !(meta.candidateOffsets || []).includes(sel.offset)
    conflicts.push({
      type: offPolicy ? 'Policy' : 'Room',
      key: '',
      text: !offPolicy
        ? 'No free room at this time'
        : 'Outside the allowed start times for this policy',
    })
  }

  // Same wording as getConflictTypes / buildConflictMap in svHelpers: "Faculty + Room + Section Conflict"
  const conflictTypes = ['Faculty', 'Room', 'Section', 'Policy'].filter(t => conflicts.some(c => c.type === t))
  const conflictLabel = conflictTypes.length ? `${conflictTypes.join(' + ')} Conflict` : ''

  return {
    patternId: meta.patternId,
    patternLabel: meta.label,
    layout: meta.layout,
    days: meta.days,
    dayIndices: meta.dayIndices,
    offset: sel.offset,
    period,
    room,
    wantedRoom,
    roomSwitched: !!(timeObj && wantedRoom && room !== wantedRoom),
    rooms: timeObj?.rooms || [],
    reasons: timeObj?.reasons || [],
    policyCompliant: timeObj ? timeObj.policyCompliant : meta.policyCompliant,
    events: timeObj ? (timeObj.eventsByRoom?.[room] || []) : [],
    conflicts,
    conflictTypes,
    conflictLabel,
    conflictFree: !!timeObj && conflicts.length === 0,
  }
}

/* Bookings of one room that overlap the candidate (checks every day / half of a split). */
export function roomOverlaps({ rd, room, candidate }) {
  if (!rd || !room || !candidate || /^(online|tba)$/i.test(room)) return []
  const out = []
  ;(candidate.days || []).forEach((day, i) => {
    const { start, end } = parsePeriodHours(candidate.partPeriods?.[i] || candidate.period)
    for (const ev of rd.roomEvents || []) {
      if (ev.day !== day || ev.room !== room) continue
      const q = parsePeriodHours(ev.period)
      if (start < q.end && q.start < end) out.push({ day, ev })
    }
  })
  return out
}

/* Free split: each half has its own day and start time. Built on top of a normal candidate
   (for its events, rooms and duration), with its own overlap checks. */
export function resolveFreeCandidate({ rd, req, base, free, days, timeCfg }) {
  if (!rd || !req || !base || !free?.parts?.length) return base
  const meta = (rd.allPatterns || []).find(p => p.patternId === base.patternId)
  if (!meta) return base
  const spd = Number(timeCfg?.slots_per_day || 28)
  const startHr = Number(timeCfg?.start_time ?? 7)
  const endHr = Number(timeCfg?.end_time ?? 21)
  const incHr = (endHr - startHr) / spd
  const dur = meta.durationSlots
  const room = free.room || base.room
  const partDays = free.parts.map(pt => days[pt.dayIdx])
  const partPeriods = free.parts.map(pt => {
    const st = startHr + pt.offset * incHr
    return `${fmtHour12(st)} - ${fmtHour12(st + dur * incHr)}`
  })

  const events = []
  free.parts.forEach((pt, i) => {
    const tmpl = (base.events || []).filter(e => e.day === base.days[i])
    const src = tmpl.length ? tmpl : [{
      courseCode: req.courseCode, session: req.sessionLabel, reqId: req.reqId, program: req.program,
      year: req.year, block: (req.blocks || [])[0], title: req.title,
    }]
    src.forEach(e => events.push({ ...e, day: partDays[i], period: partPeriods[i], room }))
  })

  const conflicts = []
  const realRoom = room && !/^(online|tba)$/i.test(room)
  free.parts.forEach((pt, i) => {
    const { start, end } = parsePeriodHours(partPeriods[i])
    const day = partDays[i]
    if (start < startHr - 1e-6 || end > endHr + 1e-6) {
      conflicts.push({ type: 'Policy', key: '', text: `Block ${i + 1} runs outside the school day` })
    }
    for (const ev of rd.sectionSchedule || []) {
      if (ev.day !== day) continue
      const q = parsePeriodHours(ev.period)
      if (start < q.end && q.start < end) {
        conflicts.push({
          type: 'Section',
          key: `${ev.courseCode}|${ev.day}|${ev.period}`,
          text: `Overlaps ${ev.courseCode}${ev.session ? ` ${ev.session}` : ''}${ev.draft ? ' (draft)' : ''} on ${day.slice(0, 3)} ${ev.period}`,
        })
      }
    }
    if (realRoom) {
      for (const ev of rd.roomEvents || []) {
        if (ev.day !== day || ev.room !== room) continue
        const q = parsePeriodHours(ev.period)
        if (start < q.end && q.start < end) {
          conflicts.push({
            type: 'Room',
            key: `${ev.courseCode}|${ev.day}|${ev.period}|${ev.room}`,
            text: `Room ${room} is in use by ${ev.courseCode} (${ev.program} ${ev.year}${ev.block}) on ${day.slice(0, 3)} ${ev.period}`,
          })
        }
      }
    }
    for (const ev of rd.facultySchedule || []) {
      if (ev.day !== day) continue
      const q = parsePeriodHours(ev.period)
      if (start < q.end && q.start < end) {
        conflicts.push({
          type: 'Faculty',
          key: `${ev.courseCode}|${ev.day}|${ev.period}|${ev.faculty || ''}`,
          text: `${ev.faculty || 'Selected faculty'} is already teaching ${ev.courseCode} (${ev.program} ${ev.year}${ev.block}) on ${day.slice(0, 3)} ${ev.period}`,
        })
      }
    }
  })
  if (free.parts.length === 2 && partDays[0] === partDays[1]) {
    const a = parsePeriodHours(partPeriods[0]); const b = parsePeriodHours(partPeriods[1])
    if (a.start < b.end && b.start < a.end) {
      conflicts.push({ type: 'Section', key: '', text: `The two blocks overlap on ${partDays[0].slice(0, 3)}` })
    }
  }

  const conflictTypes = ['Faculty', 'Room', 'Section', 'Policy'].filter(t => conflicts.some(c => c.type === t))
  const conflictLabel = conflictTypes.length ? `${conflictTypes.join(' + ')} Conflict` : ''
  const same = partPeriods[0] === partPeriods[1]
  return {
    ...base,
    days: partDays,
    dayIndices: free.parts.map(pt => pt.dayIdx),
    offset: free.parts[0].offset,
    period: partPeriods[0],
    partPeriods,
    periodLabel: same ? partPeriods[0] : partPeriods.map(x => x.replace(/:00/g, '')).join(' / '),
    room,
    wantedRoom: room,
    roomSwitched: false,
    events,
    conflicts,
    conflictTypes,
    conflictLabel,
    conflictFree: conflicts.length === 0 && events.length > 0,
    policyCompliant: false,
    custom: true,
    parts: free.parts,
    locked: free.locked || [false, false],
  }
}

export function freeFromCandidate(c) {
  if (c.custom) return { parts: c.parts, locked: c.locked || [false, false], room: c.room }
  return { parts: (c.dayIndices || []).map(d => ({ dayIdx: d, offset: c.offset })), locked: [false, false], room: c.room }
}

/* While dragging: pick the day pattern that follows the template, then snap to an allowed start time. */
export function computeDragSel({ base, partIdx, dayIdx, rawOff, allPatterns }) {
  const meta = allPatterns.find(p => p.patternId === base.patternId)
  if (!meta) return base
  let target = meta
  if (meta.dayIndices[partIdx] !== dayIdx) {
    const fam = allPatterns.filter(p =>
      p.layout === meta.layout &&
      p.durationSlots === meta.durationSlots &&
      p.dayIndices.length === meta.dayIndices.length &&
      p.dayIndices[partIdx] === dayIdx)
    if (fam.length) {
      target =
        fam.find(p => p.dayIndices.every((d, i) => i === partIdx || d === meta.dayIndices[i])) ||
        [...fam].sort((a, b) => Number(b.policyCompliant) - Number(a.policyCompliant))[0]
    }
  }
  const offs = target.candidateOffsets || []
  if (!offs.length) return base
  const offset = offs.reduce((best, o) => (Math.abs(o - rawOff) < Math.abs(best - rawOff) ? o : best), offs[0])
  return { patternId: target.patternId, offset, room: base.room }
}

/* Overlap between candidates that will be pinned together (e.g. Lec and Lab). */
export function findClash(entries) {
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      for (const a of entries[i].candidate.events || []) {
        for (const b of entries[j].candidate.events || []) {
          if (a.day !== b.day) continue
          const pa = parsePeriodHours(a.period)
          const pb = parsePeriodHours(b.period)
          if (!(pa.start < pb.end && pb.start < pa.end)) continue
          const sameSection = a.block === b.block
          const sameRoom = a.room && a.room === b.room && !/^(online|tba)$/i.test(a.room)
          if (sameSection || sameRoom) {
            return `${a.session} and ${b.session} overlap on ${a.day.slice(0, 3)} ${a.period}${sameSection ? '' : ` in ${a.room}`}. Move one of them.`
          }
        }
      }
    }
  }
  return null
}

// Stable colour per room so rooms are visually separated in the preview.
export function roomHue(name) {
  let h = 0
  const s = String(name || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360
  return h
}
export function roomStyle(name) {
  const h = roomHue(name)
  return {
    bg: `hsl(${h} 70% 50% / 0.16)`,
    border: `hsl(${h} 60% 48%)`,
    dot: `hsl(${h} 65% 48%)`,
  }
}

export const CAT_BADGE_COLORS = {
  GEC: { bg: 'rgba(59, 130, 246, 0.12)', text: '#2563EB', border: 'rgba(59, 130, 246, 0.3)' },
  MAJORS: { bg: 'var(--meadow-soft)', text: 'var(--meadow-text)', border: 'var(--meadow-border)' },
  NSTP: { bg: 'rgba(245, 158, 11, 0.12)', text: '#D97706', border: 'rgba(245, 158, 11, 0.3)' },
  PE: { bg: 'rgba(168, 85, 247, 0.12)', text: '#9333EA', border: 'rgba(168, 85, 247, 0.3)' },
  PRACTICUM: { bg: 'rgba(20, 184, 166, 0.12)', text: '#0D9488', border: 'rgba(20, 184, 166, 0.3)' },
}

export const HOUR_PX = 58 // preview height per hour

/* Combine or split lecture blocks on this screen, per category.
   mode: null/undefined = follow Settings, true = pair blocks (A + B placed as one class,
   same days / time / room), false = one class per block. Labs and practicum are never touched. */
export function makeLecReq(base, blks) {
  const merged = blks.length > 1
  return {
    ...base,
    blocks: blks,
    merged,
    reqId: `${base.program}::${base.year}::${base.courseCode}::${blks.join('+')}::lecture`,
    blockLabel: merged ? `Blocks ${blks.join(' & ')} (Merged)` : `Block ${blks[0]}`,
  }
}

export function applyMergeModes(reqs, modes) {
  if (!modes || !Object.values(modes).some(v => v === true || v === false)) return reqs
  const out = []
  let i = 0
  while (i < reqs.length) {
    const r = reqs[i]
    const m = modes[r.category]
    if (r.reqType !== 'lecture' || (m !== true && m !== false)) { out.push(r); i++; continue }
    if (m === false) {
      if (r.merged) (r.blocks || []).forEach(b => out.push(makeLecReq(r, [b])))
      else out.push(r)
      i++
      continue
    }
    if (r.merged) { out.push(r); i++; continue }
    const n = reqs[i + 1]
    if (n && n.reqType === 'lecture' && !n.merged && n.category === r.category
        && n.courseCode === r.courseCode && n.program === r.program && n.year === r.year) {
      out.push(makeLecReq(r, [...(r.blocks || []), ...(n.blocks || [])]))
      i += 2
    } else { out.push(r); i++ }
  }
  return out
}

/* Side-by-side lanes for blocks that overlap in time on one day.
   items: [{ id, start, end }] -> { [id]: { lane, count } } (count = lanes in that overlap group) */
export function computeLanes(items) {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end)
  const out = {}
  let cluster = []
  let laneEnds = []
  let clusterEnd = -1
  const flush = () => {
    cluster.forEach(c => { out[c.id] = { lane: c.lane, count: laneEnds.length } })
    cluster = []
    laneEnds = []
    clusterEnd = -1
  }
  for (const it of sorted) {
    if (cluster.length && it.start >= clusterEnd - 1e-6) flush()
    let lane = laneEnds.findIndex(e => e <= it.start + 1e-6)
    if (lane < 0) { lane = laneEnds.length; laneEnds.push(it.end) } else laneEnds[lane] = it.end
    cluster.push({ id: it.id, lane })
    clusterEnd = Math.max(clusterEnd, it.end)
  }
  flush()
  return out
}

/* Panel layout (widths + collapsed state) is remembered on this device */
export const LAYOUT_KEY = 'assigna.manualPlacement.layout.v1'
export const LEFT_DEFAULT = 290
export const RIGHT_DEFAULT = 380
export const clampNum = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
export function loadLayout() {
  const d = { leftW: LEFT_DEFAULT, rightW: RIGHT_DEFAULT, leftCollapsed: false, rightCollapsed: false }
  try {
    const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) || 'null')
    if (!v) return d
    return {
      leftW: clampNum(Number(v.leftW) || LEFT_DEFAULT, 220, 520),
      rightW: clampNum(Number(v.rightW) || RIGHT_DEFAULT, 300, 620),
      leftCollapsed: !!v.leftCollapsed,
      rightCollapsed: !!v.rightCollapsed,
    }
  } catch {
    return d
  }
}

/* ───── Auto-fill: names, filter labels, and the per-group "Advanced options" editor ───── */
export const CAT_NAMES = { GEC: 'GEC & MAT', MAJORS: 'Major courses', NSTP: 'NSTP', PE: 'PE / PATHFIT' }
export const catName = k => CAT_NAMES[k] || k
export const STATUS_NAMES = { UNPINNED: 'Unpinned', TODO: 'Not placed yet', LOCKED: 'Pinned', AUTO: 'Left to auto' }
export const dayShort = d => String(d).slice(0, 3)

/** What a group's options look like when nothing is customised ("Rules" = follow Settings). */
export const AUTO_CAT_DEFAULT = { days: [], timeOfDay: '', timeStrength: 'prefer', timeFrom: 12, timeTo: 21, anyStart: false, spread: null, strictLunch: null, relax: null, peEdge: null }

/** The part of one group's options the backend needs, or null when it follows the rules. */
export function autoOverrideFor(e) {
  if (!e) return null
  const o = {}
  if (e.days?.length) o.days = e.days
  if (e.timeOfDay) {
    o.timeOfDay = e.timeOfDay
    if (e.timeOfDay !== 'any') o.timeStrength = e.timeStrength || 'prefer'
    if (e.timeOfDay === 'custom') { o.timeFrom = e.timeFrom; o.timeTo = e.timeTo }
  }
  if (e.anyStart) o.anyStart = true
  if (e.spread !== null && e.spread !== undefined) o.spread = !!e.spread
  // Same strict lunch rule as Settings > Merging and lunch (null = follow Settings)
  if (e.strictLunch !== null && e.strictLunch !== undefined) o.strictLunch = !!e.strictLunch
  // Same as Settings > Bend the patterns (null = follow Settings)
  if (e.relax !== null && e.relax !== undefined) o.relax = !!e.relax
  // PE only: 'strict' = start or end of the day only, 'flexible' = anywhere (null = follow Settings)
  if (e.peEdge === 'strict' || e.peEdge === 'flexible') o.peEdge = e.peEdge
  return Object.keys(o).length ? o : null
}

/** Plain-English list of what a group's options change. */
export function describeAutoOverride(e) {
  const o = autoOverrideFor(e)
  if (!o) return []
  const out = []
  if (o.days) out.push(`Only ${o.days.map(dayShort).join(', ')}`)
  if (o.timeOfDay === 'any') out.push('Any time of day')
  else if (o.timeOfDay) {
    const strict = o.timeStrength === 'only'
    const w = o.timeOfDay === 'custom' ? `starting ${fmtHour12(o.timeFrom)} to ${fmtHour12(o.timeTo)}` : o.timeOfDay === 'morning' ? 'in the morning' : 'in the afternoon'
    out.push(strict ? `Only ${w}` : `${w[0].toUpperCase()}${w.slice(1)} preferred`)
  }
  if (o.anyStart) out.push('Any start time')
  if (o.spread === true) out.push('Spread across days')
  if (o.spread === false) out.push('No spreading')
  if (o.strictLunch === true) out.push('Strict lunch')
  if (o.strictLunch === false) out.push('Lunch not strict')
  if (o.relax === true) out.push('Long block on other days allowed')
  if (o.relax === false) out.push('Patterns only')
  if (o.peEdge === 'strict') out.push('Start or end of the day only')
  if (o.peEdge === 'flexible') out.push('Any time of the day')
  return out
}

/** Why a group's options cannot be used, or ''. */
export function autoOptionError(e) {
  if (e?.timeOfDay === 'custom' && !(Number(e.timeTo) > Number(e.timeFrom))) return 'The custom time window must end after it starts.'
  return ''
}

/* What the dean's Settings say for one category, as short phrases. Coordinators cannot edit
   these, so the options below show them next to each label. Returns null if not provided. */
export function deanRuleNotes(cat) {
  if (!cat) return null
  const s3 = d => String(d).slice(0, 3)
  let days
  if (cat.mode === 'templates') {
    days = (cat.templates || []).map(x => (x.layout === 'mirrored' ? `${s3(x.days[0])}+${s3(x.days[1])}` : `${s3(x.days[0])} full`)).join(', ') || 'none set'
  } else {
    days = (cat.allowedDays || []).map(s3).join(', ') || 'any day'
    if ((cat.dayPairs || []).length) days += ` · pairs ${cat.dayPairs.map(([a, b]) => `${s3(a)}/${s3(b)}`).join(', ')}`
  }
  const tod = cat.timeOfDay || 'any'
  const strength = cat.timeStrength === 'only' ? 'only' : 'preferred'
  const time = tod === 'any'
    ? 'any time'
    : tod === 'custom'
      ? `${fmtHour12(cat.timeFrom ?? 0)} to ${fmtHour12(cat.timeTo ?? 24)} starts, ${strength}`
      : `${tod === 'morning' ? 'mornings' : 'afternoons'} ${strength}`
  return {
    days,
    time,
    start: (cat.startTimes || []).length ? `${cat.startTimes.length} fixed start times` : 'any 30-minute slot',
    spread: cat.spreadDays ? 'on' : 'off',
    relax: cat.allowRelaxation ? 'on' : 'off',
    lunch: cat.strictLunch ? 'strict' : 'flexible',
    edge: cat.edgeRule === 'only' ? 'only the start or end of the day' : cat.edgeRule === 'any' ? 'any time of the day' : 'prefers the start or end of the day',
    merge: cat.mergeBlocks ? (cat.strictMerge ? 'blocks merge, must merge' : 'blocks merge') : 'blocks not merged',
  }
}

/* Guided tour for the Manual Placement screen. CoordSchedulerPage passes this to useTour();
   each target is an id on an element in this file. */
export const MANUAL_TOUR_STEPS = [
  {
    target: '#tour-mpm-progress',
    title: 'Manual Placement',
    content: 'Pin the classes you care about and let the solver place the rest around them. This bar tracks pinned vs. remaining classes, and your work is saved automatically as you go.',
    placement: 'bottom',
    disableBeacon: true,
  },
  {
    target: '#tour-mpm-loadplan',
    title: 'Load Plan integration',
    content: 'Keep Load Plan ON to pre-select each section’s planned faculty and automatically avoid faculty overlaps when picking or auto-filling slots. Click Open to edit the Load Plan anytime, or toggle Off to plot freely.',
    placement: 'bottom',
  },
  {
    target: '#tour-mpm-queue',
    title: 'Your classes',
    content: 'Every class that needs a slot is listed here. Click one to work on it, use search and filters to narrow down the list, and look for the green tick on classes you have already pinned.',
    placement: 'right',
  },
  {
    target: '#tour-mpm-autofill',
    title: 'Auto-fill shown',
    content: 'Short on time? Auto-fill places the classes shown in the list one by one into conflict-free slots — respecting each class’s Load Plan or selected faculty so instructors are never double-booked.',
    placement: 'right',
  },
  {
    target: '#tour-mpm-preview',
    title: 'Weekly preview',
    content: 'Shows your active option as a dashed block (with room and faculty surname) alongside already-placed classes. Drag any block to move it; Faculty, Room, Section, and Policy clashes appear immediately in the status strip.',
    placement: 'center',
  },
  {
    target: '#tour-mpm-faculty',
    title: 'Smart faculty assignment',
    content: 'Assign or change the instructor here — Lecture and Lab sessions of the same section stay linked. Open the side drawer to see slot-aware Best Match rankings, unit load meters, and click Info to inspect any faculty’s schedule and specializations.',
    placement: 'left',
  },
  {
    target: '#tour-mpm-picker',
    title: 'Pick a slot',
    content: 'Recommended shows the best conflict-free options for the class and its selected faculty, while Browse all lists every free slot. Turn on "Outside policy" if you need days or times outside your default rules.',
    placement: 'left',
  },
  {
    target: '#tour-mpm-pin',
    title: 'Pin it',
    content: 'Pinning locks this class into its chosen day, time, room, and faculty. The solver keeps your pins fixed and schedules everything else around them.',
    placement: 'top',
  },
  {
    target: '#tour-mpm-nav',
    title: 'Move between classes',
    content: 'Step to the previous or next class, or skip one to let the solver place it automatically. You can always come back to any class later.',
    placement: 'top',
  },
  {
    target: '#tour-mpm-finish',
    title: 'Generate',
    content: 'When you are happy with your pins, press this to generate the full schedule. Anything left unpinned is placed automatically around your pinned classes.',
    placement: 'top',
  },
]
