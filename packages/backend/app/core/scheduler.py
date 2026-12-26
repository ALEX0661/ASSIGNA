from ortools.sat.python import cp_model
from collections import defaultdict
import threading
import uuid
from app.core.departments import effective_dept
from app.core.globals import (
    schedule_dict, progress_state, running_processes, cancel_flags,
    failure_details, phase_state, last_compliance_report,
    process_departments, plan_reports, pending_approvals,
    set_schedule_dict, set_compliance_report,
)
from app.core.firebase import get_courses, get_rooms, get_time, get_days, load_all_caches
from app.core.faculty_assigner import FULLTIME_INSIDE_EXCESS_ALLOWANCE, FacultyAssigner
from app.core.unit_balancing import REGULAR_END, REGULAR_START
from app.core.scheduling_policy import (
    DEFAULT_POLICY, get_policy, classify_course_code, compile_category, normalize_policy, audit_schedule_compliance,
    course_contact_hours, course_is_online, policy_lunch_window, policy_workload_rules,
)
from app.core.scheduler_helpers import (
    SchedulingPhase,
    PHYSICAL_SESSION_LIMIT,
    MAX_PHYSICAL_SESSIONS_PER_DAY,
    ENABLE_MAJOR_TEMPLATES,
    MAJOR_TEMPLATES,
    MIN_SPLIT_SLOTS,
    MAX_FULL_SLOTS,
    PE_WEIGHT_WEEKEND,
    PE_WEIGHT_EDGE,
    PE_WEIGHT_NSTP_ADJACENT,
    W_TIME_PREF,
    W_SPREAD,
    SOFT_GAP_LIMIT,
    SOFT_IMPROVE_SECONDS,
    MAJOR_TEMPLATE_TIERS,
    DEFAULT_PHASE_ORDER,
    PHASE_ORDER,
    _STATUS_NAMES,
    solver_status_name,
    PHASE_LABELS,
    PHASE_META,
    _fmt_clock,
    _fix,
    _failure_payload,
    partial_results,
    _MAX_PARTIALS,
    _store_partial,
    last_policy_override,
    merge_policy_override,
    check_policy_override,
    ResumeError,
    get_partial,
    prepare_resume,
    validate_phase_order,
    merge_contiguous_events,
    _parse_time_str,
    events_to_pre_bookings,
    events_to_pre_booked_load,
)
import logging
import copy
import hashlib
import json
import math
import random 
import re
from typing import List, Dict, Tuple, Set, Optional
from enum import Enum

logger = logging.getLogger("schedgeneration")


