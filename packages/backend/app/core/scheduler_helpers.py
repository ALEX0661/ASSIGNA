from ortools.sat.python import cp_model
from collections import defaultdict
from app.core.scheduling_policy import (
    get_policy, normalize_policy, _parse_period_hours, _fmt_hour,
)
import logging
import copy
from enum import Enum

logger = logging.getLogger("schedgeneration")

# --- PHASES ---
class SchedulingPhase(Enum):
    NSTP = 1        # Phase 1: Strictly Fri/Sat only
    GEC_MAT = 2     # Phase 2: Strict Mon-Thu Pattern + Timeframes
    MAJORS_Y4 = 3   # Phase 3: Practicum
    MAJORS_Y3 = 4   
    MAJORS_Y2 = 5   
    MAJORS_Y1 = 6
    PE = 7          # Phase 7: Last (to fill edges)

# --- Constants ---
PHYSICAL_SESSION_LIMIT = 6 
MAX_PHYSICAL_SESSIONS_PER_DAY = 2 

# --- Mirrored-day templates for MAJORS_Y1..Y4 -------------------------------
# Master switch. Flip to False to get byte-identical pre-change behaviour so
# before/after solve times can be measured on the same data.
ENABLE_MAJOR_TEMPLATES = True

# Each requirement (one course-block's lecture OR lab) picks exactly ONE of:
#   tid -> (day indices touched, layout)
#   "same"   = one part on each day, identical intra-day offset (mirrored pair)
#   "contig" = all parts back-to-back on a single day (re-merged into one
#              event at extraction time, so the user sees one continuous block)
# Day indices assume 0=Mon .. 5=Sat, the same assumption GEC/NSTP already bake in.
MAJOR_TEMPLATES = {
    0: ((0, 1), "same"),    # Mon + Tue mirrored
    1: ((2,),   "contig"),  # Wed full
    2: ((3, 4), "same"),    # Thu + Fri mirrored
    3: ((5,),   "contig"),  # Sat full
}

MIN_SPLIT_SLOTS = 2   # never create a mirrored half shorter than 1 hour
MAX_FULL_SLOTS  = 8   # never create a single continuous block longer than 4 hours

# PE soft-preference weights [Plan B]. PE has no hard placement filter
# anymore (see get_valid_domain) -- these just steer the PE phase's own
# objective toward placements that are weekend, at the edge of the
# section's day, or adjacent to that section's NSTP slot. Tune after
# watching real PE-phase logs (each solve logs the actual hit-rate per tag).
PE_WEIGHT_WEEKEND = 3
PE_WEIGHT_EDGE = 2
PE_WEIGHT_NSTP_ADJACENT = 1

# Soft preferences configured in Settings -> Placement rules.
#   W_TIME_PREF : reward per requirement placed inside its category's
#                 preferred time of day (e.g. GEC mornings, Majors afternoons)
#   W_SPREAD    : penalty per slot of the busiest day, so a category's classes
#                 are balanced across its days instead of piling onto Mon/Tue
# Both only exist when the category turns them on, so a policy that does not
# use them builds exactly the same model as before. When any are present the
# phase gets an objective, so the solver also stops once it is within
# SOFT_GAP_LIMIT of the best possible score rather than burning the whole
# timeout proving optimality.
W_TIME_PREF = 10
W_SPREAD = 4
SOFT_GAP_LIMIT = 0.02
# Solving is two-stage when soft preferences exist: stage 1 finds any valid
# schedule exactly as before (fast, full timeout), stage 2 spends at most this
# many seconds improving it toward the preferences, starting FROM stage 1's
# answer. So turning a preference on can never make a phase fail or run long.
SOFT_IMPROVE_SECONDS = 8

# Relaxation tiers tried in order when a majors phase will not solve.
#   0 = the four templates above
#   1 = the four templates + a full-day option on every other active day
#   2 = legacy create_constrained_session() behaviour (no mirroring)
MAJOR_TEMPLATE_TIERS = 3

# The order solve() falls back to today: phases sorted by their enum value.
# Exposed as a named constant so routers can advertise the default without
# recomputing/duplicating the sort logic.
DEFAULT_PHASE_ORDER = [p.name for p in sorted(SchedulingPhase, key=lambda p: p.value)]
PHASE_ORDER = DEFAULT_PHASE_ORDER


