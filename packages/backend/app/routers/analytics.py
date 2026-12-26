from fastapi import APIRouter, Depends
from app.core.auth import admin_only
from app.core.departments import get_minor_prefixes, user_dept
from app.core.globals import get_schedule_dict
from app.core.firebase import get_faculty, get_courses, get_rooms, get_days, get_time
from app.core.unit_balancing import evaluate_workload
from app.core.scheduling_policy import (
    ALL_DAYS, get_policy, classify_course_code, describe_category,
    policy_lunch_window, policy_workload_rules, time_window_hours, _fmt_hour,
)
from app.routers.analytics_helpers import (
    _extract_course_titles,
    _extract_course_codes,
    _get_active_faculty,
    _is_other_dept,
    _compute_specialization_coverage,
    _parse_time,
    _parse_slot,
    _slots_overlap,
    _are_merge_partners,
    _count_conflicts,
    _SAT_W_SPEC,
    _SAT_W_DAY,
    _SAT_W_TIME,
    _norm_title,
    _spec_rating_for,
    _event_minutes,
    _pref_window,
    _is_part_time_fac,
    _sat_band,
    _satisfaction_analysis,
    _NO_ROOM,
    _pref_rooms,
    _room_type_map,
    _empty_room_compliance,
    _room_compliance_analysis,
    _build_load_reason,
    _build_faculty_course_list,
    _empty_distribution,
    _build_suggestions,
    _policy_pool,
    _build_diagnostic_recommendations,
)

router = APIRouter()


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.get("/assignment-quality")
def assignment_quality(user=Depends(admin_only)):
    """Post-solve analytics: auto-assign rate, avg score, preference compliance."""
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    if not sched:
        return {
            "totalSessions":      0,
            "autoAssigned":       0,
            "tbaSessions":        0,
            "autoAssignPct":      0,
            "avgScore":           None,
            "totalConflicts":     0,
            "pctInWindow":        None,
            "pctOnPreferredDays": None,
            "specMatchPct":       None,
            "perFaculty":         [],
        }

    all_events = list(sched.values())
    total    = len(all_events)
    events   = [e for e in all_events if not _is_other_dept(e.get("courseCode", ""), dept)]
    auto     = [e for e in events if e.get("facultyAutoAssigned")]
    tba      = [e for e in events if e.get("faculty") == "TBA"]
    # Preference metrics are measured from the faculty's saved preferences.
    # (assignmentScore is a raw weighted score, not a 0-1 value.)
    sat = _satisfaction_analysis(all_events, _get_active_faculty(dept), get_courses(dept))
    sat_sum = sat["summary"]

    fac_map: dict[str, dict] = {}
    for e in events:
        name = e.get("faculty", "TBA")
        if name == "TBA":
            continue
        entry = fac_map.setdefault(name, {"sessions": 0, "scores": []})
        entry["sessions"] += 1
        sc = e.get("assignmentScore")
        if sc is not None:
            entry["scores"].append(sc)

    per_faculty = [
        {
            "name":     name,
            "sessions": info["sessions"],
            "avgScore": round(sum(info["scores"]) / len(info["scores"]), 2) if info["scores"] else None,
        }
        for name, info in fac_map.items()
    ]

    total_conflicts = _count_conflicts(all_events)

    return {
        "totalSessions":      total,
        "majorSessions":      len(events),
        "autoAssigned":       len(auto),
        "tbaSessions":        len(tba),
        "autoAssignPct":      round(len(auto) / len(events) * 100, 1) if events else 0,
        "avgScore":           sat_sum["avgSatisfaction"],   # 0-100 satisfaction
        "avgSatisfaction":    sat_sum["avgSatisfaction"],
        "totalConflicts":     total_conflicts,
        "pctInWindow":        sat_sum["pctInWindow"],
        "pctOnPreferredDays": sat_sum["pctOnPreferredDays"],
        "specMatchPct":       sat_sum["specMatchPct"],
        "perFaculty":         per_faculty,
    }


@router.get("/faculty-preview")
def faculty_preview(user=Depends(admin_only)):
    """Pre-solve check: eligible faculty count per course, matched by courseTitle."""
    dept = user_dept(user)
    courses = get_courses(dept)
    faculty = _get_active_faculty(dept)

    # Build title → faculty pool map (title is the stable match key)
    title_pool: dict[str, list[str]] = {}
    for f in faculty:
        f_name = f.get("name", "Unknown")
        titles = _extract_course_titles(f.get("specializations", []))
        for title in titles:
            title_pool.setdefault(title, []).append(f_name)

    result = []
    for course in courses:
        code  = course.get("courseCode", "")
        title = (course.get("title") or "").strip()
        # Match by normalised title; fall back to code lookup for legacy data
        pool = title_pool.get(title.lower(), title_pool.get(code.lower(), []))
        result.append({
            "courseCode":      code,
            "title":           title,
            "poolSize":        len(pool),
            "eligibleFaculty": pool,
            "warning":         len(pool) == 0,
        })

    return {"courses": result}


