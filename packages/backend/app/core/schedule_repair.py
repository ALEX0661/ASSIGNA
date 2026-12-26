"""
schedule_repair.py   (put in app/core/ next to scheduler.py)
────────────────────────────────────────────────────────────────────────────────
Section repair loop.

After faculty assignment, some sections can still be TBA even though qualified
faculty exist: the timetable put them at hours when every qualified person is
busy (or already at their limit for that part of the day). Faculty are decided
AFTER times, so nothing could fix that. This module fixes it by moving the
section, not the faculty:

  1. take one stuck section (TBA with at least one qualified specialist, or one
     that only got a faculty by going past the inside-8-to-5 allowance)
  2. free its slots, then re-place ONLY that section through the scheduler's own
     builders (HierarchicalScheduler.solve_single_section), so mirrored-day
     templates, room consistency, daily limits and section / room no-overlap
     are enforced exactly as in the main solve
  3. add constraints that tie the new times to ONE candidate faculty: no overlap
     with their classes or pre-booked slots, part-time days / hours, and the
     inside-window budget (full-time overload may only go outside 8-5)
  4. re-verify the result with the assigner's own rules (_fits_load, preferences,
     overlap) and only then commit it. Any failure restores everything exactly.

Nothing else in the schedule moves. Minor courses (GEC / PE / NSTP), practicum
and merged sections are never touched.
"""

from __future__ import annotations

import logging
import math
import re
import time
from collections import defaultdict
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from app.core.departments import is_minor_course
from app.core.scheduling_policy import course_is_online
from app.core.unit_balancing import get_workload_config

logger = logging.getLogger("schedule_repair")

REPAIR_TIME_BUDGET   = 40.0   # seconds for the whole repair pass
REPAIR_SOLVE_SECONDS = 4.0    # per candidate solve (each model is a single section, so this is generous)
MAX_CANDIDATES       = 8      # faculty tried per section
REPAIR_OVERLOADED    = True   # also re-place sections that only fit by going past the inside allowance
SCALE = 10                    # units -> integer tenths

_MERGED_ID = re.compile(r"^\d+-[A-Z]$")


@dataclass
class RepairReport:
    tried: int = 0
    fixed_tba: int = 0
    fixed_overload: int = 0
    failed: list[dict] = field(default_factory=list)
    skipped: int = 0
    stale_cleared: int = 0
    seconds: float = 0.0

    def summary(self) -> str:
        return (f"{self.fixed_tba} TBA + {self.fixed_overload} overloaded section(s) fixed of "
                f"{self.tried} tried, {len(self.failed)} unresolved, {self.skipped} skipped, "
                f"{self.stale_cleared} stale warning(s) cleared, "
                f"{self.seconds:.1f}s")


# ── small helpers ─────────────────────────────────────────────────────────────

def _repairable_course(course: dict | None, department: str | None = None) -> bool:
    if not course or course_is_online(course):
        return False
    code = str(course.get("courseCode", "")).upper()
    if is_minor_course(code, department=department):
        return False
    return True


def _free_section(scheduler, evs: list[dict]) -> None:
    """Exact inverse of HierarchicalScheduler.update_occupancy_from_schedule()."""
    for e in evs:
        sk = (e["program"], e["year"], e["block"])
        slots = set(range(e["_start_slot"], e["_start_slot"] + e["_duration"]))
        scheduler.section_occupied[sk].difference_update(slots)
        if e.get("_room_type") and e.get("_room_idx", -1) != -1:
            scheduler.occupied_slots[(e["_room_type"], e["_room_idx"])].difference_update(slots)


def _rank_candidates(assigner, code: str, units: float):
    """Qualified faculty who could legally take this section's units, best first.

    Yields (faculty, room_inside) where room_inside is how many INSIDE-window
    units a full-time faculty can still take (None for part-time: no window rule).
    """
    wl = getattr(assigner, "_workload", None) or get_workload_config(department=assigner.department)
    inside_allow = float(wl["fullTimeInsideExcess"])
    eps = 1e-6
    prep = assigner._prep_key(code)
    ranked = []
    for f in assigner.faculty_list:
        if not assigner._has_specialization(f, code):
            continue
        name = f["name"]
        limits, inside_now, total_now = assigner._load_state(f, code, [])
        if total_now + units > limits["teach_max"] + eps:
            continue                                   # part-time hard cap (full-time has none)
        if limits["excess_outside_only"]:
            room_inside = limits["teach_regular"] + inside_allow - inside_now
            if room_inside < -eps:
                continue                               # already past the inside allowance
        else:
            room_inside = None
        has_prep = prep in assigner._faculty_preps[name]
        key = (0 if has_prep else 1,
               -(room_inside if room_inside is not None else 99.0),
               -assigner._spec_rating(f, code))
        ranked.append((key, f, room_inside))
    ranked.sort(key=lambda r: r[0])
    return [(f, room) for _k, f, room in ranked[:MAX_CANDIDATES]]


