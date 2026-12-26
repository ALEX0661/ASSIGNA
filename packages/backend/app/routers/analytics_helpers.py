from collections import defaultdict
import math
import re

from app.core.departments import get_minor_prefixes, is_minor_course
from app.core.globals import schedule_dict
from app.core.firebase import get_faculty, get_days, get_time
from app.core.scheduling_policy import (
    ALL_DAYS, LUNCH_START, LUNCH_END, time_window_hours, _fmt_hour,
)


# ── Shared helpers ────────────────────────────────────────────────────────────

def _extract_course_titles(specializations) -> set[str]:
    """
    Extract the set of normalised courseTitle strings from a faculty member's
    specializations.  courseTitle is the stable match key — it survives course
    code reassignments.

    Falls back to courseCode for legacy entries that predate the title-based
    system (i.e. entries with no courseTitle field).
    """
    titles: set[str] = set()
    if isinstance(specializations, str):
        # Very old format: comma-separated code string — treat codes as titles
        for s in specializations.split(","):
            t = s.strip()
            if t:
                titles.add(t.lower())
    elif isinstance(specializations, list):
        for item in specializations:
            if isinstance(item, dict):
                ct = (item.get("courseTitle") or "").strip()
                if ct:
                    titles.add(ct.lower())
                else:
                    # Legacy fallback
                    cc = (item.get("courseCode") or "").strip()
                    if cc:
                        titles.add(cc.lower())
            elif isinstance(item, str) and item.strip():
                titles.add(item.strip().lower())
    return titles


def _extract_course_codes(specializations) -> set[str]:
    """
    Legacy helper — extracts raw courseCode strings.
    Retained for backward-compatible callers; new code should use
    _extract_course_titles() instead.
    """
    codes: set[str] = set()
    if isinstance(specializations, str):
        codes = {s.strip() for s in specializations.split(",") if s.strip()}
    elif isinstance(specializations, list):
        for item in specializations:
            if isinstance(item, dict):
                code = item.get("courseCode", "")
                if code:
                    codes.add(str(code).strip())
            elif isinstance(item, str) and item.strip():
                codes.add(item.strip())
    return codes


def _get_active_faculty(department: str | None = None) -> list:
    """Return only non-archived faculty members for `department`."""
    return [f for f in get_faculty(department) if not f.get("archived", False)]


def _is_other_dept(course_code: str, department: str | None = None) -> bool:
    return is_minor_course(course_code, department=department)


def _compute_specialization_coverage(courses: list, active_faculty: list, department: str | None = None) -> list[dict]:
    """
    For every major course (department-configured minor prefixes excluded — those
    aren't gated on specialization the same way, see faculty_assigner._is_eligible),
    count how many active faculty list it as a specialization.

    Matched by courseTitle (stable key) with courseCode fallback for legacy
    faculty specialization entries that predate the title-based system.

    Returns one row per course (courseCode kept distinct even when titles
    collide, e.g. lecture/lab split records), sorted worst-coverage first
    so zero-match courses surface at the top.
    """
    title_index: dict[str, int] = defaultdict(int)
    for f in active_faculty:
        for s in (f.get("specializations", []) or []):
            ct = (s.get("courseTitle") or "").strip().lower() if isinstance(s, dict) else ""
            cc = (s.get("courseCode",  "") if isinstance(s, dict) else str(s)).strip().lower()
            key = ct if ct else cc
            if key:
                title_index[key] += 1

    rows = []
    seen_codes: set[str] = set()
    for c in courses:
        code = (c.get("courseCode") or "").strip()
        if not code or code in seen_codes:
            continue
        if _is_other_dept(code, department):
            continue
        seen_codes.add(code)
        title = (c.get("title") or "").strip()
        ct, cc = title.lower(), code.lower()
        count = title_index.get(ct) or title_index.get(cc) or 0
        rows.append({
            "courseCode":   code,
            "title":        title or code,
            "facultyCount": count,
        })

    rows.sort(key=lambda r: (r["facultyCount"], r["title"]))
    return rows


def _parse_time(raw: str):
    if not raw:
        return None
    raw = raw.strip()
    m = re.match(r'^(\d{1,2}):(\d{2})\s*(AM|PM)?$', raw, re.IGNORECASE)
    if not m:
        return None
    h, mn, meridiem = int(m.group(1)), int(m.group(2)), (m.group(3) or "").upper()
    if meridiem == "PM" and h != 12:
        h += 12
    elif meridiem == "AM" and h == 12:
        h = 0
    return h * 60 + mn


def _parse_slot(slot: str):
    if not slot:
        return None
    parts = re.split(r'(?<=[\dMmPpAa])\s*[-–]\s*(?=\d)', slot.strip(), maxsplit=1)
    if len(parts) != 2:
        return None
    start = _parse_time(parts[0])
    end   = _parse_time(parts[1])
    if start is None or end is None:
        return None
    if end <= start:
        end += 24 * 60
    return (start, end)


def _slots_overlap(a, b) -> bool:
    if a is None or b is None:
        return False
    return a[0] < b[1] and b[0] < a[1]


