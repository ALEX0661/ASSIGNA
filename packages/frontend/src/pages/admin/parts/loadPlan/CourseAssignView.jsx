import { useEffect, useMemo, useRef, useState } from 'react'
import ReadinessInfoBadge from '../../../../components/common/ReadinessInfoBadge'
import {
  FULLTIME_ALLOWANCE,
  PARTTIME_HARD_MAX,
  courseGroups,
  parseDragSections,
  rankCandidates,
  serializeDragSections,
  surnameOf,
} from './loadPlanLogic'

const COURSE_ASSIGN_CSS = `
.lpc-split {
  flex: 1 1 0;
  min-height: 0;
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  width: 100%;
  overflow: hidden;
}

@media (max-width: 820px) {
  .lpc-split {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 220px minmax(0, 1fr);
  }
}

.lpc-left {
  border-right: 1px solid var(--border);
  background: var(--surface);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

@media (max-width: 820px) {
  .lpc-left {
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
}

.lpc-left-top {
  padding: 10px 10px 8px;
  border-bottom: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex-shrink: 0;
}

.lpc-search {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12px;
}

.lpc-search:focus {
  outline: 2px solid var(--meadow-border);
  outline-offset: -1px;
  background: var(--surface);
}

.lpc-filter-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

.lpc-filter-btn {
  flex: 1;
  padding: 4px 8px;
  border-radius: 7px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
  text-align: center;
}

.lpc-filter-btn.active {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

.lpc-course-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.lpc-course-item {
  width: 100%;
  flex-shrink: 0;
  text-align: left;
  border: 1px solid transparent;
  border-left: 3px solid transparent;
  background: transparent;
  border-radius: 8px;
  padding: 8px 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-family: 'Inter', sans-serif;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.lpc-course-item:hover {
  background: var(--bg);
}

.lpc-course-item.active {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  border-left-color: var(--meadow);
}

.lpc-course-info {
  min-width: 0;
  flex: 1;
}

.lpc-course-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.3;
}

.lpc-course-sub {
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin-top: 2px;
}

.lpc-count-badge {
  font-size: 11px;
  font-weight: 800;
  padding: 2px 7px;
  border-radius: 999px;
  flex-shrink: 0;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--muted);
}

.lpc-count-badge.needs {
  background: rgba(245, 158, 11, 0.12);
  border-color: rgba(245, 158, 11, 0.3);
  color: #b45309;
}

.lpc-count-badge.done {
  background: rgba(22, 163, 74, 0.12);
  border-color: rgba(22, 163, 74, 0.28);
  color: #15803d;
}

.lpc-count-badge.archived {
  background: rgba(220, 38, 38, 0.1);
  border-color: rgba(220, 38, 38, 0.35);
  color: #dc2626;
}

.lpc-minor-details {
  margin-top: 8px;
  border-top: 1px solid var(--border);
  padding-top: 6px;
}

.lpc-minor-details > summary {
  list-style: none;
  cursor: pointer;
  padding: 6px 8px;
  font-size: 11px;
  font-weight: 700;
  color: var(--muted);
  user-select: none;
}

.lpc-minor-details > summary::-webkit-details-marker {
  display: none;
}

/* Right workspace */
.lpc-right {
  background: var(--bg);
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

.lpc-course-head {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  padding: 13px 18px 12px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.lpc-course-head-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.lpc-active-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 800;
  color: var(--ink);
  letter-spacing: -0.015em;
}

.lpc-active-meta {
  font-size: 12px;
  color: var(--muted);
  font-weight: 600;
  margin-top: 2px;
}

.lpc-sec-strip {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.lpc-sec-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12px;
  font-weight: 700;
  cursor: grab;
  transition: border-color 0.12s ease, background 0.12s ease, box-shadow 0.12s ease;
  -webkit-user-select: none;
  user-select: none;
}

.lpc-sec-pill:hover {
  border-color: var(--meadow);
}

.lpc-sec-pill.active {
  border-color: var(--meadow);
  background: var(--meadow-soft);
  color: var(--meadow-text);
  box-shadow: 0 0 0 2px rgba(22, 163, 74, 0.14);
}

.lpc-sec-pill.assigned {
  background: var(--bg);
  border-color: var(--border);
  color: var(--muted);
  font-weight: 600;
}

.lpc-sec-pill.assigned.active {
  background: var(--meadow-soft);
  border-color: var(--meadow);
  color: var(--meadow-text);
  font-weight: 700;
}

.lpc-sec-pill.archived-fac {
  background: rgba(220, 38, 38, 0.08);
  border-color: rgba(220, 38, 38, 0.42);
  color: #b91c1c;
  font-weight: 700;
}

.lpc-sec-pill.archived-fac.active {
  background: rgba(220, 38, 38, 0.14);
  border-color: #dc2626;
  color: #991b1b;
  box-shadow: 0 0 0 2px rgba(220, 38, 38, 0.16);
}

.lpc-sec-pill.dragging {
  opacity: 0.45;
  cursor: grabbing;
}

.lpc-sec-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  background: var(--meadow);
  flex-shrink: 0;
}

.lpc-sec-fac {
  font-size: 11px;
  font-weight: 700;
  color: #15803d;
}

.lpc-sec-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  padding: 0;
}

.lpc-sec-x:hover {
  background: rgba(220, 38, 38, 0.12);
  color: #dc2626;
}

/* Ranked faculty list */
.lpc-fac-toolbar {
  flex-shrink: 0;
  padding: 9px 18px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.lpc-fac-toolbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  flex: 1 1 240px;
}

.lpc-fac-search {
  width: 190px;
  max-width: 100%;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12px;
}

.lpc-fac-search:focus {
  outline: 2px solid var(--meadow-border);
  outline-offset: -1px;
  background: var(--surface);
}

.lpc-fac-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.lpc-list-caption {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--muted);
  font-weight: 600;
}

.lpc-list-caption strong {
  color: var(--ink);
  font-weight: 800;
}

.lpc-fac-table {
  flex-shrink: 0;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 11px;
  overflow: hidden;
}

.lpc-fac-row {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(195px, 1fr) auto;
  gap: 14px;
  align-items: center;
  padding: 11px 14px;
  border-bottom: 1px solid var(--border);
  transition: background 0.12s ease, box-shadow 0.12s ease;
}

.lpc-fac-row:last-child {
  border-bottom: none;
}

.lpc-fac-row:hover {
  background: rgba(15, 23, 42, 0.018);
}

.lpc-fac-row.drop-hover {
  background: var(--meadow-soft);
  box-shadow: inset 0 0 0 2px var(--meadow);
}

.lpc-fac-row.is-current {
  background: rgba(22, 163, 74, 0.05);
}

@media (max-width: 700px) {
  .lpc-fac-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }
}

.lpc-fac-id {
  min-width: 0;
}

.lpc-fac-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.lpc-fac-name {
  font-size: 13px;
  font-weight: 800;
  color: var(--ink);
}

.lpc-badge {
  font-size: 10.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--muted);
}

.lpc-badge.star {
  background: rgba(22, 163, 74, 0.1);
  border-color: rgba(22, 163, 74, 0.25);
  color: #15803d;
}

.lpc-badge.top {
  background: var(--meadow);
  border-color: var(--meadow);
  color: #fff;
}

.lpc-fac-reason {
  font-size: 11.5px;
  color: var(--muted);
  margin-top: 3px;
  line-height: 1.35;
}

.lpc-fac-reason.warn {
  color: #b45309;
}

.lpc-fac-reason.bad {
  color: #b91c1c;
}

.lpc-meter {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.lpc-meter-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 6px;
  font-size: 11.5px;
  color: var(--muted);
  font-weight: 600;
}

.lpc-meter-top strong {
  color: var(--ink);
  font-weight: 800;
}

.lpc-meter-track {
  height: 6px;
  border-radius: 999px;
  background: var(--bg);
  border: 1px solid var(--border);
  overflow: hidden;
  display: flex;
}

.lpc-meter-cur {
  background: var(--meadow);
  height: 100%;
}

.lpc-meter-add {
  height: 100%;
}

.lpc-meter-add.ok {
  background: rgba(22, 163, 74, 0.42);
}

.lpc-meter-add.warn {
  background: #f59e0b;
}

.lpc-meter-add.bad {
  background: #dc2626;
}

.lpc-row-action {
  display: flex;
  align-items: center;
  gap: 6px;
  justify-content: flex-end;
}

.lpc-done-banner {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(22, 163, 74, 0.09);
  border: 1px solid rgba(22, 163, 74, 0.28);
  color: #15803d;
  font-size: 12.5px;
  font-weight: 700;
}

.lpc-blocked-details {
  flex-shrink: 0;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  overflow: hidden;
}

.lpc-blocked-details > summary {
  list-style: none;
  cursor: pointer;
  padding: 9px 14px;
  font-size: 12px;
  font-weight: 700;
  color: var(--muted);
  user-select: none;
}

.lpc-blocked-details > summary::-webkit-details-marker {
  display: none;
}

.lpc-blocked-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid var(--border);
  font-size: 12px;
  color: var(--muted);
}
`

