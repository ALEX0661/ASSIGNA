from __future__ import annotations

import math
import re
from typing import Any

# ── Cap tables ────────────────────────────────────────────────────────────────
# Full-time regular cap depends on PREP COUNT (unique course titles, not codes).

FULLTIME_TIERS: list[tuple[int, float]] = [
    (5, 18.0),
    (3, 21.0),
    (1, 24.0),
]

PARTTIME_CAP: float = 15.0
PARTTIME_BUFFER: float = 3.0          # part-time hard ceiling = 15 + 3 = 18

# Full-time has NO maximum on excess (units above the regular cap). Excess is
# only allowed outside the regular window, and the assigner keeps it as low as
# possible by scoring. Part-time is a strict 15 + 3 and ignores the window rule.

# Regular working window. A session counts as "outside" only if it is fully
# before REGULAR_START or starts at/after REGULAR_END.
REGULAR_START: float = 8.0
REGULAR_END: float = 17.0


# ── Prep helpers ──────────────────────────────────────────────────────────────

def normalize_title(title: str | None) -> str:
    return re.sub(r"\s+", " ", (title or "").strip().lower())


def prep_key(course_code: str | None, title_map: dict[str, str] | None = None) -> str:
    """
    One prep = one unique course NAME. CS101 and ITE101 that are both
    "Programming 1" give the same key. Falls back to the code when the
    course has no title on file.
    """
    code = (course_code or "").strip().upper()
    title = normalize_title((title_map or {}).get(code, ""))
    return title or code


def build_title_map(department: str = "CCS") -> dict[str, str]:
    """courseCode.upper() -> title, from the live course cache for `department`."""
    try:
        from app.core.firebase import get_courses
        courses = get_courses(department)
    except Exception:
        return {}
    out: dict[str, str] = {}
    for c in courses:
        code = (c.get("courseCode") or "").strip().upper()
        title = (c.get("title") or "").strip()
        if code and title:
            out[code] = title
    return out


# ── Deloading ─────────────────────────────────────────────────────────────────

def deload_total(faculty: dict) -> float:
    """
    Sum of non-teaching units (designation, research, admin work...) saved on
    the faculty record as: deloading = [{"label": "...", "units": 3}, ...]
    """
    total = 0.0
    for d in faculty.get("deloading") or []:
        try:
            total += max(0.0, float((d or {}).get("units", 0) or 0))
        except (TypeError, ValueError):
            continue
    return total


def is_part_time_status(status: str | None) -> bool:
    s = re.sub(r"[^a-z]", "", str(status or "full-time").lower())
    return s.startswith("part") or s == "pt"


# ── Caps ──────────────────────────────────────────────────────────────────────

def compute_effective_max_units(
    status: str,
    distinct_course_count: int,
    *,
    parttime_override: bool = False,
) -> float:
    """Regular cap (before excess). distinct_course_count = prep count."""
    if is_part_time_status(status):
        return PARTTIME_CAP

    for min_courses, cap in FULLTIME_TIERS:
        if distinct_course_count >= min_courses:
            return cap

    return FULLTIME_TIERS[-1][1]


def compute_load_limits(status: str, prep_count: int, deload: float = 0.0) -> dict:
    """
    All the numbers the assigner needs for one faculty.

      regular_cap          cap from prep tier (24 / 21 / 18) or 15 part-time
      max_total            part-time: strict 18. Full-time: math.inf (no maximum)
      teach_regular        teaching units allowed INSIDE the regular window
                           = regular_cap - deload
      teach_max            absolute teaching units allowed = max_total - deload
      excess_outside_only  True for full-time: every unit above the regular
                           cap must be placed outside the regular window.
                           Part-time is not affected by the window rule.
    """
    part_time   = is_part_time_status(status)
    regular_cap = compute_effective_max_units(status, prep_count)
    max_total   = (PARTTIME_CAP + PARTTIME_BUFFER) if part_time else math.inf

    return {
        "regular_cap":         regular_cap,
        "max_total":           max_total,
        "teach_regular":       max(0.0, regular_cap - deload),
        "teach_max":           max(0.0, max_total - deload),
        "excess_outside_only": not part_time,
    }


