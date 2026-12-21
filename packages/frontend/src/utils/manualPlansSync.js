/* Mirrors the local manual-plan cache (manualPlans.js) to the backend so plans and savepoints follow the
 * user across devices and browsers.
 *
 * Request budget (this is what keeps it from hammering Firestore):
 *   - local edits are pushed 4 s after the last change (20 s max while editing continuously), never per click
 *   - nothing is pushed when nothing changed; the server also skips identical content
 *   - one plan list request on page load, and again when the tab regains focus (at most once a minute)
 *   - opening a plan = 1 request, restoring a savepoint from another device = 1 request
 *   - there is NO polling
 *   - all requests run one at a time, and failures back off (15 s, 45 s, 2 min, 5 min)
 * Local storage is always written first, so offline or failed syncs lose nothing; they retry later.
 */
import * as local from './manualPlans'
import {
  mpList, mpCreate, mpGet, mpPushState, mpRename, mpDelete,
  mpAddSavepoint, mpGetSavepoint, mpDeleteSavepoint,
} from '../services/api'

const PUSH_DEBOUNCE = 4000
const PUSH_MAX_WAIT = 20000
const FOCUS_MIN_GAP = 60000
const RETRY_STEPS = [15000, 45000, 120000, 300000]

let status = { state: 'idle', at: null, conflict: false, error: null } // state: idle | syncing | error | offline
const listeners = new Set()
function emit(patch) {
  status = { ...status, ...patch }
  listeners.forEach(fn => { try { fn(status) } catch { /* a bad listener must not break sync */ } })
}
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }
export function getStatus() { return status }
export function clearConflict() { status = { ...status, conflict: false } }

/* ── one request at a time, with status + backoff ── */
let chain = Promise.resolve()
let retryTimer = null
let retryIdx = 0
let queued = 0

function scheduleRetry() {
  clearTimeout(retryTimer)
  retryTimer = setTimeout(() => { pushPending().catch(() => {}) }, RETRY_STEPS[Math.min(retryIdx++, RETRY_STEPS.length - 1)])
}

function run(fn) {
  queued++
  const task = chain.then(async () => {
    emit({ state: 'syncing' })
    try {
      const out = await fn()
      retryIdx = 0
      clearTimeout(retryTimer)
      if (queued === 1) emit({ state: 'idle', at: Date.now(), error: null })
      return out
    } catch (e) {
      emit({ state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'error', error: e?.message || 'Sync failed' })
      scheduleRetry()
      throw e
    } finally {
      queued--
    }
  })
  chain = task.catch(() => {})
  return task
}

const httpStatus = e => e?.response?.status
const stateOf = p => ({ lockedByReq: p.lockedByReq || {}, skippedReqs: p.skippedReqs || {}, phaseOrder: p.phaseOrder ?? null })

/* ── push one plan: create / state / rename / savepoints ── */
async function pushSavepoints(id) {
  const pending = local.listSavepoints(id).filter(s => s.synced === false && s.lockedByReq).reverse() // oldest first
  for (const sp of pending) {
    const res = await mpAddSavepoint(id, {
      id: sp.id, label: sp.label, kind: sp.kind, createdAt: sp.createdAt,
      state: { lockedByReq: sp.lockedByReq, skippedReqs: sp.skippedReqs || {} },
    })
    local.markSavepointSynced(id, sp.id)
    if (res?.savepoints) local.applyRemoteSavepoints(id, res.savepoints)
  }
}

async function pushPlan(id) {
  let p = local.getPlan(id)
  if (!p || p.stub) return

  if (!(p.rev > 0)) {
    const seq = p.seq || 0
    const res = await mpCreate({
      id: p.id, name: p.name, semester: p.semester, academicYear: p.academicYear || '',
      form: p.form || null, state: stateOf(p),
    })
    if (res.created) {
      local.markSynced(id, res.plan.rev, seq)
      local.clearMetaDirty(id, p.name)
    } else {
      // it was already there (an earlier create whose reply never arrived): continue as a normal push
      local.patchLocalPlan(id, q => ({ ...q, rev: res.plan.rev, dirty: true }))
    }
    p = local.getPlan(id)
  }

  if (p?.dirty) {
    const seq = p.seq || 0
    const res = await mpPushState(id, { base_rev: p.rev, state: stateOf(p) })
    local.markSynced(id, res.rev, seq)
    if (res.conflict) emit({ conflict: true })
    if (res.savepoints) local.applyRemoteSavepoints(id, res.savepoints)
    p = local.getPlan(id)
  }

  if (p?.metaDirty) {
    await mpRename(id, p.name)
    local.clearMetaDirty(id, p.name)
  }

  await pushSavepoints(id)
}

