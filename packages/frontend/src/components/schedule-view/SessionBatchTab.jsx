import { useState } from 'react'
import { useIsMobile } from '../../hooks/useIsMobile'
import { minutesToTimeLabel, getEventId } from './svHelpers'
import { TV } from './svPrimitives'
import { DeptBadge, FacultyInfoButton } from './FacultyInfoModal'
import {
  Ic, FAC_SORTS, FAC_FILTER_DEFAULTS,
  SM_AMBER_TEXT, SM_WARN_TEXT, SM_WARN_ICON, SM_AMBER_BORDER, SM_WARN_BORDER,
  SmLoadNotes, FilterToggle,
} from './sessionModalHelpers'

export default function SessionBatchTab({
  event,
  evId,
  merged,
  readOnly,
  onClose,
  sectionLabel,
  siblingEvents,
  allFacNames,
  rankedFaculty,
  visibleFaculty,
  isFacFiltered,
  activeFilterCount,
  facQuery,
  setFacQuery,
  facSort,
  setFacSort,
  facFilters,
  setFacFilters,
  facFilterOpen,
  setFacFilterOpen,
  clearFacFilters,
  toggleFacFilter,
  batchFaculty,
  setBatchFaculty,
  batchSaving,
  batchError,
  setBatchError,
  batchResults,
  setBatchResults,
  handleBatchSave,
  batchConflictMap,
  batchConflictCount,
  batchFacultyStatusMap,
  facultyPrefMap,
  selectedPref,
  batchPrefCount,
  facultyUnitMap,
  facultySpecMap,
  facultyByName,
  homeDept = 'CCS',
  selectedLoadMsgs,
  setInfoFac,
}) {
  const isMobile = useIsMobile(767)
  const [mobilePane, setMobilePane] = useState('faculty')

  return (
    <>
      {isMobile && (
        <div className="sm-mobile-pane-bar" role="tablist" aria-label="Assign all sections">
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'faculty'}
            className={`sm-mobile-pane-btn${mobilePane === 'faculty' ? ' active' : ''}`}
            onClick={() => setMobilePane('faculty')}
          >
            <Ic.User size={11} /> Select Faculty
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'sessions'}
            className={`sm-mobile-pane-btn${mobilePane === 'sessions' ? ' active' : ''}`}
            onClick={() => setMobilePane('sessions')}
          >
            <Ic.Clock size={11} /> Sessions ({siblingEvents.length})
            {batchFaculty && (batchConflictCount > 0 || batchPrefCount > 0) && (
              <span style={{
                fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 99,
                background: batchConflictCount > 0 ? 'rgba(239,68,68,0.14)' : 'rgba(245,158,11,0.16)',
                color: batchConflictCount > 0 ? '#EF4444' : '#D97706',
              }}>
                {batchConflictCount > 0 ? `${batchConflictCount}!` : `${batchPrefCount}`}
              </span>
            )}
          </button>
        </div>
      )}

      <div className="sm-batch-grid">

        {/* ── LEFT COLUMN: Faculty picker ── */}
        {(!isMobile || mobilePane === 'faculty') && (
        <div className="sm-batch-col" style={{ borderRight:`1px solid ${TV.border}` }}>

          {/* Pinned header */}
          <div className="sm-batch-col-header">
            <p className="sm-field-label" style={{ marginBottom:0 }}>
              <Ic.User size={10} color={TV.muted} /> Select Faculty
              <span style={{ fontWeight:500, fontSize:10, color:TV.muted, textTransform:'none', letterSpacing:0, marginLeft:4 }}>
                · {siblingEvents.length} session{siblingEvents.length !== 1 ? 's' : ''}
              </span>
              {isFacFiltered && (
                <span style={{ marginLeft:'auto', fontWeight:600, fontSize:10, color:TV.muted, textTransform:'none', letterSpacing:0 }}>
                  {visibleFaculty.length} of {rankedFaculty.length}
                </span>
              )}
            </p>

            {/* ── Search · Sort · Filter ── */}
            <div className="sm-batch-toolbar">
              <div className="sm-fac-search">
                <span className="sm-s-ico"><Ic.Search size={12} color={TV.muted} /></span>
                <input
                  type="text" value={facQuery} placeholder="Search faculty…"
                  onChange={e => setFacQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape' && facQuery) { e.stopPropagation(); setFacQuery('') } }}
                />
                {facQuery && <button type="button" className="sm-s-clear" onClick={() => setFacQuery('')} title="Clear search">×</button>}
              </div>

              <select className="sm-select sm-select-sm" value={facSort} onChange={e => setFacSort(e.target.value)} title="Sort faculty">
                {FAC_SORTS.map(o => <option key={o.key} value={o.key}>Sort: {o.label}</option>)}
              </select>

              <button
                type="button"
                className={`sm-tool-btn${activeFilterCount > 0 || facFilterOpen ? ' on' : ''}`}
                onClick={() => setFacFilterOpen(o => !o)}
              >
                <Ic.Filter size={11} /> Filter
                {activeFilterCount > 0 && <span className="sm-count">{activeFilterCount}</span>}
              </button>

              {facFilterOpen && (
                <>
                  <div onClick={() => setFacFilterOpen(false)} style={{ position:'fixed', inset:0, zIndex:29 }} />
                  <div className="sm-pop">
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                      <span style={{ fontSize:10, fontWeight:700, color:TV.muted, textTransform:'uppercase', letterSpacing:'.8px' }}>Filter faculty</span>
                      {activeFilterCount > 0 && (
                        <button type="button" className="sm-view-link" onClick={() => setFacFilters(FAC_FILTER_DEFAULTS)}>Reset</button>
                      )}
                    </div>
                    <div className="sm-seg" style={{ marginBottom:6 }}>
                      {[['all','All'],['full-time','Full-time'],['part-time','Part-time']].map(([k, l]) => (
                        <button key={k} type="button" className={facFilters.status === k ? 'on' : ''}
                          onClick={() => setFacFilters(f => ({ ...f, status:k }))}>{l}</button>
                      ))}
                    </div>
                    <FilterToggle checked={facFilters.available} onChange={() => toggleFacFilter('available')} label="No schedule overlaps" />
                    <FilterToggle checked={facFilters.withinCap} onChange={() => toggleFacFilter('withinCap')} label="Within load rules" />
                    <FilterToggle checked={facFilters.inPref}    onChange={() => toggleFacFilter('inPref')}    label="Within preferred days / hours" />
                    <FilterToggle checked={facFilters.hasSpec}   onChange={() => toggleFacFilter('hasSpec')}   label={`Specializes in ${event.courseCode}`} />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Scrollable body */}
          <div className="sm-batch-col-body sm-scroll">

            <div style={{ border:`1px solid ${TV.border}`, borderRadius:10, overflow:'hidden', background: 'var(--surface)' }}>

              {/* ── Recommended header (shown when any faculty has a spec match) ── */}
              {(facSort !== 'best' || [...facultySpecMap.keys()].some(k => allFacNames.includes(k))) && (
                <div style={{ display:'flex', alignItems:'center', gap:6, padding:'5px 12px', background:'var(--bg)', borderBottom:`1px solid ${TV.border}` }}>
                  <span style={{ fontSize:9, fontWeight:700, color:TV.muted, textTransform:'uppercase', letterSpacing:'.8px' }}>
                    {facSort === 'best' ? '★ Ranked by specialization & availability' : `Sorted · ${FAC_SORTS.find(o => o.key === facSort)?.label}`}
                  </span>
                  <span style={{ marginLeft:'auto', fontSize:9, color:TV.muted, fontWeight:500 }}>
                    {event.courseCode}
                  </span>
                </div>
              )}

              {/* ── Unassign / TBA row ── */}
              <div
                className="sm-fac-row"
                onClick={() => { setBatchFaculty('TBA'); setBatchResults(null); setBatchError('') }}
                style={{
                  background: !batchFaculty || batchFaculty === 'TBA' ? TV.pale : 'var(--bg)',
                  color:      !batchFaculty || batchFaculty === 'TBA' ? TV.deep  : TV.muted,
                  borderLeft: !batchFaculty || batchFaculty === 'TBA' ? `3px solid ${TV.deep}` : '3px solid transparent',
                  fontSize: 11,
                }}
              >
                <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                  <span style={{ width:14, display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
                    {(!batchFaculty || batchFaculty === 'TBA')
                      ? <Ic.Check size={11} color={TV.deep} />
                      : <span style={{ width:7, height:7, borderRadius:'50%', background:'var(--border)', display:'inline-block' }} />
                    }
                  </span>
                  <span style={{ fontStyle:'italic' }}>Unassigned (TBA)</span>
                </div>
                {(!batchFaculty || batchFaculty === 'TBA') && (
                  <span style={{ fontSize:9, color:TV.muted, fontWeight:600, flexShrink:0 }}>
                    will clear faculty on all sessions
                  </span>
                )}
              </div>

              {(() => {
                const SPEC_LABELS = { 5:'Expert', 4:'Highly Proficient', 3:'Competent', 2:'Developing', 1:'Beginner' }
                const SPEC_COLORS = { 5:'var(--meadow)', 4:'#60A5FA', 3:'var(--meadow)', 2:'#F59E0B', 1:'#EF4444' }

                // Find the first index in the ranked list where conflicts or unit overflow begin
                let dividerAt = -1
                visibleFaculty.forEach((fac, idx) => {
                  if (dividerAt !== -1 || facSort !== 'best') return
                  const conf = batchFacultyStatusMap.get(fac) ?? 0
                  const over = facultyUnitMap.get(fac)?.wouldExceed
                  const pref = (facultyPrefMap.get(fac)?.violations.size ?? 0) > 0
                  if (conf > 0 || over || pref) dividerAt = idx
                })

                if (visibleFaculty.length === 0) return (
                  <div style={{ padding:'18px 12px', textAlign:'center', fontSize:11.5, color:TV.muted }}>
                    No faculty match
                    {facQuery.trim() && <> “<strong style={{ color:TV.text }}>{facQuery.trim()}</strong>”</>}.{' '}
                    <button type="button" className="sm-view-link" onClick={clearFacFilters}>Clear filters</button>
                  </div>
                )

                return visibleFaculty.map((fac, idx) => {
                  const conflictCount  = batchFacultyStatusMap.get(fac) ?? 0
                  const totalSessions  = siblingEvents.length
                  const isSelected     = batchFaculty === fac
                  const isClean        = conflictCount === 0
                  const isFullConflict = conflictCount === totalSessions && totalSessions > 0
                  const isPartial      = conflictCount > 0 && !isFullConflict
                  const facObj         = facultyByName.get(fac)
                  const specRating     = facultySpecMap.get(fac)
                  const unitInfo       = facultyUnitMap.get(fac)
                  const hasUnitInfo    = !!unitInfo
                  const wouldExceed    = unitInfo?.wouldExceed ?? false
                  const hasExcess      = unitInfo?.hasExcess ?? false
                  const prefInfo       = facultyPrefMap.get(fac)
                  const prefCount      = prefInfo?.violations.size ?? 0
                  const hasPref        = prefCount > 0
                  const softIssue      = wouldExceed || hasPref   // amber-level issues

                  // Colour scheme — cleaner, fewer colours
                  let bg, color, bl, dotColor
                  if      (isSelected && isClean && !softIssue)      { bg='var(--meadow-soft)'; color=TV.deep;    bl=`3px solid ${TV.deep}`; dotColor=TV.deep }
                  else if (isSelected && (isPartial || softIssue))   { bg='rgba(245, 158, 11, 0.1)'; color='#F59E0B';  bl='3px solid #f59e0b';    dotColor='#f59e0b' }
                  else if (isSelected)                                  { bg='rgba(239, 68, 68, 0.1)'; color='#FCA5A5';  bl='3px solid #f87171';    dotColor='#ef4444' }
                  else if (isClean && !softIssue)                    { bg='var(--surface)';    color=TV.text;    bl='3px solid transparent'; dotColor='var(--meadow)' }
                  else if (isPartial || softIssue)                   { bg='var(--surface)';    color=TV.text;    bl='3px solid #fbbf24';    dotColor='#f59e0b' }
                  else                                                  { bg='var(--surface)';    color=TV.text;    bl='3px solid #fca5a5';    dotColor='#ef4444' }

                  // Unit bar — show projected only when this row is selected
                  const displayUnits   = hasUnitInfo ? (isSelected ? unitInfo.projectedUnits : unitInfo.usedUnits) : 0
                  const unitBarPct     = hasUnitInfo ? Math.min(100, Math.round((displayUnits / unitInfo.maxUnits) * 100)) : 0
                  const unitBarColor   = (wouldExceed && isSelected) ? '#ef4444' : (hasExcess || unitBarPct > 80) ? '#f59e0b' : 'var(--meadow)'
                  const unitLabelColor = (wouldExceed && isSelected) ? '#EF4444' : (hasExcess || unitBarPct > 80) ? SM_AMBER_TEXT : TV.muted

                  return (
                    <div key={fac}>
                      {/* ── Tier divider: "conflicts/unit issues below" ── */}
                      {idx === dividerAt && (
                        <div style={{ display:'flex', alignItems:'center', gap:6, padding:'4px 12px', background:'var(--bg)', borderTop:`1px solid ${TV.border}`, borderBottom:`1px solid ${TV.border}` }}>
                          <span style={{ fontSize:9, fontWeight:600, color:TV.muted, textTransform:'uppercase', letterSpacing:'.7px' }}>
                            Conflicts, unit or preference issues below
                          </span>
                        </div>
                      )}

                      <div
                        className="sm-fac-row"
                        onClick={() => { setBatchFaculty(fac); setBatchResults(null); setBatchError('') }}
                        style={{
                          background:bg, color, borderLeft:bl, fontSize:11.5,
                          fontWeight: isSelected ? 700 : 400,
                          flexDirection:'column', gap:5, alignItems:'stretch',
                        }}
                      >
                        {/* ── Top row: dot · name · status pill only ── */}
                        <div className="sm-fac-top">
                          <span style={{ width:14, display:'inline-flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                            {isSelected
                              ? <Ic.Check size={11} color={color} />
                              : <span style={{ width:8, height:8, borderRadius:'50%', background:dotColor, display:'inline-block', flexShrink:0 }} />
                            }
                          </span>

                          <span style={{ flex:1, minWidth:0, display:'flex', alignItems:'center', gap:7 }}>
                            <span style={{ minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', fontWeight: isSelected ? 700 : 500, fontSize:12 }}>
                              {fac}
                            </span>
                            {facObj && <DeptBadge dept={facObj.Department} home={homeDept} />}
                            {facObj && (
                              <span
                                title={facObj.status === 'part-time' ? 'Part-time' : 'Full-time'}
                                style={{
                                  fontSize:8.5, fontWeight:700, letterSpacing:'.4px', flexShrink:0,
                                  padding:'1px 5px', borderRadius:4, border:'1px solid var(--border)',
                                  color: facObj.status === 'part-time' ? '#EA580C' : TV.muted,
                                  background:'var(--surface)',
                                }}
                              >
                                {facObj.status === 'part-time' ? 'PT' : 'FT'}
                              </span>
                            )}
                            {facObj && <FacultyInfoButton name={fac} onClick={() => setInfoFac(facObj)} />}
                          </span>

                          {/* Single status pill */}
                          {!isSelected && isClean && !softIssue && (
                            <span style={{ fontSize:9, fontWeight:600, color: 'var(--meadow-text)', flexShrink:0 }}>Free · all {totalSessions}</span>
                          )}
                          {!isSelected && isPartial && (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, fontWeight:700, color:'#F59E0B', flexShrink:0 }}>
                              <Ic.Warning size={8} color='#F59E0B' /> {conflictCount}/{totalSessions} conflict
                            </span>
                          )}
                          {!isSelected && isFullConflict && (
                            <span style={{ fontSize:9, fontWeight:700, color:'#EF4444', flexShrink:0 }}>Fully busy</span>
                          )}
                          {!isSelected && !isPartial && !isFullConflict && wouldExceed && (
                            <span style={{ fontSize:9, fontWeight:700, color:'#EF4444', flexShrink:0 }}>Over limit</span>
                          )}
                          {!isSelected && !isPartial && !isFullConflict && !wouldExceed && hasExcess && (
                            <span title="Excess units if assigned" style={{ fontSize:9, fontWeight:700, color:SM_AMBER_TEXT, flexShrink:0 }}>Excess +{unitInfo.excess}</span>
                          )}
                          {isSelected && (conflictCount > 0 || wouldExceed || hasExcess) && (
                            <span style={{ fontSize:9, color: isPartial || wouldExceed || hasExcess ? '#F59E0B' : '#FCA5A5', fontWeight:600, flexShrink:0 }}>
                              {conflictCount > 0 ? `${conflictCount} overlap${conflictCount > 1 ? 's' : ''}` : wouldExceed ? 'Over limit' : `Excess +${unitInfo.excess}`}
                            </span>
                          )}
                          {isSelected && conflictCount === 0 && !wouldExceed && !hasExcess && !hasPref && (
                            <span style={{ fontSize:9, color:TV.deep, flexShrink:0 }}>✓ All clear</span>
                          )}
                          {hasPref && (
                            <span
                              title={`Part-time · prefers ${prefInfo.summary}`}
                              style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:9, fontWeight:700, color:'#EA580C', flexShrink:0 }}
                            >
                              <Ic.Clock size={8} color="#EA580C" /> Off-pref · {prefCount}/{totalSessions}
                            </span>
                          )}
                        </div>

                        {/* ── Bottom row: spec + unit bar ── */}
                        {(hasUnitInfo || specRating) && (
                          <div style={{ display:'flex', alignItems:'center', gap:8, paddingLeft:22 }}>
                            {specRating && (
                              <span style={{ fontSize:9, fontWeight:600, color: SPEC_COLORS[specRating] ?? TV.deep, flexShrink:0, whiteSpace:'nowrap' }}>
                                ★ {SPEC_LABELS[specRating]}
                              </span>
                            )}
                            {hasUnitInfo && (
                              <>
                                <div style={{ flex:1, height:3, borderRadius:99, background:'var(--hover)', overflow:'hidden' }}>
                                  <div style={{ height:'100%', borderRadius:99, width:`${unitBarPct}%`, background:unitBarColor, transition:'width .3s ease' }} />
                                </div>
                                <span style={{ fontSize:9, fontWeight:600, flexShrink:0, color:unitLabelColor, whiteSpace:'nowrap' }}>
                                  {displayUnits}/{unitInfo.maxUnits} units
                                  {isSelected && unitInfo.sessionUnits > 0 && <span style={{ fontWeight:400, opacity:.7 }}> +{unitInfo.sessionUnits}</span>}
                                </span>
                              </>
                            )}
                          </div>
                        )}

                        {/* ── Load notes for the selected faculty ── */}
                        {isSelected && selectedLoadMsgs.map((m, i) => (
                          <div key={i} style={{ display:'flex', alignItems:'flex-start', gap:5, paddingLeft:22, fontSize:9.5, fontWeight:600, color: m.level === 'danger' ? '#EF4444' : SM_WARN_TEXT }}>
                            <span style={{ marginTop:1 }}><Ic.Warning size={9} color={m.level === 'danger' ? '#EF4444' : SM_WARN_ICON} /></span>
                            <span>{m.text}</span>
                          </div>
                        ))}

                        {/* ── Preference window (selected + off-pref) ── */}
                        {isSelected && hasPref && (
                          <div style={{ display:'flex', alignItems:'center', gap:5, paddingLeft:22, fontSize:9.5, fontWeight:600, color:SM_WARN_TEXT }}>
                            <Ic.Clock size={9} color={SM_WARN_ICON} />
                            <span>Part-time · prefers {prefInfo.summary}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })
              })()}
            </div>

          </div>
        </div>
        )}

        {/* ── RIGHT COLUMN: Sessions ── */}
        {(!isMobile || mobilePane === 'sessions') && (
        <div className="sm-batch-col">

          {/* Pinned header: label + conflict summary */}
          <div className="sm-batch-col-header" style={{ display:'flex', flexDirection:'column', gap:10 }}>
            <p className="sm-field-label" style={{ marginBottom:0 }}>
              <Ic.Clock size={10} color={TV.muted} /> Affected Sessions ({siblingEvents.length})
              {(() => {
                const totalUnits = [...facultyUnitMap.values()][0]?.sessionUnits ?? 0
                return totalUnits > 0 ? (
                  <span style={{
                    marginLeft:6, fontWeight:700, fontSize:9, textTransform:'none', letterSpacing:0,
                    background:TV.pale, color:TV.deep, border:`1px solid ${TV.light}`,
                    borderRadius:5, padding:'1px 7px',
                  }}>
                    {totalUnits} units total
                  </span>
                ) : null
              })()}
              {!batchFaculty && (
                <span style={{ fontWeight:500, fontSize:10, color:TV.muted, textTransform:'none', letterSpacing:0, marginLeft:4 }}>
                  — select a faculty to preview
                </span>
              )}
            </p>

            {batchFaculty && batchConflictCount > 0 && !batchResults && (
              <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 11px', background:'rgba(217, 119, 6, 0.05)', border:`1px solid ${SM_AMBER_BORDER}`, borderRadius:8, fontSize:11.5 }}>
                <Ic.Warning size={12} color={SM_WARN_ICON} />
                <span style={{ fontWeight:700, color:SM_WARN_TEXT }}>{batchConflictCount} overlap{batchConflictCount > 1 ? 's' : ''}.</span>
                <span style={{ color:SM_AMBER_TEXT }}>Will force-override on save.</span>
              </div>
            )}
            {batchFaculty && batchConflictCount === 0 && siblingEvents.length > 0 && !batchResults && (
              <div style={{ display:'flex', alignItems:'center', gap:6, padding:'8px 11px', background:'var(--hover)', border:'1px solid var(--meadow-border)', borderRadius:8, fontSize:11.5 }}>
                <Ic.CheckCircle size={12} color="var(--meadow)" />
                <span style={{ fontWeight:700, color: 'var(--meadow-text)' }}>No overlaps.</span>
                <span style={{ color:'var(--meadow-text)', opacity:.85 }}>No double-booking across all {siblingEvents.length} sessions.</span>
              </div>
            )}
            {batchFaculty && batchPrefCount > 0 && !batchResults && (
              <div style={{ display:'flex', alignItems:'flex-start', gap:8, padding:'8px 11px', background:'rgba(234, 88, 12, 0.06)', border:`1px solid ${SM_WARN_BORDER}`, borderRadius:8, fontSize:11.5 }}>
                <span style={{ marginTop:1 }}><Ic.Clock size={12} color={SM_WARN_ICON} /></span>
                <div>
                  <span style={{ fontWeight:700, color:SM_WARN_TEXT }}>
                    Outside preferred availability · {batchPrefCount} of {siblingEvents.length}
                  </span>
                  <div style={{ color:SM_AMBER_TEXT, marginTop:2 }}>
                    Part-time · prefers {selectedPref.summary}. You can still assign.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Scrollable session cards */}
          <div className="sm-batch-col-body sm-scroll">

            {/* Session list */}
            {siblingEvents.length > 0 ? (
              <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                {siblingEvents.map(sib => {
                  const sibId          = getEventId(sib)
                  const isCurrentEvent = sibId === evId
                  const conflicts      = batchFaculty ? (batchConflictMap.get(sibId) ?? []) : []
                  const hasConflict    = conflicts.length > 0
                  const prefViolation  = batchFaculty && selectedPref ? (selectedPref.violations.get(sibId) ?? null) : null
                  const result         = batchResults?.find(r => getEventId(r.sib) === sibId)
                  // Is this sib the partner block (different from the clicked event's block)?
                  const isPartnerBlock = merged && sib.block !== event.block

                  return (
                    <div
                      key={sibId}
                      style={{
                        padding:'11px 14px', borderRadius:10,
                        border:`1px solid ${result?.ok ? 'var(--mint)' : hasConflict ? '#fca5a5' : prefViolation ? SM_WARN_BORDER : TV.border}`,
                        background: result?.ok ? 'var(--hover)' : hasConflict ? 'rgba(220, 38, 38, 0.05)' : prefViolation ? 'rgba(234, 88, 12, 0.06)' : 'var(--surface)',
                        display:'flex', alignItems:'flex-start', gap:12,
                      }}
                    >
                      {/* Status icon */}
                      <div style={{ marginTop:1, flexShrink:0 }}>
                        {result?.ok
                          ? <Ic.CheckCircle size={15} color="var(--meadow)" />
                          : result?.error
                            ? <Ic.AlertCircle size={15} color='#EF4444' />
                            : hasConflict
                              ? <Ic.Warning size={15} color={SM_WARN_ICON} />
                              : prefViolation
                                ? <Ic.Clock size={15} color="#EA580C" />
                                : <Ic.Clock size={15} color={TV.muted} />
                        }
                      </div>

                      {/* Session info */}
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:7, flexWrap:'wrap', marginBottom:3 }}>
                          <span style={{ fontSize:12, fontWeight:700, color:TV.text }}>{sib.day}</span>
                          <span style={{ fontSize:11, color:TV.muted }}>·</span>
                          <span style={{ fontSize:11, color:TV.muted }}>{sib.period}</span>
                          {sib.room && sib.room !== 'TBA' && (
                            <span style={{ display:'inline-flex', alignItems:'center', gap:3, fontSize:10, color:TV.muted, background: 'var(--surface)', border:`1px solid ${TV.border}`, padding:'1px 7px', borderRadius:4 }}>
                              <Ic.MapPin size={8} color={TV.muted} />{sib.room}
                            </span>
                          )}
                          <span style={{ fontSize:10, color:TV.muted, background: 'var(--surface)', border:`1px solid ${TV.border}`, padding:'1px 7px', borderRadius:4 }}>
                            {sib.session}
                          </span>
                          {/* Section tag — always shown, highlighted when partner block */}
                          {sib.program && (
                            <span style={{
                              fontSize:9.5, fontWeight:700,
                              padding:'1px 7px', borderRadius:4,
                              background:'var(--hover)',
                              color:TV.muted,
                              border:`1px solid ${TV.border}`,
                            }}>
                              {sib.program} {sib.year}-{sib.block}
                            </span>
                          )}
                          {isCurrentEvent && (
                            <span style={{ fontSize:9.5, fontWeight:700, color:TV.deep, background:TV.pale, border:`1px solid ${TV.light}`, padding:'1px 7px', borderRadius:4 }}>
                              This session
                            </span>
                          )}
                          {sib.faculty && sib.faculty !== 'TBA' && sib.faculty !== batchFaculty && (
                            <span style={{ fontSize:9.5, fontWeight:600, color:SM_AMBER_TEXT, background:'rgba(245, 158, 11, 0.12)', border:`1px solid ${SM_AMBER_BORDER}`, padding:'1px 7px', borderRadius:4 }}>
                              Currently: {sib.faculty}
                            </span>
                          )}
                        </div>

                        {/* Conflict details */}
                        {hasConflict && !result && (
                          <div style={{ marginTop:4 }}>
                            {conflicts.map((c, i) => (
                              <div key={i} style={{ fontSize:10.5, color:SM_WARN_TEXT, display:'flex', alignItems:'center', gap:5 }}>
                                <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0,opacity:.7}}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                                <span>
                                  Overlaps with <strong>{c.courseCode}</strong> {c.program} {c.year}-{c.block} ({c.period}) — will force-override
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Off-preference details (part-time faculty) */}
                        {prefViolation && !result && (
                          <div style={{ marginTop:4, fontSize:10.5, color:SM_WARN_TEXT, display:'flex', alignItems:'flex-start', gap:5 }}>
                            <span style={{ marginTop:1 }}><Ic.Clock size={10} color={SM_WARN_ICON} /></span>
                            <span>
                              <strong>
                                Outside preferred {prefViolation.dayOff && prefViolation.timeOff ? 'day & hours' : prefViolation.dayOff ? 'day' : 'hours'}
                              </strong>
                              {' '}— {String(prefViolation.day).slice(0, 3)} {minutesToTimeLabel(prefViolation.start)}–{minutesToTimeLabel(prefViolation.end)}, prefers {selectedPref.summary}
                            </span>
                          </div>
                        )}

                        {/* Save result feedback */}
                        {result?.error && (
                          <p style={{ margin:'4px 0 0', fontSize:10.5, color:'#EF4444' }}>{result.error}</p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="sm-empty">
                <p style={{ fontSize:12, color:TV.muted, margin:0 }}>No sessions found for {event.courseCode} · {sectionLabel}.</p>
              </div>
            )}

          </div>
        </div>
        )}
      </div>

      {/* ── Batch tab footer ── */}
      <div className="sm-batch-footer">
        {batchError && (
          <div style={{ display:'flex', alignItems:'center', gap:6, background:'rgba(220, 38, 38, 0.05)', border:'1px solid #fecaca', borderRadius:8, padding:'6px 10px', fontSize:11.5, color:'#EF4444', fontWeight:600, flex:1 }}>
            <Ic.AlertCircle size={12} color='#EF4444' />
            <span style={{ flex:1 }}>{batchError}</span>
            <button onClick={() => setBatchError('')} style={{ background:'none', border:'none', color:'#EF4444', cursor:'pointer', fontSize:16, lineHeight:1, padding:0 }}>×</button>
          </div>
        )}

        {batchPrefCount > 0 && !batchResults && !batchError && (
          <div style={{ display:'flex', alignItems:'center', gap:6, background:'rgba(234, 88, 12, 0.06)', border:`1px solid ${SM_WARN_BORDER}`, borderRadius:8, padding:'6px 10px', fontSize:11.5, flex:1 }}>
            <Ic.Clock size={12} color={SM_WARN_ICON} />
            <span style={{ color:SM_WARN_TEXT, fontWeight:600 }}>
              {batchPrefCount} session{batchPrefCount > 1 ? 's' : ''} outside preferred availability
            </span>
          </div>
        )}

        {selectedLoadMsgs.length > 0 && !batchResults && !batchError && (
          <SmLoadNotes msgs={selectedLoadMsgs} title={`${batchFaculty} · projected load`} />
        )}

        {batchConflictCount > 0 && !batchResults && !batchError && (
          <div style={{ display:'flex', alignItems:'center', gap:6, background:'rgba(217, 119, 6, 0.05)', border:`1px solid ${SM_AMBER_BORDER}`, borderRadius:8, padding:'6px 10px', fontSize:11.5, flex:1 }}>
            <Ic.Warning size={12} color={SM_WARN_ICON} />
            <span style={{ color:SM_WARN_TEXT, fontWeight:600 }}>
              {batchConflictCount} overlap{batchConflictCount > 1 ? 's' : ''} — will force-override on save
            </span>
          </div>
        )}

        <div className="sm-batch-footer-actions">
          {(() => {
            const isTBA      = batchFaculty === 'TBA'
            const hasChoice  = batchFaculty !== '' && batchFaculty != null
            const btnEnabled = hasChoice && !batchSaving && !readOnly
            const bg = !hasChoice || readOnly
              ? 'var(--hover)'
              : isTBA
                ? 'linear-gradient(135deg,#6b7280,#4b5563)'
                : batchConflictCount > 0 || batchPrefCount > 0
                  ? '#F59E0B'
                  : 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))'
            return (
              <button
                className="sm-save-btn"
                onClick={handleBatchSave}
                disabled={!hasChoice || batchSaving || readOnly}
                style={{
                  background: bg, flex:'none',
                  color: !hasChoice || readOnly ? TV.muted : 'var(--surface)',
                  cursor: btnEnabled ? 'pointer' : 'default',
                  opacity: batchSaving ? .7 : 1,
                  boxShadow: btnEnabled ? '0 4px 14px rgba(0,0,0,.3)' : 'none',
                }}
              >
                {batchSaving
                  ? <><Ic.Spin size={13} color="#fff" /> {isTBA ? 'Clearing…' : 'Assigning…'}</>
                  : isTBA
                    ? <><Ic.User size={13} color="#fff" /> Unassign All {siblingEvents.length} Sessions</>
                    : batchConflictCount > 0
                      ? <><Ic.Warning size={13} color="#fff" /> Assign with Overrides ({siblingEvents.length})</>
                      : batchPrefCount > 0
                        ? <><Ic.Clock size={13} color="#fff" /> Assign Anyway ({batchPrefCount} off-preference)</>
                      : <><Ic.Users size={13} color={hasChoice ? 'var(--surface)' : TV.muted} /> Assign to All {siblingEvents.length} Sessions</>
                }
              </button>
            )
          })()}
          <button className="sm-cancel-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </>
  )
}