def add_faculty_time_constraints(
    model,
    sessions,
    scheduler,
    assigner,
    f: dict,
    room_inside: float | None,
    busy: list[tuple[int, int]],
    *,
    minimize: bool = False,
    out_penalty_terms: list | None = None,
    out_penalty: int = 5,
    tag_prefix: str = "fac",
) -> None:
    """Tie CP-SAT `sessions` to faculty `f`: busy exclusions, part-time window,
    and full-time inside-8-to-5 unit budget (exact)."""
    if not sessions:
        return
    spd = scheduler.slots_per_day
    total = scheduler.total_inc
    sh, inc = assigner._start_hour, assigner._slot_inc
    part_time = assigner._is_part_time(f)
    eps = 1e-6

    wl = getattr(assigner, "_workload", None) or get_workload_config(department=assigner.department)
    reg_start = float(wl["regularStart"])
    reg_end = float(wl["regularEnd"])

    def outside(st: int, dur: int) -> bool:
        start = sh + (st % spd) * inc
        end = start + dur * inc
        return end <= reg_start + eps or start >= reg_end - eps

    # Deduplicate merged sessions sharing the same start IntVar
    uniq_sessions = []
    seen_starts = set()
    for sess in sessions:
        sid_key = id(sess["start"])
        if sid_key not in seen_starts:
            seen_starts.add(sid_key)
            uniq_sessions.append(sess)

    in_terms, out_flags = [], []
    for k, sess in enumerate(uniq_sessions):
        dur = sess["duration"]
        allowed = []
        for st in range(total):
            if st % spd + dur > spd:
                continue
            if assigner._overlaps(busy, st, st + dur):
                continue
            if part_time and not assigner._respects_preferences(
                    f, [{"day": scheduler.days[st // spd], "_start_slot": st, "_duration": dur}]):
                continue
            allowed.append(st)
        if not allowed:
            model.Add(sess["start"] == -1)                  # no time works for this faculty
            return
        if busy or part_time:
            model.AddLinearExpressionInDomain(sess["start"], cp_model.Domain.FromValues(allowed))

        if room_inside is None:
            continue
        outs = [st for st in allowed if outside(st, dur)]
        ins = [st for st in allowed if not outside(st, dur)]
        flag = model.NewBoolVar(f"{tag_prefix}_out_{k}")
        if outs:
            model.AddLinearExpressionInDomain(
                sess["start"], cp_model.Domain.FromValues(outs)).OnlyEnforceIf(flag)
        else:
            model.Add(flag == 0)
        if ins:
            model.AddLinearExpressionInDomain(
                sess["start"], cp_model.Domain.FromValues(ins)).OnlyEnforceIf(flag.Not())
        else:
            model.Add(flag == 1)
        units = int(round(dur * inc * SCALE))
        in_terms.append(units - units * flag)
        out_flags.append(flag)

    if room_inside is not None and in_terms:
        model.Add(sum(in_terms) <= int(math.floor((room_inside + 1e-4) * SCALE)))
        if minimize and out_flags:
            model.Minimize(sum(out_flags))
        elif out_penalty_terms is not None and out_flags and out_penalty:
            for fl in out_flags:
                out_penalty_terms.append(-int(out_penalty) * fl)


def _make_hook(scheduler, assigner, f: dict, room_inside: float | None):
    """Constraints that tie the section's new times to faculty `f`."""
    busy = list(assigner._faculty_slots.get(f["name"], []))

    def hook(model, sessions):
        add_faculty_time_constraints(
            model, sessions, scheduler, assigner, f, room_inside, busy,
            minimize=True, tag_prefix="rep",
        )

    return hook


def _verify(assigner, f: dict, code: str, new_events: list[dict]) -> bool:
    """Final gate: the assigner's own rules, applied to the real merged events."""
    name = f["name"]
    if not assigner._respects_preferences(f, new_events):
        return False
    busy = assigner._faculty_slots.get(name, [])
    for (s, d) in assigner._unique_slots(new_events):
        if assigner._overlaps(busy, s, s + d):
            return False
    return assigner._fits_load(f, code, new_events)


def _still_overloaded(assigner, sec_events: list[dict]) -> bool:
    """True while the section's faculty is still past the inside-8-to-5 allowance."""
    from app.core.faculty_assigner import FULLTIME_INSIDE_EXCESS_ALLOWANCE
    name = sec_events[0].get("faculty")
    f = next((x for x in assigner.faculty_list if x["name"] == name), None)
    if f is None:
        return False
    _excess, inside_over = assigner._load_penalty(f)
    return inside_over > FULLTIME_INSIDE_EXCESS_ALLOWANCE + 1e-6


def _replace_events(events: list[dict], old: list[dict], new: list[dict]) -> None:
    old_ids = {id(e) for e in old}
    pos = min(i for i, e in enumerate(events) if id(e) in old_ids)
    events[:] = [e for e in events if id(e) not in old_ids]
    events[pos:pos] = new


# ── main entry ────────────────────────────────────────────────────────────────

def repair_unassigned(
    scheduler,
    assigner,
    events: list[dict],
    *,
    time_budget: float = REPAIR_TIME_BUDGET,
    per_solve: float = REPAIR_SOLVE_SECONDS,
    repair_overloaded: bool = REPAIR_OVERLOADED,
) -> RepairReport:
    """
    Repair stuck sections in place. `events` is the list returned by
    FacultyAssigner.assign() (it still carries _start_slot / _duration /
    _room_type / _room_idx); it is modified in place. Call it BEFORE those
    internal keys are stripped.
    """
    t0 = time.time()
    deadline = t0 + time_budget
    report = RepairReport()

    courses = {}
    for _phase, c in scheduler.all_courses:
        courses[(str(c.get("courseCode")), str(c.get("program")), str(c.get("yearLevel")))] = c

    # Sections = (program, year, code, block)
    sections: dict[tuple, list[dict]] = defaultdict(list)
    for e in events:
        sections[(e.get("program"), e.get("year"), e.get("courseCode"), e.get("block"))].append(e)

    tba_targets, over_targets = [], []
    for key, evs in sections.items():
        prog, year, code, blk = key
        course = courses.get((str(code), str(prog), str(year)))
        if not _repairable_course(course, department=assigner.department):
            continue
        if any(_MERGED_ID.match(str(e.get("schedule_id", ""))) for e in evs):
            continue                                            # merged blocks share sessions
        if any(e.get("_start_slot") is None for e in evs):
            continue
        if any(e.get("_locked") for e in evs):
            continue                                            # manually locked by user
        fixed_map = getattr(assigner, "fixed_assignments", None) or {}
        if f"{prog}|{code}|{blk}" in fixed_map:
            continue                                            # fixed by load plan
        n_spec = sum(1 for f in assigner.faculty_list if assigner._has_specialization(f, code))
        if n_spec == 0:
            continue                                            # nobody to move it for
        if all(e.get("faculty") in (None, "TBA") for e in evs):
            tba_targets.append((n_spec, key, course))
        elif repair_overloaded and any(e.get("loadWarning") for e in evs):
            over_targets.append((n_spec, key, course))
    tba_targets.sort(key=lambda t: t[0])                        # hardest (fewest qualified) first
    over_targets.sort(key=lambda t: t[0])

    for kind, targets in (("tba", tba_targets), ("overload", over_targets)):
        for _n, key, course in targets:
            if time.time() > deadline:
                report.skipped += 1
                continue
            if kind == "overload" and not _still_overloaded(assigner, sections[key]):
                # An earlier repair already brought this faculty back under the allowance;
                # the warning is stale, so leave the section exactly where it is.
                for e in sections[key]:
                    e.pop("loadWarning", None)
                report.stale_cleared += 1
                continue
            report.tried += 1
            ok, why = _repair_section(scheduler, assigner, events, sections[key], key, course,
                                      per_solve, deadline)
            if ok:
                if kind == "tba":
                    report.fixed_tba += 1
                    prog, _year, code, blk = key
                    assigner.tba_report = [
                        r for r in assigner.tba_report
                        if not (r.get("courseCode") == code and r.get("block") == blk
                                and r.get("program") == prog)
                    ]
                else:
                    report.fixed_overload += 1
            else:
                report.failed.append({"courseCode": key[2], "block": key[3],
                                      "program": key[0], "kind": kind, "why": why})

    report.seconds = time.time() - t0
    return report


def _repair_section(scheduler, assigner, events, sec_events, key, course, per_solve, deadline):
    prog, year, code, blk = key
    old_fac = sec_events[0].get("faculty")
    old_fac = old_fac if old_fac not in (None, "TBA") else None
    old_warn = next((e.get("loadWarning") for e in sec_events if e.get("loadWarning")), None)
    units = assigner._total_unit_cost(sec_events)

    # Take the section out of every tracker, so candidates are judged without it
    if old_fac:
        assigner._undo_assignment(old_fac, code, sec_events)
    for e in sec_events:
        e.pop("loadWarning", None)
    _free_section(scheduler, sec_events)

    candidates = _rank_candidates(assigner, code, units)
    why = "no qualified faculty has room for it"
    committed = False
    for f, room_inside in candidates:
        if time.time() > deadline:
            why = "repair time budget used up"
            break
        hook = _make_hook(scheduler, assigner, f, room_inside)
        try:
            new_events = scheduler.solve_single_section(course, blk, hook=hook, timeout=per_solve)
        except Exception:
            logger.exception("repair solve failed for %s block %s", code, blk)
            new_events = None
        if not new_events:
            why = "no time fits the templates, rooms and a qualified faculty's free hours"
            continue
        if not _verify(assigner, f, code, new_events):
            why = "candidate time failed the final load / preference check"
            continue

        scheduler.update_occupancy_from_schedule(new_events)
        _replace_events(events, sec_events, new_events)
        assigner._apply_assignment(f["name"], code, new_events)
        logger.info("Repair: %s block %s -> %s at new times (%s)", code, blk, f["name"],
                    "was overloaded" if old_fac else "was TBA")
        committed = True
        break

    if not committed:                                           # restore exactly what was there
        scheduler.update_occupancy_from_schedule(sec_events)
        if old_fac:
            assigner._apply_assignment(old_fac, code, sec_events)
            if old_warn:
                for e in sec_events:
                    e["loadWarning"] = old_warn
    return committed, why