async function processTombstones() {
  const t = local.readTombstones()
  for (const id of t.plans) {
    try { await mpDelete(id) } catch (e) { if (httpStatus(e) !== 404) throw e }
    local.clearPlanTombstone(id)
  }
  for (const s of t.savepoints) {
    try { await mpDeleteSavepoint(s.planId, s.id) } catch (e) { if (httpStatus(e) !== 404) throw e }
    local.clearSavepointTombstone(s.planId, s.id)
  }
}

const needsPush = p =>
  !p.stub && (p.dirty || p.metaDirty || !(p.rev > 0) ||
    local.listSavepoints(p.id).some(s => s.synced === false && s.lockedByReq))

/* Push everything that is waiting (deletes, edits, renames, new savepoints). No list request. */
export function pushPending() {
  return run(async () => {
    await processTombstones()
    for (const p of local.listPlans()) if (needsPush(p)) await pushPlan(p.id)
  })
}

/* ── debounced push of one plan after a local change ── */
const timers = new Map()
const firstAt = new Map()
export function schedulePush(id, delay = PUSH_DEBOUNCE) {
  const now = Date.now()
  if (!firstAt.has(id)) firstAt.set(id, now)
  clearTimeout(timers.get(id))
  const wait = delay === 0 ? 0 : Math.min(delay, Math.max(0, PUSH_MAX_WAIT - (now - firstAt.get(id))))
  timers.set(id, setTimeout(() => {
    timers.delete(id)
    firstAt.delete(id)
    run(async () => { await processTombstones(); await pushPlan(id) }).catch(() => {})
  }, wait))
}

/* ── full sync: page load, tab focus, coming back online ── */
let lastFullSync = 0

export function syncAll() {
  return run(async () => {
    await processTombstones()
    const remote = await mpList()
    const rById = new Map(remote.map(r => [r.id, r]))

    for (const p of local.listPlans()) {
      const r = rById.get(p.id)
      if (!r) {
        // gone from the server
        if (p.rev > 0 && !p.dirty && !p.metaDirty) { local.removeLocalPlan(p.id); continue } // deleted on another device
        local.patchLocalPlan(p.id, q => ({ ...q, rev: 0, dirty: true })) // created offline / before sync existed: upload it
        await pushPlan(p.id)
        continue
      }
      local.applyRemoteSavepoints(p.id, r.savepoints || []) // before pushing, so our unsynced ones are kept
      if (needsPush(p)) await pushPlan(p.id)
      else local.applyRemoteMeta(p.id, r)
    }

    for (const r of remote) { // plans made on another device
      if (local.getPlan(r.id)) continue
      local.saveLocalPlan(local.stubFromMeta(r))
      local.applyRemoteSavepoints(r.id, r.savepoints || [])
    }
    lastFullSync = Date.now()
  })
}

export function syncOnFocus() {
  if (Date.now() - lastFullSync < FOCUS_MIN_GAP) return Promise.resolve()
  return syncAll().catch(() => {})
}

/* ── on-demand downloads ── */

/* Called when a plan is opened: always the freshest copy, unless this device has unsent changes. */
export async function loadPlanState(id) {
  const p = local.getPlan(id)
  if (!p) return null
  if (p.dirty || p.metaDirty || !(p.rev > 0)) return p // this device is ahead; the next push reconciles
  try {
    const res = await run(() => mpGet(id))
    local.applyRemotePlan(id, res.plan, res.state)
    local.applyRemoteSavepoints(id, res.plan.savepoints || [])
  } catch (e) {
    if (httpStatus(e) === 404) { local.removeLocalPlan(id); return null }
    throw e
  }
  return local.getPlan(id)
}

/* Savepoint payload: local if we have it, otherwise 1 request. */
export async function loadSavepoint(planId, spId) {
  const have = local.getSavepoint(planId, spId)
  if (have?.lockedByReq) return have
  const res = await run(() => mpGetSavepoint(planId, spId))
  local.saveLocalSavepoint(planId, {
    ...(have || { id: spId }),
    synced: true,
    lockedByReq: res.state.lockedByReq || {},
    skippedReqs: res.state.skippedReqs || {},
  })
  return local.getSavepoint(planId, spId)
}
