import { DEFAULT_WORKLOAD, getWorkloadRules, fmtWindowCompact } from '../../../../utils/workloadRules'

export const FULLTIME_ALLOWANCE = DEFAULT_WORKLOAD.fullTimeInsideExcess
export const PARTTIME_CAP = DEFAULT_WORKLOAD.partTimeCap
export const PARTTIME_BUFFER = DEFAULT_WORKLOAD.partTimeBuffer
export const PARTTIME_HARD_MAX = DEFAULT_WORKLOAD.partTimeCap + DEFAULT_WORKLOAD.partTimeBuffer

export function regularCapFor(partTime, prepCount, workload) {
  const wl = workload || getWorkloadRules()
  if (partTime) return wl.partTimeCap
  if (prepCount >= 5) return wl.fullTimeTier3Cap
  if (prepCount >= 3) return wl.fullTimeTier2Cap
  return wl.fullTimeTier1Cap
}

export function buildSpecLookup(faculty) {
  const map = new Map()
  for (const f of faculty || []) {
    const ratings = new Map()
    for (const sp of f.specializations || []) {
      if (sp.courseCode) ratings.set(sp.courseCode.toUpperCase(), { rating: sp.rating || 1, priority: !!sp.priority })
      if (sp.title) ratings.set(sp.title.toLowerCase(), { rating: sp.rating || 1, priority: !!sp.priority })
    }
    map.set(f.name, ratings)
  }
  return map
}

export function assignmentReason(facName, sec, specLookup) {
  const isSpec = (sec.specialists || []).includes(facName)
  if (!isSpec) {
    return { text: 'Fallback (non-specialist)', cls: 'amber' }
  }
  const codeKey = (sec.courseCode || '').toUpperCase()
  const titleKey = (sec.title || '').toLowerCase()
  const spMeta = specLookup?.get(facName)?.get(codeKey) || specLookup?.get(facName)?.get(titleKey)
  const rating = spMeta?.rating || 1
  if (spMeta?.priority) {
    return { text: `Priority · ★${rating}`, cls: 'meadow' }
  }
  if ((sec.specialistCount || 0) === 1) {
    return { text: `Only specialist · ★${rating}`, cls: 'green' }
  }
  return { text: `★${rating} Specialist`, cls: 'green' }
}