class HierarchicalScheduler:
    def __init__(self, process_id=None, phase_order=None):
        self.process_id = process_id
        # list[str] of phase names, or None to use the tested default order
        # (sorted by SchedulingPhase enum value). Validated lazily in
        # solve() so a bad value never silently corrupts an in-progress run.
        self.phase_order = phase_order
        self.all_courses = []
        self.rooms = {}
        self.time_settings = {}
        self.days = []
        
        # Time Setup (30-minute granularity)
        self.start_t = 7.0 
        self.end_t = 21.0
        self.inc_hr = 0.5 
        self.slots_per_day = 28 
        self.total_inc = 0
        
        self.occupied_slots = defaultdict(set)
        self.section_occupied = defaultdict(set)
        # Which slots are occupied specifically by NSTP, per (program, year,
        # block). Tracked separately from section_occupied so "is this PE
        # candidate adjacent to this section's NSTP slot" can check something
        # real instead of guessing from the merged occupancy set. [Plan B]
        self.nstp_section_slots = defaultdict(set)

        # GEC/NSTP strict block-start offsets, computed once real start/end
        # times are known (setup_time_parameters). Defaults here only cover
        # the window before that runs; always recomputed from clock hours
        # before any domain lookup happens. [Plan A]
        self.gec_strict_offsets = []
        self.nstp_strict_offsets = []

        # Transient per-phase-build state for PE's soft-preference objective.
        # Reset at the top of every _build_and_solve() call; only populated
        # (and only consulted) during the PE phase. [Plan B]
        self._pe_objective_terms = []
        self._pe_objective_expr_terms = []
        
        # Soft objective terms from the policy (time-of-day preference, day
        # spreading). Reset at the top of every _build_and_solve() call.
        self._soft_terms = []
        self._soft_stats = []
        # Strict rules (merge / lunch) that made a class impossible, for the failure report
        self._strict_notes = []

        # Track Practicum Load for Balancing (Mon-Wed vs Thu-Sat)
        self.practicum_load_early_week = 0 
        self.practicum_load_late_week = 0  
        
        self.schedule_id_counter = 1

        # Populated by _filter_by_semester(): courses that had no 'semester'
        # field at all and got silently defaulted. Surfaced to callers so
        # this stops being invisible.
        self.untagged_semester_courses = []

        # Per-phase solver telemetry (before/after comparisons, §5.3 report)
        self.solve_stats = []
        self.relaxed_phases = []
        # Current relaxation tier while a phase model is being built
        self._relax_tier = 0

        # Configurable placement policy (Settings -> Scheduling Policy). The
        # defaults reproduce the previously hard-coded rules exactly. Loaded
        # in load_data*(); compiled against the active days / time window in
        # setup_time_parameters().
        self.policy = normalize_policy(DEFAULT_POLICY)
        self._cat_rt = {}
        self.max_per_day = MAX_PHYSICAL_SESSIONS_PER_DAY
        self._weekend_idx = {4, 5}

        # Manual-mode placements the user locked in. Their requirements are
        # removed from the CP-SAT model and their slots are pre-occupied.
        self._locked_reqs = set()      # {(courseCode, block, 'lecture'|'lab')}
        self._locked_events = []
        # Classes carried over from an earlier failed attempt (see apply_resume). Kept apart
        # from the manual placements: they are ordinary solver output, so the policy audit and
        # the end-of-run merge treat them like any other class.
        self._resumed_events = []
        self._skip_phases = set()      # phases whose classes all came from the earlier attempt
        self._fingerprint0 = None
        self._owner = None             # program code for a coordinator run, None for the admin
        self._policy_override = None   # this run's rule exceptions (never saved)
        self._prebooked = None         # {"programs": {code: n}, "share": {room type: (used, capacity)}}

        # Optional "Plan loads first" bindings & occupancy tracking
        self.faculty_plan = None       # {"PROG|CODE|BLK": {"faculty": str, "mode": str}}
        self.strict_load_plan = False  # If True, stop instead of degrading when a phase can't fit
        self._plan_level = "all"       # "all" | "locked" | "none"
        self._plan_assigner = None
        self.faculty_occupied = defaultdict(set)
        self.faculty_inside_used = defaultdict(float)
        self._counted_faculty_slots = set()
        self._plan_inside_budget = {}  # full-time faculty_name -> regular_room + 6.0
        self.plan_releases = []
        self.phase_plan_levels = {}
        self._auto_approve_relaxations = False
        self._declined_relaxation = None

    def set_faculty_plan(self, plan_entries: Optional[dict], assigner, strict: bool = False) -> None:
        """Enable load-first constraints from `{section_id: {faculty, mode}}`."""
        from app.core.load_planner import build_sections, faculty_summary, normalize_plan_entries

        clean = normalize_plan_entries(plan_entries)
        self.faculty_plan = clean or None
        self.strict_load_plan = bool(strict)
        self._plan_assigner = assigner
        self._plan_level = "all"
        self.faculty_occupied = defaultdict(set)
        self.faculty_inside_used = defaultdict(float)
        self._counted_faculty_slots = set()
        self._plan_inside_budget = {}
        self.plan_releases = []
        self.phase_plan_levels = {}
        self._auto_approve_relaxations = False
        self._declined_relaxation = None

        if not self.faculty_plan or assigner is None:
            return

        dept = getattr(self, "department", "CCS")
        sections = build_sections(dept, getattr(self, "semester_filter", None))
        for row in faculty_summary(dept, sections, self.faculty_plan, _assigner=assigner):
            if not row["partTime"] and row["insideBudget"] is not None:
                self._plan_inside_budget[row["name"]] = float(row["insideBudget"])

        # Seed occupancy if locked/resumed events were already injected before set_faculty_plan()
        prior = list(self._locked_events) + list(self._resumed_events)
        if prior:
            self._record_faculty_occupancy(prior)

    def _planned_faculty(self, prog: str, code: str, blk: str) -> Optional[str]:
        if not self.faculty_plan or self._plan_level == "none":
            return None
        sid = f"{prog}|{code}|{blk}"
        entry = self.faculty_plan.get(sid)
        if not isinstance(entry, dict):
            return None
        fac = (entry.get("faculty") or "").strip()
        if not fac or fac.upper() == "TBA":
            return None
        mode = (entry.get("mode") or "suggested").lower()
        if self._plan_level == "locked" and mode != "locked":
            return None
        return fac

    def _phase_plan_levels(self, p_courses: list[dict], base_timeout: int) -> list[tuple[str, int]]:
        if not self.faculty_plan:
            return [("none", base_timeout)]
        modes = []
        for c in p_courses:
            prog = str(c.get("program") or "").strip()
            code = str(c.get("courseCode") or "").strip()
            try:
                num_blocks = max(1, int(c.get("blocks", 1) or 1))
            except (TypeError, ValueError):
                num_blocks = 1
            for b in range(num_blocks):
                sid = f"{prog}|{code}|{chr(ord('A') + b)}"
                entry = self.faculty_plan.get(sid)
                if entry and (entry.get("faculty") or "").strip() and str(entry.get("faculty")).strip().upper() != "TBA":
                    modes.append((entry.get("mode") or "suggested").lower())
        if not modes:
            return [("none", base_timeout)]
        has_locked = any(m == "locked" for m in modes)
        has_unlocked = any(m != "locked" for m in modes)
        levels = [("all", base_timeout)]
        if self.strict_load_plan:
            return levels
        if has_locked and has_unlocked:
            levels.append(("locked", max(30, base_timeout // 2)))
        levels.append(("none", max(30, base_timeout // 2)))
        return levels

    def _record_phase_releases(self, p_courses: list[dict], solved_level: str) -> None:
        if not self.faculty_plan:
            return
        for c in p_courses:
            prog = str(c.get("program") or "").strip()
            code = str(c.get("courseCode") or "").strip()
            try:
                num_blocks = max(1, int(c.get("blocks", 1) or 1))
            except (TypeError, ValueError):
                num_blocks = 1
            for b in range(num_blocks):
                sid = f"{prog}|{code}|{chr(ord('A') + b)}"
                entry = self.faculty_plan.get(sid)
                if not entry:
                    continue
                fac = (entry.get("faculty") or "").strip()
                if not fac or fac.upper() == "TBA":
                    continue
                mode = (entry.get("mode") or "suggested").lower()
                if (solved_level == "locked" and mode != "locked") or solved_level == "none":
                    self.plan_releases.append({
                        "section": sid,
                        "faculty": fac,
                        "mode": mode,
                        "reason": "Couldn't fit the timetable with this assignment; reassigned automatically",
                    })

    def _add_faculty_constraints(self, model, sessions, soft_terms=None) -> None:
        """Add per-faculty NoOverlap, prior busy exclusions, part-time window,
        and full-time inside-8-to-5 budget for every session in `sessions` that
        has a planned faculty at the current `_plan_level`."""
        if not self.faculty_plan or self._plan_level == "none" or not self._plan_assigner or not sessions:
            return
        from app.core.schedule_repair import add_faculty_time_constraints

        by_fac = defaultdict(list)
        for sess in sessions:
            fac_name = self._planned_faculty(sess.get("prog", ""), sess.get("code", ""), sess.get("blk", ""))
            if fac_name:
                by_fac[fac_name].append(sess)
        if not by_fac:
            return

        by_name = {f["name"]: f for f in self._plan_assigner.faculty_list}
        for fi, (fac_name, fac_sess) in enumerate(by_fac.items()):
            f_obj = by_name.get(fac_name)
            if f_obj is None:
                continue

            uniq_sess = []
            seen_starts = set()
            for sess in fac_sess:
                sid_key = id(sess["start"])
                if sid_key not in seen_starts:
                    seen_starts.add(sid_key)
                    uniq_sess.append(sess)

            fac_intervals = []
            for idx, sess in enumerate(uniq_sess):
                fac_intervals.append(
                    model.NewIntervalVar(sess["start"], sess["duration"], sess["end"], f"fiv_{fi}_{idx}_{sess['id']}")
                )

            sorted_slots = sorted(self.faculty_occupied.get(fac_name, ()))
            busy_intervals = []
            if sorted_slots:
                s_start = curr = sorted_slots[0]
                for slot in sorted_slots[1:]:
                    if slot == curr + 1:
                        curr = slot
                    else:
                        fac_intervals.append(
                            model.NewFixedSizeIntervalVar(s_start, curr - s_start + 1, f"fblk_{fi}_{s_start}")
                        )
                        busy_intervals.append((s_start, curr + 1))
                        s_start = curr = slot
                fac_intervals.append(
                    model.NewFixedSizeIntervalVar(s_start, curr - s_start + 1, f"fblk_{fi}_{s_start}")
                )
                busy_intervals.append((s_start, curr + 1))

            if len(fac_intervals) > 1:
                model.AddNoOverlap(fac_intervals)

            room_inside = None
            if fac_name in self._plan_inside_budget:
                room_inside = self._plan_inside_budget[fac_name] - self.faculty_inside_used.get(fac_name, 0.0)

            add_faculty_time_constraints(
                model,
                uniq_sess,
                self,
                self._plan_assigner,
                f_obj,
                room_inside,
                busy_intervals,
                minimize=False,
                out_penalty_terms=soft_terms,
                out_penalty=5,
                tag_prefix=f"fp_{fi}",
            )

    def _record_faculty_occupancy(self, schedule) -> None:
        if not self.faculty_plan:
            return
        wl = policy_workload_rules(self.policy)
        reg_start = float(wl["regularStart"])
        reg_end = float(wl["regularEnd"])
        eps = 1e-6
        for e in schedule:
            fac = e.get("faculty")
            if not fac or str(fac).strip().upper() == "TBA":
                fac = self._planned_faculty(e.get("program", ""), e.get("courseCode", ""), e.get("block", ""))
            if not fac:
                continue
            st = e.get("_start_slot")
            dur = e.get("_duration")
            if st is None or dur is None:
                continue
            self.faculty_occupied[fac].update(range(st, st + dur))
            slot_key = (fac, st, dur)
            if slot_key not in self._counted_faculty_slots:
                self._counted_faculty_slots.add(slot_key)
                start_hr = self.start_t + (st % self.slots_per_day) * self.inc_hr
                end_hr = start_hr + dur * self.inc_hr
                is_outside = (end_hr <= reg_start + eps) or (start_hr >= reg_end - eps)
                if not is_outside:
                    self.faculty_inside_used[fac] += float(e.get("units", dur * self.inc_hr) or 0.0)

    # ── Policy helpers ───────────────────────────────────────────────────────

    def classify(self, code: str) -> str:
        return classify_course_code(code, self.policy)

    def cat_rt(self, code: str) -> dict:
        key = self.classify(code)
        if key not in self._cat_rt:          # setup_time_parameters() not run yet
            self._compile_policy()
        return self._cat_rt[key]

    def _compile_policy(self):
        self._cat_rt = {
            key: compile_category(cat, self.days or [], self.start_t, self.end_t,
                                  self.inc_hr, label=key)
            for key, cat in self.policy["categories"].items()
        }
        self.max_per_day = int(self.policy.get("maxSessionsPerDay", MAX_PHYSICAL_SESSIONS_PER_DAY))
        self._weekend_idx = {i for i, d in enumerate(self.days or [])
                             if d in ("Friday", "Saturday", "Sunday")}

    @staticmethod
    def _phase_category(phase) -> str:
        if phase == SchedulingPhase.NSTP: return "NSTP"
        if phase == SchedulingPhase.GEC_MAT: return "GEC"
        if phase == SchedulingPhase.PE: return "PE"
        return "MAJORS"

    def _get_next_schedule_id(self):
        id_val = self.schedule_id_counter
        self.schedule_id_counter += 1
        return id_val

    PHASE_LABELS = {
        "NSTP": "NSTP",
        "GEC_MAT": "GEC / MAT",
        "MAJORS_Y4": "Year 4 Majors",
        "MAJORS_Y3": "Year 3 Majors",
        "MAJORS_Y2": "Year 2 Majors",
        "MAJORS_Y1": "Year 1 Majors",
        "PE": "PE / PATHFIT",
    }

    def update_progress(self, value):
        if self.process_id:
            progress_state[self.process_id] = value

    def update_phase(self, phase_index, total_phases, phase_name, detail=None, phase_key=None):
        if self.process_id:
            phase_state[self.process_id] = {
                "phase": phase_index,
                "totalPhases": total_phases,
                "phaseName": phase_name,
                "phaseKey": phase_key,
                "detail": detail,
            }

    def is_cancelled(self):
        """Checked between phases so a Stop click actually halts the solve
        loop instead of merely hiding it from the frontend poller."""
        return self.process_id is not None and self.process_id in cancel_flags

    def _explain_load_plan_conflict(self, p_courses, friendly_phase, failed_level, next_level):
        """Build plain-English reasons + impact text when a Load Plan phase needs relaxation."""
        status_name = solver_status_name(getattr(self, "_last_phase_status", None))
        reasons = []
        if status_name == "INFEASIBLE":
            reasons.append(
                f"The solver proved {friendly_phase} has no conflict-free placement while keeping "
                f"{'all planned assignments' if failed_level == 'all' else 'all pinned assignments'} fixed "
                f"(overlapping faculty schedules, student block conflicts, room limits, or 8–5 unit budgets)."
            )
        else:
            reasons.append(
                f"The solver could not find a conflict-free placement for {friendly_phase} within the time budget "
                f"while enforcing {'all planned assignments' if failed_level == 'all' else 'pinned assignments'}."
            )

        locked_cnt = 0
        suggested_cnt = 0
        fac_counts = defaultdict(int)
        for c in p_courses:
            prog = str(c.get("program") or "").strip()
            code = str(c.get("courseCode") or "").strip()
            try:
                num_blocks = max(1, int(c.get("blocks", 1) or 1))
            except (TypeError, ValueError):
                num_blocks = 1
            for b in range(num_blocks):
                sid = f"{prog}|{code}|{chr(ord('A') + b)}"
                entry = (self.faculty_plan or {}).get(sid)
                if not entry:
                    continue
                fac = (entry.get("faculty") or "").strip()
                if not fac or fac.upper() == "TBA":
                    continue
                mode = (entry.get("mode") or "suggested").lower()
                if mode == "locked":
                    locked_cnt += 1
                else:
                    suggested_cnt += 1
                fac_counts[fac] += 1

        if fac_counts:
            busiest = sorted(
                fac_counts.items(),
                key=lambda kv: (-kv[1], -len(self.faculty_occupied.get(kv[0], ())), kv[0]),
            )[:3]
            inc_hr = getattr(self, "inc_hr", 0.5) or 0.5
            fac_bits = []
            for fname, cnt in busiest:
                prior_hrs = round(len(self.faculty_occupied.get(fname, ())) * inc_hr, 1)
                bit = f"{fname} ({cnt} sec in this phase"
                if prior_hrs > 0:
                    bit += f", {prior_hrs}h already booked in earlier phases"
                bit += ")"
                fac_bits.append(bit)
            reasons.append("Heaviest planned faculty load in this phase: " + "; ".join(fac_bits) + ".")

        if next_level == "locked":
            impact = (
                f"Keep your {locked_cnt} pinned section(s) fixed and release only the {suggested_cnt} auto-suggested "
                f"section(s) in {friendly_phase} for automatic reassignment in this schedule. "
                f"Your saved Load Plan will NOT be modified."
            )
        else:
            total_planned = locked_cnt + suggested_cnt
            impact = (
                f"Release all {total_planned} planned section(s) in {friendly_phase} so the solver can place them "
                f"and assign faculty automatically for this schedule. Your saved Load Plan will NOT be modified."
            )
        return reasons, impact

    def _request_relaxation_approval(self, kind, phase_name, phase_key, title, summary, reasons, impact):
        """Pause the solver thread and ask the user whether to allow a relaxation.

        Returns 'allow', 'stop', or 'cancelled'.
        """
        if not self.process_id or self._auto_approve_relaxations:
            return "allow"

        evt = threading.Event()
        approval_id = str(uuid.uuid4())
        entry = {
            "id": approval_id,
            "kind": kind,
            "phase": phase_name,
            "phaseKey": phase_key,
            "title": title,
            "summary": summary,
            "reasons": reasons,
            "impact": impact,
            "event": evt,
            "decision": None,
        }
        pending_approvals[self.process_id] = entry

        cur_phase = phase_state.get(self.process_id, {})
        self.update_phase(
            cur_phase.get("phase", 0),
            cur_phase.get("totalPhases", 7),
            phase_name,
            detail="Paused — waiting for your approval to relax constraints…",
            phase_key=phase_key,
        )

        # Wait in short slices so Stop/Cancel unblocks immediately (15 min safety cap)
        waited = 0.0
        try:
            while not evt.wait(timeout=0.5):
                waited += 0.5
                if self.is_cancelled():
                    return "cancelled"
                if waited >= 900.0:
                    logger.warning("Approval request %s timed out after 15m — stopping solve", approval_id)
                    return "stop"
            if self.is_cancelled():
                return "cancelled"
            decision = entry.get("decision") or "stop"
            if decision == "allow_all":
                self._auto_approve_relaxations = True
                return "allow"
            return "allow" if decision == "allow" else "stop"
        finally:
            if pending_approvals.get(self.process_id) is entry:
                pending_approvals.pop(self.process_id, None)

    def _filter_by_semester(self, courses, semester_filter):
        """Filter `courses` down to `semester_filter`, loudly.

        The comparison itself used to be `c.get('semester', '1st Semester')
        == semester_filter` inline -- meaning any course with NO 'semester'
        field at all silently counted as '1st Semester' with no trace. That
        course would then ALWAYS be pulled into a 1st Semester run and NEVER
        into 2nd Semester or Midyear, regardless of which term it actually
        belongs to, and nothing would tell you why a run looked short a
        course. Same filtering behavior, but the gap is now visible.
        """
        if not semester_filter:
            self.untagged_semester_courses = []
            return courses

        untagged = [c for c in courses if not c.get('semester')]
        self.untagged_semester_courses = untagged
        if untagged:
            codes = ', '.join(c.get('courseCode', '?') for c in untagged[:15])
            more = f" (+{len(untagged) - 15} more)" if len(untagged) > 15 else ""
            logger.warning(
                "%d course(s) have no 'semester' field set and are being "
                "treated as '1st Semester' by default -- they will NEVER "
                "match a '2nd Semester' or 'Midyear' filter until tagged. "
                "Affected: %s%s",
                len(untagged), codes, more,
            )

        filtered = [c for c in courses if c.get('semester', '1st Semester') == semester_filter]
        logger.info(f"Filtered to {len(filtered)} courses for semester: {semester_filter}")
        return filtered

    def load_data(self, semester_filter=None, department="CCS"):
        self.update_progress(2)
        self.update_phase(0, 7, "Preparing data…", detail="Loading courses and scheduling policy…")
        self.department = department
        # Ensure caches are fresh
        load_all_caches()
        
        courses = get_courses(department)
        self.policy = get_policy(refresh=True, department=department)
        
        self.semester_filter = semester_filter
        courses = self._filter_by_semester(courses, semester_filter)
        
        self.all_courses = self.prioritize_and_partition_courses(courses)
        
        self.update_progress(7)
        self.update_phase(0, 7, "Preparing data…", detail=f"Loaded {len(self.all_courses)} courses — loading rooms…")
        self.rooms = get_rooms(department)
        self.normalized_rooms = {}
        for k, v in self.rooms.items():
            self.normalized_rooms[k.lower()] = v
            random.shuffle(self.normalized_rooms[k.lower()])

        self.update_progress(11)
        self.update_phase(0, 7, "Preparing data…", detail="Configuring time slots and teaching days…")
        self.time_settings = get_time(department)
        
        self.update_progress(13)
        self.days = get_days(department)
        self.setup_time_parameters()
        self.update_progress(15)
        self.update_phase(0, 7, "Starting solver…", detail=f"{len(self.all_courses)} courses ready to schedule")

    def load_data_for_program(self, program, selected_rooms, semester_filter=None, department="CCS"):
        """Load data scoped to a single program with coordinator-selected rooms.
        
        Parameters
        ----------
        program : str
            The program code (e.g., 'BSIT', 'BSCS').
        selected_rooms : dict
            Coordinator-selected rooms, e.g. {"lecture": ["CL1","CL2"], "lab": ["Lab1"]}.
        semester_filter : str, optional
            Filter courses by semester name.
        """
        self.update_progress(5)
        self.department = department
        load_all_caches()

        courses = get_courses(department)
        self.policy = get_policy(refresh=True, department=department)

        # Filter to this program only
        courses = [c for c in courses if c.get('program') == program]
        logger.info(f"Coordinator solve: {len(courses)} courses for program {program} ({department})")

        self.semester_filter = semester_filter
        courses = self._filter_by_semester(courses, semester_filter)

        self.all_courses = self.prioritize_and_partition_courses(courses)

        self.update_progress(15)
        # Use coordinator-selected rooms instead of global rooms
        self.rooms = selected_rooms if selected_rooms else get_rooms(department)
        self.normalized_rooms = {}
        for k, v in self.rooms.items():
            self.normalized_rooms[k.lower()] = v if isinstance(v, list) else []
            random.shuffle(self.normalized_rooms[k.lower()])

        self.update_progress(35)
        self.time_settings = get_time(department)

        self.update_progress(45)
        self.days = get_days(department)
        self.setup_time_parameters()
        self.update_progress(50)
        
    def prioritize_and_partition_courses(self, courses):
        categorized = defaultdict(list)
        result = []
        
        major_phases = {
            1: SchedulingPhase.MAJORS_Y1, 
            2: SchedulingPhase.MAJORS_Y2,
            3: SchedulingPhase.MAJORS_Y3, 
            4: SchedulingPhase.MAJORS_Y4
        }
        
        for course in courses:
            code = course['courseCode'].upper()
            yr = int(course.get('yearLevel', 1))
            
            try:
                lec = float(course.get('unitsLecture', 0))
                lab = float(course.get('unitsLab', 0))
            except (ValueError, TypeError):
                lec, lab = 0, 0
                
            cat_key = self.classify(code)
            if cat_key == "NSTP":
                phase = SchedulingPhase.NSTP
            elif cat_key == "GEC":
                phase = SchedulingPhase.GEC_MAT
            elif cat_key == "PE":
                phase = SchedulingPhase.PE
            else:
                phase = major_phases.get(yr, SchedulingPhase.MAJORS_Y1)
            
            # Priority Score: Labs first, then high block count, then unit load
            p_score = ((0 if lab == 0 else 1000) + int(course.get('blocks', 1)) * 100 + (lec + lab) * 10)
            categorized[phase].append((p_score, course))
            
        for phase in sorted(categorized.keys(), key=lambda p: p.value):
            courses_list = categorized[phase]
            courses_list.sort(key=lambda x: x[0], reverse=True) 
            for _, course in courses_list: 
                result.append((phase, course))
            
        return result
    
    def setup_time_parameters(self):
        s = self.time_settings.get("start_time", 7)
        e = self.time_settings.get("end_time", 21)
        self.start_t = float(s)
        self.end_t = float(e)
        self.inc_hr = 0.5 
        self.slots_per_day = int((self.end_t - self.start_t) / self.inc_hr)
        self.total_inc = self.slots_per_day * len(self.days)
        
        # Configurable lunch break (default 11:30 AM – 12:30 PM)
        l_start, l_end = policy_lunch_window(self.policy)
        self.lunch_start_hr = l_start
        self.lunch_end_hr = l_end
        self.lunch_slots = set()
        cur_h = l_start
        while cur_h < l_end - 1e-6:
            idx = int(round((cur_h - self.start_t) / self.inc_hr))
            if 0 <= idx < self.slots_per_day:
                self.lunch_slots.add(idx)
            cur_h += self.inc_hr

        # GEC/NSTP strict block-start times, as clock hours rather than raw
        # slot numbers. Converted to offsets HERE (once, when start_t/end_t/
        # slots_per_day are actually known) the same way lunch is above,
        # instead of being baked in as slot numbers that silently assumed a
        # 7am start. At the 7am-9pm default these reproduce today's hardcoded
        # [0,3,6,11,14,17,21,24] / [4,12,16] exactly.
        #
        # The start times themselves now come from the scheduling policy
        # (Settings -> Scheduling Policy); defaults are the values above.
        self._compile_policy()
        self.gec_strict_offsets = self._cat_rt["GEC"]["start_offsets"] or []
        self.nstp_strict_offsets = self._cat_rt["NSTP"]["start_offsets"] or []

    def _clock_hours_to_offsets(self, label, clock_hours):
        """Convert fixed block-start clock hours into slot offsets for the
        CURRENTLY configured start_t/end_t/slots_per_day.

        A block that no longer fits (off-grid, or outside the configured
        operating hours) is dropped rather than silently producing a bad
        offset — loudly, so a narrowed time window doesn't quietly lose a
        GEC/NSTP placement with no trace of why.
        """
        def fmt_hr(h):
            hh = int(h); mm = int(round((h - hh) * 60))
            ap = "AM" if hh < 12 else "PM"
            hh12 = hh % 12 or 12
            return f"{hh12}:{mm:02d}{ap}"

        offsets = []
        for hr in clock_hours:
            raw = (hr - self.start_t) / self.inc_hr
            off = round(raw)
            if abs(raw - off) > 1e-6:
                logger.warning(
                    "%s %s block excluded — not aligned to the %d-minute grid "
                    "given start time %s.",
                    label, fmt_hr(hr), int(self.inc_hr * 60), fmt_hr(self.start_t))
                continue
            if off < 0 or off >= self.slots_per_day:
                logger.warning(
                    "%s %s block excluded — current operating hours are %s to %s.",
                    label, fmt_hr(hr), fmt_hr(self.start_t), fmt_hr(self.end_t))
                continue
            offsets.append(off)
        return offsets

    def _data_fingerprint(self, extra=None):
        """Hash of what a placement depends on, so a retry can tell the data changed under it.
        `extra` is other programs' approved classes (coordinator runs): if one of them was approved
        or withdrawn since, the earlier attempt may no longer fit."""
        courses = sorted(json.dumps(c, sort_keys=True, default=str) for _, c in (self.all_courses or []))
        rooms = {k: sorted(v) for k, v in (self.rooms or {}).items()}
        booked = sorted("|".join(str(e.get(k)) for k in ("program", "year", "block", "courseCode", "day", "period", "room"))
                        for e in (extra or []))
        blob = json.dumps({"c": courses, "r": rooms, "d": list(self.days or []), "x": booked,
                           "t": [getattr(self, "start_t", None), getattr(self, "end_t", None)]},
                          sort_keys=True, default=str)
        return hashlib.md5(blob.encode()).hexdigest()

    def apply_policy_override(self, override):
        """Use the saved placement rules plus this run's exceptions ({group: {setting: value}}) for this
        run only. Nothing is saved. Returns None, or a readable message when the exceptions are invalid."""
        pol, errors = check_policy_override(
            override, self.days or [], self.start_t, self.end_t,
            department=getattr(self, "department", "CCS"),
        )
        if errors:
            return " ".join(errors)
        self.policy = pol
        self._compile_policy()
        self._policy_override = copy.deepcopy(override)
        return None

    @staticmethod
    def _sections_of(courses):
        """{(program, year, block letter)} for every section of these courses."""
        keys = set()
        for c in courses:
            try: yr = int(c.get("yearLevel") or 1)
            except (TypeError, ValueError): yr = 1
            try: n = max(1, int(c.get("blocks", 1)))
            except (TypeError, ValueError): n = 1
            for b in range(n):
                keys.add((c.get("program") or "", yr, chr(ord("A") + b)))
        return keys

    def _analyze_phase_failure(self, phase, courses, order=None, placed=None):
        """Analyzes why a specific phase failed to generate and returns a diagnostic payload.

        `order` is the phase order this run used (list of SchedulingPhase). It
        lets us offer "run this phase first" with a ready-made order. `placed` is every class
        placed so far in this run (manual, carried over, and earlier phases); it is stored so a
        retry can continue from here, and used to find which earlier phase is in the way."""
        phase_name = phase.name
        phase_label = PHASE_LABELS.get(phase_name, phase_name)
        total_sections = sum(int(c.get('blocks', 1)) for c in courses)
        lec_rooms = len(self.rooms.get('lecture', []))
        lab_rooms = len(self.rooms.get('lab', []))
        
        reasons = []
        suggestions = []

        last_status = getattr(self, '_last_phase_status', None)
        timed_out = last_status == cp_model.UNKNOWN
        if timed_out:
            # Previously this was reported identically to a proven
            # infeasibility, which sent users off adding rooms they did not
            # need. Say which one it actually was.
            reasons.append(
                f"{phase_name} ran out of solver time before finding a schedule "
                f"— this is a time budget problem, not necessarily an impossible one."
            )
            suggestions.append(
                "Re-run this phase on its own, or raise the phase time budget, "
                "before changing room or time settings."
            )

        from app.core.scheduling_policy import describe_category
        cat_key = self._phase_category(phase)
        cat_cfg = self.policy["categories"].get(cat_key, {})
        policy_txt = describe_category(cat_cfg) if cat_cfg else ""

        strict_on = []
        if cat_cfg.get("mergeBlocks") and cat_cfg.get("strictMerge"):
            strict_on.append("\u201cblocks must merge\u201d")
        if cat_cfg.get("strictLunch"):
            strict_on.append("\u201cnever overlap lunch\u201d")
        if cat_key == "PE" and cat_cfg.get("edgeRule") == "only":
            strict_on.append("\u201cstart or end of the day only\u201d")
        if strict_on:
            reasons.append(
                f"Strict rules are on for this group ({' and '.join(strict_on)}). "
                f"Strict rules are never relaxed, so they can make a schedule impossible.")
            reasons.extend(getattr(self, "_strict_notes", [])[:5])
            suggestions.insert(0, "Try turning the strict rules off in Settings -> Placement rules -> "
                                  "Merging and lunch, then generate again. You can switch them back on afterwards.")

        if phase_name == "GEC_MAT":
            reasons.append(f"GEC/MAT courses must follow the configured policy ({policy_txt}) across {total_sections} section block(s).")
            if lec_rooms <= 2:
                suggestions.append(f"You currently have only {lec_rooms} lecture room(s) assigned. Add at least 2-3 more lecture rooms.")
            suggestions.append("Check if GEC/MAT courses have duplicate block entries or tight time settings.")
            suggestions.append("Loosen the GEC & MAT rule in Settings -> Scheduling Policy (more days / pairs, fewer fixed start times).")

        elif phase_name == "NSTP":
            reasons.append(f"NSTP courses are restricted by the configured policy ({policy_txt}).")
            suggestions.append("Add more lecture rooms, or allow more days / start times for NSTP in Settings -> Scheduling Policy.")

        elif "MAJORS" in phase_name:
            reasons.append(f"{phase_name} has {total_sections} major section(s) competing for limited specialized rooms.")
            if lab_rooms == 0:
                suggestions.append("No lab rooms are selected. Select dedicated lab rooms for major courses.")
            else:
                suggestions.append("Select additional lecture/lab rooms to resolve section scheduling collisions.")
            if not cat_cfg.get("allowRelaxation", True):
                suggestions.append("Turn on 'Allow relaxation' for Major courses in Settings -> Scheduling Policy.")

        else:
            reasons.append(f"Could not find valid non-overlapping time slots for {len(courses)} courses in {phase_name}.")
            suggestions.append("Increase operating hours in Settings or add more available rooms.")

        if self._locked_events:
            suggestions.append(
                f"{len(self._locked_events)} manually placed session(s) are locked in place and may be "
                f"blocking the remaining classes - try moving or skipping some manual placements.")

        # ── Structured fixes: what the modal offers as buttons ───────────────
        cat_label = cat_cfg.get("label") or cat_key
        fixes = []

        # Strict rules are hard limits that are never relaxed.
        strict_patch, strict_names = {}, []
        if cat_cfg.get("mergeBlocks") and cat_cfg.get("strictMerge"):
            strict_patch["strictMerge"] = False
            strict_names.append("blocks must merge")
        if cat_cfg.get("strictLunch"):
            strict_patch["strictLunch"] = False
            strict_names.append("never overlap lunch")
        if cat_key == "PE" and cat_cfg.get("edgeRule") == "only":
            strict_patch["edgeRule"] = "prefer"
            strict_names.append("start or end of the day only")
        strict_fix = None
        if strict_patch:
            quoted = " and ".join("\u201c" + n + "\u201d" for n in strict_names)
            strict_fix = _fix(
                "relax_strict", "policy_patch",
                f"Turn off the strict rules for {cat_label}",
                f"Stops treating {quoted} as hard limits for "
                f"{cat_label} courses. The solver still tries to follow them where it can. "
                f"You can switch them back on in Settings afterwards.",
                risk="setting", category=cat_key, patch=strict_patch)

        # Phase order: each phase only gets the room time earlier phases left.
        order_fix = None
        if order:
            names = [p.name for p in order]
            if phase_name in names and names.index(phase_name) > 0:
                pos = names.index(phase_name) + 1
                order_fix = _fix(
                    "run_first", "reorder_phase",
                    f"Run {phase_label} first",
                    f"Phases are solved one after another, and each one only gets the room time the earlier "
                    f"ones left over. {phase_label} runs {pos} of {len(names)} right now. Moving it to the "
                    f"front gives it the whole timetable, but a phase that now runs later may need attention "
                    f"instead.",
                    risk="order", phase=phase_name,
                    order=[phase_name] + [n for n in names if n != phase_name])

        # Template relaxation (only does anything when the group uses templates).
        relax_fix = None
        if cat_cfg.get("mode") == "templates" and not cat_cfg.get("allowRelaxation"):
            relax_fix = _fix(
                "allow_relaxation", "policy_patch",
                f"Let {cat_label} fall back to looser day patterns",
                f"When the mirrored day templates don't fit, the solver may use a looser pattern for "
                f"{cat_label} instead of failing. Anything it relaxes is listed in the schedule's "
                f"compliance report.",
                risk="setting", category=cat_key, patch={"allowRelaxation": True})

        # ── Progress so far: keep it, and find which earlier phase is in the way ──
        solved_phases = []
        for e in (placed or []):
            ph = e.get("_phase")
            if ph and ph not in [s["phase"] for s in solved_phases]:
                solved_phases.append({"phase": ph, "label": PHASE_LABELS.get(ph, ph), "events": 0})
        for e in (placed or []):
            for s in solved_phases:
                if s["phase"] == e.get("_phase"):
                    s["events"] += 1
        resumable = bool(self.process_id and solved_phases)
        if self.process_id and placed is not None:
            _store_partial(self.process_id, {
                "semester": self.semester_filter,
                "order": [p.name for p in order] if order else None,
                "failed_phase": phase_name,
                "events": copy.deepcopy(placed),
                "fingerprint": self._fingerprint0,
                "owner": self._owner,
                "department": effective_dept(getattr(self, "department", "CCS")),
            })

        free_fixes = []
        if resumable:
            sec = self._sections_of(courses)
            stats = {}
            for e in placed:
                ph = e.get("_phase")
                if not ph:
                    continue
                d = stats.setdefault(ph, {"events": 0, "hit": 0, "secs": set()})
                d["events"] += 1
                k = (e.get("program") or "", e.get("year"), e.get("block"))
                if k in sec:
                    d["hit"] += 1
                    d["secs"].add(k)
            ranked = sorted(stats.items(), key=lambda kv: (len(kv[1]["secs"]), kv[1]["hit"], kv[1]["events"]), reverse=True)
            overlapping = [kv for kv in ranked if kv[1]["secs"]][:2]
            for ph, d in (overlapping or ranked[:1]):
                lab = PHASE_LABELS.get(ph, ph)
                if d["secs"]:
                    why = (f"{lab} already holds time for {len(d['secs'])} of the {len(sec)} sections in this phase "
                           f"({d['hit']} classes).")
                else:
                    why = f"{lab} uses the most room time of what's placed so far ({d['events']} classes)."
                free_fixes.append(_fix(
                    f"free_{ph}", "free_phases", f"Move {lab} to make room",
                    f"{why} The solver places {phase_label} first, then fits {lab} back in around it. "
                    f"Everything else stays where it is. These classes aren't saved yet, so nothing you've "
                    f"reviewed is lost.",
                    risk="move", resumable=True, free_phases=[ph], phase=phase_name))

        for f in (strict_fix, relax_fix):
            if f and resumable:
                f["params"]["resumable"] = True

        # A timeout points at order/time first; a proof of impossibility at the rules first.
        # Freeing an earlier phase keeps progress, so it comes before a full reorder.
        primary = ([order_fix, strict_fix, relax_fix, *free_fixes] if timed_out
                   else [strict_fix, relax_fix, *free_fixes, order_fix])
        fixes.extend(f for f in primary if f)

        if self._locked_events:
            n = len(self._locked_events)
            fixes.append(_fix(
                "ignore_locked", "retry_without_locked",
                f"Try again without the {n} manual placement{'s' if n != 1 else ''}",
                "Runs the solver once ignoring your manually placed sessions. Your manual plan stays saved, "
                "so nothing is lost. Useful for checking whether a pinned session is the blocker.",
                count=n))

        placed_n = sum(s["events"] for s in solved_phases)
        fixes.append(_fix(
            "place_by_hand", "open_manual",
            f"Place {phase_label} by hand",
            (f"Opens manual placement with the {placed_n} class{'es' if placed_n != 1 else ''} already placed "
             f"kept in place and hidden from the list. You place only what's left, then the solver fills "
             f"in the rest.") if resumable else
            "Open manual placement, pin the sessions the solver can't fit, and let it fill in everything "
            "around them.",
            phase=phase_name, resumable=resumable))

        # Coordinator runs: how much of the selected room time other programs' approved schedules already hold.
        notes, crowded = [], None
        pb = self._prebooked
        if pb and pb.get("programs"):
            top = sorted(pb["programs"].items(), key=lambda kv: -kv[1])
            names = ", ".join(str(p) for p, _ in top[:4])
            pct = {rt: round(100 * used / cap) for rt, (used, cap) in pb["share"].items() if cap}
            if pct:
                crowded = max(pct.values()) >= 50
                notes.append({
                    "tone": "info", "title": "Approved schedules from other programs are in the way",
                    "text": (f"{names} already have approved schedules. Those classes are fixed and use "
                             + " and ".join(f"{v}% of the {k} room time you selected" for k, v in pct.items())
                             + ". Nothing you do here can move them.")})

        if not timed_out:
            start_t, end_t = getattr(self, "start_t", None), getattr(self, "end_t", None)
            if lec_rooms <= 2 or (cat_key == "MAJORS" and lab_rooms == 0) or crowded:
                if cat_key == "MAJORS" and lab_rooms == 0:
                    kind_word, have = "lab", lab_rooms
                else:
                    kind_word, have = "lecture", lec_rooms
                if crowded and not (cat_key == "MAJORS" and lab_rooms == 0):
                    fixes.append(_fix(
                        "add_rooms", "goto", "Select more rooms",
                        f"Approved schedules already hold most of the rooms you selected. More rooms gives "
                        f"{phase_label} somewhere to go.",
                        target="rooms"))
                else:
                    fixes.append(_fix(
                        "add_rooms", "goto", f"Add {kind_word} rooms",
                        f"{have} {kind_word} room{'s' if have != 1 else ''} configured. "
                        f"More rooms means fewer clashes between sections.",
                        target="rooms"))
            if start_t is not None and end_t is not None and (end_t - start_t) < 14:
                fixes.append(_fix(
                    "widen_hours", "goto", "Widen the school day",
                    f"Classes can only run {_fmt_clock(start_t)} to {_fmt_clock(end_t)}. More hours adds "
                    f"slots for every phase.",
                    target="hours"))
            if policy_txt:
                fixes.append(_fix(
                    "loosen_rule", "goto", f"Loosen the {cat_label} placement rule",
                    f"Right now: {policy_txt.rstrip('. ')}. More allowed days or start times gives the solver more room.",
                    target="policy"))

        if timed_out:
            title = f"{phase_label} ran out of solver time"
        else:
            title = f"{phase_label} can't be placed with the current rules"

        return _failure_payload(
            "timeout" if timed_out else "infeasible", title, reasons, suggestions, fixes,
            failed_phase=phase_name,
            phase_label=phase_label,
            solver_status=solver_status_name(last_status) if last_status is not None else None,
            timed_out=timed_out,
            course_count=len(courses),
            section_count=total_sections,
            locked_count=len(self._locked_events),
            solve_stats=[s for s in self.solve_stats if s["phase"] == phase_name],
            partial={"resumable": resumable, "process_id": self.process_id, "solved": solved_phases},
            notes=notes,
        )
            
    def solve(self):
        self.update_progress(52)
        phases = defaultdict(list)
        
        for phase, course in self.all_courses:
            phases[phase].append(course)
            
        # Manually placed (locked) sessions are already final; the solver
        # only fills in around them.
        combined_schedule = list(self._locked_events) + list(self._resumed_events)
        if self.phase_order:
            try:
                sorted_phases = validate_phase_order(self.phase_order)
            except ValueError as e:
                logger.warning(f"Invalid phase_order, falling back to default: {e}")
                sorted_phases = sorted(phases.keys(), key=lambda p: p.value)
        else:
            sorted_phases = sorted(phases.keys(), key=lambda p: p.value)
        total_p = len(sorted_phases)
        
        for i, phase in enumerate(sorted_phases, 1):
            if self.is_cancelled():
                logger.info(f"Solve {self.process_id} cancelled before phase check — stopping.")
                return "cancelled"

            p_courses = phases[phase]
            if not p_courses: continue

            friendly = self.PHASE_LABELS.get(phase.name, phase.name)
            base_prog = 15 + int(((i - 1) / total_p) * 75)
            end_prog = 15 + int((i / total_p) * 75)

            if phase.name in self._skip_phases:
                # Placed in the earlier attempt and kept: its classes are already fixed.
                logger.info("Phase %s kept from the earlier attempt - skipping", phase.name)
                self.update_phase(i, total_p, friendly, detail="Kept from previous attempt", phase_key=phase.name)
                self.update_progress(end_prog)
                continue
            
            logger.info(f"Starting Phase {phase.name}: {len(p_courses)} courses")
            self.update_progress(min(end_prog - 1, base_prog + 2))
            self.update_phase(
                i, total_p, friendly,
                detail=f"Solving {len(p_courses)} course{'s' if len(p_courses) != 1 else ''}…",
                phase_key=phase.name,
            )
            
            # Dynamic timeouts based on phase complexity.
            # Course count alone under-budgets phases whose courses carry many
            # blocks, so scale by the number of scheduling requirements too.
            req_count = 0
            for c in p_courses:
                b = int(c.get('blocks', 1))
                try:
                    l_u = float(c.get('unitsLecture', 0))
                    lb_u = float(c.get('unitsLab', 0))
                except (ValueError, TypeError):
                    l_u = lb_u = 0
                req_count += b * ((1 if l_u > 0 else 0) + (1 if lb_u > 0 else 0))

            base_timeout = 30 + (len(p_courses) * 2) + int(req_count * 0.75)
            if phase == SchedulingPhase.GEC_MAT: base_timeout += 60
            # PE now runs an actual objective search (weekend/edge/NSTP-
            # adjacent preference) instead of pure feasibility, which
            # generally eats more of its budget than a plain feasibility
            # check -- +90s total instead of +60s. Tune from the per-tag
            # hit-rate logged after each PE solve. [Plan B]
            if phase == SchedulingPhase.PE: base_timeout += 90
            if phase == SchedulingPhase.MAJORS_Y3: base_timeout += 90
            if ENABLE_MAJOR_TEMPLATES and self._cat_rt.get(
                    self._phase_category(phase), {}).get("mode") == "templates":
                base_timeout += 60
            logger.info("Phase %s budget: %ss (%d courses, %d requirements)",
                        phase.name, base_timeout, len(p_courses), req_count)

            if self.faculty_plan:
                levels = self._phase_plan_levels(p_courses, base_timeout)
                p_sched = None
                solved_level = None
                level_labels = {
                    "all": f"Solving {len(p_courses)} courses using saved Load Plan…",
                    "locked": f"Retrying {len(p_courses)} courses — keeping pinned assignments only…",
                    "none": f"Retrying {len(p_courses)} courses — releasing Load Plan locks for this phase…",
                }
                for lvl_idx, (level, lvl_timeout) in enumerate(levels):
                    if lvl_idx > 0:
                        prev_level = levels[lvl_idx - 1][0]
                        reasons, impact = self._explain_load_plan_conflict(p_courses, friendly, prev_level, level)
                        decision = self._request_relaxation_approval(
                            kind="load_plan",
                            phase_name=friendly,
                            phase_key=phase.name,
                            title=f"Load Plan relaxation needed in {friendly}",
                            summary=f"{friendly} couldn't fit with all planned assignments intact.",
                            reasons=reasons,
                            impact=impact,
                        )
                        if decision == "cancelled":
                            return "cancelled"
                        if decision != "allow":
                            self._declined_relaxation = {
                                "phase": friendly,
                                "title": f"Stopped at {friendly} — Load Plan relaxation declined",
                                "reasons": reasons,
                            }
                            break
                    self._plan_level = level
                    if lvl_idx == 0 and level == "none":
                        detail_text = f"Solving {len(p_courses)} course{'s' if len(p_courses) != 1 else ''}…"
                    else:
                        detail_text = level_labels.get(level, f"Solving {len(p_courses)} courses…")
                    self.update_phase(
                        i, total_p, friendly,
                        detail=detail_text,
                        phase_key=phase.name,
                    )
                    if lvl_idx > 0:
                        self.update_progress(min(end_prog - 1, base_prog + 2 + lvl_idx * 2))
                    p_sched = self.solve_phase_logic(p_courses, phase, lvl_timeout)
                    if p_sched == "cancelled":
                        return "cancelled"
                    if p_sched is not None:
                        solved_level = level
                        break
                    if self._declined_relaxation:
                        break
                    logger.warning(
                        "Phase %s could not solve at plan level '%s'; falling back",
                        phase.name, level,
                    )
                self._plan_level = "all"
                if solved_level is not None:
                    self.phase_plan_levels[phase.name] = solved_level
                    if solved_level != levels[0][0]:
                        self._record_phase_releases(p_courses, solved_level)
            else:
                p_sched = self.solve_phase_logic(p_courses, phase, base_timeout)
                if p_sched == "cancelled":
                    return "cancelled"

            if p_sched is None:
                logger.error(f"Failed Phase {phase.name}")
                if self._declined_relaxation:
                    decl = self._declined_relaxation
                    return _failure_payload(
                        phase.name,
                        decl["title"],
                        decl["reasons"],
                        [
                            "Open Load Plan to adjust the conflicting faculty assignments, or run again and allow relaxation for this phase.",
                        ],
                        fixes=[
                            _fix(
                                "retry",
                                "retry",
                                "Try again",
                                "Re-run generation after adjusting your Load Plan or settings.",
                                recommended=True,
                            )
                        ],
                    )
                if self.faculty_plan and self.strict_load_plan:
                    return _failure_payload(
                        phase.name,
                        f"Strict Load Plan stopped at {friendly}",
                        [
                            f"Could not place all {len(p_courses)} course(s) in {friendly} while strictly honoring every planned faculty assignment.",
                            "No planned assignments were overridden and your saved Load Plan was not modified.",
                        ],
                        [
                            "Open Load Plan and redistribute sections from heavily loaded or overlapping faculty in this phase.",
                            "Or turn off Strict mode to allow the solver to automatically reassign only the conflicting sections.",
                        ],
                        fixes=[
                            _fix(
                                "retry",
                                "retry",
                                "Adjust Load Plan or disable Strict mode",
                                "Rebalance the conflicting sections in Open Load Plan, or uncheck Strict mode and regenerate.",
                                recommended=True,
                            )
                        ],
                    )
                return self._analyze_phase_failure(phase, p_courses, sorted_phases, combined_schedule)

            for _e in p_sched:
                _e["_phase"] = phase.name      # lets a retry keep or re-solve this phase; stripped at the end
            combined_schedule.extend(p_sched)
            self.update_progress(end_prog)
            
        # NOTE: Internal tracking keys (_start_slot, _duration, _room_type,
        # _room_idx) are intentionally kept here so that FacultyAssigner can
        # use them for double-booking detection. They are stripped in
        # generate_schedule() after faculty assignment is complete.
        return combined_schedule

    def solve_phase_logic(self, phase_courses, phase, timeout):
        """Try the phase at successively relaxed tiers.

        Tier 0 is the strict four-template pattern. A phase that is *proved*
        infeasible drops to the next tier immediately; a phase that times out
        (UNKNOWN) jumps straight to the legacy formulation, which is known to
        be solvable. Anything relaxed is logged, never silently swapped.
        """
        cat = self._cat_rt.get(self._phase_category(phase), {})
        uses_templates = (ENABLE_MAJOR_TEMPLATES and cat.get("mode") == "templates"
                          and bool(cat.get("templates")))
        max_tier = (MAJOR_TEMPLATE_TIERS - 1) if (uses_templates and cat.get("relax")) else 0

        tier = 0
        friendly = self.PHASE_LABELS.get(phase.name, phase.name)
        while tier <= max_tier:
            snapshot = (self.practicum_load_early_week, self.practicum_load_late_week)
            self._relax_tier = tier
            if tier > 0 and self.process_id:
                cur_phase = phase_state.get(self.process_id, {})
                tier_msg = (
                    "Relaxing to Tier 1 (allowing full-day single-block placement)…"
                    if tier == 1
                    else "Relaxing to Tier 2 (dropping strict mirrored-day templates)…"
                )
                self.update_phase(
                    cur_phase.get("phase", 0),
                    cur_phase.get("totalPhases", 7),
                    friendly,
                    detail=tier_msg,
                    phase_key=phase.name,
                )

            sched, status = self._build_and_solve(phase_courses, phase, timeout, tier)
            if sched is not None:
                if tier > 0:
                    reason_msg = (
                        "Allowed full-day single-block placement on any active day (Tier 1 relaxation)"
                        if tier == 1
                        else "Dropped strict mirrored-day templates and used flexible placement (Tier 2 relaxation)"
                    )
                    logger.warning("Phase %s solved at RELAXED tier %d — %s", phase.name, tier, reason_msg)
                    self.relaxed_phases.append({"phase": phase.name, "tier": tier, "reason": reason_msg})
                self._relax_tier = 0
                return sched

            # rebuild state that model construction mutates
            self.practicum_load_early_week, self.practicum_load_late_week = snapshot

            if tier == max_tier:
                break
            next_tier = 2 if (status == cp_model.UNKNOWN and max_tier >= 2) else (tier + 1)
            if self.faculty_plan:
                why_text = (
                    f"{friendly} hit the {timeout}s time budget under strict mirrored-day templates (Tier {tier})."
                    if status == cp_model.UNKNOWN
                    else f"{friendly} is infeasible under strict mirrored-day templates (Tier {tier}) with the current rooms and planned loads."
                )
                impact_text = (
                    f"Tier 1 allows full-day single-block placement on any active day in {friendly} while keeping your Load Plan intact."
                    if next_tier == 1
                    else f"Tier 2 drops strict mirrored-day templates in {friendly} and uses flexible placement while keeping your Load Plan intact."
                )
                decision = self._request_relaxation_approval(
                    kind="template_tier",
                    phase_name=friendly,
                    phase_key=phase.name,
                    title=f"Template relaxation needed in {friendly}",
                    summary=f"{friendly} needs flexible day templates (Tier {next_tier}) to fit your Load Plan.",
                    reasons=[why_text],
                    impact=impact_text,
                )
                if decision == "cancelled":
                    self._relax_tier = 0
                    return "cancelled"
                if decision != "allow":
                    self._declined_relaxation = {
                        "phase": friendly,
                        "title": f"Stopped at {friendly} — Template relaxation declined",
                        "reasons": [why_text],
                    }
                    break
            if status == cp_model.UNKNOWN and max_tier >= 2:
                logger.warning(
                    "Phase %s hit the %ss budget at tier %d — falling back to legacy placement",
                    phase.name, timeout, tier)
                tier = 2
            else:
                logger.warning(
                    "Phase %s infeasible at tier %d (%s) — relaxing",
                    phase.name, tier,
                    solver_status_name(status))
                tier += 1

        self._relax_tier = 0
        self._last_phase_status = status
        return None

    def _build_and_solve(self, phase_courses, phase, timeout, tier):
        model = cp_model.CpModel()
        solver = cp_model.CpSolver()
        
        phase_sessions = []
        section_intervals = defaultdict(list)
        room_intervals = defaultdict(list)
        # Reset PE's transient soft-preference state for this build. Only
        # populated (create_constrained_session/create_shared_session) and
        # only consulted (below) when phase == PE. [Plan B]
        self._pe_objective_terms = []
        self._pe_objective_expr_terms = []
        self._soft_terms = []
        self._soft_stats = []
        self._strict_notes = []
        
        self._add_room_blockages(model, room_intervals)

        for course in phase_courses:
            sessions = self.create_course_sessions(model, course, section_intervals, room_intervals)
            if sessions is None:
                logger.warning("Phase %s tier %d: no domain for %s",
                               phase.name, tier, course.get('courseCode'))
                return None, cp_model.INFEASIBLE
            phase_sessions.extend(sessions)

        # Apply Global Non-Overlap Constraints
        for ints in section_intervals.values(): model.AddNoOverlap(ints)
        for ints in room_intervals.values(): model.AddNoOverlap(ints)
        self._add_faculty_constraints(model, phase_sessions, soft_terms=self._soft_terms)
        
        self.add_room_consistency(model, phase_sessions)
        self._add_block_symmetry_breaking(model, phase_sessions)

        # PE is the one phase with an objective instead of pure feasibility —
        # steer toward weekend / day-edge / NSTP-adjacent placements without
        # making any of them a hard requirement. [Plan B]
        # Policy-driven soft preferences (spread across days). Time-of-day
        # terms were already added per requirement while the sessions were built.
        self._add_spread_terms(model, phase_sessions, self._phase_category(phase))

        objective_terms = []
        if phase == SchedulingPhase.PE:
            objective_terms.extend(self._pe_objective_expr_terms)
        objective_terms.extend(self._soft_terms)
        # PE already solves with an objective in one stage. Other phases only get
        # their soft terms AFTER a valid schedule exists (see below).
        two_stage = bool(self._soft_terms) and phase != SchedulingPhase.PE
        if objective_terms and not two_stage:
            model.Maximize(sum(objective_terms))
        if self._soft_terms and not two_stage:
            solver.parameters.relative_gap_limit = SOFT_GAP_LIMIT
        
        solver.parameters.max_time_in_seconds = float(timeout)
        
        # Auto-detect CPU cores (capped at 4), with ORTOOLS_WORKERS env override
        # for fractional-vCPU containers (e.g. Northflank Sandbox 0.2 vCPU).
        import os
        env_workers = os.getenv("ORTOOLS_WORKERS", "").strip()
        if env_workers.isdigit() and int(env_workers) >= 1:
            solver.parameters.num_search_workers = min(int(env_workers), 4)
        else:
            available_cores = os.cpu_count() or 2
            solver.parameters.num_search_workers = min(available_cores, 4)
        
        status = solver.Solve(model)
        if two_stage and status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            solver, status = self._improve_with_soft_objective(
                model, solver, status, objective_terms, timeout, solver.parameters.num_search_workers)
        self._log_solve_stats(phase, tier, model, solver, status)

        if self._soft_stats and status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            tod = [lit for kind, lit in self._soft_stats if kind == "time"]
            if tod:
                logger.info("Phase %s time-of-day preference: %d/%d placed in the preferred window",
                            phase.name, sum(1 for lit in tod if solver.Value(lit)), len(tod))
            for kind, var in self._soft_stats:
                if kind == "spread":
                    logger.info("Phase %s busiest day carries %d slots (spread across days)",
                                phase.name, solver.Value(var))

        if (phase == SchedulingPhase.PE and self._pe_objective_terms
                and status in (cp_model.OPTIMAL, cp_model.FEASIBLE)):
            total = len(self._pe_objective_terms)
            hits = {"weekend": 0, "edge": 0, "nstp_adj": 0}
            for entry in self._pe_objective_terms:
                for tag in hits:
                    if solver.Value(entry[tag]):
                        hits[tag] += 1
            logger.info(
                "PE preference summary: weekend %d/%d, edge %d/%d, NSTP-adjacent %d/%d "
                "(weights: weekend=%d edge=%d nstp_adj=%d, objective=%s)",
                hits["weekend"], total, hits["edge"], total, hits["nstp_adj"], total,
                PE_WEIGHT_WEEKEND, PE_WEIGHT_EDGE, PE_WEIGHT_NSTP_ADJACENT,
                solver.ObjectiveValue() if status == cp_model.OPTIMAL else "n/a (feasible only)",
            )
        
        if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            sched = self.extract_phase_solution(solver, phase_sessions)
            self.update_occupancy_from_schedule(sched)
            return sched, status
        else:
            return None, status

    def _add_room_blockages(self, model, room_intervals):
        """Fixed intervals for every room slot already taken (earlier phases,
        approved schedules). Shared by the phase builder and the section repair."""
        # Add "Blockages" for slots already taken by previous phases
        for (r_type, r_idx), slots in self.occupied_slots.items():
            if not slots: continue
            
            room_name = None
            try:
                room_name = self.normalized_rooms[r_type][r_idx]
            except IndexError:
                continue
                
            sorted_slots = sorted(list(slots))
            s_start = sorted_slots[0]
            curr = sorted_slots[0]
            
            def add_blockage(start, length):
                blk = model.NewFixedSizeIntervalVar(start, length, f"blk_{r_type}_{r_idx}_{start}")
                room_intervals[room_name].append(blk)

            for slot in sorted_slots[1:]:
                if slot == curr + 1: 
                    curr = slot
                else:
                    add_blockage(s_start, curr - s_start + 1)
                    s_start = slot
                    curr = slot
            add_blockage(s_start, curr - s_start + 1)

    def solve_single_section(self, course, blk, hook=None, timeout=4.0, tier=0):
        """Re-place ONE block of a course through the normal session builders, so
        mirrored-day templates, room consistency, daily limits and section /
        room no-overlap all apply exactly as in the main solve.

        The block's old slots must already be freed from section_occupied /
        occupied_slots by the caller. `hook(model, sessions)` may add extra
        constraints (used by schedule_repair to tie the times to one faculty).
        Returns the new events (same shape as a phase solution) or None.
        """
        import os
        model = cp_model.CpModel()
        solver = cp_model.CpSolver()
        section_intervals = defaultdict(list)
        room_intervals = defaultdict(list)
        self._pe_objective_terms = []
        self._pe_objective_expr_terms = []
        snapshot = (self.practicum_load_early_week, self.practicum_load_late_week)
        prev_tier = getattr(self, "_relax_tier", 0)
        self._relax_tier = tier
        self._only_blocks = {blk}
        try:
            self._add_room_blockages(model, room_intervals)
            sessions = self.create_course_sessions(model, course, section_intervals, room_intervals)
        finally:
            self._only_blocks = None
            self._relax_tier = prev_tier
            self.practicum_load_early_week, self.practicum_load_late_week = snapshot
        if not sessions:
            return None
        for ints in section_intervals.values():
            model.AddNoOverlap(ints)
        for ints in room_intervals.values():
            model.AddNoOverlap(ints)
        self._add_faculty_constraints(model, sessions)
        self.add_room_consistency(model, sessions)
        if hook is not None:
            hook(model, sessions)
        solver.parameters.max_time_in_seconds = float(timeout)
        env_workers = os.getenv("ORTOOLS_WORKERS", "").strip()
        if env_workers.isdigit() and int(env_workers) >= 1:
            solver.parameters.num_search_workers = min(int(env_workers), 4)
        else:
            solver.parameters.num_search_workers = max(1, min(os.cpu_count() or 2, 4))
        status = solver.Solve(model)
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return None
        return self.extract_phase_solution(solver, sessions)

    def get_valid_domain(self, course, sess_type, duration_slots, occupied_slots, 
                        is_gec, is_nstp, is_pe, is_practicum, practicum_window=None):
        
        primary_domain = []   # Preferred slots (No lunch conflict)
        secondary_domain = [] # Fallback slots
        
        yr = int(course.get('yearLevel', 1))
        is_y3_lab = (yr == 3 and sess_type == 'lab')
        code = course.get("courseCode", "")
        if not is_practicum:
            rt = (self.cat_rt(code) if (sess_type == "lecture" or is_gec or is_nstp or is_pe)
                  else self._cat_rt.get("MAJORS", self.cat_rt(code)))
        else:
            rt = {}

        allowed_days = rt.get("allowed_days")
        fixed_offsets = rt.get("start_offsets")

        for day_idx in range(len(self.days)):
            base = day_idx * self.slots_per_day
            
            if is_practicum:
                if practicum_window is not None:
                    if practicum_window == 0 and day_idx > 2: continue
                    if practicum_window == 1 and day_idx < 3: continue
            else:
                if allowed_days is not None and day_idx not in allowed_days:
                    continue

            if not is_practicum and fixed_offsets is not None:
                allowed_offsets = fixed_offsets
            else:
                # Open domain -- any offset that fits the day and doesn't
                # collide with existing occupancy. For PE, weekend / day-edge /
                # NSTP-adjacent preferences are scored softly in the PE phase
                # objective rather than hard-filtered here. [Plan B]
                allowed_offsets = range(0, self.slots_per_day - duration_slots + 1)

            # "Only mornings / only afternoons" (Settings -> time of day, set
            # to Only): a hard filter on when a class may START.
            if not is_practicum and rt.get("time_strict") and rt.get("time_window"):
                tw_lo, tw_hi = rt["time_window"]
                allowed_offsets = [o for o in allowed_offsets if tw_lo <= o < tw_hi]


            for offset in allowed_offsets:
                start_slot = base + offset
                if start_slot + duration_slots > (day_idx + 1) * self.slots_per_day: continue
                
                slot_range = set(range(start_slot, start_slot + duration_slots))
                if slot_range.intersection(occupied_slots): continue
                
                has_lunch_conflict = False
                for s in range(start_slot, start_slot + duration_slots):
                    day_local_slot = s % self.slots_per_day
                    if day_local_slot in self.lunch_slots:
                        has_lunch_conflict = True
                        break
                
                # Strict lunch (Settings -> Placement rules): a class may never touch the
                # 11:30-12:30 break. Left off, lunch is only a preference.
                if has_lunch_conflict and rt.get("strict_lunch"):
                    continue

                is_preferred_day = True
                if is_y3_lab and day_idx > 3: 
                    is_preferred_day = False
                
                if not has_lunch_conflict and is_preferred_day:
                    primary_domain.append(start_slot)
                else:
                    secondary_domain.append(start_slot)
        
        return primary_domain + secondary_domain

    # ── Soft preferences from the placement policy ──────────────────────────

    def _note_strict_merge(self, code, blk, blk_next):
        """A group set to 'blocks must merge' could not put two blocks in one shared
        time and room. Normally we would quietly schedule them separately; strict
        mode refuses, and says why."""
        msg = f"{code}: blocks {blk} and {blk_next} could not share one time and room"
        logger.warning("Strict merge: %s", msg)
        if msg not in self._strict_notes:
            self._strict_notes.append(msg)

    def _improve_with_soft_objective(self, model, first_solver, first_status,
                                     objective_terms, timeout, workers):
        """Stage 2: starting from the valid schedule `first_solver` found, try to
        raise the soft score (preferred time of day, evenly spread days) within a
        short budget. Returns the (solver, status) to extract from: the improved
        one, or the original if stage 2 finds nothing usable."""
        try:
            for i in range(len(model.Proto().variables)):
                v = model.GetIntVarFromProtoIndex(i)
                model.AddHint(v, first_solver.Value(v))
            model.Maximize(sum(objective_terms))
            s2 = cp_model.CpSolver()
            s2.parameters.max_time_in_seconds = float(min(SOFT_IMPROVE_SECONDS, timeout))
            s2.parameters.num_search_workers = workers
            s2.parameters.relative_gap_limit = SOFT_GAP_LIMIT
            st2 = s2.Solve(model)
            if st2 in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                return s2, st2
            logger.info("Soft-preference pass found nothing better; keeping the first valid schedule")
        except Exception as e:  # noqa: BLE001 - preferences must never break a solve
            logger.warning("Soft-preference pass skipped (%s); keeping the first valid schedule", e)
        return first_solver, first_status

    def _add_time_pref_lit(self, model, off_var, tag, rt):
        """Reward `off_var` (a class's intra-day START offset) landing inside the
        category's preferred time-of-day window. No-op unless the category has a
        *soft* window (strict windows are hard filters in the domains)."""
        tw = rt.get("time_window") if rt else None
        if not tw or rt.get("time_strict"):
            return
        lo, hi = tw
        if hi <= lo:
            return
        lit = model.NewBoolVar(f"tod_{tag}")
        # Built explicitly (not via Domain.complement()) so it works across
        # OR-Tools versions, which spell that method differently.
        spd = self.slots_per_day
        inside = cp_model.Domain.FromIntervals([[lo, hi - 1]])
        outside_iv = [[a, b] for a, b in ((0, lo - 1), (hi, spd - 1)) if a <= b]
        model.AddLinearExpressionInDomain(off_var, inside).OnlyEnforceIf(lit)
        if outside_iv:
            model.AddLinearExpressionInDomain(
                off_var, cp_model.Domain.FromIntervals(outside_iv)).OnlyEnforceIf(lit.Not())
        else:
            model.Add(lit == 1)
        self._soft_terms.append(W_TIME_PREF * lit)
        self._soft_stats.append(("time", lit))

    def _add_time_pref_term(self, model, s_var, d_var, sid, rt):
        """Flexible-mode sessions have a global start `s` and a day `d`; derive the
        intra-day offset and reward it landing in the preferred window."""
        tw = rt.get("time_window") if rt else None
        if not tw or rt.get("time_strict") or tw[1] <= tw[0]:
            return
        off = model.NewIntVar(0, self.slots_per_day - 1, f"toff_{sid}")
        model.Add(off == s_var - d_var * self.slots_per_day)
        self._add_time_pref_lit(model, off, f"s{sid}", rt)

    def _add_spread_terms(self, model, sessions, cat_key):
        """Balance a category's classes across its days.

        Without this the phase has no objective, so CP-SAT is free to stack every
        section on the first days of the week (Mon/Tue). Here we minimise the load
        of the busiest day: for each day, the total slots of sessions placed on it.
        """
        rt = self._cat_rt.get(cat_key) or {}
        if not rt.get("spread") or len(self.days) < 2:
            return
        if rt.get("mode") == "templates" and rt.get("templates"):
            day_set = {d for days, _m in rt["templates"].values() for d in days}
        else:
            day_set = set(rt.get("allowed_days") or range(len(self.days)))
        day_set = sorted(d for d in day_set if d < len(self.days))
        if len(day_set) < 2:
            return

        seen = set()
        loads = {d: [] for d in day_set}
        total = 0
        for sess in sessions:
            dv = sess.get("day")
            if dv is None or id(dv) in seen:      # merged A+B sessions share one day var
                continue
            seen.add(id(dv))
            dur = int(sess.get("duration") or 0)
            total += dur
            for dd in day_set:
                b = model.NewBoolVar(f"sp_{len(seen)}_{dd}")
                model.Add(dv == dd).OnlyEnforceIf(b)
                model.Add(dv != dd).OnlyEnforceIf(b.Not())
                loads[dd].append(dur * b)
        if total == 0:
            return
        peak = model.NewIntVar(0, total, f"spread_peak_{cat_key}")
        for dd, terms in loads.items():
            if terms:
                model.Add(peak >= sum(terms))
        self._soft_terms.append(-W_SPREAD * peak)
        self._soft_stats.append(("spread", peak))

    def _pe_edge_domain(self, domain, occupied_slots, duration_slots):
        """Keep only the starts at the edge of this section's day: right before its first class,
        right after its last, or the first slot of a day with nothing booked. This is the same
        test _add_pe_preference_terms scores; PE's "start or end of the day only" rule uses it
        as a hard filter."""
        spd = self.slots_per_day
        by_day = defaultdict(list)
        for g in sorted(occupied_slots):
            by_day[g // spd].append(g % spd)
        keep = []
        for v in domain:
            d, off = divmod(v, spd)
            occ = by_day.get(d)
            if not occ:
                ok = off == 0
            else:
                ok = off == occ[0] - duration_slots or off == occ[-1] + 1
            if ok:
                keep.append(v)
        return keep

    def _add_pe_preference_terms(self, model, s_var, sid, duration_slots,
                                  final_domain, occupied_slots, nstp_slots, edge_rule="prefer"):
        """Build 3 reified booleans for one PE session's start var — is it a
        weekend day, is it at the edge of the section's day, is it adjacent
        to this section's NSTP slot — and register their weighted sum for
        this phase build's objective. [Plan B]

        `final_domain` must be the exact candidate list `s_var`'s own domain
        was built from, so every partition below is a subset of it and the
        two-sided reification (lit == 1 iff s_var lands in the subset) is
        exact rather than approximate.
        """
        spd = self.slots_per_day
        by_day = defaultdict(list)
        for v in final_domain:
            by_day[v // spd].append(v)

        weekend_vals, edge_vals, nstp_vals = [], [], []
        for day_idx, day_candidates in by_day.items():
            base = day_idx * spd

            if day_idx in self._weekend_idx:  # Fri, Sat (or configured weekend days)
                weekend_vals.extend(day_candidates)

            day_occ_local = sorted(s - base for s in occupied_slots if base <= s < base + spd)
            if day_occ_local:
                edge_before = day_occ_local[0] - duration_slots
                edge_after = day_occ_local[-1] + 1
                for v in day_candidates:
                    if (v - base) in (edge_before, edge_after):
                        edge_vals.append(v)
            else:
                # No other class that day yet — matches the old hard filter's
                # fallback, which only ever allowed offset 0 in this case.
                edge_vals.extend(v for v in day_candidates if v - base == 0)

            for v in day_candidates:
                start, end = v, v + duration_slots
                before_hit = (start - 1 >= base) and ((start - 1) in nstp_slots)
                after_hit = (end < base + spd) and (end in nstp_slots)
                if before_hit or after_hit:
                    nstp_vals.append(v)

        def _reify(tag_name, subset):
            subset = sorted(set(subset))
            lit = model.NewBoolVar(f"pe_{tag_name}_{sid}")
            if not subset:
                model.Add(lit == 0)
                return lit
            complement = sorted(set(final_domain) - set(subset))
            model.AddLinearExpressionInDomain(
                s_var, cp_model.Domain.FromValues(subset)).OnlyEnforceIf(lit)
            if complement:
                model.AddLinearExpressionInDomain(
                    s_var, cp_model.Domain.FromValues(complement)).OnlyEnforceIf(lit.Not())
            else:
                model.Add(lit == 1)  # subset covers the whole domain
            return lit

        lit_weekend = _reify("weekend", weekend_vals)
        lit_edge = _reify("edge", edge_vals)
        lit_nstp = _reify("nstp_adj", nstp_vals)

        self._pe_objective_terms.append({
            "weekend": lit_weekend, "edge": lit_edge, "nstp_adj": lit_nstp,
        })
        self._pe_objective_expr_terms.append(
            PE_WEIGHT_WEEKEND * lit_weekend
            + (0 if edge_rule == "any" else PE_WEIGHT_EDGE) * lit_edge
            + PE_WEIGHT_NSTP_ADJACENT * lit_nstp
        )


    def _resolve_preferred_room_indices(self, course: dict, sess_type: str) -> Optional[list[int]]:
        """
        Finds preferred rooms from preferredRoomLec or preferredRoomLab.
        If a room is explicitly requested but not in this sess_type's normalized pool,
        it dynamically injects it so cross-type assignment works perfectly without double booking!
        """
        stype = sess_type.lower()
        if stype == 'lecture':
            preferred = (course.get('preferredRoomLec') or course.get('preferredRoom') or '').strip()
        else:
            preferred = (course.get('preferredRoomLab') or course.get('preferredRoom') or '').strip()
            
        if not preferred:
            return None

        if stype not in self.normalized_rooms:
            self.normalized_rooms[stype] = []
        rooms_list = self.normalized_rooms[stype]
        
        preferred_names = [p.strip() for p in preferred.split(',') if p.strip()]
        if not preferred_names:
            return None
            
        matched_indices = []
        for p in preferred_names:
            if p in rooms_list:
                matched_indices.append(rooms_list.index(p))
            else:
                # Dynamically inject the cross-assigned room into this pool!
                # Because room_intervals are keyed by room name, this perfectly works
                # and still prevents double-booking across pools.
                rooms_list.append(p)
                matched_indices.append(len(rooms_list) - 1)
                
        if not matched_indices:
            return None
            
        return matched_indices

    def create_course_sessions(self, model, course, section_intervals, room_intervals):
        code = course["courseCode"]
        lec_h, lab_h, total_h, is_multi_day = course_contact_hours(course, self.policy)
        is_online = course_is_online(course)
        if is_multi_day:
            return self.create_practicum_sessions(model, course, section_intervals, room_intervals)

        lec_slots_total = int(round(lec_h / self.inc_hr)) if lec_h > 0 else 0
        lab_slots_total = int(round(lab_h / self.inc_hr)) if lab_h > 0 else 0
        
        num_blocks = int(course.get("blocks", 1))
        block_letters = [chr(ord('A') + b) for b in range(num_blocks)]
        only_blocks = getattr(self, "_only_blocks", None)     # set by solve_single_section()
        if only_blocks is not None:
            block_letters = [b for b in block_letters if b in only_blocks]
            num_blocks = len(block_letters)
        all_sess = []
        
        cat_key = self.classify(code)
        rt = self.cat_rt(code)
        is_nstp = (cat_key == "NSTP")
        is_gec = (cat_key == "GEC")
        is_pe = (cat_key == "PE")
        yr = int(course.get('yearLevel', 1))

        tier = getattr(self, '_relax_tier', 0)
        use_templates = (
            ENABLE_MAJOR_TEMPLATES
            and tier < 2
            and rt.get("mode") == "templates"
            and bool(rt.get("templates"))
        )
        should_merge = bool(rt.get("merge"))
        strict_merge = should_merge and bool(rt.get("strict_merge"))

        if use_templates:
            # Lectures in template mode (supports optional block merging)
            if lec_slots_total > 0:
                lec_slots = lec_slots_total
                processed_indices = set()
                for i in range(num_blocks):
                    if i in processed_indices:
                        continue
                    blk = block_letters[i]
                    if (code, blk, 'lecture') in self._locked_reqs:
                        processed_indices.add(i)
                        continue
                    if should_merge and (i + 1) < num_blocks:
                        blk_next = block_letters[i + 1]
                        if (code, blk_next, 'lecture') not in self._locked_reqs:
                            p1 = self._planned_faculty(course["program"], code, blk)
                            p2 = self._planned_faculty(course["program"], code, blk_next)
                            if p1 and p2 and p1 != p2:
                                if strict_merge:
                                    logger.warning(
                                        "Strict merge skipped for %s %s/%s: planned faculty differ (%s vs %s)",
                                        code, blk, blk_next, p1, p2,
                                    )
                                    self.plan_releases.append({
                                        "section": f"{course['program']}|{code}|{blk}+{blk_next}",
                                        "faculty": f"{p1} / {p2}",
                                        "mode": "merge",
                                        "reason": f"Kept {code} blocks {blk} and {blk_next} separate to honor planned faculty",
                                    })
                            else:
                                merged_s = self.create_template_sessions(
                                    model, course, blk, 'lecture', lec_slots,
                                    section_intervals, room_intervals, tier=tier, blk2=blk_next)
                                if merged_s:
                                    all_sess.extend(merged_s)
                                    processed_indices.add(i)
                                    processed_indices.add(i + 1)
                                    continue
                                if strict_merge:
                                    self._note_strict_merge(code, blk, blk_next)
                                    return None
                    s = self.create_template_sessions(
                        model, course, blk, 'lecture', lec_slots,
                        section_intervals, room_intervals, tier=tier)
                    if s is None:
                        return None
                    all_sess.extend(s)
                    processed_indices.add(i)

            # Labs in template mode (always per-block)
            if lab_slots_total > 0:
                lab_slots = lab_slots_total
                for blk in block_letters:
                    if (code, blk, 'lab') in self._locked_reqs:
                        continue
                    s = self.create_template_sessions(
                        model, course, blk, 'lab', lab_slots,
                        section_intervals, room_intervals, tier=tier)
                    if s is None:
                        return None
                    all_sess.extend(s)

            for blk in block_letters:
                blk_sess = [x for x in all_sess if x['blk'] == blk]
                if blk_sess:
                    self.add_template_daily_limits(model, blk_sess)
            return all_sess

        # Handle Lecture Sessions (flexible mode)
        if lec_slots_total > 0:
            processed_indices = set()
            total_slots = lec_slots_total
            
            if is_pe:
                count = 1; dur = total_slots
                if dur > 8 and total_slots % 2 == 0: count, dur = 2, total_slots // 2
            else:
                if total_slots > 3 and total_slots % 2 == 0 and not is_nstp: 
                    count, dur = 2, total_slots // 2
                else: 
                    count, dur = 1, total_slots
                if count > 2: count, dur = 2, total_slots // 2 
            
            for i in range(num_blocks):
                if i in processed_indices: continue
                blk = block_letters[i]
                if (code, blk, 'lecture') in self._locked_reqs:
                    processed_indices.add(i)
                    continue
                
                if should_merge and (i + 1) < num_blocks:
                    blk_next = block_letters[i+1]
                    if (code, blk_next, 'lecture') not in self._locked_reqs:
                        p1 = self._planned_faculty(course["program"], code, blk)
                        p2 = self._planned_faculty(course["program"], code, blk_next)
                        if p1 and p2 and p1 != p2:
                            if strict_merge:
                                logger.warning(
                                    "Strict merge skipped for %s %s/%s: planned faculty differ (%s vs %s)",
                                    code, blk, blk_next, p1, p2,
                                )
                                self.plan_releases.append({
                                    "section": f"{course['program']}|{code}|{blk}+{blk_next}",
                                    "faculty": f"{p1} / {p2}",
                                    "mode": "merge",
                                    "reason": f"Kept {code} blocks {blk} and {blk_next} separate to honor planned faculty",
                                })
                        else:
                            merged_sess = self.create_shared_session(
                                model, course, blk, blk_next, 'lecture', count, dur,
                                section_intervals, room_intervals, is_gec, is_nstp,
                                is_pe=is_pe
                            )
                            if merged_sess:
                                all_sess.extend(merged_sess)
                                processed_indices.add(i); processed_indices.add(i+1)
                                continue
                            if strict_merge:
                                self._note_strict_merge(code, blk, blk_next)
                                return None
                
                s = self.create_constrained_session(
                    model, course, blk, 'lecture', count, dur,
                    section_intervals, room_intervals, 
                    is_gec, is_nstp, is_pe, force_online=is_online
                )
                if s is None: return None
                all_sess.extend(s)
                processed_indices.add(i)

        # Handle Lab Sessions (flexible mode)
        if lab_slots_total > 0:
            if lab_slots_total > 3 and lab_slots_total % 2 == 0:
                count, dur = 2, lab_slots_total // 2
            else:
                count, dur = 1, lab_slots_total
            
            for blk in block_letters:
                if (code, blk, 'lab') in self._locked_reqs:
                    continue
                s = self.create_constrained_session(
                    model, course, blk, 'lab', count, dur,
                    section_intervals, room_intervals,
                    False, False, False, force_online=is_online
                ) 
                if s is None: return None
                all_sess.extend(s)

        for blk in block_letters:
            blk_sess = [x for x in all_sess if x['blk'] == blk]
            if blk_sess: self.add_daily_limits(model, blk_sess)
            
        return all_sess

    def create_practicum_sessions(self, model, course, section_intervals, room_intervals):
        code = course["courseCode"]
        num_blocks = int(course.get("blocks", 1))
        block_letters = [chr(ord('A') + b) for b in range(num_blocks)]
        
        _, _, total_hours, _ = course_contact_hours(course, self.policy)
        if total_hours <= 0:
            total_hours = 6.0
            
        num_days = 3 if total_hours > 18 else 2
        hours_per_day = total_hours / num_days
        slots_per_day = int(math.ceil(hours_per_day / self.inc_hr))
        all_practicum_sess = []
        
        for blk in block_letters:
            if (code, blk, 'practicum') in self._locked_reqs:
                continue
            sk = (course["program"], course['yearLevel'], blk)
            occupied = self.section_occupied.get(sk, set())
            
            target_window = 0 if self.practicum_load_early_week <= self.practicum_load_late_week else 1
            
            valid_starts = self.get_valid_domain(
                course, 'practicum', slots_per_day, occupied, 
                False, False, False, True, practicum_window=target_window
            )
            
            if not valid_starts:
                target_window = 1 if target_window == 0 else 0
                valid_starts = self.get_valid_domain(
                    course, 'practicum', slots_per_day, occupied, 
                    False, False, False, True, practicum_window=target_window
                )
            
            if not valid_starts:
                logger.error(f"No slots for Practicum {code} {blk}")
                return None
                
            prev_day_var = None
            if target_window == 0: self.practicum_load_early_week += 1
            else: self.practicum_load_late_week += 1
            
            for i in range(num_days):
                sid = self._get_next_schedule_id()
                s = model.NewIntVarFromDomain(cp_model.Domain.FromValues(valid_starts), f"prac_{sid}_s")
                e = model.NewIntVar(slots_per_day, self.total_inc, f"prac_{sid}_e")
                d = model.NewIntVar(0, len(self.days)-1, f"prac_{sid}_d")
                
                model.Add(e == s + slots_per_day)
                model.Add(s >= d * self.slots_per_day)
                model.Add(s < (d+1) * self.slots_per_day)
                
                iv = model.NewIntervalVar(s, slots_per_day, e, f"iv_p_{sid}")
                section_intervals[sk].append(iv)
                
                if prev_day_var is not None: model.Add(d == prev_day_var + 1)
                
                prev_day_var = d
                
                rv = None
                rtype_to_use = 'practicum'
                if getattr(self, 'semester_filter', None) == 'Midyear':
                    # Find a physical room to use, fallback to lecture if lab is not available
                    rooms_avail = self.normalized_rooms.get('laboratory', [])
                    rtype_to_use = 'laboratory'
                    if not rooms_avail:
                        rooms_avail = self.normalized_rooms.get('lecture', [])
                        rtype_to_use = 'lecture'
                        
                    if rooms_avail:
                        r_indices = list(range(len(rooms_avail)))
                        rv = model.NewIntVarFromDomain(cp_model.Domain.FromValues(r_indices), f"r_{sid}")
                        for rid in r_indices:
                            lit = model.NewBoolVar(f"u_{sid}_{rid}")
                            model.Add(rv == rid).OnlyEnforceIf(lit)
                            model.Add(rv != rid).OnlyEnforceIf(lit.Not())
                            
                            room_intervals[self.normalized_rooms[rtype_to_use][rid]].append(
                                model.NewOptionalIntervalVar(s, slots_per_day, e, lit, f"opt_{sid}_{rid}")
                            )
                
                all_practicum_sess.append({
                    'id': sid, 'code': code, 'title': course['title'], 
                    'prog': course['program'], 'yr': course['yearLevel'], 
                    'blk': blk, 'type': 'practicum', 
                    'room_type': rtype_to_use if rv is not None else None,
                    'start': s, 'end': e, 'day': d, 'room': rv, 
                    'duration': slots_per_day
                })

        return all_practicum_sess

    def create_shared_session(self, model, course, blk1, blk2, sess_type, 
                             num_sessions, duration_slots, 
                             section_intervals, room_intervals, is_gec, is_nstp,
                             is_pe=False):
        code = course["courseCode"]
        yr = course['yearLevel']
        prog = course["program"]
        sk1 = (prog, yr, blk1); sk2 = (prog, yr, blk2)
        combined_occ = self.section_occupied.get(sk1, set()).union(self.section_occupied.get(sk2, set()))
        
        valid_domain = self.get_valid_domain(course, sess_type, duration_slots, combined_occ, is_gec, is_nstp, is_pe, False)
        if not valid_domain: return None
        rt_soft = self.cat_rt(code)
        pe_edge_rule = rt_soft.get("edge_rule", "prefer") if is_pe else None
        if pe_edge_rule == "only":
            valid_domain = self._pe_edge_domain(valid_domain, combined_occ, duration_slots)
            if not valid_domain:
                logger.error(f"No start-or-end-of-day slot for {code} {blk1}+{blk2} ({sess_type})")
                return None
        
        created = []; day_vars = []
        rooms_avail = self.normalized_rooms.get(sess_type.lower(), [])
        r_indices = list(range(len(rooms_avail)))
        
        for i in range(num_sessions):
            sid = self._get_next_schedule_id()
            is_phys = (i < PHYSICAL_SESSION_LIMIT) and not course_is_online(course)
            s = model.NewIntVarFromDomain(cp_model.Domain.FromValues(valid_domain), f"s_sh_{sid}")
            e = model.NewIntVar(duration_slots, self.total_inc, f"e_sh_{sid}")
            d = model.NewIntVar(0, len(self.days)-1, f"d_sh_{sid}")
            
            model.Add(e == s + duration_slots)
            model.Add(s >= d * self.slots_per_day)
            model.Add(s < (d+1) * self.slots_per_day)
            
            iv1 = model.NewIntervalVar(s, duration_slots, e, f"iv_sh1_{sid}")
            iv2 = model.NewIntervalVar(s, duration_slots, e, f"iv_sh2_{sid}")
            section_intervals[sk1].append(iv1); section_intervals[sk2].append(iv2)
            self._add_time_pref_term(model, s, d, f"sh{sid}", rt_soft)

            if is_pe:
                # A merged pair serves BOTH blocks at once, so it needs to be
                # a good placement for either -- union the NSTP-adjacency
                # tracker the same way combined_occ already unions occupancy.
                nstp_occ = (self.nstp_section_slots.get(sk1, set())
                            | self.nstp_section_slots.get(sk2, set()))
                self._add_pe_preference_terms(
                    model, s, sid, duration_slots, valid_domain, combined_occ, nstp_occ,
                    edge_rule=pe_edge_rule)
            
            rv = None
            if is_phys and rooms_avail:
                # --- preferredRoom Resolution ---
                pref_indices = self._resolve_preferred_room_indices(course, sess_type)
                effective_indices = pref_indices if pref_indices is not None else r_indices

                rv = model.NewIntVarFromDomain(
                    cp_model.Domain.FromValues(effective_indices), f"r_sh_{sid}"
                )
                for rid in effective_indices:
                    lit = model.NewBoolVar(f"u_sh_{sid}_{rid}")
                    model.Add(rv == rid).OnlyEnforceIf(lit)
                    model.Add(rv != rid).OnlyEnforceIf(lit.Not())
                    room_intervals[rooms_avail[rid]].append(
                        model.NewOptionalIntervalVar(s, duration_slots, e, lit, f"opt_sh_{sid}_{rid}")
                    )

            base = {'code': code, 'title': course['title'], 'prog': prog, 'yr': yr, 'type': sess_type, 'start': s, 'end': e, 'day': d, 'room': rv, 'duration': duration_slots}
            created.append({**base, 'id': f"{sid}-A", 'blk': blk1})
            created.append({**base, 'id': f"{sid}-B", 'blk': blk2})
            day_vars.append(d)

        if len(day_vars) > 1: model.AddAllDifferent(day_vars)

        rt = self.cat_rt(code)
        pairs = rt.get("pairs") or []
        if pairs and len(day_vars) == 2:
            pair_tuples = []
            for a, b in pairs:
                pair_tuples.append((a, b))
                pair_tuples.append((b, a))
            model.AddAllowedAssignments([day_vars[0], day_vars[1]], pair_tuples)
            m1 = model.NewIntVar(0, self.slots_per_day, f"m1_sh_{code}_{blk1}")
            m2 = model.NewIntVar(0, self.slots_per_day, f"m2_sh_{code}_{blk1}")
            model.AddModuloEquality(m1, created[0]['start'], self.slots_per_day)
            model.AddModuloEquality(m2, created[2]['start'], self.slots_per_day) # created[2] because created[1] is blk2 session 1
            model.Add(m1 == m2)

        return created

    def create_constrained_session(self, model, course, blk, sess_type, 
                                   num_sessions, duration_slots, 
                                   section_intervals, room_intervals,
                                   is_gec, is_nstp, is_pe, force_online):
        code = course["courseCode"]
        yr = course['yearLevel']
        prog = course["program"]
        sk = (prog, yr, blk)
        occupied = self.section_occupied.get(sk, set())
        
        final_domain = self.get_valid_domain(course, sess_type, duration_slots, occupied, is_gec, is_nstp, is_pe, False)
        if not final_domain:
            logger.error(f"No valid slots for {code} {blk} ({sess_type})")
            return None
        rt_soft = (self.cat_rt(code) if (sess_type == "lecture" or is_gec or is_nstp or is_pe)
                   else self._cat_rt.get("MAJORS", {}))
        pe_edge_rule = rt_soft.get("edge_rule", "prefer") if is_pe else None
        if pe_edge_rule == "only":
            final_domain = self._pe_edge_domain(final_domain, occupied, duration_slots)
            if not final_domain:
                logger.error(f"No start-or-end-of-day slot for {code} {blk} ({sess_type})")
                return None
        
        created = []; day_vars = []
        rooms_avail = self.normalized_rooms.get(sess_type.lower(), [])
        r_indices = list(range(len(rooms_avail)))
        
        for i in range(num_sessions):
            sid = self._get_next_schedule_id()
            is_phys = (i < PHYSICAL_SESSION_LIMIT) and not course_is_online(course) and not force_online
            s = model.NewIntVarFromDomain(cp_model.Domain.FromValues(final_domain), f"s_{sid}")
            e = model.NewIntVar(duration_slots, self.total_inc, f"e_{sid}")
            d = model.NewIntVar(0, len(self.days)-1, f"d_{sid}")
            
            model.Add(e == s + duration_slots)
            model.Add(s >= d * self.slots_per_day)
            model.Add(s < (d+1) * self.slots_per_day)
            
            iv = model.NewIntervalVar(s, duration_slots, e, f"iv_{sid}")
            section_intervals[sk].append(iv)
            self._add_time_pref_term(model, s, d, sid, rt_soft)

            if is_pe:
                nstp_occ = self.nstp_section_slots.get(sk, set())
                self._add_pe_preference_terms(
                    model, s, sid, duration_slots, final_domain, occupied, nstp_occ,
                    edge_rule=pe_edge_rule)
            
            rv = None
            if is_phys and rooms_avail:
                # --- preferredRoom Resolution ---
                pref_indices = self._resolve_preferred_room_indices(course, sess_type)
                effective_indices = pref_indices if pref_indices is not None else r_indices

                rv = model.NewIntVarFromDomain(
                    cp_model.Domain.FromValues(effective_indices), f"r_{sid}"
                )
                for rid in effective_indices:
                    lit = model.NewBoolVar(f"u_{sid}_{rid}")
                    model.Add(rv == rid).OnlyEnforceIf(lit)
                    model.Add(rv != rid).OnlyEnforceIf(lit.Not())
                    room_intervals[rooms_avail[rid]].append(
                        model.NewOptionalIntervalVar(s, duration_slots, e, lit, f"opt_{sid}_{rid}")
                    )
            
            created.append({'id': sid, 'code': code, 'title': course['title'], 'prog': prog, 'yr': yr, 'blk': blk, 'type': sess_type, 'start': s, 'end': e, 'day': d, 'room': rv, 'duration': duration_slots})
            day_vars.append(d)

        if len(day_vars) > 1: model.AddAllDifferent(day_vars)
        
        rt = self.cat_rt(code) if sess_type == "lecture" else (self.cat_rt(code) if (is_gec or is_nstp or is_pe) else self._cat_rt.get("MAJORS", {}))
        pairs = rt.get("pairs") or []
        if pairs and len(day_vars) == 2:
            pair_tuples = []
            for a, b in pairs:
                pair_tuples.append((a, b))
                pair_tuples.append((b, a))
            model.AddAllowedAssignments([day_vars[0], day_vars[1]], pair_tuples)
            m1 = model.NewIntVar(0, self.slots_per_day, f"m1_{code}_{blk}")
            m2 = model.NewIntVar(0, self.slots_per_day, f"m2_{code}_{blk}")
            model.AddModuloEquality(m1, created[0]['start'], self.slots_per_day)
            model.AddModuloEquality(m2, created[1]['start'], self.slots_per_day)
            model.Add(m1 == m2)

        return created

    # ── Mirrored-day templates (majors only) ────────────────────────────────

    def _day_free_offsets(self, day_idx, duration, occupied):
        """Intra-day start offsets on `day_idx` where a `duration`-slot part
        fits without touching an already-occupied slot.

        Lunch is deliberately NOT filtered here. Benchmarking showed that
        hard-excluding lunch-crossing offsets per requirement is what makes a
        mirrored majors model explode: every requirement vacates the midday
        window at once, so effective capacity collapses. It stays a soft
        preference, exactly as get_valid_domain() treats it today.
        """
        spd = self.slots_per_day
        base = day_idx * spd
        out = []
        for off in range(0, spd - duration + 1):
            start = base + off
            if any(s in occupied for s in range(start, start + duration)):
                continue
            out.append(off)
        return out

    def _template_candidates(self, tier, cat_key="MAJORS"):
        """Template set available at a given relaxation tier for `cat_key`."""
        rt = self._cat_rt.get(cat_key) or {}
        base_tpls = rt.get("templates")
        cand = dict(base_tpls) if base_tpls else dict(MAJOR_TEMPLATES)
        if tier >= 1:
            # Tier 1: keep the configured templates, plus allow a full-day
            # placement on any other active day not already covered by a full template.
            existing_contig = {days[0] for days, mode in cand.values() if mode == "contig" and len(days) == 1}
            next_id = max(cand.keys(), default=0) + 10
            for d in range(len(self.days)):
                if d in existing_contig:
                    continue
                cand[next_id] = ((d,), "contig")
                next_id += 1
        return cand

    def create_template_sessions(self, model, course, blk, sess_type,
                                 total_slots, section_intervals, room_intervals,
                                 tier=0, blk2=None):
        """Build ONE major-course requirement under the 4-template design.

        A splittable requirement is materialised as TWO fixed-size half parts.
        The chosen template decides whether those parts sit on a mirrored day
        pair at the same offset, or back-to-back on a single day. Because both
        the day and the size of every part are fixed per template, the only
        free time variable is a single shared intra-day offset — which is why
        this is smaller than the current free-start formulation rather than
        larger.

        Returns a list of session dicts, or None when nothing fits.
        """
        code = course["courseCode"]
        yr   = course["yearLevel"]
        prog = course["program"]
        spd  = self.slots_per_day
        sk   = (prog, yr, blk)
        sk2  = (prog, yr, blk2) if blk2 else None
        occupied = set(self.section_occupied.get(sk, set()))
        if sk2 is not None:
            occupied |= self.section_occupied.get(sk2, set())

        if total_slots <= 0:
            return []

        cat_key = self.classify(code)
        rt = self.cat_rt(code)
        fixed_start_offs = set(rt["start_offsets"]) if rt.get("start_offsets") else None
        tw_strict = rt.get("time_window") if rt.get("time_strict") else None   # "Only mornings/afternoons"
        strict_lunch = bool(rt.get("strict_lunch"))

        half = total_slots // 2
        splittable = (total_slots % 2 == 0) and (half >= MIN_SPLIT_SLOTS)
        part_dur, n_parts = (half, 2) if splittable else (total_slots, 1)

        # 1. feasible templates -> allowed shared offsets
        cand = self._template_candidates(tier, cat_key=cat_key)
        allowed = {}
        for tid, (days, mode) in cand.items():
            if max(days) >= len(self.days):
                continue                                   # e.g. Sat on a Mon-Fri week
            if n_parts == 1 and mode == "same":
                continue                                   # can't mirror an unsplittable req
            if mode == "contig" and total_slots > MAX_FULL_SLOTS and tier == 0:
                continue                                   # no 4h+ single blocks at tier 0

            seq = days if mode == "same" else days * n_parts
            offs = None
            for k, d in enumerate(seq):
                shift = 0 if mode == "same" else k * part_dur
                free = {o - shift
                        for o in self._day_free_offsets(d, part_dur, occupied)
                        if o - shift >= 0}
                offs = free if offs is None else (offs & free)
            if mode == "contig":
                offs = {o for o in offs if o + n_parts * part_dur <= spd}
            if fixed_start_offs is not None and offs:
                offs = offs & fixed_start_offs
            if tw_strict is not None and offs:
                offs = {o for o in offs if tw_strict[0] <= o < tw_strict[1]}
            if strict_lunch and offs:
                # same-time pairs: each part sits alone; one long block: the whole span must clear lunch
                span = part_dur if mode == "same" else n_parts * part_dur
                offs = {o for o in offs if not any((o + k) in self.lunch_slots for k in range(span))}
            if offs:
                allowed[tid] = sorted(offs)

        if not allowed:
            logger.warning(
                f"No template fits {code} {blk} ({sess_type}, {total_slots} slots) at tier {tier}")
            return None

        tag = f"{code}_{blk}{('_' + blk2) if blk2 else ''}_{sess_type}"

        # 2. decision layer: one literal per template + one shared offset
        tpl_lits = {tid: model.NewBoolVar(f"tpl{tid}_{tag}") for tid in allowed}
        model.AddExactlyOne(list(tpl_lits.values()))

        off_values = sorted({o for offs in allowed.values() for o in offs})
        off = model.NewIntVarFromDomain(
            cp_model.Domain.FromValues(off_values), f"off_{tag}")
        self._add_time_pref_lit(model, off, tag, rt)     # soft "prefer mornings/afternoons"

        # 3. explicit start/day domains — the pruning that keeps this fast
        start_values = [set() for _ in range(n_parts)]
        day_values   = [set() for _ in range(n_parts)]
        for tid, offs in allowed.items():
            days, mode = cand[tid]
            for k in range(n_parts):
                d = days[k] if mode == "same" else days[0]
                shift = 0 if mode == "same" else k * part_dur
                day_values[k].add(d)
                for o in offs:
                    start_values[k].add(d * spd + o + shift)

        parts = []
        for k in range(n_parts):
            sid = self._get_next_schedule_id()
            s = model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(sorted(start_values[k])), f"s_{tag}_{k}")
            e = model.NewIntVar(part_dur, self.total_inc, f"e_{tag}_{k}")
            d = model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(sorted(day_values[k])), f"d_{tag}_{k}")
            model.Add(e == s + part_dur)
            section_intervals[sk].append(
                model.NewIntervalVar(s, part_dur, e, f"iv_{tag}_{k}"))
            if sk2 is not None:
                section_intervals[sk2].append(
                    model.NewIntervalVar(s, part_dur, e, f"iv2_{tag}_{k}"))
            parts.append((sid, s, e, d))

        # 4. channel template -> (day, start) for every part
        for tid, lit in tpl_lits.items():
            days, mode = cand[tid]
            model.AddLinearExpressionInDomain(
                off, cp_model.Domain.FromValues(allowed[tid])).OnlyEnforceIf(lit)
            for k, (sid, s, e, d) in enumerate(parts):
                day_idx = days[k] if mode == "same" else days[0]
                shift = 0 if mode == "same" else k * part_dur
                model.Add(d == day_idx).OnlyEnforceIf(lit)
                model.Add(s == day_idx * spd + shift + off).OnlyEnforceIf(lit)

        # 5. room layer — ONE room variable for the whole requirement, so both
        #    parts land in the same room by construction (this is what
        #    add_room_consistency() was doing after the fact) and the number of
        #    room literals is half what the legacy path creates.
        rv = None
        rooms_avail = self.normalized_rooms.get(sess_type.lower(), [])
        if rooms_avail and not course_is_online(course):
            pref_indices = self._resolve_preferred_room_indices(course, sess_type)
            r_indices = (pref_indices if pref_indices is not None
                         else list(range(len(rooms_avail))))
            rv = model.NewIntVarFromDomain(
                cp_model.Domain.FromValues(r_indices), f"r_{tag}")
            for rid in r_indices:
                lit = model.NewBoolVar(f"u_{tag}_{rid}")
                model.Add(rv == rid).OnlyEnforceIf(lit)
                model.Add(rv != rid).OnlyEnforceIf(lit.Not())
                for k, (sid, s, e, d) in enumerate(parts):
                    room_intervals[rooms_avail[rid]].append(
                        model.NewOptionalIntervalVar(
                            s, part_dur, e, lit, f"opt_{tag}_{rid}_{k}"))

        tpl_payload = {
            'lits': tpl_lits,
            'days': {tid: set(cand[tid][0]) for tid in tpl_lits},
            'off': off,
        }

        created = []
        for k, (sid, s, e, d) in enumerate(parts):
            if blk2 is None:
                created.append({
                    'id': sid, 'code': code, 'title': course['title'], 'prog': prog,
                    'yr': yr, 'blk': blk, 'type': sess_type,
                    'start': s, 'end': e, 'day': d, 'room': rv,
                    'duration': part_dur,
                    'req': f"{code}_{blk}_{sess_type}", 'part': k,
                    '_tpl': tpl_payload if k == 0 else None,
                })
            else:
                created.append({
                    'id': f"{sid}-A", 'code': code, 'title': course['title'], 'prog': prog,
                    'yr': yr, 'blk': blk, 'type': sess_type,
                    'start': s, 'end': e, 'day': d, 'room': rv,
                    'duration': part_dur,
                    'req': f"{code}_{blk}_{sess_type}", 'part': k,
                    '_tpl': tpl_payload if k == 0 else None,
                    '_merged': True,
                })
                created.append({
                    'id': f"{sid}-B", 'code': code, 'title': course['title'], 'prog': prog,
                    'yr': yr, 'blk': blk2, 'type': sess_type,
                    'start': s, 'end': e, 'day': d, 'room': rv,
                    'duration': part_dur,
                    'req': f"{code}_{blk2}_{sess_type}", 'part': k,
                    '_tpl': tpl_payload if k == 0 else None,
                    '_merged': True,
                })
        return created

    def add_template_daily_limits(self, model, sessions):
        """Max physical placements per day per section.

        Counted per REQUIREMENT, not per raw part: a Wed 'full' is one
        placement even though it is materialised as two contiguous halves.
        This is a plain sum of template literals, so it is both cheaper and a
        stronger propagator than reifying day-equality per session.

        Sessions without a template payload (GEC/NSTP/PE/practicum/legacy
        fallback) fall through to add_daily_limits() unchanged.
        """
        by_day = defaultdict(list)
        legacy = []
        for s in sessions:
            tpl = s.get('_tpl')
            if tpl is not None:
                if s['room'] is None:
                    continue
                for tid, lit in tpl['lits'].items():
                    for d in tpl['days'][tid]:
                        by_day[d].append(lit)
            elif s.get('req') is None:
                legacy.append(s)

        for d, lits in by_day.items():
            if len(lits) > self.max_per_day:
                model.Add(sum(lits) <= self.max_per_day)

        if legacy:
            self.add_daily_limits(model, legacy)

    def _add_block_symmetry_breaking(self, model, sessions):
        """Blocks of the same course with identical prior occupancy are
        interchangeable. Order them by (template, offset) so the solver stops
        re-deriving the same schedule with the block labels permuted."""
        spd = self.slots_per_day
        by_course = defaultdict(list)
        for s in sessions:
            if s.get('_merged'):
                continue
            tpl = s.get('_tpl')
            if tpl is not None:
                by_course[(s['code'], s['type'])].append(
                    (s['blk'], s['prog'], s['yr'], tpl))

        for (code, stype), entries in by_course.items():
            if len(entries) < 2:
                continue
            entries.sort(key=lambda x: x[0])
            ranks = []
            for blk, prog, yr, tpl in entries:
                ub = (max(tpl['lits']) + 1) * spd
                r = model.NewIntVar(0, ub, f"rank_{code}_{stype}_{blk}")
                model.Add(r == sum(tid * spd * lit for tid, lit in tpl['lits'].items())
                          + tpl['off'])
                ranks.append(((prog, yr, blk), r))
            for i in range(len(ranks) - 1):
                k1, r1 = ranks[i]
                k2, r2 = ranks[i + 1]
                if self.section_occupied.get(k1, set()) == self.section_occupied.get(k2, set()):
                    model.Add(r1 <= r2)

    def _merge_template_parts(self, solver, sessions):
        """Collapse the two halves of a 'full-day' template back into one
        continuous event so the user sees one block, not two adjacent ones."""
        by_req = defaultdict(list)
        out = []
        for s in sessions:
            if s.get('req'):
                by_req[s['req']].append(s)
            else:
                out.append(s)

        for req, group in by_req.items():
            if len(group) == 2:
                group.sort(key=lambda p: solver.Value(p['start']))
                a, b = group
                same_day = solver.Value(a['day']) == solver.Value(b['day'])
                contiguous = solver.Value(a['start']) + a['duration'] == solver.Value(b['start'])
                if same_day and contiguous:
                    merged = dict(a)
                    merged['duration'] = a['duration'] + b['duration']
                    out.append(merged)
                    continue
            out.extend(group)
        return out

    def _log_solve_stats(self, phase, tier, model, solver, status):
        proto = model.Proto()
        logger.info(
            "[%s tier=%d] status=%s wall=%.2fs branches=%d conflicts=%d "
            "vars=%d constraints=%d",
            phase.name, tier, solver.StatusName(status), solver.WallTime(),
            solver.NumBranches(), solver.NumConflicts(),
            len(proto.variables), len(proto.constraints),
        )
        self.solve_stats.append({
            "phase": phase.name, "tier": tier,
            "status": solver.StatusName(status),
            "wall": round(solver.WallTime(), 2),
            "branches": solver.NumBranches(),
            "conflicts": solver.NumConflicts(),
            "vars": len(proto.variables),
            "constraints": len(proto.constraints),
        })

    def add_daily_limits(self, model, sessions):
        for d in range(len(self.days)):
            p_on_d = []
            for s in sessions:
                b = model.NewBoolVar(f"d{d}_{s['id']}")
                model.Add(s['day'] == d).OnlyEnforceIf(b)
                model.Add(s['day'] != d).OnlyEnforceIf(b.Not())
                if s['room'] is not None: p_on_d.append(b)
            if p_on_d: model.Add(sum(p_on_d) <= self.max_per_day)

    def add_room_consistency(self, model, sessions):
        by_c = defaultdict(list)
        for s in sessions:
            if s['room'] is not None: 
                key = (s['code'], s['blk'], s['type'])
                by_c[key].append(s['room'])
        for rvs in by_c.values():
            if len(rvs) > 1: [model.Add(o == rvs[0]) for o in rvs[1:]]

    def extract_phase_solution(self, solver, sessions):
        sched = []
        sessions = self._merge_template_parts(solver, sessions)
        for s in sessions:
            r_type = s.get('room_type') or s['type']
            r_name = "online"; r_idx = -1
            if s['room'] is not None:
                r_idx = solver.Value(s['room'])
                avail = self.normalized_rooms.get(r_type.lower(), [])
                if 0 <= r_idx < len(avail): r_name = avail[r_idx]
            
            sv = solver.Value(s['start']); dv = solver.Value(s['day']); dur = s['duration']
            
            st_f = self.start_t + (sv % self.slots_per_day) * self.inc_hr; en_f = st_f + dur * self.inc_hr
            
            def fmt(t):
                h = int(t); m = int((t-h)*60); ampm = "AM" if h < 12 else "PM"
                if h > 12: h -= 12
                if h == 0: h = 12; ampm = "AM"
                if h == 12 and ampm == "AM": ampm = "PM"
                return f"{h}:{m:02d} {ampm}"
            
            sched.append({
                'schedule_id': s['id'], 'courseCode': s['code'], 'baseCourseCode': s['code'], 
                'title': s['title'], 'program': s['prog'], 'year': s['yr'], 
                'session': 'Lecture' if s['type']=='lecture' else ('Practicum' if s['type']=='practicum' else 'Laboratory'), 
                'block': s['blk'], 'day': self.days[dv], 'period': f"{fmt(st_f)} - {fmt(en_f)}", 'room': r_name, 
                
               
                'units': dur * self.inc_hr, 
                
                '_start_slot': sv, '_duration': dur, '_room_type': r_type.lower() if r_idx != -1 else None, '_room_idx': r_idx
            })
        return sched

    def update_occupancy_from_schedule(self, schedule):
        for e in schedule:
            sk = (e['program'], e['year'], e['block'])
            slots = set(range(e['_start_slot'], e['_start_slot']+e['_duration']))
            self.section_occupied[sk].update(slots)
            if e['_room_type'] and e['_room_idx'] != -1:
                self.occupied_slots[(e['_room_type'], e['_room_idx'])].update(slots)
            # Checked on the course code itself rather than gated by "which
            # phase are we in" -- correct regardless of a custom phase_order
            # that might not run NSTP before PE. [Plan B]
            if self.classify(e.get('courseCode', '')) == "NSTP":
                self.nstp_section_slots[sk].update(slots)
        self._record_faculty_occupancy(schedule)

    def inject_locked_events(self, locked_events: Optional[list], resumed: bool = False):
        """Register manually placed (locked) sessions before solve().

        Each locked event has at minimum:
            courseCode, title, program, year, block, session ('Lecture'|'Laboratory'|'Practicum'),
            day, period ('7:00 AM - 8:30 AM'), room, units
        and optionally:
            schedule_id (keeps '-A'/'-B' suffix for merged blocks),
            reqType ('lecture'|'lab'|'practicum')
        """
        if not locked_events:
            return
        day_indices = {d: i for i, d in enumerate(self.days)}
        added = []

        for ev in locked_events:
            day_name = ev.get("day", "")
            period = ev.get("period", "")
            if not day_name or not period or day_name not in day_indices:
                continue
            parts = period.split(" - ")
            if len(parts) != 2:
                continue
            sh = _parse_time_str(parts[0])
            eh = _parse_time_str(parts[1])
            slot_start = int(round((sh - self.start_t) / self.inc_hr))
            slot_end = int(round((eh - self.start_t) / self.inc_hr))
            dur = slot_end - slot_start
            if slot_start < 0 or dur <= 0:
                continue
            d_idx = day_indices[day_name]
            global_start = d_idx * self.slots_per_day + slot_start

            sess_label = (ev.get("session") or "Lecture").strip()
            req_type = (ev.get("reqType") or (
                "lab" if sess_label.lower().startswith("lab")
                else "practicum" if sess_label.lower().startswith("prac")
                else "lecture"
            )).lower()

            room_name = (ev.get("room") or "online").strip()
            r_type = None
            r_idx = -1
            if room_name and room_name.lower() not in ("online", "tba"):
                pool_key = "lecture" if req_type == "lecture" else "lab"
                for k in (pool_key, "lecture", "lab", "laboratory"):
                    lst = self.normalized_rooms.get(k, [])
                    if room_name in lst:
                        r_type = k
                        r_idx = lst.index(room_name)
                        break
                if r_idx == -1:
                    self.normalized_rooms.setdefault(pool_key, []).append(room_name)
                    r_type = pool_key
                    r_idx = len(self.normalized_rooms[pool_key]) - 1

            code = ev.get("courseCode") or ev.get("baseCourseCode") or ""
            blk = str(ev.get("block") or "A")
            yr = int(ev.get("year") or ev.get("yearLevel") or 1)
            prog = ev.get("program") or ""
            sid = ev.get("schedule_id") or self._get_next_schedule_id()

            norm_ev = {
                "schedule_id": sid,
                "courseCode": code,
                "baseCourseCode": ev.get("baseCourseCode") or code,
                "title": ev.get("title") or code,
                "program": prog,
                "year": yr,
                "session": "Lecture" if req_type == "lecture" else ("Practicum" if req_type == "practicum" else "Laboratory"),
                "block": blk,
                "day": day_name,
                "period": period,
                "room": room_name,
                "units": float(ev.get("units") or (dur * self.inc_hr)),
                "_start_slot": global_start,
                "_duration": dur,
                "_room_type": r_type if r_idx != -1 else None,
                "_room_idx": r_idx,
                "_locked": True,
                "manualLocked": True,
            }
            if ev.get("faculty"):
                norm_ev["faculty"] = ev["faculty"]

            if resumed:
                # Not a manual placement: no manualLocked/_locked, so the audit and the final
                # merge treat it like native solver output. _phase/_resumed are stripped at the end.
                norm_ev.pop("_locked", None)
                norm_ev.pop("manualLocked", None)
                norm_ev["_resumed"] = True
                if ev.get("_phase"):
                    norm_ev["_phase"] = ev["_phase"]
                self._resumed_events.append(norm_ev)
            else:
                self._locked_events.append(norm_ev)
            added.append(norm_ev)
            self._locked_reqs.add((code, blk, req_type))

        # New schedule ids must continue after the ones we were handed, or two classes share an id.
        for e in added:
            m = re.match(r"\d+", str(e["schedule_id"]))
            if m:
                self.schedule_id_counter = max(self.schedule_id_counter, int(m.group()) + 1)

        if added:
            self.update_occupancy_from_schedule(added)
            logger.info(
                "Injected %d %s session event(s); %d requirement(s) are now fixed",
                len(added), "carried-over" if resumed else "locked manual", len(self._locked_reqs),
            )

    @staticmethod
    def _first_overlap(a_events, b_events):
        """First pair (a, b, 'section'|'room') that overlap in time and share a section or a room."""
        for a in a_events:
            a0, a1 = a["_start_slot"], a["_start_slot"] + a["_duration"]
            for b in b_events:
                b0, b1 = b["_start_slot"], b["_start_slot"] + b["_duration"]
                if a0 >= b1 or b0 >= a1:
                    continue
                if (a["program"], a["year"], a["block"]) == (b["program"], b["year"], b["block"]):
                    return a, b, "section"
                if a["_room_idx"] != -1 and (a["_room_type"], a["_room_idx"]) == (b["_room_type"], b["_room_idx"]):
                    return a, b, "room"
        return None

    def apply_resume(self, events, free_phases=(), fingerprint=None, manual_events=None):
        """Continue an earlier failed attempt instead of starting over.

        Its placed classes become fixed (their requirements leave the CP-SAT model and their
        slots are pre-occupied), except the phases in `free_phases`, which are solved again.
        Manual placements stay manual. `manual_events`, when given, replaces the attempt's own
        manual placements (the page sends the full current set, which includes the attempt's, plus
        anything pinned by hand since). Returns None, or a message when the attempt can't be
        continued (courses, rooms or hours changed since it ran)."""
        if fingerprint and self._fingerprint0 and fingerprint != self._fingerprint0:
            return ("Courses, rooms or hours changed since that attempt, so the classes it placed "
                    "may no longer fit.")
        free = set(free_phases or ())
        keep = [copy.deepcopy(e) for e in (events or []) if e.get("_phase") not in free]
        manual = [e for e in keep if e.get("manualLocked")]
        solved = [e for e in keep if not e.get("manualLocked")]
        if manual_events is not None:
            manual = [copy.deepcopy(e) for e in manual_events]

        # A class pinned by hand that the attempt also placed would end up in the schedule twice.
        def _req_key(e):
            sess = (e.get("session") or "Lecture").strip().lower()
            kind = (e.get("reqType") or ("lab" if sess.startswith("lab")
                                         else "practicum" if sess.startswith("prac") else "lecture")).lower()
            return (e.get("courseCode") or e.get("baseCourseCode"), str(e.get("block") or "A"), kind)
        clash = {_req_key(e) for e in manual} & {_req_key(e) for e in solved}
        if clash:
            sample = sorted(str(k[0]) for k in clash)[:3]
            return (f"{len(clash)} class{'es' if len(clash) != 1 else ''} pinned by hand "
                    f"({', '.join(sample)}) {'are' if len(clash) != 1 else 'is'} also placed by the earlier "
                    f"attempt. Free that phase or start over.")

        # Carried-over classes first: they bring their own schedule ids, and a pin that arrives
        # without one must be numbered after all of them or two classes would share an id.
        self.inject_locked_events(solved, resumed=True)
        self.inject_locked_events(manual)
        # inject_locked_events skips anything it can't read. For a carried-over class or a pinned
        # one that would mean losing it without a word, so refuse instead.
        if len(self._locked_events) != len(manual) or len(self._resumed_events) != len(solved):
            return ("Some of the classes from that attempt couldn't be restored, so continuing "
                    "would leave gaps in the schedule.")
        # The manual modal already refuses a conflicting pin, but nothing on the server checked, and two
        # fixed classes overlapping would never be noticed by the solver.
        hit = self._first_overlap(self._locked_events, self._resumed_events)
        if hit:
            a, b, kind = hit
            return (f"{a['courseCode']} (pinned by hand) overlaps {b['courseCode']} from the earlier attempt "
                    f"on {a['day']} {a['period']} in the same {kind}. Move the pin or start over.")
        self._skip_phases = {e["_phase"] for e in solved if e.get("_phase")} - free
        return None


# Section repair: after faculty assignment, try to re-place sections that stayed TBA
# (or went past the inside allowance) at times a qualified faculty can actually take.
# Uses the same templates / rooms / section rules, so mirroring is never broken.
ENABLE_SECTION_REPAIR = True


def _run_section_repair(s, assigner, res):
    if not ENABLE_SECTION_REPAIR:
        return res
    try:
        from app.core.schedule_repair import repair_unassigned
        s.update_progress(98)
        report = repair_unassigned(s, assigner, res)
        logger.info("Section repair: %s", report.summary())
    except Exception:
        logger.exception("Section repair failed; keeping the assigned schedule")
    return res


def generate_schedule(
    process_id=None,
    semester=None,
    phase_order=None,
    locked_events=None,
    resume=None,
    department="CCS",
    assignment_strategy="time_first",
    strict_load_plan=False,
):
    dept = effective_dept(department)
    if process_id:
        running_processes.add(process_id)
        process_departments[process_id] = dept
    try:
        s = HierarchicalScheduler(process_id, phase_order=phase_order)

        if s.is_cancelled():
            if process_id: progress_state[process_id] = -2
            return "cancelled"

        s.load_data(semester_filter=semester, department=dept)
        s._fingerprint0 = s._data_fingerprint()
        if resume:
            problem = s.apply_resume(resume.get("events"), resume.get("free_phases"),
                                     resume.get("fingerprint"), resume.get("manual_events"))
            if problem:
                if process_id:
                    failure_details[process_id] = _failure_payload(
                        "stale_progress", "The earlier attempt can't be continued", [problem],
                        fixes=[_fix("restart", "retry", "Start over",
                                    "Runs everything again with the current courses, rooms and hours.",
                                    recommended=True)])
                    progress_state[process_id] = -1
                return "impossible"
        elif locked_events:
            s.inject_locked_events(locked_events)

        plan_assigner = None
        plan_entries = {}
        fallback_to_time_first = False
        plan_note = None
        if assignment_strategy == "load_first":
            from app.core.load_planner import get_plan, normalize_plan_entries

            plan_doc = get_plan(dept, semester)
            plan_entries = normalize_plan_entries((plan_doc or {}).get("entries"))
            if not plan_entries:
                if strict_load_plan:
                    if process_id:
                        failure_details[process_id] = _failure_payload(
                            "load_plan",
                            "Strict Load Plan requires a saved plan",
                            [f"No saved Load Plan was found for {semester or 'this semester'}."],
                            ["Open Load Plan, assign sections, and click Save Plan before generating in Strict mode."],
                            fixes=[_fix("retry", "retry", "Open Load Plan", "Save a Load Plan first or disable Strict mode.", recommended=True)],
                        )
                        progress_state[process_id] = -1
                    return "impossible"
                fallback_to_time_first = True
                plan_note = "No saved load plan for this semester; used Schedule first."
                logger.info("Load-first requested for %s (%s), but no saved plan — falling back to time_first", dept, semester)
            else:
                plan_assigner = FacultyAssigner(department=department, policy=s.policy)
                plan_assigner.load_faculty()
                plan_assigner.configure_time(s.start_t, s.slots_per_day, s.inc_hr)
                s.set_faculty_plan(plan_entries, plan_assigner, strict=strict_load_plan)
                mode_label = "strictly enforcing" if strict_load_plan else "loaded"
                s.update_phase(0, 7, "Applying Load Plan…", detail=f"{mode_label.capitalize()} {len(plan_entries)} planned section assignments")
                logger.info("Load-first active for %s (%s): %d planned section(s) (strict=%s)", dept, semester, len(plan_entries), strict_load_plan)
        
        # Add diagnostic logging — explicit about which semester was actually
        # requested, since that's the thing that's supposed to have been
        # locked in from the moment /generate was called.
        logger.info(
            "Semester requested: %r -> %d course(s) loaded, %d untagged "
            "course(s) defaulted to '1st Semester', %d room type(s), %d day(s)",
            semester, len(s.all_courses), len(s.untagged_semester_courses),
            len(s.rooms), len(s.days),
        )
        
        # Check for common issues that cause infeasibility
        if not s.all_courses:
            logger.error(
                "No courses found for semester=%r - check that courses in the "
                "database actually carry that 'semester' value (a missing "
                "'semester' field silently defaults to '1st Semester' and "
                "will never match '2nd Semester' or 'Midyear')",
                semester,
            )
            if process_id:
                failure_details[process_id] = _failure_payload(
                    "no_courses",
                    f"No courses found for {semester}" if semester else "No courses were loaded",
                    [f"No courses matched semester '{semester}'." if semester
                     else "No courses were loaded."],
                    ["Check the 'semester' field on your courses — it must match "
                     f"'{semester}' exactly." if semester else
                     "Check that the courses collection has data.",
                     "GET /schedule/diagnostic?semester=... reports how many "
                     "courses have no 'semester' field set at all."],
                    [_fix("open_courses", "goto", "Check the semester on your courses",
                          "Courses with no Semester set are treated as 1st Semester, so they never "
                          "match 2nd Semester or Midyear.", target="courses", recommended=True)],
                )
                progress_state[process_id] = -1
            return "impossible"
            
        if not s.rooms:
            logger.error("No rooms configured - check room settings")
            if process_id:
                failure_details[process_id] = _failure_payload(
                    "no_rooms", "No rooms are set up",
                    ["No room categories are configured, so there is nowhere to place a class."],
                    fixes=[_fix("add_rooms", "goto", "Add rooms in Settings",
                                "Add at least one lecture room and one lab room, then generate again.",
                                target="rooms", recommended=True)])
                progress_state[process_id] = -1
            return "impossible"
            
        total_room_count = sum(len(rooms) for rooms in s.rooms.values())
        if total_room_count == 0:
            logger.error("No actual rooms available in any category")
            if process_id:
                failure_details[process_id] = _failure_payload(
                    "no_rooms", "No rooms are set up",
                    ["Room categories exist but none of them lists a room."],
                    fixes=[_fix("add_rooms", "goto", "Add rooms in Settings",
                                "Add at least one lecture room and one lab room, then generate again.",
                                target="rooms", recommended=True)])
                progress_state[process_id] = -1
            return "impossible"
            
        logger.info(f"Starting solver with {total_room_count} total rooms available")
        
        res = s.solve()
        if res == "cancelled":
            logger.info(f"Solve {process_id} stopped after cancel request.")
            if process_id: progress_state[process_id] = -2
            return "cancelled"
            
        if isinstance(res, dict) and res.get("status") == "failed":
            # progress_state must stay numeric (the /generate "already
            # running" check and get_status()'s == comparisons depend on
            # it) — the diagnostic payload goes in its own dict instead.
            if process_id:
                failure_details[process_id] = res
                progress_state[process_id] = -1
            return "impossible"
            
        if res == "impossible": 
            logger.error("Schedule generation failed: Impossible Constraints - try reducing course load or adding more rooms/time slots")
            if process_id:
                failure_details[process_id] = _failure_payload(
                    "unknown", "The solver stopped without a result",
                    ["The solver reported impossible constraints but did not say which phase failed."],
                    fixes=[_fix("retry", "retry", "Try again",
                                "Runs the same settings once more. Nothing is changed.")])
                progress_state[process_id] = -1
            return "impossible"

        # --- Faculty Assignment ---
        # Run BEFORE stripping internal tracking keys; the assigner needs
        # _start_slot and _duration for double-booking detection.
        s.update_progress(92)
        s.update_phase(7, 7, "Assigning Faculty", detail="Matching instructors to scheduled sections (CP-SAT)…", phase_key="FACULTY")
        kept_fixed = 0
        if plan_assigner is not None:
            assigner = plan_assigner
            released_sids = {r.get("section") for r in s.plan_releases if r.get("mode") != "merge"}
            assigner.fixed_assignments = {
                sid: e["faculty"] for sid, e in plan_entries.items() if sid not in released_sids
            }
            kept_fixed = len(assigner.fixed_assignments)
        else:
            assigner = FacultyAssigner(department=department, policy=s.policy)
            assigner.load_faculty()
            assigner.configure_time(s.start_t, s.slots_per_day, s.inc_hr)
        res = assigner.assign(res)
        s.update_progress(96)
        s.update_phase(7, 7, "Repairing & Merging", detail="Merging back-to-back sessions & balancing loads…", phase_key="REPAIR")
        res = _run_section_repair(s, assigner, res)
        res = merge_contiguous_events(res)   # back-to-back halves -> one block

        if process_id and assignment_strategy == "load_first":
            plan_reports[process_id] = {
                "strategy": "load_first",
                "planned": len(plan_entries),
                "kept": kept_fixed,
                "released": [r for r in s.plan_releases if r.get("mode") != "merge"],
                "merge_notes": [r for r in s.plan_releases if r.get("mode") == "merge"],
                "fallback_to_time_first": fallback_to_time_first,
                "note": plan_note,
                "phase_levels": dict(s.phase_plan_levels),
            }

        # Log a quick load summary at DEBUG level
        for row in assigner.load_summary():
            logger.debug(
                "Faculty load – %s (%s): %.1f / %.0f units | courses: %d%s",
                row["name"], row["status"],
                row["assigned_units"], row["effective_max"],
                row["course_count"],
                "  *** OVERLOADED ***" if row["overloaded"] else "",
            )

        # --- Strip internal tracking keys now that assignment is done ---
        for event in res:
            for k in ('_start_slot', '_duration', '_room_type', '_room_idx', '_locked', '_phase', '_resumed'):
                event.pop(k, None)

        try:
            comp = audit_schedule_compliance(
                res,
                policy=s.policy,
                courses=[c for _, c in s.all_courses],
                relaxed_phases=s.relaxed_phases,
                department=dept,
            )
            set_compliance_report(dept, comp, process_id)
        except Exception:
            logger.exception("Compliance audit failed")

        set_schedule_dict(dept, res)
        
        if process_id: 
            progress_state[process_id] = 100
        return res
    except Exception as e:
        logger.exception(e)
        if process_id: 
            failure_details[process_id] = _failure_payload(
                "internal_error", "The solver hit an unexpected error",
                [f"{type(e).__name__}: {e}"],
                ["If this keeps happening, send this message to whoever maintains ASSIGNA."],
                [_fix("retry", "retry", "Try again",
                      "Runs the same settings once more. Nothing is changed.", recommended=True)])
            progress_state[process_id] = -1
        return "impossible"
    finally:
        if process_id:
            running_processes.discard(process_id)
            cancel_flags.discard(process_id)
            pending_approvals.pop(process_id, None)


# ── Coordinator-scoped generation ──────────────────────────────────────────────

def _filter_assigner_pool(
    assigner: FacultyAssigner,
    selected_faculty: list[str] | None,
    *,
    allow_minors_dept_wide: bool = True,
    department: str = "CCS",
) -> None:
    """Restrict assigner.faculty_list to the coordinator's selected pool when non-empty.
    When allow_minors_dept_wide is True, department instructors who specialize in minor
    courses (GEC/PE/NSTP) remain available so minor classes are not left TBA."""
    if not selected_faculty:
        return
    allowed = {str(n).strip() for n in selected_faculty if str(n).strip()}
    if not allowed:
        return
    from app.core.departments import is_minor_course
    filtered = []
    for f in assigner.faculty_list:
        if f.get("name") in allowed:
            filtered.append(f)
            continue
        if allow_minors_dept_wide:
            specs = f.get("specializations") or []
            if any(
                isinstance(sp, dict) and is_minor_course(str(sp.get("courseCode") or ""), department=department)
                for sp in specs
            ):
                filtered.append(f)
    if filtered:
        assigner.faculty_list = filtered


def generate_coordinator_schedule(
    process_id, program, semester, selected_rooms, pre_booked_events, phase_order=None, locked_events=None,
    resume=None, policy_override=None, department="CCS",
    selected_faculty=None, allow_minors_dept_wide=True,
    assignment_strategy="time_first", strict_load_plan=False,
):
    """Generate a schedule scoped to one program, respecting previously
    approved schedules as pre-booked constraints.

    Parameters
    ----------
    process_id : str
        UUID for progress tracking.
    program : str
        Program code (e.g., 'BSIT').
    semester : str or None
        Semester filter.
    selected_rooms : dict
        Coordinator-selected rooms {"lecture": [...], "lab": [...]}.
    pre_booked_events : list[dict]
        Events from all previously approved coordinator schedules.
    resume : dict or None
        Continue a failed attempt of this program (see prepare_resume).
    policy_override : dict or None
        {group: {setting: value}} placement-rule exceptions for THIS run only. Never saved.
    """
    dept = effective_dept(department)
    if process_id:
        running_processes.add(process_id)
        process_departments[process_id] = dept
    try:
        s = HierarchicalScheduler(process_id, phase_order=phase_order)

        if s.is_cancelled():
            if process_id: progress_state[process_id] = -2
            return "cancelled"

        s.load_data_for_program(program, selected_rooms, semester_filter=semester, department=dept)
        s._owner = program
        s._fingerprint0 = s._data_fingerprint(extra=pre_booked_events)

        if policy_override:
            problem = s.apply_policy_override(policy_override)
            if problem:
                if process_id:
                    failure_details[process_id] = _failure_payload(
                        "bad_rules", "These rule changes can't be used", [problem],
                        fixes=[_fix("restart", "retry", "Try again without the rule changes",
                                    "Runs with the standard placement rules.", recommended=True)])
                    progress_state[process_id] = -1
                return "impossible"

        logger.info(
            "Coordinator solve — program=%r semester requested=%r -> "
            "%d course(s) loaded, %d untagged course(s) defaulted to '1st Semester'",
            program, semester, len(s.all_courses), len(s.untagged_semester_courses),
        )
        if not s.all_courses:
            logger.error(
                "No courses found for program=%r semester=%r — check that "
                "courses carry that exact 'semester' value (a missing "
                "'semester' field silently defaults to '1st Semester')",
                program, semester,
            )
            if process_id:
                failure_details[process_id] = _failure_payload(
                    "no_courses", f"No courses found for {program}",
                    [f"No courses matched program '{program}' and semester '{semester}'."],
                    ["Check the 'semester' field on this program's courses."])
                progress_state[process_id] = -1
            return "impossible"

        # --- Inject pre-bookings from approved schedules ---
        if pre_booked_events:
            # BUGFIX: We MUST map room indices using the solver's own shuffled
            # normalized_rooms subset, NOT the global get_rooms(). Otherwise,
            # pre-booked blocks land on the wrong indices and the solver books
            # right over them, causing room conflicts across programs.
            rooms_config = s.normalized_rooms
            days = get_days(department)
            time_cfg = get_time(department)

            occ_slots, sec_occ, nstp_occ, fac_bookings = events_to_pre_bookings(
                pre_booked_events, rooms_config, days, time_cfg
            )

            # Merge into scheduler's occupancy state
            for key, slots in occ_slots.items():
                s.occupied_slots[key].update(slots)
            for key, slots in sec_occ.items():
                s.section_occupied[key].update(slots)
            for key, slots in nstp_occ.items():
                s.nstp_section_slots[key].update(slots)

            logger.info(
                "Injected %d pre-booked room keys and %d section keys",
                len(occ_slots), len(sec_occ)
            )

            # Remember how much of the selected rooms the approved schedules hold, so a failure can say so.
            programs = {}
            for e in pre_booked_events:
                key = e.get("program") or "?"
                programs[key] = programs.get(key, 0) + 1
            share = {}
            for rtype, room_list in (rooms_config or {}).items():
                rt = str(rtype).lower()
                used = sum(len(sl) for (t, _i), sl in s.occupied_slots.items() if t == rt)
                share[rt] = (used, len(room_list) * len(days) * s.slots_per_day)
            s._prebooked = {"programs": programs, "share": share}

        # --- Optional Program Load Plan (load_first) ---
        if assignment_strategy == "load_first":
            from app.core.load_planner import get_plan, normalize_plan_entries
            plan_doc = get_plan(dept, semester, program=program)
            plan_entries = normalize_plan_entries((plan_doc or {}).get("entries"))
            if not plan_entries:
                if strict_load_plan:
                    if process_id:
                        failure_details[process_id] = _failure_payload(
                            "load_plan",
                            "Strict Load Plan requires a saved plan",
                            [f"No saved Load Plan was found for {program} ({semester or 'this semester'})."],
                            ["Open Load Plan, assign sections, and click Save Plan before generating in Strict mode."],
                            fixes=[_fix("retry", "retry", "Open Load Plan", "Save a Load Plan first or disable Strict mode.", recommended=True)],
                        )
                        progress_state[process_id] = -1
                    return "impossible"
            else:
                plan_assigner = FacultyAssigner(department=dept, policy=s.policy)
                plan_assigner.load_faculty()
                _filter_assigner_pool(
                    plan_assigner, selected_faculty,
                    allow_minors_dept_wide=allow_minors_dept_wide, department=dept,
                )
                plan_assigner.configure_time(s.start_t, s.slots_per_day, s.inc_hr)
                if pre_booked_events and 'fac_bookings' in locals():
                    plan_assigner.inject_pre_booked_faculty(fac_bookings)
                    plan_assigner.inject_pre_booked_load(events_to_pre_booked_load(pre_booked_events, department=dept))
                s.set_faculty_plan(plan_entries, plan_assigner, strict=strict_load_plan)
                if pre_booked_events and 'fac_bookings' in locals():
                    for fac_name, intervals in fac_bookings.items():
                        for g_start, g_end in intervals:
                            for slot in range(g_start, g_end):
                                s.faculty_occupied[fac_name].add(slot)
                mode_label = "strictly enforcing" if strict_load_plan else "loaded"
                s.update_phase(0, 7, "Applying Load Plan…", detail=f"{mode_label.capitalize()} {len(plan_entries)} planned {program} section assignments")

        if resume:
            problem = s.apply_resume(resume.get("events"), resume.get("free_phases"),
                                     resume.get("fingerprint"), resume.get("manual_events"))
            if problem:
                if process_id:
                    failure_details[process_id] = _failure_payload(
                        "stale_progress", "The earlier attempt can't be continued", [problem],
                        fixes=[_fix("restart", "retry", "Start over",
                                    "Runs everything again with the current courses, rooms and approved schedules.",
                                    recommended=True)])
                    progress_state[process_id] = -1
                return "impossible"
        elif locked_events:
            s.inject_locked_events(locked_events)

        res = s.solve()
        if res == "cancelled":
            logger.info(f"Coordinator solve {process_id} stopped after cancel request.")
            if process_id:
                progress_state[process_id] = -2
            return "cancelled"
            
        if isinstance(res, dict) and res.get("status") == "failed":
            # Same rule as generate_schedule(): progress_state stays
            # numeric; the diagnostic dict is tracked separately.
            if process_id:
                failure_details[process_id] = res
                progress_state[process_id] = -1
            return "impossible"
            
        if res == "impossible":
            logger.error("Coordinator schedule generation failed: Impossible Constraints")
            if process_id:
                failure_details[process_id] = _failure_payload(
                    "unknown", "The solver stopped without a result",
                    ["The solver reported impossible constraints but did not say which phase failed."],
                    fixes=[_fix("retry", "retry", "Try again", "Runs the same settings once more. Nothing is changed.")])
                progress_state[process_id] = -1
            return "impossible"

        # --- Faculty Assignment ---
        s.update_progress(97)
        s.update_phase(7, 7, "Assigning Faculty (CP-SAT)...")
        assigner = FacultyAssigner(department=dept, policy=s.policy)
        assigner.load_faculty()
        _filter_assigner_pool(
            assigner, selected_faculty,
            allow_minors_dept_wide=allow_minors_dept_wide, department=dept,
        )
        assigner.configure_time(s.start_t, s.slots_per_day, s.inc_hr)

        # Pre-populate faculty slots from approved schedules to prevent
        # cross-program double-booking
        if pre_booked_events and 'fac_bookings' in locals():
            assigner.inject_pre_booked_faculty(fac_bookings)
            # ...and the LOAD they carry, so caps hold across programs
            assigner.inject_pre_booked_load(events_to_pre_booked_load(pre_booked_events, department=dept))

        res = assigner.assign(res)
        s.update_progress(98)
        s.update_phase(7, 7, "Repairing sections...")
        res = _run_section_repair(s, assigner, res)
        res = merge_contiguous_events(res)   # back-to-back halves -> one block

        # Log summary
        for row in assigner.load_summary():
            logger.debug(
                "Faculty load – %s (%s): %.1f / %.0f units | courses: %d%s",
                row["name"], row["status"],
                row["assigned_units"], row["effective_max"],
                row["course_count"],
                "  *** OVERLOADED ***" if row["overloaded"] else "",
            )

        # Strip internal tracking keys
        for event in res:
            for k in ('_start_slot', '_duration', '_room_type', '_room_idx', '_locked', '_phase', '_resumed'):
                event.pop(k, None)

        try:
            comp = audit_schedule_compliance(
                res,
                # With exceptions, check against the standing rules so any deviation shows up for the dean.
                policy=get_policy(department=dept) if s._policy_override else s.policy,
                courses=[c for _, c in s.all_courses],
                relaxed_phases=s.relaxed_phases,
                department=dept,
            )
            if s._policy_override:
                comp["policyOverrides"] = copy.deepcopy(s._policy_override)
            set_compliance_report(dept, comp, process_id)
        except Exception:
            logger.exception("Coordinator compliance audit failed")

        set_schedule_dict(dept, res)
        last_policy_override[dept] = {
            "program": program, "override": copy.deepcopy(s._policy_override) if s._policy_override else None,
        }

        if process_id:
            progress_state[process_id] = 100
        return res
    except Exception as e:
        logger.exception(e)
        if process_id:
            failure_details[process_id] = _failure_payload(
                "internal_error", "The solver hit an unexpected error",
                [f"{type(e).__name__}: {e}"],
                ["If this keeps happening, tell your admin and include this message."],
                [_fix("retry", "retry", "Try again", "Runs the same settings once more. Nothing is changed.",
                      recommended=True)])
            progress_state[process_id] = -1
        return "impossible"
    finally:
        if process_id:
            running_processes.discard(process_id)
            cancel_flags.discard(process_id)
            pending_approvals.pop(process_id, None)