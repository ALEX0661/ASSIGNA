from fastapi import APIRouter, Depends, HTTPException
from app.core.auth import admin_only, any_authenticated
from app.core.departments import belongs_to_dept, DEFAULT_DEPARTMENT, scoped_doc_id, user_dept
from app.core.firebase import (
    db,
    refresh_rooms_cache,
    refresh_time_cache,
    refresh_days_cache,
    get_courses as get_cached_courses,
    get_rooms as get_cached_rooms,
    get_days as get_cached_days,
    get_time as get_cached_time,
)
from app.core.audit import log_activity

router = APIRouter()

DEFAULT_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
DEFAULT_TIME = {"start_time": 7, "end_time": 21}
WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

# The scheduler needs room for at least one 3-hour lecture plus a break.
MIN_WINDOW_HOURS = 4


def _bad_request(*lines: str):
    """400 whose `detail` is one readable message per line. The admin UI splits
    on newlines to show a bullet list; anything else just sees plain text."""
    raise HTTPException(status_code=400, detail="\n".join(lines))


def _fmt_hour(h: float) -> str:
    hr = int(h)
    mm = int(round((h - hr) * 60))
    ap = "AM" if hr % 24 < 12 else "PM"
    return f"{hr % 12 or 12}:{mm:02d} {ap}"


# ── Rooms ─────────────────────────────────────────────────────────────────────

@router.get("/rooms")
def get_rooms(user=Depends(admin_only)):
    dept = user_dept(user)
    doc = db.collection("rooms").document(scoped_doc_id("rooms", dept)).get()
    if doc.exists:
        return doc.to_dict()
    return {"lecture": [], "lab": []}


def _clean_room_list(name: str, value) -> list:
    """Trim names, drop blanks, and reject duplicates (case-insensitive)."""
    if value is None:
        return []
    if not isinstance(value, list) or not all(isinstance(r, str) for r in value):
        _bad_request(f"The {name} room list must be a list of room names.")
    out, seen, dupes = [], {}, []
    for raw in value:
        room = raw.strip()
        if not room:
            continue
        k = room.lower()
        if k in seen:
            dupes.append(room)
            continue
        seen[k] = room
        out.append(room)
    if dupes:
        _bad_request(f"{', '.join(sorted(set(dupes)))} appear{'s' if len(set(dupes)) == 1 else ''} more than once "
                     f"in the {name} rooms. Remove the repeats.")
    return out


@router.post("/rooms")
def save_rooms(data: dict, user=Depends(admin_only)):
    lecture = _clean_room_list("Lecture", data.get("lecture"))
    lab = _clean_room_list("Lab", data.get("lab"))

    # A room can only be one type at a time -- the scheduler treats
    # "lecture" and "lab" as disjoint pools when it assigns sessions, so a
    # room listed in both would silently get double-booked (once as
    # someone's lecture slot, once as someone's lab slot, same room/time).
    # Catch it here, not just in the UI, since this endpoint can be hit
    # directly.
    overlap = sorted({r.lower(): r for r in lecture}.keys() & {r.lower() for r in lab})
    if overlap:
        names = {r.lower(): r for r in lecture}
        rooms_str = ", ".join(names[k] for k in overlap)
        _bad_request(
            f"{rooms_str} {'is' if len(overlap) == 1 else 'are'} listed as both Lecture and Lab. "
            f"A room can only be one type — remove {'it' if len(overlap) == 1 else 'them'} from one list."
        )

    dept = user_dept(user)
    cleaned = {**data, "lecture": lecture, "lab": lab}
    _rref = db.collection("rooms").document(scoped_doc_id("rooms", dept))
    _old = _rref.get().to_dict() or {}
    _rref.set(cleaned)
    _chg = []
    for _k, _lbl in (("lecture", "Lecture"), ("lab", "Lab")):
        _a, _b = set(_old.get(_k) or []), set(cleaned.get(_k) or [])
        for _r in sorted(_b - _a):
            _chg.append({"field": _k, "label": f"{_lbl} room added", "from": "—", "to": _r})
        for _r in sorted(_a - _b):
            _chg.append({"field": _k, "label": f"{_lbl} room removed", "from": _r, "to": "—"})
    log_activity("ROOMS_UPDATED", user, "rooms", "Department rooms", dept, changes=_chg, entity_type="room")
    refresh_rooms_cache(dept)
    return {"saved": True}


