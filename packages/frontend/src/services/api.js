import axios from 'axios'
import { auth } from './firebase'
import { onAuthStateChanged } from 'firebase/auth'

const PROD_BASE = (import.meta.env.VITE_API_URL || 'https://p01--assigna-api--9fpg4p7zwf2x.code.run').replace(/\/+$/, '')
const BASE = window.location.hostname === 'localhost' ? 'http://localhost:8000' : PROD_BASE

async function getToken() {
  if (auth.currentUser) {
    return auth.currentUser.getIdToken()
  }

  return new Promise((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      unsubscribe()
      if (user) {
        resolve(await user.getIdToken())
      } else {
        reject(new Error('Not authenticated'))
      }
    })
  })
}

async function authHeaders() {
  const token = await getToken()
  return { Authorization: `Bearer ${token}` }
}

export const checkHealth = () =>
  axios.get(`${BASE}/health`).then(r => r.data)

export const getMyDepartment       = async ()        => axios.get(`${BASE}/departments/me`,             { headers: await authHeaders() }).then(r => r.data)
export const updateMyDepartment    = async (d)       => axios.put(`${BASE}/departments/me`, d,          { headers: await authHeaders() }).then(r => r.data)
export const listDepartments       = async ()        => axios.get(`${BASE}/departments/`,               { headers: await authHeaders() }).then(r => r.data)
export const createDepartment      = async (d)       => axios.post(`${BASE}/departments/`, d,           { headers: await authHeaders() }).then(r => r.data)
export const adminUpdateDepartment = async (code, d) => axios.put(`${BASE}/departments/${code}`, d,     { headers: await authHeaders() }).then(r => r.data)
export const addDepartmentDean     = async (code, d) => axios.post(`${BASE}/departments/${code}/dean`, d, { headers: await authHeaders() }).then(r => r.data)
export const deleteDepartment      = async (code, force = false) =>
  axios.delete(`${BASE}/departments/${encodeURIComponent(code)}`, { headers: await authHeaders(), params: { force } }).then(r => r.data)

// ── Super Admin Console ───────────────────────────────────────────────────────
export const saListAccounts = async () =>
  axios.get(`${BASE}/super-admin/accounts`, { headers: await authHeaders() }).then(r => r.data)

export const saCreateAccount = async (d) =>
  axios.post(`${BASE}/super-admin/accounts`, d, { headers: await authHeaders() }).then(r => r.data)

export const saUpdateAccount = async (uid, d) =>
  axios.patch(`${BASE}/super-admin/accounts/${encodeURIComponent(uid)}`, d, { headers: await authHeaders() }).then(r => r.data)

export const saSetAccountStatus = async (uid, disabled) =>
  axios.post(`${BASE}/super-admin/accounts/${encodeURIComponent(uid)}/status`, { disabled }, { headers: await authHeaders() }).then(r => r.data)

export const saResetAccountPassword = async (uid, password = null) =>
  axios.post(`${BASE}/super-admin/accounts/${encodeURIComponent(uid)}/reset-password`, { password }, { headers: await authHeaders() }).then(r => r.data)

export const saRevokeAccountSessions = async (uid) =>
  axios.post(`${BASE}/super-admin/accounts/${encodeURIComponent(uid)}/revoke-sessions`, {}, { headers: await authHeaders() }).then(r => r.data)

export const saDeleteAccount = async (uid, deleteProfile = false) =>
  axios.delete(`${BASE}/super-admin/accounts/${encodeURIComponent(uid)}`, { headers: await authHeaders(), params: { delete_profile: deleteProfile } }).then(r => r.data)

export const saGetMonitor = async () =>
  axios.get(`${BASE}/super-admin/monitor`, { headers: await authHeaders() }).then(r => r.data)

export const saRefreshCaches = async () =>
  axios.post(`${BASE}/super-admin/monitor/refresh-caches`, {}, { headers: await authHeaders() }).then(r => r.data)

export const saClearEventCache = async () =>
  axios.post(`${BASE}/super-admin/monitor/clear-event-cache`, {}, { headers: await authHeaders() }).then(r => r.data)

export const saCancelSolve = async (processId) =>
  axios.post(`${BASE}/super-admin/monitor/cancel-solve/${encodeURIComponent(processId)}`, {}, { headers: await authHeaders() }).then(r => r.data)

export const saGetAuditLogs = async ({ limit = 80, category = '', department = '' } = {}) => {
  const params = { limit }
  if (category) params.category = category
  if (department) params.department = department
  return axios.get(`${BASE}/super-admin/audit-logs`, { headers: await authHeaders(), params }).then(r => r.data)
}

// ── Activity / Audit Trail (role-scoped for Dean, Program Chair, Faculty) ────
export const getActivityLogs = async ({
  limit = 120,
  category = '',
  department = '',
  program = '',
  entityType = '',
  entityId = '',
  targetUid = '',
} = {}) => {
  const params = { limit }
  if (category) params.category = category
  if (department) params.department = department
  if (program) params.program = program
  if (entityType) params.entity_type = entityType
  if (entityId) params.entity_id = entityId
  if (targetUid) params.target_uid = targetUid
  return axios.get(`${BASE}/activity/logs`, { headers: await authHeaders(), params }).then(r => r.data)
}

