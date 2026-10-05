from ortools.sat.python import cp_model
from collections import defaultdict
from app.core.globals import schedule_dict, progress_state, running_processes, cancel_flags, failure_details, phase_state
from app.core.firebase import get_courses, get_rooms, get_time, get_days, load_all_caches
from app.core.faculty_assigner import FacultyAssigner
import logging
import math
import random 
from typing import List, Dict, Tuple, Set, Optional
from enum import Enum

logger = logging.getLogger("schedgeneration")

# --- PHASES ---
class SchedulingPhase(Enum):
    NSTP = 1        # Phase 1: Strictly Fri/Sat only
    GEC_MAT = 2     # Phase 2: Strict Mon-Thu Pattern + Timeframes
    MAJORS_Y4 = 3   # Phase 3: Practicum
    MAJORS_Y3 = 4   
    MAJORS_Y2 = 5   
    MAJORS_Y1 = 6
    PE = 7          # Phase 7: Last (to fill edges)

# --- Constants ---
PHYSICAL_SESSION_LIMIT = 6 
MAX_PHYSICAL_SESSIONS_PER_DAY = 2 

# --- Mirrored-day templates for MAJORS_Y1..Y4 -------------------------------
# Master switch. Flip to False to get byte-identical pre-change behaviour so
# before/after solve times can be measured on the same data.
ENABLE_MAJOR_TEMPLATES = True

# Each requirement (one course-block's lecture OR lab) picks exactly ONE of:
#   tid -> (day indices touched, layout)
#   "same"   = one part on each day, identical intra-day offset (mirrored pair)
#   "contig" = all parts back-to-back on a single day (re-merged into one
#              event at extraction time, so the user sees one continuous block)
# Day indices assume 0=Mon .. 5=Sat, the same assumption GEC/NSTP already bake in.
MAJOR_TEMPLATES = {
    0: ((0, 1), "same"),    # Mon + Tue mirrored
    1: ((2,),   "contig"),  # Wed full
    2: ((3, 4), "same"),    # Thu + Fri mirrored
    3: ((5,),   "contig"),  # Sat full
}

MIN_SPLIT_SLOTS = 2   # never create a mirrored half shorter than 1 hour
MAX_FULL_SLOTS  = 8   # never create a single continuous block longer than 4 hours

# PE soft-preference weights [Plan B]. PE has no hard placement filter
# anymore (see get_valid_domain) -- these just steer the PE phase's own
# objective toward placements that are weekend, at the edge of the
# section's day, or adjacent to that section's NSTP slot. Tune after
# watching real PE-phase logs (each solve logs the actual hit-rate per tag).
PE_WEIGHT_WEEKEND = 3
PE_WEIGHT_EDGE = 2
PE_WEIGHT_NSTP_ADJACENT = 1

# Relaxation tiers tried in order when a majors phase will not solve.
#   0 = the four templates above
#   1 = the four templates + a full-day option on every other active day
#   2 = legacy create_constrained_session() behaviour (no mirroring)
MAJOR_TEMPLATE_TIERS = 3

# The order solve() falls back to today: phases sorted by their enum value.
# Exposed as a named constant so routers can advertise the default without
# recomputing/duplicating the sort logic.
DEFAULT_PHASE_ORDER = [p.name for p in sorted(SchedulingPhase, key=lambda p: p.value)]


_STATUS_NAMES = {
    cp_model.OPTIMAL: "OPTIMAL",
    cp_model.FEASIBLE: "FEASIBLE",
    cp_model.INFEASIBLE: "INFEASIBLE",
    cp_model.MODEL_INVALID: "MODEL_INVALID",
    cp_model.UNKNOWN: "UNKNOWN",
}


def solver_status_name(status) -> str:
    return _STATUS_NAMES.get(status, str(status))


