"""
faculty_assigner.py
────────────────────────────────────────────────────────────────────────────────
Greedy post-solve faculty assignment.

After CP-SAT has placed every session in its time/room slot this module
assigns the best-qualified available faculty member to each event while
enforcing:

  • Specialization gate      – faculty.specializations must contain the courseCode
  • Tiered unit cap          – by PREP count (unique course titles), see unit_balancing
  • Deloading                – non-teaching units on the faculty record reduce teaching room
  • Excess outside 8-5       – full-time units above the regular cap ("excess", no maximum but
                               kept as low as possible). Up to FULLTIME_INSIDE_EXCESS_ALLOWANCE
                               (6) of those excess units may sit INSIDE 8-5; anything beyond that
                               must be outside it. Which classes are "the excess" does not matter,
                               only the totals do, so the check is on the faculty's SET of classes
                               and never on assignment order. Part-time is strict 15 + 3 and not
                               affected by the window rule.
  • Rebalance pass           – after the greedy pass, groups are moved off over-loaded faculty onto
                               faculty with regular room left whenever that lowers total excess
                               (then lowers inside-window excess).
  • TBA recovery             – ejection chain (multi level swaps) after the greedy pass, plus a
                               per group reason (tbaReason) for anything still unassigned
  • Specialization priority  – flagged courses go to that faculty first, as far as load allows
  • Double-booking guard     – STRICT: no faculty in two time-overlapping slots, ever. Every
                               placement is checked, ejection-chain rollbacks are exact (journal),
                               and a final pass un-assigns/re-homes anything that still overlaps
                               (including slots pre-booked by approved schedules).
  • Full-time preferences    – IGNORED entirely (never a constraint, never scored),
                               even if preferredDays / preferredTime* are set.
  • Part-time preferences    – HARD constraint: a part-time faculty member is only
                               eligible for a section if EVERY session in it falls
                               on one of their preferredDays AND inside their
                               preferredTimeStart–preferredTimeEnd window.
                               (Empty / unset preferences mean "no restriction".)
  • Section consistency      – ALL sessions (lecture + lab, across all days)
                               of the same (program, courseCode, block) go to
                               the same instructor
  • Merged-block consistency – merged blocks (e.g. 5-A / 5-B) → same instructor
                               for the shared lecture AND for each block's lab
  • Backtracking safety net  – a second pass attempts to resolve TBA groups
                               that the greedy pass could not satisfy

Integration
───────────
Call assign() BEFORE the internal '_start_slot'/'_duration' keys are stripped
from events (i.e. right after HierarchicalScheduler.solve() returns).

  assigner = FacultyAssigner()
  assigner.load_faculty()
  schedule = assigner.assign(schedule)   # mutates events in-place; returns same list
"""

from __future__ import annotations

import logging
import math
import re
from collections import Counter, defaultdict
from typing import Any

from app.core.firebase import db
from app.core.unit_balancing import (
    compute_effective_max_units,
    compute_load_limits,
    deload_total,
    get_workload_config,
    prep_key,
    REGULAR_START,
    REGULAR_END,
)
from app.core.departments import DEFAULT_DEPARTMENT, in_department, is_minor_course, norm_dept

logger = logging.getLogger("faculty_assigner")

# ── Tuneable weights ──────────────────────────────────────────────────────────
W_SPEC_RATING   = 100   # Specialization rating (1-5)
W_HEADROOM      =  10   # Remaining unit capacity
W_FULLTIME      =  20   # Prefer full-time over part-time
W_PREF_DAY      =   5   # Day falls within preferredDays
W_PREF_TIME     =   5   # Session fits within preferred time window
W_LOW_LOAD      =   8   # Favour less-loaded faculty (load balancing)
W_CONTINUITY    =  50   # Bonus for already teaching the same PREP (course title) in another block
W_EXCESS        =  30   # Penalty per unit of excess (keeps overload as low as possible)
W_PRIORITY      = 600   # Specialization flagged Priority (beats a 5-star rating gap of 400)
W_EXCESS_INSIDE =  15   # Extra penalty per unit of excess that sits INSIDE 8-5 (use the allowance last)

# FULL-TIME: how many EXCESS units (above the regular cap) may sit inside 8-5.
# Excess beyond this must be placed outside 8-5. Part-time is not affected.
# Ideally move this next to PARTTIME_BUFFER in unit_balancing.py so the scheduler shares it.
FULLTIME_INSIDE_EXCESS_ALLOWANCE = 6.0

# Rebalance pass tuning
MAX_REBALANCE_MOVES       = 200  # safety cap on accepted moves per run
REBALANCE_MAX_RATING_DROP = 1    # never hand a group to someone rated more than this below the current holder

# If a FULL-TIME group has no home under the strict rule (excess only outside
# 8-5), place it with the least overloaded full-time faculty instead of leaving
# it unassigned, and flag it (loadWarning). Part-time is NEVER relaxed.
ALLOW_FULLTIME_SOFT_FALLBACK = True

# Exact re-optimisation of the whole group -> faculty assignment (faculty_cpsat.py).
# It runs after the greedy / chain / soft / rebalance passes, starts from their
# plan and only replaces it with a better one. Times, rooms and mirrored-day
# templates are never touched.
USE_CPSAT_ASSIGNMENT = True
CPSAT_TIME_LIMIT     = 10.0    # seconds in total (60% load stage, 40% quality stage)
CPSAT_ALLOW_SOFT     = True    # True  = a group that would stay TBA may go past the full-time inside
                               #         allowance (flagged with loadWarning); part-time is never relaxed.
                               # False = strict: such a group stays TBA with a reason.
CHAIN_TIME_BUDGET    = 6.0     # seconds the ejection-chain pass may use in total (it can blow up when many groups are TBA)

# Slots run at 0.5 hr each, starting at 7:00 AM
SLOT_START_HOUR = 7.0
SLOT_INCREMENT  = 0.5


