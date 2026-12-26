"""Unit tests for configurable faculty workload caps, working window, and lunch break."""
import os
import sys
from types import ModuleType
from unittest.mock import MagicMock, patch

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# Offline firebase stub matching test_room_usage.py
_fb = sys.modules.get("app.core.firebase")
if _fb is None:
    _fb = ModuleType("app.core.firebase")
    sys.modules["app.core.firebase"] = _fb
for _attr in (
    "db",
    "refresh_rooms_cache",
    "refresh_time_cache",
    "refresh_days_cache",
    "load_all_caches",
    "get_courses",
    "get_rooms",
    "get_days",
    "get_time",
    "get_faculty",
):
    if not hasattr(_fb, _attr):
        setattr(_fb, _attr, MagicMock())

from app.core.scheduling_policy import (
    DEFAULT_POLICY,
    DEFAULT_WORKLOAD,
    check_raw_policy,
    normalize_policy,
    policy_lunch_window,
    policy_workload_rules,
    validate_policy,
)
from app.core.unit_balancing import (
    compute_effective_max_units,
    compute_load_limits,
    evaluate_workload,
)
from app.core.policy_audit import audit_schedule_compliance
from app.routers import settings as settings_router


def test_legacy_policy_normalizes_to_defaults():
    pol = normalize_policy({"maxSessionsPerDay": 2, "categories": {}})
    assert policy_lunch_window(pol) == (11.5, 12.5)
    assert policy_workload_rules(pol) == DEFAULT_WORKLOAD
    assert DEFAULT_POLICY["lunchStart"] == 11.5
    assert DEFAULT_POLICY["lunchEnd"] == 12.5


def test_check_raw_policy_rejects_invalid_lunch_and_workload():
    errs = check_raw_policy({
        "lunchStart": 13.0,
        "lunchEnd": 12.0,
        "workload": {
            "fullTimeTier1Cap": 18.0,
            "fullTimeTier2Cap": 21.0,
            "fullTimeTier3Cap": 18.0,
            "partTimeCap": 15.0,
            "partTimeBuffer": 3.0,
            "fullTimeInsideExcess": 6.0,
            "regularStart": 9.0,
            "regularEnd": 10.0,
        },
    })
    assert any("Lunch break must end after it starts" in e for e in errs)
    assert any("1–2 preps" in e for e in errs)
    assert any("at least 2 hours" in e for e in errs)

    ok_equal_tiers = check_raw_policy({
        "lunchStart": 12.0,
        "lunchEnd": 13.0,
        "workload": {
            "fullTimeTier1Cap": 21.0,
            "fullTimeTier2Cap": 21.0,
            "fullTimeTier3Cap": 18.0,
            "partTimeCap": 12.0,
            "partTimeBuffer": 2.0,
            "fullTimeInsideExcess": 3.0,
            "regularStart": 7.5,
            "regularEnd": 16.5,
        },
    })
    assert ok_equal_tiers == []


def test_validate_policy_uses_custom_lunch_and_warns_full_window():
    pol = normalize_policy({
        "lunchStart": 12.0,
        "lunchEnd": 13.0,
        "workload": {
            **DEFAULT_WORKLOAD,
            "regularStart": 7.0,
            "regularEnd": 21.0,
        },
        "categories": {
            "GEC": {
                "label": "GEC & MAT",
                "mode": "flexible",
                "allowedDays": ["Monday", "Tuesday"],
                "startTimes": [12.0],
                "strictLunch": True,
            },
        },
    })
    errors, warnings = validate_policy(pol, active_days=["Monday", "Tuesday"], start_hour=7, end_hour=21)
    assert any("12:00 PM" in e and "1:00 PM" in e for e in errors)
    assert any("0 hours outside the window" in w for w in warnings)


