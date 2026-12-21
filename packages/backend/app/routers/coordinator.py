import hashlib
import json
import re
import uuid
from collections import defaultdict
from datetime import datetime
from fastapi import APIRouter, Depends, BackgroundTasks, HTTPException, Query
from pydantic import BaseModel
from google.cloud import firestore

from app.core.coordinator_auth import coordinator_only
from app.core.auth import admin_only
from app.core.departments import DEFAULT_DEPARTMENT, belongs_to_dept, scoped_doc_id, user_dept
from app.core.firebase import db, get_courses, get_rooms, get_time, get_days, get_faculty, refresh_faculty_cache
from app.core.globals import (
    get_schedule_dict, set_schedule_dict, get_compliance_report,
    process_departments, progress_state, running_processes, cancel_flags, failure_details,
)
from app.core.scheduler import (generate_coordinator_schedule, validate_phase_order, DEFAULT_PHASE_ORDER,
                                check_policy_override, prepare_resume, ResumeError, get_partial, last_policy_override)
from app.core.event_cache import event_cache
from app.core.audit import log_audit_event, log_activity, diff_fields
from app.core.unit_balancing import evaluate_workload
# Reuse the admin analytics helpers so coordinator numbers match the dean's.
# ADJUST THIS ONE LINE if analytics.py lives somewhere other than app/routers/.
from app.routers import analytics as _an

router = APIRouter()

class GenerateScheduleRequest(BaseModel):
    # None (the default) means "use the tested default order" end-to-end —
    # this field is entirely opt-in.
    phase_order: list[str] | None = None
    locked_events: list[dict] | None = None
    # Continue a failed attempt of this program: {"from": process_id, "free_phases": [phase]}.
    resume: dict | None = None
    # Placement-rule exceptions for THIS generation only: {group: {setting: value}}. Never saved.
    policy_override: dict | None = None
    # Optional program-scoped Load Plan mode ("time_first" | "load_first")
    assignment_strategy: str = "time_first"
    strict_load_plan: bool = False

class SaveScheduleRequest(BaseModel):
    name: str

class RenameRequest(BaseModel):
    name: str

class DuplicateRequest(BaseModel):
    name: str

class RoomSelectionRequest(BaseModel):
    lecture: list = []
    lab: list = []

class FacultyPoolRequest(BaseModel):
    faculty: list[str] = []
    allowMinorsDeptWide: bool = True

class CoordFacultyUpdateRequest(BaseModel):
    specializations: list[dict] | None = None
    deloading: list[dict] | None = None

class CoordLoadPlanSaveRequest(BaseModel):
    semester: str | None = None
    target_preps: int = 2
    entries: dict = {}

class CoordLoadPlanSuggestRequest(BaseModel):
    semester: str | None = None
    target_preps: int = 2
    entries: dict = {}
    save: bool = False


def _get_selected_faculty(program: str, dept: str) -> tuple[list[str], bool]:
    doc = db.collection("coordinator_faculty_selections").document(scoped_doc_id(program, dept)).get()
    if doc.exists:
        d = doc.to_dict() or {}
        facs = [str(x).strip() for x in (d.get("faculty") or []) if str(x).strip()]
        allow_minors = bool(d.get("allowMinorsDeptWide", True))
        return facs, allow_minors
    return [], True

def _get_active_queue(department: str = "CCS"):
    queues = db.collection("coordinator_queues").where("status", "==", "active").get()
    for q in queues:
        data = q.to_dict()
        if belongs_to_dept(data, department):
            return q.id, data
    return None, None

def _set_program_status(queue_id: str, program: str, new_status: str, only_if: str = None):
    """Update a single program's entry in a queue's flat programStatus map
    without clobbering the rest of it. Used to keep coordinators from being
    blind to what everyone else in the queue is actually doing right now
    (waiting / active / generating / submitted), not just whose turn it is.
    If only_if is given, the write is skipped unless the program's current
    status matches it — avoids stomping a newer status with a stale one."""
    if not queue_id:
        return
    doc_ref = db.collection("coordinator_queues").document(queue_id)
    doc = doc_ref.get()
    if not doc.exists:
        return
    data = doc.to_dict()
    if only_if is not None and data.get("programStatus", {}).get(program) != only_if:
        return
    doc_ref.update({
        f"programStatus.{program}": new_status,
        "updatedAt": (datetime.utcnow().isoformat() + "Z")
    })

def _verify_schedule_ownership(schedule_id: str, program: str, dept: str | None = None):
    doc_ref = db.collection("coordinator_schedules").document(schedule_id)
    doc = doc_ref.get()
    if not doc.exists:
        raise HTTPException(status_code=404, detail="Schedule not found")
    data = doc.to_dict()
    if data.get("programCode") != program:
        raise HTTPException(status_code=403, detail="Not authorized to access this schedule")
    if dept is not None and not belongs_to_dept(data, dept):
        raise HTTPException(status_code=403, detail="Not authorized to access this schedule")
    return doc_ref, data

def _require_editable(data: dict):
    """Editing (overrides, save-in-place, restore) is only allowed while a
    schedule is still a draft — once submitted it's awaiting admin review
    and shouldn't shift under them; once approved it's part of the master
    schedule."""
    if data.get("status") != "draft":
        raise HTTPException(status_code=400, detail="Only draft schedules can be edited")

# ── Merged-block helpers (ported from overrides.py — same rules, so a
#    coordinator's merge detection matches what the admin editor sees for
#    the same event shape) ───────────────────────────────────────────────

def _is_merged_id(schedule_id) -> bool:
    return bool(re.search(r'-[A-Z]$', str(schedule_id or '')))

def _base_merged_id(schedule_id) -> str:
    return re.sub(r'-[A-Z]$', '', str(schedule_id or ''))

def _are_merged_partners(ev_a: dict, ev_b: dict) -> bool:
    if not ev_a or not ev_b:
        return False
    if (
        ev_a.get("courseCode") and ev_a.get("courseCode") == ev_b.get("courseCode")
        and ev_a.get("program") and ev_a.get("program") == ev_b.get("program")
        and str(ev_a.get("year", "")) == str(ev_b.get("year", ""))
        and ev_a.get("block") != ev_b.get("block")
        and ev_a.get("room") and ev_a.get("room") not in ("TBA", "Online")
        and ev_a.get("room") == ev_b.get("room")
        and ev_a.get("day") and ev_a.get("day") == ev_b.get("day")
        and ev_a.get("period") and ev_a.get("period") == ev_b.get("period")
    ):
        return True
    sid_a = str(ev_a.get("schedule_id", ""))
    sid_b = str(ev_b.get("schedule_id", ""))
    if _is_merged_id(sid_a) and _is_merged_id(sid_b):
        return _base_merged_id(sid_a) == _base_merged_id(sid_b)
    return False

# ── Version-history helpers (ported from schedule.py's admin editor — same
#    fingerprint/diff logic, adapted for the coordinator doc shape: events
#    live in a flat `schedule` field on `coordinator_schedules/{id}` rather
#    than an `events` subcollection, but snapshots still get their own
#    `versions` subcollection so the parent doc stays small) ─────────────

_FINGERPRINT_FIELDS = ("schedule_id", "room", "faculty", "day", "period",
                       "courseCode", "block", "session", "year", "program")

def _event_fingerprint(events):
    """Sort-stable hash of every event's mutable fields."""
    rows = sorted(
        [{k: e.get(k) for k in _FINGERPRINT_FIELDS} for e in events],
        key=lambda r: str(r.get("schedule_id", ""))
    )
    return hashlib.md5(json.dumps(rows, sort_keys=True).encode()).hexdigest()

def _write_version_snapshot(doc_ref, version: int, events: list):
    doc_ref.collection("versions").document(str(version)).set({
        "version": version,
        "schedule": events,
    })

def _read_version_snapshot(doc_ref, version: int):
    snap = doc_ref.collection("versions").document(str(version)).get()
    if not snap.exists:
        return None
    return snap.to_dict().get("schedule")

