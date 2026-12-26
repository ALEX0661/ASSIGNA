from collections import defaultdict

from app.core.firebase import db, get_courses, get_rooms, get_time, get_days, get_faculty
from app.core.unit_balancing import evaluate_workload
from app.routers import analytics_helpers as _an

_DAY_ORDER = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
_NO_ROOM_NAMES = {"", "tba", "online", "virtual", "online/virtual"}
_LONG_GAP_MIN = 90        # an in-day gap at least this long counts as a "long gap"
_NEAR_CAP_PCT = 85


def _ev_slot(e: dict) -> str:
    return str(e.get("period") or e.get("timeSlot") or e.get("time") or "").strip()


def _brief(e: dict, external: bool) -> dict:
    return {
        "courseCode": e.get("courseCode"),
        "block":      e.get("block"),
        "year":       e.get("year"),
        "session":    e.get("session"),
        "room":       e.get("room"),
        "faculty":    e.get("faculty"),
        "program":    e.get("program"),
        "external":   external,
    }


def _external_approved_events(queue_id, program: str):
    """Events of every APPROVED schedule in this queue that belongs to another
    program. Returns (events, [program codes])."""
    if not queue_id:
        return [], []
    events, programs = [], []
    docs = db.collection("coordinator_schedules") \
        .where("queueId", "==", queue_id) \
        .where("status", "==", "approved") \
        .stream()
    for doc in docs:
        d = doc.to_dict()
        if d.get("programCode") == program:
            continue
        events.extend(d.get("schedule", []) or [])
        if d.get("programCode"):
            programs.append(d.get("programCode"))
    return events, sorted(set(programs))


def _coord_conflicts(mine: list, external: list) -> dict:
    """Room / faculty / section overlaps.

    'internal' = both sessions are in this schedule.
    'cross'    = one session is this schedule's, the other belongs to an
                 already-approved program (the approved one is what wins, so
                 the fix is always on this coordinator's side).
    Two external sessions clashing with each other is not this coordinator's
    problem and is ignored."""
    tagged = [(e, False) for e in mine] + [(e, True) for e in external]
    buckets = {"room": defaultdict(list), "faculty": defaultdict(list), "section": defaultdict(list)}

    for idx, (e, _) in enumerate(tagged):
        day = (e.get("day") or "").strip()
        if not day:
            continue
        room = (e.get("room") or "").strip()
        fac = (e.get("faculty") or "").strip()
        prog, year, block = e.get("program"), str(e.get("year", "")), e.get("block")
        if room and room.lower() not in _NO_ROOM_NAMES:
            buckets["room"][(day, room.lower())].append(idx)
        if fac and fac.upper() != "TBA":
            buckets["faculty"][(day, fac.lower())].append(idx)
        if prog and year and block:
            buckets["section"][(day, prog, year, block)].append(idx)

    found: dict = {}
    for kind, groups in buckets.items():
        for idxs in groups.values():
            for x in range(len(idxs)):
                for y in range(x + 1, len(idxs)):
                    i, j = idxs[x], idxs[y]
                    (ea, xa), (eb, xb) = tagged[i], tagged[j]
                    if xa and xb:
                        continue
                    if _an._are_merge_partners(ea, eb):
                        continue
                    sa, sb = _ev_slot(ea), _ev_slot(eb)
                    pa, pb = _an._parse_slot(sa), _an._parse_slot(sb)
                    clash = _an._slots_overlap(pa, pb) if (pa is not None and pb is not None) \
                        else (bool(sa) and sa == sb)
                    if clash:
                        found.setdefault((i, j), set()).add(kind)

    internal_ids, cross_ids, items = set(), set(), []
    for (i, j), kinds in found.items():
        (ea, xa), (eb, xb) = tagged[i], tagged[j]
        scope = "cross" if (xa or xb) else "internal"
        for idx, is_ext in ((i, xa), (j, xb)):
            if not is_ext:
                (cross_ids if scope == "cross" else internal_ids).add(idx)
        items.append({
            "scope":  scope,
            "kinds":  sorted(kinds),
            "day":    (ea.get("day") or "").strip(),
            "period": _ev_slot(ea),
            "a":      _brief(ea, xa),
            "b":      _brief(eb, xb),
        })

    def _day_i(d):
        return _DAY_ORDER.index(d) if d in _DAY_ORDER else 99

    items.sort(key=lambda p: (p["scope"] != "internal", _day_i(p["day"]), p["period"]))
    return {
        "internal":   len(internal_ids),
        "cross":      len(cross_ids),
        "totalPairs": len(items),
        "items":      items[:25],
    }


