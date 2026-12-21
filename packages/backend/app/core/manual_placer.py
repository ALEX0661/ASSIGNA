"""
manual_placer.py
────────────────
Interactive / manual placement assistant for schedule generation.

Lists the scheduling requirements for a term (in phase + priority order) and,
for any requirement, computes conflict-free placement options and ranked
recommendations given the current scheduling policy, room pool, and any
already-locked or pre-booked events.
"""
from __future__ import annotations

from collections import defaultdict
import copy
import math
from typing import Optional

from app.core.departments import DEFAULT_DEPARTMENT
from app.core.scheduler import (
    HierarchicalScheduler,
    MIN_SPLIT_SLOTS,
    MAX_FULL_SLOTS,
    validate_phase_order,
    _parse_time_str,
)
from app.core.scheduling_policy import describe_category, normalize_policy, ALL_DAYS, TIME_OF_DAY, TIME_STRENGTH


def _fmt_time(t: float) -> str:
    h = int(t)
    m = int(round((t - h) * 60))
    if m == 60:
        h += 1
        m = 0
    ampm = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12}:{m:02d} {ampm}"


def _fmt_period(start_t: float, inc_hr: float, offset: int, dur_slots: int) -> str:
    st = start_t + offset * inc_hr
    en = st + dur_slots * inc_hr
    return f"{_fmt_time(st)} - {_fmt_time(en)}"


def _build_scheduler_context(
    semester: Optional[str] = None,
    program: Optional[str] = None,
    selected_rooms: Optional[dict] = None,
    phase_order: Optional[list[str]] = None,
    department: str = DEFAULT_DEPARTMENT,
) -> HierarchicalScheduler:
    """Initialise a HierarchicalScheduler with live courses/rooms/time/days/policy
    without running solve()."""
    s = HierarchicalScheduler(process_id=None, phase_order=phase_order)
    if program:
        s.load_data_for_program(program, selected_rooms, semester_filter=semester, department=department)
    else:
        s.load_data(semester_filter=semester, department=department)
    # Keep deterministic room order for interactive selection
    for k, v in s.rooms.items():
        s.normalized_rooms[k.lower()] = list(v) if isinstance(v, list) else []
    return s