@router.get("/workload")
def workload(user=Depends(admin_only)):
    """
    Faculty workload summary with enhanced load_reason narrative.

    Each row now includes:
      - load_reason  : human-readable explanation of why the load is high/normal
      - load_pct     : assigned / effective_max as a 0-100 percentage
      - courses_detail: list of distinct course codes being taught (for tooltip)
    """
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    faculty_list = _get_active_faculty(dept)
    rows = evaluate_workload(faculty_list, sched, department=dept)

    # Augment each row with extra interpretation fields
    for row in rows:
        assigned     = row["assigned"]
        effective_max = row["effective_max"]
        status       = row.get("status", "full-time")
        courses      = row.get("distinct_courses", 0)
        overloaded   = row.get("overloaded", False)

        # Percentage utilisation (0–100+)
        row["load_pct"] = round((assigned / effective_max * 100), 1) if effective_max else 0

        # Human-readable explanation
        row["load_reason"] = _build_load_reason(
            name=row["name"],
            assigned=assigned,
            effective_max=effective_max,
            status=status,
            courses=courses,
            overloaded=overloaded,
        )

    # Also attach the list of distinct course codes per faculty from schedule_dict
    faculty_courses = _build_faculty_course_list(sched)
    for row in rows:
        row["course_list"] = sorted(faculty_courses.get(row["name"], []))

    return {"workload": rows}


@router.get("/room-compliance")
def room_compliance(user=Depends(admin_only)):
    """How often sessions land in the room their course was assigned."""
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    if not sched:
        return _empty_room_compliance()
    return _room_compliance_analysis(list(sched.values()), get_courses(dept), get_rooms(dept))


@router.get("/faculty-satisfaction")
def faculty_satisfaction(user=Depends(admin_only)):
    """How well the live schedule respects each faculty member's preferences."""
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    if not sched:
        return {"rows": [], "summary": {
            "totalFaculty": 0, "avgSatisfaction": None, "avgSpec": None,
            "avgDay": None, "avgTime": None, "dayPrefFaculty": 0,
            "timePrefFaculty": 0, "bands": {"great": 0, "good": 0, "fair": 0, "poor": 0},
            "specMatchPct": None, "pctOnPreferredDays": None, "pctInWindow": None,
        }}
    return _satisfaction_analysis(list(sched.values()), _get_active_faculty(dept), get_courses(dept))


# ── NEW: Schedule distribution endpoint ───────────────────────────────────────

@router.get("/schedule-distribution")
def schedule_distribution(user=Depends(admin_only)):
    """
    Aggregate statistics for rich analytics charts.

    Returns:
      byProgram      : [{ program, sessions, lectureCount, labCount, tbaSessions }]
      byDay          : [{ day, sessions }]  — ordered Mon → Sat
      byType         : [{ type, count }]    — "Lecture" / "Lab" / "Other"
      byYearLevel    : [{ yearLevel, sessions }]
      roomUtilisation: [{ room, sessions }] — top 15 rooms
      facultyCoverage: { covered, tba, total, pct }
      peakDay        : str
      peakProgram    : str
    """
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    if not sched:
        return _empty_distribution()

    all_events = list(sched.values())

    # ── By program ────────────────────────────────────────────────────────────
    from collections import defaultdict
    prog_map: dict[str, dict] = defaultdict(lambda: {
        "sessions": 0, "lectureCount": 0, "labCount": 0, "tbaSessions": 0
    })
    for e in all_events:
        prog = e.get("program", "Unknown") or "Unknown"
        prog_map[prog]["sessions"] += 1
        session_type = (e.get("session", "") or "").lower()
        if "lab" in session_type:
            prog_map[prog]["labCount"] += 1
        else:
            prog_map[prog]["lectureCount"] += 1
        if (e.get("faculty", "TBA") or "TBA") == "TBA":
            prog_map[prog]["tbaSessions"] += 1

    by_program = [
        {"program": prog, **data}
        for prog, data in sorted(prog_map.items(), key=lambda x: -x[1]["sessions"])
    ]

    # ── By day ────────────────────────────────────────────────────────────────
    DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    day_map: dict[str, int] = defaultdict(int)
    for e in all_events:
        day = (e.get("day", "") or "Unknown").strip()
        day_map[day] += 1

    by_day = [
        {"day": d, "sessions": day_map.get(d, 0)}
        for d in DAY_ORDER
        if d in day_map
    ]
    # Append any unexpected day values
    for d, count in day_map.items():
        if d not in DAY_ORDER:
            by_day.append({"day": d, "sessions": count})

    # ── By type ───────────────────────────────────────────────────────────────
    type_map: dict[str, int] = defaultdict(int)
    for e in all_events:
        raw = (e.get("session", "") or "").strip().lower()
        if "lab" in raw:
            type_map["Lab"] += 1
        elif "lec" in raw or "lecture" in raw:
            type_map["Lecture"] += 1
        else:
            type_map["Other"] += 1

    by_type = [{"type": t, "count": c} for t, c in type_map.items() if c > 0]

    # ── By year level ─────────────────────────────────────────────────────────
    year_map: dict[str, int] = defaultdict(int)
    for e in all_events:
        yr = str(e.get("year", e.get("yearLevel", "")) or "Unknown")
        year_map[yr] += 1

    by_year = sorted(
        [{"yearLevel": yr, "sessions": cnt} for yr, cnt in year_map.items()],
        key=lambda x: x["yearLevel"],
    )

    # ── Room utilisation (top 15 physical rooms) ──────────────────────────────
    room_map: dict[str, int] = defaultdict(int)
    for e in all_events:
        room = (e.get("room", "") or "").strip()
        if room and room.upper() not in ("TBA", "ONLINE", ""):
            room_map[room] += 1

    room_utilisation = [
        {"room": r, "sessions": c}
        for r, c in sorted(room_map.items(), key=lambda x: -x[1])[:15]
    ]

    # ── Faculty coverage summary ──────────────────────────────────────────────
    # Exclude other-dept sessions from coverage stats (they're intentionally TBA)
    major_events = [e for e in all_events if not _is_other_dept(e.get("courseCode", ""), dept)]
    covered = sum(1 for e in major_events if (e.get("faculty", "TBA") or "TBA") != "TBA")
    tba_cnt = len(major_events) - covered
    total_m = len(major_events)
    faculty_coverage = {
        "covered": covered,
        "tba":     tba_cnt,
        "total":   total_m,
        "pct":     round(covered / total_m * 100, 1) if total_m else 0,
    }

    # ── Hour-by-day heatmap (classes in session per clock hour) ────────────────
    heat: dict = defaultdict(int)
    heat_seen: set = set()
    for e in all_events:
        day = (e.get("day", "") or "").strip()
        rng = _event_minutes(e)
        if not day or not rng:
            continue
        hkey = (day, e.get("period") or e.get("timeSlot") or e.get("time"),
                e.get("room"), e.get("courseCode"), e.get("faculty"))
        if hkey in heat_seen:      # merged sections = one physical class
            continue
        heat_seen.add(hkey)
        h = rng[0] // 60
        while h * 60 < rng[1] and h < 24:
            heat[(day, h)] += 1
            h += 1
    heatmap = [{"day": d, "hour": h, "count": c} for (d, h), c in sorted(heat.items())]

    # ── Unassigned (TBA) major courses ────────────────────────────────────────
    tba_map: dict[str, dict] = {}
    for e in major_events:
        if (e.get("faculty", "TBA") or "TBA") != "TBA":
            continue
        code = (e.get("courseCode") or "").strip() or "Unknown"
        row = tba_map.setdefault(code, {
            "courseCode": code, "sessions": 0, "programs": set(),
            "title": e.get("courseTitle") or e.get("title") or "",
        })
        row["sessions"] += 1
        if e.get("program"):
            row["programs"].add(e.get("program"))
    tba_courses = sorted(
        [{**r, "programs": sorted(r["programs"])} for r in tba_map.values()],
        key=lambda r: (-r["sessions"], r["courseCode"]),
    )[:10]

    # ── Convenience highlights ─────────────────────────────────────────────────
    peak_day     = max(day_map, key=day_map.get, default="N/A") if day_map else "N/A"
    peak_program = max(prog_map, key=lambda p: prog_map[p]["sessions"], default="N/A")

    return {
        "byProgram":       by_program,
        "byDay":           by_day,
        "byType":          by_type,
        "byYearLevel":     by_year,
        "roomUtilisation": room_utilisation,
        "facultyCoverage": faculty_coverage,
        "heatmap":         heatmap,
        "tbaCourses":      tba_courses,
        "peakDay":         peak_day,
        "peakProgram":     peak_program,
        "totalSessions":   len(all_events),
    }