export function computeLocalState(sections, faculty, entries, targetPreps, gridCapacity) {
  const wl = gridCapacity?.workload || getWorkloadRules()
  const ptHardMax = Number(wl.partTimeHardMax ?? (wl.partTimeCap + wl.partTimeBuffer))
  const ftAllow = Number(wl.fullTimeInsideExcess)
  const winCompact = fmtWindowCompact(wl.regularStart, wl.regularEnd)
  const outCap = Number(gridCapacity?.weekly_outside_hours ?? 30)
  const secById = new Map(sections.map(s => [s.id, s]))
  const facByName = new Map(faculty.map(f => [f.name, f]))
  const byFac = new Map()

  for (const [sid, entry] of Object.entries(entries || {})) {
    if (!entry?.faculty || entry.faculty === 'TBA') continue
    const sec = secById.get(sid)
    if (!sec) continue
    if (!byFac.has(entry.faculty)) byFac.set(entry.faculty, [])
    byFac.get(entry.faculty).push(sec)
  }

  const summary = faculty.map(f => {
    const mySecs = byFac.get(f.name) || []
    const plannedUnits = Math.round(mySecs.reduce((acc, s) => acc + Number(s.hours || 0), 0) * 100) / 100
    const priorUnits = Math.round(Math.max(0, Number(f.priorUnits || 0)) * 100) / 100
    const priorPreps = Array.isArray(f.priorPreps) ? f.priorPreps : []
    const priorPrograms = Array.isArray(f.priorPrograms) ? f.priorPrograms : []
    const units = Math.round((plannedUnits + priorUnits) * 100) / 100
    const preps = [...new Set([...priorPreps, ...mySecs.map(s => s.prep)])].sort()
    const prepTitles = [...new Set(mySecs.map(s => s.title || s.courseCode))].sort()
    const prepCount = preps.length
    const deload = Number(f.deload || 0)
    const partTime = Boolean(f.partTime)
    const regularCap = regularCapFor(partTime, prepCount, wl)
    const regularRoom = Math.max(0, Math.round((regularCap - deload) * 100) / 100)
    const excess = Math.max(0, Math.round((units - regularRoom) * 100) / 100)
    const insideAllowance = partTime ? 0 : ftAllow
    const outsideRequired = partTime ? 0 : Math.max(0, Math.round((excess - insideAllowance) * 100) / 100)
    const totalWithDeload = Math.round((units + deload) * 100) / 100
    const partTimeExceeded = partTime && totalWithDeload > ptHardMax + 1e-6
    const overOutsideCapacity = !partTime && outsideRequired > outCap + 1e-6

    return {
      name: f.name,
      status: f.status,
      partTime,
      deload,
      plannedUnits,
      priorUnits,
      priorPreps,
      priorPrograms,
      units,
      totalWithDeload,
      sectionCount: mySecs.length,
      prepCount,
      preps,
      prepTitles,
      overTargetPreps: prepCount > targetPreps,
      regularCap,
      regularRoom,
      insideAllowance,
      excess,
      outsideRequired,
      outsideCapacity: outCap,
      overOutsideCapacity,
      partTimeLimit: partTime ? ptHardMax : null,
      partTimeExceeded,
      sections: mySecs.map(s => s.id),
    }
  })

  summary.sort((a, b) => (b.units - a.units) || (b.sectionCount - a.sectionCount) || a.name.localeCompare(b.name))

  const issues = []
  for (const r of summary) {
    if (r.partTimeExceeded) {
      issues.push({
        severity: 'error',
        kind: 'part_time_cap',
        faculty: r.name,
        message: `${r.name} is part-time with ${r.totalWithDeload}u (incl. ${r.deload}u deload), over the ${ptHardMax}u hard limit.`,
      })
    }
    if (r.overOutsideCapacity) {
      issues.push({
        severity: 'error',
        kind: 'outside_capacity',
        faculty: r.name,
        message: `${r.name} needs ${r.outsideRequired}u outside ${winCompact}, exceeding the ${r.outsideCapacity}h weekly outside window.`,
      })
    }
    if (r.overTargetPreps) {
      issues.push({
        severity: 'warning',
        kind: 'preps_over_target',
        faculty: r.name,
        message: `${r.name} has ${r.prepCount} distinct courses (target is 1–${targetPreps}), which lowers their regular cap to ${r.regularCap}u.`,
      })
    }
  }

  const checkedMerges = new Set()
  let plannedCount = 0
  let majorTotal = 0
  let majorPlanned = 0
  let minorUnassigned = 0
  let lockedCount = 0
  let suggestedCount = 0

  for (const sec of sections) {
    if (!sec.isMinor) majorTotal += 1
    const entry = entries?.[sec.id]
    if (!entry?.faculty || entry.faculty === 'TBA') {
      if (sec.isMinor) minorUnassigned += 1
      continue
    }
    plannedCount += 1
    if (!sec.isMinor) majorPlanned += 1
    if (entry.mode === 'locked') lockedCount += 1
    else suggestedCount += 1

    const fObj = facByName.get(entry.faculty)
    if (!fObj) {
      issues.push({
        severity: 'error',
        kind: 'unknown_faculty',
        section: sec.id,
        faculty: entry.faculty,
        message: `${sec.courseCode} (${sec.block}) is assigned to "${entry.faculty}", who is archived or not in this department.`,
      })
      continue
    }
    if (sec.isMinor && !(sec.specialists || []).includes(entry.faculty)) {
      issues.push({
        severity: 'error',
        kind: 'minor_nonspecialist',
        section: sec.id,
        faculty: entry.faculty,
        message: `${sec.courseCode} (${sec.block}) is a minor course and requires a specialist (${entry.faculty} is not specialized).`,
      })
    }
    if (sec.strictMerge && sec.mergeGroup && !checkedMerges.has(sec.mergeGroup)) {
      checkedMerges.add(sec.mergeGroup)
      const pEntry = sec.mergePartner ? entries?.[sec.mergePartner] : null
      if (pEntry?.faculty && pEntry.faculty !== entry.faculty) {
        const pSec = secById.get(sec.mergePartner)
        issues.push({
          severity: 'error',
          kind: 'strict_merge_split',
          section: sec.id,
          faculty: entry.faculty,
          message: `${sec.courseCode} requires blocks ${sec.block} & ${pSec?.block || '?'} to merge, but they have different faculty (${entry.faculty} vs ${pEntry.faculty}).`,
        })
      }
    }
  }

  const majorUnassigned = majorTotal - majorPlanned
  if (majorUnassigned > 0) {
    issues.push({
      severity: 'info',
      kind: 'unassigned_sections',
      message: `${majorUnassigned} major section(s) are not yet assigned. Pick a course on the left or click "Auto-Fill Unpinned".`,
    })
  }
  if (minorUnassigned > 0) {
    issues.push({
      severity: 'info',
      kind: 'minor_unassigned',
      message: `${minorUnassigned} minor / other-department section(s) (GEC, PE, NSTP) have no department specialist and automatically remain TBA.`,
    })
  }

  return {
    summary,
    issues,
    plannedCount,
    majorTotal,
    majorPlanned,
    majorUnassigned,
    minorUnassigned,
    lockedCount,
    suggestedCount,
  }
}

