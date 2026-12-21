"""Role-scoped Activity / Audit Log Router.

Exposes the shared `system_audit_logs` timeline with strict server-side
scoping so every role sees the exact slice of changes relevant to them:

- Super Admin: everything across all departments.
- Dean (admin): all activity within their own department (courses, faculty,
  specializations, rooms, policy, roles, schedules, department profile,
  account/credential events).
- Program Chair (coordinator): non-sensitive activity within their own
  department — their program's courses/blocks/pools/load plans, plus
  department-wide rooms/faculty/policy/schedules/roles, plus edits to their
  own faculty profile.
- Faculty: changes affecting their own profile/rank/specializations/
  preferences/deloading/role (whether made by themselves, a Program Chair,
  or the Dean), plus official schedule publish/unpublish events for their
  department.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from google.cloud import firestore

from app.core.auth import any_authenticated
from app.core.departments import norm_dept, user_dept
from app.core.firebase import db

router = APIRouter()

_DEAN_ALLOWED_CATEGORIES = frozenset({
    "courses",
    "faculty",
    "rooms",
    "policy",
    "roles",
    "schedules",
    "departments",
    "accounts",
})

_COORD_ALLOWED_CATEGORIES = frozenset({
    "courses",
    "faculty",
    "rooms",
    "policy",
    "roles",
    "schedules",
    "departments",
})

_FACULTY_SCHEDULE_ACTIONS = frozenset({
    "SCHEDULE_FINALIZED",
    "SCHEDULE_UNFINALIZED",
})


def _resolve_caller_scope(user: dict) -> dict:
    role = (user.get("role") or "faculty").strip().lower()
    is_super = bool(user.get("isSuperAdmin")) or role == "super_admin"
    is_dean = (not is_super) and (role == "admin" or bool(user.get("isAdmin")))
    coord_prog = str(user.get("coordinatorProgram") or "").strip().upper() or None
    is_coord = (not is_super) and (not is_dean) and bool(coord_prog)
    caller_uid = str(user.get("uid") or user.get("user_id") or "").strip()
    dept = norm_dept(user_dept(user))

    if is_super:
        scope_role = "super_admin"
    elif is_dean:
        scope_role = "dean"
    elif is_coord:
        scope_role = "coordinator"
    else:
        scope_role = "faculty"

    return {
        "role": scope_role,
        "department": dept,
        "program": coord_prog,
        "uid": caller_uid,
    }


def _can_view_log(item: dict, scope: dict) -> bool:
    role = scope["role"]
    if role == "super_admin":
        return True

    item_dept = norm_dept(item.get("department"))
    if item_dept != scope["department"]:
        return False

    cat = (item.get("category") or "").strip().lower()
    target_uid = str(item.get("targetUid") or "").strip()
    caller_uid = scope["uid"]

    if role == "dean":
        # Hide internal Super Admin infra ops (cache clears / solver kills)
        return cat in _DEAN_ALLOWED_CATEGORIES

    if role == "coordinator":
        # Always allow seeing non-sensitive changes to their own profile
        if target_uid and target_uid == caller_uid and not item.get("sensitive"):
            return True
        if item.get("sensitive"):
            return False
        if cat not in _COORD_ALLOWED_CATEGORIES:
            return False
        item_prog = str(item.get("program") or "").strip().upper()
        if item_prog and item_prog != scope["program"]:
            return False
        return True

    # Plain faculty: strictly their own record + department schedule publish notices
    if target_uid and caller_uid and target_uid == caller_uid:
        return True
    if cat == "schedules" and (item.get("action") or "").upper() in _FACULTY_SCHEDULE_ACTIONS:
        return True
    return False


@router.get("/logs")
def get_activity_logs(
    limit: int = Query(default=100, ge=1, le=250),
    category: Optional[str] = Query(default=None),
    department: Optional[str] = Query(default=None),
    program: Optional[str] = Query(default=None),
    entity_type: Optional[str] = Query(default=None),
    entity_id: Optional[str] = Query(default=None),
    target_uid: Optional[str] = Query(default=None),
    user: dict = Depends(any_authenticated),
):
    """Return reverse-chronological activity logs scoped to the caller's role."""
    scope = _resolve_caller_scope(user)

    cat_filter = (category or "").strip().lower()
    dept_filter = norm_dept(department) if scope["role"] == "super_admin" else ""
    prog_filter = (program or "").strip().upper()
    etype_filter = (entity_type or "").strip().lower()
    eid_filter = (entity_id or "").strip()
    tuid_filter = (target_uid or "").strip()

    # Plain faculty cannot query another user's target_uid
    if scope["role"] == "faculty" and tuid_filter and tuid_filter != scope["uid"]:
        raise HTTPException(403, "You can only view your own change history.")

    scan_limit = min(600, max(300, limit * 3))
    logs = []
    try:
        query = (
            db.collection("system_audit_logs")
            .order_by("timestamp", direction=firestore.Query.DESCENDING)
            .limit(scan_limit)
        )
        for doc in query.stream():
            item = doc.to_dict() or {}
            if not _can_view_log(item, scope):
                continue
            if dept_filter and norm_dept(item.get("department")) != dept_filter:
                continue
            if cat_filter and (item.get("category") or "").strip().lower() != cat_filter:
                continue
            if prog_filter and str(item.get("program") or "").strip().upper() != prog_filter:
                continue
            if etype_filter and (item.get("entityType") or "").strip().lower() != etype_filter:
                continue
            if eid_filter and str(item.get("entityId") or "").strip() != eid_filter:
                continue
            if tuid_filter and str(item.get("targetUid") or "").strip() != tuid_filter:
                continue
            logs.append(item)
            if len(logs) >= limit:
                break
    except Exception as exc:
        raise HTTPException(500, f"Could not load activity logs: {exc}")

    return {
        "logs": logs,
        "scope": {
            "role": scope["role"],
            "department": scope["department"],
            "program": scope["program"],
        },
    }
