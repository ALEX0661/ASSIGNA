/* Pure JS helpers for configurable faculty workload caps, standard working
 * window, and lunch break. Zero React/DOM imports so utilities, PDF exporters,
 * and Vitest specs can share one source of truth matching scheduling_policy.py. */

export const DEFAULT_LUNCH = Object.freeze({
  start: 11.5,
  end: 12.5,
})

export const DEFAULT_WORKLOAD = Object.freeze({
  fullTimeTier1Cap: 24,
  fullTimeTier2Cap: 21,
  fullTimeTier3Cap: 18,
  partTimeCap: 15,
  partTimeBuffer: 3,
  fullTimeInsideExcess: 6,
  regularStart: 8,
  regularEnd: 17,
})

let _activePolicy = null

export function setActiveSchedulingPolicy(policy) {
  _activePolicy = policy && typeof policy === 'object' ? policy : null
}

export function getActiveSchedulingPolicy() {
  return _activePolicy
}

export function clearActiveSchedulingPolicy() {
  _activePolicy = null
}

if (typeof window !== 'undefined') {
  window.addEventListener('assigna:authReset', clearActiveSchedulingPolicy)
}

function snapHalf(v, fallback) {
  const n = Number(v)
  if (!Number.isFinite(n)) return fallback
  return Math.round(n * 2) / 2
}

export function getLunchWindow(policy) {
  const src = policy && typeof policy === 'object' ? policy : _activePolicy
  let start = DEFAULT_LUNCH.start
  let end = DEFAULT_LUNCH.end
  if (src && typeof src === 'object') {
    const ls = snapHalf(src.lunchStart, start)
    const le = snapHalf(src.lunchEnd, end)
    if (ls >= 0 && le <= 24 && le > ls && (le - ls) >= 0.5 && (le - ls) <= 3.0) {
      start = ls
      end = le
    }
  }
  return { start, end, duration: Math.round((end - start) * 100) / 100 }
}

export function getWorkloadRules(policy) {
  const src = policy && typeof policy === 'object' ? policy : _activePolicy
  const raw = src?.workload && typeof src.workload === 'object' ? src.workload : null
  const out = { ...DEFAULT_WORKLOAD }
  if (raw) {
    const bounds = [
      ['fullTimeTier1Cap', 3, 48],
      ['fullTimeTier2Cap', 3, 48],
      ['fullTimeTier3Cap', 3, 48],
      ['partTimeCap', 1, 36],
      ['partTimeBuffer', 0, 12],
      ['fullTimeInsideExcess', 0, 24],
    ]
    for (const [k, lo, hi] of bounds) {
      if (raw[k] !== undefined && raw[k] !== null && raw[k] !== '') {
        const v = snapHalf(raw[k], out[k])
        if (v >= lo && v <= hi) out[k] = v
      }
    }
    if (out.fullTimeTier2Cap > out.fullTimeTier1Cap) out.fullTimeTier2Cap = out.fullTimeTier1Cap
    if (out.fullTimeTier3Cap > out.fullTimeTier2Cap) out.fullTimeTier3Cap = out.fullTimeTier2Cap

    const rs = snapHalf(raw.regularStart, out.regularStart)
    const re = snapHalf(raw.regularEnd, out.regularEnd)
    if (rs >= 0 && re <= 24 && re > rs && (re - rs) >= 2.0) {
      out.regularStart = rs
      out.regularEnd = re
    }
  }
  out.partTimeHardMax = Math.round((out.partTimeCap + out.partTimeBuffer) * 100) / 100
  return out
}

export function fmtHourFull(h) {
  const val = Number(h)
  if (!Number.isFinite(val)) return ''
  const hr = Math.floor(val)
  const mm = Math.round((val - hr) * 60)
  const ap = hr % 24 < 12 ? 'AM' : 'PM'
  const h12 = hr % 12 || 12
  return `${h12}:${String(mm).padStart(2, '0')} ${ap}`
}

export function fmtHourCompact(h) {
  const val = Number(h)
  if (!Number.isFinite(val)) return ''
  const hr = Math.floor(val)
  const mm = Math.round((val - hr) * 60)
  const ap = hr % 24 < 12 ? 'AM' : 'PM'
  const h12 = hr % 12 || 12
  return mm === 0 ? `${h12} ${ap}` : `${h12}:${String(mm).padStart(2, '0')} ${ap}`
}

export function fmtWindowFull(start, end) {
  return `${fmtHourFull(start)} \u2013 ${fmtHourFull(end)}`
}

export function fmtWindowCompact(start, end) {
  return `${fmtHourCompact(start)}\u2013${fmtHourCompact(end)}`
}

export function isPartTimeStatus(status) {
  const s = String(status || 'full-time').toLowerCase().replace(/[^a-z]/g, '')
  return s.startsWith('part') || s === 'pt'
}

export function computeEffectiveMaxUnits(status, prepCount, policy) {
  const wl = getWorkloadRules(policy)
  if (isPartTimeStatus(status)) return wl.partTimeCap
  const n = Number(prepCount || 0)
  if (n >= 5) return wl.fullTimeTier3Cap
  if (n >= 3) return wl.fullTimeTier2Cap
  return wl.fullTimeTier1Cap
}

export function computeMaxTotal(status, policy) {
  const wl = getWorkloadRules(policy)
  if (isPartTimeStatus(status)) return wl.partTimeHardMax
  return Infinity
}

export function formatTierLabel(status, prepCount, policy) {
  const wl = getWorkloadRules(policy)
  if (isPartTimeStatus(status)) {
    return `Part-Time \u00b7 ${wl.partTimeCap} units + ${wl.partTimeBuffer} buffer`
  }
  const n = Number(prepCount || 0)
  if (n >= 5) return `Full-Time \u00b7 5+ preps \u00b7 regular ${wl.fullTimeTier3Cap} units`
  if (n >= 3) return `Full-Time \u00b7 3\u20134 preps \u00b7 regular ${wl.fullTimeTier2Cap} units`
  if (n >= 1) return `Full-Time \u00b7 1\u20132 preps \u00b7 regular ${wl.fullTimeTier1Cap} units`
  return `Full-Time \u00b7 no assignments yet \u00b7 regular ${wl.fullTimeTier1Cap} units`
}
