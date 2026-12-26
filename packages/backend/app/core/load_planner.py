"""
load_planner.py   (app/core/load_planner.py)
────────────────────────────────────────────────────────────────────────────────
Time-free faculty load planning, validation, and CP-SAT suggestion engine.

Supports the optional "Plan loads first" workflow:
  1. Build the list of schedulable course sections for a department + semester.
  2. Summarize each faculty member's units, deloading, prep count, tier cap,
     excess, and required outside-8-to-5 units (and check whether the active
     time grid even has enough hours outside 8–5 to hold them).
  3. Validate a user-edited load plan and surface plain-language warnings.
  4. Suggest optimal faculty assignments (respecting any "locked" rows) via a
     time-free CP-SAT model using the exact same load & specialization rules
     as FacultyAssigner / faculty_cpsat.

Firestore writes ONLY happen through save_plan() / delete_plan(); all planning
and suggestion helpers are pure reads.
"""
from __future__ import annotations

import logging
import math
import os
import re
import time
from collections import defaultdict
from typing import Any

from ortools.sat.python import cp_model

from app.core.departments import effective_dept, is_minor_course
from app.core.faculty_assigner import FULLTIME_INSIDE_EXCESS_ALLOWANCE, FacultyAssigner
from app.core.faculty_cpsat import (
    C_EXCESS,
    C_NONSPEC,
    C_PARTTIME,
    C_PEAK,
    C_PREP,
    C_TBA,
    C_TIER,
    NONSPEC_FALLBACK_BELOW,
    SCALE,
    W_PRIORITY,
    W_SPEC_RATING,
    _UB,
    _q,
)
from app.core.firebase import db, get_courses, get_days, get_time, load_all_caches
from app.core.scheduler_helpers import SchedulingPhase
from app.core.scheduling_policy import DEFAULT_POLICY, classify_course_code, compile_category, get_policy
from app.core.unit_balancing import (
    compute_load_limits,
    deload_total,
    get_workload_config,
    is_part_time_status,
)

logger = logging.getLogger("load_planner")

LOAD_PLANS_COLLECTION = "load_plans"
W_OVER_TARGET_PREPS = 400
W_MERGE_PAIR = 300
C_OUTSIDE_EXCESS = 160   # extra per scaled unit pushed past +6u inside allowance (outside 8-5)
C_HEAVY_EXCESS = 240     # extra per scaled unit past +12u excess (prevents 40u+ piles)
C_PEAK_BAL = 180         # pulls down the highest-loaded instructor when excess is unavoidable
TARGET_PREPS_DEFAULT = 2


def plan_doc_id(department: str, semester: str | None, program: str | None = None) -> str:
    """Firestore document ID for a department + semester (+ optional program) load plan."""
    dept = effective_dept(department)
    sem_raw = (semester or "all").strip() or "all"
    sem_clean = re.sub(r"[^A-Za-z0-9_-]+", "_", sem_raw).strip("_") or "all"
    if program and str(program).strip():
        prog_clean = re.sub(r"[^A-Za-z0-9_-]+", "_", str(program).strip().upper()).strip("_")
        if prog_clean:
            return f"{dept}__{sem_clean}__{prog_clean}"
    return f"{dept}__{sem_clean}"


def normalize_plan_entries(raw_entries: dict | None) -> dict[str, dict]:
    """Normalize `{section_id: {faculty, mode}}`, dropping malformed items."""
    if not isinstance(raw_entries, dict):
        return {}
    out: dict[str, dict] = {}
    for sid, val in raw_entries.items():
        if not isinstance(sid, str) or not sid.strip() or not isinstance(val, dict):
            continue
        fac = str(val.get("faculty") or "").strip()
        mode = str(val.get("mode") or "auto").strip().lower()
        if mode not in ("locked", "suggested", "auto"):
            mode = "auto"
        if not fac or fac.upper() == "TBA":
            continue
        out[sid.strip()] = {"faculty": fac, "mode": mode}
    return out