// ── Faculty ───────────────────────────────────────────────────────────────────
export const getFaculty         = async ()        => axios.get(`${BASE}/faculty/`,                  { headers: await authHeaders(), params: { include_archived: false } }).then(r => r.data)
export const getMyFacultyProfile = async ()       => axios.get(`${BASE}/faculty/me`,                { headers: await authHeaders() }).then(r => r.data)
export const getArchivedFaculty = async ()        => axios.get(`${BASE}/faculty/`,                  { headers: await authHeaders(), params: { include_archived: true  } }).then(r => r.data)
export const addFaculty         = async (d)       => axios.post(`${BASE}/faculty/add`, d,           { headers: await authHeaders() }).then(r => r.data)
export const updateFaculty      = async (id, d)   => axios.put(`${BASE}/faculty/update/${id}`, d,   { headers: await authHeaders() }).then(r => r.data)
export const deleteFaculty      = async (id)      => axios.delete(`${BASE}/faculty/delete/${id}`,   { headers: await authHeaders() }).then(r => r.data)
export const updatePreferences  = async (id, d)   => axios.put(`${BASE}/faculty/preferences/${id}`, d, { headers: await authHeaders() }).then(r => r.data)

// ── Archive / soft-delete ─────────────────────────────────────────────────────
export const archiveFaculty   = async (id) => updateFaculty(id, { archived: true  })
export const unarchiveFaculty = async (id) => updateFaculty(id, { archived: false })

// ── File Uploads ──────────────────────────────────────────────────────────────
export const uploadFaculty = async (file) => {
  const form = new FormData()
  form.append('file', file)
  // Axios handles the multipart boundary automatically when passing FormData
  const res = await axios.post(`${BASE}/faculty/upload`, form, {
    headers: await authHeaders()
  })
  return res.data
}

export const extractFacultySheets = async ({ fileData, sheetNames }) =>
  axios.post(
    `${BASE}/faculty/upload/extract`,
    { fileData, sheetNames },
    { headers: await authHeaders() }
  ).then(r => r.data)

export const commitFaculty = async (faculty) =>
  axios.post(`${BASE}/faculty/upload/commit`, { faculty }, { headers: await authHeaders() }).then(r => r.data)

// ── Courses ───────────────────────────────────────────────────────────────────
export const getCourses    = async (semester)       => axios.get(`${BASE}/courses/`,                         { headers: await authHeaders(), params: semester ? { semester } : {} }).then(r => r.data)
export const addCourse     = async (d)             => axios.post(`${BASE}/courses/add`, d,                  { headers: await authHeaders() }).then(r => r.data)
export const updateCourse  = async (code, prog, d) => axios.put(`${BASE}/courses/update/${code}/${prog}`, d, { headers: await authHeaders() }).then(r => r.data)
export const deleteCourse  = async (code, prog)    => axios.delete(`${BASE}/courses/delete/${code}/${prog}`, { headers: await authHeaders() }).then(r => r.data)

export const uploadCourses = async (file) => {
  const form = new FormData()
  form.append('file', file)
  const res = await axios.post(`${BASE}/courses/upload`, form, {
    headers: await authHeaders()
  })
  return res.data
}

export const extractSheet  = async (data) =>
  axios.post(`${BASE}/courses/upload/extract`, data, { headers: await authHeaders() }).then(r => r.data)

export const commitCourses = async (courses) =>
  axios.post(`${BASE}/courses/upload/commit`, { courses }, { headers: await authHeaders() }).then(r => r.data)

// ── Course Room Assignment ────────────────────────────────────────────────────
export const setCoursePreferredRoom = async (courseCode, program, prefs) => {
  if (typeof prefs === 'string' || prefs === null) {
    // Fallback for old callers if any
    return updateCourse(courseCode, program, { preferredRoom: prefs || null })
  }
  return updateCourse(courseCode, program, { 
    preferredRoomLec: prefs.lec?.length > 0 ? prefs.lec.join(', ') : null,
    preferredRoomLab: prefs.lab?.length > 0 ? prefs.lab.join(', ') : null,
    preferredRoom: null 
  })
}

export const bulkSetPreferredRooms = async (assignmentMap) => {
  const entries = Object.entries(assignmentMap)
  const results = await Promise.allSettled(
    entries.map(([key, prefs]) => {
      const [code, ...progParts] = key.split('_')
      const prog = progParts.join('_')
      return setCoursePreferredRoom(code, prog, prefs)
    })
  )
  const committed = results.filter(r => r.status === 'fulfilled').length
  const failed    = results
    .map((r, i) => r.status === 'rejected' ? { key: entries[i][0], reason: r.reason?.message } : null)
    .filter(Boolean)
  return { committed, failed }
}