def _are_merge_partners(ea: dict, eb: dict) -> bool:
    if not ea or not eb:
        return False
    if (ea.get("courseCode") and ea.get("courseCode") == eb.get("courseCode") and
            ea.get("program") and ea.get("program") == eb.get("program") and
            str(ea.get("year", "")) == str(eb.get("year", "")) and
            ea.get("block") != eb.get("block") and
            ea.get("room") and ea.get("room") != "TBA" and ea.get("room") == eb.get("room") and
            ea.get("day") and ea.get("day") == eb.get("day") and
            ea.get("period") and ea.get("period") == eb.get("period")):
        return True
    def _base(s): return re.sub(r'-[A-Z]$', '', str(s or ''))
    def _has(s):  return bool(re.search(r'-[A-Z]$', str(s or '')))
    sa, sb = str(ea.get("schedule_id") or ""), str(eb.get("schedule_id") or "")
    if _has(sa) and _has(sb) and _base(sa) == _base(sb):
        return True
    return False


def _count_conflicts(events: list) -> int:
    room_sessions:    dict = defaultdict(list)
    faculty_sessions: dict = defaultdict(list)
    section_sessions: dict = defaultdict(list)
    conflict_ids:     set  = set()

    for e in events:
        eid = str(
            e.get("schedule_id") or e.get("id") or
            f"{e.get('courseCode','')}-{e.get('block','')}-{e.get('session','')}-{e.get('day','')}"
        ).strip("-")
        if not eid:
            continue
        day  = (e.get("day",    "") or "").strip()
        slot = (e.get("period", "") or e.get("timeSlot", "") or e.get("time", "") or "").strip()
        room = (e.get("room",   "") or "").strip()
        fac  = (e.get("faculty","") or "").strip()
        prog = e.get("program", "")
        year = str(e.get("year", ""))
        block = e.get("block", "")
        parsed = _parse_slot(slot)
        
        # Room conflicts (skip online/virtual rooms)
        if room and room.upper() not in ("TBA", "ONLINE", "VIRTUAL", "ONLINE/VIRTUAL"):
            room_sessions[(day, room)].append((parsed, slot, eid, e))
        
        # Faculty conflicts    
        if fac and fac.upper() != "TBA":
            faculty_sessions[(day, fac)].append((parsed, slot, eid, e))
        
        # Section conflicts (same program + year + block)
        if prog and year and block:
            section_sessions[(day, prog, year, block)].append((parsed, slot, eid, e))

    def _mark_conflicts(sessions_map: dict) -> None:
        for sessions in sessions_map.values():
            n = len(sessions)
            for i in range(n):
                parsed_i, slot_i, eid_i, ev_i = sessions[i]
                for j in range(i + 1, n):
                    parsed_j, slot_j, eid_j, ev_j = sessions[j]
                    if eid_i == eid_j:
                        continue
                    if _are_merge_partners(ev_i, ev_j):
                        continue
                    if parsed_i is not None and parsed_j is not None:
                        if _slots_overlap(parsed_i, parsed_j):
                            conflict_ids.add(eid_i)
                            conflict_ids.add(eid_j)
                    else:
                        if slot_i and slot_i == slot_j:
                            conflict_ids.add(eid_i)
                            conflict_ids.add(eid_j)

    _mark_conflicts(room_sessions)
    _mark_conflicts(faculty_sessions)
    _mark_conflicts(section_sessions)
    return len(conflict_ids)


# ── Satisfaction analysis ─────────────────────────────────────────────────────

_SAT_W_SPEC = 0.50
_SAT_W_DAY  = 0.25
_SAT_W_TIME = 0.25


def _norm_title(t) -> str:
    return " ".join(str(t or "").lower().split())


def _spec_rating_for(fac: dict, code: str, title_norm: str) -> int:
    """Specialization rating (1-5) this faculty holds for a course, 0 if none."""
    code_u = (code or "").upper().strip()
    for s in (fac.get("specializations") or []):
        if not isinstance(s, dict):
            continue
        sc = (s.get("courseCode") or "").upper().strip()
        if sc and sc == code_u:
            return int(s.get("rating", 1) or 1)
        if s.get("isUnmatched"):
            continue
        st = _norm_title(s.get("courseTitle"))
        if st and title_norm and st == title_norm:
            return int(s.get("rating", 1) or 1)
    return 0


def _event_minutes(e: dict):
    slot = (e.get("period") or e.get("timeSlot") or e.get("time") or "")
    slot = str(slot).strip()
    return _parse_slot(slot) if slot else None


def _pref_window(fac: dict, day: str = ""):
    """Preferred teaching window in minutes for `day` (per-day override or global), or None if unset / full day."""
    day_times = fac.get("preferredDayTimes")
    if day and isinstance(day_times, dict):
        dk = day.strip()[:3].lower()
        for k, bounds in day_times.items():
            if isinstance(bounds, dict) and str(k).strip()[:3].lower() == dk:
                try:
                    ds = float(bounds.get("start"))
                    de = float(bounds.get("end"))
                    if de > ds:
                        return (ds * 60, de * 60)
                except (TypeError, ValueError):
                    pass
    a, b = fac.get("preferredTimeStart"), fac.get("preferredTimeEnd")
    if a is None and b is None:
        return None
    try:
        a = float(a if a is not None else 7.0)
        b = float(b if b is not None else 21.0)
    except (TypeError, ValueError):
        return None
    if a <= 7.0 and b >= 21.0:
        return None
    return (a * 60, b * 60)


def _is_part_time_fac(fac: dict) -> bool:
    """True for part-time faculty ('part-time', 'Part-Time', 'part_time', ...)."""
    status = str(fac.get("status") or "full-time").lower()
    return "".join(ch for ch in status if ch.isalpha()) == "parttime"


def _sat_band(score: float) -> str:
    if score >= 80: return "great"
    if score >= 60: return "good"
    if score >= 40: return "fair"
    return "poor"


