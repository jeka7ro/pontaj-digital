from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import func, case, and_, or_
from datetime import datetime, timedelta, date
import calendar
import unicodedata
from app.timezone import get_local_now, get_local_today, format_local_iso, DE_TZ
from typing import List, Optional
from pydantic import BaseModel

from app.database import get_db
from app.models import (
    Timesheet, TimesheetSegment, TimesheetLine, 
    User, Site, Activity, Team, Admin, ConstructionSite,
    GeofencePause, PayrollDailyEntry, PayrollProfile
)
from app.api.admin_auth import get_current_admin, oauth2_scheme
from app.api.auth import get_current_user

router = APIRouter()

# ============================================================================
# Pydantic Models
# ============================================================================

class ActivityInput(BaseModel):
    activity_id: str
    quantity: float
    notes: Optional[str] = None

class TimesheetCreate(BaseModel):
    date: str  # YYYY-MM-DD
    site_id: str
    check_in: str  # HH:MM
    check_out: str  # HH:MM
    break_duration: Optional[int] = 0  # minutes
    notes: Optional[str] = None
    activities: List[ActivityInput] = []

class TimesheetUpdate(BaseModel):
    check_in: Optional[str] = None
    check_out: Optional[str] = None
    break_duration: Optional[int] = None
    notes: Optional[str] = None
    activities: Optional[List[ActivityInput]] = None

class ApprovalAction(BaseModel):
    reason: Optional[str] = None

# ============================================================================
# Helper Functions
# ============================================================================

def get_approver_for_user(db: Session, user: User):
    """
    Determine who should approve this user's timesheet based on role hierarchy:
    - Worker → Team Lead
    - Team Lead → Site Manager  
    - Site Manager → Auto-approved (None)
    """
    if user.role.code == "SITE_MANAGER":
        return None  # Auto-approved
    elif user.role.code == "TEAM_LEAD":
        # Find site manager
        return db.query(User).filter(
            User.organization_id == user.organization_id,
            User.role.has(code="SITE_MANAGER"),
            User.is_active == True
        ).first()
    else:  # WORKER
        # Find team lead (if user is in a team)
        # For now, find any team lead
        return db.query(User).filter(
            User.organization_id == user.organization_id,
            User.role.has(code="TEAM_LEAD"),
            User.is_active == True
        ).first()

def can_approve_timesheet(approver: User, timesheet: Timesheet, db: Session):
    """Check if approver can approve this timesheet"""
    owner = timesheet.owner_user
    
    # Site Manager can approve Team Lead timesheets
    if approver.role.code == "SITE_MANAGER" and owner.role.code == "TEAM_LEAD":
        return True
    
    # Team Lead can approve Worker timesheets
    if approver.role.code == "TEAM_LEAD" and owner.role.code == "WORKER":
        return True
    
    return False

# ============================================================================
# Employee Endpoints
# ============================================================================