def _section_stats(events: list) -> list:
    """What each student section actually experiences: contact hours, days on
    campus, longest day, and dead time between classes."""
    secs: dict = {}
    for e in events:
        year = str(e.get("year", "") or "")
        block = str(e.get("block", "") or "")
        s = secs.setdefault((year, block), {"sessions": 0, "days": defaultdict(list)})
        s["sessions"] += 1
        day = (e.get("day") or "").strip()
        rng = _an._event_minutes(e)
        if day and rng:
            s["days"][day].append(rng)

    def _sort_key(k):
        try:
            return (int(k[0]), k[1])
        except ValueError:
            return (99, k[1])

    rows = []
    for (year, block), s in sorted(secs.items(), key=lambda kv: _sort_key(kv[0])):
        total_min, max_day, long_gaps, gap_min = 0, 0, 0, 0
        for ranges in s["days"].values():
            ranges.sort()
            day_min = sum(b - a for a, b in ranges)
            total_min += day_min
            max_day = max(max_day, day_min)
            reach = ranges[0][1]
            for a, b in ranges[1:]:
                gap = a - reach
                if gap > 0:
                    gap_min += gap
                    if gap >= _LONG_GAP_MIN:
                        long_gaps += 1
                reach = max(reach, b)
        rows.append({
            "section":     f"{year}-{block}" if year and block else (year or block or "—"),
            "year":        year,
            "block":       block,
            "sessions":    s["sessions"],
            "hours":       round(total_min / 60, 1),
            "days":        len(s["days"]),
            "maxDayHours": round(max_day / 60, 1),
            "longGaps":    long_gaps,
            "gapHours":    round(gap_min / 60, 1),
        })
    return rows


def _room_rows(events: list, selected_rooms: dict, window_hours: float) -> dict:
    """Hours booked per room. Rooms the coordinator selected but never used
    are included at zero so idle rooms are visible."""
    def _names(v):
        out = []
        for r in (v or []):
            n = r if isinstance(r, str) else (r.get("name") if isinstance(r, dict) else None)
            if n:
                out.append(str(n).strip())
        return out

    kind = {}
    for n in _names((selected_rooms or {}).get("lecture")):
        kind[n.lower()] = ("lecture", n)
    for n in _names((selected_rooms or {}).get("lab")):
        kind[n.lower()] = ("lab", n)

    booked: dict = {}
    seen = set()
    for e in events:
        room = (e.get("room") or "").strip()
        if room.lower() in _NO_ROOM_NAMES:
            continue
        rng = _an._event_minutes(e)
        key = (e.get("day"), _ev_slot(e), room.lower(), e.get("courseCode"), e.get("faculty"))
        if key in seen:               # merged sections = one physical class
            continue
        seen.add(key)
        b = booked.setdefault(room.lower(), {"room": room, "sessions": 0, "minutes": 0})
        b["sessions"] += 1
        if rng:
            b["minutes"] += rng[1] - rng[0]

    for low, (_, name) in kind.items():
        booked.setdefault(low, {"room": name, "sessions": 0, "minutes": 0})

    rows = []
    for low, b in booked.items():
        hours = b["minutes"] / 60
        rows.append({
            "room":         b["room"],
            "type":         kind.get(low, (None,))[0],
            "sessions":     b["sessions"],
            "hours":        round(hours, 1),
            "occupancyPct": round(hours / window_hours * 100, 1) if window_hours else 0,
        })
    rows.sort(key=lambda r: (-r["hours"], r["room"]))
    return {
        "rows":        rows[:16],
        "idle":        sum(1 for r in rows if r["sessions"] == 0),
        "windowHours": round(window_hours, 1),
        "hasSelection": bool(kind),
    }


def _hour_heatmap(events: list) -> list:
    heat: dict = defaultdict(int)
    seen = set()
    for e in events:
        day = (e.get("day") or "").strip()
        rng = _an._event_minutes(e)
        if not day or not rng:
            continue
        key = (day, _ev_slot(e), e.get("room"), e.get("courseCode"), e.get("faculty"))
        if key in seen:
            continue
        seen.add(key)
        h = rng[0] // 60
        while h * 60 < rng[1] and h < 24:
            heat[(day, h)] += 1
            h += 1
    return [{"day": d, "hour": h, "count": c} for (d, h), c in sorted(heat.items())]


