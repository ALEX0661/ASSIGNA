"""
scheduling_policy.py
────────────────────
Configurable placement policy for the scheduler.

Every rule that used to be hard-coded in scheduler.py (GEC Mon/Tue + Wed/Thu
pairs at fixed start times, NSTP on Fri/Sat, the mirrored-day templates for
majors, which course codes count as GEC/NSTP/PE ...) now lives in ONE policy
document stored at Firestore `settings/scheduling_policy` and edited from the
admin Settings page.

DEFAULT_POLICY reproduces the pre-change behaviour exactly, so a deployment
that never touches the setting schedules byte-for-byte the same as before.

This module is deliberately free of a module-level Firebase import so the pure
helpers (normalize / validate / classify / compile) can be unit-tested without
credentials.
"""
from __future__ import annotations

import copy
import logging
import re
from typing import Optional

logger = logging.getLogger("scheduling_policy")

ALL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

# Category keys, in classification order. A course belongs to the FIRST
# category whose matcher hits; anything unmatched is a MAJORS course.
CATEGORY_ORDER = ["NSTP", "GEC", "PE", "MAJORS"]

PLACEMENT_MODES = ("flexible", "templates")
TIME_OF_DAY = ("any", "morning", "afternoon", "custom")
TIME_STRENGTH = ("prefer", "only")
# PE only: where in a section's day a class may go. prefer = favour the start or end of the day
# (soft, the old behaviour), only = nowhere else, any = no preference.
EDGE_RULES = ("prefer", "only", "any")
NOON = 12.0   # morning = class STARTS before this, afternoon = starts at/after it
LUNCH_START, LUNCH_END = 11.5, 12.5   # default midday break (11:30 AM – 12:30 PM)
TEMPLATE_LAYOUTS = ("mirrored", "full")

DEFAULT_WORKLOAD = {
    "fullTimeTier1Cap": 24.0,     # 1–2 preps
    "fullTimeTier2Cap": 21.0,     # 3–4 preps
    "fullTimeTier3Cap": 18.0,     # 5+ preps
    "partTimeCap": 15.0,          # regular cap
    "partTimeBuffer": 3.0,        # hard ceiling = partTimeCap + partTimeBuffer
    "fullTimeInsideExcess": 6.0,  # excess units allowed inside regular working window
    "regularStart": 8.0,          # standard working window start (8:00 AM)
    "regularEnd": 17.0,           # standard working window end (5:00 PM)
}

DEFAULT_POLICY = {
    "version": 1,
    "maxSessionsPerDay": 2,
    "lectureHoursPerUnit": 1.0,
    "labHoursPerUnit": 3.0,
    "lunchStart": LUNCH_START,
    "lunchEnd": LUNCH_END,
    "workload": dict(DEFAULT_WORKLOAD),
    "categories": {
        "NSTP": {
            "label": "NSTP",
            "description": "National Service Training Program",
            "match": {"prefixes": [], "contains": ["NSTP"]},
            "mode": "flexible",
            "allowedDays": ["Friday", "Saturday"],
            "dayPairs": [],
            "templates": [],
            "startTimes": [9.0, 13.0, 15.0],
            "mergeBlocks": True,
            "allowRelaxation": False,
            "spreadDays": False,
            "strictMerge": False,
            "strictLunch": False,
            "timeOfDay": "any",
            "timeFrom": 12.0,
            "timeTo": 21.0,
            "timeStrength": "prefer",
        },
        "GEC": {
            "label": "GEC & MAT",
            "description": "General education and math courses",
            "match": {"prefixes": ["GEC", "MAT"], "contains": []},
            "mode": "flexible",
            "allowedDays": ["Monday", "Tuesday", "Wednesday", "Thursday"],
            "dayPairs": [["Monday", "Tuesday"], ["Wednesday", "Thursday"]],
            # Kept populated so switching GEC to "templates" in the UI starts
            # from the same Mon/Tue - Wed full - Thu/Fri - Sat full layout the
            # majors use.
            "templates": [
                {"days": ["Monday", "Tuesday"], "layout": "mirrored"},
                {"days": ["Wednesday"], "layout": "full"},
                {"days": ["Thursday", "Friday"], "layout": "mirrored"},
                {"days": ["Saturday"], "layout": "full"},
            ],
            "startTimes": [7.0, 8.5, 10.0, 12.5, 14.0, 15.5, 17.5, 19.0],
            "mergeBlocks": True,
            "allowRelaxation": False,
            "spreadDays": False,
            "strictMerge": False,
            "strictLunch": False,
            "timeOfDay": "any",
            "timeFrom": 12.0,
            "timeTo": 21.0,
            "timeStrength": "prefer",
        },
        "PE": {
            "label": "PE / PATHFIT",
            "description": "Physical education (prefers weekends and day edges)",
            "match": {"prefixes": [], "contains": ["PE", "PATHFIT"]},
            "mode": "flexible",
            "allowedDays": list(ALL_DAYS),
            "dayPairs": [],
            "templates": [],
            "startTimes": [],
            "mergeBlocks": True,
            "allowRelaxation": False,
            "spreadDays": False,
            "strictMerge": False,
            "strictLunch": False,
            "timeOfDay": "any",
            "timeFrom": 12.0,
            "timeTo": 21.0,
            "timeStrength": "prefer",
            "edgeRule": "prefer",
        },
        "MAJORS": {
            "label": "Major courses",
            "description": "Everything that is not NSTP, GEC/MAT or PE",
            "match": {"prefixes": [], "contains": []},
            "mode": "templates",
            "allowedDays": list(ALL_DAYS),
            "dayPairs": [],
            "templates": [
                {"days": ["Monday", "Tuesday"], "layout": "mirrored"},
                {"days": ["Wednesday"], "layout": "full"},
                {"days": ["Thursday", "Friday"], "layout": "mirrored"},
                {"days": ["Saturday"], "layout": "full"},
            ],
            "startTimes": [],
            "mergeBlocks": False,
            "allowRelaxation": True,
            "spreadDays": False,
            "strictMerge": False,
            "strictLunch": False,
            "timeOfDay": "any",
            "timeFrom": 12.0,
            "timeTo": 21.0,
            "timeStrength": "prefer",
        },
    },
}