def _split_room_names(raw) -> list[str]:
    """Split comma-separated room string (or list) into trimmed unique names in order."""
    if not raw:
        return []
    parts = raw if isinstance(raw, list) else str(raw).split(",")
    out, seen = [], set()
    for p in parts:
        name = str(p or "").strip()
        if not name or name in seen:
            continue
        seen.add(name)
        out.append(name)
    return out


def _extract_program_from_selection_doc(doc_id: str, data: dict, dept: str) -> str:
    """Resolve program code from coordinator_room_selections doc field or scoped ID."""
    explicit = str((data or {}).get("program") or "").strip()
    if explicit:
        return explicit
    raw_id = str(doc_id or "").strip()
    prefix = f"{dept}__"
    if dept != DEFAULT_DEPARTMENT and raw_id.startswith(prefix):
        return raw_id[len(prefix):]
    if "__" in raw_id:
        return raw_id.split("__", 1)[1]
    return raw_id


def compute_room_usage_report(dept: str, semester: str | None = None) -> dict:
    """Aggregate cross-program room selection & assigned-course demand for a department.

    When `semester` is omitted or 'All', peak single-semester load is reported
    so non-concurrent semesters (e.g. 1st and 2nd) are never summed together.
    """
    from app.core.scheduling_policy import get_policy, course_is_online, course_contact_hours, policy_lunch_window

    rooms = get_cached_rooms(dept) or {"lecture": [], "lab": []}
    courses = get_cached_courses(dept) or []
    days = get_cached_days(dept) or list(DEFAULT_DAYS)
    time_cfg = get_cached_time(dept) or dict(DEFAULT_TIME)

    try:
        policy = get_policy(department=dept)
    except Exception:  # noqa: BLE001 - fall back to default ratios cleanly
        policy = None

    num_days = max(1, len(days))
    try:
        start_t = float(time_cfg.get("start_time", 7))
        end_t = float(time_cfg.get("end_time", 21))
    except (TypeError, ValueError):
        start_t, end_t = 7.0, 21.0
    raw_daily = max(1.0, end_t - start_t)
    l_start, l_end = policy_lunch_window(policy)
    lunch_overlap = max(0.0, min(end_t, l_end) - max(start_t, l_start))
    daily_hours = max(1.0, raw_daily - lunch_overlap)
    capacity_hours = round(daily_hours * num_days, 1)

    selected_by_room: dict[str, set[str]] = {}
    try:
        for snap in db.collection("coordinator_room_selections").stream():
            d = snap.to_dict() or {}
            if not belongs_to_dept(d, dept):
                continue
            prog = _extract_program_from_selection_doc(snap.id, d, dept)
            if not prog:
                continue
            for rname in _split_room_names(d.get("lecture")) + _split_room_names(d.get("lab")):
                selected_by_room.setdefault(rname, set()).add(prog)
    except Exception:  # noqa: BLE001 - degraded read must not block room usage view
        selected_by_room = {}

    room_entries: dict[str, dict] = {}
    for rtype, rlist in (("lec", rooms.get("lecture") or []), ("lab", rooms.get("lab") or [])):
        for rname in rlist:
            name = str(rname or "").strip()
            if not name or name in room_entries:
                continue
            room_entries[name] = {
                "type": rtype,
                "inInventory": True,
                "selectedByPrograms": sorted(selected_by_room.get(name, set())),
                "assignedCourses": [],
            }

    # Include opted-in rooms even if removed from current inventory
    for rname, progs in selected_by_room.items():
        if rname not in room_entries:
            room_entries[rname] = {
                "type": "lec",
                "inInventory": False,
                "selectedByPrograms": sorted(progs),
                "assignedCourses": [],
            }

    all_semesters: set[str] = set()
    filter_sem = str(semester or "").strip()
    apply_sem_filter = bool(filter_sem and filter_sem != "All")

    for c in courses:
        c_sem = str(c.get("semester") or "").strip()
        if c_sem:
            all_semesters.add(c_sem)
        if course_is_online(c):
            continue
        if apply_sem_filter and c_sem != filter_sem:
            continue

        lec_h, lab_h, _, _ = course_contact_hours(c, policy)
        try:
            blocks = max(1, int(c.get("blocks", 1) or 1))
        except (TypeError, ValueError):
            blocks = 1

        legacy = _split_room_names(c.get("preferredRoom"))
        lec_pool = _split_room_names(c.get("preferredRoomLec")) or legacy
        lab_pool = _split_room_names(c.get("preferredRoomLab"))

        course_code = str(c.get("courseCode") or "").strip()
        title = str(c.get("title") or c.get("courseTitle") or "").strip()
        program = str(c.get("program") or "").strip()
        year_level = c.get("yearLevel")

        for session_type, pool, session_h in (("lec", lec_pool, lec_h), ("lab", lab_pool, lab_h)):
            if not pool:
                continue
            pool_size = len(pool)
            is_exclusive = pool_size == 1
            weekly_hours = round(float(session_h) * blocks, 2)
            effective_hours = round(weekly_hours / pool_size, 2)
            for rname in pool:
                if rname not in room_entries:
                    room_entries[rname] = {
                        "type": session_type,
                        "inInventory": False,
                        "selectedByPrograms": sorted(selected_by_room.get(rname, set())),
                        "assignedCourses": [],
                    }
                room_entries[rname]["assignedCourses"].append({
                    "courseCode": course_code,
                    "title": title,
                    "program": program,
                    "semester": c_sem,
                    "yearLevel": year_level,
                    "blocks": blocks,
                    "sessionType": session_type,
                    "weeklyHours": weekly_hours,
                    "effectiveHours": effective_hours,
                    "poolSize": pool_size,
                    "pool": list(pool),
                    "isExclusive": is_exclusive,
                })

    for entry in room_entries.values():
        assigned = entry["assignedCourses"]
        programs = sorted({a["program"] for a in assigned if a.get("program")})
        if not assigned:
            entry["courseCount"] = 0
            entry["programs"] = []
            entry["exclusiveHours"] = 0.0
            entry["effectiveHours"] = 0.0
            entry["totalDemandHours"] = 0.0
            entry["peakSemester"] = filter_sem if apply_sem_filter else None
            entry["utilizationPct"] = 0.0
            entry["status"] = "free"
            continue

        if apply_sem_filter:
            excl_h = round(sum(a["weeklyHours"] for a in assigned if a["isExclusive"]), 2)
            eff_h = round(sum(a["effectiveHours"] for a in assigned), 2)
            raw_h = round(sum(a["weeklyHours"] for a in assigned), 2)
            peak_sem = filter_sem
        else:
            by_sem: dict[str, list[dict]] = {}
            for a in assigned:
                by_sem.setdefault(a["semester"] or "Unspecified", []).append(a)
            best_key = None
            best_metrics = (0.0, 0.0, 0, 0.0)
            for s_name, items in by_sem.items():
                s_excl = round(sum(a["weeklyHours"] for a in items if a["isExclusive"]), 2)
                s_eff = round(sum(a["effectiveHours"] for a in items), 2)
                s_raw = round(sum(a["weeklyHours"] for a in items), 2)
                if (s_eff, s_excl, len(items)) > best_metrics[:3]:
                    best_metrics = (s_eff, s_excl, len(items), s_raw)
                    best_key = s_name
            eff_h, excl_h, _, raw_h = best_metrics
            peak_sem = best_key

        util_pct = round((eff_h / capacity_hours) * 100.0, 1) if capacity_hours > 0 else 0.0
        if excl_h > capacity_hours or eff_h > capacity_hours:
            status = "overbooked"
        elif util_pct >= 70.0 or (capacity_hours > 0 and excl_h >= capacity_hours * 0.7):
            status = "busy"
        else:
            status = "light"

        entry["courseCount"] = len(assigned)
        entry["programs"] = programs
        entry["exclusiveHours"] = excl_h
        entry["effectiveHours"] = eff_h
        entry["totalDemandHours"] = raw_h
        entry["peakSemester"] = peak_sem
        entry["utilizationPct"] = util_pct
        entry["status"] = status

    return {
        "department": dept,
        "capacityHours": capacity_hours,
        "activeDays": num_days,
        "dailyHours": daily_hours,
        "semesters": sorted(all_semesters),
        "rooms": room_entries,
    }


