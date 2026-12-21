from fastapi import Header, HTTPException
from firebase_admin import auth
from app.core.departments import effective_dept


async def verify_token(authorization: str = Header(...)):
    """Validate any logged-in user and attach normalised department (default CCS)."""
    try:
        token = authorization.replace("Bearer ", "")
        decoded = auth.verify_id_token(token, clock_skew_seconds=60)
        decoded["department"] = effective_dept(decoded.get("department"))
        return decoded
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired token.")

async def admin_only(authorization: str = Header(...)):
    """Only users with role='admin' (Dean) or super_admin custom claim can pass."""
    user = await verify_token(authorization)
    if user.get("role") not in ("admin", "super_admin") and not user.get("isSuperAdmin"):
        raise HTTPException(status_code=403, detail="Dean access required.")
    return user


async def super_admin_only(authorization: str = Header(...)):
    """Only System Administrators (above Deans) can pass."""
    user = await verify_token(authorization)
    if user.get("role") != "super_admin" and not user.get("isSuperAdmin"):
        raise HTTPException(status_code=403, detail="Super Admin access required.")
    return user


async def any_authenticated(authorization: str = Header(...)):
    """Any authenticated user (admin or faculty)."""
    return await verify_token(authorization)