def get_plan(department: str, semester: str | None, *, program: str | None = None) -> dict | None:
    """Read the saved load plan from Firestore (returns None if missing)."""
    dept = effective_dept(department)
    doc_id = plan_doc_id(dept, semester, program=program)
    snap = db.collection(LOAD_PLANS_COLLECTION).document(doc_id).get()
    if not snap.exists:
        return None
    data = snap.to_dict() or {}
    return {
        "id": doc_id,
        "department": effective_dept(data.get("department"), dept),
        "program": data.get("program") or (str(program).strip().upper() if program else None),
        "semester": data.get("semester", semester or ""),
        "target_preps": int(data.get("target_preps") or TARGET_PREPS_DEFAULT),
        "entries": normalize_plan_entries(data.get("entries")),
        "updated_at": data.get("updated_at"),
        "updated_by": data.get("updated_by"),
    }


def save_plan(
    department: str,
    semester: str | None,
    entries: dict | None,
    target_preps: int = TARGET_PREPS_DEFAULT,
    updated_by: str | None = None,
    *,
    program: str | None = None,
) -> dict:
    """Persist a department + semester (+ optional program) load plan to Firestore."""
    dept = effective_dept(department)
    doc_id = plan_doc_id(dept, semester, program=program)
    target = max(1, min(6, int(target_preps or TARGET_PREPS_DEFAULT)))
    clean_entries = normalize_plan_entries(entries)
    now_ms = int(time.time() * 1000)
    payload = {
        "department": dept,
        "semester": semester or "",
        "target_preps": target,
        "entries": clean_entries,
        "updated_at": now_ms,
        "updated_by": updated_by or "",
    }
    if program and str(program).strip():
        payload["program"] = str(program).strip().upper()
    db.collection(LOAD_PLANS_COLLECTION).document(doc_id).set(payload)
    return {"id": doc_id, **payload}


def delete_plan(department: str, semester: str | None, *, program: str | None = None) -> bool:
    """Delete a saved load plan document if present."""
    doc_id = plan_doc_id(effective_dept(department), semester, program=program)
    ref = db.collection(LOAD_PLANS_COLLECTION).document(doc_id)
    snap = ref.get()
    if not snap.exists:
        return False
    ref.delete()
    return True


def outside_window_capacity(department: str) -> dict[str, float]:
    """Weekly hours in the department schedule grid outside [regularStart, regularEnd)."""
    dept = effective_dept(department)
    time_cfg = get_time(dept) or {}
    days = get_days(dept) or []
    wl = get_workload_config(department=dept)
    reg_start = float(wl["regularStart"])
    reg_end = float(wl["regularEnd"])
    try:
        start_t = float(time_cfg.get("start_time", 7.0))
        end_t = float(time_cfg.get("end_time", 21.0))
    except (TypeError, ValueError):
        start_t, end_t = 7.0, 21.0

    early = max(0.0, min(end_t, reg_start) - start_t)
    late = max(0.0, end_t - max(start_t, reg_end))
    per_day = round(early + late, 2)
    n_days = len(days)
    total_outside = round(per_day * n_days, 2)
    total_grid = round(max(0.0, end_t - start_t) * n_days, 2)
    return {
        "days_count": n_days,
        "start_time": start_t,
        "end_time": end_t,
        "regular_start": reg_start,
        "regular_end": reg_end,
        "daily_outside_hours": per_day,
        "weekly_outside_hours": total_outside,
        "weekly_grid_hours": total_grid,
        "workload": wl,
    }


def _filter_courses_for_semester(courses: list[dict], semester: str | None) -> list[dict]:
    if not semester:
        return list(courses)
    return [c for c in courses if c.get("semester", "1st Semester") == semester]


def _course_phase_name(course: dict, category: str) -> str:
    if category == "NSTP":
        return SchedulingPhase.NSTP.name
    if category == "GEC":
        return SchedulingPhase.GEC_MAT.name
    if category == "PE":
        return SchedulingPhase.PE.name
    yr = int(course.get("yearLevel") or 1)
    if yr >= 4:
        return SchedulingPhase.MAJORS_Y4.name
    if yr == 3:
        return SchedulingPhase.MAJORS_Y3.name
    if yr == 2:
        return SchedulingPhase.MAJORS_Y2.name
    return SchedulingPhase.MAJORS_Y1.name


def _section_hours(course: dict, policy: Optional[dict] = None) -> tuple[float, float, float, bool]:
    """Return (lec_hours, lab_hours, total_hours, is_practicum) matching scheduler.py."""
    from app.core.scheduling_policy import course_contact_hours

    lec_h, lab_h, total_h, is_multi_day = course_contact_hours(course, policy)
    if is_multi_day:
        if total_h <= 0:
            total_h = 6.0
        num_days = 3 if total_h > 18 else 2
        slots_per_day = int(math.ceil((total_h / num_days) / 0.5))
        total_hours = round(num_days * slots_per_day * 0.5, 2)
        return total_hours, 0.0, total_hours, True

    return lec_h, lab_h, total_h, False