def list_manual_requirements(
    semester: Optional[str] = None,
    program: Optional[str] = None,
    selected_rooms: Optional[dict] = None,
    phase_order: Optional[list[str]] = None,
    pre_booked_events: Optional[list[dict]] = None,
    department: str = DEFAULT_DEPARTMENT,
) -> dict:
    """Return the ordered list of course-block requirements for interactive
    manual placement, plus active days/time/rooms/policy metadata."""
    s = _build_scheduler_context(
        semester=semester,
        program=program,
        selected_rooms=selected_rooms,
        phase_order=phase_order,
        department=department,
    )

    phases = defaultdict(list)
    for phase, course in s.all_courses:
        phases[phase].append(course)

    if phase_order:
        try:
            ordered_phases = validate_phase_order(phase_order)
        except ValueError:
            ordered_phases = sorted(phases.keys(), key=lambda p: p.value)
    else:
        ordered_phases = sorted(phases.keys(), key=lambda p: p.value)

    requirements = []
    for phase in ordered_phases:
        for course in phases.get(phase, []):
            code = course["courseCode"]
            title = course.get("title", code)
            prog = course.get("program", "")
            yr = int(course.get("yearLevel", 1))
            num_blocks = int(course.get("blocks", 1))
            block_letters = [chr(ord("A") + b) for b in range(num_blocks)]

            from app.core.scheduling_policy import course_contact_hours, course_is_online

            lec_h, lab_h, total_hours, is_practicum = course_contact_hours(course, s.policy)
            is_online = course_is_online(course)
            cat_key = "MAJORS" if is_practicum else s.classify(code)
            cat_cfg = s.policy["categories"].get(cat_key, {})
            rt = s.cat_rt(code)
            pol_summary = "Practicum / multi-day block" if is_practicum else describe_category(cat_cfg)

            if is_practicum:
                if total_hours <= 0:
                    total_hours = 6.0
                total_slots = int(math.ceil(total_hours / s.inc_hr))
                for blk in block_letters:
                    requirements.append({
                        "reqId": f"{prog}::{yr}::{code}::{blk}::practicum",
                        "phase": phase.name,
                        "category": "PRACTICUM",
                        "categoryLabel": "Practicum",
                        "policySummary": pol_summary,
                        "courseCode": code,
                        "title": title,
                        "program": prog,
                        "year": yr,
                        "blocks": [blk],
                        "blockLabel": f"Block {blk}",
                        "merged": False,
                        "reqType": "practicum",
                        "sessionLabel": "Practicum",
                        "units": round(total_hours, 1),
                        "totalSlots": total_slots,
                        "preferredRooms": [],
                        "onlineOnly": is_online,
                    })
                continue

            # Lecture requirements
            if lec_h > 0:
                lec_slots = int(round(lec_h / s.inc_hr))
                should_merge = bool(rt.get("merge"))
                pref_lec = [
                    p.strip()
                    for p in (course.get("preferredRoomLec") or course.get("preferredRoom") or "").split(",")
                    if p.strip()
                ]
                i = 0
                while i < num_blocks:
                    blk = block_letters[i]
                    if should_merge and (i + 1) < num_blocks:
                        blk2 = block_letters[i + 1]
                        blks = [blk, blk2]
                        blk_label = f"Blocks {blk} & {blk2} (Merged)"
                        merged = True
                        i += 2
                    else:
                        blks = [blk]
                        blk_label = f"Block {blk}"
                        merged = False
                        i += 1
                    requirements.append({
                        "reqId": f"{prog}::{yr}::{code}::{'+'.join(blks)}::lecture",
                        "phase": phase.name,
                        "category": cat_key,
                        "categoryLabel": cat_cfg.get("label", cat_key),
                        "policySummary": pol_summary,
                        "courseCode": code,
                        "title": title,
                        "program": prog,
                        "year": yr,
                        "blocks": blks,
                        "blockLabel": blk_label,
                        "merged": merged,
                        "reqType": "lecture",
                        "sessionLabel": "Lecture",
                        "units": round(lec_slots * s.inc_hr, 1),
                        "totalSlots": lec_slots,
                        "preferredRooms": pref_lec,
                        "onlineOnly": is_online,
                    })

            # Lab requirements (always per-block)
            if lab_h > 0:
                lab_slots = int(round(lab_h / s.inc_hr))
                pref_lab = [
                    p.strip()
                    for p in (course.get("preferredRoomLab") or course.get("preferredRoom") or "").split(",")
                    if p.strip()
                ]
                lab_cat_cfg = s.policy["categories"].get("MAJORS", cat_cfg)
                for blk in block_letters:
                    requirements.append({
                        "reqId": f"{prog}::{yr}::{code}::{blk}::lab",
                        "phase": phase.name,
                        "category": cat_key,
                        "categoryLabel": cat_cfg.get("label", cat_key),
                        "policySummary": describe_category(
                            cat_cfg if rt.get("mode") == "templates" else lab_cat_cfg
                        ),
                        "courseCode": code,
                        "title": title,
                        "program": prog,
                        "year": yr,
                        "blocks": [blk],
                        "blockLabel": f"Block {blk}",
                        "merged": False,
                        "reqType": "lab",
                        "sessionLabel": "Laboratory",
                        "units": round(lab_slots * s.inc_hr, 1),
                        "totalSlots": lab_slots,
                        "preferredRooms": pref_lab,
                        "onlineOnly": is_online,
                    })

    return {
        "requirements": requirements,
        "days": s.days,
        "time": {"start_time": s.start_t, "end_time": s.end_t, "slots_per_day": s.slots_per_day},
        "rooms": {
            "lecture": s.normalized_rooms.get("lecture", []),
            "lab": s.normalized_rooms.get("lab", []),
        },
        "policy": s.policy,
        "preBookedCount": len(pre_booked_events or []),
    }


