from pydantic import BaseModel
from typing import List, Optional


class Specialization(BaseModel):
    courseCode: str
    title: Optional[str] = None   # human-readable course name (e.g. "Data Structures")
    courseTitle: Optional[str] = None   # kept so Excel-imported titles survive a save
    rating: int
    isUnmatched: Optional[bool] = False
    priority: Optional[bool] = False    # assigner favors this faculty for this course


class Deloading(BaseModel):
    label: str = ""               # e.g. "Program Chair", "Research", "Extension"
    units: float = 0.0


class Faculty(BaseModel):
    name: str
    firstName: Optional[str] = None
    lastName: Optional[str] = None
    email: Optional[str] = None
    status: str = "full-time"
    AcademicRank: Optional[str] = None
    Department: Optional[str] = None
    Educational_attainment: Optional[str] = None
    SexAtBirth: Optional[str] = None
    units: float = 0.0
    max_units: float = 21.0
    specializations: List[Specialization] = []
    deloading: List[Deloading] = []   # non-teaching units counted against load
    preferredDays: List[str] = []
    preferredTimeStart: float = 7.0
    preferredTimeEnd: float = 21.0
    maxConsecutiveHours: float = 4.0
    archived: bool = False
    coordinatorProgram: Optional[str] = None  # e.g. "BSCS", "BSIT", "BSEMC"
    panelColor: Optional[str] = None  # hex color for faculty panel customization, e.g. "#7C3AED"


class FacultyUpdate(BaseModel):
    # Identity / profile
    name: Optional[str] = None
    firstName: Optional[str] = None
    lastName: Optional[str] = None
    email: Optional[str] = None

    # Employment
    status: Optional[str] = None
    AcademicRank: Optional[str] = None
    Department: Optional[str] = None
    Educational_attainment: Optional[str] = None
    SexAtBirth: Optional[str] = None

    # Load
    max_units: Optional[float] = None
    units: Optional[float] = None

    # Specializations
    specializations: Optional[List[Specialization]] = None

    # Deloading / designations
    deloading: Optional[List[Deloading]] = None

    # Schedule preferences
    preferredDays: Optional[List[str]] = None
    preferredTimeStart: Optional[float] = None
    preferredTimeEnd: Optional[float] = None

    # Soft-delete / archive
    archived: Optional[bool] = None
    
    # Coordinator assignment
    coordinatorProgram: Optional[str] = None

    # Panel color customization
    panelColor: Optional[str] = None