@router.get("/rooms/usage")
def get_rooms_usage(semester: str | None = None, user=Depends(any_authenticated)):
    if user.get("role") != "admin" and not user.get("coordinatorProgram"):
        raise HTTPException(
            status_code=403,
            detail="Only Deans and Program Chairs can view department room usage.",
        )
    return compute_room_usage_report(user_dept(user), semester=semester)


# ── Days ──────────────────────────────────────────────────────────────────────

def _load_days(department: str = "CCS") -> list:
    doc = db.collection("settings").document(scoped_doc_id("days", department)).get()
    if doc.exists:
        days = (doc.to_dict() or {}).get("days")
        if isinstance(days, list) and days:
            return days
    return list(DEFAULT_DAYS)


def _load_time(department: str = "CCS") -> dict:
    doc = db.collection("settings").document(scoped_doc_id("time", department)).get()
    if doc.exists:
        d = doc.to_dict() or {}
        if d.get("start_time") is not None and d.get("end_time") is not None:
            return d
    return dict(DEFAULT_TIME)


def _validate_days(raw) -> list:
    if not isinstance(raw, list):
        _bad_request("Days must be sent as a list, for example [\"Monday\", \"Tuesday\"].")
    cleaned = []
    for d in raw:
        name = str(d).strip().capitalize()
        if name not in WEEK:
            _bad_request(f"\u201c{d}\u201d is not a day of the week.")
        if name not in cleaned:
            cleaned.append(name)
    if not cleaned:
        _bad_request("Pick at least one active day. With no days, there is nowhere to place a class.")
    return sorted(cleaned, key=WEEK.index)


