import { getEventId } from '../components/schedule-view/svHelpers'
import { getLunchWindow, fmtWindowFull } from './workloadRules'

export const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const CATEGORY_ORDER = ['NSTP', 'GEC', 'PE', 'MAJORS']

export const DEFAULT_SCHEDULING_POLICY = {
  version: 1,
  maxSessionsPerDay: 2,
  categories: {
    NSTP: {
      label: 'NSTP',
      match: { prefixes: [], contains: ['NSTP'] },
      mode: 'flexible',
      allowedDays: ['Friday', 'Saturday'],
      dayPairs: [],
      templates: [],
      startTimes: [9.0, 13.0, 15.0],
      mergeBlocks: true,
      allowRelaxation: false,
      strictMerge: false,
      strictLunch: false,
    },
    GEC: {
      label: 'GEC & MAT',
      match: { prefixes: ['GEC', 'MAT'], contains: [] },
      mode: 'flexible',
      allowedDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'],
      dayPairs: [['Monday', 'Tuesday'], ['Wednesday', 'Thursday']],
      templates: [
        { days: ['Monday', 'Tuesday'], layout: 'mirrored' },
        { days: ['Wednesday'], layout: 'full' },
        { days: ['Thursday', 'Friday'], layout: 'mirrored' },
        { days: ['Saturday'], layout: 'full' },
      ],
      startTimes: [7.0, 8.5, 10.0, 12.5, 14.0, 15.5, 17.5, 19.0],
      mergeBlocks: true,
      allowRelaxation: false,
      strictMerge: false,
      strictLunch: false,
    },
    PE: {
      label: 'PE / PATHFIT',
      match: { prefixes: [], contains: ['PE', 'PATHFIT'] },
      mode: 'flexible',
      allowedDays: [...ALL_DAYS],
      dayPairs: [],
      templates: [],
      startTimes: [],
      mergeBlocks: true,
      allowRelaxation: false,
      strictMerge: false,
      strictLunch: false,
    },
    MAJORS: {
      label: 'Major Courses',
      match: { prefixes: [], contains: [] },
      mode: 'templates',
      allowedDays: [...ALL_DAYS],
      dayPairs: [],
      templates: [
        { days: ['Monday', 'Tuesday'], layout: 'mirrored' },
        { days: ['Wednesday'], layout: 'full' },
        { days: ['Thursday', 'Friday'], layout: 'mirrored' },
        { days: ['Saturday'], layout: 'full' },
      ],
      startTimes: [],
      mergeBlocks: false,
      allowRelaxation: true,
      strictMerge: false,
      strictLunch: false,
    },
  },
}

export const DEVIATION_META = {
  day_pattern: {
    label: 'Day / Pattern Rule',
    shortLabel: 'Day Pattern',
    color: '#D97706',
    bg: 'rgba(245, 158, 11, 0.10)',
    border: 'rgba(245, 158, 11, 0.35)',
  },
  start_time: {
    label: 'Start Time Window',
    shortLabel: 'Start Time',
    color: '#D97706',
    bg: 'rgba(245, 158, 11, 0.10)',
    border: 'rgba(245, 158, 11, 0.35)',
  },
  unmerged_block: {
    label: 'Unmerged Block Pair',
    shortLabel: 'Unmerged Block',
    color: '#2563EB',
    bg: 'rgba(59, 130, 246, 0.10)',
    border: 'rgba(59, 130, 246, 0.32)',
  },
  preferred_room: {
    label: 'Preferred Room Changed',
    shortLabel: 'Preferred Room',
    color: '#7C3AED',
    bg: 'rgba(124, 58, 237, 0.10)',
    border: 'rgba(124, 58, 237, 0.32)',
  },
  daily_limit: {
    label: 'Max Classes / Day Exceeded',
    shortLabel: 'Daily Cap',
    color: '#DC2626',
    bg: 'rgba(239, 68, 68, 0.10)',
    border: 'rgba(239, 68, 68, 0.35)',
  },
  lunch_overlap: {
    label: 'Lunch Window Overlap',
    shortLabel: 'Lunch Overlap',
    color: '#0284C7',
    bg: 'rgba(14, 165, 233, 0.10)',
    border: 'rgba(14, 165, 233, 0.32)',
  },
  unassigned_faculty: {
    label: 'Unassigned Faculty (TBA)',
    shortLabel: 'Unassigned',
    color: '#B45309',
    bg: 'rgba(245, 158, 11, 0.10)',
    border: 'rgba(245, 158, 11, 0.32)',
  },
  phase_relaxed: {
    label: 'Solver Tier Relaxation',
    shortLabel: 'Phase Relaxed',
    color: '#D97706',
    bg: 'rgba(245, 158, 11, 0.10)',
    border: 'rgba(245, 158, 11, 0.35)',
  },
}

