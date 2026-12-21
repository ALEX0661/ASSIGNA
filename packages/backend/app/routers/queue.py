import uuid
from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from google.cloud import firestore

from app.core.auth import admin_only, any_authenticated
from app.core.departments import belongs_to_dept, user_dept
from app.core.firebase import db
from app.core.audit import log_audit_event

router = APIRouter()

class CreateQueueRequest(BaseModel):
    semester: str
    academicYear: str
    queue: List[str]

class ReorderRequest(BaseModel):
    queue: List[str]

def _get_queue_or_404(queue_id: str, dept: str | None = None):
    doc_ref = db.collection("coordinator_queues").document(queue_id)
    doc = doc_ref.get()
    if not doc.exists:
        raise HTTPException(status_code=404, detail="Queue not found")
    data = doc.to_dict()
    if dept is not None and not belongs_to_dept(data, dept):
        raise HTTPException(status_code=403, detail="Queue belongs to another department")
    return doc_ref, data

def _advance_to_next(queue_data: dict):
    queue = queue_data.get("queue", [])
    program_status = queue_data.get("programStatus", {})
    current_index = queue_data.get("currentTurnIndex", 0)
    
    # Self-healing guard: mirrors approval.py's _advance_queue. If the
    # outgoing program is still marked "active" here, whoever called this
    # forgot to set its resulting status first — default it to "skipped"
    # instead of leaving it stuck "active" forever.
    if 0 <= current_index < len(queue):
        outgoing = queue[current_index]
        if program_status.get(outgoing) == "active":
            program_status[outgoing] = "skipped"

    n = len(queue)
    next_index = -1

    if n > 0:
        # Pass 1: anyone still "waiting" further ahead.
        for offset in range(1, n + 1):
            i = (current_index + offset) % n
            if program_status.get(queue[i]) == "waiting":
                next_index = i
                break

        # Pass 2: nobody's "waiting" anymore -- loop back around and give
        # "skipped" programs another turn instead of ending the queue the
        # moment everyone's been skipped once. A program only stops
        # getting turns once it's "approved" (or the admin manually
        # finishes the queue via /finish) -- skipped is a retry state,
        # not a terminal one.
        if next_index == -1:
            for offset in range(1, n + 1):
                i = (current_index + offset) % n
                if program_status.get(queue[i]) == "skipped":
                    next_index = i
                    break

    if next_index != -1:
        program_status[queue[next_index]] = "active"
        queue_data["currentTurnIndex"] = next_index
        queue_data["programStatus"] = program_status
    else:
        # Truly nothing left to give a turn to (everyone "approved", or
        # the queue is empty) -- only now does it auto-complete.
        queue_data["programStatus"] = program_status
        queue_data["status"] = "completed"
        
    return queue_data

@router.post("/create")
def create_queue(req: CreateQueueRequest, user: dict = Depends(admin_only)):
    dept = user_dept(user)
    active_queues = [
        d for d in db.collection("coordinator_queues").where(filter=firestore.FieldFilter("status", "==", "active")).get()
        if belongs_to_dept(d.to_dict(), dept)
    ]
    if active_queues:
        raise HTTPException(status_code=400, detail="An active queue already exists")

    # Prevent creating queue if a finalized schedule for this term already exists in this department
    published_schedules = [
        d for d in db.collection("final_schedules")
            .where("semester", "==", req.semester)
            .where("academicYear", "==", req.academicYear)
            .where("finalized", "==", True)
            .get()
        if belongs_to_dept(d.to_dict(), dept)
    ]
    if published_schedules:
        raise HTTPException(
            status_code=400, 
            detail=f"A finalized schedule for {req.semester} {req.academicYear} is already published. Unpublish it first to start a new queue."
        )

    # Prevent creating duplicate queues for the same term in this department
    existing_queues = [
        d for d in db.collection("coordinator_queues")
            .where("semester", "==", req.semester)
            .where("academicYear", "==", req.academicYear)
            .get()
        if belongs_to_dept(d.to_dict(), dept)
    ]
    if existing_queues:
        raise HTTPException(status_code=400, detail=f"A queue for {req.semester} {req.academicYear} already exists. Please delete it first if you want to start over.")
        
    queue_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    
    program_status = {}
    for i, prog in enumerate(req.queue):
        program_status[prog] = "active" if i == 0 else "waiting"
        
    queue_data = {
        "queueId": queue_id,
        "department": dept,
        "semester": req.semester,
        "academicYear": req.academicYear,
        "queue": req.queue,
        "currentTurnIndex": 0 if req.queue else -1,
        "programStatus": program_status,
        "status": "active" if req.queue else "completed",
        "createdBy": user.get("uid", ""),
        "createdAt": now,
        "updatedAt": now
    }
    
    db.collection("coordinator_queues").document(queue_id).set(queue_data)
    log_audit_event(queue_id, "QUEUE_CREATED", user, details=f"Created master schedule queue for {req.semester} {req.academicYear}")
    return queue_data

