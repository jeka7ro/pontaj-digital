"""
Admin Reports: Preview & Excel export for timesheets
Works with actual schema: Timesheet → TimesheetSegment → ConstructionSite
"""
from fastapi import APIRouter, Depends, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from datetime import datetime, date
import calendar
from app.timezone import get_local_now, get_local_today
from typing import Optional
import io
import unicodedata

from app.database import get_db
from app.models import (
    Timesheet, User, ConstructionSite, TimesheetSegment,
    TimesheetLine, Activity, Role, GeofencePause, Admin,
    PayrollDailyEntry, PayrollProfile,
)
from app.api.admin_auth import get_current_admin

router = APIRouter()


def _norm_txt(val: Optional[str]) -> str:
    if not val:
        return ""
    s = unicodedata.normalize("NFKD", val).encode("ascii", "ignore").decode("ascii")
    return " ".join(s.lower().strip().split())


def _build_report_data(db: Session, organization_id: str, date_from=None, date_to=None, employee_id=None, site_id=None):
    """Build report data — optimized: org-scoped, bulk queries, no N+1"""
    from sqlalchemy import and_

    # ── 1. Fetch matching GPS timesheets ──────────────────────────────────
    query = db.query(Timesheet).filter(
        Timesheet.organization_id == organization_id,
        Timesheet.owner_type == "USER",
    )
    dt_from = datetime.strptime(date_from, "%Y-%m-%d").date() if date_from else None
    dt_to = datetime.strptime(date_to, "%Y-%m-%d").date() if date_to else None
    if dt_from:
        query = query.filter(Timesheet.date >= dt_from)
    if dt_to:
        query = query.filter(Timesheet.date <= dt_to)
    if employee_id:
        query = query.filter(Timesheet.owner_user_id == employee_id)

    timesheets = query.order_by(Timesheet.date.desc()).all()

    ts_ids = [ts.id for ts in timesheets]
    user_ids = list({ts.owner_user_id for ts in timesheets})

    # ── 2. Bulk-load all related GPS data ──────────────────────────────────
    users_list = db.query(User).filter(User.id.in_(user_ids)).all() if user_ids else []
    user_map = {u.id: u for u in users_list}

    role_ids = list({u.role_id for u in users_list if u.role_id})
    roles_list = db.query(Role).filter(Role.id.in_(role_ids)).all() if role_ids else []
    role_map = {r.id: r for r in roles_list}

    segments_list = db.query(TimesheetSegment).filter(
        TimesheetSegment.timesheet_id.in_(ts_ids)
    ).order_by(TimesheetSegment.check_in_time.asc()).all() if ts_ids else []
    seg_by_ts = {}
    for seg in segments_list:
        seg_by_ts.setdefault(seg.timesheet_id, []).append(seg)

    site_ids = list({seg.site_id for seg in segments_list if seg.site_id})
    if site_id and site_id not in site_ids:
        site_ids.append(site_id)
    sites_list = db.query(ConstructionSite).filter(ConstructionSite.id.in_(site_ids)).all() if site_ids else []
    site_map = {s.id: s for s in sites_list}

    seg_ids = [seg.id for seg in segments_list]
    pauses_list = db.query(GeofencePause).filter(GeofencePause.segment_id.in_(seg_ids)).all() if seg_ids else []
    pauses_by_seg = {}
    for gp in pauses_list:
        pauses_by_seg.setdefault(gp.segment_id, []).append(gp)

    lines_list = db.query(TimesheetLine).filter(TimesheetLine.timesheet_id.in_(ts_ids)).all() if ts_ids else []
    act_ids = list({tl.activity_id for tl in lines_list if tl.activity_id})
    acts_list = db.query(Activity).filter(Activity.id.in_(act_ids)).all() if act_ids else []
    act_map = {a.id: a for a in acts_list}
    lines_by_ts = {}
    for tl in lines_list:
        lines_by_ts.setdefault(tl.timesheet_id, []).append(tl)

    # ── 3. Build GPS results in memory ────────────────────────────────────
    now = get_local_now()
    results = []
    gps_seen_site_days = set()
    gps_seen_user_days = set()

    for ts in timesheets:
        user = user_map.get(ts.owner_user_id)
        if not user:
            continue

        segments = seg_by_ts.get(ts.id, [])
        if not segments:
            continue

        first_seg = segments[0]
        last_seg = segments[-1]

        if site_id and first_seg.site_id != site_id:
            continue

        seg_site = site_map.get(first_seg.site_id)
        role = role_map.get(user.role_id)

        total_worked = 0.0
        total_break = 0.0
        for seg in segments:
            end_time = seg.check_out_time or now
            seg_hours = (end_time - seg.check_in_time).total_seconds() / 3600
            seg_break = 0.0
            if seg.break_start_time:
                break_end = seg.break_end_time or now
                seg_break = (break_end - seg.break_start_time).total_seconds() / 3600

            geo_pauses = pauses_by_seg.get(seg.id, [])
            geo_secs = sum(((gp.pause_end or now) - gp.pause_start).total_seconds() for gp in geo_pauses)
            total_worked += max(0, seg_hours - seg_break - geo_secs / 3600)
            total_break += seg_break

        tlines = lines_by_ts.get(ts.id, [])
        activities = []
        for tl in tlines:
            act = act_map.get(tl.activity_id)
            if act:
                activities.append(f"{act.name}: {tl.quantity_numeric or 0} {tl.unit_type or ''}")

        date_iso = ts.date.isoformat() if ts.date else ""
        sname = seg_site.name if seg_site else "Necunoscut"
        gps_seen_site_days.add((str(user.id), date_iso, _norm_txt(sname)))
        gps_seen_user_days.add((str(user.id), date_iso))

        results.append({
            "id": str(ts.id),
            "date": date_iso or None,
            "employee_id": str(user.id),
            "employee_name": user.full_name,
            "employee_code": user.employee_code,
            "role": role.name if role else "—",
            "site_name": sname,
            "check_in": first_seg.check_in_time.strftime("%H:%M") if first_seg.check_in_time else None,
            "check_out": last_seg.check_out_time.strftime("%H:%M") if last_seg.check_out_time else "—",
            "break_minutes": round(total_break * 60, 0),
            "hours_worked": round(total_worked, 2),
            "activities": "; ".join(activities) if activities else "—",
            "source": "gps",
        })

    # ── 4. Merge Hybrid Manual / Imported PayrollDailyEntry hours ─────────
    entry_q = db.query(PayrollDailyEntry, PayrollProfile).join(
        PayrollProfile, PayrollDailyEntry.profile_id == PayrollProfile.id
    ).filter(
        PayrollDailyEntry.organization_id == organization_id,
        PayrollDailyEntry.work_value.isnot(None),
        PayrollDailyEntry.work_value != "",
    )
    if dt_from:
        entry_q = entry_q.filter(PayrollDailyEntry.month >= dt_from.strftime("%Y-%m"))
    if dt_to:
        entry_q = entry_q.filter(PayrollDailyEntry.month <= dt_to.strftime("%Y-%m"))

    filter_emp_name_norm = None
    if employee_id:
        emp_obj = db.query(User).filter(User.id == employee_id).first()
        filter_emp_name_norm = _norm_txt(emp_obj.full_name) if emp_obj else None

    target_site_norm = _norm_txt(site_map[site_id].name) if (site_id and site_id in site_map) else None

    manual_rows = entry_q.all()
    if manual_rows:
        linked_uids = list({p.user_id for _, p in manual_rows if p.user_id})
        extra_users = {
            u.id: u
            for u in db.query(User).filter(User.id.in_(linked_uids)).all()
        } if linked_uids else {}
        extra_rids = list({u.role_id for u in extra_users.values() if u.role_id})
        extra_roles = {
            r.id: r
            for r in db.query(Role).filter(Role.id.in_(extra_rids)).all()
        } if extra_rids else {}

        for entry, prof in manual_rows:
            if employee_id and prof.user_id != employee_id and _norm_txt(prof.full_name) != filter_emp_name_norm:
                continue

            raw_val = (entry.work_value or "").strip().replace(",", ".")
            try:
                hrs = float(raw_val)
            except ValueError:
                continue
            if hrs <= 0:
                continue

            try:
                yr_i, mo_i = int(entry.month[:4]), int(entry.month[5:7])
                max_d = calendar.monthrange(yr_i, mo_i)[1]
                if not (1 <= entry.day <= max_d):
                    continue
                d_obj = date(yr_i, mo_i, entry.day)
            except (ValueError, TypeError):
                continue

            if dt_from and d_obj < dt_from:
                continue
            if dt_to and d_obj > dt_to:
                continue

            sname = entry.site_name or "Manual"
            snorm = _norm_txt(sname)
            if site_id:
                if entry.site_id != site_id and (not target_site_norm or target_site_norm[:7] != snorm[:7]):
                    continue

            d_iso = d_obj.isoformat()
            uid_str = str(prof.user_id) if prof.user_id else ""
            # Avoid double counting if synced from GPS or already present via live GPS timesheet
            if uid_str:
                if entry.source == "gps" and (uid_str, d_iso) in gps_seen_user_days:
                    continue
                if (uid_str, d_iso, snorm) in gps_seen_site_days:
                    continue

            u_obj = extra_users.get(prof.user_id) if prof.user_id else None
            r_obj = extra_roles.get(u_obj.role_id) if (u_obj and u_obj.role_id) else None
            src_label = "Manual" if entry.source == "manual" else ("GPS" if entry.source == "gps" else "Import")

            results.append({
                "id": f"manual_{entry.id}",
                "date": d_iso,
                "employee_id": uid_str or None,
                "employee_name": prof.full_name,
                "employee_code": u_obj.employee_code if u_obj else "MANUAL",
                "role": r_obj.name if r_obj else ("TESA · Birou" if prof.category == "tesa" else "Teren"),
                "site_name": sname,
                "check_in": src_label,
                "check_out": f"+{int(round(entry.driving_minutes))}m drv" if entry.driving_minutes else "—",
                "break_minutes": 0,
                "hours_worked": round(hrs, 2),
                "activities": f"Pontaj {src_label.lower()}",
                "source": entry.source or "manual",
            })

    results.sort(key=lambda r: (r.get("date") or "", r.get("employee_name") or ""), reverse=True)
    return results


