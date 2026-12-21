"""Manual-placement plans + savepoints, stored per user so they follow you across devices and browsers.

Firestore layout (kept small on purpose, see the quota notes below):

  manual_plans/{planId}                 small meta doc: owner, name, semester, academicYear, form,
                                        pinnedCount, skippedCount, rev, hash, createdAt, updatedAt,
                                        savepoints: [ {id, label, kind, createdAt, pinnedCount, skippedCount} ]
  manual_plans/{planId}/blobs/state     {z: base64(gzip(json))}  the pins / skipped classes / phase order
  manual_plans/{planId}/blobs/{spId}    {z: ...}                  one savepoint's payload

Why it will not recreate the Firestore quota problem:
  * Listing plans reads only the small meta docs, never the payloads, and the list is served from an
    in-memory per-user cache (write-through on every mutation, 10 min TTL). Same single-worker
    assumption as firebase.py's caches.
  * Opening a plan costs 1 read (its state blob); restoring a savepoint costs 1 read.
  * Saving state is 2 writes (state blob + meta) and 0 reads. An unchanged state (same hash) is 0 writes.
  * Payloads are gzipped, so a plan with hundreds of pinned events stays far below the 1 MiB doc limit.
  * The client debounces pushes (4 s, 20 s max wait), so editing never means one write per click.

Conflicts: every state push carries the rev the client last saw. If another device pushed in the
meantime, the server keeps that other version as an automatic savepoint ("Other device version") and
then applies the push. Last write wins, nothing is lost.
"""
import base64
import gzip
import hashlib
import json
import logging
import re
import time
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from google.api_core import exceptions as gexc
from pydantic import BaseModel

from app.core.auth import any_authenticated
from app.core.firebase import db

try:  # newer google-cloud-firestore prefers keyword filters
    from google.cloud.firestore_v1.base_query import FieldFilter
except ImportError:  # pragma: no cover
    FieldFilter = None

router = APIRouter()
logger = logging.getLogger("manual_plans")

COL = "manual_plans"
MAX_PAYLOAD_B64 = 900_000          # Firestore string/doc limit is ~1 MiB
MAX_MANUAL_SP = 10
MAX_AUTO_SP = 5
CACHE_TTL = 600
_ID_RE = re.compile(r"^[A-Za-z0-9_-]{4,64}$")

# owner -> {"ts": float, "plans": {planId: meta dict}}
_cache = {}

_TRANSIENT = (
    gexc.TooManyRequests, gexc.ServiceUnavailable, gexc.DeadlineExceeded,
    gexc.InternalServerError, gexc.Aborted,
)


# ── helpers ───────────────────────────────────────────────────────────────────
def _fs(fn, label, retries=3):
    """Run a Firestore call, retrying only transient errors (quota blips, brief outages)."""
    delay = 1.0
    for attempt in range(retries):
        try:
            return fn()
        except _TRANSIENT as e:
            if attempt == retries - 1:
                logger.error(f"{label}: giving up: {e}")
                raise HTTPException(503, "Storage is busy right now. Your plan is safe on this device and will sync shortly.")
            logger.warning(f"{label} failed (attempt {attempt + 1}/{retries}): {e}. Retrying in {delay:.1f}s")
            time.sleep(delay)
            delay *= 2
        except gexc.AlreadyExists:
            raise
        except gexc.GoogleAPICallError as e:
            logger.error(f"{label}: {e}")
            raise HTTPException(500, "Could not reach storage")


def _now_ms():
    return int(time.time() * 1000)


def _owner(user):
    uid = user.get("uid") or user.get("email")
    if not uid:
        raise HTTPException(401, "Not authenticated")
    return uid


def _check_id(value):
    if not isinstance(value, str) or not _ID_RE.match(value):
        raise HTTPException(400, "Invalid id")


def _norm_state(state):
    state = state or {}
    return {
        "lockedByReq": state.get("lockedByReq") or {},
        "skippedReqs": state.get("skippedReqs") or {},
        "phaseOrder": state.get("phaseOrder"),
    }


def _pack(state):
    s = _norm_state(state)
    raw = json.dumps(s, sort_keys=True, separators=(",", ":")).encode()
    z = base64.b64encode(gzip.compress(raw, 6, mtime=0)).decode()
    if len(z) > MAX_PAYLOAD_B64:
        raise HTTPException(413, "This plan is too large to sync")
    return z, hashlib.sha1(raw).hexdigest(), s


def _unpack(z):
    return json.loads(gzip.decompress(base64.b64decode(z)))


def _ref(plan_id):
    return db.collection(COL).document(plan_id)


def _blob(plan_id, blob_id):
    return _ref(plan_id).collection("blobs").document(blob_id)


def _plans_for(owner):
    entry = _cache.get(owner)
    if entry and time.time() - entry["ts"] < CACHE_TTL:
        return entry["plans"]

    def _query():
        coll = db.collection(COL)
        q = coll.where(filter=FieldFilter("owner", "==", owner)) if FieldFilter else coll.where("owner", "==", owner)
        return list(q.stream())

    docs = _fs(_query, "manual_plans.list")
    plans = {d.id: d.to_dict() for d in docs}
    _cache[owner] = {"ts": time.time(), "plans": plans}
    return plans