def _policy_context_warnings(days=None, time=None, department: str = "CCS") -> list:
    """Non-blocking heads-up: how the saved placement rules fit this week/hours."""
    try:
        from app.core.scheduling_policy import get_policy, validate_policy
        t = time or _load_time(department)
        errors, warnings = validate_policy(
            get_policy(department=department), active_days=days or _load_days(department),
            start_hour=t["start_time"], end_hour=t["end_time"])
        return errors + warnings
    except Exception:  # noqa: BLE001 - a helper note must never fail a save
        return []


@router.get("/days")
def get_days(user=Depends(admin_only)):
    dept = user_dept(user)
    doc = db.collection("settings").document(scoped_doc_id("days", dept)).get()
    if doc.exists:
        return doc.to_dict()
    return {"days": list(DEFAULT_DAYS)}


@router.post("/days")
def save_days(data: dict, user=Depends(admin_only)):
    dept = user_dept(user)
    days = _validate_days(data.get("days"))
    old_days = _load_days(dept)
    db.collection("settings").document(scoped_doc_id("days", dept)).set({**data, "days": days})
    if old_days != days:
        log_activity(
            "OPERATING_DAYS_UPDATED", user, "policy", "Operating days", dept,
            changes=[{"field": "days", "label": "Active days", "from": ", ".join(old_days) or "—", "to": ", ".join(days) or "—"}],
            entity_type="policy", entity_id="days",
        )
    refresh_days_cache(dept)
    return {"saved": True, "days": days, "warnings": _policy_context_warnings(days=days, department=dept)}