def _satisfaction_analysis(events: list, faculty_list: list, courses: list) -> dict:
    """
    Per-faculty and overall satisfaction, measured against saved preferences.
    """
    fac_by_name = {f.get("name"): f for f in faculty_list if f.get("name")}
    title_by_code = {
        (c.get("courseCode") or "").strip().upper(): _norm_title(c.get("title"))
        for c in courses
    }

    stats: dict[str, dict] = {}
    seen: set = set()
    for e in events:
        name = (e.get("faculty") or "TBA")
        fac = fac_by_name.get(name)
        if name == "TBA" or not fac:
            continue
        code = (e.get("courseCode") or "").strip()
        day = (e.get("day") or "").strip()
        rng = _event_minutes(e)
        # merged sections appear as several events for one physical class
        key = (name, code, day, e.get("period") or e.get("timeSlot") or e.get("time"))
        if key in seen:
            continue
        seen.add(key)

        s = stats.setdefault(name, {
            "sessions": 0, "rating_sum": 0, "spec_hits": 0,
            "day_evals": 0, "day_hits": 0, "time_evals": 0, "time_hits": 0,
            "courses": set(), "days": set(),
        })
        title = title_by_code.get(code.upper()) or _norm_title(e.get("courseTitle") or e.get("title"))
        rating = _spec_rating_for(fac, code, title)
        s["sessions"] += 1
        s["rating_sum"] += min(rating, 5)
        if rating > 0:
            s["spec_hits"] += 1
        if code:
            s["courses"].add(code)
        if day:
            s["days"].add(day)

        # Preferences count for part-time faculty only; full-time are ignored.
        if _is_part_time_fac(fac):
            pref_days = fac.get("preferredDays") or []
            if pref_days and day:
                s["day_evals"] += 1
                if day in pref_days:
                    s["day_hits"] += 1

            window = _pref_window(fac, day)
            if window and rng:
                s["time_evals"] += 1
                if rng[0] >= window[0] and rng[1] <= window[1]:
                    s["time_hits"] += 1

    rows = []
    for name, s in stats.items():
        fac = fac_by_name[name]
        n = s["sessions"] or 1
        spec_score = s["rating_sum"] / (n * 5) * 100
        day_score  = (s["day_hits"]  / s["day_evals"]  * 100) if s["day_evals"]  else None
        time_score = (s["time_hits"] / s["time_evals"] * 100) if s["time_evals"] else None

        parts = [(spec_score, _SAT_W_SPEC)]
        if day_score  is not None: parts.append((day_score,  _SAT_W_DAY))
        if time_score is not None: parts.append((time_score, _SAT_W_TIME))
        composite = sum(v * w for v, w in parts) / sum(w for _, w in parts)

        rows.append({
            "name":           name,
            "status":         fac.get("status", "full-time"),
            "sessions":       s["sessions"],
            "courses":        len(s["courses"]),
            "teachingDays":   len(s["days"]),
            "satisfaction":   round(composite, 1),
            "band":           _sat_band(composite),
            "specScore":      round(spec_score, 1),
            "specMatchPct":   round(s["spec_hits"] / n * 100, 1),
            "dayScore":       round(day_score, 1)  if day_score  is not None else None,
            "timeScore":      round(time_score, 1) if time_score is not None else None,
            "noSpecSessions": s["sessions"] - s["spec_hits"],
            "offDaySessions": s["day_evals"] - s["day_hits"],
            "offTimeSessions": s["time_evals"] - s["time_hits"],
        })
    rows.sort(key=lambda r: (r["satisfaction"], r["name"]))

    def _avg(vals):
        vals = [v for v in vals if v is not None]
        return round(sum(vals) / len(vals), 1) if vals else None

    tot_sessions = sum(s["sessions"] for s in stats.values())
    tot_spec  = sum(s["spec_hits"] for s in stats.values())
    tot_dev   = sum(s["day_evals"] for s in stats.values())
    tot_dhit  = sum(s["day_hits"] for s in stats.values())
    tot_tev   = sum(s["time_evals"] for s in stats.values())
    tot_thit  = sum(s["time_hits"] for s in stats.values())

    bands = {"great": 0, "good": 0, "fair": 0, "poor": 0}
    for r in rows:
        bands[r["band"]] += 1

    return {
        "rows": rows,
        "summary": {
            "totalFaculty":      len(rows),
            "partTimeFaculty":   sum(1 for r in rows if _is_part_time_fac(fac_by_name[r["name"]])),
            "avgSatisfaction":   _avg([r["satisfaction"] for r in rows]),
            "avgSpec":           _avg([r["specScore"] for r in rows]),
            "avgDay":            _avg([r["dayScore"] for r in rows]),
            "avgTime":           _avg([r["timeScore"] for r in rows]),
            "dayPrefFaculty":    sum(1 for r in rows if r["dayScore"]  is not None),
            "timePrefFaculty":   sum(1 for r in rows if r["timeScore"] is not None),
            "bands":             bands,
            "specMatchPct":      round(tot_spec / tot_sessions * 100, 1) if tot_sessions else None,
            "pctOnPreferredDays": round(tot_dhit / tot_dev * 100, 1) if tot_dev else None,
            "pctInWindow":       round(tot_thit / tot_tev * 100, 1) if tot_tev else None,
        },
    }


# ── Room compliance ───────────────────────────────────────────────────────────

_NO_ROOM = {"", "tba", "online", "virtual", "online/virtual"}