def _faculty_ledger(events: list, external: list, faculty_list: list, courses: list, department: str = "CCS"):
    """One row per instructor teaching this schedule: how loaded they are
    (this program vs. what other approved programs already gave them, against
    their cap) and how well the schedule fits their specialization/preferences."""
    sat = _an._satisfaction_analysis(events, faculty_list, courses)

    mine_d = {f"m{i}": e for i, e in enumerate(events)}
    all_d = dict(mine_d)
    all_d.update({f"x{i}": e for i, e in enumerate(external)})
    wl_mine = {r["name"]: r for r in evaluate_workload(faculty_list, mine_d, department=department)}
    wl_all = {r["name"]: r for r in evaluate_workload(faculty_list, all_d, department=department)}

    rows = []
    for r in sat["rows"]:
        name = r["name"]
        m, a = wl_mine.get(name), wl_all.get(name)
        cap = (a or m or {}).get("effective_max")
        mine_u = round(float((m or {}).get("assigned", 0) or 0), 1)
        total_u = round(float((a or {}).get("assigned", mine_u) or 0), 1)
        pct = round(total_u / cap * 100, 1) if cap else None
        overloaded = bool((a or {}).get("overloaded", False))
        rows.append({
            "name":           name,
            "status":         r["status"],
            "sessions":       r["sessions"],
            "courses":        r["courses"],
            "satisfaction":   r["satisfaction"],
            "band":           r["band"],
            "specScore":      r["specScore"],
            "dayScore":       r["dayScore"],
            "timeScore":      r["timeScore"],
            "mineUnits":      mine_u,
            "elsewhereUnits": round(max(total_u - mine_u, 0), 1),
            "totalUnits":     total_u,
            "cap":            cap,
            "loadPct":        pct,
            "overloaded":     overloaded,
            "nearCap":        (not overloaded) and pct is not None and pct >= _NEAR_CAP_PCT,
        })
    return rows, sat["summary"]


def _readiness(conflicts: dict, has_external: bool, tba_n: int, fac_rows: list,
               sat_summary: dict, room_summary: dict, n_events: int) -> dict:
    if n_events == 0:
        return {"verdict": "empty", "headline": "This schedule has no sessions yet.", "items": []}

    overloaded = sum(1 for r in fac_rows if r["overloaded"])
    near = sum(1 for r in fac_rows if r["nearCap"])
    poor = (sat_summary.get("bands") or {}).get("poor", 0)
    items = []

    n = conflicts["internal"]
    items.append({
        "id": "conflicts", "label": "Conflicts inside this schedule", "count": n,
        "status": "fail" if n else "pass",
        "detail": (f"{n} session{'s' if n != 1 else ''} share a room, instructor or section at the same time."
                   if n else "No room, instructor or section double-bookings."),
    })

    n = conflicts["cross"]
    if has_external:
        items.append({
            "id": "cross", "label": "Clashes with approved programs", "count": n,
            "status": "fail" if n else "pass",
            "detail": (f"{n} of your sessions collide with a room or instructor already locked in by another program. Yours has to move."
                       if n else "Nothing collides with programs that are already approved."),
        })
    else:
        items.append({
            "id": "cross", "label": "Clashes with approved programs", "count": 0, "status": "info",
            "detail": "No other program has been approved in this queue yet, so there is nothing to check against.",
        })

    items.append({
        "id": "tba", "label": "Sessions without an instructor", "count": tba_n,
        "status": "warn" if tba_n else "pass",
        "detail": (f"{tba_n} major-course session{'s' if tba_n != 1 else ''} still TBA."
                   if tba_n else "Every major-course session has an instructor."),
    })

    items.append({
        "id": "load", "label": "Instructor unit caps", "count": overloaded + near,
        "status": "fail" if overloaded else "warn" if near else "pass",
        "detail": (f"{overloaded} over cap (counting units from other approved programs)."
                   if overloaded else
                   f"{near} at {_NEAR_CAP_PCT}% or more of their cap." if near else
                   "Everyone is under their cap."),
    })

    rs = room_summary or {}
    if rs.get("sessionsWithPref"):
        v = rs.get("violatedSessions", 0)
        items.append({
            "id": "rooms", "label": "Assigned rooms respected", "count": v,
            "status": "warn" if v else "pass",
            "detail": (f"{v} of {rs['sessionsWithPref']} sessions with a preferred room landed somewhere else."
                       if v else "Every session with a preferred room is in it."),
        })

    items.append({
        "id": "fit", "label": "Instructor fit", "count": poor,
        "status": "warn" if poor else "pass",
        "detail": (f"{poor} instructor{'s' if poor != 1 else ''} score below 40 on specialization and preferences."
                   if poor else "No instructor is badly matched."),
    })

    fails = sum(1 for i in items if i["status"] == "fail")
    warns = sum(1 for i in items if i["status"] == "warn")
    if fails:
        verdict, headline = "not_ready", f"{fails} issue{'s' if fails != 1 else ''} to fix before you submit."
    elif warns:
        verdict, headline = "review", f"No blockers, but {warns} thing{'s' if warns != 1 else ''} worth a look."
    else:
        verdict, headline = "ready", "Ready to submit."
    return {"verdict": verdict, "headline": headline, "items": items}


