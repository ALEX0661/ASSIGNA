"""Unit tests for audit diff helpers and role-scoped activity visibility."""
import os
import sys

# Ensure `packages/backend` is importable when pytest runs from repo root or backend dir
BACKEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from types import ModuleType
from unittest.mock import MagicMock, patch
import pytest

# Stub app.core.firebase before importing audit/activity so tests run offline
# without requiring live FIREBASE_CREDENTIALS_JSON.
if "app.core.firebase" not in sys.modules:
    _fb = ModuleType("app.core.firebase")
    _fb.db = MagicMock()
    sys.modules["app.core.firebase"] = _fb

from app.core.audit import (
    diff_fields,
    diff_specializations,
    log_activity,
    summarize_changes,
)
from app.routers.activity import _can_view_log, _resolve_caller_scope


def test_diff_fields_handles_empty_and_time_windows():
    old = {
        "AcademicRank": "Instructor I",
        "preferredDayTimes": {"Monday": {"start": 7.0, "end": 12.0}},
        "Department": "",
    }
    new = {
        "AcademicRank": "Assistant Professor I",
        "preferredDayTimes": {"Monday": {"start": 13.0, "end": 18.0}},
        "Department": None,
    }
    changes = diff_fields(old, new, {
        "AcademicRank": "Academic rank",
        "preferredDayTimes": "Per-day times",
        "Department": "Department",
    })
    assert len(changes) == 2
    assert changes[0] == {
        "field": "AcademicRank",
        "label": "Academic rank",
        "from": "Instructor I",
        "to": "Assistant Professor I",
    }
    assert changes[1]["from"] == "Monday: 7:00 AM–12:00 PM"
    assert changes[1]["to"] == "Monday: 1:00 PM–6:00 PM"


def test_diff_specializations_tracks_add_remove_rating_and_priority():
    old = [
        {"courseCode": "IT101", "rating": 3, "priority": False},
        {"courseCode": "GE101", "rating": 4, "priority": False},
    ]
    new = [
        {"courseCode": "IT101", "rating": 5, "priority": True},
        {"courseCode": "CS201", "rating": 4, "priority": False},
    ]
    changes = diff_specializations(old, new)
    labels = {c["label"]: (c["from"], c["to"]) for c in changes}
    assert labels["IT101 rating"] == ("3", "5")
    assert labels["IT101 priority"] == ("No", "Yes")
    assert labels["Added CS201"] == ("—", "rating 4")
    assert labels["Removed GE101"] == ("rating 4", "—")


def test_log_activity_self_edit_preserves_change_summary():
    mock_doc = MagicMock()
    mock_coll = MagicMock()
    mock_coll.document.return_value = mock_doc
    with patch("app.core.audit.db") as mock_db:
        mock_db.collection.return_value = mock_coll
        changes = [{"field": "AcademicRank", "label": "Academic rank", "from": "Instructor I", "to": "Instructor II"}]
        log_activity(
            "FACULTY_PROFILE_UPDATED",
            {"uid": "u1", "name": "DELA CRUZ, JUAN", "email": "juan@gc.edu", "role": "faculty"},
            "faculty",
            "DELA CRUZ, JUAN",
            "CCS",
            " (self-edit)",
            changes=changes,
            target_uid="u1",
        )
        assert mock_doc.set.called
        payload = mock_doc.set.call_args[0][0]
        assert payload["details"] == "Academic rank: Instructor I → Instructor II (self-edit)"
        assert payload["targetUid"] == "u1"
        assert payload["department"] == "CCS"


def test_log_activity_skips_noop_when_changes_empty():
    with patch("app.core.audit.db") as mock_db:
        log_activity(
            "FACULTY_PROFILE_UPDATED",
            {"uid": "u1", "role": "faculty"},
            "faculty",
            "DELA CRUZ, JUAN",
            "CCS",
            changes=[],
        )
        mock_db.collection.assert_not_called()


def test_role_visibility_scoping():
    dean_scope = _resolve_caller_scope({"uid": "dean1", "role": "admin", "department": "CCS"})
    chair_scope = _resolve_caller_scope({"uid": "chair1", "role": "faculty", "coordinatorProgram": "BSIT", "department": "CCS"})
    fac_scope = _resolve_caller_scope({"uid": "fac1", "role": "faculty", "department": "CCS"})
    super_scope = _resolve_caller_scope({"uid": "sa1", "role": "super_admin", "isSuperAdmin": True})

    # 1. BSIT course edited by Dean -> Dean, BSIT Chair, Super Admin see it; Faculty does NOT
    bsit_course = {"department": "CCS", "category": "courses", "program": "BSIT", "action": "COURSE_CODE_CHANGED"}
    assert _can_view_log(bsit_course, super_scope)
    assert _can_view_log(bsit_course, dean_scope)
    assert _can_view_log(bsit_course, chair_scope)
    assert not _can_view_log(bsit_course, fac_scope)

    # 2. BSCS course -> BSIT Chair should NOT see it; Dean sees it
    bscs_course = {"department": "CCS", "category": "courses", "program": "BSCS", "action": "COURSE_UPDATED"}
    assert _can_view_log(bscs_course, dean_scope)
    assert not _can_view_log(bscs_course, chair_scope)

    # 3. Faculty rank edited by fac1 -> Dean, Chair, and fac1 see it; other dept does NOT
    fac_rank = {"department": "CCS", "category": "faculty", "targetUid": "fac1", "action": "FACULTY_PROFILE_UPDATED"}
    assert _can_view_log(fac_rank, dean_scope)
    assert _can_view_log(fac_rank, chair_scope)
    assert _can_view_log(fac_rank, fac_scope)

    # 4. Another faculty member's edit -> fac1 must NOT see it
    other_fac = {"department": "CCS", "category": "faculty", "targetUid": "fac2", "action": "FACULTY_PROFILE_UPDATED"}
    assert not _can_view_log(other_fac, fac_scope)

    # 5. Sensitive credential reset -> Dean sees it, Chair does NOT, target faculty sees own notice
    cred_evt = {"department": "CCS", "category": "accounts", "targetUid": "fac1", "sensitive": True, "action": "FACULTY_CREDENTIALS_UPDATED"}
    assert _can_view_log(cred_evt, dean_scope)
    assert not _can_view_log(cred_evt, chair_scope)
    assert _can_view_log(cred_evt, fac_scope)

    # 6. Schedule published -> everyone in dept sees it (including Faculty)
    pub_evt = {"department": "CCS", "category": "schedules", "action": "SCHEDULE_FINALIZED"}
    assert _can_view_log(pub_evt, dean_scope)
    assert _can_view_log(pub_evt, chair_scope)
    assert _can_view_log(pub_evt, fac_scope)

    # 7. Cross-department isolation -> CCS Dean cannot see CBA logs
    cba_evt = {"department": "CBA", "category": "courses", "program": "BSBA", "action": "COURSE_UPDATED"}
    assert _can_view_log(cba_evt, super_scope)
    assert not _can_view_log(cba_evt, dean_scope)
    assert not _can_view_log(cba_evt, chair_scope)
    assert not _can_view_log(cba_evt, fac_scope)

    # 8. Super Admin infra ops (category=system) hidden from Dean/Chair/Faculty
    sys_evt = {"department": "CCS", "category": "system", "action": "CACHES_REFRESHED"}
    assert _can_view_log(sys_evt, super_scope)
    assert not _can_view_log(sys_evt, dean_scope)
    assert not _can_view_log(sys_evt, chair_scope)
    assert not _can_view_log(sys_evt, fac_scope)
