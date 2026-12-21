import { useCallback, useEffect, useMemo, useState } from 'react'
import { getActivityLogs } from '../../services/api'
import ReadinessInfoBadge from './ReadinessInfoBadge'

const DEAN_CATEGORIES = [
  { id: '', label: 'All' },
  { id: 'courses', label: 'Courses' },
  { id: 'faculty', label: 'Faculty' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'policy', label: 'Policy' },
  { id: 'roles', label: 'Roles' },
  { id: 'schedules', label: 'Schedules' },
  { id: 'departments', label: 'Department' },
  { id: 'accounts', label: 'Accounts' },
]

const COORD_CATEGORIES = [
  { id: '', label: 'All' },
  { id: 'courses', label: 'Courses' },
  { id: 'faculty', label: 'Faculty' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'policy', label: 'Policy' },
  { id: 'roles', label: 'Roles' },
  { id: 'schedules', label: 'Schedules' },
  { id: 'departments', label: 'Department' },
]

export function formatRelativeTime(iso) {
  if (!iso) return '—'
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return iso
  const diffSec = Math.floor((Date.now() - ts) / 1000)
  if (diffSec < 45) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatFullTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

export function getDateGroupLabel(iso) {
  if (!iso) return 'Earlier'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'Earlier'
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const dayDiff = Math.round((startOfToday - startOfDate) / 86400000)
  if (dayDiff === 0) return 'Today'
  if (dayDiff === 1) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatRoleLabel(rawRole = '') {
  if (!rawRole) return 'User'
  if (rawRole === 'Admin') return 'Dean'
  return rawRole
}

const ROOM_FIELDS = new Set(['preferredRoom', 'preferredRoomLec', 'preferredRoomLab', 'onlineOnly'])

function normalizeFieldLabel(label = '') {
  if (label === 'Lecture room pool') return 'Lecture room'
  if (label === 'Lab room pool') return 'Lab room'
  return label
}

export function getActionVerb(action = '', item = null) {
  const key = (action || '').toUpperCase()
  const changes = Array.isArray(item?.changes) ? item.changes : []

  // Context-aware wording for room assignments (covers both new & legacy logs)
  if (
    key === 'COURSE_ROOM_ASSIGNED' ||
    (key === 'COURSE_UPDATED' && changes.length > 0 && changes.every(c => ROOM_FIELDS.has(c.field)))
  ) {
    if (changes.length > 0 && changes.every(c => (c.from ?? '—') === '—' && (c.to ?? '—') !== '—')) {
      return 'assigned room to'
    }
    if (changes.length > 0 && changes.every(c => (c.to ?? '—') === '—')) {
      return 'cleared room assignment for'
    }
    return 'updated room assignment for'
  }

  // Specific single-field faculty profile edits
  if (key === 'FACULTY_PROFILE_UPDATED' && changes.length === 1) {
    const f = changes[0]?.field
    if (f === 'AcademicRank') return 'updated academic rank for'
    if (f === 'deloading') return 'updated deloading for'
    if (f === 'archived') return changes[0]?.to === 'Yes' ? 'archived' : 'restored'
  }

  const map = {
    COURSE_CREATED: 'added course',
    COURSE_UPDATED: 'updated course',
    COURSE_ROOM_ASSIGNED: 'updated room assignment for',
    COURSE_CODE_CHANGED: 'renamed course code',
    COURSE_DELETED: 'archived & removed course',
    COURSES_IMPORTED: 'imported courses via',
    BLOCK_CONFIG_UPDATED: 'updated block counts for',
    BLOCK_CONFIG_APPLIED: 'applied block counts to',
    FACULTY_CREATED: 'added faculty member',
    FACULTY_PROFILE_UPDATED: 'updated profile for',
    FACULTY_SPECIALIZATIONS_UPDATED: 'updated specializations for',
    FACULTY_PREFERENCES_UPDATED: 'updated availability preferences for',
    FACULTY_DELETED: 'removed faculty member',
    FACULTY_IMPORTED: 'imported faculty via',
    FACULTY_ASSIGNED: 'assigned faculty on',
    FACULTY_CREDENTIALS_UPDATED: 'updated login credentials for',
    FACULTY_ACCOUNT_ACTIVATED: 'activated login account for',
    PROGRAM_FACULTY_POOL_UPDATED: 'updated faculty pool for',
    ROOMS_UPDATED: 'updated campus rooms in',
    PROGRAM_ROOM_POOL_UPDATED: 'updated room selection for',
    OPERATING_DAYS_UPDATED: 'updated active days in',
    OPERATING_HOURS_UPDATED: 'updated operating hours in',
    SCHEDULING_POLICY_UPDATED: 'updated scheduling policy in',
    DEPARTMENT_PROFILE_UPDATED: 'updated department profile for',
    ROLE_CHANGED: 'changed role for',
    LOAD_PLAN_UPDATED: 'saved load plan for',
    LOAD_PLAN_CLEARED: 'cleared load plan for',
    SCHEDULE_FINALIZED: 'published schedule',
    SCHEDULE_UNFINALIZED: 'unpublished schedule',
    SCHEDULE_VERSION_RESTORED: 'restored earlier version of',
    SCHEDULE_DELETED: 'deleted saved schedule',
    SESSION_OVERRIDDEN: 'overrode session',
    ACCOUNT_CREATED: 'created account',
    ACCOUNT_UPDATED: 'updated account',
    ACCOUNT_ENABLED: 'enabled account',
    ACCOUNT_DISABLED: 'disabled account',
    ACCOUNT_PASSWORD_RESET: 'reset password for',
    ACCOUNT_SESSIONS_REVOKED: 'revoked sessions for',
    ACCOUNT_DELETED: 'deleted account',
    DEPARTMENT_CREATED: 'created department',
    DEPARTMENT_UPDATED: 'updated department',
    DEPARTMENT_DELETED: 'removed department',
    DEAN_PROVISIONED: 'assigned Dean to',
    CACHES_REFRESHED: 'refreshed all caches',
    EVENT_CACHE_CLEARED: 'cleared event cache',
    SOLVE_CANCELLED: 'cancelled solver run',
  }
  if (map[key]) return map[key]
  return (action || 'updated').replaceAll('_', ' ').toLowerCase()
}

function getInitials(name = '') {
  const clean = String(name).replace(/,/g, ' ').trim()
  if (!clean) return '?'
  const parts = clean.split(/\s+/)
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase()
}

function exportCsv(filename, headers, rows) {
  const esc = (v) => {
    const s = String(v ?? '')
    return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
  }
  const csv = [headers.map(esc).join(','), ...rows.map(r => r.map(esc).join(','))].join('\r\n')
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function ChangeChip({ change }) {
  const rawLabel = String(change?.label || change?.field || '')
  const displayLabel = normalizeFieldLabel(rawLabel)
  const field = String(change?.field || '')
  const fromVal = change?.from ?? '—'
  const toVal = change?.to ?? '—'

  const labelLower = rawLabel.toLowerCase()
  const isListAdd =
    labelLower.startsWith('added ') ||
    labelLower.endsWith(' added') ||
    (field === 'specialization' && fromVal === '—')
  const isListRemove =
    !isListAdd && (
      labelLower.startsWith('removed ') ||
      labelLower.endsWith(' removed') ||
      (field === 'specialization' && toVal === '—')
    )

  const base = {
    display: 'inline-flex',
    alignItems: 'baseline',
    gap: 5,
    padding: '2px 8px',
    borderRadius: 6,
    background: 'var(--bg)',
    border: '1px solid var(--border)',
    fontSize: 11.5,
    lineHeight: 1.5,
    color: 'var(--ink)',
    maxWidth: '100%',
  }

  if (isListAdd) {
    const cleanLabel = displayLabel.replace(/^Added\s+/i, '').replace(/\s+added$/i, '')
    return (
      <span style={base}>
        <span style={{ color: 'var(--meadow-text)', fontWeight: 700 }}>+</span>
        <span style={{ fontWeight: 600 }}>{cleanLabel}</span>
        {toVal && toVal !== '—' && <span style={{ color: 'var(--muted)' }}>{toVal}</span>}
      </span>
    )
  }

  if (isListRemove) {
    const cleanLabel = displayLabel.replace(/^Removed\s+/i, '').replace(/\s+removed$/i, '')
    return (
      <span style={base}>
        <span style={{ color: '#DC2626', fontWeight: 700 }}>−</span>
        <span style={{ fontWeight: 600, textDecoration: 'line-through', textDecorationColor: 'rgba(220,38,38,0.5)' }}>{cleanLabel}</span>
        {fromVal && fromVal !== '—' && <span style={{ color: 'var(--muted)' }}>{fromVal}</span>}
      </span>
    )
  }

  // Scalar field newly set (e.g. "Assigned Lecture room  413" or "Set Sex  Male")
  if (fromVal === '—' && toVal !== '—') {
    const isRoomAssign = field === 'preferredRoom' || field === 'preferredRoomLec' || field === 'preferredRoomLab'
    const prefix = isRoomAssign ? 'Assigned' : 'Set'
    return (
      <span style={base}>
        <span style={{ color: 'var(--muted)' }}>{prefix} {displayLabel}</span>
        <span style={{ fontWeight: 600 }}>{toVal}</span>
      </span>
    )
  }

  // Scalar field cleared (e.g. "Cleared Lecture room (was 413)")
  if (toVal === '—' && fromVal !== '—') {
    return (
      <span style={base}>
        <span style={{ color: '#DC2626', fontWeight: 600 }}>Cleared</span>
        <span style={{ color: 'var(--ink)', fontWeight: 500 }}>{displayLabel}</span>
        <span style={{ color: 'var(--muted)' }}>(was {fromVal})</span>
      </span>
    )
  }

  // Scalar field modified from A -> B
  return (
    <span style={{ ...base, flexWrap: 'wrap' }}>
      <span style={{ color: 'var(--muted)' }}>{displayLabel}</span>
      <span style={{ color: 'var(--muted)', textDecoration: fromVal !== '—' ? 'line-through' : 'none' }}>{fromVal}</span>
      <span style={{ color: 'var(--muted2)' }}>→</span>
      <span style={{ fontWeight: 600 }}>{toVal}</span>
    </span>
  )
}

export function ChangeChips({ changes = [], details = '' }) {
  const [expanded, setExpanded] = useState(false)
  if (!Array.isArray(changes) || changes.length === 0) {
    if (!details) return null
    return (
      <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>
        {details}
      </div>
    )
  }
  const visible = expanded ? changes : changes.slice(0, 6)
  const hiddenCount = changes.length - visible.length
  const hasSelfEdit = typeof details === 'string' && details.includes('(self-edit)')
  const hasCascade = typeof details === 'string' && details.includes('updated linked faculty')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {visible.map((c, idx) => (
          <ChangeChip key={`${c.field || 'f'}-${c.label || idx}-${idx}`} change={c} />
        ))}
        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            style={{
              padding: '2px 8px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'transparent',
              color: 'var(--muted)',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            +{hiddenCount} more
          </button>
        )}
        {expanded && changes.length > 6 && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            style={{
              padding: '2px 8px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              background: 'transparent',
              color: 'var(--muted)',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer',
              fontFamily: 'inherit',
            }}
          >
            Show less
          </button>
        )}
      </div>
      {(hasSelfEdit || hasCascade) && (
        <div style={{ fontSize: 11, color: 'var(--muted2)' }}>
          {hasSelfEdit
            ? 'Self-edited by faculty member'
            : 'Automatically cascaded to linked faculty specializations & schedules'}
        </div>
      )}
    </div>
  )
}

function TimelineRow({ item, compact = false, renderBadge = null }) {
  const verb = getActionVerb(item.action, item)
  const destructive = /DELETED|CLEARED|UNFINALIZED|DISABLED/.test((item.action || '').toUpperCase())
  const showProgram = item.program && !String(item.target || '').toUpperCase().includes(String(item.program).toUpperCase())
  const extraBadge = renderBadge ? renderBadge(item) : null
  return (
    <div style={{ display: 'flex', gap: 12, padding: compact ? '10px 14px' : '12px 16px' }}>
      <div title={item.actorEmail || item.actorName || ''} style={{
        width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
        background: 'var(--bg)', border: '1px solid var(--border)',
        color: 'var(--ink2, var(--ink))', fontSize: 10.5, fontWeight: 700, letterSpacing: '.3px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}>{getInitials(item.actorName)}</div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          <div style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--muted)', minWidth: 0, overflowWrap: 'anywhere', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 5px' }}>
            <span>
              <span style={{ fontWeight: 600, color: 'var(--ink)' }}>{item.actorName || 'System'}</span>
              <span style={{ color: 'var(--muted2)', fontSize: 11.5 }}> · {formatRoleLabel(item.actorRole)}</span>
              {' '}{verb}{' '}
              {item.target && <span style={{ fontWeight: 600, color: destructive ? '#DC2626' : 'var(--ink)' }}>{item.target}</span>}
              {showProgram && <span style={{ color: 'var(--muted2)', fontSize: 11.5 }}> · {item.program}</span>}
            </span>
            {extraBadge}
          </div>
          <span title={formatFullTime(item.timestamp)} style={{ fontSize: 11.5, color: 'var(--muted2)', whiteSpace: 'nowrap', flexShrink: 0 }}>
            {formatRelativeTime(item.timestamp)}
          </span>
        </div>
        <ChangeChips changes={item.changes} details={item.details} />
      </div>
    </div>
  )
}

export function TimelineGroups({ groups, compact = false, renderBadge = null }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: compact ? 14 : 20 }}>
      {groups.map(group => (
        <section key={group.label}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', padding: '0 2px', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--muted)' }}>{group.label}</span>
            <span style={{ fontSize: 11, color: 'var(--muted2)' }}>{group.items.length} {group.items.length === 1 ? 'change' : 'changes'}</span>
          </div>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
            {group.items.map((item, idx) => (
              <div key={item.logId || `${item.timestamp}-${idx}`} style={{ borderTop: idx === 0 ? 'none' : '1px solid var(--border)' }}>
                <TimelineRow item={item} compact={compact} renderBadge={renderBadge} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export default function ActivityLogPanel({
  mode = 'page', // 'page' | 'card' | 'embedded'
  role = 'dean', // 'dean' | 'coordinator' | 'faculty'
  title,
  subtitle,
  infoTitle = '',
  infoBody = '',
  infoItems = null,
  infoNote = '',
  defaultCategory = '',
  targetUid = '',
  entityType = '',
  entityId = '',
  filterFn = null,
  emptyMessage = '',
  limit = 120,
  refreshKey = 0,
}) {
  const [logs, setLogs] = useState([])
  const [scope, setScope] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [category, setCategory] = useState(defaultCategory)
  const [search, setSearch] = useState('')

  const categories = role === 'coordinator' ? COORD_CATEGORIES : DEAN_CATEGORIES

  const fetchLogs = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await getActivityLogs({
        limit,
        category: mode === 'page' ? category : defaultCategory,
        targetUid,
        entityType,
        entityId,
      })
      setLogs(Array.isArray(res?.logs) ? res.logs : [])
      setScope(res?.scope || null)
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || 'Could not load activity history.')
    } finally {
      setLoading(false)
    }
  }, [limit, mode, category, defaultCategory, targetUid, entityType, entityId])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs, refreshKey])

  const filtered = useMemo(() => {
    let base = filterFn ? logs.filter(filterFn) : logs
    const q = search.trim().toLowerCase()
    if (!q) return base
    return base.filter(item => {
      if (
        (item.action || '').toLowerCase().includes(q) ||
        getActionVerb(item.action, item).includes(q) ||
        (item.actorName || '').toLowerCase().includes(q) ||
        (item.actorEmail || '').toLowerCase().includes(q) ||
        formatRoleLabel(item.actorRole).toLowerCase().includes(q) ||
        (item.target || '').toLowerCase().includes(q) ||
        (item.program || '').toLowerCase().includes(q) ||
        (item.details || '').toLowerCase().includes(q)
      ) {
        return true
      }
      if (Array.isArray(item.changes)) {
        return item.changes.some(c =>
          `${c.label || ''} ${c.from || ''} ${c.to || ''}`.toLowerCase().includes(q)
        )
      }
      return false
    })
  }, [logs, filterFn, search])

  const groupedByDate = useMemo(() => {
    const groups = []
    const byLabel = new Map()
    filtered.forEach(item => {
      const label = getDateGroupLabel(item.timestamp)
      if (!byLabel.has(label)) {
        const entry = { label, items: [] }
        byLabel.set(label, entry)
        groups.push(entry)
      }
      byLabel.get(label).items.push(item)
    })
    return groups
  }, [filtered])

  const uniqueActors = useMemo(() => {
    const s = new Set()
    filtered.forEach(i => { if (i.actorName) s.add(i.actorName) })
    return s.size
  }, [filtered])

  function handleExportCsv() {
    const dateTag = new Date().toISOString().slice(0, 10)
    const headers = ['Timestamp', 'Action', 'Category', 'Actor Name', 'Actor Role', 'Actor Email', 'Target', 'Program', 'Details']
    const rows = filtered.map(item => [
      item.timestamp || '',
      item.action || '',
      item.category || '',
      item.actorName || 'System',
      formatRoleLabel(item.actorRole),
      item.actorEmail || '',
      item.target || '',
      item.program || '',
      item.details || '',
    ])
    exportCsv(`assigna-activity-log-${dateTag}.csv`, headers, rows)
  }

  // ── Embedded Mode (inside modals like SpecializationModal or ActivityHistoryModal) ──
  if (mode === 'embedded') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 0 }}>
            <svg
              width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Filter history by person, course, room, or change…"
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '7px 10px 7px 32px',
                borderRadius: 9,
                border: '1px solid var(--border)',
                background: 'var(--bg)',
                color: 'var(--ink)',
                fontSize: 12.5,
                fontFamily: 'inherit',
                outline: 'none',
              }}
            />
          </div>
          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 5,
              padding: '7px 12px', borderRadius: 9, border: '1px solid var(--border)',
              background: 'var(--surface)', color: 'var(--ink)', fontSize: 12, fontWeight: 600,
              cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.65 : 1, fontFamily: 'inherit',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        {error && (
          <div style={{
            padding: '10px 14px', borderRadius: 10,
            background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)',
            color: '#DC2626', fontSize: 12, fontWeight: 600,
          }}>
            {error}
          </div>
        )}

        {loading && filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 12px', fontSize: 12.5, color: 'var(--muted)' }}>
            Loading change history…
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 16px', fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
            {emptyMessage || 'No changes recorded yet. Updates will appear here automatically with who made them and when.'}
          </div>
        ) : (
          <TimelineGroups groups={groupedByDate} compact />
        )}
      </div>
    )
  }

  // ── Compact Card Mode (Faculty Profile Page / Faculty Detail Page) ──────────
  if (mode === 'card') {
    return (
      <div
        style={{
          background: 'var(--surface)',
          borderRadius: 16,
          border: '1px solid var(--border)',
          overflow: 'hidden',
          boxShadow: '0 4px 20px rgba(0,0,0,0.06)',
        }}
      >
        <div
          style={{
            padding: '14px 20px',
            background: 'var(--meadow-soft)',
            borderBottom: '1.5px solid var(--meadow-border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)', fontFamily: "'Sora', sans-serif" }}>
              {title || 'Change History'}
            </div>
            {(infoBody || subtitle || (Array.isArray(infoItems) && infoItems.length > 0)) && (
              <ReadinessInfoBadge
                label={`About ${title || 'Change History'}`}
                title={infoTitle || title || 'Change History'}
                items={infoItems}
                note={infoNote}
              >
                {infoBody || subtitle}
              </ReadinessInfoBadge>
            )}
          </div>
          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              color: 'var(--ink)',
              fontSize: 12,
              fontWeight: 600,
              cursor: loading ? 'default' : 'pointer',
              opacity: loading ? 0.65 : 1,
              fontFamily: "'Inter', sans-serif",
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>

        <div style={{ padding: '16px 20px', maxHeight: 420, overflowY: 'auto' }}>
          {error && (
            <div style={{
              padding: '10px 14px', borderRadius: 10, marginBottom: 12,
              background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)',
              color: '#DC2626', fontSize: 12, fontWeight: 600,
            }}>
              {error}
            </div>
          )}

          {loading && filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 12px', fontSize: 12.5, color: 'var(--muted)' }}>
              Loading change history…
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 12px', fontSize: 12.5, color: 'var(--muted)' }}>
              {emptyMessage || 'No recorded changes yet. Updates to rank, specializations, deloading, or preferences will appear here.'}
            </div>
          ) : (
            <TimelineGroups groups={groupedByDate} compact />
          )}
        </div>
      </div>
    )
  }

  // ── Full Page Mode (Dean & Program Chair Activity Log) ──────────────────────
  const resolvedInfoTitle = infoTitle || title || 'Activity Log'
  const resolvedInfoBody = infoBody || subtitle || (
    role === 'coordinator'
      ? `Activity for ${scope?.program || 'your program'} and shared department settings.`
      : 'Department-wide audit trail of edits made by Deans, Program Chairs, and Faculty.'
  )

  return (
    <div className="page" style={{ fontFamily: "'Inter', sans-serif", background: 'var(--bg)', minHeight: '100%', padding: '28px 32px', color: 'var(--ink)' }}>
      {/* ── Header Row (matches CourseListPage layout — topbar shows page title) ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10, flexWrap: 'nowrap' }}>
        <div
          id="tour-activity-categories"
          style={{
            display: 'flex',
            gap: 2,
            background: 'var(--surface)',
            borderRadius: 10,
            padding: 3,
            border: '1px solid var(--border)',
            flex: '0 1 auto',
            minWidth: 0,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {categories.map(c => {
            const active = category === c.id
            return (
              <button
                key={c.id || 'all'}
                type="button"
                onClick={() => setCategory(c.id)}
                style={{
                  padding: '5px 10px',
                  borderRadius: 7,
                  fontSize: 11.5,
                  fontWeight: active ? 700 : 500,
                  background: active ? 'var(--meadow)' : 'transparent',
                  color: active ? '#fff' : 'var(--muted)',
                  border: active ? 'none' : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all 0.15s',
                  fontFamily: "'Inter', sans-serif",
                  boxShadow: active ? '0 2px 8px rgba(0,0,0,0.22)' : 'none',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {c.label}
              </button>
            )
          })}
        </div>

        <div id="tour-activity-actions" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', flexShrink: 0 }}>
          <ReadinessInfoBadge
            label="About Activity Log"
            title={resolvedInfoTitle}
            items={infoItems}
            note={infoNote}
          >
            {resolvedInfoBody}
          </ReadinessInfoBadge>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              padding: '6px 11px', borderRadius: 10, border: '1px solid var(--border)',
              background: 'var(--surface)', color: 'var(--muted)', fontSize: 12, fontWeight: 600,
              cursor: filtered.length === 0 ? 'not-allowed' : 'pointer', opacity: filtered.length === 0 ? 0.5 : 1,
              fontFamily: 'inherit', transition: 'all 0.15s', whiteSpace: 'nowrap',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export CSV
          </button>

          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              padding: '6px 11px', borderRadius: 10, border: 'none',
              background: 'linear-gradient(135deg, var(--meadow), var(--meadow-deep))',
              color: '#fff', fontSize: 12, fontWeight: 600,
              boxShadow: '0 3px 10px rgba(0,0,0,0.22)',
              cursor: loading ? 'default' : 'pointer', opacity: loading ? 0.65 : 1,
              fontFamily: 'inherit', transition: 'all 0.15s', whiteSpace: 'nowrap',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* ── Search Toolbar (matches CourseListPage #tour-search-toolbar) ── */}
      <div
        id="tour-activity-search"
        style={{
          background: 'var(--surface)',
          borderRadius: 14,
          border: '1px solid var(--border)',
          padding: '10px 16px',
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          flexWrap: 'wrap',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 180 }}>
          <svg
            width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--muted)" strokeWidth="2"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by person, role, course code, faculty name, room, or changed field…"
            style={{
              width: '100%',
              boxSizing: 'border-box',
              height: 34,
              paddingLeft: 34,
              paddingRight: 10,
              borderRadius: 8,
              border: '1.5px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--ink)',
              fontSize: 12.5,
              fontFamily: "'Inter', sans-serif",
              outline: 'none',
            }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--muted)', fontWeight: 600, whiteSpace: 'nowrap' }}>
          <span>{filtered.length} event{filtered.length === 1 ? '' : 's'}</span>
          {uniqueActors > 0 && (
            <>
              <span style={{ opacity: 0.4 }}>·</span>
              <span>{uniqueActors} contributor{uniqueActors === 1 ? '' : 's'}</span>
            </>
          )}
        </div>
      </div>

      {error && (
        <div style={{
          marginBottom: 14, padding: '12px 16px', borderRadius: 12,
          background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)',
          color: '#DC2626', fontSize: 13, fontWeight: 600,
        }}>
          {error}
        </div>
      )}

      {/* ── Date-grouped Timeline Feed ── */}
      <div id="tour-activity-feed">
        {loading && filtered.length === 0 ? (
          <div style={{
            textAlign: 'center', padding: '56px 20px', fontSize: 13, color: 'var(--muted)',
            background: 'var(--surface)', borderRadius: 16, border: '1px solid var(--border)',
          }}>
            Loading activity timeline…
          </div>
        ) : filtered.length === 0 ? (
          <div style={{
            textAlign: 'center', padding: '48px 20px', fontSize: 13, color: 'var(--muted)',
            background: 'var(--surface)', borderRadius: 16, border: '1px solid var(--border)',
          }}>
            No matching activity yet.
          </div>
        ) : (
          <TimelineGroups groups={groupedByDate} />
        )}
      </div>
    </div>
  )
}