# ── Normalisation / validation ───────────────────────────────────────────────

def _as_str_list(v) -> list[str]:
    if not isinstance(v, list):
        return []
    return [str(x).strip() for x in v if str(x).strip()]


def _as_days(v) -> list[str]:
    out = []
    for d in _as_str_list(v):
        d = d.capitalize()
        if d in ALL_DAYS and d not in out:
            out.append(d)
    return sorted(out, key=ALL_DAYS.index)


def _as_times(v) -> list[float]:
    out = set()
    if not isinstance(v, list):
        return []
    for t in v:
        try:
            f = float(t)
        except (TypeError, ValueError):
            continue
        # snap to the 30-minute grid the solver uses
        f = round(f * 2) / 2
        if 0 <= f < 24:
            out.add(f)
    return sorted(out)


def normalize_policy(raw: Optional[dict]) -> dict:
    """Merge a (possibly partial / stale) stored policy onto the defaults and
    coerce every field into the shape the scheduler expects. Never raises."""
    pol = copy.deepcopy(DEFAULT_POLICY)
    if not isinstance(raw, dict):
        return pol

    try:
        mspd = int(raw.get("maxSessionsPerDay", pol["maxSessionsPerDay"]))
        pol["maxSessionsPerDay"] = max(1, min(mspd, 6))
    except (TypeError, ValueError):
        pass

    for field in ("lectureHoursPerUnit", "labHoursPerUnit"):
        if field in raw:
            try:
                val = float(raw[field])
                snapped = round(val * 2.0) / 2.0
                if 0.5 <= snapped <= 6.0:
                    pol[field] = snapped
            except (TypeError, ValueError):
                pass

    # Configurable lunch break window (snapped to 30-minute grid, 0.5h..3.0h duration)
    try:
        l_start_raw = raw.get("lunchStart", pol["lunchStart"])
        l_end_raw = raw.get("lunchEnd", pol["lunchEnd"])
        l_start = round(float(l_start_raw) * 2.0) / 2.0
        l_end = round(float(l_end_raw) * 2.0) / 2.0
        if 0.0 <= l_start < l_end <= 24.0 and 0.5 <= (l_end - l_start) <= 3.0:
            pol["lunchStart"] = l_start
            pol["lunchEnd"] = l_end
    except (TypeError, ValueError):
        pass

    # Configurable faculty workload caps & standard working window
    wl_in = raw.get("workload")
    if isinstance(wl_in, dict):
        wl = pol["workload"]
        _wl_bounds = (
            ("fullTimeTier1Cap", 3.0, 48.0),
            ("fullTimeTier2Cap", 3.0, 48.0),
            ("fullTimeTier3Cap", 3.0, 48.0),
            ("partTimeCap", 1.0, 36.0),
            ("partTimeBuffer", 0.0, 12.0),
            ("fullTimeInsideExcess", 0.0, 24.0),
        )
        for field, lo, hi in _wl_bounds:
            if field in wl_in and wl_in[field] is not None:
                try:
                    val = round(float(wl_in[field]) * 2.0) / 2.0
                    if lo <= val <= hi:
                        wl[field] = val
                except (TypeError, ValueError):
                    pass
        # Enforce monotonic tier ordering: 1-2 preps >= 3-4 preps >= 5+ preps
        if wl["fullTimeTier2Cap"] > wl["fullTimeTier1Cap"]:
            wl["fullTimeTier2Cap"] = wl["fullTimeTier1Cap"]
        if wl["fullTimeTier3Cap"] > wl["fullTimeTier2Cap"]:
            wl["fullTimeTier3Cap"] = wl["fullTimeTier2Cap"]

        try:
            r_start = round(float(wl_in.get("regularStart", wl["regularStart"])) * 2.0) / 2.0
            r_end = round(float(wl_in.get("regularEnd", wl["regularEnd"])) * 2.0) / 2.0
            if 0.0 <= r_start < r_end <= 24.0 and (r_end - r_start) >= 2.0:
                wl["regularStart"] = r_start
                wl["regularEnd"] = r_end
        except (TypeError, ValueError):
            pass

    cats_in = raw.get("categories") or {}
    for key in CATEGORY_ORDER:
        src = cats_in.get(key)
        if not isinstance(src, dict):
            continue
        dst = pol["categories"][key]

        if isinstance(src.get("label"), str) and src["label"].strip():
            dst["label"] = src["label"].strip()

        if key != "MAJORS" and isinstance(src.get("match"), dict):
            m = src["match"]
            dst["match"] = {
                "prefixes": [p.upper() for p in _as_str_list(m.get("prefixes"))],
                "contains": [p.upper() for p in _as_str_list(m.get("contains"))],
            }

        if src.get("mode") in PLACEMENT_MODES:
            dst["mode"] = src["mode"]
        if "allowedDays" in src:
            dst["allowedDays"] = _as_days(src.get("allowedDays"))
        if "dayPairs" in src:
            pairs = []
            for p in src.get("dayPairs") or []:
                dd = _as_days(p)
                if len(dd) == 2 and dd not in pairs:
                    pairs.append(dd)
            dst["dayPairs"] = pairs
        if "templates" in src:
            tpls = []
            for t in src.get("templates") or []:
                if not isinstance(t, dict):
                    continue
                layout = t.get("layout")
                days = _as_days(t.get("days"))
                if layout == "mirrored" and len(days) == 2:
                    tpls.append({"days": days, "layout": "mirrored"})
                elif layout == "full" and len(days) == 1:
                    tpls.append({"days": days, "layout": "full"})
            dst["templates"] = tpls
        if "startTimes" in src:
            dst["startTimes"] = _as_times(src.get("startTimes"))
        for flag in ("mergeBlocks", "allowRelaxation", "spreadDays", "strictMerge", "strictLunch"):
            if flag in src:
                dst[flag] = bool(src[flag])
        if key == "PE" and src.get("edgeRule") in EDGE_RULES:
            dst["edgeRule"] = src["edgeRule"]
        if src.get("timeOfDay") in TIME_OF_DAY:
            dst["timeOfDay"] = src["timeOfDay"]
        if src.get("timeStrength") in TIME_STRENGTH:
            dst["timeStrength"] = src["timeStrength"]
        for fld in ("timeFrom", "timeTo"):
            if fld in src:
                try:
                    f = round(float(src[fld]) * 2) / 2
                    if 0 <= f <= 24:
                        dst[fld] = f
                except (TypeError, ValueError):
                    pass
    return pol