def _pref_rooms(course: dict, session: str) -> list:
    s = (session or "").lower()
    if "lab" in s:
        raw = course.get("preferredRoomLab") or course.get("preferredRoom") or ""
    elif "lec" in s:
        raw = course.get("preferredRoomLec") or course.get("preferredRoom") or ""
    else:
        return []
    if isinstance(raw, list):
        raw = ",".join(str(x) for x in raw)
    return [p.strip() for p in str(raw).split(",") if p.strip()]


def _room_type_map(rooms) -> dict:
    out: dict = {}
    if isinstance(rooms, dict):
        for k, v in rooms.items():
            kind = "lab" if "lab" in str(k).lower() else "lecture"
            for r in (v if isinstance(v, list) else []):
                name = r if isinstance(r, str) else (r.get("name") if isinstance(r, dict) else None)
                if name:
                    out[str(name).strip().lower()] = kind
    return out


def _empty_room_compliance() -> dict:
    return {
        "rows": [], "violations": [], "typeMismatchRows": [], "byRoom": [],
        "summary": {
            "scheduledCourses": 0, "coursesWithPref": 0, "fullyRespected": 0,
            "partial": 0, "broken": 0, "sessionsWithPref": 0,
            "respectedSessions": 0, "violatedSessions": 0, "respectPct": None,
            "causes": {"preferred_busy": 0, "preferred_free": 0, "unplaced": 0, "unknown": 0},
            "typeMismatch": 0,
        },
    }


def _room_compliance_analysis(events: list, courses: list, rooms) -> dict:
    course_idx: dict = {}
    for c in courses:
        code = (c.get("courseCode") or "").strip().upper()
        course_idx[(code, c.get("program"))] = c
        course_idx.setdefault((code, None), c)
    type_map = _room_type_map(rooms)

    # occupancy per (room, day) so a miss can be explained
    occ: dict = defaultdict(list)
    for e in events:
        rl = (e.get("room") or "").strip().lower()
        day = (e.get("day") or "").strip()
        rng = _event_minutes(e)
        if rl not in _NO_ROOM and day and rng:
            occ[(rl, day)].append(rng)

    seen: set = set()
    scheduled: set = set()
    per_course: dict = {}
    violations: list = []
    mismatches: list = []
    causes = {"preferred_busy": 0, "preferred_free": 0, "unplaced": 0, "unknown": 0}
    by_room: dict = {}

    for e in events:
        code = (e.get("courseCode") or "").strip()
        code_u = code.upper()
        prog = e.get("program")
        sess = e.get("session") or ""
        room_raw = (e.get("room") or "").strip()
        room_l = room_raw.lower()
        day = (e.get("day") or "").strip()
        period = e.get("period") or e.get("timeSlot") or e.get("time") or ""

        key = (code_u, prog, str(e.get("year", "")), day, period, room_l, sess)
        if key in seen:                 # merged sections = one physical class
            continue
        seen.add(key)

        scheduled.add((code_u, prog))
        course = course_idx.get((code_u, prog)) or course_idx.get((code_u, None))
        if not course:
            continue

        prefs = _pref_rooms(course, sess)
        placed = room_l not in _NO_ROOM
        pl = [p.lower() for p in prefs]
        ok = bool(prefs) and placed and room_l in pl

        # room-type mismatch (ignore rooms the course explicitly asked for)
        if placed and not ok and "practicum" not in sess.lower():
            rtype = type_map.get(room_l)
            want = "lab" if "lab" in sess.lower() else "lecture"
            if rtype and rtype != want:
                mismatches.append({
                    "courseCode": code, "program": prog, "session": sess,
                    "day": day, "period": period, "room": room_raw, "roomType": rtype,
                })

        if not prefs:
            continue

        pc = per_course.setdefault((code_u, prog), {
            "courseCode": code, "title": course.get("title") or e.get("title") or "",
            "program": prog,
            "preferredLec": course.get("preferredRoomLec") or course.get("preferredRoom") or "",
            "preferredLab": course.get("preferredRoomLab") or course.get("preferredRoom") or "",
            "sessions": 0, "respected": 0, "violated": 0, "rooms": set(),
        })
        pc["sessions"] += 1
        if placed:
            pc["rooms"].add(room_raw)

        for p in prefs:
            br = by_room.setdefault(p, {"room": p, "courses": set(), "wanted": 0, "got": 0})
            br["courses"].add(code_u)
            br["wanted"] += 1
            if room_l == p.lower():
                br["got"] += 1

        if ok:
            pc["respected"] += 1
            continue

        pc["violated"] += 1
        if not placed:
            cause = "unplaced"
        else:
            rng = _event_minutes(e)
            if not rng or not day:
                cause = "unknown"
            else:
                busy = [p for p in pl if any(_slots_overlap(rng, r2) for r2 in occ.get((p, day), []))]
                cause = "preferred_busy" if len(busy) == len(pl) else "preferred_free"
        causes[cause] += 1
        violations.append({
            "courseCode": code, "title": course.get("title") or e.get("title") or "",
            "program": prog, "block": e.get("block"), "session": sess,
            "day": day, "period": period, "preferred": prefs,
            "actual": room_raw or "TBA", "cause": cause,
        })

    rows = []
    for pc in per_course.values():
        status = ("respected" if pc["violated"] == 0
                  else "broken" if pc["respected"] == 0 else "partial")
        rows.append({**pc, "rooms": sorted(pc["rooms"]), "status": status})
    order = {"broken": 0, "partial": 1, "respected": 2}
    rows.sort(key=lambda r: (order[r["status"]], -r["violated"], r["courseCode"]))

    sessions = sum(r["sessions"] for r in rows)
    respected = sum(r["respected"] for r in rows)
    by_room_rows = sorted(
        [{"room": b["room"], "courses": len(b["courses"]), "wanted": b["wanted"], "got": b["got"]}
         for b in by_room.values()],
        key=lambda r: (-r["wanted"], r["room"]),
    )[:8]

    return {
        "rows": rows,
        "violations": violations[:80],
        "typeMismatchRows": mismatches[:20],
        "byRoom": by_room_rows,
        "summary": {
            "scheduledCourses":  len(scheduled),
            "coursesWithPref":   len(rows),
            "fullyRespected":    sum(1 for r in rows if r["status"] == "respected"),
            "partial":           sum(1 for r in rows if r["status"] == "partial"),
            "broken":            sum(1 for r in rows if r["status"] == "broken"),
            "sessionsWithPref":  sessions,
            "respectedSessions": respected,
            "violatedSessions":  sessions - respected,
            "respectPct":        round(respected / sessions * 100, 1) if sessions else None,
            "causes":            causes,
            "typeMismatch":      len(mismatches),
        },
    }