@router.get("/timesheets/preview")
async def preview_timesheets(
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    employee_id: Optional[str] = Query(None),
    site_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    admin: Admin = Depends(get_current_admin)
):
    """Preview timesheet data"""
    results = _build_report_data(db, admin.organization_id, date_from, date_to, employee_id, site_id)
    total_hours = sum(r["hours_worked"] for r in results)

    return {
        "timesheets": results,
        "total": len(results),
        "total_hours": round(total_hours, 2)
    }


@router.get("/timesheets/excel")
async def export_timesheets_excel(
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    employee_id: Optional[str] = Query(None),
    site_id: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    admin: Admin = Depends(get_current_admin)
):
    """Export timesheets to Excel"""
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter

    results = _build_report_data(db, admin.organization_id, date_from, date_to, employee_id, site_id)

    wb = Workbook()
    ws = wb.active
    ws.title = "Pontaje"

    # Styles
    header_font = Font(bold=True, color="FFFFFF", size=11)
    header_fill = PatternFill(start_color="0f172a", end_color="1e3a5f", fill_type="solid")
    header_align = Alignment(horizontal="center", vertical="center")
    border = Border(
        left=Side(style='thin'), right=Side(style='thin'),
        top=Side(style='thin'), bottom=Side(style='thin')
    )

    headers = ["Data", "Angajat", "Cod", "Rol", "Șantier", "Intrare", "Ieșire", "Pauză (min)", "Ore Lucrate", "Activități"]

    for col, h in enumerate(headers, 1):
        cell = ws.cell(row=1, column=col, value=h)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = header_align
        cell.border = border

    total_hours = 0
    for row_idx, r in enumerate(results, 2):
        total_hours += r["hours_worked"]
        row_data = [
            r["date"], r["employee_name"], r["employee_code"], r["role"],
            r["site_name"], r["check_in"], r["check_out"],
            int(r["break_minutes"]), r["hours_worked"], r["activities"]
        ]
        for col, val in enumerate(row_data, 1):
            cell = ws.cell(row=row_idx, column=col, value=val)
            cell.border = border

    # Total row
    if results:
        tr = len(results) + 2
        ws.cell(row=tr, column=1, value="TOTAL").font = Font(bold=True)
        ws.cell(row=tr, column=9, value=round(total_hours, 2)).font = Font(bold=True)
        for col in range(1, 11):
            ws.cell(row=tr, column=col).border = border
            ws.cell(row=tr, column=col).fill = PatternFill(start_color="E7E6E6", fill_type="solid")

    # Column widths
    widths = {1: 12, 2: 22, 3: 12, 4: 15, 5: 25, 6: 8, 7: 8, 8: 10, 9: 10, 10: 40}
    for col, w in widths.items():
        ws.column_dimensions[get_column_letter(col)].width = w

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    filename = f"pontaje_{date_from or 'all'}_{date_to or 'all'}.xlsx"
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )
