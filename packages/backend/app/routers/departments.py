from datetime import datetime, timezone
import logging
import re
import time
from fastapi import APIRouter, Depends, HTTPException, Query
from firebase_admin import auth as firebase_auth

from app.core.audit import log_system_audit, log_activity, diff_fields
from app.core.auth import admin_only, any_authenticated, super_admin_only
from app.core.departments import (
    DEFAULT_DEPARTMENT,
    DEFAULT_DEPARTMENT_PROFILES,
    DEFAULT_MINOR_PREFIXES,
    clear_dept_minor_prefixes,
    effective_dept,
    norm_dept,
    set_dept_minor_prefixes,
    user_dept,
)
from app.core.firebase import (
    db,
    get_courses,
    get_faculty,
    get_rooms,
    refresh_faculty_cache,
)

logger = logging.getLogger("departments")
router = APIRouter()

_dept_cache: dict[str, dict] = {}
_dept_list_loaded_at: float = 0.0
_DEPT_LIST_TTL_S = 120.0


def _clean_programs(raw) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, str):
        raw = [p for p in re.split(r"[,;\n]", raw) if p.strip()]
    if not isinstance(raw, list):
        raise HTTPException(400, "programs must be a list of program codes")
    out, seen = [], set()
    for item in raw:
        code = re.sub(r"\s+", " ", str(item or "")).strip().upper()
        if code and code not in seen:
            seen.add(code)
            out.append(code)
    return out


def _clean_program_names(raw, valid_codes: list[str]) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    allowed = set(valid_codes)
    out = {}
    for k, v in raw.items():
        code = re.sub(r"\s+", " ", str(k or "")).strip().upper()
        title = str(v or "").strip()
        if code and title and (not allowed or code in allowed):
            out[code] = title
    return out


_MINOR_PREFIX_RE = re.compile(r"^[A-Z0-9_-]{1,20}$")


def _clean_minor_prefixes(raw) -> list[str]:
    if not raw:
        return []
    if isinstance(raw, str):
        raw = [p for p in re.split(r"[,;\n]", raw) if p.strip()]
    if not isinstance(raw, (list, tuple, set)):
        raise HTTPException(400, "minorPrefixes must be a list of course code prefixes")
    out, seen = [], set()
    for item in raw:
        code = re.sub(r"\s+", "", str(item or "")).strip().upper()
        if not code:
            continue
        if not _MINOR_PREFIX_RE.fullmatch(code):
            raise HTTPException(
                400,
                f"Invalid minor course prefix '{item}'. Use 1–20 letters, digits, '-' or '_'.",
            )
        if code not in seen:
            seen.add(code)
            out.append(code)
    return out


def _extract_minor_prefixes(data: dict, fallback: list[str] | None = None) -> list[str]:
    if isinstance(data, dict) and "minorPrefixes" in data and isinstance(data["minorPrefixes"], list):
        return _clean_minor_prefixes(data["minorPrefixes"])
    if fallback is not None:
        return list(fallback)
    return list(DEFAULT_MINOR_PREFIXES)


def get_department_profile(dept_code: str) -> dict:
    """Fetch a department's cover/profile with in-memory caching."""
    code = effective_dept(dept_code)
    if code in _dept_cache:
        cached = dict(_dept_cache[code])
        if "minorPrefixes" not in cached or not isinstance(cached["minorPrefixes"], list):
            cached["minorPrefixes"] = list(DEFAULT_MINOR_PREFIXES)
        set_dept_minor_prefixes(code, cached["minorPrefixes"])
        return cached

    try:
        doc = db.collection("departments").document(code).get()
        if doc.exists:
            data = doc.to_dict() or {}
            default_names = DEFAULT_DEPARTMENT_PROFILES.get(code, {}).get("programNames", {})
            default_minors = DEFAULT_DEPARTMENT_PROFILES.get(code, {}).get("minorPrefixes", list(DEFAULT_MINOR_PREFIXES))
            minor_prefixes = _extract_minor_prefixes(data, default_minors)
            profile = {
                "code": code,
                "displayCode": norm_dept(data.get("displayCode")) or code,
                "name": data.get("name") or code,
                "subtitle": data.get("subtitle") or "Academic Scheduling Portal",
                "programs": data.get("programs") if isinstance(data.get("programs"), list) else [],
                "programNames": data.get("programNames") if isinstance(data.get("programNames"), dict) else dict(default_names),
                "minorPrefixes": minor_prefixes,
                "logoDataUrl": data.get("logoDataUrl") or None,
                "accentColor": data.get("accentColor") or None,
            }
            _dept_cache[code] = profile
            set_dept_minor_prefixes(code, minor_prefixes)
            return dict(profile)
    except Exception as exc:
        logger.warning(f"get_department_profile({code}) Firestore fallback: {exc}")

    if code in DEFAULT_DEPARTMENT_PROFILES:
        base = DEFAULT_DEPARTMENT_PROFILES[code]
        profile = {
            **base,
            "displayCode": code,
            "minorPrefixes": list(base.get("minorPrefixes", DEFAULT_MINOR_PREFIXES)),
        }
        _dept_cache[code] = profile
        set_dept_minor_prefixes(code, profile["minorPrefixes"])
        return dict(profile)

    profile = {
        "code": code,
        "displayCode": code,
        "name": code,
        "subtitle": "Academic Scheduling Portal",
        "programs": [],
        "programNames": {},
        "minorPrefixes": list(DEFAULT_MINOR_PREFIXES),
        "logoDataUrl": None,
        "accentColor": None,
    }
    _dept_cache[code] = profile
    set_dept_minor_prefixes(code, profile["minorPrefixes"])
    return dict(profile)


