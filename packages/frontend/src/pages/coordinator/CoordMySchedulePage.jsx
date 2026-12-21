import { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  coordListSchedules, coordDeleteSchedule,
  coordRenameSchedule, coordDuplicateSchedule, coordSubmitSchedule,
  coordUnsubmitSchedule, coordCheckTurn, coordGetAnalyticsOverview, listSaved
} from '../../services/api'
import { useTour } from '../../hooks/useTour.jsx'
import QueueAuditTrail from '../../components/queue/QueueAuditTrail'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'


import { ANALYTICS_PATH, canAnalyze, VIEW_KEY, INITIAL_VISIBLE, G, BANNER_PATTERN, CS_STYLE, STATUS, issueCount, toSafeDate, timeAgo, termLabel, termKey, SEM_ORDER, semRank, sortTermKeys, time, SORTERS, Toast, Check, StatusPill, IssuePill, Note, useRename, RenameForm, Ico, IcoCalendar, IcoClock, IcoSend, IcoUndo, IcoLock, IcoEdit, IcoCopy, IcoTrash, ActionMain, ActionIcons, BANNER_DOT, ScheduleCard, ScheduleRow, Collection, ConfirmDialog, MasterSchedulesTab } from './parts/CoordMySchedulePage.parts'

let healthCache = {}