def _prune_version_snapshots(doc_ref, keep_versions: set):
    """Delete stored snapshots that fell out of the trimmed (last-10)
    versionHistory list, so the versions subcollection doesn't grow forever."""
    for doc in doc_ref.collection("versions").stream():
        try:
            v = int(doc.id)
        except ValueError:
            continue
        if v not in keep_versions:
            doc.reference.delete()

# Fields never worth surfacing in a changelog even if their value differs.
_DIFF_IGNORED_FIELDS = {"schedule_id"}

# Preferred display order for changed fields within a modified session.
_DIFF_FIELD_ORDER = ("courseCode", "block", "session", "program", "year",
                     "faculty", "room", "day", "period")

def _values_differ(a, b) -> bool:
    if a is None and b is None:
        return False
    return str(a) != str(b)

def _session_summary(ev: dict) -> dict:
    return {k: v for k, v in ev.items() if k not in _DIFF_IGNORED_FIELDS}

def _diff_events(before: list, after: list) -> dict:
    before_map = {str(e.get("schedule_id")): e for e in (before or []) if e.get("schedule_id") is not None}
    after_map  = {str(e.get("schedule_id")): e for e in (after or [])  if e.get("schedule_id") is not None}

    added_ids   = [k for k in after_map if k not in before_map]
    removed_ids = [k for k in before_map if k not in after_map]

    def _sort_key(field):
        try:
            return (0, _DIFF_FIELD_ORDER.index(field))
        except ValueError:
            return (1, field)

    modified = []
    for k, a in after_map.items():
        b = before_map.get(k)
        if b is None:
            continue
        fields = (set(a.keys()) | set(b.keys())) - _DIFF_IGNORED_FIELDS
        changed_fields = sorted(
            (f for f in fields if _values_differ(b.get(f), a.get(f))),
            key=_sort_key
        )
        if not changed_fields:
            continue
        changes = {f: {"from": b.get(f), "to": a.get(f)} for f in changed_fields}
        modified.append({**_session_summary(a), "changes": changes})

    return {
        "added":         [_session_summary(after_map[k]) for k in added_ids],
        "removed":       [_session_summary(before_map[k]) for k in removed_ids],
        "modified":      modified,
        "addedCount":    len(added_ids),
        "removedCount":  len(removed_ids),
        "modifiedCount": len(modified),
        "unchangedCount": len(after_map) - len(added_ids) - len(modified),
    }

@router.get("/schedule/list")
def list_schedules(
    user: dict = Depends(coordinator_only),
    # Optional cap for callers that don't need the full history — the
    # coordinator dashboard's background poll passes this so it isn't
    # reading every draft/duplicate/rejected schedule this program has
    # ever created on every refresh; the full "My Schedules" page still
    # calls this with no limit, since it deliberately shows everything,
    # grouped by term, and only fetches on its own page load (not on a
    # repeating timer).
    limit: int = Query(None, ge=1, le=200),
):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    if not program:
        raise HTTPException(status_code=400, detail="User missing coordinatorProgram")

    docs = db.collection("coordinator_schedules").where("programCode", "==", program).stream()

    schedules = []
    for doc in docs:
        data = doc.to_dict()
        if not belongs_to_dept(data, dept):
            continue
        schedules.append({
            "id": doc.id,
            "name": data.get("name"),
            "status": data.get("status"),
            "programCode": data.get("programCode"),
            "createdAt": data.get("createdAt"),
            "eventCount": len(data.get("schedule", [])),
            "academicYear": data.get("academicYear"),
            "semester": data.get("semester"),
            "rejectionFeedback": data.get("rejectionFeedback"),
            "unfinalizedNote": data.get("unfinalizedNote")
        })
        if limit and len(schedules) >= limit:
            break
    return schedules

@router.get("/schedule/counts")
def get_schedule_counts(user: dict = Depends(coordinator_only)):
    """Status breakdown for the dashboard's stat card scoped to this program & department."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    if not program:
        raise HTTPException(status_code=400, detail="User missing coordinatorProgram")

    docs = (
        db.collection("coordinator_schedules")
        .where("programCode", "==", program)
        .select(["status", "department"])
        .stream()
    )
    total = drafts = submitted = approved = 0
    for d in docs:
        data = d.to_dict() or {}
        if not belongs_to_dept(data, dept):
            continue
        total += 1
        st = data.get("status")
        if st == "draft":
            drafts += 1
        elif st == "submitted":
            submitted += 1
        elif st == "approved":
            approved += 1

    return {"total": total, "drafts": drafts, "submitted": submitted, "approved": approved}

def _is_active(v):
    # Legacy/completed states: -2 cancelled, -1 failed (int), 100 complete.
    # A dict value means a *detailed* failure payload (see scheduler.py) —
    # it's a terminal state too, not "still running", but it can't be
    # compared with 0 <= v < 100 since it isn't a number.
    if isinstance(v, dict):
        return False
    return 0 <= v < 100

@router.post("/schedule/generate")
def generate(background_tasks: BackgroundTasks,
             req: GenerateScheduleRequest = GenerateScheduleRequest(),
             user: dict = Depends(coordinator_only)):
    is_running = any(_is_active(v) for v in progress_state.values()) or bool(running_processes)
    if is_running:
        raise HTTPException(status_code=409, detail="Solver is already running")

    if req.phase_order:
        try:
            validate_phase_order(req.phase_order)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    
    queue_id, queue_doc = _get_active_queue(dept)
    if not queue_id:
        raise HTTPException(status_code=400, detail="No active queue found")

    semester = queue_doc.get("semester")
    academic_year = queue_doc.get("academicYear")
    if not semester:
        raise HTTPException(status_code=400, detail="Active queue has no semester configured. Contact the admin.")

    current_index = queue_doc.get("currentTurnIndex", 0)
    queue = queue_doc.get("queue", [])
    
    if not queue:
        raise HTTPException(status_code=400, detail="Active queue is empty")
        
    if current_index >= len(queue):
        raise HTTPException(status_code=400, detail="Queue index out of bounds")
        
    current_program = queue[current_index]
    if current_program != program:
        raise HTTPException(status_code=403, detail=f"Not your turn. It is currently {current_program}'s turn.")

    # This run's rule exceptions are checked the way a save would be, but never saved. Check before the
    # queue status flips to "generating", so a refusal doesn't leave it stuck there.
    policy_override = req.policy_override or None
    if policy_override:
        t = get_time(dept)
        _, problems = check_policy_override(policy_override, get_days(dept), t.get("start_time", 7), t.get("end_time", 21), department=dept)
        if problems:
            raise HTTPException(status_code=400, detail="\n".join(problems))

    # Continue a failed attempt of this program instead of starting over.
    phase_order, locked_events, resume = req.phase_order, req.locked_events, None
    if isinstance(req.resume, dict) and req.resume.get("from"):
        try:
            phase_order, resume = prepare_resume(req.resume, semester, owner=program, locked_events=req.locked_events, department=dept)
        except ResumeError as e:
            raise HTTPException(status_code=e.status, detail=e.detail)
        locked_events = None

    # So the rest of the queue can see you're actually running the solver
    # right now, not just sitting on your turn.
    _set_program_status(queue_id, program, "generating")

    pre_booked_events = []
    approved_docs = db.collection("coordinator_schedules") \
        .where("queueId", "==", queue_id) \
        .where("status", "==", "approved") \
        .stream()
    for doc in approved_docs:
        data = doc.to_dict()
        if not belongs_to_dept(data, dept):
            continue
        pre_booked_events.extend(data.get("schedule", []))

    selected_rooms = None
    room_doc = db.collection("coordinator_room_selections").document(scoped_doc_id(program, dept)).get()
    if room_doc.exists:
        selected_rooms = room_doc.to_dict()
        selected_rooms.pop("updatedAt", None)
        selected_rooms.pop("department", None)

    selected_faculty, allow_minors_dept_wide = _get_selected_faculty(program, dept)
    strategy = "load_first" if req.assignment_strategy == "load_first" else "time_first"

    for stale in [k for k in failure_details if k not in running_processes and process_departments.get(k, "CCS") == dept]:
        failure_details.pop(stale, None)    # nothing is running for this dept, so old diagnostics are stale
    process_id = str(uuid.uuid4())
    process_departments[process_id] = dept
    progress_state[process_id] = 0  
    background_tasks.add_task(
        generate_coordinator_schedule,
        process_id, program, semester, selected_rooms, pre_booked_events, phase_order, locked_events,
        resume, policy_override, dept,
        selected_faculty or None, allow_minors_dept_wide, strategy, bool(req.strict_load_plan),
    )

    log_audit_event(queue_id, "GENERATION_STARTED", user, target_program=program, details=f"Started generating schedule")
    return {"process_id": process_id, "status": "started", "semester": semester, "academicYear": academic_year}

def _coord_manual_context(program: str, department: str = DEFAULT_DEPARTMENT, fallback_semester: str = None):
    """Load active queue semester, pre_booked_events, and selected_rooms for a coordinator."""
    queue_id, queue_doc = _get_active_queue(department)
    semester = (queue_doc.get("semester") if queue_doc else None) or fallback_semester
    pre_booked_events = []
    if queue_id:
        approved_docs = db.collection("coordinator_schedules") \
            .where("queueId", "==", queue_id) \
            .where("status", "==", "approved") \
            .stream()
        for doc in approved_docs:
            data = doc.to_dict()
            if not belongs_to_dept(data, department):
                continue
            # Tagged so the manual modal can draw other programs' approved classes apart from this schedule.
            pre_booked_events.extend(dict(ev, _source="approved") for ev in data.get("schedule", []))
    selected_rooms = None
    room_doc = db.collection("coordinator_room_selections").document(scoped_doc_id(program, department)).get()
    if room_doc.exists:
        selected_rooms = room_doc.to_dict()
        selected_rooms.pop("updatedAt", None)
        selected_rooms.pop("department", None)
    return semester, selected_rooms, pre_booked_events


@router.get("/schedule/manual/requirements")
def get_coord_manual_requirements(
    semester: str = None, phase_order: str = None, user: dict = Depends(coordinator_only)
):
    """Ordered course-block requirements for a coordinator's Interactive / Manual placement mode."""
    from app.core.manual_placer import list_manual_requirements
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    sem, selected_rooms, pre_booked = _coord_manual_context(program, department=dept, fallback_semester=semester)
    order_list = [p for p in phase_order.split(",") if p] if phase_order else None
    return list_manual_requirements(
        semester=sem,
        program=program,
        selected_rooms=selected_rooms,
        phase_order=order_list,
        pre_booked_events=pre_booked,
        department=dept,
    )