def _dept_stats(code: str) -> dict:
    """Compute live per-department counts from in-memory caches (0 Firestore reads)."""
    fac = [f for f in get_faculty(code) if not f.get("archived", False)]
    courses = get_courses(code)
    rooms = get_rooms(code) or {}
    lec_count = len(rooms.get("lecture") or [])
    lab_count = len(rooms.get("lab") or [])
    deans = [
        {"id": f.get("id"), "name": f.get("name"), "email": f.get("email")}
        for f in fac
        if f.get("role") == "admin" or f.get("isAdmin")
    ]
    return {
        "facultyCount": len(fac),
        "courseCount": len(courses),
        "roomCount": lec_count + lab_count,
        "lectureRooms": lec_count,
        "labRooms": lab_count,
        "deans": deans,
    }


def _create_dean_account(code: str, dean_email: str, dean_password: str, dean_first: str, dean_last: str) -> dict:
    email = dean_email.strip().lower()
    if "@" not in email:
        email = f"{email}@gordoncollege.edu.ph"
    if len(dean_password) < 6:
        raise HTTPException(400, "Dean password must be at least 6 characters.")
    display_name = f"{dean_last}, {dean_first}".strip(", ") or f"{code} DEAN"
    try:
        fb_user = firebase_auth.create_user(
            email=email,
            password=dean_password,
            display_name=display_name,
        )
    except Exception as e:
        raise HTTPException(400, f"Could not create Dean account: {e}")

    claims = {
        "role": "admin",
        "isAdmin": True,
        "isFaculty": False,
        "isCoordinator": False,
        "coordinatorProgram": None,
        "department": code,
    }
    firebase_auth.set_custom_user_claims(fb_user.uid, claims)

    db.collection("faculty").document(fb_user.uid).set({
        "name": display_name,
        "firstName": dean_first or code,
        "lastName": dean_last or "DEAN",
        "email": email,
        "Department": code,
        "department": code,
        "AcademicRank": "Dean",
        "status": "full-time",
        "role": "admin",
        "isAdmin": True,
        "isFaculty": False,
        "isCoordinator": False,
        "coordinatorProgram": None,
        "archived": False,
        "units": 0.0,
        "max_units": 18.0,
        "specializations": [],
        "preferredDays": [],
        "preferredTimeStart": 7.0,
        "preferredTimeEnd": 21.0,
    })
    refresh_faculty_cache()
    return {"uid": fb_user.uid, "email": email, "name": display_name, "department": code}


@router.get("/me")
def get_my_department(user=Depends(any_authenticated)):
    """Return the authenticated user's department cover & programs."""
    return get_department_profile(user_dept(user))


@router.put("/me")
def update_my_department(data: dict, user=Depends(admin_only)):
    """Allow a Dean to update their own department's cover, name, subtitle, programs, or logo."""
    dept = user_dept(user)
    before = get_department_profile(dept)
    updated = _save_department_profile(dept, data)
    chg = diff_fields(before, updated, {
        "name": "Department name",
        "displayCode": "Acronym",
        "subtitle": "Subtitle",
        "programs": "Programs",
        "minorPrefixes": "Minor prefixes",
    })
    log_activity(
        "DEPARTMENT_PROFILE_UPDATED", user, "departments",
        updated.get("name") or dept, dept,
        changes=chg, entity_type="department", entity_id=dept,
    )
    return updated


