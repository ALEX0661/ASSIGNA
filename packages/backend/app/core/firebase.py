import firebase_admin
from firebase_admin import credentials, firestore, auth as firebase_auth
from google.api_core.exceptions import GoogleAPICallError, RetryError
import os
import json
import time
import logging

logger = logging.getLogger("firebase")

def init_firebase():
    cred_json = os.getenv("FIREBASE_CREDENTIALS_JSON")

    if not cred_json:
        raise ValueError("FIREBASE_CREDENTIALS_JSON not set!")

    cred_dict = json.loads(cred_json)

    # Fix the private key newlines (Railway can sometimes escape them)
    cred_dict["private_key"] = cred_dict["private_key"].replace("\\n", "\n")

    cred = credentials.Certificate(cred_dict)

    if not firebase_admin._apps:
        firebase_admin.initialize_app(cred)

init_firebase()
db = firestore.client()


# ── Module-level caches ───────────────────────────────────────────────────────
# These are loaded once and refreshed explicitly after any mutation.
# Single-worker only — multiple workers would have separate memory.

_courses_cache = []
_faculty_cache = []
_rooms_cache = {"lecture": [], "lab": []}
_time_cache = {"start_time": 7, "end_time": 21}
_days_cache = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

# Tracks whether each cache's most recent refresh came live from Firestore
# or fell back to a disk snapshot / in-memory default. Surfaced by
# get_cache_status() so startup can log a clear "degraded" warning instead
# of silently running on stale data.
_cache_status = {
    "courses": "unloaded",
    "faculty": "unloaded",
    "rooms": "unloaded",
    "time": "unloaded",
    "days": "unloaded",
}

def get_cache_status():
    return dict(_cache_status)

# ── Disk fallback ─────────────────────────────────────────────────────────────
# If Firestore is unreachable (quota exhausted, network blip, etc.) at startup,
# fall back to the last known-good snapshot on disk instead of crashing the
# app or booting with empty caches. Written after every successful refresh.
_CACHE_DIR = os.getenv("CACHE_DIR", os.path.join(os.path.dirname(__file__), ".cache"))
os.makedirs(_CACHE_DIR, exist_ok=True)

def _cache_path(name):
    return os.path.join(_CACHE_DIR, f"{name}.json")

def _save_snapshot(name, data):
    try:
        with open(_cache_path(name), "w", encoding="utf-8") as f:
            json.dump(data, f)
    except OSError as e:
        # Disk write failing is not fatal — we just lose the fallback for next time.
        logger.warning(f"Could not persist {name} snapshot to disk: {e}")

def _load_snapshot(name, default):
    path = _cache_path(name)
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError) as e:
        logger.warning(f"Could not read {name} snapshot from disk: {e}")
        return default


# ── Retry with backoff ────────────────────────────────────────────────────────
# Handles transient Firestore errors (quota exhaustion, brief outages) by
# retrying a few times with increasing delay before giving up. Quota errors
# in particular are usually short-lived rate limiting, not a hard ceiling.
def _retry(fn, *, retries=3, base_delay=1.5, label=""):
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            return fn()
        except (GoogleAPICallError, RetryError) as e:
            last_err = e
            if attempt == retries:
                break
            delay = base_delay * (2 ** (attempt - 1))
            logger.warning(f"{label} failed (attempt {attempt}/{retries}): {e}. Retrying in {delay:.1f}s…")
            time.sleep(delay)
    raise last_err


def refresh_courses_cache():
    global _courses_cache
    try:
        _courses_cache = _retry(
            lambda: [{**d.to_dict(), "id": d.id} for d in db.collection("courses").stream()],
            label="refresh_courses_cache",
        )
        _save_snapshot("courses", _courses_cache)
        _cache_status["courses"] = "live"
    except (GoogleAPICallError, RetryError) as e:
        logger.error(f"refresh_courses_cache: giving up, falling back to disk snapshot: {e}")
        _courses_cache = _load_snapshot("courses", _courses_cache)
        _cache_status["courses"] = "fallback"


def refresh_faculty_cache():
    global _faculty_cache
    try:
        _faculty_cache = _retry(
            lambda: [{**d.to_dict(), "id": d.id} for d in db.collection("faculty").stream()],
            label="refresh_faculty_cache",
        )
        _save_snapshot("faculty", _faculty_cache)
        _cache_status["faculty"] = "live"
    except (GoogleAPICallError, RetryError) as e:
        logger.error(f"refresh_faculty_cache: giving up, falling back to disk snapshot: {e}")
        _faculty_cache = _load_snapshot("faculty", _faculty_cache)
        _cache_status["faculty"] = "fallback"


_rooms_by_dept = {}
_time_by_dept  = {}
_days_by_dept  = {}


