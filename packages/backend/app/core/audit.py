import uuid
from datetime import datetime, timezone
from app.core.firebase import db

def get_actor_name(user: dict) -> str:
    """Helper to extract a readable name from the user token."""
    if not user:
        return "System"
    return user.get("name") or user.get("email") or "Unknown User"

def get_actor_role_label(user: dict, target_program: str = None) -> str:
    """
    Builds a role label that includes the coordinator's program when applicable,
    e.g. 'BSIT Coordinator' instead of just 'Faculty'/'coordinator'.

    Note: accounts don't carry role == "coordinator" — every account is
    "faculty", and coordinator status is signaled purely by having a
    coordinatorProgram assigned. So program presence, not the role string,
    decides whether someone is shown as a Coordinator.
    """
    if not user:
        return "System"

    role = user.get("role", "faculty")
    program = user.get("coordinatorProgram") or target_program

    if user.get("isSuperAdmin") or role == "super_admin":
        return "Super Admin"
    if role == "admin":
        return "Admin"
    if program:
        return f"{program} Program Chair"
    return "Faculty"


def log_system_audit(
    action: str,
    user: dict | None,
    category: str = "system",
    target: str | None = None,
    department: str | None = None,
    details: str | None = None,
) -> None:
    """Write a system-level audit event to the `system_audit_logs` collection.

    Never raises so secondary audit failures cannot break primary mutations.
    """
    try:
        doc_id = str(uuid.uuid4())
        payload = {
            "logId": doc_id,
            "action": action,
            "category": category or "system",
            "actorUid": (user or {}).get("uid", ""),
            "actorEmail": (user or {}).get("email", ""),
            "actorName": get_actor_name(user),
            "actorRole": get_actor_role_label(user),
            "target": target or "",
            "department": str(department or "").strip().upper(),
            "details": details or "",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        db.collection("system_audit_logs").document(doc_id).set(payload)
    except Exception as exc:
        print(f"[system_audit] failed to record {action}: {exc}")

def log_audit_event(queue_id: str, action: str, user: dict, target_program: str = None, details: str = None):
    """
    Writes an audit log to the `audit_logs` subcollection of a coordinator queue.
    Using a subcollection avoids the need for composite indexes when ordering by timestamp.
    """
    if not queue_id:
        return

    doc_id = str(uuid.uuid4())
    doc_ref = db.collection("coordinator_queues").document(queue_id).collection("audit_logs").document(doc_id)

    actor_name = get_actor_name(user)
    actor_role = user.get("role", "coordinator") if user else "system"
    actor_role_label = get_actor_role_label(user, target_program)
    actor_program = (user.get("coordinatorProgram") or target_program) if user else target_program

    doc_ref.set({
        "logId": doc_id,
        "queueId": queue_id,
        "action": action,
        "actorName": actor_name,
        "actorRole": actor_role,
        "actorRoleLabel": actor_role_label,
        "actorProgram": actor_program,
        "targetProgram": target_program,
        "details": details,
        "timestamp": datetime.now(timezone.utc).isoformat()
    })

# ─── Activity trail (courses / faculty / rooms / policy / roles) ─────────────
# Same `system_audit_logs` collection as log_system_audit, plus optional
# structured fields so Deans, Program Chairs and Faculty can read the slice
# that concerns them (see routers/activity.py).

_EMPTY = (None, "", [], {})


def _fmt_hour(h) -> str:
    try:
        val = float(h)
    except (TypeError, ValueError):
        return str(h)
    hr = int(val)
    mm = int(round((val - hr) * 60))
    ap = "AM" if hr % 24 < 12 else "PM"
    return f"{hr % 12 or 12}:{mm:02d} {ap}"


def _fmt(v) -> str:
    if v in _EMPTY:
        return "—"
    if isinstance(v, bool):
        return "Yes" if v else "No"
    if isinstance(v, list):
        return ", ".join(_fmt(x) for x in v) or "—"
    if isinstance(v, dict):
        # Format time window dicts like {"start": 17.0, "end": 21.0} cleanly
        if set(v.keys()) <= {"start", "end"} and "start" in v and "end" in v:
            return f"{_fmt_hour(v['start'])}–{_fmt_hour(v['end'])}"
        return ", ".join(f"{k}: {_fmt(x)}" for k, x in v.items()) or "—"
    return str(v)


def diff_fields(old: dict | None, new: dict | None, labels: dict) -> list[dict]:
    """Compare `old` vs `new` over `labels` {field: 'Label'}; only keys present
    in `new` are considered. Returns [{field, label, from, to}]."""
    old, new = old or {}, new or {}
    out = []
    for field, label in labels.items():
        if field not in new:
            continue
        a, b = old.get(field), new.get(field)
        if a in _EMPTY and b in _EMPTY:
            continue
        if a != b:
            out.append({"field": field, "label": label, "from": _fmt(a), "to": _fmt(b)})
    return out


def diff_specializations(old_specs, new_specs) -> list[dict]:
    """Per-course added / removed / rating / priority changes."""
    def index(specs):
        m = {}
        for s in specs or []:
            if isinstance(s, dict):
                key = s.get("courseCode") or s.get("title") or s.get("courseTitle")
                if key:
                    m[str(key)] = s
            elif isinstance(s, str):
                m[s] = {"courseCode": s}
        return m

    o, n = index(old_specs), index(new_specs)
    out = []
    for k, s in n.items():
        if k not in o:
            out.append({"field": "specialization", "label": f"Added {k}", "from": "—", "to": f"rating {s.get('rating', '?')}"})
        else:
            if o[k].get("rating") != s.get("rating"):
                out.append({"field": "rating", "label": f"{k} rating", "from": _fmt(o[k].get("rating")), "to": _fmt(s.get("rating"))})
            if bool(o[k].get("priority")) != bool(s.get("priority")):
                out.append({"field": "priority", "label": f"{k} priority", "from": _fmt(bool(o[k].get("priority"))), "to": _fmt(bool(s.get("priority")))})
    for k, s in o.items():
        if k not in n:
            out.append({"field": "specialization", "label": f"Removed {k}", "from": f"rating {s.get('rating', '?')}", "to": "—"})
    return out


def summarize_changes(changes: list[dict], limit: int = 8) -> str:
    parts = [f"{c['label']}: {c['from']} → {c['to']}" for c in changes[:limit]]
    if len(changes) > limit:
        parts.append(f"+{len(changes) - limit} more")
    return "; ".join(parts)


def log_activity(
    action: str,
    user: dict | None,
    category: str,
    target: str,
    department: str | None,
    details: str = "",
    *,
    changes: list[dict] | None = None,
    program: str | None = None,
    target_uid: str | None = None,
    entity_type: str | None = None,
    entity_id: str | None = None,
    sensitive: bool = False,
) -> None:
    """Record who changed what. Never raises. Skips no-op edits when `changes`
    is passed as an empty list. `sensitive` hides it from Program Chairs."""
    if changes is not None and not changes:
        return
    try:
        doc_id = str(uuid.uuid4())
        if changes:
            if not details:
                details = summarize_changes(changes)
            elif details.startswith(" ("):
                details = summarize_changes(changes) + details
        db.collection("system_audit_logs").document(doc_id).set({
            "logId": doc_id,
            "action": action,
            "category": category,
            "actorUid": (user or {}).get("uid") or (user or {}).get("user_id") or "",
            "actorEmail": (user or {}).get("email", ""),
            "actorName": get_actor_name(user),
            "actorRole": get_actor_role_label(user),
            "target": target or "",
            "department": str(department or "").strip().upper(),
            "details": details or "",
            "changes": changes or [],
            "program": (program or "").strip().upper(),
            "targetUid": target_uid or "",
            "entityType": entity_type or category,
            "entityId": entity_id or "",
            "sensitive": bool(sensitive),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
    except Exception as exc:
        print(f"[activity_audit] failed to record {action}: {exc}")