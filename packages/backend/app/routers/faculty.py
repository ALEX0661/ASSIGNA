from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from firebase_admin import auth as firebase_auth
from app.core.auth import admin_only, any_authenticated
from app.core.firebase import db, refresh_faculty_cache, get_faculty as get_faculty_cache
from app.core.globals import get_schedule_dict
from app.core.unit_balancing import ( 
    compute_effective_max_units,
    build_faculty_load_map,
)
from app.models.faculty import Faculty, FacultyUpdate
from app.core.audit import log_activity, diff_fields, diff_specializations
from app.core.departments import DEFAULT_DEPARTMENT, belongs_to_dept, doc_dept, effective_dept, user_dept
import pandas as pd
import io
import re
import base64
import logging
import base64

logger = logging.getLogger("faculty")

FACULTY_AUDIT_LABELS = {
    "name": "Name", "email": "Email", "status": "Employment status",
    "AcademicRank": "Academic rank", "Educational_attainment": "Educational attainment",
    "Department": "Department", "SexAtBirth": "Sex", "max_units": "Max units",
    "archived": "Archived", "coordinatorProgram": "Program",
}
PREF_AUDIT_LABELS = {
    "preferredDays": "Preferred days", "preferredTimeStart": "Preferred start",
    "preferredTimeEnd": "Preferred end", "preferredDayTimes": "Per-day times",
}


def audit_faculty_changes(user, dept, faculty_id, old, new):
    """Shared by the Dean/self and Program Chair edit endpoints."""
    changes = diff_fields(old, new, FACULTY_AUDIT_LABELS)
    if "specializations" in new:
        changes += diff_specializations(old.get("specializations"), new.get("specializations"))
    if "deloading" in new:
        def _d(x): return "; ".join(f"{i.get('label')} {i.get('units')}u" for i in (x or []))
        if _d(old.get("deloading")) != _d(new.get("deloading")):
            changes.append({"field": "deloading", "label": "Deloading", "from": _d(old.get("deloading")) or "—", "to": _d(new.get("deloading")) or "—"})
    changes += diff_fields(old, new, PREF_AUDIT_LABELS)
    name = new.get("name") or old.get("name") or faculty_id
    caller = user.get("uid") or user.get("user_id")
    cats = {c["field"] for c in changes}
    only_specs = cats and cats <= {"specialization", "rating", "priority"}
    action = "FACULTY_SPECIALIZATIONS_UPDATED" if only_specs else "FACULTY_PROFILE_UPDATED"
    log_activity(action, user, "faculty", name, dept,
                 (" (self-edit)" if caller == faculty_id else ""),
                 changes=changes, target_uid=faculty_id, entity_type="faculty", entity_id=faculty_id)


router = APIRouter()

def _require_admin_or_coordinator(user: dict):
    if user.get("role") == "admin":
        return
    if user.get("coordinatorProgram"):
        return
    raise HTTPException(403, "Dean or Program Chair access required.")

def _guard_department(user: dict, new_dept, existing_dept=None, home_dept: str = DEFAULT_DEPARTMENT):
    """Only the Dean may move faculty into/out of another department.

    Blank Department == home department, so blank -> `home_dept` (what the edit
    form sends for legacy records) is NOT a change and must pass.
    """
    if user.get("role") == "admin":
        return
    if effective_dept(new_dept, default=home_dept) == effective_dept(existing_dept, default=home_dept):
        return
    raise HTTPException(403, "Only the Dean can assign faculty to another department.")


def _default_password(name: str) -> str:
    last_name = name.strip().split()[-1] if name.strip() else "Faculty"
    return f"{last_name}GC2026"



# Words that indicate a cell is still a template placeholder, not real data.
_PLACEHOLDER_TOKENS = frozenset({
    "last name", "lastname", "last_name",
    "first name", "firstname", "first_name", "firs name",
    "faculty name", "name", "surname", "given name",
    "faculty", "professor", "instructor",
})

def _is_placeholder(value: str) -> bool:
    """Return True if the value looks like unfilled template text."""
    cleaned = value.strip().lower()
    return not cleaned or cleaned == "nan" or cleaned in _PLACEHOLDER_TOKENS