# ── NEW: Aggregated dashboard stats endpoint ──────────────────────────────────

@router.get("/dashboard-stats")
def dashboard_stats(user=Depends(admin_only)):
    """
    Single aggregated endpoint that powers the entire dashboard UI.

    Reads from in-memory caches (no extra Firestore round-trips) so this
    call is fast even with large datasets.

    Returns course/faculty/room counts broken down in the ways the
    dashboard needs, plus live schedule health data and actionable
    suggestions for the admin.
    """
    from collections import defaultdict

    dept     = user_dept(user)
    courses  = get_courses(dept)
    faculty  = get_faculty(dept)
    rooms    = get_rooms(dept)

    # ── Faculty ───────────────────────────────────────────────────────────────
    active_faculty = [f for f in faculty if not f.get("archived", False)]
    full_time  = [f for f in active_faculty if f.get("status", "full-time") == "full-time"]
    part_time  = [f for f in active_faculty if f.get("status", "full-time") == "part-time"]
    valid_codes = {c.get("courseCode", "").strip().upper() for c in courses}
    def has_valid_specs(f):
        for s in f.get("specializations", []):
            if type(s) is str: continue # handle legacy just in case
            if not s.get("isUnmatched"): return True
            if (s.get("courseCode") or "").strip().upper() in valid_codes: return True
        return False
    
    with_specs = [f for f in active_faculty if has_valid_specs(f)]

    faculty_stats = {
        "total":                len(active_faculty),
        "fullTime":             len(full_time),
        "partTime":             len(part_time),
        "withSpecializations":  len(with_specs),
        "withoutSpecializations": len(active_faculty) - len(with_specs),
    }

    # ── Courses ───────────────────────────────────────────────────────────────
    sem_map: dict[str, int] = defaultdict(int)
    prog_map: dict[str, int] = defaultdict(int)
    year_map: dict[int, int] = defaultdict(int)
    total_lec_units = 0
    total_lab_units = 0
    courses_with_lab = 0
    lecture_only     = 0

    for c in courses:
        sem  = c.get("semester", "1st Semester")
        prog = c.get("program",  "Unknown")
        yr   = int(c.get("yearLevel", 1) or 1)
        lec  = int(c.get("unitsLecture", 0) or 0)
        lab  = int(c.get("unitsLab",     0) or 0)

        sem_map[sem]   += 1
        prog_map[prog] += 1
        year_map[yr]   += 1
        total_lec_units += lec
        total_lab_units += lab

        if lab > 0:
            courses_with_lab += 1
        else:
            lecture_only += 1

    course_stats = {
        "total":             len(courses),
        "bySemester":        dict(sem_map),
        "byProgram":         dict(prog_map),
        "byYearLevel":       {str(k): v for k, v in sorted(year_map.items())},
        "totalLectureUnits": total_lec_units,
        "totalLabUnits":     total_lab_units,
        "totalUnits":        total_lec_units + total_lab_units,
        "coursesWithLab":    courses_with_lab,
        "coursesLectureOnly": lecture_only,
    }

    # ── Rooms ─────────────────────────────────────────────────────────────────
    lec_rooms = rooms.get("lecture", []) if isinstance(rooms, dict) else []
    lab_rooms = rooms.get("lab",     []) if isinstance(rooms, dict) else []

    room_stats = {
        "total":        len(lec_rooms) + len(lab_rooms),
        "lecture":      len(lec_rooms),
        "lab":          len(lab_rooms),
        "lectureRooms": lec_rooms,
        "labRooms":     lab_rooms,
    }

    # ── Schedule state ────────────────────────────────────────────────────────
    sched = get_schedule_dict(dept)
    has_live_schedule = bool(sched)
    total_sessions    = len(sched)

    schedule_health = {
        "hasLiveSchedule": has_live_schedule,
        "totalSessions":   total_sessions,
        "conflictCount":   _count_conflicts(list(sched.values())) if has_live_schedule else 0,
    }

    if has_live_schedule:
        # Faculty coverage for the live schedule
        major_events = [
            e for e in sched.values()
            if not _is_other_dept(e.get("courseCode", ""), dept)
        ]
        covered   = sum(1 for e in major_events if (e.get("faculty", "TBA") or "TBA") != "TBA")
        total_maj = len(major_events)
        schedule_health["coveragePct"] = round(covered / total_maj * 100, 1) if total_maj else 0
        schedule_health["tbaSessions"] = total_maj - covered

        # Workload health
        workload_rows = evaluate_workload(active_faculty, sched, department=dept)
        overloaded    = [r for r in workload_rows if r.get("overloaded")]
        near_cap      = [r for r in workload_rows if not r.get("overloaded") and r.get("load_pct", 0) >= 85]
        schedule_health["overloadedCount"] = len(overloaded)
        schedule_health["nearCapCount"]    = len(near_cap)
        schedule_health["overloadedNames"] = [r["name"] for r in overloaded[:5]]
    else:
        schedule_health["coveragePct"]     = 0
        schedule_health["tbaSessions"]     = 0
        schedule_health["overloadedCount"] = 0
        schedule_health["nearCapCount"]    = 0
        schedule_health["overloadedNames"] = []

    # ── Actionable suggestions ────────────────────────────────────────────────
    suggestions = _build_suggestions(
        faculty_stats   = faculty_stats,
        course_stats    = course_stats,
        room_stats      = room_stats,
        schedule_health = schedule_health,
        active_faculty  = active_faculty,
        courses         = courses,
        department      = dept,
    )

    specialization_coverage = _compute_specialization_coverage(courses, active_faculty, department=dept)

    return {
        "faculty":                 faculty_stats,
        "courses":                 course_stats,
        "rooms":                   room_stats,
        "scheduleHealth":          schedule_health,
        "suggestions":             suggestions,
        "specializationCoverage":  specialization_coverage,
    }