# ── Time window ───────────────────────────────────────────────────────────────

def _whole_hour(name: str, v) -> int:
    if isinstance(v, bool) or v is None:
        _bad_request(f"{name} is missing.")
    try:
        f = float(v)
    except (TypeError, ValueError):
        _bad_request(f"{name} must be a number of hours, for example 7 for 7:00 AM.")
    if f != int(f):
        _bad_request(f"{name} must be a whole hour (7 for 7:00 AM, 13 for 1:00 PM).")
    return int(f)


def _validate_time(data: dict) -> dict:
    start = _whole_hour("Opening time", data.get("start_time"))
    end = _whole_hour("Closing time", data.get("end_time"))
    if not 0 <= start <= 23:
        _bad_request("Opening time must be between 12:00 AM and 11:00 PM.")
    if not 1 <= end <= 24:
        _bad_request("Closing time must be between 1:00 AM and 12:00 AM (midnight).")
    if end <= start:
        _bad_request(f"Closing time ({_fmt_hour(end)}) must be later than opening time ({_fmt_hour(start)}).")
    if end - start < MIN_WINDOW_HOURS:
        _bad_request(
            f"The day is only {end - start} hour{'s' if end - start != 1 else ''} long "
            f"({_fmt_hour(start)} \u2013 {_fmt_hour(end)}). "
            f"Leave at least {MIN_WINDOW_HOURS} hours so a 3-hour class and a break can fit.")
    return {"start_time": start, "end_time": end}


@router.get("/time")
def get_time(user=Depends(admin_only)):
    dept = user_dept(user)
    doc = db.collection("settings").document(scoped_doc_id("time", dept)).get()
    if doc.exists:
        return doc.to_dict()
    return dict(DEFAULT_TIME)


@router.post("/time")
def save_time(data: dict, user=Depends(admin_only)):
    dept = user_dept(user)
    window = _validate_time(data)
    old_window = _load_time(dept)
    db.collection("settings").document(scoped_doc_id("time", dept)).set({**data, **window})
    if old_window.get("start_time") != window["start_time"] or old_window.get("end_time") != window["end_time"]:
        old_str = f"{_fmt_hour(old_window.get('start_time', 7))} – {_fmt_hour(old_window.get('end_time', 21))}"
        new_str = f"{_fmt_hour(window['start_time'])} – {_fmt_hour(window['end_time'])}"
        log_activity(
            "OPERATING_HOURS_UPDATED", user, "policy", "Operating hours", dept,
            changes=[{"field": "hours", "label": "Operating hours", "from": old_str, "to": new_str}],
            entity_type="policy", entity_id="time",
        )
    refresh_time_cache(dept)
    return {"saved": True, **window, "warnings": _policy_context_warnings(time=window, department=dept)}


# ── Scheduling policy (configurable placement constraints) ───────────────────

@router.get("/scheduling-policy")
def get_scheduling_policy(user=Depends(any_authenticated)):
    # Read-only, so coordinators can see the rules their solve and readiness check follow.
    # Saving stays admin_only (see the POST below).
    from app.core.scheduling_policy import get_policy, DEFAULT_POLICY, validate_policy, ALL_DAYS
    dept = user_dept(user)
    pol = get_policy(refresh=True, department=dept)
    t = _load_time(dept)
    errors, warnings = validate_policy(
        pol, active_days=_load_days(dept), start_hour=t["start_time"], end_hour=t["end_time"])
    # `warnings` keeps its old meaning (non-blocking notes). Anything that would
    # now be refused on save is surfaced too, so the page can flag it up front.
    return {"policy": pol, "default": DEFAULT_POLICY, "warnings": warnings,
            "errors": errors, "allDays": ALL_DAYS}


