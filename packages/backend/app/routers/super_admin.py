"""Super Admin Console Router.

Provides global account lifecycle control, live backend/solver/cache
diagnostics, cache refresh & solver cancellation controls, and system-wide
audit logs for Super Admin operators.
"""
from __future__ import annotations

import os
import platform
import re
import secrets
import string
import time
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import auth as firebase_auth
from google.cloud import firestore
from pydantic import BaseModel

from app.core.audit import log_system_audit
from app.core.auth import super_admin_only
from app.core.departments import (
    DEFAULT_DEPARTMENT,
    DEFAULT_DEPARTMENT_PROFILES,
    effective_dept,
    norm_dept,
)
from app.core.event_cache import event_cache
from app.core.firebase import (
    db,
    get_cache_status,
    get_courses,
    get_days,
    get_faculty,
    get_rooms,
    get_time,
    refresh_courses_cache,
    refresh_days_cache,
    refresh_faculty_cache,
    refresh_rooms_cache,
    refresh_time_cache,
)
from app.core.globals import (
    cancel_flags,
    failure_details,
    phase_state,
    process_departments,
    progress_state,
    running_processes,
    schedule_dict_by_dept,
)
from app.core.unit_balancing import compute_effective_max_units

router = APIRouter(tags=["Super Admin"], dependencies=[Depends(super_admin_only)])

_SERVER_STARTED_AT = time.time()


class AccountCreateRequest(BaseModel):
    name: str
    email: str
    password: Optional[str] = None
    department: str = DEFAULT_DEPARTMENT
    isSuperAdmin: bool = False
    isAdmin: bool = False
    isFaculty: bool = False
    isCoordinator: bool = False
    coordinatorProgram: Optional[str] = None
    facultyType: str = "full-time"


class AccountUpdateRequest(BaseModel):
    displayName: Optional[str] = None
    department: Optional[str] = None
    isSuperAdmin: Optional[bool] = None
    isAdmin: Optional[bool] = None
    isFaculty: Optional[bool] = None
    isCoordinator: Optional[bool] = None
    coordinatorProgram: Optional[str] = None


class AccountStatusRequest(BaseModel):
    disabled: bool


class AccountResetPasswordRequest(BaseModel):
    password: Optional[str] = None


def _ms_to_iso(ts_ms: int | None) -> str | None:
    if not ts_ms:
        return None
    try:
        return datetime.fromtimestamp(ts_ms / 1000.0, tz=timezone.utc).isoformat()
    except Exception:
        return None


def _generate_temp_password(length: int = 12) -> str:
    upper = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    lower = "abcdefghijkmnopqrstuvwxyz"
    digits = "23456789"
    symbols = "!@#$%&*"
    pool = upper + lower + digits + symbols
    chars = [
        secrets.choice(upper),
        secrets.choice(lower),
        secrets.choice(digits),
        secrets.choice(symbols),
    ] + [secrets.choice(pool) for _ in range(max(4, length - 4))]
    secrets.SystemRandom().shuffle(chars)
    return "".join(chars)


def _build_claims(
    *,
    is_super_admin: bool,
    is_admin: bool,
    is_faculty: bool,
    is_coordinator: bool,
    coordinator_program: str | None,
    department: str | None,
) -> dict:
    dept = effective_dept(department)

    if is_coordinator:
        if is_admin or is_super_admin:
            raise HTTPException(400, "Program Chair access cannot be combined with Dean or Super Admin.")
        is_faculty = True
        prog = re.sub(r"\s+", " ", str(coordinator_program or "")).strip().upper()
        if not prog:
            raise HTTPException(400, "Coordinator program must be specified for Program Chair access.")
    else:
        prog = None

    if not (is_super_admin or is_admin or is_faculty):
        raise HTTPException(400, "Select at least one role (Super Admin, Dean, or Faculty).")

    primary_role = "super_admin" if is_super_admin else ("admin" if is_admin else "faculty")
    return {
        "role": primary_role,
        "isSuperAdmin": bool(is_super_admin),
        "isAdmin": bool(is_admin),
        "isFaculty": bool(is_faculty),
        "isCoordinator": bool(is_coordinator),
        "coordinatorProgram": prog,
        "department": dept,
    }


