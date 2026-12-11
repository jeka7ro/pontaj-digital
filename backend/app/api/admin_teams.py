"""
Admin API endpoints for team management
"""
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List, Optional
from pydantic import BaseModel, Field

from app.database import get_db
from app.models import Team, TeamMember, User, ConstructionSite, Role, Admin
from app.api.admin_auth import get_current_admin
from app.timezone import get_local_today

router = APIRouter(prefix="/admin/teams", tags=["admin-teams"])


class AdminTeamCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=255)
    team_leader_id: Optional[str] = None
    site_id: Optional[str] = None
    member_ids: List[str] = Field(default_factory=list)


class AdminTeamUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=255)
    team_leader_id: Optional[str] = None
    site_id: Optional[str] = None
    is_active: Optional[bool] = None
    member_ids: Optional[List[str]] = None


def _normalize_optional_id(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    trimmed = value.strip()
    return trimmed or None


def _add_team_members(db: Session, team_id: str, member_ids: List[str]) -> None:
    today = get_local_today()
    for uid in dict.fromkeys(m for m in member_ids if m):
        db.add(TeamMember(team_id=team_id, user_id=uid, joined_date=today, is_active=True))


def _build_teams_dicts(teams: list, db: Session) -> list:
    """Bulk-serialize Team records with leader, site, and member details (zero N+1 queries)."""
    if not teams:
        return []

    team_ids = [t.id for t in teams]
    leader_ids = {t.team_leader_id for t in teams if t.team_leader_id}
    site_ids = {t.site_id for t in teams if t.site_id}

    members_db = db.query(TeamMember).filter(
        TeamMember.team_id.in_(team_ids),
        TeamMember.is_active == True,
    ).all()

    user_ids = leader_ids | {tm.user_id for tm in members_db if tm.user_id}
    users_dict = {
        u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()
    } if user_ids else {}

    role_ids = {u.role_id for u in users_dict.values() if u.role_id}
    roles_dict = {
        r.id: r for r in db.query(Role).filter(Role.id.in_(role_ids)).all()
    } if role_ids else {}

    sites_dict = {
        s.id: s for s in db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all()
    } if site_ids else {}

    members_by_team = {}
    for tm in members_db:
        u = users_dict.get(tm.user_id)
        if not u:
            continue
        role = roles_dict.get(u.role_id)
        members_by_team.setdefault(tm.team_id, []).append({
            "user_id": u.id,
            "full_name": u.full_name,
            "employee_code": u.employee_code,
            "role_name": role.name if role else "N/A",
        })

    result = []
    for team in teams:
        leader = users_dict.get(team.team_leader_id) if team.team_leader_id else None
        site = sites_dict.get(team.site_id) if team.site_id else None
        members = members_by_team.get(team.id, [])
        result.append({
            "id": team.id,
            "name": team.name,
            "team_leader_id": team.team_leader_id,
            "team_leader_name": leader.full_name if leader else "Fără șef",
            "site_id": team.site_id,
            "site_name": site.name if site else None,
            "is_active": team.is_active,
            "member_count": len(members),
            "members": members,
            "created_at": team.created_at.isoformat() if team.created_at else None,
        })
    return result


def team_to_dict(team, db):
    """Convert a Team to a dict with leader & member details."""
    return _build_teams_dicts([team], db)[0]


@router.get("/")
def list_teams(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """List all teams in the admin's organization."""
    teams = db.query(Team).filter(
        Team.organization_id == current_admin.organization_id
    ).order_by(Team.created_at.desc()).all()
    return {"teams": _build_teams_dicts(teams, db)}


@router.post("/", status_code=status.HTTP_201_CREATED)
def create_team(
    data: AdminTeamCreate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Create a new team (admin)."""
    leader_id = _normalize_optional_id(data.team_leader_id)
    site_id = _normalize_optional_id(data.site_id)

    leader = None
    if leader_id:
        leader = db.query(User).filter(
            User.id == leader_id,
            User.organization_id == current_admin.organization_id,
        ).first()
        if not leader:
            raise HTTPException(status_code=404, detail="Șeful de echipă selectat nu a fost găsit")

    if site_id:
        site = db.query(ConstructionSite).filter(
            ConstructionSite.id == site_id,
            ConstructionSite.organization_id == current_admin.organization_id,
        ).first()
        if not site:
            raise HTTPException(status_code=404, detail="Șantierul selectat nu a fost găsit")

    team = Team(
        name=data.name.strip(),
        team_leader_id=leader_id,
        organization_id=leader.organization_id if leader else current_admin.organization_id,
        site_id=site_id,
        is_active=True,
    )
    db.add(team)
    db.flush()

    _add_team_members(db, team.id, data.member_ids)

    db.commit()
    db.refresh(team)
    return team_to_dict(team, db)


@router.put("/{team_id}")
@router.patch("/{team_id}")
def update_team(
    team_id: str,
    data: AdminTeamUpdate,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Update a team."""
    team = db.query(Team).filter(
        Team.id == team_id,
        Team.organization_id == current_admin.organization_id,
    ).first()
    if not team:
        raise HTTPException(status_code=404, detail="Echipa nu a fost găsită")

    if data.name is not None:
        team.name = data.name.strip()
    if "team_leader_id" in data.model_fields_set:
        leader_id = _normalize_optional_id(data.team_leader_id)
        if leader_id:
            leader = db.query(User).filter(
                User.id == leader_id,
                User.organization_id == current_admin.organization_id,
            ).first()
            if not leader:
                raise HTTPException(status_code=404, detail="Șeful de echipă selectat nu a fost găsit")
        team.team_leader_id = leader_id
    if "site_id" in data.model_fields_set:
        site_id = _normalize_optional_id(data.site_id)
        if site_id:
            site = db.query(ConstructionSite).filter(
                ConstructionSite.id == site_id,
                ConstructionSite.organization_id == current_admin.organization_id,
            ).first()
            if not site:
                raise HTTPException(status_code=404, detail="Șantierul selectat nu a fost găsit")
        team.site_id = site_id
    if data.is_active is not None:
        team.is_active = data.is_active
    if data.member_ids is not None:
        db.query(TeamMember).filter(TeamMember.team_id == team_id).delete()
        _add_team_members(db, team_id, data.member_ids)

    db.commit()
    db.refresh(team)
    return team_to_dict(team, db)


@router.put("/{team_id}/members")
def set_team_members(
    team_id: str,
    member_ids: List[str],
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Set the list of members for a team (replaces existing)."""
    team = db.query(Team).filter(
        Team.id == team_id,
        Team.organization_id == current_admin.organization_id,
    ).first()
    if not team:
        raise HTTPException(status_code=404, detail="Echipa nu a fost găsită")

    # Remove old members
    db.query(TeamMember).filter(TeamMember.team_id == team_id).delete()

    # Add new ones
    _add_team_members(db, team_id, member_ids)

    db.commit()
    return team_to_dict(team, db)


@router.delete("/{team_id}")
def delete_team(
    team_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Delete a team."""
    team = db.query(Team).filter(
        Team.id == team_id,
        Team.organization_id == current_admin.organization_id,
    ).first()
    if not team:
        raise HTTPException(status_code=404, detail="Echipa nu a fost găsită")

    db.query(TeamMember).filter(TeamMember.team_id == team_id).delete()
    db.delete(team)
    db.commit()
    return {"message": "Echipă ștearsă"}


@router.get("/available-users")
def get_available_users(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Get all users that can be team leaders or members."""
    roles_dict = {r.id: r for r in db.query(Role).all()}
    users = db.query(User).filter(
        User.organization_id == current_admin.organization_id,
        User.is_active == True,
    ).all()
    result = []
    for u in users:
        role = roles_dict.get(u.role_id)
        result.append({
            "id": u.id,
            "full_name": u.full_name,
            "employee_code": u.employee_code,
            "role_name": role.name if role else "N/A",
            "role_code": role.code if role else None,
        })
    return {"users": result}
