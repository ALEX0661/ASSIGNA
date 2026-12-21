# Module-level in-memory state.
# IMPORTANT: FastAPI must run with --workers 1.
# Multiple OS workers = separate process memory = these dicts will be empty
# on non-solver workers, breaking status polling and result retrieval.

schedule_dict = {}       # CCS default in-memory schedule alias (kept for backwards compat)
schedule_dict_by_dept = {"CCS": schedule_dict}  # department -> {schedule_id: event}
progress_state = {}      # process_id -> int (0-100) or -1 (failed) or -2 (cancelled)
failure_details = {}     # process_id -> diagnostic dict from _analyze_phase_failure(),
                          # kept separate from progress_state so that dict stays numeric-only
process_departments = {} # process_id -> normalised department code
phase_state = {}         # process_id -> {"phase": int, "totalPhases": int, "phaseName": str}
                          # current CP-SAT phase being solved, for the frontend phase stepper
faculty_occupied = {}    # faculty_name -> set of occupied slot indices

# Real solve lifecycle tracking. progress_state alone isn't enough to know
# whether a solve is *physically* still running: "cancel" used to only set
# progress_state[id] = -2, which just stopped the frontend poller — the
# background thread kept executing to completion regardless, still mutating
# shared caches/globals. That's what let a cancelled-then-restarted solve
# race against its own zombie predecessor and blow up with "Impossible
# Constraints" on the retry.
running_processes = set()   # process_ids whose solve loop is currently executing
cancel_flags = set()        # process_ids that have been asked to stop; the
                             # solve loop checks this between phases and bails
last_compliance_report = {}  # "latest" / process_id -> policy compliance report dict
last_compliance_report_by_dept = {}  # department -> latest compliance report dict
plan_reports = {}            # process_id -> load_first plan fulfillment report dict
pending_approvals = {}       # process_id -> {id, kind, phase, phaseKey, title, summary, reasons, impact, event, decision}


def get_schedule_dict(department: str = "CCS") -> dict:
    """Return the mutable in-memory schedule dict scoped to `department`."""
    from app.core.departments import effective_dept
    dept = effective_dept(department)
    if dept not in schedule_dict_by_dept:
        schedule_dict_by_dept[dept] = {}
    return schedule_dict_by_dept[dept]


def set_schedule_dict(department: str, events) -> dict:
    """Replace the in-memory schedule dict for `department` in-place."""
    import uuid
    target = get_schedule_dict(department)
    target.clear()
    if isinstance(events, dict):
        target.update(events)
    elif isinstance(events, list):
        for ev in events:
            sid = ev.get("schedule_id") if isinstance(ev, dict) else None
            target[str(sid if sid is not None else uuid.uuid4())] = ev
    return target


def get_compliance_report(department: str = "CCS", process_id: str | None = None):
    """Return compliance report by process_id (if supplied) or latest for `department`."""
    from app.core.departments import effective_dept, DEFAULT_DEPARTMENT
    if process_id and process_id in last_compliance_report:
        return last_compliance_report.get(process_id)
    dept = effective_dept(department)
    if dept in last_compliance_report_by_dept:
        return last_compliance_report_by_dept.get(dept)
    if dept == DEFAULT_DEPARTMENT:
        return last_compliance_report.get("latest")
    return None


def set_compliance_report(department: str, report: dict, process_id: str | None = None) -> None:
    """Store latest compliance report scoped to `department` (and optionally `process_id`)."""
    from app.core.departments import effective_dept, DEFAULT_DEPARTMENT
    dept = effective_dept(department)
    last_compliance_report_by_dept[dept] = report
    if dept == DEFAULT_DEPARTMENT:
        last_compliance_report["latest"] = report
    if process_id:
        last_compliance_report[process_id] = report


def clear_dept_failures(department: str) -> None:
    """Remove only failure_details recorded for `department`."""
    from app.core.departments import effective_dept
    dept = effective_dept(department)
    for pid in list(failure_details.keys()):
        if effective_dept(process_departments.get(pid, "CCS")) == dept:
            failure_details.pop(pid, None)