_STATUS_NAMES = {
    cp_model.OPTIMAL: "OPTIMAL",
    cp_model.FEASIBLE: "FEASIBLE",
    cp_model.INFEASIBLE: "INFEASIBLE",
    cp_model.MODEL_INVALID: "MODEL_INVALID",
    cp_model.UNKNOWN: "UNKNOWN",
}


def solver_status_name(status) -> str:
    return _STATUS_NAMES.get(status, str(status))


# Friendly names for the failure modal (the keys are the SchedulingPhase names).
PHASE_LABELS = {
    "NSTP": "NSTP",
    "GEC_MAT": "GEC & MAT",
    "MAJORS_Y4": "4th year majors",
    "MAJORS_Y3": "3rd year majors",
    "MAJORS_Y2": "2nd year majors",
    "MAJORS_Y1": "1st year majors",
    "PE": "PE",
}
PHASE_META = PHASE_LABELS


def _fmt_clock(h: float) -> str:
    hr = int(h)
    mm = int(round((h - hr) * 60))
    return f"{hr % 12 or 12}:{mm:02d} {'AM' if hr % 24 < 12 else 'PM'}"


def _fix(fix_id, kind, label, detail, *, risk="none", recommended=False, **params):
    """One thing the admin can do about a failed solve.

    The frontend runs it by `kind`:
      policy_patch         params: category, patch   -> save the rule change, then retry
      reorder_phase        params: phase, order      -> use this phase order, then retry
      retry_without_locked params: count             -> retry ignoring manual placements
      open_manual          params: phase             -> open Manual Placement
      goto                 params: target            -> rooms | hours | policy | courses
      free_phases          params: free_phases, phase -> keep the classes already placed except
                           those phases, put the failed phase first, then continue
      retry                                          -> start over with the same settings
    `params.resumable` on a policy_patch means "also offer to continue from the failed
    phase instead of starting over".
    `risk` is what the card warns about: none | order | setting | move.
    """
    return {"id": fix_id, "kind": kind, "label": label, "detail": detail,
            "risk": risk, "recommended": recommended, "params": params}


def _failure_payload(code, title, reasons, suggestions=(), fixes=(), **extra):
    """Failure diagnostic in the one shape the frontend modal reads. Anything
    that stops a solve should go through this, so the admin always gets a
    reason and something to try."""
    fixes = list(fixes)
    if fixes and not any(f.get("recommended") for f in fixes):
        fixes[0]["recommended"] = True
    payload = {
        "status": "failed",
        "code": code,
        "title": title,
        "failed_phase": None,
        "phase_label": None,
        "solver_status": None,
        "timed_out": False,
        "course_count": 0,
        "section_count": 0,
        "reasons": list(reasons),
        "suggestions": list(suggestions),
        "fixes": fixes,
        "solve_stats": [],
        "partial": None,
        "notes": [],       # [{tone, title, text}] context the modal shows apart from the reasons
    }
    payload.update(extra)
    return payload


# Progress from failed runs, kept in memory so a retry can continue from the failed
# phase instead of starting over. process_id -> {semester, order, failed_phase,
# events, fingerprint}. Only the newest few are kept.
partial_results: dict = {}
_MAX_PARTIALS = 3


def _store_partial(process_id, data):
    from app.core.departments import effective_dept
    dept = effective_dept(data.get("department"))
    data["department"] = dept
    partial_results.pop(process_id, None)
    partial_results[process_id] = data
    dept_keys = [k for k, v in partial_results.items() if effective_dept((v or {}).get("department")) == dept]
    while len(dept_keys) > _MAX_PARTIALS:
        oldest = dept_keys.pop(0)
        partial_results.pop(oldest, None)


# Rule exceptions a coordinator used for their latest generation: {"program", "override"}.
# Read when they save, so the dean can see the schedule was built with exceptions.
last_policy_override: dict = {}


def merge_policy_override(base: dict, override) -> dict:
    """Copy of `base` with each category's keys replaced per `override` ({category: {key: value}}).
    Nothing is written anywhere. Raises ValueError for a shape we can't apply."""
    if not isinstance(override, dict):
        raise ValueError("Rule changes must be sent as {group: {setting: value}}.")
    pol = copy.deepcopy(base)
    cats = pol.get("categories") or {}
    for cat, patch in override.items():
        if cat not in cats:
            raise ValueError(f"There is no rule group called \u201c{cat}\u201d.")
        if not isinstance(patch, dict):
            raise ValueError(f"The changes for {cat} must be a set of settings.")
        cats[cat].update(patch)
    return pol


