from fastapi import APIRouter, Depends, BackgroundTasks, HTTPException
from pydantic import BaseModel
from app.core.auth import admin_only, any_authenticated
from app.core.departments import belongs_to_dept, scoped_doc_id, user_dept
from app.core.firebase import db
from app.core.globals import (
    schedule_dict, progress_state, running_processes, cancel_flags,
    failure_details, phase_state, last_compliance_report,
    get_schedule_dict, set_schedule_dict, get_compliance_report,
    process_departments, plan_reports, pending_approvals, clear_dept_failures,
)
from app.core.scheduler import (
    generate_schedule, validate_phase_order, DEFAULT_PHASE_ORDER,
    partial_results, get_partial,
)


def _resolve_final_schedule_ref(name: str, dept: str):
    """Resolve a `final_schedules` doc ID or display name strictly within `dept`.

    Supports scoped IDs (e.g. 'CAHS__A.Y. ...' or 'CCS__A.Y. ...'), clean display
    names mapped via `scoped_doc_id(name, dept)`, and legacy unscoped IDs belonging
    to `dept`. If an unscoped doc ID belongs to another department, falls back to
    `f"{dept}__{name}"` so two departments can safely share the same display name.
    """
    prefixed = f"{dept}__{name}"
    scoped = scoped_doc_id(name, dept)
    if name.startswith(f"{dept}__"):
        candidates = [name]
    else:
        candidates = []
        for cid in (scoped, prefixed, name):
            if cid not in candidates:
                candidates.append(cid)

    foreign_hit = False
    for cid in candidates:
        ref = db.collection("final_schedules").document(cid)
        snap = ref.get()
        if snap.exists:
            data = snap.to_dict() or {}
            if belongs_to_dept(data, dept):
                return ref, snap, data, cid
            foreign_hit = True

    if foreign_hit and "__" in name and not name.startswith(f"{dept}__"):
        raise HTTPException(403, "Schedule belongs to another department.")

    default_id = (
        name if name.startswith(f"{dept}__")
        else (prefixed if foreign_hit else scoped)
    )
    return db.collection("final_schedules").document(default_id), None, {}, default_id
from app.core.event_cache import event_cache
from app.core.audit import log_audit_event, log_activity
from app.core.schedule_naming import base_schedule_name, unique_schedule_name, is_placeholder_name
import uuid
import hashlib
import json
from datetime import datetime

router = APIRouter()

# process_id -> semester that was actually queued, echoed back by /generate and
# /status so the frontend can confirm what is really running.
process_semester = {}

# Fields that matter for "did the schedule actually change". Shared by
# /save and /restore so both can dedupe by real content instead of by
# the `version` number, which stays frozen across restores (a restore
# is a preview and intentionally doesn't bump it).
_FINGERPRINT_FIELDS = ("schedule_id", "room", "faculty", "day", "period",
                       "courseCode", "block", "session", "year", "program")

def _event_fingerprint(events):
    """Sort-stable hash of every event's mutable fields."""
    rows = sorted(
        [{k: e.get(k) for k in _FINGERPRINT_FIELDS} for e in events],
        key=lambda r: str(r.get("schedule_id", ""))
    )
    return hashlib.md5(json.dumps(rows, sort_keys=True).encode()).hexdigest()


# --- Firestore layout (hybrid) ------------------------------------------
# final_schedules/{name}                     -> metadata + "events" field
#                                               (embedded array, new format)
# final_schedules/{name}/events/{event_id}   -> LEGACY only — old schedules
#                                               before the hybrid migration.
#                                               Loaded on first read, then
#                                               re-embedded on first save.
# final_schedules/{name}/versions/{version}  -> one full snapshot's events,
#                                               doc id = str(version number)
#                                               (unchanged — still subcollection)
#
# Embedding events in the parent doc makes every schedule load cost exactly
# 1 Firestore read (instead of N reads, one per event).  The 1 MiB document
# size limit is not a concern: ~284 events × ~500 bytes ≈ 142 KB per schedule.
# The versions subcollection stays separate so history snapshots never bloat
# the parent doc.

def _read_events_embedded(doc_data: dict, doc_ref, cache_key: str = None):
    """Read schedule events — checks the embedded 'events' field first (new
    hybrid format: 1 Firestore read total), falls back to streaming the old
    'events' subcollection for schedules that haven't been re-saved yet.

    When *cache_key* is provided, the result is served from / stored into the
    in-memory event_cache so repeated reads within the TTL window cost zero
    Firestore reads regardless of format.
    """
    if cache_key:
        cached = event_cache.get(cache_key)
        if cached is not None:
            return cached

    # ── New hybrid format: events embedded directly in the document ──────────
    if "events" in doc_data:
        events = doc_data["events"] or []
        if cache_key:
            event_cache.put(cache_key, events)
        return events

    # ── Legacy fallback: stream from subcollection ───────────────────────────
    events = [d.to_dict() for d in doc_ref.collection("events").stream()]
    if cache_key:
        event_cache.put(cache_key, events)
    return events




def _delete_subcollection(coll_ref):
    batch = db.batch()
    count = 0
    for doc in coll_ref.stream():
        batch.delete(doc.reference)
        count += 1
        if count >= 450:
            batch.commit()
            batch = db.batch()
            count = 0
    if count:
        batch.commit()


def _write_version_snapshot(doc_ref, version: int, events: list):
    """Store one full version snapshot as its own document, keyed by
    version number, so it never has to share space with anything else."""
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
    """Delete any stored version snapshots that fell out of the trimmed
    (last-10) versionHistory list, so subcollection storage doesn't grow
    forever."""
    for doc in doc_ref.collection("versions").stream():
        try:
            v = int(doc.id)
        except ValueError:
            continue
        if v not in keep_versions:
            doc.reference.delete()


# Fields never worth surfacing in a changelog even if their value differs —
# purely internal bookkeeping, not something a person changed on purpose.
_DIFF_IGNORED_FIELDS = {"schedule_id", "startTime", "endTime", "_isOtherProgram", "_isMergedHead", "id", "_id", "_isReadonly"}

# Preferred display order for changed fields within a modified session, so
# the most meaningful things (what/where/who/when) read first instead of
# in whatever order the dict happens to iterate. Any field not listed here
# (e.g. a newly added field on the event model) still shows — just after
# these, in alphabetical order.
_DIFF_FIELD_ORDER = ("courseCode", "block", "session", "program", "year",
                     "faculty", "room", "day", "period")


