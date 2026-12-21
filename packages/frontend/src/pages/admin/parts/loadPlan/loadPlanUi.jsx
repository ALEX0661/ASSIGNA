import { FULLTIME_ALLOWANCE, PARTTIME_BUFFER, PARTTIME_CAP, PARTTIME_HARD_MAX } from './loadPlanLogic'

export function SegmentedLoadBar({ row }) {
  const denom = row.partTime
    ? Math.max(PARTTIME_HARD_MAX, row.totalWithDeload, 1)
    : Math.max(row.regularCap + FULLTIME_ALLOWANCE, row.totalWithDeload, 1)

  const deloadU = row.deload
  const priorU = Number(row.priorUnits || 0)
  const regularTotalU = Math.min(row.units, row.regularRoom)
  const priorRegularU = Math.min(priorU, regularTotalU)
  const regularTeachU = Math.max(0, regularTotalU - priorRegularU)
  const allowTeachU = row.partTime
    ? Math.max(0, Math.min(row.units - regularTotalU, PARTTIME_BUFFER))
    : Math.min(row.excess, row.insideAllowance)
  const outsideOrOverU = row.partTime
    ? Math.max(0, row.totalWithDeload - PARTTIME_HARD_MAX)
    : row.outsideRequired

  const pct = (u) => `${Math.min(100, Math.max(0, (u / denom) * 100)).toFixed(1)}%`
  const priorLabel = (row.priorPrograms || []).length > 0 ? row.priorPrograms.join(', ') : 'other programs'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div
        className="lp-bar-track"
        role="img"
        aria-label={`${row.name}: ${row.units} teaching units${priorU > 0 ? ` (${priorU}u from ${priorLabel})` : ''}, ${row.deload} deload, regular cap ${row.regularCap}${row.outsideRequired > 0 ? `, ${row.outsideRequired} outside 8-5 required` : ''}`}
      >
        {deloadU > 0 && <div className="lp-seg-deload" style={{ width: pct(deloadU) }} title={`Deload: ${deloadU}u`} />}
        {priorRegularU > 0 && <div style={{ width: pct(priorRegularU), height: '100%', background: '#2563eb' }} title={`Already booked in ${priorLabel}: ${priorU}u`} />}
        {regularTeachU > 0 && <div className="lp-seg-regular" style={{ width: pct(regularTeachU) }} title={`Regular teaching (this plan): ${regularTeachU}u`} />}
        {allowTeachU > 0 && <div className="lp-seg-allow" style={{ width: pct(allowTeachU) }} title={row.partTime ? `Buffer (+3u): ${allowTeachU}u` : `Inside 8–5 allowance: ${allowTeachU}u`} />}
        {outsideOrOverU > 0 && <div className="lp-seg-outside" style={{ width: pct(outsideOrOverU) }} title={row.partTime ? `Over 18u cap: ${outsideOrOverU}u` : `Required outside 8–5: ${outsideOrOverU}u`} />}
      </div>
      <div className="lp-bar-legend">
        <span>
          <strong>{row.units}u</strong> teach
          {priorU > 0 ? ` (${priorU}u ${priorLabel})` : ''}
          {row.deload > 0 ? ` + ${row.deload}u deload` : ''}
          {' / '}
          {row.partTime ? `${PARTTIME_CAP}u (+${PARTTIME_BUFFER}u max)` : `${row.regularCap}u cap`}
        </span>
        <span>
          {row.partTime ? (
            row.partTimeExceeded
              ? <strong style={{ color: '#dc2626' }}>Over 18u limit</strong>
              : `${Math.max(0, Math.round((PARTTIME_HARD_MAX - row.totalWithDeload) * 10) / 10)}u room`
          ) : row.outsideRequired > 0 ? (
            <strong style={{ color: '#dc2626' }}>{row.outsideRequired}u outside 8–5</strong>
          ) : row.excess > 0 ? (
            <strong style={{ color: '#b45309' }}>+{row.excess}u inside allow.</strong>
          ) : (
            `${Math.max(0, Math.round((row.regularRoom - row.units) * 10) / 10)}u regular room`
          )}
        </span>
      </div>
    </div>
  )
}
