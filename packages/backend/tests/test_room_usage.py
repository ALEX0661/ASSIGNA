"""Unit tests for cross-program room usage aggregation and authorization."""
import os
import sys

BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from types import ModuleType
from unittest.mock import MagicMock, patch
from fastapi import HTTPException
import pytest

# Ensure app.core.firebase stub has all attributes required by settings.py offline
_fb = sys.modules.get("app.core.firebase")
if _fb is None:
    _fb = ModuleType("app.core.firebase")
    sys.modules["app.core.firebase"] = _fb
for _attr in (
    "db",
    "refresh_rooms_cache",
    "refresh_time_cache",
    "refresh_days_cache",
    "get_courses",
    "get_rooms",
    "get_days",
    "get_time",
):
    if not hasattr(_fb, _attr):
        setattr(_fb, _attr, MagicMock())

from app.routers import settings as settings_router


def _make_snap(doc_id: str, data: dict):
    snap = MagicMock()
    snap.id = doc_id
    snap.to_dict.return_value = data
    return snap


def test_get_rooms_usage_auth_enforcement():
    with patch.object(settings_router, "compute_room_usage_report", return_value={"rooms": {}}) as mock_report:
        dean = {"uid": "d1", "role": "admin", "department": "CCS"}
        chair = {"uid": "c1", "role": "faculty", "coordinatorProgram": "BSCS", "department": "CCS"}
        faculty = {"uid": "f1", "role": "faculty", "department": "CCS"}

        assert settings_router.get_rooms_usage(semester=None, user=dean) == {"rooms": {}}
        assert settings_router.get_rooms_usage(semester="1st Semester", user=chair) == {"rooms": {}}
        assert mock_report.call_count == 2

        with pytest.raises(HTTPException) as exc:
            settings_router.get_rooms_usage(semester=None, user=faculty)
        assert exc.value.status_code == 403


def test_room_usage_hours_online_exclusion_and_legacy_fallback():
    rooms = {"lecture": ["R101", "R102"], "lab": ["CL1"]}
    courses = [
        {
            "courseCode": "CS101",
            "title": "Intro",
            "program": "BSCS",
            "semester": "1st Semester",
            "yearLevel": 1,
            "blocks": 2,
            "unitsLecture": 3,
            "unitsLab": 1,
            "preferredRoom": "R101",  # legacy lecture fallback
            "preferredRoomLab": "CL1",
        },
        {
            "courseCode": "CS102",
            "title": "Online",
            "program": "BSCS",
            "semester": "1st Semester",
            "blocks": 3,
            "unitsLecture": 3,
            "unitsLab": 0,
            "onlineOnly": True,
            "preferredRoomLec": "R101",
        },
        {
            "courseCode": "IT101",
            "title": "Shared Lec",
            "program": "BSIT",
            "semester": "1st Semester",
            "blocks": 2,
            "unitsLecture": 3,
            "unitsLab": 0,
            "preferredRoomLec": "R101, R102",
        },
    ]
    selections = [
        _make_snap("BSCS", {"lecture": ["R101"], "lab": ["CL1"], "department": "CCS"}),
        _make_snap("BSIT", {"lecture": ["R101", "R102"], "lab": [], "department": "CCS"}),
        _make_snap("CBA__BSBA", {"lecture": ["R101"], "lab": [], "department": "CBA"}),
    ]

    with patch.object(settings_router, "get_cached_rooms", return_value=rooms), \
         patch.object(settings_router, "get_cached_courses", return_value=courses), \
         patch.object(settings_router, "get_cached_days", return_value=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]), \
         patch.object(settings_router, "get_cached_time", return_value={"start_time": 7, "end_time": 21}), \
         patch.object(settings_router.db, "collection") as mock_coll, \
         patch("app.core.scheduling_policy.get_policy", return_value=None):
        mock_coll.return_value.stream.return_value = selections
        report = settings_router.compute_room_usage_report("CCS")

    assert report["capacityHours"] == 78.0  # (14 - 1 lunch) * 6 days
    assert report["semesters"] == ["1st Semester"]

    r101 = report["rooms"]["R101"]
    assert r101["selectedByPrograms"] == ["BSCS", "BSIT"]  # CBA excluded
    assert r101["courseCount"] == 2  # online CS102 excluded
    assert r101["exclusiveHours"] == 6.0  # CS101 lec: 3u * 1h * 2 blocks
    assert r101["effectiveHours"] == 9.0  # CS101 (6h) + IT101 shared across 2 rooms (6/2 = 3h)
    assert r101["status"] == "light"

    r102 = report["rooms"]["R102"]
    assert r102["courseCount"] == 1
    assert r102["assignedCourses"][0]["isExclusive"] is False
    assert r102["effectiveHours"] == 3.0

    cl1 = report["rooms"]["CL1"]
    assert cl1["courseCount"] == 1
    assert cl1["exclusiveHours"] == 6.0  # 1u lab * 3h * 2 blocks
    assert cl1["assignedCourses"][0]["isExclusive"] is True