def _extract_account(auth_user: firebase_auth.UserRecord, faculty_by_uid: dict[str, dict]) -> dict:
    claims = auth_user.custom_claims or {}
    fdoc = faculty_by_uid.get(auth_user.uid) or {}
    role = claims.get("role") or fdoc.get("role") or "faculty"
    is_super = bool(claims.get("isSuperAdmin")) or role == "super_admin"
    is_admin = bool(claims.get("isAdmin")) or role == "admin"
    is_faculty = (
        bool(claims["isFaculty"])
        if "isFaculty" in claims
        else (role in ("faculty", "admin") or (auth_user.uid in faculty_by_uid and not is_super))
    )
    is_coord = bool(claims.get("isCoordinator"))
    coord_prog = claims.get("coordinatorProgram") or None
    dept = effective_dept(claims.get("department") or fdoc.get("department") or fdoc.get("Department"))
    email = auth_user.email or fdoc.get("email") or ""
    display_name = (
        auth_user.display_name
        or fdoc.get("name")
        or (email.split("@")[0] if email else auth_user.uid[:8])
    )
    meta = getattr(auth_user, "user_metadata", None)
    return {
        "uid": auth_user.uid,
        "email": email,
        "displayName": display_name,
        "role": role,
        "isSuperAdmin": is_super,
        "isAdmin": is_admin,
        "isFaculty": is_faculty,
        "isCoordinator": is_coord,
        "coordinatorProgram": coord_prog,
        "department": dept,
        "disabled": bool(auth_user.disabled),
        "emailVerified": bool(auth_user.email_verified),
        "createdAt": _ms_to_iso(getattr(meta, "creation_timestamp", None)),
        "lastSignInAt": _ms_to_iso(getattr(meta, "last_sign_in_timestamp", None)),
        "hasFacultyProfile": auth_user.uid in faculty_by_uid,
        "archived": bool(fdoc.get("archived", False)),
        "facultyStatus": fdoc.get("status"),
    }


def _load_faculty_map() -> dict[str, dict]:
    cached = get_faculty()
    if cached:
        return {f.get("id"): f for f in cached if f.get("id")}
    try:
        return {d.id: (d.to_dict() or {}) for d in db.collection("faculty").stream()}
    except Exception:
        return {}


def _list_registered_departments() -> dict[str, dict]:
    from app.routers import departments as dept_router
    profiles: dict[str, dict] = {
        DEFAULT_DEPARTMENT: {
            **DEFAULT_DEPARTMENT_PROFILES[DEFAULT_DEPARTMENT],
            "displayCode": DEFAULT_DEPARTMENT,
        }
    }
    if dept_router._dept_cache:
        for code, data in dept_router._dept_cache.items():
            profiles[code] = {
                "code": code,
                "displayCode": norm_dept(data.get("displayCode")) or code,
                "name": data.get("name") or code,
                "programs": data.get("programs") if isinstance(data.get("programs"), list) else [],
            }
        return profiles
    try:
        for doc in db.collection("departments").stream():
            code = effective_dept(doc.id)
            data = doc.to_dict() or {}
            profiles[code] = {
                "code": code,
                "displayCode": norm_dept(data.get("displayCode")) or code,
                "name": data.get("name") or code,
                "programs": data.get("programs") if isinstance(data.get("programs"), list) else [],
            }
    except Exception:
        pass
    return profiles


_TELEMETRY_CACHE: dict = {"ts": 0.0, "data": None}
_TELEMETRY_TTL_S = 30.0


def _normalize_employment_status(raw: str | None) -> str:
    val = str(raw or "").strip().lower()
    if "part" in val:
        return "part-time"
    return "full-time"