export default function CoordMySchedulePage() {
  const navigate = useNavigate()

  const [schedules,   setSchedules]   = useState([])
  const [loading,     setLoading]     = useState(true)
  const [mainTab,     setMainTab]     = useState('my') // 'my' | 'master'
  const [search,      setSearch]      = useState('')
  const [filter,      setFilter]      = useState('all')
  const [sortBy,      setSortBy]      = useState('newest')
  const [termFilter,  setTermFilter]  = useState('all')
  const [viewMode,    setViewMode]    = useState(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'grid' } catch { return 'grid' }
  })
  const [openPast,    setOpenPast]    = useState({}) // termKey -> bool; newest past term opens by default
  const [showAll,     setShowAll]     = useState({}) // termKey -> bool
  const [selected,    setSelected]    = useState(() => new Set())
  const [confirmModal, setConfirmModal] = useState(null)
  const [busy,        setBusy]        = useState(false)
  const [toast,       setToast]       = useState('')

  // Per-schedule health (conflicts, TBA, fit) from the analytics overview.
  const [health,        setHealth]        = useState(healthCache)

  // Active queue: which term is live, whose turn it is.
  const [roundTerm,          setRoundTerm]          = useState(null)
  const [isMyTurn,           setIsMyTurn]           = useState(true) // true until loaded, so we don't flash a false block
  const [hasApprovedInQueue, setHasApprovedInQueue] = useState(false)
  const [activeQueueId,      setActiveQueueId]      = useState(null)

  const flash = useCallback(msg => setToast(msg), [])
  const closeToast = useCallback(() => setToast(''), [])
  const changeView = (mode) => {
    setViewMode(mode)
    try { localStorage.setItem(VIEW_KEY, mode) } catch {}
  }

  /* ── Data ── the three requests are independent, so they start together.
     (Health used to wait for the list to finish before it even started.) */
  const loadList = useCallback(async () => {
    try {
      const d = await coordListSchedules()
      setSchedules(Array.isArray(d) ? d : [])
    } catch { /* keep what's on screen */ }
    finally { setLoading(false) } // no skeleton flash on refreshes: only the first load shows one
  }, [])

  const loadHealth = useCallback(async () => {
    try {
      // all_terms/limit need the updated coordinator.py; an older backend just returns the active term
      const o = await coordGetAnalyticsOverview({ all_terms: true, limit: 100 })
      const m = {}
      ;(o?.schedules || []).forEach(r => { m[r.id] = r })
      healthCache = { ...healthCache, ...m }
      setHealth(healthCache)
    } catch { /* health is optional */ }
  }, [])

  useEffect(() => {
    loadList()
    loadHealth()
    coordCheckTurn().then(t => {
      if (!t) return
      setRoundTerm({ academicYear: t.academicYear, semester: t.semester })
      setHasApprovedInQueue(t.queue?.some(p => p.status === 'approved') || false)
      setActiveQueueId(t.queueId)
      setIsMyTurn(Boolean(t.isMyTurn))
    }).catch(() => {})
  }, [loadList, loadHealth])

  /* ── Derived data (memoised, so typing in search stays cheap) ── */
  const activeTermKey = roundTerm ? `${roundTerm.academicYear || '—'}||${roundTerm.semester || '—'}` : null

  const counts = useMemo(() => ({
    all: schedules.length,
    draft: schedules.filter(s => s.status === 'draft').length,
    submitted: schedules.filter(s => s.status === 'submitted').length,
    approved: schedules.filter(s => s.status === 'approved').length,
  }), [schedules])

  const termOptions = useMemo(() => {
    const meta = new Map()
    schedules.forEach(s => { const k = termKey(s); if (!meta.has(k)) meta.set(k, termLabel(s) || 'No term set') })
    return sortTermKeys([...meta.keys()], activeTermKey).map(k => ({ key: k, label: meta.get(k) }))
  }, [schedules, activeTermKey])

  // Filter → sort → group by term. Within a term the submitted schedule leads
  // (a term can only have one submission in flight).
  const view = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = schedules
      .filter(s => (filter === 'all' || s.status === filter)
        && (termFilter === 'all' || termKey(s) === termFilter)
        && (!q || (s.name || '').toLowerCase().includes(q)))
      .sort(SORTERS[sortBy] || SORTERS.newest)

    const byTerm = new Map()
    filtered.forEach(s => {
      const k = termKey(s)
      if (!byTerm.has(k)) byTerm.set(k, { key: k, label: termLabel(s) || 'No term set', rows: [] })
      byTerm.get(k).rows.push(s)
    })
    const sections = sortTermKeys([...byTerm.keys()], activeTermKey).map(k => {
      const sec = byTerm.get(k)
      sec.rows = [...sec.rows.filter(s => s.status === 'submitted'), ...sec.rows.filter(s => s.status !== 'submitted')]
      return sec
    })
    const unfiltered = filter === 'all' && termFilter === 'all' && !q
    let active = activeTermKey ? sections.find(s => s.key === activeTermKey) : null
    // Nothing yet for the live term: still show it, so the coordinator sees they haven't generated one.
    if (!active && activeTermKey && unfiltered && roundTerm) {
      active = { key: activeTermKey, label: termLabel(roundTerm) || 'Active term', rows: [] }
    }
    return {
      filtered, active,
      past: sections.filter(s => s.key !== activeTermKey),
      draftIds: filtered.filter(s => s.status === 'draft').map(s => s.id),
    }
  }, [schedules, filter, termFilter, search, sortBy, activeTermKey, roundTerm])

  // Submit rules, computed once per schedule instead of scanning the whole list per card.
  const submitInfo = useMemo(() => {
    const lockedPerTerm = new Map()
    const isLocked = s => s.status === 'submitted' || s.status === 'approved'
    schedules.forEach(s => { if (isLocked(s)) lockedPerTerm.set(termKey(s), (lockedPerTerm.get(termKey(s)) || 0) + 1) })
    const out = {}
    schedules.forEach(s => {
      const termLocked = (lockedPerTerm.get(termKey(s)) || 0) - (isLocked(s) ? 1 : 0) > 0 // one submission per term
      const pastTerm = !roundTerm || s.academicYear !== roundTerm.academicYear || s.semester !== roundTerm.semester
      const notMyTurn = !pastTerm && !isMyTurn
      out[s.id] = {
        pastTerm,
        blocked: termLocked || pastTerm || notMyTurn,
        title: termLocked ? 'Another schedule is already submitted or approved for this term'
          : pastTerm ? 'You can only submit schedules for the active scheduling queue term'
          : notMyTurn ? "It's not your turn to submit yet" : 'Submit for review',
      }
    })
    return out
  }, [schedules, roundTerm, isMyTurn])

  /* ── Selection (drafts that are currently visible) ── */
  const selCount = view.draftIds.filter(id => selected.has(id)).length
  const selectionMode = selCount > 0
  const allSel = view.draftIds.length > 0 && selCount === view.draftIds.length
  const someSel = selCount > 0 && !allSel

  const toggleOne = useCallback(id => setSelected(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n }), [])
  const toggleMany = useCallback((ids, on) => setSelected(p => { const n = new Set(p); ids.forEach(id => (on ? n.add(id) : n.delete(id))); return n }), [])

  /* ── Actions ── */
  const errText = (e, fallback) => e?.response?.data?.detail || fallback

  async function handleBulkDelete() {
    const ids = view.draftIds.filter(id => selected.has(id))
    setBusy(true)
    const results = await Promise.allSettled(ids.map(id => coordDeleteSchedule(id)))
    const failed = results.filter(r => r.status === 'rejected').length
    flash(failed ? `Failed to delete ${failed} schedule${failed > 1 ? 's' : ''}` : `Deleted ${ids.length} schedule${ids.length > 1 ? 's' : ''}`)
    setSelected(new Set())
    setBusy(false); setConfirmModal(null)
    loadList()
  }
  async function handleDelete(sid) {
    setBusy(true)
    try { await coordDeleteSchedule(sid); flash('Deleted'); loadList() }
    catch (e) { flash(errText(e, 'Delete failed')) }
    finally { setBusy(false); setConfirmModal(null) }
  }
  async function handleDuplicate(sid, name) {
    setBusy(true)
    try { await coordDuplicateSchedule(sid, { name: `${name} (copy)` }); flash('Duplicated'); loadList(); loadHealth() }
    catch (e) { flash(errText(e, 'Duplicate failed')) }
    finally { setBusy(false); setConfirmModal(null) }
  }
  async function handleSubmit(sid) {
    setBusy(true)
    try { await coordSubmitSchedule(sid); flash('Submitted for review!'); loadList() }
    catch (e) { flash(errText(e, 'Submit failed. This term may already have a submission')) }
    finally { setBusy(false); setConfirmModal(null) }
  }
  const confirmAction = () => {
    const m = confirmModal
    if (m.action === 'submit') handleSubmit(m.id)
    else if (m.action === 'duplicate') handleDuplicate(m.id, m.name)
    else if (m.action === 'bulkDelete') handleBulkDelete()
    else handleDelete(m.id)
  }

  // Cards receive this one stable object, so memo() actually skips re-renders.
  // The methods always call the latest closures through the ref.
  const latest = useRef({})
  latest.current = {
    open: id => navigate(`/coordinator/schedules/${id}`),
    analytics: id => navigate(`${ANALYTICS_PATH}?schedule=${encodeURIComponent(id)}`),
    rename: async (id, name) => {
      try { await coordRenameSchedule(id, { name }); loadList(); return true }
      catch (e) { flash(errText(e, 'Rename failed')); return false }
    },
    unsubmit: async id => {
      try { await coordUnsubmitSchedule(id); flash('Withdrawn from review'); loadList() }
      catch (e) { flash(errText(e, 'Unsubmit failed')) }
    },
  }
  const actions = useMemo(() => ({
    open: (...a) => latest.current.open(...a),
    analytics: (...a) => latest.current.analytics(...a),
    rename: (...a) => latest.current.rename(...a),
    unsubmit: (...a) => latest.current.unsubmit(...a),
    confirm: setConfirmModal,
  }), [])

  /* ── Product tour ── */
  const tourSteps = useMemo(() => {
    const steps = [
      {
        target: '.cs-status-filter',
        title: 'Schedule Status',
        content: 'Filter your generated schedules by their current state: Drafts you are working on, Submitted schedules waiting for admin review, or Approved schedules.',
        placement: 'bottom'
      },
      {
        target: '.cs-term-filter',
        title: 'Term Filter',
        content: 'Use this to focus on schedules for a specific academic year and semester.',
        placement: 'bottom'
      },
      {
        target: '.cs-view-toggle',
        title: 'Grid or List',
        content: 'Grid shows one card per schedule with its health at a glance. List packs everything into compact rows when you have a lot of drafts.',
        placement: 'bottom'
      },
      {
        target: '.cs-new-btn',
        title: 'Generate Schedule',
        content: 'Ready to build? Click here to enter the automated scheduler and start assigning courses to rooms and faculty.',
        placement: 'left'
      }
    ]

    if (schedules.length > 0) {
      steps.push(
        {
          target: '.tour-btn-view',
          title: 'View Schedule',
          content: 'Open this schedule to inspect its timetable, or start manually assigning faculty to courses.',
          placement: 'bottom'
        },
        {
          target: '.tour-btn-analytics',
          title: 'Schedule Analytics',
          content: 'Jump straight to the analytics for this exact schedule: readiness, conflicts, unassigned courses, instructor load and room usage. Works for any schedule, not just the active queue one.',
          placement: 'bottom'
        },
        {
          target: '.tour-btn-rename',
          title: 'Rename Draft',
          content: 'Give your draft a clear name (like "Scenario A - Heavy Loading") so you can tell your experiments apart.',
          placement: 'bottom'
        },
        {
          target: '.tour-btn-duplicate',
          title: 'Duplicate Schedule',
          content: 'Want to try a different arrangement without ruining a good draft? Duplicate it first to safely experiment.',
          placement: 'bottom'
        },
        {
          target: '.tour-btn-submit',
          title: 'Submit for Review',
          content: 'When your draft is perfect, hit Submit! This sends the schedule straight to the Dean for approval. Make sure you\'re ready — you can\'t edit it again unless you recall it.',
          placement: 'top'
        },
        {
          target: '.tour-btn-delete',
          title: 'Delete Draft',
          content: 'Clean up drafts you no longer need. (Note: Only drafts can be deleted; submitted/approved ones are locked).',
          placement: 'bottom'
        }
      )
    } else {
      steps.push({
        target: '#tour-schedules-list',
        title: 'Your Schedules',
        content: 'Once you generate a schedule, it will appear here. You\'ll be able to view, analyse, rename, submit, or delete it.',
        placement: 'bottom'
      })
    }

    if (activeQueueId) {
      steps.push({
        target: '#tour-queue-audit-trail-my',
        title: 'Queue Audit Trail',
        content: 'Track all actions happening in the live queue in real-time right here.',
        placement: 'top'
      })
    }

    return steps
  }, [schedules.length, activeQueueId])

  const masterTabTourSteps = useMemo(() => {
    const steps = [
      {
        target: '[data-tour="main-tabs"]',
        title: 'My Schedules vs Master Schedules',
        content: 'This page has two tabs. "My Schedules" shows all the draft/submitted/approved schedules you have generated. Switch to "Master Schedules" to see the combined timetable for the entire institution.',
        disableBeacon: true,
        placement: 'bottom',
      },
    ]
    if (hasApprovedInQueue) {
      steps.push({
        target: '[data-tour="master-active-queue"]',
        title: 'Active Queue Combined Master',
        content: 'This card links to the live combined schedule of every program approved so far in the current queue — all programs on one timetable so you can see the full picture.',
        placement: 'bottom',
      })
    }
    steps.push({
      target: '[data-tour="master-finalized"]',
      title: 'Finalized Master Schedules',
      content: hasApprovedInQueue
        ? 'Below the active queue card you will find permanently finalized master schedules from past rounds. Click any entry to open its full read-only timetable.'
        : 'Once a round is completed and finalized by the admin, the final merged timetable appears here. Click any entry to open its full schedule view. When a round is active, an "Active Queue Combined Master" card will also appear above this section.',
      placement: 'bottom',
    })
    return steps
  }, [hasApprovedInQueue])

  const { TourElement } = useTour('coordSchedules', tourSteps, !loading, { isPrimary: mainTab === 'my' })
  const { TourElement: MasterTourElement } = useTour('coordSchedulesMaster', masterTabTourSteps, mainTab === 'master' && !loading, { isPrimary: mainTab === 'master' })

  /* ── Render ── */
  const shared = { mode: viewMode, health, selected, submitInfo, onToggle: toggleOne, onToggleMany: toggleMany, actions }

  const renderRows = (sec) => {
    const limit = showAll[sec.key] ? sec.rows.length : INITIAL_VISIBLE
    return (
      <>
        <Collection rows={sec.rows.slice(0, limit)} {...shared} />
        {sec.rows.length > INITIAL_VISIBLE && (
          <button className="cs-btn cs-btn-outline cs-more" onClick={() => setShowAll(p => ({ ...p, [sec.key]: !p[sec.key] }))}>
            {showAll[sec.key] ? 'Show fewer' : `Show all ${sec.rows.length}`}
          </button>
        )}
      </>
    )
  }

  const noFilters = filter === 'all' && termFilter === 'all' && !search.trim()

  return (
    <div className="cs-page">
      <Toast msg={toast} onClose={closeToast} />
      {TourElement}
      {MasterTourElement}

      <div className="cs-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div className="cs-seg cs-tabs" data-tour="main-tabs">
            <button className={`cs-seg-btn${mainTab === 'my' ? ' on' : ''}`} onClick={() => setMainTab('my')}>My Schedules</button>
            <button className={`cs-seg-btn${mainTab === 'master' ? ' on' : ''}`} onClick={() => setMainTab('master')}>Master Schedules</button>
          </div>
          <ReadinessInfoBadge
            label="About My Schedules and Master Schedules"
            title="Schedule tabs"
            items={[
              { key: 'my', label: 'My Schedules', text: 'Your program’s Draft, Submitted, and Approved schedules. Submit when it is your turn in the active queue.' },
              { key: 'master', label: 'Master Schedules', text: 'Read-only combined timetable of all approved programs and finalized terms.' },
            ]}
          />
        </div>
        {mainTab === 'my' && (
          <button className="cs-btn cs-btn-primary cs-new-btn" onClick={() => navigate('/coordinator/scheduler')}>
            <Ico size={13}><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></Ico>
            New Schedule
          </button>
        )}
      </div>

      {mainTab === 'master' ? (
        <MasterSchedulesTab navigate={navigate} roundTerm={roundTerm} hasQueue={hasApprovedInQueue} />
      ) : (
        <div id="tour-schedules-list" className="cs-stack">
          {/* Toolbar: filter on the left, find/sort/view on the right. Swaps to a bulk bar while drafts are selected. */}
          {selectionMode ? (
            <div className="cs-bulk">
              <Check checked={allSel} indeterminate={someSel} onChange={() => toggleMany(view.draftIds, !allSel)} label="Select all visible drafts" />
              <span className="cs-bulk-text">{selCount} selected</span>
              <button className="cs-btn cs-btn-outline cs-btn-sm" onClick={() => setSelected(new Set())}>Clear</button>
              <button className="cs-btn cs-btn-danger cs-btn-sm" disabled={busy} onClick={() => setConfirmModal({ action: 'bulkDelete' })}>Delete {selCount}</button>
            </div>
          ) : (
            <div className="cs-toolbar">
              <div className="cs-seg cs-status-filter">
                {['all', 'draft', 'submitted', 'approved'].map(f => (
                  <button key={f} className={`cs-seg-btn${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
                    {f.charAt(0).toUpperCase() + f.slice(1)}<i>{counts[f]}</i>
                  </button>
                ))}
              </div>
              <div className="cs-grow"><input className="cs-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search schedules" aria-label="Search schedules" /></div>
              {termOptions.length > 0 && (
                <select className="cs-select cs-term-filter" value={termFilter} onChange={e => setTermFilter(e.target.value)} aria-label="Filter by term">
                  <option value="all">All terms</option>
                  {termOptions.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
              )}
              <select className="cs-select" value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label="Sort schedules">
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name (A–Z)</option>
                <option value="events">Most sessions</option>
              </select>
              <div className="cs-seg cs-view-toggle">
                <button className={`cs-seg-btn${viewMode === 'grid' ? ' on' : ''}`} onClick={() => changeView('grid')}>Grid</button>
                <button className={`cs-seg-btn${viewMode === 'list' ? ' on' : ''}`} onClick={() => changeView('list')}>List</button>
              </div>
            </div>
          )}

          {/* Content */}
          {loading ? (
            viewMode === 'grid'
              ? <div className="cs-grid">{[...Array(6)].map((_, i) => <div key={i} className="cs-skel" style={{ height: 250, borderRadius: 12, opacity: 1 - i * 0.12 }} />)}</div>
              : <div className="cs-stack" style={{ gap: 8 }}>{[...Array(5)].map((_, i) => <div key={i} className="cs-skel" style={{ height: 46, borderRadius: 8, opacity: 1 - i * 0.15 }} />)}</div>
          ) : view.filtered.length === 0 && !view.active ? (
            <div className="cs-empty">
              <span>{search ? 'No schedules match your search.' : !noFilters ? 'No schedules match these filters.' : 'No schedules yet. Generate one from the Scheduler.'}</span>
              {noFilters && <button className="cs-btn cs-btn-primary" onClick={() => navigate('/coordinator/scheduler')}>Go to Scheduler</button>}
            </div>
          ) : (
            <>
              {view.active && (
                <section className="cs-section">
                  <div className="cs-section-head">
                    <h2>{view.active.label}</h2>
                    <span className="cs-pill ok">Active term</span>
                    <span className="cs-count">{view.active.rows.length}</span>
                    {activeQueueId && (
                      <span className={`cs-pill ${isMyTurn ? 'ok' : 'warn'}`} style={{ marginLeft: 'auto' }}>
                        {isMyTurn ? 'Your turn to submit' : 'Waiting for your turn'}
                      </span>
                    )}
                  </div>
                  {view.active.rows.length === 0
                    ? <div className="cs-empty slim">No schedules for this term yet.</div>
                    : renderRows(view.active)}
                </section>
              )}

              {activeQueueId && (
                <div id="tour-queue-audit-trail-my">
                  <QueueAuditTrail queueId={activeQueueId} />
                </div>
              )}

              {view.past.length > 0 && (
                <div className="cs-stack" style={{ gap: 12 }}>
                  <h2 className="cs-groups-title" style={{ marginBottom: 0 }}>{activeTermKey ? 'Past terms' : 'Terms'}</h2>
                  {view.past.map((sec, idx) => {
                    const isOpen = openPast[sec.key] ?? idx === 0
                    const nApproved = sec.rows.filter(x => x.status === 'approved').length
                    const nDraft = sec.rows.filter(x => x.status === 'draft').length
                    return (
                      <section key={sec.key} className="cs-section">
                        <button className="cs-fold" aria-expanded={isOpen} onClick={() => setOpenPast(p => ({ ...p, [sec.key]: !isOpen }))}>
                          <span className="cs-caret">{isOpen ? '▾' : '▸'}</span>
                          <h2>{sec.label}</h2>
                          <span className="cs-count">{sec.rows.length}</span>
                          <span className="cs-meta">{[nApproved && `${nApproved} approved`, nDraft && `${nDraft} draft${nDraft > 1 ? 's' : ''}`].filter(Boolean).join(', ')}</span>
                        </button>
                        {isOpen && renderRows(sec)}
                      </section>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <ConfirmDialog
        modal={confirmModal} count={selCount} busy={busy}
        onCancel={() => setConfirmModal(null)} onConfirm={confirmAction}
      />
    </div>
  )
}