// ── Settings ──────────────────────────────────────────────────────────────────
export const getRooms  = async ()  => axios.get(`${BASE}/settings/rooms`,  { headers: await authHeaders() }).then(r => r.data)
export const saveRooms = async (d) => axios.post(`${BASE}/settings/rooms`, d, { headers: await authHeaders() }).then(r => r.data)
export const getRoomUsage = async (semester) =>
  axios.get(`${BASE}/settings/rooms/usage`, {
    headers: await authHeaders(),
    params: semester && semester !== 'All' ? { semester } : {},
  }).then(r => r.data)
export const getDays   = async ()  => axios.get(`${BASE}/settings/days`,   { headers: await authHeaders() }).then(r => r.data)
export const saveDays  = async (d) => axios.post(`${BASE}/settings/days`,  d, { headers: await authHeaders() }).then(r => r.data)
export const getTime   = async ()  => axios.get(`${BASE}/settings/time`,   { headers: await authHeaders() }).then(r => r.data)
export const saveTime  = async (d) => axios.post(`${BASE}/settings/time`,  d, { headers: await authHeaders() }).then(r => r.data)
export const getSchedulingPolicy  = async ()  => axios.get(`${BASE}/settings/scheduling-policy`,  { headers: await authHeaders() }).then(r => r.data)
export const saveSchedulingPolicy = async (d) => axios.post(`${BASE}/settings/scheduling-policy`, d, { headers: await authHeaders() }).then(r => r.data)

// ── Schedule ──────────────────────────────────────────────────────────────────
// resume = { from: processId, freePhases: [phaseKey] } continues a failed attempt: the classes it already
// placed stay where they are, except the freePhases, which are solved again around the failed phase.
export const triggerSolve = async (
  semester,
  phaseOrder,
  lockedEvents = null,
  resume = null,
  assignmentStrategy = 'time_first',
  strictLoadPlan = false,
) => {
  const headers = await authHeaders()
  const useLoadFirst = assignmentStrategy === 'load_first'
  const loadFirstPayload = useLoadFirst
    ? { assignment_strategy: 'load_first', ...(strictLoadPlan ? { strict_load_plan: true } : {}) }
    : {}
  if (resume?.from) {
    return axios.post(`${BASE}/schedule/generate`, {
      ...(semester ? { semester } : {}),
      resume: { from: resume.from, free_phases: resume.freePhases || [] },
      // The full set of manual pins; the server swaps it in for the attempt's own.
      ...(Array.isArray(lockedEvents) && lockedEvents.length > 0 ? { locked_events: lockedEvents } : {}),
      ...loadFirstPayload,
    }, { headers }).then(r => r.data)
  }
  if (useLoadFirst || (Array.isArray(lockedEvents) && lockedEvents.length > 0)) {
    return axios.post(`${BASE}/schedule/generate`, {
      ...(semester ? { semester } : {}),
      ...(phaseOrder ? { phase_order: phaseOrder } : {}),
      ...(Array.isArray(lockedEvents) && lockedEvents.length > 0 ? { locked_events: lockedEvents } : {}),
      ...loadFirstPayload,
    }, { headers }).then(r => r.data)
  }
  return axios.get(`${BASE}/schedule/generate`, {
    headers,
    params: {
      ...(semester ? { semester } : {}),
      ...(phaseOrder ? { phase_order: phaseOrder.join(',') } : {}),
    },
  }).then(r => r.data)
}

// ── Faculty Load Plan ("Plan loads first" strategy) ───────────────────────────
export const getLoadPlan = async (semester) =>
  axios.get(`${BASE}/load-plan`, {
    headers: await authHeaders(),
    params: semester ? { semester } : {},
  }).then(r => r.data)

export const saveLoadPlan = async ({ semester, target_preps = 2, entries = {} }) =>
  axios.put(`${BASE}/load-plan`, {
    semester: semester || null,
    target_preps,
    entries,
  }, { headers: await authHeaders() }).then(r => r.data)

export const suggestLoadPlan = async ({ semester, target_preps = 2, entries = {}, save = false }) =>
  axios.post(`${BASE}/load-plan/suggest`, {
    semester: semester || null,
    target_preps,
    entries,
    save,
  }, { headers: await authHeaders() }).then(r => r.data)

export const deleteLoadPlan = async (semester) =>
  axios.delete(`${BASE}/load-plan`, {
    headers: await authHeaders(),
    params: semester ? { semester } : {},
  }).then(r => r.data)
export const getManualRequirements = async (semester, phaseOrder) =>
  axios.get(`${BASE}/schedule/manual/requirements`, {
    headers: await authHeaders(),
    params: {
      ...(semester ? { semester } : {}),
      ...(phaseOrder ? { phase_order: phaseOrder.join(',') } : {}),
    },
  }).then(r => r.data)