export function rankCandidates({
  sections = [],
  faculty = [],
  entries = null,
  summaryByName,
  specLookup,
  targetPreps = 2,
  outsideCapacity = 30,
  excludeName = null,
}) {
  if (!sections.length) return []
  const anyMinor = sections.some(s => s.isMinor)
  const firstSec = sections[0]
  const codeKey = (firstSec.courseCode || '').toUpperCase()
  const titleKey = (firstSec.title || '').toLowerCase()
  const outCap = Number(outsideCapacity ?? 30)
  const target = Number(targetPreps || 2)
  const targetLabel = target === 1 ? '1' : `1–${target}`

  const candidates = []

  for (const f of faculty) {
    const name = f.name
    if (excludeName && name === excludeName) continue

    const isSpec = sections.every(s => (s.specialists || []).includes(name))
    if (anyMinor && !isSpec) continue

    const spMeta = specLookup?.get(name)?.get(codeKey) || specLookup?.get(name)?.get(titleKey)
    const rating = isSpec ? Number(spMeta?.rating || 1) : 0
    const priority = isSpec && Boolean(spMeta?.priority)

    const row = summaryByName?.get(name)
    const partTime = row ? Boolean(row.partTime) : Boolean(f.partTime)
    const deload = row ? Number(row.deload || 0) : Number(f.deload || 0)
    const beforeUnits = row ? Number(row.units || 0) : 0
    const beforePreps = row?.preps ? [...row.preps] : []
    const beforePrepsCount = row ? Number(row.prepCount ?? beforePreps.length) : beforePreps.length
    const beforeCap = row ? Number(row.regularCap || regularCapFor(partTime, beforePrepsCount)) : regularCapFor(partTime, 0)
    const beforeRegularRoom = Math.max(0, Math.round((beforeCap - deload) * 100) / 100)
    const ownedSet = new Set(row?.sections || [])

    const addedSecs = sections.filter(s => {
      if (entries && entries[s.id]?.faculty === name) return false
      if (!entries && ownedSet.has(s.id)) return false
      return true
    })
    const addHours = Math.round(addedSecs.reduce((acc, s) => acc + Number(s.hours || 0), 0) * 100) / 100

    const afterUnits = Math.round((beforeUnits + addHours) * 100) / 100
    const afterPrepSet = new Set([...beforePreps, ...sections.map(s => s.prep).filter(Boolean)])
    const afterPreps = afterPrepSet.size
    const afterCap = regularCapFor(partTime, afterPreps)
    const afterRegularRoom = Math.max(0, Math.round((afterCap - deload) * 100) / 100)
    const afterExcess = Math.max(0, Math.round((afterUnits - afterRegularRoom) * 100) / 100)
    const afterOutsideRequired = partTime ? 0 : Math.max(0, Math.round((afterExcess - FULLTIME_ALLOWANCE) * 100) / 100)
    const afterTotalWithDeload = Math.round((afterUnits + deload) * 100) / 100

    let blocked = false
    let blockReason = ''
    if (partTime && afterTotalWithDeload > PARTTIME_HARD_MAX + 1e-6) {
      blocked = true
      blockReason = `Would exceed part-time ${PARTTIME_HARD_MAX}u limit (${afterTotalWithDeload}u)`
    } else if (!partTime && afterOutsideRequired > outCap + 1e-6) {
      blocked = true
      blockReason = `Needs ${afterOutsideRequired}u outside 8–5 (max ${outCap}h available)`
    }

    let score = 0
    const reasons = []

    if (isSpec) {
      score += 40 + rating * 10
      reasons.push({ tone: 'good', text: `★${rating} specialist` })
    }
    if (priority) {
      score += 25
      reasons.push({ tone: 'good', text: 'Marked this course as priority' })
    }

    const alreadyTeachesTitle = sections.every(s => beforePreps.includes(s.prep))
    if (alreadyTeachesTitle) {
      score += 30
      reasons.push({ tone: 'good', text: 'Already teaches this course — no new prep' })
    } else if (afterPreps > beforePrepsCount) {
      if (afterPreps > target) {
        score -= 15
        reasons.push({ tone: 'warn', text: `Becomes course #${afterPreps} (target ${targetLabel})` })
      }
      if (afterCap < beforeCap) {
        score -= 20
        reasons.push({ tone: 'warn', text: `Cap drops ${beforeCap}u → ${afterCap}u` })
      }
    }

    if (afterExcess <= 1e-6) {
      score += 20
      reasons.push({ tone: 'good', text: `Fits regular load (${afterUnits}/${afterCap}u)` })
    } else if (afterOutsideRequired <= 1e-6) {
      score += 5
      reasons.push({
        tone: 'warn',
        text: partTime
          ? `Uses ${afterExcess}u of ${PARTTIME_BUFFER}u PT buffer`
          : `Uses ${afterExcess}u of ${FULLTIME_ALLOWANCE}u inside allowance`,
      })
    } else {
      score -= 3 * afterOutsideRequired
      reasons.push({ tone: 'bad', text: `Needs ${afterOutsideRequired}u outside 8–5` })
    }

    if (!isSpec) {
      score -= 40
      reasons.push({ tone: 'bad', text: 'Not a listed specialist' })
    }

    score += Math.min(10, Math.max(0, beforeRegularRoom - beforeUnits) / 2)

    let fitLabel = 'Possible'
    if (blocked) fitLabel = 'Not available'
    else if (score >= 90) fitLabel = 'Best fit'
    else if (score >= 60) fitLabel = 'Good fit'

    candidates.push({
      name,
      partTime,
      isSpec,
      rating,
      priority,
      score: Math.round(score * 10) / 10,
      fitLabel,
      blocked,
      blockReason,
      reasons,
      addHours,
      before: {
        units: beforeUnits,
        cap: beforeCap,
        preps: beforePrepsCount,
        deload,
      },
      after: {
        units: afterUnits,
        cap: afterCap,
        preps: afterPreps,
        excess: afterExcess,
        outsideRequired: afterOutsideRequired,
        totalWithDeload: afterTotalWithDeload,
      },
    })
  }

  candidates.sort(
    (a, b) =>
      (Number(a.blocked) - Number(b.blocked)) ||
      (b.score - a.score) ||
      (a.after.units - b.after.units) ||
      a.name.localeCompare(b.name),
  )

  return candidates
}