def _meta(owner, plan_id):
    _check_id(plan_id)
    m = _plans_for(owner).get(plan_id)
    if not m:
        raise HTTPException(404, "Plan not found")
    return m


def _cache_put(owner, plan_id, meta):
    entry = _cache.get(owner)
    if entry:
        entry["plans"][plan_id] = meta


def _cache_drop(owner, plan_id):
    entry = _cache.get(owner)
    if entry:
        entry["plans"].pop(plan_id, None)


def _public(plan_id, m):
    return {
        "id": plan_id,
        "name": m.get("name", ""),
        "semester": m.get("semester", ""),
        "academicYear": m.get("academicYear", ""),
        "form": m.get("form"),
        "pinnedCount": m.get("pinnedCount", 0),
        "skippedCount": m.get("skippedCount", 0),
        "rev": m.get("rev", 1),
        "createdAt": m.get("createdAt", 0),
        "updatedAt": m.get("updatedAt", 0),
        "savepoints": m.get("savepoints", []),
    }


def _sp_meta(sp_id, label, kind, created, state):
    return {
        "id": sp_id,
        "label": (label or "").strip()[:60] or "Savepoint",
        "kind": "auto" if kind == "auto" else "manual",
        "createdAt": created or _now_ms(),
        "pinnedCount": len(state["lockedByReq"]),
        "skippedCount": len(state["skippedReqs"]),
    }


def _prune(sps):
    """Newest MAX_MANUAL_SP manual + newest MAX_AUTO_SP automatic. Returns (keep, drop)."""
    manual = auto = 0
    keep, drop = [], []
    for s in sorted(sps, key=lambda x: x.get("createdAt", 0), reverse=True):
        if s.get("kind") == "auto":
            auto += 1
            ok = auto <= MAX_AUTO_SP
        else:
            manual += 1
            ok = manual <= MAX_MANUAL_SP
        (keep if ok else drop).append(s)
    return keep, drop


# ── bodies ────────────────────────────────────────────────────────────────────
class CreateBody(BaseModel):
    id: str
    name: str
    semester: str
    academicYear: str = ""
    form: Optional[dict] = None
    state: dict


class StateBody(BaseModel):
    base_rev: int
    state: dict


class RenameBody(BaseModel):
    name: str


class SavepointBody(BaseModel):
    id: str
    label: str = ""
    kind: str = "manual"
    createdAt: Optional[int] = None
    state: dict


# ── endpoints ─────────────────────────────────────────────────────────────────
@router.get("/")
def list_plans(user=Depends(any_authenticated)):
    owner = _owner(user)
    plans = _plans_for(owner)
    out = [_public(k, v) for k, v in plans.items()]
    out.sort(key=lambda p: p["updatedAt"], reverse=True)
    return out


@router.post("/")
def create_plan(body: CreateBody, user=Depends(any_authenticated)):
    owner = _owner(user)
    _check_id(body.id)
    plans = _plans_for(owner)
    if body.id in plans:  # retry of a create whose response was lost
        return {"created": False, "plan": _public(body.id, plans[body.id])}

    name = body.name.strip()[:120]
    if not name:
        raise HTTPException(400, "Name cannot be empty")
    z, h, state = _pack(body.state)
    now = _now_ms()
    meta = {
        "owner": owner, "name": name, "semester": body.semester, "academicYear": body.academicYear,
        "form": body.form, "pinnedCount": len(state["lockedByReq"]), "skippedCount": len(state["skippedReqs"]),
        "rev": 1, "hash": h, "createdAt": now, "updatedAt": now, "savepoints": [],
    }
    batch = db.batch()
    batch.create(_ref(body.id), meta)  # create() fails if the id exists, so one user can never overwrite another's plan
    batch.set(_blob(body.id, "state"), {"z": z})
    try:
        _fs(batch.commit, "manual_plans.create")
    except gexc.AlreadyExists:
        raise HTTPException(409, "Id already in use")
    _cache_put(owner, body.id, meta)
    return {"created": True, "plan": _public(body.id, meta)}


@router.get("/{plan_id}")
def get_plan(plan_id: str, user=Depends(any_authenticated)):
    owner = _owner(user)
    meta = _meta(owner, plan_id)
    snap = _fs(lambda: _blob(plan_id, "state").get(), "manual_plans.get")
    state = _unpack(snap.to_dict()["z"]) if snap.exists else _norm_state({})
    return {"plan": _public(plan_id, meta), "state": state}


