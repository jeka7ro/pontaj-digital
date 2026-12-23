"""Shared site-progress aggregation helpers and idempotent Daily Report backup importer."""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.models import (
    ConstructionSite,
    SiteDailyReport,
    SiteProgressConfig,
    SiteWeeklyReport,
)
from app.services.igs_importer import normalize_text

_PROGRESS_SITE_ALIASES = {
    "seemannshausen": "seemanshausen",
    "seemanhausen": "seemanshausen",
    "eggesdorf": "eggersdorf",
    "schonefeld": "schonefeld",
}


def _match_construction_site(name: str, sites: List[ConstructionSite]) -> Optional[ConstructionSite]:
    n_name = normalize_text(name)
    alias = _PROGRESS_SITE_ALIASES.get(n_name, n_name)
    for s in sites:
        if normalize_text(s.name) in (n_name, alias):
            return s
    return None


def compute_cumulative_progress(
    config: SiteProgressConfig,
    reports: List[SiteDailyReport],
    up_to_date: Optional[str] = None,
    strictly_before_date: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Aggregate cumulative quantities per item & category across all reports in `reports`,
    optionally bounded by `up_to_date` (inclusive) or `strictly_before_date` (exclusive).
    """
    item_totals: Dict[str, float] = defaultdict(float)
    for r in reports:
        if strictly_before_date and r.date >= strictly_before_date:
            continue
        if up_to_date and r.date > up_to_date:
            continue
        for item_id, val in (r.daily_values or {}).items():
            try:
                item_totals[item_id] += float(val or 0.0)
            except (TypeError, ValueError):
                pass

    categories_out = []
    pct_sum = 0.0
    items_with_plan = 0
    for cat in (config.categories_json or []):
        cat_items = []
        cat_pct_sum = 0.0
        cat_plan_cnt = 0
        for item in (cat.get("items") or []):
            iid = item.get("id")
            planned = float(item.get("planned") or 0.0)
            mounted = round(item_totals.get(iid, 0.0), 2)
            pct = round((mounted / planned * 100.0), 1) if planned > 0 else 0.0
            if planned > 0:
                pct_sum += min(pct, 100.0)
                items_with_plan += 1
                cat_pct_sum += min(pct, 100.0)
                cat_plan_cnt += 1
            cat_items.append({
                "id": iid,
                "name": item.get("name", ""),
                "unit": item.get("unit", "pcs"),
                "planned": planned,
                "mounted": mounted,
                "to_mount": round(max(0.0, planned - mounted), 2),
                "pct": pct,
            })
        categories_out.append({
            "id": cat.get("id"),
            "name": cat.get("name", ""),
            "pct": round(cat_pct_sum / cat_plan_cnt, 1) if cat_plan_cnt else 0.0,
            "items": cat_items,
        })

    overall_pct = round(pct_sum / items_with_plan, 1) if items_with_plan else 0.0
    return {
        "overall_pct": overall_pct,
        "item_totals": dict(item_totals),
        "categories": categories_out,
    }


def compute_weekly_payload(
    config: SiteProgressConfig,
    weekly: SiteWeeklyReport,
    all_reports: List[SiteDailyReport],
) -> Dict[str, Any]:
    """Compute exact weekly stats, Mon-Sun manpower, and category progress matching Weekly Report PDF."""
    week_reports = [
        r for r in all_reports
        if weekly.week_start <= r.date <= weekly.week_end
    ]
    week_reports.sort(key=lambda r: r.date)

    total_man_days = 0
    daily_manpower: Dict[str, int] = {}
    this_week_item_totals: Dict[str, float] = defaultdict(float)

    for r in week_reports:
        day_staff = sum(int(v or 0) for v in (r.staff_counts or {}).values())
        daily_manpower[r.date] = day_staff
        total_man_days += day_staff
        for iid, val in (r.daily_values or {}).items():
            try:
                this_week_item_totals[iid] += float(val or 0.0)
            except (TypeError, ValueError):
                pass

    avg_manpower = round(total_man_days / len(week_reports), 1) if week_reports else 0.0

    # Cumulative before week & through week_end
    before_agg = compute_cumulative_progress(config, all_reports, strictly_before_date=weekly.week_start)
    through_agg = compute_cumulative_progress(config, all_reports, up_to_date=weekly.week_end)

    categories_out = []
    for cat in (config.categories_json or []):
        cat_items = []
        cat_pct_sum = 0.0
        cat_before_sum = 0.0
        cat_cnt = 0
        for item in (cat.get("items") or []):
            iid = item.get("id")
            planned = float(item.get("planned") or 0.0)
            prev_val = round(before_agg["item_totals"].get(iid, 0.0), 2)
            tw_val = round(this_week_item_totals.get(iid, 0.0), 2)
            total_val = round(prev_val + tw_val, 2)
            pct = round((total_val / planned * 100.0), 1) if planned > 0 else 0.0
            prev_pct = round((prev_val / planned * 100.0), 1) if planned > 0 else 0.0
            if planned > 0:
                cat_pct_sum += min(pct, 100.0)
                cat_before_sum += min(prev_pct, 100.0)
                cat_cnt += 1
            cat_items.append({
                "id": iid,
                "name": item.get("name", ""),
                "unit": item.get("unit", "pcs"),
                "planned": planned,
                "previous": prev_val,
                "this_week": tw_val,
                "total": total_val,
                "pct": pct,
            })
        cur_cat_pct = round(cat_pct_sum / cat_cnt, 1) if cat_cnt else 0.0
        prev_cat_pct = round(cat_before_sum / cat_cnt, 1) if cat_cnt else 0.0
        categories_out.append({
            "id": cat.get("id"),
            "name": cat.get("name", ""),
            "pct": cur_cat_pct,
            "delta_pct": round(cur_cat_pct - prev_cat_pct, 1),
            "items": cat_items,
        })

    return {
        "id": weekly.id,
        "config_id": config.id,
        "site_name": config.site_name,
        "client_name": config.client_name or "",
        "executioner": config.executioner or "Intervalle Group Solar",
        "year": weekly.year,
        "week": weekly.week,
        "week_start": weekly.week_start,
        "week_end": weekly.week_end,
        "status": weekly.status,
        "problems": weekly.problems or "",
        "next_week_plan": weekly.next_week_plan or "",
        "comments": weekly.comments or "",
        "updated_by_email": weekly.updated_by_email or "",
        "daily_reports_count": len(week_reports),
        "avg_manpower": avg_manpower,
        "man_days": total_man_days,
        "pct_start": before_agg["overall_pct"],
        "pct_end": through_agg["overall_pct"],
        "daily_manpower": daily_manpower,
        "categories": categories_out,
    }


def import_daily_report_backup(
    db: Session,
    organization_id: str,
    payload: Dict[str, Any],
    dry_run: bool = True,
) -> Dict[str, Any]:
    """
    Idempotent non-destructive importer for `IGS_Daily_Report_Backup_*.json`.
    - Maps legacy sites to existing `ConstructionSite` rows without creating duplicate sites.
    - Imports site templates, 199+ daily reports, weekly reports, Contorizare dates/MAN, and Row Tracking.
    """
    sites_raw = payload.get("sites") or []
    reports_raw = payload.get("reports") or []
    weekly_raw = payload.get("weeklyReports") or []
    tracking_sites = (payload.get("constructionTracking") or {}).get("sites") or {}
    row_projects = (payload.get("rowTracking") or {}).get("projects") or []

    db_sites = db.query(ConstructionSite).filter(ConstructionSite.organization_id == organization_id).all()
    existing_configs = db.query(SiteProgressConfig).filter(SiteProgressConfig.organization_id == organization_id).all()
    cfg_by_legacy = {c.legacy_site_id: c for c in existing_configs if c.legacy_site_id}
    cfg_by_norm_name = {normalize_text(c.site_name): c for c in existing_configs}

    # Index rowTracking projects by normalized project name
    row_proj_by_name: Dict[str, Dict[str, Any]] = {}
    for proj in row_projects:
        if isinstance(proj, dict) and proj.get("name"):
            row_proj_by_name[normalize_text(proj["name"])] = proj

    report = {
        "dry_run": dry_run,
        "sites_matched_db": [],
        "sites_created_db": [],
        "configs_upserted": 0,
        "reports_created": 0,
        "reports_skipped_existing": 0,
        "weekly_created": 0,
        "weekly_skipped_existing": 0,
        "row_tracking_projects": [p.get("name") for p in row_projects if isinstance(p, dict)],
    }

    legacy_site_to_cfg: Dict[str, SiteProgressConfig] = {}
    now_dt = datetime.utcnow()

    for s_raw in sites_raw:
        leg_sid = s_raw.get("id")
        sname = (s_raw.get("name") or "").strip()
        if not leg_sid or not sname:
            continue

        matched_db_site = _match_construction_site(sname, db_sites)
        if matched_db_site:
            report["sites_matched_db"].append({"backup": sname, "db_site": matched_db_site.name, "id": matched_db_site.id})
            canonical_name = matched_db_site.name
        else:
            report["sites_created_db"].append(sname)
            canonical_name = sname
            if not dry_run:
                matched_db_site = ConstructionSite(
                    organization_id=organization_id,
                    name=sname,
                    city=s_raw.get("city"),
                    address=s_raw.get("city"),
                    client_name=s_raw.get("client"),
                    status="active",
                )
                db.add(matched_db_site)
                db.flush()
                db_sites.append(matched_db_site)

        ct_site = tracking_sites.get(leg_sid) or {}
        # Find rowTracking matching either backup name or canonical DB name
        norm_s = normalize_text(sname)
        alias_s = _PROGRESS_SITE_ALIASES.get(norm_s, norm_s)
        row_data = (
            row_proj_by_name.get(norm_s)
            or row_proj_by_name.get(alias_s)
            or next((v for k, v in row_proj_by_name.items() if k[:6] == norm_s[:6]), None)
            or {}
        )

        cfg = cfg_by_legacy.get(leg_sid) or cfg_by_norm_name.get(norm_s) or cfg_by_norm_name.get(alias_s)
        if not dry_run:
            if cfg is None:
                cfg = SiteProgressConfig(
                    organization_id=organization_id,
                    site_id=matched_db_site.id if matched_db_site else None,
                    legacy_site_id=leg_sid,
                    site_name=sname,
                    city=s_raw.get("city"),
                    client_name=s_raw.get("client"),
                    executioner=s_raw.get("executioner") or "Intervalle Group Solar",
                    default_completed_by=s_raw.get("defaultCompletedBy"),
                    staff_defs=s_raw.get("staff") or [],
                    machine_defs=s_raw.get("machines") or [],
                    categories_json=s_raw.get("categories") or [],
                    tracking_tasks=ct_site.get("tasks") or {},
                    tracking_man_by_date=ct_site.get("manByDate") or {},
                    row_tracking_json={
                        "columns": row_data.get("columns") or [],
                        "fields": row_data.get("fields") or [],
                    },
                )
                db.add(cfg)
                db.flush()
                cfg_by_legacy[leg_sid] = cfg
                cfg_by_norm_name[norm_s] = cfg
            else:
                if not cfg.legacy_site_id:
                    cfg.legacy_site_id = leg_sid
                if not cfg.site_id and matched_db_site:
                    cfg.site_id = matched_db_site.id
                if not cfg.categories_json and s_raw.get("categories"):
                    cfg.categories_json = s_raw.get("categories")
                if not cfg.staff_defs and s_raw.get("staff"):
                    cfg.staff_defs = s_raw.get("staff")
                if not cfg.machine_defs and s_raw.get("machines"):
                    cfg.machine_defs = s_raw.get("machines")
                if not cfg.tracking_tasks and ct_site.get("tasks"):
                    cfg.tracking_tasks = ct_site.get("tasks")
                if not cfg.tracking_man_by_date and ct_site.get("manByDate"):
                    cfg.tracking_man_by_date = ct_site.get("manByDate")
                if not (cfg.row_tracking_json or {}).get("fields") and row_data.get("fields"):
                    cfg.row_tracking_json = {
                        "columns": row_data.get("columns") or [],
                        "fields": row_data.get("fields") or [],
                    }
            legacy_site_to_cfg[leg_sid] = cfg
            report["configs_upserted"] += 1
        else:
            report["configs_upserted"] += 1

    if dry_run:
        existing_r_leg = {
            r[0]
            for r in db.query(SiteDailyReport.legacy_id)
            .filter(SiteDailyReport.organization_id == organization_id, SiteDailyReport.legacy_id.isnot(None))
            .all()
        }
        existing_w_leg = {
            w[0]
            for w in db.query(SiteWeeklyReport.legacy_id)
            .filter(SiteWeeklyReport.organization_id == organization_id, SiteWeeklyReport.legacy_id.isnot(None))
            .all()
        }
        for rep in reports_raw:
            if rep.get("id") in existing_r_leg:
                report["reports_skipped_existing"] += 1
            else:
                report["reports_created"] += 1
        for wk in weekly_raw:
            if wk.get("id") in existing_w_leg:
                report["weekly_skipped_existing"] += 1
            else:
                report["weekly_created"] += 1
        return report

    # Daily Reports bulk insert cleanly skipping existing legacy IDs or (config_id, date)
    existing_rep_rows = db.query(SiteDailyReport.legacy_id, SiteDailyReport.config_id, SiteDailyReport.date).filter(
        SiteDailyReport.organization_id == organization_id
    ).all()
    existing_rep_leg = {r[0] for r in existing_rep_rows if r[0]}
    existing_rep_cfg_date = {(r[1], r[2]) for r in existing_rep_rows}

    to_insert_reports = []
    for rep in reports_raw:
        leg_id = rep.get("id")
        cfg = legacy_site_to_cfg.get(rep.get("siteId"))
        rep_date = (rep.get("date") or "").strip()
        if not cfg or not rep_date:
            continue
        if (leg_id and leg_id in existing_rep_leg) or (cfg.id, rep_date) in existing_rep_cfg_date:
            report["reports_skipped_existing"] += 1
            continue
        to_insert_reports.append({
            "id": str(uuid.uuid4()),
            "organization_id": organization_id,
            "config_id": cfg.id,
            "site_id": cfg.site_id,
            "legacy_id": leg_id,
            "date": rep_date,
            "work_from": rep.get("workFrom") or "07:30",
            "work_to": rep.get("workTo") or "16:30",
            "temperature": str(rep.get("temperature") or ""),
            "completed_by": rep.get("completedBy") or cfg.default_completed_by or "",
            "status": rep.get("status") or "final",
            "work_description": rep.get("workDescription") or "",
            "extra_works": rep.get("extraWorks") or "",
            "staff_counts": rep.get("staff") or {},
            "machine_counts": rep.get("machines") or {},
            "daily_values": rep.get("daily") or {},
            "created_by_email": rep.get("createdByEmail"),
            "updated_by_email": rep.get("updatedByEmail"),
            "created_at": now_dt,
            "updated_at": now_dt,
        })
        if leg_id:
            existing_rep_leg.add(leg_id)
        existing_rep_cfg_date.add((cfg.id, rep_date))
        report["reports_created"] += 1

    if to_insert_reports:
        db.bulk_insert_mappings(SiteDailyReport, to_insert_reports)

    # Weekly Reports
    existing_wk_rows = db.query(
        SiteWeeklyReport.legacy_id, SiteWeeklyReport.config_id, SiteWeeklyReport.year, SiteWeeklyReport.week
    ).filter(SiteWeeklyReport.organization_id == organization_id).all()
    existing_wk_leg = {w[0] for w in existing_wk_rows if w[0]}
    existing_wk_key = {(w[1], w[2], w[3]) for w in existing_wk_rows}

    to_insert_weekly = []
    for wk in weekly_raw:
        leg_id = wk.get("id")
        cfg = legacy_site_to_cfg.get(wk.get("siteId"))
        if not cfg:
            continue
        yr = int(wk.get("year") or 2026)
        wnum = int(wk.get("week") or 1)
        if (leg_id and leg_id in existing_wk_leg) or (cfg.id, yr, wnum) in existing_wk_key:
            report["weekly_skipped_existing"] += 1
            continue
        to_insert_weekly.append({
            "id": str(uuid.uuid4()),
            "organization_id": organization_id,
            "config_id": cfg.id,
            "site_id": cfg.site_id,
            "legacy_id": leg_id,
            "year": yr,
            "week": wnum,
            "week_start": wk.get("weekStart") or "",
            "week_end": wk.get("weekEnd") or "",
            "status": wk.get("status") or "final",
            "problems": wk.get("problems") or "",
            "next_week_plan": wk.get("nextWeekPlan") or "",
            "comments": wk.get("comments") or "",
            "created_by_email": wk.get("createdByEmail"),
            "updated_by_email": wk.get("updatedByEmail"),
            "created_at": now_dt,
            "updated_at": now_dt,
        })
        if leg_id:
            existing_wk_leg.add(leg_id)
        existing_wk_key.add((cfg.id, yr, wnum))
        report["weekly_created"] += 1

    if to_insert_weekly:
        db.bulk_insert_mappings(SiteWeeklyReport, to_insert_weekly)

    db.commit()
    return report
