from fastapi import APIRouter, Depends, HTTPException
from app.core.auth import admin_only, any_authenticated
from app.core.audit import log_activity
from app.core.departments import belongs_to_dept, scoped_doc_id, user_dept
from app.core.firebase import db, refresh_courses_cache
import logging

logger = logging.getLogger("block_config")
router = APIRouter()


@router.get("/")
def get_block_configs(semester: str = None, user=Depends(any_authenticated)):
    """
    Return all block configs for the user's department, optionally filtered by semester.
    Each doc: { program, yearLevel, semester, blocks, department }
    """
    is_admin = user.get("role") == "admin"
    coord_prog = user.get("coordinatorProgram")
    if not is_admin and not coord_prog:
        raise HTTPException(403, "Dean or Program Chair access required.")

    dept = user_dept(user)
    docs = db.collection("block_configs").stream()
    configs = [{**d.to_dict(), "id": d.id} for d in docs]
    configs = [c for c in configs if belongs_to_dept(c, dept)]
    if semester:
        configs = [c for c in configs if c.get("semester") == semester]
    if not is_admin:
        configs = [c for c in configs if c.get("program") == coord_prog]
    return configs


@router.post("/")
def save_block_configs(data: dict, user=Depends(any_authenticated)):
    """
    Save/update a batch of block configs.
    Expects: { "configs": [ { program, yearLevel, semester, blocks }, ... ] }
    """
    is_admin = user.get("role") == "admin"
    coord_prog = user.get("coordinatorProgram")
    if not is_admin and not coord_prog:
        raise HTTPException(403, "Dean or Program Chair access required.")

    dept = user_dept(user)
    configs = data.get("configs", [])
    if not configs:
        raise HTTPException(400, "No configs provided.")

    batch = db.batch()
    saved = 0
    chg = []
    progs_touched = set()

    for cfg in configs:
        program   = cfg.get("program", "").strip()
        year      = cfg.get("yearLevel")
        semester  = cfg.get("semester", "").strip()
        blocks    = cfg.get("blocks")

        if not program or not year or not semester or blocks is None:
            continue

        if not is_admin and program != coord_prog:
            continue

        doc_id = scoped_doc_id(f"{program}_{year}_{semester}", dept)
        ref = db.collection("block_configs").document(doc_id)
        old_snap = ref.get()
        old_blocks = (old_snap.to_dict() or {}).get("blocks") if old_snap.exists else None
        new_blocks = int(blocks)
        if old_blocks != new_blocks:
            chg.append({
                "field": f"{program}_{year}",
                "label": f"{program} Y{int(year)} ({semester})",
                "from": str(old_blocks) if old_blocks is not None else "—",
                "to": str(new_blocks),
            })
            progs_touched.add(program)
        batch.set(ref, {
            "program":    program,
            "yearLevel":  int(year),
            "semester":   semester,
            "blocks":     new_blocks,
            "department": dept,
        })
        saved += 1

    try:
        if saved > 0:
            batch.commit()
    except Exception as exc:
        logger.exception("Block config batch commit failed")
        raise HTTPException(500, f"Database error: {exc}")

    if chg:
        single_prog = next(iter(progs_touched)) if len(progs_touched) == 1 else (None if is_admin else coord_prog)
        log_activity(
            "BLOCK_CONFIG_UPDATED", user, "courses",
            f"{single_prog} block config" if single_prog else "Block config",
            dept, changes=chg, program=single_prog, entity_type="course",
        )

    return {"saved": saved}


@router.post("/apply")
def apply_block_configs(data: dict, user=Depends(any_authenticated)):
    """
    Apply saved block configs to all matching courses.
    Expects: { "semester": "1st Semester" }
    Updates course.blocks for every matching (program, yearLevel, semester) group.
    """
    is_admin = user.get("role") == "admin"
    coord_prog = user.get("coordinatorProgram")
    if not is_admin and not coord_prog:
        raise HTTPException(403, "Dean or Program Chair access required.")

    semester = data.get("semester")
    if not semester:
        raise HTTPException(400, "Semester is required.")

    dept = user_dept(user)
    # Load configs for this semester & department
    configs_docs = db.collection("block_configs").stream()
    config_map = {}
    for d in configs_docs:
        cfg = d.to_dict()
        if not belongs_to_dept(cfg, dept):
            continue
        if cfg.get("semester") == semester:
            key = f"{cfg['program']}_{cfg['yearLevel']}"
            config_map[key] = int(cfg.get("blocks", 1))

    if not config_map:
        return {"updated": 0, "message": "No block configs found for this semester."}

    # Load all courses for this semester & department
    course_docs = list(db.collection("courses").stream())
    batch = db.batch()
    updated = 0

    for doc in course_docs:
        course = doc.to_dict()
        if not belongs_to_dept(course, dept):
            continue
        if course.get("semester", "1st Semester") != semester:
            continue
            
        program = course.get("program", "")
        if not is_admin and program != coord_prog:
            continue

        key = f"{program}_{course.get('yearLevel', 1)}"
        if key in config_map:
            new_blocks = config_map[key]
            if course.get("blocks") != new_blocks:
                batch.update(doc.reference, {"blocks": new_blocks})
                updated += 1

    try:
        if updated > 0:
            batch.commit()
            log_activity(
                "BLOCK_CONFIG_APPLIED", user, "courses",
                f"{semester} blocks", dept,
                details=f"Applied block counts to {updated} course(s) for {semester}",
                program=None if is_admin else coord_prog, entity_type="course",
            )
            refresh_courses_cache()
    except Exception as exc:
        logger.exception("Apply block config failed")
        raise HTTPException(500, f"Database error: {exc}")

    return {"updated": updated}