def compute_session_hours(session: str, raw_units: float) -> float:
    """Units equal teaching hours. No multipliers."""
    return float(raw_units)


# ── Load map (saved schedules) ────────────────────────────────────────────────

def build_faculty_load_map(
    schedule_dict: dict[str, Any],
    title_map: dict[str, str] | None = None,
) -> dict[str, dict]:
    if title_map is None:
        title_map = build_title_map()

    load: dict[str, dict] = {}

    # Merged classes (same faculty, day, room, time, code) are ONE physical
    # session, so their units are counted once. Skipped when room is blank/TBA.
    counted_merge_keys: set[tuple] = set()

    for event_key, event in schedule_dict.items():
        name = event.get("faculty", "TBA")
        if name == "TBA":
            continue

        entry = load.setdefault(name, {
            "assigned_units":   0.0,
            "distinct_courses": set(),   # prep keys (course titles)
        })

        code = event.get("courseCode", "")
        if code:
            entry["distinct_courses"].add(prep_key(code, title_map))

        session   = event.get("session", "")
        raw_units = event.get("units", 0)
        day       = event.get("day", "")
        room      = (event.get("room", "") or "").strip()
        timeslot  = (event.get("timeSlot", "") or event.get("time", "") or "").strip()

        if room and room.upper() != "TBA":
            merge_key = (name, day, room, timeslot, code)
            if merge_key in counted_merge_keys:
                continue
            counted_merge_keys.add(merge_key)

        entry["assigned_units"] += compute_session_hours(session, float(raw_units))

    for entry in load.values():
        entry["course_count"] = len(entry["distinct_courses"])

    return load


def evaluate_workload(
    faculty_list: list[dict],
    schedule_dict: dict[str, Any],
) -> list[dict]:
    load_map = build_faculty_load_map(schedule_dict)

    rows: list[dict] = []
    for f in faculty_list:
        name   = f.get("name", "")
        status = f.get("status", "full-time")

        load       = load_map.get(name, {"assigned_units": 0.0, "course_count": 0})
        teaching   = load["assigned_units"]
        preps      = load["course_count"]
        deload     = deload_total(f)

        limits     = compute_load_limits(status, preps, deload)
        total      = teaching + deload
        excess     = max(0.0, total - limits["regular_cap"])
        overloaded = total > limits["max_total"]

        rows.append({
            "name":              name,
            "status":            status,
            "assigned":          teaching,
            "deload_units":      deload,
            "total_load":        total,
            "distinct_courses":  preps,
            "prep_count":        preps,
            "effective_max":     limits["regular_cap"],
            "max_units":         limits["regular_cap"],
            "max_total":         None if math.isinf(limits["max_total"]) else limits["max_total"],
            "excess_units":      excess,
            "has_excess":        excess > 0,
            "overloaded":        overloaded,
            "parttime_exceeded": is_part_time_status(status) and overloaded,
            "tier_label":        _tier_label(status, preps),
        })

    rows.sort(key=lambda r: (-int(r["overloaded"]), -r["total_load"]))
    return rows


# ── Internal ──────────────────────────────────────────────────────────────────

def _tier_label(status: str, prep_count: int) -> str:
    if is_part_time_status(status):
        return "Part-Time (max 15 units + 3 buffer)"
    if prep_count >= 5:
        return "Full-Time · 5+ preps (regular 18 units)"
    if prep_count >= 3:
        return "Full-Time · 3–4 preps (regular 21 units)"
    if prep_count >= 1:
        return "Full-Time · 1–2 preps (regular 24 units)"
    return "Full-Time · no assignments yet (regular 24 units)"