def _values_differ(a, b) -> bool:
    """String-normalized comparison so e.g. 1 vs '1' isn't reported as a
    change just because one side came through as a different type."""
    if a is None and b is None:
        return False
    # Numbers equal in value but different in type -- 2 vs 2.0, or "2" vs 2
    # after a JSON/Firestore round-trip -- shouldn't be a change either.
    # str(2) != str(2.0) ("2" vs "2.0") is exactly what was making fields
    # like Units show up as "2 -> 2" in the changelog: identical on screen,
    # flagged as changed anyway. Try a numeric comparison first; only fall
    # back to the string comparison for values that aren't both numeric.
    if a is not None and b is not None:
        try:
            return float(a) != float(b)
        except (TypeError, ValueError):
            pass
    return str(a) != str(b)


def _session_summary(ev: dict) -> dict:
    """Compact, display-ready view of one event for changelog rows.
    Includes every field on the event (minus internal ones) so the frontend
    always has full context to show, not just a fixed subset."""
    return {k: v for k, v in ev.items() if k not in _DIFF_IGNORED_FIELDS}


def _diff_key(ev: dict) -> str:
    """Stable key for matching one session across two event lists when
    diffing versions. schedule_id is preferred since it survives edits, but
    an event can still show up with none -- e.g. anything saved before the
    save_schedule id-backfill above existed. Falling back to the same
    composite the frontend uses (courseCode-block-session-day) means that
    event is still matched/tracked instead of being silently excluded from
    both the before and after side of the diff. The "id:"/"composite:"
    prefixes keep the two key spaces from ever colliding with each other.
    """
    sid = ev.get("schedule_id")
    if sid is not None:
        return f"id:{sid}"
    return f"composite:{ev.get('courseCode')}-{ev.get('block')}-{ev.get('session')}-{ev.get('day')}"


def _diff_events(before: list, after: list) -> dict:
    """Compare two full event lists (keyed by schedule_id) and return a
    human-readable added / removed / modified breakdown.

    This is what actually makes "checkpoints" into a "changelog" — the
    version snapshots already store full event lists, so a diff is just a
    matter of keying both sides and comparing fields. Every field present
    on either side of a session is compared (not a fixed whitelist) so an
    edit never silently disappears from the changelog just because the
    field it touched wasn't on some hardcoded list."""
    before_map = {_diff_key(e): e for e in (before or [])}
    after_map  = {_diff_key(e): e for e in (after or [])}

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


@router.get("/generate")
def trigger_solve(background_tasks: BackgroundTasks, semester: str = None,
                   phase_order: str = None, user=Depends(admin_only)):
    # running_processes reflects whether a solve is *physically* executing.
    # A cancelled solve stays in this set until its loop actually notices
    # cancel_flags and exits, so this correctly blocks a restart from
    # racing against a not-yet-stopped predecessor.
    is_running = any(0 <= v < 100 for v in progress_state.values()) or bool(running_processes)
    if is_running:
        raise HTTPException(status_code=409, detail="A solve is already running. Please wait for it to stop before starting a new one.")

    # phase_order is a comma-separated list of phase names, or omitted
    # entirely — omitted means "use the tested default order" end-to-end.
    order_list = phase_order.split(",") if phase_order else None
    if order_list:
        try:
            validate_phase_order(order_list)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    dept = user_dept(user)
    clear_dept_failures(dept)   # nothing is running, so any old diagnostic for this dept is stale
    process_id = str(uuid.uuid4())
    progress_state[process_id] = 0
    process_semester[process_id] = semester
    process_departments[process_id] = dept
    background_tasks.add_task(generate_schedule, process_id, semester, order_list, None, None, dept)
    return {"process_id": process_id, "status": "started", "semester": semester}


@router.post("/generate")
def trigger_solve_post(data: dict, background_tasks: BackgroundTasks, user=Depends(admin_only)):
    """Start schedule generation with optional locked_events from Manual Mode."""
    is_running = any(0 <= v < 100 for v in progress_state.values()) or bool(running_processes)
    if is_running:
        raise HTTPException(
            status_code=409,
            detail="A solve is already running. Please wait for it to stop before starting a new one.",
        )

    dept = user_dept(user)
    semester = data.get("semester")
    phase_order = data.get("phase_order")
    locked_events = data.get("locked_events") or None
    assignment_strategy = (data.get("assignment_strategy") or "time_first").strip().lower()
    strict_load_plan = bool(data.get("strict_load_plan", False))
    if assignment_strategy not in ("time_first", "load_first"):
        raise HTTPException(
            status_code=400,
            detail="assignment_strategy must be 'time_first' or 'load_first'.",
        )

    # Continue a failed attempt: keep the classes it already placed, put the phase that failed
    # first, and re-solve only the phases listed in resume.free_phases (if any).
    resume = None
    resume_req = data.get("resume")
    if isinstance(resume_req, dict) and resume_req.get("from"):
        part = get_partial(resume_req["from"], owner=None, department=dept)
        if not part:
            raise HTTPException(
                status_code=410,
                detail="That attempt's progress is no longer available. The server restarted or a newer "
                       "attempt replaced it. Start over instead.")
        if part.get("semester") != semester:
            raise HTTPException(status_code=400, detail="That attempt was for a different semester. Start over instead.")
        free = resume_req.get("free_phases") or []
        if not isinstance(free, list) or not all(isinstance(p, str) for p in free):
            raise HTTPException(status_code=400, detail="free_phases must be a list of phase names.")
        base = part.get("order") or DEFAULT_PHASE_ORDER
        failed = part.get("failed_phase")
        unknown = [p for p in free if p not in DEFAULT_PHASE_ORDER]
        if unknown:
            raise HTTPException(status_code=400, detail=f"Unknown phase: {', '.join(unknown)}.")
        # Failed phase first (it gets the room), then the freed ones re-fit around it, then the rest.
        phase_order = ([failed]
                       + [p for p in base if p in free and p != failed]
                       + [p for p in base if p != failed and p not in free])
        # The page sends its full set of manual pins. When it does, that replaces the attempt's own
        # (they are a subset of it); when it doesn't, the attempt's are kept.
        resume = {"events": part["events"], "fingerprint": part.get("fingerprint"), "free_phases": free,
                  "manual_events": locked_events if locked_events else None}
        locked_events = None

    if isinstance(phase_order, str):
        order_list = [p for p in phase_order.split(",") if p] or None
    elif isinstance(phase_order, list):
        order_list = phase_order or None
    else:
        order_list = None

    if order_list:
        try:
            validate_phase_order(order_list)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))

    clear_dept_failures(dept)   # nothing is running, so any old diagnostic for this dept is stale
    process_id = str(uuid.uuid4())
    progress_state[process_id] = 0
    process_semester[process_id] = semester
    process_departments[process_id] = dept
    background_tasks.add_task(
        generate_schedule,
        process_id,
        semester,
        order_list,
        locked_events,
        resume,
        dept,
        assignment_strategy=assignment_strategy,
        strict_load_plan=strict_load_plan,
    )
    return {
        "process_id": process_id,
        "status": "started",
        "semester": semester,
        "locked_count": len(locked_events or []),
        "resumed": bool(resume),
        "assignment_strategy": assignment_strategy,
        "strict_load_plan": strict_load_plan,
    }


