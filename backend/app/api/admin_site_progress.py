"""Super-Admin Site Progress Module: Daily Reports, Weekly Reports, Contorizare, Row Tracking & PDF Export."""

from __future__ import annotations

import io
import json
import math
import time
import urllib.parse
import urllib.request
import uuid
from collections import defaultdict
from datetime import date as dt_date, datetime, timedelta
from typing import Any, Dict, List, Optional

import fitz  # PyMuPDF
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.admin_auth import get_current_admin
from app.database import get_db
from app.models import (
    Admin,
    ConstructionSite,
    PayrollDailyEntry,
    PayrollProfile,
    SiteDailyReport,
    SiteProgressConfig,
    SiteWeeklyReport,
    Timesheet,
    TimesheetSegment,
)
from app.services.daily_report_importer import (
    compute_cumulative_progress,
    compute_weekly_payload,
    import_daily_report_backup,
)

router = APIRouter(prefix="/admin/site-progress", tags=["Admin - Rapoarte Șantier"])


def require_super_admin(current_admin: Admin = Depends(get_current_admin)) -> Admin:
    if not current_admin.is_super_admin:
        raise HTTPException(status_code=403, detail="Acces restricționat momentan doar pentru Super Admin")
    return current_admin


def _ascii_safe(text: str) -> str:
    replacements = {
        "ă": "a", "Ă": "A", "â": "a", "Â": "A", "î": "i", "Î": "I",
        "ș": "s", "Ș": "S", "ş": "s", "Ş": "S", "ț": "t", "Ț": "T", "ţ": "t", "Ţ": "T",
        "€": "EUR", "—": "-", "–": "-", "•": "*", "°": " ", "→": "->",
    }
    for k, v in replacements.items():
        text = text.replace(k, v)
    return text.encode("latin-1", "replace").decode("latin-1")


_WEATHER_CACHE: Dict[tuple, tuple] = {}
_WEATHER_CACHE_TTL_SECONDS = 900.0


def _http_get_json(url: str, timeout: float = 3.0) -> Optional[Dict[str, Any]]:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "PontajDigital/1.0 (+https://intervallegroup.ro)"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _resolve_site_gps(db: Session, cfg: SiteProgressConfig) -> tuple:
    """Resolve (lat, lng, label, source_kind) using linked ConstructionSite GPS first, then geocoding."""
    site = None
    if cfg.site_id:
        site = db.query(ConstructionSite).filter(ConstructionSite.id == cfg.site_id).first()
    if not site and cfg.site_name:
        site = (
            db.query(ConstructionSite)
            .filter(
                ConstructionSite.organization_id == cfg.organization_id,
                ConstructionSite.name.ilike(cfg.site_name.strip()),
            )
            .first()
        )
    if site and site.latitude is not None and site.longitude is not None:
        if abs(float(site.latitude)) > 0.001 or abs(float(site.longitude)) > 0.001:
            return float(site.latitude), float(site.longitude), f"{site.name} (GPS)", "gps"

    query_place = (cfg.city or cfg.site_name or "").strip()
    if not query_place:
        return None, None, "", "none"
    try:
        geo_url = (
            "https://geocoding-api.open-meteo.com/v1/search?name="
            + urllib.parse.quote_plus(query_place)
            + "&count=1&language=en&format=json"
        )
        geo_data = _http_get_json(geo_url, timeout=2.5)
        results = (geo_data or {}).get("results") or []
        if results:
            r0 = results[0]
            return (
                float(r0["latitude"]),
                float(r0["longitude"]),
                f"{r0.get('name') or query_place} (geo)",
                "geocoded",
            )
    except Exception:
        pass
    return None, None, "", "none"


def _fetch_site_temperature(
    db: Session,
    cfg: SiteProgressConfig,
    date_str: str,
    bypass_cache: bool = False,
) -> Dict[str, Any]:
    """Fetch Celsius temperature from Open-Meteo for the site's GPS coordinates and target date."""
    lat, lng, loc_label, coord_kind = _resolve_site_gps(db, cfg)
    empty = {
        "temperature": "",
        "temperature_exact": None,
        "latitude": lat,
        "longitude": lng,
        "location_label": loc_label,
        "coord_kind": coord_kind,
        "source": "unavailable",
    }
    if lat is None or lng is None:
        return empty

    cache_key = (round(lat, 4), round(lng, 4), date_str)
    now_ts = time.time()
    if not bypass_cache and cache_key in _WEATHER_CACHE:
        cached_at, cached_payload = _WEATHER_CACHE[cache_key]
        if (now_ts - cached_at) < _WEATHER_CACHE_TTL_SECONDS:
            return dict(cached_payload)

    try:
        target_dt = datetime.strptime(date_str, "%Y-%m-%d").date()
        delta_days = (target_dt - dt_date.today()).days
    except Exception:
        delta_days = 0

    temp_val: Optional[float] = None
    source = "unavailable"

    try:
        if -7 <= delta_days <= 15:
            url = (
                f"https://api.open-meteo.com/v1/forecast"
                f"?latitude={lat:.6f}&longitude={lng:.6f}"
                f"&current=temperature_2m"
                f"&daily=temperature_2m_max,temperature_2m_min"
                f"&timezone=auto&start_date={date_str}&end_date={date_str}"
            )
            data = _http_get_json(url, timeout=3.0) or {}
            if delta_days == 0 and (data.get("current") or {}).get("temperature_2m") is not None:
                temp_val = float(data["current"]["temperature_2m"])
                source = "open-meteo-live"
            else:
                daily_max = (data.get("daily") or {}).get("temperature_2m_max") or []
                if daily_max and daily_max[0] is not None:
                    temp_val = float(daily_max[0])
                    source = "open-meteo-forecast"
        elif delta_days < -7:
            url = (
                f"https://archive-api.open-meteo.com/v1/archive"
                f"?latitude={lat:.6f}&longitude={lng:.6f}"
                f"&daily=temperature_2m_max,temperature_2m_mean"
                f"&timezone=auto&start_date={date_str}&end_date={date_str}"
            )
            data = _http_get_json(url, timeout=3.0) or {}
            daily = data.get("daily") or {}
            daily_max = daily.get("temperature_2m_max") or []
            daily_mean = daily.get("temperature_2m_mean") or []
            if daily_max and daily_max[0] is not None:
                temp_val = float(daily_max[0])
                source = "open-meteo-archive"
            elif daily_mean and daily_mean[0] is not None:
                temp_val = float(daily_mean[0])
                source = "open-meteo-archive"
    except Exception:
        temp_val = None

    if temp_val is not None:
        rounded = int(round(temp_val))
        result = {
            "temperature": str(rounded),
            "temperature_exact": round(temp_val, 1),
            "latitude": round(lat, 6),
            "longitude": round(lng, 6),
            "location_label": loc_label,
            "coord_kind": coord_kind,
            "source": source,
        }
        _WEATHER_CACHE[cache_key] = (now_ts, result)
        return result

    return empty


