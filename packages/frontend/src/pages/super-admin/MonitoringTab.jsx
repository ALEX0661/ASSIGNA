import { useCallback, useEffect, useRef, useState } from 'react'
import {
  saCancelSolve,
  saClearEventCache,
  saGetMonitor,
  saRefreshCaches,
} from '../../services/api'
import { DeptChip, StatusPill } from './SuperAdmin.parts'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import {
  formatRelativeTime,
  formatUptime,
  getApiError,
} from './superAdminUtils'

function cacheTone(status) {
  if (status === 'live') return 'ok'
  if (status === 'fallback') return 'err'
  if (status === 'unloaded') return 'neutral'
  return 'warn'
}

function solverTone(status) {
  if (status === 'running') return 'ok'
  if (status === 'completed') return 'neutral'
  if (status === 'cancelled') return 'warn'
  if (status === 'failed') return 'err'
  return 'neutral'
}

export default function MonitoringTab({
  departments = [],
  onToast,
  onMonitorUpdate,
  onJumpToAccounts,
  onJumpToAudit,
}) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [busyOp, setBusyOp] = useState('')
  const [cancellingPid, setCancellingPid] = useState('')

  const onMonitorUpdateRef = useRef(onMonitorUpdate)
  useEffect(() => {
    onMonitorUpdateRef.current = onMonitorUpdate
  }, [onMonitorUpdate])

  const loadMonitor = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await saGetMonitor()
      setData(res)
      setLastUpdated(new Date().toISOString())
      onMonitorUpdateRef.current?.(res)
    } catch (err) {
      setError(getApiError(err, 'Could not load system diagnostics.'))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadMonitor()
  }, [loadMonitor])

  useEffect(() => {
    if (!autoRefresh) return undefined
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        loadMonitor({ silent: true })
      }
    }, 15000)
    return () => clearInterval(timer)
  }, [autoRefresh, loadMonitor])

  async function handleRefreshCaches() {
    setBusyOp('refresh')
    try {
      await saRefreshCaches()
      onToast?.('Reloaded all Firestore caches and cleared event cache.')
      await loadMonitor({ silent: true })
    } catch (err) {
      onToast?.(getApiError(err, 'Could not refresh Firestore caches.'), 'err')
    } finally {
      setBusyOp('')
    }
  }

  async function handleClearEventCache() {
    setBusyOp('clear_evt')
    try {
      const res = await saClearEventCache()
      onToast?.(`Cleared ${res?.cleared ?? 0} cached schedule event collection(s).`)
      await loadMonitor({ silent: true })
    } catch (err) {
      onToast?.(getApiError(err, 'Could not clear event cache.'), 'err')
    } finally {
      setBusyOp('')
    }
  }

  async function handleCancelSolve(pid) {
    setCancellingPid(pid)
    try {
      await saCancelSolve(pid)
      onToast?.(`Sent stop signal to solver process ${pid}.`)
      await loadMonitor({ silent: true })
    } catch (err) {
      onToast?.(getApiError(err, 'Could not cancel solver process.'), 'err')
    } finally {
      setCancellingPid('')
    }
  }

  const runtime = data?.runtime || {}
  const caches = data?.caches || {}
  const fsCaches = Array.isArray(caches.firestore) ? caches.firestore : []
  const evtCache = caches.eventCache || {}
  const solvers = data?.solvers || {}
  const solverJobs = Array.isArray(solvers.jobs) ? solvers.jobs : []
  const deptRows = Array.isArray(data?.departments) ? data.departments : []
  const totals = data?.totals || {}
  const isHealthy = runtime.status === 'healthy'
  const evtEntries = evtCache.entries ?? 0
  const evtMax = evtCache.maxEntries ?? 50
  const evtPct = evtMax ? Math.min(100, Math.round((evtEntries / evtMax) * 100)) : 0
  const deptMetaMap = Object.fromEntries(departments.map(d => [d.code, d]))

  return (
    <div>
      <div className="sa-section-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h1 style={{ margin: 0, fontSize: 'clamp(20px, 3.6vw, 24px)', fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
            System Monitor &amp; Operations
          </h1>
          <ReadinessInfoBadge
            label="About System Monitor"
            title="System Monitor & Operations"
            items={[
              { key: 'caches', label: 'Caches', text: 'Inspect live vs. fallback status and refresh master Firestore caches or clear schedule event caches.' },
              { key: 'solvers', label: 'Solvers', text: 'Track live CP-SAT schedule solves and stop runaway jobs when needed.' },
            ]}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label style={{
            display: 'inline-flex', alignItems: 'center', gap: 7,
            padding: '7px 11px', borderRadius: 9,
            border: '1px solid var(--border)', background: 'var(--surface)',
            fontSize: 12, fontWeight: 600, color: 'var(--ink)', cursor: 'pointer',
          }}>
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={e => setAutoRefresh(e.target.checked)}
            />
            Auto-refresh (15s)
          </label>
          <button type="button" className="sa-btn sa-btn-soft" onClick={() => loadMonitor()} disabled={loading}>
            Refresh Telemetry
          </button>
        </div>
      </div>

      {error && (
        <div style={{
          marginBottom: 16, padding: '10px 14px', borderRadius: 10,
          background: 'var(--status-err-bg)', border: '1px solid var(--status-err-border)',
          color: 'var(--status-err-text)', fontSize: 12.5, fontWeight: 600,
        }}>
          {error}
        </div>
      )}

      {/* Runtime Health + Quick Operations Strip */}
      <div
        id="tour-sa-monitor-health"
        className="sa-card"
        style={{
          marginBottom: 18,
          borderBlockStart: `4px solid ${isHealthy || !data ? 'var(--sa-emerald)' : 'var(--sa-amber)'}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0, flex: '1 1 320px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <StatusPill
                tone={loading && !data ? 'neutral' : isHealthy ? 'ok' : 'warn'}
                pulse={isHealthy}
                label={loading && !data ? 'Checking health…' : isHealthy ? 'All Systems Operational' : 'Degraded — Fallback Active'}
              />
              {lastUpdated && (
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  Updated {formatRelativeTime(lastUpdated)}
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 125px), 1fr))', gap: 8 }}>
              {[
                { label: 'Uptime', val: data ? formatUptime(runtime.uptimeSeconds) : '—' },
                { label: 'Worker PID', val: runtime.pid ?? '—' },
                { label: 'Python', val: runtime.pythonVersion || '—' },
                { label: 'Active Solvers', val: solvers.activeCount ?? 0, accent: solvers.activeCount > 0 ? 'var(--meadow-text)' : undefined },
                { label: 'Published', val: `${totals.publishedSchedules ?? 0}/${totals.schedules ?? 0}` },
                { label: 'Approvals Pending', val: deptRows.reduce((s, r) => s + (r.pendingApprovals || 0), 0) },
              ].map(m => (
                <div
                  key={m.label}
                  style={{
                    padding: '8px 10px', borderRadius: 10,
                    background: 'var(--bg)', border: '1px solid var(--border)',
                  }}
                >
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {m.label}
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: m.accent || 'var(--ink)', marginTop: 2, fontFamily: "'Sora', sans-serif" }}>
                    {m.val}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div id="tour-sa-monitor-ops" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="sa-btn sa-btn-primary"
              onClick={handleRefreshCaches}
              disabled={busyOp !== ''}
            >
              {busyOp === 'refresh' ? 'Reloading…' : 'Refresh All Caches'}
            </button>
            <button
              type="button"
              className="sa-btn"
              onClick={handleClearEventCache}
              disabled={busyOp !== ''}
            >
              {busyOp === 'clear_evt' ? 'Clearing…' : 'Clear Event Cache'}
            </button>
          </div>
        </div>
        {runtime.telemetryError && (
          <div style={{
            marginTop: 10, padding: '8px 11px', borderRadius: 8,
            background: 'var(--status-warn-bg)', border: '1px solid var(--status-warn-border)',
            color: 'var(--status-warn-text)', fontSize: 11.5, fontWeight: 600,
          }}>
            Firestore telemetry warning: {runtime.telemetryError}
          </div>
        )}
      </div>

      {/* Diagnostic Grid: Caches + Solver Monitor */}
      <div id="tour-sa-monitor-caches" className="sa-diag-grid">
        {/* Cache Diagnostics */}
        <section className="sa-card" aria-label="Cache Health">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
              Firestore &amp; Memory Caches
            </h2>
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--muted)' }}>
              Single-worker store
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
            {fsCaches.map(item => (
              <div
                key={item.key}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                  padding: '8px 11px', borderRadius: 10,
                  background: 'var(--bg)', border: '1px solid var(--border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)' }}>{item.label}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    ({typeof item.count === 'number' ? `${item.count} items` : item.count})
                  </span>
                </div>
                <StatusPill
                  tone={cacheTone(item.status)}
                  label={item.status === 'live' ? 'Live' : item.status === 'fallback' ? 'Disk Fallback' : item.status === 'unloaded' ? 'Snapshot / Lazy' : item.status}
                />
              </div>
            ))}
          </div>

          <div style={{
            padding: 12, borderRadius: 12,
            background: 'var(--bg)', border: '1px solid var(--border)',
            display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
          }}>
            <div
              className="sa-donut"
              role="img"
              aria-label={`Event cache usage ${evtEntries} of ${evtMax} entries (${evtPct}%)`}
              style={{
                '--donut-size': '84px',
                '--donut-cut': '13px',
                background: `conic-gradient(var(--meadow) ${evtPct}%, var(--border) 0)`,
              }}
            >
              <div className="sa-donut-center">
                <div style={{ fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
                  {evtPct}%
                </div>
                <div style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--muted)' }}>USED</div>
              </div>
            </div>

            <dl style={{ flex: '1 1 160px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6, margin: 0, fontSize: 11.5 }}>
              <div>
                <dt style={{ color: 'var(--muted)', fontSize: 10.5, fontWeight: 600 }}>Cached Collections</dt>
                <dd style={{ margin: 0, fontWeight: 800, color: 'var(--ink)' }}>{evtEntries} / {evtMax}</dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)', fontSize: 10.5, fontWeight: 600 }}>Entry TTL</dt>
                <dd style={{ margin: 0, fontWeight: 800, color: 'var(--ink)' }}>{evtCache.ttlSeconds ?? 300}s</dd>
              </div>
              <div>
                <dt style={{ color: 'var(--muted)', fontSize: 10.5, fontWeight: 600 }}>Oldest Entry</dt>
                <dd style={{ margin: 0, fontWeight: 800, color: 'var(--ink)' }}>{evtCache.oldest_age_s ?? 0}s</dd>
              </div>
            </dl>
          </div>

          {Array.isArray(evtCache.keys) && evtCache.keys.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 10 }}>
              {evtCache.keys.slice(0, 6).map(k => (
                <code key={k} style={{
                  fontSize: 10.5, padding: '2px 6px', borderRadius: 5,
                  background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--ink)',
                }}>
                  {k}
                </code>
              ))}
              {evtCache.keys.length > 6 && (
                <span style={{ fontSize: 11, color: 'var(--muted)' }}>+{evtCache.keys.length - 6} more</span>
              )}
            </div>
          )}
        </section>

        {/* CP-SAT Solver Monitor */}
        <section className="sa-card" aria-label="CP-SAT Solver Jobs">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
              CP-SAT Solver Monitor
            </h2>
            <StatusPill
              tone={solvers.activeCount > 0 ? 'ok' : 'neutral'}
              pulse={solvers.activeCount > 0}
              label={`${solvers.activeCount ?? 0} Running`}
            />
          </div>

          {solverJobs.length === 0 ? (
            <div style={{
              padding: '32px 16px', textAlign: 'center', borderRadius: 12,
              background: 'var(--bg)', border: '1px dashed var(--border)',
              color: 'var(--muted)', fontSize: 12.5,
            }}>
              No solver runs recorded in this server uptime yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 330, overflowY: 'auto', paddingRight: 2 }}>
              {solverJobs.map(job => {
                const pct = Math.max(0, Math.min(100, Number(job.progress) || 0))
                return (
                  <div
                    key={job.processId}
                    style={{
                      padding: '10px 12px', borderRadius: 11,
                      background: 'var(--bg)', border: '1px solid var(--border)',
                      display: 'flex', flexDirection: 'column', gap: 7,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <DeptChip department={deptMetaMap[job.department] || job.department} />
                        <code style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink)' }}>
                          {job.processId.slice(0, 12)}
                        </code>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <StatusPill tone={solverTone(job.status)} pulse={job.isRunning} label={job.status} />
                        {job.isRunning && (
                          <button
                            type="button"
                            className="sa-btn sa-btn-danger sa-compact-chip"
                            style={{ padding: '4px 9px', fontSize: 11 }}
                            disabled={cancellingPid === job.processId}
                            onClick={() => handleCancelSolve(job.processId)}
                          >
                            {cancellingPid === job.processId ? 'Stopping…' : 'Cancel Solve'}
                          </button>
                        )}
                      </div>
                    </div>

                    {job.isRunning && (
                      <>
                        <div className="sa-progress-track">
                          <div className="sa-progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)' }}>
                          <span>
                            {job.phaseName
                              ? `Phase ${job.phase || '?'}/${job.totalPhases || '?'} · ${job.phaseName}`
                              : 'Running constraint optimization…'}
                          </span>
                          <strong>{pct}%</strong>
                        </div>
                      </>
                    )}

                    {job.status === 'failed' && job.failureDetail && (
                      <div style={{ fontSize: 11.5, color: 'var(--status-err-text)', fontWeight: 500 }}>
                        {job.failureDetail.summary || job.failureDetail.message || 'Solver reported infeasible constraints.'}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>

      {/* Per-Department Workspace Telemetry */}
      <h2 style={{ margin: '0 0 10px', fontSize: 15.5, fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
        Department Workspace Telemetry
      </h2>
      <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="Department workspace telemetry">
        <table className="sa-table">
          <thead>
            <tr>
              <th scope="col">Department</th>
              <th scope="col">Faculty</th>
              <th scope="col">Courses</th>
              <th scope="col">Rooms</th>
              <th scope="col">Saved Schedules</th>
              <th scope="col">Published</th>
              <th scope="col">Active Queues</th>
              <th scope="col">Pending Approvals</th>
              <th scope="col">In-Memory Events</th>
              <th scope="col">Inspect</th>
            </tr>
          </thead>
          <tbody>
            {deptRows.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: 30, color: 'var(--muted)' }}>
                  {loading ? 'Loading telemetry…' : 'No departments registered.'}
                </td>
              </tr>
            ) : deptRows.map(row => (
              <tr key={row.code}>
                <th scope="row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <DeptChip department={deptMetaMap[row.code] || row} label={row.displayCode || row.code} />
                    <span style={{ fontWeight: 700, color: 'var(--ink)' }}>{row.name}</span>
                  </div>
                </th>
                <td data-label="Faculty">{row.facultyCount}</td>
                <td data-label="Courses">{row.courseCount}</td>
                <td data-label="Rooms">{row.roomCount}</td>
                <td data-label="Saved Schedules">{row.schedules}</td>
                <td data-label="Published">
                  <StatusPill tone={row.publishedSchedules > 0 ? 'ok' : 'neutral'} label={String(row.publishedSchedules)} />
                </td>
                <td data-label="Active Queues">
                  <StatusPill tone={row.activeQueues > 0 ? 'ok' : 'neutral'} label={String(row.activeQueues)} />
                </td>
                <td data-label="Pending Approvals">
                  <StatusPill tone={row.pendingApprovals > 0 ? 'warn' : 'neutral'} label={String(row.pendingApprovals)} />
                </td>
                <td data-label="In-Memory Events">{row.inMemoryEvents}</td>
                <td data-label="Inspect">
                  <div style={{ display: 'inline-flex', gap: 5 }}>
                    <button
                      type="button"
                      className="sa-btn sa-compact-chip"
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => onJumpToAccounts?.(row.code)}
                    >
                      Accounts
                    </button>
                    <button
                      type="button"
                      className="sa-btn sa-compact-chip"
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => onJumpToAudit?.(row.code)}
                    >
                      Logs
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