@router.get("/manual/requirements")
def get_manual_requirements(semester: str = None, phase_order: str = None, user=Depends(admin_only)):
    """Return ordered course-block requirements for Interactive / Manual placement mode."""
    from app.core.manual_placer import list_manual_requirements
    order_list = [p for p in phase_order.split(",") if p] if phase_order else None
    return list_manual_requirements(semester=semester, phase_order=order_list, department=user_dept(user))


@router.post("/manual/recommend")
def post_manual_recommend(data: dict, user=Depends(admin_only)):
    """Compute conflict-free placement recommendations for one requirement."""
    from app.core.manual_placer import recommend_for_requirement
    req_spec = data.get("requirement")
    if not isinstance(req_spec, dict) or not req_spec.get("courseCode"):
        raise HTTPException(status_code=400, detail="Missing or invalid 'requirement' payload.")
    return recommend_for_requirement(
        req_spec=req_spec,
        locked_events=data.get("locked_events") or [],
        semester=data.get("semester"),
        include_custom=bool(data.get("include_custom", False)),
        # Read-only classes that still count as occupied, e.g. the ones a failed attempt placed.
        pre_booked_events=data.get("pre_booked_events") or None,
        department=user_dept(user),
        faculty_name=data.get("faculty") or None,
    )

@router.get("/phases")
def get_phases(user=Depends(admin_only)):
    """Read-only phase metadata so the frontend never hardcodes phase
    names/labels for the reorder UI."""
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

def _require_process_dept(process_id: str, dept: str):
    if process_id in process_departments and process_departments[process_id] != dept:
        raise HTTPException(403, "Process belongs to another department.")


@router.get("/status/{process_id}")
def get_status(process_id: str, user=Depends(admin_only)):
    dept = user_dept(user)
    _require_process_dept(process_id, dept)
    payload = _get_status(process_id, dept)
    payload["semester"] = process_semester.get(process_id)
    return payload

def _get_status(process_id: str, dept: str = "CCS"):
    prog = progress_state.get(process_id, 0)
    if prog == -2:
        # Cancellation was requested (progress_state flips to -2 the instant
        # /cancel is called), but the solve loop only actually notices
        # cancel_flags — and removes itself from running_processes — between
        # CP-SAT phases, which can lag the request by a while. Reporting
        # "cancelled" here before that's happened previously let a client
        # think it was safe to start a new solve while the old one was still
        # physically running, which raced /generate's running_processes
        # check and produced a spurious 409. "stopping" tells the client to
        # keep waiting/polling instead.
        if process_id in running_processes:
            return {"status": "stopping", "progress": 0}
        return {"status": "cancelled", "progress": 0}
    if prog == -1:
        # .get, not .pop: the failure modal fetches /failure/{id} after the
        # poller has already seen "failed". Stale entries are cleared when the
        # next solve starts.
        diagnostic = failure_details.get(process_id)
        if diagnostic:
            return {"status": "failed", "progress": 0, "diagnostic": diagnostic}
        return {"status": "failed", "progress": 0}
    if prog == 100:
        out = {"status": "complete", "progress": 100, "event_count": len(get_schedule_dict(dept))}
        if process_id in plan_reports:
            out["load_plan_report"] = plan_reports[process_id]
        return out

    response = {"status": "in_progress", "progress": prog}
    phase_info = phase_state.get(process_id)
    if phase_info:
        response["phase"] = phase_info["phase"]
        response["totalPhases"] = phase_info["totalPhases"]
        response["phaseName"] = phase_info["phaseName"]
        if phase_info.get("phaseKey"):
            response["phaseKey"] = phase_info["phaseKey"]
        if phase_info.get("detail"):
            response["detail"] = phase_info["detail"]
    pending = pending_approvals.get(process_id)
    if pending:
        response["status"] = "awaiting_approval"
        response["approval"] = {
            "id": pending.get("id"),
            "kind": pending.get("kind"),
            "phase": pending.get("phase"),
            "phaseKey": pending.get("phaseKey"),
            "title": pending.get("title"),
            "summary": pending.get("summary"),
            "reasons": pending.get("reasons") or [],
            "impact": pending.get("impact") or "",
        }
    return response


class ApprovalDecisionRequest(BaseModel):
    approval_id: str
    decision: str  # "allow" | "allow_all" | "stop"


@router.post("/approval/{process_id}")
def respond_solve_approval(process_id: str, req: ApprovalDecisionRequest, user=Depends(admin_only)):
    """Unblock a paused solve waiting for user approval to relax constraints."""
    _require_process_dept(process_id, user_dept(user))
    decision = (req.decision or "").strip().lower()
    if decision not in ("allow", "allow_all", "stop"):
        raise HTTPException(status_code=400, detail="decision must be 'allow', 'allow_all', or 'stop'.")
    pending = pending_approvals.get(process_id)
    if not pending:
        return {"ok": True, "resolved": False, "detail": "No pending approval for this process."}
    if req.approval_id and pending.get("id") != req.approval_id:
        return {"ok": True, "resolved": False, "detail": "Approval already superseded."}
    pending["decision"] = decision
    evt = pending.get("event")
    if evt is not None:
        evt.set()
    return {"ok": True, "resolved": True, "decision": decision}

@router.get("/attempt/{process_id}")
def get_attempt(process_id: str, user=Depends(admin_only)):
    """Classes a failed attempt had already placed, in the plain event shape the manual placer reads.
    The manual-by-hand flow passes them as read-only context so they block time and rooms without
    needing to be placed again. Manual pins are left out: the page already has those."""
    dept = user_dept(user)
    _require_process_dept(process_id, dept)
    part = get_partial(process_id, owner=None, department=dept)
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
        ev["_locked"] = False      # shown as scheduled, not as one of the dean's pins
        events.append(ev)
    return {"events": events, "failed_phase": part.get("failed_phase"), "semester": part.get("semester")}

@router.get("/failure/{process_id}")
def get_failure(process_id: str, user=Depends(admin_only)):
    """Why a solve failed, in the shape the failure modal renders:
    title, reasons, and a list of `fixes` the page can run. `failure` is null
    when the backend has nothing to say (the page then shows a generic modal)."""
    _require_process_dept(process_id, user_dept(user))
    return {"failure": failure_details.get(process_id)}