@router.post("/schedule/manual/recommend")
def post_coord_manual_recommend(data: dict, user: dict = Depends(coordinator_only)):
    """Compute conflict-free placement recommendations for one coordinator requirement."""
    from app.core.manual_placer import recommend_for_requirement
    req_spec = data.get("requirement")
    if not isinstance(req_spec, dict) or not req_spec.get("courseCode"):
        raise HTTPException(status_code=400, detail="Missing or invalid 'requirement' payload.")
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    sem, selected_rooms, pre_booked = _coord_manual_context(program, department=dept, fallback_semester=data.get("semester"))
    # Read-only extras that still count as occupied, e.g. the classes a failed attempt of theirs placed.
    extra = data.get("pre_booked_events")
    if isinstance(extra, list):
        pre_booked = pre_booked + [e for e in extra if isinstance(e, dict)]
    return recommend_for_requirement(
        req_spec=req_spec,
        locked_events=data.get("locked_events") or [],
        semester=sem,
        program=program,
        selected_rooms=selected_rooms,
        pre_booked_events=pre_booked,
        include_custom=bool(data.get("include_custom", False)),
        department=dept,
        faculty_name=data.get("faculty") or None,
    )


@router.get("/schedule/failure/{process_id}")
def get_coord_failure(process_id: str, user: dict = Depends(coordinator_only)):
    """Why a solve failed: title, reasons, notes and the fixes the page can offer. null if there is nothing."""
    dept = user_dept(user)
    if process_id in process_departments and process_departments[process_id] != dept:
        raise HTTPException(status_code=403, detail="Process belongs to another department.")
    return {"failure": failure_details.get(process_id)}


@router.get("/schedule/attempt/{process_id}")
def get_coord_attempt(process_id: str, user: dict = Depends(coordinator_only)):
    """Classes this coordinator's failed attempt had already placed, as read-only context for manual placement.
    Only their own attempts are readable. Their manual pins are left out: the page already has those."""
    part = get_partial(process_id, owner=user.get("coordinatorProgram"), department=user_dept(user))
    if not part:
        raise HTTPException(
            status_code=410,
            detail="That attempt's progress is no longer available. The server restarted or a newer "
                   "attempt replaced it. Start over instead.")
    internal = ("_start_slot", "_duration", "_room_type", "_room_idx", "_locked", "_resumed", "_phase")
    events = []
    for e in part["events"]:
        if e.get("manualLocked"):
            continue
        ev = {k: v for k, v in e.items() if k not in internal}
        ev["_locked"] = False
        ev["_source"] = "attempt"
        events.append(ev)
    return {"events": events, "failed_phase": part.get("failed_phase"), "semester": part.get("semester")}


@router.get("/schedule/phases")
def get_coord_phases(user: dict = Depends(coordinator_only)):
    """Same payload as the admin GET /schedule/phases, gated by
    coordinator_only since coordinators can't hit the admin-only route."""
    return {
        "phases": [
            {"key": "NSTP", "label": "NSTP (Fri/Sat only)"},
            {"key": "GEC_MAT", "label": "GEC & MAT (Mon–Thu pattern)"},
            {"key": "MAJORS_Y4", "label": "4th Year Majors (Practicum)"},
            {"key": "MAJORS_Y3", "label": "3rd Year Majors"},
            {"key": "MAJORS_Y2", "label": "2nd Year Majors"},
            {"key": "MAJORS_Y1", "label": "1st Year Majors"},
            {"key": "PE", "label": "PE (fills remaining gaps)"},
        ],
        "default": DEFAULT_PHASE_ORDER,
    }

@router.get("/schedule/status/{process_id}")
def schedule_status(process_id: str, user: dict = Depends(coordinator_only)):
    dept = user_dept(user)
    if process_id in process_departments and process_departments[process_id] != dept:
        raise HTTPException(status_code=403, detail="Process belongs to another department.")
    val = progress_state.get(process_id, None)
    program = user.get("coordinatorProgram")
    
    if val is None:
        return {"status": "not_found", "progress": 0}
        
    if val == -1:
        queue_id, _ = _get_active_queue(dept)
        _set_program_status(queue_id, program, "active", only_if="generating")
        detail = failure_details.get(process_id)
        if detail:
            return {
                "status": "failed",
                "progress": 0,
                "failedPhase": detail.get("failed_phase"),
                "reasons": detail.get("reasons", []),
                "suggestions": detail.get("suggestions", [])
            }
        return {"status": "failed", "progress": 0, "reasons": ["Unspecified constraint failure."]}
    if val == -2:
        if process_id in running_processes:
            return {"status": "stopping", "progress": 0}
        queue_id, _ = _get_active_queue(dept)
        _set_program_status(queue_id, program, "active", only_if="generating")
        return {"status": "cancelled", "progress": 0}
    if val == 100:
        queue_id, _ = _get_active_queue(dept)
        _set_program_status(queue_id, program, "active", only_if="generating")
        return {"status": "completed", "progress": 100}
        
    return {"status": "running", "progress": val}

@router.delete("/schedule/cancel/{process_id}")
def cancel_schedule(process_id: str, user: dict = Depends(coordinator_only)):
    dept = user_dept(user)
    if process_id in process_departments and process_departments[process_id] != dept:
        raise HTTPException(status_code=403, detail="Process belongs to another department.")
    cancel_flags.add(process_id)
    if process_id in progress_state:
        progress_state[process_id] = -2
    return {"cancelled": process_id}

@router.get("/schedule/result")
def schedule_result(user: dict = Depends(coordinator_only)):
    dept = user_dept(user)
    return {"schedule": list(get_schedule_dict(dept).values()), "compliance": get_compliance_report(dept)}