def _build_load_reason(
    name: str,
    assigned: float,
    effective_max: float,
    status: str,
    courses: int,
    overloaded: bool,
) -> str:
    """
    Generate a short, human-readable explanation of a faculty member's load.
    """
    pct = round(assigned / effective_max * 100) if effective_max else 0

    if overloaded:
        excess = round(assigned - effective_max, 1)
        base = f"OVERLOADED by {excess} units ({pct}% of cap). "
        if courses >= 5:
            base += (
                f"Teaching {courses} distinct courses — cap is already at its lowest tier "
                f"(18 units) but assignments still exceed it. Check for extra blocks or merged sections."
            )
        else:
            base += (
                f"Teaching {courses} course(s). "
                "Possible cause: merged sections that were each counted separately, "
                "or late manual assignments bypassing the unit cap."
            )
        return base

    if status.lower() == "part-time":
        if pct >= 90:
            return (
                f"Part-time instructor at {pct}% of the 15-unit cap ({assigned} / 15 units). "
                "Near maximum — avoid adding more sessions."
            )
        return (
            f"Part-time instructor. Assigned {assigned} of 15 allowed units ({pct}%). "
            "Cap is fixed regardless of course count."
        )

    if courses >= 5:
        return (
            f"Teaching {courses} distinct courses — tiered cap is 18 units. "
            f"Currently at {assigned} / 18 units ({pct}%). "
            "High course variety is the primary driver of the reduced cap."
        )
    if courses >= 3:
        return (
            f"Teaching {courses} distinct courses — tiered cap is 21 units. "
            f"Currently at {assigned} / 21 units ({pct}%). "
            "Moderate course spread keeps the cap in the middle tier."
        )
    if pct >= 85:
        return (
            f"Approaching capacity: {assigned} / {effective_max} units ({pct}%). "
            f"Teaching {courses} course(s). Consider this before adding more sessions."
        )
    if pct <= 30:
        return (
            f"Light load: {assigned} / {effective_max} units ({pct}%). "
            f"Teaching {courses} course(s). Has significant headroom available."
        )

    return (
        f"Normal load: {assigned} / {effective_max} units ({pct}%). "
        f"Teaching {courses} distinct course(s)."
    )


def _build_faculty_course_list(sched: dict | None = None) -> dict[str, list[str]]:
    """Return {faculty_name: [courseCode, ...]} from `sched` (defaulting to schedule_dict)."""
    source = sched if sched is not None else schedule_dict
    result: dict[str, set[str]] = defaultdict(set)
    for ev in source.values():
        name = ev.get("faculty", "TBA")
        code = ev.get("courseCode", "")
        if name != "TBA" and code:
            result[name].add(code)
    return {k: sorted(v) for k, v in result.items()}


def _empty_distribution() -> dict:
    return {
        "byProgram":       [],
        "byDay":           [],
        "byType":          [],
        "byYearLevel":     [],
        "roomUtilisation": [],
        "facultyCoverage": {"covered": 0, "tba": 0, "total": 0, "pct": 0},
        "heatmap":         [],
        "tbaCourses":      [],
        "peakDay":         "N/A",
        "peakProgram":     "N/A",
        "totalSessions":   0,
    }


