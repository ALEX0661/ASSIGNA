import { useState, useEffect, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { createPortal } from 'react-dom'
import { getSchedules, saveSchedule, deleteSaved, finalizeSchedule, unfinalizeSchedule, renameAdminSchedule } from '../../services/api'
import { buildConflictMap } from '../../components/schedule-view/svHelpers'
import { exportScheduleToExcel } from '../../utils/exportScheduleToExcel'
import { exportScheduleToPDF } from '../../utils/exportScheduleToPDF'
import { Toast, ModalOverlay } from '../../components/schedule-view/svPrimitives'
import { DeleteScheduleModal } from '../../components/schedule-view/FilterModals'
import { useTour } from '../../hooks/useTour.jsx'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import PublishModal, { ConfirmModal, usePublishImpact, clearPublishImpactCache } from '../../components/schedule-view/PublishModal'


import { G, ExportMenuButton, RenameScheduleModal, StatCard, computeStatsFromEvents, useScheduleStats, ScheduleCard, Stat, Dropdown, ScheduleListTable, ScheduleListRow } from './parts/ScheduleListPage.parts'

export default function ScheduleListPage() {
  const navigate = useNavigate()
  const [schedules, setSchedules] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filterAY, setFilterAY] = useState('')
  const [filterSem, setFilterSem] = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [sortBy, setSortBy] = useState('newest')
  const [currentPage, setCurrentPage] = useState(1)
  const [viewMode, setViewMode] = useState('grid') // 'grid' | 'list'
  const itemsPerPage = 6

  useEffect(() => {
    getSchedules().then(res => {
      setSchedules(res.schedules || res || [])
      setLoading(false)
    }).catch(err => {
      console.error(err)
      setLoading(false)
    })
  }, [])

  const filtered = useMemo(() => {
    let result = schedules.filter(s => (s.name || '').toLowerCase().includes(search.toLowerCase()))
    
    if (filterAY) {
      result = result.filter(s => s.academic_year === filterAY || s.academicYear === filterAY)
    }
    if (filterSem) {
      result = result.filter(s => s.semester === filterSem)
    }
    if (filterStatus) {
      if (filterStatus === 'published') {
        result = result.filter(s => s.finalized)
      } else if (filterStatus === 'draft') {
        result = result.filter(s => !s.finalized)
      }
    }
    
    const viewHistory = JSON.parse(localStorage.getItem('scheduleViewHistory') || '{}')
    
    result.sort((a, b) => {
      const histA = viewHistory[a.id || a.name] || 0
      const histB = viewHistory[b.id || b.name] || 0
      const timeA = Math.max(histA, new Date(a.lastModified || a.savedAt || a.createdAt || 0).getTime())
      const timeB = Math.max(histB, new Date(b.lastModified || b.savedAt || b.createdAt || 0).getTime())
      return sortBy === 'oldest' ? timeA - timeB : timeB - timeA
    })
    
    return result
  }, [schedules, search, filterAY, filterSem, filterStatus, sortBy])

  useEffect(() => {
    setCurrentPage(1)
  }, [search, filterAY, filterSem, filterStatus, sortBy])

  const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage))
  const paginated = filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  const total = schedules.length
  const published = schedules.filter(s => s.finalized).length
  const drafts = total - published

  const [toastMsg, setToastMsg] = useState(null)
  
  const allAYs = [...new Set(schedules.map(s => s.academic_year || s.academicYear).filter(Boolean))]
  const allSems = [...new Set(schedules.map(s => s.semester).filter(Boolean))]

  const handleRefresh = (hard = false) => {
    // A hard refresh (the toolbar Refresh button) drops the cached schedules
    // and asks for the latest data.
    setLoading(true)
    getSchedules().then(res => {
      setSchedules(res.schedules || res || [])
      setLoading(false)
    }).catch(err => {
      console.error(err)
      setLoading(false)
    })
  }

  const handleView = (s) => {
    // Record view time in localStorage so it bumps to the top of "Newest"
    const viewHistory = JSON.parse(localStorage.getItem('scheduleViewHistory') || '{}')
    viewHistory[s.id || s.name] = Date.now()
    localStorage.setItem('scheduleViewHistory', JSON.stringify(viewHistory))
    navigate(`/dashboard/schedule/${encodeURIComponent(s.id || s.name)}`)
  }

  const [scheduleToDuplicate, setScheduleToDuplicate] = useState(null) // { schedule, events }
  const [duplicatingState, setDuplicatingState] = useState('idle')

  const handleDuplicateRequest = (schedule, events) => {
    setScheduleToDuplicate({ schedule, events })
  }

  const confirmDuplicate = async () => {
    if (!scheduleToDuplicate) return
    const { schedule, events } = scheduleToDuplicate
    setDuplicatingState('working')
    try {
      let dupEvents = events
      if (!dupEvents || dupEvents.length === 0) {
        const res = await getSchedules(schedule.name || schedule.id)
        dupEvents = res.events || []
      }
      const finalName = `${schedule.name} - Copy ${Math.floor(Math.random() * 1000)}`
      await saveSchedule(finalName, {
        academicYear: schedule.academic_year || schedule.academicYear,
        semester: schedule.semester,
        finalized: false,
        source: 'admin'
      }, dupEvents)
      setToastMsg({ type: 'success', message: `Duplicated to ${finalName}` })
      handleRefresh()
    } catch(err) {
      console.error(err)
      setToastMsg({ type: 'error', message: 'Failed to duplicate' })
    } finally {
      setDuplicatingState('idle')
      setScheduleToDuplicate(null)
    }
  }

  const [scheduleToDelete, setScheduleToDelete] = useState(null)
  const [deletingState, setDeletingState] = useState('idle')

  const [scheduleToRename, setScheduleToRename] = useState(null)
  const [renamingState, setRenamingState] = useState('idle')

  const handleDelete = (schedule) => {
    setScheduleToDelete(schedule)
  }

  const [renameError, setRenameError] = useState(null)
  
  const handleRename = (schedule) => {
    setScheduleToRename(schedule)
    setRenameError(null)
  }

  const confirmRename = async (newName) => {
    if (!scheduleToRename) return
    setRenamingState('working')
    setRenameError(null)
    try {
      await renameAdminSchedule(scheduleToRename.name, newName)
      setToastMsg({ type: 'success', message: 'Renamed schedule' })
      setRenamingState('idle')
      setScheduleToRename(null)
      handleRefresh()
    } catch(err) {
      console.error(err)
      setRenameError(err?.response?.data?.detail || 'Failed to rename schedule')
      setRenamingState('idle')
    }
  }

  const confirmDelete = async () => {
    if (!scheduleToDelete) return
    setDeletingState('working')
    try {
      // delete_saved on the backend already unapproves any coordinator
      // submissions for this term and deletes the schedule in one call —
      // no extra frontend logic needed here.
      await deleteSaved(scheduleToDelete.name)
      setDeletingState('success')
      handleRefresh()
    } catch(err) {
      console.error(err)
      setToastMsg({ type: 'error', message: 'Failed to delete' })
      setDeletingState('idle')
      setScheduleToDelete(null)
    }
  }
  
  const handleDownloadExcel = async (schedule, events) => {
    try {
      let exportEvents = events
      if (!exportEvents || exportEvents.length === 0) {
        setToastMsg({ type: 'info', message: 'Fetching data...' })
        const res = await getSchedules(schedule.name || schedule.id)
        exportEvents = res.events || []
      }
      await exportScheduleToExcel(exportEvents, schedule.name)
      setToastMsg({ type: 'success', message: 'Downloaded as Excel' })
    } catch(err) {
      console.error(err)
      setToastMsg({ type: 'error', message: 'Failed to export' })
    }
  }

  const handleDownloadPdf = async (schedule, events) => {
    try {
      let exportEvents = events
      if (!exportEvents || exportEvents.length === 0) {
        setToastMsg({ type: 'info', message: 'Fetching data...' })
        const res = await getSchedules(schedule.name || schedule.id)
        exportEvents = res.events || []
      }
      await exportScheduleToPDF(exportEvents, schedule.name, {
        academicYear: schedule.academic_year || schedule.academicYear,
        semester: schedule.semester,
      })
      setToastMsg({ type: 'success', message: 'Downloaded as PDF' })
    } catch(err) {
      console.error(err)
      setToastMsg({ type: 'error', message: 'Failed to export' })
    }
  }

  // Publishing is a one-way-visible action (it goes live to faculty), so it
  // gets a confirmation step. Moving back to Draft also gets one now: when
  // this schedule came from a Master Schedule queue, unpublishing it reaches
  // back and unpublishes that master schedule too (its queue stays closed),
  // which isn't obvious from this page alone.
  const [scheduleToPublish, setScheduleToPublish] = useState(null)
  const [publishingState, setPublishingState] = useState('idle')
  const [scheduleToUnpublish, setScheduleToUnpublish] = useState(null)
  const [unpublishingState, setUnpublishingState] = useState('idle')

  // What publishing would touch for this term. Only queries while the publish
  // modal is open (1 indexed read, cached 30s) — see PublishModal.jsx.
  const pubAY  = scheduleToPublish?.academic_year || scheduleToPublish?.academicYear
  const pubSem = scheduleToPublish?.semester
  const publishImpact = usePublishImpact(!!scheduleToPublish, pubAY, pubSem)
  const publishedSibling = scheduleToPublish
    ? schedules.find(x =>
        x.finalized &&
        (x.id || x.name) !== (scheduleToPublish.id || scheduleToPublish.name) &&
        (x.academic_year || x.academicYear) === pubAY &&
        x.semester === pubSem)
    : null

  const handleTogglePublish = (schedule) => {
    if (schedule.finalized) {
      setScheduleToUnpublish(schedule)
    } else {
      setScheduleToPublish(schedule)
    }
  }

  const confirmUnpublish = async () => {
    if (!scheduleToUnpublish) return
    const name = scheduleToUnpublish.id || scheduleToUnpublish.name
    setUnpublishingState('working')
    try {
      // unfinalize_schedule on the backend already unapproves any
      // coordinator submissions for this term. It never reopens a queue —
      // one plain call is all that's needed, regardless of source.
      await unfinalizeSchedule(name)
      clearPublishImpactCache()
      setToastMsg({ type: 'success', message: `Moved "${scheduleToUnpublish.name}" back to draft` })
      handleRefresh()
    } catch (err) {
      console.error(err)
      setToastMsg({ type: 'error', message: err?.response?.data?.detail || 'Failed to update status' })
    } finally {
      setUnpublishingState('idle')
      setScheduleToUnpublish(null)
    }
  }

  const confirmPublish = async () => {
    if (!scheduleToPublish) return
    const name = scheduleToPublish.id || scheduleToPublish.name
    const ay = scheduleToPublish.academic_year || scheduleToPublish.academicYear
    const sem = scheduleToPublish.semester
    setPublishingState('working')
    try {
      await finalizeSchedule(name)
      clearPublishImpactCache()

      // Only one schedule can be the live, published one for a given
      // academic year + semester. finalize_schedule on the backend already
      // un-finalizes any other schedule for the same term, so the sibling
      // toast below is just reflecting what already happened server-side —
      // no extra client-side unfinalize calls needed.
      const siblings = schedules.filter(s =>
        (s.id || s.name) !== name &&
        s.finalized &&
        (s.academic_year || s.academicYear) === ay &&
        s.semester === sem
      )

      setToastMsg({
        type: 'success',
        message: siblings.length > 0
          ? `Published "${scheduleToPublish.name}" — moved ${siblings.length} other schedule${siblings.length > 1 ? 's' : ''} for this term back to draft`
          : `Published "${scheduleToPublish.name}"`
      })
      handleRefresh()
    } catch (err) {
      console.error(err)
      setToastMsg({ type: 'error', message: 'Failed to update status' })
    } finally {
      setPublishingState('idle')
      setScheduleToPublish(null)
    }
  }

  const hasActiveFilters = !!(search || filterAY || filterSem || filterStatus)
  const clearFilters = () => {
    setSearch('')
    setFilterAY('')
    setFilterSem('')
    setFilterStatus('')
  }

  // Distinct tourId ('adminScheduleList') from ScheduleViewPage's
  // 'adminScheduleView' keeps the two pages' tours fully separate — the
  // module-level lock in useTour only blocks a second tour from starting
  // while one with a *different* id is still running, and since these two
  // pages are separate routes (never mounted at the same time), each
  // page's own cleanup effect always clears the lock before the other's
  // tour can start. Kept as its own id anyway so that never changes even
  // if the two pages are ever combined or embedded together later.
  const { TourElement } = useTour('adminScheduleList', [
    {
      target: '#tour-sl-stats',
      title: 'Schedule Overview',
      content: 'A quick snapshot of every schedule you\'ve saved — how many total, how many are published, still in draft.',
      disableBeacon: true,
      placement: 'bottom',
    },
    {
      target: '#tour-sl-filters',
      title: 'Search & Filter',
      content: 'Search by name, academic year, or semester, or narrow the list with the dropdowns. Sort newest or oldest first, and refresh to pull the latest data.',
      placement: 'bottom',
    },
    {
      target: '#tour-sl-viewtoggle',
      title: 'Grid vs. List View',
      content: 'Grid shows a card per schedule with quick stats. List packs everything into a compact table — better when you have a lot of schedules to scan at once.',
      placement: 'bottom',
    },
    {
      target: '#tour-sl-grid',
      title: 'Your Schedules',
      content: 'Click View Schedule to open one. The duplicate, export, and delete icons work right from here — and the ⋯ menu on each card lets you publish or unpublish it without opening it.',
      placement: 'bottom',
    },
    {
      target: '#tour-sl-pagination',
      title: 'Pagination',
      content: 'Schedules are shown 6 at a time — jump between pages here.',
      placement: 'top',
    },
  ], !loading)

  return (
    <div className="sl-page-root" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '100%', background: G.bg, padding: 24 }}>
      {TourElement}
      {toastMsg && <Toast type={toastMsg.type} message={toastMsg.message} onDismiss={() => setToastMsg(null)} />}
      {scheduleToDelete && (
        <DeleteScheduleModal 
          scheduleName={scheduleToDelete.name}
          isMaster={false}
          onConfirm={confirmDelete}
          onCancel={() => { setScheduleToDelete(null); setDeletingState('idle') }}
          deletingState={deletingState}
        />
      )}

      {scheduleToRename && (
        <RenameScheduleModal
          schedule={scheduleToRename}
          onConfirm={confirmRename}
          onCancel={() => { setScheduleToRename(null); setRenameError(null); }}
          renamingState={renamingState}
          error={renameError}
        />
      )}

      {/* ── Duplicate confirmation modal ───────────────────────────────────── */}
      {scheduleToDuplicate && (
        <ModalOverlay onClose={() => duplicatingState !== 'working' && setScheduleToDuplicate(null)}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, width: 420, padding: '28px 30px', boxShadow: '0 24px 60px rgba(0,0,0,0.25)', border: `1px solid ${G.border}`, fontFamily: 'Inter,sans-serif' }}
            onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 14, marginBottom: 20 }}>
              <div style={{ width: 40, height: 40, borderRadius: 11, background: 'var(--meadow-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: G.ink }}>Duplicate Schedule</h3>
                <div style={{ margin: '5px 0 0', fontSize: 12.5, color: G.muted, lineHeight: 1.5 }}>
                  <p style={{ margin: 0 }}>
                    This will create a copy of <strong>{scheduleToDuplicate.schedule.name}</strong> as a new draft.
                  </p>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setScheduleToDuplicate(null)} disabled={duplicatingState === 'working'}
                style={{ padding: '8px 18px', borderRadius: 9, border: `1.5px solid ${G.border}`, background: 'var(--surface)', color: G.muted, fontSize: 12.5, fontWeight: 600, cursor: duplicatingState === 'working' ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif' }}>
                Cancel
              </button>
              <button onClick={confirmDuplicate} disabled={duplicatingState === 'working'}
                style={{ padding: '8px 22px', borderRadius: 9, border: 'none', background: 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))', color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: duplicatingState === 'working' ? 'default' : 'pointer', fontFamily: 'Inter,sans-serif', boxShadow: '0 3px 12px rgba(0,0,0,0.25)', opacity: duplicatingState === 'working' ? 0.7 : 1 }}>
                {duplicatingState === 'working' ? 'Duplicating…' : 'Yes, Duplicate'}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* ── Publish confirmation modal ─────────────────────────────────────── */}
      {scheduleToPublish && (
        <ModalOverlay onClose={() => publishingState !== 'working' && setScheduleToPublish(null)}>
          <PublishModal
            name={scheduleToPublish.name}
            academicYear={pubAY}
            semester={pubSem}
            sibling={publishedSibling?.name}
            impact={publishImpact}
            busy={publishingState === 'working'}
            onCancel={() => setScheduleToPublish(null)}
            onConfirm={confirmPublish}
            border={G.border}
          />
        </ModalOverlay>
      )}

      {/* ── Unpublish confirmation modal ───────────────────────────────────── */}
      {scheduleToUnpublish && (
        <ModalOverlay onClose={() => unpublishingState !== 'working' && setScheduleToUnpublish(null)}>
          <ConfirmModal
            eyebrow={[scheduleToUnpublish.semester, scheduleToUnpublish.academic_year || scheduleToUnpublish.academicYear].filter(Boolean).join(' ') || null}
            title={`Move ${scheduleToUnpublish.name} back to Draft?`}
            subtitle="Faculty will no longer see it."
            effects={[
              ...(scheduleToUnpublish.source === 'queue' ? [{
                title: 'The queue stays closed',
                tag: 'Stays closed',
                detail: "Unpublishing doesn't reopen the queue, so program chairs can't submit for this term again.",
              }] : []),
              {
                title: 'Program chair schedules reset to draft',
                tag: 'Reset',
                detail: 'Submitted and approved schedules for this term go back to program chairs as drafts.',
              },
            ]}
            busy={unpublishingState === 'working'}
            onCancel={() => setScheduleToUnpublish(null)}
            onConfirm={confirmUnpublish}
            confirmLabel="Move to Draft"
            busyLabel="Moving…"
            border={G.border}
          />
        </ModalOverlay>
      )}
      
      {/* Top Stats */}
      <div id="tour-sl-stats" className="sl-stats-grid">
        <StatCard icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)"><rect x="3" y="4" width="18" height="18" rx="2" strokeWidth="2"/><line x1="16" y1="2" x2="16" y2="6" strokeWidth="2"/><line x1="8" y1="2" x2="8" y2="6" strokeWidth="2"/><line x1="3" y1="10" x2="21" y2="10" strokeWidth="2"/></svg>} title="Total Schedules" value={total} />
        <StatCard icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" strokeWidth="2"/><polyline points="22 4 12 14.01 9 11.01" strokeWidth="2"/></svg>} title="Published" value={published} />
        <StatCard icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#F59E0B"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" strokeWidth="2"/><polyline points="14 2 14 8 20 8" strokeWidth="2"/><line x1="16" y1="13" x2="8" y2="13" strokeWidth="2"/><line x1="16" y1="17" x2="8" y2="17" strokeWidth="2"/><polyline points="10 9 9 9 8 9" strokeWidth="2"/></svg>} title="Drafts" value={drafts} trendColor="#F59E0B" iconBg="rgba(245,158,11,0.15)" />

      </div>

      {/* Filters */}
      <div id="tour-sl-filters" className="sl-filters-bar">
        <div className="sl-search-row">
          <div className="sl-search-wrap" style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
            <svg className="sl-search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--muted2)" strokeWidth="2" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input 
              type="text" 
              className="sl-search-input"
              placeholder="Search by schedule name, academic year, or semester..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <div className="sl-filter-actions">
            <ReadinessInfoBadge
              label="About published and draft schedules"
              title="Published vs. Draft"
              items={[
                { key: 'pub', label: 'Visibility', text: 'Only Published schedules appear in the Faculty Portal.' },
                { key: 'one', label: 'One active per term', text: 'Publishing a schedule for a term automatically moves other schedules for that term back to Draft.' },
              ]}
            />
            <button
              className="sl-icon-btn"
              onClick={() => handleRefresh(true)}
              title="Refresh"
              style={{ width: 36, height: 36, padding: 0, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: G.ink, flexShrink: 0 }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: loading ? 'spin 0.8s linear infinite' : 'none' }}>
                <polyline points="1 4 1 10 7 10"/><polyline points="23 20 23 14 17 14"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"/>
              </svg>
            </button>

            <div id="tour-sl-viewtoggle" style={{ display: 'flex', gap: 4 }}>
              <button
                className="sl-icon-btn"
                onClick={() => setViewMode('grid')}
                title="Grid view"
                style={{ width: 36, height: 36, padding: 0, borderRadius: 8, border: viewMode === 'grid' ? 'none' : `1px solid ${G.border}`, background: viewMode === 'grid' ? 'var(--meadow)' : 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: viewMode === 'grid' ? '#fff' : G.ink }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
              </button>
              <button
                className="sl-icon-btn"
                onClick={() => setViewMode('list')}
                title="List view"
                style={{ width: 36, height: 36, padding: 0, borderRadius: 8, border: viewMode === 'list' ? 'none' : `1px solid ${G.border}`, background: viewMode === 'list' ? 'var(--meadow)' : 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: viewMode === 'list' ? '#fff' : G.ink }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
              </button>
            </div>
          </div>
        </div>

        <div className="sl-dropdowns-grid">
          <Dropdown 
            icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>} 
            text="Academic Year" 
            value={filterAY} 
            onChange={e => setFilterAY(e.target.value)} 
            options={allAYs.map(ay => ({ value: ay, label: ay }))} 
          />
          <Dropdown 
            icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>} 
            text="Semester" 
            value={filterSem} 
            onChange={e => setFilterSem(e.target.value)} 
            options={allSems.map(s => ({ value: s, label: s }))} 
          />
          <Dropdown 
            icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>} 
            text="Status" 
            value={filterStatus} 
            onChange={e => setFilterStatus(e.target.value)} 
            options={[{value: 'published', label: 'Published'}, {value: 'draft', label: 'Draft'}]} 
          />
          <Dropdown 
            icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="1 4 1 10 7 10"/><polyline points="23 20 23 14 17 14"/><path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 0 1 3.51 15"/></svg>} 
            text="Sort By" 
            value={sortBy} 
            onChange={e => setSortBy(e.target.value)} 
            options={[{value: 'newest', label: 'Newest First'}, {value: 'oldest', label: 'Oldest First'}]} 
          />
          
          {hasActiveFilters && (
            <button
              className="sl-clear-btn"
              onClick={clearFilters}
              title="Clear all filters"
              style={{ display: 'flex', alignItems: 'center', gap: 6, height: 36, padding: '0 12px', borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', cursor: 'pointer', color: G.muted, fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Grid / List */}
      <div id="tour-sl-grid">
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>Loading schedules...</div>
        ) : paginated.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: G.muted }}>
            {hasActiveFilters ? 'No schedules found matching filters.' : 'No schedules available.'}
          </div>
        ) : viewMode === 'grid' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: 'clamp(14px, 3vw, 24px)' }}>
            {paginated.map(s => (
              <ScheduleCard 
                key={s.id || s.name} 
                schedule={s} 
                onClick={() => handleView(s)} 
                onDuplicate={(events) => handleDuplicateRequest(s, events)}
                onDelete={() => handleDelete(s)}
                onRename={() => handleRename(s)}
                onDownloadExcel={(events) => handleDownloadExcel(s, events)}
                onDownloadPdf={(events) => handleDownloadPdf(s, events)}
                onTogglePublish={() => handleTogglePublish(s)}
              />
            ))}
          </div>
        ) : (
          <ScheduleListTable
            schedules={paginated}
            onView={handleView}
            onDuplicate={handleDuplicateRequest}
            onDelete={handleDelete}
            onRename={handleRename}
            onDownloadExcel={handleDownloadExcel}
            onDownloadPdf={handleDownloadPdf}
            onTogglePublish={handleTogglePublish}
          />
        )}
      </div>

      {/* Pagination */}
      {!loading && paginated.length > 0 && (
        <div id="tour-sl-pagination" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 24, fontSize: 13, color: G.muted }}>
          <span>Showing {(currentPage - 1) * itemsPerPage + 1}-{Math.min(currentPage * itemsPerPage, filtered.length)} of {filtered.length} schedules</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button 
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              style={{ width: 32, height: 32, padding: 0, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', color: currentPage === 1 ? G.border : G.ink, opacity: currentPage === 1 ? 0.5 : 1 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            
            {Array.from({ length: totalPages }, (_, i) => i + 1).map(page => (
              <button 
                key={page}
                onClick={() => setCurrentPage(page)}
                style={{ 
                  width: 32, height: 32, padding: 0, borderRadius: 8, 
                  border: page === currentPage ? 'none' : `1px solid ${G.border}`, 
                  background: page === currentPage ? 'var(--meadow)' : 'var(--surface)', 
                  color: page === currentPage ? '#fff' : G.ink, 
                  fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' 
                }}>
                {page}
              </button>
            ))}
            
            <button 
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              style={{ width: 32, height: 32, padding: 0, borderRadius: 8, border: `1px solid ${G.border}`, background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: currentPage === totalPages ? 'not-allowed' : 'pointer', color: currentPage === totalPages ? G.border : G.ink, opacity: currentPage === totalPages ? 0.5 : 1 }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

