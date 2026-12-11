from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List, Optional
from pydantic import BaseModel
from datetime import datetime

from app.database import get_db
from app.models import User, Alert, AlertAcknowledgement, ConstructionSite, Admin
from app.api.auth import get_current_user
from app.api.admin_auth import get_current_admin
from app.timezone import get_local_now

router = APIRouter(prefix="/alerts", tags=["alerts"])

class AlertCreate(BaseModel):
    message: str
    target_type: str # 'ALL', 'SITE', 'TEAM', 'USER'
    target_id: Optional[str] = None
    expires_at: Optional[datetime] = None

class AlertResponse(BaseModel):
    id: str
    message: str
    target_type: str
    target_id: Optional[str]
    created_at: datetime
    author_id: Optional[str]

    class Config:
        from_attributes = True

@router.post("/", response_model=AlertResponse)
def create_alert(
    alert_in: AlertCreate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """
    Create a new alert (Admin only)
    """
    org_id = current_admin.organization_id
    if not org_id:
        fallback_admin = db.query(Admin).filter(Admin.organization_id != None).first()
        org_id = fallback_admin.organization_id if fallback_admin else None
    
    new_alert = Alert(
        organization_id=org_id,
        message=alert_in.message,
        target_type=alert_in.target_type,
        target_id=alert_in.target_id,
        expires_at=alert_in.expires_at,
        is_active=True,
        author_id=current_admin.id
    )
    db.add(new_alert)
    db.commit()
    db.refresh(new_alert)
    return new_alert


@router.get("/all")
def list_all_alerts(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """List all alerts for admin view"""
    query = db.query(Alert)
    if current_admin.organization_id:
        query = query.filter(Alert.organization_id == current_admin.organization_id)
    alerts = query.order_by(Alert.created_at.desc()).all()
    alert_ids = [a.id for a in alerts]
    ack_counts = dict(
        db.query(
            AlertAcknowledgement.alert_id,
            func.count(AlertAcknowledgement.id)
        )
        .filter(AlertAcknowledgement.alert_id.in_(alert_ids))
        .group_by(AlertAcknowledgement.alert_id)
        .all()
    ) if alert_ids else {}
    return [
        {
            "id": a.id,
            "message": a.message,
            "target_type": a.target_type,
            "target_id": a.target_id,
            "created_at": a.created_at.isoformat() if a.created_at else None,
            "author_id": a.author_id,
            "acknowledgements_count": ack_counts.get(a.id, 0),
        }
        for a in alerts
    ]


@router.delete("/{alert_id}")
def delete_alert(
    alert_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin)
):
    """Delete an alert (Admin only)"""
    alert = db.query(Alert).filter(
        Alert.id == alert_id,
        Alert.organization_id == current_admin.organization_id,
    ).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    db.query(AlertAcknowledgement).filter(AlertAcknowledgement.alert_id == alert_id).delete()
    db.delete(alert)
    db.commit()
    return {"status": "ok"}

@router.get("/active", response_model=List[AlertResponse])
def get_active_alerts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Get all active alerts for the current employee that they haven't acknowledged yet.
    Filters by ALL, their specific SITE, or their specific USER id.
    """
    now = get_local_now()
    
    # Base query: active alerts for this organization, not expired
    query = db.query(Alert).filter(
        Alert.organization_id == current_user.organization_id,
        Alert.is_active == True,
        (Alert.expires_at == None) | (Alert.expires_at > now)
    )
    
    # Filter by target
    # The user should see:
    # 1. ALL
    # 2. SITE (if target_id == current_user.site_id)
    # 3. USER (if target_id == current_user.id)
    # (Team logic omitted for simplicity unless requested)
    
    conditions = [Alert.target_type == 'ALL']
    if current_user.site_id:
        conditions.append((Alert.target_type == 'SITE') & (Alert.target_id == current_user.site_id))
    conditions.append((Alert.target_type == 'USER') & (Alert.target_id == current_user.id))
    
    from sqlalchemy import or_
    query = query.filter(or_(*conditions))
    
    alerts = query.all()
    
    # Filter out the ones already acknowledged by this user
    ack_alert_ids = [
        ack.alert_id for ack in db.query(AlertAcknowledgement).filter(
            AlertAcknowledgement.user_id == current_user.id
        ).all()
    ]
    
    unseen_alerts = [a for a in alerts if a.id not in ack_alert_ids]
    
    return unseen_alerts

@router.post("/{alert_id}/acknowledge")
def acknowledge_alert(
    alert_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """
    Employee acknowledges an alert
    """
    # Check if alert exists in user's organization
    alert = db.query(Alert).filter(
        Alert.id == alert_id,
        Alert.organization_id == current_user.organization_id,
    ).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
        
    # Check if already acknowledged
    existing_ack = db.query(AlertAcknowledgement).filter(
        AlertAcknowledgement.alert_id == alert_id,
        AlertAcknowledgement.user_id == current_user.id
    ).first()
    
    if existing_ack:
        return {"status": "already acknowledged"}
        
    ack = AlertAcknowledgement(
        alert_id=alert_id,
        user_id=current_user.id
    )
    db.add(ack)
    db.commit()
    
    return {"status": "success"}