# ─────────────────────────────────────────────────────────────────────────────
class FacultyAssigner:
    # ── Initialisation ────────────────────────────────────────────────────────

    def __init__(self, department: str = DEFAULT_DEPARTMENT, policy: dict | None = None) -> None:
        # Only faculty of this department are ever auto-assigned. Faculty from
        # other departments (added by the Dean) are manual-assign only.
        self.department = norm_dept(department)
        self._policy_override = policy
        self._workload = get_workload_config(policy=policy, department=self.department)
        self.faculty_list: list[dict] = []
        self.tba_report: list[dict] = []
        self._pre_booked_load: dict[str, dict] = {}   # load already carried by approved schedules

        # Runtime tracking (reset on each assign() call)
        self._assigned_units:    dict[str, float]       = {}   # name → hours used
        self._faculty_preps:     dict[str, Counter]     = defaultdict(Counter)  # prep key -> #groups
        self._inside_units:      dict[str, float]       = {}   # units inside the regular window
        self._outside_units:     dict[str, float]       = {}   # units fully outside it
        self._faculty_slots:     dict[str, list[tuple]] = defaultdict(list)
        self._course_title_map:  dict[str, str]         = {}   # courseCode.upper() → courseTitle
        self._pre_booked_faculty: dict[str, list[tuple]] = {}  # injected pre-bookings from approved schedules

        # Time grid used to convert a global _start_slot into a clock hour.
        # Defaults match the scheduler defaults; call configure_time() to
        # sync with the admin's Time settings.
        self._start_hour:    float = SLOT_START_HOUR
        self._slots_per_day: int   = 28
        self._slot_inc:      float = SLOT_INCREMENT
        self._warned_prefs:  set[tuple] = set()

        # Undo log used only while the ejection chain runs (see _chain_place)
        self._journal: list[tuple] | None = None
        # Optional pre-planned fixed section bindings: {"PROG|CODE|BLK": faculty_name}
        self.fixed_assignments: dict[str, str] = {}
        self._fixed_group_ids: set[int] = set()

    # ── Data loading ──────────────────────────────────────────────────────────

    def load_faculty(self) -> None:
        """Pull non-archived faculty of THIS assigner's department from Firestore.

        Faculty from other departments are skipped here on purpose: removing
        them from faculty_list keeps them out of _find_best, _rarity, the
        backtracking pass and load_summary at once. A blank/missing Department
        counts as the home department (legacy / Excel-imported records).
        """
        docs = db.collection("faculty").where("archived", "==", False).stream()
        self.faculty_list = []
        skipped = 0
        for d in docs:
            data = d.to_dict()
            if not data:
                continue
            if not in_department(data, self.department):
                skipped += 1
                continue
            self.faculty_list.append(data)

        logger.info(
            "FacultyAssigner[%s]: loaded %d active faculty, skipped %d from other departments",
            self.department, len(self.faculty_list), skipped,
        )

    def _reset_tracking(self) -> None:
        self._assigned_units  = {f["name"]: 0.0 for f in self.faculty_list}
        self._faculty_preps   = defaultdict(Counter)
        self._inside_units    = {f["name"]: 0.0 for f in self.faculty_list}
        self._outside_units   = {f["name"]: 0.0 for f in self.faculty_list}
        self._faculty_slots   = defaultdict(list)
        self._fixed_group_ids = set()
        # Re-apply pre-booked faculty slots from approved schedules
        if self._pre_booked_faculty:
            for name, intervals in self._pre_booked_faculty.items():
                self._faculty_slots[name].extend(intervals)
        # Re-apply the LOAD (units, inside/outside split, preps) those approved
        # schedules already put on each faculty, so caps hold across programs.
        for name, info in self._pre_booked_load.items():
            if name not in self._assigned_units:
                continue
            self._assigned_units[name] += info.get("units", 0.0)
            self._inside_units[name]   += info.get("inside", 0.0)
            self._outside_units[name]  += info.get("outside", 0.0)
            for pk in info.get("preps", ()):
                self._faculty_preps[name][pk] += 1

    def inject_pre_booked_load(self, load: dict) -> None:
        """Carry load from previously approved schedules into this run.

        load: {faculty_name: {"units", "inside", "outside", "preps": set[str]}}
        from scheduler.events_to_pre_booked_load(). Call BEFORE assign().
        Without this each program's run starts every faculty at 0 units, so
        part-timers stack past their strict cap across programs.
        """
        self._pre_booked_load = load or {}
        logger.info("FacultyAssigner: carrying prior load for %d faculty", len(self._pre_booked_load))

    def inject_pre_booked_faculty(self, faculty_bookings: dict) -> None:
        """Pre-populate faculty time slots from previously approved schedules.
        
        Call this BEFORE assign(). The bookings are stored and automatically
        re-applied each time _reset_tracking() runs.

        Parameters
        ----------
        faculty_bookings : dict
            {faculty_name: [(start_slot, end_slot), ...]} from approved events.
        """
        self._pre_booked_faculty = faculty_bookings
        count = sum(len(v) for v in faculty_bookings.values())
        logger.info(
            "FacultyAssigner: queued %d pre-booked intervals for %d faculty",
            count, len(faculty_bookings)
        )

    def configure_time(
        self,
        start_hour:    float,
        slots_per_day: int,
        increment:     float = SLOT_INCREMENT,
    ) -> None:
        """Sync the slot→clock-hour conversion with the scheduler's time settings.

        Call BEFORE assign(). Without it the assigner assumes a 7:00 AM start
        with 28 half-hour slots per day.
        """
        self._start_hour    = float(start_hour)
        self._slots_per_day = max(1, int(slots_per_day))
        self._slot_inc      = float(increment)

    # ── Part-time preference gate (HARD constraint) ───────────────────────────

    @staticmethod
    def _is_part_time(faculty: dict) -> bool:
        """True for 'part-time', 'Part Time', 'part_time', 'Part-time Instructor', 'PT', ..."""
        status = re.sub(r"[^a-z]", "", str(faculty.get("status") or "full-time").lower())
        return status.startswith("part") or status == "pt"

    @staticmethod
    def _day_key(day: Any) -> str:
        """'Monday', 'monday', 'Mon', 'M', 'Tues', 'Th', 'Thurs' → 'mon', 'tue', 'thu', ..."""
        t = re.sub(r"[^a-z]", "", str(day or "").lower())
        if not t:
            return ""
        if t == "t":  return "tue"
        if t == "s":  return "sat"
        if t.startswith("th"): return "thu"
        if t.startswith("tu"): return "tue"
        if t.startswith("sa"): return "sat"
        if t.startswith("su"): return "sun"
        if t[0] == "m": return "mon"
        if t[0] == "w": return "wed"
        if t[0] == "f": return "fri"
        return t[:3]

    @staticmethod
    def _to_hour(value: Any) -> float | None:
        """Accept 8, 8.5, '8', '8:30', '08:30', '1:30 PM' → hour as float."""
        if value is None or isinstance(value, bool) or value == "":
            return None
        if isinstance(value, (int, float)):
            return float(value)
        text = str(value).strip().lower()
        try:
            return float(text)
        except ValueError:
            pass
        m = re.match(r"^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$", text)
        if not m:
            return None
        h, mi, ap = int(m.group(1)), int(m.group(2) or 0), m.group(3)
        if ap == "pm" and h < 12:
            h += 12
        elif ap == "am" and h == 12:
            h = 0
        return h + mi / 60.0

    def _part_time_prefs(
        self, faculty: dict
    ) -> tuple[set[str], float | None, float | None]:
        """Return (allowed_day_keys, window_start, window_end).

        An empty day set / None bound means "no restriction" on that axis.
        """
        raw_days = faculty.get("preferredDays") or []
        if isinstance(raw_days, str):
            raw_days = [d for d in re.split(r"[,/;]", raw_days) if d.strip()]
        days = {self._day_key(d) for d in raw_days if str(d).strip()}

        raw_start = faculty.get("preferredTimeStart")
        raw_end   = faculty.get("preferredTimeEnd")
        p_start   = self._to_hour(raw_start)
        p_end     = self._to_hour(raw_end)

        name = faculty.get("name", "?")
        for label, raw, parsed in (("preferredTimeStart", raw_start, p_start),
                                   ("preferredTimeEnd",   raw_end,   p_end)):
            if raw not in (None, "") and parsed is None and (name, label) not in self._warned_prefs:
                self._warned_prefs.add((name, label))
                logger.warning(
                    "FacultyAssigner: could not parse %s=%r for %s; ignoring it",
                    label, raw, name,
                )
        return days, p_start, p_end

    def _part_time_day_windows(self, faculty: dict) -> dict[str, tuple[float | None, float | None]]:
        """Return {day_key: (start_hour, end_hour)} for any per-day overrides in preferredDayTimes."""
        raw_map = faculty.get("preferredDayTimes")
        if not isinstance(raw_map, dict):
            return {}
        out: dict[str, tuple[float | None, float | None]] = {}
        for day_name, bounds in raw_map.items():
            if not isinstance(bounds, dict):
                continue
            dk = self._day_key(day_name)
            if not dk:
                continue
            s = self._to_hour(bounds.get("start"))
            e = self._to_hour(bounds.get("end"))
            if s is not None or e is not None:
                out[dk] = (s, e)
        return out

    def _respects_preferences(self, faculty: dict, events: list[dict]) -> bool:
        """True unless this faculty is part-time AND any event in `events`
        falls outside their preferred days or preferred time window (per-day or global).

        Full-time faculty are never restricted here.
        """
        if not self._is_part_time(faculty):
            return True

        days, p_start, p_end = self._part_time_prefs(faculty)
        day_windows = self._part_time_day_windows(faculty)
        if not days and p_start is None and p_end is None and not day_windows:
            return True

        eps = 1e-6
        for ev in events:
            dk = self._day_key(ev.get("day"))
            if days and dk not in days:
                return False

            win_s, win_e = day_windows.get(dk, (p_start, p_end))
            if win_s is None and win_e is None:
                continue
            start_slot = ev.get("_start_slot")
            dur        = ev.get("_duration")
            if start_slot is None or dur is None:
                continue  # cannot verify the time; the day check above still applied

            ev_start = self._start_hour + (start_slot % self._slots_per_day) * self._slot_inc
            ev_end   = ev_start + dur * self._slot_inc
            if win_s is not None and ev_start < win_s - eps:
                return False
            if win_e is not None and ev_end > win_e + eps:
                return False
        return True

    # ── Conflict helpers ──────────────────────────────────────────────────────

    @staticmethod
    def _overlaps(occupied: list[tuple[int, int]], s: int, e: int) -> bool:
        """True when [s, e) overlaps any interval in occupied."""
        for (os, oe) in occupied:
            if s < oe and e > os:
                return True
        return False

    def _reserve(self, name: str, start: int, duration: int) -> None:
        self._faculty_slots[name].append((start, start + duration))

    def _unreserve(self, name: str, start: int, duration: int) -> None:
        """Remove a previously reserved slot (for backtracking)."""
        pair = (start, start + duration)
        try:
            self._faculty_slots[name].remove(pair)
        except ValueError:
            pass

    # ── Eligibility ───────────────────────────────────────────────────────────

    def _build_title_map(self) -> dict[str, str]:
        """
        Build a { courseCode.upper() → normalised courseTitle } lookup map
        from the currently loaded course cache.

        This is the bridge between the scheduler (which works in course codes)
        and the specialization system (which now keys on course titles).
        Called once per assign() run.
        """
        from app.core.firebase import get_courses
        title_map: dict[str, str] = {}
        for c in get_courses(self.department):
            code  = (c.get("courseCode") or "").strip().upper()
            title = (c.get("title")      or "").strip()
            if code and title:
                title_map[code] = title
        return title_map

    @staticmethod
    def _normalise_title(t: str) -> str:
        """Lowercase + strip for comparison so minor whitespace/case diffs don't break matches."""
        return (t or "").strip().lower()

    def _has_specialization(self, faculty: dict, course_code: str) -> bool:
        """
        True if the faculty explicitly specializes in the requested course_code.
        Relies on `self._course_title_map`,
        which is built once per assign() run from the loaded course cache.
        """
        target_code  = course_code.upper().strip()
        target_title = self._normalise_title(self._course_title_map.get(target_code, ""))

        for s in faculty.get("specializations", []):
            if type(s) is str:
                continue

            # If the course code matches exactly, it's valid even if flagged as unmatched
            stored_code = (s.get("courseCode") or "").upper().strip()
            if stored_code and stored_code == target_code:
                return True

            if s.get("isUnmatched"):
                continue

            # Primary: match on courseTitle (new format)
            stored_title = self._normalise_title(s.get("title") or s.get("courseTitle") or "")
            if stored_title and target_title and stored_title == target_title:
                return True

        return False

    def _spec_rating(self, faculty: dict, course_code: str) -> int:
        target_code  = course_code.upper().strip()
        target_title = self._normalise_title(self._course_title_map.get(target_code, ""))

        for s in faculty.get("specializations", []):
            if type(s) is str: continue
            
            stored_code = (s.get("courseCode") or "").upper().strip()
            if stored_code and stored_code == target_code:
                return int(s.get("rating", 1))
                
            if s.get("isUnmatched"):
                continue
                
            stored_title = self._normalise_title(s.get("title") or s.get("courseTitle") or "")
            if stored_title and target_title and stored_title == target_title:
                return int(s.get("rating", 1))

        return 0

    def _spec_priority(self, faculty: dict, course_code: str) -> bool:
        """True if this faculty flagged the course (or same-titled course) as Priority."""
        target_code  = course_code.upper().strip()
        target_title = self._normalise_title(self._course_title_map.get(target_code, ""))
        for s in faculty.get("specializations", []):
            if type(s) is str or not s.get("priority"):
                continue
            stored_code = (s.get("courseCode") or "").upper().strip()
            if stored_code and stored_code == target_code:
                return True
            if s.get("isUnmatched"):
                continue
            stored_title = self._normalise_title(s.get("title") or s.get("courseTitle") or "")
            if stored_title and target_title and stored_title == target_title:
                return True
        return False

    def _refresh_workload_rules(self) -> dict[str, float]:
        self._workload = get_workload_config(policy=self._policy_override, department=self.department)
        return self._workload

    def _current_max(self, faculty: dict) -> float:
        """Regular cap from the faculty's CURRENT prep count."""
        name = faculty["name"]
        return compute_effective_max_units(
            faculty.get("status", "full-time"),
            len(self._faculty_preps[name]),
            workload=self._workload,
        )

    # ── Load rules (preps, deloading, excess outside the regular window) ──────

    def _prep_key(self, course_code: str) -> str:
        """Prep = unique course TITLE (CS101 and ITE101 both 'Programming 1' = 1 prep)."""
        return prep_key(course_code, self._course_title_map)

    def _split_units(self, events: list[dict]) -> tuple[float, float]:
        """
        (inside_units, outside_units) over UNIQUE slots.
        A session is 'outside' only if it ends by regularStart or starts at
        or after regularEnd. Sessions touching the window count as inside.
        Unknown times count as inside (strict).
        """
        eps = 1e-6
        reg_start = float(self._workload["regularStart"])
        reg_end = float(self._workload["regularEnd"])
        seen: set[tuple] = set()
        inside = outside = 0.0
        for ev in events:
            s, d = ev.get("_start_slot"), ev.get("_duration")
            if (s, d) in seen:
                continue
            seen.add((s, d))
            units = float(ev.get("units", 0))
            if s is None or d is None:
                inside += units
                continue
            start = self._start_hour + (s % self._slots_per_day) * self._slot_inc
            end   = start + d * self._slot_inc
            if end <= reg_start + eps or start >= reg_end - eps:
                outside += units
            else:
                inside += units
        return inside, outside

    def _load_state(self, faculty: dict, course_code: str, events: list[dict]):
        """Limits and unit totals as they WOULD be after adding this group."""
        name  = faculty["name"]
        preps = set(self._faculty_preps[name]) | {self._prep_key(course_code)}
        limits = compute_load_limits(
            faculty.get("status", "full-time"),
            len(preps),
            deload_total(faculty),
            workload=self._workload,
        )
        add_in, add_out = self._split_units(events)
        inside = self._inside_units.get(name, 0.0) + add_in
        total  = inside + self._outside_units.get(name, 0.0) + add_out
        return limits, inside, total

    def _fits_load(self, faculty: dict, course_code: str, events: list[dict]) -> bool:
        """
        HARD load rule.
          1. teaching + deloading never exceeds the absolute max
             (full-time: no max, part-time: cap + buffer).
          2. Full-time: units INSIDE the regular window never exceed the
             regular cap minus deloading PLUS the inside allowance,
             so every excess unit beyond the allowance is forced into sessions
             outside the window.
             This looks at the faculty's whole set of classes, so an early
             outside-window class never blocks a later inside one.
        The cap is evaluated with the projected prep count, so a course that
        adds a new prep (and drops the cap, e.g. 24 -> 21) is judged fairly.
        """
        eps = 1e-6
        limits, inside, total = self._load_state(faculty, course_code, events)
        if total > limits["teach_max"] + eps:
            return False
        if limits["excess_outside_only"] and inside > (
            limits["teach_regular"] + float(self._workload["fullTimeInsideExcess"]) + eps
        ):
            return False
        return True

    def _is_eligible(
        self,
        faculty: dict,
        course_code: str,
        start_slot:  int | None,
        duration:    int | None,
        unit_cost:   float,
    ) -> bool:
        name = faculty["name"]

        if start_slot is not None and duration is not None:
            if self._overlaps(self._faculty_slots[name], start_slot, start_slot + duration):
                return False

        # Minor courses need an explicit specialization. Load limits are a
        # group-level hard check done in _find_best via _fits_load().
        if is_minor_course(course_code, department=self.department) and not self._has_specialization(faculty, course_code):
            return False

        return True

    # ── Scoring ───────────────────────────────────────────────────────────────

    def _score(
        self,
        faculty:     dict,
        course_code: str,
        events:      list[dict],
    ) -> float:
        """
        Score a faculty candidate against an entire group of events.

        The score combines static factors (specialization, headroom, employment
        type) with per-event preference matching (preferred days and time
        windows), aggregated across ALL events in the group.
        """
        name   = faculty["name"]
        status = faculty.get("status", "full-time").lower()
        score  = 0.0

        if not self._has_specialization(faculty, course_code):
            score -= 5000

        # Limits and totals as they would be AFTER taking this group
        limits, inside, total = self._load_state(faculty, course_code, events)

        # Specialization quality, plus Priority flag
        score += self._spec_rating(faculty, course_code) * W_SPEC_RATING
        if self._spec_priority(faculty, course_code):
            score += W_PRIORITY

        # Headroom inside the regular window (already net of deloading and of
        # a cap drop when this course adds a new prep)
        score += (limits["teach_regular"] - inside) * W_HEADROOM

        # Keep excess as low as possible (full-time: above regular cap,
        # part-time: use of the 3 unit buffer)
        score -= max(0.0, total - limits["teach_regular"]) * W_EXCESS

        # Excess that lands INSIDE 8-5 uses the allowance: prefer to spend it last
        if limits["excess_outside_only"]:
            score -= max(0.0, inside - limits["teach_regular"]) * W_EXCESS_INSIDE

        # Load balance nudge
        score -= total * W_LOW_LOAD

        if status == "full-time":
            score += W_FULLTIME

        # Prep continuity: same course TITLE already taught (any code, any block)
        if self._prep_key(course_code) in self._faculty_preps.get(name, {}):
            score += W_CONTINUITY

        # ── Per-event preference factors (part-time only) ─────────────────────
        # Full-time faculty: preferredDays / preferredTimeStart / preferredTimeEnd
        # are ignored entirely, even if set. For part-timers they are already
        # enforced as hard constraints, so the bonus below only affects ranking
        # among part-timers who passed the gate.
        if not self._is_part_time(faculty):
            return score

        preferred_days = faculty.get("preferredDays", [])
        pref_start     = float(faculty.get("preferredTimeStart", SLOT_START_HOUR))
        pref_end       = float(faculty.get("preferredTimeEnd", 21.0))
        day_windows    = self._part_time_day_windows(faculty)
        slots_per_day  = 28  # (21 - 7) / 0.5

        day_hits  = 0
        time_hits = 0
        n_events  = len(events) or 1

        for ev in events:
            # Preferred day
            if preferred_days and ev.get("day") in preferred_days:
                day_hits += 1

            # Preferred time window (per-day override or global fallback)
            start_slot = ev.get("_start_slot")
            ev_units   = float(ev.get("units", 0))
            if start_slot is not None and ev_units:
                dk = self._day_key(ev.get("day"))
                win_s, win_e = day_windows.get(dk, (pref_start, pref_end))
                win_s = pref_start if win_s is None else win_s
                win_e = pref_end if win_e is None else win_e
                local_slot    = start_slot % slots_per_day
                ev_start_hour = SLOT_START_HOUR + local_slot * SLOT_INCREMENT
                ev_end_hour   = ev_start_hour + ev_units
                if ev_start_hour >= win_s and ev_end_hour <= win_e:
                    time_hits += 1

        # Scale proportionally: more matched events → higher bonus
        score += day_hits  * W_PREF_DAY
        score += time_hits * W_PREF_TIME

        return score

    # ── Grouping ──────────────────────────────────────────────────────────────

    def _group_events(self, schedule: list[dict]) -> list[list[dict]]:
        """
        Group events that must share the same faculty.

        Group key rules
        ───────────────
        section  – keyed by (program, courseCode, block)
                   → covers BOTH lecture and lab of the same section/block,
                   including split lectures across multiple days.

        merged   – schedule_id looks like "<num>-A" or "<num>-B"
                   → all events with the same numeric base are merged.
                   The merged blocks' OTHER sessions (labs) are also
                   linked into one super-group so all merged blocks
                   share the same faculty for everything.
        """
        groups: dict[str, list[dict]] = defaultdict(list)

        # First pass: identify which blocks are merged together
        # merge_base_id → set of (program, courseCode, block) section keys
        merged_sections: dict[str, set[str]] = defaultdict(set)

        for ev in schedule:
            sid  = str(ev.get("schedule_id", ""))
            m = re.match(r'^(\d+)-[A-Z]$', sid)
            if m:
                merge_base = m.group(1)
                code = ev.get("courseCode", "")
                blk  = ev.get("block", "")
                prog = ev.get("program", "")
                section_key = f"section_{prog}_{code}_{blk}"
                merged_sections[merge_base].add(section_key)

        # Build a mapping: section_key → canonical group key
        # For merged blocks, all their section keys map to the same canonical key
        section_to_canonical: dict[str, str] = {}
        for merge_base, section_keys in merged_sections.items():
            # Use the lexicographically first section key as the canonical one
            canonical = sorted(section_keys)[0]
            for sk in section_keys:
                # Only override if not already mapped to something else
                if sk in section_to_canonical:
                    # If already mapped, unify: point the new canonical to the old
                    existing = section_to_canonical[sk]
                    # Update all that point to `canonical` to point to `existing`
                    if existing != canonical:
                        target = min(existing, canonical)
                        other  = max(existing, canonical)
                        for k, v in section_to_canonical.items():
                            if v == other:
                                section_to_canonical[k] = target
                        canonical = target
                else:
                    section_to_canonical[sk] = canonical

        # Second pass: assign every event to its group
        for ev in schedule:
            code = ev.get("courseCode", "")
            blk  = ev.get("block", "")
            prog = ev.get("program", "")
            section_key = f"section_{prog}_{code}_{blk}"

            # Resolve to canonical key (handles merged blocks)
            group_key = section_to_canonical.get(section_key, section_key)
            groups[group_key].append(ev)

        return list(groups.values())

    # ── Assignment ────────────────────────────────────────────────────────────

    def _unique_slots(self, events: list[dict]) -> list[tuple[int, int]]:
        """
        Return de-duplicated (start_slot, duration) pairs.
        Merged events share the same slot; we must not double-count it.
        """
        seen: set[tuple[int, int]] = set()
        result = []
        for ev in events:
            s = ev.get("_start_slot")
            d = ev.get("_duration")
            if s is not None and d is not None:
                key = (s, d)
                if key not in seen:
                    seen.add(key)
                    result.append(key)
        return result

    def _total_unit_cost(self, events: list[dict]) -> float:
        """
        Unit cost for a group = sum of units for UNIQUE slots only.
        (Merged blocks teach one session that two blocks attend; count once.)
        """
        seen_slots: set[tuple] = set()
        total = 0.0
        for ev in events:
            s = ev.get("_start_slot")
            d = ev.get("_duration")
            key = (s, d)
            if key not in seen_slots:
                seen_slots.add(key)
                total += float(ev.get("units", 0))
        return total

    def _find_best(
        self,
        course_code: str,
        events:      list[dict],
    ) -> str | None:
        """
        Return the name of the highest-scoring eligible faculty member,
        or None if nobody is available.
        """
        # Build the set of distinct slots this group requires
        unique_slots = self._unique_slots(events)
        unit_cost    = self._total_unit_cost(events)

        candidates: list[tuple[float, str]] = []
        for faculty in self.faculty_list:
            # HARD constraint: part-time preferred days / time window
            if not self._respects_preferences(faculty, events):
                continue

            # HARD constraint: deloading, prep tier cap, excess only outside window
            if not self._fits_load(faculty, course_code, events):
                continue

            # Check against every distinct time slot the group occupies
            eligible = True
            for (start, dur) in unique_slots:
                if not self._is_eligible(faculty, course_code, start, dur, unit_cost):
                    eligible = False
                    break
            if eligible:
                score = self._score(faculty, course_code, events)
                candidates.append((score, faculty["name"]))

        if not candidates:
            return None

        candidates.sort(reverse=True)
        return candidates[0][1]

    def _apply_assignment(
        self,
        faculty_name: str,
        course_code:  str,
        events:       list[dict],
    ) -> None:
        """Mutate events with the assignment and update all tracking state."""
        fac_obj = next(f for f in self.faculty_list if f["name"] == faculty_name)

        # Compute the group-level score once
        group_score = round(self._score(fac_obj, course_code, events), 2)

        # Mark each event
        for ev in events:
            ev["faculty"]             = faculty_name
            ev["facultyAutoAssigned"] = True
            ev["assignmentScore"]     = group_score
            ev.pop("tbaReason", None)

        # Reserve unique time slots (avoid double-counting for merged blocks)
        for (start, dur) in self._unique_slots(events):
            self._reserve(faculty_name, start, dur)

        # Deduct unit cost once
        cost = self._total_unit_cost(events)
        self._assigned_units[faculty_name] = (
            self._assigned_units.get(faculty_name, 0.0) + cost
        )

        # Inside / outside split and prep tracking
        in_u, out_u = self._split_units(events)
        self._inside_units[faculty_name]  = self._inside_units.get(faculty_name, 0.0)  + in_u
        self._outside_units[faculty_name] = self._outside_units.get(faculty_name, 0.0) + out_u
        self._faculty_preps[faculty_name][self._prep_key(course_code)] += 1

        if self._journal is not None:
            self._journal.append(("apply", faculty_name, course_code, events))

    def _undo_assignment(
        self,
        faculty_name: str,
        course_code:  str,
        events:       list[dict],
    ) -> None:
        """Reverse a previous _apply_assignment (for backtracking)."""
        # Un-reserve unique time slots
        for (start, dur) in self._unique_slots(events):
            self._unreserve(faculty_name, start, dur)

        # Return unit cost
        cost = self._total_unit_cost(events)
        self._assigned_units[faculty_name] = max(
            0.0, self._assigned_units.get(faculty_name, 0.0) - cost
        )

        # Reverse inside / outside split and prep tracking
        in_u, out_u = self._split_units(events)
        self._inside_units[faculty_name]  = max(0.0, self._inside_units.get(faculty_name, 0.0)  - in_u)
        self._outside_units[faculty_name] = max(0.0, self._outside_units.get(faculty_name, 0.0) - out_u)
        pk = self._prep_key(course_code)
        self._faculty_preps[faculty_name][pk] -= 1
        if self._faculty_preps[faculty_name][pk] <= 0:
            del self._faculty_preps[faculty_name][pk]

        # Clear event fields
        for ev in events:
            ev["faculty"]             = "TBA"
            ev["facultyAutoAssigned"] = False
            ev["assignmentScore"]     = None

        if self._journal is not None:
            self._journal.append(("undo", faculty_name, course_code, events))

    def _rollback_to(self, mark: int) -> None:
        """
        Exactly reverse every apply/undo recorded after `mark`, newest first.
        Replaying the inverse in reverse order restores slots, units, preps and
        event fields to precisely what they were, so a failed chain can never
        leave two classes in the same slot.
        """
        journal, self._journal = self._journal, None      # don't log the inverse ops
        try:
            while journal is not None and len(journal) > mark:
                op, name, code, evs = journal.pop()
                if op == "apply":
                    self._undo_assignment(name, code, evs)
                else:
                    self._apply_assignment(name, code, evs)
        finally:
            self._journal = journal

    def _mark_tba(self, events: list[dict], course_code: str) -> None:
        for ev in events:
            ev["faculty"]             = "TBA"
            ev["facultyAutoAssigned"] = False
            ev["assignmentScore"]     = None

    # ── TBA recovery: ejection chain ──────────────────────────────────────────

    MAX_CHAIN_DEPTH = 3     # how many levels of "move X so Y can move so Z fits"
    MAX_EVICT       = 3     # groups one faculty may give up for a single placement

    @staticmethod
    def _slots_overlap(a: list[tuple[int, int]], b: list[tuple[int, int]]) -> bool:
        for (s1, d1) in a:
            for (s2, d2) in b:
                if s1 < s2 + d2 and s1 + d1 > s2:
                    return True
        return False

    def _groups_of(self, name: str, all_groups: list[list[dict]], skip: list[dict]) -> list[list[dict]]:
        return [g for g in all_groups if g is not skip and g[0].get("faculty") == name]

    def _candidates_for(self, code: str, group: list[dict]) -> list[dict]:
        """Faculty who could ever take this group (specialization and preferences)."""
        out = []
        for f in self.faculty_list:
            if not self._respects_preferences(f, group):
                continue
            if is_minor_course(code, department=self.department) and not self._has_specialization(f, code):
                continue
            out.append(f)
        out.sort(key=lambda f: self._score(f, code, group), reverse=True)
        return out

    def _chain_place(
        self,
        group: list[dict],
        all_groups: list[list[dict]],
        depth: int,
        locked: set[int],
    ) -> bool:
        import time
        if time.monotonic() > getattr(self, "_chain_deadline", float("inf")):
            return False                      # chain time budget used up
        owner = self._journal is None
        if owner:
            self._journal = []
        try:
            return self._chain_place_inner(group, all_groups, depth, locked)
        finally:
            if owner:
                self._journal = None

    def _chain_place_inner(
        self,
        group: list[dict],
        all_groups: list[list[dict]],
        depth: int,
        locked: set[int],
    ) -> bool:
        """
        Try to give `group` a faculty. If the best faculty is busy, evict the
        groups blocking them and recursively re-home those, up to
        MAX_CHAIN_DEPTH levels. Every move still passes the same hard rules
        (specialization, part-time preferences, load, double booking), and
        everything is rolled back if a chain fails.
        """
        code = group[0].get("courseCode", "")
        my_slots = self._unique_slots(group)

        # Plain placement first (no eviction needed)
        best = self._find_best(code, group)
        if best:
            self._apply_assignment(best, code, group)
            return True
        if depth >= self.MAX_CHAIN_DEPTH:
            return False

        for f in self._candidates_for(code, group):
            name = f["name"]
            blockers = [
                g for g in self._groups_of(name, all_groups, group)
                if self._slots_overlap(self._unique_slots(g), my_slots) and id(g) not in locked
            ]
            if not blockers or len(blockers) > self.MAX_EVICT:
                continue
            # A conflict with a group we may not touch (or a pre-booking) = skip
            if any(
                self._overlaps(self._faculty_slots[name], s, s + d)
                and not any(self._slots_overlap([(s, d)], self._unique_slots(b)) for b in blockers)
                for (s, d) in my_slots
            ):
                continue

            # Free the blockers, check the group now fits this faculty
            mark = len(self._journal)
            old = [(b, name, b[0].get("courseCode", "")) for b in blockers]
            for (b, nm, bc) in old:
                self._undo_assignment(nm, bc, b)

            fits = (
                self._fits_load(f, code, group)
                and all(self._is_eligible(f, code, s, d, 0.0) for (s, d) in my_slots)
            )
            if not fits:
                self._rollback_to(mark)
                continue

            self._apply_assignment(name, code, group)
            locked_next = locked | {id(group)}

            ok = True
            for b in blockers:
                if not self._chain_place(b, all_groups, depth + 1, locked_next):
                    ok = False
                    break

            if ok:
                logger.info(
                    "Chain: placed %s block %s -> %s by moving %d group(s)",
                    code, group[0].get("block", "?"), name, len(blockers),
                )
                return True

            # Roll everything back (exact reverse of every change since `mark`)
            self._rollback_to(mark)

        return False

    def _backtrack_tba_groups(
        self,
        tba_groups:  list[list[dict]],
        all_groups:  list[list[dict]],
    ) -> list[list[dict]]:
        """Run the ejection chain on every TBA group. Returns the ones still TBA."""
        import time
        self._chain_deadline = time.monotonic() + CHAIN_TIME_BUDGET
        initial_locked = set(self._fixed_group_ids)
        remaining: list[list[dict]] = []
        for g in tba_groups:
            if self._chain_place(g, all_groups, 0, set(initial_locked)):
                continue
            remaining.append(g)
        self._chain_deadline = float("inf")
        return remaining

    def _soft_place_fulltime(self, tba_groups: list[list[dict]]) -> list[list[dict]]:
        """
        Last resort for FULL-TIME only: give an unplaceable group to the full-time
        faculty who ends up with the least excess INSIDE the window, and flag it.
        Time conflicts, specialization rules and part-time limits still apply.
        """
        remaining: list[list[dict]] = []
        for g in tba_groups:
            code  = g[0].get("courseCode", "")
            slots = self._unique_slots(g)
            best = None
            for f in self.faculty_list:
                if self._is_part_time(f):
                    continue
                if is_minor_course(code, department=self.department) and not self._has_specialization(f, code):
                    continue
                if any(self._overlaps(self._faculty_slots[f["name"]], s, s + d) for (s, d) in slots):
                    continue
                limits, inside, _total = self._load_state(f, code, g)
                allow_in = float(self._workload["fullTimeInsideExcess"])
                over_inside = max(
                    0.0,
                    inside - (limits["teach_regular"] + allow_in),
                )
                key = (over_inside, -self._score(f, code, g))
                if best is None or key < best[0]:
                    best = (key, f["name"], over_inside)
            if best is None:
                remaining.append(g)
                continue
            self._apply_assignment(best[1], code, g)
            allow_in = float(self._workload["fullTimeInsideExcess"])
            reg_s = float(self._workload["regularStart"])
            reg_e = float(self._workload["regularEnd"])
            for ev in g:
                ev["loadWarning"] = (
                    f"Full-time excess placed inside {reg_s:g} to {reg_e:g} (+{best[2]:g} units beyond the "
                    f"{allow_in:g}-unit allowance); "
                    "no outside slot or other faculty available"
                )
            logger.warning(
                "Soft fallback: %s block %s -> %s (+%.1f inside units)",
                code, g[0].get("block", "?"), best[1], best[2],
            )
        return remaining

    # ── Rebalance: undo the order-dependence of the greedy pass ───────────────

    def _load_penalty(self, faculty: dict) -> tuple[float, float]:
        """
        (excess units, excess units sitting INSIDE 8-5) from the CURRENT tracking
        state. Lower is better. Excess = teaching units above the regular cap
        (cap minus deloading), whatever time they are at.
        """
        name   = faculty["name"]
        limits = compute_load_limits(
            faculty.get("status", "full-time"),
            len(self._faculty_preps[name]),
            deload_total(faculty),
            workload=self._workload,
        )
        excess = max(0.0, self._assigned_units.get(name, 0.0) - limits["teach_regular"])
        inside_over = 0.0
        if limits["excess_outside_only"]:
            inside_over = max(0.0, self._inside_units.get(name, 0.0) - limits["teach_regular"])
        return excess, inside_over

    def _move_group(self, group: list[dict], code: str, src: str, dst: str) -> None:
        self._undo_assignment(src, code, group)
        self._apply_assignment(dst, code, group)

    def _rebalance_load(self, groups: list[list[dict]]) -> int:
        """
        The greedy pass decides one group at a time and never looks back, so a
        faculty can end up over the regular cap while another qualified faculty
        still has regular room. Walk the over-loaded faculty and move one group
        at a time to whoever it helps most, as long as every hard rule still
        holds (specialization, part-time preferences, no double booking, prep
        tier cap, inside allowance, part-time max). A move is kept only if it
        lowers (total excess, excess inside 8-5) for the two faculty involved,
        so the pass always terminates. Priority specialists keep their priority
        courses, and a group never moves to someone rated far below its holder.
        Returns the number of groups moved.
        """
        eps     = 1e-6
        by_name = {f["name"]: f for f in self.faculty_list}
        moves   = 0
        improved = True

        while improved and moves < MAX_REBALANCE_MOVES:
            improved = False
            for g in groups:
                if id(g) in self._fixed_group_ids:
                    continue
                src_name = g[0].get("faculty")
                src = by_name.get(src_name)
                if src is None or not g[0].get("facultyAutoAssigned"):
                    continue
                before_src = self._load_penalty(src)
                if before_src[0] <= eps and before_src[1] <= eps:
                    continue

                code       = g[0].get("courseCode", "")
                slots      = self._unique_slots(g)
                unit_cost  = self._total_unit_cost(g)
                src_rating = self._spec_rating(src, code)
                src_prio   = self._spec_priority(src, code)

                best = None   # (key, dst_name)
                for dst in self.faculty_list:
                    dname = dst["name"]
                    if dname == src_name:
                        continue
                    if not self._has_specialization(dst, code):
                        continue
                    if src_prio and not self._spec_priority(dst, code):
                        continue
                    if self._spec_rating(dst, code) < src_rating - REBALANCE_MAX_RATING_DROP:
                        continue
                    if not self._respects_preferences(dst, g):
                        continue
                    if not self._fits_load(dst, code, g):
                        continue
                    if any(not self._is_eligible(dst, code, s, d, unit_cost) for (s, d) in slots):
                        continue

                    before_dst = self._load_penalty(dst)
                    self._move_group(g, code, src_name, dname)          # try it
                    after_src = self._load_penalty(src)
                    after_dst = self._load_penalty(dst)
                    self._move_group(g, code, dname, src_name)          # put it back

                    d_excess = (after_src[0] + after_dst[0]) - (before_src[0] + before_dst[0])
                    d_inside = (after_src[1] + after_dst[1]) - (before_src[1] + before_dst[1])
                    if d_excess < -eps or (abs(d_excess) <= eps and d_inside < -eps):
                        key = (d_excess, d_inside, -self._score(dst, code, g))
                        if best is None or key < best[0]:
                            best = (key, dname)

                if best is not None:
                    self._move_group(g, code, src_name, best[1])
                    for ev in g:
                        ev.pop("loadWarning", None)
                    moves += 1
                    improved = True
                    logger.info(
                        "Rebalance: %s block %s  %s -> %s (excess %+.1f, inside-excess %+.1f)",
                        code, g[0].get("block", "?"), src_name, best[1], best[0][0], best[0][1],
                    )
                    if moves >= MAX_REBALANCE_MOVES:
                        break
        return moves

    def _clear_stale_load_warnings(self, groups: list[list[dict]]) -> None:
        """Drop a soft-fallback loadWarning once its faculty is back within the inside allowance."""
        by_name = {f["name"]: f for f in self.faculty_list}
        for g in groups:
            if not any(ev.get("loadWarning") for ev in g):
                continue
            f = by_name.get(g[0].get("faculty"))
            if f is None:
                continue
            _, inside_over = self._load_penalty(f)
            if inside_over <= float(self._workload["fullTimeInsideExcess"]) + 1e-6:
                for ev in g:
                    ev.pop("loadWarning", None)

    def _enforce_no_double_booking(self, groups: list[list[dict]]) -> list[list[dict]]:
        """
        Final hard guarantee: no faculty teaches two overlapping slots, and none
        is booked over a slot already taken by an approved schedule.

        Reads the FINAL events (not the tracking state), keeps the first group
        in line for every slot, and for any group that overlaps: un-assigns it,
        tries to re-home it (same hard rules as the greedy pass), and otherwise
        leaves it TBA. Returns the groups that ended up TBA.
        """
        known = {f["name"] for f in self.faculty_list}
        kept: dict[str, list[tuple[int, int]]] = defaultdict(list)
        for name, intervals in (self._pre_booked_faculty or {}).items():
            kept[name].extend(intervals)

        clashes: list[list[dict]] = []
        ordered = (
            sorted(groups, key=lambda g: 0 if id(g) in self._fixed_group_ids else 1)
            if self._fixed_group_ids else groups
        )
        for g in ordered:
            name = g[0].get("faculty")
            if name in (None, "TBA") or name not in known:
                continue
            slots = [(s, s + d) for (s, d) in self._unique_slots(g)]
            if any(self._overlaps(kept[name], s, e) for (s, e) in slots):
                clashes.append(g)
            else:
                kept[name].extend(slots)

        still_tba: list[list[dict]] = []
        for g in clashes:
            name = g[0].get("faculty")
            code = g[0].get("courseCode", "")
            logger.error(
                "DOUBLE BOOKING prevented: %s block %s was on %s with an overlapping slot",
                code, g[0].get("block", "?"), name,
            )
            self._undo_assignment(name, code, g)
            best = self._find_best(code, g)
            if best:
                self._apply_assignment(best, code, g)
                for ev in g:
                    ev.pop("loadWarning", None)
                logger.warning("  re-homed %s block %s -> %s", code, g[0].get("block", "?"), best)
            else:
                self._mark_tba(g, code)
                still_tba.append(g)
        return still_tba

    def _enforce_part_time_cap(self, groups: list[list[dict]]) -> list[list[dict]]:
        """
        Safety net. Part-time total (including approved schedules) must never
        exceed 15 + 3. If anything slipped through, unassign the lowest scored
        groups until the cap holds. Returns groups that were un-assigned.
        """
        freed: list[list[dict]] = []
        by_name = {f["name"]: f for f in self.faculty_list}
        for name, f in by_name.items():
            if not self._is_part_time(f):
                continue
            limit = compute_load_limits(
                f.get("status", "part-time"), 0, deload_total(f), workload=self._workload
            )["teach_max"]
            mine = sorted(
                (g for g in groups if g[0].get("faculty") == name),
                key=lambda g: (
                    1 if id(g) in self._fixed_group_ids else 0,
                    g[0].get("assignmentScore") is not None,
                    g[0].get("assignmentScore") or 0,
                ),
            )
            while self._assigned_units.get(name, 0.0) > limit + 1e-6 and mine:
                g = mine.pop(0)
                self._undo_assignment(name, g[0].get("courseCode", ""), g)
                freed.append(g)
                logger.error("PART-TIME CAP: unassigned %s block %s from %s",
                             g[0].get("courseCode", ""), g[0].get("block", "?"), name)
        return freed

    def _tba_reason(self, group: list[dict]) -> str:
        """Plain language reason a group could not get a faculty."""
        code = group[0].get("courseCode", "")
        slots = self._unique_slots(group)
        minor = is_minor_course(code, department=self.department)
        spec_holders = [f for f in self.faculty_list if self._has_specialization(f, code)]
        if minor and not spec_holders:
            return "No faculty has this course as a specialization"
        pool = spec_holders or self.faculty_list
        pref = load_blocked = time_blocked = 0
        for f in pool:
            if not self._respects_preferences(f, group):
                pref += 1
            elif not self._fits_load(f, code, group):
                load_blocked += 1
            elif any(self._overlaps(self._faculty_slots[f["name"]], s, s + d) for (s, d) in slots):
                time_blocked += 1
        parts = []
        if time_blocked: parts.append(f"{time_blocked} busy at that time")
        if load_blocked: parts.append(f"{load_blocked} at their load limit")
        if pref:         parts.append(f"{pref} outside part time days or hours")
        return f"{len(pool)} qualified: " + ", ".join(parts) if parts else f"{len(pool)} qualified but none fit"

    # ── Public API ────────────────────────────────────────────────────────────

    def assign(self, schedule: list[dict]) -> list[dict]:
        """
        Assign faculty to every event.

        Call this BEFORE stripping the internal '_start_slot'/'_duration' keys.

        Parameters
        ----------
        schedule : list[dict]
            Output of HierarchicalScheduler.solve() — events still contain
            '_start_slot', '_duration', '_room_type', '_room_idx'.

        Returns
        -------
        The same list, mutated in-place, with 'faculty', 'facultyAutoAssigned',
        and 'assignmentScore' fields added to every event.
        """
        self._refresh_workload_rules()
        if not self.faculty_list:
            logger.warning("FacultyAssigner.assign() called before load_faculty(); loading now.")
            self.load_faculty()

        # Build courseCode → courseTitle map from the live course cache.
        # This is what makes specialization matching title-stable: even if a
        # courseCode is reused for a different subject next year, the title
        # lookup will point to the new subject, so only faculty specialised in
        # THAT subject will be eligible.
        self._course_title_map = self._build_title_map()
        logger.info(
            "FacultyAssigner: built title map for %d course codes",
            len(self._course_title_map),
        )

        self._reset_tracking()

        # Diagnostic: what the assigner actually sees for each part-timer.
        # If you never see this line in the console, an OLD faculty_assigner.py
        # is running (restart the backend after replacing the file).
        pts = [f for f in self.faculty_list if self._is_part_time(f)]
        logger.info(
            "FacultyAssigner: part-time hard constraints ACTIVE for %d of %d faculty",
            len(pts), len(self.faculty_list),
        )
        for f in pts:
            days, p_start, p_end = self._part_time_prefs(f)
            if not days and p_start is None and p_end is None:
                logger.warning(
                    "  part-time %s: status=%r but NO preferredDays/time saved -> unrestricted",
                    f.get("name"), f.get("status"),
                )
            else:
                logger.info(
                    "  part-time %s: status=%r days=%s window=%s-%s",
                    f.get("name"), f.get("status"),
                    sorted(days) or "any", p_start, p_end,
                )

        groups = self._group_events(schedule)

        logger.info(
            "FacultyAssigner: %d events → %d groups (sections)",
            len(schedule), len(groups),
        )

        # Log group composition for debugging
        for group in groups:
            codes   = set(ev.get("courseCode", "") for ev in group)
            blocks  = set(ev.get("block", "") for ev in group)
            types   = set(ev.get("session", "") or ev.get("_room_type", "") for ev in group)
            logger.debug(
                "  Group: %s block(s) %s | %d events | types: %s",
                codes, blocks, len(group), types,
            )

        # ── Apply manually pinned faculty + fixed Load Plan assignments first ─
        fixed_map = getattr(self, "fixed_assignments", None) or {}
        fixed_group_map: dict[int, str] = {}
        by_name = {f["name"]: f for f in self.faculty_list}

        # 1) Preserve faculty explicitly chosen on manually pinned (_locked) sessions
        for group in groups:
            locked_facs = {
                str(ev.get("faculty") or "").strip()
                for ev in group
                if ev.get("_locked")
                and str(ev.get("faculty") or "").strip()
                and str(ev.get("faculty") or "").strip().upper() != "TBA"
            }
            if len(locked_facs) != 1:
                continue
            fac_name = next(iter(locked_facs))
            if fac_name not in by_name:
                continue
            slots = self._unique_slots(group)
            if any(self._overlaps(self._faculty_slots[fac_name], s, s + d) for (s, d) in slots):
                logger.warning(
                    "Manually pinned faculty overlap for %s block %s (%s) — letting auto-assign resolve",
                    group[0].get("courseCode", ""), group[0].get("block", "?"), fac_name,
                )
                continue
            self._apply_assignment(fac_name, group[0].get("courseCode", ""), group)
            fixed_group_map[id(group)] = fac_name

        # 2) Apply fixed assignments from a pre-built Load Plan
        if fixed_map:
            for group in groups:
                if id(group) in fixed_group_map:
                    continue
                chosen = {
                    fixed_map[f"{ev.get('program', '')}|{ev.get('courseCode', '')}|{ev.get('block', '')}"]
                    for ev in group
                    if f"{ev.get('program', '')}|{ev.get('courseCode', '')}|{ev.get('block', '')}" in fixed_map
                }
                if len(chosen) != 1:
                    continue
                fac_name = next(iter(chosen))
                if fac_name not in by_name:
                    continue
                slots = self._unique_slots(group)
                if any(self._overlaps(self._faculty_slots[fac_name], s, s + d) for (s, d) in slots):
                    logger.warning(
                        "Fixed load-plan conflict for %s block %s (%s) — letting auto-assign resolve",
                        group[0].get("courseCode", ""), group[0].get("block", "?"), fac_name,
                    )
                    continue
                self._apply_assignment(fac_name, group[0].get("courseCode", ""), group)
                fixed_group_map[id(group)] = fac_name
        if fixed_group_map:
            self._fixed_group_ids = set(fixed_group_map.keys())
            logger.info(
                "FacultyAssigner: locked %d fixed group(s) (manual pins + load plan)",
                len(fixed_group_map),
            )

        # ── Sort groups: fewest qualified faculty first (hardest to satisfy) ──
        def _rarity(group: list[dict]) -> tuple[int, int, int]:
            code = group[0].get("courseCode", "")
            has_priority = any(self._spec_priority(f, code) for f in self.faculty_list)
            qualified_count = sum(
                1 for f in self.faculty_list
                if self._has_specialization(f, code)
                and self._respects_preferences(f, group)
            )
            # Secondary sort: larger groups (more slots) are harder to satisfy
            # Priority courses are placed first so their faculty still have room
            return (0 if has_priority else 1, qualified_count, -len(self._unique_slots(group)))

        groups.sort(key=_rarity)

        tba_groups: list[list[dict]] = []

        for group in groups:
            if id(group) in fixed_group_map:
                continue
            code = group[0].get("courseCode", "")
            best = self._find_best(code, group)

            if best:
                self._apply_assignment(best, code, group)
                blocks = sorted(set(ev.get("block", "?") for ev in group))
                logger.debug(
                    "Assigned %s → %s (block(s) %s, %d events)",
                    best, code, blocks, len(group),
                )
            else:
                self._mark_tba(group, code)
                tba_groups.append(group)
                blocks = sorted(set(ev.get("block", "?") for ev in group))
                pref_blocked = [
                    f["name"] for f in self.faculty_list
                    if self._has_specialization(f, code)
                    and not self._respects_preferences(f, group)
                ]
                logger.warning(
                    "TBA (greedy): no eligible faculty for %s block(s) %s (%d events)%s",
                    code, blocks, len(group),
                    f" | qualified but outside part-time preferences: {pref_blocked}"
                    if pref_blocked else "",
                )

        # ── Backtracking pass (ejection chain, capped by CHAIN_TIME_BUDGET) ───
        if tba_groups:
            logger.info(
                "Starting backtracking pass for %d TBA group(s)…",
                len(tba_groups),
            )
            tba_groups = self._backtrack_tba_groups(tba_groups, groups)

            if tba_groups and ALLOW_FULLTIME_SOFT_FALLBACK:
                tba_groups = self._soft_place_fulltime(tba_groups)

        # ── Rebalance pass: lower total excess after the greedy decisions ─────
        moved = self._rebalance_load(groups)
        if moved:
            logger.info("FacultyAssigner: rebalance moved %d group(s)", moved)
        self._clear_stale_load_warnings(groups)

        # ── Exact re-optimisation (CP-SAT) ────────────────────────────────────
        # Starts from the complete plan above and only replaces it with a better
        # one (fewer TBA, less excess, fewer full-timers pushed into 3+/5+ preps).
        # Skipped automatically when there is nothing to improve.
        self.cpsat_report = None
        if USE_CPSAT_ASSIGNMENT:
            try:
                from app.core.faculty_cpsat import optimize_assignment
                self.cpsat_report = optimize_assignment(
                    self, groups,
                    time_limit=CPSAT_TIME_LIMIT,
                    allow_soft=CPSAT_ALLOW_SOFT,
                    fixed_groups=fixed_group_map or None,
                )
                if self.cpsat_report.applied:
                    # the earlier TBA list is stale now
                    tba_groups = [g for g in groups if g[0].get("faculty") in (None, "TBA")]
            except Exception:
                logger.exception("CP-SAT assignment failed; keeping the previous result")

        # Hard guarantee: never leave a faculty double booked
        tba_groups = list(tba_groups) + self._enforce_no_double_booking(groups)

        # Part-time hard cap safety net (counts load from approved schedules too)
        freed = self._enforce_part_time_cap(groups)
        tba_groups = list(tba_groups) + freed

        # ── Final summary ─────────────────────────────────────────────────────
        self.tba_report = []
        for g in tba_groups:
            reason = self._tba_reason(g)
            for ev in g:
                ev["tbaReason"] = reason
            self.tba_report.append({
                "courseCode": g[0].get("courseCode", ""),
                "block":      g[0].get("block", ""),
                "program":    g[0].get("program", ""),
                "reason":     reason,
            })
            logger.warning("TBA: %s block %s: %s", g[0].get("courseCode", ""), g[0].get("block", ""), reason)

        if tba_groups:
            tba_codes = sorted(set(
                g[0].get("courseCode", "") for g in tba_groups
            ))
            logger.warning("Assignment complete. TBA courses: %s", tba_codes)
        else:
            logger.info("Assignment complete. All sessions assigned successfully.")

        # ── Consistency validation ────────────────────────────────────────────
        self._validate_consistency(schedule)

        return schedule

    # ── Validation ────────────────────────────────────────────────────────────

    def _validate_consistency(self, schedule: list[dict]) -> None:
        """
        Post-assignment validation: log warnings for any inconsistencies.
        """
        # Check 1: Same (program, courseCode, block) → same faculty
        section_faculty: dict[tuple, set[str]] = defaultdict(set)
        for ev in schedule:
            key = (ev.get("program", ""), ev.get("courseCode", ""), ev.get("block", ""))
            fac = ev.get("faculty", "TBA")
            if fac != "TBA":
                section_faculty[key].add(fac)

        for key, faculties in section_faculty.items():
            if len(faculties) > 1:
                logger.error(
                    "CONSISTENCY ERROR: Section %s has multiple faculty: %s",
                    key, faculties,
                )

        # Check 2: No faculty time conflicts
        faculty_intervals: dict[str, list[tuple[int, int, dict]]] = defaultdict(list)
        for ev in schedule:
            fac   = ev.get("faculty", "TBA")
            start = ev.get("_start_slot")
            dur   = ev.get("_duration")
            if fac != "TBA" and start is not None and dur is not None:
                faculty_intervals[fac].append((start, start + dur, ev))

        for fac, intervals in faculty_intervals.items():
            # De-duplicate (merged blocks share the same physical slot)
            seen_slots: set[tuple[int, int]] = set()
            unique_intervals: list[tuple[int, int, dict]] = []
            for (s, e, ev) in intervals:
                if (s, e) not in seen_slots:
                    seen_slots.add((s, e))
                    unique_intervals.append((s, e, ev))

            unique_intervals.sort()
            for i in range(len(unique_intervals) - 1):
                s1, e1, ev1 = unique_intervals[i]
                s2, e2, ev2 = unique_intervals[i + 1]
                if s2 < e1:
                    logger.error(
                        "TIME CONFLICT: %s double-booked: %s (%s) slots [%d-%d) "
                        "overlaps %s (%s) slots [%d-%d)",
                        fac,
                        ev1.get("courseCode"), ev1.get("block"), s1, e1,
                        ev2.get("courseCode"), ev2.get("block"), s2, e2,
                    )

        # Check 3: part-time preferences (hard constraint) must hold
        by_name = {f["name"]: f for f in self.faculty_list}
        for ev in schedule:
            fac = by_name.get(ev.get("faculty", "TBA"))
            if fac and not self._respects_preferences(fac, [ev]):
                logger.error(
                    "PREFERENCE VIOLATION: part-time %s assigned %s (%s) on %s %s "
                    "outside preferred days/time",
                    fac["name"], ev.get("courseCode"), ev.get("block"),
                    ev.get("day"), ev.get("period"),
                )

    # ── Diagnostic helper (optional) ─────────────────────────────────────────

    def load_summary(self) -> list[dict]:
        """
        Return a list of dicts summarising each faculty member's load after
        assign() has run. Useful for logging or a debug endpoint.
        """
        rows = []
        for f in self.faculty_list:
            name    = f["name"]
            status  = f.get("status", "full-time")
            used    = self._assigned_units.get(name, 0.0)
            preps   = len(self._faculty_preps.get(name, {}))
            deload  = deload_total(f)
            limits  = compute_load_limits(status, preps, deload, workload=self._workload)
            total   = used + deload
            excess  = max(0.0, total - limits["regular_cap"])
            inside_over = (
                max(0.0, self._inside_units.get(name, 0.0) - limits["teach_regular"])
                if limits["excess_outside_only"] else 0.0
            )
            rows.append({
                "name":           name,
                "status":         status,
                "assigned_units": round(used, 2),
                "deload_units":   round(deload, 2),
                "inside_units":   round(self._inside_units.get(name, 0.0), 2),
                "outside_units":  round(self._outside_units.get(name, 0.0), 2),
                "course_count":   preps,
                "prep_count":     preps,
                "effective_max":  limits["regular_cap"],
                "max_total":      None if math.isinf(limits["max_total"]) else limits["max_total"],
                "excess_units":   round(excess, 2),
                "inside_excess_units": round(inside_over, 2),
                "overloaded":     total > limits["max_total"]
                                  or inside_over > float(self._workload["fullTimeInsideExcess"]) + 1e-6,
            })
        rows.sort(key=lambda r: (-r["assigned_units"], r["name"]))
        return rows