def test_unit_balancing_honors_custom_workload():
    wl = {
        "fullTimeTier1Cap": 21.0,
        "fullTimeTier2Cap": 18.0,
        "fullTimeTier3Cap": 15.0,
        "partTimeCap": 12.0,
        "partTimeBuffer": 2.0,
        "fullTimeInsideExcess": 3.0,
        "regularStart": 7.5,
        "regularEnd": 16.5,
    }
    assert compute_effective_max_units("full-time", 2, workload=wl) == 21.0
    assert compute_effective_max_units("full-time", 4, workload=wl) == 18.0
    assert compute_effective_max_units("full-time", 5, workload=wl) == 15.0
    assert compute_effective_max_units("part-time", 1, workload=wl) == 12.0

    pt_limits = compute_load_limits("part-time", 2, deload=2.0, workload=wl)
    assert pt_limits["regular_cap"] == 12.0
    assert pt_limits["max_total"] == 14.0
    assert pt_limits["teach_max"] == 12.0

    ft_limits = compute_load_limits("full-time", 3, deload=3.0, workload=wl)
    assert ft_limits["regular_cap"] == 18.0
    assert ft_limits["teach_regular"] == 15.0
    assert ft_limits["inside_excess_allowance"] == 3.0
    assert ft_limits["regular_start"] == 7.5
    assert ft_limits["regular_end"] == 16.5

    faculty = [
        {"name": "ALICE", "status": "full-time", "deloading": []},
        {"name": "BOB", "status": "part-time", "deloading": [{"label": "Admin", "units": 3}]},
    ]
    sched = {
        "e1": {"faculty": "BOB", "courseCode": "CS101", "units": 12.0, "day": "Monday", "room": "401", "timeSlot": "8:00 AM - 11:00 AM"},
        "e2": {"faculty": "ALICE", "courseCode": "CS102", "units": 20.0, "day": "Tuesday", "room": "402", "timeSlot": "8:00 AM - 11:00 AM"},
    }
    with patch("app.core.unit_balancing.build_title_map", return_value={}):
        rows = {r["name"]: r for r in evaluate_workload(faculty, sched, workload=wl)}
    assert rows["BOB"]["overloaded"] is True  # 12 + 3 = 15 > 12 + 2
    assert rows["BOB"]["effective_max"] == 12.0
    assert "12 units + 2 buffer" in rows["BOB"]["tier_label"]
    assert rows["ALICE"]["effective_max"] == 21.0
    assert rows["ALICE"]["has_excess"] is False


def test_policy_audit_uses_custom_lunch_window():
    pol = normalize_policy({
        "lunchStart": 12.0,
        "lunchEnd": 13.0,
        "categories": {
            "MAJORS": {"label": "Major courses", "strictLunch": True, "mode": "flexible", "allowedDays": ["Monday"]},
        },
    })
    events = [
        {"courseCode": "CS101", "block": "A", "program": "BSCS", "year": 1, "session": "Lecture", "day": "Monday", "period": "11:00 AM - 12:00 PM", "room": "401", "faculty": "ALICE"},
        {"courseCode": "CS102", "block": "A", "program": "BSCS", "year": 1, "session": "Lecture", "day": "Monday", "period": "12:00 PM - 1:00 PM", "room": "402", "faculty": "BOB"},
    ]
    report = audit_schedule_compliance(events, policy=pol, courses=[])
    lunch_items = [i for i in report["items"] if i["type"] == "lunch_overlap"]
    assert len(lunch_items) == 1
    assert lunch_items[0]["courseCode"] == "CS102"
    assert "12:00 PM" in lunch_items[0]["expected"]
    assert "1:00 PM" in lunch_items[0]["expected"]


def test_scheduler_lunch_slots_follow_policy():
    from app.core.scheduler import HierarchicalScheduler

    s_default = HierarchicalScheduler()
    s_default.days = ["Monday", "Tuesday"]
    s_default.time_settings = {"start_time": 7, "end_time": 21}
    s_default.policy = normalize_policy({})
    s_default.setup_time_parameters()
    assert s_default.lunch_slots == {9, 10}  # 11:30 AM (9), 12:00 PM (10)

    s_noon = HierarchicalScheduler()
    s_noon.days = ["Monday", "Tuesday"]
    s_noon.time_settings = {"start_time": 7, "end_time": 21}
    s_noon.policy = normalize_policy({"lunchStart": 12.0, "lunchEnd": 13.0})
    s_noon.setup_time_parameters()
    assert s_noon.lunch_slots == {10, 11}  # 12:00 PM (10), 12:30 PM (11)

    s_long = HierarchicalScheduler()
    s_long.days = ["Monday", "Tuesday"]
    s_long.time_settings = {"start_time": 7, "end_time": 21}
    s_long.policy = normalize_policy({"lunchStart": 11.5, "lunchEnd": 13.0})
    s_long.setup_time_parameters()
    assert s_long.lunch_slots == {9, 10, 11}


def test_room_usage_deducts_configured_lunch_duration():
    custom_pol = normalize_policy({"lunchStart": 11.5, "lunchEnd": 13.0})  # 1.5h lunch
    with (
        patch.object(settings_router, "get_cached_rooms", return_value={"lecture": ["401"], "lab": []}),
        patch.object(settings_router, "get_cached_courses", return_value=[]),
        patch.object(settings_router, "get_cached_days", return_value=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]),
        patch.object(settings_router, "get_cached_time", return_value={"start_time": 7, "end_time": 19}),
        patch.object(settings_router.db, "collection", return_value=MagicMock(stream=lambda: [])),
        patch("app.core.scheduling_policy.get_policy", return_value=custom_pol),
    ):
        report = settings_router.compute_room_usage_report("CCS")
    # 12h raw - 1.5h lunch = 10.5h/day * 5 days = 52.5h
    assert report["dailyHours"] == 10.5
    assert report["capacityHours"] == 52.5