/**
 * Turns whatever the app has for "the policy" into one complete, usable policy.
 *
 * The settings endpoint answers { policy, default }, not the bare policy. Handing
 * that wrapper straight to the audit used to make it quietly fall back to the
 * built-in defaults and report "violations" of rules nobody had set. So this
 * unwraps it, and fills any missing field from the defaults (like the server's
 * normalize_policy does), so a partial or older saved policy still works.
 *
 * `usedDefault` is true only when there was NO usable policy at all.
 */
export function resolveAuditPolicy(raw) {
  let p = raw
  if (p && !p.categories && p.policy) p = p.policy
  if (!p || !p.categories) return { policy: DEFAULT_SCHEDULING_POLICY, usedDefault: true }
  const categories = {}
  for (const key of CATEGORY_ORDER) {
    categories[key] = { ...DEFAULT_SCHEDULING_POLICY.categories[key], ...(p.categories[key] || {}) }
  }
  return { policy: { ...DEFAULT_SCHEDULING_POLICY, ...p, categories }, usedDefault: false }
}

/** Kept so existing imports of `resolvePolicy` keep working. */
export const resolvePolicy = policy => resolveAuditPolicy(policy).policy

export function classifyCourseCode(code, policy) {
  const pol = resolveAuditPolicy(policy).policy
  const up = String(code || '').trim().toUpperCase()
  for (const key of CATEGORY_ORDER) {
    if (key === 'MAJORS') break
    const m = pol.categories?.[key]?.match || {}
    if ((m.prefixes || []).some(p => up.startsWith(String(p).toUpperCase()))) return key
    if ((m.contains || []).some(s => up.includes(String(s).toUpperCase()))) return key
  }
  return 'MAJORS'
}

export function parseClockHour(timeStr) {
  if (!timeStr) return null
  const parts = String(timeStr).trim().split(/\s+/)
  if (parts.length !== 2) return null
  const [hm, ampmRaw] = parts
  const [hStr, mStr] = hm.split(':')
  let h = parseInt(hStr, 10)
  const m = parseInt(mStr, 10)
  if (Number.isNaN(h) || Number.isNaN(m)) return null
  const ap = ampmRaw.toUpperCase()
  if (ap === 'PM' && h !== 12) h += 12
  if (ap === 'AM' && h === 12) h = 0
  return h + m / 60
}

export function parsePeriodHours(period) {
  if (!period || !String(period).includes(' - ')) return null
  const [a, b] = String(period).split(' - ')
  const sh = parseClockHour(a)
  const eh = parseClockHour(b)
  if (sh == null || eh == null || eh <= sh) return null
  return [sh, eh]
}

export function fmtHourLabel(h) {
  const hr = Math.floor(h)
  const mm = Math.round((h - hr) * 60)
  const ap = hr < 12 ? 'AM' : 'PM'
  const h12 = hr % 12 || 12
  return `${h12}:${String(mm).padStart(2, '0')} ${ap}`
}

export function describeCategoryRule(cat) {
  if (!cat) return ''
  const short = d => String(d).slice(0, 3)
  let txt = ''
  if (cat.mode === 'templates') {
    const parts = (cat.templates || []).map(t =>
      t.layout === 'mirrored' && t.days?.length === 2
        ? `${short(t.days[0])}+${short(t.days[1])} mirrored`
        : `${short(t.days?.[0] || '?')} full`
    )
    txt = parts.length ? `Templates: ${parts.join(', ')}` : 'Templates: none'
  } else {
    txt = `Allowed days: ${(cat.allowedDays || []).map(short).join(', ') || 'any'}`
    if (cat.dayPairs?.length) {
      txt += ` · Paired: ${cat.dayPairs.map(p => `${short(p[0])}+${short(p[1])}`).join(', ')}`
    }
  }
  if (cat.startTimes?.length) {
    txt += ` · ${cat.startTimes.length} fixed start times`
  }
  return txt
}