def _sync_faculty_profile(
    uid: str,
    *,
    name: str,
    email: str,
    claims: dict,
    faculty_type: str = "full-time",
    disabled: bool = False,
) -> None:
    if not (claims["isAdmin"] or claims["isFaculty"]):
        return

    doc_ref = db.collection("faculty").document(uid)
    snap = doc_ref.get()
    dept = claims["department"]
    rank = "Dean" if claims["isAdmin"] else ("Program Chair" if claims["isCoordinator"] else "Faculty")

    if snap.exists:
        doc_ref.update({
            "name": name,
            "department": dept,
            "Department": dept,
            "role": claims["role"],
            "isAdmin": claims["isAdmin"],
            "isFaculty": claims["isFaculty"],
            "isCoordinator": claims["isCoordinator"],
            "coordinatorProgram": claims["coordinatorProgram"],
            "accountDisabled": disabled,
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        })
    else:
        emp_status = _normalize_employment_status(faculty_type)
        doc_ref.set({
            "name": name,
            "email": email,
            "Department": dept,
            "department": dept,
            "AcademicRank": rank,
            "status": emp_status,
            "role": claims["role"],
            "isAdmin": claims["isAdmin"],
            "isFaculty": claims["isFaculty"],
            "isCoordinator": claims["isCoordinator"],
            "coordinatorProgram": claims["coordinatorProgram"],
            "archived": False,
            "accountDisabled": disabled,
            "units": 0.0,
            "max_units": float(compute_effective_max_units(emp_status, 0, department=dept)),
            "specializations": [],
            "preferredDays": [],
            "preferredTimeStart": 7.0,
            "preferredTimeEnd": 21.0,
            "createdAt": datetime.now(timezone.utc).isoformat(),
        })


# ── Account Control ───────────────────────────────────────────────────────────

@router.get("/accounts")
def list_accounts(user=Depends(super_admin_only)):
    """List every Firebase Auth account joined with Firestore faculty metadata."""
    faculty_by_uid = _load_faculty_map()
    accounts = []
    try:
        for auth_user in firebase_auth.list_users().iterate_all():
            accounts.append(_extract_account(auth_user, faculty_by_uid))
    except Exception as exc:
        raise HTTPException(500, f"Could not fetch Firebase Auth users: {exc}")

    def _sort_key(a: dict):
        if a["isSuperAdmin"]:
            tier = 0
        elif a["isAdmin"]:
            tier = 1
        elif a["isCoordinator"]:
            tier = 2
        else:
            tier = 3
        return (tier, a["department"], (a["displayName"] or "").lower(), (a["email"] or "").lower())

    accounts.sort(key=_sort_key)

    summary = {
        "total": len(accounts),
        "active": sum(1 for a in accounts if not a["disabled"]),
        "disabled": sum(1 for a in accounts if a["disabled"]),
        "superAdmins": sum(1 for a in accounts if a["isSuperAdmin"]),
        "deans": sum(1 for a in accounts if a["isAdmin"]),
        "coordinators": sum(1 for a in accounts if a["isCoordinator"]),
        "faculty": sum(1 for a in accounts if a["isFaculty"]),
    }
    return {"accounts": accounts, "summary": summary}


