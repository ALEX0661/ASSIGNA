import { describe, expect, it } from 'vitest'
import { filterAuditLogs } from '../AuditLogsTab'

const NOW = new Date('2026-12-21T14:00:00Z').getTime()

const SAMPLE_LOGS = [
  {
    logId: '1',
    timestamp: '2026-12-21T13:30:00Z',
    category: 'courses',
    department: 'CCS',
    actorName: 'LUY, RONNIE',
    actorRole: 'Admin',
    action: 'COURSE_ROOM_ASSIGNED',
    target: 'CSC1113',
    changes: [{ field: 'preferredRoomLec', label: 'Lecture room pool', from: '—', to: '413' }],
  },
  {
    logId: '2',
    timestamp: '2026-12-19T10:00:00Z',
    category: 'rooms',
    department: 'CBA',
    actorName: 'SANTOS, MARIA',
    actorRole: 'Dean',
    action: 'ROOMS_UPDATED',
    target: 'Department rooms',
    changes: [{ field: 'lecture', label: 'Lecture room added', from: '—', to: '301' }],
  },
  {
    logId: '3',
    timestamp: '2026-12-10T09:00:00Z',
    category: 'accounts',
    department: 'CCS',
    actorName: 'SYSTEM ADMIN',
    actorRole: 'Super Admin',
    action: 'ACCOUNT_ENABLED',
    target: 'dean@ccs.edu.ph',
    details: 'Account access re-enabled.',
  },
  {
    logId: '4',
    timestamp: '2026-11-01T08:00:00Z',
    category: 'system',
    department: '',
    actorName: 'System',
    actorRole: '',
    action: 'CACHES_REFRESHED',
    target: 'All caches',
    details: 'Reloaded Firestore master caches.',
  },
]

describe('filterAuditLogs', () => {
  it('supports selecting multiple categories at once', () => {
    const out = filterAuditLogs(SAMPLE_LOGS, {
      categories: ['courses', 'rooms'],
      nowMs: NOW,
    })
    expect(out.map(l => l.logId)).toEqual(['1', '2'])
  })

  it('intersects multiple departments with multiple categories', () => {
    const out = filterAuditLogs(SAMPLE_LOGS, {
      categories: ['courses', 'rooms', 'accounts'],
      departments: ['CCS'],
      nowMs: NOW,
    })
    expect(out.map(l => l.logId)).toEqual(['1', '3'])
  })

  it('normalizes Admin to Dean and blank actorRole to System', () => {
    const out = filterAuditLogs(SAMPLE_LOGS, {
      roles: ['Dean', 'System'],
      nowMs: NOW,
    })
    expect(out.map(l => l.logId)).toEqual(['1', '2', '4'])
  })

  it('filters by dateRange accurately', () => {
    expect(filterAuditLogs(SAMPLE_LOGS, { dateRange: 'today', nowMs: NOW }).map(l => l.logId)).toEqual(['1'])
    expect(filterAuditLogs(SAMPLE_LOGS, { dateRange: '7d', nowMs: NOW }).map(l => l.logId)).toEqual(['1', '2'])
    expect(filterAuditLogs(SAMPLE_LOGS, { dateRange: '30d', nowMs: NOW }).map(l => l.logId)).toEqual(['1', '2', '3'])
    expect(filterAuditLogs(SAMPLE_LOGS, { dateRange: 'all', nowMs: NOW })).toHaveLength(4)
  })

  it('matches nested change values in search query', () => {
    const out = filterAuditLogs(SAMPLE_LOGS, { search: '413', nowMs: NOW })
    expect(out.map(l => l.logId)).toEqual(['1'])
  })
})