/**
 * Treats back-to-back sessions of the SAME requirement as ONE physical block.
 *
 * A 3-hr class held as 8:30-10:00 + 10:00-11:30 on the same day, in the same
 * room, is a single "full" block to students — not a 2-day split. The audit
 * used to count raw rows, so those halves looked like `Wed + Wed` and failed
 * every template / paired-day / start-time check even though the placement was
 * valid. This collapses each contiguous run into one virtual event; the
 * originals are kept in `_sourceEvents` so badges still land on every card.
 *
 * Only exactly-adjacent halves merge (end === next start). Different day,
 * different room, a gap, or an overlap all stay separate.
 */
export function coalesceContiguousEvents(events = []) {
  const EPS = 1e-6
  const groups = new Map()
  const out = []

  for (const ev of events) {
    const rng = parsePeriodHours(ev?.period)
    const day = String(ev?.day || '').trim()
    if (!ev || !rng || !day) {
      out.push(ev)
      continue
    }
    const key = [
      String(ev.program || '').trim(),
      String(ev.year || '').trim(),
      String(ev.block || '').trim(),
      String(ev.courseCode || ev.baseCourseCode || '').trim().toUpperCase(),
      String(ev.session || 'Lecture').trim().toLowerCase(),
      day,
      String(ev.room || '').trim().toLowerCase(),
    ].join('|')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ ev, start: rng[0], end: rng[1] })
  }

  for (const list of groups.values()) {
    list.sort((a, b) => a.start - b.start)
    let run = [list[0]]
    const flush = () => {
      if (run.length === 1) {
        out.push(run[0].ev)
      } else {
        const first = run[0].ev
        const start = run[0].start
        const end = run[run.length - 1].end
        out.push({
          ...first,
          period: `${fmtHourLabel(start)} - ${fmtHourLabel(end)}`,
          units: run.reduce((sum, r) => sum + (Number(r.ev.units) || 0), 0),
          manualLocked: run.some(r => Boolean(r.ev.manualLocked)),
          _coalesced: true,
          _sourceEvents: run.map(r => r.ev),
        })
      }
    }
    for (let i = 1; i < list.length; i++) {
      const prev = run[run.length - 1]
      if (Math.abs(list[i].start - prev.end) < EPS) {
        run.push(list[i])
      } else {
        flush()
        run = [list[i]]
      }
    }
    flush()
  }
  return out
}

/**
 * Audits a schedule array against the active scheduling policy and course metadata.
 * Returns { compliant, deviationCount, warnCount, infoCount, countsByType, items, byEventId }.
 */