def _parse_faculty_matrix(contents: bytes, sheet_names: list) -> list:
    import math
    faculty_map = {}

    def _is_name_cell(val) -> bool:
        """True if the cell looks like a real faculty name (not NaN, not a placeholder)."""
        s = str(val).strip().upper()
        return (
            bool(s)
            and s != "NAN"
            and "COURSE" not in s
            and "INSTRUCTION" not in s
            and "LAST NAME" not in s
            and "FIRST NAME" not in s
            and "TITLE" not in s
            and "DESC" not in s
        )

    for sheet_name in sheet_names:
        status = "part-time" if "part" in sheet_name.lower() else "full-time"

        try:
            df_raw = pd.read_excel(io.BytesIO(contents), sheet_name=sheet_name, header=None)
        except Exception:
            continue

        if df_raw.shape[0] < 2 or df_raw.shape[1] < 3:
            continue

        # ── 1. Dynamically find column indices (Protected Search) ───────────────
        header_row_idx = None
        code_col_idx   = 0
        title_col_idx  = 1
        
        for i in range(min(15, len(df_raw))):
            row_strs = [str(x).strip().upper() for x in df_raw.iloc[i]]
            found_code = False
            for col_i, val in enumerate(row_strs):
                
                # Protect against placeholders hijacking the column index
                is_placeholder = "LAST" in val or "FIRST" in val or "FACULTY" in val
                
                if "CODE" in val and not is_placeholder:
                    header_row_idx = i
                    code_col_idx = col_i
                    found_code = True
                    
                elif ("TITLE" in val or "DESC" in val or "NAME" in val) and not is_placeholder:
                    title_col_idx = col_i
            
            if found_code:
                break

        if header_row_idx is None:
            continue
            
        # Faculty names start after the code and title columns
        faculty_start_idx = max(code_col_idx, title_col_idx) + 1

        # ── 2. Detect layout ──────────────────────────────────────────────────
        layout_a = (
            header_row_idx > 0
            and df_raw.shape[1] > faculty_start_idx
            and _is_name_cell(df_raw.iloc[header_row_idx - 1, faculty_start_idx])
        )

        if layout_a:
            last_names_series  = df_raw.iloc[header_row_idx - 1]
            first_names_series = df_raw.iloc[header_row_idx]
            course_start       = header_row_idx + 1
        else:
            last_names_series = df_raw.iloc[header_row_idx]
            if header_row_idx + 1 < len(df_raw):
                next_b = str(df_raw.iloc[header_row_idx + 1, title_col_idx]).strip().upper()
                has_faculty_label = ("FACULTY" in next_b or "FULL" in next_b or "PART" in next_b)
            else:
                has_faculty_label = False

            if has_faculty_label:
                first_names_series = df_raw.iloc[header_row_idx + 1]
                course_start       = header_row_idx + 2
            else:
                first_names_series = None
                course_start       = header_row_idx + 1

        # ── 3. Parse Faculty and Ratings ──────────────────────────────────────
        for col_idx in range(faculty_start_idx, df_raw.shape[1]):
            raw_last = re.sub(r"\.\d+$", "", str(last_names_series.iloc[col_idx])).rstrip(",").strip().upper()

            if _is_placeholder(raw_last) or raw_last == "NAN":
                continue

            if first_names_series is not None:
                raw_first = str(first_names_series.iloc[col_idx]).strip().upper()
                if _is_placeholder(raw_first) or raw_first == "NAN":
                    continue
                full_name = f"{raw_last}, {raw_first}"
            else:
                full_name = raw_last

            if full_name not in faculty_map:
                faculty_map[full_name] = {
                    "name":            full_name,
                    "status":          status,
                    "specializations": [],
                }

            for row_idx in range(course_start, len(df_raw)):
                raw_code    = df_raw.iloc[row_idx, code_col_idx]
                course_code = str(raw_code).strip() if pd.notna(raw_code) else ""
                if not course_code or course_code.lower() == "nan":
                    continue

                raw_title    = df_raw.iloc[row_idx, title_col_idx] if df_raw.shape[1] > title_col_idx else None
                course_title = str(raw_title).strip() if pd.notna(raw_title) and str(raw_title).strip().lower() != "nan" else ""

                try:
                    cell_val = df_raw.iloc[row_idx, col_idx]
                    if pd.isna(cell_val):
                        continue
                    rating = int(float(cell_val))
                except (ValueError, TypeError):
                    continue

                if rating < 1 or rating > 5:
                    continue

                spec_entry = {"courseCode": course_code, "rating": rating}
                if course_title:
                    spec_entry["courseTitle"] = course_title
                    spec_entry["title"] = course_title

                faculty_map[full_name]["specializations"].append(spec_entry)

    return list(faculty_map.values())


