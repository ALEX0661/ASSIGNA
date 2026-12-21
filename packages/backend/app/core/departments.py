"""
app/core/departments.py
────────────────────────────────────────────────────────────────────────────────
Single source of truth for department scoping.

• The auto faculty assigner only considers faculty of its own department.
• A blank / missing `Department` counts as the home department (legacy records
  and Excel imports never write the field).
• Keep MINOR_PREFIXES in sync with src/utils/departments.js.
"""
from __future__ import annotations

import re

DEFAULT_DEPARTMENT = "CCS"

DEFAULT_MINOR_PREFIXES = ("GEC", "GE", "MAT", "PE", "PATHFIT", "NSTP")
MINOR_PREFIXES = DEFAULT_MINOR_PREFIXES

DEFAULT_DEPARTMENT_PROFILES = {
    "CCS": {
        "code": "CCS",
        "name": "College of Computer Studies",
        "subtitle": "Academic Scheduling Portal",
        "programs": ["BSCS", "BSIT", "BSEMC-GD", "BSEMC-DAT"],
        "programNames": {
            "BSCS": "Bachelor of Science in Computer Science",
            "BSIT": "Bachelor of Science in Information Technology",
            "BSEMC-GD": "Bachelor of Science in Entertainment and Multimedia Computing – Game Development",
            "BSEMC-DAT": "Bachelor of Science in Entertainment and Multimedia Computing – Digital Animation",
        },
        "minorPrefixes": list(DEFAULT_MINOR_PREFIXES),
        "logoDataUrl": None,
        "accentColor": None,
    }
}

_dept_minor_prefixes: dict[str, tuple[str, ...]] = {}


def norm_dept(value) -> str:
    """Trim, collapse whitespace, upper-case. None/blank -> ''."""
    return re.sub(r"\s+", " ", str(value or "")).strip().upper()


def effective_dept(value, default: str = DEFAULT_DEPARTMENT) -> str:
    """Normalised department with blank resolved to the home department."""
    return norm_dept(value) or norm_dept(default)


def user_dept(user: dict | None) -> str:
    """Return the normalised department code for an authenticated user (default CCS)."""
    if not isinstance(user, dict):
        return DEFAULT_DEPARTMENT
    return effective_dept(user.get("department"))


def doc_dept(doc: dict | None) -> str:
    """Return the normalised department code for a Firestore document (default CCS)."""
    if not isinstance(doc, dict):
        return DEFAULT_DEPARTMENT
    return effective_dept(doc.get("department") or doc.get("Department"))


def belongs_to_dept(doc: dict | None, department: str = DEFAULT_DEPARTMENT) -> bool:
    """True when `doc` belongs to `department` (blank/missing = CCS)."""
    return doc_dept(doc) == effective_dept(department)


def scoped_doc_id(base: str, department: str = DEFAULT_DEPARTMENT) -> str:
    """Return the Firestore document ID for a department-scoped singleton.

    CCS keeps the exact legacy document ID (e.g. 'rooms', 'time', 'days',
    'scheduling_policy') so zero existing data needs migration.
    Other departments get '{DEPT}__{base}'.
    """
    d = effective_dept(department)
    return base if d == DEFAULT_DEPARTMENT else f"{d}__{base}"


def in_department(faculty: dict, department: str = DEFAULT_DEPARTMENT) -> bool:
    """True if the faculty belongs to `department`'s workspace AND its own home
    Department matches `department` (blank Department defaults to workspace dept)."""
    if not isinstance(faculty, dict):
        return False
    target = effective_dept(department)
    if not belongs_to_dept(faculty, target):
        return False
    own = norm_dept(faculty.get("Department"))
    return not own or own == target


def normalize_minor_prefixes(raw) -> list[str]:
    """Normalize a list or delimiter-separated string of course-code prefixes."""
    if raw is None:
        return []
    if isinstance(raw, str):
        items = [p for p in re.split(r"[,;\n]", raw) if p.strip()]
    elif isinstance(raw, (list, tuple, set)):
        items = list(raw)
    else:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        code = re.sub(r"\s+", "", str(item or "")).strip().upper()
        if code and code not in seen:
            seen.add(code)
            out.append(code)
    return out


def set_dept_minor_prefixes(dept_code: str, prefixes) -> tuple[str, ...]:
    """Cache normalized minor prefixes for `dept_code` (preserving empty `()`)."""
    code = effective_dept(dept_code)
    cleaned = tuple(normalize_minor_prefixes(prefixes))
    _dept_minor_prefixes[code] = cleaned
    return cleaned


def clear_dept_minor_prefixes(dept_code: str) -> None:
    """Remove cached minor prefixes for `dept_code`."""
    _dept_minor_prefixes.pop(effective_dept(dept_code), None)


def get_minor_prefixes(department: str | None = None) -> tuple[str, ...]:
    """Return configured minor course prefixes for `department` (cached)."""
    if department is None:
        return DEFAULT_MINOR_PREFIXES
    code = effective_dept(department)
    if code in _dept_minor_prefixes:
        return _dept_minor_prefixes[code]
    try:
        from app.routers.departments import get_department_profile

        prof = get_department_profile(code)
        if isinstance(prof, dict) and isinstance(prof.get("minorPrefixes"), list):
            return set_dept_minor_prefixes(code, prof["minorPrefixes"])
    except Exception:
        pass
    return DEFAULT_MINOR_PREFIXES


def is_minor_course(
    course_code: str,
    department: str | None = None,
    prefixes: tuple[str, ...] | list[str] | None = None,
) -> bool:
    active = tuple(prefixes) if prefixes is not None else get_minor_prefixes(department)
    if not active:
        return False
    return str(course_code or "").strip().upper().startswith(active)
