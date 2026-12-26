"""
Role Management Router
Allows admins to set roles and coordinator flags for faculty members via the UI.
"""
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from firebase_admin import auth as firebase_auth
from app.core.firebase import db, refresh_faculty_cache
from app.core.auth import admin_only
from app.core.audit import log_activity
from app.core.departments import belongs_to_dept, effective_dept, user_dept

router = APIRouter(prefix="/faculty/role", tags=["role-management"])


class RoleUpdate(BaseModel):
    role: Optional[str] = None  # "admin", "faculty", or "admin,faculty" (legacy/back-compat)
    isAdmin: Optional[bool] = None
    isFaculty: Optional[bool] = None
    isCoordinator: bool = False
    coordinatorProgram: Optional[str] = None  # e.g. "BSCS", "BSIT", "BSEMC"


def _resolve_flags(update: RoleUpdate) -> tuple[bool, bool]:
    """Resolve (is_admin, is_faculty) from explicit booleans or legacy role string."""
    if update.isAdmin is not None or update.isFaculty is not None:
        return bool(update.isAdmin), bool(update.isFaculty)
    parts = [p.strip().lower() for p in (update.role or "").split(",") if p.strip()]
    return ("admin" in parts), ("faculty" in parts)


@router.post("/{faculty_id}")
async def set_faculty_role(faculty_id: str, update: RoleUpdate, admin_user=Depends(admin_only)):
    """
    Set the role(s) and coordinator flag for a faculty member.
    Supports: Dean only, Faculty only, Dean + Faculty, or Faculty + Program Chair.
    Only admins (Deans) can call this endpoint.
    """
    dept = user_dept(admin_user)
    doc_ref = db.collection("faculty").document(faculty_id)
    doc_snap = doc_ref.get()
    if not doc_snap.exists:
        raise HTTPException(status_code=404, detail="Faculty member not found.")
    if not belongs_to_dept(doc_snap.to_dict(), dept):
        raise HTTPException(status_code=403, detail="Cannot manage roles for faculty outside your department.")
    try:
        existing_auth = firebase_auth.get_user(faculty_id)
        existing_claims = existing_auth.custom_claims or {}
    except firebase_auth.UserNotFoundError:
        raise HTTPException(
            status_code=409,
            detail="This faculty member's account has not been activated yet. Set their email and password in Login Credentials below to activate it before assigning roles.",
        )
    if existing_claims.get("isSuperAdmin") or existing_claims.get("role") == "super_admin":
        raise HTTPException(status_code=403, detail="Cannot modify a Super Admin account.")
    if existing_claims.get("department") and effective_dept(existing_claims.get("department")) != effective_dept(dept):
        raise HTTPException(status_code=403, detail="Cannot manage roles for faculty outside your department.")
    is_admin, is_faculty = _resolve_flags(update)

    if not is_admin and not is_faculty:
        raise HTTPException(status_code=400, detail="Select at least one role ('admin' or 'faculty').")

    # Validate coordinator flag (Program Chair requires Faculty and cannot be combined with Dean)
    if update.isCoordinator and is_admin:
        raise HTTPException(
            status_code=400,
            detail="Program Chair access cannot be combined with Dean role."
        )
    if update.isCoordinator and not is_faculty:
        raise HTTPException(
            status_code=400,
            detail="Program Chair flag can only be set for faculty role."
        )

    # Validate coordinator program
    if update.isCoordinator and not update.coordinatorProgram:
        raise HTTPException(
            status_code=400,
            detail="Program Chair program must be specified when granting Program Chair access"
        )

    # Keep primary `role` claim as "admin" when Dean is enabled so all existing
    # backend `user.get("role") == "admin"` checks continue to work seamlessly.
    primary_role = "admin" if is_admin else "faculty"

    try:
        # Build custom claims (always preserve department isolation)
        claims = {
            "role": primary_role,
            "isAdmin": is_admin,
            "isFaculty": is_faculty,
            "department": dept,
        }
        if update.isCoordinator:
            claims["isCoordinator"] = True
            claims["coordinatorProgram"] = update.coordinatorProgram

        # Set custom claims in Firebase Auth
        firebase_auth.set_custom_user_claims(faculty_id, claims)

        # Also update the Firestore document so it reflects in the UI lists
        if doc_snap.exists:
            doc_ref.update({
                "role": primary_role,
                "isAdmin": is_admin,
                "isFaculty": is_faculty,
                "isCoordinator": update.isCoordinator,
                "coordinatorProgram": update.coordinatorProgram if update.isCoordinator else None,
                "department": dept,
                "Department": dept,
            })
            refresh_faculty_cache()

        def _lbl(a, f, c, p):
            r = ["Dean"] if a else []
            if f: r.append("Faculty")
            if c: r.append(f"{p} Program Chair")
            return " + ".join(r) or "—"
        _od = doc_snap.to_dict() or {}
        _before = _lbl(_od.get("isAdmin"), _od.get("isFaculty", True), _od.get("isCoordinator"), _od.get("coordinatorProgram"))
        _after = _lbl(is_admin, is_faculty, update.isCoordinator, update.coordinatorProgram)
        if _before != _after:
            log_activity("ROLE_CHANGED", admin_user, "roles", _od.get("name", faculty_id), dept,
                         changes=[{"field": "role", "label": "Role", "from": _before, "to": _after}],
                         program=update.coordinatorProgram if update.isCoordinator else _od.get("coordinatorProgram"),
                         target_uid=faculty_id, entity_type="faculty", entity_id=faculty_id)

        role_labels = []
        if is_admin:
            role_labels.append("Dean")
        if is_faculty:
            role_labels.append("Faculty")
        label_str = " + ".join(role_labels)

        return {
            "success": True,
            "message": f"Role '{label_str}' set successfully" +
                      (f" with Program Chair access for {update.coordinatorProgram}" if update.isCoordinator else ""),
            "role": primary_role,
            "isAdmin": is_admin,
            "isFaculty": is_faculty,
            "isCoordinator": update.isCoordinator,
            "coordinatorProgram": update.coordinatorProgram if update.isCoordinator else None
        }
    except HTTPException:
        raise
    except firebase_auth.UserNotFoundError:
        raise HTTPException(
            status_code=409,
            detail="This faculty member's account has not been activated yet. Set their email and password in Login Credentials below to activate it before assigning roles.",
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to set role: {str(e)}")


@router.get("/{faculty_id}")
async def get_faculty_role(faculty_id: str, admin_user=Depends(admin_only)):
    """
    Get the current role and coordinator status for a faculty member.
    Only admins can call this endpoint.
    """
    dept = user_dept(admin_user)
    doc_snap = db.collection("faculty").document(faculty_id).get()
    if not doc_snap.exists:
        raise HTTPException(status_code=404, detail="Faculty member not found")
    if not belongs_to_dept(doc_snap.to_dict(), dept):
        raise HTTPException(status_code=403, detail="Cannot view roles for faculty outside your department.")
    try:
        user = firebase_auth.get_user(faculty_id)
        claims = user.custom_claims or {}
        if claims.get("department") and effective_dept(claims.get("department")) != effective_dept(dept):
            raise HTTPException(status_code=403, detail="Cannot view roles for faculty outside your department.")
        role_claim = claims.get("role")
        is_admin = bool(claims.get("isAdmin")) or role_claim == "admin"
        # Default existing faculty-only accounts to isFaculty=True; explicit isFaculty claim overrides
        is_faculty = bool(claims["isFaculty"]) if "isFaculty" in claims else (role_claim == "faculty")

        return {
            "uid": faculty_id,
            "email": user.email,
            "accountActivated": True,
            "role": role_claim,
            "isAdmin": is_admin,
            "isFaculty": is_faculty,
            "isCoordinator": claims.get("isCoordinator", False),
            "coordinatorProgram": claims.get("coordinatorProgram")
        }
    except HTTPException:
        raise
    except firebase_auth.UserNotFoundError:
        doc_data = doc_snap.to_dict() or {}
        return {
            "uid": faculty_id,
            "email": doc_data.get("email"),
            "accountActivated": False,
            "role": None,
            "isAdmin": False,
            "isFaculty": True,
            "isCoordinator": False,
            "coordinatorProgram": None,
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get role: {str(e)}")
