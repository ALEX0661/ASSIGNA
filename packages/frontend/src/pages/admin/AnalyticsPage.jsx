import { useState, useEffect, useCallback, useMemo } from "react";
import ReadinessInfoBadge from "../../components/common/ReadinessInfoBadge";
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, LabelList,
} from "recharts";
import {
  getScheduleDistribution,
  getAssignmentQuality,
  getWorkload,
  getFacultySatisfaction,
  getRoomCompliance,
  listSaved,
  loadSaved,
  getResult,
} from "../../services/api";
import { useScheduleStore } from "../../store/scheduleStore";
import { useTour } from '../../hooks/useTour.jsx'
import { ANALYTICS_STYLE, C, PALETTE, DAY_COLORS, TYPE_COLORS, pct, formatName, Skel, Card, CardHeader, InsightNote, StatCard, ScoreCard, PieLegend, TooltipStyle, StandardTooltip, SchedulePill, SectionSkel, TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted, ctrlBase, STATE, STATE_ORDER, enrichWorkload, BANDS, bandColor, FilterChip, isPartTime, deptOf, useFacultyScope, FacultyScopeControls, UnitCapCard, Ring, MetricBar, ScoreChip, SatisfactionCard, HeatmapCard, EXT_DEPT_PREFIXES, isExtDeptCode, buildTbaCourses, UnassignedCard, CAUSE_INFO, ROOM_STATUS, RoomChip, RoomComplianceCard } from './parts/AnalyticsPage.parts'

