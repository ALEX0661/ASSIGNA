import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { saGetAuditLogs } from '../../services/api'
import { DeptChip } from './SuperAdmin.parts'
import { exportCsv, getApiError, getDeptAccent } from './superAdminUtils'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import {
  ChangeChips,
  formatFullTime,
  formatRelativeTime,
  formatRoleLabel,
  getActionVerb,
  getDateGroupLabel,
  TimelineGroups,
} from '../../components/common/ActivityLogPanel'

const CATEGORIES = [
  { id: 'courses', label: 'Courses' },
  { id: 'faculty', label: 'Faculty' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'policy', label: 'Policy' },
  { id: 'roles', label: 'Roles' },
  { id: 'schedules', label: 'Schedules' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'departments', label: 'Departments' },
  { id: 'system', label: 'System' },
]

const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]))

const ACTOR_ROLES = [
  'Super Admin',
  'Dean',
  'Program Chair',
  'Faculty',
  'System',
]

const DATE_RANGES = [
  { id: 'all', label: 'All time' },
  { id: 'today', label: 'Today' },
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
]

const DATE_RANGE_LABELS = Object.fromEntries(DATE_RANGES.map(d => [d.id, d.label]))

function resolveNormalizedRole(item) {
  const rawRole = String(item?.actorRole || '').trim()
  const actorName = String(item?.actorName || '').trim().toLowerCase()
  if (!rawRole) {
    return !actorName || actorName === 'system' ? 'System' : 'User'
  }
  return formatRoleLabel(rawRole)
}

function toUpperSet(val) {
  if (!val) return new Set()
  const arr = val instanceof Set ? Array.from(val) : Array.isArray(val) ? val : [val]
  return new Set(arr.map(x => String(x || '').trim().toUpperCase()).filter(Boolean))
}

function toLowerSet(val) {
  if (!val) return new Set()
  const arr = val instanceof Set ? Array.from(val) : Array.isArray(val) ? val : [val]
  return new Set(arr.map(x => String(x || '').trim().toLowerCase()).filter(Boolean))
}

/**
 * Pure multi-select filter helper for System Admin audit logs.
 */
export function filterAuditLogs(
  logs = [],
  { categories, departments, roles, dateRange = 'all', search = '', nowMs = Date.now() } = {},
) {
  const catSet = toLowerSet(categories)
  const deptSet = toUpperSet(departments)
  const roleSet = toLowerSet(roles)
  const q = String(search || '').trim().toLowerCase()

  const now = new Date(nowMs)
  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const dayMs = 86400000

  return (Array.isArray(logs) ? logs : []).filter(item => {
    if (catSet.size > 0) {
      const cat = String(item.category || '').trim().toLowerCase()
      if (!catSet.has(cat)) return false
    }

    if (deptSet.size > 0) {
      const dept = String(item.department || '').trim().toUpperCase()
      if (!deptSet.has(dept)) return false
    }

    if (roleSet.size > 0) {
      const role = resolveNormalizedRole(item).toLowerCase()
      if (!roleSet.has(role)) return false
    }

    if (dateRange && dateRange !== 'all') {
      const ts = new Date(item.timestamp || '').getTime()
      if (Number.isNaN(ts)) return false
      if (dateRange === 'today' && ts < startOfTodayMs) return false
      if (dateRange === '7d' && ts < nowMs - 7 * dayMs) return false
      if (dateRange === '30d' && ts < nowMs - 30 * dayMs) return false
    }

    if (q) {
      const verb = getActionVerb(item.action, item)
      const haystack = [
        item.action,
        verb,
        item.category,
        item.actorName,
        item.actorEmail,
        item.actorRole,
        item.target,
        item.department,
        item.program,
        item.details,
      ]
        .map(v => String(v || '').toLowerCase())
        .join(' ')
      if (haystack.includes(q)) return true
      if (Array.isArray(item.changes)) {
        return item.changes.some(c =>
          `${c.label || ''} ${c.field || ''} ${c.from || ''} ${c.to || ''}`.toLowerCase().includes(q),
        )
      }
      return false
    }

    return true
  })
}

function toggleSetValue(prev, value) {
  const next = new Set(prev)
  if (next.has(value)) next.delete(value)
  else next.add(value)
  return next
}