def validate_phase_order(order: list) -> list:
    """Validate that `order` is an exact permutation of all phase names.

    Returns the corresponding list of SchedulingPhase members (in the
    given order) on success. Raises ValueError otherwise.
    """
    valid_names = {p.name for p in SchedulingPhase}
    if set(order) != valid_names or len(order) != len(valid_names):
        raise ValueError(
            f"phase_order must contain exactly these phases once each: {sorted(valid_names)}"
        )
    return [SchedulingPhase[name] for name in order]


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
        # Current relaxation tier while a phase model is being built
        self._relax_tier = 0
        
    def _get_next_schedule_id(self):
        id_val = self.schedule_id_counter
        self.schedule_id_counter += 1
        return id_val

    def update_progress(self, value):
        if self.process_id:
            progress_state[self.process_id] = value

    def update_phase(self, phase_index, total_phases, phase_name):
        if self.process_id:
            phase_state[self.process_id] = {
                "phase": phase_index,
                "totalPhases": total_phases,
                "phaseName": phase_name,
            }

    def is_cancelled(self):
        """Checked between phases so a Stop click actually halts the solve
        loop instead of merely hiding it from the frontend poller."""
        return self.process_id is not None and self.process_id in cancel_flags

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

    def load_data(self, semester_filter=None):
        self.update_progress(5)
        # Ensure caches are fresh
        load_all_caches()
        
        courses = get_courses()
        
        self.semester_filter = semester_filter
        courses = self._filter_by_semester(courses, semester_filter)
        
        self.all_courses = self.prioritize_and_partition_courses(courses)
        
        self.update_progress(15)
        self.rooms = get_rooms()
        self.normalized_rooms = {}
        for k, v in self.rooms.items():
            self.normalized_rooms[k.lower()] = v
            random.shuffle(self.normalized_rooms[k.lower()])

        self.update_progress(35)
        self.time_settings = get_time()
        
        self.update_progress(45)
        self.days = get_days()
        self.setup_time_parameters()
        self.update_progress(50)

    def load_data_for_program(self, program, selected_rooms, semester_filter=None):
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
        load_all_caches()

        courses = get_courses()

        # Filter to this program only
        courses = [c for c in courses if c.get('program') == program]
        logger.info(f"Coordinator solve: {len(courses)} courses for program {program}")

        self.semester_filter = semester_filter
        courses = self._filter_by_semester(courses, semester_filter)

        self.all_courses = self.prioritize_and_partition_courses(courses)

        self.update_progress(15)
        # Use coordinator-selected rooms instead of global rooms
        self.rooms = selected_rooms if selected_rooms else get_rooms()
        self.normalized_rooms = {}
        for k, v in self.rooms.items():
            self.normalized_rooms[k.lower()] = v if isinstance(v, list) else []
            random.shuffle(self.normalized_rooms[k.lower()])

        self.update_progress(35)
        self.time_settings = get_time()

        self.update_progress(45)
        self.days = get_days()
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
                
            if "NSTP" in code:
                phase = SchedulingPhase.NSTP
            elif code.startswith("GEC") or code.startswith("MAT"):
                phase = SchedulingPhase.GEC_MAT
            elif "PE" in code or "PATHFIT" in code:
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
        
        # Lunch Break: 11:30 - 12:30
        start_offset_hrs = 11.5 - self.start_t
        if start_offset_hrs >= 0:
            lunch_start_idx = int(start_offset_hrs / self.inc_hr)
            self.lunch_slots = {lunch_start_idx, lunch_start_idx + 1} 
        else:
            self.lunch_slots = set()

        # GEC/NSTP strict block-start times, as clock hours rather than raw
        # slot numbers. Converted to offsets HERE (once, when start_t/end_t/
        # slots_per_day are actually known) the same way lunch is above,
        # instead of being baked in as slot numbers that silently assumed a
        # 7am start. At the 7am-9pm default these reproduce today's hardcoded
        # [0,3,6,11,14,17,21,24] / [4,12,16] exactly.
        self.gec_strict_offsets = self._clock_hours_to_offsets(
            "GEC", [7.0, 8.5, 10.0, 12.5, 14.0, 15.5, 17.5, 19.0])
        self.nstp_strict_offsets = self._clock_hours_to_offsets(
            "NSTP", [9.0, 13.0, 15.0])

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

    def _analyze_phase_failure(self, phase, courses):
        """Analyzes why a specific phase failed to generate and returns a diagnostic payload."""
        phase_name = phase.name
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

        if phase_name == "GEC_MAT":
            reasons.append(f"GEC/MAT courses require strict Mon-Thu paired time slots across {total_sections} section block(s).")
            if lec_rooms <= 2:
                suggestions.append(f"You currently have only {lec_rooms} lecture room(s) assigned. Add at least 2-3 more lecture rooms.")
            suggestions.append("Check if GEC/MAT courses have duplicate block entries or tight time settings.")

        elif phase_name == "NSTP":
            reasons.append("NSTP courses are restricted strictly to Friday and Saturday time slots.")
            suggestions.append("Add more lecture rooms or ensure Friday/Saturday hours are not blocked.")

        elif "MAJORS" in phase_name:
            reasons.append(f"{phase_name} has {total_sections} major section(s) competing for limited specialized rooms.")
            if lab_rooms == 0:
                suggestions.append("No lab rooms are selected. Select dedicated lab rooms for major courses.")
            else:
                suggestions.append("Select additional lecture/lab rooms to resolve section scheduling collisions.")

        else:
            reasons.append(f"Could not find valid non-overlapping time slots for {len(courses)} courses in {phase_name}.")
            suggestions.append("Increase operating hours in Settings or add more available rooms.")

        return {
            "status": "failed",
            "failed_phase": phase_name,
            "solver_status": solver_status_name(last_status) if last_status is not None else None,
            "timed_out": timed_out,
            "course_count": len(courses),
            "section_count": total_sections,
            "reasons": reasons,
            "suggestions": suggestions,
            "solve_stats": [s for s in self.solve_stats if s["phase"] == phase_name],
        }
            
    def solve(self):
        self.update_progress(52)
        phases = defaultdict(list)
        
        for phase, course in self.all_courses:
            phases[phase].append(course)
            
        combined_schedule = []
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
            
            logger.info(f"Starting Phase {phase.name}: {len(p_courses)} courses")
            self.update_phase(i, total_p, phase.name)
            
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
            if ENABLE_MAJOR_TEMPLATES and phase.name.startswith("MAJORS"):
                base_timeout += 60
            logger.info("Phase %s budget: %ss (%d courses, %d requirements)",
                        phase.name, base_timeout, len(p_courses), req_count)
            
            p_sched = self.solve_phase_logic(p_courses, phase, base_timeout)
            
            if p_sched is None:
                logger.error(f"Failed Phase {phase.name}")
                return self._analyze_phase_failure(phase, p_courses)
                
            combined_schedule.extend(p_sched)
            self.update_progress(50 + int((i / total_p) * 45))
            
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
        is_major = phase.name.startswith("MAJORS")
        max_tier = (MAJOR_TEMPLATE_TIERS - 1) if (is_major and ENABLE_MAJOR_TEMPLATES) else 0

        tier = 0
        while tier <= max_tier:
            snapshot = (self.practicum_load_early_week, self.practicum_load_late_week)
            self._relax_tier = tier

            sched, status = self._build_and_solve(phase_courses, phase, timeout, tier)
            if sched is not None:
                if tier > 0:
                    logger.warning(
                        "Phase %s solved at RELAXED tier %d — %s",
                        phase.name, tier,
                        "full-day placement allowed on any day" if tier == 1
                        else "mirrored-day pattern dropped, legacy placement used")
                self._relax_tier = 0
                return sched

            # rebuild state that model construction mutates
            self.practicum_load_early_week, self.practicum_load_late_week = snapshot

            if tier == max_tier:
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
        
        self.add_room_consistency(model, phase_sessions)
        self._add_block_symmetry_breaking(model, phase_sessions)

        # PE is the one phase with an objective instead of pure feasibility —
        # steer toward weekend / day-edge / NSTP-adjacent placements without
        # making any of them a hard requirement. [Plan B]
        if phase == SchedulingPhase.PE and self._pe_objective_expr_terms:
            model.Maximize(sum(self._pe_objective_expr_terms))
        
        solver.parameters.max_time_in_seconds = float(timeout)
        
        # Auto-detect CPU cores. Cap at 4 to prevent cloud providers (like Railway) 
        # from heavily throttling the container for using too much shared CPU/RAM.
        import os
        available_cores = os.cpu_count() or 2
        solver.parameters.num_search_workers = min(available_cores, 4)
        
        status = solver.Solve(model)
        self._log_solve_stats(phase, tier, model, solver, status)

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
        self.add_room_consistency(model, sessions)
        if hook is not None:
            hook(model, sessions)
        solver.parameters.max_time_in_seconds = float(timeout)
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

        for day_idx in range(len(self.days)):
            base = day_idx * self.slots_per_day
            
            if is_nstp and day_idx not in [4, 5]: continue 
            if is_gec and day_idx not in [0, 1, 2, 3]: continue 
            
            if is_practicum and practicum_window is not None:
                if practicum_window == 0 and day_idx > 2: continue
                if practicum_window == 1 and day_idx < 3: continue

            if is_gec:
                allowed_offsets = self.gec_strict_offsets
            elif is_nstp:
                allowed_offsets = self.nstp_strict_offsets
            else:
                # PE now shares this same open domain with majors -- any
                # offset that fits the day and doesn't collide with existing
                # occupancy. Which of those candidates are actually GOOD for
                # PE (a weekend day, the edge of the section's day, next to
                # an NSTP slot) is scored as a soft preference in the PE
                # phase's objective instead of filtered here. [Plan B]
                allowed_offsets = range(0, self.slots_per_day - duration_slots + 1)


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
                
                is_preferred_day = True
                if is_y3_lab and day_idx > 3: 
                    is_preferred_day = False
                
                if not has_lunch_conflict and is_preferred_day:
                    primary_domain.append(start_slot)
                else:
                    secondary_domain.append(start_slot)
        
        return primary_domain + secondary_domain

    def _add_pe_preference_terms(self, model, s_var, sid, duration_slots,
                                  final_domain, occupied_slots, nstp_slots):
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

            if day_idx in (4, 5):  # Fri, Sat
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
            + PE_WEIGHT_EDGE * lit_edge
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
        title = course['title'].upper()
        
        is_practicum = "PRACTICUM" in title or "422" in code or "131" in code
        if is_practicum:
            return self.create_practicum_sessions(model, course, section_intervals, room_intervals)

        try:
            lec_u = float(course.get("unitsLecture", 0))
            lab_u = float(course.get("unitsLab", 0))
        except (ValueError, TypeError): 
            lec_u, lab_u = 0, 0
        
        num_blocks = int(course.get("blocks", 1))
        block_letters = [chr(ord('A') + b) for b in range(num_blocks)]
        only_blocks = getattr(self, "_only_blocks", None)     # set by solve_single_section()
        if only_blocks is not None:
            block_letters = [b for b in block_letters if b in only_blocks]
            num_blocks = len(block_letters)
        all_sess = []
        
        is_nstp = "NSTP" in code
        is_gec = code.startswith("GEC") or code.startswith("MAT")
        is_pe = "PE" in code or "PATHFIT" in code
        yr = int(course.get('yearLevel', 1))

        # Practicum already returned above, so anything left that is not
        # NSTP/GEC/PE is a MAJORS_Y1..Y4 course.
        tier = getattr(self, '_relax_tier', 0)
        use_templates = (
            ENABLE_MAJOR_TEMPLATES
            and tier < 2
            and not (is_nstp or is_gec or is_pe)
        )

        if use_templates:
            for blk in block_letters:
                if lec_u > 0:
                    s = self.create_template_sessions(
                        model, course, blk, 'lecture', int(lec_u * 2),
                        section_intervals, room_intervals, tier=tier)
                    if s is None: return None
                    all_sess.extend(s)
                if lab_u > 0:
                    lab_slots = 6 if lab_u == 1 else int(lab_u * 6)
                    s = self.create_template_sessions(
                        model, course, blk, 'lab', lab_slots,
                        section_intervals, room_intervals, tier=tier)
                    if s is None: return None
                    all_sess.extend(s)

            for blk in block_letters:
                blk_sess = [x for x in all_sess if x['blk'] == blk]
                if blk_sess: self.add_template_daily_limits(model, blk_sess)
            return all_sess

        # Handle Lecture Sessions
        if lec_u > 0:
            should_merge = is_nstp or is_gec or is_pe
            processed_indices = set()
            total_slots = int(lec_u * 2)
            
            if is_pe:
                count = 1; dur = total_slots
                if dur > 8: count, dur = 2, total_slots // 2
            else:
                if total_slots > 3 and not is_nstp: 
                    count, dur = 2, total_slots // 2
                else: 
                    count, dur = 1, total_slots
                if count > 2: count, dur = 2, total_slots // 2 
            
            for i in range(num_blocks):
                if i in processed_indices: continue
                blk = block_letters[i]
                
                if should_merge and (i + 1) < num_blocks:
                    blk_next = block_letters[i+1]
                    merged_sess = self.create_shared_session(
                        model, course, blk, blk_next, 'lecture', count, dur,
                        section_intervals, room_intervals, is_gec, is_nstp,
                        is_pe=is_pe
                    )
                    if merged_sess:
                        all_sess.extend(merged_sess)
                        processed_indices.add(i); processed_indices.add(i+1)
                        continue
                
                s = self.create_constrained_session(
                    model, course, blk, 'lecture', count, dur,
                    section_intervals, room_intervals, 
                    is_gec, is_nstp, is_pe, force_online=False
                )
                if s is None: return None
                all_sess.extend(s)
                processed_indices.add(i)

        # Handle Lab Sessions
        if lab_u > 0:
            if lab_u == 1: 
                count, dur = 2, 3 
            else: 
                total = int(lab_u * 6)
                count = 2; dur = total // 2
            if count > 2: count, dur = 2, total // 2
            
            for blk in block_letters:
                s = self.create_constrained_session(
                    model, course, blk, 'lab', count, dur,
                    section_intervals, room_intervals,
                    False, False, False, force_online=False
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
        
        try:
            l_u = float(course.get("unitsLecture", 0))
            lb_u = float(course.get("unitsLab", 0))
            total_hours = (lb_u * 3) + l_u
            if total_hours == 0: total_hours = 6
        except (ValueError, TypeError):
            total_hours = 6
            
        num_days = 3 if total_hours > 18 else 2
        hours_per_day = total_hours / num_days
        slots_per_day = int(math.ceil(hours_per_day / self.inc_hr))
        all_practicum_sess = []
        
        for blk in block_letters:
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
        
        created = []; day_vars = []
        rooms_avail = self.normalized_rooms.get(sess_type.lower(), [])
        r_indices = list(range(len(rooms_avail)))
        
        for i in range(num_sessions):
            sid = self._get_next_schedule_id()
            is_phys = (i < PHYSICAL_SESSION_LIMIT)
            s = model.NewIntVarFromDomain(cp_model.Domain.FromValues(valid_domain), f"s_sh_{sid}")
            e = model.NewIntVar(duration_slots, self.total_inc, f"e_sh_{sid}")
            d = model.NewIntVar(0, len(self.days)-1, f"d_sh_{sid}")
            
            model.Add(e == s + duration_slots)
            model.Add(s >= d * self.slots_per_day)
            model.Add(s < (d+1) * self.slots_per_day)
            
            iv1 = model.NewIntervalVar(s, duration_slots, e, f"iv_sh1_{sid}")
            iv2 = model.NewIntervalVar(s, duration_slots, e, f"iv_sh2_{sid}")
            section_intervals[sk1].append(iv1); section_intervals[sk2].append(iv2)

            if is_pe:
                # A merged pair serves BOTH blocks at once, so it needs to be
                # a good placement for either -- union the NSTP-adjacency
                # tracker the same way combined_occ already unions occupancy.
                nstp_occ = (self.nstp_section_slots.get(sk1, set())
                            | self.nstp_section_slots.get(sk2, set()))
                self._add_pe_preference_terms(
                    model, s, sid, duration_slots, valid_domain, combined_occ, nstp_occ)
            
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

        if is_gec and len(day_vars) == 2:
            model.AddAllowedAssignments([day_vars[0], day_vars[1]], [(0, 1), (1, 0), (2, 3), (3, 2)])
            m1 = model.NewIntVar(0, self.slots_per_day, f"m1_sh_{code}")
            m2 = model.NewIntVar(0, self.slots_per_day, f"m2_sh_{code}")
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
        
        created = []; day_vars = []
        rooms_avail = self.normalized_rooms.get(sess_type.lower(), [])
        r_indices = list(range(len(rooms_avail)))
        
        for i in range(num_sessions):
            sid = self._get_next_schedule_id()
            is_phys = (i < PHYSICAL_SESSION_LIMIT) and not force_online
            s = model.NewIntVarFromDomain(cp_model.Domain.FromValues(final_domain), f"s_{sid}")
            e = model.NewIntVar(duration_slots, self.total_inc, f"e_{sid}")
            d = model.NewIntVar(0, len(self.days)-1, f"d_{sid}")
            
            model.Add(e == s + duration_slots)
            model.Add(s >= d * self.slots_per_day)
            model.Add(s < (d+1) * self.slots_per_day)
            
            iv = model.NewIntervalVar(s, duration_slots, e, f"iv_{sid}")
            section_intervals[sk].append(iv)

            if is_pe:
                nstp_occ = self.nstp_section_slots.get(sk, set())
                self._add_pe_preference_terms(
                    model, s, sid, duration_slots, final_domain, occupied, nstp_occ)
            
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
        
        if is_gec and len(day_vars) == 2:
            model.AddAllowedAssignments([day_vars[0], day_vars[1]], [(0, 1), (1, 0), (2, 3), (3, 2)])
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

    def _template_candidates(self, tier):
        """Template set available at a given relaxation tier."""
        cand = dict(MAJOR_TEMPLATES)
        if tier >= 1:
            # Tier 1: keep the mirrored pairs, but allow a full-day placement
            # on any other active day rather than only Wed/Sat.
            next_id = 10
            for d in range(len(self.days)):
                if d in (2, 5):
                    continue
                cand[next_id] = ((d,), "contig")
                next_id += 1
        return cand

    def create_template_sessions(self, model, course, blk, sess_type,
                                 total_slots, section_intervals, room_intervals,
                                 tier=0):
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
        occupied = self.section_occupied.get(sk, set())

        if total_slots <= 0:
            return []

        half = total_slots // 2
        splittable = (total_slots % 2 == 0) and (half >= MIN_SPLIT_SLOTS)
        part_dur, n_parts = (half, 2) if splittable else (total_slots, 1)

        # 1. feasible templates -> allowed shared offsets
        cand = self._template_candidates(tier)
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
            if offs:
                allowed[tid] = sorted(offs)

        if not allowed:
            logger.warning(
                f"No template fits {code} {blk} ({sess_type}, {total_slots} slots) at tier {tier}")
            return None

        tag = f"{code}_{blk}_{sess_type}"

        # 2. decision layer: one literal per template + one shared offset
        tpl_lits = {tid: model.NewBoolVar(f"tpl{tid}_{tag}") for tid in allowed}
        model.AddExactlyOne(list(tpl_lits.values()))

        off_values = sorted({o for offs in allowed.values() for o in offs})
        off = model.NewIntVarFromDomain(
            cp_model.Domain.FromValues(off_values), f"off_{tag}")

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
        if rooms_avail:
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
            created.append({
                'id': sid, 'code': code, 'title': course['title'], 'prog': prog,
                'yr': yr, 'blk': blk, 'type': sess_type,
                'start': s, 'end': e, 'day': d, 'room': rv,
                'duration': part_dur,
                'req': tag, 'part': k,
                '_tpl': tpl_payload if k == 0 else None,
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
            if len(lits) > MAX_PHYSICAL_SESSIONS_PER_DAY:
                model.Add(sum(lits) <= MAX_PHYSICAL_SESSIONS_PER_DAY)

        if legacy:
            self.add_daily_limits(model, legacy)

    def _add_block_symmetry_breaking(self, model, sessions):
        """Blocks of the same course with identical prior occupancy are
        interchangeable. Order them by (template, offset) so the solver stops
        re-deriving the same schedule with the block labels permuted."""
        spd = self.slots_per_day
        by_course = defaultdict(list)
        for s in sessions:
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
            if p_on_d: model.Add(sum(p_on_d) <= MAX_PHYSICAL_SESSIONS_PER_DAY)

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
            if "NSTP" in e.get('courseCode', ''):
                self.nstp_section_slots[sk].update(slots)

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


def generate_schedule(process_id=None, semester=None, phase_order=None):
    if process_id:
        running_processes.add(process_id)
    try:
        s = HierarchicalScheduler(process_id, phase_order=phase_order)

        if s.is_cancelled():
            if process_id: progress_state[process_id] = -2
            return "cancelled"

        s.load_data(semester_filter=semester)
        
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
                failure_details[process_id] = {
                    "status": "failed",
                    "failed_phase": None,
                    "solver_status": None,
                    "timed_out": False,
                    "course_count": 0,
                    "section_count": 0,
                    "reasons": [
                        f"No courses matched semester '{semester}'." if semester
                        else "No courses were loaded."
                    ],
                    "suggestions": [
                        "Check the 'semester' field on your courses — it must match "
                        f"'{semester}' exactly." if semester else
                        "Check that the courses collection has data.",
                        "GET /schedule/diagnostic?semester=... reports how many "
                        "courses have no 'semester' field set at all.",
                    ],
                }
                progress_state[process_id] = -1
            return "impossible"
            
        if not s.rooms:
            logger.error("No rooms configured - check room settings")
            if process_id: progress_state[process_id] = -1
            return "impossible"
            
        total_room_count = sum(len(rooms) for rooms in s.rooms.values())
        if total_room_count == 0:
            logger.error("No actual rooms available in any category")
            if process_id: progress_state[process_id] = -1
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
            if process_id: progress_state[process_id] = -1
            return "impossible"

        # --- Faculty Assignment ---
        # Run BEFORE stripping internal tracking keys; the assigner needs
        # _start_slot and _duration for double-booking detection.
        s.update_progress(97)
        assigner = FacultyAssigner()
        assigner.load_faculty()
        assigner.configure_time(s.start_t, s.slots_per_day, s.inc_hr)
        res = assigner.assign(res)
        res = _run_section_repair(s, assigner, res)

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
            for k in ('_start_slot', '_duration', '_room_type', '_room_idx'):
                event.pop(k, None)

        # Ensure schedule_dict is cleared and updated properly
        schedule_dict.clear()
        # This part requires schedule_dict to be a DICTIONARY in globals.py
        schedule_dict.update({str(e['schedule_id']): e for e in res}) 
        
        if process_id: 
            progress_state[process_id] = 100
        return res
    except Exception as e:
        logger.exception(e)
        if process_id: 
            progress_state[process_id] = -1
        return "impossible"
    finally:
        if process_id:
            running_processes.discard(process_id)
            cancel_flags.discard(process_id)


# ── Coordinator-scoped generation ──────────────────────────────────────────────

def _parse_time_str(time_str):
    """Parse a time string like '7:00 AM' or '12:30 PM' to float hours.
    Returns float, e.g. 7.0, 12.5, 13.0."""
    time_str = time_str.strip()
    parts = time_str.split()
    if len(parts) != 2:
        return 0.0
    time_part, ampm = parts
    h, m = time_part.split(':')
    h, m = int(h), int(m)
    if ampm.upper() == 'PM' and h != 12:
        h += 12
    if ampm.upper() == 'AM' and h == 12:
        h = 0
    return h + m / 60.0


def events_to_pre_bookings(events, rooms_config, days, time_settings):
    """Convert persisted schedule events into occupied_slots, section_occupied,
    and faculty_bookings for injection into HierarchicalScheduler.

    Parameters
    ----------
    events : list[dict]
        Saved event objects with 'day', 'period', 'room', 'program', 'year',
        'block', 'assigned_faculty' fields.
    rooms_config : dict
        Global rooms dict, e.g. {"lecture": ["CL1","CL2"], "lab": ["Lab1"]}.
    days : list[str]
        Active days list, e.g. ["Monday", "Tuesday", ...].
    time_settings : dict
        {"start_time": 7, "end_time": 21}.

    Returns
    -------
    tuple of (occupied_slots, section_occupied, nstp_section_slots, faculty_bookings)
        occupied_slots: defaultdict(set) — (room_type, room_idx) → set of slot indices
        section_occupied: defaultdict(set) — (program, year, block) → set of slot indices
        nstp_section_slots: defaultdict(set) — (program, year, block) → set of slot indices
            occupied specifically by an NSTP course, for PE's NSTP-adjacency preference
        faculty_bookings: defaultdict(list) — faculty_name → list of (start, end) tuples
    """
    occupied_slots = defaultdict(set)
    section_occupied = defaultdict(set)
    nstp_section_slots = defaultdict(set)
    faculty_bookings = defaultdict(list)

    # Build room → (type, index) lookup from global rooms config
    room_lookup = {}
    for rtype, room_list in rooms_config.items():
        for idx, name in enumerate(room_list):
            room_lookup[name] = (rtype.lower(), idx)

    # Build day → day_index lookup
    day_indices = {d: i for i, d in enumerate(days)}

    start_t = float(time_settings.get("start_time", 7))
    inc_hr = 0.5
    slots_per_day = int((float(time_settings.get("end_time", 21)) - start_t) / inc_hr)

    for ev in events:
        day_name = ev.get('day', '')
        period = ev.get('period', '')
        room_name = ev.get('room', '')

        if not day_name or not period or day_name not in day_indices:
            continue

        # Parse period "7:00 AM - 8:30 AM" → start_hour, end_hour
        period_parts = period.split(' - ')
        if len(period_parts) != 2:
            continue

        start_hour = _parse_time_str(period_parts[0])
        end_hour = _parse_time_str(period_parts[1])

        day_idx = day_indices[day_name]

        # Convert to slot indices (same formula as HierarchicalScheduler)
        time_slot_start = int((start_hour - start_t) / inc_hr)
        time_slot_end = int((end_hour - start_t) / inc_hr)
        duration = time_slot_end - time_slot_start

        if time_slot_start < 0 or duration <= 0:
            continue

        global_start = day_idx * slots_per_day + time_slot_start

        # Room booking
        room_key = room_lookup.get(room_name)
        if room_key:
            for s in range(global_start, global_start + duration):
                occupied_slots[room_key].add(s)

        # Section booking
        sk = (ev.get('program', ''), ev.get('year', ''), ev.get('block', ''))
        for s in range(global_start, global_start + duration):
            section_occupied[sk].add(s)
        # NSTP slots specifically, same detection PE's soft preference in
        # HierarchicalScheduler.update_occupancy_from_schedule uses -- an
        # approved schedule from another program can carry NSTP sessions
        # that this program's later PE phase should still treat as
        # NSTP-adjacent. [Plan B]
        if "NSTP" in (ev.get('courseCode') or ev.get('baseCourseCode') or ''):
            for s in range(global_start, global_start + duration):
                nstp_section_slots[sk].add(s)

        # Faculty booking (don't skip GEC, a person can't be in two rooms at once)
        faculty = ev.get('faculty') or ev.get('assigned_faculty')
        if faculty and faculty != 'TBA':
            faculty_bookings[faculty].append((global_start, global_start + duration))

    logger.info(
        "Pre-bookings extracted: %d room keys, %d section keys, %d NSTP section keys, %d faculty",
        len(occupied_slots), len(section_occupied), len(nstp_section_slots), len(faculty_bookings)
    )
    return occupied_slots, section_occupied, nstp_section_slots, faculty_bookings


def events_to_pre_booked_load(events):
    """Per faculty LOAD already carried by approved schedules.

    events_to_pre_bookings() only returns time intervals, so a faculty member's
    units were invisible to the next program's assigner run and part-timers
    stacked far past their strict cap (23/15, 28/15). This returns what the
    assigner needs to keep caps correct across programs:
        {faculty: {"units", "inside", "outside", "preps": set[str]}}
    Merged classes (same faculty, day, room, period, code) count once.
    """
    from app.core.unit_balancing import (
        prep_key, build_title_map, REGULAR_START, REGULAR_END,
    )
    title_map = build_title_map()
    out = {}
    seen = set()
    eps = 1e-6

    for ev in events or []:
        name = ev.get('faculty') or ev.get('assigned_faculty')
        if not name or name == 'TBA':
            continue
        code = (ev.get('courseCode') or ev.get('baseCourseCode') or '').strip()
        entry = out.setdefault(name, {"units": 0.0, "inside": 0.0, "outside": 0.0, "preps": set()})
        if code:
            entry["preps"].add(prep_key(code, title_map))

        room   = (ev.get('room') or '').strip()
        day    = ev.get('day', '')
        period = ev.get('period', '') or ev.get('timeSlot', '') or ev.get('time', '')
        if room and room.upper() != 'TBA':
            key = (name, day, room, period, code)
            if key in seen:
                continue
            seen.add(key)

        try:
            units = float(ev.get('units', 0) or 0)
        except (TypeError, ValueError):
            units = 0.0

        inside = True
        parts = str(period).split(' - ')
        if len(parts) == 2:
            start_h, end_h = _parse_time_str(parts[0]), _parse_time_str(parts[1])
            if end_h <= REGULAR_START + eps or start_h >= REGULAR_END - eps:
                inside = False

        entry["units"] += units
        entry["inside" if inside else "outside"] += units

    return out


def generate_coordinator_schedule(
    process_id, program, semester, selected_rooms, pre_booked_events, phase_order=None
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
    """
    if process_id:
        running_processes.add(process_id)
    try:
        s = HierarchicalScheduler(process_id, phase_order=phase_order)

        if s.is_cancelled():
            if process_id: progress_state[process_id] = -2
            return "cancelled"

        s.load_data_for_program(program, selected_rooms, semester_filter=semester)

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
                failure_details[process_id] = {
                    "status": "failed",
                    "failed_phase": None,
                    "reasons": [f"No courses matched program '{program}' and semester '{semester}'."],
                    "suggestions": [
                        "Check the 'semester' field on this program's courses.",
                    ],
                }
                progress_state[process_id] = -1
            return "impossible"

        # --- Inject pre-bookings from approved schedules ---
        if pre_booked_events:
            # BUGFIX: We MUST map room indices using the solver's own shuffled
            # normalized_rooms subset, NOT the global get_rooms(). Otherwise,
            # pre-booked blocks land on the wrong indices and the solver books
            # right over them, causing room conflicts across programs.
            rooms_config = s.normalized_rooms
            days = get_days()
            time_cfg = get_time()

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
                progress_state[process_id] = -1
            return "impossible"

        # --- Faculty Assignment ---
        s.update_progress(97)
        assigner = FacultyAssigner()
        assigner.load_faculty()
        assigner.configure_time(s.start_t, s.slots_per_day, s.inc_hr)

        # Pre-populate faculty slots from approved schedules to prevent
        # cross-program double-booking
        if pre_booked_events and 'fac_bookings' in locals():
            assigner.inject_pre_booked_faculty(fac_bookings)
            # ...and the LOAD they carry, so caps hold across programs
            assigner.inject_pre_booked_load(events_to_pre_booked_load(pre_booked_events))

        res = assigner.assign(res)
        res = _run_section_repair(s, assigner, res)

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
            for k in ('_start_slot', '_duration', '_room_type', '_room_idx'):
                event.pop(k, None)

        schedule_dict.clear()
        schedule_dict.update({str(e['schedule_id']): e for e in res})

        if process_id:
            progress_state[process_id] = 100
        return res
    except Exception as e:
        logger.exception(e)
        if process_id:
            progress_state[process_id] = -1
        return "impossible"
    finally:
        if process_id:
            running_processes.discard(process_id)
            cancel_flags.discard(process_id)