@router.post("/schedule/save")
def save_schedule(req: SaveScheduleRequest, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    uid = user.get("uid")
    dept = user_dept(user)
    
    schedule_id = str(uuid.uuid4())
    now = (datetime.utcnow().isoformat() + "Z")

    queue_id, queue_doc = _get_active_queue(dept)
    semester = queue_doc.get("semester") if queue_doc else None
    academic_year = queue_doc.get("academicYear") if queue_doc else None

    doc_data = {
        "scheduleId": schedule_id,
        "queueId": queue_id,
        "name": req.name,
        "status": "draft",
        "programCode": program,
        "coordinatorId": uid,
        "semester": semester,
        "academicYear": academic_year,
        "schedule": list(get_schedule_dict(dept).values()),
        "department": dept,
        "selectedRooms": {},
        "version": 1,
        "versionHistory": [],
        "createdAt": now,
        "updatedAt": now,
        "submittedAt": None,
        "approvedAt": None,
        "approvedBy": None
    }
    
    room_doc = db.collection("coordinator_room_selections").document(scoped_doc_id(program, dept)).get()
    if room_doc.exists:
        doc_data["selectedRooms"] = room_doc.to_dict()

    # If this schedule was generated with rule exceptions, say so on the draft so the dean can see them.
    used = last_policy_override.get(dept) or {}
    if used.get("program") == program and used.get("override"):
        doc_data["policyOverrides"] = used["override"]
    
    db.collection("coordinator_schedules").document(schedule_id).set(doc_data)
    
    return {"message": "Schedule saved successfully", "id": schedule_id}

@router.get("/schedule/{schedule_id}")
def get_schedule(schedule_id: str, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    _, data = _verify_schedule_ownership(schedule_id, program, dept)
    set_schedule_dict(dept, data.get("schedule", []))
    return data

@router.put("/schedule/{schedule_id}")
def save_schedule_inplace(schedule_id: str, payload: dict, user: dict = Depends(coordinator_only)):
    """Save-in-place for the editor: persists the department's current schedule
    back onto the SAME doc and archives previous state as a new version when changed."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, dept)
    _require_editable(data)

    sched = get_schedule_dict(dept)
    current_events = payload.get("events") if payload and payload.get("events") else list(sched.values())
    if payload and payload.get("events"):
        set_schedule_dict(dept, payload.get("events"))
    existing_events = data.get("schedule", [])

    current_fp  = _event_fingerprint(current_events)
    existing_fp = _event_fingerprint(existing_events) if existing_events else None
    events_changed = existing_fp is None or current_fp != existing_fp

    existing_version = data.get("version", 1)
    version_history   = list(data.get("versionHistory", []))

    already_archived = existing_fp is not None and any(
        v.get("fingerprint") == existing_fp for v in version_history
    )

    now = (datetime.utcnow().isoformat() + "Z")

    # Archive the state being overwritten — only when it actually differs
    # from what's about to replace it, and isn't already sitting in history.
    if events_changed and existing_events and not already_archived:
        version_history.append({
            "version":     existing_version,
            "savedAt":     data.get("updatedAt", data.get("createdAt", now)),
            "eventCount":  len(existing_events),
            "user":        user.get("email", "unknown"),
            "fingerprint": existing_fp,
        })
        _write_version_snapshot(doc_ref, existing_version, existing_events)

    version_history = version_history[-10:]
    _prune_version_snapshots(doc_ref, {v.get("version") for v in version_history})

    known_versions = [existing_version] + [v.get("version", 1) for v in version_history]
    version = (max(known_versions) + 1) if events_changed else existing_version

    doc_ref.update({
        "schedule":       current_events,
        "version":        version,
        "versionHistory": version_history,
        "updatedAt":      now,
    })
    return {
        "message":    "Schedule saved",
        "id":         schedule_id,
        "eventCount": len(current_events),
        "version":    version,
        "savedAt":    now,
        "changed":    events_changed,
    }

@router.post("/schedule/{schedule_id}/override")
def override_session(schedule_id: str, body: dict, user: dict = Depends(coordinator_only)):
    """Coordinator-scoped twin of POST /overrides/session — same conflict
    and merge-partner rules (and the same request shape: courseCode/block/
    session as a fallback lookup when schedule_id isn't given, matching
    what svHooks.js's useDragDrop and SessionModal.jsx actually send), but
    authorized against the coordinator's own draft schedule instead of
    admin_only. `force_override` is accepted but — same as the admin
    route — not currently acted on."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, dept)
    _require_editable(data)

    sched = get_schedule_dict(dept)
    sid = body.get("schedule_id")
    target = sched.get(str(sid))
    if not target:
        for ev in sched.values():
            if (ev.get("courseCode") == body.get("courseCode")
                    and ev.get("block") == body.get("block")
                    and ev.get("session") == body.get("session")):
                target = ev
                break
    if target is None:
        raise HTTPException(404, "Session not found in current schedule")

    new_room   = body.get("new_room")
    new_day    = body.get("new_day")
    new_period = body.get("new_period")

    if new_room and new_day and new_period:
        if new_room.lower() not in ("online", "tba"):
            for ev in sched.values():
                if ev is target:
                    continue
                provisional_target = {**target, "room": new_room, "day": new_day, "period": new_period}
                if _are_merged_partners(provisional_target, ev):
                    continue
                if (ev.get("room") == new_room
                        and ev.get("day") == new_day
                        and ev.get("period") == new_period):
                    raise HTTPException(
                        status_code=409,
                        detail={
                            "conflict": True,
                            "conflicting_event": {
                                "courseCode": ev.get("courseCode"),
                                "block":      ev.get("block"),
                                "session":    ev.get("session"),
                            },
                        },
                    )

    if new_day:
        target["day"] = new_day
    if new_period:
        target["period"] = new_period
        parts = new_period.split(" - ")
        if len(parts) == 2:
            target["startTime"], target["endTime"] = parts[0], parts[1]
    if new_room:
        target["room"] = new_room

    new_faculty = body.get("new_faculty")
    if new_faculty:
        target["faculty"] = new_faculty
        target["facultyAutoAssigned"] = False
        target["assignmentScore"] = None

    return {"overridden": True, "event": target}

@router.post("/schedule/{schedule_id}/restore/{version}")
def restore_schedule_version(schedule_id: str, version: int, user: dict = Depends(coordinator_only)):
    """Restore this schedule's events to a previous saved version. Does NOT
    create a new version — the restored data becomes the current live
    state (loaded into schedule_dict too), same as the admin editor's
    restore. The coordinator reviews and hits Save if they want to keep it."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, dept)
    _require_editable(data)

    version_history = data.get("versionHistory", [])
    target = next((v for v in version_history if v.get("version") == version), None)
    if not target:
        raise HTTPException(404, f"Version {version} not found in history")

    restored_events = _read_version_snapshot(doc_ref, version)
    if not restored_events:
        raise HTTPException(422, f"Version {version} has no stored schedule data and cannot be restored")

    now = (datetime.utcnow().isoformat() + "Z")

    # Archive whatever is currently live before clobbering it, deduped by
    # content fingerprint (not version number, which freezes across restores).
    current_live_events = data.get("schedule", [])
    current_version = data.get("restoredFromVersion") or data.get("version", 1)
    current_fp = _event_fingerprint(current_live_events) if current_live_events else None
    already_archived = current_fp is not None and any(
        v.get("fingerprint") == current_fp for v in version_history
    )
    if current_live_events and not already_archived:
        version_history = version_history + [{
            "version":     current_version,
            "savedAt":     data.get("updatedAt", data.get("createdAt", now)),
            "eventCount":  len(current_live_events),
            "user":        data.get("restoredBy") or "system",
            "fingerprint": current_fp,
        }]
        version_history = version_history[-10:]
        _write_version_snapshot(doc_ref, current_version, current_live_events)
        _prune_version_snapshots(doc_ref, {v.get("version") for v in version_history})

    set_schedule_dict(dept, restored_events)

    doc_ref.update({
        "schedule":            restored_events,
        "versionHistory":      version_history,
        "updatedAt":           now,
        "restoredFromVersion": version,
        "restoredAt":          now,
        "restoredBy":          user.get("email", "unknown"),
    })

    return {
        "restored":    schedule_id,
        "fromVersion": version,
        "eventCount":  len(restored_events),
        "restoredAt":  now,
    }

@router.get("/schedule/{schedule_id}/diff/{version}")
def get_schedule_version_diff(schedule_id: str, version: int, user: dict = Depends(coordinator_only)):
    """Changelog for a version: what changed compared to the version right
    before it. Read-only — allowed regardless of draft/submitted/approved
    status, same as the admin editor's diff endpoint."""
    program = user.get("coordinatorProgram")
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, user_dept(user))

    version_history = sorted(
        data.get("versionHistory", []),
        key=lambda v: v.get("savedAt") or ""
    )

    target_events = _read_version_snapshot(doc_ref, version)
    if target_events is None:
        if data.get("version") == version and not data.get("restoredFromVersion"):
            target_events = data.get("schedule", [])
        else:
            raise HTTPException(404, f"Version {version} has no stored schedule data")

    idx = next((i for i, v in enumerate(version_history) if v.get("version") == version), None)
    if idx is not None:
        prev_version = version_history[idx - 1]["version"] if idx > 0 else None
    else:
        prev_version = version_history[-1]["version"] if version_history else None
    prev_events = _read_version_snapshot(doc_ref, prev_version) if prev_version is not None else []

    diff = _diff_events(prev_events, target_events)
    diff["version"] = version
    diff["comparedTo"] = prev_version
    return diff

@router.delete("/schedule/{schedule_id}")
def delete_schedule(schedule_id: str, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, user_dept(user))
    
    if data.get("status") != "draft":
        raise HTTPException(status_code=400, detail="Only draft schedules can be deleted")
        
    doc_ref.delete()
    return {"message": "Schedule deleted successfully"}

@router.patch("/schedule/{schedule_id}/rename")
def rename_schedule(schedule_id: str, req: RenameRequest, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, user_dept(user))
    
    doc_ref.update({
        "name": req.name,
        "updatedAt": (datetime.utcnow().isoformat() + "Z")
    })
    return {"message": "Schedule renamed successfully"}

@router.post("/schedule/{schedule_id}/duplicate")
def duplicate_schedule(schedule_id: str, req: DuplicateRequest, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    _, data = _verify_schedule_ownership(schedule_id, program)
    
    new_id = str(uuid.uuid4())
    now = (datetime.utcnow().isoformat() + "Z")
    
    new_data = data.copy()
    new_data["name"] = req.name
    new_data["status"] = "draft"
    new_data["scheduleId"] = new_id  # was left pointing at the original doc
    new_data["createdAt"] = now
    new_data["updatedAt"] = now
    
    new_data.pop("submittedAt", None)
    new_data.pop("approvedAt", None)
    new_data.pop("approvedBy", None)
    
    db.collection("coordinator_schedules").document(new_id).set(new_data)
    
    return {"message": "Schedule duplicated successfully", "id": new_id}

def _term_conflict(program: str, academic_year, semester, exclude_id: str, department: str = DEFAULT_DEPARTMENT):
    """A program may only have one submitted-or-approved schedule per
    academic term within the same department. Returns the conflicting schedule's dict, or None."""
    if not academic_year or not semester:
        return None
    docs = db.collection("coordinator_schedules") \
        .where("programCode", "==", program) \
        .where("academicYear", "==", academic_year) \
        .where("semester", "==", semester) \
        .where("status", "in", ["submitted", "approved"]) \
        .stream()
    for doc in docs:
        d = doc.to_dict()
        if doc.id != exclude_id and belongs_to_dept(d, department):
            return d
    return None

@router.post("/schedule/{schedule_id}/submit")
def submit_schedule(schedule_id: str, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, dept)
    
    if data.get("status") != "draft":
        raise HTTPException(status_code=400, detail="Only draft schedules can be submitted")

    queue_id, queue_doc = _get_active_queue(dept)
    if not queue_id:
        raise HTTPException(status_code=400, detail="There is no active scheduling queue.")
        
    q_sem = queue_doc.get("semester")
    q_ay = queue_doc.get("academicYear")
    if data.get("semester") != q_sem or data.get("academicYear") != q_ay:
        raise HTTPException(status_code=400, detail="Schedule term does not match the active queue.")

    # Block submission if it isn't this program's turn yet — this was
    # computed for the /queue/my-turn dashboard readout but never actually
    # enforced here, so any coordinator could submit out of turn as long as
    # their draft was in the active term.
    queue_list = queue_doc.get("queue", [])
    current_index = queue_doc.get("currentTurnIndex", -1)
    current_program = queue_list[current_index] if 0 <= current_index < len(queue_list) else None
    if current_program != program:
        raise HTTPException(status_code=400, detail="It's not your turn to submit yet.")

    # Block submission if another schedule for the same term is already submitted/approved
    if queue_id:
        existing = [
            d for d in db.collection("coordinator_schedules")
            .where("programCode", "==", program)
            .where("queueId", "==", queue_id)
            .where("status", "in", ["submitted", "approved"])
            .get()
            if belongs_to_dept(d.to_dict(), dept)
        ]
        if len(existing) > 0:
            raise HTTPException(status_code=400, detail=f"You already have a submitted or approved schedule in the active queue.")
    doc_ref.update({
        "status": "submitted",
        "submittedAt": (datetime.utcnow().isoformat() + "Z"),
        "updatedAt": (datetime.utcnow().isoformat() + "Z"),
        "queueId": queue_id,
        "rejectionFeedback": firestore.DELETE_FIELD,
        "unfinalizedNote": firestore.DELETE_FIELD
    })
    _set_program_status(queue_id, program, "submitted")
    log_audit_event(queue_id, "SCHEDULE_SUBMITTED", user, target_program=program, details=f"Submitted schedule for review")
    return {"message": "Schedule submitted successfully"}

@router.post("/schedule/{schedule_id}/unsubmit")
def unsubmit_schedule(schedule_id: str, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    doc_ref, data = _verify_schedule_ownership(schedule_id, program, user_dept(user))
    
    if data.get("status") != "submitted":
        raise HTTPException(status_code=400, detail="Only submitted schedules can be unsubmitted")
        
    doc_ref.update({
        "status": "draft",
        "submittedAt": None,
        "updatedAt": (datetime.utcnow().isoformat() + "Z")
    })
    _set_program_status(data.get("queueId"), program, "active", only_if="submitted")
    log_audit_event(data.get("queueId"), "SCHEDULE_WITHDRAWN", user, target_program=program, details=f"Withdrew submission")
    return {"message": "Schedule unsubmitted successfully"}

@router.get("/rooms")
def get_global_rooms(user: dict = Depends(coordinator_only)):
    return get_rooms(user_dept(user))

@router.post("/rooms/select")
def save_room_selection(req: RoomSelectionRequest, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    doc_data = {
        "program": program,
        "lecture": req.lecture,
        "lab": req.lab,
        "department": dept,
        "updatedAt": (datetime.utcnow().isoformat() + "Z")
    }
    _ref = db.collection("coordinator_room_selections").document(scoped_doc_id(program, dept))
    _old = _ref.get().to_dict() or {}
    _ref.set(doc_data)
    _chg = []
    for _k, _lbl in (("lecture", "Lecture rooms"), ("lab", "Lab rooms")):
        _a, _b = set(_old.get(_k) or []), set(doc_data.get(_k) or [])
        for _r in sorted(_b - _a):
            _chg.append({"field": _k, "label": f"{_lbl} added", "from": "—", "to": _r})
        for _r in sorted(_a - _b):
            _chg.append({"field": _k, "label": f"{_lbl} removed", "from": _r, "to": "—"})
    log_activity("PROGRAM_ROOM_POOL_UPDATED", user, "rooms", f"{program} room pool", dept, changes=_chg, program=program, entity_type="room")
    return {"message": "Room selection saved successfully"}

@router.get("/rooms/selected")
def get_selected_rooms(user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    doc = db.collection("coordinator_room_selections").document(scoped_doc_id(program, dept)).get()
    if doc.exists:
        return doc.to_dict()
    return {"lecture": [], "lab": []}

@router.get("/courses")
def get_coordinator_courses(user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    all_courses = get_courses(dept)
    filtered = [c for c in all_courses if c.get('program') == program]
    return filtered

@router.get("/faculty")
def get_coordinator_faculty(include_archived: bool = False, user: dict = Depends(coordinator_only)):
    dept = user_dept(user)
    roster = list(get_faculty(dept))
    if not include_archived:
        roster = [f for f in roster if not f.get("archived", False)]
    return [{k: v for k, v in f.items() if k != "SexAtBirth"} for f in roster]


_COMMIT_DAY_ORDER = {
    "Monday": 0, "Tuesday": 1, "Wednesday": 2,
    "Thursday": 3, "Friday": 4, "Saturday": 5, "Sunday": 6,
}


def _get_external_faculty_commitments(program: str, dept: str) -> dict:
    """Summarize faculty units, preps, programs, and sessions already locked by
    OTHER programs' approved schedules in the active queue.

    Uses `events_to_pre_booked_load` so unit/prep totals match the solver's
    FacultyAssigner 1-to-1 (including merged-block deduplication).
    """
    from app.core.scheduler_helpers import events_to_pre_booked_load, _parse_time_str

    queue_id, queue_doc = _get_active_queue(dept)
    if not queue_id:
        return {
            "queueId": None,
            "semester": None,
            "academicYear": None,
            "approvedPrograms": [],
            "byFaculty": {},
            "preBookedLoad": {},
        }

    ext_events: list[dict] = []
    approved_programs: set[str] = set()
    approved_docs = (
        db.collection("coordinator_schedules")
        .where("queueId", "==", queue_id)
        .where("status", "==", "approved")
        .stream()
    )
    prog_upper = str(program or "").strip().upper()
    for doc in approved_docs:
        data = doc.to_dict() or {}
        if not belongs_to_dept(data, dept):
            continue
        pcode = str(data.get("programCode") or "").strip().upper()
        if pcode and pcode == prog_upper:
            continue
        if pcode:
            approved_programs.add(pcode)
        for ev in data.get("schedule", []) or []:
            if isinstance(ev, dict):
                ext_events.append(ev)

    raw_load = events_to_pre_booked_load(ext_events, department=dept)

    sessions_by_fac: dict[str, list[dict]] = defaultdict(list)
    programs_by_fac: dict[str, set[str]] = defaultdict(set)
    seen_session: set[tuple] = set()

    for ev in ext_events:
        fname = str(ev.get("faculty") or ev.get("assigned_faculty") or "").strip()
        if not fname or fname.upper() == "TBA":
            continue
        ev_prog = str(ev.get("program") or "").strip().upper()
        if ev_prog:
            programs_by_fac[fname].add(ev_prog)
        code = str(ev.get("courseCode") or ev.get("baseCourseCode") or "").strip()
        day = str(ev.get("day") or "").strip()
        period = str(ev.get("period") or ev.get("timeSlot") or ev.get("time") or "").strip()
        room = str(ev.get("room") or "TBA").strip()
        block = str(ev.get("block") or "").strip()
        session_type = str(ev.get("session") or "").strip()
        year = ev.get("year")
        dedup_key = (fname, day, period, room, code, ev_prog)
        if dedup_key in seen_session:
            # Merge block labels if same class is merged across blocks
            for existing in sessions_by_fac[fname]:
                if (
                    existing["day"] == day
                    and existing["period"] == period
                    and existing["room"] == room
                    and existing["courseCode"] == code
                    and existing["program"] == ev_prog
                ):
                    if block and block not in existing["blocks"]:
                        existing["blocks"].append(block)
                        existing["blocks"].sort()
                    break
            continue
        seen_session.add(dedup_key)
        start_sort = 99.0
        parts = period.split(" - ")
        if len(parts) == 2:
            try:
                start_sort = float(_parse_time_str(parts[0]))
            except Exception:
                start_sort = 99.0
        sessions_by_fac[fname].append({
            "day": day,
            "period": period,
            "courseCode": code,
            "title": str(ev.get("title") or ev.get("courseTitle") or "").strip(),
            "program": ev_prog,
            "year": year,
            "blocks": [block] if block else [],
            "room": room,
            "session": session_type,
            "units": round(float(ev.get("units", 0) or 0), 2),
            "_sort": (_COMMIT_DAY_ORDER.get(day, 99), start_sort, code),
        })

    by_faculty: dict[str, dict] = {}
    pre_booked_load: dict[str, dict] = {}
    all_fac_names = set(raw_load.keys()) | set(sessions_by_fac.keys())
    for fname in sorted(all_fac_names):
        entry = raw_load.get(fname) or {}
        units = round(float(entry.get("units", 0.0) or 0.0), 2)
        inside = round(float(entry.get("inside", 0.0) or 0.0), 2)
        outside = round(float(entry.get("outside", 0.0) or 0.0), 2)
        preps = sorted(entry.get("preps") or [])
        progs = sorted(programs_by_fac.get(fname, set()))
        sess_list = sorted(sessions_by_fac.get(fname, []), key=lambda s: s["_sort"])
        clean_sess = [{k: v for k, v in s.items() if k != "_sort"} for s in sess_list]
        by_faculty[fname] = {
            "units": units,
            "inside": inside,
            "outside": outside,
            "preps": preps,
            "programs": progs,
            "sessionCount": len(clean_sess),
            "sessions": clean_sess,
        }
        pre_booked_load[fname] = {
            "units": units,
            "inside": inside,
            "outside": outside,
            "preps": set(preps),
            "programs": progs,
        }

    return {
        "queueId": queue_id,
        "semester": (queue_doc or {}).get("semester"),
        "academicYear": (queue_doc or {}).get("academicYear"),
        "approvedPrograms": sorted(approved_programs),
        "byFaculty": by_faculty,
        "preBookedLoad": pre_booked_load,
    }


@router.get("/faculty/commitments")
def get_coordinator_faculty_commitments(user: dict = Depends(coordinator_only)):
    """Return per-faculty units & weekly sessions already booked by other
    approved programs in the active queue so the next Program Chair can plan
    their faculty pool and load without overloading or guessing."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    info = _get_external_faculty_commitments(program, dept)
    return {
        "queueId": info["queueId"],
        "semester": info["semester"],
        "academicYear": info["academicYear"],
        "approvedPrograms": info["approvedPrograms"],
        "byFaculty": info["byFaculty"],
    }


@router.get("/faculty/selected")
def get_selected_faculty_pool(user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    facs, allow_minors = _get_selected_faculty(program, dept)
    return {"faculty": facs, "allowMinorsDeptWide": allow_minors}


@router.post("/faculty/select")
def save_selected_faculty_pool(req: FacultyPoolRequest, user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    clean_facs = sorted({str(x).strip() for x in (req.faculty or []) if str(x).strip()})
    doc_data = {
        "faculty": clean_facs,
        "allowMinorsDeptWide": bool(req.allowMinorsDeptWide),
        "department": dept,
        "program": program,
        "updatedAt": (datetime.utcnow().isoformat() + "Z"),
    }
    _fref = db.collection("coordinator_faculty_selections").document(scoped_doc_id(program, dept))
    _fold = _fref.get().to_dict() or {}
    _fref.set(doc_data)
    _fa, _fb = set(_fold.get("faculty") or []), set(clean_facs)
    _fchg = []
    if _fb - _fa: _fchg.append({"field": "faculty", "label": "Faculty pool added", "from": "—", "to": ", ".join(sorted(_fb - _fa))})
    if _fa - _fb: _fchg.append({"field": "faculty", "label": "Faculty pool removed", "from": ", ".join(sorted(_fa - _fb)), "to": "—"})
    if bool(_fold.get("allowMinorsDeptWide")) != bool(req.allowMinorsDeptWide):
        _fchg.append({"field": "allowMinorsDeptWide", "label": "Dept-wide minors", "from": str(bool(_fold.get("allowMinorsDeptWide"))), "to": str(bool(req.allowMinorsDeptWide))})
    log_activity("PROGRAM_FACULTY_POOL_UPDATED", user, "faculty", f"{program} faculty pool", dept, changes=_fchg, program=program, entity_type="faculty")
    return {"message": "Faculty pool saved successfully", "faculty": clean_facs, "allowMinorsDeptWide": bool(req.allowMinorsDeptWide)}


@router.put("/faculty/{faculty_id}")
def update_coordinator_faculty(faculty_id: str, req: CoordFacultyUpdateRequest, user: dict = Depends(coordinator_only)):
    dept = user_dept(user)
    doc_ref = db.collection("faculty").document(faculty_id)
    doc = doc_ref.get()
    if not doc.exists:
        raise HTTPException(status_code=404, detail="Faculty not found")
    existing = doc.to_dict() or {}
    if not belongs_to_dept(existing, dept):
        raise HTTPException(status_code=403, detail="Faculty belongs to another department")

    update_data: dict = {}
    if req.deloading is not None:
        clean_deload = []
        for item in req.deloading:
            if not isinstance(item, dict):
                continue
            label = str(item.get("label") or "").strip()
            try:
                units = round(max(0.0, float(item.get("units", 0) or 0)), 2)
            except (TypeError, ValueError):
                units = 0.0
            if label and units > 0:
                clean_deload.append({"label": label, "units": units})
        update_data["deloading"] = clean_deload

    if req.specializations is not None:
        clean_specs = []
        seen_codes = set()
        for sp in req.specializations:
            if not isinstance(sp, dict):
                continue
            code = str(sp.get("courseCode") or "").strip().upper()
            title = str(sp.get("title") or sp.get("courseTitle") or "").strip()
            if not code and not title:
                continue
            dedup = code or title.lower()
            if dedup in seen_codes:
                continue
            seen_codes.add(dedup)
            try:
                rating = max(1, min(5, int(sp.get("rating", 3) or 3)))
            except (TypeError, ValueError):
                rating = 3
            clean_specs.append({
                "courseCode": code,
                "title": title,
                "rating": rating,
                "priority": bool(sp.get("priority")),
            })
        update_data["specializations"] = clean_specs

    if not update_data:
        return {"updated": faculty_id}

    doc_ref.update(update_data)
    from app.routers.faculty import audit_faculty_changes
    audit_faculty_changes(user, dept, faculty_id, existing, update_data)
    refresh_faculty_cache()
    return {"updated": faculty_id, **update_data}


@router.get("/load-plan")
def get_coord_load_plan(
    semester: str | None = Query(default=None),
    user: dict = Depends(coordinator_only),
):
    from app.core.faculty_assigner import FacultyAssigner
    from app.core.load_planner import (
        TARGET_PREPS_DEFAULT,
        build_sections,
        get_plan,
        validate_plan,
    )
    from app.routers.load_plan import _serialize_faculty

    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    selected_faculty, _ = _get_selected_faculty(program, dept)
    commitments = _get_external_faculty_commitments(program, dept)
    pre_booked_load = commitments["preBookedLoad"]

    saved = get_plan(dept, semester, program=program)
    target_preps = int((saved or {}).get("target_preps") or TARGET_PREPS_DEFAULT)
    entries = (saved or {}).get("entries") or {}

    assigner = FacultyAssigner(department=dept)
    assigner.load_faculty()
    if selected_faculty:
        allowed = set(selected_faculty)
        assigner.faculty_list = [f for f in assigner.faculty_list if f.get("name") in allowed]
    assigner._course_title_map = assigner._build_title_map()

    sections = build_sections(dept, semester, program=program)
    validation = validate_plan(
        dept, semester, entries,
        target_preps=target_preps,
        program=program,
        selected_faculty=selected_faculty or None,
        pre_booked_load=pre_booked_load,
        _sections=sections,
    )

    serialized_faculty = _serialize_faculty(assigner)
    for f_row in serialized_faculty:
        pb = pre_booked_load.get(f_row["name"]) or {}
        f_row["priorUnits"] = round(float(pb.get("units", 0.0) or 0.0), 2)
        f_row["priorPreps"] = sorted(pb.get("preps") or [])
        f_row["priorPrograms"] = list(pb.get("programs") or [])

    return {
        "department": dept,
        "program": program,
        "semester": semester or "",
        "externalPrograms": commitments["approvedPrograms"],
        "sections": sections,
        "faculty": serialized_faculty,
        "plan": saved or {
            "department": dept,
            "program": program,
            "semester": semester or "",
            "target_preps": target_preps,
            "entries": {},
            "updated_at": None,
            "updated_by": None,
        },
        **validation,
    }


@router.put("/load-plan")
def put_coord_load_plan(
    req: CoordLoadPlanSaveRequest,
    user: dict = Depends(coordinator_only),
):
    from app.core.load_planner import save_plan, validate_plan

    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    selected_faculty, _ = _get_selected_faculty(program, dept)
    pre_booked_load = _get_external_faculty_commitments(program, dept)["preBookedLoad"]
    updated_by = user.get("email") or user.get("uid") or ""
    saved = save_plan(
        dept,
        req.semester,
        req.entries,
        target_preps=req.target_preps,
        updated_by=updated_by,
        program=program,
    )
    pinned = sum(1 for v in (saved.get("entries") or {}).values() if v)
    log_activity(
        "LOAD_PLAN_UPDATED", user, "schedules",
        f"{program} load plan ({req.semester or 'All terms'})", dept,
        details=f"Saved {pinned} pre-assigned section(s) (target preps: {saved.get('target_preps')})",
        program=program, entity_type="schedule",
    )
    validation = validate_plan(
        dept,
        req.semester,
        saved["entries"],
        target_preps=saved["target_preps"],
        program=program,
        selected_faculty=selected_faculty or None,
        pre_booked_load=pre_booked_load,
    )
    return {"plan": saved, **validation}


@router.post("/load-plan/suggest")
def post_coord_load_plan_suggest(
    req: CoordLoadPlanSuggestRequest,
    user: dict = Depends(coordinator_only),
):
    from app.core.load_planner import save_plan, suggest_plan

    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    selected_faculty, _ = _get_selected_faculty(program, dept)
    pre_booked_load = _get_external_faculty_commitments(program, dept)["preBookedLoad"]
    res = suggest_plan(
        dept,
        req.semester,
        req.entries,
        target_preps=req.target_preps,
        program=program,
        selected_faculty=selected_faculty or None,
        pre_booked_load=pre_booked_load,
    )
    saved = None
    if req.save:
        updated_by = user.get("email") or user.get("uid") or ""
        saved = save_plan(
            dept,
            req.semester,
            res["entries"],
            target_preps=req.target_preps,
            updated_by=updated_by,
            program=program,
        )
        pinned = sum(1 for v in (saved.get("entries") or {}).values() if v)
        log_activity(
            "LOAD_PLAN_UPDATED", user, "schedules",
            f"{program} load plan ({req.semester or 'All terms'})", dept,
            details=f"Auto-suggested and saved {pinned} pre-assigned section(s)",
            program=program, entity_type="schedule",
        )
    return {**res, "plan": saved}


@router.delete("/load-plan")
def delete_coord_load_plan(
    semester: str | None = Query(default=None),
    user: dict = Depends(coordinator_only),
):
    from app.core.load_planner import delete_plan

    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    deleted = delete_plan(dept, semester, program=program)
    if deleted:
        log_activity(
            "LOAD_PLAN_CLEARED", user, "schedules",
            f"{program} load plan ({semester or 'All terms'})", dept,
            details=f"Cleared {program} faculty load plan",
            program=program, entity_type="schedule",
        )
    return {"deleted": deleted}

@router.get("/queue/my-turn")
def check_queue_turn(user: dict = Depends(coordinator_only)):
    program = user.get("coordinatorProgram")
    
    queue_id, data = _get_active_queue(user_dept(user))
    if not queue_id:
        return {
            "isMyTurn": False,
            "currentProgram": None,
            "myPosition": -1,
            "queueLength": 0,
            "queueId": None,
            "semester": None,
            "academicYear": None,
        }

    queue = data.get("queue", [])
    program_status = data.get("programStatus", {})
    current_index = data.get("currentTurnIndex", 0)
    
    current_program = queue[current_index] if 0 <= current_index < len(queue) else None
    is_my_turn = (current_program == program)
    # queue.index() is 0-based; the dashboard displays this value directly as
    # "Position X of Y", so it must be 1-based to match reality (a program
    # placed last in a queue of 4 was showing as "3 of 4" instead of "4 of 4").
    my_position = (queue.index(program) + 1) if program in queue else -1

    # The dashboard and scheduler pages both render a per-program status rail
    # (waiting / active / generating / submitted / approved / skipped), but
    # this endpoint was never actually sending the queue or its statuses —
    # only counts. That rail was rendering empty, so no one could see what
    # anyone else in the queue was doing. Send it as {program, status} pairs
    # so the frontend doesn't have to (and can't incorrectly) infer status
    # from position alone.
    queue_with_status = [
        {"program": p, "status": program_status.get(p, "waiting")} for p in queue
    ]

    return {
        "isMyTurn": is_my_turn,
        "currentProgram": current_program,
        "myPosition": my_position,
        "queueLength": len(queue),
        "queueId": queue_id,
        "semester": data.get("semester"),
        "academicYear": data.get("academicYear"),
        "queue": queue_with_status,
    }

@router.get("/queue/submitted-schedule")
def get_submitted_master_schedule(
    user: dict = Depends(coordinator_only),
    include_events: bool = Query(
        False,
        description="Fetch the actual scheduled sessions from the master schedule's "
                    "events subcollection. Costs one Firestore read per event in the "
                    "master schedule, so only pass this when the caller actually needs "
                    "the sessions (e.g. running a room/faculty conflict check) — not for "
                    "a dashboard that only shows the approved-programs count.",
    ),
):
    # BUGFIX: this used to read `data.get("schedule", [])` off the master
    # doc's top-level fields, which always returned [] — approval.py moved
    # master-schedule events into an `events` subcollection (to stay under
    # Firestore's 1 MiB document size limit) and only ever writes metadata
    # (approvedPrograms, semester, etc.) onto the parent doc itself. So the
    # scheduler page's room/faculty conflict checks against the master board
    # were silently running against an empty list the whole time.
    queue_id, _qdata = _get_active_queue(user_dept(user))
    if not queue_id:
        return {"schedule": [], "approvedPrograms": []}
    docs = db.collection("master_schedules").where("queueId", "==", queue_id).get()
    if not docs:
        return {"schedule": [], "approvedPrograms": []}

    master_doc = docs[0]
    data = master_doc.to_dict()
    events = []
    if include_events:
        cache_key = f"master:{master_doc.id}"
        events = event_cache.get(cache_key)
        if events is None:
            events = [d.to_dict() for d in master_doc.reference.collection("events").stream()]
            event_cache.put(cache_key, events)

    return {
        "schedule": events,
        "approvedPrograms": data.get("approvedPrograms", []),
        "semester": data.get("semester"),
        "academicYear": data.get("academicYear"),
    }

@router.get("/settings")
def get_global_settings(user: dict = Depends(coordinator_only)):
    from app.core.scheduling_policy import get_policy
    dept = user_dept(user)
    return {
        "rooms": get_rooms(dept),
        "time": get_time(dept),
        "days": get_days(dept),
        "schedulingPolicy": get_policy(department=dept),
    }


# ══════════════════════════════════════════════════════════════════════════════
#  Coordinator analytics
#
#  Everything below is scoped to the caller's own program and is computed from
#  the schedule DOCUMENT in Firestore (coordinator_schedules/{id}), never from
#  the shared in-memory schedule_dict. That buffer is process-wide and gets
#  overwritten by any other coordinator's generate / open-in-editor, so reading
#  it here would show one coordinator another program's data.
#
#  Approved schedules from OTHER programs in the same queue are pulled in as
#  read-only "external" events. That is what lets us tell a coordinator about
#  clashes and faculty overloads that only exist because of what other programs
#  already locked in — the one thing they cannot see from their own draft.
#
#  Metric definitions are reused from the admin analytics module so the numbers
#  match what the dean sees for the same events.
# ══════════════════════════════════════════════════════════════════════════════

from app.routers.coordinator_analytics import (
    _DAY_ORDER,
    _NO_ROOM_NAMES,
    _LONG_GAP_MIN,
    _NEAR_CAP_PCT,
    _ev_slot,
    _brief,
    _external_approved_events,
    _coord_conflicts,
    _section_stats,
    _room_rows,
    _hour_heatmap,
    _faculty_ledger,
    _readiness,
    _analyze_schedule,
)


@router.get("/analytics/schedule/{schedule_id}")
def coordinator_schedule_analytics(schedule_id: str, user: dict = Depends(coordinator_only)):
    """Full analytics for ONE of this coordinator's own schedules (draft,
    submitted or approved). Read-only; does not touch schedule_dict."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    _, data = _verify_schedule_ownership(schedule_id, program, dept)
    events = data.get("schedule", []) or []
    external, ext_programs = _external_approved_events(data.get("queueId"), program)

    out = _analyze_schedule(events, external, program, data.get("semester"), data.get("selectedRooms") or {}, department=dept)
    out["schedule"] = {
        "id":           schedule_id,
        "name":         data.get("name"),
        "status":       data.get("status"),
        "semester":     data.get("semester"),
        "academicYear": data.get("academicYear"),
        "version":      data.get("version", 1),
        "updatedAt":    data.get("updatedAt"),
    }
    out["externalPrograms"] = ext_programs
    return out


@router.get("/analytics/overview")
def coordinator_analytics_overview(
    all_terms: bool = Query(False, description="Include schedules from every term, not just the active one"),
    limit: int = Query(10, ge=1, le=100),
    user: dict = Depends(coordinator_only),
):
    """Compact side-by-side numbers for this program's schedules so the
    coordinator can pick which draft to submit.

    Default: schedules in the active term only (newest 10) -- what the
    Analytics page uses. With all_terms=true it also covers past terms; the
    My Schedules page uses that to show per-card health for every schedule.
    Costs one document read per schedule plus one per approved schedule in the
    queue (once, shared)."""
    program = user.get("coordinatorProgram")
    dept = user_dept(user)
    if not program:
        raise HTTPException(status_code=400, detail="User missing coordinatorProgram")

    _, queue_doc = _get_active_queue(dept)
    term = None
    if queue_doc:
        term = {"semester": queue_doc.get("semester"), "academicYear": queue_doc.get("academicYear")}

    docs = []
    for doc in db.collection("coordinator_schedules").where("programCode", "==", program).stream():
        d = doc.to_dict()
        if not belongs_to_dept(d, dept):
            continue
        if term and not all_terms and (d.get("semester") != term["semester"] or d.get("academicYear") != term["academicYear"]):
            continue
        docs.append((doc.id, d))
    docs.sort(key=lambda x: x[1].get("updatedAt") or x[1].get("createdAt") or "", reverse=True)
    docs = docs[:limit]

    ext_cache: dict = {}
    rows = []
    for sid, d in docs:
        qid = d.get("queueId")
        if qid not in ext_cache:
            ext_cache[qid] = _external_approved_events(qid, program)
        external, _ = ext_cache[qid]
        events = d.get("schedule", []) or []
        a = _analyze_schedule(events, external, program, d.get("semester"), d.get("selectedRooms") or {}, department=dept)
        s = a["summary"]
        rows.append({
            "id":              sid,
            "name":            d.get("name"),
            "status":          d.get("status"),
            "semester":        d.get("semester"),
            "academicYear":    d.get("academicYear"),
            "updatedAt":       d.get("updatedAt"),
            "createdAt":       d.get("createdAt"),
            "verdict":         a["readiness"]["verdict"],
            "sessions":        s["sessions"],
            "conflicts":       s["conflicts"],
            "crossConflicts":  s["crossConflicts"],
            "tbaSessions":     s["tbaSessions"],
            "overloaded":      s["overloaded"],
            "avgSatisfaction": s["avgSatisfaction"],
        })

    drafts = [r for r in rows if r["status"] == "draft"]
    default_id = (drafts or rows)[0]["id"] if rows else None
    return {"programCode": program, "term": term, "schedules": rows, "defaultId": default_id}