def check_policy_override(override, days, start_hour, end_hour, department: str = "CCS"):
    """(effective_policy, errors): the saved placement rules with this run's exceptions applied, checked
    the same way a save would be. errors is a list of readable lines; the saved rules are never touched."""
    from app.core.scheduling_policy import check_raw_policy, validate_policy
    try:
        raw = merge_policy_override(get_policy(department=department), override)
    except ValueError as e:
        return None, [str(e)]
    errs = check_raw_policy(raw)
    if errs:
        return None, list(errs)
    pol = normalize_policy(raw)
    errors, _warnings = validate_policy(pol, active_days=days, start_hour=start_hour, end_hour=end_hour)
    if errors:
        return None, list(errors)
    return pol, []


class ResumeError(Exception):
    def __init__(self, status: int, detail: str):
        super().__init__(detail)
        self.status, self.detail = status, detail


def get_partial(process_id, owner=None, department: str = "CCS"):
    """A failed attempt's stored progress, or None. `owner` is None for the admin and the program code for a
    coordinator, and `department` isolates tenants so nobody can read or continue another department's attempt."""
    from app.core.departments import effective_dept
    part = partial_results.get(process_id)
    if not part:
        return None
    if effective_dept(part.get("department")) != effective_dept(department):
        return None
    return part if part.get("owner") == owner else None


def prepare_resume(resume_req, semester, owner=None, locked_events=None, department: str = "CCS"):
    """Turn a request to continue a failed attempt into (phase_order, resume) for generate_*().
    Keeps the classes it placed, puts the phase that failed first, then the freed phases, then the rest.
    Raises ResumeError(status, detail)."""
    part = get_partial(resume_req.get("from"), owner, department=department)
    if not part:
        raise ResumeError(410, "That attempt's progress is no longer available. The server restarted or a "
                               "newer attempt replaced it. Start over instead.")
    if part.get("semester") != semester:
        raise ResumeError(400, "That attempt was for a different semester. Start over instead.")
    free = resume_req.get("free_phases") or []
    if not isinstance(free, list) or not all(isinstance(p, str) for p in free):
        raise ResumeError(400, "free_phases must be a list of phase names.")
    unknown = [p for p in free if p not in DEFAULT_PHASE_ORDER]
    if unknown:
        raise ResumeError(400, f"Unknown phase: {', '.join(unknown)}.")
    base = part.get("order") or DEFAULT_PHASE_ORDER
    failed = part.get("failed_phase")
    order = ([failed]
             + [p for p in base if p in free and p != failed]
             + [p for p in base if p != failed and p not in free])
    # The caller sends its full set of manual pins; when it does, that replaces the attempt's own
    # (they are a subset of it). When it doesn't, the attempt's are kept.
    return order, {"events": part["events"], "fingerprint": part.get("fingerprint"), "free_phases": free,
                   "manual_events": locked_events if locked_events else None}


def validate_phase_order(order: list) -> list:
    """Validate that `order` is an exact permutation of all phase names.

    Returns the corresponding list of SchedulingPhase members (in the
    given order) on success. Raises ValueError otherwise.
    """
    valid_names = {p.name for p in SchedulingPhase}
    if set(order) != valid_names or len(order) != len(valid_names):
        raise ValueError(
            f"phase_order must contain exactly these phases once each: {sorted(valid_names)}"
        )
    return [SchedulingPhase[name] for name in order]