@router.post("/scheduling-policy")
def save_scheduling_policy(data: dict, user=Depends(admin_only)):
    from app.core.scheduling_policy import normalize_policy, validate_policy, save_policy, check_raw_policy
    dept = user_dept(user)
    raw = data.get("policy", data)

    # 1. Anything normalisation would silently fix or drop is reported, not guessed at.
    raw_errors = check_raw_policy(raw)
    if raw_errors:
        _bad_request(*raw_errors)

    pol = normalize_policy(raw)

    # 2. Check against the week and hours the admin is working with. The page
    #    sends its draft days/hours as `context` when they are saved together;
    #    otherwise the saved ones are used.
    ctx = data.get("context") if isinstance(data.get("context"), dict) else {}
    try:
        days = _validate_days(ctx["days"]) if "days" in ctx else _load_days(dept)
        time = _validate_time(ctx) if "start_time" in ctx else _load_time(dept)
    except HTTPException:
        raise
    errors, warnings = validate_policy(
        pol, active_days=days, start_hour=time["start_time"], end_hour=time["end_time"])
    if errors:
        _bad_request(*errors)

    from app.core.scheduling_policy import get_policy, policy_lunch_window, policy_workload_rules
    old_pol = get_policy(refresh=False, department=dept) or {}
    saved = save_policy(pol, department=dept)
    pol_changes = []
    old_ls, old_le = policy_lunch_window(old_pol)
    new_ls, new_le = policy_lunch_window(saved)
    if old_ls != new_ls or old_le != new_le:
        pol_changes.append({
            "field": "lunchWindow",
            "label": "Lunch break",
            "from": f"{_fmt_hour(old_ls)} \u2013 {_fmt_hour(old_le)}",
            "to": f"{_fmt_hour(new_ls)} \u2013 {_fmt_hour(new_le)}",
        })
    old_wl = policy_workload_rules(old_pol)
    new_wl = policy_workload_rules(saved)
    _wl_labels = (
        ("fullTimeTier1Cap", "Full-time cap (1–2 preps)"),
        ("fullTimeTier2Cap", "Full-time cap (3–4 preps)"),
        ("fullTimeTier3Cap", "Full-time cap (5+ preps)"),
        ("partTimeCap", "Part-time regular cap"),
        ("partTimeBuffer", "Part-time buffer"),
        ("fullTimeInsideExcess", "Full-time inside excess"),
    )
    for fk, lbl in _wl_labels:
        if old_wl.get(fk) != new_wl.get(fk):
            pol_changes.append({
                "field": f"workload.{fk}",
                "label": lbl,
                "from": f"{old_wl.get(fk):g}u",
                "to": f"{new_wl.get(fk):g}u",
            })
    if old_wl.get("regularStart") != new_wl.get("regularStart") or old_wl.get("regularEnd") != new_wl.get("regularEnd"):
        pol_changes.append({
            "field": "workload.regularWindow",
            "label": "Standard working hours",
            "from": f"{_fmt_hour(old_wl['regularStart'])} \u2013 {_fmt_hour(old_wl['regularEnd'])}",
            "to": f"{_fmt_hour(new_wl['regularStart'])} \u2013 {_fmt_hour(new_wl['regularEnd'])}",
        })
    for k in sorted(set(old_pol.keys()) | set((saved or {}).keys())):
        if k in ("lunchStart", "lunchEnd", "workload"):
            continue
        if old_pol.get(k) != (saved or {}).get(k):
            label = k.replace("_", " ").capitalize()
            old_v = old_pol.get(k)
            new_v = (saved or {}).get(k)
            # Keep nested policy category dicts concise
            old_txt = f"{len(old_v)} rule(s)" if isinstance(old_v, (list, dict)) else str(old_v if old_v is not None else "—")
            new_txt = f"{len(new_v)} rule(s)" if isinstance(new_v, (list, dict)) else str(new_v if new_v is not None else "—")
            pol_changes.append({"field": k, "label": label, "from": old_txt, "to": new_txt})
    if pol_changes:
        log_activity(
            "SCHEDULING_POLICY_UPDATED", user, "policy", "Scheduling policy", dept,
            changes=pol_changes, entity_type="policy", entity_id="scheduling_policy",
        )
    return {"saved": True, "policy": saved, "warnings": warnings}