def _build_suggestions(
    faculty_stats:   dict,
    course_stats:    dict,
    room_stats:      dict,
    schedule_health: dict,
    active_faculty:  list,
    courses:         list,
    department:      str = "CCS",
) -> list[dict]:
    """
    Produce a prioritised list of actionable suggestions for the admin.
    """
    tips: list[dict] = []

    # ── System readiness ──────────────────────────────────────────────────────
    if faculty_stats["total"] == 0:
        tips.append({
            "id": "no-faculty", "type": "error", "category": "system", "priority": 1,
            "title": "No faculty loaded",
            "body":  "Upload the faculty specialization matrix before running the scheduler.",
            "action": {"label": "Go to Faculty", "href": "/dashboard/faculty"},
        })

    if course_stats["total"] == 0:
        tips.append({
            "id": "no-courses", "type": "error", "category": "system", "priority": 2,
            "title": "No courses loaded",
            "body":  "Upload the course list so the scheduler can generate a timetable.",
            "action": {"label": "Go to Courses", "href": "/dashboard/courses"},
        })

    if room_stats["total"] == 0:
        tips.append({
            "id": "no-rooms", "type": "error", "category": "system", "priority": 3,
            "title": "No rooms configured",
            "body":  "Add lecture and lab rooms in Settings before running the scheduler.",
            "action": {"label": "Go to Settings", "href": "/dashboard/settings"},
        })

    # ── Faculty gaps ──────────────────────────────────────────────────────────
    if faculty_stats["withoutSpecializations"] > 0 and faculty_stats["total"] > 0:
        n = faculty_stats["withoutSpecializations"]
        tips.append({
            "id": "no-specs", "type": "warning", "category": "faculty", "priority": 10,
            "title": f"{n} faculty member{'s' if n > 1 else ''} without specializations",
            "body":  "Faculty without specializations cannot be auto-assigned. Add their course preferences.",
            "action": {"label": "Manage Faculty", "href": "/dashboard/faculty"},
        })

    if faculty_stats["partTime"] == 0 and faculty_stats["fullTime"] > 0 and course_stats["total"] > 0:
        tips.append({
            "id": "all-fulltime", "type": "info", "category": "faculty", "priority": 30,
            "title": "All faculty are full-time",
            "body":  "Consider adding part-time instructors to handle overflow or specialized courses.",
            "action": {"label": "Add Faculty", "href": "/dashboard/faculty"},
        })

    # ── Room balance ──────────────────────────────────────────────────────────
    if room_stats["lab"] == 0 and course_stats["coursesWithLab"] > 0:
        tips.append({
            "id": "no-lab-rooms", "type": "error", "category": "rooms", "priority": 4,
            "title": "No lab rooms — but lab courses exist",
            "body":  f"{course_stats['coursesWithLab']} courses require a lab room. Add lab rooms in Settings.",
            "action": {"label": "Go to Settings", "href": "/dashboard/settings"},
        })
    elif room_stats["lab"] > 0 and course_stats["coursesWithLab"] > 0:
        settings_time = get_time(department)
        settings_days = get_days(department)
        n_days = len(settings_days) or 6
        start_t = int(settings_time.get("start_time", 7))
        end_t = int(settings_time.get("end_time", 21))
        slots_per_day = max(1, (end_t - start_t) * 2 - 2) # minus ~1h for lunch
        sessions_per_room_day = slots_per_day / 6 # 6 slots = 3 hours per lab session
        
        approx_lab_cap = room_stats["lab"] * (sessions_per_room_day * n_days)
        approx_lab_demand = course_stats["coursesWithLab"] * 2  # ~2 sessions per lab course
        if approx_lab_demand > approx_lab_cap:
            tips.append({
                "id": "lab-capacity", "type": "warning", "category": "rooms", "priority": 15,
                "title": "Lab rooms may be undersupplied",
                "body":  f"{course_stats['coursesWithLab']} lab courses vs {room_stats['lab']} lab rooms. Consider adding more labs.",
                "action": {"label": "Go to Settings", "href": "/dashboard/settings"},
            })

    # ── Course distribution ───────────────────────────────────────────────────
    sem = course_stats.get("bySemester", {})
    sem1 = sem.get("1st Semester", 0)
    sem2 = sem.get("2nd Semester", 0)
    if sem1 > 0 and sem2 > 0:
        major_sem_max = max(sem1, sem2)
        major_sem_min = min(sem1, sem2)
        if major_sem_min / major_sem_max < 0.5:
            low_sem = "1st Semester" if sem1 < sem2 else "2nd Semester"
            tips.append({
                "id": "sem-imbalance", "type": "info", "category": "courses", "priority": 25,
                "title": f"Uneven course count between semesters",
                "body":  f"'{low_sem}' has significantly fewer courses than the other. Review if this is intentional.",
                "action": {"label": "View Courses", "href": "/dashboard/courses"},
            })

    # ── Schedule health ───────────────────────────────────────────────────────
    if schedule_health["hasLiveSchedule"]:
        if schedule_health["conflictCount"] > 0:
            n = schedule_health["conflictCount"]
            tips.append({
                "id": "conflicts", "type": "error", "category": "schedule", "priority": 5,
                "title": f"{n} scheduling conflict{'s' if n > 1 else ''} detected",
                "body":  "Room or faculty double-bookings exist in the loaded schedule. Review and resolve.",
                "action": {"label": "View Schedule", "href": "/dashboard/schedule"},
            })

        if schedule_health["tbaSessions"] > 0:
            n = schedule_health["tbaSessions"]
            tips.append({
                "id": "tba-sessions", "type": "warning", "category": "schedule", "priority": 8,
                "title": f"{n} unassigned session{'s' if n > 1 else ''} (TBA)",
                "body":  "Some courses have no faculty assigned yet. Manually assign or re-run the scheduler.",
                "action": {"label": "View Schedule", "href": "/dashboard/schedule"},
            })

        if schedule_health["overloadedCount"] > 0:
            n    = schedule_health["overloadedCount"]
            names = ", ".join(schedule_health.get("overloadedNames", [])[:3])
            suffix = "…" if n > 3 else ""
            tips.append({
                "id": "overloaded", "type": "error", "category": "faculty", "priority": 6,
                "title": f"{n} faculty member{'s' if n > 1 else ''} over unit cap",
                "body":  f"{names}{suffix} exceed their maximum teaching load. Reassign sessions.",
                "action": {"label": "Check Workload", "href": "/dashboard/analytics"},
            })

        if schedule_health["nearCapCount"] > 0 and schedule_health["overloadedCount"] == 0:
            n = schedule_health["nearCapCount"]
            tips.append({
                "id": "near-cap", "type": "warning", "category": "faculty", "priority": 20,
                "title": f"{n} faculty member{'s' if n > 1 else ''} approaching unit cap",
                "body":  "These instructors are at ≥85% capacity. Avoid adding more sessions to them.",
                "action": {"label": "Check Workload", "href": "/dashboard/analytics"},
            })

        cov = schedule_health["coveragePct"]
        if cov == 100:
            tips.append({
                "id": "full-coverage", "type": "success", "category": "schedule", "priority": 40,
                "title": "All sessions assigned",
                "body":  "Every course has a faculty member assigned. The schedule is ready.",
                "action": {"label": "View Schedule", "href": "/dashboard/schedule"},
            })
        elif cov >= 90:
            tips.append({
                "id": "high-coverage", "type": "info", "category": "schedule", "priority": 35,
                "title": f"{cov}% of sessions assigned",
                "body":  "Almost there — a few sessions remain unassigned. Check the TBA list.",
                "action": {"label": "View Schedule", "href": "/dashboard/schedule"},
            })
    else:
        if faculty_stats["total"] > 0 and course_stats["total"] > 0 and room_stats["total"] > 0:
            tips.append({
                "id": "ready-to-run", "type": "success", "category": "system", "priority": 11,
                "title": "System is ready to schedule",
                "body":  "Faculty, courses, and rooms are all configured. Run the scheduler to generate a timetable.",
                "action": {"label": "Run Scheduler", "href": "/dashboard/scheduler"},
            })

    # ── Specialization coverage check ─────────────────────────────────────────
    coverage_rows  = _compute_specialization_coverage(courses[:200], active_faculty, department=department)
    orphan_courses = [r for r in coverage_rows if r["facultyCount"] == 0]
    if orphan_courses:
        n = len(orphan_courses)
        sample = ", ".join(c["title"] for c in orphan_courses[:3])
        suffix = "…" if n > 3 else ""
        course_list = [{"courseCode": c["courseCode"], "title": c["title"]} for c in orphan_courses]
        minor_prefixes = get_minor_prefixes(department)
        minor_rule_note = (
            f"since the specialization requirement is only a hard rule for {'/'.join(minor_prefixes)} courses"
            if minor_prefixes
            else "since no minor-course prefixes are restricted for this department"
        )
        tips.append({
            "id": "orphan-courses", "type": "warning", "category": "faculty", "priority": 12,
            "title": f"{n} course{'s' if n > 1 else ''} have no faculty with matching specializations",
            "body":  f"{sample}{suffix} — auto-assignment will likely still fill these with the least-loaded available faculty member even without a matching specialization, {minor_rule_note}. Add specializations so the right instructors get matched instead of a fallback pick.",
            "action": {"label": "Update Specializations", "href": "/dashboard/faculty"},
            "courses": course_list,
        })

    tips.sort(key=lambda t: t["priority"])
    return tips[:8]


