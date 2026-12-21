import { useEffect, useState, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import {
  getDashboardStats, getWorkload, listSaved, loadSaved,
  getAssignmentQuality, getScheduleDistribution,
  listQueues, getSubmittedSchedules, getMasterSchedule,
} from '../../services/api'
import { useScheduleStore } from '../../store/scheduleStore'
import { useTour } from '../../hooks/useTour.jsx'
import QueueAuditTrail from '../../components/queue/QueueAuditTrail'
import ApprovalOverview from '../../components/admin/approval-dashboard/ApprovalOverview'
import { POLL_MS } from '../../components/admin/approval-dashboard/constants'
import { TOUR_SEEN_KEY, isOnboardingCompleted, markOnboardingCompleted, DASH_STYLE, Skel, SectionHeader, Badge, AnimatedNumber, DonutChart, HorizBar, MiniBar, HeatCell, ScoreRing, SUGGESTION_STYLES, SUGGESTION_ICONS, SuggestionCard, SetupChecklist, PROG_COLORS } from './parts/DashboardPage.parts'

export default function DashboardPage() {
  const { user }  = useAuth()
  const { scheduleName, setName, clearSchedule } = useScheduleStore()
  const navigate  = useNavigate()

  // Data states
  const [dashStats,    setDashStats]    = useState(null)   // from /analytics/dashboard-stats
  const [workload,     setWorkload]     = useState(null)
  const [savedList,    setSavedList]    = useState([])
  const [distribution, setDistribution] = useState(null)
  const [quality,      setQuality]      = useState(null)
  const [suggestions,  setSuggestions]  = useState([])

  // Loading states
  const [statsLoading, setStatsLoading] = useState(true)
  const [wlLoading,    setWlLoading]    = useState(true)
  const [distLoading,  setDistLoading]  = useState(true)
  const [showAllWl,    setShowAllWl]    = useState(false)
  const [showAllCoverage, setShowAllCoverage] = useState(false)
  const [error,        setError]        = useState(null)

  // Approval pipeline (active queue + submissions + master status)
  const [activeQueue,   setActiveQueue]   = useState(null)
  const [submissions,   setSubmissions]   = useState([])
  const [masterInfo,    setMasterInfo]    = useState(null)
  const [approvalLoading, setApprovalLoading] = useState(true)

  // Steps follow the on-screen order, top to bottom. The queue and insights
  // steps only exist while a queue is active / a schedule is loaded.
  const { TourElement, startTour } = useTour('adminDashboard', [
    {
      target: '#tour-admin-scheduler',
      title: 'Generate & Manage',
      content: 'Your two main actions. Generate Schedule opens the scheduler wizard — pick a semester, check Readiness, then start the solver. Manage Queue is where you open program chair queues and review what they submit; the amber badge counts submissions waiting on you.',
      placement: 'left',
      disableBeacon: true,
    },
    {
      target: '#tour-admin-setup',
      title: 'Setup Checklist',
      content: 'The recommended path to your first generated schedule, in order. Each item links straight to where you need to go and checks itself off once that step is detected as done, so you always know what\'s left.',
      placement: 'bottom',
    },
    {
      target: '#tour-admin-stats',
      title: 'Your Overview',
      content: 'A live snapshot of the system — faculty, courses, rooms, and schedules. Watch these counts as you set things up; they double as a quick check that each step of onboarding actually went through.',
      placement: 'bottom',
    },
    {
      target: '#tour-admin-queue',
      title: 'Scheduling Queue',
      content: 'Appears while a program chair queue is active. Shows which program is up, how far along the queue is, and any submitted schedules waiting on your review. The audit trail right below it logs each queue action.',
      placement: 'top',
    },
    {
      target: '#tour-admin-health',
      title: 'Schedule Health',
      content: 'Once a schedule is loaded, three checks appear: Coverage (with TBA sessions), Conflicts, and Overloaded Faculty. Green means clear; amber or red is worth fixing before you finalize. The Saved chips below switch between schedules.',
      placement: 'bottom',
    },
    {
      target: '#tour-admin-insights',
      title: 'Insights & Recommendations',
      content: 'Plain-language findings for the loaded schedule, tagged critical, warning, or healthy. Start with the critical ones — they usually point at exactly what to change before finalizing.',
      placement: 'top',
    },
    {
      target: '#tour-admin-breakdowns',
      title: 'Course Breakdowns',
      content: 'How your curriculum is shaped — how courses split across semesters and which programs they belong to. Useful for spotting an imbalance before you generate a schedule.',
      placement: 'top',
    },
    {
      target: '#tour-admin-coverage',
      title: 'Specialization Coverage',
      content: 'Shows how many active faculty specialize in each course, worst-covered first. Red means no matching faculty and amber means only one — the solver will struggle with these. Use Update Specializations to fix gaps before you generate.',
      placement: 'top',
    },
    {
      target: '#tour-admin-snapshot',
      title: 'Year Level & Faculty Mix',
      content: 'Rounds out the picture: how courses are spread across year levels, and your full-time vs. part-time faculty split. Both are worth checking if the scheduler ever comes back with unexpected results.',
      placement: 'top',
    },
  ],
  // Hold auto-start until the stats and queue fetches settle, so the
  // queue-dependent step isn't judged "target not found" (and skipped) just
  // because its card hasn't mounted yet.
  !statsLoading && !approvalLoading)

  

  useEffect(() => {
    let cancelled = false
    async function load() {
      // Core stats — single aggregated call
      try {
        const [stats, saved] = await Promise.all([
          getDashboardStats(),
          listSaved().catch(() => []),
        ])
        if (cancelled) return
        setDashStats(stats)
        setSuggestions(stats.suggestions || [])
        setSavedList(Array.isArray(saved) ? saved : (saved?.schedules ?? []))
      } catch (err) {
        if (!cancelled) setError({ title:'Failed to load stats', message: err?.response?.data?.detail || err.message || 'Server unreachable.' })
      } finally {
        if (!cancelled) setStatsLoading(false)
      }

      // Workload
      try {
        const wl = await getWorkload()
        if (!cancelled) setWorkload(wl.workload)
      } catch {}
      finally { if (!cancelled) setWlLoading(false) }

      // Distribution + quality (schedule-dependent)
      try {
        const [dist, qual] = await Promise.allSettled([getScheduleDistribution(), getAssignmentQuality()])
        if (!cancelled) {
          if (dist.status === 'fulfilled') setDistribution(dist.value)
          if (qual.status === 'fulfilled') setQuality(qual.value)
        }
      } catch {}
      finally { if (!cancelled) setDistLoading(false) }
    }
    load()
    return () => { cancelled = true }
  }, [])

  // Approval pipeline: fetch once, then poll quietly while the tab is visible.
  // The master schedule is only re-fetched when the active queue changes,
  // since that endpoint reads every event in the master.
  useEffect(() => {
    let cancelled = false
    let timer = null
    let masterFor = null

    async function loadApproval() {
      const [q, s] = await Promise.allSettled([listQueues(), getSubmittedSchedules()])
      if (cancelled) return
      const qArr = q.status === 'fulfilled' ? (Array.isArray(q.value) ? q.value : (q.value?.queues ?? [])) : []
      const sArr = s.status === 'fulfilled'
        ? (Array.isArray(s.value) ? s.value : (s.value?.schedules ?? s.value?.submitted ?? s.value?.items ?? s.value?.results ?? []))
        : []
      const active = qArr.find(x => x.status === 'active') || null
      setActiveQueue(active)
      setSubmissions(sArr)
      setApprovalLoading(false)

      const id = active ? (active.id || active.queueId) : null
      if (id !== masterFor) {
        masterFor = id
        if (!id) setMasterInfo(null)
        else getMasterSchedule(id).then(m => { if (!cancelled) setMasterInfo(m) }).catch(() => { if (!cancelled) setMasterInfo(null) })
      }
    }

    function start() { if (!timer) timer = setInterval(loadApproval, POLL_MS) }
    function stop()  { if (timer) { clearInterval(timer); timer = null } }
    function onVis() { if (document.hidden) stop(); else { start(); loadApproval() } }

    loadApproval()
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelled = true; stop(); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  async function loadSchedule(name) {
    setWlLoading(true); setDistLoading(true)
    try {
      await loadSaved(name); setName(name)
      const [wl, dist, qual, stats] = await Promise.allSettled([
        getWorkload(), getScheduleDistribution(), getAssignmentQuality(), getDashboardStats(),
      ])
      if (wl.status    === 'fulfilled') setWorkload(wl.value.workload)
      if (dist.status  === 'fulfilled') setDistribution(dist.value)
      if (qual.status  === 'fulfilled') setQuality(qual.value)
      if (stats.status === 'fulfilled') {
        setDashStats(stats.value)
        setSuggestions(stats.value.suggestions || [])
      }
    } catch (err) {
      setError({ title:`Failed to load "${name}"`, message: err?.response?.data?.detail || err.message })
    }
    finally { setWlLoading(false); setDistLoading(false) }
  }

  /* ── Derived ── */
  const activeQueueId = activeQueue ? (activeQueue.id || activeQueue.queueId) : null
  const pendingCount = submissions.filter(s => s.status === 'submitted' && (s.queueId || null) === activeQueueId).length
  const wlRows   = workload ? [...workload].sort((a,b)=>(b.assigned/Math.max(b.max_units,1))-(a.assigned/Math.max(a.max_units,1))) : []
  const overList = wlRows.filter(f => f.overloaded)
  const atRisk   = wlRows.filter(f => !f.overloaded && (f.assigned/Math.max(f.max_units,1)) >= 0.85)
  const ok       = wlRows.filter(f => !f.overloaded && (f.assigned/Math.max(f.max_units,1)) < 0.85)
  const visWl    = showAllWl ? wlRows : wlRows.slice(0, 8)

  const donutSegs = [
    { label:'Over cap',  value: overList.length, color:'#EF4444' },
    { label:'Near cap',  value: atRisk.length,   color:'#F59E0B' },
    { label:'Healthy',   value: ok.length,        color: 'var(--meadow-text)' },
  ]

  const DAYS = ['Mon','Tue','Wed','Thu','Fri','Sat']
  const dayData = distribution?.byDay || []
  const dayCounts = DAYS.map(short => {
    const full = { Mon:'Monday', Tue:'Tuesday', Wed:'Wednesday', Thu:'Thursday', Fri:'Friday', Sat:'Saturday' }[short]
    const row = dayData.find(d => d.day === full)
    return row ? row.sessions : 0
  })
  const maxDay = Math.max(...dayCounts, 1)

  const specScore  = quality?.pctInWindow     ?? null
  const balScore   = quality?.autoAssignPct   ?? null
  const coverScore = quality?.pctOnPreferredDays ?? null

  const hr = new Date().getHours()
  const greeting     = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening'
  
  let displayName = 'ADMIN'
  if (user?.displayName) {
    // If it's a "Last, First" format, let's grab the First Name
    if (user.displayName.includes(',')) {
      displayName = user.displayName.split(',')[1].trim()
    } else {
      displayName = user.displayName.split(' ')[0]
    }
    displayName = displayName.toUpperCase()
  } else if (user?.email) {
    displayName = user.email.split('@')[0].toUpperCase()
  }

  // Courses breakdown
  const crs    = dashStats?.courses || {}
  const bySem  = crs.bySemester  || {}
  const byProg = crs.byProgram   || {}
  const semTotal   = Object.values(bySem).reduce((s, v) => s + v, 0) || 1
  const progTotal  = Object.values(byProg).reduce((s, v) => s + v, 0) || 1
  const progEntries = Object.entries(byProg).sort((a, b) => b[1] - a[1])

  // Stat cards config
  const fac  = dashStats?.faculty  || {}
  const rms  = dashStats?.rooms    || {}
  const sch  = dashStats?.scheduleHealth || {}
  const specCoverage = dashStats?.specializationCoverage || []

  // Stat cards — redesigned with icons instead of left border
  const STAT_CARDS = [
    {
      label: 'Total Faculty',
      color: 'var(--meadow-text)',
      bg: 'var(--meadow-soft)',
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>,
      value: statsLoading ? null : (fac.total ?? '—'),
      sub: fac.total > 0 ? `${fac.fullTime||0} full-time · ${fac.partTime||0} part-time` : null,
      subColor: 'var(--muted2)',
    },
    {
      label: 'Total Courses',
      color: '#60A5FA',
      bg: 'rgba(37, 99, 235, 0.1)',
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>,
      value: statsLoading ? null : (crs.total ?? '—'),
      sub: (bySem['1st Semester']||bySem['2nd Semester']||bySem['Midyear'])
        ? `${bySem['1st Semester']||0} 1st · ${bySem['2nd Semester']||0} 2nd · ${bySem['Midyear']||0} Mid`
        : null,
      subColor: 'var(--muted2)',
    },
    {
      label: 'Rooms',
      color: '#7C3AED',
      bg: 'rgba(124, 58, 237, 0.1)',
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
      value: statsLoading ? null : (rms.total ?? '—'),
      sub: rms.total > 0 ? `${rms.lecture||0} lecture · ${rms.lab||0} lab` : null,
      subColor: 'var(--muted2)',
    },
    {
      label: 'Specializations',
      color: '#0891B2',
      bg: 'rgba(8, 145, 178, 0.1)',
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>,
      value: statsLoading ? null : (fac.withSpecializations ?? '—'),
      sub: fac.total > 0
        ? (fac.withoutSpecializations > 0 ? `${fac.withoutSpecializations} missing` : 'All covered')
        : null,
      subColor: fac.withoutSpecializations > 0 ? '#F59E0B' : 'var(--meadow)',
    },
    {
      label: 'Schedules',
      color: '#F59E0B',
      bg: 'rgba(245, 158, 11, 0.05)',
      icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>,
      value: statsLoading ? null : savedList.length,
      sub: scheduleName ? `Active: ${scheduleName}` : 'None loaded',
      subColor: scheduleName ? '#F59E0B' : 'var(--muted2)',
    },
  ]

  // ── Setup checklist steps ──
  const obSteps = [
    { done: (fac.total||0) > 0,                                                label: 'Load Faculty',    desc: 'Add faculty members and assign their course specializations so the solver knows who can teach what.',       cta: 'Go to Faculty',   href: '/dashboard/faculty'   },
    { done: (crs.total||0) > 0,                                                label: 'Load Courses',    desc: 'Import the course catalog with codes, units, and semester info before generating a schedule.',              cta: 'Go to Courses',   href: '/dashboard/courses'   },
    { done: (rms.total||0) > 0,                                                label: 'Configure Rooms', desc: 'Add lecture and lab rooms. The solver needs these to assign a venue to every class.',                       cta: 'Go to Settings',  href: '/dashboard/settings'  },
    { done: (fac.total||0)>0 && (crs.total||0)>0 && (rms.total||0)>0,         label: 'Run Scheduler',   desc: 'Go to the Scheduler, select a semester, check Readiness, then click Start Solver to generate the timetable.', cta: 'Go to Scheduler', href: '/dashboard/scheduler' },
    { done: !!scheduleName,                                                    label: 'Review Schedule', desc: 'Inspect the generated timetable, override any assignments, then save it.',                                  cta: 'View Schedule',   href: scheduleName ? `/dashboard/schedule/${encodeURIComponent(scheduleName)}` : '/dashboard/schedule'  },
  ]

  return (
    <div className="page" style={{ padding:'clamp(14px, 3vw, 22px) clamp(12px, 3vw, 28px) 40px', fontFamily:"'Inter',sans-serif", display:'flex', flexDirection:'column', gap:18, background:'var(--bg)', minHeight:'100%' }}>
      {TourElement}
      <style>{DASH_STYLE}</style>

      {/* ── Row 1: Header ── */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div>
          <h1 style={{ fontSize:22, fontWeight:800, color:'var(--ink)', letterSpacing:'-.4px', fontFamily:"'Sora',sans-serif", lineHeight:1.15, margin:0 }}>
            {greeting}, {displayName}.
          </h1>
        </div>
        <div id="tour-admin-scheduler" style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          <button onClick={() => navigate('/dashboard/scheduler?mode=manage')}
            style={{ display:'flex', alignItems:'center', gap:7, padding:'9px 16px', borderRadius:10, border:'1.5px solid var(--border)', background:'var(--surface)', color:'var(--ink)', fontSize:12.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif', transition:'background .15s' }}
            onMouseEnter={e=>e.currentTarget.style.background='var(--hover)'}
            onMouseLeave={e=>e.currentTarget.style.background='var(--surface)'}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>
            Manage Queue
            {pendingCount > 0 && (
              <span style={{ minWidth:18, height:18, padding:'0 5px', borderRadius:99, background:'#F59E0B', color:'#fff', fontSize:10.5, fontWeight:800, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>{pendingCount}</span>
            )}
          </button>
          <button onClick={() => navigate('/dashboard/scheduler?mode=generate')}
            style={{ display:'flex', alignItems:'center', gap:7, padding:'9px 18px', borderRadius:10, border:'none', background:'linear-gradient(135deg,var(--meadow),var(--meadow-deep))', color:'#fff', fontSize:12.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif', boxShadow:'0 4px 14px rgba(0,0,0,0.28)', transition:'opacity .15s' }}
            onMouseEnter={e=>e.currentTarget.style.opacity='.9'}
            onMouseLeave={e=>e.currentTarget.style.opacity='1'}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>
            Generate Schedule
          </button>
        </div>
      </div>

      {/* ── Setup Checklist — always mounted; renders its own empty/complete state ── */}
      <div id="tour-admin-setup">
        <SetupChecklist steps={obSteps} onNavigate={navigate} loading={statsLoading} />
      </div>

      {/* Error banner */}
      {error && (
        <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:10, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #FECACA' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#EF4444' strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
          <span style={{ fontSize:12.5, color:'#EF4444', flex:1 }}><b>{error.title}</b> — {error.message}</span>
          <button onClick={() => setError(null)} style={{ background:'none', border:'none', cursor:'pointer', color:'#EF9999', padding:2 }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      )}

      {/* ── Row 2: Primary Stat Cards ── */}
      <div id="tour-admin-stats" className="stat-grid">
        {STAT_CARDS.map((c, i) => (
          <div key={c.label} className="stat-card" style={{ gap: 12, flexDirection: 'row', alignItems: 'center' }}>
            <div className="stat-card-icon" style={{ width: 44, height: 44, borderRadius: 10, background: c.bg, color: c.color, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              {c.icon}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="stat-card-label" style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted2)', letterSpacing: '.4px', textTransform: 'uppercase', marginBottom: 2 }}>{c.label}</div>
              {statsLoading
                ? <Skel w={48} h={22} r={6} />
                : <div className="stat-card-val" style={{ fontSize: 24, fontWeight: 800, color: 'var(--ink)', lineHeight: 1.1, fontFamily: "'Sora',sans-serif" }}>
                    <AnimatedNumber value={c.value} />
                  </div>
              }
              {statsLoading
                ? <Skel w="80%" h={10} r={4} style={{ marginTop: 4 }} />
                : c.sub
                  ? <div className="stat-card-sub" style={{ fontSize: 11.5, color: c.subColor || 'var(--muted2)', fontWeight: 500, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.sub}</div>
                  : null
              }
            </div>
            {/* Decorative wave */}
            <svg width="100%" height="40" style={{ position: 'absolute', bottom: 0, right: 0, opacity: 0.12, zIndex: 0, pointerEvents: 'none' }} viewBox="0 0 100 40" preserveAspectRatio="none">
              <path d="M0 40 Q 25 10, 50 25 T 100 10 L 100 40 Z" fill={c.color} />
            </svg>
          </div>
        ))}
      </div>

      {/* ── Scheduling Queue: only while a queue is active ── */}
      {!approvalLoading && activeQueue && (
        <div id="tour-admin-queue">
          <ApprovalOverview
            queue={activeQueue}
            submissions={submissions}
            master={masterInfo}
            loading={approvalLoading}
            onNavigate={navigate}
          />
        </div>
      )}
      {!approvalLoading && activeQueue && (
        <div id="tour-admin-audit" style={{ marginBottom: -20 }}>
          <QueueAuditTrail queueId={activeQueueId} />
        </div>
      )}

      {/* ── Schedule Health ── */}
      <div className="d-card" style={{ padding:'16px 18px', animationDelay:'.12s' }}>
        {/* Tour anchor covers the header + metric tiles only. The Saved chips below can wrap to many rows, and anchoring the whole card pushed the tooltip off-screen. */}
        <div id="tour-admin-health">
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14, flexWrap:'wrap', gap:8 }}>
          <div>
            <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)' }}>Schedule Health</div>
            <div style={{ fontSize:11, color:'var(--muted2)', marginTop:1 }}>
              {scheduleName ? `Based on loaded schedule: ${scheduleName}` : 'No schedule loaded — run the scheduler to see health data'}
            </div>
          </div>
          {scheduleName && (
            <button onClick={() => navigate(`/dashboard/schedule/${encodeURIComponent(scheduleName)}`)}
              style={{ padding:'5px 12px', borderRadius:8, border:'1.5px solid var(--border)', background:'var(--hover)', color:'var(--muted)', fontSize:11.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif', transition:'all .15s' }}>
              View Schedule →
            </button>
          )}
        </div>
        {!scheduleName ? (
          <div style={{ display:'flex', alignItems:'center', gap:14, padding:'12px 14px', borderRadius:10, background:'var(--hover)', border:'1px solid var(--border)' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--muted2)" strokeWidth="1.5"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            <span style={{ fontSize:12, color:'var(--muted2)' }}>
              Go to the <button onClick={() => navigate('/dashboard/scheduler')} style={{ background:'none', border:'none', color: 'var(--meadow-text)', fontWeight:700, cursor:'pointer', fontSize:12, padding:0, fontFamily:'Inter,sans-serif' }}>Scheduler</button> to generate a timetable, then load it here to see health metrics.
            </span>
          </div>
        ) : (
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 125px), 1fr))', gap:8 }}>
            {[
              {
                label: 'Coverage',
                value: statsLoading ? '…' : `${sch.coveragePct ?? 0}%`,
                sub: statsLoading ? '' : `${sch.tbaSessions ?? 0} TBA sessions`,
                color: (sch.coveragePct ?? 0) >= 95 ? 'var(--meadow)' : (sch.coveragePct ?? 0) >= 80 ? '#F59E0B' : '#EF4444',
                bg: (sch.coveragePct ?? 0) >= 95 ? 'var(--meadow-soft)' : (sch.coveragePct ?? 0) >= 80 ? 'rgba(245, 158, 11, 0.05)' : 'rgba(220, 38, 38, 0.05)',
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>,
              },
              {
                label: 'Conflicts',
                value: statsLoading ? '…' : (sch.conflictCount ?? 0),
                sub: (sch.conflictCount ?? 0) === 0 ? 'None detected' : 'Need resolution',
                color: (sch.conflictCount ?? 0) === 0 ? 'var(--meadow)' : '#EF4444',
                bg: (sch.conflictCount ?? 0) === 0 ? 'var(--meadow-soft)' : 'rgba(220, 38, 38, 0.05)',
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
              },
              {
                label: 'Overloaded Faculty',
                value: wlLoading ? '…' : overList.length,
                sub: overList.length === 0 ? 'All within cap' : `${overList.length} over unit cap`,
                color: overList.length === 0 ? 'var(--meadow)' : '#EF4444',
                bg: overList.length === 0 ? 'var(--meadow-soft)' : 'rgba(220, 38, 38, 0.05)',
                icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>,
              },
            ].map(item => (
              <div key={item.label} style={{ padding:'12px 13px', borderRadius:10, background:item.bg, border:`1px solid ${item.bg === 'var(--meadow-soft)' ? 'var(--meadow-border)' : item.bg === 'rgba(245, 158, 11, 0.05)' ? 'rgba(245, 158, 11, 0.25)' : 'rgba(220, 38, 38, 0.25)'}`, display:'flex', flexDirection:'column', gap:6 }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                  <span style={{ fontSize:11, fontWeight:600, color:'var(--muted2)' }}>{item.label}</span>
                  <div style={{ color:item.color, opacity:.7 }}>{item.icon}</div>
                </div>
                <div style={{ fontSize:24, fontWeight:800, color:item.color, fontFamily:"'Sora',sans-serif", lineHeight:1 }}>{item.value}</div>
                <div style={{ fontSize:10.5, color:'var(--muted2)', fontWeight:500 }}>{item.sub}</div>
              </div>
            ))}
          </div>
        )}
        </div>

        {/* Saved schedule selector — compact, below health metrics */}
        {savedList.length > 0 && (
          <div style={{ marginTop:12, paddingTop:12, borderTop:'1px solid var(--border)', display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
            <span style={{ fontSize:11, fontWeight:600, color:'var(--muted2)', flexShrink:0 }}>Saved:</span>
            {savedList.map(s => {
              const sName = typeof s === 'string' ? s : (s.name || s.id || '')
              const sFinalized = typeof s === 'object' ? !!s.finalized : false
              const isActive = scheduleName === sName
              return (
                <button key={sName} onClick={() => loadSchedule(sName)}
                  style={{ padding:'4px 11px', borderRadius:7, border:`1.5px solid ${isActive?'var(--meadow)':'var(--border)'}`, background:isActive?'var(--meadow-soft)':'var(--hover)', color:isActive?'var(--meadow)':'var(--muted)', fontSize:11, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif', transition:'all .15s', display:'flex', alignItems:'center', gap:4 }}>
                  {isActive && <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>}
                  {sName}
                  {sFinalized && (
                    <span style={{ display:'inline-flex', alignItems:'center', gap:2, padding:'0px 5px', borderRadius:99, fontSize:9, fontWeight:700, background:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'1px solid var(--meadow-border)', marginLeft:2 }}>
                      <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                      Final
                    </span>
                  )}
                </button>
              )
            })}
            {scheduleName && (
              <button onClick={() => clearSchedule()}
                style={{ padding:'4px 11px', borderRadius:7, border:'1.5px solid #FECACA', background:'rgba(220, 38, 38, 0.05)', color:'#EF4444', fontSize:11, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
                Clear
              </button>
            )}
          </div>
        )}
      </div>

      {/* ── Row 3: Insights & Suggestions ── */}
      {scheduleName && (
        <div id="tour-admin-insights" className="d-card" style={{ animationDelay:'.14s' }}>
          <SectionHeader
            title="Insights & Recommendations"
            sub={
              <span>
                Based on loaded schedule:&nbsp;
                <span style={{ fontWeight:700, color: 'var(--meadow-text)', background:'var(--meadow-soft)', padding:'1px 8px', borderRadius:99, fontSize:10.5 }}>
                  {scheduleName}
                </span>
              </span>
            }
            right={
              suggestions.length > 0 && (
                <div style={{ display:'flex', gap:5 }}>
                  {suggestions.some(s=>s.type==='error') && <Badge label={`${suggestions.filter(s=>s.type==='error').length} critical`} color='#EF4444' bg='rgba(220, 38, 38, 0.1)'/>}
                  {suggestions.some(s=>s.type==='warning') && <Badge label={`${suggestions.filter(s=>s.type==='warning').length} warnings`} color='#F59E0B' bg='rgba(217, 119, 6, 0.1)'/>}
                  {suggestions.some(s=>s.type==='success') && <Badge label="✓ healthy" color="var(--meadow)" bg="var(--meadow-soft)"/>}
                </div>
              )
            }
          />
          <div style={{ padding:'14px 16px' }}>
            {wlLoading ? (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap:10 }}>
                {[1,2,3,4].map(i=><div key={i} style={{ display:'flex', gap:10, padding:'12px 14px', borderRadius:12, background:'var(--hover)' }}><Skel w={28} h={28} r={8}/><div style={{ flex:1 }}><Skel w={160} h={11} r={5} style={{ marginBottom:6 }}/><Skel w={220} h={9} r={4}/></div></div>)}
              </div>
            ) : suggestions.length === 0 ? (
              <div style={{ textAlign:'center', padding:'20px 0', color:'var(--muted2)', fontSize:13 }}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ display:'block', margin:'0 auto 8px' }}><polyline points="20 6 9 17 4 12"/></svg>
                No issues found for this schedule.
              </div>
            ) : (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 250px), 1fr))', gap:10 }}>
                {suggestions.map((s, i) => <SuggestionCard key={s.id} suggestion={s} delay={i * 0.04}/>)}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Row 4: Course Breakdowns (2 columns) ── */}
      <div id="tour-admin-breakdowns" style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap:14 }}>

        {/* Left: Courses by Semester */}
        <div className="d-card" style={{ padding:'18px', animationDelay:'.16s' }}>
          <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)', marginBottom:2 }}>Courses by Semester</div>
          <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:16 }}>Distribution across the academic year</div>
          {statsLoading ? (
            <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
              {[1,2,3].map(i=><div key={i}><Skel w={120} h={10} r={4} style={{ marginBottom:5 }}/><Skel w='100%' h={8} r={99}/></div>)}
            </div>
          ) : Object.keys(bySem).length === 0 ? (
            <div style={{ textAlign:'center', color:'var(--muted2)', fontSize:12, padding:'16px 0' }}>No courses loaded yet.</div>
          ) : (
            <>
              {[
                { key:'1st Semester', color: 'var(--meadow-text)' },
                { key:'2nd Semester', color:'#60A5FA' },
                { key:'Midyear',      color:'#F59E0B' },
              ].filter(x => bySem[x.key] > 0).map(x => (
                <HorizBar key={x.key} label={x.key} value={bySem[x.key]||0} max={semTotal} color={x.color} pct={Math.round((bySem[x.key]||0)/semTotal*100)}/>
              ))}
              <div style={{ display:'flex', gap:10, marginTop:12, paddingTop:12, borderTop:'1px solid var(--border)' }}>
                <div style={{ flex:1, textAlign:'center' }}>
                  <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:2 }}>With Lab</div>
                  <div style={{ fontSize:18, fontWeight:800, color:'#7C3AED', fontFamily:"'Sora',sans-serif" }}>{crs.coursesWithLab||0}</div>
                </div>
                <div style={{ width:1, background:'var(--border)' }}/>
                <div style={{ flex:1, textAlign:'center' }}>
                  <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:2 }}>Lecture Only</div>
                  <div style={{ fontSize:18, fontWeight:800, color: 'var(--meadow-text)', fontFamily:"'Sora',sans-serif" }}>{crs.coursesLectureOnly||0}</div>
                </div>
                <div style={{ width:1, background:'var(--border)' }}/>
                <div style={{ flex:1, textAlign:'center' }}>
                  <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:2 }}>Total Units</div>
                  <div style={{ fontSize:18, fontWeight:800, color:'#0891B2', fontFamily:"'Sora',sans-serif" }}>{crs.totalUnits||0}</div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Right: Courses by Program (donut + legend) */}
        <div className="d-card" style={{ padding:'18px', animationDelay:'.18s' }}>
          <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)', marginBottom:2 }}>Courses by Program</div>
          <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:16 }}>Program-level course distribution</div>
          {statsLoading ? (
            <div style={{ display:'flex', gap:18, alignItems:'center' }}>
              <Skel w={120} h={120} r={60}/>
              <div style={{ flex:1, display:'flex', flexDirection:'column', gap:8 }}>
                {[1,2,3,4].map(i=><Skel key={i} w='100%' h={9} r={4}/>)}
              </div>
            </div>
          ) : progEntries.length === 0 ? (
            <div style={{ textAlign:'center', color:'var(--muted2)', fontSize:12, padding:'16px 0' }}>No courses loaded yet.</div>
          ) : (
            <div style={{ display:'flex', gap:18, alignItems:'center', flexWrap:'wrap', justifyContent:'center' }}>
              <DonutChart
                segments={progEntries.map(([, v], i) => ({ value:v, color:PROG_COLORS[i % PROG_COLORS.length] }))}
                size={120} stroke={22} label={crs.total||0} sublabel="courses"
              />
              <div style={{ flex:'1 1 160px', minWidth:0 }}>
                {progEntries.map(([prog, count], i) => (
                  <div key={prog} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:7 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:7 }}>
                      <div style={{ width:9, height:9, borderRadius:2, background:PROG_COLORS[i % PROG_COLORS.length], flexShrink:0 }}/>
                      <span style={{ fontSize:12, fontWeight:600, color:'var(--ink)' }}>{prog}</span>
                    </div>
                    <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                      <span style={{ fontSize:11, color:'var(--muted2)' }}>{Math.round(count/progTotal*100)}%</span>
                      <span style={{ fontSize:12, fontWeight:700, color:PROG_COLORS[i % PROG_COLORS.length] }}>{count}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Row 4b: Course Specialization Coverage ── */}
      <div id="tour-admin-coverage" className="d-card" style={{ padding:'18px', animationDelay:'.19s' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:2, flexWrap:'wrap', gap:8 }}>
          <div>
            <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)' }}>Course Specialization Coverage</div>
            <div style={{ fontSize:11, color:'var(--muted2)', marginTop:1 }}>
              How many active faculty specialize in each course — worst-covered first
            </div>
          </div>
          {!statsLoading && specCoverage.length > 0 && (
            <button onClick={() => navigate('/dashboard/faculty')}
              style={{ padding:'5px 12px', borderRadius:8, border:'1.5px solid var(--border)', background:'var(--hover)', color:'var(--muted)', fontSize:11.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
              Update Specializations →
            </button>
          )}
        </div>
        {statsLoading ? (
          <div style={{ display:'flex', flexDirection:'column', gap:10, marginTop:14 }}>
            {[1,2,3,4,5].map(i=><div key={i}><Skel w={220} h={10} r={4} style={{ marginBottom:5 }}/><Skel w='100%' h={8} r={99}/></div>)}
          </div>
        ) : specCoverage.length === 0 ? (
          <div style={{ textAlign:'center', color:'var(--muted2)', fontSize:12, padding:'16px 0' }}>No course data loaded yet.</div>
        ) : (
          <>
            <div style={{ display:'flex', gap:16, marginTop:12, marginBottom:14, flexWrap:'wrap' }}>
              <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                <div style={{ width:9, height:9, borderRadius:2, background:'#EF4444' }}/>
                <span style={{ fontSize:11, color:'var(--muted2)' }}>No matching faculty ({specCoverage.filter(c=>c.facultyCount===0).length})</span>
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                <div style={{ width:9, height:9, borderRadius:2, background:'#F59E0B' }}/>
                <span style={{ fontSize:11, color:'var(--muted2)' }}>Only 1 ({specCoverage.filter(c=>c.facultyCount===1).length})</span>
              </div>
              <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                <div style={{ width:9, height:9, borderRadius:2, background:'var(--meadow-text)' }}/>
                <span style={{ fontSize:11, color:'var(--muted2)' }}>2+ ({specCoverage.filter(c=>c.facultyCount>=2).length})</span>
              </div>
            </div>
            {(showAllCoverage ? specCoverage : specCoverage.slice(0, 10)).map(c => {
              const color = c.facultyCount === 0 ? '#EF4444' : c.facultyCount === 1 ? '#F59E0B' : 'var(--meadow-text)'
              const maxBar = Math.max(1, ...specCoverage.map(x => x.facultyCount))
              const pct = Math.round((c.facultyCount / maxBar) * 100)
              return (
                <div key={c.courseCode} style={{ marginBottom:10 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4, gap:8 }}>
                    <span style={{ fontSize:11.5, fontWeight:600, color:'var(--ink)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                      {c.title} <span style={{ fontWeight:500, color:'var(--muted2)' }}>({c.courseCode})</span>
                    </span>
                    <span style={{ fontSize:11, fontWeight:700, color, flexShrink:0 }}>
                      {c.facultyCount === 0 ? 'No match' : `${c.facultyCount} faculty`}
                    </span>
                  </div>
                  <div style={{ height:8, borderRadius:99, background:'var(--hover)', overflow:'hidden' }}>
                    <div style={{ height:'100%', borderRadius:99, width:`${pct}%`, background:color, animation:'barIn .8s cubic-bezier(.4,0,.15,1) both' }}/>
                  </div>
                </div>
              )
            })}
            {specCoverage.length > 10 && (
              <button onClick={() => setShowAllCoverage(v => !v)}
                style={{ marginTop:6, padding:'5px 12px', borderRadius:8, border:'1.5px solid var(--border)', background:'var(--hover)', color:'var(--muted)', fontSize:11.5, fontWeight:600, cursor:'pointer', fontFamily:'Inter,sans-serif' }}>
                {showAllCoverage ? 'Show fewer' : `Show all ${specCoverage.length} courses →`}
              </button>
            )}
          </>
        )}
      </div>

      {/* ── Row 5: Data snapshot (year level + faculty composition) ── */}
      <div id="tour-admin-snapshot" style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap:14 }}>

        {/* Courses by Year Level */}
        <div className="d-card" style={{ padding:'18px', animationDelay:'.20s' }}>
          <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)', marginBottom:2 }}>Courses by Year Level</div>
          <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:14 }}>How the curriculum is distributed across years</div>
          {statsLoading ? (
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {[1,2,3,4].map(i=><Skel key={i} w='100%' h={8} r={99}/>)}
            </div>
          ) : Object.keys(crs.byYearLevel||{}).length === 0 ? (
            <div style={{ textAlign:'center', color:'var(--muted2)', fontSize:11.5, padding:'8px 0' }}>No course data loaded.</div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:9 }}>
              {Object.entries(crs.byYearLevel||{}).map(([yr, count], i) => {
                const total = Object.values(crs.byYearLevel||{}).reduce((s,v)=>s+v,0)||1
                const pct   = Math.round(count/total*100)
                const yearColors = ['var(--meadow)','#60A5FA','#7C3AED','#F59E0B']
                const color = yearColors[i % yearColors.length]
                return (
                  <div key={yr}>
                    <div style={{ display:'flex', justifyContent:'space-between', marginBottom:4 }}>
                      <span style={{ fontSize:11.5, fontWeight:600, color:'var(--ink)' }}>Year {yr}</span>
                      <span style={{ fontSize:11, fontWeight:700, color }}>{count} <span style={{ fontWeight:400, color:'var(--muted2)' }}>({pct}%)</span></span>
                    </div>
                    <div style={{ height:7, borderRadius:99, background:'var(--hover)', overflow:'hidden' }}>
                      <div style={{ height:'100%', borderRadius:99, width:`${pct}%`, background:color, animation:'barIn .7s ease both' }}/>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Faculty Composition */}
        <div className="d-card" style={{ padding:'16px', animationDelay:'.22s' }}>
            <div style={{ fontSize:13, fontWeight:700, color:'var(--ink)', marginBottom:2 }}>Faculty Composition</div>
            <div style={{ fontSize:11, color:'var(--muted2)', marginBottom:14 }}>Full-time vs. part-time breakdown</div>
            {statsLoading ? (
              <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                <Skel w={120} h={120} r={60} style={{ margin:'0 auto' }}/>
                {[1,2].map(i=><Skel key={i} w='100%' h={32} r={7}/>)}
              </div>
            ) : fac.total === 0 ? (
              <div style={{ textAlign:'center', color:'var(--muted2)', fontSize:11.5, padding:'8px 0' }}>No faculty loaded.</div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
                <DonutChart
                  segments={[
                    { label:'Full-time', value: fac.fullTime || 0, color:'#60A5FA' },
                    { label:'Part-time', value: fac.partTime || 0, color: 'var(--meadow-text)' },
                  ]}
                  size={120} stroke={20} label={fac.total || 0} sublabel="faculty"
                />
                {[
                  {
                    label: 'Full-time',
                    val: fac.fullTime || 0,
                    total: fac.total || 1,
                    color: '#60A5FA', bg: 'rgba(59, 130, 246, 0.1)',
                  },
                  {
                    label: 'Part-time',
                    val: fac.partTime || 0,
                    total: fac.total || 1,
                    color: 'var(--meadow-text)', bg: 'var(--meadow-soft)',
                  },
                ].map(row => {
                  const pct = Math.round(row.val / row.total * 100)
                  return (
                    <div key={row.label} style={{ display:'flex', alignItems:'center', gap:9 }}>
                      <div style={{ width:9, height:9, borderRadius:2, background:row.color, flexShrink:0 }}/>
                      <span style={{ fontSize:11.5, fontWeight:600, color:'var(--ink)', flex:1 }}>{row.label}</span>
                      <span style={{ fontSize:11, color:'var(--muted2)' }}>{pct}%</span>
                      <span style={{ fontSize:13, fontWeight:800, color:row.color, fontFamily:"'Sora',sans-serif", minWidth:20, textAlign:'right' }}>{row.val}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

    </div>
  )
}