# ── NEW: Pre-diagnostic feasibility check ─────────────────────────────────────

@router.get("/pre-diagnostic")
def pre_diagnostic(semester: str = None, user=Depends(admin_only)):
    """
    Fast (< 300 ms) pre-scheduling feasibility check.

    Runs purely on in-memory caches — no Firestore calls, no CP-SAT.
    Returns a structured verdict with per-check details and recommendations.
    """
    from collections import defaultdict
    import math

    dept        = user_dept(user)
    pol         = get_policy(department=dept)
    l_start, l_end = policy_lunch_window(pol)
    lunch_slot_count = max(0.0, (l_end - l_start) * 2.0)
    wl          = policy_workload_rules(pol)
    cats        = pol["categories"]
    max_per_day = int(pol.get("maxSessionsPerDay", 2) or 2)

    courses_all = get_courses(dept)
    faculty_all = get_faculty(dept)
    rooms       = get_rooms(dept)

    # Filter by semester if requested
    if semester:
        courses = [c for c in courses_all if c.get("semester", "1st Semester") == semester]
    else:
        courses = courses_all

    active_faculty = [f for f in faculty_all if not f.get("archived", False)]
    lec_rooms = rooms.get("lecture", []) if isinstance(rooms, dict) else []
    lab_rooms = rooms.get("lab",     []) if isinstance(rooms, dict) else []

    # ── Time grid ─────────────────────────────────────────────────────────────
    settings_time   = get_time(dept)
    settings_days   = list(get_days(dept) or [])
    n_days          = len(settings_days) or 6
    active_days     = settings_days or list(ALL_DAYS[:6])
    start_t         = int(settings_time.get("start_time", 7))
    end_t           = int(settings_time.get("end_time", 21))
    slots_per_day   = (end_t - start_t) * 2  # e.g. (21 - 7) * 2 = 28

    # ── Compute total slot-hours demanded, grouped by the Scheduling Policy ───
    total_lec_demand = 0     # in 30-min slot-units
    total_lab_demand = 0
    demand_by_cat    = defaultdict(int)      # lecture slot-units per category
    cat_needed       = defaultdict(int)      # merged slots needed per category
    cat_blocks       = defaultdict(int)      # raw block count per category
    cat_durs         = defaultdict(list)     # typical session length (slots)
    cat_max_total    = defaultdict(int)      # longest single lecture (slots)
    cat_pairs        = defaultdict(int)      # block pairs that must share a slot
    cat_unpaired     = defaultdict(int)      # odd leftover blocks (cannot pair)
    major_sessions: dict[str, list] = defaultdict(list)   # section_key → sessions
    per_section_load: dict[str, int] = defaultdict(int)   # (prog, yr, blk) → total slots

    from app.core.scheduling_policy import course_contact_hours, course_is_online

    for c in courses:
        code = (c.get("courseCode") or "").upper()
        lec_h, lab_h, _, _ = course_contact_hours(c, pol)
        is_online = course_is_online(c)

        blocks    = int(c.get("blocks", 1) or 1)
        yr        = int(c.get("yearLevel", 1) or 1)
        prog      = c.get("program", "Unknown")
        cat_key   = classify_course_code(code, pol)
        cat_cfg   = cats.get(cat_key, cats["MAJORS"])
        merges    = bool(cat_cfg.get("mergeBlocks"))
        is_nstp   = cat_key == "NSTP"

        cat_blocks[cat_key] += blocks
        cat_needed[cat_key] += math.ceil(blocks / 2) if merges else blocks
        if merges and lec_h > 0:
            cat_pairs[cat_key]    += blocks // 2
            cat_unpaired[cat_key] += blocks % 2

        # Lecture slot demand (skip physical room demand for onlineOnly courses)
        if lec_h > 0:
            total_lec_slots_course = int(round(lec_h * 2))
            n_lec_sessions = 2 if total_lec_slots_course > 3 and total_lec_slots_course % 2 == 0 and not is_nstp else 1
            dur = total_lec_slots_course // n_lec_sessions if n_lec_sessions > 1 else total_lec_slots_course
            demand_per_block = dur * n_lec_sessions

            if not is_online:
                effective_blocks = math.ceil(blocks / 2) if merges else blocks
                total_lec_demand += demand_per_block * effective_blocks
                demand_by_cat[cat_key] += demand_per_block * effective_blocks
                cat_durs[cat_key].append(dur)
                cat_max_total[cat_key] = max(cat_max_total[cat_key], total_lec_slots_course)

            if cat_key == "MAJORS":
                for b in range(blocks):
                    blk = chr(ord('A') + b)
                    sk = f"{prog}_{yr}_{blk}"
                    per_section_load[sk] += demand_per_block
                    major_sessions[sk].append({"dur": dur, "n": n_lec_sessions, "type": "lec"})

        # Lab slot demand (skip physical room demand for onlineOnly courses)
        if lab_h > 0:
            total_lab = int(round(lab_h * 2))
            if total_lab > 3 and total_lab % 2 == 0:
                n_lab_sessions, lab_dur = 2, total_lab // 2
            else:
                n_lab_sessions, lab_dur = 1, total_lab
            demand_per_block = lab_dur * n_lab_sessions
            if not is_online:
                total_lab_demand += demand_per_block * blocks

            for b in range(blocks):
                blk = chr(ord('A') + b)
                sk = f"{prog}_{yr}_{blk}"
                per_section_load[sk] += demand_per_block
                major_sessions[sk].append({"dur": lab_dur, "n": n_lab_sessions, "type": "lab"})

    lec_total        = sum(demand_by_cat.values())
    strict_lec_share = (sum(v for k, v in demand_by_cat.items() if cats.get(k, {}).get("strictLunch")) / lec_total) if lec_total else 0
    usable_lec       = max(1, slots_per_day - lunch_slot_count * strict_lec_share)
    usable_lab       = max(1, slots_per_day - (lunch_slot_count if cats["MAJORS"].get("strictLunch") else 0))

    # ── Build checks ──────────────────────────────────────────────────────────
    checks = []

    # 1. Basic data completeness
    has_courses  = len(courses) > 0
    has_faculty  = len(active_faculty) > 0
    has_lec_room = len(lec_rooms) > 0
    has_lab_room = len(lab_rooms) > 0
    has_lab_courses = any(float(c.get("unitsLab", 0) or 0) > 0 for c in courses)

    checks.append({
        "id":     "data_completeness",
        "label":  "Data completeness",
        "status": "pass" if (has_courses and has_faculty and has_lec_room) else "fail",
        "detail": (
            "Faculty, courses, and lecture rooms are all loaded."
            if has_courses and has_faculty and has_lec_room
            else f"Missing: {'courses ' if not has_courses else ''}{'faculty ' if not has_faculty else ''}{'lecture rooms' if not has_lec_room else ''}. Scheduler cannot run without these."
        ),
        "metric": None,
    })

    if has_lab_courses and not has_lab_room:
        checks.append({
            "id":     "lab_rooms_missing",
            "label":  "Lab rooms",
            "status": "fail",
            "detail": f"{sum(1 for c in courses if float(c.get('unitsLab',0) or 0) > 0)} lab courses exist but no lab rooms are configured. These courses cannot be placed.",
            "metric": None,
        })
    elif has_lab_courses:
        checks.append({
            "id":     "lab_rooms_present",
            "label":  "Lab rooms",
            "status": "pass",
            "detail": f"{len(lab_rooms)} lab room(s) available for {sum(1 for c in courses if float(c.get('unitsLab',0) or 0) > 0)} lab course(s).",
            "metric": None,
        })

    # 2. Lecture room capacity
    actual_lec_slots = usable_lec * n_days * len(lec_rooms)
    lec_util = round(total_lec_demand / actual_lec_slots * 100, 1) if actual_lec_slots > 0 else 999
    lunch_note = (f" Lunch ({_fmt_hour(l_start)} \u2013 {_fmt_hour(l_end)}) is blocked for the categories with \u201cnever overlap lunch\u201d on."
                  if strict_lec_share > 0 else "")
    checks.append({
        "id":     "lecture_capacity",
        "label":  "Lecture room capacity",
        "status": "fail" if lec_util > 95 else "warn" if lec_util > 80 else "pass",
        "detail": (
            f"{total_lec_demand} lecture slot-units needed across {len(lec_rooms)} room(s) "
            f"({round(actual_lec_slots)} available) — {lec_util}% utilization."
            + (" Rooms are critically overbooked." if lec_util > 95
               else " Getting tight — consider adding a lecture room." if lec_util > 80
               else "")
            + lunch_note
        ),
        "metric": {"value": lec_util, "label": "Lecture utilization", "unit": "%"},
    })

    # 3. Lab room capacity
    if has_lab_courses and len(lab_rooms) > 0:
        actual_lab_slots = usable_lab * n_days * len(lab_rooms)
        lab_util = round(total_lab_demand / actual_lab_slots * 100, 1) if actual_lab_slots > 0 else 999
        checks.append({
            "id":     "lab_capacity",
            "label":  "Lab room capacity",
            "status": "fail" if lab_util > 95 else "warn" if lab_util > 80 else "pass",
            "detail": (
                f"{total_lab_demand} lab slot-units needed across {len(lab_rooms)} room(s) "
                f"({round(actual_lab_slots)} available) — {lab_util}% utilization."
                + (" Lab rooms are critically overbooked." if lab_util > 95
                   else " Lab capacity is tight." if lab_util > 80
                   else "")
            ),
            "metric": {"value": lab_util, "label": "Lab utilization", "unit": "%"},
        })

    # 4. Slot pool per policy category (NSTP / GEC&MAT / PE)
    pool_ids = {"NSTP": "nstp_slots", "GEC": "gec_slots", "PE": "pe_placement"}
    pool_pct: dict[str, float] = {}
    pool_cache: dict[str, dict] = {}
    for key in ("NSTP", "GEC", "PE"):
        if not cat_blocks.get(key):
            continue
        cat   = cats[key]
        label = cat.get("label", key)
        durs  = cat_durs.get(key) or [3]
        typ   = max(1, round(sum(durs) / len(durs)))
        pool  = _policy_pool(cat, active_days, start_t, end_t, len(lec_rooms), typ,
                             lunch_start=l_start, lunch_end=l_end)
        pool_cache[key] = pool
        needed    = cat_needed[key]
        positions = pool["positions"]
        pct       = round(needed / max(positions, 1) * 100, 1)
        pool_pct[key] = pct
        dead      = positions == 0
        if key == "PE":
            status = "fail" if (dead or needed > positions) else "pass"
        else:
            status = "fail" if (dead or pct > 90 or positions < needed) else "warn" if pct > 70 else "pass"

        days_txt = "/".join(d[:3] for d in pool["days"]) or "none"
        merge_txt = (" (blocks pair up, so demand is halved)" if cat.get("mergeBlocks") else " (blocks are placed separately)")
        if dead:
            detail = f"{label}: {pool['why']}. These classes cannot be placed. Change this in Settings → Scheduling policy."
        else:
            detail = (
                f"{label} — {describe_category(cat)}. "
                f"{len(pool['days'])} active day(s) ({days_txt}) × {pool['per_day']} start position(s) a day "
                f"× {max(len(lec_rooms), 1)} lecture room(s) = {positions} positions. "
                f"{cat_blocks[key]} block(s) → {needed} slot(s) needed{merge_txt} — {pct}% of the pool."
                + (" PE is placed last at the edges of the day, so this cannot be fully predicted before solving."
                   if key == "PE" else "")
                + (" Pool nearly exhausted or insufficient — high risk of failure." if status == "fail"
                   else " Pool is getting tight." if status == "warn"
                   else (" Pool has sufficient headroom." if key != "PE" else ""))
            )
        checks.append({
            "id":     pool_ids[key],
            "label":  f"{label} slot pool" if key != "PE" else f"{label} placement",
            "status": status,
            "detail": detail,
            "metric": {"value": pct, "label": f"{label} pool usage", "unit": "%"} if not dead else None,
            "category": key,
        })

    # 5. Strict "never overlap lunch" (per category)
    for key, cat in cats.items():
        if not cat.get("strictLunch"):
            continue
        has_demand = bool(cat_blocks.get(key)) or (key == "MAJORS" and bool(per_section_load))
        if not has_demand:
            continue
        label = cat.get("label", key)
        durs  = cat_durs.get(key) or [3]
        typ   = max(1, round(sum(durs) / len(durs)))
        pool  = pool_cache.get(key) or _policy_pool(cat, active_days, start_t, end_t, len(lec_rooms), typ,
                                                    lunch_start=l_start, lunch_end=l_end)
        before, after = len(pool["starts_all"]), len(pool["starts"])
        long_after = None
        has_full = cat.get("mode") == "templates" and any(t["layout"] == "full" for t in cat.get("templates", []))
        if has_full and cat_max_total.get(key):
            long_h = cat_max_total[key] / 2.0
            long_after = len([t for t in pool["starts_all"]
                              if t + long_h <= l_start + 1e-9 or t >= l_end - 1e-9])
        if after == 0:
            status = "fail"
            detail = (f"{label}: “never overlap lunch” is on, but no start time clears "
                      f"{_fmt_hour(l_start)} – {_fmt_hour(l_end)} for a typical {typ / 2:g}-hour class. "
                      f"Add a start time outside lunch or turn the rule off.")
        elif long_after == 0:
            status = "warn"
            detail = (f"{label}: “never overlap lunch” is on and short classes fit ({after} of {before} start times), "
                      f"but a full-day block of {cat_max_total[key] / 2:g} hours cannot avoid lunch. "
                      f"Those courses will not be placed on a full-day template.")
        elif before and after < max(2, math.ceil(before * 0.4)):
            status = "warn"
            detail = (f"{label}: “never overlap lunch” leaves only {after} of {before} start times "
                      f"for a typical {typ / 2:g}-hour class. Placement will be tight.")
        else:
            status = "pass"
            detail = (f"{label}: “never overlap lunch” is on. {after} of {before} start times clear "
                      f"{_fmt_hour(l_start)} – {_fmt_hour(l_end)} for a typical {typ / 2:g}-hour class.")
        checks.append({
            "id":     f"strict_lunch_{key}",
            "label":  f"Lunch rule — {label}",
            "status": status,
            "detail": detail,
            "metric": {"value": round(after / before * 100) if before else 0, "label": "start times clear of lunch", "unit": "%"},
            "category": key,
        })

    # 6. Strict "blocks must merge" (per category)
    for key, cat in cats.items():
        if not (cat.get("mergeBlocks") and cat.get("strictMerge")):
            continue
        pairs = cat_pairs.get(key, 0)
        if not pairs:
            continue
        label = cat.get("label", key)
        pct   = pool_pct.get(key, lec_util)
        status = "warn" if (pct > 60 or not has_lec_room) else "pass"
        checks.append({
            "id":     f"strict_merge_{key}",
            "label":  f"Merge rule — {label}",
            "status": status,
            "detail": (
                f"{label}: “blocks must merge” is on. {pairs} block pair(s) must share one room and time"
                + (f"; {cat_unpaired[key]} odd block(s) have no partner and are placed alone" if cat_unpaired.get(key) else "")
                + f". If a pair cannot find a common slot the course is left unscheduled instead of splitting. "
                + (f"The pool is at {pct}%, so some pairs may not fit." if status == "warn"
                   else f"The pool is at {pct}%, so pairs should fit.")
            ),
            "metric": {"value": min(100, pct), "label": "pool used by merged pairs", "unit": "%"},
            "category": key,
        })

    # 7. Where Major courses may go, and per-section daily load
    maj_cat  = cats["MAJORS"]
    maj_pool = _policy_pool(maj_cat, active_days, start_t, end_t, len(lec_rooms), 3,
                            lunch_start=l_start, lunch_end=l_end)
    section_days = len(maj_pool["days"])
    if per_section_load and section_days == 0:
        checks.append({
            "id":     "majors_pattern",
            "label":  "Major course days",
            "status": "fail",
            "detail": "Major courses: none of their allowed days or day templates are active this term, so they cannot be placed.",
            "metric": None,
            "category": "MAJORS",
        })
    elif per_section_load and maj_cat.get("mode") == "templates":
        skipped = [t for t in maj_cat.get("templates", []) if not all(d in active_days for d in t["days"])]
        if skipped:
            checks.append({
                "id":     "majors_pattern",
                "label":  "Major course day templates",
                "status": "warn",
                "detail": (f"{len(skipped)} of {len(maj_cat['templates'])} day template(s) use a day that is switched off this term and "
                           f"will be skipped. Major courses can only use {', '.join(d[:3] for d in maj_pool['days'])}."),
                "metric": None,
                "category": "MAJORS",
            })

    # Each section may hold `max_per_day` physical sessions a day (Settings -> max sessions per day)
    days_for_sections = section_days or n_days
    max_sessions_per_section = max_per_day * days_for_sections
    overloaded_sections = []
    for sk, total_slots_sk in per_section_load.items():
        # Estimate number of sessions: total_slots / avg_duration (3 slots ≈ 1.5 hr)
        est_sessions = math.ceil(total_slots_sk / 3)
        if est_sessions > max_sessions_per_section:
            overloaded_sections.append((sk, est_sessions, max_sessions_per_section))

    if overloaded_sections:
        sample = ", ".join(s[0] for s in overloaded_sections[:3])
        checks.append({
            "id":     "section_overload",
            "label":  "Section daily limits",
            "status": "warn",
            "detail": (
                f"{len(overloaded_sections)} section(s) may exceed the {max_per_day}-sessions-per-day limit "
                f"over {days_for_sections} usable day(s) ({sample}{'…' if len(overloaded_sections) > 3 else ''}). "
                "The solver will try to spread them but may not always succeed."
            ),
            "metric": None,
        })
    else:
        checks.append({
            "id":     "section_overload",
            "label":  "Section daily limits",
            "status": "pass",
            "detail": f"All sections are within the {max_per_day} physical sessions per day limit.",
            "metric": None,
        })

    # 8. Faculty specialization coverage — matched by courseTitle (stable key)
    title_spec_index: dict[str, int] = defaultdict(int)
    for f in active_faculty:
        for s in (f.get("specializations") or []):
            ct = (s.get("courseTitle") or "").strip().lower() if isinstance(s, dict) else ""
            cc = (s.get("courseCode",  "") if isinstance(s, dict) else str(s)).strip().lower()
            key = ct if ct else cc
            if key:
                title_spec_index[key] += 1

    def _title_spec_count(c) -> int:
        ct = (c.get("title") or "").strip().lower()
        cc = (c.get("courseCode") or "").strip().lower()
        return title_spec_index.get(ct) or title_spec_index.get(cc) or 0

    def _is_major(c) -> bool:
        code_u = (c.get("courseCode") or "").upper()
        return classify_course_code(code_u, pol) == "MAJORS" and not _is_other_dept(code_u, dept)

    major_codes = [c for c in courses if _is_major(c)]
    no_pool   = [c for c in major_codes if _title_spec_count(c) == 0]
    thin_pool = [c for c in major_codes if _title_spec_count(c) == 1]

    if no_pool:
        sample = ", ".join((c.get("title") or c.get("courseCode") or "") for c in no_pool[:4])
        minor_prefixes = get_minor_prefixes(dept)
        minor_clause = (
            f"specialization is only a hard requirement for {'/'.join(minor_prefixes)}"
            if minor_prefixes
            else "no minor-course prefixes require strict specialization"
        )
        checks.append({
            "id":     "faculty_coverage",
            "label":  "Faculty specialization coverage",
            "status": "warn",
            "detail": (
                f"{len(no_pool)} major course(s) have no faculty with matching specializations "
                f"({sample}{'…' if len(no_pool) > 4 else ''}). "
                "The auto-assigner will most likely still fill these with the least-loaded available "
                f"faculty member ({minor_clause}), so expect "
                "mismatched instructors, not TBA. Add specializations so the right people get them."
            ),
            "metric": {"value": len(no_pool), "label": "Unmatched courses", "unit": ""},
        })
    elif thin_pool:
        checks.append({
            "id":     "faculty_coverage",
            "label":  "Faculty specialization coverage",
            "status": "warn",
            "detail": (
                f"{len(thin_pool)} course(s) have only 1 eligible faculty member. "
                "If that person is unavailable or at their cap, the assigner falls back to another "
                "faculty member without a matching specialization, so quality drops."
            ),
            "metric": {"value": len(thin_pool), "label": "Single-faculty courses", "unit": ""},
        })
    else:
        covered_pct = round(len([c for c in major_codes if _title_spec_count(c) > 0]) / max(len(major_codes), 1) * 100, 1)
        checks.append({
            "id":     "faculty_coverage",
            "label":  "Faculty specialization coverage",
            "status": "pass",
            "detail": f"All major courses have at least 2 eligible faculty. Coverage: {covered_pct}% of {len(major_codes)} courses.",
            "metric": {"value": covered_pct, "label": "Coverage", "unit": "%"},
        })

    # 9. Overall faculty unit capacity
    total_unit_demand = sum(
        (float(c.get("unitsLecture", 0) or 0) + float(c.get("unitsLab", 0) or 0))
        * int(c.get("blocks", 1) or 1)
        for c in courses
        if _is_major(c)
    )
    total_faculty_capacity = sum(
        float(wl["fullTimeTier1Cap"]) if f.get("status", "full-time") == "full-time" else float(wl["partTimeCap"])
        for f in active_faculty
    )
    cap_util = round(total_unit_demand / total_faculty_capacity * 100, 1) if total_faculty_capacity > 0 else 999
    checks.append({
        "id":     "faculty_capacity",
        "label":  "Faculty unit capacity",
        "status": "fail" if cap_util > 100 else "warn" if cap_util > 85 else "pass",
        "detail": (
            f"~{round(total_unit_demand)} teaching units needed across {len(active_faculty)} faculty "
            f"(max capacity ~{round(total_faculty_capacity)} units) — {cap_util}% utilization."
            + (" Faculty are at or over theoretical capacity — expect TBA sessions." if cap_util > 100
               else " Close to capacity — scheduling may produce overloads." if cap_util > 85
               else "")
        ),
        "metric": {"value": cap_util, "label": "Faculty load", "unit": "%"},
    })

    # ── Verdict ───────────────────────────────────────────────────────────────
    n_fail = sum(1 for c in checks if c["status"] == "fail")
    n_warn = sum(1 for c in checks if c["status"] == "warn")

    if n_fail >= 2:
        verdict = "infeasible"
        verdict_label = "Likely Infeasible"
        verdict_detail = "Multiple hard constraints cannot be satisfied with the current configuration."
    elif n_fail == 1:
        verdict = "at_risk"
        verdict_label = "At Risk"
        verdict_detail = "One critical constraint is failing. Fix it before scheduling or expect the solver to fail."
    elif n_warn >= 3:
        verdict = "tight"
        verdict_label = "Feasible but Tight"
        verdict_detail = "The schedule is likely solvable but resource utilization is high. Minor changes could cause failures."
    elif n_warn >= 1:
        verdict = "likely_feasible"
        verdict_label = "Likely Feasible"
        verdict_detail = "A few soft constraints are close to their limits, but the solver should find a solution."
    else:
        verdict = "feasible"
        verdict_label = "Feasible"
        verdict_detail = "All checked constraints are within comfortable limits. Good to go."

    # ── Recommendations ───────────────────────────────────────────────────────
    recommendations = _build_diagnostic_recommendations(
        checks, courses, active_faculty, lec_rooms, lab_rooms, semester,
        lunch_start=l_start, lunch_end=l_end,
    )

    return {
        "verdict":          verdict,
        "verdictLabel":     verdict_label,
        "verdictDetail":    verdict_detail,
        "semester":         semester or "All semesters",
        "checks":           checks,
        "recommendations":  recommendations,
        "summary": {
            "totalCourses":     len(courses),
            "majorCourses":     len(major_codes),
            "totalSections":    sum(int(c.get("blocks", 1) or 1) for c in courses),
            "totalFaculty":     len(active_faculty),
            "lectureRooms":     len(lec_rooms),
            "labRooms":         len(lab_rooms),
            "failCount":        n_fail,
            "warnCount":        n_warn,
        },
        "policy": {
            "maxSessionsPerDay": max_per_day,
            "rules": [
                {"key": k, "label": cats[k].get("label", k), "summary": describe_category(cats[k])}
                for k in ("NSTP", "GEC", "PE", "MAJORS")
            ],
        },
        "accuracy_note": (
            "This check catches definite resource shortfalls and constraint violations with high accuracy. "
            "It cannot predict interaction effects between multiple constraints or edge cases in the CP-SAT solver. "
            "A 'feasible' verdict does not guarantee a perfect schedule — always review the result after solving."
        ),
    }