@router.post("/accounts")
def create_account(body: AccountCreateRequest, user: dict = Depends(super_admin_only)):
    """Create a new user account across any department or role tier."""
    name = re.sub(r"\s+", " ", (body.name or "")).strip()
    if not name:
        raise HTTPException(400, "Full name is required.")

    email = (body.email or "").strip().lower()
    if not email:
        raise HTTPException(400, "Email address is required.")
    if "@" not in email:
        email = f"{email}@gordoncollege.edu.ph"
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(400, "Enter a valid email address.")

    raw_pw = (body.password or "").strip()
    generated = not raw_pw
    if raw_pw and len(raw_pw) < 6:
        raise HTTPException(400, "Password must be at least 6 characters.")
    password = _generate_temp_password() if generated else raw_pw

    claims = _build_claims(
        is_super_admin=body.isSuperAdmin,
        is_admin=body.isAdmin,
        is_faculty=body.isFaculty,
        is_coordinator=body.isCoordinator,
        coordinator_program=body.coordinatorProgram,
        department=body.department,
    )

    try:
        created = firebase_auth.create_user(
            email=email,
            password=password,
            display_name=name,
        )
    except firebase_auth.EmailAlreadyExistsError:
        raise HTTPException(409, f"An account with email '{email}' already exists.")
    except Exception as exc:
        raise HTTPException(400, f"Could not create user account: {exc}")

    try:
        firebase_auth.set_custom_user_claims(created.uid, claims)
        _sync_faculty_profile(
            created.uid,
            name=name,
            email=email,
            claims=claims,
            faculty_type=body.facultyType,
            disabled=False,
        )
        if claims["isAdmin"] or claims["isFaculty"]:
            refresh_faculty_cache()
    except Exception as exc:
        # Roll back orphan auth user if provisioning failed cleanly
        try:
            firebase_auth.delete_user(created.uid)
        except Exception:
            pass
        raise HTTPException(500, f"Failed during account provisioning: {exc}")

    role_tags = []
    if claims["isSuperAdmin"]:
        role_tags.append("Super Admin")
    if claims["isAdmin"]:
        role_tags.append("Dean")
    if claims["isCoordinator"]:
        role_tags.append(f"Program Chair ({claims['coordinatorProgram']})")
    elif claims["isFaculty"]:
        role_tags.append("Faculty")

    log_system_audit(
        "ACCOUNT_CREATED",
        user,
        category="accounts",
        target=email,
        department=claims["department"],
        details=f"Created {name} as {' + '.join(role_tags)}",
    )

    return {
        "uid": created.uid,
        "email": email,
        "displayName": name,
        "claims": claims,
        "tempPassword": password if generated else None,
    }


@router.patch("/accounts/{uid}")
def update_account(uid: str, body: AccountUpdateRequest, user: dict = Depends(super_admin_only)):
    """Update display name, department, and roles for any user account."""
    try:
        existing_user = firebase_auth.get_user(uid)
    except firebase_auth.UserNotFoundError:
        raise HTTPException(404, "User account not found.")

    old_claims = existing_user.custom_claims or {}
    old_role = old_claims.get("role") or "faculty"

    old_is_super = bool(old_claims.get("isSuperAdmin")) or old_role == "super_admin"
    old_is_admin = bool(old_claims.get("isAdmin")) or old_role == "admin"
    old_is_faculty = (
        bool(old_claims["isFaculty"])
        if "isFaculty" in old_claims
        else (old_role in ("faculty", "admin"))
    )
    old_is_coord = bool(old_claims.get("isCoordinator"))
    old_coord_prog = old_claims.get("coordinatorProgram")
    old_dept = effective_dept(old_claims.get("department"))

    next_claims = _build_claims(
        is_super_admin=body.isSuperAdmin if body.isSuperAdmin is not None else old_is_super,
        is_admin=body.isAdmin if body.isAdmin is not None else old_is_admin,
        is_faculty=body.isFaculty if body.isFaculty is not None else old_is_faculty,
        is_coordinator=body.isCoordinator if body.isCoordinator is not None else old_is_coord,
        coordinator_program=(
            body.coordinatorProgram if body.coordinatorProgram is not None else old_coord_prog
        ),
        department=body.department if body.department is not None else old_dept,
    )

    caller_uid = user.get("uid") or user.get("user_id")
    if caller_uid and uid == caller_uid and not next_claims["isSuperAdmin"]:
        raise HTTPException(400, "You cannot remove your own Super Admin access.")

    next_name = (
        re.sub(r"\s+", " ", body.displayName).strip()
        if body.displayName is not None
        else (existing_user.display_name or "")
    )
    if body.displayName is not None and not next_name:
        raise HTTPException(400, "Display name cannot be empty.")

    if next_name and next_name != (existing_user.display_name or ""):
        firebase_auth.update_user(uid, display_name=next_name)

    firebase_auth.set_custom_user_claims(uid, next_claims)

    _sync_faculty_profile(
        uid,
        name=next_name or existing_user.email or uid[:8],
        email=existing_user.email or "",
        claims=next_claims,
        disabled=bool(existing_user.disabled),
    )
    refresh_faculty_cache()

    role_tags = []
    if next_claims["isSuperAdmin"]:
        role_tags.append("Super Admin")
    if next_claims["isAdmin"]:
        role_tags.append("Dean")
    if next_claims["isCoordinator"]:
        role_tags.append(f"Program Chair ({next_claims['coordinatorProgram']})")
    elif next_claims["isFaculty"]:
        role_tags.append("Faculty")

    log_system_audit(
        "ACCOUNT_UPDATED",
        user,
        category="accounts",
        target=existing_user.email or uid,
        department=next_claims["department"],
        details=f"Updated account ({', '.join(role_tags)})",
    )

    refreshed = firebase_auth.get_user(uid)
    return _extract_account(refreshed, _load_faculty_map())