def test_room_usage_peak_semester_does_not_sum_across_semesters():
    rooms = {"lecture": ["R201"], "lab": []}
    courses = [
        {
            "courseCode": "CS201",
            "program": "BSCS",
            "semester": "1st Semester",
            "blocks": 10,
            "unitsLecture": 5,
            "unitsLab": 0,
            "preferredRoomLec": "R201",  # 50h in 1st sem
        },
        {
            "courseCode": "CS202",
            "program": "BSCS",
            "semester": "2nd Semester",
            "blocks": 10,
            "unitsLecture": 5,
            "unitsLab": 0,
            "preferredRoomLec": "R201",  # 50h in 2nd sem
        },
    ]

    with patch.object(settings_router, "get_cached_rooms", return_value=rooms), \
         patch.object(settings_router, "get_cached_courses", return_value=courses), \
         patch.object(settings_router, "get_cached_days", return_value=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]), \
         patch.object(settings_router, "get_cached_time", return_value={"start_time": 7, "end_time": 21}), \
         patch.object(settings_router.db, "collection") as mock_coll, \
         patch("app.core.scheduling_policy.get_policy", return_value=None):
        mock_coll.return_value.stream.return_value = []
        all_report = settings_router.compute_room_usage_report("CCS", semester=None)
        sem1_report = settings_router.compute_room_usage_report("CCS", semester="1st Semester")

    r_all = all_report["rooms"]["R201"]
    assert r_all["effectiveHours"] == 50.0  # peak, NOT 100.0
    assert r_all["status"] == "light"  # 50 / 78 = 64.1%

    r_sem1 = sem1_report["rooms"]["R201"]
    assert r_sem1["effectiveHours"] == 50.0
    assert r_sem1["courseCount"] == 1
    assert r_sem1["status"] == "light"


def test_room_usage_busy_and_overbooked_thresholds_and_scoped_doc_ids():
    rooms = {"lecture": ["B1", "O1"], "lab": []}
    courses = [
        {
            "courseCode": "M1",
            "program": "BSBA",
            "semester": "1st Semester",
            "blocks": 19,
            "unitsLecture": 3,
            "unitsLab": 0,
            "preferredRoomLec": "B1",  # 57h / 78h = 73.1% -> busy
        },
        {
            "courseCode": "M2",
            "program": "BSBA",
            "semester": "1st Semester",
            "blocks": 27,
            "unitsLecture": 3,
            "unitsLab": 0,
            "preferredRoomLec": "O1",  # 81h / 78h -> overbooked
        },
    ]
    selections = [
        _make_snap("CBA__BSBA", {"lecture": ["B1", "O1"], "lab": [], "department": "CBA"}),
        _make_snap("BSCS", {"lecture": ["B1"], "lab": [], "department": "CCS"}),
    ]

    with patch.object(settings_router, "get_cached_rooms", return_value=rooms), \
         patch.object(settings_router, "get_cached_courses", return_value=courses), \
         patch.object(settings_router, "get_cached_days", return_value=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]), \
         patch.object(settings_router, "get_cached_time", return_value={"start_time": 7, "end_time": 21}), \
         patch.object(settings_router.db, "collection") as mock_coll, \
         patch("app.core.scheduling_policy.get_policy", return_value=None):
        mock_coll.return_value.stream.return_value = selections
        report = settings_router.compute_room_usage_report("CBA")

    assert report["rooms"]["B1"]["status"] == "busy"
    assert report["rooms"]["B1"]["selectedByPrograms"] == ["BSBA"]
    assert report["rooms"]["O1"]["status"] == "overbooked"
    assert report["rooms"]["O1"]["exclusiveHours"] == 81.0