@router.delete("/cancel/{process_id}")
def cancel_solve(process_id: str, user=Depends(admin_only)):
    """Request cancellation of a running solve. Sets progress_state so the
    poller stops immediately, AND sets cancel_flags so the solve loop itself
    actually stops (checked between phases) instead of running to completion
    in the background — which used to let it race a subsequently-started
    solve and corrupt shared state."""
    _require_process_dept(process_id, user_dept(user))
    cancel_flags.add(process_id)
    pending = pending_approvals.get(process_id)
    if pending:
        pending["decision"] = "stop"
        evt = pending.get("event")
        if evt is not None:
            evt.set()
    if process_id in progress_state:
        progress_state[process_id] = -2   # -2 = cancelled
    return {"cancelled": process_id}

@router.get("/diagnostic")
def get_diagnostic(semester: str = None, user=Depends(admin_only)):
    """Diagnostic endpoint to check data availability and potential issues."""
    try:
        from app.core.firebase import get_courses, get_rooms, get_time, get_days, load_all_caches

        # Refresh data
        load_all_caches()

        # Get basic data scoped to the Dean's department
        dept = user_dept(user)
        courses = get_courses(dept)
        rooms = get_rooms(dept)
        time_settings = get_time(dept)
        days = get_days(dept)

        # Apply semester filter
        if semester:
            filtered_courses = [c for c in courses if c.get('semester', '1st Semester') == semester]
        else:
            filtered_courses = courses

        untagged = sorted(str(c.get('courseCode', '?')) for c in courses if not c.get('semester'))
        if untagged and semester and semester != '1st Semester':
            issues_untagged = (f"{len(untagged)} course(s) have no Semester set and are treated as "
                               f"'1st Semester', so they are excluded from '{semester}': "
                               + ", ".join(untagged[:15]) + ("..." if len(untagged) > 15 else ""))
        else:
            issues_untagged = None

        # Calculate totals
        total_room_count = sum(len(room_list) for room_list in rooms.values()) if rooms else 0

        # Analyze potential issues
        issues = []
        if not filtered_courses:
            if semester:
                issues.append(f"No courses found for semester '{semester}' - check semester names in course data")
            else:
                issues.append("No courses loaded - check course collection in database")

        if issues_untagged:
            issues.append(issues_untagged)

        if not rooms:
            issues.append("No room categories configured - go to Settings > Rooms to configure")
        elif total_room_count == 0:
            issues.append("Room categories exist but no actual rooms listed - check room configuration")

        if not days:
            issues.append("No days configured - check day settings")

        # Course distribution by type
        course_types = {}
        for course in filtered_courses:
            code = course.get('courseCode', '').upper()
            if 'NSTP' in code:
                course_types['NSTP'] = course_types.get('NSTP', 0) + 1
            elif code.startswith('GEC') or code.startswith('MAT'):
                course_types['GEC/MAT'] = course_types.get('GEC/MAT', 0) + 1
            elif 'PE' in code or 'PATHFIT' in code:
                course_types['PE'] = course_types.get('PE', 0) + 1
            else:
                year = course.get('yearLevel', 1)
                key = f"Major Y{year}"
                course_types[key] = course_types.get(key, 0) + 1

        return {
            "status": "success",
            "summary": {
                "total_courses": len(courses),
                "filtered_courses": len(filtered_courses),
                "semester_filter": semester,
                "untagged_semester_courses": len(untagged),
                "room_categories": len(rooms) if rooms else 0,
                "total_rooms": total_room_count,
                "days_configured": len(days) if days else 0,
                "time_settings": time_settings
            },
            "course_distribution": course_types,
            "room_details": rooms,
            "issues": issues,
            "recommendation": "No issues found - solver should work" if not issues else "Fix the issues listed above before running solver"
        }

    except Exception as e:
        return {
            "status": "error",
            "error": str(e),
            "recommendation": "Check database connection and data configuration"
        }

def get_result(user=Depends(admin_only)):
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    return {"schedule": list(sched.values()), "count": len(sched), "compliance": get_compliance_report(dept)}

@router.get("/result")
def get_result_endpoint(user=Depends(admin_only)):
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    return {"schedule": list(sched.values()), "count": len(sched), "compliance": get_compliance_report(dept)}

def _final_name_taken(name: str, dept: str = "CCS") -> bool:
    for cid in dict.fromkeys((scoped_doc_id(name, dept), f"{dept}__{name}", name)):
        snap = db.collection("final_schedules").document(cid).get()
        if snap.exists and belongs_to_dept(snap.to_dict() or {}, dept):
            return True
    return False


@router.get("/suggest-name")
def suggest_schedule_name(academic_year: str = None, semester: str = None,
                          label: str = None, user=Depends(admin_only)):
    """Next free Dean name for a term, e.g. "A.Y. 2026-2027, 1st Semester (Dean v2)".
    Lets the frontend prefill the name box with the same convention /save uses."""
    dept = user_dept(user)
    base = base_schedule_name(academic_year, semester, source="admin", label=label)
    return {"name": unique_schedule_name(base, lambda n: _final_name_taken(n, dept))}