@router.post("/accounts/{uid}/status")
def set_account_status(uid: str, body: AccountStatusRequest, user: dict = Depends(super_admin_only)):
    """Enable or disable a Firebase Auth account (revoking sessions when disabled)."""
    caller_uid = user.get("uid") or user.get("user_id")
    if caller_uid and uid == caller_uid and body.disabled:
        raise HTTPException(400, "You cannot disable your own account.")

    try:
        target_user = firebase_auth.get_user(uid)
    except firebase_auth.UserNotFoundError:
        raise HTTPException(404, "User account not found.")

    firebase_auth.update_user(uid, disabled=body.disabled)
    if body.disabled:
        firebase_auth.revoke_refresh_tokens(uid)

    doc_ref = db.collection("faculty").document(uid)
    if doc_ref.get().exists:
        doc_ref.update({
            "accountDisabled": bool(body.disabled),
            "updatedAt": datetime.now(timezone.utc).isoformat(),
        })
        refresh_faculty_cache()

    dept = effective_dept((target_user.custom_claims or {}).get("department"))
    log_system_audit(
        "ACCOUNT_DISABLED" if body.disabled else "ACCOUNT_ENABLED",
        user,
        category="accounts",
        target=target_user.email or uid,
        department=dept,
        details="Account access suspended and sessions revoked." if body.disabled else "Account access re-enabled.",
    )
    return {"status": "ok", "disabled": bool(body.disabled)}


@router.post("/accounts/{uid}/reset-password")
def reset_account_password(
    uid: str,
    body: AccountResetPasswordRequest,
    user: dict = Depends(super_admin_only),
):
    """Set a custom or generated temporary password and revoke active sessions."""
    try:
        target_user = firebase_auth.get_user(uid)
    except firebase_auth.UserNotFoundError:
        raise HTTPException(404, "User account not found.")

    raw_pw = (body.password or "").strip()
    generated = not raw_pw
    if raw_pw and len(raw_pw) < 6:
        raise HTTPException(400, "Password must be at least 6 characters.")
    new_pw = _generate_temp_password() if generated else raw_pw

    firebase_auth.update_user(uid, password=new_pw)
    firebase_auth.revoke_refresh_tokens(uid)

    dept = effective_dept((target_user.custom_claims or {}).get("department"))
    log_system_audit(
        "PASSWORD_RESET",
        user,
        category="accounts",
        target=target_user.email or uid,
        department=dept,
        details="Generated one-time temporary password & revoked tokens." if generated else "Admin set a new password & revoked tokens.",
    )
    return {"status": "ok", "tempPassword": new_pw if generated else None}


@router.post("/accounts/{uid}/revoke-sessions")
def revoke_account_sessions(uid: str, user: dict = Depends(super_admin_only)):
    """Invalidate all refresh tokens for the target account."""
    try:
        target_user = firebase_auth.get_user(uid)
    except firebase_auth.UserNotFoundError:
        raise HTTPException(404, "User account not found.")

    firebase_auth.revoke_refresh_tokens(uid)
    dept = effective_dept((target_user.custom_claims or {}).get("department"))
    log_system_audit(
        "SESSIONS_REVOKED",
        user,
        category="accounts",
        target=target_user.email or uid,
        department=dept,
        details="Revoked all active Firebase refresh tokens.",
    )
    return {"status": "ok"}