def _save_department_profile(code: str, data: dict) -> dict:
    current = get_department_profile(code)
    name = str(data.get("name", current["name"]) or "").strip()
    if not name:
        raise HTTPException(400, "Department name is required.")
    raw_display = norm_dept(data.get("displayCode")) if "displayCode" in data else (current.get("displayCode") or code)
    if not raw_display or not re.fullmatch(r"[A-Z0-9_-]{2,16}", raw_display):
        raise HTTPException(400, "College acronym must be 2–16 letters/numbers (e.g. CCS, CBA).")
    subtitle = str(data.get("subtitle", current.get("subtitle") or "") or "").strip() or "Academic Scheduling Portal"
    programs = _clean_programs(data["programs"]) if "programs" in data else current.get("programs", [])
    program_names = (
        _clean_program_names(data["programNames"], programs)
        if "programNames" in data
        else _clean_program_names(current.get("programNames") or {}, programs)
    )

    logo = data.get("logoDataUrl", current.get("logoDataUrl"))
    if logo is not None and not isinstance(logo, str):
        raise HTTPException(400, "logoDataUrl must be a string or null")
    if isinstance(logo, str) and len(logo) > 450_000:
        raise HTTPException(400, "Department logo image is too large (max ~300 KB).")

    accent = data.get("accentColor", current.get("accentColor"))
    minor_prefixes = (
        _clean_minor_prefixes(data["minorPrefixes"])
        if "minorPrefixes" in data
        else list(current.get("minorPrefixes") if isinstance(current.get("minorPrefixes"), list) else DEFAULT_MINOR_PREFIXES)
    )

    updated = {
        "code": code,
        "displayCode": raw_display,
        "name": name,
        "subtitle": subtitle,
        "programs": programs,
        "programNames": program_names,
        "minorPrefixes": minor_prefixes,
        "logoDataUrl": logo or None,
        "accentColor": accent or None,
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }
    db.collection("departments").document(code).set(updated, merge=True)
    _dept_cache[code] = updated
    set_dept_minor_prefixes(code, minor_prefixes)
    return updated


# ── Super Admin Endpoints (Above all Deans) ───────────────────────────────────

@router.get("/")
def list_departments(user=Depends(super_admin_only)):
    """Super Admin: list all registered departments with live faculty/course/room/Dean stats."""
    global _dept_list_loaded_at
    items = {}
    for code, cached in _dept_cache.items():
        items[code] = dict(cached)
    if DEFAULT_DEPARTMENT not in items:
        items[DEFAULT_DEPARTMENT] = get_department_profile(DEFAULT_DEPARTMENT)

    now_mono = time.monotonic()
    if _dept_list_loaded_at == 0.0 or (now_mono - _dept_list_loaded_at) > _DEPT_LIST_TTL_S:
        try:
            fresh = {}
            for doc in db.collection("departments").stream():
                code = effective_dept(doc.id)
                data = doc.to_dict() or {}
                default_names = DEFAULT_DEPARTMENT_PROFILES.get(code, {}).get("programNames", {})
                default_minors = DEFAULT_DEPARTMENT_PROFILES.get(code, {}).get("minorPrefixes", list(DEFAULT_MINOR_PREFIXES))
                minor_prefixes = _extract_minor_prefixes(data, default_minors)
                profile = {
                    "code": code,
                    "displayCode": norm_dept(data.get("displayCode")) or code,
                    "name": data.get("name") or code,
                    "subtitle": data.get("subtitle") or "Academic Scheduling Portal",
                    "programs": data.get("programs") if isinstance(data.get("programs"), list) else [],
                    "programNames": data.get("programNames") if isinstance(data.get("programNames"), dict) else dict(default_names),
                    "minorPrefixes": minor_prefixes,
                    "logoDataUrl": data.get("logoDataUrl") or None,
                    "accentColor": data.get("accentColor") or None,
                }
                _dept_cache[code] = profile
                set_dept_minor_prefixes(code, minor_prefixes)
                fresh[code] = profile
            if fresh:
                items.update(fresh)
                _dept_list_loaded_at = now_mono
            elif _dept_cache:
                _dept_list_loaded_at = now_mono
        except Exception as exc:
            logger.warning(f"list_departments Firestore degraded fallback: {exc}")

    enriched = []
    for code, prof in sorted(items.items(), key=lambda kv: (kv[0] != DEFAULT_DEPARTMENT, kv[0])):
        enriched.append({**prof, **_dept_stats(code)})
    return enriched