# ─── Pydantic Schemas ─────────────────────────────────────────────────────────

class ConfigCreateBody(BaseModel):
    site_id: Optional[str] = None
    site_name: str
    city: Optional[str] = None
    client_name: Optional[str] = None
    executioner: str = "Intervalle Group Solar"
    default_completed_by: Optional[str] = None
    staff_defs: List[Dict[str, Any]] = []
    machine_defs: List[Dict[str, Any]] = []
    categories_json: List[Dict[str, Any]] = []


class ConfigUpdateBody(BaseModel):
    site_name: Optional[str] = None
    city: Optional[str] = None
    client_name: Optional[str] = None
    executioner: Optional[str] = None
    default_completed_by: Optional[str] = None
    staff_defs: Optional[List[Dict[str, Any]]] = None
    machine_defs: Optional[List[Dict[str, Any]]] = None
    categories_json: Optional[List[Dict[str, Any]]] = None


class CloneConfigBody(BaseModel):
    target_site_id: Optional[str] = None
    target_site_name: str
    target_city: Optional[str] = None
    target_client_name: Optional[str] = None


class DailyReportSaveBody(BaseModel):
    config_id: str
    date: str
    work_from: str = "07:30"
    work_to: str = "16:30"
    temperature: Optional[str] = ""
    completed_by: Optional[str] = ""
    status: str = "final"
    work_description: Optional[str] = ""
    extra_works: Optional[str] = ""
    staff_counts: Dict[str, Any] = {}
    machine_counts: Dict[str, Any] = {}
    daily_values: Dict[str, Any] = {}


class WeeklyOpenBody(BaseModel):
    config_id: str
    date_in_week: str  # YYYY-MM-DD


class WeeklyUpdateBody(BaseModel):
    status: Optional[str] = None
    problems: Optional[str] = None
    next_week_plan: Optional[str] = None
    comments: Optional[str] = None


class ContorizareUpdateBody(BaseModel):
    config_id: str
    tracking_tasks: Optional[Dict[str, Any]] = None
    tracking_man_by_date: Optional[Dict[str, Any]] = None


class RowTrackingUpdateBody(BaseModel):
    config_id: str
    row_tracking_json: Dict[str, Any]


# ─── Config & Template Endpoints ──────────────────────────────────────────────

def _get_authorized_editors(db: Session, org_id: str) -> List[Admin]:
    """Persons currently authorized to create/edit Daily Reports (currently Super Admins only)."""
    return (
        db.query(Admin)
        .filter(
            Admin.organization_id == org_id,
            Admin.is_active == True,
            Admin.is_super_admin == True,
        )
        .order_by(Admin.full_name.asc())
        .all()
    )