@router.delete("/accounts/{uid}")
def delete_account(
    uid: str,
    delete_profile: bool = Query(default=False),
    user: dict = Depends(super_admin_only),
):
    """Delete a Firebase Auth user and either archive or remove their Firestore profile."""
    caller_uid = user.get("uid") or user.get("user_id")
    if caller_uid and uid == caller_uid:
        raise HTTPException(400, "You cannot delete your own account.")

    try:
        target_user = firebase_auth.get_user(uid)
    except firebase_auth.UserNotFoundError:
        raise HTTPException(404, "User account not found.")

    email = target_user.email or uid
    dept = effective_dept((target_user.custom_claims or {}).get("department"))

    firebase_auth.delete_user(uid)

    doc_ref = db.collection("faculty").document(uid)
    if doc_ref.get().exists:
        if delete_profile:
            doc_ref.delete()
        else:
            doc_ref.update({
                "archived": True,
                "accountDisabled": True,
                "archivedAt": datetime.now(timezone.utc).isoformat(),
            })
        refresh_faculty_cache()

    log_system_audit(
        "ACCOUNT_DELETED",
        user,
        category="accounts",
        target=email,
        department=dept,
        details=(
            "Deleted Auth user and permanently removed faculty profile."
            if delete_profile
            else "Deleted Auth user and archived Firestore faculty profile."
        ),
    )
    return {"status": "deleted", "uid": uid, "profileDeleted": delete_profile}


# ── System Monitoring & Operations ────────────────────────────────────────────