@router.get("/")
def get_all_faculty(include_archived: bool = False, user=Depends(any_authenticated)):
    role = user.get("role")
    dept = user_dept(user)

    if role == "admin":
        result = list(get_faculty_cache(dept))  # served from in-memory cache (0 reads)
        if not include_archived:
            result = [f for f in result if not f.get("archived", False)]
        return result

    uid = user.get("uid") or user.get("user_id")
    doc = db.collection("faculty").document(uid).get()
    if doc.exists:
        return [{**doc.to_dict(), "id": doc.id}]

    email = user.get("email", "")
    docs  = db.collection("faculty").where("email", "==", email).limit(1).stream()
    return [{**d.to_dict(), "id": d.id} for d in docs]


@router.get("/me")
def get_my_profile(user=Depends(any_authenticated)):
    uid = (user.get("uid") or user.get("user_id") or "").strip()
    email = (user.get("email") or "").strip()
    email_lower = email.lower()

    # 1. Fast path: check in-memory faculty cache (0 Firestore reads)
    cached = get_faculty_cache()
    if uid:
        for f in cached:
            if f.get("id") == uid:
                return f
    if email_lower:
        for f in cached:
            if (f.get("email") or "").strip().lower() == email_lower:
                return f

    # 2. Direct Firestore lookup in case cache is stale (e.g. newly migrated/created doc)
    if uid:
        doc = db.collection("faculty").document(uid).get()
        if doc.exists:
            refresh_faculty_cache()
            return {**doc.to_dict(), "id": doc.id}

    if email:
        docs = list(db.collection("faculty").where("email", "==", email).limit(1).stream())
        if not docs and email_lower != email:
            docs = list(db.collection("faculty").where("email", "==", email_lower).limit(1).stream())
        if docs:
            refresh_faculty_cache()
            return {**docs[0].to_dict(), "id": docs[0].id}

    raise HTTPException(404, "Faculty profile not found for your account")


@router.get("/{faculty_id}")
def get_faculty(faculty_id: str, user=Depends(any_authenticated)):
    doc = db.collection("faculty").document(faculty_id).get()
    if not doc.exists:
        raise HTTPException(404, "Faculty not found")
    data = doc.to_dict() or {}
    if not belongs_to_dept(data, user_dept(user)):
        raise HTTPException(403, "Faculty belongs to another department.")
    return {**data, "id": doc.id}