// preBooked: read-only classes that still count as occupied (e.g. what a failed attempt had placed).
export const getManualRecommendations = async ({ requirement, lockedEvents = [], preBooked = [], semester = null, includeCustom = false, faculty = null }) =>
  axios.post(`${BASE}/schedule/manual/recommend`, {
    requirement,
    locked_events: lockedEvents,
    ...(preBooked.length ? { pre_booked_events: preBooked } : {}),
    semester,
    include_custom: includeCustom,
    ...(faculty ? { faculty } : {}),
  }, { headers: await authHeaders() }).then(r => r.data)
export const getSchedulePhases = async () => axios.get(`${BASE}/schedule/phases`,                           { headers: await authHeaders() }).then(r => r.data)
export const getSolveStatus = async (pid)  => axios.get(`${BASE}/schedule/status/${pid}`,               { headers: await authHeaders() }).then(r => r.data)
export const respondSolveApproval = async (pid, approvalId, decision) =>
  axios.post(`${BASE}/schedule/approval/${pid}`, { approval_id: approvalId, decision }, { headers: await authHeaders() }).then(r => r.data)
export const getAttemptEvents = async (pid) => axios.get(`${BASE}/schedule/attempt/${pid}`,                { headers: await authHeaders() }).then(r => r.data)
export const getSolveFailure = async (pid) => axios.get(`${BASE}/schedule/failure/${pid}`,               { headers: await authHeaders() }).then(r => r.data)
export const cancelSolve    = async (pid)  => axios.delete(`${BASE}/schedule/cancel/${pid}`,             { headers: await authHeaders() }).then(r => r.data)
export const getDiagnostic  = async (semester) => axios.get(`${BASE}/schedule/diagnostic`,               { headers: await authHeaders(), params: semester ? { semester } : {} }).then(r => r.data)
export const getResult      = async ()     => axios.get(`${BASE}/schedule/result`,                      { headers: await authHeaders() }).then(r => r.data)
export const saveSchedule   = async (name, { academicYear, semester } = {}, events = null) => axios.post(`${BASE}/schedule/save`, { schedule_name: name, academic_year: academicYear || '', semester: semester || '', ...(events ? { events } : {}) }, { headers: await authHeaders() }).then(r => r.data)
export const restoreScheduleVersion = async (name, version) => axios.post(`${BASE}/schedule/final/${name}/restore/${version}`, {}, { headers: await authHeaders() }).then(r => r.data)
export const getScheduleVersionDiff = async (name, version) => axios.get(`${BASE}/schedule/final/${name}/diff/${version}`, { headers: await authHeaders() }).then(r => r.data)
export const listSaved      = async ()     => axios.get(`${BASE}/schedule/final`,                       { headers: await authHeaders() }).then(r => r.data)
export const loadSaved      = async (name) => axios.get(`${BASE}/schedule/final/${name}`,               { headers: await authHeaders() }).then(r => r.data)
export const deleteSaved    = async (name) => axios.delete(`${BASE}/schedule/final/${name}`,            { headers: await authHeaders() }).then(r => r.data)

// ── Schedule Finalization ─────────────────────────────────────────────────────
export const finalizeSchedule     = async (name) => axios.post(`${BASE}/schedule/final/${name}/finalize`, {}, { headers: await authHeaders() }).then(r => r.data)
export const unfinalizeSchedule   = async (name) => axios.post(`${BASE}/schedule/final/${name}/unfinalize`, {}, { headers: await authHeaders() }).then(r => r.data)
export const updateScheduleMeta   = async (name, d) => axios.put(`${BASE}/schedule/final/${name}/metadata`, d, { headers: await authHeaders() }).then(r => r.data)
export const getActiveSchedule    = async (academicYear, semester) => axios.get(`${BASE}/schedule/final/active`, { headers: await authHeaders(), params: { academic_year: academicYear, semester } }).then(r => r.data)
export const getPublishImpact     = async (academicYear, semester) => axios.get(`${BASE}/schedule/publish-impact`, { headers: await authHeaders(), params: { academic_year: academicYear, semester } }).then(r => r.data)

export const getSchedules = async (scheduleName = null) => {
  const headers = await authHeaders()
  if (!scheduleName) {
    const list = await axios.get(`${BASE}/schedule/final`, { headers }).then(r => r.data)
    // Backend now returns objects with metadata; extract names for backward compat
    const arr = Array.isArray(list) ? list : []
    const names = arr.map(s => typeof s === 'string' ? s : (s.id || s.name))
    return { names, schedules: arr }
  }
  const data = await axios.get(`${BASE}/schedule/final/${scheduleName}`, { headers }).then(r => r.data)
  return {
    name:   scheduleName,
    events: Array.isArray(data.schedule) ? data.schedule : [],
    academicYear: data.academicYear || '',
    semester: data.semester || '',
    finalized: data.finalized || false,
    version: data.version || 1,
    createdAt: data.createdAt,
    lastModified: data.lastModified,
    savedAt: data.savedAt,
    eventCount: data.eventCount || (Array.isArray(data.schedule) ? data.schedule.length : 0),
    versionHistory: data.versionHistory || [],
    // Present only while the live doc is a restored preview (see
    // POST /final/{name}/restore/{version} on the backend). Needed so the
    // UI can tell "actually saved as current" apart from "restored but
    // not yet saved" — without these, ScheduleViewPage has no way to know
    // a restore ever happened.
    restoredFromVersion: data.restoredFromVersion || null,
    restoredAt: data.restoredAt || null,
  }
}

