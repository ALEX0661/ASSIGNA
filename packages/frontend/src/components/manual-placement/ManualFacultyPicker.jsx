import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  regularCapFor,
} from '../../pages/admin/parts/loadPlan/loadPlanLogic'
import { getWorkloadRules, fmtWindowCompact } from '../../utils/workloadRules'
import { fmtHour12, parsePeriodHours } from './manualPlacementHelpers'

const DAY_ORDER = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function sectionMatchesReq(ev, req) {
  if (!ev || !req) return false
  const evCode = ev.courseCode || ev.baseCourseCode
  return (
    evCode === req.courseCode &&
    ev.program === req.program &&
    String(ev.year || ev.yearLevel || '') === String(req.year || '') &&
    (req.blocks || []).includes(String(ev.block || 'A'))
  )
}

/* Extract the exact day+time slots where the active class is currently set,
 * even when activeCandidate.events is empty (e.g. during a conflict or off-policy slot). */
function extractActiveSlots(activeCandidate) {
  if (!activeCandidate) return []
  const days = Array.isArray(activeCandidate.days) ? activeCandidate.days : []
  const partPeriods = Array.isArray(activeCandidate.partPeriods) ? activeCandidate.partPeriods : null
  const out = []
  for (let i = 0; i < days.length; i++) {
    const day = days[i]
    const period = (partPeriods && partPeriods[i]) || activeCandidate.period || ''
    if (!day || !period) continue
    const { start, end } = parsePeriodHours(period)
    if (end > start) out.push({ day, period, start, end })
  }
  if (out.length === 0 && Array.isArray(activeCandidate.events)) {
    for (const ev of activeCandidate.events) {
      if (!ev?.day || !ev?.period) continue
      const { start, end } = parsePeriodHours(ev.period)
      if (end > start) out.push({ day: ev.day, period: ev.period, start, end })
    }
  }
  return out
}

function formatActiveSlotSummary(activeSlots) {
  if (!activeSlots.length) return ''
  const allSamePeriod = activeSlots.every(s => s.period === activeSlots[0].period)
  if (allSamePeriod) {
    return `${activeSlots.map(s => s.day.slice(0, 3)).join(' + ')} · ${activeSlots[0].period}`
  }
  return activeSlots.map(s => `${s.day.slice(0, 3)} ${s.period}`).join(' · ')
}