@router.post("/save")
def save_schedule(data: dict, user=Depends(admin_only)):
    dept = user_dept(user)
    name = data.get("schedule_name")
    # A blank / "unnamed" name, or an explicit auto_name flag, gets the Dean
    # convention. A name the dean typed themselves is never touched, and
    # re-saving an existing schedule keeps its name (auto_name only applies
    # when that name isn't already a saved schedule).
    if is_placeholder_name(name) or (data.get("auto_name") and not _final_name_taken(name or "", dept)):
        ay  = data.get("academic_year")
        sem = data.get("semester")
        base = base_schedule_name(ay, sem, source="admin", label=data.get("label"))
        name = unique_schedule_name(base, lambda n: _final_name_taken(n, dept))
    current_time = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.%f") + "Z"

    doc_ref, existing_doc, existing_data, doc_id = _resolve_final_schedule_ref(name, dept)
    has_existing = bool(existing_doc and existing_doc.exists)
    display_name = (
        existing_data.get("schedule_name")
        if has_existing and name == doc_id and name.startswith(f"{dept}__")
        else (name[len(f"{dept}__"):] if name.startswith(f"{dept}__") else name)
    )

    dept_sched = get_schedule_dict(dept)
    current_events = data.get("events")
    if current_events is not None:
        # Every event needs a permanent schedule_id before it's stored --
        # not just a locally-generated one for this dict's key. A session
        # can arrive here with none (e.g. the second half of a frontend
        # Split, which deliberately omits schedule_id so the save treats it
        # as a new insert). Assigning the id here, onto the event dict
        # itself, means it's still there in `current_events` below when
        # that list gets written to Firestore as doc_data["events"] -- so
        # it has a stable identity for every future diff/version-history
        # comparison instead of permanently falling through _diff_events'
        # schedule_id-only matching (previously: the uuid was minted for
        # schedule_dict's key and then thrown away, so the saved event
        # itself still had no schedule_id, and _diff_events silently drops
        # any event with schedule_id is None from both sides of the diff --
        # that's why a just-split session's second half never showed up as
        # "added" in Version History).
        dept_sched.clear()
        for ev in current_events:
            if not ev.get("schedule_id"):
                ev["schedule_id"] = str(uuid.uuid4())
            dept_sched[str(ev["schedule_id"])] = ev
    else:
        # Back-compat path: caller didn't send events explicitly (e.g. the
        # auto-save-after-drag-drop flow), fall back to whatever is
        # currently in the shared in-memory dict.
        current_events = list(dept_sched.values())

    # Load existing events — from embedded field (new) or subcollection (legacy).
    existing_events = _read_events_embedded(existing_data, doc_ref, cache_key=f"final:{doc_id}") if has_existing else []

    # A brand-new schedule (nothing in Firestore yet) always counts as changed
    is_new         = not existing_data
    current_fp     = _event_fingerprint(current_events)
    existing_fp    = _event_fingerprint(existing_events) if existing_events else None
    events_changed = is_new or (current_fp != existing_fp)

    existing_version = existing_data.get("version", 1)

    # The label for whatever is CURRENTLY live, about to be overwritten by
    # this save. If the live doc is a restored preview, `restoredFromVersion`
    # is what it actually reflects -- the frozen `version` field would
    # mislabel it (same logic restore_version uses below). Without this,
    # saving on top of a restore archives the restored content under the
    # OLD version's number, producing a second, differently-shaped
    # versionHistory entry with a version number that's already taken.
    existing_label = existing_data.get("restoredFromVersion") or existing_version

    # Lightweight history entries -- no embedded event arrays. Each entry
    # carries a fingerprint so dedupe checks below never need to load a
    # full snapshot's events.
    version_history = list(existing_data.get("versionHistory", []))

    # Dedupe by content fingerprint, not by version number -- if the live
    # doc's content already exists somewhere in history (e.g. it's an
    # unedited restore), don't archive a duplicate copy of it under a
    # colliding label.
    already_archived = existing_fp is not None and any(
        v.get("fingerprint") == existing_fp for v in version_history
    )

    # Add history entry only when content changed, this isn't the first
    # ever save, and it isn't already sitting in history under another label
    if events_changed and not is_new and not already_archived:
        version_history.append({
            "version":     existing_label,
            "savedAt":     existing_data.get("savedAt", existing_data.get("createdAt", current_time)),
            "eventCount":  len(existing_events),
            "user":        user.get("email", "unknown"),
            "fingerprint": existing_fp,
        })
        # Persist the full snapshot separately so the parent doc stays small.
        _write_version_snapshot(doc_ref, existing_label, existing_events)

    # Keep last 50 restore points (increased from 10)
    version_history = version_history[-50:]
    _prune_version_snapshots(doc_ref, {v.get("version") for v in version_history})

    # Mint a version number that has never been used before. A plain
    # `existing_version + 1` looks safe but isn't: once a restore has
    # happened, `version` stays frozen while versionHistory can already
    # contain higher-or-equal numbers (e.g. the archived pre-restore
    # snapshot), so a naive +1 can reuse a number that's already taken --
    # two different snapshots end up sharing a "version 5" label, which is
    # exactly what breaks restoring that version later.
    known_versions = [existing_version] + [v.get("version", 1) for v in version_history]
    if existing_data.get("restoredFromVersion"):
        known_versions.append(existing_data["restoredFromVersion"])
    version = (max(known_versions) + 1) if events_changed else existing_version

    doc_data = {
        "schedule_name":  display_name,
        "department":     dept,
        "academicYear":   data.get("academic_year") or existing_data.get("academicYear"),
        "semester":       data.get("semester") or existing_data.get("semester"),
        "finalized":      data.get("finalized", existing_data.get("finalized", False)),
        "version":        version,
        "lastModified":   current_time,
        "savedAt":        current_time,
        "eventCount":     len(current_events),
        "createdAt":      existing_data.get("createdAt", current_time),
        "versionHistory": version_history,
        "source":         existing_data.get("source", "admin"),
        # ── Hybrid: events live in the parent document (1 read/write) ────────
        "events":         current_events,
    }

    doc_ref.set(doc_data)
    # Warm the cache immediately so the next read is free.
    event_cache.put(f"final:{doc_id}", current_events)

    # ── Legacy subcollection cleanup ─────────────────────────────────────────
    # If this schedule previously used the old subcollection layout, clean up
    # the orphaned event docs now that events are embedded in the parent doc.
    # We only do this when we *know* the old format was in use (no "events"
    # field existed before this save).
    if existing_doc is not None and existing_doc.exists and "events" not in existing_data:
        _delete_subcollection(doc_ref.collection("events"))

    return {
        "saved":        display_name,
        "id":           doc_id,
        "version":      version,
        "savedAt":      current_time,
        "eventCount":   len(current_events),
        "changed":      events_changed,
    }

class RenameAdminRequest(BaseModel):
    newName: str