// ── Overrides & Merges ────────────────────────────────────────────────────────
export const overrideSession = async (d) =>
  axios.post(`${BASE}/overrides/session`, d, { headers: await authHeaders() }).then(r => r.data)

export const mergeSession = async (idA, idB) =>
  axios.post(`${BASE}/merges/merge`, { id_a: idA, id_b: idB }, { headers: await authHeaders() }).then(r => r.data)

export const unmergeSession = async (scheduleId) =>
  axios.post(`${BASE}/merges/unmerge`, { schedule_id: scheduleId }, { headers: await authHeaders() }).then(r => r.data)

// ── Analytics ─────────────────────────────────────────────────────────────────
export const getAssignmentQuality    = async () => axios.get(`${BASE}/analytics/assignment-quality`,    { headers: await authHeaders() }).then(r => r.data)
export const getFacultyPreview       = async () => axios.get(`${BASE}/analytics/faculty-preview`,       { headers: await authHeaders() }).then(r => r.data)
export const getWorkload             = async () => axios.get(`${BASE}/analytics/workload`,              { headers: await authHeaders() }).then(r => r.data)
export const getScheduleDistribution = async () => axios.get(`${BASE}/analytics/schedule-distribution`, { headers: await authHeaders() }).then(r => r.data)
export const getDashboardStats       = async () => axios.get(`${BASE}/analytics/dashboard-stats`,       { headers: await authHeaders() }).then(r => r.data)
export const getPreDiagnostic        = async (semester) => axios.get(`${BASE}/analytics/pre-diagnostic`, { headers: await authHeaders(), params: semester ? { semester } : {} }).then(r => r.data)
export const getFacultySatisfaction  = async () => axios.get(`${BASE}/analytics/faculty-satisfaction`,  { headers: await authHeaders() }).then(r => r.data)
export const getRoomCompliance       = async () => axios.get(`${BASE}/analytics/room-compliance`,       { headers: await authHeaders() }).then(r => r.data)
export const updateCredentials = async (id, d) =>
  axios.put(`${BASE}/faculty/credentials/${id}`, d, { headers: await authHeaders() }).then(r => r.data)

// ── Role Management ───────────────────────────────────────────────────────────
// A faculty member can now hold multiple roles at once (e.g. Admin + Faculty).
// Valid combinations: Admin, Faculty, Admin+Faculty, Faculty+Coordinator.
// Invalid: Coordinator alone, Admin+Coordinator, Admin+Faculty+Coordinator.
// `role` is still sent (comma-joined) for any backend/legacy code that reads a single string field.
export const setFacultyRole = async (id, { isAdmin = false, isFaculty = false, isCoordinator = false, coordinatorProgram = null } = {}) => {
  const roles = [isAdmin && 'admin', isFaculty && 'faculty'].filter(Boolean)
  return axios.post(`${BASE}/faculty/role/${id}`, {
    isAdmin, isFaculty, isCoordinator, coordinatorProgram,
    role: roles.join(','), // legacy/back-compat field
  }, { headers: await authHeaders() }).then(r => r.data)
}

export const getFacultyRole = async (id) =>
  axios.get(`${BASE}/faculty/role/${id}`, { headers: await authHeaders() }).then(r => r.data)

// ── Block Config ──────────────────────────────────────────────────────────────
export const getBlockConfigs   = async (semester) => axios.get(`${BASE}/block-config/`,    { headers: await authHeaders(), params: semester ? { semester } : {} }).then(r => r.data)
export const saveBlockConfigs  = async (configs)  => axios.post(`${BASE}/block-config/`,   { configs }, { headers: await authHeaders() }).then(r => r.data)
export const applyBlockConfigs = async (semester) => axios.post(`${BASE}/block-config/apply`, { semester }, { headers: await authHeaders() }).then(r => r.data)