@router.get("/monitor")
def get_system_monitor(user=Depends(super_admin_only)):
    """Live runtime health, Firestore/Event caches, CP-SAT solver jobs, and dept telemetry."""
    cache_state = get_cache_status()
    all_courses = get_courses()
    all_faculty = get_faculty()
    all_rooms_ccs = get_rooms(DEFAULT_DEPARTMENT) or {}
    time_ccs = get_time(DEFAULT_DEPARTMENT) or {}
    days_ccs = get_days(DEFAULT_DEPARTMENT) or []

    cache_counts = {
        "courses": len(all_courses),
        "faculty": len(all_faculty),
        "rooms": len(all_rooms_ccs.get("lecture") or []) + len(all_rooms_ccs.get("lab") or []),
        "time": f"{time_ccs.get('start_time', 7)}:00–{time_ccs.get('end_time', 21)}:00",
        "days": len(days_ccs),
    }

    firestore_caches = [
        {
            "key": key,
            "label": key.capitalize(),
            "status": cache_state.get(key, "unloaded"),
            "count": cache_counts.get(key, 0),
        }
        for key in ("courses", "faculty", "rooms", "time", "days")
    ]

    degraded = any(item["status"] == "fallback" for item in firestore_caches)
    evt_stats = event_cache.stats()

    # Active & recent CP-SAT solver telemetry
    all_pids = set(running_processes) | set(progress_state.keys()) | set(phase_state.keys()) | set(failure_details.keys())
    solver_jobs = []
    for pid in all_pids:
        prog = progress_state.get(pid, 0)
        is_running = (pid in running_processes) and (0 <= prog < 100)
        if is_running:
            job_status = "running"
        elif prog == -2:
            job_status = "cancelled"
        elif prog == -1 or pid in failure_details:
            job_status = "failed"
        elif prog >= 100:
            job_status = "completed"
        else:
            job_status = "idle"

        ph = phase_state.get(pid) or {}
        solver_jobs.append({
            "processId": pid,
            "department": effective_dept(process_departments.get(pid)),
            "progress": prog,
            "phase": ph.get("phase"),
            "totalPhases": ph.get("totalPhases"),
            "phaseName": ph.get("phaseName") or "",
            "isRunning": is_running,
            "status": job_status,
            "failureDetail": failure_details.get(pid),
        })

    solver_jobs.sort(key=lambda j: (0 if j["isRunning"] else 1, -int(j["progress"] or 0), j["processId"]))
    active_solver_count = sum(1 for j in solver_jobs if j["isRunning"])

    # Per-department workspace telemetry (30s TTL cache so tab switches don't re-scan Firestore)
    dept_profiles = _list_registered_departments()
    telemetry_error = None
    now_mono = time.monotonic()
    cached_tel = _TELEMETRY_CACHE.get("data")
    if cached_tel is not None and (now_mono - _TELEMETRY_CACHE.get("ts", 0.0)) < _TELEMETRY_TTL_S:
        schedules_by_dept = cached_tel["schedules"]
        published_by_dept = cached_tel["published"]
        queues_by_dept = cached_tel["queues"]
        approvals_by_dept = cached_tel["approvals"]
        telemetry_error = cached_tel.get("error")
    else:
        schedules_by_dept = {}
        published_by_dept = {}
        queues_by_dept = {}
        approvals_by_dept = {}
        try:
            for doc in db.collection("final_schedules").select(["department", "finalized"]).stream():
                d = doc.to_dict() or {}
                code = effective_dept(d.get("department"))
                schedules_by_dept[code] = schedules_by_dept.get(code, 0) + 1
                if d.get("finalized"):
                    published_by_dept[code] = published_by_dept.get(code, 0) + 1

            for doc in db.collection("coordinator_queues").select(["department", "status"]).stream():
                d = doc.to_dict() or {}
                code = effective_dept(d.get("department"))
                if d.get("status") in ("active", "in_progress", "review"):
                    queues_by_dept[code] = queues_by_dept.get(code, 0) + 1

            for doc in db.collection("coordinator_schedules").select(["department", "status"]).stream():
                d = doc.to_dict() or {}
                code = effective_dept(d.get("department"))
                if d.get("status") in ("submitted", "pending_review", "pending"):
                    approvals_by_dept[code] = approvals_by_dept.get(code, 0) + 1
        except Exception as exc:
            telemetry_error = str(exc)

        _TELEMETRY_CACHE["ts"] = now_mono
        _TELEMETRY_CACHE["data"] = {
            "schedules": schedules_by_dept,
            "published": published_by_dept,
            "queues": queues_by_dept,
            "approvals": approvals_by_dept,
            "error": telemetry_error,
        }

    dept_rows = []
    for code, prof in sorted(dept_profiles.items(), key=lambda kv: (kv[0] != DEFAULT_DEPARTMENT, kv[0])):
        fac = [f for f in get_faculty(code) if not f.get("archived", False)]
        crs = get_courses(code)
        rms = get_rooms(code) or {}
        room_cnt = len(rms.get("lecture") or []) + len(rms.get("lab") or [])
        in_mem_cnt = len(schedule_dict_by_dept.get(code, {}) or {})
        dept_rows.append({
            "code": code,
            "displayCode": prof.get("displayCode") or code,
            "name": prof.get("name") or code,
            "facultyCount": len(fac),
            "courseCount": len(crs),
            "roomCount": room_cnt,
            "schedules": schedules_by_dept.get(code, 0),
            "publishedSchedules": published_by_dept.get(code, 0),
            "activeQueues": queues_by_dept.get(code, 0),
            "pendingApprovals": approvals_by_dept.get(code, 0),
            "inMemoryEvents": in_mem_cnt,
        })

    totals = {
        "departments": len(dept_rows),
        "schedules": sum(r["schedules"] for r in dept_rows),
        "publishedSchedules": sum(r["publishedSchedules"] for r in dept_rows),
        "activeQueues": sum(r["activeQueues"] for r in dept_rows),
        "pendingApprovals": sum(r["pendingApprovals"] for r in dept_rows),
        "inMemoryEvents": sum(r["inMemoryEvents"] for r in dept_rows),
    }

    return {
        "runtime": {
            "status": "degraded" if (degraded or telemetry_error) else "healthy",
            "uptimeSeconds": int(time.time() - _SERVER_STARTED_AT),
            "serverTime": datetime.now(timezone.utc).isoformat(),
            "pythonVersion": platform.python_version(),
            "pid": os.getpid(),
            "telemetryError": telemetry_error,
        },
        "caches": {
            "firestore": firestore_caches,
            "eventCache": {
                **evt_stats,
                "maxEntries": 50,
                "ttlSeconds": 300,
            },
        },
        "solvers": {
            "activeCount": active_solver_count,
            "jobs": solver_jobs[:30],
        },
        "departments": dept_rows,
        "totals": totals,
    }