def _collect_occupancy(
    s: HierarchicalScheduler,
    events: list[dict],
) -> tuple[dict, dict, dict, dict, dict, list[dict]]:
    """Build occupancy lookups from `events` (pre_booked + locked)."""
    day_indices = {d: i for i, d in enumerate(s.days)}
    section_occ = defaultdict(set)          # (prog, int_yr, blk) -> set[global_slot]
    room_occ = defaultdict(set)             # room_name -> set[global_slot]
    day_req_keys = defaultdict(set)         # (prog, int_yr, blk, day_idx) -> set[(code, sess)]
    nstp_occ = defaultdict(set)             # (prog, int_yr, blk) -> set[global_slot]
    faculty_occ = defaultdict(set)          # faculty_name -> set[global_slot]
    parsed_events = []

    for ev in events or []:
        day_name = ev.get("day", "")
        period = ev.get("period", "")
        if not day_name or not period or day_name not in day_indices:
            continue
        parts = period.split(" - ")
        if len(parts) != 2:
            continue
        sh = _parse_time_str(parts[0])
        eh = _parse_time_str(parts[1])
        slot_start = int(round((sh - s.start_t) / s.inc_hr))
        slot_end = int(round((eh - s.start_t) / s.inc_hr))
        dur = slot_end - slot_start
        if slot_start < 0 or dur <= 0:
            continue
        d_idx = day_indices[day_name]
        g_start = d_idx * s.slots_per_day + slot_start
        slot_range = set(range(g_start, g_start + dur))

        prog = ev.get("program", "")
        try:
            yr = int(ev.get("year") or ev.get("yearLevel") or 1)
        except (TypeError, ValueError):
            yr = 1
        blk = str(ev.get("block") or "A")
        code = ev.get("courseCode") or ev.get("baseCourseCode") or ""
        sess = ev.get("session") or "Lecture"
        room = (ev.get("room") or "").strip()
        fac = (ev.get("faculty") or "").strip()

        sk = (prog, yr, blk)
        section_occ[sk].update(slot_range)
        if room and room.lower() not in ("online", "tba"):
            room_occ[room].update(slot_range)
            day_req_keys[(prog, yr, blk, d_idx)].add((code, sess))
        if fac and fac.upper() != "TBA":
            faculty_occ[fac].update(slot_range)
        if s.classify(code) == "NSTP":
            nstp_occ[sk].update(slot_range)

        parsed_events.append({
            "courseCode": code,
            "title": ev.get("title") or code,
            "program": prog,
            "year": yr,
            "block": blk,
            "session": sess,
            "day": day_name,
            "dayIdx": d_idx,
            "period": period,
            "room": room,
            "faculty": fac or None,
            "startSlot": slot_start,
            "durationSlots": dur,
            "locked": bool(ev.get("_locked", True)),
            "draft": bool(ev.get("_draft", False)),
            "reqId": ev.get("reqId"),
            # "approved" (another program's approved class) or "attempt" (kept from a failed attempt);
            # None for this schedule's own. The modal draws each kind differently.
            "source": ev.get("_source"),
        })

    return section_occ, room_occ, day_req_keys, nstp_occ, faculty_occ, parsed_events