// ── Coordinator ───────────────────────────────────────────────────────────────
// `limit` is optional — pass it for background/dashboard polling so the
// query doesn't scan this program's entire schedule history every time.
// Omit it (as CoordMySchedulePage does) to get the full list.
export const coordListSchedules   = async (limit)  => axios.get(`${BASE}/coordinator/schedule/list`, { headers: await authHeaders(), params: limit ? { limit } : {} }).then(r => r.data)
export const coordGetScheduleCounts = async ()     => axios.get(`${BASE}/coordinator/schedule/counts`, { headers: await authHeaders() }).then(r => r.data)
// resume = { from, freePhases } continues a failed attempt; policyOverride = { GROUP: { setting: value } } changes the
// placement rules for THIS generation only (the server never saves it).
export const coordGenerate = async (sem, phaseOrder, lockedEvents = null, { resume = null, policyOverride = null, assignmentStrategy = 'time_first', strictLoadPlan = false } = {}) =>
  axios.post(`${BASE}/coordinator/schedule/generate`, {
    semester: sem,
    ...(phaseOrder && !resume?.from ? { phase_order: phaseOrder } : {}),
    ...(Array.isArray(lockedEvents) && lockedEvents.length > 0 ? { locked_events: lockedEvents } : {}),
    ...(resume?.from ? { resume: { from: resume.from, free_phases: resume.freePhases || [] } } : {}),
    ...(policyOverride && Object.keys(policyOverride).length > 0 ? { policy_override: policyOverride } : {}),
    ...(assignmentStrategy && assignmentStrategy !== 'time_first' ? { assignment_strategy: assignmentStrategy } : {}),
    ...(strictLoadPlan ? { strict_load_plan: true } : {}),
  }, { headers: await authHeaders() }).then(r => r.data)
export const coordGetManualRequirements = async (semester, phaseOrder) =>
  axios.get(`${BASE}/coordinator/schedule/manual/requirements`, {
    headers: await authHeaders(),
    params: {
      ...(semester ? { semester } : {}),
      ...(phaseOrder ? { phase_order: phaseOrder.join(',') } : {}),
    },
  }).then(r => r.data)
// preBooked: read-only classes that still count as occupied (what a failed attempt had placed).
export const coordGetManualRecommendations = async ({ requirement, lockedEvents = [], preBooked = [], semester = null, includeCustom = false, faculty = null }) =>
  axios.post(`${BASE}/coordinator/schedule/manual/recommend`, {
    requirement,
    locked_events: lockedEvents,
    ...(preBooked.length ? { pre_booked_events: preBooked } : {}),
    semester,
    include_custom: includeCustom,
    ...(faculty ? { faculty } : {}),
  }, { headers: await authHeaders() }).then(r => r.data)
export const getCoordSchedulePhases = async () => axios.get(`${BASE}/coordinator/schedule/phases`, { headers: await authHeaders() }).then(r => r.data)
export const coordGetFailure = async (pid) => axios.get(`${BASE}/coordinator/schedule/failure/${pid}`, { headers: await authHeaders() }).then(r => r.data)
export const coordGetAttemptEvents = async (pid) => axios.get(`${BASE}/coordinator/schedule/attempt/${pid}`, { headers: await authHeaders() }).then(r => r.data)
export const coordSolveStatus     = async (pid)  => axios.get(`${BASE}/coordinator/schedule/status/${pid}`, { headers: await authHeaders() }).then(r => r.data)
export const coordGetResult       = async ()     => axios.get(`${BASE}/coordinator/schedule/result`,      { headers: await authHeaders() }).then(r => r.data)
export const coordCancelSolve     = async (pid)  => axios.delete(`${BASE}/coordinator/schedule/cancel/${pid}`, { headers: await authHeaders() }).then(r => r.data)
export const coordSaveSchedule    = async (d)    => axios.post(`${BASE}/coordinator/schedule/save`, d,    { headers: await authHeaders() }).then(r => r.data)
export const coordLoadSchedule    = async (id)   => axios.get(`${BASE}/coordinator/schedule/${id}`,       { headers: await authHeaders() }).then(r => r.data)
export const coordDeleteSchedule  = async (id)   => axios.delete(`${BASE}/coordinator/schedule/${id}`,    { headers: await authHeaders() }).then(r => r.data)
export const coordRenameSchedule  = async (id,d) => axios.patch(`${BASE}/coordinator/schedule/${id}/rename`, d, { headers: await authHeaders() }).then(r => r.data)
export const renameAdminSchedule  = async (name, newName) => axios.patch(`${BASE}/schedule/rename/${encodeURIComponent(name)}`, { newName }, { headers: await authHeaders() }).then(r => r.data)
export const coordDuplicateSchedule = async (id,d) => axios.post(`${BASE}/coordinator/schedule/${id}/duplicate`, d, { headers: await authHeaders() }).then(r => r.data)
export const coordSubmitSchedule  = async (id)   => axios.post(`${BASE}/coordinator/schedule/${id}/submit`, {}, { headers: await authHeaders() }).then(r => r.data)
export const coordUnsubmitSchedule = async (id)  => axios.post(`${BASE}/coordinator/schedule/${id}/unsubmit`, {}, { headers: await authHeaders() }).then(r => r.data)
// Save-in-place (editor) — unlike coordSaveSchedule above (which always mints a new draft),
// this persists edits back onto the SAME schedule doc and archives a version when content changed.
export const coordSaveScheduleInPlace = async (id, events = null) => axios.put(`${BASE}/coordinator/schedule/${id}`, events ? { events } : {}, { headers: await authHeaders() }).then(r => r.data)
export const coordOverrideSession = async (scheduleId, d) =>
  axios.post(`${BASE}/coordinator/schedule/${scheduleId}/override`, d, { headers: await authHeaders() }).then(r => r.data)