@router.post("/add")
def add_faculty(data: dict, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    dept = user_dept(user)
    _guard_department(user, data.get("Department") or dept, dept)
    email = data.get("email", "").strip()
    name  = data.get("name",  "").strip()

    # Check for duplicate names within this department (0 reads)
    norm_name = re.sub(r"[^A-Z0-9]", "", name.upper())
    for d_dict in get_faculty_cache(dept):
        n = (d_dict.get("name") or "").strip().upper()
        if re.sub(r"[^A-Z0-9]", "", n) == norm_name:
            raise HTTPException(400, f"A faculty member with the name '{name}' already exists.")

    temp_password = data.get("initial_password", "").strip() or _default_password(name)

    if email:
        try:
            auth_user = firebase_auth.create_user(
                email=email,
                password=temp_password,
                display_name=name,
            )
            uid = auth_user.uid
        except firebase_auth.EmailAlreadyExistsError:
            raise HTTPException(400, f"A Firebase Auth account already exists for {email}.")
        except Exception as exc:
            raise HTTPException(400, f"Could not create auth user: {exc}")

        try:
            firebase_auth.set_custom_user_claims(uid, {"role": "faculty", "isFaculty": True, "department": dept})
        except Exception as exc:
            firebase_auth.delete_user(uid)
            raise HTTPException(500, f"Could not set role claim: {exc}")
    else:
        uid = db.collection("faculty").document().id

    status      = data.get("status", "full-time")
    initial_max = compute_effective_max_units(status, 0, department=dept)

    faculty_data = {k: v for k, v in data.items() if k != "initial_password"}
    faculty_data["max_units"] = initial_max
    faculty_data["department"] = dept
    if not (faculty_data.get("Department") or "").strip():
        faculty_data["Department"] = dept
    faculty_data.setdefault("archived", False)

    db.collection("faculty").document(uid).set(faculty_data)
    log_activity("FACULTY_CREATED", user, "faculty", name, dept,
                 f"Added {name} ({status}){' with login account' if email else ''}",
                 target_uid=uid, entity_type="faculty", entity_id=uid)
    refresh_faculty_cache()

    return {
        "id":            uid,
        "message":       "Faculty added" + (" and Firebase Auth account created." if email else "."),
        "temp_password": temp_password if email else None,
        "auth_created":  bool(email),
        "note":          "The faculty member must log out and back in if they already have a session.",
        "max_units":     initial_max,
    }


@router.put("/update/{faculty_id}")
def update_faculty(faculty_id: str, data: FacultyUpdate, user=Depends(any_authenticated)):
    role       = user.get("role")
    caller_uid = user.get("uid") or user.get("user_id")
    is_coordinator = bool(user.get("coordinatorProgram"))

    if role != "admin" and not is_coordinator and caller_uid != faculty_id:
        raise HTTPException(403, "You can only update your own profile.")
    # -------------------------------

    dept = user_dept(user)
    doc_ref = db.collection("faculty").document(faculty_id)
    doc     = doc_ref.get()
    if not doc.exists:
        raise HTTPException(404, "Faculty not found")
    existing_doc_data = doc.to_dict() or {}
    if not belongs_to_dept(existing_doc_data, dept):
        raise HTTPException(403, "Faculty belongs to another department.")

    update_data = data.dict(exclude_unset=True)
    if "photoDataUrl" in update_data:
        raw_photo = update_data["photoDataUrl"]
        if raw_photo is not None:
            if not isinstance(raw_photo, str):
                raise HTTPException(400, "photoDataUrl must be a string or null")
            if raw_photo and not raw_photo.startswith("data:image/"):
                raise HTTPException(400, "Invalid profile image format")
            if len(raw_photo) > 120_000:
                raise HTTPException(400, "Profile photo is too large (max ~90 KB)")
            if raw_photo == "":
                update_data["photoDataUrl"] = None
    print("DEBUG update_faculty incoming update_data:", update_data)

    if "Department" in update_data:
        _guard_department(user, update_data["Department"], existing_doc_data.get("Department"), home_dept=dept)

    

    if "firstName" in update_data or "lastName" in update_data:
        existing   = doc.to_dict() or {}
        first_name = update_data.get("firstName", existing.get("firstName", "")).strip().upper()
        last_name  = update_data.get("lastName",  existing.get("lastName",  "")).strip().upper()
        if first_name and last_name:
            update_data["name"] = f"{last_name}, {first_name}"
        elif last_name:
            update_data["name"] = last_name
        elif first_name:
            update_data["name"] = first_name

    if "status" in update_data:
        existing   = existing_doc_data
        new_status = update_data["status"]
        load_map     = build_faculty_load_map(get_schedule_dict(dept))
        course_count = load_map.get(existing.get("name", ""), {}).get("course_count", 0)
        update_data["max_units"] = compute_effective_max_units(new_status, course_count, department=dept)

    doc_ref.update(update_data)
    audit_faculty_changes(user, dept, faculty_id, existing_doc_data, update_data)

    if "name" in update_data:
        try:
            firebase_auth.update_user(faculty_id, display_name=update_data["name"])
        except Exception:
            pass

    if "email" in update_data:
        try:
            firebase_auth.update_user(faculty_id, email=update_data["email"])
        except Exception:
            pass

    refresh_faculty_cache()
    return {"updated": faculty_id}


@router.delete("/delete/{faculty_id}")
def delete_faculty(faculty_id: str, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    dept = user_dept(user)
    doc_ref = db.collection("faculty").document(faculty_id)
    doc = doc_ref.get()
    if not doc.exists:
        raise HTTPException(404, "Faculty not found")
    if not belongs_to_dept(doc.to_dict() or {}, dept):
        raise HTTPException(403, "Faculty belongs to another department.")

    doc_ref.delete()
    log_activity("FACULTY_DELETED", user, "faculty", (doc.to_dict() or {}).get("name", faculty_id), dept,
                 "Faculty record and login account removed", target_uid=faculty_id, entity_type="faculty", entity_id=faculty_id)

    try:
        firebase_auth.delete_user(faculty_id)
    except firebase_auth.UserNotFoundError:
        pass
    except Exception as exc:
        refresh_faculty_cache()
        return {
            "deleted": faculty_id,
            "warning": f"Firestore record deleted but Auth user removal failed: {exc}",
        }

    refresh_faculty_cache()
    return {"deleted": faculty_id}


@router.put("/preferences/{faculty_id}")
def update_preferences(faculty_id: str, data: dict, user=Depends(any_authenticated)):
    role       = user.get("role")
    caller_uid = user.get("uid") or user.get("user_id")
    is_coordinator = bool(user.get("coordinatorProgram"))
    dept = user_dept(user)

    if role != "admin" and not is_coordinator and caller_uid != faculty_id:
        raise HTTPException(403, "You can only update your own preferences.")

    doc_ref = db.collection("faculty").document(faculty_id)
    doc = doc_ref.get()
    if not doc.exists:
        raise HTTPException(404, "Faculty not found")
    if not belongs_to_dept(doc.to_dict() or {}, dept):
        raise HTTPException(403, "Faculty belongs to another department.")

    allowed     = {"preferredDays", "preferredTimeStart", "preferredTimeEnd", "preferredDayTimes"}
    update_data = {k: v for k, v in data.items() if k in allowed}
    if not update_data:
        raise HTTPException(400, "No valid preference fields provided")

    # Validate preference bounds
    if "preferredDays" in update_data and not isinstance(update_data["preferredDays"], list):
        raise HTTPException(400, "preferredDays must be a list of day names")
    if "preferredTimeStart" in update_data and "preferredTimeEnd" in update_data:
        try:
            if float(update_data["preferredTimeEnd"]) <= float(update_data["preferredTimeStart"]):
                raise HTTPException(400, "preferredTimeEnd must be after preferredTimeStart")
        except (TypeError, ValueError):
            raise HTTPException(400, "preferredTimeStart and preferredTimeEnd must be numbers")
    if "preferredDayTimes" in update_data and update_data["preferredDayTimes"] is not None:
        if not isinstance(update_data["preferredDayTimes"], dict):
            raise HTTPException(400, "preferredDayTimes must be an object mapping day names to {start, end}")

    _old_prefs = doc.to_dict() or {}
    db.collection("faculty").document(faculty_id).update(update_data)
    _caller = user.get("uid") or user.get("user_id")
    log_activity("FACULTY_PREFERENCES_UPDATED", user, "faculty", _old_prefs.get("name", faculty_id), dept,
                 " (self-edit)" if _caller == faculty_id else "",
                 changes=diff_fields(_old_prefs, update_data, PREF_AUDIT_LABELS),
                 target_uid=faculty_id, entity_type="faculty", entity_id=faculty_id)
    refresh_faculty_cache()
    return {"updated": faculty_id}


@router.post("/assign")
def assign_faculty(data: dict, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    dept = user_dept(user)
    sched = get_schedule_dict(dept)
    faculty_name = data.get("faculty_name")
    faculty_id   = data.get("faculty_id")

    old_faculties = set()
    prog = None
    for event in sched.values():
        if (event.get("courseCode") == data.get("courseCode")
                and event.get("block")    == data.get("block")
                and event.get("session")  == data.get("session")):
            if event.get("faculty"):
                old_faculties.add(event.get("faculty"))
            prog = prog or event.get("program")
            event["faculty"]             = faculty_name
            event["facultyAutoAssigned"] = False
            event["assignmentScore"]     = None

    _recalculate_units(faculty_name, faculty_id, department=dept)
    prev = ", ".join(sorted(old_faculties)) or "Unassigned"
    if prev != (faculty_name or "Unassigned"):
        label = f"{data.get('courseCode', '')} {data.get('session', '')} ({data.get('block', '')})".strip()
        log_activity(
            "FACULTY_ASSIGNED", user, "schedules", label or (faculty_name or ""), dept,
            changes=[{"field": "faculty", "label": "Assigned faculty", "from": prev, "to": faculty_name or "Unassigned"}],
            program=prog, target_uid=faculty_id, entity_type="schedule",
        )
    return {"assigned": faculty_name}


def _recalculate_units(faculty_name: str, faculty_id: str, department: str = DEFAULT_DEPARTMENT):
    load_map = build_faculty_load_map(get_schedule_dict(department))
    load     = load_map.get(faculty_name, {"assigned_units": 0, "course_count": 0})

    assigned_units = load["assigned_units"]
    course_count   = load["course_count"]

    try:
        doc    = db.collection("faculty").document(faculty_id).get()
        doc_d  = doc.to_dict() if doc.exists else {}
        if doc.exists and not belongs_to_dept(doc_d, department):
            return
        status = doc_d.get("status", "full-time") if doc.exists else "full-time"
    except Exception:
        status = "full-time"

    effective_max = compute_effective_max_units(status, course_count, department=department)

    try:
        db.collection("faculty").document(faculty_id).update({
            "units":     assigned_units,
            "max_units": effective_max,
        })
    except Exception:
        pass


@router.post("/link-auth")
def link_existing_auth_user(data: dict, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    dept       = user_dept(user)
    uid        = data.get("uid",        "").strip()
    old_doc_id = data.get("old_doc_id", "").strip()

    if not uid:
        raise HTTPException(400, "uid is required")

    try:
        auth_user = firebase_auth.get_user(uid)
    except firebase_auth.UserNotFoundError:
        raise HTTPException(404, f"No Firebase Auth user found with UID {uid}")

    existing_claims = auth_user.custom_claims or {}
    if existing_claims.get("isSuperAdmin") or existing_claims.get("role") == "super_admin":
        raise HTTPException(403, "Cannot link a Super Admin account.")
    if existing_claims.get("department") and effective_dept(existing_claims.get("department")) != effective_dept(dept):
        raise HTTPException(403, "Auth account belongs to another department.")

    if old_doc_id and old_doc_id != uid:
        old_ref = db.collection("faculty").document(old_doc_id)
        old_doc = old_ref.get()
        if old_doc.exists:
            old_data = old_doc.to_dict() or {}
            if not belongs_to_dept(old_data, dept):
                raise HTTPException(403, "Faculty belongs to another department.")
            firebase_auth.set_custom_user_claims(uid, {"role": "faculty", "isFaculty": True, "department": dept})
            old_data["department"] = dept
            if not (old_data.get("Department") or "").strip():
                old_data["Department"] = dept
            db.collection("faculty").document(uid).set(old_data)
            old_ref.delete()
        else:
            firebase_auth.set_custom_user_claims(uid, {"role": "faculty", "isFaculty": True, "department": dept})
            db.collection("faculty").document(uid).set({
                "name":  auth_user.display_name or "",
                "email": auth_user.email or "",
                "department": dept,
                "Department": dept,
                "archived": False,
            })
    elif not old_doc_id:
        firebase_auth.set_custom_user_claims(uid, {"role": "faculty", "isFaculty": True, "department": dept})
        existing = db.collection("faculty").document(uid).get()
        if not existing.exists:
            db.collection("faculty").document(uid).set({
                "name":  auth_user.display_name or "",
                "email": auth_user.email or "",
                "department": dept,
                "Department": dept,
                "archived": False,
            })
    else:
        existing = db.collection("faculty").document(uid).get()
        if existing.exists and not belongs_to_dept(existing.to_dict() or {}, dept):
            raise HTTPException(403, "Faculty belongs to another department.")
        firebase_auth.set_custom_user_claims(uid, {"role": "faculty", "isFaculty": True, "department": dept})

    refresh_faculty_cache()
    return {
        "linked": uid,
        "note":   "Role claim set. The user must log out and back in for the new role to take effect.",
    }


@router.post("/upload")
async def upload_faculty_excel(file: UploadFile = File(...), user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xls")):
        raise HTTPException(400, "Please upload an .xlsx or .xls file.")

    # Guard against pointer issues reading stream content
    await file.seek(0)
    contents = await file.read()

    try:
        xl     = pd.ExcelFile(io.BytesIO(contents))
        sheets = xl.sheet_names
    except Exception:
        raise HTTPException(400, "Invalid Excel file or corrupted data.")

    return {
        "sheets":   sheets,
        "fileData": base64.b64encode(contents).decode("utf-8"),
    }


@router.post("/upload/extract")
def extract_faculty_sheet(data: dict, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    file_data   = data.get("fileData")
    sheet_names = data.get("sheetNames")

    if not file_data or not sheet_names:
        raise HTTPException(400, "Missing fileData or sheetNames.")

    try:
        contents = base64.b64decode(file_data)

        if sheet_names == ["all"]:
            xl          = pd.ExcelFile(io.BytesIO(contents))
            sheet_names = xl.sheet_names

        faculty = _parse_faculty_matrix(contents, sheet_names)
        
        # Match against existing Course List
        from app.core.firebase import get_courses
        existing_courses = get_courses(user_dept(user))
        title_to_code = {c.get("title", "").strip().lower(): c.get("courseCode") for c in existing_courses if c.get("title")}
        
        for f in faculty:
            valid_specs = []
            # Deduplicate by courseCode just in case multiple titles map to same code
            seen_codes = set()
            for spec in f.get("specializations", []):
                spec_title = spec.get("title") or spec.get("courseTitle", "")
                match_title = spec_title.strip().lower() if spec_title else ""
                
                if match_title and match_title in title_to_code:
                    matched_code = title_to_code[match_title]
                    if matched_code not in seen_codes:
                        spec["courseCode"] = matched_code
                        spec["isUnmatched"] = False
                        valid_specs.append(spec)
                        seen_codes.add(matched_code)
                else:
                    # Unmatched! Keep it, but flag it
                    raw_code = spec.get("courseCode")
                    if raw_code and raw_code not in seen_codes:
                        spec["isUnmatched"] = True
                        valid_specs.append(spec)
                        seen_codes.add(raw_code)
            f["specializations"] = valid_specs
            
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, f"Failed to extract faculty data: {exc}")

    return {"preview": faculty, "count": len(faculty)}


@router.post("/upload/commit")
def commit_faculty_upload(data: dict, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    faculty_list = data.get("faculty", [])
    if not faculty_list:
        raise HTTPException(400, "No faculty records provided.")

    saved  = 0
    failed = []

    # Per-record outcome, so the frontend can tell the user exactly what
    # happened to each row: a brand-new record, an update to an existing
    # one, or a no-op because the imported data was identical already.
    created_names   = []
    updated_names   = []
    unchanged_names = []

    # Fields we actually write below — comparison is limited to these so an
    # "unchanged" verdict reflects only what this import controls, not the
    # whole faculty document (units, overrides, etc. are managed elsewhere).
    COMPARE_KEYS = [
        "name", "status", "specializations",
        "email", "SexAtBirth", "AcademicRank", "Department", "Educational_attainment",
    ]

    def _normalize(v):
        # Firestore round-trips ints/floats and dict key order in ways that
        # can make an otherwise-identical value compare unequal; normalize
        # just enough to avoid false "updated" verdicts.
        if isinstance(v, list):
            return [_normalize(x) for x in v]
        if isinstance(v, dict):
            return {k: _normalize(v[k]) for k in sorted(v)}
        return v

    dept = user_dept(user)
    # Pre-fetch existing faculty in this department to prevent duplicates by name
    existing_faculty = {}
    for d_dict in get_faculty_cache(dept):
        n = (d_dict.get("name") or "").strip().upper()
        norm_n = re.sub(r"[^A-Z0-9]", "", n)
        if norm_n:
            existing_faculty[norm_n] = d_dict["id"]

    batch = db.batch()

    for f in faculty_list:
        name   = (f.get("name") or "").strip()
        status = f.get("status", "full-time")

        if not name:
            failed.append({"faculty": f, "reason": "Missing name"})
            continue

        norm_name = re.sub(r"[^A-Z0-9]", "", name.upper())
        if norm_name in existing_faculty:
            doc_id = existing_faculty[norm_name]
        else:
            from app.core.departments import scoped_doc_id
            base_id = re.sub(r"[^A-Z0-9]", "_", name.upper())[:100]
            doc_id = scoped_doc_id(base_id, dept)
            existing_faculty[norm_name] = doc_id

        ref = db.collection("faculty").document(doc_id)

        # Base fields
        update_data = {
            "name":               name,
            "status":             status,
            "specializations":    f.get("specializations", []),
            "archived":           False,
            "department":         dept,
            "Department":         f.get("Department") or dept,
        }

        # Only override initial_max if it's not present (preserve existing overrides)
        doc = ref.get()
        is_new = not doc.exists
        existing_data = doc.to_dict() if doc.exists else {}

        # Coordinators may not use the Excel import to move faculty across departments.
        if f.get("Department") and user.get("role") != "admin":
            if effective_dept(f.get("Department"), dept) != effective_dept(existing_data.get("Department"), dept):
                failed.append({"faculty": f, "reason": "Only the Dean can assign faculty to another department."})
                continue

        if is_new:
            update_data["units"] = 0.0
            update_data["initial_max_units"] = compute_effective_max_units(status, 0, department=dept)
            update_data["max_units_override"] = 0.0

        # Merge basic info fields only if they are provided in the import
        if f.get("email"): update_data["email"] = f.get("email")
        if f.get("SexAtBirth"): update_data["SexAtBirth"] = f.get("SexAtBirth")
        if f.get("AcademicRank"): update_data["AcademicRank"] = f.get("AcademicRank")
        if f.get("Department"): update_data["Department"] = f.get("Department")
        if f.get("Educational_attainment"): update_data["Educational_attainment"] = f.get("Educational_attainment")

        if is_new:
            created_names.append(name)
        else:
            changed = any(
                _normalize(update_data.get(k, existing_data.get(k))) != _normalize(existing_data.get(k))
                for k in COMPARE_KEYS
                if k in update_data
            )
            if changed:
                updated_names.append(name)
            else:
                unchanged_names.append(name)

        batch.set(ref, update_data, merge=True)
        saved += 1

    try:
        batch.commit()
    except Exception as exc:
        logger.exception("Faculty batch commit failed")
        raise HTTPException(500, f"Database error during commit: {exc}")

    if saved:
        _lines = []
        if created_names: _lines.append(f"created {len(created_names)}: " + ", ".join(created_names[:10]))
        if updated_names: _lines.append(f"updated {len(updated_names)} (specializations/profile): " + ", ".join(updated_names[:10]))
        if unchanged_names: _lines.append(f"unchanged {len(unchanged_names)}")
        log_activity("FACULTY_IMPORTED", user, "faculty", "Excel import", dept, "; ".join(_lines), entity_type="faculty")
    refresh_faculty_cache()
    return {
        "committed": saved,
        "failed":    failed,
        "total":     len(faculty_list),
        "created":   len(created_names),
        "updated":   len(updated_names),
        "unchanged": len(unchanged_names),
        "created_names":   created_names,
        "updated_names":   updated_names,
        "unchanged_names": unchanged_names,
    }


@router.put("/credentials/{faculty_id}")
def update_faculty_credentials(faculty_id: str, data: dict, user=Depends(any_authenticated)):
    _require_admin_or_coordinator(user)
    email    = (data.get("email")    or "").strip()
    password = (data.get("password") or "").strip()

    if not email and not password:
        raise HTTPException(400, "Provide at least an email or a new password.")
    if password and len(password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters.")

    dept = user_dept(user)
    doc_ref = db.collection("faculty").document(faculty_id)
    doc     = doc_ref.get()
    if not doc.exists:
        raise HTTPException(404, "Faculty record not found.")

    faculty_data = doc.to_dict() or {}
    if not belongs_to_dept(faculty_data, dept):
        raise HTTPException(403, "Faculty belongs to another department.")

    try:
        firebase_auth.get_user(faculty_id)
        update_kwargs = {}
        if email:
            update_kwargs["email"]          = email
            update_kwargs["email_verified"] = False
        if password:
            update_kwargs["password"] = password
        if update_kwargs:
            firebase_auth.update_user(faculty_id, **update_kwargs)
        if email and email != faculty_data.get("email"):
            doc_ref.update({"email": email})
        log_activity("FACULTY_CREDENTIALS_UPDATED", user, "accounts", faculty_data.get("name", faculty_id), dept,
                     "; ".join(x for x in ([f"Email changed to {email}"] if email else []) + (["Password reset"] if password else [])),
                     target_uid=faculty_id, entity_type="faculty", entity_id=faculty_id, sensitive=True)
        refresh_faculty_cache()
        return {"updated": faculty_id, "migrated": False}

    except firebase_auth.UserNotFoundError:
        pass 

    if not email:
        raise HTTPException(
            400,
            "This faculty member has no login account yet. "
            "An email address is required to create one."
        )

    auto_generated   = not password
    display_password = password or _default_password(faculty_data.get("name", "Faculty"))

    try:
        auth_user = firebase_auth.create_user(
            email=email,
            password=display_password,
            display_name=faculty_data.get("name", ""),
        )
        new_uid = auth_user.uid
    except firebase_auth.EmailAlreadyExistsError:
        raise HTTPException(400, f"A Firebase Auth account already exists for '{email}'.")
    except Exception as exc:
        raise HTTPException(400, f"Could not create Auth account: {exc}")

    try:
        fac_dept = doc_dept(faculty_data)
        firebase_auth.set_custom_user_claims(new_uid, {"role": "faculty", "isFaculty": True, "department": fac_dept})
    except Exception as exc:
        firebase_auth.delete_user(new_uid)
        raise HTTPException(500, f"Could not assign faculty role: {exc}")

    new_data = {**faculty_data, "email": email}
    db.collection("faculty").document(new_uid).set(new_data)
    doc_ref.delete()

    log_activity(
        "FACULTY_ACCOUNT_ACTIVATED", user, "accounts",
        faculty_data.get("name", new_uid), dept,
        details=f"Activated login account ({email})",
        target_uid=new_uid, entity_type="faculty", entity_id=new_uid, sensitive=True,
    )
    refresh_faculty_cache()
    return {
        "updated":        new_uid,
        "migrated":       True,
        "old_id":         faculty_id,
        "new_id":         new_uid,
        "temp_password":  display_password if auto_generated else None,
    }