@router.get("/timesheets/")
def list_my_timesheets(
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """List my timesheets"""
    query = db.query(Timesheet).filter(
        Timesheet.owner_user_id == current_user.id
    )
    
    # Apply filters
    if date_from:
        query = query.filter(Timesheet.date >= datetime.strptime(date_from, "%Y-%m-%d").date())
    if date_to:
        query = query.filter(Timesheet.date <= datetime.strptime(date_to, "%Y-%m-%d").date())
    if status:
        query = query.filter(Timesheet.status == status)
    
    # Get total count
    total = query.count()
    
    # Order and paginate
    timesheets = query.order_by(Timesheet.date.desc()).offset((page - 1) * page_size).limit(page_size).all()
    
    # Format response
    results = []
    for ts in timesheets:
        # Get segments and calculate hours
        segments = db.query(TimesheetSegment).filter(TimesheetSegment.timesheet_id == ts.id).all()
        total_hours = 0.0
        for seg in segments:
            if seg.check_in_time and seg.check_out_time:
                delta = seg.check_out_time - seg.check_in_time
                hours = delta.total_seconds() / 3600
                if seg.break_start_time and seg.break_end_time:
                    break_delta = seg.break_end_time - seg.break_start_time
                    hours -= break_delta.total_seconds() / 3600
                # Subtract geofence pause time
                geo_pauses = db.query(GeofencePause).filter(GeofencePause.segment_id == seg.id).all()
                for gp in geo_pauses:
                    gp_end = gp.pause_end or get_local_now()
                    hours -= (gp_end - gp.pause_start).total_seconds() / 3600
                total_hours += max(0, hours)
        
        # Get activities count
        activities_count = db.query(TimesheetLine).filter(
            TimesheetLine.timesheet_id == ts.id
        ).count()
        
        results.append({
            "id": ts.id,
            "date": ts.date.isoformat() if ts.date else None,
            "status": ts.status,
            "total_hours": round(total_hours, 2),
            "activities_count": activities_count,
            "note_text": ts.note_text,
            "created_at": ts.created_at.isoformat() if ts.created_at else None
        })
    
    return {
        "timesheets": results,
        "total": total,
        "page": page,
        "page_size": page_size
    }


@router.get("/timesheets/{timesheet_id}")
def get_timesheet_details(
    timesheet_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get timesheet details with activities"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.organization_id == current_user.organization_id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    # Check ownership or approval rights
    if timesheet.owner_user_id != current_user.id:
        if not can_approve_timesheet(current_user, timesheet, db):
            raise HTTPException(status_code=403, detail="Not authorized to view this timesheet")
    
    # Get segments (batched lines, activities, sites)
    segments = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id == timesheet_id
    ).all()

    seg_ids = [s.id for s in segments]
    site_ids = list({s.site_id for s in segments if s.site_id})
    all_lines = db.query(TimesheetLine).filter(TimesheetLine.segment_id.in_(seg_ids)).all() if seg_ids else []
    act_ids = list({ln.activity_id for ln in all_lines if ln.activity_id})
    acts_map = {a.id: a for a in db.query(Activity).filter(Activity.id.in_(act_ids)).all()} if act_ids else {}
    sites_map = {st.id: st for st in db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all()} if site_ids else {}
    lines_by_seg = {}
    for ln in all_lines:
        lines_by_seg.setdefault(ln.segment_id, []).append(ln)

    segments_data = []
    for seg in segments:
        lines = lines_by_seg.get(seg.id, [])
        activities = [
            {
                "id": line.id,
                "activity_id": line.activity_id,
                "activity_name": acts_map[line.activity_id].name if line.activity_id in acts_map else None,
                "quantity": float(line.quantity_numeric),
                "unit_type": line.unit_type
            }
            for line in lines
        ]
        site = sites_map.get(seg.site_id)
        
        segments_data.append({
            "id": seg.id,
            "site_id": seg.site_id,
            "site_name": site.name if site else None,
            "check_in": seg.check_in_time.isoformat() if seg.check_in_time else None,
            "check_out": seg.check_out_time.isoformat() if seg.check_out_time else None,
            "break_start": seg.break_start_time.isoformat() if seg.break_start_time else None,
            "break_end": seg.break_end_time.isoformat() if seg.break_end_time else None,
            "activities": activities
        })
    
    return {
        "id": timesheet.id,
        "date": timesheet.date.isoformat() if timesheet.date else None,
        "status": timesheet.status,
        "note_text": timesheet.note_text,
        "segments": segments_data,
        "created_at": timesheet.created_at.isoformat() if timesheet.created_at else None,
        "updated_at": timesheet.updated_at.isoformat() if timesheet.updated_at else None
    }


@router.post("/timesheets/")
def create_timesheet(
    data: TimesheetCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Create new timesheet"""
    # Parse date
    timesheet_date = datetime.strptime(data.date, "%Y-%m-%d").date()
    
    # Verify site belongs to current user's organization
    valid_site = db.query(ConstructionSite).filter(
        ConstructionSite.id == data.site_id,
        ConstructionSite.organization_id == current_user.organization_id
    ).first()
    if not valid_site:
        raise HTTPException(status_code=404, detail="Site not found")

    # Check for duplicate (one timesheet per day per user)
    existing = db.query(Timesheet).filter(
        Timesheet.owner_user_id == current_user.id,
        Timesheet.date == timesheet_date
    ).first()
    
    if existing:
        raise HTTPException(status_code=400, detail="Timesheet already exists for this date")
    
    # Create timesheet
    timesheet = Timesheet(
        organization_id=current_user.organization_id,
        date=timesheet_date,
        owner_type="USER",
        owner_user_id=current_user.id,
        team_category="NO_TEAM",
        status="DRAFT",
        note_text=data.notes
    )
    db.add(timesheet)
    db.flush()
    
    # Create segment
    check_in_dt = datetime.strptime(f"{data.date} {data.check_in}", "%Y-%m-%d %H:%M")
    check_out_dt = datetime.strptime(f"{data.date} {data.check_out}", "%Y-%m-%d %H:%M")
    
    segment = TimesheetSegment(
        timesheet_id=timesheet.id,
        site_id=data.site_id,
        check_in_time=check_in_dt,
        check_out_time=check_out_dt
    )
    
    # Add break if specified
    if data.break_duration and data.break_duration > 0:
        # Assume break starts at 12:00
        break_start = datetime.strptime(f"{data.date} 12:00", "%Y-%m-%d %H:%M")
        break_end = break_start + timedelta(minutes=data.break_duration)
        segment.break_start_time = break_start
        segment.break_end_time = break_end
    
    db.add(segment)
    db.flush()
    
    # Add activities (scoped to organization)
    for activity_input in data.activities:
        activity = db.query(Activity).filter(
            Activity.id == activity_input.activity_id,
            Activity.organization_id == current_user.organization_id
        ).first()
        if not activity:
            continue
        
        line = TimesheetLine(
            timesheet_id=timesheet.id,
            segment_id=segment.id,
            activity_id=activity_input.activity_id,
            quantity_numeric=activity_input.quantity,
            unit_type=activity.unit_type
        )
        db.add(line)
    
    db.commit()
    db.refresh(timesheet)
    
    return {
        "id": timesheet.id,
        "status": timesheet.status,
        "date": timesheet.date.isoformat(),
        "message": "Timesheet created successfully"
    }


@router.put("/timesheets/{timesheet_id}")
def update_timesheet(
    timesheet_id: str,
    data: TimesheetUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Update timesheet (only if DRAFT)"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.owner_user_id == current_user.id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    if timesheet.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Can only edit DRAFT timesheets")
    
    # Update segment times
    segment = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id == timesheet_id
    ).first()
    
    if segment:
        if data.check_in:
            segment.check_in_time = datetime.strptime(
                f"{timesheet.date.isoformat()} {data.check_in}", "%Y-%m-%d %H:%M"
            )
        if data.check_out:
            segment.check_out_time = datetime.strptime(
                f"{timesheet.date.isoformat()} {data.check_out}", "%Y-%m-%d %H:%M"
            )
        if data.break_duration is not None:
            if data.break_duration > 0:
                break_start = datetime.strptime(f"{timesheet.date.isoformat()} 12:00", "%Y-%m-%d %H:%M")
                break_end = break_start + timedelta(minutes=data.break_duration)
                segment.break_start_time = break_start
                segment.break_end_time = break_end
            else:
                segment.break_start_time = None
                segment.break_end_time = None
    
    if data.notes is not None:
        timesheet.note_text = data.notes

    if data.activities is not None and segment:
        db.query(TimesheetLine).filter(TimesheetLine.segment_id == segment.id).delete()
        act_ids = [a.activity_id for a in data.activities if a.activity_id]
        acts_map = {
            a.id: a for a in db.query(Activity).filter(Activity.id.in_(act_ids)).all()
        } if act_ids else {}
        for activity_input in data.activities:
            activity = acts_map.get(activity_input.activity_id)
            if not activity:
                continue
            db.add(TimesheetLine(
                timesheet_id=timesheet.id,
                segment_id=segment.id,
                activity_id=activity_input.activity_id,
                quantity_numeric=activity_input.quantity,
                unit_type=activity.unit_type
            ))
    
    db.commit()
    
    return {"message": "Timesheet updated successfully"}


@router.post("/timesheets/{timesheet_id}/submit")
def submit_timesheet(
    timesheet_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Submit timesheet for approval"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.owner_user_id == current_user.id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    if timesheet.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Can only submit DRAFT timesheets")
    
    # Check if has activities
    activities_count = db.query(TimesheetLine).filter(
        TimesheetLine.timesheet_id == timesheet_id
    ).count()
    
    if activities_count == 0:
        raise HTTPException(status_code=400, detail="Cannot submit timesheet without activities")
    
    # Check if Site Manager (auto-approve)
    if current_user.role.code == "SITE_MANAGER":
        timesheet.status = "APPROVED"
        timesheet.locked_at = get_local_now()
        timesheet.locked_by_user_id = current_user.id
    else:
        timesheet.status = "SUBMITTED"
    
    db.commit()
    
    return {
        "status": timesheet.status,
        "message": "Timesheet submitted successfully" if timesheet.status == "SUBMITTED" else "Timesheet auto-approved"
    }


@router.delete("/timesheets/{timesheet_id}")
def delete_timesheet(
    timesheet_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Delete timesheet (only if DRAFT)"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.owner_user_id == current_user.id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    if timesheet.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Can only delete DRAFT timesheets")
    
    db.delete(timesheet)
    db.commit()
    
    return {"message": "Timesheet deleted successfully"}


# ============================================================================
# Manager/Admin Endpoints
# ============================================================================

@router.get("/admin/timesheets/pending")
def list_pending_timesheets(
    status: Optional[str] = Query("SUBMITTED"),
    site_id: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=100),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """List pending timesheets for approval (admin sees organization)"""
    query = db.query(Timesheet).filter(
        Timesheet.organization_id == current_admin.organization_id
    )
    if status:
        query = query.filter(Timesheet.status == status)
    if site_id:
        query = query.join(TimesheetSegment).filter(TimesheetSegment.site_id == site_id).distinct()
    
    # Apply filters
    if date_from:
        query = query.filter(Timesheet.date >= datetime.strptime(date_from, "%Y-%m-%d").date())
    if date_to:
        query = query.filter(Timesheet.date <= datetime.strptime(date_to, "%Y-%m-%d").date())
    
    total = query.count()
    
    timesheets = query.order_by(Timesheet.date.desc()).offset((page - 1) * page_size).limit(page_size).all()
    if not timesheets:
        return {"timesheets": [], "total": total, "page": page, "page_size": page_size}

    ts_ids = [ts.id for ts in timesheets]
    user_ids = list({ts.owner_user_id for ts in timesheets if ts.owner_user_id})
    users_map = {u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}

    all_segs = db.query(TimesheetSegment).filter(TimesheetSegment.timesheet_id.in_(ts_ids)).all()
    segs_by_ts = {}
    seg_ids = []
    for seg in all_segs:
        segs_by_ts.setdefault(seg.timesheet_id, []).append(seg)
        seg_ids.append(seg.id)

    all_geo = db.query(GeofencePause).filter(GeofencePause.segment_id.in_(seg_ids)).all() if seg_ids else []
    geo_by_seg = {}
    for gp in all_geo:
        geo_by_seg.setdefault(gp.segment_id, []).append(gp)

    act_counts = dict(
        db.query(TimesheetLine.timesheet_id, func.count(TimesheetLine.id))
        .filter(TimesheetLine.timesheet_id.in_(ts_ids))
        .group_by(TimesheetLine.timesheet_id)
        .all()
    )

    now_local = get_local_now()
    results = []
    for ts in timesheets:
        owner = users_map.get(ts.owner_user_id)
        segments = segs_by_ts.get(ts.id, [])
        total_hours = 0.0
        for seg in segments:
            if seg.check_in_time and seg.check_out_time:
                delta = seg.check_out_time - seg.check_in_time
                hours = delta.total_seconds() / 3600
                if seg.break_start_time and seg.break_end_time:
                    break_delta = seg.break_end_time - seg.break_start_time
                    hours -= break_delta.total_seconds() / 3600
                for gp in geo_by_seg.get(seg.id, []):
                    gp_end = gp.pause_end or now_local
                    hours -= (gp_end - gp.pause_start).total_seconds() / 3600
                total_hours += max(0, hours)

        results.append({
            "id": ts.id,
            "date": ts.date.isoformat() if ts.date else None,
            "employee_name": owner.full_name if owner else None,
            "employee_code": owner.employee_code if owner else None,
            "total_hours": round(total_hours, 2),
            "activities_count": int(act_counts.get(ts.id, 0)),
            "note_text": ts.note_text
        })
    
    return {
        "timesheets": results,
        "total": total,
        "page": page,
        "page_size": page_size
    }


@router.post("/admin/timesheets/{timesheet_id}/approve")
def approve_timesheet(
    timesheet_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Approve timesheet"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.organization_id == current_user.organization_id,
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    if timesheet.status != "SUBMITTED":
        raise HTTPException(status_code=400, detail="Can only approve SUBMITTED timesheets")
    
    # Check approval rights
    if not can_approve_timesheet(current_user, timesheet, db):
        raise HTTPException(status_code=403, detail="Not authorized to approve this timesheet")
    
    timesheet.status = "APPROVED"
    timesheet.locked_at = get_local_now()
    timesheet.locked_by_user_id = current_user.id
    
    db.commit()
    
    return {
        "status": "APPROVED",
        "message": "Timesheet approved successfully"
    }


@router.post("/admin/timesheets/{timesheet_id}/reject")
def reject_timesheet(
    timesheet_id: str,
    action: ApprovalAction,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Reject timesheet with reason"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.organization_id == current_user.organization_id,
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    if timesheet.status != "SUBMITTED":
        raise HTTPException(status_code=400, detail="Can only reject SUBMITTED timesheets")
    
    # Check approval rights
    if not can_approve_timesheet(current_user, timesheet, db):
        raise HTTPException(status_code=403, detail="Not authorized to reject this timesheet")
    
    timesheet.status = "DRAFT"  # Return to draft for editing
    timesheet.unlock_reason = action.reason or "Rejected by manager"
    timesheet.unlocked_at = get_local_now()
    timesheet.unlocked_by_user_id = current_user.id
    
    db.commit()
    
    return {
        "status": "DRAFT",
        "message": "Timesheet rejected and returned to draft"
    }

@router.get("/admin/timesheets/stats")
def get_timesheet_stats(
    site_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Get timesheet statistics for admin dashboard"""
    from datetime import datetime, timedelta
    
    today = get_local_today()
    week_start = today - timedelta(days=today.weekday())
    now = get_local_now()
    
    # Count all timesheets today
    ts_query = db.query(Timesheet).filter(
        Timesheet.organization_id == current_admin.organization_id,
        Timesheet.date == today,
        Timesheet.owner_type == "USER"
    )
    if site_id:
        ts_query = ts_query.join(TimesheetSegment).filter(TimesheetSegment.site_id == site_id).distinct()
    today_count = ts_query.count()
    
    # Total hours this week — BULK fetch
    week_ts_query = db.query(Timesheet).filter(
        Timesheet.organization_id == current_admin.organization_id,
        Timesheet.date >= week_start,
        Timesheet.owner_type == "USER"
    )
    if site_id:
        week_ts_query = week_ts_query.join(TimesheetSegment).filter(TimesheetSegment.site_id == site_id).distinct()
    week_timesheets = week_ts_query.all()
    
    total_hours_week = 0
    if week_timesheets:
        ts_ids = [ts.id for ts in week_timesheets]
        seg_query = db.query(TimesheetSegment).filter(TimesheetSegment.timesheet_id.in_(ts_ids))
        if site_id:
            seg_query = seg_query.filter(TimesheetSegment.site_id == site_id)
        all_segs = seg_query.all()
        for seg in all_segs:
            end_time = seg.check_out_time or now
            hours = (end_time - seg.check_in_time).total_seconds() / 3600
            if seg.break_start_time:
                break_end = seg.break_end_time or now
                hours -= (break_end - seg.break_start_time).total_seconds() / 3600
            total_hours_week += max(0, hours)
    
    total_users = db.query(func.count(User.id)).filter(
        User.organization_id == current_admin.organization_id,
        User.is_active == True,
    ).scalar()
    total_sites = db.query(func.count(ConstructionSite.id)).filter(
        ConstructionSite.organization_id == current_admin.organization_id,
        ConstructionSite.status == "active",
    ).scalar()
    
    return {
        "pending": today_count,
        "approved_today": today_count,
        "total_hours_week": round(total_hours_week, 1),
        "rejection_rate": 0,
        "total_users": total_users,
        "total_sites": total_sites
    }


_RO_MONTHS = [
    "", "Ianuarie", "Februarie", "Martie", "Aprilie", "Mai", "Iunie",
    "Iulie", "August", "Septembrie", "Octombrie", "Noiembrie", "Decembrie",
]


def _norm_site_text(val: Optional[str]) -> str:
    if not val:
        return ""
    s = unicodedata.normalize("NFKD", val).encode("ascii", "ignore").decode("ascii")
    return " ".join(s.lower().strip().split())


def _period_bounds(today: date, period: str, offset: int):
    if period == "month":
        total_months = today.year * 12 + (today.month - 1) + offset
        yr, mo_0 = divmod(total_months, 12)
        mo = mo_0 + 1
        start_date = date(yr, mo, 1)
        end_date = date(yr, mo, calendar.monthrange(yr, mo)[1])

        p_yr, p_mo_0 = divmod(total_months - 1, 12)
        p_mo = p_mo_0 + 1
        prev_start = date(p_yr, p_mo, 1)
        prev_end = date(p_yr, p_mo, calendar.monthrange(p_yr, p_mo)[1])
        period_label = f"{_RO_MONTHS[mo]} {yr}"
    else:
        this_monday = today - timedelta(days=today.weekday())
        start_date = this_monday + timedelta(days=offset * 7)
        end_date = start_date + timedelta(days=6)
        prev_start = start_date - timedelta(days=7)
        prev_end = start_date - timedelta(days=1)
        period_label = f"{start_date.strftime('%d.%m')} – {end_date.strftime('%d.%m.%Y')}"
    return start_date, end_date, prev_start, prev_end, period_label


def _compute_period_analytics(
    db: Session,
    org_id: str,
    prev_start: date,
    start_date: date,
    end_date: date,
    today: date,
    now: datetime,
    site_id: Optional[str] = None,
):
    """Single-pass aggregation for [prev_start .. end_date] returning daily series + selected-period breakdowns."""
    ts_query = db.query(Timesheet).filter(
        Timesheet.organization_id == org_id,
        Timesheet.date >= prev_start,
        Timesheet.date <= end_date,
        Timesheet.owner_type == "USER",
    )
    if site_id:
        ts_query = ts_query.join(TimesheetSegment).filter(TimesheetSegment.site_id == site_id).distinct()
    ts_rows = ts_query.all()

    ts_ids = [t.id for t in ts_rows]
    seg_q = db.query(TimesheetSegment).filter(TimesheetSegment.timesheet_id.in_(ts_ids)) if ts_ids else None
    if seg_q is not None and site_id:
        seg_q = seg_q.filter(TimesheetSegment.site_id == site_id)
    segs = seg_q.all() if seg_q is not None else []

    segs_by_ts = {}
    for seg in segs:
        segs_by_ts.setdefault(seg.timesheet_id, []).append(seg)

    site_ids = {seg.site_id for seg in segs if seg.site_id}
    if site_id:
        site_ids.add(site_id)
    sites_map = {
        s.id: s.name
        for s in db.query(ConstructionSite).filter(ConstructionSite.id.in_(list(site_ids))).all()
    } if site_ids else {}
    target_site_norm = _norm_site_text(sites_map.get(site_id)) if site_id else ""

    hours_by_day = {}
    workers_by_day = {}
    gps_seen_user_days = set()
    gps_seen_site_days = set()

    # Selected-period [start_date .. end_date] breakdowns
    site_hours = {}
    site_workers = {}
    worker_hours = {}
    worker_site_hours = {}
    worker_uid_by_key = {}
    worker_name_by_key = {}
    period_gps_days = set()
    today_segs = []
    period_segs = []
    period_ts_ids = []

    for ts in ts_rows:
        d = ts.date
        day_end = datetime(d.year, d.month, d.day, 23, 59, 59)
        max_end = now if d == today else day_end
        ts_segs = segs_by_ts.get(ts.id, [])
        uid = str(ts.owner_user_id)
        gps_seen_user_days.add((uid, d))
        workers_by_day.setdefault(d, set()).add(uid)
        in_current = start_date <= d <= end_date
        if in_current:
            period_ts_ids.append(ts.id)
            if ts_segs:
                period_gps_days.add(d)

        for seg in ts_segs:
            end_time = min(seg.check_out_time or max_end, max_end)
            hrs = (end_time - seg.check_in_time).total_seconds() / 3600
            if seg.break_start_time:
                break_end = min(seg.break_end_time or max_end, max_end)
                hrs -= (break_end - seg.break_start_time).total_seconds() / 3600
            hrs = max(0.0, hrs)
            hours_by_day[d] = hours_by_day.get(d, 0.0) + hrs
            sname = sites_map.get(seg.site_id, "") or "Necunoscut"
            sname_norm = _norm_site_text(sname)
            if sname_norm:
                gps_seen_site_days.add((uid, d, sname_norm))

            if in_current:
                period_segs.append((d, seg))
                if d == today:
                    today_segs.append(seg)
                site_hours[sname] = site_hours.get(sname, 0.0) + hrs
                site_workers.setdefault(sname, set()).add(uid)
                wkey = f"u:{uid}"
                worker_hours[wkey] = worker_hours.get(wkey, 0.0) + hrs
                worker_uid_by_key[wkey] = uid
                w_sites = worker_site_hours.setdefault(wkey, {})
                w_sites[sname] = w_sites.get(sname, 0.0) + hrs

    # Merge imported/manual PayrollDailyEntry hours using scalar projection + exact (month, day) filter
    month_day_clauses = []
    for y in range(prev_start.year, end_date.year + 1):
        for m in range(1, 13):
            last_day = calendar.monthrange(y, m)[1]
            m_start = date(y, m, 1)
            m_end = date(y, m, last_day)
            if m_end < prev_start or m_start > end_date:
                continue
            d_lo = max(1, prev_start.day if m_start < prev_start else 1)
            d_hi = min(last_day, end_date.day if m_end > end_date else last_day)
            month_day_clauses.append(
                and_(
                    PayrollDailyEntry.month == m_start.strftime("%Y-%m"),
                    PayrollDailyEntry.day >= d_lo,
                    PayrollDailyEntry.day <= d_hi,
                )
            )

    if month_day_clauses:
        entry_rows = (
            db.query(
                PayrollDailyEntry.month,
                PayrollDailyEntry.day,
                PayrollDailyEntry.work_value,
                PayrollDailyEntry.site_id,
                PayrollDailyEntry.site_name,
                PayrollDailyEntry.source,
                PayrollProfile.id,
                PayrollProfile.user_id,
                PayrollProfile.full_name,
            )
            .join(PayrollProfile, PayrollDailyEntry.profile_id == PayrollProfile.id)
            .filter(
                PayrollDailyEntry.organization_id == org_id,
                or_(*month_day_clauses),
                PayrollDailyEntry.work_value.isnot(None),
                PayrollDailyEntry.work_value.notin_(["", "0", "P", "CO", "CM", "ABS", "A", "S", "X"]),
            )
            .all()
        )
        for m_str, d_int, work_val, e_site_id, e_site_name, e_source, prof_id, prof_uid, prof_name in entry_rows:
            raw_val = (work_val or "").strip().replace(",", ".")
            try:
                hrs = float(raw_val)
            except ValueError:
                continue
            if hrs <= 0:
                continue

            try:
                yr_i, mo_i = int(m_str[:4]), int(m_str[5:7])
                d_obj = date(yr_i, mo_i, d_int)
            except (ValueError, TypeError):
                continue

            sname = (e_site_name or "").strip() or "Manual"
            snorm = _norm_site_text(sname)
            if site_id:
                if e_site_id != site_id and (not target_site_norm or target_site_norm[:7] != snorm[:7]):
                    continue

            uid_str = str(prof_uid) if prof_uid else ""
            if uid_str:
                if e_source == "gps" and (uid_str, d_obj) in gps_seen_user_days:
                    continue
                if snorm and (uid_str, d_obj, snorm) in gps_seen_site_days:
                    continue

            hours_by_day[d_obj] = hours_by_day.get(d_obj, 0.0) + hrs
            worker_key = uid_str or f"prof:{prof_id}"
            workers_by_day.setdefault(d_obj, set()).add(worker_key)

            if start_date <= d_obj <= end_date:
                site_hours[sname] = site_hours.get(sname, 0.0) + hrs
                site_workers.setdefault(sname, set()).add(worker_key)
                wkey = f"u:{uid_str}" if uid_str else f"prof:{prof_id}"
                worker_hours[wkey] = worker_hours.get(wkey, 0.0) + hrs
                if uid_str:
                    worker_uid_by_key[wkey] = uid_str
                if prof_name:
                    worker_name_by_key[wkey] = prof_name
                w_sites = worker_site_hours.setdefault(wkey, {})
                w_sites[sname] = w_sites.get(sname, 0.0) + hrs

    # Build prev & current daily series
    prev_series = []
    daily_series = []
    cur = prev_start
    while cur <= end_date:
        item = {
            "day": cur.strftime("%a"),
            "date": cur.strftime("%d/%m"),
            "iso_date": cur.isoformat(),
            "hours": round(hours_by_day.get(cur, 0.0), 1),
            "workers": len(workers_by_day.get(cur, ())),
        }
        if cur < start_date:
            prev_series.append(item)
        else:
            daily_series.append(item)
        cur += timedelta(days=1)

    # Top 5 performers in selected period
    top_keys = sorted(worker_hours.keys(), key=lambda k: worker_hours[k], reverse=True)[:5]
    top_uids = [worker_uid_by_key[k] for k in top_keys if k in worker_uid_by_key]
    users_info = {
        str(u.id): u
        for u in db.query(User.id, User.full_name, User.avatar_path).filter(User.id.in_(top_uids)).all()
    } if top_uids else {}
    top_performers = []
    for k in top_keys:
        uid = worker_uid_by_key.get(k)
        u_row = users_info.get(uid) if uid else None
        wname = (u_row.full_name if u_row else None) or worker_name_by_key.get(k) or "Muncitor"
        avatar = u_row.avatar_path if u_row else None
        w_sites = worker_site_hours.get(k, {})
        main_site = max(w_sites.keys(), key=lambda s: w_sites[s]) if w_sites else "—"
        top_performers.append({
            "worker_id": uid or k,
            "worker_name": wname,
            "avatar_path": avatar,
            "site_name": main_site,
            "hours": round(worker_hours[k], 1),
        })

    # Site distribution in selected period
    sites_list = [
        {
            "name": sname,
            "workers": len(site_workers.get(sname, ())),
            "hours": round(shrs, 1),
        }
        for sname, shrs in sorted(site_hours.items(), key=lambda kv: kv[1], reverse=True)
        if len(site_workers.get(sname, ())) > 0
    ]

    # Hourly breakdown: Today live if active, else period GPS hourly average (06:00..20:00)
    hourly_is_today = False
    hourly_data = []
    if len(today_segs) > 0 and (start_date <= today <= end_date):
        hourly_is_today = True
        for hour in range(6, min(now.hour + 1, 21)):
            hour_time = datetime(today.year, today.month, today.day, hour, 0)
            active = 0
            for seg in today_segs:
                end_t = seg.check_out_time or now
                if seg.check_in_time <= hour_time < end_t:
                    on_break = False
                    if seg.break_start_time:
                        be = seg.break_end_time or now
                        if seg.break_start_time <= hour_time < be:
                            on_break = True
                    if not on_break:
                        active += 1
            hourly_data.append({"hour": f"{hour}:00", "workers": active})
    elif period_segs:
        num_gps_days = max(1, len(period_gps_days))
        for hour in range(6, 21):
            hits = 0
            for d_seg, seg in period_segs:
                hour_time = datetime(d_seg.year, d_seg.month, d_seg.day, hour, 0)
                day_end = datetime(d_seg.year, d_seg.month, d_seg.day, 23, 59, 59)
                max_end = now if d_seg == today else day_end
                end_t = min(seg.check_out_time or max_end, max_end)
                if seg.check_in_time <= hour_time < end_t:
                    on_break = False
                    if seg.break_start_time:
                        be = min(seg.break_end_time or max_end, max_end)
                        if seg.break_start_time <= hour_time < be:
                            on_break = True
                    if not on_break:
                        hits += 1
            avg_workers = round(hits / num_gps_days, 1)
            hourly_data.append({"hour": f"{hour}:00", "workers": avg_workers})

    # Activities breakdown across selected period [start_date .. end_date]
    period_lines = db.query(TimesheetLine).filter(
        TimesheetLine.timesheet_id.in_(period_ts_ids)
    ).all() if period_ts_ids else []
    act_ids = list({line.activity_id for line in period_lines if line.activity_id})
    act_dict = {
        a.id: a.name
        for a in db.query(Activity).filter(Activity.id.in_(act_ids)).all()
    } if act_ids else {}
    activity_data = {}
    for line in period_lines:
        act_name = act_dict.get(line.activity_id)
        if act_name:
            if act_name not in activity_data:
                activity_data[act_name] = {"quantity": 0.0, "unit_type": line.unit_type or "buc"}
            activity_data[act_name]["quantity"] += float(line.quantity_numeric) if line.quantity_numeric else 0.0
    activities_list = sorted(
        [{"name": k, "quantity": round(v["quantity"], 1), "unit_type": v["unit_type"]} for k, v in activity_data.items()],
        key=lambda x: x["quantity"],
        reverse=True,
    )

    return {
        "daily": daily_series,
        "prev_daily": prev_series,
        "sites": sites_list,
        "top_performers": top_performers,
        "hourly": hourly_data,
        "hourly_is_today": hourly_is_today,
        "activities": activities_list,
        "today_workers": len({s.timesheet_id for s in today_segs}),
    }


@router.get("/admin/dashboard-stats")
def get_dashboard_stats(
    site_id: Optional[str] = None,
    period: str = Query("auto", pattern="^(auto|week|month)$"),
    offset: int = Query(0, ge=-120, le=0),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Comprehensive dashboard stats with selectable week/month breakdown and auto fallback to current month."""
    org_id = current_admin.organization_id
    today = get_local_today()
    now = get_local_now()

    resolved_period = "week" if period == "auto" else period
    resolved_offset = offset

    start_date, end_date, prev_start, prev_end, period_label = _period_bounds(today, resolved_period, resolved_offset)
    analytics = _compute_period_analytics(db, org_id, prev_start, start_date, end_date, today, now, site_id=site_id)
    period_total_hours = round(sum(d["hours"] for d in analytics["daily"]), 1)

    # Auto-fallback: if initial 7-day period has no data, automatically load current month (or previous month if also empty)
    if period == "auto" and period_total_hours <= 0:
        resolved_period = "month"
        resolved_offset = 0
        start_date, end_date, prev_start, prev_end, period_label = _period_bounds(today, "month", 0)
        analytics = _compute_period_analytics(db, org_id, prev_start, start_date, end_date, today, now, site_id=site_id)
        period_total_hours = round(sum(d["hours"] for d in analytics["daily"]), 1)
        if period_total_hours <= 0:
            resolved_offset = -1
            start_date, end_date, prev_start, prev_end, period_label = _period_bounds(today, "month", -1)
            analytics = _compute_period_analytics(db, org_id, prev_start, start_date, end_date, today, now, site_id=site_id)
            period_total_hours = round(sum(d["hours"] for d in analytics["daily"]), 1)

    prev_total_hours = round(sum(d["hours"] for d in analytics["prev_daily"]), 1)
    change_pct = round(((period_total_hours - prev_total_hours) / prev_total_hours * 100.0), 1) if prev_total_hours > 0 else 0.0

    return {
        "daily": analytics["daily"],
        "period": resolved_period,
        "offset": resolved_offset,
        "period_label": period_label,
        "total_hours": period_total_hours,
        "prev_total_hours": prev_total_hours,
        "change_pct": change_pct,
        "hourly": analytics["hourly"],
        "hourly_is_today": analytics["hourly_is_today"],
        "activities": analytics["activities"],
        "sites": analytics["sites"],
        "top_performers": analytics["top_performers"],
        "today_workers": analytics["today_workers"],
        "week_total_hours": period_total_hours,
    }



# ============================================================================
# Live Monitoring
# ============================================================================

@router.get("/admin/timesheets/active-workers")
def get_active_workers(
    site_id: Optional[str] = None,
    target_date: Optional[str] = None,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Get all workers who have a timesheet for a given date (defaults to today)"""
    from datetime import datetime
    
    query_date = date.fromisoformat(target_date) if target_date else get_local_today()
    now = get_local_now()
    
    # ── BULK FETCH 1: All timesheets for the date ──
    ts_query = db.query(Timesheet).filter(
        Timesheet.date == query_date,
        Timesheet.owner_type == "USER"
    )
    if site_id:
        ts_query = ts_query.join(TimesheetSegment).filter(TimesheetSegment.site_id == site_id)
    today_timesheets = ts_query.all()
    
    ts_ids = [ts.id for ts in today_timesheets]
    user_ids = list(set([ts.owner_user_id for ts in today_timesheets]))
    
    # ── BULK FETCH 2: All segments for these timesheets ──
    all_segments = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id.in_(ts_ids)
    ).order_by(TimesheetSegment.check_in_time.asc()).all() if ts_ids else []
    
    # Map segments by timesheet_id
    segs_by_ts = {}
    for seg in all_segments:
        segs_by_ts.setdefault(seg.timesheet_id, []).append(seg)
    
    # ── BULK FETCH 3: All users ──
    users_list = db.query(User).filter(User.id.in_(user_ids)).all() if user_ids else []
    users_dict = {u.id: u for u in users_list}
    
    # ── BULK FETCH 4: All sites ──
    site_ids = list(set([seg.site_id for seg in all_segments if seg.site_id]))
    sites_list = db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all() if site_ids else []
    sites_dict = {s.id: s for s in sites_list}
    
    # ── BULK FETCH 5: All geofence pauses for all segments ──
    seg_ids = [seg.id for seg in all_segments]
    all_geo_pauses = db.query(GeofencePause).filter(
        GeofencePause.segment_id.in_(seg_ids)
    ).all() if seg_ids else []
    geo_by_seg = {}
    for gp in all_geo_pauses:
        geo_by_seg.setdefault(gp.segment_id, []).append(gp)
    
    # ── BULK FETCH 6: All activity lines + activities ──
    all_lines = db.query(TimesheetLine).filter(
        TimesheetLine.timesheet_id.in_(ts_ids)
    ).all() if ts_ids else []
    act_ids = list(set([line.activity_id for line in all_lines if line.activity_id]))
    acts_list = db.query(Activity).filter(Activity.id.in_(act_ids)).all() if act_ids else []
    acts_dict = {a.id: a for a in acts_list}
    lines_by_ts = {}
    for line in all_lines:
        lines_by_ts.setdefault(line.timesheet_id, []).append(line)
    
    # ── AUTO CLOCK-OUT: close segments past site work_end_time ──
    needs_commit = False
    for ts in today_timesheets:
        ts_segs = segs_by_ts.get(ts.id, [])
        if not ts_segs:
            continue
        last_seg = ts_segs[-1]
        if last_seg.check_out_time:
            continue
        first_seg = ts_segs[0]
        site = sites_dict.get(first_seg.site_id)
        if site and site.work_end_time:
            site_close_dt = datetime.combine(query_date, site.work_end_time)
            if now > site_close_dt:
                for seg in ts_segs:
                    if not seg.check_out_time:
                        seg.check_out_time = site_close_dt
                        if seg.break_start_time and not seg.break_end_time:
                            seg.break_end_time = site_close_dt
                        # Close open geofence pauses
                        for gp in geo_by_seg.get(seg.id, []):
                            if not gp.pause_end:
                                gp.pause_end = site_close_dt
                        needs_commit = True
    
    if needs_commit:
        db.commit()
        # Re-fetch segments after auto-close
        all_segments = db.query(TimesheetSegment).filter(
            TimesheetSegment.timesheet_id.in_(ts_ids)
        ).order_by(TimesheetSegment.check_in_time.asc()).all() if ts_ids else []
        segs_by_ts = {}
        for seg in all_segments:
            segs_by_ts.setdefault(seg.timesheet_id, []).append(seg)
    
    # ── BUILD RESPONSE (in-memory, no more DB queries) ──
    active_workers = []
    
    for ts in today_timesheets:
        worker = users_dict.get(ts.owner_user_id)
        if not worker:
            continue
        
        ts_segs = segs_by_ts.get(ts.id, [])
        if not ts_segs:
            continue
        
        first_segment = ts_segs[0]
        last_segment = ts_segs[-1]
        site = sites_dict.get(first_segment.site_id)
        
        is_on_break = False
        is_outside_geofence = False
        total_worked = 0
        total_break = 0
        total_geofence_pause = 0
        all_checked_out = True
        
        for seg in ts_segs:
            if seg.check_out_time:
                seg_hours = (seg.check_out_time - seg.check_in_time).total_seconds() / 3600
            else:
                seg_hours = (now - seg.check_in_time).total_seconds() / 3600
                all_checked_out = False
            
            seg_break = 0
            if seg.break_start_time:
                if seg.break_end_time:
                    seg_break = (seg.break_end_time - seg.break_start_time).total_seconds() / 3600
                else:
                    seg_break = (now - seg.break_start_time).total_seconds() / 3600
                    is_on_break = True
            
            # Geofence pauses from pre-fetched data
            seg_geofence = 0
            seg_geos = geo_by_seg.get(seg.id, [])
            for gp in seg_geos:
                gp_end = gp.pause_end or now
                seg_geofence += (gp_end - gp.pause_start).total_seconds() / 3600
            
            # Check if currently outside geofence
            if not seg.check_out_time:
                for gp in seg_geos:
                    if not gp.pause_end:
                        is_outside_geofence = True
                        break
            
            total_worked += max(0, seg_hours - max(0, seg_break) - max(0, seg_geofence))
            total_break += max(0, seg_break)
            total_geofence_pause += max(0, seg_geofence)
        
        # GPS loss detection — doar daca a existat un ping anterior care s-a oprit
        gps_lost = False
        if not all_checked_out and last_segment and not last_segment.check_out_time:
            if last_segment.last_ping_at:
                # A trimis ping inainte — verificam daca s-a oprit
                since_last_ping = (now - last_segment.last_ping_at).total_seconds()
                gps_lost = since_last_ping > 300  # 5 minute fara ping = GPS pierdut
            # Daca nu a trimis NICIODATA un ping, nu marcam GPS pierdut
        
        # Determine status
        if all_checked_out:
            status = "terminat"
        elif is_outside_geofence:
            status = "geofence"
        elif gps_lost:
            status = "gps_pierdut"
        elif is_on_break:
            status = "pauză"
        else:
            status = "activ"
        
        # Activities from pre-fetched data
        activity_list = []
        for tl in lines_by_ts.get(ts.id, []):
            act = acts_dict.get(tl.activity_id)
            if act:
                activity_list.append({
                    "name": act.name,
                    "quantity": float(tl.quantity_numeric) if tl.quantity_numeric else 0,
                    "unit_type": tl.unit_type,
                    "added_at": str(tl.created_at) if tl.created_at else None
                })
        
        active_workers.append({
            "worker_id": worker.id,
            "worker_name": worker.full_name,
            "employee_code": worker.employee_code,
            "avatar_path": worker.avatar_path,
            "site_name": site.name if site else "Necunoscut",
            "site_id": site.id if site else None,
            "check_in_time": format_local_iso(first_segment.check_in_time),
            "check_out_time": format_local_iso(last_segment.check_out_time) if last_segment.check_out_time else None,
            "worked_hours": round(total_worked, 2),
            "break_hours": round(total_break, 2),
            "geofence_pause_hours": round(total_geofence_pause, 2),
            "is_on_break": is_on_break,
            "is_outside_geofence": is_outside_geofence,
            "gps_lost": gps_lost,
            "status": status,
            "latitude": first_segment.check_in_latitude,
            "longitude": first_segment.check_in_longitude,
            "activities": activity_list
        })
    
    # ── CALCULATE MISSING WORKERS ──
    from app.models import Role, LeaveRequest
    
    roles = db.query(Role).filter(~Role.code.in_(["ADMIN", "SUPER_ADMIN", "LOGISTICS"])).all()
    role_ids = [r.id for r in roles]
    
    active_field_users = db.query(User).filter(
        User.organization_id == current_admin.organization_id,
        User.is_active == True,
        User.role_id.in_(role_ids)
    ).all()
    
    leaves = db.query(LeaveRequest).filter(
        LeaveRequest.organization_id == current_admin.organization_id,
        LeaveRequest.status == "approved",
        LeaveRequest.start_date <= query_date,
        LeaveRequest.end_date >= query_date
    ).all()
    leave_user_ids = {l.user_id for l in leaves}
    
    # Fetch all sites in org to attach default site to missing workers
    all_sites_dict = {s.id: s.name for s in db.query(ConstructionSite).filter(ConstructionSite.organization_id == current_admin.organization_id).all()}
    
    # Find missing users
    missing_user_ids = [u.id for u in active_field_users if u.id not in user_ids and u.id not in leave_user_ids]
    
    # Find last known site for missing workers
    last_site_by_user = {}
    if missing_user_ids:
        from sqlalchemy import func, case, and_, or_
        subq = db.query(
            Timesheet.owner_user_id,
            func.max(Timesheet.date).label("max_date")
        ).filter(
            Timesheet.owner_user_id.in_(missing_user_ids),
            Timesheet.owner_type == "USER"
        ).group_by(Timesheet.owner_user_id).subquery()
        
        last_ts_query = db.query(Timesheet.owner_user_id, TimesheetSegment.site_id).join(
            subq, (Timesheet.owner_user_id == subq.c.owner_user_id) & (Timesheet.date == subq.c.max_date)
        ).join(
            TimesheetSegment, TimesheetSegment.timesheet_id == Timesheet.id
        ).filter(
            TimesheetSegment.site_id.isnot(None)
        ).all()
        
        for uid, sid in last_ts_query:
            if uid not in last_site_by_user:
                last_site_by_user[uid] = sid
    
    missing_workers = []
    for u in active_field_users:
        if u.id in missing_user_ids:
            assigned_site_id = u.site_id or last_site_by_user.get(u.id)
            missing_workers.append({
                "worker_id": u.id,
                "worker_name": u.full_name,
                "employee_code": u.employee_code,
                "avatar_path": u.avatar_path,
                "role_code": next((r.code for r in roles if r.id == u.role_id), "WORKER"),
                "site_name": all_sites_dict.get(assigned_site_id, "Fără șantier alocat")
            })

    return {
        "active_workers": active_workers,
        "missing_workers": missing_workers,
        "total_active": len([w for w in active_workers if w["status"] != "terminat"]),
        "total_today": len(active_workers),
        "total_missing": len(missing_workers),
        "timestamp": str(now)
    }


@router.get("/admin/timesheets/worker/{worker_id}/history")
def get_worker_history(
    worker_id: str,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Get a worker's personal info and full timesheet history"""
    from app.models import Role
    
    worker = db.query(User).filter(
        User.id == worker_id,
        User.organization_id == current_admin.organization_id,
    ).first()
    if not worker:
        raise HTTPException(status_code=404, detail="Worker not found")
    
    role = db.query(Role).filter(Role.id == worker.role_id).first()
    
    # Build timesheet query
    ts_query = db.query(Timesheet).filter(
        Timesheet.organization_id == current_admin.organization_id,
        Timesheet.owner_user_id == worker_id,
        Timesheet.owner_type == "USER"
    )
    
    if date_from:
        ts_query = ts_query.filter(Timesheet.date >= date.fromisoformat(date_from))
    if date_to:
        ts_query = ts_query.filter(Timesheet.date <= date.fromisoformat(date_to))
    
    timesheets = ts_query.order_by(Timesheet.date.desc()).limit(60).all()

    ts_ids = [ts.id for ts in timesheets]
    all_segments = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id.in_(ts_ids)
    ).order_by(TimesheetSegment.check_in_time.asc()).all() if ts_ids else []
    segs_by_ts = {}
    for seg in all_segments:
        segs_by_ts.setdefault(seg.timesheet_id, []).append(seg)

    site_ids = list({seg.site_id for seg in all_segments if seg.site_id})
    sites_dict = {
        s.id: s for s in db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all()
    } if site_ids else {}

    all_lines = db.query(TimesheetLine).filter(
        TimesheetLine.timesheet_id.in_(ts_ids)
    ).all() if ts_ids else []
    lines_by_ts = {}
    for tl in all_lines:
        lines_by_ts.setdefault(tl.timesheet_id, []).append(tl)

    act_ids = list({tl.activity_id for tl in all_lines if tl.activity_id})
    acts_dict = {
        a.id: a for a in db.query(Activity).filter(Activity.id.in_(act_ids)).all()
    } if act_ids else {}

    now = get_local_now()
    history = []
    total_worked_all = 0
    total_days = len(timesheets)

    for ts in timesheets:
        segments = segs_by_ts.get(ts.id, [])

        if not segments:
            continue

        first_seg = segments[0]
        last_seg = segments[-1]

        site = sites_dict.get(first_seg.site_id)

        total_worked = 0
        total_break = 0
        is_on_break = False
        all_checked_out = True

        for seg in segments:
            if seg.check_out_time:
                seg_hours = (seg.check_out_time - seg.check_in_time).total_seconds() / 3600
            else:
                seg_hours = (now - seg.check_in_time).total_seconds() / 3600
                all_checked_out = False

            seg_break = 0
            if seg.break_start_time:
                if seg.break_end_time:
                    seg_break = (seg.break_end_time - seg.break_start_time).total_seconds() / 3600
                else:
                    seg_break = (now - seg.break_start_time).total_seconds() / 3600
                    is_on_break = True

            total_worked += max(0, seg_hours - max(0, seg_break))
            total_break += max(0, seg_break)

        if all_checked_out:
            status = "terminat"
        elif is_on_break:
            status = "pauză"
        else:
            status = "activ"

        activities = []
        for tl in lines_by_ts.get(ts.id, []):
            act = acts_dict.get(tl.activity_id)
            if act:
                activities.append({
                    "name": act.name,
                    "quantity": float(tl.quantity_numeric) if tl.quantity_numeric else 0,
                    "unit_type": tl.unit_type,
                    "added_at": str(tl.created_at) if tl.created_at else None
                })
        
        total_worked_all += total_worked
        
        history.append({
            "date": str(ts.date),
            "site_name": site.name if site else "Necunoscut",
            "check_in": format_local_iso(first_seg.check_in_time) if first_seg.check_in_time else None,
            "check_out": format_local_iso(last_seg.check_out_time) if last_seg.check_out_time else None,
            "worked_hours": round(total_worked, 2),
            "break_hours": round(total_break, 2),
            "status": status,
            "activities": activities
        })
    
    return {
        "worker": {
            "id": worker.id,
            "full_name": worker.full_name,
            "employee_code": worker.employee_code,
            "phone": worker.phone,
            "email": worker.email,
            "address": worker.address,
            "birth_date": str(worker.birth_date) if worker.birth_date else None,
            "cnp": worker.cnp,
            "avatar_path": worker.avatar_path,
            "role_name": role.name if role else "Muncitor",
            "is_active": worker.is_active,
            "created_at": str(worker.created_at)
        },
        "history": history,
        "summary": {
            "total_days": total_days,
            "total_hours": round(total_worked_all, 2)
        }
    }


# ============================================================================
# Activity Management
# ============================================================================

@router.get("/activities/")
def list_activities(
    is_active: bool = Query(True),
    db: Session = Depends(get_db),
    token: str = Depends(oauth2_scheme)
):
    """List all active activities - supports both worker and admin auth"""
    from jose import jwt, JWTError
    from app.api.admin_auth import SECRET_KEY as ADMIN_SECRET_KEY, ALGORITHM as ADMIN_ALGORITHM
    from app.config import settings
    
    organization_id = None
    user_id = None
    
    # Try worker JWT first
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        user_id = payload.get("sub")
    except JWTError:
        # Try admin JWT
        try:
            payload = jwt.decode(token, ADMIN_SECRET_KEY, algorithms=[ADMIN_ALGORITHM])
            user_id = payload.get("sub")
        except JWTError:
            raise HTTPException(status_code=401, detail="Invalid token")
    
    if user_id:
        # Try as worker
        user = db.query(User).filter(User.id == user_id).first()
        if user:
            organization_id = user.organization_id
        else:
            # Try as admin
            admin = db.query(Admin).filter(Admin.id == user_id).first()
            if admin:
                organization_id = admin.organization_id
    
    if not organization_id:
        raise HTTPException(status_code=401, detail="Could not determine organization")
    
    # Get categories
    from app.models import ActivityCategory
    categories = db.query(ActivityCategory).filter(
        ActivityCategory.organization_id == organization_id,
        ActivityCategory.is_active == True
    ).order_by(ActivityCategory.sort_order).all()
    
    activities = db.query(Activity).filter(
        Activity.organization_id == organization_id,
        Activity.is_active == is_active
    ).order_by(Activity.sort_order).all()
    
    # Build grouped response
    grouped = []
    for cat in categories:
        cat_activities = [a for a in activities if a.category_id == cat.id]
        if not cat_activities:
            continue
        grouped.append({
            "id": cat.id,
            "name": cat.name,
            "color": cat.color,
            "sort_order": cat.sort_order,
            "activities": [
                {
                    "id": act.id,
                    "name": act.name,
                    "description": act.description,
                    "unit_type": act.unit_type,
                    "quantity_rules": act.quantity_rules,
                    "sort_order": act.sort_order,
                    "is_active": act.is_active,
                    "category_id": cat.id,
                    "category_name": cat.name,
                    "category_color": cat.color,
                }
                for act in cat_activities
            ]
        })
    
    # Also include uncategorized activities
    uncategorized = [a for a in activities if not a.category_id]
    if uncategorized:
        grouped.append({
            "id": None,
            "name": "Alte activități",
            "color": "#94a3b8",
            "sort_order": 999,
            "activities": [
                {
                    "id": act.id,
                    "name": act.name,
                    "description": act.description,
                    "unit_type": act.unit_type,
                    "quantity_rules": act.quantity_rules,
                    "sort_order": act.sort_order or 0,
                    "is_active": act.is_active,
                    "category_id": None,
                    "category_name": "Alte activități",
                    "category_color": "#94a3b8",
                }
                for act in uncategorized
            ]
        })
    
    # Flat list for backward compatibility
    flat_activities = [
        {
            "id": act.id,
            "name": act.name,
            "description": act.description,
            "unit_type": act.unit_type,
            "quantity_rules": act.quantity_rules,
            "is_active": act.is_active,
            "category_id": act.category_id,
            "category_name": act.category.name if act.category else None,
            "category_color": act.category.color if act.category else None,
        }
        for act in activities
    ]
    
    return {
        "categories": grouped,
        "activities": flat_activities
    }


@router.post("/timesheets/{timesheet_id}/activities")
def add_activity_to_timesheet(
    timesheet_id: str,
    activity: ActivityInput,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Add activity to timesheet"""
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == timesheet_id,
        Timesheet.owner_user_id == current_user.id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    if timesheet.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Can only add activities to DRAFT timesheets")
    
    # Get first segment
    segment = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id == timesheet_id
    ).first()
    
    if not segment:
        raise HTTPException(status_code=400, detail="No segment found for this timesheet")
    
    # Get activity (org-scoped)
    act = db.query(Activity).filter(
        Activity.id == activity.activity_id,
        Activity.organization_id == current_user.organization_id
    ).first()
    if not act:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    # Create line
    line = TimesheetLine(
        timesheet_id=timesheet_id,
        segment_id=segment.id,
        activity_id=activity.activity_id,
        quantity_numeric=activity.quantity,
        unit_type=act.unit_type
    )
    db.add(line)
    db.commit()
    db.refresh(line)
    
    return {
        "id": line.id,
        "message": "Activity added successfully"
    }


@router.delete("/timesheets/activities/{activity_id}")
def delete_activity_from_timesheet(
    activity_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Delete activity from timesheet"""
    line = db.query(TimesheetLine).filter(TimesheetLine.id == activity_id).first()
    
    if not line:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    # Check ownership
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == line.timesheet_id,
        Timesheet.owner_user_id == current_user.id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    if timesheet.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Can only delete activities from DRAFT timesheets")
    
    db.delete(line)
    db.commit()
    
    return {"message": "Activity deleted successfully"}

# ============================================================================
# Admin Activity Management
# ============================================================================

class ActivityCreate(BaseModel):
    name: str
    unit_type: str
    category_id: Optional[str] = None
    description: Optional[str] = None
    quantity_rules: Optional[str] = None
    sort_order: Optional[int] = 0
    is_active: bool = True

class ActivityUpdate(BaseModel):
    name: Optional[str] = None
    unit_type: Optional[str] = None
    category_id: Optional[str] = None
    description: Optional[str] = None
    quantity_rules: Optional[str] = None
    sort_order: Optional[int] = None
    is_active: Optional[bool] = None

@router.post("/admin/activities/")
def create_activity(
    data: ActivityCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Create new activity"""
    activity = Activity(
        organization_id=current_user.organization_id,
        name=data.name,
        unit_type=data.unit_type,
        category_id=data.category_id,
        description=data.description,
        quantity_rules=data.quantity_rules,
        sort_order=data.sort_order or 0,
        is_active=data.is_active
    )
    db.add(activity)
    db.commit()
    db.refresh(activity)
    
    return {
        "id": activity.id,
        "message": "Activity created successfully"
    }

@router.put("/admin/activities/{activity_id}")
def update_activity(
    activity_id: str,
    data: ActivityUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Update activity"""
    activity = db.query(Activity).filter(
        Activity.id == activity_id,
        Activity.organization_id == current_user.organization_id
    ).first()
    
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    if data.name is not None:
        activity.name = data.name
    if data.unit_type is not None:
        activity.unit_type = data.unit_type
    if data.category_id is not None:
        activity.category_id = data.category_id if data.category_id != "" else None
    if data.description is not None:
        activity.description = data.description
    if data.quantity_rules is not None:
        activity.quantity_rules = data.quantity_rules
    if data.sort_order is not None:
        activity.sort_order = data.sort_order
    if data.is_active is not None:
        activity.is_active = data.is_active
    
    db.commit()
    
    return {"message": "Activity updated successfully"}

@router.delete("/admin/activities/{activity_id}")
def delete_activity(
    activity_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Delete (deactivate) activity"""
    activity = db.query(Activity).filter(
        Activity.id == activity_id,
        Activity.organization_id == current_user.organization_id
    ).first()
    
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    
    # Check if activity is used in any timesheets
    usage_count = db.query(TimesheetLine).filter(
        TimesheetLine.activity_id == activity_id
    ).count()
    
    if usage_count > 0:
        # Don't delete, just deactivate
        activity.is_active = False
        db.commit()
        return {"message": f"Activity deactivated (used in {usage_count} timesheets)"}
    else:
        # Safe to delete
        db.delete(activity)
        db.commit()
        return {"message": "Activity deleted successfully"}

# ============================================================================
# Admin Activity Category Management
# ============================================================================

class CategoryCreate(BaseModel):
    name: str
    color: str = "#3b82f6"
    sort_order: int = 0

class CategoryUpdate(BaseModel):
    name: Optional[str] = None
    color: Optional[str] = None
    sort_order: Optional[int] = None
    is_active: Optional[bool] = None

@router.get("/admin/activity-categories/")
def list_activity_categories(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """List all activity categories with activity counts"""
    from app.models import ActivityCategory
    
    categories = db.query(ActivityCategory).filter(
        ActivityCategory.organization_id == current_admin.organization_id
    ).order_by(ActivityCategory.sort_order).all()
    
    cat_ids = [cat.id for cat in categories]
    counts_by_cat = {}
    if cat_ids:
        count_rows = (
            db.query(
                Activity.category_id,
                func.count(Activity.id),
                func.coalesce(func.sum(case((Activity.is_active == True, 1), else_=0)), 0),
            )
            .filter(Activity.category_id.in_(cat_ids))
            .group_by(Activity.category_id)
            .all()
        )
        counts_by_cat = {
            cid: (int(total_c or 0), int(active_c or 0))
            for cid, total_c, active_c in count_rows
        }

    result = []
    for cat in categories:
        activity_count, active_count = counts_by_cat.get(cat.id, (0, 0))
        result.append({
            "id": cat.id,
            "name": cat.name,
            "color": cat.color,
            "sort_order": cat.sort_order,
            "is_active": cat.is_active,
            "activity_count": activity_count,
            "active_activity_count": active_count
        })
    
    return {"categories": result}

@router.post("/admin/activity-categories/")
def create_activity_category(
    data: CategoryCreate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Create new activity category"""
    from app.models import ActivityCategory
    
    category = ActivityCategory(
        organization_id=current_admin.organization_id,
        name=data.name,
        color=data.color,
        sort_order=data.sort_order
    )
    db.add(category)
    db.commit()
    db.refresh(category)
    
    return {
        "id": category.id,
        "message": "Category created successfully"
    }

@router.put("/admin/activity-categories/{category_id}")
def update_activity_category(
    category_id: str,
    data: CategoryUpdate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Update activity category"""
    from app.models import ActivityCategory
    
    category = db.query(ActivityCategory).filter(
        ActivityCategory.id == category_id,
        ActivityCategory.organization_id == current_admin.organization_id
    ).first()
    
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    
    if data.name is not None:
        category.name = data.name
    if data.color is not None:
        category.color = data.color
    if data.sort_order is not None:
        category.sort_order = data.sort_order
    if data.is_active is not None:
        category.is_active = data.is_active
    
    db.commit()
    
    return {"message": "Category updated successfully"}

@router.delete("/admin/activity-categories/{category_id}")
def delete_activity_category(
    category_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Delete activity category (moves activities to uncategorized)"""
    from app.models import ActivityCategory
    
    category = db.query(ActivityCategory).filter(
        ActivityCategory.id == category_id,
        ActivityCategory.organization_id == current_admin.organization_id
    ).first()
    
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    
    # Move activities to uncategorized
    activities = db.query(Activity).filter(
        Activity.category_id == category_id
    ).all()
    for act in activities:
        act.category_id = None
    
    db.delete(category)
    db.commit()
    
    return {"message": f"Category deleted. {len(activities)} activities moved to uncategorized."}


# ============================================================================
# Overtime Approval
# ============================================================================

@router.put("/admin/timesheets/segments/{segment_id}/approve-overtime")
def approve_segment_overtime(
    segment_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Approve overtime for a timesheet segment"""
    segment = db.query(TimesheetSegment).filter(
        TimesheetSegment.id == segment_id
    ).first()
    
    if not segment:
        raise HTTPException(status_code=404, detail="Segment not found")
    
    # Verify it belongs to admin's org via timesheet
    timesheet = db.query(Timesheet).filter(
        Timesheet.id == segment.timesheet_id,
        Timesheet.organization_id == current_admin.organization_id
    ).first()
    
    if not timesheet:
        raise HTTPException(status_code=404, detail="Timesheet not found")
    
    segment.overtime_approved = True
    segment.overtime_approved_by = current_admin.id
    segment.overtime_approved_at = get_local_now()
    
    db.commit()
    
    return {
        "message": f"Overtime aprobat ({segment.overtime_minutes} minute)",
        "overtime_minutes": segment.overtime_minutes,
        "approved_by": current_admin.full_name
    }


@router.get("/admin/notifications/feed")
def get_notification_feed(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Get real-time event feed from today's activity"""
    from datetime import datetime
    
    today = get_local_today()
    now = get_local_now()
    
    # ── Bulk fetch all data in 4 queries ──
    today_timesheets = db.query(Timesheet).filter(
        Timesheet.organization_id == current_admin.organization_id,
        Timesheet.date == today,
        Timesheet.owner_type == "USER"
    ).all()
    
    if not today_timesheets:
        return {"events": [], "total": 0}
    
    ts_ids = [ts.id for ts in today_timesheets]
    user_ids = list(set([ts.owner_user_id for ts in today_timesheets]))
    
    users_list = db.query(User).filter(User.id.in_(user_ids)).all()
    users_dict = {u.id: u for u in users_list}
    
    all_segs = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id.in_(ts_ids)
    ).all()
    segs_by_ts = {}
    for seg in all_segs:
        segs_by_ts.setdefault(seg.timesheet_id, []).append(seg)
    
    site_ids = list(set([seg.site_id for seg in all_segs if seg.site_id]))
    sites_list = db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all() if site_ids else []
    sites_dict = {s.id: s for s in sites_list}
    
    events = []
    for ts in today_timesheets:
        worker = users_dict.get(ts.owner_user_id)
        if not worker:
            continue
        wname = worker.full_name or "Necunoscut"
        avatar = worker.avatar_path
        
        segments = segs_by_ts.get(ts.id, [])
        first_seg = segments[0] if segments else None
        site = sites_dict.get(first_seg.site_id) if first_seg else None
        site_name = site.name if site else "Necunoscut"
        
        for seg in segments:
            # Check-in event
            events.append({
                "type": "check_in",
                "icon": "🟢",
                "message": f"{wname} a intrat pe șantier",
                "detail": site_name,
                "time": format_local_iso(seg.check_in_time),
                "timestamp": seg.check_in_time.replace(tzinfo=DE_TZ).timestamp(),
                "worker_name": wname,
                "avatar_path": avatar
            })
            
            # Break start
            if seg.break_start_time:
                events.append({
                    "type": "break_start",
                    "icon": "☕",
                    "message": f"{wname} a intrat în pauză",
                    "detail": site_name,
                    "time": format_local_iso(seg.break_start_time),
                    "timestamp": seg.break_start_time.replace(tzinfo=DE_TZ).timestamp(),
                    "worker_name": wname,
                    "avatar_path": avatar
                })
            
            # Break end
            if seg.break_end_time:
                events.append({
                    "type": "break_end",
                    "icon": "🔄",
                    "message": f"{wname} a revenit din pauză",
                    "detail": site_name,
                    "time": format_local_iso(seg.break_end_time),
                    "timestamp": seg.break_end_time.replace(tzinfo=DE_TZ).timestamp(),
                    "worker_name": wname,
                    "avatar_path": avatar
                })
            
            # Check-out
            if seg.check_out_time:
                hours = (seg.check_out_time - seg.check_in_time).total_seconds() / 3600
                events.append({
                    "type": "check_out",
                    "icon": "🔴",
                    "message": f"{wname} a ieșit de pe șantier",
                    "detail": f"{site_name} — {round(hours, 1)}h",
                    "time": format_local_iso(seg.check_out_time),
                    "timestamp": seg.check_out_time.replace(tzinfo=DE_TZ).timestamp(),
                    "worker_name": wname,
                    "avatar_path": avatar
                })
    
    # Sort newest first
    events.sort(key=lambda e: e["timestamp"], reverse=True)
    
    return {
        "events": events[:50],
        "total": len(events)
    }


# ============================================================================
# Excel Export — Timesheets
# ============================================================================

@router.get("/admin/timesheets/export/excel")
def export_timesheets_excel(
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    site_id: Optional[str] = None,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Export timesheets to Excel (date range, optional site filter)"""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from fastapi.responses import StreamingResponse
    import io

    today = get_local_today()
    start = date.fromisoformat(date_from) if date_from else today - timedelta(days=30)
    end = date.fromisoformat(date_to) if date_to else today

    ts_query = db.query(Timesheet).filter(
        Timesheet.organization_id == current_admin.organization_id,
        Timesheet.date >= start,
        Timesheet.date <= end,
        Timesheet.owner_type == "USER"
    )

    timesheets = ts_query.order_by(Timesheet.date.desc()).all()

    ts_ids = [ts.id for ts in timesheets]
    user_ids = list({ts.owner_user_id for ts in timesheets if ts.owner_user_id})
    users_dict = {
        u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()
    } if user_ids else {}

    all_segments = (
        db.query(TimesheetSegment)
        .filter(TimesheetSegment.timesheet_id.in_(ts_ids))
        .order_by(TimesheetSegment.check_in_time.asc())
        .all()
    ) if ts_ids else []
    segments_by_ts = {}
    for seg in all_segments:
        segments_by_ts.setdefault(seg.timesheet_id, []).append(seg)

    site_ids = list({seg.site_id for seg in all_segments if seg.site_id})
    sites_dict = {
        s.id: s for s in db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all()
    } if site_ids else {}

    all_lines = (
        db.query(TimesheetLine).filter(TimesheetLine.timesheet_id.in_(ts_ids)).all()
    ) if ts_ids else []
    lines_by_ts = {}
    for ln in all_lines:
        lines_by_ts.setdefault(ln.timesheet_id, []).append(ln)

    act_ids = list({ln.activity_id for ln in all_lines if ln.activity_id})
    acts_dict = {
        a.id: a for a in db.query(Activity).filter(Activity.id.in_(act_ids)).all()
    } if act_ids else {}

    wb = Workbook()
    ws = wb.active
    ws.title = "Pontaje"

    # Header styling
    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill(start_color="2563EB", end_color="2563EB", fill_type="solid")
    thin_border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin')
    )

    headers = ["Data", "Angajat", "Cod", "Șantier", "Check-in", "Check-out", "Ore Lucrate", "Pauză (h)", "Status", "Activități"]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")
        cell.border = thin_border

    row = 2
    now = get_local_now()
    for ts in timesheets:
        worker = users_dict.get(ts.owner_user_id)
        segments = segments_by_ts.get(ts.id, [])

        if not segments:
            continue

        if site_id and not any(s.site_id == site_id for s in segments):
            continue

        first_seg = segments[0]
        last_seg = segments[-1]
        site = sites_dict.get(first_seg.site_id)

        total_worked = 0
        total_break = 0
        all_checked_out = True
        for seg in segments:
            if seg.check_out_time:
                seg_hours = (seg.check_out_time - seg.check_in_time).total_seconds() / 3600
            else:
                seg_hours = (now - seg.check_in_time).total_seconds() / 3600
                all_checked_out = False
            seg_break = 0
            if seg.break_start_time:
                be = seg.break_end_time or now
                seg_break = (be - seg.break_start_time).total_seconds() / 3600
            total_worked += max(0, seg_hours - max(0, seg_break))
            total_break += max(0, seg_break)

        # Activities
        lines = lines_by_ts.get(ts.id, [])
        act_strs = []
        for ln in lines:
            act = acts_dict.get(ln.activity_id)
            if act:
                qty = float(ln.quantity_numeric) if ln.quantity_numeric is not None else 0
                act_strs.append(f"{act.name}: {qty} {ln.unit_type}")

        status = "Terminat" if all_checked_out else "Activ"

        ws.cell(row=row, column=1, value=str(ts.date)).border = thin_border
        ws.cell(row=row, column=2, value=worker.full_name if worker else "N/A").border = thin_border
        ws.cell(row=row, column=3, value=worker.employee_code if worker else "N/A").border = thin_border
        ws.cell(row=row, column=4, value=site.name if site else "N/A").border = thin_border
        ws.cell(row=row, column=5, value=str(first_seg.check_in_time.strftime("%H:%M")) if first_seg.check_in_time else "").border = thin_border
        ws.cell(row=row, column=6, value=str(last_seg.check_out_time.strftime("%H:%M")) if last_seg.check_out_time else "—").border = thin_border
        ws.cell(row=row, column=7, value=round(total_worked, 2)).border = thin_border
        ws.cell(row=row, column=8, value=round(total_break, 2)).border = thin_border
        ws.cell(row=row, column=9, value=status).border = thin_border
        ws.cell(row=row, column=10, value="; ".join(act_strs) if act_strs else "—").border = thin_border
        row += 1

    # Auto-width
    for col in range(1, len(headers) + 1):
        max_len = max(len(str(ws.cell(row=r, column=col).value or "")) for r in range(1, row))
        ws.column_dimensions[ws.cell(row=1, column=col).column_letter].width = min(max_len + 4, 40)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    filename = f"pontaje_{start}_{end}.xlsx"
    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


# ============================================================================
# Excel Export — Activities
# ============================================================================

@router.get("/admin/activities/export/excel")
def export_activities_excel(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Export all activities catalog to Excel"""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from fastapi.responses import StreamingResponse
    from app.models import ActivityCategory
    import io

    categories = db.query(ActivityCategory).filter(
        ActivityCategory.organization_id == current_admin.organization_id
    ).order_by(ActivityCategory.sort_order).all()

    activities = db.query(Activity).filter(
        Activity.organization_id == current_admin.organization_id
    ).order_by(Activity.sort_order).all()

    wb = Workbook()
    ws = wb.active
    ws.title = "Activități"

    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill(start_color="7C3AED", end_color="7C3AED", fill_type="solid")
    thin_border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin')
    )

    headers = ["Categorie", "Activitate", "Descriere", "Unitate Măsură", "Ordine", "Status"]
    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")
        cell.border = thin_border

    cat_map = {c.id: c.name for c in categories}
    row = 2
    for act in activities:
        ws.cell(row=row, column=1, value=cat_map.get(act.category_id, "Necategorizat")).border = thin_border
        ws.cell(row=row, column=2, value=act.name).border = thin_border
        ws.cell(row=row, column=3, value=act.description or "").border = thin_border
        ws.cell(row=row, column=4, value=act.unit_type).border = thin_border
        ws.cell(row=row, column=5, value=act.sort_order or 0).border = thin_border
        ws.cell(row=row, column=6, value="Activ" if act.is_active else "Inactiv").border = thin_border
        row += 1

    for col in range(1, len(headers) + 1):
        max_len = max(len(str(ws.cell(row=r, column=col).value or "")) for r in range(1, row))
        ws.column_dimensions[ws.cell(row=1, column=col).column_letter].width = min(max_len + 4, 50)

    output = io.BytesIO()
    wb.save(output)
    output.seek(0)

    return StreamingResponse(
        output,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename=activitati.xlsx"}
    )