export const coordRestoreScheduleVersion = async (scheduleId, version) =>
  axios.post(`${BASE}/coordinator/schedule/${scheduleId}/restore/${version}`, {}, { headers: await authHeaders() }).then(r => r.data)
export const coordGetScheduleVersionDiff = async (scheduleId, version) =>
  axios.get(`${BASE}/coordinator/schedule/${scheduleId}/diff/${version}`, { headers: await authHeaders() }).then(r => r.data)
export const coordGetRooms        = async ()     => axios.get(`${BASE}/coordinator/rooms`,                { headers: await authHeaders() }).then(r => r.data)
export const coordGetFaculty      = async (includeArchived = false) => axios.get(`${BASE}/coordinator/faculty`, { headers: await authHeaders(), params: { include_archived: includeArchived } }).then(r => r.data)
export const coordGetFacultyCommitments = async () => axios.get(`${BASE}/coordinator/faculty/commitments`, { headers: await authHeaders() }).then(r => r.data)
export const coordGetSelectedFaculty = async () => axios.get(`${BASE}/coordinator/faculty/selected`, { headers: await authHeaders() }).then(r => r.data)
export const coordSelectFaculty   = async (d) => axios.post(`${BASE}/coordinator/faculty/select`, d, { headers: await authHeaders() }).then(r => r.data)
export const coordUpdateFaculty   = async (facultyId, d) => axios.put(`${BASE}/coordinator/faculty/${encodeURIComponent(facultyId)}`, d, { headers: await authHeaders() }).then(r => r.data)
export const coordGetLoadPlan     = async (semester) => axios.get(`${BASE}/coordinator/load-plan`, { headers: await authHeaders(), params: semester ? { semester } : {} }).then(r => r.data)
export const coordSaveLoadPlan    = async ({ semester, target_preps = 2, entries = {} }) =>
  axios.put(`${BASE}/coordinator/load-plan`, { semester: semester || null, target_preps, entries }, { headers: await authHeaders() }).then(r => r.data)
export const coordSuggestLoadPlan = async ({ semester, target_preps = 2, entries = {}, save = false }) =>
  axios.post(`${BASE}/coordinator/load-plan/suggest`, { semester: semester || null, target_preps, entries, save }, { headers: await authHeaders() }).then(r => r.data)
export const coordDeleteLoadPlan  = async (semester) =>
  axios.delete(`${BASE}/coordinator/load-plan`, { headers: await authHeaders(), params: semester ? { semester } : {} }).then(r => r.data)
export const coordSelectRooms     = async (d)    => axios.post(`${BASE}/coordinator/rooms/select`, d,     { headers: await authHeaders() }).then(r => r.data)
export const coordGetSelectedRooms = async ()    => axios.get(`${BASE}/coordinator/rooms/selected`,       { headers: await authHeaders() }).then(r => r.data)
export const coordGetCourses      = async ()     => axios.get(`${BASE}/coordinator/courses`,              { headers: await authHeaders() }).then(r => r.data)
export const coordCheckTurn       = async ()     => axios.get(`${BASE}/coordinator/queue/my-turn`,        { headers: await authHeaders() }).then(r => r.data)
export const coordGetSettings     = async ()     => axios.get(`${BASE}/coordinator/settings`,             { headers: await authHeaders() }).then(r => r.data)
export const coordGetSubmittedSchedule = async (includeEvents = false) => axios.get(`${BASE}/coordinator/queue/submitted-schedule`, { headers: await authHeaders(), params: includeEvents ? { include_events: true } : {} }).then(r => r.data)
// Analytics (coordinator-scoped: own program only, read from the saved schedule doc — never the shared in-memory buffer)
export const coordGetAnalyticsOverview = async ()   => axios.get(`${BASE}/coordinator/analytics/overview`,            { headers: await authHeaders() }).then(r => r.data)
export const coordGetAnalytics         = async (id) => axios.get(`${BASE}/coordinator/analytics/schedule/${id}`,    { headers: await authHeaders() }).then(r => r.data)

// ── Queue Management (Admin) ──────────────────────────────────────────────────
export const createQueue     = async (d)       => axios.post(`${BASE}/queue/create`, d,           { headers: await authHeaders() }).then(r => r.data)
export const listQueues      = async ()        => axios.get(`${BASE}/queue/list`,                 { headers: await authHeaders() }).then(r => r.data)
export const getQueueAuditLogs = async (qId)   => axios.get(`${BASE}/queue/${qId}/audit-logs`,    { headers: await authHeaders() }).then(r => r.data)
export const getQueue        = async (id)      => axios.get(`${BASE}/queue/${id}`,                { headers: await authHeaders() }).then(r => r.data)
export const reorderQueue    = async (id, d)   => axios.patch(`${BASE}/queue/${id}/reorder`, d,   { headers: await authHeaders() }).then(r => r.data)
export const skipProgram     = async (id, prog)=> axios.post(`${BASE}/queue/${id}/skip/${prog}`,{},{ headers: await authHeaders() }).then(r => r.data)
export const advanceQueue    = async (id)      => axios.post(`${BASE}/queue/${id}/advance`, {},    { headers: await authHeaders() }).then(r => r.data)
export const finishQueue     = async (id)      => axios.post(`${BASE}/queue/${id}/finish`, {},     { headers: await authHeaders() }).then(r => r.data)
export const deleteQueue     = async (id)      => axios.delete(`${BASE}/queue/${id}`,              { headers: await authHeaders() }).then(r => r.data)