@router.patch("/rename/{name}")
def rename_admin_schedule(name: str, req: RenameAdminRequest, user=Depends(admin_only)):
    dept = user_dept(user)
    old_ref, old_doc, doc_data, old_doc_id = _resolve_final_schedule_ref(name, dept)
    if not old_doc or not old_doc.exists:
        raise HTTPException(404, "Schedule not found")

    new_name = req.newName.strip()
    if not new_name:
        raise HTTPException(400, "New name cannot be empty")
    old_display = doc_data.get("schedule_name") or (old_doc_id[len(f"{dept}__"):] if old_doc_id.startswith(f"{dept}__") else old_doc_id)
    new_doc_id = scoped_doc_id(new_name, dept)
    if old_display == new_name or old_doc_id == new_doc_id:
        return {"renamed": new_name, "id": old_doc_id}

    new_ref = db.collection("final_schedules").document(new_doc_id)
    new_snap = new_ref.get()
    if new_snap.exists:
        if belongs_to_dept(new_snap.to_dict() or {}, dept):
            raise HTTPException(400, "A schedule with that name already exists")
        new_doc_id = f"{dept}__{new_name}"
        new_ref = db.collection("final_schedules").document(new_doc_id)
        if new_ref.get().exists:
            raise HTTPException(400, "A schedule with that name already exists")

    # Copy main document (events are already embedded in doc_data for new-format
    # schedules, so the new doc gets them for free with a single set() call).
    doc_data["schedule_name"] = new_name
    doc_data["department"] = dept
    doc_data["lastModified"] = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.%f") + "Z"
    new_ref.set(doc_data)

    batch = db.batch()
    count = 0

    # ── Move events subcollection (legacy format only) ───────────────────────
    # For new-format schedules the events are embedded in doc_data above —
    # the subcollection is empty / doesn't exist, so this loop is a no-op.
    for ev_doc in old_ref.collection("events").stream():
        batch.set(new_ref.collection("events").document(ev_doc.id), ev_doc.to_dict())
        batch.delete(ev_doc.reference)
        count += 2
        if count >= 450:
            batch.commit()
            batch = db.batch()
            count = 0

    # ── Move versions subcollection (always present) ─────────────────────────
    for v_doc in old_ref.collection("versions").stream():
        batch.set(new_ref.collection("versions").document(v_doc.id), v_doc.to_dict())
        batch.delete(v_doc.reference)
        count += 2
        if count >= 450:
            batch.commit()
            batch = db.batch()
            count = 0

    if count > 0:
        batch.commit()

    old_ref.delete()
    event_cache.invalidate(f"final:{old_doc_id}")
    # Warm cache for the new name immediately.
    events = doc_data.get("events") or []
    if events:
        event_cache.put(f"final:{new_doc_id}", events)

    return {"renamed": new_name, "id": new_doc_id}

@router.get("/final")
def list_saved(user=Depends(any_authenticated)):
    dept = user_dept(user)
    docs = db.collection("final_schedules").select([
        "schedule_name", "academicYear", "semester", "finalized", "department",
        "createdAt", "lastModified", "savedAt", "version", "eventCount", "source"
    ]).stream()
    
    out = []
    for d in docs:
        data = d.to_dict()
        if not belongs_to_dept(data, dept):
            continue
        out.append({
            "id": d.id,
            "name": data.get("schedule_name", d.id),
            "academicYear": data.get("academicYear"),
            "semester": data.get("semester"),
            "finalized": data.get("finalized", False),
            "createdAt": data.get("createdAt"),
            "lastModified": data.get("lastModified"),
            "savedAt": data.get("savedAt"),
            "version": data.get("version", 1),
            "eventCount": data.get("eventCount", 0),
            "source": data.get("source"),
        })
    return out

@router.get("/final/active")
def get_active(academic_year: str, semester: str, user=Depends(any_authenticated)):
    dept = user_dept(user)
    docs = db.collection("final_schedules")\
        .where("academicYear", "==", academic_year)\
        .where("semester", "==", semester)\
        .where("finalized", "==", True)\
        .stream()
    for d in docs:
        data = d.to_dict()
        if not belongs_to_dept(data, dept):
            continue
        data["schedule"] = _read_events_embedded(data, d.reference, cache_key=f"final:{d.id}")
        return data
    raise HTTPException(404, "Active schedule not found")

@router.get("/final/{name}")
def load_saved(name: str, user=Depends(any_authenticated)):
    dept = user_dept(user)
    doc_ref, doc, data, doc_id = _resolve_final_schedule_ref(name, dept)
    if not doc or not doc.exists:
        raise HTTPException(404, "Schedule not found")

    # _read_events_embedded: if "events" is in data (new hybrid format) this
    # costs 0 extra Firestore reads — the events are already in `data`.
    # Falls back to subcollection stream for legacy schedules.
    raw_list = _read_events_embedded(data, doc_ref, cache_key=f"final:{doc_id}")
    set_schedule_dict(dept, {str(ev.get("schedule_id")): ev for ev in raw_list})

    # Strip embedded events from the metadata payload — the frontend expects
    # them under the "schedule" key, not "events", and we don't want to send
    # the array twice in the response.
    response_data = {k: v for k, v in data.items() if k != "events"}
    return {
        **response_data,
        "id": doc_id,
        "schedule": raw_list,
        "versionHistory": data.get("versionHistory", []),
    }

def _unfinalize_final_schedule(doc_ref, data: dict, user: dict, department: str | None = None):
    """Shared core of unpublishing a final_schedules doc: flips its own
    finalized flag, unapproves any coordinator submissions for that term,
    and — if it was generated from a Master Schedule queue — puts that master
    schedule back into draft. The queue itself is NEVER reopened; it stays
    closed after an unpublish.

    Used both by the explicit /unfinalize endpoint and by finalize_schedule's
    "un-publish whatever else was published for this term" step, so that
    replacing the published schedule for a term is a real revert-to-draft in
    every case, not just a flipped flag on the doc that got bumped."""
    dept = department or (data.get("department") or user_dept(user))
    doc_ref.update({"finalized": False})

    ay = data.get("academicYear")
    sem = data.get("semester")
    if not (ay and sem):
        return

    schedules = db.collection("coordinator_schedules") \
        .where("academicYear", "==", ay) \
        .where("semester", "==", sem) \
        .where("status", "in", ["submitted", "approved"]) \
        .stream()
    batch = db.batch()
    count = 0
    now = (datetime.utcnow().isoformat() + "Z")
    for s in schedules:
        if not belongs_to_dept(s.to_dict() or {}, dept):
            continue
        batch.update(s.reference, {
            "status": "draft",
            "approvedAt": None,
            "approvedBy": None,
            "submittedAt": None,
            "unfinalizedNote": f"The master schedule for {sem} {ay} was unpublished.",
            "updatedAt": now
        })
        count += 1
        if count >= 450:
            batch.commit()
            batch = db.batch()
            count = 0

    if count:
        batch.commit()

    # Put the master schedule this specific final schedule was published from
    # back into draft -- keyed off the queueId stamped on this exact
    # final_schedules doc (see approval.py's finalize_master_schedule), not by
    # matching academicYear/semester. The queue is left alone and stays closed.
    # Manually admin-saved schedules (source != "queue") never carry a
    # queueId and are correctly left alone.
    origin_queue_id = data.get("queueId") if data.get("source") == "queue" else None
    if origin_queue_id:
        master_docs = db.collection("master_schedules").where("queueId", "==", origin_queue_id).get()
        for m in master_docs:
            if not belongs_to_dept(m.to_dict() or {}, dept):
                continue
            m.reference.update({"status": "draft", "updatedAt": now})
            event_cache.invalidate(f"master:{m.id}")

        log_audit_event(origin_queue_id, "MASTER_UNFINALIZED", user, target_program="Master", details=f"Unpublished {sem} {ay} from the schedule list view. Queue stays closed.")