@router.get("/list")
def list_queues(user: dict = Depends(admin_only)):
    dept = user_dept(user)
    docs = db.collection("coordinator_queues") \
        .order_by("createdAt", direction=firestore.Query.DESCENDING) \
        .stream()
    out = []
    for doc in docs:
        data = doc.to_dict()
        if belongs_to_dept(data, dept):
            out.append(data)
            if len(out) >= 20:
                break
    return out

@router.get("/{queue_id}/audit-logs")
def get_queue_audit_logs(queue_id: str, limit: int = 50, user: dict = Depends(any_authenticated)):
    _get_queue_or_404(queue_id, user_dept(user))
    docs = db.collection("coordinator_queues").document(queue_id).collection("audit_logs") \
        .order_by("timestamp", direction=firestore.Query.DESCENDING) \
        .limit(limit) \
        .get()
    return [doc.to_dict() for doc in docs]

@router.get("/{queue_id}")
def get_queue(queue_id: str, user: dict = Depends(admin_only)):
    _, queue_data = _get_queue_or_404(queue_id, user_dept(user))
    return queue_data

@router.patch("/{queue_id}/reorder")
def reorder_queue(queue_id: str, req: ReorderRequest, user: dict = Depends(admin_only)):
    doc_ref, queue_data = _get_queue_or_404(queue_id, user_dept(user))
    
    if queue_data.get("status") != "active":
        raise HTTPException(status_code=400, detail="Cannot reorder a completed queue")
        
    original_queue = queue_data.get("queue", [])
    program_status = queue_data.get("programStatus", {})
    
    waiting_programs_in_req = [p for p in req.queue if p in program_status and program_status[p] == "waiting"]
    all_waiting_programs = [p for p in original_queue if program_status.get(p) == "waiting"]
    
    for p in all_waiting_programs:
        if p not in waiting_programs_in_req:
            waiting_programs_in_req.append(p)
            
    new_queue = []
    waiting_idx = 0
    for p in original_queue:
        if program_status.get(p) != "waiting":
            new_queue.append(p)
        else:
            new_queue.append(waiting_programs_in_req[waiting_idx])
            waiting_idx += 1
            
    current_index = queue_data.get("currentTurnIndex", -1)
    active_program = original_queue[current_index] if 0 <= current_index < len(original_queue) else None
    
    if active_program and active_program in new_queue:
        queue_data["currentTurnIndex"] = new_queue.index(active_program)
        
    queue_data["queue"] = new_queue
    queue_data["updatedAt"] = datetime.now(timezone.utc).isoformat()
    
    doc_ref.set(queue_data)
    log_audit_event(queue_id, "QUEUE_REORDERED", user, details="Reordered the waiting programs in the queue")
    return queue_data

@router.post("/{queue_id}/skip/{program}")
def skip_program(queue_id: str, program: str, user: dict = Depends(admin_only)):
    doc_ref, queue_data = _get_queue_or_404(queue_id, user_dept(user))
    
    if queue_data.get("status") != "active":
        raise HTTPException(status_code=400, detail="Queue is not active")
        
    program_status = queue_data.get("programStatus", {})
    if program not in program_status:
        raise HTTPException(status_code=404, detail="Program not found in queue")
        
    current_status = program_status[program]
    # Same override-vs-review-backlog issue as /advance: this would let
    # you skip a program that already submitted (discarding a pending
    # review) or is mid-generate (orphaning a running solve), since the
    # frontend hiding the Skip button for those states doesn't stop a
    # direct call here.
    if current_status == "submitted":
        raise HTTPException(status_code=400, detail=f"{program} has a schedule awaiting your review — approve or reject it instead of skipping them")
    if current_status == "generating":
        raise HTTPException(status_code=400, detail=f"{program} is still generating a schedule — wait for it to finish (or cancel it) before skipping")
    if current_status == "approved":
        raise HTTPException(status_code=400, detail=f"{program} has already been approved")

    program_status[program] = "skipped"
    
    current_idx = queue_data.get("currentTurnIndex", -1)
    active_program = queue_data.get("queue", [])[current_idx] if 0 <= current_idx < len(queue_data.get("queue", [])) else None
    
    if program == active_program or current_status == "active":
        queue_data = _advance_to_next(queue_data)
        
    queue_data["updatedAt"] = datetime.now(timezone.utc).isoformat()
    doc_ref.set(queue_data)
    log_audit_event(queue_id, "PROGRAM_SKIPPED", user, target_program=program, details=f"Skipped {program}'s turn")
    return queue_data