// ── Approval (Admin) ─────────────────────────────────────────────────────────
export const getSubmittedSchedules  = async ()     => axios.get(`${BASE}/approval/submitted`,                   { headers: await authHeaders() }).then(r => r.data)
export const getSubmittedSchedule   = async (id)   => axios.get(`${BASE}/approval/schedule/${id}`,              { headers: await authHeaders() }).then(r => r.data)
export const approveSchedule        = async (id)   => axios.post(`${BASE}/approval/schedule/${id}/approve`, {}, { headers: await authHeaders() }).then(r => r.data)
export const unapproveSchedule      = async (id, fb) => axios.post(`${BASE}/approval/schedule/${id}/unapprove`, { feedback: fb }, { headers: await authHeaders() }).then(r => r.data)
export const rejectSchedule         = async (id,d) => axios.post(`${BASE}/approval/schedule/${id}/reject`, d,   { headers: await authHeaders() }).then(r => r.data)
export const getMasterSchedule      = async (qid)  => axios.get(`${BASE}/approval/master/${qid}`,               { headers: await authHeaders() }).then(r => r.data)
export const unfinalizeMasterSchedule = async (qid)  => axios.post(`${BASE}/approval/master/${qid}/unfinalize`, {}, { headers: await authHeaders() }).then(r => r.data)
export const finalizeMasterSchedule = async (qid)  => axios.post(`${BASE}/approval/master/${qid}/finalize`, {}, { headers: await authHeaders() }).then(r => r.data)
export const getMasterPublishImpact = async (qid)  => axios.get(`${BASE}/approval/master/${qid}/publish-impact`, { headers: await authHeaders() }).then(r => r.data)
export const adminEditMasterSchedule = async (qid,d) => axios.put(`${BASE}/approval/master/${qid}/edit`, d, { headers: await authHeaders() }).then(r => r.data)
export const adminEditSchedule      = async (id,d) => axios.put(`${BASE}/approval/schedule/${id}/edit`, d,      { headers: await authHeaders() }).then(r => r.data)

// --- Queue Chat/Notes ---
export const getQueueMessages = async (queueId) => {
  const headers = await authHeaders()
  return axios.get(`${BASE}/queue/${queueId}/messages`, { headers }).then(r => r.data)
}
export const postQueueMessage = async (queueId, message, sender) => {
  const headers = await authHeaders()
  return axios.post(`${BASE}/queue/${queueId}/messages`, { message, sender }, { headers }).then(r => r.data)
}

// ── Tours (seen state lives on the backend so it follows the account, not the browser) ──
export const getTourStatus = async ()                  => axios.get(`${BASE}/tours/status`, { headers: await authHeaders() }).then(r => r.data)
export const markTourSeen  = async (tourId, skipAll = false) => axios.post(`${BASE}/tours/seen`, { tourId, skipAll }, { headers: await authHeaders() }).then(r => r.data)

// ── Manual plans (saved plans + savepoints, synced across devices) ────────────
export const mpList           = async ()           => axios.get(`${BASE}/manual-plans/`,                         { headers: await authHeaders() }).then(r => r.data)
export const mpCreate         = async (d)          => axios.post(`${BASE}/manual-plans/`, d,                     { headers: await authHeaders() }).then(r => r.data)
export const mpGet            = async (id)         => axios.get(`${BASE}/manual-plans/${id}`,                    { headers: await authHeaders() }).then(r => r.data)
export const mpPushState      = async (id, d)      => axios.put(`${BASE}/manual-plans/${id}/state`, d,           { headers: await authHeaders() }).then(r => r.data)
export const mpRename         = async (id, name)   => axios.patch(`${BASE}/manual-plans/${id}`, { name },        { headers: await authHeaders() }).then(r => r.data)
export const mpDelete         = async (id)         => axios.delete(`${BASE}/manual-plans/${id}`,                 { headers: await authHeaders() }).then(r => r.data)
export const mpAddSavepoint   = async (id, d)      => axios.post(`${BASE}/manual-plans/${id}/savepoints`, d,     { headers: await authHeaders() }).then(r => r.data)
export const mpGetSavepoint   = async (id, spId)   => axios.get(`${BASE}/manual-plans/${id}/savepoints/${spId}`, { headers: await authHeaders() }).then(r => r.data)
export const mpDeleteSavepoint = async (id, spId)  => axios.delete(`${BASE}/manual-plans/${id}/savepoints/${spId}`, { headers: await authHeaders() }).then(r => r.data)