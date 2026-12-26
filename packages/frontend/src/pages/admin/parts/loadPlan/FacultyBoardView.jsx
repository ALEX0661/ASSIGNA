import { useMemo, useRef, useState } from 'react'
import { assignmentReason, parseDragSections, prepChipMeta, serializeDragSections } from './loadPlanLogic'
import { SegmentedLoadBar } from './loadPlanUi'

export default function FacultyBoardView({
  summary,
  sections,
  entries,
  specLookup,
  issueFacultySet,
  onAssign,
  onUnassign,
  onTogglePin,
  onMoveRequest,
}) {
  const dragCountersRef = useRef(new Map())
  const [boardFilter, setBoardFilter] = useState('all') // all | issues | locked
  const [boardSearch, setBoardSearch] = useState('')
  const [draggingId, setDraggingId] = useState(null)
  const [dragOverFac, setDragOverFac] = useState(null)

  const secById = useMemo(() => new Map(sections.map(s => [s.id, s])), [sections])
  const q = boardSearch.trim().toLowerCase()

  const filteredFaculty = useMemo(() => {
    return summary.filter(row => {
      if (boardFilter === 'issues' && !issueFacultySet.has(row.name)) return false
      if (boardFilter === 'locked') {
        const hasLocked = row.sections.some(sid => entries?.[sid]?.mode === 'locked')
        if (!hasLocked) return false
      }
      if (!q) return true
      if (row.name.toLowerCase().includes(q)) return true
      return row.sections.some(sid => {
        const s = secById.get(sid)
        return s && (s.courseCode.toLowerCase().includes(q) || s.title.toLowerCase().includes(q) || s.program.toLowerCase().includes(q))
      })
    })
  }, [summary, boardFilter, issueFacultySet, entries, q, secById])

  const onRowDragStart = (e, sid) => {
    setDraggingId(sid)
    e.dataTransfer.setData('text/plain', serializeDragSections([sid]))
    e.dataTransfer.effectAllowed = 'move'
  }

  const onRowDragEnd = () => {
    setDraggingId(null)
    dragCountersRef.current.clear()
    setDragOverFac(null)
  }

  const onCardDragEnter = (e, facName) => {
    e.preventDefault()
    const map = dragCountersRef.current
    map.set(facName, (map.get(facName) || 0) + 1)
    setDragOverFac(facName)
  }

  const onCardDragOver = (e) => {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }

  const onCardDragLeave = (facName) => {
    const map = dragCountersRef.current
    const next = (map.get(facName) || 1) - 1
    if (next <= 0) {
      map.delete(facName)
      setDragOverFac(prev => (prev === facName ? null : prev))
    } else {
      map.set(facName, next)
    }
  }

  const onCardDrop = (e, facName) => {
    e.preventDefault()
    dragCountersRef.current.delete(facName)
    setDragOverFac(null)
    const ids = parseDragSections(e.dataTransfer).filter(id => entries?.[id]?.faculty !== facName)
    if (ids.length > 0) onAssign(ids, facName)
  }

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', background: 'var(--bg)' }}>
      <div
        style={{
          padding: '10px 16px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--surface)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="search"
            value={boardSearch}
            onChange={e => setBoardSearch(e.target.value)}
            placeholder="Search faculty or course…"
            aria-label="Search faculty or course"
            style={{
              width: 220,
              padding: '5px 10px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--ink)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
            }}
          />
          <div className="lp-chip-group" role="group" aria-label="Faculty board filter">
            {[
              ['all', `All (${summary.length})`],
              ['issues', `Issues (${issueFacultySet.size})`],
              ['locked', 'Pinned'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`lp-chip${boardFilter === key ? ' active' : ''}`}
                onClick={() => setBoardFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11, color: 'var(--muted)', flexWrap: 'wrap' }}>
          <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#64748b', marginRight: 4 }} />Deload</span>
          <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: 'var(--meadow)', marginRight: 4 }} />Regular</span>
          <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#f59e0b', marginRight: 4 }} />Inside allow.</span>
          <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: '#dc2626', marginRight: 4 }} />Outside window</span>
        </div>
      </div>

      <div style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '14px 16px 20px' }}>
        {filteredFaculty.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
            No matching faculty members.
          </div>
        ) : (
          <div className="lp-faculty-grid">
            {filteredFaculty.map(row => {
              const prepChip = prepChipMeta(row.prepCount, row.partTime)
              const hasError = row.partTimeExceeded || row.overOutsideCapacity
              const isDrop = dragOverFac === row.name
              const rowSections = row.sections.map(sid => secById.get(sid)).filter(Boolean)

              return (
                <article
                  key={row.name}
                  className={`lp-card${hasError ? ' has-error' : ''}${isDrop ? ' drop-hover' : ''}`}
                  onDragEnter={e => onCardDragEnter(e, row.name)}
                  onDragOver={onCardDragOver}
                  onDragLeave={() => onCardDragLeave(row.name)}
                  onDrop={e => onCardDrop(e, row.name)}
                >
                  <div className="lp-card-head">
                    <div>
                      <div className="lp-fac-name">{row.name}</div>
                      <div className="lp-fac-meta">
                        <span className="lp-tag">{row.partTime ? 'Part-Time' : 'Full-Time'}</span>
                        {row.deload > 0 && <span className="lp-tag">Deload {row.deload}u</span>}
                        {Number(row.priorUnits || 0) > 0 && (
                          <span
                            className="lp-tag"
                            style={{ background: 'rgba(37,99,235,0.10)', borderColor: 'rgba(37,99,235,0.28)', color: '#1d4ed8' }}
                          >
                            {row.priorUnits}u in {(row.priorPrograms || []).join(', ') || 'other prog'}
                          </span>
                        )}
                        <span className={`lp-tag ${prepChip.cls}`}>{prepChip.label}</span>
                      </div>
                    </div>
                    <span className="lp-tag meadow">{row.sectionCount} sec</span>
                  </div>

                  <SegmentedLoadBar row={row} />

                  {rowSections.length > 0 ? (
                    <div className="lp-sec-list">
                      {rowSections.map(sec => {
                        const mode = entries?.[sec.id]?.mode || 'suggested'
                        const isPinned = mode === 'locked'
                        const reason = assignmentReason(row.name, sec, specLookup)

                        return (
                          <div
                            key={sec.id}
                            draggable
                            onDragStart={e => onRowDragStart(e, sec.id)}
                            onDragEnd={onRowDragEnd}
                            className={`lp-sec-row${draggingId === sec.id ? ' dragging' : ''}`}
                          >
                            <span className="lp-grip" aria-hidden="true">⋮⋮</span>
                            <div className="lp-sec-main">
                              <div className="lp-sec-code">
                                <span>{sec.courseCode}</span>
                                <span className="lp-tag">{sec.program} {sec.block}</span>
                                <span className="lp-tag">{sec.hours}u</span>
                                <span className={`lp-tag ${reason.cls}`}>{reason.text}</span>
                              </div>
                              <div className="lp-sec-title">{sec.title}</div>
                            </div>
                            <div className="lp-sec-controls">
                              <button
                                type="button"
                                className={`lp-pin-btn${isPinned ? ' pinned' : ''}`}
                                onClick={() => onTogglePin(sec.id)}
                                title={isPinned ? 'Pinned — click to unpin' : 'Auto-suggested — click to pin'}
                              >
                                {isPinned ? 'Pinned' : 'Pin'}
                              </button>
                              <button
                                type="button"
                                className="lp-move-btn"
                                aria-label={`Move ${sec.courseCode} ${sec.program} ${sec.block} using ranked faculty list`}
                                onClick={() => onMoveRequest(sec.id)}
                              >
                                Move
                              </button>
                              <button
                                type="button"
                                className="lp-x-btn"
                                onClick={() => onUnassign(sec.id)}
                                aria-label={`Release ${sec.courseCode} ${sec.program} ${sec.block}`}
                                title="Unassign section"
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', fontStyle: 'italic' }}>
                      No sections assigned — drop a section here to assign.
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