# Post-generation clean-up: back-to-back halves of one requirement -> ONE event.
# The solver already merges its own template halves (_merge_template_parts), but
# halves can still reach the output unmerged from other paths (e.g. section
# repair re-placing a TBA section, relaxed tiers, older saved data). Running this
# once at the very end guarantees the user never sees two adjacent cards for a
# class that is really one continuous block.
def merge_contiguous_events(events):
    """Collapse exactly-adjacent sessions of the SAME requirement into one event.

    Merge only when program, year, block, course, session type, day, room AND
    faculty all match and one session ends exactly when the next starts.
    The earliest part keeps its schedule_id, so '-A'/'-B' merged-block partners
    stay paired. Manually pinned/locked events and practicum are never touched.
    """
    groups = defaultdict(list)
    keep = []                                   # (original index, event)
    for idx, ev in enumerate(events or []):
        rng = _parse_period_hours(str(ev.get("period") or "").strip())
        day = str(ev.get("day") or "").strip()
        sess = str(ev.get("session") or "Lecture").strip().lower()
        if (rng is None or not day or sess == "practicum"
                or ev.get("_locked") or ev.get("manualLocked")):
            keep.append((idx, ev))
            continue
        fac = str(ev.get("faculty") or "TBA").strip().upper()
        key = (
            str(ev.get("program") or "").strip(),
            str(ev.get("year") or "").strip(),
            str(ev.get("block") or "").strip(),
            str(ev.get("courseCode") or ev.get("baseCourseCode") or "").strip().upper(),
            sess, day, str(ev.get("room") or "").strip().lower(), fac,
        )
        groups[key].append((rng[0], rng[1], idx, ev))

    merged_runs = 0

    def collapse(run):
        nonlocal merged_runs
        if len(run) == 1:
            keep.append((run[0][2], run[0][3]))
            return
        merged_runs += 1
        m = dict(run[0][3])                     # earliest part: keeps id + room + faculty
        m["period"] = f"{_fmt_hour(run[0][0])} - {_fmt_hour(run[-1][1])}"
        try:
            m["units"] = round(sum(float(r[3].get("units") or 0) for r in run), 2)
        except (TypeError, ValueError):
            pass
        if all(r[3].get("_duration") is not None for r in run):
            m["_duration"] = sum(int(r[3]["_duration"]) for r in run)
        keep.append((min(r[2] for r in run), m))

    for lst in groups.values():
        lst.sort(key=lambda r: (r[0], r[1]))
        run = [lst[0]]
        for r in lst[1:]:
            if abs(r[0] - run[-1][1]) < 1e-6:   # starts exactly when the previous ends
                run.append(r)
            else:
                collapse(run)
                run = [r]
        collapse(run)

    if merged_runs:
        logger.info("merge_contiguous_events: collapsed %d back-to-back run(s)", merged_runs)
    keep.sort(key=lambda t: t[0])
    return [ev for _, ev in keep]


def _parse_time_str(time_str):
    """Parse a time string like '7:00 AM' or '12:30 PM' to float hours.
    Returns float, e.g. 7.0, 12.5, 13.0."""
    time_str = time_str.strip()
    parts = time_str.split()
    if len(parts) != 2:
        return 0.0
    time_part, ampm = parts
    h, m = time_part.split(':')
    h, m = int(h), int(m)
    if ampm.upper() == 'PM' and h != 12:
        h += 12
    if ampm.upper() == 'AM' and h == 12:
        h = 0
    return h + m / 60.0