export function courseGroups(sections, entries) {
  const byPrep = new Map()
  for (const s of sections || []) {
    const key = s.prep || s.title || s.courseCode || s.id
    if (!byPrep.has(key)) byPrep.set(key, [])
    byPrep.get(key).push(s)
  }

  const groups = []
  for (const [key, groupSecs] of byPrep.entries()) {
    const sortedSecs = [...groupSecs].sort(
      (a, b) => a.program.localeCompare(b.program) || a.block.localeCompare(b.block),
    )
    const title = sortedSecs.find(s => s.title)?.title || sortedSecs[0]?.courseCode || key
    const codes = [...new Set(sortedSecs.map(s => s.courseCode).filter(Boolean))].sort()
    const isMinor = sortedSecs.every(s => s.isMinor)
    let assignedCount = 0
    const facSet = new Set()
    for (const s of sortedSecs) {
      const fac = entries?.[s.id]?.faculty
      if (fac && fac !== 'TBA') {
        assignedCount += 1
        facSet.add(fac)
      }
    }
    groups.push({
      key,
      title,
      codes,
      isMinor,
      sections: sortedSecs,
      assignedCount,
      faculty: [...facSet],
    })
  }

  groups.sort(
    (a, b) =>
      (Number(a.isMinor) - Number(b.isMinor)) ||
      ((b.sections.length - b.assignedCount) - (a.sections.length - a.assignedCount)) ||
      a.title.localeCompare(b.title),
  )
  return groups
}

export function serializeDragSections(ids) {
  return JSON.stringify(ids)
}

export function parseDragSections(dataTransfer) {
  try {
    const raw = dataTransfer?.getData('text/plain')
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string' && id) : []
  } catch {
    return []
  }
}

export function surnameOf(fullName) {
  const s = String(fullName || '').trim()
  if (!s) return ''
  const comma = s.indexOf(',')
  if (comma > 0) return s.slice(0, comma).trim()
  const parts = s.split(/\s+/)
  return parts[0] || s
}

export function prepChipMeta(prepCount, partTime) {
  if (prepCount === 0) return { cls: '', label: '0 courses' }
  if (partTime) return { cls: prepCount <= 2 ? 'green' : 'amber', label: `${prepCount} course${prepCount === 1 ? '' : 's'}` }
  if (prepCount <= 2) return { cls: 'green', label: `${prepCount} course${prepCount === 1 ? '' : 's'} · 24u cap` }
  if (prepCount <= 4) return { cls: 'amber', label: `${prepCount} courses · 21u cap` }
  return { cls: 'red', label: `${prepCount} courses · 18u cap` }
}
