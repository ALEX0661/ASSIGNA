"""
faculty_cpsat.py   (put in app/core/ next to faculty_assigner.py)
────────────────────────────────────────────────────────────────────────────────
Exact faculty assignment with CP-SAT.

Times, rooms and mirrored-day templates are INPUTS here and are never touched.
The model only decides WHO teaches each group, and it decides for every group
at once instead of one group at a time like the greedy pass.

Hard rules (same as FacultyAssigner, enforced exactly):
  • one faculty per group (section / merged-block consistency comes from the
    groups that FacultyAssigner._group_events already builds)
  • no faculty in two overlapping slots, including slots pre-booked by
    approved schedules
  • minor courses need an explicit specialization
  • part-time preferred days / hours (via FacultyAssigner._respects_preferences)
  • part-time: teaching + deloading <= 15 + 3 (never relaxed)
  • full-time: units INSIDE 8-5 <= (tier cap - deloading) + inside allowance,
    where the tier cap (24 / 21 / 18) depends on the faculty's prep count and
    is modelled exactly, including loads carried by approved schedules.
    allow_soft=True lets a group exceed that allowance only when it would
    otherwise stay TBA (very high cost, and the group is flagged).

Stage 1 minimises, in this order of weight:
  TBA groups  >  inside-allowance overrun  >  non-specialist use  >
  excess units  >  full-timers pushed into a lower cap tier (3+ / 5+ preps)
Stage 2 then improves ratings / priority / fewer preps / flatter peak without
letting stage 1 get worse.

Why the tier term matters: a full-timer with 1-2 preps has a 24-unit cap,
3-4 preps 21, 5+ preps 18. Packing sections of the same course title onto
the same faculty is the biggest capacity lever inside the rules.

If stage 1 is OPTIMAL and still has TBA or excess, that is a proof the load
cannot be lower under these rules (a staffing problem, not a search problem).
"""

from __future__ import annotations

import logging
import os
import threading
import time
from collections import defaultdict
from dataclasses import dataclass, field

from ortools.sat.python import cp_model

from app.core.departments import is_minor_course
from app.core.unit_balancing import (
    deload_total,
    get_workload_config,
    is_part_time_status,
)

logger = logging.getLogger("faculty_cpsat")

# Units are scaled to integers (tenths of a unit) because CP-SAT is integer only.
SCALE = 10

# ── Objective weights (integers; per group or per SCALED unit) ───────────────
# Stage 1 (coverage and load)
C_TBA           = 10_000_000   # leaving a group unassigned
C_OVER_ALLOW    = 100_000      # soft mode: per scaled unit past the inside allowance
C_NONSPEC       = 50_000       # non-minor course given to a non-specialist
C_EXCESS        = 150          # per scaled unit above the regular cap
C_INSIDE_EXCESS = 75           # extra per scaled unit of that excess sitting inside 8-5
C_TIER          = 1_200        # per cap tier a full-timer drops (3+ preps, then 5+ preps)
# Stage 2 (quality)
C_PEAK          = 10           # per scaled unit of the single highest total load
C_PARTTIME      = 20           # per group given to a part-timer
C_PREP          = 50           # per distinct new prep a faculty picks up
W_SPEC_RATING   = 100          # reward per rating point (1-5)
W_PRIORITY      = 600          # reward when the course is flagged Priority

# Model size control: a non-minor group only gets non-specialist candidates
# when it has fewer than this many eligible specialists, or when the previous
# passes left it TBA (rescue). Set very high to allow everyone everywhere.
NONSPEC_FALLBACK_BELOW = 3

_UB = 400 * SCALE              # generous upper bound for load variables


class _StallStop(cp_model.CpSolverSolutionCallback):
    """Stops the search when no better plan has appeared for `stall` seconds."""

    def __init__(self, stall: float):
        super().__init__()
        self.stall = float(stall)
        self.last = time.time()
        self._done = threading.Event()

    def on_solution_callback(self):
        self.last = time.time()

    def _watch(self):
        while not self._done.wait(0.25):
            if time.time() - self.last > self.stall:
                self.StopSearch()
                return

    def solve(self, solver: cp_model.CpSolver, model: cp_model.CpModel):
        th = threading.Thread(target=self._watch, daemon=True)
        th.start()
        try:
            return solver.Solve(model, self)
        finally:
            self._done.set()
            th.join(timeout=1.0)


def _q(units: float) -> int:
    return int(round(float(units) * SCALE))