@router.get("/configs")
def list_configs(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    configs = (
        db.query(SiteProgressConfig)
        .filter(SiteProgressConfig.organization_id == org_id)
        .order_by(SiteProgressConfig.site_name.asc())
        .all()
    )
    rep_counts = defaultdict(int)
    for (cid,) in db.query(SiteDailyReport.config_id).filter(SiteDailyReport.organization_id == org_id).all():
        rep_counts[cid] += 1
    wk_counts = defaultdict(int)
    for (cid,) in db.query(SiteWeeklyReport.config_id).filter(SiteWeeklyReport.organization_id == org_id).all():
        wk_counts[cid] += 1

    db_sites = (
        db.query(ConstructionSite)
        .filter(ConstructionSite.organization_id == org_id)
        .order_by(ConstructionSite.name.asc())
        .all()
    )
    editors = _get_authorized_editors(db, org_id)
    editor_names = {a.full_name.strip() for a in editors if a.full_name}

    return {
        "configs": [
            {
                "id": c.id,
                "site_id": c.site_id,
                "site_name": c.site_name,
                "city": c.city or "",
                "client_name": c.client_name or "",
                "executioner": c.executioner or "Intervalle Group Solar",
                "default_completed_by": (c.default_completed_by or "").strip() if (c.default_completed_by or "").strip() in editor_names else "",
                "staff_defs": c.staff_defs or [],
                "machine_defs": c.machine_defs or [],
                "categories_json": c.categories_json or [],
                "daily_reports_count": rep_counts.get(c.id, 0),
                "weekly_reports_count": wk_counts.get(c.id, 0),
                "row_fields_count": len((c.row_tracking_json or {}).get("fields") or []),
            }
            for c in configs
        ],
        "available_sites": [
            {"id": s.id, "name": s.name, "client_name": s.client_name or ""}
            for s in db_sites
        ],
        "authorized_editors": [
            {
                "id": a.id,
                "full_name": a.full_name,
                "email": a.email,
                "role": a.role,
            }
            for a in editors
            if a.full_name
        ],
    }


@router.post("/configs")
def create_config(
    body: ConfigCreateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    cfg = SiteProgressConfig(
        organization_id=current_admin.organization_id,
        site_id=body.site_id,
        site_name=body.site_name.strip(),
        city=body.city,
        client_name=body.client_name,
        executioner=body.executioner,
        default_completed_by=body.default_completed_by,
        staff_defs=body.staff_defs,
        machine_defs=body.machine_defs,
        categories_json=body.categories_json,
        tracking_tasks={},
        tracking_man_by_date={},
        row_tracking_json={"columns": [], "fields": []},
    )
    db.add(cfg)
    db.commit()
    db.refresh(cfg)
    return {"id": cfg.id, "site_name": cfg.site_name}


@router.put("/configs/{config_id}")
def update_config(
    config_id: str,
    body: ConfigUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    cfg = db.query(SiteProgressConfig).filter(
        SiteProgressConfig.id == config_id,
        SiteProgressConfig.organization_id == current_admin.organization_id,
    ).first()
    if not cfg:
        raise HTTPException(404, "Configurația șantierului nu există")

    for field in ("site_name", "city", "client_name", "executioner", "default_completed_by", "staff_defs", "machine_defs", "categories_json"):
        val = getattr(body, field)
        if val is not None:
            setattr(cfg, field, val)
    db.commit()
    return {"status": "ok"}


@router.post("/configs/{config_id}/clone")
def clone_config_to_site(
    config_id: str,
    body: CloneConfigBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    src = db.query(SiteProgressConfig).filter(
        SiteProgressConfig.id == config_id,
        SiteProgressConfig.organization_id == current_admin.organization_id,
    ).first()
    if not src:
        raise HTTPException(404, "Șablonul sursă nu există")

    # Regenerate fresh item UUIDs so daily report entries stay isolated per site
    new_cats = []
    for cat in (src.categories_json or []):
        new_cats.append({
            "id": str(uuid.uuid4()),
            "name": cat.get("name", ""),
            "items": [
                {
                    "id": str(uuid.uuid4()),
                    "name": it.get("name", ""),
                    "unit": it.get("unit", "pcs"),
                    "planned": float(it.get("planned") or 0.0),
                }
                for it in (cat.get("items") or [])
            ],
        })

    new_cfg = SiteProgressConfig(
        organization_id=current_admin.organization_id,
        site_id=body.target_site_id,
        site_name=body.target_site_name.strip(),
        city=body.target_city or body.target_site_name.strip(),
        client_name=body.target_client_name or src.client_name,
        executioner=src.executioner,
        default_completed_by=src.default_completed_by,
        staff_defs=[{"id": str(uuid.uuid4()), "name": s["name"]} for s in (src.staff_defs or [])],
        machine_defs=[{"id": str(uuid.uuid4()), "name": m["name"]} for m in (src.machine_defs or [])],
        categories_json=new_cats,
        tracking_tasks={},
        tracking_man_by_date={},
        row_tracking_json={"columns": [], "fields": []},
    )
    db.add(new_cfg)
    db.commit()
    db.refresh(new_cfg)
    return {"id": new_cfg.id, "site_name": new_cfg.site_name}


# ─── Overview & Daily Reports ─────────────────────────────────────────────────

@router.get("/overview")
def get_progress_overview(
    config_id: str = Query(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")

    reports = (
        db.query(SiteDailyReport)
        .filter(SiteDailyReport.config_id == cfg.id, SiteDailyReport.organization_id == org_id)
        .order_by(SiteDailyReport.date.asc())
        .all()
    )
    agg = compute_cumulative_progress(cfg, reports)
    weekly_cnt = db.query(SiteWeeklyReport).filter(SiteWeeklyReport.config_id == cfg.id, SiteWeeklyReport.organization_id == org_id).count()

    # Build cumulative manpower + progress timeline per report date
    timeline = []
    for r in reports[-30:]:
        staff_total = sum(int(v or 0) for v in (r.staff_counts or {}).values())
        machines_total = sum(int(v or 0) for v in (r.machine_counts or {}).values())
        timeline.append({
            "date": r.date,
            "staff": staff_total,
            "machines": machines_total,
        })

    return {
        "site_name": cfg.site_name,
        "client_name": cfg.client_name or "",
        "overall_pct": agg["overall_pct"],
        "daily_reports_count": len(reports),
        "weekly_reports_count": weekly_cnt,
        "last_report_date": reports[-1].date if reports else None,
        "categories": agg["categories"],
        "timeline": timeline,
    }


@router.get("/reports")
def list_daily_reports(
    config_id: str = Query(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    reports = (
        db.query(SiteDailyReport)
        .filter(SiteDailyReport.config_id == config_id, SiteDailyReport.organization_id == org_id)
        .order_by(SiteDailyReport.date.desc())
        .all()
    )
    return {
        "reports": [
            {
                "id": r.id,
                "date": r.date,
                "work_from": r.work_from,
                "work_to": r.work_to,
                "temperature": r.temperature or "",
                "completed_by": r.completed_by or "",
                "status": r.status,
                "staff_total": sum(int(v or 0) for v in (r.staff_counts or {}).values()),
                "machines_total": sum(int(v or 0) for v in (r.machine_counts or {}).values()),
                "work_description": r.work_description or "",
                "created_by_email": r.created_by_email or "",
                "updated_by_email": r.updated_by_email or "",
                "updated_at": r.updated_at.isoformat() if r.updated_at else "",
            }
            for r in reports
        ]
    }


@router.get("/weather")
def get_site_weather(
    config_id: str = Query(...),
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
    refresh: bool = Query(False),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    """Fetch temperature for a configured site based on its linked ConstructionSite GPS coordinates."""
    org_id = current_admin.organization_id
    cfg = (
        db.query(SiteProgressConfig)
        .filter(SiteProgressConfig.id == config_id, SiteProgressConfig.organization_id == org_id)
        .first()
    )
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")
    return _fetch_site_temperature(db, cfg, date, bypass_cache=refresh)


@router.get("/reports/prefill")
def prefill_daily_report(
    config_id: str = Query(...),
    date: str = Query(..., pattern=r"^\d{4}-\d{2}-\d{2}$"),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    """Return cumulative previous quantities before `date` plus live Pontaj Digital headcount for hybrid entry."""
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")

    reports = (
        db.query(SiteDailyReport)
        .filter(SiteDailyReport.config_id == cfg.id, SiteDailyReport.organization_id == org_id)
        .all()
    )
    before_agg = compute_cumulative_progress(cfg, reports, strictly_before_date=date)
    prior_reports = sorted([r for r in reports if r.date < date], key=lambda x: x.date)
    last_rep = prior_reports[-1] if prior_reports else None

    # Check live GPS timesheets + Payroll matrix on this site/date for Hybrid prefill
    pontaj_workers = 0
    if cfg.site_id:
        dt_obj = datetime.strptime(date, "%Y-%m-%d").date()
        ts_ids = [
            t.id
            for t in db.query(Timesheet).filter(
                Timesheet.organization_id == org_id,
                Timesheet.date == dt_obj,
            ).all()
        ]
        if ts_ids:
            pontaj_workers = db.query(TimesheetSegment).filter(
                TimesheetSegment.timesheet_id.in_(ts_ids),
                TimesheetSegment.site_id == cfg.site_id,
            ).count()

        if pontaj_workers == 0:
            month_str = date[:7]
            day_int = int(date[8:10])
            matrix_entries = db.query(PayrollDailyEntry).filter(
                PayrollDailyEntry.organization_id == org_id,
                PayrollDailyEntry.site_id == cfg.site_id,
                PayrollDailyEntry.month == month_str,
                PayrollDailyEntry.day == day_int,
            ).all()
            for me in matrix_entries:
                try:
                    if me.work_value and float(me.work_value.replace(",", ".")) > 0:
                        pontaj_workers += 1
                except ValueError:
                    pass

    weather = _fetch_site_temperature(db, cfg, date)
    editor_names = {a.full_name.strip() for a in _get_authorized_editors(db, org_id) if a.full_name}
    last_rep_by = (last_rep.completed_by or "").strip() if last_rep else ""
    safe_last_by = last_rep_by if last_rep_by in editor_names else current_admin.full_name

    return {
        "date": date,
        "previous_by_item": before_agg["item_totals"],
        "pontaj_workers_count": pontaj_workers,
        "temperature": weather["temperature"],
        "weather": weather,
        "last_report": {
            "date": last_rep.date,
            "work_from": last_rep.work_from or "07:30",
            "work_to": last_rep.work_to or "16:30",
            "completed_by": safe_last_by,
            "staff_counts": last_rep.staff_counts or {},
            "machine_counts": last_rep.machine_counts or {},
        } if last_rep else None,
    }


@router.get("/reports/{report_id}")
def get_daily_report_detail(
    report_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    rep = db.query(SiteDailyReport).filter(SiteDailyReport.id == report_id, SiteDailyReport.organization_id == org_id).first()
    if not rep:
        raise HTTPException(404, "Raport zilnic negăsit")
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == rep.config_id).first()
    all_reports = db.query(SiteDailyReport).filter(SiteDailyReport.config_id == cfg.id, SiteDailyReport.organization_id == org_id).all()
    before_agg = compute_cumulative_progress(cfg, all_reports, strictly_before_date=rep.date)

    categories_detail = []
    for cat in (cfg.categories_json or []):
        items_out = []
        for it in (cat.get("items") or []):
            iid = it.get("id")
            planned = float(it.get("planned") or 0.0)
            daily_val = float((rep.daily_values or {}).get(iid) or 0.0)
            prev_val = round(before_agg["item_totals"].get(iid, 0.0), 2)
            total_val = round(prev_val + daily_val, 2)
            pct = round((total_val / planned * 100.0), 1) if planned > 0 else 0.0
            items_out.append({
                "id": iid,
                "name": it.get("name", ""),
                "unit": it.get("unit", "pcs"),
                "planned": planned,
                "daily": daily_val,
                "previous": prev_val,
                "total": total_val,
                "pct": pct,
            })
        categories_detail.append({
            "id": cat.get("id"),
            "name": cat.get("name", ""),
            "items": items_out,
        })

    return {
        "id": rep.id,
        "config_id": cfg.id,
        "site_name": cfg.site_name,
        "city": cfg.city or cfg.site_name,
        "client_name": cfg.client_name or "",
        "executioner": cfg.executioner or "Intervalle Group Solar",
        "date": rep.date,
        "work_from": rep.work_from or "07:30",
        "work_to": rep.work_to or "16:30",
        "temperature": rep.temperature or "",
        "completed_by": rep.completed_by or "",
        "status": rep.status,
        "work_description": rep.work_description or "",
        "extra_works": rep.extra_works or "",
        "staff_counts": rep.staff_counts or {},
        "machine_counts": rep.machine_counts or {},
        "daily_values": rep.daily_values or {},
        "staff_defs": cfg.staff_defs or [],
        "machine_defs": cfg.machine_defs or [],
        "categories": categories_detail,
    }


@router.post("/reports")
def create_daily_report(
    body: DailyReportSaveBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == body.config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")

    existing = db.query(SiteDailyReport).filter(
        SiteDailyReport.organization_id == org_id,
        SiteDailyReport.config_id == cfg.id,
        SiteDailyReport.date == body.date,
    ).first()
    if existing:
        raise HTTPException(400, f"Există deja un Daily Report pentru {cfg.site_name} pe data {body.date}")

    temp_val = (body.temperature or "").strip()
    if not temp_val:
        temp_val = (_fetch_site_temperature(db, cfg, body.date) or {}).get("temperature", "")

    authorized_names = {a.full_name.strip() for a in _get_authorized_editors(db, org_id) if a.full_name}
    chosen_completed_by = (body.completed_by or "").strip() or (current_admin.full_name or "").strip()
    if chosen_completed_by not in authorized_names:
        raise HTTPException(
            400,
            "Persoana selectată la «Completat de» nu are acces de editare (momentan doar Super Admin)",
        )

    rep = SiteDailyReport(
        organization_id=org_id,
        config_id=cfg.id,
        site_id=cfg.site_id,
        date=body.date,
        work_from=body.work_from,
        work_to=body.work_to,
        temperature=temp_val,
        completed_by=chosen_completed_by,
        status=body.status,
        work_description=body.work_description,
        extra_works=body.extra_works,
        staff_counts=body.staff_counts,
        machine_counts=body.machine_counts,
        daily_values=body.daily_values,
        created_by_email=current_admin.email,
        updated_by_email=current_admin.email,
    )
    db.add(rep)
    db.commit()
    db.refresh(rep)
    return {"id": rep.id, "date": rep.date}


@router.put("/reports/{report_id}")
def update_daily_report(
    report_id: str,
    body: DailyReportSaveBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    rep = db.query(SiteDailyReport).filter(SiteDailyReport.id == report_id, SiteDailyReport.organization_id == org_id).first()
    if not rep:
        raise HTTPException(404, "Raport negăsit")

    authorized_names = {a.full_name.strip() for a in _get_authorized_editors(db, org_id) if a.full_name}
    chosen_completed_by = (body.completed_by or "").strip() or (current_admin.full_name or "").strip()
    existing_legacy = (rep.completed_by or "").strip()
    if chosen_completed_by not in authorized_names and chosen_completed_by != existing_legacy:
        raise HTTPException(
            400,
            "Persoana selectată la «Completat de» nu are acces de editare (momentan doar Super Admin)",
        )

    rep.date = body.date
    rep.work_from = body.work_from
    rep.work_to = body.work_to
    rep.temperature = body.temperature
    rep.completed_by = chosen_completed_by
    rep.status = body.status
    rep.work_description = body.work_description
    rep.extra_works = body.extra_works
    rep.staff_counts = body.staff_counts
    rep.machine_counts = body.machine_counts
    rep.daily_values = body.daily_values
    rep.updated_by_email = current_admin.email
    db.commit()
    return {"status": "ok", "id": rep.id}


@router.delete("/reports/{report_id}")
def delete_daily_report(
    report_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    rep = db.query(SiteDailyReport).filter(SiteDailyReport.id == report_id, SiteDailyReport.organization_id == org_id).first()
    if not rep:
        raise HTTPException(404, "Raport negăsit")
    db.delete(rep)
    db.commit()
    return {"status": "deleted"}


# ─── PDF Exports (Daily & Weekly matching Bergham model) ─────────────────────

def _fmt_ro_date(iso_date: str) -> str:
    try:
        return datetime.strptime(iso_date[:10], "%Y-%m-%d").strftime("%d.%m.%Y")
    except ValueError:
        return iso_date


@router.get("/reports/{report_id}/pdf")
def export_daily_report_pdf(
    report_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    detail = get_daily_report_detail(report_id=report_id, db=db, current_admin=current_admin)
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    navy = (0.09, 0.14, 0.27)
    muted = (0.4, 0.43, 0.48)
    border = (0.78, 0.8, 0.84)

    def draw_header_band(p, y, title_txt):
        r = fitz.Rect(36, y, 559, y + 18)
        p.draw_rect(r, color=navy, fill=navy)
        p.insert_text((42, y + 13), _ascii_safe(title_txt), fontsize=9.5, fontname="helv", color=(1, 1, 1))
        return y + 18

    # Top Brand Header
    page.insert_text((36, 48), "Daily Report", fontsize=20, fontname="helv", color=(0.07, 0.09, 0.12))
    page.insert_text((36, 62), "Construction site - Daily Report / Progress of Construction", fontsize=8.5, fontname="helv", color=muted)
    page.insert_text((420, 44), _ascii_safe(detail["executioner"].upper()), fontsize=10, fontname="helv", color=(0.07, 0.09, 0.12))
    page.draw_line(fitz.Point(36, 70), fitz.Point(559, 70), color=navy, width=1.6)

    # Metadata Grid
    y = 80
    page.draw_rect(fitz.Rect(36, y, 559, y + 60), color=border, width=0.6)
    page.draw_line(fitz.Point(36, y + 30), fitz.Point(559, y + 30), color=border, width=0.5)
    cols_x = [36, 166, 297, 428, 559]
    for x in cols_x[1:-1]:
        page.draw_line(fitz.Point(x, y), fitz.Point(x, y + 60), color=border, width=0.5)

    total_staff = sum(int(v or 0) for v in (detail["staff_counts"] or {}).values())
    cells_top = [
        ("DATE", _fmt_ro_date(detail["date"])),
        ("SITE NAME", detail["site_name"]),
        ("CITY NAME", detail["city"]),
        ("DEGREES", f"{detail['temperature']} C" if detail["temperature"] else "-"),
    ]
    cells_bot = [
        ("WORKING TIME", f"{detail['work_from']} - {detail['work_to']}"),
        ("NUMBER OF EMPLOYEES", str(total_staff)),
        ("CLIENT NAME", detail["client_name"] or "-"),
        ("NAME OF EXECUTIONER", detail["executioner"]),
    ]
    for idx, (lbl, val) in enumerate(cells_top):
        x = cols_x[idx] + 6
        page.insert_text((x, y + 11), _ascii_safe(lbl), fontsize=6.5, fontname="helv", color=muted)
        page.insert_text((x, y + 23), _ascii_safe(val[:22]), fontsize=9, fontname="helv", color=(0.1, 0.1, 0.12))
    for idx, (lbl, val) in enumerate(cells_bot):
        x = cols_x[idx] + 6
        page.insert_text((x, y + 41), _ascii_safe(lbl), fontsize=6.5, fontname="helv", color=muted)
        page.insert_text((x, y + 53), _ascii_safe(val[:24]), fontsize=9, fontname="helv", color=(0.1, 0.1, 0.12))

    y += 72
    # Spend on qualifications
    y = draw_header_band(page, y, "Spend on qualifications")
    staff_line = "  |  ".join(
        f"{sd['name']}: {detail['staff_counts'].get(sd['id'], 0)}"
        for sd in detail["staff_defs"]
    ) or "-"
    page.draw_rect(fitz.Rect(36, y, 559, y + 22), color=border, width=0.5)
    page.insert_text((42, y + 14), _ascii_safe(staff_line), fontsize=8.5, fontname="helv", color=(0.1, 0.1, 0.12))
    y += 30

    # Information of Machines
    y = draw_header_band(page, y, "Information of Machines")
    mach_line = "  |  ".join(
        f"{md['name']}: {detail['machine_counts'].get(md['id'], 0)}"
        for md in detail["machine_defs"]
    ) or "-"
    page.draw_rect(fitz.Rect(36, y, 559, y + 22), color=border, width=0.5)
    page.insert_text((42, y + 14), _ascii_safe(mach_line), fontsize=8.5, fontname="helv", color=(0.1, 0.1, 0.12))
    y += 30

    # Work description
    y = draw_header_band(page, y, "Description of the daily work")
    desc_lines = (detail["work_description"] or "-").splitlines()[:6]
    box_h = max(24, len(desc_lines) * 12 + 10)
    page.draw_rect(fitz.Rect(36, y, 559, y + box_h), color=border, width=0.5)
    for li, ln in enumerate(desc_lines):
        page.insert_text((42, y + 13 + li * 12), _ascii_safe(ln[:95]), fontsize=8.5, fontname="helv", color=(0.1, 0.1, 0.12))
    y += box_h + 8

    if (detail.get("extra_works") or "").strip():
        y = draw_header_band(page, y, "Extra works / Remarks")
        ex_lines = detail["extra_works"].splitlines()[:4]
        ex_h = max(22, len(ex_lines) * 12 + 10)
        page.draw_rect(fitz.Rect(36, y, 559, y + ex_h), color=border, width=0.5)
        for li, ln in enumerate(ex_lines):
            page.insert_text((42, y + 13 + li * 12), _ascii_safe(ln[:95]), fontsize=8.5, fontname="helv", color=(0.1, 0.1, 0.12))
        y += ex_h + 8

    # Progress of Construction
    y = draw_header_band(page, y, "Progress of Construction")
    # Columns header
    page.draw_rect(fitz.Rect(36, y, 559, y + 18), color=border, fill=(0.95, 0.96, 0.98), width=0.5)
    page.insert_text((42, y + 12), "Work item", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
    page.insert_text((260, y + 12), "Planned", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
    page.insert_text((335, y + 12), "Daily", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
    page.insert_text((395, y + 12), "Previous", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
    page.insert_text((460, y + 12), "Total", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
    page.insert_text((515, y + 12), "Total %", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
    y += 18

    for cat in detail["categories"]:
        if y > 785:
            page.insert_text((36, 825), _ascii_safe(f"Completed by: {detail['completed_by']}"), fontsize=7.5, fontname="helv", color=muted)
            page = doc.new_page(width=595, height=842)
            y = 40
        page.draw_rect(fitz.Rect(36, y, 559, y + 16), color=navy, fill=navy)
        page.insert_text((42, y + 11.5), _ascii_safe(cat["name"]), fontsize=8.5, fontname="helv", color=(1, 1, 1))
        y += 16

        for it in cat["items"]:
            if y > 795:
                page.insert_text((36, 825), _ascii_safe(f"Completed by: {detail['completed_by']}"), fontsize=7.5, fontname="helv", color=muted)
                page = doc.new_page(width=595, height=842)
                y = 40
            page.draw_rect(fitz.Rect(36, y, 559, y + 15), color=border, width=0.4)
            page.insert_text((42, y + 11), _ascii_safe(it["name"][:40]), fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
            page.insert_text((260, y + 11), _ascii_safe(f"{it['planned']:g} {it['unit']}"), fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
            page.insert_text((335, y + 11), f"{it['daily']:g}", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
            page.insert_text((395, y + 11), f"{it['previous']:g}", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
            page.insert_text((460, y + 11), f"{it['total']:g}", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
            page.insert_text((515, y + 11), f"{it['pct']:.1f}%", fontsize=8, fontname="helv", color=(0.1, 0.1, 0.12))
            y += 15

    page.insert_text((36, 825), _ascii_safe(f"Completed by: {detail['completed_by']}"), fontsize=7.5, fontname="helv", color=muted)
    page.insert_text((430, 825), _ascii_safe(f"IGS Daily Report - {_fmt_ro_date(detail['date'])}"), fontsize=7.5, fontname="helv", color=muted)

    buf = doc.tobytes()
    doc.close()
    return StreamingResponse(
        io.BytesIO(buf),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Daily_Report_{detail["site_name"]}_{detail["date"]}.pdf"'},
    )


# ─── Weekly Reports ───────────────────────────────────────────────────────────

@router.get("/weekly-reports")
def list_weekly_reports(
    config_id: str = Query(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")

    weeklies = (
        db.query(SiteWeeklyReport)
        .filter(SiteWeeklyReport.config_id == cfg.id, SiteWeeklyReport.organization_id == org_id)
        .order_by(SiteWeeklyReport.year.desc(), SiteWeeklyReport.week.desc())
        .all()
    )
    return {
        "weekly_reports": [
            {
                "id": w.id,
                "year": w.year,
                "week": w.week,
                "week_start": w.week_start,
                "week_end": w.week_end,
                "status": w.status,
                "updated_by_email": w.updated_by_email or "",
            }
            for w in weeklies
        ]
    }


@router.post("/weekly-reports/open")
def open_or_create_weekly_report(
    body: WeeklyOpenBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == body.config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")

    dt_obj = datetime.strptime(body.date_in_week[:10], "%Y-%m-%d").date()
    iso_cal = dt_obj.isocalendar()
    year_num, week_num = iso_cal[0], iso_cal[1]
    week_start = (dt_obj - timedelta(days=dt_obj.weekday())).isoformat()
    week_end = (dt_obj + timedelta(days=6 - dt_obj.weekday())).isoformat()

    wk = db.query(SiteWeeklyReport).filter(
        SiteWeeklyReport.organization_id == org_id,
        SiteWeeklyReport.config_id == cfg.id,
        SiteWeeklyReport.year == year_num,
        SiteWeeklyReport.week == week_num,
    ).first()
    if wk is None:
        wk = SiteWeeklyReport(
            organization_id=org_id,
            config_id=cfg.id,
            site_id=cfg.site_id,
            year=year_num,
            week=week_num,
            week_start=week_start,
            week_end=week_end,
            status="final",
            created_by_email=current_admin.email,
            updated_by_email=current_admin.email,
        )
        db.add(wk)
        db.commit()
        db.refresh(wk)

    all_reports = db.query(SiteDailyReport).filter(SiteDailyReport.config_id == cfg.id, SiteDailyReport.organization_id == org_id).all()
    return compute_weekly_payload(cfg, wk, all_reports)


@router.get("/weekly-reports/{weekly_id}")
def get_weekly_report_detail(
    weekly_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    wk = db.query(SiteWeeklyReport).filter(SiteWeeklyReport.id == weekly_id, SiteWeeklyReport.organization_id == org_id).first()
    if not wk:
        raise HTTPException(404, "Weekly Report negăsit")
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == wk.config_id).first()
    all_reports = db.query(SiteDailyReport).filter(SiteDailyReport.config_id == cfg.id, SiteDailyReport.organization_id == org_id).all()
    return compute_weekly_payload(cfg, wk, all_reports)


@router.put("/weekly-reports/{weekly_id}")
def update_weekly_report(
    weekly_id: str,
    body: WeeklyUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    wk = db.query(SiteWeeklyReport).filter(SiteWeeklyReport.id == weekly_id, SiteWeeklyReport.organization_id == org_id).first()
    if not wk:
        raise HTTPException(404, "Weekly Report negăsit")
    for field in ("status", "problems", "next_week_plan", "comments"):
        val = getattr(body, field)
        if val is not None:
            setattr(wk, field, val)
    wk.updated_by_email = current_admin.email
    db.commit()
    return {"status": "ok"}


@router.delete("/weekly-reports/{weekly_id}")
def delete_weekly_report(
    weekly_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    wk = db.query(SiteWeeklyReport).filter(SiteWeeklyReport.id == weekly_id, SiteWeeklyReport.organization_id == org_id).first()
    if not wk:
        raise HTTPException(404, "Weekly Report negăsit")
    db.delete(wk)
    db.commit()
    return {"status": "deleted"}


@router.get("/weekly-reports/{weekly_id}/pdf")
def export_weekly_report_pdf(
    weekly_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    payload = get_weekly_report_detail(weekly_id=weekly_id, db=db, current_admin=current_admin)
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    navy = (0.09, 0.14, 0.27)
    muted = (0.4, 0.43, 0.48)
    border = (0.78, 0.8, 0.84)

    page.insert_text((36, 48), "Weekly Report", fontsize=20, fontname="helv", color=(0.07, 0.09, 0.12))
    page.insert_text((36, 62), "Construction Site - Weekly Progress Report", fontsize=8.5, fontname="helv", color=muted)
    page.insert_text((420, 44), _ascii_safe(payload["executioner"].upper()), fontsize=10, fontname="helv", color=(0.07, 0.09, 0.12))
    page.draw_line(fitz.Point(36, 70), fitz.Point(559, 70), color=navy, width=1.6)

    y = 80
    page.draw_rect(fitz.Rect(36, y, 559, y + 32), color=border, width=0.6)
    cols = [36, 145, 290, 430, 559]
    for x in cols[1:-1]:
        page.draw_line(fitz.Point(x, y), fitz.Point(x, y + 32), color=border, width=0.5)
    meta = [
        ("WEEK", f"KW {payload['week']} / {payload['year']}"),
        ("PERIOD", f"{_fmt_ro_date(payload['week_start'])} - {_fmt_ro_date(payload['week_end'])}"),
        ("SITE NAME", payload["site_name"]),
        ("CLIENT", payload["client_name"] or "-"),
    ]
    for idx, (lbl, val) in enumerate(meta):
        page.insert_text((cols[idx] + 6, y + 11), lbl, fontsize=6.5, fontname="helv", color=muted)
        page.insert_text((cols[idx] + 6, y + 24), _ascii_safe(val[:22]), fontsize=9, fontname="helv", color=(0.1, 0.1, 0.12))

    y += 46
    page.insert_text((36, y), f"Daily Reports: {payload['daily_reports_count']}   |   Average Manpower: {payload['avg_manpower']}   |   Man-days: {payload['man_days']}   |   Progress: {payload['pct_start']:.1f}% -> {payload['pct_end']:.1f}%", fontsize=8.5, fontname="helv", color=(0.1, 0.1, 0.12))
    y += 16

    page.draw_rect(fitz.Rect(36, y, 559, y + 18), color=navy, fill=navy)
    page.insert_text((42, y + 13), "Weekly Progress of Construction", fontsize=9.5, fontname="helv", color=(1, 1, 1))
    y += 18

    page.draw_rect(fitz.Rect(36, y, 559, y + 17), color=border, fill=(0.95, 0.96, 0.98), width=0.5)
    page.insert_text((42, y + 12), "Work item", fontsize=8, fontname="helv")
    page.insert_text((255, y + 12), "Planned", fontsize=8, fontname="helv")
    page.insert_text((325, y + 12), "Previous", fontsize=8, fontname="helv")
    page.insert_text((390, y + 12), "This Week", fontsize=8, fontname="helv")
    page.insert_text((455, y + 12), "Total", fontsize=8, fontname="helv")
    page.insert_text((515, y + 12), "Total %", fontsize=8, fontname="helv")
    y += 17

    for cat in payload["categories"]:
        if y > 790:
            page = doc.new_page(width=595, height=842)
            y = 40
        page.draw_rect(fitz.Rect(36, y, 559, y + 16), color=navy, fill=navy)
        page.insert_text((42, y + 11.5), _ascii_safe(f"{cat['name']} - {cat['pct']:.1f}% (+{cat['delta_pct']:.1f}%)"), fontsize=8.5, fontname="helv", color=(1, 1, 1))
        y += 16

        for it in cat["items"]:
            if y > 795:
                page = doc.new_page(width=595, height=842)
                y = 40
            page.draw_rect(fitz.Rect(36, y, 559, y + 15), color=border, width=0.4)
            page.insert_text((42, y + 11), _ascii_safe(it["name"][:40]), fontsize=8, fontname="helv")
            page.insert_text((255, y + 11), _ascii_safe(f"{it['planned']:g} {it['unit']}"), fontsize=8, fontname="helv")
            page.insert_text((325, y + 11), f"{it['previous']:g}", fontsize=8, fontname="helv")
            page.insert_text((390, y + 11), f"{it['this_week']:g}", fontsize=8, fontname="helv")
            page.insert_text((455, y + 11), f"{it['total']:g}", fontsize=8, fontname="helv")
            page.insert_text((515, y + 11), f"{it['pct']:.1f}%", fontsize=8, fontname="helv")
            y += 15

    y += 10
    for title_txt, val_txt in [
        ("Problems / Delays", payload["problems"] or "-"),
        ("Planned Activities - Next Week", payload["next_week_plan"] or "-"),
        ("General Comments", payload["comments"] or "-"),
    ]:
        if y > 760:
            page = doc.new_page(width=595, height=842)
            y = 40
        page.draw_rect(fitz.Rect(36, y, 559, y + 16), color=navy, fill=navy)
        page.insert_text((42, y + 11.5), title_txt, fontsize=8.5, fontname="helv", color=(1, 1, 1))
        y += 16
        page.draw_rect(fitz.Rect(36, y, 559, y + 24), color=border, width=0.5)
        page.insert_text((42, y + 15), _ascii_safe(val_txt[:95]), fontsize=8.5, fontname="helv")
        y += 30

    buf = doc.tobytes()
    doc.close()
    return StreamingResponse(
        io.BytesIO(buf),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Weekly_Report_{payload["site_name"]}_KW{payload["week"]}_{payload["year"]}.pdf"'},
    )


# ─── Contorizare & Row Tracking ───────────────────────────────────────────────

@router.get("/contorizare")
def get_contorizare(
    config_id: str = Query(...),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    limit: int = Query(14, ge=0, le=365),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")

    reports = (
        db.query(SiteDailyReport)
        .filter(SiteDailyReport.config_id == cfg.id, SiteDailyReport.organization_id == org_id)
        .order_by(SiteDailyReport.date.asc())
        .all()
    )
    agg = compute_cumulative_progress(cfg, reports)
    tasks_cfg = cfg.tracking_tasks or {}
    man_map = cfg.tracking_man_by_date or {}

    # Track per-item active days and average mounted/day from non-zero daily reports
    item_day_counts: Dict[str, int] = defaultdict(int)
    all_dates = sorted({r.date for r in reports})
    daily_grid_dates = list(all_dates)
    if start_date:
        daily_grid_dates = [d for d in daily_grid_dates if d >= start_date]
    if end_date:
        daily_grid_dates = [d for d in daily_grid_dates if d <= end_date]
    if limit > 0:
        daily_grid_dates = daily_grid_dates[-limit:]

    report_by_date = {r.date: r for r in reports}
    item_rates: Dict[str, List[float]] = defaultdict(list)
    for r in reports:
        for iid, v in (r.daily_values or {}).items():
            try:
                fv = float(v or 0)
                if fv > 0:
                    item_day_counts[iid] += 1
                    m_val = int(man_map.get(f"{iid}__{r.date}") or 0)
                    if m_val > 0:
                        item_rates[iid].append(fv / m_val)
            except (TypeError, ValueError):
                pass

    categories_out = []
    for cat in agg["categories"]:
        items_out = []
        for it in cat["items"]:
            iid = it["id"]
            t_meta = tasks_cfg.get(iid) or {}
            t_start = t_meta.get("start") or ""
            t_end = t_meta.get("end") or ""
            days_span = None
            if t_start and t_end:
                try:
                    d0 = datetime.strptime(t_start[:10], "%Y-%m-%d").date()
                    d1 = datetime.strptime(t_end[:10], "%Y-%m-%d").date()
                    if d1 >= d0:
                        days_span = (d1 - d0).days + 1
                except ValueError:
                    pass
            active_days = item_day_counts.get(iid, 0)
            mounted_avg = round(it["mounted"] / active_days, 1) if active_days > 0 else None
            daily_target = round(it["to_mount"] / days_span, 1) if days_span and it["to_mount"] > 0 else None
            rates = item_rates.get(iid, [])
            product_rate = round(sum(rates) / len(rates), 1) if rates else None
            man_needed = int(math.ceil(daily_target / product_rate)) if (daily_target and product_rate and product_rate > 0) else None
            items_out.append({
                **it,
                "start": t_start,
                "end": t_end,
                "days": days_span,
                "mounted_avg": mounted_avg,
                "daily_target": daily_target,
                "product_rate": product_rate,
                "man_needed": man_needed,
                "daily_cells": [
                    {
                        "date": d_str,
                        "units": float((report_by_date[d_str].daily_values or {}).get(iid) or 0.0) if d_str in report_by_date else 0.0,
                        "man": int(man_map.get(f"{iid}__{d_str}") or 0),
                    }
                    for d_str in daily_grid_dates
                ],
            })
        categories_out.append({
            "id": cat["id"],
            "name": cat["name"],
            "items": items_out,
        })

    return {
        "config_id": cfg.id,
        "site_name": cfg.site_name,
        "overall_pct": agg["overall_pct"],
        "all_dates_count": len(all_dates),
        "grid_dates": daily_grid_dates,
        "categories": categories_out,
    }


@router.put("/contorizare")
def update_contorizare(
    body: ContorizareUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == body.config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")
    if body.tracking_tasks is not None:
        merged = dict(cfg.tracking_tasks or {})
        merged.update(body.tracking_tasks)
        cfg.tracking_tasks = merged
    if body.tracking_man_by_date is not None:
        merged_m = dict(cfg.tracking_man_by_date or {})
        merged_m.update(body.tracking_man_by_date)
        cfg.tracking_man_by_date = merged_m
    db.commit()
    return {"status": "ok"}


@router.get("/rows")
def get_row_tracking(
    config_id: str = Query(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")
    return {
        "config_id": cfg.id,
        "site_name": cfg.site_name,
        "row_tracking": cfg.row_tracking_json or {"columns": [], "fields": []},
    }


@router.put("/rows")
def update_row_tracking(
    body: RowTrackingUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    org_id = current_admin.organization_id
    cfg = db.query(SiteProgressConfig).filter(SiteProgressConfig.id == body.config_id, SiteProgressConfig.organization_id == org_id).first()
    if not cfg:
        raise HTTPException(404, "Șantier negăsit")
    cfg.row_tracking_json = body.row_tracking_json
    db.commit()
    return {"status": "ok"}


@router.post("/import-backup")
async def import_daily_backup_endpoint(
    dry_run: bool = Query(True),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    try:
        raw = await file.read()
        payload = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(400, f"Fișier JSON invalid: {exc}")
    return import_daily_report_backup(
        db=db,
        organization_id=current_admin.organization_id,
        payload=payload,
        dry_run=dry_run,
    )


@router.get("/export-backup")
def export_daily_backup_endpoint(
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_super_admin),
):
    """Export full Site Progress JSON compatible with IGS_Daily_Report_Backup schema."""
    org_id = current_admin.organization_id
    configs = db.query(SiteProgressConfig).filter(SiteProgressConfig.organization_id == org_id).all()
    reports = db.query(SiteDailyReport).filter(SiteDailyReport.organization_id == org_id).all()
    weeklies = db.query(SiteWeeklyReport).filter(SiteWeeklyReport.organization_id == org_id).all()

    sites_out = []
    tracking_sites = {}
    rt_projects = []
    cfg_key_map = {}

    for c in configs:
        sid = c.legacy_site_id or c.id
        cfg_key_map[c.id] = sid
        sites_out.append({
            "id": sid,
            "name": c.site_name,
            "city": c.city or "",
            "client": c.client_name or "",
            "executioner": c.executioner or "Intervalle Group Solar",
            "defaultCompletedBy": c.default_completed_by or "",
            "staff": c.staff_defs or [],
            "machines": c.machine_defs or [],
            "categories": c.categories_json or [],
        })
        tracking_sites[sid] = {
            "tasks": c.tracking_tasks or {},
            "manByDate": c.tracking_man_by_date or {},
        }
        rt = c.row_tracking_json or {}
        if rt.get("fields") or rt.get("columns"):
            rt_projects.append({
                "id": c.id,
                "name": c.site_name,
                "columns": rt.get("columns") or [],
                "fields": rt.get("fields") or [],
            })

    reports_out = [
        {
            "id": r.legacy_id or r.id,
            "siteId": cfg_key_map.get(r.config_id, r.config_id),
            "date": r.date,
            "workFrom": r.work_from or "07:30",
            "workTo": r.work_to or "16:30",
            "temperature": r.temperature or "",
            "completedBy": r.completed_by or "",
            "status": r.status,
            "workDescription": r.work_description or "",
            "extraWorks": r.extra_works or "",
            "staff": r.staff_counts or {},
            "machines": r.machine_counts or {},
            "daily": r.daily_values or {},
            "createdByEmail": r.created_by_email or "",
            "updatedByEmail": r.updated_by_email or "",
        }
        for r in reports
    ]
    weeklies_out = [
        {
            "id": w.legacy_id or w.id,
            "siteId": cfg_key_map.get(w.config_id, w.config_id),
            "year": w.year,
            "week": w.week,
            "weekStart": w.week_start,
            "weekEnd": w.week_end,
            "status": w.status,
            "problems": w.problems or "",
            "nextWeekPlan": w.next_week_plan or "",
            "comments": w.comments or "",
            "updatedByEmail": w.updated_by_email or "",
        }
        for w in weeklies
    ]

    payload = {
        "version": 1,
        "exportedAt": datetime.utcnow().isoformat() + "Z",
        "sites": sites_out,
        "reports": reports_out,
        "weeklyReports": weeklies_out,
        "constructionTracking": {"sites": tracking_sites},
        "rowTracking": {"projects": rt_projects},
    }
    raw_bytes = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
    return StreamingResponse(
        io.BytesIO(raw_bytes),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="IGS_Daily_Report_Backup_{dt_date.today().isoformat()}.json"'},
    )