@router.post("/")
def create_department(data: dict, user=Depends(super_admin_only)):
    """Super Admin: create a new isolated department and provision its dedicated Dean account."""
    raw_code = norm_dept(data.get("code"))
    if not raw_code or not re.fullmatch(r"[A-Z0-9_-]{2,16}", raw_code):
        raise HTTPException(400, "Department code must be 2–16 letters/numbers (e.g. CBA, CEAS, CAHS).")

    name = str(data.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Department full name is required.")

    subtitle = str(data.get("subtitle") or "Academic Scheduling Portal").strip()
    programs = _clean_programs(data.get("programs") or [])
    program_names = _clean_program_names(data.get("programNames") or {}, programs)
    minor_prefixes = (
        _clean_minor_prefixes(data["minorPrefixes"])
        if "minorPrefixes" in data
        else list(DEFAULT_MINOR_PREFIXES)
    )

    doc_ref = db.collection("departments").document(raw_code)
    if doc_ref.get().exists or raw_code == DEFAULT_DEPARTMENT:
        raise HTTPException(409, f"Department '{raw_code}' already exists.")

    profile = {
        "code": raw_code,
        "displayCode": norm_dept(data.get("displayCode")) or raw_code,
        "name": name,
        "subtitle": subtitle,
        "programs": programs,
        "programNames": program_names,
        "minorPrefixes": minor_prefixes,
        "logoDataUrl": data.get("logoDataUrl") or None,
        "accentColor": data.get("accentColor") or None,
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }
    global _dept_list_loaded_at
    doc_ref.set(profile)
    _dept_cache[raw_code] = profile
    set_dept_minor_prefixes(raw_code, minor_prefixes)
    _dept_list_loaded_at = time.monotonic()

    # Initialize isolated default settings for this department
    db.collection("rooms").document(f"{raw_code}__rooms").set({"lecture": [], "lab": []})
    db.collection("settings").document(f"{raw_code}__time").set({"start_time": 7, "end_time": 21})
    db.collection("settings").document(f"{raw_code}__days").set({
        "days": ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    })

    created_dean = None
    dean_email = str(data.get("deanEmail") or "").strip()
    if dean_email:
        created_dean = _create_dean_account(
            raw_code,
            dean_email,
            str(data.get("deanPassword") or "").strip(),
            str(data.get("deanFirstName") or "").strip().upper(),
            str(data.get("deanLastName") or "").strip().upper(),
        )

    log_system_audit(
        "DEPT_CREATED",
        user,
        category="departments",
        target=raw_code,
        department=raw_code,
        details=f"Created department {raw_code} ({name})" + (f" with Dean {created_dean['email']}" if created_dean else ""),
    )
    return {"department": {**profile, **_dept_stats(raw_code)}, "dean": created_dean}


@router.put("/{dept_code}")
def admin_update_department(dept_code: str, data: dict, user=Depends(super_admin_only)):
    """Super Admin: edit any department's cover, name, subtitle, programs, or logo."""
    code = effective_dept(dept_code)
    updated = _save_department_profile(code, data)
    log_system_audit(
        "DEPT_UPDATED",
        user,
        category="departments",
        target=code,
        department=code,
        details=f"Updated {updated.get('displayCode') or code} ({updated.get('name')}) configuration.",
    )
    return {**updated, **_dept_stats(code)}


@router.post("/{dept_code}/dean")
def add_department_dean(dept_code: str, data: dict, user=Depends(super_admin_only)):
    """Super Admin: provision an additional dedicated Dean account for an existing department."""
    code = effective_dept(dept_code)
    dean_email = str(data.get("deanEmail") or "").strip()
    if not dean_email:
        raise HTTPException(400, "Dean email is required.")
    created = _create_dean_account(
        code,
        dean_email,
        str(data.get("deanPassword") or "").strip(),
        str(data.get("deanFirstName") or "").strip().upper(),
        str(data.get("deanLastName") or "").strip().upper(),
    )
    log_system_audit(
        "DEAN_PROVISIONED",
        user,
        category="accounts",
        target=created.get("email") or dean_email,
        department=code,
        details=f"Provisioned Dean {created.get('name')} for {code}.",
    )
    return {"dean": created}


@router.delete("/{dept_code}")
def delete_department(
    dept_code: str,
    force: bool = Query(default=False),
    user=Depends(super_admin_only),
):
    """Super Admin: remove a custom department registration (never CCS)."""
    code = effective_dept(dept_code)
    if code == DEFAULT_DEPARTMENT:
        raise HTTPException(400, "CCS is the primary default college and cannot be deleted.")

    doc_ref = db.collection("departments").document(code)
    snap = doc_ref.get()
    if not snap.exists:
        raise HTTPException(404, f"Department '{code}' was not found.")

    stats = _dept_stats(code)
    active_items = (stats.get("facultyCount") or 0) + (stats.get("courseCount") or 0) + (stats.get("roomCount") or 0)
    if active_items > 0 and not force:
        raise HTTPException(
            409,
            f"Department '{code}' still has {stats['facultyCount']} faculty, {stats['courseCount']} courses, "
            f"and {stats['roomCount']} rooms. Confirm force removal to proceed.",
        )

    global _dept_list_loaded_at
    dept_name = (snap.to_dict() or {}).get("name") or code
    doc_ref.delete()
    _dept_cache.pop(code, None)
    clear_dept_minor_prefixes(code)
    _dept_list_loaded_at = time.monotonic()

    log_system_audit(
        "DEPT_DELETED",
        user,
        category="departments",
        target=code,
        department=code,
        details=f"Removed department {code} ({dept_name})" + (" [forced]" if force and active_items > 0 else ""),
    )
    return {"status": "deleted", "code": code}