@router.get("/active-queue")
def active_queue(user=Depends(admin_only)):
    """Which queue is active right now, if any. (No longer used by the
    unpublish flow, since unpublishing never reopens a queue.)"""
    dept = user_dept(user)
    for d in db.collection("coordinator_queues").where("status", "==", "active").stream():
        o = d.to_dict() or {}
        if not belongs_to_dept(o, dept):
            continue
        return {"queue": {"id": d.id, "semester": o.get("semester"), "academicYear": o.get("academicYear")}}
    return {"queue": None}


@router.get("/publish-impact")
def publish_impact(academic_year: str, semester: str, user=Depends(admin_only)):
    """Read-only preview of what publishing a schedule for this term would touch.

    Same academicYear+semester equality query finalize_schedule already runs on
    coordinator_queues (no new index needed). The queue doc already
    carries programStatus, so no extra queries are needed for the counts."""
    dept = user_dept(user)
    docs = db.collection("coordinator_queues") \
        .where("academicYear", "==", academic_year) \
        .where("semester", "==", semester) \
        .stream()
    for d in docs:
        q = d.to_dict() or {}
        if not belongs_to_dept(q, dept):
            continue
        if q.get("status") == "completed":
            return {"queue": None}
        statuses = q.get("programStatus", {}) or {}
        return {"queue": {
            "id": d.id,
            "total": len(q.get("queue", [])),
            "approved": sum(1 for v in statuses.values() if v == "approved"),
        }}
    return {"queue": None}

@router.post("/final/{name}/finalize")
def finalize_schedule(name: str, user=Depends(admin_only)):
    dept = user_dept(user)
    doc_ref, doc, data, doc_id = _resolve_final_schedule_ref(name, dept)
    if not doc or not doc.exists:
        raise HTTPException(404, "Schedule not found")

    ay = data.get("academicYear")
    sem = data.get("semester")

    if ay and sem:
        other_docs = db.collection("final_schedules")\
            .where("academicYear", "==", ay)\
            .where("semester", "==", sem)\
            .where("finalized", "==", True)\
            .stream()

        for d in other_docs:
            other_data = d.to_dict() or {}
            if d.id != doc_id and belongs_to_dept(other_data, dept):
                # Full revert-to-draft for whatever was previously published,
                # not just flipping its finalized flag -- otherwise a sibling
                # that came from a Master Schedule queue would be left
                # showing "finalized: false" while its queue stayed
                # "completed" and its master schedule stayed "finalized",
                # a state the dedicated /unfinalize endpoint never produces.
                _unfinalize_final_schedule(d.reference, other_data, user, department=dept)

    doc_ref.update({"finalized": True})

    # Publishing a schedule for a term closes out that term's live queue
    # too -- otherwise the queue sits around looking active/waiting for
    # coordinators to keep submitting into a term that's already published,
    # which is exactly the confusing state this is meant to prevent.
    #
    # NOTE: this used to add a third .where("status", "!=", "completed")
    # clause directly in the query. Combining a "!=" filter with two other
    # equality filters needs its own Firestore composite index (distinct
    # from the plain academicYear+semester index create_queue's duplicate
    # check already relies on) -- without it Firestore silently returns no
    # matches instead of raising, so the schedule still finalized fine but
    # the queue never closed. Filtering "not completed" in Python sidesteps
    # needing that extra index entirely.
    if ay and sem:
        now = (datetime.utcnow().isoformat() + "Z")
        matching_queues = db.collection("coordinator_queues") \
            .where("academicYear", "==", ay) \
            .where("semester", "==", sem) \
            .stream()
        for q in matching_queues:
            q_data = q.to_dict() or {}
            if not belongs_to_dept(q_data, dept):
                continue
            if q_data.get("status") == "completed":
                continue
            q.reference.update({"status": "completed", "updatedAt": now})
            log_audit_event(q.id, "QUEUE_FINISHED", user, target_program="Master", details=f"Auto-finished — {sem} {ay} was published from the schedule list view")

    sched_label = data.get("name") or name
    term_str = " ".join(x for x in (sem, ay) if x)
    log_activity(
        "SCHEDULE_FINALIZED", user, "schedules", sched_label, dept,
        details=f"Published schedule '{sched_label}'" + (f" ({term_str})" if term_str else ""),
        entity_type="schedule", entity_id=doc_id,
    )
    return {"finalized": doc_id}

@router.post("/final/{name}/unfinalize")
def unfinalize_schedule(name: str, user=Depends(admin_only)):
    dept = user_dept(user)
    doc_ref, doc, data, doc_id = _resolve_final_schedule_ref(name, dept)
    if not doc or not doc.exists:
        raise HTTPException(404, "Schedule not found")

    _unfinalize_final_schedule(doc_ref, data, user, department=dept)

    sched_label = data.get("name") or name
    term_str = " ".join(x for x in (data.get("semester"), data.get("academicYear")) if x)
    log_activity(
        "SCHEDULE_UNFINALIZED", user, "schedules", sched_label, dept,
        details=f"Unpublished schedule '{sched_label}'" + (f" ({term_str})" if term_str else ""),
        entity_type="schedule", entity_id=doc_id,
    )
    return {"unfinalized": doc_id, "queueReopened": False}

@router.put("/final/{name}/metadata")
def update_metadata(name: str, data: dict, user=Depends(admin_only)):
    dept = user_dept(user)
    doc_ref, doc, _, doc_id = _resolve_final_schedule_ref(name, dept)
    if not doc or not doc.exists:
        raise HTTPException(404, "Schedule not found")

    updates = {}
    if "academic_year" in data:
        updates["academicYear"] = data["academic_year"]
    if "semester" in data:
        updates["semester"] = data["semester"]

    if updates:
        doc_ref.update(updates)

    return {"updated": doc_id}