def refresh_rooms_cache(department: str = "CCS"):
    global _rooms_cache
    from app.core.departments import effective_dept, scoped_doc_id, DEFAULT_DEPARTMENT
    dept = effective_dept(department)
    doc_id = scoped_doc_id("rooms", dept)
    snap_key = "rooms" if dept == DEFAULT_DEPARTMENT else f"rooms_{dept}"
    try:
        def _fetch():
            doc = db.collection("rooms").document(doc_id).get()
            return doc.to_dict() if doc.exists else {"lecture": [], "lab": []}
        result = _retry(_fetch, label=f"refresh_rooms_cache({dept})")
        _rooms_by_dept[dept] = result
        if dept == DEFAULT_DEPARTMENT:
            _rooms_cache = result
            _cache_status["rooms"] = "live"
        _save_snapshot(snap_key, result)
    except (GoogleAPICallError, RetryError) as e:
        logger.error(f"refresh_rooms_cache({dept}): falling back to disk snapshot: {e}")
        fallback = _load_snapshot(snap_key, _rooms_by_dept.get(dept, {"lecture": [], "lab": []}))
        _rooms_by_dept[dept] = fallback
        if dept == DEFAULT_DEPARTMENT:
            _rooms_cache = fallback
            _cache_status["rooms"] = "fallback"


def refresh_time_cache(department: str = "CCS"):
    global _time_cache
    from app.core.departments import effective_dept, scoped_doc_id, DEFAULT_DEPARTMENT
    dept = effective_dept(department)
    doc_id = scoped_doc_id("time", dept)
    snap_key = "time" if dept == DEFAULT_DEPARTMENT else f"time_{dept}"
    try:
        def _fetch():
            doc = db.collection("settings").document(doc_id).get()
            return doc.to_dict() if doc.exists else {"start_time": 7, "end_time": 21}
        result = _retry(_fetch, label=f"refresh_time_cache({dept})")
        _time_by_dept[dept] = result
        if dept == DEFAULT_DEPARTMENT:
            _time_cache = result
            _cache_status["time"] = "live"
        _save_snapshot(snap_key, result)
    except (GoogleAPICallError, RetryError) as e:
        logger.error(f"refresh_time_cache({dept}): falling back to disk snapshot: {e}")
        fallback = _load_snapshot(snap_key, _time_by_dept.get(dept, {"start_time": 7, "end_time": 21}))
        _time_by_dept[dept] = fallback
        if dept == DEFAULT_DEPARTMENT:
            _time_cache = fallback
            _cache_status["time"] = "fallback"


def refresh_days_cache(department: str = "CCS"):
    global _days_cache
    from app.core.departments import effective_dept, scoped_doc_id, DEFAULT_DEPARTMENT
    dept = effective_dept(department)
    doc_id = scoped_doc_id("days", dept)
    snap_key = "days" if dept == DEFAULT_DEPARTMENT else f"days_{dept}"
    default_days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    try:
        def _fetch():
            doc = db.collection("settings").document(doc_id).get()
            return (doc.to_dict() or {}).get("days") or list(default_days) if doc.exists else list(default_days)
        result = _retry(_fetch, label=f"refresh_days_cache({dept})")
        _days_by_dept[dept] = result
        if dept == DEFAULT_DEPARTMENT:
            _days_cache = result
            _cache_status["days"] = "live"
        _save_snapshot(snap_key, result)
    except (GoogleAPICallError, RetryError) as e:
        logger.error(f"refresh_days_cache({dept}): falling back to disk snapshot: {e}")
        fallback = _load_snapshot(snap_key, _days_by_dept.get(dept, list(default_days)))
        _days_by_dept[dept] = fallback
        if dept == DEFAULT_DEPARTMENT:
            _days_cache = fallback
            _cache_status["days"] = "fallback"


def get_courses(department: str | None = None):
    if department is None:
        return _courses_cache
    from app.core.departments import belongs_to_dept
    return [c for c in _courses_cache if belongs_to_dept(c, department)]


def get_faculty(department: str | None = None):
    if department is None:
        return _faculty_cache
    from app.core.departments import belongs_to_dept
    return [f for f in _faculty_cache if belongs_to_dept(f, department)]


def get_rooms(department: str = "CCS"):
    from app.core.departments import effective_dept
    dept = effective_dept(department)
    if dept not in _rooms_by_dept:
        refresh_rooms_cache(dept)
    return _rooms_by_dept.get(dept, _rooms_cache)


def get_time(department: str = "CCS"):
    from app.core.departments import effective_dept
    dept = effective_dept(department)
    if dept not in _time_by_dept:
        refresh_time_cache(dept)
    return _time_by_dept.get(dept, _time_cache)


def get_days(department: str = "CCS"):
    from app.core.departments import effective_dept
    dept = effective_dept(department)
    if dept not in _days_by_dept:
        refresh_days_cache(dept)
    return _days_by_dept.get(dept, _days_cache)


def load_all_caches():
  global _courses_cache, _faculty_cache
  
  # Courses cache
  loaded_courses = _load_snapshot("courses", None)
  if loaded_courses is not None:
      _courses_cache = loaded_courses
  else:
      refresh_courses_cache()
      
  # Faculty cache
  loaded_faculty = _load_snapshot("faculty", None)
  if loaded_faculty is not None:
      _faculty_cache = loaded_faculty
  else:
      refresh_faculty_cache()
      
  refresh_rooms_cache()
  refresh_time_cache()
  refresh_days_cache()