export function auditSchedulePolicy(events = [], policy = null, courses = [], relaxedPhases = []) {
  const { policy: pol, usedDefault: usedDefaultPolicy } = resolveAuditPolicy(policy)
  const cats = pol.categories || DEFAULT_SCHEDULING_POLICY.categories

  const courseByCode = new Map()
  for (const c of courses || []) {
    const k = String(c?.courseCode || '').trim().toUpperCase()
    if (k) courseByCode.set(k, c)
  }

  const items = []
  const byEventId = new Map()

  function attachToEvents(evList, note) {
    // Virtual (coalesced) events fan back out to the real cards they stand for
    const realEvents = evList.flatMap(e => e?._sourceEvents || [e])
    for (const ev of realEvents) {
      const keys = new Set([getEventId(ev), ev?.schedule_id != null ? String(ev.schedule_id) : null].filter(Boolean))
      for (const k of keys) {
        let entry = byEventId.get(k)
        if (!entry) {
          entry = { notes: [], hasWarn: false, primaryLabel: '' }
          byEventId.set(k, entry)
        }
        // Avoid duplicate identical notes on the same event
        if (!entry.notes.some(n => n.type === note.type && n.reason === note.reason)) {
          entry.notes.push(note)
          if (note.severity === 'warn') entry.hasWarn = true
          if (!entry.primaryLabel) entry.primaryLabel = DEVIATION_META[note.type]?.shortLabel || 'Policy Note'
        }
      }
    }
  }

  function pushDeviation(evList, item) {
    const id = `${item.type}|${item.courseCode}|${item.section}|${item.day}|${item.period}|${items.length}`
    const firstEv = evList[0]?._sourceEvents?.[0] || evList[0] || null
    const fullItem = {
      ...item,
      id,
      typeLabel: DEVIATION_META[item.type]?.label || item.type,
      shortLabel: DEVIATION_META[item.type]?.shortLabel || item.type,
      eventKey: firstEv ? getEventId(firstEv) : null,
      eventRef: firstEv,
    }
    items.push(fullItem)
    if (evList.length > 0) {
      attachToEvents(evList, fullItem)
    }
  }

  // 1. Solver phase-level relaxations (if provided from generation result)
  for (const rp of relaxedPhases || []) {
    const phaseName = rp.phase || 'Phase'
    const tier = rp.tier || 1
    pushDeviation([], {
      type: 'phase_relaxed',
      severity: 'warn',
      title: `${phaseName} solved at Relaxed Tier ${tier}`,
      reason: rp.reason || `Solver relaxed strict template rules in ${phaseName} to fit all sections.`,
      expected: 'Tier 0 strict template pattern',
      actual: `Tier ${tier} relaxed placement`,
      courseCode: phaseName,
      section: 'Phase-wide',
      day: '—',
      period: '—',
      room: '—',
      category: phaseName.includes('MAJORS') ? 'MAJORS' : phaseName,
    })
  }

  const rawActiveEvents = (events || []).filter(e => e && !e._isOtherProgram)
  // Back-to-back halves of one requirement count as ONE block (see helper above)
  const activeEvents = coalesceContiguousEvents(rawActiveEvents)

  // Group by requirement: prog|yr|blk|code|session
  const reqGroups = new Map()
  // Group by shared slot: code|session|day|period|room
  const slotGroups = new Map()
  // Group physical requirements by section-day: prog|yr|blk|day
  const sectionDayReqs = new Map()
  const sectionDayEvents = new Map()

  for (const ev of activeEvents) {
    const code = String(ev.courseCode || ev.baseCourseCode || '').trim()
    const prog = String(ev.program || '').trim()
    const yr = String(ev.year || '').trim()
    const blk = String(ev.block || '').trim()
    const sess = String(ev.session || 'Lecture').trim()
    const day = String(ev.day || '').trim()
    const period = String(ev.period || '').trim()
    const room = String(ev.room || '').trim()

    const rKey = `${prog}|${yr}|${blk}|${code}|${sess}`
    if (!reqGroups.has(rKey)) reqGroups.set(rKey, [])
    reqGroups.get(rKey).push(ev)

    if (room && !['online', 'tba'].includes(room.toLowerCase())) {
      const sKey = `${code.toUpperCase()}|${sess.toLowerCase()}|${day}|${period}|${room}`
      if (!slotGroups.has(sKey)) slotGroups.set(sKey, [])
      slotGroups.get(sKey).push(ev)

      if (day) {
        const sdKey = `${prog}|${yr}|${blk}|${day}`
        if (!sectionDayReqs.has(sdKey)) {
          sectionDayReqs.set(sdKey, new Set())
          sectionDayEvents.set(sdKey, [])
        }
        sectionDayReqs.get(sdKey).add(`${code}|${sess}`)
        sectionDayEvents.get(sdKey).push(ev)
      }
    }
  }

  // Check each requirement
  for (const [rKey, evs] of reqGroups.entries()) {
    const [prog, yr, blk, code, sess] = rKey.split('|')
    const isOnlineOnly =
      sess.toLowerCase().includes('practicum') ||
      (evs.length > 0 && evs.every(e => String(e.room || '').trim().toLowerCase() === 'online'))
    if (isOnlineOnly) continue

    const catKey = classifyCourseCode(code, pol)
    const isLec = sess.toLowerCase() === 'lecture'
    const effCatKey = isLec || ['GEC', 'NSTP', 'PE'].includes(catKey) ? catKey : 'MAJORS'
    const catCfg = cats[effCatKey] || cats.MAJORS || {}
    const catLabel = catCfg.label || effCatKey
    const secLabel = `${prog} ${yr}-${blk}`.trim()
    const firstEv = evs[0]
    const isManual = evs.some(e => Boolean(e.manualLocked))
    const manualTag = isManual ? ' (Manual Pick)' : ''

    const mode = catCfg.mode || 'flexible'
    const daysUsed = evs.map(e => String(e.day || '')).filter(Boolean)
    const periodsUsed = evs.map(e => String(e.period || '')).filter(Boolean)

    // A. Template / Day Pattern compliance
    if (mode === 'templates') {
      const tpls = catCfg.templates || []
      if (tpls.length > 0) {
        let matched = false
        if (evs.length === 2) {
          const dPair = [...daysUsed].sort((a, b) => ALL_DAYS.indexOf(a) - ALL_DAYS.indexOf(b))
          const samePeriod = new Set(periodsUsed).size === 1
          matched = tpls.some(
            t =>
              t.layout === 'mirrored' &&
              t.days?.length === 2 &&
              t.days[0] === dPair[0] &&
              t.days[1] === dPair[1] &&
              samePeriod
          )
        } else if (evs.length === 1) {
          const dSingle = daysUsed[0] || ''
          const rng = parsePeriodHours(periodsUsed[0])
          const durHrs = rng ? rng[1] - rng[0] : Number(firstEv.units || 0)
          matched = tpls.some(
            t =>
              (t.layout === 'full' && t.days?.[0] === dSingle) ||
              (durHrs < 2.0 && (t.days || []).includes(dSingle))
          )
        }
        if (!matched) {
          const expStr = describeCategoryRule(catCfg)
          const actStr = evs.map(e => `${String(e.day || '?').slice(0, 3)} ${e.period || ''}`).join(' + ')
          pushDeviation(evs, {
            type: 'day_pattern',
            severity: 'warn',
            title: `${code} (${secLabel}) — Template Pattern Not Followed${manualTag}`,
            reason: `Placed as [${actStr}], which does not match ${catLabel}'s configured templates.`,
            expected: expStr,
            actual: actStr,
            courseCode: code,
            section: secLabel,
            program: prog,
            year: yr,
            block: blk,
            session: sess,
            day: firstEv.day || '',
            period: firstEv.period || '',
            room: firstEv.room || '',
            schedule_id: firstEv.schedule_id,
            category: effCatKey,
            manualLocked: isManual,
          })
        }
      }
    } else {
      const allowedDays = catCfg.allowedDays || []
      if (allowedDays.length > 0) {
        const badDays = daysUsed.filter(d => !allowedDays.includes(d))
        if (badDays.length > 0) {
          const expStr = allowedDays.map(d => d.slice(0, 3)).join(', ')
          const actStr = daysUsed.join(', ')
          pushDeviation(evs, {
            type: 'day_pattern',
            severity: 'warn',
            title: `${code} (${secLabel}) — Day Outside Allowed Policy${manualTag}`,
            reason: `Scheduled on ${badDays.join(', ')}, but ${catLabel} policy only allows ${expStr}.`,
            expected: `Allowed: ${expStr}`,
            actual: actStr,
            courseCode: code,
            section: secLabel,
            program: prog,
            year: yr,
            block: blk,
            session: sess,
            day: badDays[0],
            period: firstEv.period || '',
            room: firstEv.room || '',
            schedule_id: firstEv.schedule_id,
            category: effCatKey,
            manualLocked: isManual,
          })
        }
      }

      const dayPairs = catCfg.dayPairs || []
      if (evs.length === 2 && dayPairs.length > 0) {
        const dPair = [...daysUsed].sort((a, b) => ALL_DAYS.indexOf(a) - ALL_DAYS.indexOf(b))
        const pairOk = dayPairs.some(p => p[0] === dPair[0] && p[1] === dPair[1])
        const sameTime = new Set(periodsUsed).size === 1
        if (!pairOk || !sameTime) {
          const expPairs = dayPairs.map(p => `${p[0].slice(0, 3)}+${p[1].slice(0, 3)}`).join(', ')
          const actStr = evs.map(e => `${String(e.day || '?').slice(0, 3)} (${e.period || ''})`).join(' & ')
          const why = !pairOk
            ? `Split across ${dPair[0]?.slice(0, 3)}+${dPair[1]?.slice(0, 3)} instead of configured day pairs (${expPairs}).`
            : `Split sessions on ${dPair[0]?.slice(0, 3)}+${dPair[1]?.slice(0, 3)} have different times instead of mirrored times.`
          pushDeviation(evs, {
            type: 'day_pattern',
            severity: 'warn',
            title: `${code} (${secLabel}) — Paired Day Rule Not Followed${manualTag}`,
            reason: why,
            expected: `Paired days (${expPairs}) at identical times`,
            actual: actStr,
            courseCode: code,
            section: secLabel,
            program: prog,
            year: yr,
            block: blk,
            session: sess,
            day: firstEv.day || '',
            period: firstEv.period || '',
            room: firstEv.room || '',
            schedule_id: firstEv.schedule_id,
            category: effCatKey,
            manualLocked: isManual,
          })
        }
      }
    }

    // B. Fixed Start Time check
    const fixedStarts = catCfg.startTimes || []
    if (fixedStarts.length > 0 && isLec) {
      const allowedSet = new Set(fixedStarts.map(x => Math.round(Number(x) * 2) / 2))
      for (const e of evs) {
        const rng = parsePeriodHours(e.period)
        if (!rng) continue
        const sh = Math.round(rng[0] * 2) / 2
        if (!allowedSet.has(sh)) {
          const expTimes =
            fixedStarts
              .slice(0, 6)
              .map(fmtHourLabel)
              .join(', ') + (fixedStarts.length > 6 ? '…' : '')
          pushDeviation([e], {
            type: 'start_time',
            severity: 'warn',
            title: `${code} (${secLabel}) — Start Time Outside Fixed Policy${manualTag}`,
            reason: `Starts at ${fmtHourLabel(sh)} on ${e.day}, outside ${catLabel}'s fixed start times.`,
            expected: expTimes,
            actual: `${String(e.day || '').slice(0, 3)} ${e.period}`,
            courseCode: code,
            section: secLabel,
            program: prog,
            year: yr,
            block: blk,
            session: sess,
            day: e.day || '',
            period: e.period || '',
            room: e.room || '',
            schedule_id: e.schedule_id,
            category: effCatKey,
            manualLocked: isManual,
          })
        }
      }
    }

    // C. Block Merging check
    const cMeta = courseByCode.get(code.toUpperCase())
    if (catCfg.mergeBlocks && isLec && cMeta) {
      const numBlocks = Number(cMeta.blocks || 1)
      const sKey = `${code.toUpperCase()}|${sess.toLowerCase()}|${firstEv.day || ''}|${firstEv.period || ''}|${firstEv.room || ''}`
      const partners = (slotGroups.get(sKey) || []).filter(o => String(o.block || '') !== blk)
      if (partners.length === 0 && numBlocks >= 2 && blk) {
        const blkIdx = blk.toUpperCase().charCodeAt(0) - 65
        const isOddLast = numBlocks % 2 === 1 && blkIdx === numBlocks - 1
        if (!isOddLast) {
          const partnerLetter = String.fromCharCode(65 + (blkIdx % 2 === 0 ? blkIdx + 1 : blkIdx - 1))
          pushDeviation(evs, {
            type: 'unmerged_block',
            severity: 'warn',
            title: `${code} (${secLabel}) — Not Merged with Block ${partnerLetter}${manualTag}`,
            strict: Boolean(catCfg.strictMerge),
            reason: `${catLabel} policy merges block pairs (A+B, C+D), but Block ${blk} is running separately from Block ${partnerLetter}.` +
              (catCfg.strictMerge ? ' “Blocks must merge” is turned on for this group, so this should only happen through a manual placement.' : ''),
            expected: `Merged lecture with Block ${partnerLetter}`,
            actual: `Solo lecture in ${firstEv.room || 'TBA'}`,
            courseCode: code,
            section: secLabel,
            program: prog,
            year: yr,
            block: blk,
            session: sess,
            day: firstEv.day || '',
            period: firstEv.period || '',
            room: firstEv.room || '',
            schedule_id: firstEv.schedule_id,
            category: effCatKey,
            manualLocked: isManual,
          })
        }
      }
    }

    // D. Preferred Room, Lunch Overlap, Unassigned Faculty
    const prefRaw = cMeta
      ? String(
          (isLec ? cMeta.preferredRoomLec || cMeta.preferredRoom : cMeta.preferredRoomLab || cMeta.preferredRoom) || ''
        ).trim()
      : ''
    const prefRooms = prefRaw
      ? prefRaw
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      : []

    for (const e of evs) {
      const rm = String(e.room || '').trim()
      if (prefRooms.length > 0 && rm && !['online', 'tba'].includes(rm.toLowerCase()) && !prefRooms.includes(rm)) {
        pushDeviation([e], {
          type: 'preferred_room',
          severity: 'warn',
          title: `${code} (${secLabel}) — Preferred Room Not Used`,
          reason: `Placed in ${rm}, whereas course preferred room is ${prefRooms.join(', ')}.`,
          expected: `Preferred: ${prefRooms.join(', ')}`,
          actual: `Assigned: ${rm}`,
          courseCode: code,
          section: secLabel,
          program: prog,
          year: yr,
          block: blk,
          session: sess,
          day: e.day || '',
          period: e.period || '',
          room: rm,
          schedule_id: e.schedule_id,
          category: effCatKey,
          manualLocked: isManual,
        })
      }

      const rng = parsePeriodHours(e.period)
      const { start: lunchStart, end: lunchEnd } = getLunchWindow(pol)
      const lunchLabel = fmtWindowFull(lunchStart, lunchEnd)
      if (rng && rng[0] < lunchEnd && rng[1] > lunchStart) {
        const strictLunch = Boolean(catCfg.strictLunch)
        pushDeviation([e], {
          type: 'lunch_overlap',
          severity: strictLunch ? 'warn' : 'info',
          strict: strictLunch,
          title: `${code} (${secLabel}) — Overlaps Lunch Window`,
          reason: `Scheduled ${e.period} on ${e.day}, overlapping the ${lunchLabel} midday break.` +
            (strictLunch ? ' “Never overlap lunch” is turned on for this group, so this should only happen through a manual placement.' : ''),
          expected: `Outside ${lunchLabel}`,
          actual: `${String(e.day || '').slice(0, 3)} ${e.period}`,
          courseCode: code,
          section: secLabel,
          program: prog,
          year: yr,
          block: blk,
          session: sess,
          day: e.day || '',
          period: e.period || '',
          room: rm,
          schedule_id: e.schedule_id,
          category: effCatKey,
          manualLocked: isManual,
        })
      }

      const fac = String(e.faculty || 'TBA').trim()
      if (catKey === 'MAJORS' && (!fac || fac.toUpperCase() === 'TBA')) {
        pushDeviation([e], {
          type: 'unassigned_faculty',
          severity: 'warn',
          title: `${code} (${secLabel}) — Faculty Unassigned (TBA)`,
          reason: `No qualified faculty member could be auto-assigned without a time or unit-cap conflict.`,
          expected: 'Assigned qualified instructor',
          actual: 'TBA (Unassigned)',
          courseCode: code,
          section: secLabel,
          program: prog,
          year: yr,
          block: blk,
          session: sess,
          day: e.day || '',
          period: e.period || '',
          room: rm,
          schedule_id: e.schedule_id,
          category: effCatKey,
          manualLocked: isManual,
        })
      }
    }
  }

  // (Removed legacy maxSessionsPerDay=2 section-day cap check: a student block
  // normally attends 3-5 classes on a day under Mon/Tue & Thu/Fri templates.)

  const countsByType = {}
  for (const it of items) {
    countsByType[it.type] = (countsByType[it.type] || 0) + 1
  }

  const warnCount = items.filter(i => i.severity === 'warn').length
  const infoCount = items.filter(i => i.severity !== 'warn').length

  return {
    compliant: items.length === 0,
    totalEvents: rawActiveEvents.length,
    deviationCount: items.length,
    warnCount,
    infoCount,
    countsByType,
    items,
    byEventId,
    usedDefaultPolicy, // true = no saved policy could be read, so the built-in defaults were used
  }
}