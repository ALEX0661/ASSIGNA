import { describe, it, expect, beforeEach } from 'vitest'
import {
  DEFAULT_LUNCH,
  DEFAULT_WORKLOAD,
  clearActiveSchedulingPolicy,
  computeEffectiveMaxUnits,
  computeMaxTotal,
  fmtWindowCompact,
  fmtWindowFull,
  formatTierLabel,
  getLunchWindow,
  getWorkloadRules,
  setActiveSchedulingPolicy,
} from './workloadRules'
import { validateDraft } from '../components/admin/policyHelpers'
import { auditSchedulePolicy } from './policyAudit'

describe('workloadRules & configurable lunch', () => {
  beforeEach(() => {
    clearActiveSchedulingPolicy()
  })

  it('returns legacy defaults when no policy is set', () => {
    expect(getLunchWindow()).toEqual({ start: 11.5, end: 12.5, duration: 1 })
    const wl = getWorkloadRules()
    expect(wl).toMatchObject({ ...DEFAULT_WORKLOAD, partTimeHardMax: 18 })
    expect(computeEffectiveMaxUnits('full-time', 2)).toBe(24)
    expect(computeEffectiveMaxUnits('full-time', 4)).toBe(21)
    expect(computeEffectiveMaxUnits('full-time', 5)).toBe(18)
    expect(computeEffectiveMaxUnits('part-time', 1)).toBe(15)
    expect(computeMaxTotal('part-time')).toBe(18)
    expect(computeMaxTotal('full-time')).toBe(Infinity)
    expect(fmtWindowCompact(8, 17)).toBe('8 AM\u20135 PM')
    expect(fmtWindowFull(11.5, 12.5)).toBe('11:30 AM \u2013 12:30 PM')
  })

  it('syncs custom workload tiers, part-time ceiling, and lunch window', () => {
    setActiveSchedulingPolicy({
      lunchStart: 12,
      lunchEnd: 13,
      workload: {
        fullTimeTier1Cap: 21,
        fullTimeTier2Cap: 18,
        fullTimeTier3Cap: 15,
        partTimeCap: 12,
        partTimeBuffer: 2,
        fullTimeInsideExcess: 3,
        regularStart: 7.5,
        regularEnd: 16.5,
      },
    })
    expect(getLunchWindow()).toEqual({ start: 12, end: 13, duration: 1 })
    expect(computeEffectiveMaxUnits('full-time', 2)).toBe(21)
    expect(computeEffectiveMaxUnits('full-time', 3)).toBe(18)
    expect(computeEffectiveMaxUnits('full-time', 6)).toBe(15)
    expect(computeEffectiveMaxUnits('part-time', 1)).toBe(12)
    expect(computeMaxTotal('part-time')).toBe(14)
    expect(formatTierLabel('part-time', 1)).toContain('12 units + 2 buffer')
    expect(fmtWindowCompact(7.5, 16.5)).toBe('7:30 AM\u20134:30 PM')
  })

  it('enforces monotonic full-time prep tiers during normalization', () => {
    const wl = getWorkloadRules({
      workload: {
        fullTimeTier1Cap: 18,
        fullTimeTier2Cap: 21,
        fullTimeTier3Cap: 24,
      },
    })
    expect(wl.fullTimeTier1Cap).toBe(18)
    expect(wl.fullTimeTier2Cap).toBe(18)
    expect(wl.fullTimeTier3Cap).toBe(18)
  })

  it('validateDraft flags invalid lunch and workload settings and uses dynamic lunch for strictLunch', () => {
    const badPolicy = {
      lunchStart: 13,
      lunchEnd: 12,
      workload: {
        ...DEFAULT_WORKLOAD,
        fullTimeTier1Cap: 18,
        fullTimeTier2Cap: 21,
        regularStart: 9,
        regularEnd: 10,
      },
      categories: {
        GEC: {
          mode: 'flexible',
          allowedDays: ['Monday', 'Tuesday'],
          dayPairs: [],
          startTimes: [12],
          strictLunch: true,
        },
      },
    }
    const issues = validateDraft({
      policy: badPolicy,
      days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      startHour: 7,
      endHour: 21,
    })
    const ids = new Set(issues.map(i => i.id))
    expect(ids.has('lunch-order')).toBe(true)
    expect(ids.has('wl-tier-12')).toBe(true)
    expect(ids.has('wl-win-short')).toBe(true)

    const customLunchConflict = {
      lunchStart: 12,
      lunchEnd: 13,
      workload: { ...DEFAULT_WORKLOAD },
      categories: {
        GEC: {
          mode: 'flexible',
          allowedDays: ['Monday'],
          dayPairs: [],
          startTimes: [12],
          strictLunch: true,
        },
      },
    }
    const lunchIssues = validateDraft({
      policy: customLunchConflict,
      days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      startHour: 7,
      endHour: 21,
    })
    expect(lunchIssues.some(i => i.id === 'GEC-lunch-dead')).toBe(true)
  })

  it('validateDraft warns when standard window covers all school hours', () => {
    const issues = validateDraft({
      policy: {
        lunchStart: DEFAULT_LUNCH.start,
        lunchEnd: DEFAULT_LUNCH.end,
        workload: { ...DEFAULT_WORKLOAD, regularStart: 7, regularEnd: 21 },
        categories: {},
      },
      days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
      startHour: 7,
      endHour: 21,
    })
    expect(issues.some(i => i.id === 'wl-win-cover' && i.level === 'warn')).toBe(true)
  })

  it('auditSchedulePolicy flags lunch overlap against custom 12:00 PM - 1:00 PM window', () => {
    const pol = {
      lunchStart: 12.0,
      lunchEnd: 13.0,
      categories: {
        MAJORS: { label: 'Major courses', strictLunch: true, mode: 'flexible', allowedDays: ['Monday'] },
      },
    }
    const events = [
      { courseCode: 'CS101', block: 'A', program: 'BSCS', year: 1, session: 'Lecture', day: 'Monday', period: '11:00 AM - 12:00 PM', room: '401', faculty: 'DOE, JOHN' },
      { courseCode: 'CS102', block: 'A', program: 'BSCS', year: 1, session: 'Lecture', day: 'Monday', period: '12:00 PM - 1:00 PM', room: '402', faculty: 'DOE, JANE' },
    ]
    const report = auditSchedulePolicy(events, pol, [])
    const lunchItems = (report.deviations || report.items || []).filter(i => i.type === 'lunch_overlap')
    expect(lunchItems).toHaveLength(1)
    expect(lunchItems[0].courseCode).toBe('CS102')
    expect(lunchItems[0].expected).toContain('12:00 PM')
    expect(lunchItems[0].expected).toContain('1:00 PM')
  })
})