function ensureCourseAssignStyles() {
  if (typeof document === 'undefined') return
  let el = document.getElementById('load-plan-course-assign-style')
  if (!el) {
    el = document.createElement('style')
    el.id = 'load-plan-course-assign-style'
    document.head.appendChild(el)
  }
  if (el.textContent !== COURSE_ASSIGN_CSS) el.textContent = COURSE_ASSIGN_CSS
}

function summarizeReasons(cand) {
  const parts = []
  let tone = 'normal'
  for (const r of cand.reasons || []) {
    if (parts.length < 3) parts.push(r.text)
    if (r.tone === 'bad') tone = 'bad'
    else if (r.tone === 'warn' && tone !== 'bad') tone = 'warn'
  }
  return { text: parts.join(' · ') || 'Available', tone }
}

function CompactPreviewBar({ cand }) {
  const denom = cand.partTime
    ? Math.max(PARTTIME_HARD_MAX, cand.after.totalWithDeload, 1)
    : Math.max(cand.after.cap + FULLTIME_ALLOWANCE, cand.after.totalWithDeload, 1)

  const curPct = Math.min(100, Math.max(0, ((cand.before.units + cand.before.deload) / denom) * 100))
  const addPct = Math.min(100 - curPct, Math.max(0, (cand.addHours / denom) * 100))

  const addTone = cand.after.outsideRequired > 0
    ? 'bad'
    : cand.after.excess > 0
      ? 'warn'
      : 'ok'

  return (
    <div className="lpc-meter">
      <div className="lpc-meter-top">
        <span>
          <strong>{cand.before.units}u → {cand.after.units}u</strong>
          {' / '}
          {cand.partTime ? `${PARTTIME_HARD_MAX}u max` : `${cand.after.cap}u`}
        </span>
        <span>
          {cand.before.preps === cand.after.preps
            ? `${cand.after.preps} course${cand.after.preps === 1 ? '' : 's'}`
            : `${cand.before.preps} → ${cand.after.preps} courses`}
        </span>
      </div>
      <div className="lpc-meter-track" aria-hidden="true">
        {curPct > 0 && <div className="lpc-meter-cur" style={{ width: `${curPct.toFixed(1)}%` }} />}
        {addPct > 0 && <div className={`lpc-meter-add ${addTone}`} style={{ width: `${addPct.toFixed(1)}%` }} />}
      </div>
    </div>
  )
}

