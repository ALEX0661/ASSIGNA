"""
load_plan.py   (app/routers/load_plan.py)
────────────────────────────────────────────────────────────────────────────────
Department-scoped API endpoints for the optional "Plan loads first" workflow.
"""
from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.core.auth import admin_only
from app.core.audit import log_activity
from app.core.departments import user_dept
from app.core.faculty_assigner import FacultyAssigner
from app.core.load_planner import (
    TARGET_PREPS_DEFAULT,
    build_sections,
    delete_plan,
    get_plan,
    normalize_plan_entries,
    save_plan,
    suggest_plan,
    validate_plan,
)
from app.core.unit_balancing import deload_total, is_part_time_status

router = APIRouter()


class LoadPlanSaveRequest(BaseModel):
    semester: Optional[str] = None
    target_preps: int = TARGET_PREPS_DEFAULT
    entries: dict[str, Any] = {}


class LoadPlanSuggestRequest(BaseModel):
    semester: Optional[str] = None
    target_preps: int = TARGET_PREPS_DEFAULT
    entries: dict[str, Any] = {}
    save: bool = False


def _serialize_faculty(assigner: FacultyAssigner) -> list[dict]:
    out = []
    for f in assigner.faculty_list:
        specs = []
        for s in f.get("specializations") or []:
            if not isinstance(s, dict):
                continue
            code = (s.get("courseCode") or "").strip()
            title = (s.get("title") or s.get("courseTitle") or "").strip()
            if not code and not title:
                continue
            specs.append({
                "courseCode": code,
                "title": title,
                "rating": int(s.get("rating", 1) or 1),
                "priority": bool(s.get("priority")),
            })
        out.append({
            "name": f["name"],
            "status": f.get("status", "full-time"),
            "partTime": is_part_time_status(f.get("status")),
            "deload": round(deload_total(f), 2),
            "deloading": [
                {"label": str(d.get("label") or "Deloading").strip(), "units": float(d.get("units", 0) or 0)}
                for d in (f.get("deloading") or [])
                if isinstance(d, dict) and float(d.get("units", 0) or 0) > 0
            ],
            "preferredDays": f.get("preferredDays") or [],
            "preferredTimeStart": f.get("preferredTimeStart"),
            "preferredTimeEnd": f.get("preferredTimeEnd"),
            "preferredDayWindows": f.get("preferredDayWindows") or {},
            "specializations": specs,
        })
    out.sort(key=lambda r: r["name"])
    return out


@router.get("")
@router.get("/")
def get_load_plan_endpoint(
    semester: Optional[str] = Query(default=None),
    user=Depends(admin_only),
):
    dept = user_dept(user)
    saved = get_plan(dept, semester)
    target_preps = int((saved or {}).get("target_preps") or TARGET_PREPS_DEFAULT)
    entries = (saved or {}).get("entries") or {}

    assigner = FacultyAssigner(department=dept)
    assigner.load_faculty()
    assigner._course_title_map = assigner._build_title_map()

    sections = build_sections(dept, semester)
    validation = validate_plan(dept, semester, entries, target_preps=target_preps, _sections=sections)

    return {
        "department": dept,
        "semester": semester or "",
        "sections": sections,
        "faculty": _serialize_faculty(assigner),
        "plan": saved or {
            "department": dept,
            "semester": semester or "",
            "target_preps": target_preps,
            "entries": {},
            "updated_at": None,
            "updated_by": None,
        },
        **validation,
    }


@router.put("")
@router.put("/")
def put_load_plan_endpoint(
    req: LoadPlanSaveRequest,
    user=Depends(admin_only),
):
    dept = user_dept(user)
    updated_by = user.get("email") or user.get("uid") or ""
    saved = save_plan(
        dept,
        req.semester,
        req.entries,
        target_preps=req.target_preps,
        updated_by=updated_by,
    )
    pinned = sum(1 for v in (saved.get("entries") or {}).values() if v)
    log_activity(
        "LOAD_PLAN_UPDATED", user, "schedules",
        f"Load plan ({req.semester or 'All terms'})", dept,
        details=f"Saved {pinned} pre-assigned section(s) (target preps: {saved.get('target_preps')})",
        entity_type="schedule",
    )
    validation = validate_plan(
        dept,
        req.semester,
        saved["entries"],
        target_preps=saved["target_preps"],
    )
    return {
        "plan": saved,
        **validation,
    }


@router.post("/suggest")
def post_load_plan_suggest(
    req: LoadPlanSuggestRequest,
    user=Depends(admin_only),
):
    dept = user_dept(user)
    res = suggest_plan(
        dept,
        req.semester,
        normalize_plan_entries(req.entries),
        target_preps=req.target_preps,
    )
    saved = None
    if req.save:
        updated_by = user.get("email") or user.get("uid") or ""
        saved = save_plan(
            dept,
            req.semester,
            res["entries"],
            target_preps=req.target_preps,
            updated_by=updated_by,
        )
        pinned = sum(1 for v in (saved.get("entries") or {}).values() if v)
        log_activity(
            "LOAD_PLAN_UPDATED", user, "schedules",
            f"Load plan ({req.semester or 'All terms'})", dept,
            details=f"Auto-suggested and saved {pinned} pre-assigned section(s)",
            entity_type="schedule",
        )
    return {
        "plan": saved,
        **res,
    }


@router.delete("")
@router.delete("/")
def delete_load_plan_endpoint(
    semester: Optional[str] = Query(default=None),
    user=Depends(admin_only),
):
    dept = user_dept(user)
    deleted = delete_plan(dept, semester)
    if deleted:
        log_activity(
            "LOAD_PLAN_CLEARED", user, "schedules",
            f"Load plan ({semester or 'All terms'})", dept,
            details="Cleared saved faculty load plan",
            entity_type="schedule",
        )
    return {"deleted": deleted, "department": dept, "semester": semester or ""}