@dataclass
class CpsatReport:
    status: str
    applied: bool = False
    load_cost: float | None = None       # stage 1 cost of the final plan
    load_bound: float | None = None      # stage 1 proven lower bound on that cost
    proved_optimal: bool = False         # True = no plan can have less TBA / excess under the rules
    changed_groups: int = 0
    tba_groups: int = 0
    candidate_pairs: int = 0
    start_cost: float | None = None       # stage 1 cost of the plan the solver started from
    start_feasible: bool = True
    start_tba: int = 0
    usable: bool = False                 # solver produced a plan (applied, or kept the start because it was as good)
    seconds: float = 0.0
    notes: list[str] = field(default_factory=list)


def optimize_assignment(
    assigner,
    groups: list[list[dict]],
    *,
    time_limit: float = 10.0,
    allow_soft: bool = False,
    workers: int | None = None,
    stall_seconds: float = 2.0,      # stage 2 only: stop polishing when nothing improves for this long
    fixed_groups: dict[int, str] | None = None,
) -> CpsatReport:
    """
    Re-solve the whole group -> faculty assignment exactly and apply it.

    Call from FacultyAssigner.assign() AFTER the greedy / rebalance passes (their
    result is the warm start) and BEFORE _enforce_no_double_booking(). Returns a
    CpsatReport; if `applied` is True, recompute your TBA list from the groups.
    The plan is applied only if it is not worse than the plan it started from.
    """
    from app.core import faculty_assigner as fa   # lazy: avoids a circular import

    t0 = time.time()
    A = assigner
    facs = A.faculty_list
    G = len(groups)
    if not facs or not G:
        return CpsatReport(status="SKIPPED", notes=["no faculty or no groups"])
    if workers is None:
        env_workers = os.getenv("ORTOOLS_WORKERS", "").strip()
        if env_workers.isdigit() and int(env_workers) >= 1:
            workers = min(int(env_workers), 4)
        else:
            workers = max(1, min(os.cpu_count() or 2, 4))      # same cap as the main scheduler

    wl = getattr(A, "_workload", None) or get_workload_config(department=A.department)
    allowance = float(wl["fullTimeInsideExcess"])
    pt_cap = float(wl["partTimeCap"])
    pt_buf = float(wl["partTimeBuffer"])
    allow_q = _q(allowance)
    pre_fac = A._pre_booked_faculty or {}
    pre_load = A._pre_booked_load or {}
    fidx = {f["name"]: i for i, f in enumerate(facs)}
    part_flags = [is_part_time_status(f.get("status")) for f in facs]
    tiers = [
        (1, float(wl["fullTimeTier1Cap"])),
        (3, float(wl["fullTimeTier2Cap"])),
        (5, float(wl["fullTimeTier3Cap"])),
    ]

    # ── Per group data ────────────────────────────────────────────────────────
    info: list[dict] = []
    cur: list[int | None] = []                              # current faculty index per group
    for g in groups:
        code = g[0].get("courseCode", "")
        slots = A._unique_slots(g)
        cover: set[int] = set()
        for s, d in slots:
            cover.update(range(s, s + d))
        in_u, _out_u = A._split_units(g)
        info.append({
            "code":   code,
            "slots":  slots,
            "cover":  cover,
            "units":  _q(A._total_unit_cost(g)),
            "inside": _q(in_u),
            "prep":   A._prep_key(code),
            "minor":  is_minor_course(code, department=A.department),
        })
        cur.append(fidx.get(g[0].get("faculty")))

    # ── Candidates: gi -> {fi: (rating, priority, has_spec)} ──────────────────
    elig: list[dict[int, tuple[int, bool, bool]]] = []
    fixed_fi_map: dict[int, int] = {}
    for gi, g in enumerate(groups):
        code = info[gi]["code"]
        fixed_name = (fixed_groups or {}).get(id(g))
        if fixed_name is not None and fixed_name in fidx:
            fi_fix = fidx[fixed_name]
            f_fix = facs[fi_fix]
            booked = pre_fac.get(f_fix["name"])
            if not (booked and any(A._overlaps(booked, s, s + du) for s, du in info[gi]["slots"])):
                spec = A._has_specialization(f_fix, code)
                rating = A._spec_rating(f_fix, code) if spec else 0
                prio = bool(A._spec_priority(f_fix, code)) if spec else False
                elig.append({fi_fix: (rating, prio, spec)})
                fixed_fi_map[gi] = fi_fix
                continue

        d: dict[int, tuple[int, bool, bool]] = {}
        for fi, f in enumerate(facs):
            if not A._respects_preferences(f, g):
                continue
            spec = A._has_specialization(f, code)
            if info[gi]["minor"] and not spec:
                continue
            booked = pre_fac.get(f["name"])
            if booked and any(A._overlaps(booked, s, s + du) for s, du in info[gi]["slots"]):
                continue
            rating = A._spec_rating(f, code) if spec else 0
            prio = bool(A._spec_priority(f, code)) if spec else False
            d[fi] = (rating, prio, spec)
        # Prune non-specialists unless the group needs them
        if not info[gi]["minor"]:
            n_spec = sum(1 for v in d.values() if v[2])
            if n_spec >= NONSPEC_FALLBACK_BELOW and cur[gi] is not None:
                d = {fi: v for fi, v in d.items() if v[2] or fi == cur[gi]}
        elig.append(d)

    active = [gi for gi in range(G) if elig[gi]]            # groups with no candidate stay TBA
    report = CpsatReport(status="BUILDING")
    report.candidate_pairs = sum(len(elig[gi]) for gi in active)

    # ── Model ─────────────────────────────────────────────────────────────────
    m = cp_model.CpModel()
    x: dict[tuple[int, int], cp_model.IntVar] = {}
    tba: dict[int, cp_model.IntVar] = {}
    for gi in active:
        row = []
        for fi in elig[gi]:
            x[gi, fi] = m.NewBoolVar(f"x_{gi}_{fi}")
            row.append(x[gi, fi])
        tba[gi] = m.NewBoolVar(f"tba_{gi}")
        m.AddExactlyOne(row + [tba[gi]])
        if gi in fixed_fi_map:
            m.Add(x[gi, fixed_fi_map[gi]] == 1)

    # No faculty in two overlapping slots: at most one group per faculty per slot.
    by_slot: dict[int, list[int]] = defaultdict(list)
    for gi in active:
        for t in info[gi]["cover"]:
            by_slot[t].append(gi)
    mine_by_fac: dict[int, list[int]] = defaultdict(list)
    for (gi, fi) in x:
        mine_by_fac[fi].append(gi)
    for fi, mine in mine_by_fac.items():
        mine_set = set(mine)
        for gis in by_slot.values():
            vs = [x[gi, fi] for gi in gis if gi in mine_set]
            if len(vs) > 1:
                m.AddAtMostOne(vs)

    primary: list = []      # stage 1: coverage and load (the overload problem)
    secondary: list = []    # stage 2: quality, never allowed to worsen stage 1
    peak = m.NewIntVar(0, _UB, "peak")
    secondary.append(C_PEAK * peak)

    hint_vals: list[tuple[cp_model.IntVar, int]] = []       # complete warm start
    hint_cost = 0                                           # stage-1 cost of the warm start
    hint_feasible = True
    peak_h = 0
    e_vars: list[cp_model.IntVar] = []

    for fi, mine in mine_by_fac.items():
        f = facs[fi]
        name = f["name"]
        part = part_flags[fi]
        deload = _q(deload_total(f))
        base = pre_load.get(name, {})
        base_units = _q(base.get("units", 0.0))
        base_inside = _q(base.get("inside", 0.0))
        pre_preps = set(base.get("preps", ()))
        hinted = [gi for gi in mine if cur[gi] == fi]

        teach = base_units + sum(info[gi]["units"] * x[gi, fi] for gi in mine)
        inside = base_inside + sum(info[gi]["inside"] * x[gi, fi] for gi in mine)
        teach_h = base_units + sum(info[gi]["units"] for gi in hinted)
        inside_h = base_inside + sum(info[gi]["inside"] for gi in hinted)

        # Distinct preps beyond what approved schedules already put on this faculty
        titles: dict[str, list[int]] = defaultdict(list)
        for gi in mine:
            titles[info[gi]["prep"]].append(gi)
        ys = []
        new_titles_h = {info[gi]["prep"] for gi in hinted} - pre_preps
        for title, gis in titles.items():
            if title in pre_preps:
                continue
            y = m.NewBoolVar(f"y_{fi}_{len(ys)}")
            for gi in gis:
                m.AddImplication(x[gi, fi], y)
            ys.append(y)
            secondary.append(C_PREP * y)
            hint_vals.append((y, 1 if title in new_titles_h else 0))
        n_preps = len(pre_preps) + sum(ys)
        npreps_h = len(pre_preps) + len(new_titles_h)

        if part:
            tr = max(0, _q(pt_cap) - deload)
            tr_h = tr
            fixed_units = sum(info[gi]["units"] for gi in mine if fixed_fi_map.get(gi) == fi)
            # hard cap + buffer (if carried/fixed load already broke it, just allow no more)
            hard_total = max(_q(pt_cap + pt_buf), base_units + fixed_units + deload)
            m.Add(teach + deload <= hard_total)
            if teach_h + deload > hard_total:
                hint_feasible = False
        else:
            cap_expr = _q(tiers[0][1])
            cap_h = _q(tiers[0][1])
            prev_cap = tiers[0][1]
            big = len(pre_preps) + len(ys) + 1
            for min_courses, cap_value in tiers[1:]:
                z = m.NewBoolVar(f"tier_{fi}_{min_courses}")
                m.Add(n_preps <= (min_courses - 1) + big * z)       # preps >= min_courses forces z
                cap_expr += _q(cap_value - prev_cap) * z
                primary.append(C_TIER * z)
                zh = 1 if npreps_h >= min_courses else 0
                hint_vals.append((z, zh))
                cap_h += _q(cap_value - prev_cap) * zh
                hint_cost += C_TIER * zh
                prev_cap = cap_value
            tr = m.NewIntVar(0, _UB, f"tr_{fi}")
            m.AddMaxEquality(tr, [cap_expr - deload, 0])
            tr_h = max(0, cap_h - deload)
            hint_vals.append((tr, tr_h))

            io = m.NewIntVar(0, _UB, f"inside_over_{fi}")
            m.Add(io >= inside - tr)
            primary.append(C_INSIDE_EXCESS * io)
            io_h = max(0, inside_h - tr_h)
            hint_vals.append((io, io_h))
            hint_cost += C_INSIDE_EXCESS * io_h
            if allow_soft:
                over = m.NewIntVar(0, _UB, f"over_allow_{fi}")
                m.Add(over >= io - allow_q)
                primary.append(C_OVER_ALLOW * over)
                over_h = max(0, io_h - allow_q)
                hint_vals.append((over, over_h))
                hint_cost += C_OVER_ALLOW * over_h
            else:
                # hard inside allowance (if carried load already broke it, allow no more)
                tr_min = max(0, _q(tiers[-1][1]) - deload)
                io_cap = max(allow_q, base_inside - tr_min)
                m.Add(io <= io_cap)
                if io_h > io_cap:
                    hint_feasible = False

        e = m.NewIntVar(0, _UB, f"excess_{fi}")
        m.Add(e >= teach - tr)
        primary.append(C_EXCESS * e)
        e_h = max(0, teach_h - tr_h)
        hint_vals.append((e, e_h))
        hint_cost += C_EXCESS * e_h
        m.Add(peak >= teach + deload)
        peak_h = max(peak_h, teach_h + deload)
        e_vars.append(e)

    hint_vals.append((peak, peak_h))

    # Assignment costs and the warm start for x / tba
    n_tba_h = 0
    for (gi, fi), var in x.items():
        rating, prio, spec = elig[gi][fi]
        c2 = -W_SPEC_RATING * rating - (W_PRIORITY if prio else 0)
        if part_flags[fi]:
            c2 += C_PARTTIME
        secondary.append(c2 * var)
        if not spec:
            primary.append(C_NONSPEC * var)
        on = cur[gi] == fi
        hint_vals.append((var, 1 if on else 0))
        if on and not spec:
            hint_cost += C_NONSPEC
    for gi in active:
        primary.append(C_TBA * tba[gi])
        is_tba_h = cur[gi] is None or (gi, cur[gi]) not in x
        hint_vals.append((tba[gi], 1 if is_tba_h else 0))
        if is_tba_h:
            n_tba_h += 1
            hint_cost += C_TBA

    # Nothing to fix: no TBA, no excess, no allowance overrun -> skip the solve (saves time)
    if hint_feasible and n_tba_h == 0 and not any(
        v > 0 for var, v in hint_vals if var.Name().startswith(("excess_", "over_allow_", "inside_over_"))
    ):
        report.usable = True
        report.start_cost, report.start_feasible, report.start_tba = hint_cost, hint_feasible, 0
        report.status = "SKIPPED"
        report.notes.append("no TBA and no excess: nothing to improve")
        report.seconds = round(time.time() - t0, 2)
        return report

    primary_expr = sum(primary)
    for var, val in hint_vals:
        m.AddHint(var, int(val))

    # ── Stage 1: coverage and load ────────────────────────────────────────────
    m.Minimize(primary_expr)
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(1.0, float(time_limit) * 0.6)
    solver.parameters.num_workers = int(workers)
    solver.parameters.random_seed = 7
    status = solver.Solve(m)
    report.status = solver.StatusName(status)
    report.seconds = round(time.time() - t0, 2)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        report.notes.append("no solution found; keeping the previous assignment")
        logger.warning("CP-SAT assignment: %s after %.1fs, keeping greedy result",
                       report.status, report.seconds)
        return report

    report.usable = True
    report.start_cost, report.start_feasible, report.start_tba = hint_cost, hint_feasible, n_tba_h
    report.load_cost = solver.ObjectiveValue()
    report.load_bound = solver.BestObjectiveBound()
    report.proved_optimal = status == cp_model.OPTIMAL

    # No-regression guard: never replace a plan with a worse one
    if hint_feasible and solver.ObjectiveValue() > hint_cost + 0.5:
        report.notes.append(
            f"solver plan ({solver.ObjectiveValue():.0f}) not better than the starting plan "
            f"({hint_cost}); keeping the previous assignment")
        logger.warning("CP-SAT assignment: no improvement within %.1fs, keeping greedy result",
                       report.seconds)
        return report

    # ── Stage 2: quality, with stage 1 frozen ─────────────────────────────────
    m.Add(primary_expr <= int(round(solver.ObjectiveValue())))
    m.ClearHints()
    for var in list(x.values()) + list(tba.values()):
        m.AddHint(var, solver.Value(var))
    m.Minimize(sum(secondary))
    solver2 = cp_model.CpSolver()
    solver2.parameters.max_time_in_seconds = max(1.0, float(time_limit) * 0.4)
    solver2.parameters.num_workers = int(workers)
    solver2.parameters.random_seed = 7
    status2 = _StallStop(stall_seconds).solve(solver2, m)
    if status2 in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        solver = solver2
        report.status = f"{report.status}+{solver2.StatusName(status2)}"
    else:
        report.notes.append("stage 2 found nothing; using the stage 1 plan")

    # ── Apply ─────────────────────────────────────────────────────────────────
    changes: list[tuple[list[dict], str, str | None, str | None]] = []
    for gi, g in enumerate(groups):
        if gi not in tba:
            continue                                        # no candidates: leave exactly as it is
        new = None
        for fi in elig[gi]:
            if solver.Value(x[gi, fi]):
                new = facs[fi]["name"]
                break
        old = facs[cur[gi]]["name"] if cur[gi] is not None else None
        if new != old:
            changes.append((g, info[gi]["code"], old, new))

    # Undo everything that moves first, then apply, so tracking never sees a
    # transient double booking.
    for g, code, old, _new in changes:
        if old:
            A._undo_assignment(old, code, g)
    for g, code, _old, new in changes:
        if new:
            A._apply_assignment(new, code, g)
        else:
            A._mark_tba(g, code)

    for g in groups:
        for ev in g:
            ev.pop("loadWarning", None)

    if allow_soft:
        for fi, f in enumerate(facs):
            if part_flags[fi]:
                continue
            _excess, inside_over = A._load_penalty(f)
            if inside_over > allowance + 1e-6:
                extra = inside_over - allowance
                for g in groups:
                    if g[0].get("faculty") == f["name"] and A._split_units(g)[0] > 0:
                        for ev in g:
                            ev["loadWarning"] = (
                                f"{f['name']} is {extra:g} units past the inside-8-to-5 allowance; "
                                "no other qualified faculty or outside slot available"
                            )

    report.applied = True
    report.changed_groups = len(changes)
    report.tba_groups = sum(1 for g in groups if g[0].get("faculty") in (None, "TBA"))
    report.seconds = round(time.time() - t0, 2)
    logger.info(
        "CP-SAT assignment: %s in %.1fs, load cost %.0f (bound %.0f%s), %d pairs, moved %d group(s), %d TBA",
        report.status, report.seconds, report.load_cost, report.load_bound,
        ", proved optimal" if report.proved_optimal else "",
        report.candidate_pairs, report.changed_groups, report.tba_groups,
    )
    return report