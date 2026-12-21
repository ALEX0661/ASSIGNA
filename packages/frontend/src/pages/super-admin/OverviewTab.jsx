import { useCallback, useEffect, useMemo, useState } from 'react'
import { saGetAuditLogs, saRefreshCaches } from '../../services/api'
import { DeptChip, StatusPill } from './SuperAdmin.parts'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import {
  formatRelativeTime,
  formatUptime,
  getApiError,
  getDeptAccent,
  getDeptReadiness,
  getDeptSeal,
} from './superAdminUtils'

function actionTone(action = '') {
  const a = action.toUpperCase()
  if (a.includes('DELETED') || a.includes('CANCELLED') || a.includes('DISABLED')) return 'err'
  if (a.includes('RESET') || a.includes('REVOKED') || a.includes('CLEARED')) return 'warn'
  if (a.includes('CREATED') || a.includes('ENABLED') || a.includes('PROVISIONED') || a.includes('REFRESHED')) return 'ok'
  return 'neutral'
}

export default function OverviewTab({
  departments = [],
  loadingDepts = false,
  accountSummary = null,
  monitorSnap = null,
  onRefreshAll,
  onToast,
  onNavigateTab,
  onOpenCreateDept,
  onOpenCreateAccount,
  onManageDept,
  onAssignDean,
  onJumpToAccounts,
  onJumpToAudit,
}) {
  const [recentLogs, setRecentLogs] = useState([])
  const [loadingLogs, setLoadingLogs] = useState(true)
  const [refreshingCaches, setRefreshingCaches] = useState(false)

  const loadRecentLogs = useCallback(async () => {
    setLoadingLogs(true)
    try {
      const res = await saGetAuditLogs({ limit: 7 })
      setRecentLogs(Array.isArray(res?.logs) ? res.logs : [])
    } catch {
      /* optional overview feed */
    } finally {
      setLoadingLogs(false)
    }
  }, [])

  useEffect(() => {
    loadRecentLogs()
  }, [loadRecentLogs])

  async function handleQuickCacheRefresh() {
    setRefreshingCaches(true)
    try {
      await saRefreshCaches()
      onToast?.('Refreshed all Firestore & event caches across all departments.')
      onRefreshAll?.()
      loadRecentLogs()
    } catch (err) {
      onToast?.(getApiError(err, 'Could not refresh caches.'), 'err')
    } finally {
      setRefreshingCaches(false)
    }
  }

  const totalFaculty = departments.reduce((s, d) => s + (d.facultyCount || 0), 0)
  const totalCourses = departments.reduce((s, d) => s + (d.courseCount || 0), 0)
  const totalRooms   = departments.reduce((s, d) => s + (d.roomCount || 0), 0)
  const totalDeans   = departments.reduce((s, d) => s + ((d.deans || []).length), 0)
  const coveredColleges = departments.filter(d => (d.deans || []).length > 0).length
  const missingDeanCount = departments.length - coveredColleges

  const runtime = monitorSnap?.runtime || {}
  const totals = monitorSnap?.totals || {}
  const activeSolvers = monitorSnap?.solvers?.activeCount ?? 0
  const isHealthy = runtime.status === 'healthy'
  const fallbackCaches = (monitorSnap?.caches?.firestore || []).filter(c => c.status === 'fallback')

  // Governance checks surfaced as actionable cards
  const alerts = useMemo(() => {
    const list = []
    departments.forEach(d => {
      const readiness = getDeptReadiness(d)
      if ((d.deans || []).length === 0) {
        list.push({
          id: `no-dean-${d.code}`,
          tone: 'err',
          title: `${d.displayCode || d.code} has no Dean assigned`,
          desc: 'Provision a Dean account so this college can manage its own schedule and approvals.',
          actionLabel: '+ Assign Dean',
          onAction: () => onAssignDean?.(d),
        })
      } else if (!readiness.ready) {
        list.push({
          id: `setup-${d.code}`,
          tone: 'warn',
          title: `${d.displayCode || d.code} workspace incomplete (${readiness.score}/${readiness.total})`,
          desc: `Missing ${readiness.missing.join(', ')} configuration before generating schedules.`,
          actionLabel: 'Inspect College',
          onAction: () => onManageDept?.(d),
        })
      }
    })

    if ((accountSummary?.disabled ?? 0) > 0) {
      list.push({
        id: 'disabled-accounts',
        tone: 'info',
        title: `${accountSummary.disabled} suspended account${accountSummary.disabled === 1 ? '' : 's'}`,
        desc: 'Review suspended accounts or re-enable access in Account Control.',
        actionLabel: 'Review Accounts',
        onAction: () => onJumpToAccounts?.({ status: 'DISABLED' }),
      })
    }

    if (monitorSnap && !isHealthy) {
      list.push({
        id: 'degraded-cache',
        tone: 'warn',
        title: `Server operating with ${fallbackCaches.length || 1} disk-snapshot cache fallback`,
        desc: 'Firestore quota or connectivity dipped earlier; refresh caches once quota stabilizes.',
        actionLabel: 'Open Monitor',
        onAction: () => onNavigateTab?.('monitor'),
      })
    }

    if (activeSolvers > 0) {
      list.push({
        id: 'active-solvers',
        tone: 'ok',
        title: `${activeSolvers} CP-SAT schedule solve${activeSolvers === 1 ? '' : 's'} running live`,
        desc: 'Monitor solver progress, phase timing, or cancel runaway jobs in System Monitor.',
        actionLabel: 'Watch Solvers',
        onAction: () => onNavigateTab?.('monitor'),
      })
    }

    return list
  }, [
    departments, accountSummary, monitorSnap, isHealthy, fallbackCaches.length,
    activeSolvers, onAssignDean, onManageDept, onJumpToAccounts, onNavigateTab,
  ])

  // Role distribution for Donut Chart + accessible <dl> legend
  const roleData = useMemo(() => {
    const total = accountSummary?.total || 0
    const superAdmins = accountSummary?.superAdmins || 0
    const deans = accountSummary?.deans || 0
    const chairs = accountSummary?.coordinators || 0
    const faculty = accountSummary?.faculty || 0
    const segments = [
      { key: 'DEAN', label: 'Deans', count: deans, color: '#D97706' },
      { key: 'CHAIR', label: 'Program Chairs', count: chairs, color: '#2563EB' },
      { key: 'FACULTY', label: 'Faculty', count: faculty, color: '#15803D' },
      { key: 'SUPER_ADMIN', label: 'Super Admins', count: superAdmins, color: '#7C3AED' },
    ]
    const sumSeg = segments.reduce((a, b) => a + b.count, 0)
    if (!sumSeg) {
      return { total, segments, gradient: 'conic-gradient(var(--border) 0 100%)' }
    }
    let acc = 0
    const stops = []
    segments.forEach(seg => {
      if (seg.count <= 0) return
      const pct = (seg.count / sumSeg) * 100
      const start = acc
      acc += pct
      stops.push(`${seg.color} ${start.toFixed(2)}% ${acc.toFixed(2)}%`)
    })
    return {
      total,
      segments,
      gradient: `conic-gradient(${stops.join(', ')})`,
    }
  }, [accountSummary])

  const maxLoad = useMemo(() => {
    return Math.max(1, ...departments.map(d => (d.facultyCount || 0) + (d.courseCount || 0) + (d.roomCount || 0)))
  }, [departments])

  const kpis = [
    {
      label: 'Colleges & Depts',
      value: departments.length,
      sub: `${departments.filter(d => getDeptReadiness(d).ready).length} fully ready`,
      accent: 'var(--meadow)',
      soft: 'var(--meadow-soft)',
      text: 'var(--meadow-text)',
      border: 'var(--meadow-border)',
      onClick: () => onNavigateTab?.('departments'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/>
        </svg>
      ),
    },
    {
      label: 'User Accounts',
      value: accountSummary?.total ?? '—',
      sub: accountSummary ? `${accountSummary.active} active · ${accountSummary.disabled} disabled` : 'Loading…',
      accent: 'var(--meadow)',
      soft: 'var(--meadow-soft)',
      text: 'var(--meadow-text)',
      border: 'var(--meadow-border)',
      onClick: () => onNavigateTab?.('accounts'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/>
          <path d="M20 8v6"/><path d="M23 11h-6"/>
        </svg>
      ),
    },
    {
      label: 'Assigned Deans',
      value: totalDeans,
      sub: missingDeanCount > 0 ? `${missingDeanCount} college awaiting Dean` : `${coveredColleges}/${departments.length || 0} colleges covered`,
      accent: missingDeanCount > 0 ? 'var(--sa-amber)' : 'var(--meadow)',
      soft: missingDeanCount > 0 ? 'var(--sa-amber-soft)' : 'var(--meadow-soft)',
      text: missingDeanCount > 0 ? 'var(--sa-amber-text)' : 'var(--meadow-text)',
      border: missingDeanCount > 0 ? 'var(--sa-amber-border)' : 'var(--meadow-border)',
      onClick: () => onJumpToAccounts?.({ role: 'DEAN' }),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
      ),
    },
    {
      label: 'Active Faculty',
      value: totalFaculty,
      sub: `${accountSummary?.coordinators ?? 0} Program Chairs`,
      accent: 'var(--meadow)',
      soft: 'var(--meadow-soft)',
      text: 'var(--meadow-text)',
      border: 'var(--meadow-border)',
      onClick: () => onJumpToAccounts?.({ role: 'FACULTY' }),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
          <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
        </svg>
      ),
    },
    {
      label: 'Catalog Courses',
      value: totalCourses,
      sub: `Across ${departments.reduce((s, d) => s + (d.programs?.length || 0), 0)} degree programs`,
      accent: 'var(--meadow)',
      soft: 'var(--meadow-soft)',
      text: 'var(--meadow-text)',
      border: 'var(--meadow-border)',
      onClick: () => onNavigateTab?.('departments'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
        </svg>
      ),
    },
    {
      label: 'Rooms & Schedules',
      value: totalRooms,
      sub: `${totals.publishedSchedules ?? 0} published · ${totals.schedules ?? 0} saved`,
      accent: 'var(--meadow)',
      soft: 'var(--meadow-soft)',
      text: 'var(--meadow-text)',
      border: 'var(--meadow-border)',
      onClick: () => onNavigateTab?.('monitor'),
      icon: (
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/>
          <line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
        </svg>
      ),
    },
  ]

  return (
    <div>
      {/* Executive Hero Banner */}
      <section id="tour-sa-hero" className="sa-hero" aria-label="System administration overview">
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: 'clamp(21px, 3.6vw, 26px)', fontWeight: 800, fontFamily: "'Sora', sans-serif", color: '#FFFFFF', letterSpacing: '-0.02em' }}>
              Gordon College Oversight
            </h1>
            {monitorSnap && (
              <span className="sa-hero-meta">
                <span className="sa-pulse-dot" style={{ background: isHealthy ? '#6EE7B7' : '#FCD34D' }} aria-hidden="true" />
                {isHealthy ? 'Operational' : 'Degraded'} · {formatUptime(runtime.uptimeSeconds)}
              </span>
            )}
            {monitorSnap && activeSolvers > 0 && (
              <span className="sa-hero-meta">
                {activeSolvers} active solver{activeSolvers === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <button type="button" className="sa-hero-btn sa-hero-btn-solid" onClick={onOpenCreateDept}>
            + Add Department
          </button>
          <button type="button" className="sa-hero-btn" onClick={onOpenCreateAccount}>
            + Create Account
          </button>
          <button type="button" className="sa-hero-btn" onClick={handleQuickCacheRefresh} disabled={refreshingCaches}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
            </svg>
            {refreshingCaches ? 'Refreshing…' : 'Refresh Caches'}
          </button>
        </div>
      </section>

      {/* Balanced 3x2 Theme-Aligned KPI Grid */}
      <div id="tour-sa-kpis" className="sa-kpi-grid">
        {kpis.map(k => (
          <button
            key={k.label}
            type="button"
            className="sa-kpi"
            onClick={k.onClick}
            style={{ '--kpi-accent': k.accent, '--kpi-border': k.border }}
          >
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {k.label}
              </div>
              <div className="sa-kpi-num">
                {loadingDepts ? '—' : k.value}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 5, fontWeight: 500 }}>
                {k.sub}
              </div>
            </div>
            <div style={{
              width: 38, height: 38, borderRadius: 11, flexShrink: 0,
              background: k.soft, border: `1px solid ${k.border}`, color: k.text,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              {k.icon}
            </div>
          </button>
        ))}
      </div>

      {/* Row 1: Governance Alerts + Role Distribution Donut */}
      <div className="sa-grid-2">
        <section id="tour-sa-alerts" className="sa-card" aria-label="Governance checks and alerts">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
                Governance &amp; Health Checks
              </h2>
              <ReadinessInfoBadge
                label="About governance checks"
                title="Governance & Health Checks"
              >
                Surfaces missing Deans, incomplete college workspaces, suspended users, fallback caches, and active solver runs.
              </ReadinessInfoBadge>
            </div>
            <StatusPill
              tone={alerts.some(a => a.tone === 'err') ? 'err' : alerts.some(a => a.tone === 'warn') ? 'warn' : 'ok'}
              label={alerts.length === 0 ? 'All Clear' : `${alerts.length} Item${alerts.length === 1 ? '' : 's'}`}
            />
          </div>

          {alerts.length === 0 ? (
            <div style={{
              padding: '20px 16px', borderRadius: 12,
              background: 'var(--status-ok-bg)', border: '1px solid var(--status-ok-border)',
              color: 'var(--status-ok-text)', display: 'flex', alignItems: 'center', gap: 12,
            }}>
              <div style={{
                width: 34, height: 34, borderRadius: '50%', background: 'var(--surface)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Every department is staffed and healthy</div>
                <div style={{ fontSize: 11.5, opacity: 0.9, marginTop: 2 }}>
                  All colleges have Deans, programs, rooms, and courses ready for scheduling.
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {alerts.slice(0, 5).map(al => (
                <div
                  key={al.id}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
                    padding: '10px 12px', borderRadius: 11,
                    background: 'var(--bg)', border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 3, flexWrap: 'wrap' }}>
                      <StatusPill tone={al.tone} label={al.tone === 'err' ? 'Action Needed' : al.tone === 'warn' ? 'Attention' : al.tone === 'ok' ? 'Live' : 'Notice'} />
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>{al.title}</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{al.desc}</div>
                  </div>
                  <button
                    type="button"
                    className="sa-btn sa-btn-soft sa-compact-chip"
                    style={{ padding: '6px 11px', fontSize: 11.5 }}
                    onClick={al.onAction}
                  >
                    {al.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="sa-card" aria-label="Account role distribution">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
              Role &amp; Access Distribution
            </h2>
            <button type="button" className="sa-btn sa-compact-chip" style={{ padding: '5px 10px', fontSize: 11.5 }} onClick={() => onNavigateTab?.('accounts')}>
              Manage Users →
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap' }}>
            <div
              className="sa-donut"
              role="img"
              aria-label={`Total ${roleData.total} user accounts across Deans, Program Chairs, Faculty, and Super Admins`}
              style={{ background: roleData.gradient }}
            >
              <div className="sa-donut-center">
                <div style={{ fontSize: 22, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
                  {accountSummary ? roleData.total : '—'}
                </div>
                <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Accounts
                </div>
              </div>
            </div>

            <dl style={{ flex: '1 1 200px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 145px), 1fr))', gap: 8, margin: 0 }}>
              {roleData.segments.map(seg => {
                const pct = roleData.total ? Math.round((seg.count / Math.max(1, roleData.total)) * 100) : 0
                return (
                  <div
                    key={seg.key}
                    onClick={() => onJumpToAccounts?.({ role: seg.key })}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJumpToAccounts?.({ role: seg.key }) } }}
                    style={{
                      padding: '8px 10px', borderRadius: 10,
                      background: 'var(--bg)', border: '1px solid var(--border)',
                      cursor: 'pointer',
                    }}
                  >
                    <dt style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
                      <span style={{ width: 9, height: 9, borderRadius: '50%', background: seg.color, flexShrink: 0 }} aria-hidden="true" />
                      {seg.label}
                    </dt>
                    <dd style={{ margin: '3px 0 0', display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
                      <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)', fontFamily: "'Sora', sans-serif", fontVariantNumeric: 'tabular-nums' }}>
                        {accountSummary ? seg.count : '—'}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
                        {accountSummary ? `${pct}%` : ''}
                      </span>
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        </section>
      </div>

      {/* Row 2: College Capacity & Recent Activity */}
      <div className="sa-grid-2" style={{ marginBottom: 0 }}>
        <section id="tour-sa-colleges" className="sa-card" aria-label="College readiness and capacity">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
              College Workspaces &amp; Capacity
            </h2>
            <button type="button" className="sa-btn sa-compact-chip" style={{ padding: '5px 10px', fontSize: 11.5 }} onClick={() => onNavigateTab?.('departments')}>
              View All →
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {departments.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                {loadingDepts ? 'Loading colleges…' : 'No departments found.'}
              </div>
            ) : departments.map(d => {
              const accent = getDeptAccent(d)
              const load = (d.facultyCount || 0) + (d.courseCount || 0) + (d.roomCount || 0)
              const pct = Math.max(4, Math.round((load / maxLoad) * 100))
              const readiness = getDeptReadiness(d)
              return (
                <div
                  key={d.code}
                  style={{
                    padding: '10px 12px', borderRadius: 11,
                    background: 'var(--bg)', border: '1px solid var(--border)',
                    display: 'flex', flexDirection: 'column', gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                      <img
                        src={getDeptSeal(d)}
                        alt={d.displayCode || d.code}
                        className="no-theme-filter"
                        style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'contain', background: '#fff', border: '1px solid var(--border)', padding: 1, flexShrink: 0 }}
                      />
                      <DeptChip department={d} />
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {d.name}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <StatusPill
                        tone={readiness.ready ? 'ok' : 'warn'}
                        label={readiness.ready ? 'Ready' : `${readiness.score}/${readiness.total} Setup`}
                      />
                      <button
                        type="button"
                        className="sa-btn sa-compact-chip"
                        style={{ padding: '4px 8px', fontSize: 11 }}
                        onClick={() => onManageDept?.(d)}
                      >
                        Manage
                      </button>
                    </div>
                  </div>
                  <div className="sa-progress-track" aria-hidden="true">
                    <div className="sa-progress-fill" style={{ width: `${pct}%`, '--fill-color': accent }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', flexWrap: 'wrap', gap: 8 }}>
                    <span>
                      <strong style={{ color: 'var(--ink)' }}>{d.facultyCount ?? 0}</strong> faculty ·{' '}
                      <strong style={{ color: 'var(--ink)' }}>{d.courseCount ?? 0}</strong> courses ·{' '}
                      <strong style={{ color: 'var(--ink)' }}>{d.roomCount ?? 0}</strong> rooms
                    </span>
                    <span>
                      <strong style={{ color: 'var(--ink)' }}>{d.programs?.length || 0}</strong> programs
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <section className="sa-card" aria-label="Recent system activity">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
              Recent Governance Activity
            </h2>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="sa-btn sa-compact-chip" style={{ padding: '5px 9px', fontSize: 11.5 }} onClick={loadRecentLogs} disabled={loadingLogs}>
                Refresh
              </button>
              <button type="button" className="sa-btn sa-compact-chip" style={{ padding: '5px 10px', fontSize: 11.5 }} onClick={() => onJumpToAudit?.('')}>
                Full Log →
              </button>
            </div>
          </div>

          {loadingLogs && recentLogs.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
              Loading recent audit events…
            </div>
          ) : recentLogs.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
              No administrative events recorded yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {recentLogs.map((ev, i) => (
                <div
                  key={ev.logId || `${ev.timestamp}-${i}`}
                  style={{
                    padding: '9px 11px', borderRadius: 10,
                    background: 'var(--bg)', border: '1px solid var(--border)',
                    display: 'flex', flexDirection: 'column', gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <StatusPill tone={actionTone(ev.action)} label={(ev.action || 'EVENT').replaceAll('_', ' ')} />
                      {ev.department && <DeptChip department={ev.department} />}
                    </div>
                    <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                      {formatRelativeTime(ev.timestamp)}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink)', fontWeight: 500, lineHeight: 1.4 }}>
                    {ev.details || ev.target || 'System event'}
                  </div>
                  {(ev.actorName || ev.actorEmail) && (
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      By {ev.actorName || ev.actorEmail}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
