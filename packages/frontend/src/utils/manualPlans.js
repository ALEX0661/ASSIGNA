/* Saved manual-placement plans (local cache).
 *
 * A plan = one manual placement session for one term: the pinned classes, the classes left to the
 * auto-solver, and the term selections it was made with.
 *
 * This file is the on-device copy. It is always written first (instant, works offline), and
 * manualPlansSync.js mirrors it to the backend so plans and savepoints show up on every device and
 * browser. Sync bookkeeping lives on each record:
 *   plan.rev        last server revision this device saw (0 = never reached the server)
 *   plan.seq/dirty  local content changed and still has to be pushed
 *   plan.metaDirty  renamed locally, rename still has to be pushed
 *   plan.stub       known from the server list only, pins not downloaded yet
 *   plan.stale      server has a newer version than this device
 *   savepoint.synced === false   not on the server yet (no flag + no payload = server-only stub)
 *
 * Every function is wrapped so a blocked or full storage never throws; callers get { ok: false }.
 */
const KEY = 'assigna.manualPlans.v1'
const TOMB_KEY = 'assigna.manualPlans.tombstones.v1'
const STATE_KEYS = ['lockedByReq', 'skippedReqs', 'phaseOrder']

function read() {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return Array.isArray(parsed?.plans) ? parsed.plans : []
  } catch {
    return []
  }
}

function write(plans) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, plans }))
    return true
  } catch {
    return false
  }
}

const sortRecent = plans => [...plans].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/* ── Tombstones: deletes made while offline, replayed by the sync ── */
export function readTombstones() {
  try {
    const t = JSON.parse(localStorage.getItem(TOMB_KEY) || 'null')
    return { plans: Array.isArray(t?.plans) ? t.plans : [], savepoints: Array.isArray(t?.savepoints) ? t.savepoints : [] }
  } catch {
    return { plans: [], savepoints: [] }
  }
}
function writeTomb(t) {
  try { localStorage.setItem(TOMB_KEY, JSON.stringify(t)) } catch { /* nothing to do */ }
}
export function clearPlanTombstone(id) {
  const t = readTombstones()
  writeTomb({ ...t, plans: t.plans.filter(x => x !== id) })
}
export function clearSavepointTombstone(planId, id) {
  const t = readTombstones()
  writeTomb({ ...t, savepoints: t.savepoints.filter(x => !(x.planId === planId && x.id === id)) })
}
function addSavepointTombstones(planId, ids) {
  if (!ids.length) return
  const t = readTombstones()
  const have = new Set(t.savepoints.map(x => `${x.planId}/${x.id}`))
  const add = ids.filter(id => !have.has(`${planId}/${id}`)).map(id => ({ planId, id }))
  if (add.length) writeTomb({ ...t, savepoints: [...t.savepoints, ...add] })
}

/* ── Savepoints ─────────────────────────────────────────────────────────────
 * A savepoint is a named snapshot of a plan's pins + "left to auto" classes that you can restore later.
 * Kept under their own key so the frequent autosave of the plan itself never rewrites them.
 * Capped per plan (newest kept) so snapshots can't eat the browser's ~5 MB localStorage quota:
 * MAX_MANUAL_SP named ones + MAX_AUTO_SP automatic ones ("Before solve", "Before restore").
 * The server applies the same caps.
 */
const SP_KEY = 'assigna.manualSavepoints.v1'
const MAX_MANUAL_SP = 10
const MAX_AUTO_SP = 5

function readSp() {
  try {
    const raw = localStorage.getItem(SP_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && parsed.byPlan && typeof parsed.byPlan === 'object' ? parsed.byPlan : {}
  } catch {
    return {}
  }
}

function writeSp(byPlan) {
  try {
    localStorage.setItem(SP_KEY, JSON.stringify({ v: 1, byPlan }))
    return true
  } catch {
    return false
  }
}

const newestFirst = list => [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))

function pruneSp(list) {
  let manual = 0
  let auto = 0
  return newestFirst(list).filter(s => (s.kind === 'auto' ? ++auto <= MAX_AUTO_SP : ++manual <= MAX_MANUAL_SP))
}

export function listSavepoints(planId) {
  return planId ? newestFirst(readSp()[planId] || []) : []
}

export function getSavepoint(planId, id) {
  return (readSp()[planId] || []).find(s => s.id === id) || null
}

/* Returns { ok, duplicate?, savepoint?, savepoints }. Automatic savepoints are skipped when nothing is pinned
   or when identical to the newest one, so they never pile up. */
