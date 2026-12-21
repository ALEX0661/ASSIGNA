import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Tooltip, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, LabelList, Cell,
} from 'recharts'
import { coordGetAnalyticsOverview, coordGetAnalytics } from '../../services/api'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import { STYLE, C, AMBER_TEXT, SOFT, PALETTE, DAY_COLORS, dash, short, scoreColor, bandKeyColor, capDay, plural, STATUS, VERDICT, ctrlBase, TooltipStyle, StandardTooltip, Skel, SectionSkel, Card, CardHeader, Pill, InsightNote, Empty, StatCard, FilterChip, Ring, ScoreChip, RoomChip, SessionLine, Readiness, Compare, Conflicts, Staffing, SORTS, FacultyLedger, DayVolumeCard, HeatmapCard, Sections, RoomUsageCard, ROOM_STATUS, RoomComplianceCard, DraftPill } from './parts/CoordAnalyticsPage.parts'

export default function CoordAnalyticsPage() {
  const [params, setParams] = useSearchParams()
  const wanted = useRef(params.get('schedule'))

  const [overview, setOverview] = useState(null)
  const [detail, setDetail] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [loadingOv, setLoadingOv] = useState(true)
  const [loadingDt, setLoadingDt] = useState(false)
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)

  const loadOverview = useCallback(async () => {
    setLoadingOv(true)
    setError(null)
    try {
      const o = await coordGetAnalyticsOverview()
      setOverview(o)
      // The overview only lists the active term (newest 10), so a linked or picked
      // schedule may not be in it. The detail endpoint validates ownership, so keep it.
      setSelectedId((prev) => prev || wanted.current || o.defaultId)
    } catch (e) {
      setError(e?.response?.data?.detail || e?.message || 'Could not load analytics.')
    } finally {
      setLoadingOv(false)
    }
  }, [])

  useEffect(() => { loadOverview() }, [loadOverview, tick])

  useEffect(() => {
    if (!selectedId) { setDetail(null); return }
    let alive = true
    setLoadingDt(true)
    setParams({ schedule: selectedId }, { replace: true })
    coordGetAnalytics(selectedId)
      .then((d) => { if (alive) { setDetail(d); setError(null) } })
      .catch((e) => { if (alive) setError(e?.response?.data?.detail || e?.message || 'Could not load this schedule.') })
      .finally(() => { if (alive) setLoadingDt(false) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, tick])

  const pick = useCallback((id) => { wanted.current = id; setSelectedId(id) }, [])

  // Picker list: the overview's drafts, plus the selected schedule if it lives outside them
  const outsideOverview = !!(selectedId && overview && !overview.schedules.some((s) => s.id === selectedId))
  const pickerList = useMemo(() => {
    const list = overview?.schedules || []
    if (outsideOverview && detail?.schedule?.id === selectedId) {
      return [{ id: selectedId, name: detail.schedule.name, status: detail.schedule.status }, ...list]
    }
    return list
  }, [overview, outsideOverview, detail, selectedId])

  const busy = loadingOv || loadingDt
  const activeTerm = overview?.term ? `${overview.term.semester || ''} ${overview.term.academicYear || ''}`.trim() : 'All terms'
  const termLabel = outsideOverview && detail?.schedule
    ? `${detail.schedule.semester || ''} ${detail.schedule.academicYear || ''}`.trim() || activeTerm
    : activeTerm
  const noSchedules = !loadingOv && overview && overview.schedules.length === 0 && !selectedId
  const loadingStats = loadingOv || loadingDt || !detail
  const hasContent = detail && !loadingDt && detail.readiness.verdict !== 'empty'

  // Stat-card numbers, derived from the selected schedule
  const stats = useMemo(() => {
    if (!detail) return null
    return {
      sessions: detail.summary.sessions,
      sections: detail.summary.sections,
      instructors: detail.summary.faculty,
      conflicts: detail.conflicts?.totalPairs ?? 0,
      tba: (detail.tbaCourses || []).reduce((n, t) => n + (t.sessions || 0), 0),
      over: (detail.faculty || []).filter((f) => f.overloaded).length,
    }
  }, [detail])

  return (
    <div className="ca-root">
      <style>{STYLE}</style>

      {/* ── Top control bar (same layout as admin Analytics) ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--muted)', padding: '4px 12px', borderRadius: 99, background: 'var(--surface)', border: '1px solid var(--border)' }}>
            {loadingOv
              ? <Skel w={110} h={10} r={5} style={{ display: 'inline-block' }} />
              : <><span style={{ fontWeight: 700, color: C.green }}>{overview?.programCode || 'Program'}</span> · {termLabel}</>}
          </div>
          {pickerList.length > 0 && (
            <DraftPill schedules={pickerList} value={selectedId} onChange={pick} />
          )}
          {outsideOverview && detail && (
            <Pill color={AMBER_TEXT} soft={SOFT.amber}>Outside the active term</Pill>
          )}
          <ReadinessInfoBadge
            label="About schedule analytics and readiness"
            title="Analytics & Submission Readiness"
            items={[
              { key: 'ready', label: 'Submission Readiness', text: 'Checks conflicts, TBA sessions, and unit caps before you submit to the Dean.' },
              { key: 'cross', label: 'Cross-program conflicts', text: 'Clashes against rooms or faculty already locked by earlier approved programs in the queue.' },
            ]}
          />
        </div>

        <button
          type="button"
          className="ca-refresh"
          disabled={busy}
          onClick={() => setTick((t) => t + 1)}
          style={{
            background: 'var(--surface)', color: C.green, border: '1px solid var(--border)',
            borderRadius: 8, padding: '6px 14px', fontSize: 12, fontWeight: 600,
            cursor: busy ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
            display: 'flex', alignItems: 'center', gap: 6, opacity: busy ? 0.6 : 1,
            transition: 'all 0.15s ease',
          }}
        >
          <svg className={busy ? 'ca-spin' : ''} width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
          </svg>
          Refresh
        </button>
      </div>

      {error && (
        <div style={{ padding: '12px 16px', borderRadius: 10, background: 'rgba(220, 38, 38, 0.05)', border: '1px solid rgba(220, 38, 38, 0.25)', color: C.red, fontSize: 12.5, lineHeight: 1.5 }}>
          <strong style={{ marginRight: 6 }}>Error:</strong>{error}
        </div>
      )}

      {noSchedules && (
        <Card>
          <CardHeader title="No saved schedules" subtitle="Nothing to analyse for this term yet" />
          <Empty pad="32px 18px">
            You have no saved schedules for this term yet. Generate one and save it as a draft, then come back here to check it before you submit.
            <div style={{ marginTop: 12 }}><Link className="ca-link" to="/coordinator/scheduler">Go to the scheduler →</Link></div>
          </Empty>
        </Card>
      )}

      {!noSchedules && (
        <>
          {/* ── System health stat cards ── */}
          <div className="ca-stats">
            <StatCard
              label="Sessions" sub={stats ? `${stats.sections} sections · ${stats.instructors} instructors` : ''}
              value={stats?.sessions ?? 0} color={C.green} bg={SOFT.green} loading={loadingStats}
              icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" /></svg>}
            />
            <StatCard
              label="Conflicts" sub="Room / instructor clashes"
              value={stats?.conflicts ?? 0} color={C.red} bg={SOFT.red} loading={loadingStats}
              icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>}
            />
            <StatCard
              label="TBA / Unassigned" sub="Sessions missing an instructor"
              value={stats?.tba ?? 0} color={C.amber} bg="rgba(217, 119, 6, 0.1)" loading={loadingStats}
              icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>}
            />
            <StatCard
              label="Over Unit Cap" sub={stats ? `of ${stats.instructors} instructors` : ''}
              value={stats?.over ?? 0} color={C.blue} bg={SOFT.blue} loading={loadingStats}
              icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>}
            />
          </div>

          {/* ── Readiness ── */}
          {loadingDt || !detail
            ? <Card><CardHeader title="Submission Readiness" subtitle="Can this schedule be submitted as it is?" /><SectionSkel rows={6} /></Card>
            : detail.readiness.verdict === 'empty'
              ? <Card><CardHeader title="Submission Readiness" /><Empty>This schedule has no sessions yet.</Empty></Card>
              : <Readiness d={detail} scheduleId={detail.schedule.id} externalPrograms={detail.externalPrograms} />}

          {/* ── Drafts compared ── */}
          {overview?.schedules?.length > 1 && (
            <Compare overview={overview} selectedId={selectedId} onPick={pick} />
          )}

          {hasContent && (
            <>
              <Conflicts c={detail.conflicts} />
              <Staffing tba={detail.tbaCourses} risks={detail.staffingRisks} />
              <FacultyLedger rows={detail.faculty} />

              <div className="ca-grid2">
                <DayVolumeCard byDay={detail.byDay} />
                <HeatmapCard cells={detail.heatmap} days={detail.byDay.map((d) => d.day)} />
              </div>

              <Sections rows={detail.sections} />

              <div className="ca-grid2">
                <RoomUsageCard rooms={detail.rooms} />
                <RoomComplianceCard compliance={detail.rooms.compliance} />
              </div>
            </>
          )}

          {loadingDt && detail && (
            <>
              <Card><SectionSkel rows={4} /></Card>
              <Card><SectionSkel rows={5} /></Card>
            </>
          )}
        </>
      )}
    </div>
  )
}