def _policy_pool(cat: dict, active_days: list, start_t: float, end_t: float,
                 n_rooms: int, dur_slots: int,
                 lunch_start: float = LUNCH_START, lunch_end: float = LUNCH_END) -> dict:
    """How many (day, start time, room) positions a policy category can use."""
    dur_h = max(1, dur_slots) / 2.0
    if cat.get("mode") == "templates":
        usable = [t for t in cat.get("templates", []) if all(d in active_days for d in t["days"])]
        days = sorted({d for t in usable for d in t["days"]}, key=ALL_DAYS.index)
    else:
        days = [d for d in cat.get("allowedDays", []) if d in active_days]

    fixed = bool(cat.get("startTimes"))
    if fixed:
        base = [t for t in cat["startTimes"] if start_t <= t < end_t]
    else:
        base = [start_t + i * 0.5 for i in range(int(round((end_t - start_t) * 2)))]
    base = [t for t in base if t + dur_h <= end_t + 1e-9]

    win = time_window_hours(cat, start_t, end_t)
    if win is not None and cat.get("timeStrength") == "only":
        base = [t for t in base if win[0] <= t < win[1]]

    after = base
    if cat.get("strictLunch"):
        after = [t for t in base if t + dur_h <= lunch_start + 1e-9 or t >= lunch_end - 1e-9]

    if fixed:
        per_day = len(after)
    else:
        per_day, nxt = 0, None
        for t in sorted(after):
            if nxt is None or t >= nxt - 1e-9:
                per_day += 1
                nxt = t + dur_h

    why = None
    if not days:
        why = "none of its allowed days or day templates are active this term"
    elif not base:
        why = "no start time fits inside the operating hours and its time-of-day rule"
    elif not after:
        why = (f"every start time runs into the {_fmt_hour(lunch_start)} \u2013 {_fmt_hour(lunch_end)} "
               f"lunch break and \u201cnever overlap lunch\u201d is on")
    return {
        "days": days, "starts_all": base, "starts": after, "per_day": per_day,
        "positions": len(days) * per_day * max(n_rooms, 1), "why": why,
    }


