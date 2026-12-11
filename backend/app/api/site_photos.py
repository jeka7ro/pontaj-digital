"""
Site Photos API — upload and list construction site photos
"""
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Request
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session
from typing import Optional
from datetime import datetime
import uuid, io

from app.database import get_db
from app.models import User, ConstructionSite, SitePhoto, Role, Admin
from app.api.auth import get_current_user
from app.api.admin_auth import get_current_admin
from app.storage import upload_file, get_content_type
from app.timezone import get_local_now, get_local_today, format_local_iso


def get_current_user_or_admin(request: Request, db: Session = Depends(get_db)):
    """Accept either employee or admin auth token"""
    from jose import JWTError, jwt
    from app.config import settings
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    token = auth.split(" ", 1)[1]
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=["HS256"])
        sub = payload.get("sub")
        # Try admin first (admin tokens have email in payload)
        if payload.get("email"):
            admin = db.query(Admin).filter(Admin.id == sub).first()
            if admin:
                return admin
        # Try employee
        user = db.query(User).filter(User.id == sub).first()
        if user:
            return user
    except Exception:
        pass
    raise HTTPException(status_code=401, detail="Invalid token")

router = APIRouter()


@router.post("/site-photos/upload")
async def upload_site_photo(
    site_id: str = Form(...),
    description: Optional[str] = Form(None),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    """Upload a photo from the construction site (compresses to max 1200px)"""
    site = db.query(ConstructionSite).filter(
        ConstructionSite.id == site_id,
        ConstructionSite.organization_id == current_user.organization_id,
    ).first()
    if not site:
        raise HTTPException(status_code=404, detail="Șantierul nu a fost găsit")
    
    contents = await file.read()
    
    # Compress image
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(contents))
        
        # Convert RGBA to RGB if needed
        if img.mode in ('RGBA', 'P'):
            img = img.convert('RGB')
        
        # Resize if larger than 1200px on any side
        max_size = 1200
        if img.width > max_size or img.height > max_size:
            img.thumbnail((max_size, max_size), Image.LANCZOS)
        
        # Save compressed
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=75, optimize=True)
        contents = buf.getvalue()
    except ImportError:
        pass  # PIL not available, upload original
    
    # Upload to storage
    ext = "jpg"
    filename = f"site_photos/{site_id}/{get_local_now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}.{ext}"
    photo_url = upload_file(contents, filename, "image/jpeg")
    
    # Save record
    photo = SitePhoto(
        site_id=site_id,
        uploaded_by_user_id=current_user.id,
        photo_path=photo_url,
        description=description,
        created_at=get_local_now()
    )
    db.add(photo)
    db.commit()
    
    return {
        "id": photo.id,
        "photo_path": photo.photo_path,
        "description": photo.description,
        "created_at": format_local_iso(photo.created_at)
    }


@router.get("/site-photos")
def list_site_photos(
    site_id: Optional[str] = None,
    target_date: Optional[str] = None,
    page: int = 1,
    per_page: int = 20,
    current_user = Depends(get_current_user_or_admin),
    db: Session = Depends(get_db)
):
    """List site photos (org-scoped, optional site_id and target_date YYYY-MM-DD filters)"""
    org_site_ids = [
        s.id for s in db.query(ConstructionSite.id).filter(
            ConstructionSite.organization_id == current_user.organization_id
        ).all()
    ]
    if not org_site_ids:
        return {
            "photos": [],
            "total": 0,
            "page": page,
            "per_page": per_page,
            "total_pages": 0,
        }

    query = db.query(SitePhoto).filter(
        SitePhoto.site_id.in_(org_site_ids)
    ).order_by(SitePhoto.created_at.desc())
    
    if site_id:
        query = query.filter(SitePhoto.site_id == site_id)

    if target_date:
        try:
            parsed_date = datetime.strptime(target_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid target_date format (expected YYYY-MM-DD)")
        day_start = datetime.combine(parsed_date, datetime.min.time())
        day_end = datetime.combine(parsed_date, datetime.max.time())
        query = query.filter(SitePhoto.created_at >= day_start, SitePhoto.created_at <= day_end)
    
    total = query.count()
    photos = query.offset((page - 1) * per_page).limit(per_page).all()

    site_ids = list({p.site_id for p in photos if p.site_id})
    user_ids = list({p.uploaded_by_user_id for p in photos if p.uploaded_by_user_id})
    sites_dict = {
        s.id: s for s in db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all()
    } if site_ids else {}
    users_dict = {
        u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()
    } if user_ids else {}

    result = []
    for p in photos:
        site = sites_dict.get(p.site_id)
        uploader = users_dict.get(p.uploaded_by_user_id)
        result.append({
            "id": p.id,
            "photo_path": p.photo_path,
            "description": p.description,
            "created_at": format_local_iso(p.created_at),
            "site_name": site.name if site else "N/A",
            "site_id": p.site_id,
            "uploader_name": uploader.full_name if uploader else "N/A",
            "uploader_avatar": uploader.avatar_path if uploader else None
        })
    
    return {
        "photos": result,
        "total": total,
        "page": page,
        "per_page": per_page,
        "total_pages": (total + per_page - 1) // per_page
    }


@router.patch("/site-photos/{photo_id}")
def update_site_photo(
    photo_id: str,
    body: dict,
    current_user = Depends(get_current_user_or_admin),
    db: Session = Depends(get_db)
):
    """Update a site photo's description"""
    photo = (
        db.query(SitePhoto)
        .join(ConstructionSite, SitePhoto.site_id == ConstructionSite.id)
        .filter(
            SitePhoto.id == photo_id,
            ConstructionSite.organization_id == current_user.organization_id,
        )
        .first()
    )
    if not photo:
        raise HTTPException(status_code=404, detail="Poza nu a fost găsită")
    
    if "description" in body:
        photo.description = body["description"]
    
    db.commit()
    return {"message": "Poză actualizată", "id": photo.id, "description": photo.description}


@router.delete("/site-photos/{photo_id}")
def delete_site_photo(
    photo_id: str,
    current_user = Depends(get_current_user_or_admin),
    db: Session = Depends(get_db)
):
    """Delete a site photo (admin only)"""
    if not isinstance(current_user, Admin):
        role = db.query(Role).filter(Role.id == current_user.role_id).first()
        if not role or role.code not in ("ADMIN", "SITE_MANAGER"):
            raise HTTPException(status_code=403, detail="Acces interzis")
    
    photo = (
        db.query(SitePhoto)
        .join(ConstructionSite, SitePhoto.site_id == ConstructionSite.id)
        .filter(
            SitePhoto.id == photo_id,
            ConstructionSite.organization_id == current_user.organization_id,
        )
        .first()
    )
    if not photo:
        raise HTTPException(status_code=404, detail="Poza nu a fost găsită")
    
    db.delete(photo)
    db.commit()
    return {"message": "Poză ștearsă"}