def _load_context(department: str, selected_faculty: list[str] | None = None):
    """Build assigner + compiled policy categories + grid info without mutating Firestore."""
    dept = effective_dept(department)
    load_all_caches()

    assigner = FacultyAssigner(department=dept)
    assigner.load_faculty()
    if selected_faculty:
        allowed = {str(n).strip() for n in selected_faculty if str(n).strip()}
        if allowed:
            assigner.faculty_list = [f for f in assigner.faculty_list if f.get("name") in allowed]
    assigner._course_title_map = assigner._build_title_map()

    policy = get_policy(refresh=False, department=dept) or DEFAULT_POLICY
    days = get_days(dept) or ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    time_cfg = get_time(dept) or {"start_time": 7, "end_time": 21}
    start_t = float(time_cfg.get("start_time", 7))
    end_t = float(time_cfg.get("end_time", 21))
    cat_rt = {
        key: compile_category(cat, days, start_t, end_t, 0.5, label=key)
        for key, cat in policy["categories"].items()
    }
    return dept, assigner, policy, cat_rt


def build_sections(
    department: str,
    semester: str | None = None,
    *,
    program: str | None = None,
    _ctx: tuple | None = None,
) -> list[dict]:
    """Return one dict per course block matching HierarchicalScheduler's section set."""
    dept, assigner, policy, cat_rt = _ctx or _load_context(department)
    courses = _filter_courses_for_semester(get_courses(dept), semester)
    if program and str(program).strip():
        prog_target = str(program).strip().upper()
        courses = [c for c in courses if str(c.get("program") or "").strip().upper() == prog_target]

    sections: list[dict] = []
    for c in courses:
        code = str(c.get("courseCode") or "").strip()
        title = str(c.get("title") or "").strip()
        prog = str(c.get("program") or "").strip()
        yr = int(c.get("yearLevel") or 1)
        try:
            num_blocks = max(1, int(c.get("blocks", 1) or 1))
        except (TypeError, ValueError):
            num_blocks = 1

        category = classify_course_code(code, policy)
        rt = cat_rt.get(category, {})
        lec_h, lab_h, total_h, is_prac = _section_hours(c, policy)
        can_merge = (not is_prac) and lec_h > 0 and bool(rt.get("merge")) and num_blocks >= 2
        strict_merge = can_merge and bool(rt.get("strict_merge"))
        minor = is_minor_course(code, department=dept)
        prep = assigner._prep_key(code)
        phase_name = _course_phase_name(c, category)

        block_letters = [chr(ord("A") + b) for b in range(num_blocks)]
        for i, blk in enumerate(block_letters):
            sid = f"{prog}|{code}|{blk}"
            merge_group = None
            merge_partner = None
            if can_merge:
                pair_idx = i - (i % 2)
                if pair_idx + 1 < num_blocks:
                    b1 = block_letters[pair_idx]
                    b2 = block_letters[pair_idx + 1]
                    merge_group = f"{prog}|{code}|{b1}+{b2}"
                    merge_partner = f"{prog}|{code}|{b2 if blk == b1 else b1}"

            spec_holders = [
                f["name"] for f in assigner.faculty_list
                if assigner._has_specialization(f, code)
            ]

            sections.append({
                "id": sid,
                "program": prog,
                "courseCode": code,
                "title": title,
                "yearLevel": yr,
                "block": blk,
                "hours": total_h,
                "lecHours": lec_h,
                "labHours": lab_h,
                "isPracticum": is_practicum_flag(is_prac),
                "isMinor": minor,
                "category": category,
                "phase": phase_name,
                "prep": prep,
                "mergeGroup": merge_group,
                "mergePartner": merge_partner,
                "strictMerge": strict_merge,
                "specialistCount": len(spec_holders),
                "specialists": spec_holders,
            })

    phase_rank = {p.name: p.value for p in SchedulingPhase}
    sections.sort(key=lambda s: (phase_rank.get(s["phase"], 99), s["program"], s["yearLevel"], s["courseCode"], s["block"]))
    return sections


def is_practicum_flag(val: bool) -> bool:
    return bool(val)