function mergeKnownEvents(allLockedEvents, rd) {
  const merged = []
  const seen = new Set()
  const sources = [
    ...(allLockedEvents || []),
    ...(rd?.facultySchedule || []),
    ...(rd?.roomEvents || []),
    ...(rd?.sectionSchedule || []),
  ]
  for (const ev of sources) {
    if (!ev || !ev.day || !ev.period) continue
    const fac = (ev.faculty || '').trim()
    if (!fac || fac.toUpperCase() === 'TBA') continue
    const code = (ev.courseCode || ev.baseCourseCode || '').toUpperCase()
    const key = `${fac}|${code}|${ev.day}|${ev.period}|${ev.program || ''}|${ev.year || ev.yearLevel || ''}|${ev.block || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(ev)
  }
  return merged
}

function findFacultyOverlaps(facName, activeSlots, knownEvents, activeReq) {
  if (!facName || !activeSlots?.length || !knownEvents?.length) return []
  const hits = []
  const seen = new Set()
  for (const slot of activeSlots) {
    for (const ev of knownEvents) {
      if ((ev.faculty || '').trim() !== facName) continue
      if (sectionMatchesReq(ev, activeReq)) continue
      if (ev.day !== slot.day || !ev.period) continue
      const p2 = parsePeriodHours(ev.period)
      if (slot.start < p2.end && p2.start < slot.end) {
        const key = `${ev.courseCode || ''}|${ev.day}|${ev.period}|${ev.program || ''}|${ev.year || ''}|${ev.block || ''}`
        if (seen.has(key)) continue
        seen.add(key)
        hits.push({
          courseCode: ev.courseCode || ev.baseCourseCode || 'Class',
          day: ev.day,
          dayShort: ev.day.slice(0, 3),
          period: ev.period,
          room: ev.room || '',
          section: `${ev.program || ''} ${ev.year || ev.yearLevel || ''}${ev.block || ''}`.trim(),
        })
      }
    }
  }
  return hits
}

function checkPreferredAvailability(faculty, activeSlots) {
  if (!faculty || !activeSlots.length) return { outsidePref: false, reason: '' }
  const prefDays = Array.isArray(faculty.preferredDays) ? faculty.preferredDays : []
  const dayWindows = faculty.preferredDayWindows && typeof faculty.preferredDayWindows === 'object'
    ? faculty.preferredDayWindows
    : {}
  const defStart = faculty.preferredTimeStart != null && faculty.preferredTimeStart !== '' ? Number(faculty.preferredTimeStart) : null
  const defEnd = faculty.preferredTimeEnd != null && faculty.preferredTimeEnd !== '' ? Number(faculty.preferredTimeEnd) : null

  for (const slot of activeSlots) {
    if (prefDays.length > 0 && !prefDays.includes(slot.day)) {
      return { outsidePref: true, reason: `Not available on ${slot.day.slice(0, 3)}` }
    }
    const win = dayWindows[slot.day]
    const wStart = win?.start != null && win.start !== '' ? Number(win.start) : defStart
    const wEnd = win?.end != null && win.end !== '' ? Number(win.end) : defEnd
    if (wStart != null && slot.start < wStart - 1e-6) {
      return { outsidePref: true, reason: `Before preferred ${fmtHour12(wStart)}` }
    }
    if (wEnd != null && slot.end > wEnd + 1e-6) {
      return { outsidePref: true, reason: `Past preferred ${fmtHour12(wEnd)}` }
    }
  }
  return { outsidePref: false, reason: '' }
}

function computeLoadAndSchedules(knownEvents, activeReq) {
  const hoursMap = new Map()
  const prepsMap = new Map()
  const coursesMap = new Map()
  const ownHoursByFac = new Map()
  const eventsByFac = new Map()
  const seenHoursKey = new Set()

  for (const ev of knownEvents || []) {
    const fac = (ev.faculty || '').trim()
    if (!fac || fac.toUpperCase() === 'TBA') continue
    if (!ev.day || !ev.period) continue

    if (!eventsByFac.has(fac)) eventsByFac.set(fac, [])
    eventsByFac.get(fac).push(ev)

    const dedup = `${fac}|${ev.courseCode || ev.baseCourseCode || ''}|${ev.day}|${ev.period}|${ev.room || ''}`
    if (seenHoursKey.has(dedup)) continue
    seenHoursKey.add(dedup)

    const { start, end } = parsePeriodHours(ev.period)
    const dur = Math.max(0, end - start)
    hoursMap.set(fac, Math.round(((hoursMap.get(fac) || 0) + dur) * 10) / 10)
    const prepKey = (ev.title || ev.courseCode || ev.baseCourseCode || '').trim().toLowerCase()
    const codeKey = (ev.courseCode || ev.baseCourseCode || '').toUpperCase()
    if (!prepsMap.has(fac)) prepsMap.set(fac, new Set())
    if (prepKey) prepsMap.get(fac).add(prepKey)
    if (!coursesMap.has(fac)) coursesMap.set(fac, new Set())
    if (codeKey) coursesMap.get(fac).add(codeKey)
    if (sectionMatchesReq(ev, activeReq)) {
      ownHoursByFac.set(fac, Math.round(((ownHoursByFac.get(fac) || 0) + dur) * 10) / 10)
    }
  }

  for (const list of eventsByFac.values()) {
    list.sort((a, b) => {
      const da = DAY_ORDER.indexOf(a.day)
      const db = DAY_ORDER.indexOf(b.day)
      if (da !== db) return (da === -1 ? 99 : da) - (db === -1 ? 99 : db)
      return parsePeriodHours(a.period).start - parsePeriodHours(b.period).start
    })
  }

  return { hoursMap, prepsMap, coursesMap, ownHoursByFac, eventsByFac }
}

function UnitLoadMeter({ cand }) {
  const denom = cand.partTime
    ? Math.max(PARTTIME_HARD_MAX, cand.afterTotalWithDeload, 1)
    : Math.max(cand.afterCap + FULLTIME_ALLOWANCE, cand.afterTotalWithDeload, 1)
  const curPct = Math.min(100, Math.max(0, ((cand.beforeUnits + cand.deload) / denom) * 100))
  const addPct = Math.min(100 - curPct, Math.max(0, (cand.addUnits / denom) * 100))
  const addColor = cand.ptExceeded || cand.afterOutside > 0
    ? '#dc2626'
    : cand.afterExcess > 0
      ? '#f59e0b'
      : 'rgba(22, 163, 74, 0.48)'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
        <span>
          <strong style={{ color: 'var(--ink)' }}>{cand.beforeUnits}u → {cand.afterUnits}u</strong>
          {cand.deload > 0 ? ` (+${cand.deload}u deload)` : ''}
          {' / '}
          {cand.partTime ? `${PARTTIME_HARD_MAX}u PT max` : `${cand.afterCap}u cap`}
        </span>
        <span>
          {cand.beforePreps === cand.afterPreps
            ? `${cand.afterPreps} course${cand.afterPreps === 1 ? '' : 's'}`
            : `${cand.beforePreps} → ${cand.afterPreps} courses`}
        </span>
      </div>
      <div style={{ height: 6, borderRadius: 999, background: 'var(--bg)', border: '1px solid var(--border)', overflow: 'hidden', display: 'flex' }}>
        {curPct > 0 && <div style={{ width: `${curPct.toFixed(1)}%`, height: '100%', background: 'var(--meadow)' }} />}
        {addPct > 0 && <div style={{ width: `${addPct.toFixed(1)}%`, height: '100%', background: addColor }} />}
      </div>
    </div>
  )
}

function FacultyInfoView({
  cand,
  facultyRaw,
  events = [],
  activeReq,
  activeSlots = [],
  isSelected,
  onBack,
  onSelect,
}) {
  const [infoTab, setInfoTab] = useState('schedule') // 'schedule' | 'specs'
  const specs = useMemo(() => {
    const arr = Array.isArray(facultyRaw?.specializations) ? [...facultyRaw.specializations] : []
    arr.sort((a, b) => (Number(b.priority) - Number(a.priority)) || (Number(b.rating || 0) - Number(a.rating || 0)) || String(a.courseCode || '').localeCompare(String(b.courseCode || '')))
    return arr
  }, [facultyRaw])

  const deloading = Array.isArray(facultyRaw?.deloading) ? facultyRaw.deloading : []
  const prefDays = Array.isArray(facultyRaw?.preferredDays) ? facultyRaw.preferredDays : []
  const prefStart = facultyRaw?.preferredTimeStart != null && facultyRaw.preferredTimeStart !== '' ? Number(facultyRaw.preferredTimeStart) : null
  const prefEnd = facultyRaw?.preferredTimeEnd != null && facultyRaw.preferredTimeEnd !== '' ? Number(facultyRaw.preferredTimeEnd) : null

  const codeKey = (activeReq?.courseCode || '').toUpperCase()
  const titleKey = (activeReq?.title || '').toLowerCase()

  const groupedEvents = useMemo(() => {
    const byDay = new Map()
    for (const ev of events) {
      if (!byDay.has(ev.day)) byDay.set(ev.day, [])
      byDay.get(ev.day).push(ev)
    }
    return DAY_ORDER.filter(d => byDay.has(d)).map(d => [d, byDay.get(d)])
  }, [events])

  const doesEventOverlapActive = (ev) => {
    if (sectionMatchesReq(ev, activeReq)) return false
    const p2 = parsePeriodHours(ev.period)
    return activeSlots.some(s => s.day === ev.day && s.start < p2.end && p2.start < s.end)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: '1 1 0', minHeight: 0 }}>
      {/* Sub-header */}
      <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexShrink: 0 }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            padding: '5px 10px',
            borderRadius: 7,
            border: '1px solid var(--border)',
            background: 'var(--surface)',
            color: 'var(--ink)',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          ← Back to list
        </button>
        <button
          type="button"
          onClick={onSelect}
          style={{
            padding: '6px 13px',
            borderRadius: 8,
            border: '1px solid var(--meadow)',
            background: 'var(--meadow)',
            color: '#fff',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            fontFamily: 'inherit',
          }}
        >
          {isSelected ? 'Selected ✓' : 'Assign this faculty'}
        </button>
      </div>

      {/* Scrollable profile body */}
      <div style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', padding: '14px 18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Identity & load summary card */}
        <div style={{ padding: '13px 14px', borderRadius: 11, border: '1px solid var(--border)', background: 'var(--surface)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>{cand.name}</span>
            <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
              {cand.partTime ? 'Part-Time' : 'Full-Time'}
            </span>
            {cand.isSpec && (
              <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: 'rgba(22,163,74,0.12)', color: '#15803d' }}>
                ★{cand.rating}{cand.priority ? ' · Priority' : ''} for {activeReq?.courseCode}
              </span>
            )}
          </div>

          <UnitLoadMeter cand={cand} />

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {cand.notes.map((n, i) => (
              <span
                key={i}
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: n.tone === 'bad' ? 'rgba(220,38,38,0.09)' : n.tone === 'warn' ? 'rgba(245,158,11,0.12)' : 'rgba(22,163,74,0.10)',
                  color: n.tone === 'bad' ? '#dc2626' : n.tone === 'warn' ? '#b45309' : '#15803d',
                }}
              >
                {n.text}
              </span>
            ))}
          </div>

          {(deloading.length > 0 || prefDays.length > 0 || prefStart != null || prefEnd != null) && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 9, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 11.5, color: 'var(--muted)' }}>
              {deloading.length > 0 && (
                <div>
                  <strong style={{ color: 'var(--ink)' }}>Deloading:</strong>{' '}
                  {deloading.map(d => `${d.label} (${d.units}u)`).join(' · ')}
                </div>
              )}
              {(prefDays.length > 0 || prefStart != null || prefEnd != null) && (
                <div>
                  <strong style={{ color: 'var(--ink)' }}>Preferred availability:</strong>{' '}
                  {prefDays.length > 0 ? prefDays.map(d => d.slice(0, 3)).join(', ') : 'Any day'}
                  {prefStart != null || prefEnd != null
                    ? ` · ${prefStart != null ? fmtHour12(prefStart) : '7:00 AM'} – ${prefEnd != null ? fmtHour12(prefEnd) : '9:00 PM'}`
                    : ''}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tab switch: Schedule vs Specializations */}
        <div style={{ display: 'flex', gap: 6, borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
          {[
            ['schedule', `Schedule (${events.length})`],
            ['specs', `Specializations (${specs.length})`],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setInfoTab(k)}
              style={{
                padding: '5px 11px',
                borderRadius: 8,
                border: `1px solid ${infoTab === k ? 'var(--meadow-border)' : 'var(--border)'}`,
                background: infoTab === k ? 'var(--meadow-soft)' : 'var(--surface)',
                color: infoTab === k ? 'var(--meadow-text)' : 'var(--muted)',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                fontFamily: 'inherit',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {infoTab === 'schedule' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {activeSlots.length > 0 && (
              <div style={{
                padding: '8px 11px',
                borderRadius: 9,
                border: `1px dashed ${cand.overlap ? '#dc2626' : 'var(--meadow)'}`,
                background: cand.overlap ? 'rgba(220,38,38,0.06)' : 'var(--meadow-soft)',
                fontSize: 11.5,
                color: cand.overlap ? '#b91c1c' : 'var(--meadow-text)',
                fontWeight: 600,
              }}>
                Current class slot: <strong>{activeReq?.courseCode}</strong> · {formatActiveSlotSummary(activeSlots)}
                {cand.overlap ? ' — overlaps with a class below' : ' — no overlap'}
              </div>
            )}

            {groupedEvents.length === 0 ? (
              <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 12, color: 'var(--muted)', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)' }}>
                No pinned or pre-booked classes yet for this faculty.
              </div>
            ) : (
              groupedEvents.map(([day, list]) => (
                <div key={day} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--muted)' }}>
                    {day}
                  </div>
                  {list.map((ev, i) => {
                    const clashes = doesEventOverlapActive(ev)
                    return (
                      <div
                        key={`${ev.courseCode}-${ev.period}-${i}`}
                        style={{
                          padding: '8px 10px',
                          borderRadius: 9,
                          border: `1px solid ${clashes ? 'rgba(220,38,38,0.45)' : 'var(--border)'}`,
                          background: clashes ? 'rgba(220,38,38,0.06)' : 'var(--bg)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{ev.courseCode || ev.baseCourseCode}{ev.session ? ` · ${ev.session}` : ''}</span>
                            {clashes && (
                              <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#dc2626', color: '#fff' }}>
                                Overlaps current slot
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                            {`${ev.program || ''} ${ev.year || ev.yearLevel || ''}${ev.block || ''}`.trim()}
                            {ev.room ? ` · Room ${ev.room}` : ''}
                          </div>
                        </div>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: clashes ? '#dc2626' : 'var(--ink)', flexShrink: 0 }}>
                          {ev.period}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ))
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {specs.length === 0 ? (
              <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 12, color: 'var(--muted)', background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)' }}>
                No specializations listed for this faculty.
              </div>
            ) : (
              specs.map((sp, i) => {
                const isMatch = (sp.courseCode || '').toUpperCase() === codeKey || (sp.title || '').toLowerCase() === titleKey
                return (
                  <div
                    key={`${sp.courseCode}-${i}`}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 9,
                      border: `1px solid ${isMatch ? 'var(--meadow-border)' : 'var(--border)'}`,
                      background: isMatch ? 'var(--meadow-soft)' : 'var(--bg)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{sp.courseCode || sp.title}</span>
                        {isMatch && (
                          <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'var(--meadow)', color: '#fff' }}>
                            Current course
                          </span>
                        )}
                        {sp.priority && (
                          <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'rgba(245,158,11,0.16)', color: '#b45309' }}>
                            Priority
                          </span>
                        )}
                      </div>
                      {sp.title && sp.courseCode && (
                        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 1 }}>{sp.title}</div>
                      )}
                    </div>
                    <span style={{ fontSize: 11.5, fontWeight: 800, color: '#15803d', flexShrink: 0 }}>
                      ★{sp.rating || 1}
                    </span>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default function ManualFacultyPicker({
  activeReq,
  siblingReqs = [],
  facultyList = [],
  specLookup,
  selectedFaculty = '',
  loadPlanFaculty = '',
  allLockedEvents = [],
  rd = null,
  activeCandidate = null,
  onChangeFaculty,
}) {
  const [open, setOpen] = useState(false)
  const [inspectName, setInspectName] = useState(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all') // 'all' | 'specialists' | 'free' | 'fulltime' | 'parttime'

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (inspectName) setInspectName(null)
        else setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, inspectName])

  const siblingCount = siblingReqs.length || 1
  const sectionTotalUnits = useMemo(() => {
    if (siblingReqs.length > 0) {
      return Math.round(siblingReqs.reduce((acc, { r }) => acc + Number(r.units || 0), 0) * 10) / 10
    }
    return Number(activeReq?.units || 0)
  }, [siblingReqs, activeReq])

  const activeSlots = useMemo(() => extractActiveSlots(activeCandidate), [activeCandidate])
  const slotSummary = useMemo(() => formatActiveSlotSummary(activeSlots), [activeSlots])
  const wl = useMemo(() => getWorkloadRules(rd?.policy), [rd?.policy])
  const winCompact = fmtWindowCompact(wl.regularStart, wl.regularEnd)
  const isSlotOutsideRegular = useMemo(
    () => activeSlots.length > 0 && activeSlots.every(s => s.end <= wl.regularStart + 1e-6 || s.start >= wl.regularEnd - 1e-6),
    [activeSlots, wl.regularStart, wl.regularEnd],
  )

  const knownEvents = useMemo(
    () => mergeKnownEvents(allLockedEvents, rd),
    [allLockedEvents, rd],
  )

  const { hoursMap, prepsMap, coursesMap, ownHoursByFac, eventsByFac } = useMemo(
    () => computeLoadAndSchedules(knownEvents, activeReq),
    [knownEvents, activeReq],
  )

  const facultyByName = useMemo(() => {
    const m = new Map()
    for (const f of facultyList || []) m.set(f.name, f)
    return m
  }, [facultyList])

  const codeKey = (activeReq?.courseCode || '').toUpperCase()
  const titleKey = (activeReq?.title || '').toLowerCase()

  const activeOverlap = useMemo(() => {
    const hits = findFacultyOverlaps(selectedFaculty, activeSlots, knownEvents, activeReq)
    return hits[0] || null
  }, [selectedFaculty, activeSlots, knownEvents, activeReq])

  const rankedFaculty = useMemo(() => {
    const list = (facultyList || []).map(f => {
      const name = f.name
      const partTime = Boolean(f.partTime)
      const deload = Number(f.deload || 0)
      const spMeta = specLookup?.get(name)?.get(codeKey) || specLookup?.get(name)?.get(titleKey)
      const isSpec = Boolean(spMeta)
      const rating = isSpec ? Number(spMeta.rating || 1) : 0
      const priority = isSpec && Boolean(spMeta.priority)
      const overlaps = findFacultyOverlaps(name, activeSlots, knownEvents, activeReq)
      const overlap = overlaps[0] || null
      const prefCheck = partTime ? checkPreferredAvailability(f, activeSlots) : { outsidePref: false, reason: '' }

      const beforeUnits = hoursMap.get(name) || 0
      const alreadyOwn = ownHoursByFac.get(name) || 0
      const addUnits = Math.max(0, Math.round((sectionTotalUnits - alreadyOwn) * 10) / 10)
      const afterUnits = Math.round((beforeUnits + addUnits) * 10) / 10
      const beforePrepsSet = prepsMap.get(name) || new Set()
      const beforePreps = beforePrepsSet.size
      const alreadyTeachesTitle = beforePrepsSet.has(titleKey) || (coursesMap.get(name)?.has(codeKey) || false)
      const afterPreps = alreadyTeachesTitle ? Math.max(1, beforePreps) : beforePreps + 1
      const beforeCap = regularCapFor(partTime, beforePreps, wl)
      const afterCap = regularCapFor(partTime, afterPreps, wl)
      const afterRegularRoom = Math.max(0, Math.round((afterCap - deload) * 10) / 10)
      const afterExcess = Math.max(0, Math.round((afterUnits - afterRegularRoom) * 10) / 10)
      const afterOutside = partTime ? 0 : Math.max(0, Math.round((afterExcess - wl.fullTimeInsideExcess) * 10) / 10)
      const afterTotalWithDeload = Math.round((afterUnits + deload) * 10) / 10
      const ptExceeded = partTime && afterTotalWithDeload > wl.partTimeHardMax + 1e-6
      const isLoadPlan = Boolean(loadPlanFaculty && loadPlanFaculty === name)

      let score = 0
      if (overlap) score -= 600
      if (ptExceeded) score -= 450
      if (prefCheck.outsidePref) score -= 120
      if (isLoadPlan) score += 35
      if (isSpec) score += 40 + rating * 10
      if (priority) score += 20
      if (alreadyTeachesTitle) score += 25
      if (afterCap < beforeCap) score -= 18
      if (afterOutside > 0) {
        score -= isSlotOutsideRegular ? afterOutside * 1.5 : afterOutside * 6
      }
      score -= beforeUnits * 0.4

      const notes = []
      if (overlap) notes.push({ tone: 'bad', text: `Busy: ${overlap.courseCode} (${overlap.dayShort} ${overlap.period})` })
      if (ptExceeded) notes.push({ tone: 'bad', text: `Exceeds PT ${wl.partTimeHardMax}u limit (${afterTotalWithDeload}u)` })
      if (!overlap && prefCheck.outsidePref) notes.push({ tone: 'warn', text: prefCheck.reason })
      if (!overlap && !ptExceeded) {
        if (isLoadPlan) notes.push({ tone: 'good', text: 'Saved Load Plan' })
        if (alreadyTeachesTitle) notes.push({ tone: 'good', text: 'Already teaches this course' })
        if (afterCap < beforeCap) notes.push({ tone: 'warn', text: `Cap drops ${beforeCap}u → ${afterCap}u` })
        if (afterOutside > 0) {
          notes.push({
            tone: isSlotOutsideRegular ? 'warn' : 'bad',
            text: isSlotOutsideRegular
              ? `Outside ${winCompact} slot (${afterOutside}u excess)`
              : `Needs ${afterOutside}u outside ${winCompact}`,
          })
        } else if (afterExcess > 0) {
          notes.push({ tone: 'warn', text: `+${afterExcess}u inside allowance` })
        } else {
          notes.push({ tone: 'good', text: 'Fits regular load' })
        }
      }

      return {
        name,
        partTime,
        deload,
        isSpec,
        rating,
        priority,
        overlap,
        overlaps,
        outsidePref: prefCheck.outsidePref,
        beforeUnits,
        addUnits,
        afterUnits,
        beforePreps,
        afterPreps,
        afterCap,
        afterExcess,
        afterOutside,
        afterTotalWithDeload,
        ptExceeded,
        isLoadPlan,
        notes,
        score,
        classCount: (eventsByFac.get(name) || []).length,
      }
    })

    list.sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name))
    return list
  }, [facultyList, specLookup, codeKey, titleKey, activeSlots, knownEvents, activeReq, hoursMap, ownHoursByFac, sectionTotalUnits, prepsMap, coursesMap, loadPlanFaculty, isSlotOutsideRegular, eventsByFac])

  const filteredFaculty = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rankedFaculty.filter(c => {
      if (filter === 'specialists' && !c.isSpec) return false
      if (filter === 'free' && (c.overlap || c.ptExceeded || c.outsidePref)) return false
      if (filter === 'fulltime' && c.partTime) return false
      if (filter === 'parttime' && !c.partTime) return false
      if (q && !c.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [rankedFaculty, filter, query])

  if (!activeReq || !facultyList.length) return null

  const selectedMeta = rankedFaculty.find(f => f.name === selectedFaculty)
  const inspectedCand = inspectName ? rankedFaculty.find(f => f.name === inspectName) : null
  const specCount = rankedFaculty.filter(c => c.isSpec).length
  const freeCount = rankedFaculty.filter(c => !c.overlap && !c.ptExceeded && !c.outsidePref).length

  const closeDrawer = () => {
    setInspectName(null)
    setOpen(false)
  }

  const drawer = open ? createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mp-fac-drawer-title"
      onClick={e => { if (e.target === e.currentTarget) closeDrawer() }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10020,
        background: 'rgba(10, 22, 16, 0.42)',
        backdropFilter: 'blur(2px)',
        display: 'flex',
        justifyContent: 'flex-end',
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <div
        style={{
          width: 'min(500px, calc(100vw - 16px))',
          height: '100dvh',
          background: 'var(--surface)',
          borderLeft: '1px solid var(--border)',
          boxShadow: '-16px 0 48px rgba(10, 22, 16, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Drawer header */}
        <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexShrink: 0 }}>
          <div style={{ minWidth: 0 }}>
            <h2 id="mp-fac-drawer-title" style={{ margin: 0, fontSize: 15.5, fontWeight: 800, color: 'var(--ink)' }}>
              {inspectedCand ? 'Faculty Info & Schedule' : `Assign Faculty · ${activeReq.courseCode}`}
            </h2>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
              {activeReq.program} Y{activeReq.year} · {activeReq.blockLabel} · {sectionTotalUnits}u total
              {siblingCount > 1 ? ` (linked across ${siblingCount} sessions)` : ''}
            </div>
            {slotSummary && (
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text)', marginTop: 4 }}>
                Checking slot: {slotSummary}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={closeDrawer}
            aria-label="Close faculty selector"
            style={{
              width: 30,
              height: 30,
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--bg)',
              color: 'var(--muted)',
              fontSize: 16,
              fontWeight: 700,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>

        {inspectedCand ? (
          <FacultyInfoView
            cand={inspectedCand}
            facultyRaw={facultyByName.get(inspectedCand.name)}
            events={eventsByFac.get(inspectedCand.name) || []}
            activeReq={activeReq}
            activeSlots={activeSlots}
            isSelected={selectedFaculty === inspectedCand.name}
            onBack={() => setInspectName(null)}
            onSelect={() => { onChangeFaculty(inspectedCand.name); closeDrawer() }}
          />
        ) : (
          <>
            {/* Search & filters */}
            <div style={{ padding: '10px 18px', borderBottom: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
              <input
                type="search"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search faculty name…"
                aria-label="Search faculty"
                autoFocus
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '7px 11px',
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--surface)',
                  color: 'var(--ink)',
                  fontSize: 12.5,
                  fontFamily: 'inherit',
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                {[
                  ['all', `All (${rankedFaculty.length})`],
                  ['free', `Free at this time (${freeCount})`],
                  ['specialists', `Specialists (${specCount})`],
                  ['fulltime', 'Full-Time'],
                  ['parttime', 'Part-Time'],
                ].map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilter(k)}
                    style={{
                      padding: '4px 9px',
                      borderRadius: 999,
                      border: `1px solid ${filter === k ? 'var(--meadow-border)' : 'var(--border)'}`,
                      background: filter === k ? 'var(--meadow-soft)' : 'var(--surface)',
                      color: filter === k ? 'var(--meadow-text)' : 'var(--muted)',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Scrollable ranked list */}
            <div style={{ flex: '1 1 0', minHeight: 0, overflowY: 'auto', padding: '12px 18px 20px', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button
                type="button"
                onClick={() => { onChangeFaculty(''); closeDrawer() }}
                style={{
                  width: '100%',
                  flexShrink: 0,
                  textAlign: 'left',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1.5px solid ${!selectedFaculty ? 'var(--meadow)' : 'var(--border)'}`,
                  background: !selectedFaculty ? 'var(--meadow-soft)' : 'var(--bg)',
                  color: !selectedFaculty ? 'var(--meadow-text)' : 'var(--ink)',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span>Auto — let solver assign faculty</span>
                {!selectedFaculty && <span style={{ fontSize: 11 }}>Selected ✓</span>}
              </button>

              {filteredFaculty.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                  No faculty match your search or filter.
                </div>
              ) : (
                filteredFaculty.map((cand, idx) => {
                  const isSel = selectedFaculty === cand.name
                  const isBest = idx === 0 && !cand.overlap && !cand.ptExceeded && !cand.outsidePref && cand.score >= 40
                  return (
                    <div
                      key={cand.name}
                      style={{
                        flexShrink: 0,
                        padding: '11px 13px',
                        borderRadius: 11,
                        border: `1.5px solid ${isSel ? 'var(--meadow)' : cand.overlap || cand.ptExceeded ? 'rgba(220,38,38,0.32)' : 'var(--border)'}`,
                        background: isSel ? 'var(--meadow-soft)' : cand.overlap || cand.ptExceeded ? 'rgba(220,38,38,0.04)' : 'var(--surface)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--ink)' }}>{cand.name}</span>
                            {isBest && (
                              <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'var(--meadow)', color: '#fff' }}>
                                Best match
                              </span>
                            )}
                            {cand.isSpec && (
                              <span style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'rgba(22,163,74,0.12)', color: '#15803d' }}>
                                ★{cand.rating}
                              </span>
                            )}
                            <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
                              {cand.partTime ? 'PT' : 'FT'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                            {cand.notes.slice(0, 3).map((n, ni) => (
                              <span
                                key={ni}
                                style={{
                                  fontSize: 11,
                                  fontWeight: 600,
                                  color: n.tone === 'bad' ? '#dc2626' : n.tone === 'warn' ? '#b45309' : '#15803d',
                                }}
                              >
                                {ni > 0 ? '· ' : ''}{n.text}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => setInspectName(cand.name)}
                            title={`View ${cand.name}'s schedule and specializations`}
                            style={{
                              padding: '6px 9px',
                              borderRadius: 8,
                              border: '1px solid var(--border)',
                              background: 'var(--bg)',
                              color: 'var(--ink)',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              fontFamily: 'inherit',
                            }}
                          >
                            Info
                          </button>
                          <button
                            type="button"
                            onClick={() => { onChangeFaculty(cand.name); closeDrawer() }}
                            style={{
                              padding: '6px 12px',
                              borderRadius: 8,
                              border: `1px solid ${isSel || isBest ? 'var(--meadow)' : 'var(--meadow-border)'}`,
                              background: isSel || isBest ? 'var(--meadow)' : 'var(--meadow-soft)',
                              color: isSel || isBest ? '#fff' : 'var(--meadow-text)',
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                              fontFamily: 'inherit',
                            }}
                          >
                            {isSel ? 'Selected ✓' : 'Select'}
                          </button>
                        </div>
                      </div>

                      <UnitLoadMeter cand={cand} />
                    </div>
                  )
                })
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  ) : null

  return (
    <div id="tour-mpm-faculty" style={{ marginTop: 10 }}>
      <div
        style={{
          border: `1px solid ${activeOverlap ? 'rgba(220,38,38,0.45)' : 'var(--border)'}`,
          borderRadius: 9,
          background: activeOverlap ? 'rgba(220,38,38,0.06)' : 'var(--bg)',
          overflow: 'hidden',
          display: 'flex',
          alignItems: 'stretch',
        }}
      >
        <button
          type="button"
          onClick={() => { setInspectName(null); setOpen(true) }}
          style={{
            flex: 1,
            minWidth: 0,
            padding: '7px 10px',
            border: 'none',
            background: 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            cursor: 'pointer',
            fontFamily: 'inherit',
            textAlign: 'left',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.03em', color: 'var(--muted)' }}>
                Faculty
              </span>
              {siblingCount > 1 && (
                <span
                  title="Assigning a faculty here links all sessions of this section (Lecture + Lab)"
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: 999,
                    background: 'var(--meadow-soft)',
                    color: 'var(--meadow-text)',
                    border: '1px solid var(--meadow-border)',
                  }}
                >
                  Linked · {siblingCount} sessions
                </span>
              )}
              {selectedFaculty && loadPlanFaculty === selectedFaculty && (
                <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--muted)' }}>
                  Load Plan
                </span>
              )}
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: selectedFaculty ? 'var(--ink)' : 'var(--muted)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {selectedFaculty || 'Auto (solver assigns)'}
              {selectedMeta ? ` · ${selectedMeta.isSpec ? `★${selectedMeta.rating} · ` : ''}${selectedMeta.beforeUnits}u/${selectedMeta.partTime ? PARTTIME_HARD_MAX : selectedMeta.afterCap}u` : ''}
            </div>
            {activeOverlap && (
              <div style={{ fontSize: 11, fontWeight: 700, color: '#dc2626', marginTop: 2 }}>
                Faculty conflict: {activeOverlap.courseCode} ({activeOverlap.dayShort} {activeOverlap.period})
              </div>
            )}
          </div>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--meadow-text)', flexShrink: 0 }}>
            Change
          </span>
        </button>
        {selectedMeta && (
          <button
            type="button"
            onClick={() => { setInspectName(selectedMeta.name); setOpen(true) }}
            title={`View ${selectedMeta.name}'s schedule and specializations`}
            style={{
              padding: '0 10px',
              border: 'none',
              borderLeft: '1px solid var(--border)',
              background: 'var(--surface)',
              color: 'var(--ink)',
              fontSize: 11,
              fontWeight: 700,
              cursor: 'pointer',
              fontFamily: 'inherit',
              flexShrink: 0,
            }}
          >
            Info
          </button>
        )}
      </div>
      {drawer}
    </div>
  )
}