@router.post("/final/{name}/restore/{version}")
def restore_version(name: str, version: int, user=Depends(admin_only)):
    """Restore a schedule's events to a previous saved version.

    Does NOT create a new version — the restored data becomes the
    current live state. The user can then review and save if satisfied.
    The restored events are loaded into schedule_dict so the next
    GET /final/{name} reflects them immediately.
    """
    dept = user_dept(user)
    doc_ref, doc, data, doc_id = _resolve_final_schedule_ref(name, dept)
    if not doc or not doc.exists:
        raise HTTPException(404, "Schedule not found")

    if data.get("finalized"):
        raise HTTPException(
            403,
            "Cannot restore a previous version while this schedule is finalized. "
            "Unfinalize it first."
        )

    version_history = data.get("versionHistory", [])

    # Find the target version entry
    target = next((v for v in version_history if v.get("version") == version), None)
    if not target:
        raise HTTPException(404, f"Version {version} not found in history")

    restored_events = _read_version_snapshot(doc_ref, version)
    if not restored_events:
        raise HTTPException(422, f"Version {version} has no stored schedule data and cannot be restored")

    current_time = datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.%f") + "Z"

    # Archive whatever is CURRENTLY live before we clobber it. Without this,
    # restoring an old version would silently destroy the most recent save
    # (or a previous restore's preview) if it wasn't already captured in
    # history somewhere.
    #
    # NOTE: we dedupe by content fingerprint, not by the `version` number.
    # `version` is frozen across restores by design (a restore is a preview,
    # not a new save) — so after the very first restore, a `version_history`
    # entry with that version number already exists forever, and a
    # number-based check would wrongly treat every later restore's live
    # state as "already archived" and skip archiving it, silently losing it.
    current_live_events = _read_events_embedded(data, doc_ref, cache_key=f"final:{doc_id}")
    # The label for whatever's currently live. If we're already viewing a
    # restored preview, `restoredFromVersion` is what it actually reflects —
    # NOT the frozen `version` field, which never changes across restores
    # and would mislabel the archived snapshot with the wrong number.
    current_version = data.get("restoredFromVersion") or data.get("version", 1)
    current_fp = _event_fingerprint(current_live_events) if current_live_events else None
    already_archived = current_fp is not None and any(
        v.get("fingerprint") == current_fp for v in version_history
    )
    if current_live_events and not already_archived:
        version_history = version_history + [{
            "version":     current_version,
            "savedAt":     data.get("savedAt", data.get("createdAt", current_time)),
            "eventCount":  len(current_live_events),
            "user":        data.get("restoredBy") or "system",
            "fingerprint": current_fp,
        }]
        version_history = version_history[-50:]
        _write_version_snapshot(doc_ref, current_version, current_live_events)
        _prune_version_snapshots(doc_ref, {v.get("version") for v in version_history})

    # Swap dept schedule_dict to the restored events
    set_schedule_dict(dept, {str(ev.get("schedule_id")): ev for ev in restored_events})

    # Write restored events back into the parent document (hybrid format)
    # and update metadata in a single doc_ref.update() call.
    doc_ref.update({
        "events":              restored_events,
        "versionHistory":      version_history,
        "eventCount":          len(restored_events),
        "lastModified":        current_time,
        "restoredFromVersion": version,
        "restoredAt":          current_time,
        "restoredBy":          user.get("email", "unknown"),
    })
    # Warm the cache with the restored events.
    event_cache.put(f"final:{doc_id}", restored_events)

    sched_label = data.get("name") or name
    log_activity(
        "SCHEDULE_VERSION_RESTORED", user, "schedules", sched_label, dept,
        details=f"Restored '{sched_label}' from v{current_version} to v{version} ({len(restored_events)} sessions)",
        entity_type="schedule", entity_id=doc_id,
    )
    return {
        "restored": doc_id,
        "fromVersion": version,
        "eventCount": len(restored_events),
        "restoredAt": current_time,
    }

@router.get("/final/{name}/diff/{version}")
def get_version_diff(name: str, version: int, user=Depends(any_authenticated)):
    """Changelog for a version: what actually changed compared to the
    version immediately before it. Works for an archived saved version
    (compares to its predecessor in versionHistory) and for the current
    live/unsaved version (compares to the most recently saved version).

    For the oldest recorded version there's nothing older to compare
    against, so every session in it is reported as "added" — that's the
    correct reading of "this is where history starts", not a bug.
    """
    dept = user_dept(user)
    doc_ref, doc, data, doc_id = _resolve_final_schedule_ref(name, dept)
    if not doc or not doc.exists:
        raise HTTPException(404, "Schedule not found")

    # Sort by savedAt (not version number) because `version` freezes across
    # restores and can repeat across entries — savedAt is always a real,
    # strictly-increasing timeline of what actually happened.
    version_history = sorted(
        data.get("versionHistory", []),
        key=lambda v: v.get("savedAt") or ""
    )

    target_events = _read_version_snapshot(doc_ref, version)
    if target_events is None:
        # Not archived as a snapshot yet — only valid if it's the current
        # live version (the one that hasn't been superseded by a save/restore).
        if data.get("version") == version and not data.get("restoredFromVersion"):
            target_events = _read_events_embedded(data, doc_ref, cache_key=f"final:{doc_id}")
        else:
            raise HTTPException(404, f"Version {version} has no stored schedule data")

    idx = next((i for i, v in enumerate(version_history) if v.get("version") == version), None)
    if idx is not None:
        # An archived version — compare against whatever came right before it.
        prev_version = version_history[idx - 1]["version"] if idx > 0 else None
    else:
        # Not archived — this is the live current state. Its predecessor is
        # simply the most recently saved version, if any exists yet.
        prev_version = version_history[-1]["version"] if version_history else None
    prev_events = _read_version_snapshot(doc_ref, prev_version) if prev_version is not None else []

    diff = _diff_events(prev_events, target_events)
    diff["version"] = version
    diff["comparedTo"] = prev_version
    return diff

@router.delete("/final/{name}")
def delete_saved(name: str, user=Depends(admin_only)):
    dept = user_dept(user)
    doc_ref, doc, data, doc_id = _resolve_final_schedule_ref(name, dept)

    if doc and doc.exists:
        ay = data.get("academicYear")
        sem = data.get("semester")

        # Unapprove associated coordinator schedules in this department only
        if ay and sem:
            schedules = db.collection("coordinator_schedules") \
                .where("academicYear", "==", ay) \
                .where("semester", "==", sem) \
                .where("status", "in", ["submitted", "approved"]) \
                .stream()
            batch = db.batch()
            count = 0
            now = (datetime.utcnow().isoformat() + "Z")
            for s in schedules:
                if not belongs_to_dept(s.to_dict() or {}, dept):
                    continue
                batch.update(s.reference, {
                    "status": "draft",
                    "approvedAt": None,
                    "approvedBy": None,
                    "submittedAt": None,
                    "updatedAt": now
                })
                count += 1
                if count >= 450:
                    batch.commit()
                    batch = db.batch()
                    count = 0
            if count:
                batch.commit()

    _delete_subcollection(doc_ref.collection("events"))
    _delete_subcollection(doc_ref.collection("versions"))
    doc_ref.delete()
    event_cache.invalidate(f"final:{doc_id}")
    if doc and doc.exists:
        sched_label = (data or {}).get("name") or name
        log_activity(
            "SCHEDULE_DELETED", user, "schedules", sched_label, dept,
            details=f"Deleted saved schedule '{sched_label}'",
            entity_type="schedule", entity_id=doc_id,
        )
    return {"deleted": doc_id}