def faculty_summary(
    department: str,
    sections: list[dict],
    entries: dict[str, dict] | None,
    *,
    _assigner: FacultyAssigner | None = None,
    target_preps: int = TARGET_PREPS_DEFAULT,
    pre_booked_load: dict[str, dict] | None = None,
) -> list[dict]:
    """Compute per-faculty unit, deload, prep-tier, excess, and outside-capacity metrics.

    Note: conservatively counts each section's full hours even if sections share
    a merge_group, so budget limits never underestimate physical load if a
    merge falls back to unmerged slots.
    When `pre_booked_load` is provided (from earlier approved programs in a
    coordinator queue), prior units and preps are included so caps hold across
    programs.
    """
    dept = effective_dept(department)
    if _assigner is None:
        _assigner = FacultyAssigner(department=dept)
        _assigner.load_faculty()
        _assigner._course_title_map = _assigner._build_title_map()

    cap_info = outside_window_capacity(dept)
    wl = cap_info["workload"]
    out_cap = cap_info["weekly_outside_hours"]
    clean_entries = normalize_plan_entries(entries)
    sec_by_id = {s["id"]: s for s in sections}

    by_fac_secs: dict[str, list[dict]] = defaultdict(list)
    for sid, entry in clean_entries.items():
        sec = sec_by_id.get(sid)
        if sec:
            by_fac_secs[entry["faculty"]].append(sec)

    rows: list[dict] = []
    for f in _assigner.faculty_list:
        name = f["name"]
        status = f.get("status", "full-time")
        part_time = is_part_time_status(status)
        deload = round(deload_total(f), 2)
        my_secs = by_fac_secs.get(name, [])

        pb = (pre_booked_load or {}).get(name) or {}
        prior_units = round(max(0.0, float(pb.get("units", 0.0) or 0.0)), 2)
        prior_preps = sorted({str(p) for p in (pb.get("preps") or []) if p})
        prior_programs = sorted({str(p) for p in (pb.get("programs") or []) if p})

        planned_units = round(sum(s["hours"] for s in my_secs), 2)
        units = round(planned_units + prior_units, 2)
        preps = sorted(set(prior_preps) | {s["prep"] for s in my_secs})
        prep_count = len(preps)

        limits = compute_load_limits(status, prep_count, deload, workload=wl)
        regular_cap = limits["regular_cap"]
        regular_room = round(limits["teach_regular"], 2)
        excess = round(max(0.0, units - regular_room), 2)
        inside_allowance = 0.0 if part_time else float(wl["fullTimeInsideExcess"])
        outside_required = 0.0 if part_time else round(max(0.0, excess - inside_allowance), 2)
        pt_hard_max = round(float(wl["partTimeCap"]) + float(wl["partTimeBuffer"]), 2) if part_time else None
        total_with_deload = round(units + deload, 2)
        over_outside_cap = (not part_time) and (outside_required > out_cap + 1e-6)
        pt_exceeded = part_time and (total_with_deload > pt_hard_max + 1e-6)

        rows.append({
            "name": name,
            "status": status,
            "partTime": part_time,
            "deload": deload,
            "plannedUnits": planned_units,
            "priorUnits": prior_units,
            "priorPreps": prior_preps,
            "priorPrograms": prior_programs,
            "units": units,
            "totalWithDeload": total_with_deload,
            "sectionCount": len(my_secs),
            "prepCount": prep_count,
            "preps": preps,
            "overTargetPreps": prep_count > target_preps,
            "regularCap": regular_cap,
            "regularRoom": regular_room,
            "insideAllowance": inside_allowance,
            "insideBudget": None if part_time else round(regular_room + inside_allowance, 2),
            "excess": excess,
            "outsideRequired": outside_required,
            "outsideCapacity": out_cap,
            "overOutsideCapacity": over_outside_cap,
            "partTimeLimit": pt_hard_max,
            "partTimeExceeded": pt_exceeded,
            "sections": [s["id"] for s in my_secs],
        })

    rows.sort(key=lambda r: (-r["sectionCount"], -r["units"], r["name"]))
    return rows