export default function CourseAssignView({
  sections,
  faculty,
  entries,
  summaryByName,
  specLookup,
  targetPreps,
  outsideCapacity,
  onAssign,
  onUnassign,
  focusSectionId,
}) {
  ensureCourseAssignStyles()

  const rightPaneRef = useRef(null)
  const dragCountersRef = useRef(new Map())

  const groups = useMemo(() => courseGroups(sections, entries), [sections, entries])
  const groupByKey = useMemo(() => new Map(groups.map(g => [g.key, g])), [groups])
  const activeFacultySet = useMemo(() => new Set((faculty || []).map(f => f.name)), [faculty])

  const [initialFocus] = useState(() => {
    const initGroups = courseGroups(sections, entries)
    if (focusSectionId) {
      const grp = initGroups.find(g => g.sections.some(s => s.id === focusSectionId))
      if (grp) return { key: grp.key, sectionId: focusSectionId, filter: 'all', fromMove: true }
    }
    const firstNeeds = initGroups.find(g => !g.isMinor && g.assignedCount < g.sections.length)
      || initGroups.find(g => !g.isMinor)
      || initGroups[0]
    if (!firstNeeds) return null
    const firstSec = firstNeeds.sections.find(s => !entries?.[s.id]?.faculty) || firstNeeds.sections[0]
    return { key: firstNeeds.key, sectionId: firstSec?.id || null, filter: 'needs', fromMove: false }
  })

  const [courseSearch, setCourseSearch] = useState('')
  const [courseFilter, setCourseFilter] = useState(() => initialFocus?.filter || 'needs') // 'needs' | 'all'
  const [selectedKey, setSelectedKey] = useState(() => initialFocus?.key || null)
  const [activeSecId, setActiveSecId] = useState(() => initialFocus?.sectionId || null)
  const [facultySearch, setFacultySearch] = useState('')
  const [facultyFilter, setFacultyFilter] = useState('all') // 'all' | 'specialists' | 'room' | 'fulltime' | 'parttime'
  const [draggingId, setDraggingId] = useState(null)
  const [dragOverName, setDragOverName] = useState(null)

  useEffect(() => {
    if (!initialFocus?.fromMove) return
    if (typeof window !== 'undefined' && window.innerWidth < 820) {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      requestAnimationFrame(() => {
        rightPaneRef.current?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
      })
    }
  }, [initialFocus])

  const majorAll = useMemo(() => groups.filter(g => !g.isMinor), [groups])
  const needsMajorCount = useMemo(
    () => majorAll.filter(g => {
      const hasArchived = g.sections.some(s => {
        const f = entries?.[s.id]?.faculty
        return f && f !== 'TBA' && !activeFacultySet.has(f)
      })
      return g.assignedCount < g.sections.length || hasArchived
    }).length,
    [majorAll, entries, activeFacultySet],
  )

  const q = courseSearch.trim().toLowerCase()
  const { majorGroups, minorGroups } = useMemo(() => {
    const matches = (g) => {
      const hasArchived = g.sections.some(s => {
        const f = entries?.[s.id]?.faculty
        return f && f !== 'TBA' && !activeFacultySet.has(f)
      })
      if (courseFilter === 'needs' && g.assignedCount >= g.sections.length && !hasArchived && g.key !== selectedKey) {
        return false
      }
      if (!q) return true
      if (g.title.toLowerCase().includes(q)) return true
      if (g.codes.some(c => c.toLowerCase().includes(q))) return true
      if (g.sections.some(s => s.program.toLowerCase().includes(q))) return true
      return false
    }
    return {
      majorGroups: groups.filter(g => !g.isMinor && matches(g)),
      minorGroups: groups.filter(g => g.isMinor && matches(g)),
    }
  }, [groups, courseFilter, q, selectedKey, entries, activeFacultySet])

  const selectedGroup = (selectedKey && groupByKey.get(selectedKey)) || majorGroups[0] || majorAll[0] || null

  // Resolve the single active section inside selectedGroup
  const activeSection = useMemo(() => {
    if (!selectedGroup) return null
    if (activeSecId) {
      const found = selectedGroup.sections.find(s => s.id === activeSecId)
      if (found) return found
    }
    return selectedGroup.sections.find(s => !entries?.[s.id]?.faculty) || selectedGroup.sections[0] || null
  }, [selectedGroup, activeSecId, entries])

  const activeCurrentFac = activeSection ? entries?.[activeSection.id]?.faculty || null : null

  const ranked = useMemo(() => {
    if (!activeSection) return []
    return rankCandidates({
      sections: [activeSection],
      faculty,
      entries,
      summaryByName,
      specLookup,
      targetPreps,
      outsideCapacity,
    })
  }, [activeSection, faculty, entries, summaryByName, specLookup, targetPreps, outsideCapacity])

  const availCandidates = useMemo(() => ranked.filter(c => !c.blocked), [ranked])
  const blockedCandidates = useMemo(() => ranked.filter(c => c.blocked), [ranked])
  const bestMatchName = useMemo(() => {
    const top = availCandidates[0]
    return top && top.score >= 60 ? top.name : null
  }, [availCandidates])

  const facQuery = facultySearch.trim().toLowerCase()
  const filteredAvail = useMemo(() => {
    return availCandidates.filter(c => {
      if (facultyFilter === 'specialists' && !c.isSpec) return false
      if (facultyFilter === 'room' && c.after.excess > 1e-6) return false
      if (facultyFilter === 'fulltime' && c.partTime) return false
      if (facultyFilter === 'parttime' && !c.partTime) return false
      if (facQuery && !c.name.toLowerCase().includes(facQuery)) return false
      return true
    })
  }, [availCandidates, facultyFilter, facQuery])

  const specAvailCount = useMemo(() => availCandidates.filter(c => c.isSpec).length, [availCandidates])

  const nextNeedingGroup = useMemo(() => {
    if (!selectedGroup) return null
    return majorAll.find(g => g.key !== selectedGroup.key && g.assignedCount < g.sections.length) || null
  }, [majorAll, selectedGroup])

  const selectCourse = (grp) => {
    setSelectedKey(grp.key)
    const firstOpen = grp.sections.find(s => !entries?.[s.id]?.faculty) || grp.sections[0]
    setActiveSecId(firstOpen?.id || null)
  }

  const handleAssignOne = (secId, facName) => {
    if (!secId || !facName) return
    onAssign([secId], facName)
    if (selectedGroup) {
      const nextOpen = selectedGroup.sections.find(
        s => s.id !== secId && !entries?.[s.id]?.faculty,
      )
      if (nextOpen) {
        setActiveSecId(nextOpen.id)
      }
    }
  }

  const onDragStartSec = (e, secId) => {
    setDraggingId(secId)
    setActiveSecId(secId)
    e.dataTransfer.setData('text/plain', serializeDragSections([secId]))
    e.dataTransfer.effectAllowed = 'move'
  }

  const onDragEndSec = () => {
    setDraggingId(null)
    dragCountersRef.current.clear()
    setDragOverName(null)
  }

  const handleRowDragEnter = (e, cand) => {
    if (cand.blocked) return
    e.preventDefault()
    const map = dragCountersRef.current
    map.set(cand.name, (map.get(cand.name) || 0) + 1)
    setDragOverName(cand.name)
  }

  const handleRowDragOver = (e, cand) => {
    if (cand.blocked) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  const handleRowDragLeave = (cand) => {
    const map = dragCountersRef.current
    const next = (map.get(cand.name) || 1) - 1
    if (next <= 0) {
      map.delete(cand.name)
      setDragOverName(prev => (prev === cand.name ? null : prev))
    } else {
      map.set(cand.name, next)
    }
  }

  const handleRowDrop = (e, cand) => {
    dragCountersRef.current.delete(cand.name)
    setDragOverName(null)
    if (cand.blocked) return
    e.preventDefault()
    const ids = parseDragSections(e.dataTransfer)
    if (ids.length > 0) {
      handleAssignOne(ids[0], cand.name)
    }
    setDraggingId(null)
  }

  const courseDone = selectedGroup && selectedGroup.assignedCount >= selectedGroup.sections.length
  const unitHours = selectedGroup?.sections?.[0]?.hours ?? 0

  return (
    <div className="lpc-split">
      {/* LEFT PANE: Clean scannable course list */}
      <aside className="lpc-left" aria-label="Courses">
        <div className="lpc-left-top">
          <input
            type="search"
            className="lpc-search"
            value={courseSearch}
            onChange={e => setCourseSearch(e.target.value)}
            placeholder="Search course or code…"
            aria-label="Search courses"
          />
          <div className="lpc-filter-row" role="group" aria-label="Filter courses">
            <button
              type="button"
              className={`lpc-filter-btn${courseFilter === 'needs' ? ' active' : ''}`}
              onClick={() => setCourseFilter('needs')}
            >
              Needs faculty ({needsMajorCount})
            </button>
            <button
              type="button"
              className={`lpc-filter-btn${courseFilter === 'all' ? ' active' : ''}`}
              onClick={() => setCourseFilter('all')}
            >
              All ({majorAll.length})
            </button>
          </div>
        </div>

        <div className="lpc-course-list">
          {majorGroups.length === 0 ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 12, color: 'var(--muted)' }}>
              {courseFilter === 'needs' && needsMajorCount === 0
                ? 'All major courses are assigned!'
                : 'No matching courses.'}
            </div>
          ) : (
            majorGroups.map(grp => {
              const isSelected = selectedGroup?.key === grp.key
              const archivedCount = grp.sections.filter(s => {
                const f = entries?.[s.id]?.faculty
                return f && f !== 'TBA' && !activeFacultySet.has(f)
              }).length
              const isDone = grp.assignedCount >= grp.sections.length && archivedCount === 0
              const hrs = grp.sections[0]?.hours ?? 0
              return (
                <button
                  key={grp.key}
                  type="button"
                  className={`lpc-course-item${isSelected ? ' active' : ''}`}
                  onClick={() => selectCourse(grp)}
                >
                  <div className="lpc-course-info">
                    <div className="lpc-course-title">{grp.title}</div>
                    <div className="lpc-course-sub">
                      {grp.codes.slice(0, 2).join(' / ')}{grp.codes.length > 2 ? ` +${grp.codes.length - 2}` : ''} · {hrs}u
                    </div>
                  </div>
                  <span
                    className={`lpc-count-badge ${archivedCount > 0 ? 'archived' : isDone ? 'done' : 'needs'}`}
                    title={archivedCount > 0 ? `${archivedCount} section(s) assigned to archived faculty` : undefined}
                  >
                    {archivedCount > 0
                      ? `⚠ ${archivedCount} archived`
                      : isDone
                        ? `✓ ${grp.sections.length}`
                        : `${grp.assignedCount}/${grp.sections.length}`}
                  </span>
                </button>
              )
            })
          )}

          {minorGroups.length > 0 && (
            <details className="lpc-minor-details">
              <summary>Minor / Other-Dept ({minorGroups.length})</summary>
              {minorGroups.map(grp => {
                const isSelected = selectedGroup?.key === grp.key
                return (
                  <button
                    key={grp.key}
                    type="button"
                    className={`lpc-course-item${isSelected ? ' active' : ''}`}
                    onClick={() => selectCourse(grp)}
                  >
                    <div className="lpc-course-info">
                      <div className="lpc-course-title">{grp.title}</div>
                      <div className="lpc-course-sub">{grp.codes.join(' / ')}</div>
                    </div>
                    <span className="lpc-count-badge">
                      {grp.assignedCount}/{grp.sections.length}
                    </span>
                  </button>
                )
              })}
            </details>
          )}
        </div>
      </aside>

      {/* RIGHT PANE: Section strip + clean ranked faculty list */}
      <section className="lpc-right" ref={rightPaneRef} aria-label="Assign faculty">
        {!selectedGroup ? (
          <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
            Select a course on the left to assign faculty.
          </div>
        ) : (
          <>
            <div className="lpc-course-head">
              <div className="lpc-course-head-top">
                <div>
                  <h2 className="lpc-active-title">{selectedGroup.title}</h2>
                  <div className="lpc-active-meta">
                    {selectedGroup.codes.join(' / ')} · {unitHours}u per section · {selectedGroup.assignedCount} of {selectedGroup.sections.length} assigned
                  </div>
                </div>
                {courseDone && nextNeedingGroup && (
                  <button
                    type="button"
                    className="lp-btn primary"
                    onClick={() => selectCourse(nextNeedingGroup)}
                  >
                    Next unassigned course →
                  </button>
                )}
              </div>

              <div className="lpc-sec-strip" role="group" aria-label="Course sections">
                {selectedGroup.sections.map(sec => {
                  const fac = entries?.[sec.id]?.faculty
                  const isArchivedFac = Boolean(fac && fac !== 'TBA' && !activeFacultySet.has(fac))
                  const isActive = activeSection?.id === sec.id
                  const isDragging = draggingId === sec.id
                  return (
                    <div
                      key={sec.id}
                      role="button"
                      tabIndex={0}
                      draggable
                      onDragStart={e => onDragStartSec(e, sec.id)}
                      onDragEnd={onDragEndSec}
                      onClick={() => setActiveSecId(sec.id)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setActiveSecId(sec.id)
                        }
                      }}
                      className={`lpc-sec-pill${isActive ? ' active' : ''}${fac ? ' assigned' : ''}${isArchivedFac ? ' archived-fac' : ''}${isDragging ? ' dragging' : ''}`}
                      title={isArchivedFac
                        ? `Assigned to archived faculty (${fac}) — click to reassign to an active instructor`
                        : fac
                          ? `Assigned to ${fac} — click to reassign or drag to another instructor`
                          : 'Click to select or drag onto an instructor'}
                    >
                      {isActive && !fac && <span className="lpc-sec-dot" aria-hidden="true" />}
                      <span>{sec.program} {sec.block}</span>
                      {fac && (
                        <>
                          <span className="lpc-sec-fac" style={isArchivedFac ? { color: '#dc2626' } : undefined}>
                            {isArchivedFac ? `· ⚠ ${surnameOf(fac)} (archived)` : `· ${surnameOf(fac)}`}
                          </span>
                          <button
                            type="button"
                            className="lpc-sec-x"
                            aria-label={`Unassign ${sec.program} ${sec.block}`}
                            onClick={e => {
                              e.stopPropagation()
                              onUnassign(sec.id)
                              setActiveSecId(sec.id)
                            }}
                          >
                            ×
                          </button>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            <div className="lpc-fac-toolbar">
              <div className="lpc-fac-toolbar-left">
                <input
                  type="search"
                  className="lpc-fac-search"
                  value={facultySearch}
                  onChange={e => setFacultySearch(e.target.value)}
                  placeholder="Search faculty…"
                  aria-label="Search faculty"
                />
                <div className="lp-chip-group" role="group" aria-label="Filter ranked faculty">
                  {[
                    ['all', `All (${availCandidates.length})`],
                    ['specialists', `Specialists (${specAvailCount})`],
                    ['room', 'Fits regular load'],
                    ['fulltime', 'Full-Time'],
                    ['parttime', 'Part-Time'],
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`lp-chip${facultyFilter === key ? ' active' : ''}`}
                      onClick={() => setFacultyFilter(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <ReadinessInfoBadge
                title="Why is someone Best Match?"
                label="How faculty ranking works"
                chipText="Why Best Match?"
                items={[
                  { label: 'Specialization & Priority', text: 'Listed specialists for this course rank first, weighted by their ★1–★5 rating and Priority flag.' },
                  { label: 'Same-course bonus', text: 'Instructors already teaching another section of this course rank higher so they avoid adding a new course prep.' },
                  { label: 'Prep-tier & load room', text: 'Staying within the target course count and regular unit cap (minus deload) ranks higher; triggering a cap drop or outside-window hours lowers rank.' },
                  { label: 'Hard limits', text: 'Part-time faculty exceeding their cap + buffer or full-time faculty exceeding weekly outside-window capacity are placed in Not available.' },
                ]}
                note="Each row shows the exact reasons and the before → after unit load for the selected section."
              />
            </div>

            <div className="lpc-fac-scroll">
              {courseDone && (
                <div className="lpc-done-banner">
                  <span>All {selectedGroup.sections.length} sections of {selectedGroup.title} are assigned. Click any section above to reassign it.</span>
                  {nextNeedingGroup && (
                    <button
                      type="button"
                      className="lp-btn primary"
                      onClick={() => selectCourse(nextNeedingGroup)}
                    >
                      Next: {nextNeedingGroup.title} →
                    </button>
                  )}
                </div>
              )}

              {activeSection && (
                <div className="lpc-list-caption">
                  <span>
                    {activeCurrentFac ? (
                      !activeFacultySet.has(activeCurrentFac) ? (
                        <span style={{ color: '#b91c1c' }}>
                          Reassigning <strong>{activeSection.program} {activeSection.block} ({activeSection.hours}u)</strong> · currently {activeCurrentFac} (archived — pick an active instructor)
                        </span>
                      ) : (
                        <>Reassigning <strong>{activeSection.program} {activeSection.block} ({activeSection.hours}u)</strong> · currently {activeCurrentFac}</>
                      )
                    ) : (
                      <>Assigning <strong>{activeSection.program} {activeSection.block} ({activeSection.hours}u)</strong> — ranked by specialization &amp; available load</>
                    )}
                  </span>
                  <span>Showing {filteredAvail.length} of {availCandidates.length} available</span>
                </div>
              )}

              {filteredAvail.length === 0 ? (
                <div style={{ flexShrink: 0, padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10 }}>
                  {availCandidates.length === 0
                    ? (selectedGroup.isMinor
                      ? 'Minor / other-department course — no department specialist listed (remains TBA).'
                      : 'No available faculty without exceeding hard limits.')
                    : 'No faculty match your current search or filter.'}
                </div>
              ) : (
                <div className="lpc-fac-table">
                  {filteredAvail.map(cand => {
                    const isCurrent = activeCurrentFac === cand.name
                    const isTop = cand.name === bestMatchName && !isCurrent
                    const summary = summarizeReasons(cand)
                    const isDropTarget = dragOverName === cand.name

                    return (
                      <div
                        key={cand.name}
                        className={`lpc-fac-row${isDropTarget ? ' drop-hover' : ''}${isCurrent ? ' is-current' : ''}`}
                        onDragEnter={e => handleRowDragEnter(e, cand)}
                        onDragOver={e => handleRowDragOver(e, cand)}
                        onDragLeave={() => handleRowDragLeave(cand)}
                        onDrop={e => handleRowDrop(e, cand)}
                      >
                        <div className="lpc-fac-id">
                          <div className="lpc-fac-name-line">
                            <span className="lpc-fac-name">{cand.name}</span>
                            {isTop && <span className="lpc-badge top">Best match</span>}
                            {cand.isSpec && <span className="lpc-badge star">★{cand.rating}</span>}
                            {cand.partTime && <span className="lpc-badge">PT</span>}
                          </div>
                          <div className={`lpc-fac-reason${summary.tone !== 'normal' ? ` ${summary.tone}` : ''}`}>
                            {summary.text}
                          </div>
                        </div>

                        <CompactPreviewBar cand={cand} />

                        <div className="lpc-row-action">
                          {isCurrent ? (
                            <span className="lpc-badge star" style={{ padding: '4px 9px', fontSize: 11.5 }}>
                              Assigned ✓
                            </span>
                          ) : (
                            <button
                              type="button"
                              className={`lp-btn${isTop ? ' primary' : ' soft'}`}
                              onClick={() => handleAssignOne(activeSection.id, cand.name)}
                            >
                              Assign
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              {blockedCandidates.length > 0 && (
                <details className="lpc-blocked-details">
                  <summary>Not available ({blockedCandidates.length}) — would exceed limit</summary>
                  {blockedCandidates.map(cand => (
                    <div key={cand.name} className="lpc-blocked-row">
                      <strong style={{ color: 'var(--ink)' }}>{cand.name}</strong>
                      <span style={{ color: '#b91c1c' }}>{cand.blockReason}</span>
                    </div>
                  ))}
                </details>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