def time_window_hours(cat: dict, open_h: float = 0.0, close_h: float = 24.0) -> Optional[tuple[float, float]]:
    """Clock-hour window [lo, hi) that a class START must fall in for this
    category, or None when there is no time-of-day rule."""
    tod = cat.get("timeOfDay", "any")
    if tod == "morning":
        return (open_h, NOON)
    if tod == "afternoon":
        return (NOON, close_h)
    if tod == "custom":
        return (float(cat.get("timeFrom", open_h)), float(cat.get("timeTo", close_h)))
    return None


_TOKEN_OK = re.compile(r"^[A-Z0-9_\-]+$")


def _days_txt(days) -> str:
    return ", ".join(d[:3] for d in days)


def check_raw_policy(raw) -> list[str]:
    """Errors for input that normalize_policy() would otherwise silently fix
    or drop (unknown day names, off-grid times, malformed pairs...). Runs on
    the payload exactly as received so the admin gets told, not guessed at."""
    errors: list[str] = []
    if not isinstance(raw, dict):
        return ["The policy was not sent in the expected format."]

    if "maxSessionsPerDay" in raw:
        try:
            v = int(raw["maxSessionsPerDay"])
            if not 1 <= v <= 6:
                errors.append("Max sessions per day must be between 1 and 6.")
        except (TypeError, ValueError):
            errors.append("Max sessions per day must be a whole number.")

    for field, label in (
        ("lectureHoursPerUnit", "Lecture hours per unit"),
        ("labHoursPerUnit", "Lab hours per unit"),
    ):
        if field in raw:
            try:
                v = float(raw[field])
                if not 0.5 <= v <= 6.0:
                    errors.append(f"{label} must be between 0.5 and 6 hours.")
                elif abs((v * 2.0) - round(v * 2.0)) > 1e-6:
                    errors.append(f"{label} must be in 0.5-hour increments (e.g. 1, 1.5, 2, 3).")
            except (TypeError, ValueError):
                errors.append(f"{label} must be a number.")

    # Lunch break validation
    if "lunchStart" in raw or "lunchEnd" in raw:
        ls_ok = le_ok = False
        ls = float(raw.get("lunchStart", LUNCH_START)) if raw.get("lunchStart") is not None else LUNCH_START
        le = float(raw.get("lunchEnd", LUNCH_END)) if raw.get("lunchEnd") is not None else LUNCH_END
        for fld, nice in (("lunchStart", "Lunch start"), ("lunchEnd", "Lunch end")):
            if fld not in raw:
                if fld == "lunchStart":
                    ls_ok = True
                else:
                    le_ok = True
                continue
            try:
                val = float(raw[fld])
                if not 0.0 <= val <= 24.0:
                    errors.append(f"{nice} must be between 12:00 AM and 12:00 AM (midnight).")
                elif abs(val * 2.0 - round(val * 2.0)) > 1e-6:
                    errors.append(f"{nice} ({_fmt_hour(val)}) must be on the 30-minute grid.")
                else:
                    if fld == "lunchStart":
                        ls = val
                        ls_ok = True
                    else:
                        le = val
                        le_ok = True
            except (TypeError, ValueError):
                errors.append(f"{nice} must be a number.")
        if ls_ok and le_ok:
            if le <= ls:
                errors.append("Lunch break must end after it starts.")
            elif (le - ls) < 0.5 - 1e-6:
                errors.append("Lunch break must be at least 30 minutes long.")
            elif (le - ls) > 3.0 + 1e-6:
                errors.append("Lunch break cannot exceed 3 hours.")

    # Faculty workload caps & standard working hours validation
    if "workload" in raw:
        wl_raw = raw.get("workload")
        if not isinstance(wl_raw, dict):
            errors.append("Workload settings were not sent in the expected format.")
        else:
            parsed_caps: dict[str, float] = {}
            for field, label, lo, hi in (
                ("fullTimeTier1Cap", "Full-time cap (1–2 preps)", 3.0, 48.0),
                ("fullTimeTier2Cap", "Full-time cap (3–4 preps)", 3.0, 48.0),
                ("fullTimeTier3Cap", "Full-time cap (5+ preps)", 3.0, 48.0),
                ("partTimeCap", "Part-time regular cap", 1.0, 36.0),
                ("partTimeBuffer", "Part-time buffer", 0.0, 12.0),
                ("fullTimeInsideExcess", "Full-time excess inside window", 0.0, 24.0),
            ):
                if field not in wl_raw or wl_raw[field] is None:
                    parsed_caps[field] = DEFAULT_WORKLOAD[field]
                    continue
                try:
                    val = float(wl_raw[field])
                    if not lo <= val <= hi:
                        errors.append(f"{label} must be between {lo:g} and {hi:g} units.")
                    elif abs(val * 2.0 - round(val * 2.0)) > 1e-6:
                        errors.append(f"{label} must be in 0.5-unit increments.")
                    else:
                        parsed_caps[field] = val
                except (TypeError, ValueError):
                    errors.append(f"{label} must be a number.")

            if all(k in parsed_caps for k in ("fullTimeTier1Cap", "fullTimeTier2Cap", "fullTimeTier3Cap")):
                if parsed_caps["fullTimeTier1Cap"] < parsed_caps["fullTimeTier2Cap"]:
                    errors.append("Full-time cap for 1–2 preps must be greater than or equal to the 3–4 preps cap.")
                if parsed_caps["fullTimeTier2Cap"] < parsed_caps["fullTimeTier3Cap"]:
                    errors.append("Full-time cap for 3–4 preps must be greater than or equal to the 5+ preps cap.")

            rs_ok = re_ok = False
            rs = DEFAULT_WORKLOAD["regularStart"]
            re_ = DEFAULT_WORKLOAD["regularEnd"]
            for fld, nice in (("regularStart", "Standard hours start"), ("regularEnd", "Standard hours end")):
                if fld not in wl_raw or wl_raw[fld] is None:
                    if fld == "regularStart":
                        rs_ok = True
                    else:
                        re_ok = True
                    continue
                try:
                    val = float(wl_raw[fld])
                    if not 0.0 <= val <= 24.0:
                        errors.append(f"{nice} must be between 12:00 AM and 12:00 AM (midnight).")
                    elif abs(val * 2.0 - round(val * 2.0)) > 1e-6:
                        errors.append(f"{nice} ({_fmt_hour(val)}) must be on the 30-minute grid.")
                    else:
                        if fld == "regularStart":
                            rs = val
                            rs_ok = True
                        else:
                            re_ = val
                            re_ok = True
                except (TypeError, ValueError):
                    errors.append(f"{nice} must be a number.")
            if rs_ok and re_ok:
                if re_ <= rs:
                    errors.append("Standard working hours must end after they start.")
                elif (re_ - rs) < 2.0 - 1e-6:
                    errors.append("Standard working window must be at least 2 hours long.")

    cats = raw.get("categories") or {}
    if not isinstance(cats, dict):
        return errors + ["Categories were not sent in the expected format."]

    for key in CATEGORY_ORDER:
        src = cats.get(key)
        if src is None:
            continue
        label = (src.get("label") if isinstance(src, dict) else None) or key
        if not isinstance(src, dict):
            errors.append(f"{label}: settings were not sent in the expected format.")
            continue

        if "mode" in src and src["mode"] not in PLACEMENT_MODES:
            errors.append(f"{label}: unknown placement mode \u201c{src['mode']}\u201d.")

        def day_ok(d) -> bool:
            return isinstance(d, str) and d.strip().capitalize() in ALL_DAYS

        for d in src.get("allowedDays") or []:
            if not day_ok(d):
                errors.append(f"{label}: \u201c{d}\u201d is not a valid day.")

        for p in src.get("dayPairs") or []:
            if not isinstance(p, (list, tuple)) or len(p) != 2 or not all(day_ok(d) for d in p):
                errors.append(f"{label}: a day pair must be exactly two valid days.")
            elif str(p[0]).strip().capitalize() == str(p[1]).strip().capitalize():
                errors.append(f"{label}: a day pair needs two different days (got {p[0]} twice).")

        for t in src.get("templates") or []:
            if not isinstance(t, dict):
                errors.append(f"{label}: a template was not sent in the expected format.")
                continue
            days = t.get("days") or []
            layout = t.get("layout")
            if not all(day_ok(d) for d in days):
                errors.append(f"{label}: a template contains an invalid day.")
            elif layout == "mirrored" and len({str(d).capitalize() for d in days}) != 2:
                errors.append(f"{label}: a mirrored template needs two different days.")
            elif layout == "full" and len(days) != 1:
                errors.append(f"{label}: a full-day template needs exactly one day.")
            elif layout not in TEMPLATE_LAYOUTS:
                errors.append(f"{label}: unknown template layout \u201c{layout}\u201d.")

        if "timeOfDay" in src and src["timeOfDay"] not in TIME_OF_DAY:
            errors.append(f"{label}: unknown time of day \u201c{src['timeOfDay']}\u201d.")
        if "timeStrength" in src and src["timeStrength"] not in TIME_STRENGTH:
            errors.append(f"{label}: time of day must be either \u201cprefer\u201d or \u201conly\u201d.")
        if "edgeRule" in src and src["edgeRule"] not in EDGE_RULES:
            errors.append(f"{label}: the start-or-end-of-day rule must be \u201cprefer\u201d, \u201conly\u201d or \u201cany\u201d.")
        for fld, nice in (("timeFrom", "earliest"), ("timeTo", "latest")):
            if fld in src:
                try:
                    f = float(src[fld])
                    if not 0 <= f <= 24:
                        errors.append(f"{label}: the {nice} start time must be between 0:00 and 24:00.")
                    elif abs(f * 2 - round(f * 2)) > 1e-6:
                        errors.append(f"{label}: {_fmt_hour(f)} is not on the 30-minute grid.")
                except (TypeError, ValueError):
                    errors.append(f"{label}: the {nice} start time is not a number.")
        if src.get("timeOfDay") == "custom":
            try:
                if float(src.get("timeFrom", 0)) >= float(src.get("timeTo", 24)):
                    errors.append(f"{label}: the custom time window must end after it starts.")
            except (TypeError, ValueError):
                pass

        for t in src.get("startTimes") or []:
            try:
                f = float(t)
            except (TypeError, ValueError):
                errors.append(f"{label}: start time \u201c{t}\u201d is not a number.")
                continue
            if not 0 <= f < 24:
                errors.append(f"{label}: start time {f:g} is not between 0:00 and 23:30.")
            elif abs(f * 2 - round(f * 2)) > 1e-6:
                errors.append(f"{label}: {_fmt_hour(f)} is not on the 30-minute grid. Use a time that ends in :00 or :30.")

        m = src.get("match")
        if isinstance(m, dict) and key != "MAJORS":
            for field in ("prefixes", "contains"):
                for tok in m.get(field) or []:
                    up = str(tok).strip().upper()
                    if up and not _TOKEN_OK.match(up):
                        errors.append(
                            f"{label}: course-code matcher \u201c{tok}\u201d may only use letters, digits, - and _ (no spaces).")
    return errors