def validate_plan(
    department: str,
    semester: str | None,
    entries: dict[str, dict] | None,
    *,
    target_preps: int = TARGET_PREPS_DEFAULT,
    program: str | None = None,
    selected_faculty: list[str] | None = None,
    pre_booked_load: dict[str, dict] | None = None,
    _ctx: tuple | None = None,
    _sections: list[dict] | None = None,
) -> dict:
    """Return `{summary, issues, gridCapacity, plannedCount, totalSections}`."""
    dept, assigner, policy, cat_rt = _ctx or _load_context(department, selected_faculty=selected_faculty)
    sections = _sections if _sections is not None else build_sections(
        dept, semester, program=program, _ctx=(dept, assigner, policy, cat_rt)
    )
    clean_entries = normalize_plan_entries(entries)
    sec_by_id = {s["id"]: s for s in sections}
    fac_by_name = {f["name"]: f for f in assigner.faculty_list}

    summary = faculty_summary(
        dept, sections, clean_entries,
        _assigner=assigner, target_preps=target_preps,
        pre_booked_load=pre_booked_load,
    )
    cap_info = outside_window_capacity(dept)
    issues: list[dict] = []

    # 1. Faculty-level rule checks
    for row in summary:
        name = row["name"]
        if row["partTimeExceeded"]:
            issues.append({
                "severity": "error",
                "kind": "part_time_cap",
                "faculty": name,
                "message": (
                    f"{name} is part-time with {row['totalWithDeload']:g} units (including "
                    f"{row['deload']:g} deloading), above the {row['partTimeLimit']:g}-unit hard limit."
                ),
            })
        if row["overOutsideCapacity"]:
            rs_lbl = f"{cap_info['regular_start']:g}"
            re_lbl = f"{cap_info['regular_end']:g}"
            issues.append({
                "severity": "error",
                "kind": "outside_capacity",
                "faculty": name,
                "message": (
                    f"{name} requires {row['outsideRequired']:g} units outside {rs_lbl}–{re_lbl}, which exceeds "
                    f"the {row['outsideCapacity']:g} weekly outside-window hours available."
                ),
            })
        if row["overTargetPreps"]:
            issues.append({
                "severity": "warning",
                "kind": "preps_over_target",
                "faculty": name,
                "message": (
                    f"{name} has {row['prepCount']} distinct courses (target is {target_preps}), "
                    f"which puts their regular cap at {row['regularCap']:g} units."
                ),
            })

    # 2. Section-level & merge checks
    checked_merges: set[str] = set()
    unassigned_count = 0
    for sec in sections:
        sid = sec["id"]
        entry = clean_entries.get(sid)
        if not entry:
            unassigned_count += 1
            continue
        fac_name = entry["faculty"]
        f_obj = fac_by_name.get(fac_name)
        if f_obj is None:
            issues.append({
                "severity": "error",
                "kind": "unknown_faculty",
                "section": sid,
                "faculty": fac_name,
                "message": f"{sec['courseCode']} ({sec['block']}) is assigned to '{fac_name}', who is archived or not in {dept}.",
            })
            continue
        if sec["isMinor"] and not assigner._has_specialization(f_obj, sec["courseCode"]):
            issues.append({
                "severity": "error",
                "kind": "minor_nonspecialist",
                "section": sid,
                "faculty": fac_name,
                "message": f"{sec['courseCode']} ({sec['block']}) is a minor course and requires a specialist ({fac_name} lacks specialization).",
            })
        if sec["strictMerge"] and sec["mergeGroup"] and sec["mergeGroup"] not in checked_merges:
            checked_merges.add(sec["mergeGroup"])
            partner_id = sec.get("mergePartner")
            partner_entry = clean_entries.get(partner_id) if partner_id else None
            if partner_entry and partner_entry["faculty"] != fac_name:
                p_sec = sec_by_id.get(partner_id, {})
                issues.append({
                    "severity": "error",
                    "kind": "strict_merge_split",
                    "section": sid,
                    "faculty": fac_name,
                    "message": (
                        f"{sec['courseCode']} requires blocks {sec['block']} and {p_sec.get('block', '?')} "
                        f"to merge, but they are assigned to different faculty ({fac_name} vs {partner_entry['faculty']})."
                    ),
                })

    major_sections = [s for s in sections if not s["isMinor"]]
    major_planned = sum(1 for s in major_sections if s["id"] in clean_entries)
    minor_unassigned = sum(1 for s in sections if s["isMinor"] and s["id"] not in clean_entries)
    major_unassigned = sum(1 for s in major_sections if s["id"] not in clean_entries)

    if major_unassigned:
        issues.append({
            "severity": "info",
            "kind": "unassigned_sections",
            "message": f"{major_unassigned} major section(s) are currently unassigned and will be filled by the solver.",
        })
    if minor_unassigned:
        issues.append({
            "severity": "info",
            "kind": "minor_unassigned",
            "message": f"{minor_unassigned} minor / other-department section(s) (e.g. GEC, PE, NSTP) have no department specialist and stay TBA.",
        })

    return {
        "summary": summary,
        "issues": issues,
        "gridCapacity": cap_info,
        "plannedCount": sum(1 for s in sections if s["id"] in clean_entries),
        "totalSections": len(sections),
        "majorPlannedCount": major_planned,
        "majorTotalSections": len(major_sections),
        "minorUnassignedCount": minor_unassigned,
    }