def _build_diagnostic_recommendations(checks, courses, faculty, lec_rooms, lab_rooms, semester,
                                      lunch_start: float = LUNCH_START, lunch_end: float = LUNCH_END):
    recs = []
    check_map = {c["id"]: c for c in checks}

    if check_map.get("data_completeness", {}).get("status") == "fail":
        recs.append({
            "priority": 1, "type": "blocker",
            "title": "Fix missing data before scheduling",
            "body": "The scheduler needs faculty, courses, and at least one lecture room. Add the missing items first.",
        })

    if check_map.get("lab_rooms_missing", {}).get("status") == "fail":
        recs.append({
            "priority": 2, "type": "blocker",
            "title": "Add lab rooms in Settings",
            "body": "Lab courses are configured but no lab rooms exist. Add at least one lab room or remove the lab unit values from those courses.",
        })

    lec_check = check_map.get("lecture_capacity", {})
    if lec_check.get("status") in ("fail", "warn"):
        metric = lec_check.get("metric", {}) or {}
        util = metric.get("value", 0)
        if util > 95:
            recs.append({
                "priority": 3, "type": "blocker",
                "title": f"Add lecture rooms — current utilization is {util}%",
                "body": f"With {len(lec_rooms)} lecture room(s), there is not enough physical space for all sessions. Add at least {max(1, math.ceil(len(lec_rooms) * (util / 100 - 1) + 1))} more room(s).",
            })
        else:
            recs.append({
                "priority": 5, "type": "suggestion",
                "title": "Consider adding a lecture room as buffer",
                "body": f"Lecture rooms are at {util}% utilization. A single additional room would give the solver more flexibility.",
            })

    lab_check = check_map.get("lab_capacity", {})
    if lab_check.get("status") in ("fail", "warn"):
        metric = lab_check.get("metric", {}) or {}
        util = metric.get("value", 0)
        recs.append({
            "priority": 4 if util > 95 else 6, "type": "blocker" if util > 95 else "suggestion",
            "title": f"Lab rooms at {util}% — {'critically ' if util > 95 else ''}overloaded",
            "body": "Add more lab rooms or reduce the number of lab blocks. Lab sessions require contiguous multi-slot windows which are harder to place.",
        })

    for cid in ("nstp_slots", "gec_slots"):
        chk = check_map.get(cid, {})
        if chk.get("status") in ("fail", "warn"):
            pct = (chk.get("metric") or {}).get("value", 0)
            name = (chk.get("label") or "Slot pool").replace(" slot pool", "")
            dead = chk.get("metric") is None
            recs.append({
                "priority": 3 if dead or pct > 90 else 4,
                "type": "blocker" if dead or pct > 90 else "warning",
                "title": (f"{name} cannot be placed with the current policy" if dead
                          else f"{name} pool at {pct}% \u2014 open up more days or start times"),
                "body": ("Open Settings \u2192 Scheduling policy and allow another day, add a start time, or relax the "
                         "time-of-day / lunch rule for this group. You can also reduce its sections or add lecture rooms."),
            })

    for cid, chk in check_map.items():
        if cid.startswith("strict_lunch_") and chk.get("status") in ("fail", "warn"):
            recs.append({
                "priority": 3 if chk["status"] == "fail" else 5,
                "type": "blocker" if chk["status"] == "fail" else "warning",
                "title": f"{chk['label']}: lunch rule is too strict for the current start times",
                "body": (f"Add start times that finish before {_fmt_hour(lunch_start)} or begin at {_fmt_hour(lunch_end)}, "
                         f"or turn off \u201cnever overlap lunch\u201d for this group in Settings."),
            })
        if cid.startswith("strict_merge_") and chk.get("status") == "warn":
            recs.append({
                "priority": 5, "type": "warning",
                "title": f"{chk['label']}: strict merging may leave courses unscheduled",
                "body": "Merged block pairs need a shared room and time. Add rooms or start times, or switch off \u201cblocks must merge\u201d for this group.",
            })

    if check_map.get("majors_pattern", {}).get("status") in ("fail", "warn"):
        recs.append({
            "priority": 3 if check_map["majors_pattern"]["status"] == "fail" else 5,
            "type": "blocker" if check_map["majors_pattern"]["status"] == "fail" else "warning",
            "title": "Check the day templates for Major courses",
            "body": "Some templates use days that are switched off this term. Turn the day back on or edit the templates in Settings \u2192 Scheduling policy.",
        })

    if check_map.get("faculty_coverage", {}).get("status") == "warn":
        recs.append({
            "priority": 5, "type": "suggestion",
            "title": "Add specializations to improve instructor matching",
            "body": "Major courses with no matching faculty usually still get a fallback instructor (least-loaded available), just a poorly matched one. Add specializations now so the right instructors are picked.",
        })

    cap_check = check_map.get("faculty_capacity", {})
    if cap_check.get("status") in ("fail", "warn"):
        metric = cap_check.get("metric", {}) or {}
        util = metric.get("value", 0)
        recs.append({
            "priority": 4, "type": "blocker" if util > 100 else "warning",
            "title": f"Faculty load at {util}% — {'add faculty or reduce blocks' if util > 100 else 'monitor for overloads'}",
            "body": (
                "Total teaching units exceed faculty capacity. Some sessions will be TBA. "
                "Add more faculty, reduce block counts, or split across semesters."
                if util > 100 else
                "Faculty are near maximum capacity. Expect some members to be near or over their unit cap post-scheduling."
            ),
        })

    if not recs:
        recs.append({
            "priority": 99, "type": "success",
            "title": "Configuration looks solid",
            "body": "All pre-scheduling checks passed. Run the scheduler with confidence. Review the result for any solver-level edge cases.",
        })

    recs.sort(key=lambda r: r["priority"])
    return recs