function FilterPillButton({ active, onClick, children, dotColor = null }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: 12,
        fontWeight: active ? 700 : 500,
        cursor: 'pointer',
        fontFamily: 'inherit',
        border: `1px solid ${active ? 'var(--meadow-border)' : 'var(--border)'}`,
        background: active ? 'var(--meadow-soft)' : 'var(--bg)',
        color: active ? 'var(--meadow-text)' : 'var(--ink)',
        transition: 'all 0.14s ease',
        whiteSpace: 'nowrap',
      }}
    >
      {dotColor && (
        <span
          aria-hidden="true"
          style={{ width: 6, height: 6, borderRadius: '50%', background: dotColor, flexShrink: 0 }}
        />
      )}
      {active && (
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
      {children}
    </button>
  )
}

function ActiveChip({ label, onRemove }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '2px 5px 2px 9px',
        borderRadius: 999,
        fontSize: 11.5,
        fontWeight: 600,
        background: 'var(--meadow-soft)',
        color: 'var(--meadow-text)',
        border: '1px solid var(--meadow-border)',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove filter ${label}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 16,
          height: 16,
          padding: 0,
          lineHeight: 0,
          borderRadius: '50%',
          border: 'none',
          background: 'transparent',
          color: 'inherit',
          cursor: 'pointer',
          opacity: 0.75,
        }}
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
          <line x1="18" y1="6" x2="6" y2="18" />
          <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
      </button>
    </span>
  )
}

