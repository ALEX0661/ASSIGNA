import { describe, expect, it } from 'vitest'
import {
  computeRoomSummary,
  computeSelectionWarnings,
  estimateCourseSessionHours,
} from './RoomUsageWidgets'

describe('computeRoomSummary', () => {
  it('uses peak single semester when semFilter is All instead of summing across semesters', () => {
    const entry = {
      type: 'lec',
      inInventory: true,
      selectedByPrograms: ['BSCS', 'BSIT'],
      assignedCourses: [
        {
          courseCode: 'CS101',
          program: 'BSCS',
          semester: '1st Semester',
          sessionType: 'lec',
          weeklyHours: 45,
          effectiveHours: 45,
          poolSize: 1,
          isExclusive: true,
        },
        {
          courseCode: 'CS102',
          program: 'BSCS',
          semester: '2nd Semester',
          sessionType: 'lec',
          weeklyHours: 40,
          effectiveHours: 40,
          poolSize: 1,
          isExclusive: true,
        },
      ],
    }

    const summary = computeRoomSummary(entry, 78, 'All', 'BSCS')
    expect(summary.effectiveHours).toBe(45)
    expect(summary.peakSemester).toBe('1st Semester')
    expect(summary.status).toBe('light')
    expect(summary.otherSelectedPrograms).toEqual(['BSIT'])
  })

  it('splits own vs other programs and detects busy/overbooked statuses', () => {
    const entry = {
      type: 'lab',
      inInventory: true,
      selectedByPrograms: ['BSCS', 'BSIT'],
      assignedCourses: [
        {
          courseCode: 'CS201',
          program: 'BSCS',
          semester: '1st Semester',
          sessionType: 'lab',
          weeklyHours: 30,
          effectiveHours: 30,
          poolSize: 1,
          isExclusive: true,
        },
        {
          courseCode: 'IT201',
          program: 'BSIT',
          semester: '1st Semester',
          sessionType: 'lab',
          weeklyHours: 30,
          effectiveHours: 30,
          poolSize: 1,
          isExclusive: true,
        },
      ],
    }

    const busy = computeRoomSummary(entry, 78, '1st Semester', 'BSCS')
    expect(busy.status).toBe('busy')
    expect(busy.ownCourses).toHaveLength(1)
    expect(busy.otherProgramCourses).toHaveLength(1)
    expect(busy.otherPrograms).toEqual(['BSIT'])

    const overbooked = computeRoomSummary(entry, 50, '1st Semester', 'BSCS')
    expect(overbooked.status).toBe('overbooked')
  })

  it('returns free summary safely for missing entries', () => {
    const summary = computeRoomSummary(undefined, 78, 'All', 'BSCS')
    expect(summary.status).toBe('free')
    expect(summary.courseCount).toBe(0)
    expect(summary.selectedByPrograms).toEqual([])
  })
})

describe('computeSelectionWarnings', () => {
  const roomUsage = {
    capacityHours: 78,
    rooms: {
      R101: {
        type: 'lec',
        inInventory: true,
        selectedByPrograms: ['BSCS', 'BSIT'],
        assignedCourses: [
          {
            courseCode: 'IT101',
            program: 'BSIT',
            semester: '1st Semester',
            sessionType: 'lec',
            weeklyHours: 57,
            effectiveHours: 57,
            poolSize: 1,
            isExclusive: true,
          },
          {
            courseCode: 'CS101',
            program: 'BSCS',
            semester: '1st Semester',
            sessionType: 'lec',
            weeklyHours: 6,
            effectiveHours: 6,
            poolSize: 1,
            isExclusive: true,
          },
        ],
      },
      R102: {
        type: 'lec',
        inInventory: true,
        selectedByPrograms: ['BSCS'],
        assignedCourses: [],
      },
    },
  }

  it('estimates weekly contact hours accurately', () => {
    expect(estimateCourseSessionHours({ unitsLecture: 3, unitsLab: 1, blocks: 2 }, 'lec')).toBe(6)
    expect(estimateCourseSessionHours({ unitsLecture: 3, unitsLab: 1, blocks: 2 }, 'lab')).toBe(6)
    expect(estimateCourseSessionHours({ unitsLecture: 3, onlineOnly: true, blocks: 2 }, 'lec')).toBe(0)
  })

  it('warns when exclusively pinning a busy shared room without double-counting the same course', () => {
    const warnings = computeSelectionWarnings({
      selectedRooms: ['R101'],
      sessionType: 'lec',
      roomUsage,
      semFilter: '1st Semester',
      currentProgram: 'BSCS',
      course: { courseCode: 'CS101', program: 'BSCS', semester: '1st Semester', unitsLecture: 3, blocks: 2 },
    })
    expect(warnings).toHaveLength(1)
    expect(warnings[0].severity).toBe('warning')
    expect(warnings[0].message).toContain('63h / 78h')
    expect(warnings[0].message).toContain('BSIT')
  })

  it('does not warn when using a light room pool', () => {
    const warnings = computeSelectionWarnings({
      selectedRooms: ['R102'],
      sessionType: 'lec',
      roomUsage,
      semFilter: '1st Semester',
      currentProgram: 'BSCS',
      course: { courseCode: 'CS105', program: 'BSCS', semester: '1st Semester', unitsLecture: 3, blocks: 2 },
    })
    expect(warnings).toEqual([])
  })
})