def suggest_plan(
    department: str,
    semester: str | None = None,
    entries: dict[str, dict] | None = None,
    *,
    target_preps: int = TARGET_PREPS_DEFAULT,
    time_limit: float = 20.0,
    workers: int | None = None,
    program: str | None = None,
    selected_faculty: list[str] | None = None,
    pre_booked_load: dict[str, dict] | None = None,
) -> dict:
    """Solve a time-free CP-SAT assignment respecting locked rows, caps, preps, and outside capacity."""
    t0 = time.time()
    ctx = _load_context(department, selected_faculty=selected_faculty)
    dept, assigner, policy, cat_rt = ctx
    sections = build_sections(dept, semester, program=program, _ctx=ctx)
    facs = assigner.faculty_list
    clean_entries = normalize_plan_entries(entries)

    if not sections or not facs:
        val = validate_plan(
            dept, semester, clean_entries,
            target_preps=target_preps, pre_booked_load=pre_booked_load,
            _ctx=ctx, _sections=sections,
        )
        return {
            "entries": clean_entries,
            "status": "SKIPPED",
            "seconds": round(time.time() - t0, 2),
            "tbaSections": [s["id"] for s in sections],
            **val,
        }

    if workers is None:
        env_workers = os.getenv("ORTOOLS_WORKERS", "").strip()
        if env_workers.isdigit() and int(env_workers) >= 1:
            workers = min(int(env_workers), 4)
        else:
            workers = max(1, min(os.cpu_count() or 2, 4))

    target = max(1, min(6, int(target_preps or TARGET_PREPS_DEFAULT)))
    cap_info = outside_window_capacity(dept)
    wl = cap_info["workload"]
    out_cap_q = _q(cap_info["weekly_outside_hours"])
    grid_max_q = _q(cap_info["weekly_grid_hours"])
    allow_q = _q(float(wl["fullTimeInsideExcess"]))
    pt_cap = float(wl["partTimeCap"])
    pt_hard_q = _q(pt_cap + float(wl["partTimeBuffer"]))

    fidx = {f["name"]: i for i, f in enumerate(facs)}
    part_flags = [is_part_time_status(f.get("status")) for f in facs]
    tiers = [
        (1, float(wl["fullTimeTier1Cap"])),
        (3, float(wl["fullTimeTier2Cap"])),
        (5, float(wl["fullTimeTier3Cap"])),
    ]

    # Identify locked sections
    locked_fi: dict[int, int] = {}
    elig: list[dict[int, tuple[int, bool, bool]]] = []
    for si, sec in enumerate(sections):
        sid = sec["id"]
        entry = clean_entries.get(sid)
        if entry and entry.get("mode") == "locked" and entry["faculty"] in fidx:
            fi = fidx[entry["faculty"]]
            f = facs[fi]
            spec = assigner._has_specialization(f, sec["courseCode"])
            locked_fi[si] = fi
            elig.append({
                fi: (
                    assigner._spec_rating(f, sec["courseCode"]) if spec else 0,
                    bool(assigner._spec_priority(f, sec["courseCode"])) if spec else False,
                    spec,
                )
            })
            continue

        code = sec["courseCode"]
        d: dict[int, tuple[int, bool, bool]] = {}
        for fi, f in enumerate(facs):
            spec = assigner._has_specialization(f, code)
            if sec["isMinor"] and not spec:
                continue
            rating = assigner._spec_rating(f, code) if spec else 0
            prio = bool(assigner._spec_priority(f, code)) if spec else False
            d[fi] = (rating, prio, spec)

        if not sec["isMinor"]:
            n_spec = sum(1 for v in d.values() if v[2])
            if n_spec >= NONSPEC_FALLBACK_BELOW:
                d = {fi: v for fi, v in d.items() if v[2]}
        elig.append(d)

    m = cp_model.CpModel()
    x: dict[tuple[int, int], cp_model.IntVar] = {}
    tba: dict[int, cp_model.IntVar] = {}
    mine_by_fac: dict[int, list[int]] = defaultdict(list)

    for si in range(len(sections)):
        if not elig[si]:
            continue
        row = []
        for fi in elig[si]:
            var = m.NewBoolVar(f"x_{si}_{fi}")
            x[si, fi] = var
            row.append(var)
            mine_by_fac[fi].append(si)
        tba[si] = m.NewBoolVar(f"tba_{si}")
        m.AddExactlyOne(row + [tba[si]])
        if si in locked_fi:
            m.Add(x[si, locked_fi[si]] == 1)

    # Link merge pairs: strict_merge must share faculty unless locked differently;
    # optional merge gets a preference reward when paired sections share a faculty.
    sec_index_by_id = {s["id"]: idx for idx, s in enumerate(sections)}
    seen_pairs: set[tuple[int, int]] = set()
    merge_terms: list = []
    for si, sec in enumerate(sections):
        pid = sec.get("mergePartner")
        if not pid or pid not in sec_index_by_id:
            continue
        sj = sec_index_by_id[pid]
        pair_key = (min(si, sj), max(si, sj))
        if pair_key in seen_pairs:
            continue
        seen_pairs.add(pair_key)

        both_locked_diff = (si in locked_fi and sj in locked_fi and locked_fi[si] != locked_fi[sj])
        if both_locked_diff:
            continue

        if sec["strictMerge"]:
            if not (elig[si] and elig[sj]):
                continue
            common_facs = set(elig[si].keys()) & set(elig[sj].keys())
            if si in locked_fi and locked_fi[si] not in elig[sj]:
                continue
            if sj in locked_fi and locked_fi[sj] not in elig[si]:
                continue
            for fi in common_facs:
                m.Add(x[si, fi] == x[sj, fi])
            for fi in set(elig[si].keys()) - common_facs:
                if si not in locked_fi:
                    m.Add(x[si, fi] == 0)
            for fi in set(elig[sj].keys()) - common_facs:
                if sj not in locked_fi:
                    m.Add(x[sj, fi] == 0)
        else:
            common_facs = set(elig[si].keys()) & set(elig[sj].keys())
            for fi in common_facs:
                both = m.NewBoolVar(f"mp_{pair_key[0]}_{pair_key[1]}_{fi}")
                m.AddImplication(both, x[si, fi])
                m.AddImplication(both, x[sj, fi])
                merge_terms.append(-W_MERGE_PAIR * both)

    obj_terms: list = []
    peak = m.NewIntVar(0, _UB, "peak")
    obj_terms.append(C_PEAK_BAL * peak)
    obj_terms.extend(merge_terms)

    for fi, mine in mine_by_fac.items():
        f = facs[fi]
        part = part_flags[fi]
        deload_q = _q(deload_total(f))
        pb = (pre_booked_load or {}).get(f["name"]) or {}
        prior_q = _q(float(pb.get("units", 0.0) or 0.0))
        prior_preps_set = {str(p) for p in (pb.get("preps") or []) if p}

        sec_units = [_q(sections[si]["hours"]) for si in mine]
        teach_new = sum(u * x[si, fi] for si, u in zip(mine, sec_units))
        teach = prior_q + teach_new

        locked_here = prior_q + sum(_q(sections[si]["hours"]) for si in mine if locked_fi.get(si) == fi)

        # Distinct preps (unique course titles, including preps already held in approved programs)
        titles: dict[str, list[int]] = defaultdict(list)
        for si in mine:
            titles[sections[si]["prep"]].append(si)
        ys = []
        for title, sis in titles.items():
            if title in prior_preps_set:
                continue
            y = m.NewBoolVar(f"prep_{fi}_{len(ys)}")
            for si in sis:
                m.AddImplication(x[si, fi], y)
            ys.append(y)
            obj_terms.append(C_PREP * y)
        n_preps = len(prior_preps_set) + sum(ys)

        # Penalize exceeding target_preps
        over_target = m.NewIntVar(0, len(prior_preps_set) + len(ys) + 1, f"over_target_{fi}")
        m.Add(over_target >= n_preps - target)
        obj_terms.append(W_OVER_TARGET_PREPS * over_target)

        if part:
            tr = max(0, _q(pt_cap) - deload_q)
            hard_pt = max(pt_hard_q, locked_here + deload_q)
            m.Add(teach + deload_q <= hard_pt)
        else:
            cap_expr = _q(tiers[0][1])
            prev_cap = tiers[0][1]
            big = len(prior_preps_set) + len(ys) + 1
            for min_courses, cap_value in tiers[1:]:
                z = m.NewBoolVar(f"tier_{fi}_{min_courses}")
                m.Add(n_preps <= (min_courses - 1) + big * z)
                cap_expr += _q(cap_value - prev_cap) * z
                obj_terms.append(C_TIER * z)
                prev_cap = cap_value
            tr = m.NewIntVar(0, _UB, f"tr_{fi}")
            m.AddMaxEquality(tr, [cap_expr - deload_q, 0])

            # Required outside-8-5 units = max(0, excess - 6) cannot exceed physical outside hours
            e_tmp = m.NewIntVar(0, _UB, f"e_tmp_{fi}")
            m.Add(e_tmp >= teach - tr)
            out_req = m.NewIntVar(0, _UB, f"out_req_{fi}")
            m.Add(out_req >= e_tmp - allow_q)
            obj_terms.append(C_OUTSIDE_EXCESS * out_req)

            # Stepped penalty past +12u excess (6u inside + 6u outside) so overload spreads evenly
            heavy_over = m.NewIntVar(0, _UB, f"heavy_over_{fi}")
            m.Add(heavy_over >= out_req - allow_q)
            obj_terms.append(C_HEAVY_EXCESS * heavy_over)

            # Locked/prior guard: never prove infeasible just because user locked or prior programs hold over-cap sections
            locked_min_tr = max(0, _q(tiers[-1][1]) - deload_q)
            locked_out_req = max(0, locked_here - locked_min_tr - allow_q)
            if out_cap_q > 0 or locked_out_req == 0:
                m.Add(out_req <= max(out_cap_q, locked_out_req))
            if grid_max_q > 0:
                m.Add(teach <= max(grid_max_q, locked_here))

        e = m.NewIntVar(0, _UB, f"excess_{fi}")
        m.Add(e >= teach - tr)
        obj_terms.append(C_EXCESS * e)
        m.Add(peak >= teach + deload_q)

    for (si, fi), var in x.items():
        rating, prio, spec = elig[si][fi]
        cost = -W_SPEC_RATING * rating - (W_PRIORITY if prio else 0)
        if not spec:
            cost += C_NONSPEC
        if part_flags[fi]:
            cost += C_PARTTIME
        obj_terms.append(cost * var)

    for si, tba_var in tba.items():
        obj_terms.append(C_TBA * tba_var)

    m.Minimize(sum(obj_terms))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = float(time_limit)
    solver.parameters.num_workers = int(workers)
    solver.parameters.random_seed = 7
    status = solver.Solve(m)
    status_name = solver.StatusName(status)

    suggested_entries: dict[str, dict] = {}
    tba_sections: list[str] = []

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        for si, sec in enumerate(sections):
            sid = sec["id"]
            if si in locked_fi:
                suggested_entries[sid] = {"faculty": facs[locked_fi[si]]["name"], "mode": "locked"}
                continue
            chosen = None
            for fi in elig[si]:
                if solver.Value(x[si, fi]):
                    chosen = facs[fi]["name"]
                    break
            if chosen:
                suggested_entries[sid] = {"faculty": chosen, "mode": "suggested"}
            else:
                tba_sections.append(sid)
    else:
        suggested_entries = dict(clean_entries)
        tba_sections = [s["id"] for s in sections if s["id"] not in suggested_entries]

    val = validate_plan(
        dept, semester, suggested_entries,
        target_preps=target, pre_booked_load=pre_booked_load,
        _ctx=ctx, _sections=sections,
    )
    elapsed = round(time.time() - t0, 2)
    logger.info(
        "load_planner.suggest_plan[%s, %s]: %s in %.2fs (%d/%d planned, %d TBA)",
        dept, semester or "all", status_name, elapsed, val["plannedCount"], len(sections), len(tba_sections),
    )
    return {
        "entries": suggested_entries,
        "status": status_name,
        "seconds": elapsed,
        "tbaSections": tba_sections,
        **val,
    }