def validate_policy(
    pol: dict,
    active_days: Optional[list[str]] = None,
    start_hour: Optional[float] = None,
    end_hour: Optional[float] = None,
) -> tuple[list[str], list[str]]:
    """Return (errors, warnings) for an already-normalised policy.
    Errors block saving; warnings are shown but allowed.

    active_days / start_hour / end_hour are optional. When given, the policy is
    also checked against the term's real week and operating hours, which is
    where most "impossible" settings come from (a template on a day that is
    switched off, a 7:00 AM start when the day opens at 8:00 ...)."""
    errors: list[str] = []
    warnings: list[str] = []
    active = list(active_days) if active_days is not None else None
    have_window = start_hour is not None and end_hour is not None
    l_start, l_end = policy_lunch_window(pol)
    wl = policy_workload_rules(pol)
    token_owner: dict[tuple[str, str], str] = {}

    if have_window:
        if l_start < start_hour - 1e-6 or l_end > end_hour + 1e-6:
            warnings.append(
                f"Lunch break ({_fmt_hour(l_start)} \u2013 {_fmt_hour(l_end)}) falls outside operating hours "
                f"({_fmt_hour(start_hour)} \u2013 {_fmt_hour(end_hour)})."
            )
        if wl["regularStart"] <= start_hour + 1e-6 and wl["regularEnd"] >= end_hour - 1e-6:
            warnings.append(
                f"Standard working hours ({_fmt_hour(wl['regularStart'])} \u2013 {_fmt_hour(wl['regularEnd'])}) "
                f"cover all operating hours, leaving 0 hours outside the window for full-time excess."
            )

    for key in CATEGORY_ORDER:
        c = pol["categories"][key]
        label = c.get("label", key)

        if c["mode"] == "templates":
            tpls = c["templates"]
            if not tpls:
                errors.append(f"{label}: template mode needs at least one day template. "
                              f"Add one, or switch to \u201cPick from allowed days\u201d.")
            else:
                if not any(t["layout"] == "full" for t in tpls):
                    warnings.append(
                        f"{label}: no full-day template. Short classes that cannot be split "
                        f"in half will be placed on a single day of a mirrored pair instead.")
                if active is not None:
                    usable = [t for t in tpls if all(d in active for d in t["days"])]
                    if not usable:
                        used = sorted({d for t in tpls for d in t["days"]}, key=ALL_DAYS.index)
                        errors.append(
                            f"{label}: none of its templates can be used, because every day they need "
                            f"({_days_txt(used)}) is switched off. Turn a day back on or edit the templates.")
                    elif len(usable) < len(tpls):
                        warnings.append(
                            f"{label}: {len(tpls) - len(usable)} template(s) will be skipped because "
                            f"they use a day that is switched off.")
                    if c.get("spreadDays") and len(usable) < 2:
                        warnings.append(f"{label}: \u201cspread across days\u201d has no effect with fewer than two usable templates.")
        else:
            if not c["allowedDays"]:
                errors.append(f"{label}: pick at least one allowed day.")
            elif active is not None and not any(d in active for d in c["allowedDays"]):
                errors.append(
                    f"{label}: every allowed day ({_days_txt(c['allowedDays'])}) is switched off, so these "
                    f"classes cannot be placed anywhere. Turn one back on or allow another day.")
            for p in c["dayPairs"]:
                missing = [d for d in p if d not in c["allowedDays"]]
                if missing:
                    errors.append(
                        f"{label}: pair {p[0][:3]}/{p[1][:3]} uses {_days_txt(missing)}, which is not an "
                        f"allowed day. Allow the day or remove the pair.")
                elif active is not None and any(d not in active for d in p):
                    warnings.append(
                        f"{label}: pair {p[0][:3]}/{p[1][:3]} will be skipped because a day is switched off.")
            if c.get("spreadDays"):
                live = [p for p in c["dayPairs"] if active is None or all(d in active for d in p)]
                n_options = len(live) if live else max(0, len(c["allowedDays"]) // 2)
                if n_options < 2:
                    warnings.append(f"{label}: \u201cspread across days\u201d has no effect with fewer than two day pairs.")

        starts = c.get("startTimes") or []
        if starts and have_window:
            inside = [t for t in starts if start_hour <= t < end_hour]
            outside = [t for t in starts if t not in inside]
            if not inside:
                errors.append(
                    f"{label}: every fixed start time is outside the operating hours "
                    f"({_fmt_hour(start_hour)} \u2013 {_fmt_hour(end_hour)}). "
                    f"Add a time inside that window or switch to \u201cAny time\u201d.")
            elif outside:
                warnings.append(
                    f"{label}: start times {', '.join(_fmt_hour(t) for t in outside)} are outside the "
                    f"operating hours and will be ignored.")

        if c.get("edgeRule") == "only" and starts:
            warnings.append(
                f"{label}: \u201cstart or end of the day only\u201d is on together with fixed start times. "
                f"A fixed time rarely lines up with the edge of a day, so many classes may stay unplaced.")

        # strict merge / strict lunch
        if c.get("strictMerge") and not c.get("mergeBlocks"):
            warnings.append(
                f"{label}: \u201cblocks must merge\u201d is ticked, but combining blocks is off, so it has no effect.")
        if c.get("strictLunch"):
            if starts:
                # even a 1-hour class has to finish by lunch start or begin at lunch end
                clear = [t for t in starts if t + 1.0 <= l_start + 1e-6 or t >= l_end - 1e-6]
                if not clear:
                    errors.append(
                        f"{label}: \u201cnever overlap lunch\u201d is on, but every fixed start time "
                        f"({', '.join(_fmt_hour(t) for t in starts)}) runs into the "
                        f"{_fmt_hour(l_start)} \u2013 {_fmt_hour(l_end)} lunch break. "
                        f"Add a start time that clears lunch, or turn the lunch rule off.")
            if have_window and (end_hour - start_hour) < 6:
                warnings.append(
                    f"{label}: \u201cnever overlap lunch\u201d on a short day leaves very little room. "
                    f"Scheduling may fail.")

        # time of day
        win = time_window_hours(c, start_hour if have_window else 0.0, end_hour if have_window else 24.0)
        if win is not None:
            lo, hi = win
            strict = c.get("timeStrength") == "only"
            name = {"morning": "morning", "afternoon": "afternoon", "custom": "chosen time window"}[c["timeOfDay"]]
            if hi <= lo:
                if c["timeOfDay"] == "custom":
                    errors.append(f"{label}: the custom time window must end after it starts.")
                else:
                    (errors if strict else warnings).append(
                        f"{label}: the day opens at {_fmt_hour(start_hour)}, so there is no {name} to use."
                        if have_window else f"{label}: there is no {name} to use.")
            elif have_window:
                if starts:
                    cands = [t for t in starts if start_hour <= t < end_hour and lo <= t < hi]
                else:
                    cands = [h / 2 for h in range(int(start_hour * 2), int(end_hour * 2)) if lo <= h / 2 < hi]
                if not cands:
                    msg = (f"{label}: no start time falls in the {name} ({_fmt_hour(lo)} to {_fmt_hour(hi)}). "
                           f"Change the time of day or the allowed start times.")
                    if strict:
                        errors.append(msg)
                    else:
                        warnings.append(msg + " The preference will be ignored.")
        if key != "MAJORS":
            m = c.get("match") or {}
            if not m.get("prefixes") and not m.get("contains"):
                warnings.append(f"{label}: no course-code matcher - no course will be classified here.")
            for field in ("prefixes", "contains"):
                for tok in m.get(field) or []:
                    if not _TOKEN_OK.match(tok):
                        errors.append(f"{label}: matcher \u201c{tok}\u201d may only use letters, digits, - and _.")
                    owner = token_owner.get((field, tok))
                    if owner and owner != label:
                        warnings.append(
                            f"\u201c{tok}\u201d is a matcher for both {owner} and {label}. "
                            f"The earlier category wins, so it never reaches {label}.")
                    token_owner.setdefault((field, tok), label)
    return errors, warnings


# ── Classification ───────────────────────────────────────────────────────────

def classify_course_code(code: str, policy: Optional[dict] = None) -> str:
    """Category key for a course code, using the policy matchers in
    CATEGORY_ORDER. Unmatched codes are MAJORS."""
    pol = policy or DEFAULT_POLICY
    up = (code or "").upper()
    for key in CATEGORY_ORDER:
        if key == "MAJORS":
            break
        m = pol["categories"][key].get("match") or {}
        if any(up.startswith(p) for p in m.get("prefixes", [])):
            return key
        if any(s in up for s in m.get("contains", [])):
            return key
    return "MAJORS"


# ── Compilation against the active week / time grid ──────────────────────────

def compile_category(cat: dict, days: list[str], start_t: float, end_t: float,
                     inc_hr: float = 0.5, label: str = "") -> dict:
    """Translate a category's day NAMES and clock-hour start times into the
    day INDICES / slot offsets the CP-SAT model uses for the active week.

    Rules referencing a day that is not active this term are dropped (and
    logged) rather than silently pointing at the wrong weekday - the old code
    assumed index 0 = Monday ... 5 = Saturday regardless of the active days.
    """
    idx = {d: i for i, d in enumerate(days)}
    spd = int((end_t - start_t) / inc_hr)

    allowed = sorted(idx[d] for d in cat.get("allowedDays", []) if d in idx)

    pairs = []
    for a, b in cat.get("dayPairs", []):
        if a in idx and b in idx:
            pairs.append((idx[a], idx[b]))
        else:
            logger.info("%s: day pair %s/%s skipped - a day is not active", label, a, b)

    templates = {}
    for tid, t in enumerate(cat.get("templates", [])):
        if not all(d in idx for d in t["days"]):
            logger.info("%s: template %s skipped - a day is not active", label, t)
            continue
        mode = "same" if t["layout"] == "mirrored" else "contig"
        templates[tid] = (tuple(idx[d] for d in t["days"]), mode)

    start_offsets = None
    if cat.get("startTimes"):
        start_offsets = []
        for hr in cat["startTimes"]:
            raw = (hr - start_t) / inc_hr
            off = round(raw)
            if abs(raw - off) > 1e-6 or off < 0 or off >= spd:
                logger.warning("%s start time %.1f excluded - outside operating hours or off-grid",
                               label, hr)
                continue
            start_offsets.append(off)

    # time-of-day rule, as a [lo, hi) range of intra-day START offsets
    time_window, time_strict = None, False
    win = time_window_hours(cat, start_t, end_t)
    if win is not None:
        def _off(h):
            return max(0, min(spd, int(round((h - start_t) / inc_hr))))
        lo, hi = _off(win[0]), _off(win[1])
        strict = cat.get("timeStrength") == "only"
        if lo <= 0 and hi >= spd:
            pass                                   # covers the whole day: no rule
        elif lo >= hi and not strict:
            logger.warning("%s: time-of-day preference ignored - no slots fall in it", label)
        else:
            time_window, time_strict = (lo, hi), strict

    return {
        "mode": cat.get("mode", "flexible"),
        "allowed_days": set(allowed),
        "pairs": pairs,
        "templates": templates,
        "start_offsets": start_offsets,      # None = any slot
        "merge": bool(cat.get("mergeBlocks")),
        # Strict rules are HARD constraints. They are never relaxed, even when
        # "allowRelaxation" is on, so they can make a schedule impossible.
        # strict_merge only means something while merging itself is on.
        "strict_merge": bool(cat.get("mergeBlocks")) and bool(cat.get("strictMerge")),
        "strict_lunch": bool(cat.get("strictLunch")),   # never touch 11:30 AM - 12:30 PM
        "relax": bool(cat.get("allowRelaxation")),
        # PE only: prefer / only / any (start or end of the section's day)
        "edge_rule": cat.get("edgeRule", "prefer"),
        # True = the solver should balance sections across the available day
        # pairs / templates instead of filling the first one (Mon/Tue) first.
        "spread": bool(cat.get("spreadDays")),
        "time_window": time_window,          # (lo, hi) start offsets, or None
        "time_strict": time_strict,          # True = hard rule, False = soft preference
        "time_of_day": cat.get("timeOfDay", "any"),
        "label": cat.get("label", label),
    }


def describe_category(cat: dict) -> str:
    """One-line human summary used in manual-mode cards."""
    def short(d): return d[:3]
    if cat["mode"] == "templates":
        parts = []
        for t in cat["templates"]:
            if t["layout"] == "mirrored":
                parts.append(f"{short(t['days'][0])}+{short(t['days'][1])} mirrored")
            else:
                parts.append(f"{short(t['days'][0])} full")
        txt = "Templates: " + ", ".join(parts) if parts else "Templates: none"
    else:
        txt = "Days: " + ", ".join(short(d) for d in cat["allowedDays"])
        if cat["dayPairs"]:
            txt += " · pairs " + ", ".join(f"{short(a)}/{short(b)}" for a, b in cat["dayPairs"])
    if cat["startTimes"]:
        txt += f" · {len(cat['startTimes'])} fixed start times"
    tod = cat.get("timeOfDay", "any")
    if tod != "any":
        nm = {"morning": "mornings", "afternoon": "afternoons"}.get(tod)
        if tod == "custom":
            nm = f"{_fmt_hour(cat.get('timeFrom', 0))}\u2013{_fmt_hour(cat.get('timeTo', 24))} starts"
        txt += f" · {nm} {'only' if cat.get('timeStrength') == 'only' else 'preferred'}"
    if cat.get("spreadDays"):
        txt += " · spread across days"
    if cat.get("mergeBlocks") and cat.get("strictMerge"):
        txt += " · blocks must merge"
    if cat.get("strictLunch"):
        txt += " · never overlaps lunch"
    if cat.get("edgeRule") == "only":
        txt += " · start or end of day only"
    elif cat.get("edgeRule") == "any":
        txt += " · day edges not favoured"
    return txt


# ── Persistence (lazy Firebase import) ───────────────────────────────────────

_policy_caches: dict[str, dict] = {}


def refresh_policy_cache(department: str = "CCS") -> dict:
    from app.core.firebase import db, _retry, _save_snapshot, _load_snapshot
    from app.core.departments import effective_dept, scoped_doc_id, DEFAULT_DEPARTMENT
    dept = effective_dept(department)
    doc_id = scoped_doc_id("scheduling_policy", dept)
    snap_key = "scheduling_policy" if dept == DEFAULT_DEPARTMENT else f"scheduling_policy_{dept}"
    try:
        def _fetch():
            doc = db.collection("settings").document(doc_id).get()
            return doc.to_dict() if doc.exists else None
        raw = _retry(_fetch, label=f"refresh_policy_cache({dept})")
        pol = normalize_policy(raw)
        _policy_caches[dept] = pol
        _save_snapshot(snap_key, pol)
    except Exception as e:  # noqa: BLE001 - fall back, never block a solve
        logger.error("refresh_policy_cache(%s) failed, using snapshot/default: %s", dept, e)
        pol = normalize_policy(_load_snapshot(snap_key, None))
        _policy_caches[dept] = pol
    return pol


def get_policy(refresh: bool = False, department: str = "CCS") -> dict:
    from app.core.departments import effective_dept
    dept = effective_dept(department)
    if refresh or dept not in _policy_caches:
        return copy.deepcopy(refresh_policy_cache(dept))
    return copy.deepcopy(_policy_caches[dept])


def save_policy(raw: dict, department: str = "CCS") -> dict:
    from app.core.firebase import db, _save_snapshot
    from app.core.departments import effective_dept, scoped_doc_id, DEFAULT_DEPARTMENT
    dept = effective_dept(department)
    doc_id = scoped_doc_id("scheduling_policy", dept)
    snap_key = "scheduling_policy" if dept == DEFAULT_DEPARTMENT else f"scheduling_policy_{dept}"
    pol = normalize_policy(raw)
    db.collection("settings").document(doc_id).set(pol)
    _policy_caches[dept] = pol
    _save_snapshot(snap_key, pol)
    return copy.deepcopy(pol)


def policy_unit_ratios(policy: Optional[dict] = None) -> tuple[float, float]:
    """Return (lectureHoursPerUnit, labHoursPerUnit) from a normalized policy dict."""
    if not isinstance(policy, dict):
        return 1.0, 3.0
    try:
        lec = float(policy.get("lectureHoursPerUnit", 1.0))
        lec = round(lec * 2.0) / 2.0
        if not 0.5 <= lec <= 6.0:
            lec = 1.0
    except (TypeError, ValueError):
        lec = 1.0
    try:
        lab = float(policy.get("labHoursPerUnit", 3.0))
        lab = round(lab * 2.0) / 2.0
        if not 0.5 <= lab <= 6.0:
            lab = 3.0
    except (TypeError, ValueError):
        lab = 3.0
    return lec, lab


def policy_lunch_window(policy: Optional[dict] = None) -> tuple[float, float]:
    """Return validated (lunchStart, lunchEnd) clock hours snapped to 0.5h grid."""
    if not isinstance(policy, dict):
        return LUNCH_START, LUNCH_END
    try:
        ls = round(float(policy.get("lunchStart", LUNCH_START)) * 2.0) / 2.0
        le = round(float(policy.get("lunchEnd", LUNCH_END)) * 2.0) / 2.0
        if 0.0 <= ls < le <= 24.0 and 0.5 <= (le - ls) <= 3.0:
            return ls, le
    except (TypeError, ValueError):
        pass
    return LUNCH_START, LUNCH_END


def policy_workload_rules(policy: Optional[dict] = None) -> dict[str, float]:
    """Return normalized workload caps and standard working window from a policy dict."""
    out = dict(DEFAULT_WORKLOAD)
    wl = policy.get("workload") if isinstance(policy, dict) else None
    if not isinstance(wl, dict):
        return out
    for field, lo, hi in (
        ("fullTimeTier1Cap", 3.0, 48.0),
        ("fullTimeTier2Cap", 3.0, 48.0),
        ("fullTimeTier3Cap", 3.0, 48.0),
        ("partTimeCap", 1.0, 36.0),
        ("partTimeBuffer", 0.0, 12.0),
        ("fullTimeInsideExcess", 0.0, 24.0),
    ):
        if field in wl and wl[field] is not None:
            try:
                v = round(float(wl[field]) * 2.0) / 2.0
                if lo <= v <= hi:
                    out[field] = v
            except (TypeError, ValueError):
                pass
    if out["fullTimeTier2Cap"] > out["fullTimeTier1Cap"]:
        out["fullTimeTier2Cap"] = out["fullTimeTier1Cap"]
    if out["fullTimeTier3Cap"] > out["fullTimeTier2Cap"]:
        out["fullTimeTier3Cap"] = out["fullTimeTier2Cap"]
    try:
        rs = round(float(wl.get("regularStart", out["regularStart"])) * 2.0) / 2.0
        re_ = round(float(wl.get("regularEnd", out["regularEnd"])) * 2.0) / 2.0
        if 0.0 <= rs < re_ <= 24.0 and (re_ - rs) >= 2.0:
            out["regularStart"] = rs
            out["regularEnd"] = re_
    except (TypeError, ValueError):
        pass
    return out


def is_legacy_practicum(course: dict) -> bool:
    """Legacy practicum heuristic used only when a course has no explicit onlineOnly flag
    or for multi-day block detection."""
    code = str(course.get("courseCode") or "").strip().upper()
    title = str(course.get("title") or "").strip().upper()
    return ("PRACTICUM" in title) or ("422" in code) or ("131" in code)


def course_is_online(course: dict) -> bool:
    """Return True if this course does not require a physical room (placed 'online').

    Explicit `onlineOnly` (True/False) always wins; legacy courses without the field
    fall back to `is_legacy_practicum(course)` for backwards compatibility.
    """
    explicit = course.get("onlineOnly")
    if explicit is not None:
        return bool(explicit)
    return is_legacy_practicum(course)


def course_contact_hours(course: dict, policy: Optional[dict] = None) -> tuple[float, float, float, bool]:
    """Single source of truth for weekly contact hours:
    returns (lec_hours, lab_hours, total_hours, is_multi_day_practicum).
    """
    lec_mult, lab_mult = policy_unit_ratios(policy)
    try:
        lec_u = float(course.get("unitsLecture", 0) or 0)
        lab_u = float(course.get("unitsLab", 0) or 0)
    except (TypeError, ValueError):
        lec_u = lab_u = 0.0

    lec_h = round(round(lec_u * lec_mult * 2.0) / 2.0, 2)
    lab_h = round(round(lab_u * lab_mult * 2.0) / 2.0, 2)
    total_h = round(lec_h + lab_h, 2)
    # Multi-day block splitting is needed for practicum/OJT or very high weekly contact hours (> 10h)
    is_multi_day = is_legacy_practicum(course) or (total_h > 10.0)
    return lec_h, lab_h, total_h, is_multi_day


from app.core.policy_audit import (
    _parse_clock_hour,
    _parse_period_hours,
    _fmt_hour,
    _coalesce_contiguous,
    audit_schedule_compliance,
)