export default function AuditLogsTab({
  departments = [],
  initialDeptFilter = '',
  onClearInitialDeptFilter,
  onToast,
}) {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedCategories, setSelectedCategories] = useState(() => new Set())
  const [selectedDepts, setSelectedDepts] = useState(() => new Set())
  const [selectedRoles, setSelectedRoles] = useState(() => new Set())
  const [dateRange, setDateRange] = useState('all')
  const [search, setSearch] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [viewMode, setViewMode] = useState('timeline') // 'timeline' | 'table'

  const onClearInitialDeptRef = useRef(onClearInitialDeptFilter)
  useEffect(() => {
    onClearInitialDeptRef.current = onClearInitialDeptFilter
  }, [onClearInitialDeptFilter])

  useEffect(() => {
    if (initialDeptFilter) {
      setSelectedDepts(new Set([String(initialDeptFilter).toUpperCase()]))
      onClearInitialDeptRef.current?.()
    }
  }, [initialDeptFilter])

  const loadLogs = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await saGetAuditLogs({ limit: 200 })
      setLogs(Array.isArray(res?.logs) ? res.logs : [])
    } catch (err) {
      setError(getApiError(err, 'Could not load system audit logs.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadLogs()
  }, [loadLogs])

  const deptByCode = useMemo(() => {
    const map = {}
    departments.forEach(d => {
      map[String(d.code || '').toUpperCase()] = d
    })
    return map
  }, [departments])

  const filtered = useMemo(
    () =>
      filterAuditLogs(logs, {
        categories: selectedCategories,
        departments: selectedDepts,
        roles: selectedRoles,
        dateRange,
        search,
      }),
    [logs, selectedCategories, selectedDepts, selectedRoles, dateRange, search],
  )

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

  const activeFilterCount =
    selectedCategories.size +
    selectedDepts.size +
    selectedRoles.size +
    (dateRange !== 'all' ? 1 : 0)

  const clearAllFilters = () => {
    setSelectedCategories(new Set())
    setSelectedDepts(new Set())
    setSelectedRoles(new Set())
    setDateRange('all')
    setSearch('')
  }

  function handleExportCsv() {
    const dateTag = new Date().toISOString().slice(0, 10)
    const headers = ['Timestamp', 'Action', 'Category', 'Actor Name', 'Actor Role', 'Actor Email', 'Target', 'Department', 'Details']
    const rows = filtered.map(item => [
      item.timestamp || '',
      item.action || '',
      item.category || '',
      item.actorName || 'System',
      resolveNormalizedRole(item),
      item.actorEmail || '',
      item.target || '',
      item.department || '',
      item.details || '',
    ])
    exportCsv(`assigna-audit-log-${dateTag}.csv`, headers, rows)
    onToast?.(`Exported ${filtered.length} audit event${filtered.length === 1 ? '' : 's'} to CSV.`)
  }

  const renderDeptBadge = useCallback(
    item => {
      if (!item.department) return null
      const code = String(item.department).toUpperCase()
      return (
        <DeptChip
          department={deptByCode[code] || item.department}
          label={deptByCode[code]?.displayCode || item.department}
        />
      )
    },
    [deptByCode],
  )

  return (
    <div>
      <div id="tour-sa-audit-head" className="sa-section-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h1 style={{ margin: 0, fontSize: 'clamp(20px, 3.6vw, 24px)', fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
            System Audit Log
          </h1>
          <ReadinessInfoBadge
            label="About System Audit Log"
            title="System Audit Log"
            items={[
              { key: 'scope', label: 'Scope', text: 'All departments and roles across the entire system.' },
              { key: 'filters', label: 'Advanced filters', text: 'Combine multiple categories, departments, actor roles, and date ranges to narrow events.' },
            ]}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="sa-btn" onClick={handleExportCsv} disabled={filtered.length === 0}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Export CSV
          </button>
          <button type="button" className="sa-btn sa-btn-soft" onClick={loadLogs} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh Log'}
          </button>
        </div>
      </div>

      {/* Clean Single-Row Toolbar */}
      <div
        id="tour-sa-audit-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
          marginBottom: filtersOpen || activeFilterCount > 0 ? 10 : 14,
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 0 }}>
          <svg
            width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--muted2)" strokeWidth="2.4"
            aria-hidden="true"
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          >
            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            className="sa-input"
            aria-label="Search audit events"
            style={{ background: 'var(--surface)', paddingLeft: 34, paddingRight: search ? 30 : 12 }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by actor, target, action, or changed field…"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              style={{
                position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                border: 'none', background: 'transparent', color: 'var(--muted2)',
                cursor: 'pointer', padding: 4, fontSize: 15, lineHeight: 1,
              }}
            >
              ×
            </button>
          )}
        </div>

        <button
          type="button"
          className={`sa-btn${filtersOpen || activeFilterCount > 0 ? ' sa-btn-soft' : ''}`}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(v => !v)}
          style={{ gap: 7, whiteSpace: 'nowrap' }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
          </svg>
          Filters
          {activeFilterCount > 0 && (
            <span
              style={{
                minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
                background: 'var(--meadow)', color: '#fff',
                fontSize: 10.5, fontWeight: 700,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>

        <div
          role="tablist"
          aria-label="Audit log view mode"
          style={{
            display: 'inline-flex',
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 9,
            padding: 3,
            gap: 2,
            flexShrink: 0,
          }}
        >
          {[
            { id: 'timeline', label: 'Timeline' },
            { id: 'table', label: 'Table' },
          ].map(opt => {
            const active = viewMode === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setViewMode(opt.id)}
                style={{
                  padding: '5px 11px',
                  borderRadius: 6,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 12,
                  fontWeight: active ? 700 : 500,
                  fontFamily: 'inherit',
                  background: active ? 'var(--meadow-soft)' : 'transparent',
                  color: active ? 'var(--meadow-text)' : 'var(--muted)',
                  transition: 'all 0.14s ease',
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', whiteSpace: 'nowrap', marginLeft: 'auto' }}>
          {filtered.length === logs.length
            ? `${logs.length} event${logs.length === 1 ? '' : 's'}`
            : `${filtered.length} of ${logs.length}`}
        </span>
      </div>

      {/* Collapsible Multi-Select Advanced Filter Panel */}
      {filtersOpen && (
        <div
          style={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '14px 16px',
            marginBottom: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted2)' }}>
              Categories <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>(select one or more)</span>
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {CATEGORIES.map(c => (
                <FilterPillButton
                  key={c.id}
                  active={selectedCategories.has(c.id)}
                  onClick={() => setSelectedCategories(prev => toggleSetValue(prev, c.id))}
                >
                  {c.label}
                </FilterPillButton>
              ))}
            </div>
          </div>

          {departments.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted2)' }}>
                Departments <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>(select one or more)</span>
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {departments.map(d => {
                  const code = String(d.code || '').toUpperCase()
                  return (
                    <FilterPillButton
                      key={code}
                      active={selectedDepts.has(code)}
                      dotColor={getDeptAccent(d)}
                      onClick={() => setSelectedDepts(prev => toggleSetValue(prev, code))}
                    >
                      {d.displayCode || code}
                    </FilterPillButton>
                  )
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 14 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted2)' }}>
                Actor Role
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {ACTOR_ROLES.map(r => (
                  <FilterPillButton
                    key={r}
                    active={selectedRoles.has(r)}
                    onClick={() => setSelectedRoles(prev => toggleSetValue(prev, r))}
                  >
                    {r}
                  </FilterPillButton>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--muted2)' }}>
                Time Range
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {DATE_RANGES.map(dr => (
                  <FilterPillButton
                    key={dr.id}
                    active={dateRange === dr.id}
                    onClick={() => setDateRange(dr.id)}
                  >
                    {dr.label}
                  </FilterPillButton>
                ))}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
            <div>
              {(activeFilterCount > 0 || search) && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  style={{
                    border: 'none', background: 'transparent', padding: 0,
                    fontSize: 12, fontWeight: 600, color: 'var(--muted)',
                    cursor: 'pointer', textDecoration: 'underline', fontFamily: 'inherit',
                  }}
                >
                  Reset all filters
                </button>
              )}
            </div>
            <button type="button" className="sa-btn sa-btn-soft" style={{ padding: '5px 14px', fontSize: 12 }} onClick={() => setFiltersOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* Active Filter Chips Summary Row */}
      {activeFilterCount > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
          {Array.from(selectedCategories).map(id => (
            <ActiveChip
              key={`cat-${id}`}
              label={CATEGORY_LABELS[id] || id}
              onRemove={() => setSelectedCategories(prev => toggleSetValue(prev, id))}
            />
          ))}
          {Array.from(selectedDepts).map(code => (
            <ActiveChip
              key={`dept-${code}`}
              label={deptByCode[code]?.displayCode || code}
              onRemove={() => setSelectedDepts(prev => toggleSetValue(prev, code))}
            />
          ))}
          {Array.from(selectedRoles).map(role => (
            <ActiveChip
              key={`role-${role}`}
              label={role}
              onRemove={() => setSelectedRoles(prev => toggleSetValue(prev, role))}
            />
          ))}
          {dateRange !== 'all' && (
            <ActiveChip
              label={DATE_RANGE_LABELS[dateRange] || dateRange}
              onRemove={() => setDateRange('all')}
            />
          )}
          <button
            type="button"
            onClick={clearAllFilters}
            style={{
              border: 'none', background: 'transparent', padding: '2px 6px',
              fontSize: 11.5, fontWeight: 600, color: 'var(--muted)',
              cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            Clear all
          </button>
        </div>
      )}

      {error && (
        <div style={{
          marginBottom: 14, padding: '10px 14px', borderRadius: 10,
          background: 'var(--status-err-bg)', border: '1px solid var(--status-err-border)',
          color: 'var(--status-err-text)', fontSize: 12.5, fontWeight: 600,
        }}>
          {error}
        </div>
      )}

      <div id="tour-sa-audit-table">
        {loading && logs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)', fontSize: 13, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12 }}>
            Loading audit logs…
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)', fontSize: 13, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <span>
              {logs.length === 0
                ? 'No system audit events recorded yet.'
                : 'No audit events match your current filters.'}
            </span>
            {logs.length > 0 && (activeFilterCount > 0 || search) && (
              <button type="button" className="sa-btn" style={{ padding: '5px 12px', fontSize: 12 }} onClick={clearAllFilters}>
                Clear filters
              </button>
            )}
          </div>
        ) : viewMode === 'timeline' ? (
          <TimelineGroups groups={groupedByDate} renderBadge={renderDeptBadge} />
        ) : (
          <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="System audit events">
            <table className="sa-table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Activity</th>
                  <th scope="col">Dept</th>
                  <th scope="col">Changes</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item, idx) => {
                  const verb = getActionVerb(item.action, item)
                  const destructive = /DELETED|CLEARED|UNFINALIZED|DISABLED/.test((item.action || '').toUpperCase())
                  return (
                    <tr key={item.logId || `${item.timestamp}-${idx}`}>
                      <th scope="row" title={formatFullTime(item.timestamp)}>
                        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)', whiteSpace: 'nowrap' }}>
                          {formatRelativeTime(item.timestamp)}
                        </span>
                      </th>
                      <td data-label="Actor">
                        <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)' }}>{item.actorName || 'System'}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted2)' }}>{resolveNormalizedRole(item)}</div>
                      </td>
                      <td data-label="Activity">
                        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                          {verb}{' '}
                          {item.target && (
                            <strong style={{ color: destructive ? '#DC2626' : 'var(--ink)' }}>{item.target}</strong>
                          )}
                        </span>
                      </td>
                      <td data-label="Dept">
                        {renderDeptBadge(item) || '—'}
                      </td>
                      <td data-label="Changes">
                        <ChangeChips changes={item.changes} details={item.details} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
