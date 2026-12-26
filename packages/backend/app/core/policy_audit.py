from __future__ import annotations

from collections import defaultdict
from typing import Optional

from app.core.scheduling_policy import (
    ALL_DAYS,
    get_policy,
    normalize_policy,
    classify_course_code,
    describe_category,
    policy_lunch_window,
    time_window_hours,
)


def _parse_clock_hour(time_str: str) -> Optional[float]:
    if not time_str:
        return None
    parts = time_str.strip().split()
    if len(parts) != 2:
        return None
    try:
        hm, ampm = parts
        h_s, m_s = hm.split(":")
        h, m = int(h_s), int(m_s)
        ap = ampm.upper()
        if ap == "PM" and h != 12:
            h += 12
        elif ap == "AM" and h == 12:
            h = 0
        return h + (m / 60.0)
    except Exception:
        return None


def _parse_period_hours(period: str) -> Optional[tuple[float, float]]:
    if not period or " - " not in str(period):
        return None
    a, b = str(period).split(" - ", 1)
    sh = _parse_clock_hour(a)
    eh = _parse_clock_hour(b)
    if sh is None or eh is None or eh <= sh:
        return None
    return sh, eh


def _fmt_hour(h: float) -> str:
    hr = int(h)
    mm = int(round((h - hr) * 60))
    ap = "AM" if hr < 12 else "PM"
    h12 = hr % 12 or 12
    return f"{h12}:{mm:02d} {ap}"


def _coalesce_contiguous(events: list[dict]) -> tuple[list[tuple[int, dict]], dict[int, list[int]]]:
    """Treat back-to-back sessions of the SAME requirement as ONE physical block.

    A 3-hr class held as 8:30-10:00 + 10:00-11:30 on one day in one room is a
    single "full" block to students, not a two-day split. Auditing raw rows made
    those halves look like `Wed + Wed` and fail the template / paired-day /
    start-time checks even though the placement was valid.

    Returns (rows, src_map):
      rows    -> [(idx, event)] to audit. Untouched events keep their real index;
                 a collapsed run gets a NEGATIVE virtual index and a merged copy
                 of its first event (period/units widened).
      src_map -> virtual idx -> [real indices], so policyNotes still land on
                 every original event.
    Only exactly-adjacent halves merge; a different day/room, a gap or an
    overlap all stay separate.
    """
    groups = defaultdict(list)
    rows: list[tuple[int, dict]] = []
    for idx, ev in enumerate(events or []):
        if ev.get("_isOtherProgram"):
            continue
        rng = _parse_period_hours(str(ev.get("period") or "").strip())
        day = str(ev.get("day") or "").strip()
        if rng is None or not day:
            rows.append((idx, ev))
            continue
        key = (
            str(ev.get("program") or "").strip(),
            str(ev.get("year") or "").strip(),
            str(ev.get("block") or "").strip(),
            (ev.get("courseCode") or ev.get("baseCourseCode") or "").strip().upper(),
            str(ev.get("session") or "Lecture").strip().lower(),
            day,
            str(ev.get("room") or "").strip().lower(),
        )
        groups[key].append((rng[0], rng[1], idx, ev))

    src_map: dict[int, list[int]] = {}
    virtual = 0

    def flush(run):
        nonlocal virtual
        if len(run) == 1:
            rows.append((run[0][2], run[0][3]))
            return
        virtual -= 1
        first = dict(run[0][3])
        first["period"] = f"{_fmt_hour(run[0][0])} - {_fmt_hour(run[-1][1])}"
        try:
            first["units"] = sum(float(r[3].get("units") or 0) for r in run)
        except (TypeError, ValueError):
            pass
        first["manualLocked"] = any(bool(r[3].get("manualLocked")) for r in run)
        src_map[virtual] = [r[2] for r in run]
        rows.append((virtual, first))

    for lst in groups.values():
        lst.sort(key=lambda r: r[0])
        run = [lst[0]]
        for r in lst[1:]:
            if abs(r[0] - run[-1][1]) < 1e-6:
                run.append(r)
            else:
                flush(run)
                run = [r]
        flush(run)

    rows.sort(key=lambda r: (r[0] < 0, abs(r[0])))
    return rows, src_map