def _candidate_patterns_for_req(
    s: HierarchicalScheduler,
    code: str,
    req_type: str,
    total_slots: int,
    include_custom: bool = False,
) -> list[dict]:
    """Return candidate day-patterns for a requirement.

    Each item has:
      patternId, label, layout ('mirrored'|'full'|'practicum'),
      dayIndices (tuple[int, ...]), partDuration (int),
      fixedOffsets (set[int] | None), policyCompliant (bool), tier (int)
    """
    n_days = len(s.days)
    short = lambda d: s.days[d][:3]
    out = []
    seen = set()

    def add_pat(day_idxs: tuple[int, ...], layout: str, part_dur: int,
                fixed_offs: Optional[set[int]], compliant: bool, tier: int = 0):
        if any(d < 0 or d >= n_days for d in day_idxs):
            return
        key = (day_idxs, layout, part_dur)
        if key in seen:
            return
        seen.add(key)
        hrs = round(part_dur * s.inc_hr, 1)
        if layout == "mirrored" and len(day_idxs) == 2:
            lbl = f"{short(day_idxs[0])} + {short(day_idxs[1])} · Mirrored ({hrs:g}h each)"
        elif len(day_idxs) == 1:
            lbl = f"{s.days[day_idxs[0]]} · Full ({hrs:g}h)"
        else:
            lbl = " + ".join(short(d) for d in day_idxs) + f" ({hrs:g}h/day)"
        out.append({
            "patternId": f"{layout}_{'_'.join(str(d) for d in day_idxs)}_{part_dur}",
            "label": lbl,
            "layout": layout,
            "dayIndices": day_idxs,
            "days": [s.days[d] for d in day_idxs],
            "partDuration": part_dur,
            "fixedOffsets": fixed_offs,
            "policyCompliant": compliant,
            "tier": tier,
        })

    if req_type == "practicum":
        num_p_days = 3 if (total_slots * s.inc_hr) > 18 else 2
        part_dur = int(math.ceil(total_slots / num_p_days))
        for start_d in range(0, max(1, n_days - num_p_days + 1)):
            d_tuple = tuple(range(start_d, min(n_days, start_d + num_p_days)))
            if len(d_tuple) == num_p_days:
                add_pat(d_tuple, "practicum", part_dur, None, True, 0)
        return out

    cat_key = s.classify(code)
    rt = s.cat_rt(code) if (req_type == "lecture" or cat_key in ("GEC", "NSTP", "PE")) else s._cat_rt.get("MAJORS", s.cat_rt(code))
    fixed_offs = set(rt["start_offsets"]) if rt.get("start_offsets") else None

    half = total_slots // 2
    splittable = (total_slots % 2 == 0) and (half >= MIN_SPLIT_SLOTS)

    if rt.get("mode") == "templates" and rt.get("templates"):
        for _tid, (d_tuple, mode) in rt["templates"].items():
            if mode == "same":
                if splittable and len(d_tuple) == 2:
                    add_pat(tuple(d_tuple), "mirrored", half, fixed_offs, True, 0)
            else:
                if total_slots <= MAX_FULL_SLOTS and len(d_tuple) == 1:
                    add_pat(tuple(d_tuple), "full", total_slots, fixed_offs, True, 0)
        # Tier-1 relaxation options (full-day on other active days)
        if rt.get("relax", True) and total_slots <= MAX_FULL_SLOTS:
            for d in range(n_days):
                add_pat((d,), "full", total_slots, None, False, 1)
    else:
        # Flexible mode
        allowed_days = sorted(rt.get("allowed_days") or range(n_days))
        pairs = rt.get("pairs") or []
        if req_type == "lab":
            count, dur = (2, 3) if total_slots == 6 else (2, max(1, total_slots // 2))
        elif cat_key == "PE":
            count, dur = (1, total_slots) if total_slots <= 8 else (2, total_slots // 2)
        else:
            count, dur = (2, total_slots // 2) if (total_slots > 3 and cat_key != "NSTP") else (1, total_slots)

        if count == 2:
            if pairs:
                for a, b in pairs:
                    add_pat((a, b), "mirrored", dur, fixed_offs, True, 0)
            else:
                for i_a, a in enumerate(allowed_days):
                    for b in allowed_days[i_a + 1:]:
                        add_pat((a, b), "mirrored", dur, fixed_offs, True, 0)
        else:
            for d in allowed_days:
                add_pat((d,), "full", dur, fixed_offs, True, 0)

    if include_custom or not out:
        # Add any active single day (full) and any active 2-day pair (mirrored)
        if splittable:
            for a in range(n_days):
                for b in range(a + 1, n_days):
                    add_pat((a, b), "mirrored", half, None, False, 2)
        if total_slots <= MAX_FULL_SLOTS + 4:
            for d in range(n_days):
                add_pat((d,), "full", total_slots, None, False, 2)

    return out


def _apply_policy_override(s: HierarchicalScheduler, override) -> None:
    """Tweak the placement rules for THIS request only (Auto-fill -> Advanced options).

    `override` maps a category key to the settings to change, mirroring Settings ->
    Placement rules:
        { "GEC": { "days": ["Monday", "Tuesday"], "timeOfDay": "morning",
                   "timeStrength": "only", "timeFrom": 13, "timeTo": 18,
                   "anyStart": true, "spread": true, "strictLunch": true,
                   "relax": true },
          "PE":  { "peEdge": "strict" | "flexible" } }
    Only the keys present are applied. The saved policy is never touched: this edits
    the in-memory copy on the scheduler built for this one call, then recompiles it,
    so every later lookup (days, start times, time-of-day window, spread) sees it."""
    if not isinstance(override, dict) or not override:
        return
    pol = copy.deepcopy(s.policy)
    cats = pol["categories"]
    for key, o in override.items():
        c = cats.get(key)
        if c is None or not isinstance(o, dict):
            continue

        days = o.get("days")
        if isinstance(days, list) and days:
            keep = [d for d in ALL_DAYS if d in days]
            if keep:
                c["allowRelaxation"] = False     # "only these days" means only these days
                if c.get("mode") == "templates":
                    kept = [t for t in c.get("templates", []) if all(d in keep for d in t["days"])]
                    if kept:
                        c["templates"] = kept
                    else:   # none of the weekly patterns fit those days: allow the days directly
                        c["mode"] = "flexible"
                        c["allowedDays"] = keep
                        c["dayPairs"] = []
                else:
                    c["allowedDays"] = keep
                    c["dayPairs"] = [p for p in c.get("dayPairs", []) if all(d in keep for d in p)]

        if o.get("timeOfDay") in TIME_OF_DAY:
            c["timeOfDay"] = o["timeOfDay"]
        if o.get("timeStrength") in TIME_STRENGTH:
            c["timeStrength"] = o["timeStrength"]
        for fld in ("timeFrom", "timeTo"):
            if fld in o:
                c[fld] = o[fld]
        if o.get("anyStart"):
            c["startTimes"] = []
        if "spread" in o and o["spread"] is not None:
            c["spreadDays"] = bool(o["spread"])
        # Settings -> "Never let a class overlap lunch". True = strict, False = only a preference.
        # (Block merging is decided when the requirements are listed, so it is not overridable here.)
        if "strictLunch" in o and o["strictLunch"] is not None:
            c["strictLunch"] = bool(o["strictLunch"])
        # Settings -> "Bend the patterns if nothing else fits" (long block on another active
        # day). Applied after "days" so an explicit choice beats the forced False above.
        if "relax" in o and o["relax"] is not None:
            c["allowRelaxation"] = bool(o["relax"])
        # PE only: Settings -> "Place at the start or end of a section's day"
        # (prefer / only / any). "strict" = only, "flexible" = any.
        if key == "PE" and o.get("peEdge") in ("strict", "flexible"):
            c["edgeRule"] = "only" if o["peEdge"] == "strict" else "any"

    s.policy = normalize_policy(pol)
    s._compile_policy()


def recommend_for_requirement(
    req_spec: dict,
    locked_events: Optional[list[dict]] = None,
    semester: Optional[str] = None,
    program: Optional[str] = None,
    selected_rooms: Optional[dict] = None,
    pre_booked_events: Optional[list[dict]] = None,
    include_custom: bool = False,
    department: str = DEFAULT_DEPARTMENT,
    faculty_name: Optional[str] = None,
) -> dict:
    """Compute conflict-free placement options and top recommendations for one
    requirement given all currently locked and pre-booked events."""
    s = _build_scheduler_context(
        semester=semester,
        program=program,
        selected_rooms=selected_rooms,
        department=department,
    )

    # Auto-fill's "Advanced options" travel inside the requirement so the existing
    # request shape does not change. Applies to this call only.
    _apply_policy_override(s, req_spec.get("policyOverride"))

    code = req_spec["courseCode"]
    title = req_spec.get("title") or code
    prog = req_spec["program"]
    yr = int(req_spec.get("year") or 1)
    blocks = list(req_spec.get("blocks") or ["A"])
    req_type = (req_spec.get("reqType") or "lecture").lower()
    total_slots = int(req_spec.get("totalSlots") or 6)
    pref_rooms = [p.strip() for p in (req_spec.get("preferredRooms") or []) if p.strip()]

    # Filter out any previous locked events for THIS exact requirement so
    # re-editing an already-placed requirement in the modal doesn't conflict
    # with itself.
    filtered_locked = []
    for ev in locked_events or []:
        ev_code = ev.get("courseCode") or ev.get("baseCourseCode")
        ev_blk = str(ev.get("block") or "A")
        ev_sess = (ev.get("session") or "Lecture").lower()
        ev_rtype = "lab" if ev_sess.startswith("lab") else ("practicum" if ev_sess.startswith("prac") else "lecture")
        if ev_code == code and ev_blk in blocks and ev_rtype == req_type and ev.get("program") == prog:
            continue
        filtered_locked.append(ev)

    all_prior = list(pre_booked_events or []) + filtered_locked
    section_occ, room_occ, day_req_keys, nstp_occ, faculty_occ, parsed_events = _collect_occupancy(s, all_prior)
    chosen_fac = (faculty_name or "").strip()
    if chosen_fac.upper() == "TBA":
        chosen_fac = ""
    chosen_fac_occ = faculty_occ.get(chosen_fac, set()) if chosen_fac else set()

    # Combined section occupancy across all blocks in this requirement
    sks = [(prog, yr, blk) for blk in blocks]
    combined_sec_occ = set()
    combined_nstp_occ = set()
    for sk in sks:
        combined_sec_occ |= section_occ.get(sk, set())
        combined_nstp_occ |= nstp_occ.get(sk, set())

    # Candidate room pool
    pool_key = "lecture" if req_type == "lecture" else "lab"
    base_rooms = list(s.normalized_rooms.get(pool_key, []))
    if req_spec.get("onlineOnly") or (req_type == "practicum" and semester != "Midyear" and req_spec.get("onlineOnly") is not False):
        rooms_pool = ["online"]
    else:
        # Ensure preferred rooms are included at the front of the pool
        rooms_pool = []
        for pr in pref_rooms:
            if pr not in rooms_pool:
                rooms_pool.append(pr)
        for rm in base_rooms:
            if rm not in rooms_pool:
                rooms_pool.append(rm)
        if not rooms_pool:
            rooms_pool = ["online"]

    # Total room usage for load-balancing tie-breaker
    total_cap = max(1, s.total_inc)
    room_free_ratio = {
        rm: 1.0 - (len(room_occ.get(rm, set())) / total_cap)
        for rm in rooms_pool
    }

    cat_key = "PRACTICUM" if req_type == "practicum" else s.classify(code)
    spd = s.slots_per_day

    # Time-of-day rule (Settings -> Placement rules -> "What time of day?"),
    # as a [lo, hi) range of START offsets. Same lookup the solver uses.
    tod_rt = {}
    if req_type != "practicum":
        tod_rt = (s.cat_rt(code) if (req_type == "lecture" or cat_key in ("GEC", "NSTP", "PE"))
                  else s._cat_rt.get("MAJORS", s.cat_rt(code)))
    # "Spread evenly": how busy each day already is with classes of this category
    # (including what auto-fill pinned a moment ago), so new ones prefer quieter days.
    cat_day_load = defaultdict(int)
    if tod_rt.get("spread"):
        for pe in parsed_events:
            if s.classify(pe["courseCode"]) == cat_key:
                cat_day_load[pe["dayIdx"]] += pe["durationSlots"]
    max_cat_load = max(cat_day_load.values(), default=0)
    # PE: is a start time at the edge of the section's day (right before its first class, right
    # after its last, or the first slot when nothing is booked that day)? Same test the solver
    # scores in _add_pe_preference_terms.
    pe_edge_mode = (
        {"only": "strict", "any": "flexible"}.get(tod_rt.get("edge_rule"))
        if (cat_key == "PE" and req_type != "practicum") else None
    )
    pe_rule_on = cat_key == "PE" and req_type != "practicum" and pe_edge_mode != "flexible"
    pe_day_occ = defaultdict(list)
    if pe_rule_on:
        for g in sorted(combined_sec_occ):
            pe_day_occ[g // spd].append(g % spd)

    def _pe_edge(off, dur, d_idxs):
        for d in d_idxs:
            occ = pe_day_occ.get(d)
            if not occ:
                if off != 0:
                    return False
            elif off != occ[0] - dur and off != occ[-1] + 1:
                return False
        return True

    tod_win = tod_rt.get("time_window")
    tod_strict = bool(tod_rt.get("time_strict")) and tod_win is not None
    tod_name = {"morning": "morning", "afternoon": "afternoon"}.get(tod_rt.get("time_of_day"), "preferred time")
    strict_lunch = bool(tod_rt.get("strict_lunch"))   # Settings: "never overlap lunch"
    patterns_raw = _candidate_patterns_for_req(
        s, code, req_type, total_slots, include_custom=include_custom
    )

    patterns_out = []
    all_patterns_meta = []
    flat_recommendations = []

    for pat in patterns_raw:
        d_idxs = pat["dayIndices"]
        part_dur = pat["partDuration"]
        fixed_offs = pat["fixedOffsets"]

        if fixed_offs is not None and pat["policyCompliant"]:
            candidate_offs = [o for o in sorted(fixed_offs) if o + part_dur <= spd]
            if include_custom:
                extra = [o for o in range(0, spd - part_dur + 1) if o not in fixed_offs]
                candidate_offs.extend(extra)
        else:
            candidate_offs = list(range(0, spd - part_dur + 1))

        if tod_strict and pat["policyCompliant"] and not include_custom:
            candidate_offs = [o for o in candidate_offs if tod_win[0] <= o < tod_win[1]]

        # Strict lunch: like a strict time of day, patterns that follow the policy never
        # offer a time that touches the lunch break. "Custom" placements stay free.
        if strict_lunch and pat["policyCompliant"] and not include_custom:
            candidate_offs = [o for o in candidate_offs
                              if not any((o + k) in s.lunch_slots for k in range(part_dur))]

        # PE "strict": only the start or end of the section's day. Custom placements stay free.
        if pe_edge_mode == "strict" and pat["policyCompliant"] and not include_custom:
            candidate_offs = [o for o in candidate_offs if _pe_edge(o, part_dur, d_idxs)]

        # Metadata for the drag and drop preview: every pattern the UI may snap
        # to, including ones that have no conflict-free time right now.
        all_patterns_meta.append({
            "patternId": pat["patternId"],
            "label": pat["label"],
            "layout": pat["layout"],
            "days": pat["days"],
            "dayIndices": list(d_idxs),
            "durationSlots": part_dur,
            "policyCompliant": pat["policyCompliant"],
            "candidateOffsets": [int(o) for o in candidate_offs],
        })

        times_out = []
        for off in candidate_offs:
            is_fixed_match = (fixed_offs is None) or (off in fixed_offs)
            in_tod = (tod_win is None) or (tod_win[0] <= off < tod_win[1])
            is_compliant = pat["policyCompliant"] and is_fixed_match and (in_tod or not tod_strict)

            # Check section occupancy & selected faculty occupancy on every day in the pattern
            part_ranges = [
                set(range(d * spd + off, d * spd + off + part_dur))
                for d in d_idxs
            ]
            if any(pr & combined_sec_occ for pr in part_ranges):
                continue
            if chosen_fac_occ and any(pr & chosen_fac_occ for pr in part_ranges):
                continue

            # Check which rooms are free across all parts
            free_rooms = []
            for rm in rooms_pool:
                if rm.lower() in ("online", "tba"):
                    free_rooms.append(rm)
                    continue
                occ = room_occ.get(rm, set())
                if any(pr & occ for pr in part_ranges):
                    continue
                free_rooms.append(rm)

            if not free_rooms:
                continue

            # If the course specifies preferredRooms, filter to preferred rooms
            # when at least one preferred room is free at this time (unless custom).
            pref_free = [rm for rm in free_rooms if rm in pref_rooms]
            effective_rooms = pref_free if (pref_free and not include_custom) else free_rooms

            # Evaluate soft quality metrics
            local_slots = set(range(off, off + part_dur))
            no_lunch = not bool(local_slots & s.lunch_slots)

            max_existing_on_day = max(
                len(day_req_keys.get((prog, yr, blk, d), set()))
                for blk in blocks
                for d in d_idxs
            )
            within_daily_limit = (max_existing_on_day + 1) <= s.max_per_day

            # Score calculation
            score = 0.0
            reasons = []
            if is_compliant:
                score += 100.0
                reasons.append(f"Matches policy ({pat['label'].split(' · ')[0]})")
            elif pat["tier"] == 1:
                score += 65.0
                reasons.append("Relaxed full-day template")
            else:
                score += 20.0
                reasons.append("Custom day/time override")

            if tod_win is not None and pat["policyCompliant"]:
                if in_tod:
                    score += 35.0
                    reasons.append(f"Fits {tod_name} preference")
                elif not tod_strict:
                    score -= 25.0
                    reasons.append(f"Outside {tod_name} preference")

            if tod_rt.get("spread") and pat["policyCompliant"] and max_cat_load > 0:
                avg_load = sum(cat_day_load.get(d, 0) for d in d_idxs) / len(d_idxs)
                score += 24.0 * (1.0 - avg_load / max_cat_load)
                if avg_load <= 0.34 * max_cat_load:
                    reasons.append("Balances the week")

            if no_lunch:
                score += 30.0
                reasons.append("Avoids lunch break")
            else:
                score -= 15.0

            if within_daily_limit:
                score += 25.0 + max(0, s.max_per_day - 1 - max_existing_on_day) * 6.0
                if max_existing_on_day == 0:
                    reasons.append("Light day for section")
            else:
                score -= 45.0
                reasons.append(f"Exceeds {s.max_per_day} sessions/day")

            start_hr = s.start_t + off * s.inc_hr
            end_hr = start_hr + part_dur * s.inc_hr

            if cat_key == "PE":
                if pe_rule_on and _pe_edge(off, part_dur, d_idxs):
                    score += 14.0
                    reasons.append("Start or end of the day (PE preference)")
                if any(d in s._weekend_idx for d in d_idxs):
                    score += 18.0
                    reasons.append("Weekend slot (PE preference)")
                # Check NSTP adjacency
                for d in d_idxs:
                    g_s = d * spd + off
                    g_e = g_s + part_dur
                    if (g_s - 1 in combined_nstp_occ) or (g_e in combined_nstp_occ):
                        score += 12.0
                        reasons.append("Adjacent to NSTP")
                        break
            else:
                if 7.5 <= start_hr and end_hr <= 16.5:
                    score += 10.0
                elif end_hr > 19.0:
                    score -= 6.0
                if yr == 3 and req_type == "lab" and all(d <= 3 for d in d_idxs):
                    score += 8.0

            period_str = _fmt_period(s.start_t, s.inc_hr, off, part_dur)

            rooms_scored = []
            for rm in effective_rooms:
                is_pref = rm in pref_rooms
                r_score = score + (22.0 if is_pref else 0.0) + room_free_ratio.get(rm, 0.5) * 4.0
                rooms_scored.append({
                    "name": rm,
                    "preferred": is_pref,
                    "score": round(r_score, 1),
                })
            rooms_scored.sort(key=lambda r: (-r["score"], r["name"]))
            best_room_info = rooms_scored[0]
            best_room = best_room_info["name"]
            best_score = best_room_info["score"]

            rec_reasons = list(reasons)
            if best_room_info["preferred"]:
                rec_reasons.insert(1, f"Preferred room ({best_room})")

            def _make_events(chosen_room: str) -> list[dict]:
                evs = []
                sess_name = (
                    "Lecture" if req_type == "lecture"
                    else ("Practicum" if req_type == "practicum" else "Laboratory")
                )
                part_units = round(part_dur * s.inc_hr, 2)
                for p_idx, d in enumerate(d_idxs):
                    base_id = f"manual-{code}-{''.join(blocks)}-{req_type}-{p_idx + 1}"
                    if len(blocks) == 2:
                        for suffix, blk in (("A", blocks[0]), ("B", blocks[1])):
                            evs.append({
                                "schedule_id": f"{base_id}-{suffix}",
                                "courseCode": code,
                                "baseCourseCode": code,
                                "title": title,
                                "program": prog,
                                "year": yr,
                                "session": sess_name,
                                "reqType": req_type,
                                "block": blk,
                                "day": s.days[d],
                                "period": period_str,
                                "room": chosen_room,
                                "units": part_units,
                                "reqId": req_spec.get("reqId"),
                                "_locked": True,
                            })
                    else:
                        blk = blocks[0]
                        evs.append({
                            "schedule_id": base_id,
                            "courseCode": code,
                            "baseCourseCode": code,
                            "title": title,
                            "program": prog,
                            "year": yr,
                            "session": sess_name,
                            "reqType": req_type,
                            "block": blk,
                            "day": s.days[d],
                            "period": period_str,
                            "room": chosen_room,
                            "units": part_units,
                            "reqId": req_spec.get("reqId"),
                            "_locked": True,
                        })
                return evs

            time_entry = {
                "offset": off,
                "period": period_str,
                "policyCompliant": is_compliant,
                "noLunch": no_lunch,
                "withinDailyLimit": within_daily_limit,
                "rooms": rooms_scored,
                "bestRoom": best_room,
                "bestScore": best_score,
                "reasons": rec_reasons,
                "eventsByRoom": {r["name"]: _make_events(r["name"]) for r in rooms_scored},
            }
            times_out.append(time_entry)

            flat_recommendations.append({
                "recId": f"{pat['patternId']}@{off}@{best_room}",
                "patternId": pat["patternId"],
                "patternLabel": pat["label"],
                "layout": pat["layout"],
                "days": pat["days"],
                "dayIndices": list(d_idxs),
                "offset": off,
                "durationSlots": part_dur,
                "period": period_str,
                "room": best_room,
                "availableRooms": [r["name"] for r in rooms_scored],
                "policyCompliant": is_compliant,
                "tier": pat["tier"],
                "noLunch": no_lunch,
                "withinDailyLimit": within_daily_limit,
                "score": best_score,
                "reasons": rec_reasons,
                "events": _make_events(best_room),
            })

        if times_out:
            patterns_out.append({
                "patternId": pat["patternId"],
                "label": pat["label"],
                "layout": pat["layout"],
                "days": pat["days"],
                "dayIndices": list(d_idxs),
                "durationSlots": part_dur,
                "policyCompliant": pat["policyCompliant"],
                "times": times_out,
            })

    # Sort flat recommendations by score descending, then diversify across patterns
    flat_recommendations.sort(key=lambda r: (-r["score"], r["offset"]))
    top_recs = []
    per_pattern_count = defaultdict(int)
    for rec in flat_recommendations:
        if per_pattern_count[rec["patternId"]] >= 3 and len(top_recs) < 8:
            continue
        top_recs.append(rec)
        per_pattern_count[rec["patternId"]] += 1
        if len(top_recs) >= 8:
            break
    if len(top_recs) < 8:
        seen_ids = {r["recId"] for r in top_recs}
        for rec in flat_recommendations:
            if rec["recId"] not in seen_ids:
                top_recs.append(rec)
                if len(top_recs) >= 8:
                    break

    # Build current section timetable for the live week preview
    section_events = [
        ev for ev in parsed_events
        if ev["program"] == prog and ev["year"] == yr and ev["block"] in blocks
    ]

    # Other sections' classes that hold a real room. The UI draws them as ghost
    # blocks so a room that looks "missing" can be explained (and unpinned).
    room_events = [
        ev for ev in parsed_events
        if ev["room"]
        and ev["room"].lower() not in ("online", "tba")
        and not (ev["program"] == prog and ev["year"] == yr and ev["block"] in blocks)
    ]

    faculty_events = [
        ev for ev in parsed_events
        if chosen_fac and ev.get("faculty") == chosen_fac
    ]

    return {
        "reqId": req_spec.get("reqId"),
        "topRecommendations": top_recs,
        "patterns": patterns_out,
        "allPatterns": all_patterns_meta,
        "sectionSchedule": section_events,
        "roomEvents": room_events,
        "facultySchedule": faculty_events,
        "totalOptions": sum(len(p["times"]) for p in patterns_out),
    }