def _analyze_schedule(events: list, external: list, program: str, semester, selected_rooms: dict, department: str = "CCS") -> dict:
    active_faculty = [f for f in get_faculty(department) if not f.get("archived", False)]
    prog_courses = [c for c in get_courses(department) if c.get("program") == program]
    term_courses = [c for c in prog_courses
                    if not semester or c.get("semester", "1st Semester") == semester]

    major = [e for e in events if not _an._is_other_dept(e.get("courseCode", ""))]
    tba_events = [e for e in major if (e.get("faculty") or "TBA") == "TBA"]

    conflicts = _coord_conflicts(events, external)
    fac_rows, sat_summary = _faculty_ledger(events, external, active_faculty, prog_courses, department=department)
    room_comp = _an._room_compliance_analysis(events, prog_courses, get_rooms(department))

    try:
        t = get_time(department) or {}
        start_t, end_t = int(t.get("start_time", 7)), int(t.get("end_time", 21))
    except Exception:
        start_t, end_t = 7, 21
    n_days = len(get_days(department) or []) or 6
    window_hours = max(end_t - start_t, 1) * n_days

    day_map: dict = defaultdict(int)
    for e in events:
        d = (e.get("day") or "").strip()
        if d:
            day_map[d] += 1
    by_day = [{"day": d, "sessions": day_map[d]} for d in _DAY_ORDER if d in day_map]
    by_day += [{"day": d, "sessions": c} for d, c in day_map.items() if d not in _DAY_ORDER]

    tba_map: dict = {}
    for e in tba_events:
        code = (e.get("courseCode") or "").strip() or "Unknown"
        r = tba_map.setdefault(code, {
            "courseCode": code, "sessions": 0, "blocks": set(),
            "title": e.get("courseTitle") or e.get("title") or "",
        })
        r["sessions"] += 1
        if e.get("block"):
            r["blocks"].add(str(e.get("block")))
    tba_courses = sorted(
        [{**r, "blocks": sorted(r["blocks"])} for r in tba_map.values()],
        key=lambda r: (-r["sessions"], r["courseCode"]),
    )[:10]

    staffing = [
        {"courseCode": r["courseCode"], "title": r["title"], "facultyCount": r["facultyCount"]}
        for r in _an._compute_specialization_coverage(term_courses, active_faculty)
        if r["facultyCount"] <= 1
    ][:10]

    sections = _section_stats(events)
    rooms = _room_rows(events, selected_rooms or {}, window_hours)
    rc = room_comp["summary"]
    rooms["compliance"] = {
        "respectPct":      rc["respectPct"],
        "sessionsWithPref": rc["sessionsWithPref"],
        "violated":        rc["violatedSessions"],
        "rows": [
            {k: r[k] for k in ("courseCode", "title", "preferredLec", "preferredLab",
                                "rooms", "violated", "sessions", "status")}
            for r in room_comp["rows"] if r["status"] != "respected"
        ][:6],
    }

    readiness = _readiness(conflicts, bool(external), len(tba_events), fac_rows,
                           sat_summary, rc, len(events))

    typ = {"lecture": 0, "lab": 0}
    for e in events:
        typ["lab" if "lab" in (e.get("session") or "").lower() else "lecture"] += 1

    return {
        "summary": {
            "sessions":        len(events),
            "majorSessions":   len(major),
            "tbaSessions":     len(tba_events),
            "coveragePct":     round((len(major) - len(tba_events)) / len(major) * 100, 1) if major else 0,
            "sections":        len(sections),
            "faculty":         len(fac_rows),
            "lectureSessions": typ["lecture"],
            "labSessions":     typ["lab"],
            "conflicts":       conflicts["internal"],
            "crossConflicts":  conflicts["cross"],
            "overloaded":      sum(1 for r in fac_rows if r["overloaded"]),
            "nearCap":         sum(1 for r in fac_rows if r["nearCap"]),
            "avgSatisfaction": sat_summary.get("avgSatisfaction"),
            "poorFit":         (sat_summary.get("bands") or {}).get("poor", 0),
            "roomRespectPct":  rc["respectPct"],
        },
        "readiness":     readiness,
        "conflicts":     conflicts,
        "faculty":       fac_rows,
        "byDay":         by_day,
        "heatmap":       _hour_heatmap(events),
        "sections":      sections,
        "rooms":         rooms,
        "tbaCourses":    tba_courses,
        "staffingRisks": staffing,
    }