@router.post("/monitor/refresh-caches")
def force_refresh_caches(user: dict = Depends(super_admin_only)):
    """Force a live reload of all Firestore caches across all departments and clear EventCache."""
    refresh_courses_cache()
    refresh_faculty_cache()
    dept_codes = list(_list_registered_departments().keys())
    for code in dept_codes:
        refresh_rooms_cache(code)
        refresh_time_cache(code)
        refresh_days_cache(code)
    event_cache.clear()
    _TELEMETRY_CACHE["ts"] = 0.0
    _TELEMETRY_CACHE["data"] = None

    log_system_audit(
        "CACHES_REFRESHED",
        user,
        category="system",
        target="All Firestore Caches",
        details=f"Force-reloaded courses, faculty, and settings caches across {len(dept_codes)} department(s).",
    )
    return {
        "status": "ok",
        "cacheStatus": get_cache_status(),
        "eventCache": event_cache.stats(),
    }


@router.post("/monitor/clear-event-cache")
def clear_event_cache_endpoint(user: dict = Depends(super_admin_only)):
    """Evict all entries in the in-memory EventCache."""
    before = event_cache.stats().get("entries", 0)
    event_cache.clear()
    _TELEMETRY_CACHE["ts"] = 0.0
    _TELEMETRY_CACHE["data"] = None
    log_system_audit(
        "EVENT_CACHE_CLEARED",
        user,
        category="system",
        target="EventCache",
        details=f"Cleared {before} cached schedule event collection(s).",
    )
    return {"status": "ok", "cleared": before, "eventCache": event_cache.stats()}


@router.post("/monitor/cancel-solve/{process_id}")
def cancel_solver_job(process_id: str, user: dict = Depends(super_admin_only)):
    """Emergency-stop a running CP-SAT solver process."""
    if process_id not in running_processes and process_id not in progress_state:
        raise HTTPException(404, f"Solver job '{process_id}' not found.")

    cancel_flags.add(process_id)
    progress_state[process_id] = -2
    running_processes.discard(process_id)
    dept = effective_dept(process_departments.get(process_id))

    log_system_audit(
        "SOLVER_CANCELLED",
        user,
        category="system",
        target=process_id,
        department=dept,
        details=f"Super Admin cancelled active CP-SAT solve '{process_id}'.",
    )
    return {"status": "cancelled", "processId": process_id, "department": dept}


# ── System Audit Logs ─────────────────────────────────────────────────────────

@router.get("/audit-logs")
def get_system_audit_logs(
    limit: int = Query(default=80, ge=1, le=200),
    category: Optional[str] = Query(default=None),
    department: Optional[str] = Query(default=None),
    user=Depends(super_admin_only),
):
    """Retrieve system-wide Super Admin audit events in reverse chronological order."""
    cat_filter = (category or "").strip().lower()
    dept_filter = norm_dept(department)

    logs = []
    try:
        query = (
            db.collection("system_audit_logs")
            .order_by("timestamp", direction=firestore.Query.DESCENDING)
            .limit(500)
        )
        for doc in query.stream():
            item = doc.to_dict() or {}
            if cat_filter and (item.get("category") or "").lower() != cat_filter:
                continue
            if dept_filter and norm_dept(item.get("department")) != dept_filter:
                continue
            logs.append(item)
            if len(logs) >= limit:
                break
    except Exception as exc:
        raise HTTPException(500, f"Could not load system audit logs: {exc}")

    return {"logs": logs}