export default function AnalyticsPage() {
  const { scheduleName, setName, clearSchedule, events: storeEvents } = useScheduleStore();

  const { TourElement, startTour } = useTour('adminAnalytics', [
    {
      target: '#tour-analytics-source',
      title: 'Choose a Schedule',
      content: 'View analytics for the schedule you\'re currently working on, or pick any saved schedule from the dropdown to review it instead.',
      disableBeacon: true,
    },
    {
      target: '#tour-analytics-stats',
      title: 'System Health at a Glance',
      content: 'Four numbers worth checking first: how many sessions are assigned, faculty coverage, sessions still missing an instructor, and hard conflicts that need fixing.',
      placement: 'bottom',
    },
    {
      target: '#tour-analytics-score',
      title: 'Coverage & Optimization Score',
      content: 'The left card tracks instructor coverage over time; the right one scores how well the solver placed sessions automatically and within your time windows.',
      placement: 'bottom',
    },
    {
      target: '#tour-analytics-composition',
      title: 'Academic Composition',
      content: 'See how sessions break down by program and by lecture vs. laboratory — useful for spotting an imbalance before it becomes a scheduling bottleneck.',
      placement: 'bottom',
    },
    {
      target: '#tour-analytics-constraints',
      title: 'Faculty Unit Cap',
      content: 'Every faculty member against their own unit cap, on one shared scale. The dark line is the cap, so anything crossing it is over. Filter by status, search by name, or click a row to see why.',
      placement: 'top',
    },
    {
      target: '#tour-analytics-rooms',
      title: 'Assigned Room Compliance',
      content: 'Checks whether each session landed in the room its course was assigned. Courses that missed are listed first, with the reason and the exact sessions, so you can fix them.',
      placement: 'top',
    },
    {
      target: '#tour-analytics-satisfaction',
      title: 'Faculty Satisfaction',
      content: 'Scores how well the schedule fits each instructor: specialization match, preferred days, and preferred hours. Faculty with the lowest scores are listed first so you know who to fix.',
      placement: 'top',
    },
  ])

  const [dist,           setDist]           = useState(null);
  const [quality,        setQuality]        = useState(null);
  const [wl,             setWl]             = useState(null);
  const [sat,            setSat]            = useState(null);
  const [roomComp,       setRoomComp]       = useState(null);
  const [loading,        setLoading]        = useState(true);
  const [savedList,      setSavedList]      = useState([]);
  const [scheduleSource, setScheduleSource] = useState(null);
  const [pinnedEvents,   setPinnedEvents]   = useState(null);   // events of a pinned saved schedule
  const [resultEvents,   setResultEvents]   = useState(null);   // fallback: server's current schedule

  useEffect(() => {
    listSaved().then(res => {
      const list = Array.isArray(res) ? res : (res?.schedules ?? []);
      const names = list.map(item => (typeof item === "string" ? item : item?.name)).filter(Boolean);
      setSavedList(names);
    }).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, q, w, s, rc] = await Promise.all([
        getScheduleDistribution(),
        getAssignmentQuality(),
        getWorkload(),
        getFacultySatisfaction().catch(() => null),
        getRoomCompliance().catch(() => null),
      ]);
      setDist(d);
      setQuality(q);
      setWl(w.workload ?? []);
      setSat(s);
      setRoomComp(rc);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Events for the 'Incl. external' view of the Unassigned card. Prefer a pinned saved
  // schedule, then the in-app store, then the server's current schedule.
  useEffect(() => {
    if (loading || pinnedEvents?.length || storeEvents?.length) return;
    let alive = true;
    getResult().then(r => { if (alive) setResultEvents(Array.isArray(r?.schedule) ? r.schedule : null); }).catch(() => {});
    return () => { alive = false; };
  }, [loading, pinnedEvents, storeEvents, scheduleSource]);

  const unassignedSourceEvents = pinnedEvents?.length ? pinnedEvents : storeEvents?.length ? storeEvents : resultEvents;

  const handleScheduleChange = async (value) => {
    const isPinned = value !== "__current__";
    setScheduleSource(isPinned ? value : null);
    setLoading(true);
    try {
      if (isPinned) {
        const saved = await loadSaved(value);
        setPinnedEvents(Array.isArray(saved?.schedule) ? saved.schedule : null);
        setName(value);
      } else {
        setPinnedEvents(null);
        clearSchedule();
      }
      await load();
    } catch (e) {
      console.error(e);
      setLoading(false);
    }
  };

  // ── Derived data ──
  const total        = dist?.totalSessions ?? 1;
  const programData  = (dist?.byProgram ?? []).map(p => ({ ...p, name: p.program,  value: p.sessions, total }));
  const typeData     = (dist?.byType     ?? []).map(t => ({ ...t, name: t.type,    value: t.count,    total }));
  
  // Normalizing `byDay` handles discrepancies if the API returns an Object instead of an Array, 
  // or if it returns { count: X } instead of { sessions: X }. This guarantees the BarChart renders.
  const rawDayData = dist?.byDay;
  const dayArray = Array.isArray(rawDayData) 
    ? rawDayData 
    : (typeof rawDayData === 'object' && rawDayData !== null) 
      ? Object.entries(rawDayData).map(([k, v]) => ({ day: k, count: v })) 
      : [];

  const dayData = dayArray.map(d => {
    const rawDay = String(d.day || d.name || "Unknown");
    const day = rawDay.charAt(0).toUpperCase() + rawDay.slice(1).toLowerCase(); // Match DAY_COLORS
    const sessions = d.sessions ?? d.count ?? d.value ?? (typeof d.count === 'number' ? d.count : 0);
    return { ...d, day, sessions };
  });
  
  const roomData     = (dist?.roomUtilisation ?? []).slice(0, 8);
  const workloadRows = useMemo(() => (wl ?? []).map(enrichWorkload), [wl]);

  // ── Interpretations ──
  const getCoverageInterpretation = () => {
    const cov = dist?.facultyCoverage?.pct ?? 0;
    if (cov >= 95) return `Excellent coverage — ${cov}% of sessions have designated instructors.`;
    if (cov < 80)  return `Critical: Faculty coverage is low at ${cov}%. Automated scheduling runs are required to fill TBA slots.`;
    return `Moderate coverage (${cov}%). Review unassigned sessions to ensure major courses are staffed.`;
  };

  const getProgramInterpretation = () => {
    if (!programData.length) return "No data available.";
    const top = [...programData].sort((a, b) => b.value - a.value)[0];
    return `The ${top.name} program accounts for ${pct(top.value, total)} of all sessions.`;
  };

  const getTemporalInterpretation = () => {
    if (!dayData.length) return "No data available.";
    const sorted = [...dayData].sort((a, b) => b.sessions - a.sessions);
    return `Schedule density peaks on ${sorted[0].day} with ${sorted[0].sessions} sessions. Consider migrating floating subjects to lighter days when spatial conflicts occur.`;
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="page" style={{ padding: "clamp(14px, 3vw, 24px) clamp(12px, 3vw, 32px)", background: "var(--bg)", minHeight: "100%", display: "flex", flexDirection: "column", gap: 20, fontFamily: "'Inter', sans-serif" }}>
      {TourElement}
      <style>{ANALYTICS_STYLE}</style>

      {/* ── Top control bar ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div id="tour-analytics-source" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {/* Session count badge */}
          <div style={{
            fontSize: 11.5, fontWeight: 600, color: "var(--muted)",
            padding: "4px 12px", borderRadius: 99,
            background: "var(--surface)", border: "1px solid var(--border)",
          }}>
            {loading
              ? <Skel w={80} h={10} r={5} style={{ display: "inline-block" }} />
              : <><span style={{ fontWeight: 700, color: C.green }}>{dist?.totalSessions ?? 0}</span> active sessions</>
            }
          </div>

          <SchedulePill
            savedList={savedList}
            scheduleSource={scheduleSource}
            scheduleName={scheduleName}
            onChange={handleScheduleChange}
            loading={loading}
          />
        </div>

        {/* Refresh button */}
        <button
          onClick={load}
          disabled={loading}
          style={{
            background: "var(--surface)",
            color: C.green,
            border: "1px solid var(--border)",
            borderRadius: 8,
            padding: "6px 14px",
            fontSize: 12,
            fontWeight: 600,
            cursor: loading ? "not-allowed" : "pointer",
            fontFamily: "inherit",
            display: "flex",
            alignItems: "center",
            gap: 6,
            opacity: loading ? 0.6 : 1,
            transition: "all 0.15s ease",
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2.5"
            style={{ animation: loading ? "spin 0.8s linear infinite" : "none" }}>
            <polyline points="23 4 23 10 17 10"/>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
          Refresh
        </button>
      </div>

      {/* ── SECTION 1: System Health stat cards ── */}
      <div id="tour-analytics-stats" className="a-stats-grid">

        {/* Assigned Sessions */}
        <StatCard
          label="Assigned Sessions" sub={`of ${dist?.totalSessions ?? 0} total`}
          value={loading ? null : (dist?.facultyCoverage?.covered ?? 0)}
          color={C.green} bg="var(--meadow-soft)" loading={loading}
          icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>}
        />

        {/* Faculty Coverage */}
        <StatCard
          label="Faculty Coverage" sub="Instructors assigned"
          value={loading ? null : `${dist?.facultyCoverage?.pct ?? 0}%`}
          color={C.blue} bg='rgba(59, 130, 246, 0.1)' loading={loading}
          icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
        />

        {/* TBA / Unassigned */}
        <StatCard
          label="TBA / Unassigned" sub="Sessions missing faculty"
          value={loading ? null : (quality?.tbaSessions ?? 0)}
          color={C.amber} bg='rgba(217, 119, 6, 0.1)' loading={loading}
          icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>}
        />

        {/* Hard Conflicts */}
        <StatCard
          label="Hard Conflicts" sub="Room / faculty time clashes"
          value={loading ? null : (quality?.totalConflicts ?? 0)}
          color={C.red} bg='rgba(220, 38, 38, 0.1)' loading={loading}
          icon={<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>}
        />
      </div>

      {/* ── Coverage insight + Optimization Score row ── */}
      <div id="tour-analytics-score" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 14 }}>
        {/* Coverage insight card */}
        <div className="a-stat-card" style={{ alignItems: "flex-start", flexDirection: "column", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700, color: "var(--ink)" }}>
            Coverage Summary
            <ReadinessInfoBadge
              label="About coverage and optimization metrics"
              title="How these metrics are calculated"
              items={[
                { key: 'cov', label: 'Faculty Coverage', text: 'Percentage of major-course sessions with assigned instructors (external minor courses are excluded).' },
                { key: 'opt', label: 'Auto-Assign & Spec Match', text: 'Share of sessions placed automatically and matched to instructors’ declared specializations.' },
              ]}
            />
          </div>
          <div style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.6 }}>
            {loading ? <Skel w="90%" h={11} r={5} /> : getCoverageInterpretation()}
          </div>
          {!loading && (
            <div style={{ marginTop: 4, height: 6, borderRadius: 99, background: "var(--hover)", overflow: "hidden", width: "100%" }}>
              <div style={{
                height: "100%", borderRadius: 99,
                width: `${dist?.facultyCoverage?.pct ?? 0}%`,
                background: (dist?.facultyCoverage?.pct ?? 0) >= 95 ? C.green
                          : (dist?.facultyCoverage?.pct ?? 0) >= 80 ? C.amber
                          : C.red,
                transition: "width 0.6s ease",
              }} />
            </div>
          )}
        </div>

        {/* Optimization / Score card */}
        <ScoreCard
          loading={loading}
          autoAssignPct={quality?.autoAssignPct ?? null}
          specMatchPct={quality?.specMatchPct ?? null}
        />
      </div>

      {/* ── SECTION 2: Academic Composition ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))", gap: 16 }}>

        {/* Program Distribution */}
        <Card>
          <CardHeader
            id="tour-analytics-composition"
            title="Distribution by Program"
            subtitle="Session count per academic program"
          />
          <div style={{ padding: "18px", minHeight: 320 }}>
            {loading ? (
              <SectionSkel rows={5} />
            ) : (
              <>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={programData} cx="50%" cy="50%"
                      innerRadius={52} outerRadius={80}
                      dataKey="value" stroke="var(--surface)" strokeWidth={2}
                      paddingAngle={2}
                    >
                      {programData.map((_, i) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<StandardTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <PieLegend data={programData} palette={PALETTE} />
                <InsightNote text={getProgramInterpretation()} />
              </>
            )}
          </div>
        </Card>

        {/* Lecture vs Lab */}
        <Card>
          <CardHeader
            title="Lecture vs. Laboratory"
            subtitle="Ratio of theoretical to practical sessions"
          />
          <div style={{ padding: "18px", minHeight: 320 }}>
            {loading ? (
              <SectionSkel rows={4} />
            ) : (
              <>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={typeData} cx="50%" cy="50%"
                      outerRadius={80} dataKey="value"
                      stroke="var(--surface)" strokeWidth={2}
                      paddingAngle={3}
                    >
                      {typeData.map((_, i) => (
                        <Cell key={i} fill={TYPE_COLORS[i % TYPE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip content={<StandardTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <PieLegend data={typeData} palette={TYPE_COLORS} />
                <InsightNote text="Indicates balance between lecture-based and hands-on lab instruction." />
              </>
            )}
          </div>
        </Card>
      </div>

      {/* ── SECTION 3: Daily volume + busiest hours ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))", gap: 16 }}>
      <Card id="tour-analytics-daily">
        <CardHeader
          title="Daily Session Volume"
          subtitle="Number of scheduled sessions per weekday"
        />
        <div style={{ padding: "18px", minHeight: 340 }}>
          {loading ? (
            <SectionSkel rows={4} />
          ) : (
            <>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={dayData} margin={{ top: 20, right: 8, left: 0, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--hover)" />
                  <XAxis
                    dataKey="day" axisLine={false} tickLine={false}
                    tick={{ fill: "var(--muted)", fontSize: 12, fontFamily: "Poppins", dy: 8 }}
                  />
                  <YAxis
                    axisLine={false} tickLine={false}
                    tick={{ fill: "var(--muted2)", fontSize: 11, fontFamily: "Poppins" }}
                  />
                  <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} content={<StandardTooltip />} />
                  <Bar dataKey="sessions" radius={[6, 6, 0, 0]} maxBarSize={52}>
                    {dayData.map((d, i) => (
                      <Cell key={i} fill={DAY_COLORS[d.day] ?? C.green} />
                    ))}
                    <LabelList
                      dataKey="sessions" position="top"
                      style={{ fill: "var(--ink)", fontSize: 11, fontWeight: 700, fontFamily: "Poppins" }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>

              {/* Day colour legend */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 14px", marginTop: 12 }}>
                {dayData.map((d, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <div style={{ width: 8, height: 8, borderRadius: 2, background: DAY_COLORS[d.day] ?? C.green }} />
                    <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>{d.day}</span>
                  </div>
                ))}
              </div>

              <InsightNote text={getTemporalInterpretation()} />
            </>
          )}
        </div>
      </Card>

        <HeatmapCard cells={dist?.heatmap ?? []} days={dayData.map(d => d.day)} loading={loading} />
      </div>

      {/* ── SECTION 4: Faculty unit cap (every faculty member) ── */}
      <UnitCapCard rows={workloadRows} loading={loading} />

      {/* ── SECTION 5: Faculty satisfaction ── */}
      <SatisfactionCard sat={sat} facultyInfo={workloadRows} loading={loading} />

      {/* ── SECTION 6: Assigned room compliance ── */}
      <RoomComplianceCard data={roomComp} loading={loading} />

      {/* ── SECTION 7: Rooms + unassigned courses ── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 290px), 1fr))", gap: 16 }}>
        {/* Room Utilization */}
        <Card>
          <CardHeader
            title="Most Utilized Rooms"
            subtitle="Top rooms by total sessions assigned"
          />
          <div style={{ padding: "18px", minHeight: Math.max(220, roomData.length * 34) + 60 }}>
            {loading ? (
              <SectionSkel rows={6} />
            ) : (
              <>
                <ResponsiveContainer width="100%" height={Math.max(220, roomData.length * 34)}>
                  <BarChart data={roomData} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--hover)" />
                    <XAxis type="number" axisLine={false} tickLine={false}
                      tick={{ fontSize: 11, fill: "var(--muted2)", fontFamily: "Poppins" }} />
                    <YAxis type="category" dataKey="room" axisLine={false} tickLine={false}
                      width={70} tick={{ fontSize: 11, fill: "var(--ink)", fontFamily: "Poppins" }} />
                    <Tooltip cursor={{ fill: "rgba(0,0,0,0.04)" }} contentStyle={TooltipStyle} />
                    <Bar dataKey="sessions" radius={[0, 5, 5, 0]} barSize={16}>
                      {roomData.map((_, i) => (
                        <Cell key={i} fill={PALETTE[i % PALETTE.length]} />
                      ))}
                      <LabelList dataKey="sessions" position="right"
                        style={{ fontSize: 10, fontWeight: 600, fill: "var(--ink)", fontFamily: "Poppins" }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <InsightNote
                  text={roomData.length > 0
                    ? `Room ${roomData[0].room} handles the highest volume of classes this term.`
                    : "No room data available."}
                />
              </>
            )}
          </div>
        </Card>
        <UnassignedCard courses={dist?.tbaCourses ?? []} allEvents={unassignedSourceEvents} loading={loading} />
      </div>
    </div>
  );
}