def events_to_pre_bookings(events, rooms_config, days, time_settings):
    """Convert persisted schedule events into occupied_slots, section_occupied,
    and faculty_bookings for injection into HierarchicalScheduler.

    Parameters
    ----------
    events : list[dict]
        Saved event objects with 'day', 'period', 'room', 'program', 'year',
        'block', 'assigned_faculty' fields.
    rooms_config : dict
        Global rooms dict, e.g. {"lecture": ["CL1","CL2"], "lab": ["Lab1"]}.
    days : list[str]
        Active days list, e.g. ["Monday", "Tuesday", ...].
    time_settings : dict
        {"start_time": 7, "end_time": 21}.

    Returns
    -------
    tuple of (occupied_slots, section_occupied, nstp_section_slots, faculty_bookings)
        occupied_slots: defaultdict(set) — (room_type, room_idx) → set of slot indices
        section_occupied: defaultdict(set) — (program, year, block) → set of slot indices
        nstp_section_slots: defaultdict(set) — (program, year, block) → set of slot indices
            occupied specifically by an NSTP course, for PE's NSTP-adjacency preference
        faculty_bookings: defaultdict(list) — faculty_name → list of (start, end) tuples
    """
    occupied_slots = defaultdict(set)
    section_occupied = defaultdict(set)
    nstp_section_slots = defaultdict(set)
    faculty_bookings = defaultdict(list)

    # Build room → (type, index) lookup from global rooms config
    room_lookup = {}
    for rtype, room_list in rooms_config.items():
        for idx, name in enumerate(room_list):
            room_lookup[name] = (rtype.lower(), idx)

    # Build day → day_index lookup
    day_indices = {d: i for i, d in enumerate(days)}

    start_t = float(time_settings.get("start_time", 7))
    inc_hr = 0.5
    slots_per_day = int((float(time_settings.get("end_time", 21)) - start_t) / inc_hr)

    for ev in events:
        day_name = ev.get('day', '')
        period = ev.get('period', '')
        room_name = ev.get('room', '')

        if not day_name or not period or day_name not in day_indices:
            continue

        # Parse period "7:00 AM - 8:30 AM" → start_hour, end_hour
        period_parts = period.split(' - ')
        if len(period_parts) != 2:
            continue

        start_hour = _parse_time_str(period_parts[0])
        end_hour = _parse_time_str(period_parts[1])

        day_idx = day_indices[day_name]

        # Convert to slot indices (same formula as HierarchicalScheduler)
        time_slot_start = int((start_hour - start_t) / inc_hr)
        time_slot_end = int((end_hour - start_t) / inc_hr)
        duration = time_slot_end - time_slot_start

        if time_slot_start < 0 or duration <= 0:
            continue

        global_start = day_idx * slots_per_day + time_slot_start

        # Room booking
        room_key = room_lookup.get(room_name)
        if room_key:
            for s in range(global_start, global_start + duration):
                occupied_slots[room_key].add(s)

        # Section booking
        sk = (ev.get('program', ''), ev.get('year', ''), ev.get('block', ''))
        for s in range(global_start, global_start + duration):
            section_occupied[sk].add(s)
        # NSTP slots specifically, same detection PE's soft preference in
        # HierarchicalScheduler.update_occupancy_from_schedule uses -- an
        # approved schedule from another program can carry NSTP sessions
        # that this program's later PE phase should still treat as
        # NSTP-adjacent. [Plan B]
        if "NSTP" in (ev.get('courseCode') or ev.get('baseCourseCode') or ''):
            for s in range(global_start, global_start + duration):
                nstp_section_slots[sk].add(s)

        # Faculty booking (don't skip GEC, a person can't be in two rooms at once)
        faculty = ev.get('faculty') or ev.get('assigned_faculty')
        if faculty and faculty != 'TBA':
            faculty_bookings[faculty].append((global_start, global_start + duration))

    logger.info(
        "Pre-bookings extracted: %d room keys, %d section keys, %d NSTP section keys, %d faculty",
        len(occupied_slots), len(section_occupied), len(nstp_section_slots), len(faculty_bookings)
    )
    return occupied_slots, section_occupied, nstp_section_slots, faculty_bookings


def events_to_pre_booked_load(events, department: str = "CCS"):
    """Per faculty LOAD already carried by approved schedules.

    events_to_pre_bookings() only returns time intervals, so a faculty member's
    units were invisible to the next program's assigner run and part-timers
    stacked far past their strict cap (23/15, 28/15). This returns what the
    assigner needs to keep caps correct across programs:
        {faculty: {"units", "inside", "outside", "preps": set[str]}}
    Merged classes (same faculty, day, room, period, code) count once.
    """
    from app.core.unit_balancing import (
        prep_key, build_title_map, get_workload_config,
    )
    wl = get_workload_config(department=department)
    reg_start = float(wl["regularStart"])
    reg_end = float(wl["regularEnd"])
    title_map = build_title_map(department=department)
    out = {}
    seen = set()
    eps = 1e-6

    for ev in events or []:
        name = ev.get('faculty') or ev.get('assigned_faculty')
        if not name or name == 'TBA':
            continue
        code = (ev.get('courseCode') or ev.get('baseCourseCode') or '').strip()
        entry = out.setdefault(name, {"units": 0.0, "inside": 0.0, "outside": 0.0, "preps": set()})
        if code:
            entry["preps"].add(prep_key(code, title_map))

        room   = (ev.get('room') or '').strip()
        day    = ev.get('day', '')
        period = ev.get('period', '') or ev.get('timeSlot', '') or ev.get('time', '')
        if room and room.upper() != 'TBA':
            key = (name, day, room, period, code)
            if key in seen:
                continue
            seen.add(key)

        try:
            units = float(ev.get('units', 0) or 0)
        except (TypeError, ValueError):
            units = 0.0

        inside = True
        parts = str(period).split(' - ')
        if len(parts) == 2:
            start_h, end_h = _parse_time_str(parts[0]), _parse_time_str(parts[1])
            if end_h <= reg_start + eps or start_h >= reg_end - eps:
                inside = False

        entry["units"] += units
        entry["inside" if inside else "outside"] += units

    return out