def audit_schedule_compliance(
    events: list[dict],
    policy: Optional[dict] = None,
    courses: Optional[list[dict]] = None,
    relaxed_phases: Optional[list[dict]] = None,
    department: str = "CCS",
) -> dict:
    """Inspect a generated or loaded schedule against the active Scheduling Policy
    and course constraints, returning a structured compliance report and annotating
    each event with `policyNotes`.
    """
    pol = normalize_policy(policy or get_policy(department=department))
    lunch_start, lunch_end = policy_lunch_window(pol)
    lunch_label = f"{_fmt_hour(lunch_start)} \u2013 {_fmt_hour(lunch_end)}"
    cats = pol.get("categories", {})
    max_per_day = int(pol.get("maxSessionsPerDay", 2))

    course_by_code = {}
    for c in courses or []:
        code_k = (c.get("courseCode") or "").strip().upper()
        if code_k:
            course_by_code[code_k] = c

    items = []
    notes_by_idx = defaultdict(list)

    audit_rows, src_map = _coalesce_contiguous(events)

    def add_item(ev_indices, item_dict):
        items.append(item_dict)
        real_indices = [r for i in ev_indices for r in src_map.get(i, [i])]
        for idx in real_indices:
            notes_by_idx[idx].append({
                "type": item_dict["type"],
                "severity": item_dict["severity"],
                "title": item_dict["title"],
                "reason": item_dict["reason"],
                "expected": item_dict.get("expected", ""),
                "actual": item_dict.get("actual", ""),
            })

    # 1. Phase-level solver relaxations
    for rp in relaxed_phases or []:
        phase_name = rp.get("phase", "Phase")
        tier = rp.get("tier", 1)
        items.append({
            "type": "phase_relaxed",
            "severity": "warn",
            "title": f"{phase_name} solved at Relaxed Tier {tier}",
            "reason": rp.get("reason") or f"Phase {phase_name} relaxed template constraints to find a valid schedule.",
            "expected": "Tier 0 strict template pattern",
            "actual": f"Tier {tier} relaxed placement",
            "courseCode": phase_name,
            "section": "Phase-wide",
            "day": "—",
            "period": "—",
            "room": "—",
            "schedule_id": None,
            "category": "MAJORS" if "MAJORS" in phase_name else phase_name,
        })

    # Group events by requirement: (program, year, block, courseCode, session)
    req_groups = defaultdict(list)
    # Group events by merge slot: (courseCode, session, day, period, room)
    slot_groups = defaultdict(list)
    # Group physical requirements by section-day: (program, year, block, day)
    section_day_reqs = defaultdict(set)

    for idx, ev in audit_rows:
        code = (ev.get("courseCode") or ev.get("baseCourseCode") or "").strip()
        prog = str(ev.get("program") or "").strip()
        yr = str(ev.get("year") or "").strip()
        blk = str(ev.get("block") or "").strip()
        sess = str(ev.get("session") or "Lecture").strip()
        day = str(ev.get("day") or "").strip()
        period = str(ev.get("period") or "").strip()
        room = str(ev.get("room") or "").strip()

        req_groups[(prog, yr, blk, code, sess)].append((idx, ev))
        if room and room.lower() not in ("online", "tba"):
            slot_groups[(code.upper(), sess.lower(), day, period, room)].append((idx, ev))
            if day:
                section_day_reqs[(prog, yr, blk, day)].add((code, sess))

    # Check each requirement against its category policy
    for (prog, yr, blk, code, sess), group in req_groups.items():
        cat_key = classify_course_code(code, pol)
        evs_in_group = [e for _, e in group]
        is_online_only = (
            sess.lower() == "practicum"
            or (bool(evs_in_group) and all(str(e.get("room") or "").strip().lower() == "online" for e in evs_in_group))
        )
        if is_online_only:
            continue

        # Lab sessions of GEC/PE/MAJORS use MAJORS template/day rules when category is MAJORS
        eff_cat_key = cat_key if (sess.lower() == "lecture" or cat_key in ("GEC", "NSTP", "PE")) else "MAJORS"
        cat_cfg = cats.get(eff_cat_key, cats.get("MAJORS", {}))
        cat_label = cat_cfg.get("label", eff_cat_key)
        sec_label = f"{prog} {yr}-{blk}".strip()
        ev_indices = [i for i, _ in group]
        evs = [e for _, e in group]
        first_ev = evs[0]
        sid = first_ev.get("schedule_id")
        is_manual = any(bool(e.get("manualLocked")) for e in evs)
        manual_suffix = " (Manually pinned)" if is_manual else ""

        mode = cat_cfg.get("mode", "flexible")
        days_used = [str(e.get("day") or "") for e in evs if e.get("day")]
        periods_used = [str(e.get("period") or "") for e in evs if e.get("period")]

        # A. Template vs Flexible Day / Pattern compliance
        if mode == "templates":
            tpls = cat_cfg.get("templates") or []
            if tpls:
                matched_tpl = False
                if len(evs) == 2:
                    d_pair = sorted(days_used, key=lambda d: ALL_DAYS.index(d) if d in ALL_DAYS else 99)
                    same_period = len(set(periods_used)) == 1
                    for t in tpls:
                        if t.get("layout") == "mirrored" and t.get("days") == d_pair and same_period:
                            matched_tpl = True
                            break
                elif len(evs) == 1:
                    d_single = days_used[0] if days_used else ""
                    rng = _parse_period_hours(periods_used[0]) if periods_used else None
                    dur_hrs = (rng[1] - rng[0]) if rng else float(first_ev.get("units") or 0)
                    for t in tpls:
                        if t.get("layout") == "full" and t.get("days") == [d_single]:
                            matched_tpl = True
                            break
                        # Short unsplittable class (< 2 hrs) can sit on a mirrored template day
                        if dur_hrs < 2.0 and d_single in (t.get("days") or []):
                            matched_tpl = True
                            break
                if not matched_tpl:
                    exp_str = describe_category(cat_cfg)
                    act_str = ", ".join(f"{e.get('day', '?')[:3]} {e.get('period', '')}" for e in evs)
                    add_item(ev_indices, {
                        "type": "day_pattern",
                        "severity": "warn",
                        "title": f"{code} ({sec_label}) — Template Pattern Not Followed{manual_suffix}",
                        "reason": f"Placed as [{act_str}], outside configured {cat_label} templates.",
                        "expected": exp_str,
                        "actual": act_str,
                        "courseCode": code,
                        "section": sec_label,
                        "day": first_ev.get("day", ""),
                        "period": first_ev.get("period", ""),
                        "room": first_ev.get("room", ""),
                        "schedule_id": sid,
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })
        else:
            allowed_days = cat_cfg.get("allowedDays") or []
            if allowed_days:
                bad_days = [d for d in days_used if d not in allowed_days]
                if bad_days:
                    exp_str = ", ".join(d[:3] for d in allowed_days)
                    act_str = ", ".join(days_used)
                    add_item(ev_indices, {
                        "type": "day_pattern",
                        "severity": "warn",
                        "title": f"{code} ({sec_label}) — Day Outside Allowed Policy{manual_suffix}",
                        "reason": f"Scheduled on {', '.join(bad_days)}, but {cat_label} policy only allows {exp_str}.",
                        "expected": f"Allowed days: {exp_str}",
                        "actual": act_str,
                        "courseCode": code,
                        "section": sec_label,
                        "day": bad_days[0],
                        "period": first_ev.get("period", ""),
                        "room": first_ev.get("room", ""),
                        "schedule_id": sid,
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })

            day_pairs = cat_cfg.get("dayPairs") or []
            if len(evs) == 2 and day_pairs:
                d_pair = sorted(days_used, key=lambda d: ALL_DAYS.index(d) if d in ALL_DAYS else 99)
                pair_ok = any(p == d_pair for p in day_pairs)
                same_time = len(set(periods_used)) == 1
                if not pair_ok or not same_time:
                    exp_pairs = ", ".join(f"{p[0][:3]}+{p[1][:3]}" for p in day_pairs)
                    act_str = " & ".join(f"{e.get('day', '?')[:3]} ({e.get('period', '')})" for e in evs)
                    why = (
                        f"Days {d_pair[0][:3]}+{d_pair[1][:3]} do not match configured day pairs ({exp_pairs})."
                        if not pair_ok
                        else f"Paired days {d_pair[0][:3]}+{d_pair[1][:3]} have different time slots instead of mirrored times."
                    )
                    add_item(ev_indices, {
                        "type": "day_pattern",
                        "severity": "warn",
                        "title": f"{code} ({sec_label}) — Paired Day Rule Not Followed{manual_suffix}",
                        "reason": why,
                        "expected": f"Paired days ({exp_pairs}) at identical times",
                        "actual": act_str,
                        "courseCode": code,
                        "section": sec_label,
                        "day": first_ev.get("day", ""),
                        "period": first_ev.get("period", ""),
                        "room": first_ev.get("room", ""),
                        "schedule_id": sid,
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })

        # B. Fixed Start Times check
        fixed_starts = cat_cfg.get("startTimes") or []
        if fixed_starts and sess.lower() == "lecture":
            allowed_set = {round(float(x) * 2) / 2 for x in fixed_starts}
            for i_ev, e in group:
                rng = _parse_period_hours(e.get("period", ""))
                if not rng:
                    continue
                sh = round(rng[0] * 2) / 2
                if sh not in allowed_set:
                    exp_times = ", ".join(_fmt_hour(t) for t in fixed_starts[:6]) + ("…" if len(fixed_starts) > 6 else "")
                    add_item([i_ev], {
                        "type": "start_time",
                        "severity": "warn",
                        "title": f"{code} ({sec_label}) — Off-Grid Start Time{manual_suffix}",
                        "reason": f"Starts at {_fmt_hour(sh)} on {e.get('day')}, which is outside {cat_label}'s fixed start times.",
                        "expected": exp_times,
                        "actual": f"{e.get('day', '')[:3]} {e.get('period', '')}",
                        "courseCode": code,
                        "section": sec_label,
                        "day": e.get("day", ""),
                        "period": e.get("period", ""),
                        "room": e.get("room", ""),
                        "schedule_id": e.get("schedule_id"),
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })

        # B2. Time-of-day check (morning / afternoon / custom window)
        twin = time_window_hours(cat_cfg)
        if twin is not None:
            strict_t = cat_cfg.get("timeStrength") == "only"
            nm = {"morning": "morning", "afternoon": "afternoon", "custom": "chosen time window"}[cat_cfg["timeOfDay"]]
            for i_ev, e in group:
                rng = _parse_period_hours(e.get("period", ""))
                if not rng:
                    continue
                if not (twin[0] <= rng[0] < twin[1]):
                    add_item([i_ev], {
                        "type": "time_of_day",
                        "severity": "warn" if strict_t else "info",
                        "title": f"{code} ({sec_label}) \u2014 Outside {nm.title()} Preference{manual_suffix}",
                        "reason": f"Starts at {_fmt_hour(rng[0])} on {e.get('day')}, but {cat_label} is set to {'only use' if strict_t else 'prefer'} the {nm} ({_fmt_hour(twin[0])} to {_fmt_hour(twin[1])} starts).",
                        "expected": f"Start between {_fmt_hour(twin[0])} and {_fmt_hour(twin[1])}",
                        "actual": f"{e.get('day', '')[:3]} {e.get('period', '')}",
                        "courseCode": code,
                        "section": sec_label,
                        "day": e.get("day", ""),
                        "period": e.get("period", ""),
                        "room": e.get("room", ""),
                        "schedule_id": e.get("schedule_id"),
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })

        # C. Block Merging check (for Lecture sessions when mergeBlocks is True)
        if cat_cfg.get("mergeBlocks") and sess.lower() == "lecture":
            c_meta = course_by_code.get(code.upper(), {})
            num_blocks = int(c_meta.get("blocks", 1) or 1)
            # Check if first_ev shares its slot with another block of the same course
            slot_key = (
                code.upper(),
                sess.lower(),
                str(first_ev.get("day") or ""),
                str(first_ev.get("period") or ""),
                str(first_ev.get("room") or ""),
            )
            partners = [
                other_e for _, other_e in slot_groups.get(slot_key, [])
                if str(other_e.get("block") or "") != blk
            ]
            if not partners and num_blocks >= 2:
                blk_idx = ord(blk.upper()[0]) - ord("A") if blk else 0
                is_odd_last = (num_blocks % 2 == 1) and (blk_idx == num_blocks - 1)
                partner_letter = chr(ord("A") + (blk_idx + 1 if blk_idx % 2 == 0 else blk_idx - 1))
                if not is_odd_last:
                    add_item(ev_indices, {
                        "type": "unmerged_block",
                        "severity": "warn",
                        "title": f"{code} ({sec_label}) — Block Not Merged with Block {partner_letter}{manual_suffix}",
                        "strict": bool(cat_cfg.get("strictMerge")),
                        "reason": (f"{cat_label} policy merges block pairs (A+B, C+D), but Block {blk} is scheduled separately from Block {partner_letter}."
                                   + (" \u201cBlocks must merge\u201d is turned on, so this should only happen through a manual placement."
                                      if cat_cfg.get("strictMerge") else "")),
                        "expected": f"Merged lecture with Block {partner_letter} (shared room & time)",
                        "actual": f"Solo lecture in {first_ev.get('room', 'TBA')}",
                        "courseCode": code,
                        "section": sec_label,
                        "day": first_ev.get("day", ""),
                        "period": first_ev.get("period", ""),
                        "room": first_ev.get("room", ""),
                        "schedule_id": sid,
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })

        # D. Preferred Room & Lunch Overlap & Unassigned Faculty (per event)
        c_meta = course_by_code.get(code.upper(), {})
        if sess.lower() == "lecture":
            pref_raw = (c_meta.get("preferredRoomLec") or c_meta.get("preferredRoom") or "").strip()
        else:
            pref_raw = (c_meta.get("preferredRoomLab") or c_meta.get("preferredRoom") or "").strip()
        pref_rooms = [p.strip() for p in pref_raw.split(",") if p.strip()] if pref_raw else []

        for i_ev, e in group:
            rm = str(e.get("room") or "").strip()
            if pref_rooms and rm and rm.lower() not in ("online", "tba") and rm not in pref_rooms:
                add_item([i_ev], {
                    "type": "preferred_room",
                    "severity": "warn",
                    "title": f"{code} ({sec_label}) — Preferred Room Not Used",
                    "reason": f"Assigned to {rm}, but course preferred room is {', '.join(pref_rooms)}.",
                    "expected": f"Room: {', '.join(pref_rooms)}",
                    "actual": f"Room: {rm}",
                    "courseCode": code,
                    "section": sec_label,
                    "day": e.get("day", ""),
                    "period": e.get("period", ""),
                    "room": rm,
                    "schedule_id": e.get("schedule_id"),
                    "category": eff_cat_key,
                    "manualLocked": is_manual,
                })

            rng = _parse_period_hours(e.get("period", ""))
            if rng:
                # Configurable lunch break window (default 11:30 AM – 12:30 PM)
                if rng[0] < lunch_end and rng[1] > lunch_start:
                    strict_lunch = bool(cat_cfg.get("strictLunch"))
                    add_item([i_ev], {
                        "type": "lunch_overlap",
                        "severity": "warn" if strict_lunch else "info",
                        "strict": strict_lunch,
                        "title": f"{code} ({sec_label}) — Overlaps Lunch Window",
                        "reason": (f"Scheduled {e.get('period')} on {e.get('day')}, crossing the {lunch_label} midday break."
                                   + (f" {cat_label} has \u201cnever overlap lunch\u201d turned on, so this should only happen through a manual placement."
                                      if strict_lunch else "")),
                        "expected": f"Avoid {lunch_label} lunch window",
                        "actual": f"{e.get('day', '')[:3]} {e.get('period', '')}",
                        "courseCode": code,
                        "section": sec_label,
                        "day": e.get("day", ""),
                        "period": e.get("period", ""),
                        "room": rm,
                        "schedule_id": e.get("schedule_id"),
                        "category": eff_cat_key,
                        "manualLocked": is_manual,
                    })

            fac = str(e.get("faculty") or "TBA").strip()
            if cat_key == "MAJORS" and (not fac or fac.upper() == "TBA"):
                add_item([i_ev], {
                    "type": "unassigned_faculty",
                    "severity": "warn",
                    "title": f"{code} ({sec_label}) — Faculty Unassigned (TBA)",
                    "reason": "No qualified faculty member had an open conflict-free slot within load limits.",
                    "expected": "Assigned qualified instructor",
                    "actual": "TBA (Unassigned)",
                    "courseCode": code,
                    "section": sec_label,
                    "day": e.get("day", ""),
                    "period": e.get("period", ""),
                    "room": rm,
                    "schedule_id": e.get("schedule_id"),
                    "category": eff_cat_key,
                    "manualLocked": is_manual,
                })

    # Attach policyNotes to events in-place
    for idx, ev in enumerate(events or []):
        if idx in notes_by_idx:
            ev["policyNotes"] = notes_by_idx[idx]
        else:
            ev.pop("policyNotes", None)

    counts_by_type = defaultdict(int)
    for it in items:
        counts_by_type[it["type"]] += 1

    warn_count = sum(1 for it in items if it.get("severity") == "warn")
    info_count = sum(1 for it in items if it.get("severity") != "warn")

    return {
        "compliant": len(items) == 0,
        "totalEvents": len(events or []),
        "deviationCount": len(items),
        "warnCount": warn_count,
        "infoCount": info_count,
        "countsByType": dict(counts_by_type),
        "relaxedPhases": list(relaxed_phases or []),
        "items": items,
    }