@router.put("/{plan_id}/state")
def push_state(plan_id: str, body: StateBody, user=Depends(any_authenticated)):
    owner = _owner(user)
    meta = _meta(owner, plan_id)
    z, h, state = _pack(body.state)
    rev = meta.get("rev", 1)

    if h == meta.get("hash"):  # nothing changed: no write at all
        return {"rev": rev, "changed": False, "conflict": False, "updatedAt": meta.get("updatedAt", 0),
                "savepoints": meta.get("savepoints", [])}

    batch = db.batch()
    sps = list(meta.get("savepoints", []))
    conflict = body.base_rev != rev
    if conflict:
        old = _fs(lambda: _blob(plan_id, "state").get(), "manual_plans.conflict_read")
        if old.exists:
            old_z = old.to_dict()["z"]
            old_state = _unpack(old_z)
            if old_state["lockedByReq"]:
                sp_id = f"sp_conf_{_now_ms():x}"
                sps.append(_sp_meta(sp_id, "Other device version", "auto", _now_ms(), old_state))
                batch.set(_blob(plan_id, sp_id), {"z": old_z})
        sps, drop = _prune(sps)
        for d in drop:
            batch.delete(_blob(plan_id, d["id"]))

    now = _now_ms()
    fields = {
        "pinnedCount": len(state["lockedByReq"]), "skippedCount": len(state["skippedReqs"]),
        "rev": rev + 1, "hash": h, "updatedAt": now, "savepoints": sps,
    }
    batch.set(_blob(plan_id, "state"), {"z": z})
    batch.update(_ref(plan_id), fields)
    _fs(batch.commit, "manual_plans.push_state")
    _cache_put(owner, plan_id, {**meta, **fields})
    return {"rev": rev + 1, "changed": True, "conflict": conflict, "updatedAt": now, "savepoints": sps}


@router.patch("/{plan_id}")
def rename_plan(plan_id: str, body: RenameBody, user=Depends(any_authenticated)):
    owner = _owner(user)
    meta = _meta(owner, plan_id)
    name = body.name.strip()[:120]
    if not name:
        raise HTTPException(400, "Name cannot be empty")
    if name != meta.get("name"):
        _fs(lambda: _ref(plan_id).update({"name": name}), "manual_plans.rename")
        _cache_put(owner, plan_id, {**meta, "name": name})
    return {"name": name}


@router.delete("/{plan_id}")
def delete_plan(plan_id: str, user=Depends(any_authenticated)):
    owner = _owner(user)
    _check_id(plan_id)
    meta = _plans_for(owner).get(plan_id)
    if not meta:  # already gone: deleting is idempotent
        return {"deleted": False}
    batch = db.batch()
    batch.delete(_blob(plan_id, "state"))
    for s in meta.get("savepoints", []):
        batch.delete(_blob(plan_id, s["id"]))
    batch.delete(_ref(plan_id))
    _fs(batch.commit, "manual_plans.delete")
    _cache_drop(owner, plan_id)
    return {"deleted": True}


@router.post("/{plan_id}/savepoints")
def add_savepoint(plan_id: str, body: SavepointBody, user=Depends(any_authenticated)):
    owner = _owner(user)
    meta = _meta(owner, plan_id)
    _check_id(body.id)
    if body.id == "state":
        raise HTTPException(400, "Invalid id")
    z, _, state = _pack(body.state)

    sps = [s for s in meta.get("savepoints", []) if s["id"] != body.id]  # same id again = update
    sps.append(_sp_meta(body.id, body.label, body.kind, body.createdAt, state))
    keep, drop = _prune(sps)

    batch = db.batch()
    if any(s["id"] == body.id for s in keep):
        batch.set(_blob(plan_id, body.id), {"z": z})
    for d in drop:
        if d["id"] != body.id:
            batch.delete(_blob(plan_id, d["id"]))
    batch.update(_ref(plan_id), {"savepoints": keep})
    _fs(batch.commit, "manual_plans.add_savepoint")
    _cache_put(owner, plan_id, {**meta, "savepoints": keep})
    return {"savepoints": keep}


@router.get("/{plan_id}/savepoints/{sp_id}")
def get_savepoint(plan_id: str, sp_id: str, user=Depends(any_authenticated)):
    owner = _owner(user)
    meta = _meta(owner, plan_id)
    if not any(s["id"] == sp_id for s in meta.get("savepoints", [])):
        raise HTTPException(404, "Savepoint not found")
    snap = _fs(lambda: _blob(plan_id, sp_id).get(), "manual_plans.get_savepoint")
    if not snap.exists:
        raise HTTPException(404, "Savepoint not found")
    return {"state": _unpack(snap.to_dict()["z"])}


@router.delete("/{plan_id}/savepoints/{sp_id}")
def delete_savepoint(plan_id: str, sp_id: str, user=Depends(any_authenticated)):
    owner = _owner(user)
    meta = _meta(owner, plan_id)
    sps = meta.get("savepoints", [])
    if not any(s["id"] == sp_id for s in sps):
        return {"savepoints": sps}
    left = [s for s in sps if s["id"] != sp_id]
    batch = db.batch()
    batch.delete(_blob(plan_id, sp_id))
    batch.update(_ref(plan_id), {"savepoints": left})
    _fs(batch.commit, "manual_plans.delete_savepoint")
    _cache_put(owner, plan_id, {**meta, "savepoints": left})
    return {"savepoints": left}