export function createSavepoint(planId, { label, kind = 'manual', lockedByReq = {}, skippedReqs = {} }) {
  const byPlan = readSp()
  const list = byPlan[planId] || []
  const latest = newestFirst(list)[0]
  if (kind === 'auto' && !Object.keys(lockedByReq || {}).length) return { ok: true, duplicate: true, savepoints: newestFirst(list) }
  if (latest && latest.lockedByReq && same(latest.lockedByReq, lockedByReq) && same(latest.skippedReqs, skippedReqs) &&
      (kind === 'auto' || latest.kind === kind)) {
    return { ok: true, duplicate: true, savepoints: newestFirst(list) }
  }

  const now = Date.now()
  const used = new Set(list.map(s => s.label))
  let n = 1
  while (used.has(`Savepoint ${n}`)) n++
  const sp = {
    id: `sp_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    label: String(label || '').trim() || `Savepoint ${n}`,
    kind,
    createdAt: now,
    pinnedCount: Object.keys(lockedByReq || {}).length,
    skippedCount: Object.keys(skippedReqs || {}).length,
    lockedByReq: lockedByReq || {},
    skippedReqs: skippedReqs || {},
    synced: false,
  }

  const kept = pruneSp([sp, ...list])
  const keptIds = new Set(kept.map(s => s.id))
  const dropped = list.filter(s => !keptIds.has(s.id) && s.synced !== false) // already on the server: tell it too
  const next = { ...byPlan, [planId]: kept }
  if (writeSp(next)) {
    addSavepointTombstones(planId, dropped.map(s => s.id))
    return { ok: true, savepoint: sp, savepoints: newestFirst(kept) }
  }

  // Storage full: drop every automatic savepoint (all plans) and try once more
  const lean = {}
  for (const [k, v] of Object.entries(next)) lean[k] = v.filter(s => s.kind !== 'auto' || s.id === sp.id)
  if (writeSp(lean)) return { ok: true, savepoint: sp, savepoints: newestFirst(lean[planId]) }
  return { ok: false, savepoints: newestFirst(list) }
}

export function deleteSavepoint(planId, id) {
  const byPlan = readSp()
  const cur = byPlan[planId] || []
  const gone = cur.find(s => s.id === id)
  const left = cur.filter(s => s.id !== id)
  if (left.length) byPlan[planId] = left
  else delete byPlan[planId]
  writeSp(byPlan)
  if (gone && gone.synced !== false) addSavepointTombstones(planId, [id])
  return newestFirst(left)
}

export function clearSavepoints(planId) {
  const byPlan = readSp()
  if (!(planId in byPlan)) return
  delete byPlan[planId]
  writeSp(byPlan)
}

/* sync helpers: change local savepoints without creating tombstones */
export function saveLocalSavepoint(planId, sp) {
  const byPlan = readSp()
  const list = (byPlan[planId] || []).filter(s => s.id !== sp.id)
  byPlan[planId] = [sp, ...list]
  return writeSp(byPlan)
}

export function markSavepointSynced(planId, id) {
  const byPlan = readSp()
  byPlan[planId] = (byPlan[planId] || []).map(s => (s.id === id ? { ...s, synced: true } : s))
  return writeSp(byPlan)
}

/* Reconcile with the server's savepoint list for a plan: forget ones deleted/pruned elsewhere,
   add ones created elsewhere as payload-less stubs. Local not-yet-pushed ones are always kept. */
export function applyRemoteSavepoints(planId, remote) {
  const byPlan = readSp()
  const cur = byPlan[planId] || []
  const rIds = new Set((remote || []).map(r => r.id))
  const lIds = new Set(cur.map(s => s.id))
  const kept = cur.filter(s => s.synced === false || rIds.has(s.id))
  const added = (remote || []).filter(r => !lIds.has(r.id)).map(r => ({ ...r, synced: true }))
  const next = [...kept, ...added]
  if (next.length) byPlan[planId] = next
  else delete byPlan[planId]
  return writeSp(byPlan)
}

/* ── Plans ── */
export function listPlans() {
  return sortRecent(read())
}

export function getPlan(id) {
  return read().find(p => p.id === id) || null
}

/* "1st Semester 2026-2027 · Plan 1" — the first number not already used for that term */
export function defaultPlanName(plans, semester, academicYear) {
  const base = [semester, academicYear].filter(Boolean).join(' ')
  const used = new Set((plans || []).map(p => p.name))
  let n = 1
  while (used.has(`${base} · Plan ${n}`)) n++
  return `${base} · Plan ${n}`
}

export function createPlan({ name, semester, academicYear, form, phaseOrder = null, lockedByReq = {}, skippedReqs = {} }) {
  const now = Date.now()
  const plan = {
    id: `mp_${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name,
    semester,
    academicYear: academicYear || '',
    form: form || null,
    phaseOrder,
    lockedByReq,
    skippedReqs,
    pinnedCount: Object.keys(lockedByReq || {}).length,
    createdAt: now,
    updatedAt: now,
    rev: 0,
    seq: 1,
    dirty: true,
  }
  const plans = sortRecent([plan, ...read()])
  return write(plans) ? { ok: true, plan, plans } : { ok: false, plan, plans }
}

/* Saves new content for a plan. Returns { ok, changed, plans }; nothing is written when nothing changed. */
export function updatePlan(id, patch, { touch = true } = {}) {
  const all = read()
  const i = all.findIndex(p => p.id === id)
  if (i < 0) return { ok: false, changed: false, plans: sortRecent(all) }
  const cur = all[i]
  // pins not downloaded yet: never overwrite them with an empty state
  if (cur.stub) return { ok: true, changed: false, plans: sortRecent(all) }
  const stateChanged = STATE_KEYS.some(k => k in patch && !same(cur[k], patch[k]))
  const nameChanged = 'name' in patch && !same(cur.name, patch.name)
  if (!stateChanged && !nameChanged) return { ok: true, changed: false, plans: sortRecent(all) }
  const next = { ...cur, ...patch }
  if (patch.lockedByReq) next.pinnedCount = Object.keys(patch.lockedByReq).length
  if (stateChanged) { next.dirty = true; next.seq = (cur.seq || 0) + 1 }
  if (nameChanged) next.metaDirty = true
  if (touch) next.updatedAt = Date.now()
  all[i] = next
  const plans = sortRecent(all)
  return { ok: write(plans), changed: true, plans }
}

export function renamePlan(id, name) {
  const clean = String(name || '').trim()
  if (!clean) return null
  return updatePlan(id, { name: clean }, { touch: false })
}

export function deletePlan(id) {
  const all = read()
  const gone = all.find(p => p.id === id)
  const plans = all.filter(p => p.id !== id)
  write(plans)
  clearSavepoints(id)
  if (gone && gone.rev > 0) { // exists on the server: remember to delete it there
    const t = readTombstones()
    if (!t.plans.includes(id)) writeTomb({ ...t, plans: [...t.plans, id] })
  }
  return sortRecent(plans)
}

/* ── sync helpers (used by manualPlansSync.js only) ── */
export function saveLocalPlan(plan) {
  const all = read()
  const i = all.findIndex(p => p.id === plan.id)
  if (i < 0) all.push(plan)
  else all[i] = plan
  return write(sortRecent(all))
}

export function removeLocalPlan(id) {
  write(read().filter(p => p.id !== id))
  clearSavepoints(id)
}

export function patchLocalPlan(id, fn) {
  const all = read()
  const i = all.findIndex(p => p.id === id)
  if (i < 0) return null
  all[i] = fn(all[i])
  write(all)
  return all[i]
}

/* The server accepted the content we pushed. Only clear `dirty` if nothing changed while it was in flight. */
export function markSynced(id, rev, seq) {
  return patchLocalPlan(id, q => ({ ...q, rev, dirty: (q.seq || 0) === seq ? false : q.dirty }))
}

export function clearMetaDirty(id, name) {
  return patchLocalPlan(id, q => ({ ...q, metaDirty: q.name === name ? false : q.metaDirty }))
}

export function stubFromMeta(m) {
  return {
    id: m.id, name: m.name, semester: m.semester, academicYear: m.academicYear || '', form: m.form || null,
    phaseOrder: null, lockedByReq: {}, skippedReqs: {}, pinnedCount: m.pinnedCount || 0,
    createdAt: m.createdAt, updatedAt: m.updatedAt, rev: m.rev, seq: 0, dirty: false, metaDirty: false, stub: true,
  }
}

/* Server list entry for a plan with nothing to push: refresh name/counts and flag it stale if the server is ahead */
export function applyRemoteMeta(id, r) {
  return patchLocalPlan(id, q => ({
    ...q,
    name: q.metaDirty ? q.name : r.name,
    pinnedCount: q.dirty ? q.pinnedCount : r.pinnedCount,
    updatedAt: q.dirty ? q.updatedAt : r.updatedAt,
    stale: q.stub ? false : r.rev > (q.rev || 0),
  }))
}

/* Full server copy (meta + pins) replaces the local one */
export function applyRemotePlan(id, meta, state) {
  const cur = getPlan(id) || {}
  return saveLocalPlan({
    ...cur,
    id,
    name: meta.name,
    semester: meta.semester,
    academicYear: meta.academicYear || '',
    form: meta.form || null,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    phaseOrder: state.phaseOrder ?? null,
    lockedByReq: state.lockedByReq || {},
    skippedReqs: state.skippedReqs || {},
    pinnedCount: meta.pinnedCount || 0,
    rev: meta.rev,
    seq: cur.seq || 0,
    dirty: false,
    metaDirty: false,
    stub: false,
    stale: false,
  })
}