@router.post("/{queue_id}/advance")
def advance_queue(queue_id: str, user: dict = Depends(admin_only)):
    doc_ref, queue_data = _get_queue_or_404(queue_id, user_dept(user))
    
    if queue_data.get("status") != "active":
        raise HTTPException(status_code=400, detail="Queue is already completed")
        
    current_idx = queue_data.get("currentTurnIndex", 0)
    queue = queue_data.get("queue", [])
    program_status = queue_data.get("programStatus", {})
    
    if 0 <= current_idx < len(queue):
        active_prog = queue[current_idx]
        active_status = program_status.get(active_prog)
        # "Advance Queue" is a manual override for a stuck/unresponsive
        # coordinator, not a way to clear a review backlog. It used to
        # accept "generating" and "submitted" too, so clicking it while
        # someone's solve was mid-run or their schedule was sitting in
        # your review queue would force-mark them "skipped" — discarding
        # a submission you hadn't reviewed yet, or orphaning a solve that
        # was still running. Submitted schedules should move the queue
        # forward via approve/reject (approval.py already advances the
        # queue on approval); a running solve should be left to finish
        # or cancelled explicitly instead of being skipped out from under it.
        if active_status in ("active", "waiting"):
            program_status[active_prog] = "skipped"
        elif active_status == "submitted":
            raise HTTPException(status_code=400, detail=f"{active_prog} has a schedule awaiting your review — approve or reject it instead of advancing past it")
        elif active_status == "generating":
            raise HTTPException(status_code=400, detail=f"{active_prog} is still generating a schedule — wait for it to finish (or cancel it) before advancing")
            
    queue_data = _advance_to_next(queue_data)
    queue_data["updatedAt"] = datetime.now(timezone.utc).isoformat()
    
    doc_ref.set(queue_data)
    log_audit_event(queue_id, "QUEUE_ADVANCED", user, target_program=active_prog if "active_prog" in locals() else None, details="Manually advanced the queue")
    return queue_data

@router.delete("/{queue_id}")
def delete_queue(queue_id: str, user: dict = Depends(admin_only)):
    doc_ref, queue_data = _get_queue_or_404(queue_id, user_dept(user))

    # A queue whose master schedule was already finalized (see
    # approval.py's /master/{queue_id}/finalize) is a published term --
    # deleting the queue itself is just cleaning up the turn-order
    # bookkeeping, it should NOT reach back and unpublish that work.
    # Only unwind approvals / drop the master doc for a queue that's
    # still "building" (never finalized).
    masters = db.collection("master_schedules").where("queueId", "==", queue_id).get()
    is_finalized = any(m.to_dict().get("status") == "finalized" for m in masters)

    if not is_finalized:
        # 1. Reset all submitted/approved schedules associated with this queue
        schedules = db.collection("coordinator_schedules").where("queueId", "==", queue_id).get()
        for sched in schedules:
            data = sched.to_dict()
            old_status = data.get("status")
            update_data = {
                "status": "draft",
                "queueId": None,
                "submittedAt": None,
                "approvedAt": None,
            }

            if old_status in ["submitted", "approved"]:
                update_data["unfinalizedNote"] = f"Dean deleted the scheduling queue, returning this {old_status} schedule to draft."
            else:
                update_data["unfinalizedNote"] = None

            sched.reference.update(update_data)

        # 2. Delete the master schedule associated with this queue (if any)
        for master in masters:
            master.reference.delete()
    else:
        # Master is finalized -- just detach it from the queue we're
        # about to delete so it doesn't dangle on a stale queueId. Leave
        # its status, events, and the coordinator schedules alone.
        for master in masters:
            master.reference.update({"queueId": None})

    # 3. Delete the audit logs subcollection
    audit_logs = doc_ref.collection("audit_logs").get()
    for log in audit_logs:
        log.reference.delete()
        
    # 4. Finally, delete the queue itself
    doc_ref.delete()
    return {"message": "Queue deleted successfully"}

@router.post("/{queue_id}/finish")
def finish_queue(queue_id: str, user: dict = Depends(admin_only)):
    """Manual admin override to end a queue regardless of where turns are.
    Needed because the queue no longer auto-completes just because every
    program has been skipped at least once (see _advance_to_next) -- that
    used to end the queue permanently even though nobody had an approved
    schedule yet. This gives the admin an explicit way to stop things
    (e.g. "we're out of time this term, lock it in as-is")."""
    doc_ref, queue_data = _get_queue_or_404(queue_id, user_dept(user))
    if queue_data.get("status") == "completed":
        raise HTTPException(status_code=400, detail="Queue is already completed")
    queue_data["status"] = "completed"
    queue_data["updatedAt"] = datetime.now(timezone.utc).isoformat()
    doc_ref.set(queue_data)
    log_audit_event(queue_id, "QUEUE_FINISHED", user, details="Manually finished the queue")
    return queue_data