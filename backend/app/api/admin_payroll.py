"""Admin Payroll, Time Bank, Matrix Timesheet, Annual Summary, Excel/PDF Export & Backup Import API."""

from __future__ import annotations

import calendar
import io
import json
from collections import defaultdict
from datetime import date, datetime
from typing import Any, Dict, List, Optional

import fitz  # PyMuPDF
import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.admin_auth import get_current_admin
from app.database import get_db
from app.models import (
    Admin,
    ConstructionSite,
    PayrollAuditLog,
    PayrollDailyEntry,
    PayrollMonthLock,
    PayrollMonthlyRecord,
    PayrollProfile,
    PayrollTimeBankAction,
    PayrollTransaction,
    Timesheet,
    TimesheetSegment,
    User,
)
from app.services.igs_importer import (
    DEFAULT_DRIVING_RATE,
    compute_payroll_row,
    currency_symbol,
    import_igs_backup,
    normalize_currency,
    parse_iso_date,
)

router = APIRouter(prefix="/admin/payroll", tags=["Admin - Salarizare"])

MONTH_NAMES_RO = [
    "", "Ianuarie", "Februarie", "Martie", "Aprilie", "Mai", "Iunie",
    "Iulie", "August", "Septembrie", "Octombrie", "Noiembrie", "Decembrie",
]


def require_payroll_admin(current_admin: Admin = Depends(get_current_admin)) -> Admin:
    if not current_admin.is_super_admin and (current_admin.role or "").upper() not in ("ADMIN", "SUPER_ADMIN"):
        raise HTTPException(status_code=403, detail="Acces permis doar pentru Admin / Super Admin")
    return current_admin


# ─── Pydantic Bodies ──────────────────────────────────────────────────────────

class ProfileCreateBody(BaseModel):
    full_name: str
    category: str = "teren"  # teren | tesa
    is_active: bool = True
    hire_date: Optional[str] = None
    end_date: Optional[str] = None
    hourly_rate: float = 0.0
    monthly_salary: float = 0.0
    driving_rate: float = DEFAULT_DRIVING_RATE
    currency: str = "EUR"
    private_notes: Optional[str] = None
    user_id: Optional[str] = None


class ProfileUpdateBody(BaseModel):
    full_name: Optional[str] = None
    category: Optional[str] = None
    is_active: Optional[bool] = None
    hire_date: Optional[str] = None
    end_date: Optional[str] = None
    hourly_rate: Optional[float] = None
    monthly_salary: Optional[float] = None
    driving_rate: Optional[float] = None
    currency: Optional[str] = None
    private_notes: Optional[str] = None


class MonthlyRecordUpdateBody(BaseModel):
    hours_worked: Optional[float] = None
    driving_hours: Optional[float] = None
    hourly_rate: Optional[float] = None
    monthly_salary: Optional[float] = None
    driving_rate: Optional[float] = None
    currency: Optional[str] = None
    bonus: Optional[float] = None
    legacy_deductions: Optional[float] = None
    payment_status: Optional[str] = None
    payment_date: Optional[str] = None
    notes: Optional[str] = None
    private_notes: Optional[str] = None


class TransactionCreateBody(BaseModel):
    profile_id: str
    month: str
    tx_type: str  # advance | retention | salary_payment
    amount: float
    tx_date: Optional[str] = None
    note: Optional[str] = None


class MatrixCellUpdateBody(BaseModel):
    profile_id: str
    month: str
    day: int
    site_id: Optional[str] = None
    site_name: Optional[str] = None
    work_value: Optional[str] = None
    driving_minutes: Optional[float] = None


class MatrixBulkApplyBody(BaseModel):
    month: str
    day: int
    site_id: Optional[str] = None
    site_name: Optional[str] = None
    profile_ids: List[str]
    work_value: str


class MatrixPasteCell(BaseModel):
    profile_id: str
    day: int
    value: str


class MatrixBatchPasteBody(BaseModel):
    month: str
    site_id: Optional[str] = None
    site_name: Optional[str] = None
    layer: str = "work"  # work | driving
    cells: List[MatrixPasteCell]


class CopyMonthBody(BaseModel):
    source_month: str
    target_month: str


class MonthLockBody(BaseModel):
    locked: bool
    note: Optional[str] = None


class TimeBankActionBody(BaseModel):
    profile_id: str
    month: str
    bank_kind: str = "work"  # work | driving
    action_type: str = "payout"  # payout | adjust | add
    hours_delta: float
    amount_delta: float = 0.0
    note: Optional[str] = None


# ─── Internal Helpers ─────────────────────────────────────────────────────────

def _log_audit(
    db: Session,
    org_id: str,
    admin: Admin,
    action: str,
    details: str,
    month: Optional[str] = None,
    profile_id: Optional[str] = None,
    profile_name: Optional[str] = None,
):
    db.add(
        PayrollAuditLog(
            organization_id=org_id,
            month=month,
            profile_id=profile_id,
            profile_name=profile_name,
            admin_id=admin.id,
            admin_name=admin.full_name,
            action=action,
            details=details,
        )
    )


def _assert_month_unlocked(db: Session, org_id: str, month: str):
    lock = (
        db.query(PayrollMonthLock)
        .filter(PayrollMonthLock.organization_id == org_id, PayrollMonthLock.month == month)
        .first()
    )
    if lock and lock.is_locked:
        raise HTTPException(status_code=400, detail=f"Luna {month} este închisă. Redeschide luna înainte de a face modificări.")


def _get_or_create_record(
    db: Session,
    org_id: str,
    profile: PayrollProfile,
    month: str,
) -> PayrollMonthlyRecord:
    rec = (
        db.query(PayrollMonthlyRecord)
        .filter(
            PayrollMonthlyRecord.organization_id == org_id,
            PayrollMonthlyRecord.profile_id == profile.id,
            PayrollMonthlyRecord.month == month,
        )
        .first()
    )
    if rec is None:
        rec = PayrollMonthlyRecord(
            organization_id=org_id,
            profile_id=profile.id,
            month=month,
            hours_worked=0.0,
            driving_hours=0.0,
            hourly_rate=float(profile.hourly_rate or 0.0),
            monthly_salary=float(profile.monthly_salary or 0.0),
            driving_rate=float(profile.driving_rate or DEFAULT_DRIVING_RATE),
            currency=normalize_currency(profile.currency),
            payment_status="de_calculat",
            source="manual",
        )
        db.add(rec)
        db.flush()
    return rec


def _recompute_profile_month_from_daily(
    db: Session,
    org_id: str,
    profile: PayrollProfile,
    month: str,
):
    """Aggregate numeric hours & driving minutes across all sites for (profile, month) cleanly."""
    entries = (
        db.query(PayrollDailyEntry)
        .filter(
            PayrollDailyEntry.organization_id == org_id,
            PayrollDailyEntry.profile_id == profile.id,
            PayrollDailyEntry.month == month,
        )
        .all()
    )
    total_hours = 0.0
    total_driving_mins = 0.0
    for e in entries:
        if e.work_value:
            sval = e.work_value.strip().replace(",", ".")
            try:
                num = float(sval)
                if num > 0:
                    total_hours += num
            except ValueError:
                pass
        if e.driving_minutes:
            total_driving_mins += float(e.driving_minutes or 0.0)

    rec = _get_or_create_record(db, org_id, profile, month)
    if (profile.category or "teren").lower() != "tesa":
        rec.hours_worked = round(total_hours, 2)
        rec.driving_hours = round(total_driving_mins / 60.0, 2)


def _load_month_rows(
    db: Session,
    org_id: str,
    month: str,
    limit_mode: str = "normal_207",
    category_filter: Optional[str] = None,
) -> tuple[List[Dict[str, Any]], bool]:
    profiles_q = db.query(PayrollProfile).filter(PayrollProfile.organization_id == org_id)
    if category_filter:
        profiles_q = profiles_q.filter(PayrollProfile.category == category_filter)
    profiles = profiles_q.order_by(PayrollProfile.full_name.asc()).all()

    records = (
        db.query(PayrollMonthlyRecord)
        .filter(PayrollMonthlyRecord.organization_id == org_id, PayrollMonthlyRecord.month == month)
        .all()
    )
    rec_by_profile = {r.profile_id: r for r in records}

    txs = (
        db.query(PayrollTransaction)
        .filter(PayrollTransaction.organization_id == org_id, PayrollTransaction.month == month)
        .order_by(PayrollTransaction.tx_date.asc(), PayrollTransaction.created_at.asc())
        .all()
    )
    tx_by_profile: Dict[str, List[PayrollTransaction]] = defaultdict(list)
    for tx in txs:
        tx_by_profile[tx.profile_id].append(tx)

    lock = (
        db.query(PayrollMonthLock)
        .filter(PayrollMonthLock.organization_id == org_id, PayrollMonthLock.month == month)
        .first()
    )
    is_locked = bool(lock and lock.is_locked)

    rows = []
    for prof in profiles:
        rec = rec_by_profile.get(prof.id)
        # Keep rows that either have a record this month OR employee is active
        if rec is None and not prof.is_active:
            continue
        row = compute_payroll_row(prof, rec, tx_by_profile.get(prof.id, []), limit_mode=limit_mode)
        rows.append(row)

    return rows, is_locked


def _currency_totals(rows: List[Dict[str, Any]], key: str) -> Dict[str, float]:
    totals: Dict[str, float] = defaultdict(float)
    for r in rows:
        totals[r["currency"]] += float(r.get(key) or 0.0)
    return {k: round(v, 2) for k, v in totals.items() if abs(v) > 0.0001 or k == "EUR"}


def _ascii_safe(text: str) -> str:
    """Ensure PyMuPDF Helvetica built-in font renders clean readable Romanian letters without tofu glyphs."""
    replacements = {
        "ă": "a", "Ă": "A", "â": "a", "Â": "A", "î": "i", "Î": "I",
        "ș": "s", "Ș": "S", "ş": "s", "Ş": "S", "ț": "t", "Ț": "T", "ţ": "t", "Ţ": "T",
        "€": "EUR", "—": "-", "–": "-", "•": "*",
    }
    for k, v in replacements.items():
        text = text.replace(k, v)
    return text.encode("latin-1", "replace").decode("latin-1")


# ─── Endpoints ────────────────────────────────────────────────────────────────

@router.get("/overview")
def get_payroll_overview(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    limit_mode: str = Query("normal_207"),
    category: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    rows, is_locked = _load_month_rows(db, org_id, month, limit_mode=limit_mode, category_filter=category)

    active_rows = [r for r in rows if r["is_active"]]
    paid_count = sum(1 for r in rows if r["payment_status"] == "platit")
    warnings_list = [r for r in rows if r["needs_review"]]

    # Available months in DB
    month_vals = sorted(
        {
            m[0]
            for m in db.query(PayrollMonthlyRecord.month)
            .filter(PayrollMonthlyRecord.organization_id == org_id)
            .distinct()
            .all()
        }
        | {month},
        reverse=True,
    )

    kpis = {
        "active_count": len(active_rows),
        "total_rows": len(rows),
        "paid_count": paid_count,
        "total_hours": round(sum(r["hours_worked"] for r in rows), 2),
        "total_payable_hours": round(sum(r["payable_hours"] for r in rows), 2),
        "total_driving_hours": round(sum(r["driving_hours"] for r in rows), 2),
        "warnings_count": len(warnings_list),
        "totals_by_currency": {
            "salariu_real": _currency_totals(rows, "salariu_real"),
            "rest_de_plata": _currency_totals(rows, "rest_de_plata"),
            "advances": _currency_totals(rows, "advances"),
            "retentions": _currency_totals(rows, "retentions"),
            "lichidare": _currency_totals(rows, "lichidare"),
            "diferenta_condus": _currency_totals(rows, "diferenta_condus"),
        },
    }

    return {
        "month": month,
        "limit_mode": limit_mode,
        "is_locked": is_locked,
        "available_months": month_vals,
        "kpis": kpis,
        "rows": rows,
        "warnings": warnings_list,
    }


@router.post("/profiles")
def create_payroll_profile(
    body: ProfileCreateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    prof = PayrollProfile(
        organization_id=org_id,
        user_id=body.user_id,
        full_name=body.full_name.strip(),
        category="tesa" if body.category.lower() == "tesa" else "teren",
        is_active=body.is_active,
        hire_date=parse_iso_date(body.hire_date),
        end_date=parse_iso_date(body.end_date),
        hourly_rate=body.hourly_rate,
        monthly_salary=body.monthly_salary,
        driving_rate=body.driving_rate,
        currency=normalize_currency(body.currency),
        private_notes=body.private_notes,
    )
    db.add(prof)
    db.flush()
    _log_audit(db, org_id, current_admin, "CREATE_PROFILE", f"Profil salarizare creat: {prof.full_name}", profile_id=prof.id, profile_name=prof.full_name)
    db.commit()
    return {"id": prof.id, "full_name": prof.full_name}


@router.put("/profiles/{profile_id}")
def update_payroll_profile(
    profile_id: str,
    body: ProfileUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    prof = db.query(PayrollProfile).filter(PayrollProfile.id == profile_id, PayrollProfile.organization_id == org_id).first()
    if not prof:
        raise HTTPException(404, "Profilul de salarizare nu există")

    if body.full_name is not None:
        prof.full_name = body.full_name.strip()
    if body.category is not None:
        prof.category = "tesa" if body.category.lower() == "tesa" else "teren"
    if body.is_active is not None:
        prof.is_active = body.is_active
    if body.hire_date is not None:
        prof.hire_date = parse_iso_date(body.hire_date)
    if body.end_date is not None:
        prof.end_date = parse_iso_date(body.end_date)
    if body.hourly_rate is not None:
        prof.hourly_rate = body.hourly_rate
    if body.monthly_salary is not None:
        prof.monthly_salary = body.monthly_salary
    if body.driving_rate is not None:
        prof.driving_rate = body.driving_rate
    if body.currency is not None:
        prof.currency = normalize_currency(body.currency)
    if body.private_notes is not None:
        prof.private_notes = body.private_notes

    # Keep linked User enriched
    if prof.user_id:
        user = db.query(User).filter(User.id == prof.user_id, User.organization_id == org_id).first()
        if user:
            if body.hourly_rate is not None:
                user.hourly_rate = body.hourly_rate
            if body.monthly_salary is not None:
                user.monthly_salary = body.monthly_salary
            if body.currency is not None:
                user.payroll_currency = normalize_currency(body.currency)
            if body.hire_date is not None:
                user.hire_date = prof.hire_date
            if body.end_date is not None:
                user.end_date = prof.end_date

    _log_audit(db, org_id, current_admin, "UPDATE_PROFILE", f"Actualizare profil {prof.full_name}", profile_id=prof.id, profile_name=prof.full_name)
    db.commit()
    return {"status": "ok"}


@router.put("/records/{profile_id}/{month}")
def update_monthly_record(
    profile_id: str,
    month: str,
    body: MonthlyRecordUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, month)

    prof = db.query(PayrollProfile).filter(PayrollProfile.id == profile_id, PayrollProfile.organization_id == org_id).first()
    if not prof:
        raise HTTPException(404, "Angajat negăsit")

    rec = _get_or_create_record(db, org_id, prof, month)
    changes = []
    for field in (
        "hours_worked", "driving_hours", "hourly_rate", "monthly_salary",
        "driving_rate", "bonus", "legacy_deductions", "payment_status",
        "payment_date", "notes", "private_notes",
    ):
        val = getattr(body, field)
        if val is not None:
            setattr(rec, field, val)
            changes.append(f"{field}={val}")
    if body.currency is not None:
        rec.currency = normalize_currency(body.currency)
        changes.append(f"currency={rec.currency}")

    # Sync default base rate on profile as well if updated cleanly
    if body.hourly_rate is not None and float(body.hourly_rate) > 0:
        prof.hourly_rate = body.hourly_rate
    if body.monthly_salary is not None and float(body.monthly_salary) > 0:
        prof.monthly_salary = body.monthly_salary

    _log_audit(
        db, org_id, current_admin, "UPDATE_RECORD",
        f"{prof.full_name} ({month}): " + ", ".join(changes[:6]),
        month=month, profile_id=prof.id, profile_name=prof.full_name,
    )
    db.commit()

    txs = (
        db.query(PayrollTransaction)
        .filter(PayrollTransaction.record_id == rec.id)
        .order_by(PayrollTransaction.tx_date.asc(), PayrollTransaction.created_at.asc())
        .all()
    )
    return compute_payroll_row(prof, rec, txs)


@router.post("/transactions")
def add_transaction(
    body: TransactionCreateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, body.month)
    if body.tx_type not in ("advance", "retention", "salary_payment"):
        raise HTTPException(400, "Tip tranzacție invalid (advance / retention / salary_payment)")

    prof = db.query(PayrollProfile).filter(PayrollProfile.id == body.profile_id, PayrollProfile.organization_id == org_id).first()
    if not prof:
        raise HTTPException(404, "Angajat negăsit")

    rec = _get_or_create_record(db, org_id, prof, body.month)
    tx = PayrollTransaction(
        organization_id=org_id,
        record_id=rec.id,
        profile_id=prof.id,
        month=body.month,
        tx_type=body.tx_type,
        amount=float(body.amount),
        tx_date=body.tx_date or date.today().isoformat(),
        note=body.note,
    )
    db.add(tx)
    _log_audit(
        db, org_id, current_admin, "ADD_TRANSACTION",
        f"{prof.full_name} ({body.month}): {body.tx_type} {body.amount} ({body.note or '-'})",
        month=body.month, profile_id=prof.id, profile_name=prof.full_name,
    )
    db.commit()
    return {"id": tx.id}


@router.delete("/transactions/{tx_id}")
def delete_transaction(
    tx_id: str,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    tx = db.query(PayrollTransaction).filter(PayrollTransaction.id == tx_id, PayrollTransaction.organization_id == org_id).first()
    if not tx:
        raise HTTPException(404, "Tranzacția nu există")
    _assert_month_unlocked(db, org_id, tx.month)

    _log_audit(
        db, org_id, current_admin, "DELETE_TRANSACTION",
        f"Șters {tx.tx_type} {tx.amount} ({tx.month})",
        month=tx.month, profile_id=tx.profile_id,
    )
    db.delete(tx)
    db.commit()
    return {"status": "deleted"}


@router.post("/copy-month")
def copy_month_rates(
    body: CopyMonthBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, body.target_month)

    src_records = (
        db.query(PayrollMonthlyRecord)
        .filter(PayrollMonthlyRecord.organization_id == org_id, PayrollMonthlyRecord.month == body.source_month)
        .all()
    )
    existing_target = {
        r.profile_id: r
        for r in db.query(PayrollMonthlyRecord)
        .filter(PayrollMonthlyRecord.organization_id == org_id, PayrollMonthlyRecord.month == body.target_month)
        .all()
    }
    copied = 0
    for sr in src_records:
        if sr.profile_id not in existing_target:
            db.add(
                PayrollMonthlyRecord(
                    organization_id=org_id,
                    profile_id=sr.profile_id,
                    month=body.target_month,
                    hours_worked=0.0,
                    driving_hours=0.0,
                    hourly_rate=sr.hourly_rate,
                    monthly_salary=sr.monthly_salary,
                    driving_rate=sr.driving_rate,
                    currency=sr.currency,
                    payment_status="de_calculat",
                    source="copied",
                )
            )
            copied += 1

    _log_audit(db, org_id, current_admin, "COPY_MONTH", f"Copiat {copied} tarife din {body.source_month} în {body.target_month}", month=body.target_month)
    db.commit()
    return {"copied": copied, "target_month": body.target_month}


@router.post("/months/{month}/lock")
def toggle_month_lock(
    month: str,
    body: MonthLockBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    lock = (
        db.query(PayrollMonthLock)
        .filter(PayrollMonthLock.organization_id == org_id, PayrollMonthLock.month == month)
        .first()
    )
    now = datetime.utcnow()
    if lock is None:
        lock = PayrollMonthLock(
            organization_id=org_id,
            month=month,
            is_locked=body.locked,
            locked_at=now if body.locked else None,
            locked_by_admin_id=current_admin.id,
            note=body.note,
        )
        db.add(lock)
    else:
        lock.is_locked = body.locked
        if body.locked:
            lock.locked_at = now
            lock.locked_by_admin_id = current_admin.id
        else:
            lock.reopened_at = now
        if body.note is not None:
            lock.note = body.note

    _log_audit(db, org_id, current_admin, "LOCK_MONTH" if body.locked else "REOPEN_MONTH", f"Luna {month}: locked={body.locked}", month=month)
    db.commit()
    return {"month": month, "is_locked": lock.is_locked}


@router.get("/matrix")
def get_matrix(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    site_name: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    year_num, mon_num = int(month[:4]), int(month[5:7])
    days_in_month = calendar.monthrange(year_num, mon_num)[1]

    # Collect known site names (DB sites + TESA + imported daily site names)
    db_sites = (
        db.query(ConstructionSite)
        .filter(ConstructionSite.organization_id == org_id)
        .order_by(ConstructionSite.name.asc())
        .all()
    )
    daily_site_names = {
        r[0]
        for r in db.query(PayrollDailyEntry.site_name)
        .filter(PayrollDailyEntry.organization_id == org_id, PayrollDailyEntry.month == month, PayrollDailyEntry.site_name.isnot(None))
        .distinct()
        .all()
    }
    site_options = [{"id": s.id, "name": s.name} for s in db_sites]
    known_names = {s.name for s in db_sites}
    if "TESA - Birou" not in known_names:
        site_options.append({"id": None, "name": "TESA - Birou"})
        known_names.add("TESA - Birou")
    for sn in sorted(daily_site_names):
        if sn not in known_names:
            site_options.append({"id": None, "name": sn})

    selected_site = site_name or (site_options[0]["name"] if site_options else "TESA - Birou")

    entries_q = db.query(
        PayrollDailyEntry.profile_id,
        PayrollDailyEntry.day,
        PayrollDailyEntry.work_value,
        PayrollDailyEntry.driving_minutes,
        PayrollDailyEntry.source,
    ).filter(
        PayrollDailyEntry.organization_id == org_id,
        PayrollDailyEntry.month == month,
    )
    if selected_site != "__ALL__":
        entries_q = entries_q.filter(PayrollDailyEntry.site_name == selected_site)
    entries = entries_q.all()

    cells_by_profile: Dict[str, Dict[int, Dict[str, Any]]] = defaultdict(dict)
    for prof_id, day_val, work_val, drv_mins, src_val in entries:
        cells_by_profile[prof_id][day_val] = {
            "work_value": work_val or "",
            "driving_minutes": float(drv_mins or 0.0),
            "source": src_val or "manual",
        }

    profiles_q = db.query(PayrollProfile).filter(PayrollProfile.organization_id == org_id)
    if selected_site == "TESA - Birou" or category == "tesa":
        profiles_q = profiles_q.filter(PayrollProfile.category == "tesa")
    elif category == "teren":
        profiles_q = profiles_q.filter(PayrollProfile.category == "teren")
    profiles = profiles_q.order_by(PayrollProfile.full_name.asc()).all()

    matrix_rows = []
    for prof in profiles:
        p_cells = cells_by_profile.get(prof.id, {})
        if not prof.is_active and not p_cells:
            continue
        total_hours = 0.0
        total_driving_mins = 0.0
        present_days = 0
        for d_idx in range(1, days_in_month + 1):
            cell = p_cells.get(d_idx)
            if not cell:
                continue
            wv = (cell["work_value"] or "").strip()
            if wv:
                if wv.upper() == "P":
                    present_days += 1
                else:
                    try:
                        total_hours += float(wv.replace(",", "."))
                    except ValueError:
                        pass
            total_driving_mins += cell["driving_minutes"]

        matrix_rows.append({
            "profile_id": prof.id,
            "full_name": prof.full_name,
            "category": prof.category,
            "is_active": prof.is_active,
            "days": {str(d): p_cells[d] for d in sorted(p_cells.keys())},
            "total_hours": round(total_hours, 2),
            "present_days": present_days,
            "total_driving_minutes": round(total_driving_mins, 1),
        })

    lock = (
        db.query(PayrollMonthLock)
        .filter(PayrollMonthLock.organization_id == org_id, PayrollMonthLock.month == month)
        .first()
    )

    return {
        "month": month,
        "days_in_month": days_in_month,
        "selected_site": selected_site,
        "site_options": site_options,
        "is_locked": bool(lock and lock.is_locked),
        "rows": matrix_rows,
    }


@router.put("/matrix/cell")
def update_matrix_cell(
    body: MatrixCellUpdateBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, body.month)
    if not (1 <= body.day <= 31):
        raise HTTPException(400, "Zi invalidă")

    prof = db.query(PayrollProfile).filter(PayrollProfile.id == body.profile_id, PayrollProfile.organization_id == org_id).first()
    if not prof:
        raise HTTPException(404, "Angajat negăsit")

    site_name = body.site_name or ("TESA - Birou" if prof.category == "tesa" else "")
    entry = (
        db.query(PayrollDailyEntry)
        .filter(
            PayrollDailyEntry.organization_id == org_id,
            PayrollDailyEntry.profile_id == prof.id,
            PayrollDailyEntry.site_name == site_name,
            PayrollDailyEntry.month == body.month,
            PayrollDailyEntry.day == body.day,
        )
        .first()
    )
    if entry is None:
        entry = PayrollDailyEntry(
            organization_id=org_id,
            profile_id=prof.id,
            site_id=body.site_id,
            site_name=site_name,
            month=body.month,
            day=body.day,
            source="manual",
            updated_by_admin_id=current_admin.id,
        )
        db.add(entry)

    if body.work_value is not None:
        entry.work_value = body.work_value.strip().upper() if body.work_value.strip() in ("co", "cm", "abs", "a", "p", "CO", "CM", "ABS", "A", "P") else body.work_value.strip()
    if body.driving_minutes is not None:
        entry.driving_minutes = float(body.driving_minutes)
    entry.source = "manual"
    entry.updated_by_admin_id = current_admin.id

    db.flush()
    _recompute_profile_month_from_daily(db, org_id, prof, body.month)
    _log_audit(
        db, org_id, current_admin, "MATRIX_EDIT",
        f"{prof.full_name} {body.month}-{body.day:02d} ({site_name}): work='{entry.work_value}', drv={entry.driving_minutes}m",
        month=body.month, profile_id=prof.id, profile_name=prof.full_name,
    )
    db.commit()
    return {"status": "ok"}


@router.post("/matrix/bulk")
def bulk_apply_matrix(
    body: MatrixBulkApplyBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, body.month)
    if not (1 <= body.day <= 31):
        raise HTTPException(400, "Zi invalidă")

    profiles = (
        db.query(PayrollProfile)
        .filter(PayrollProfile.organization_id == org_id, PayrollProfile.id.in_(body.profile_ids))
        .all()
    )
    site_name = body.site_name or "General"
    val = body.work_value.strip()

    existing_map = {
        e.profile_id: e
        for e in db.query(PayrollDailyEntry)
        .filter(
            PayrollDailyEntry.organization_id == org_id,
            PayrollDailyEntry.profile_id.in_(body.profile_ids),
            PayrollDailyEntry.site_name == site_name,
            PayrollDailyEntry.month == body.month,
            PayrollDailyEntry.day == body.day,
        )
        .all()
    }

    for prof in profiles:
        entry = existing_map.get(prof.id)
        if entry is None:
            entry = PayrollDailyEntry(
                organization_id=org_id,
                profile_id=prof.id,
                site_id=body.site_id,
                site_name=site_name,
                month=body.month,
                day=body.day,
                work_value=val,
                source="manual",
                updated_by_admin_id=current_admin.id,
            )
            db.add(entry)
        else:
            entry.work_value = val
            entry.source = "manual"
            entry.updated_by_admin_id = current_admin.id

    db.flush()
    for prof in profiles:
        _recompute_profile_month_from_daily(db, org_id, prof, body.month)

    _log_audit(
        db, org_id, current_admin, "MATRIX_BULK",
        f"Pontaj rapid {body.month}-{body.day:02d} ({site_name}): '{val}' aplicat la {len(profiles)} angajați",
        month=body.month,
    )
    db.commit()
    return {"updated": len(profiles)}


@router.post("/matrix/paste")
def paste_matrix_cells(
    body: MatrixBatchPasteBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    """Apply multi-cell manual/Excel paste cleanly and recompute monthly payroll totals."""
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, body.month)
    if not body.cells:
        return {"updated": 0}

    pid_set = {c.profile_id for c in body.cells}
    profiles = (
        db.query(PayrollProfile)
        .filter(PayrollProfile.organization_id == org_id, PayrollProfile.id.in_(list(pid_set)))
        .all()
    )
    prof_map = {p.id: p for p in profiles}
    site_name = body.site_name or "General"

    existing_entries = (
        db.query(PayrollDailyEntry)
        .filter(
            PayrollDailyEntry.organization_id == org_id,
            PayrollDailyEntry.profile_id.in_(list(pid_set)),
            PayrollDailyEntry.site_name == site_name,
            PayrollDailyEntry.month == body.month,
        )
        .all()
    )
    entry_map = {(e.profile_id, e.day): e for e in existing_entries}

    updated = 0
    touched_profiles: set[str] = set()
    for cell in body.cells:
        prof = prof_map.get(cell.profile_id)
        if not prof or not (1 <= cell.day <= 31):
            continue
        raw = (cell.value or "").strip()
        if raw.lower() in ("co", "cm", "abs", "a", "p"):
            raw = raw.upper()

        entry = entry_map.get((prof.id, cell.day))
        if entry is None:
            entry = PayrollDailyEntry(
                organization_id=org_id,
                profile_id=prof.id,
                site_id=body.site_id,
                site_name=site_name,
                month=body.month,
                day=cell.day,
                source="manual",
                updated_by_admin_id=current_admin.id,
            )
            db.add(entry)
            entry_map[(prof.id, cell.day)] = entry

        if body.layer == "driving":
            try:
                entry.driving_minutes = max(0.0, float(raw.replace(",", ".")) if raw else 0.0)
            except ValueError:
                continue
        else:
            entry.work_value = raw
        entry.source = "manual"
        entry.updated_by_admin_id = current_admin.id
        touched_profiles.add(prof.id)
        updated += 1

    db.flush()
    for pid in touched_profiles:
        _recompute_profile_month_from_daily(db, org_id, prof_map[pid], body.month)

    _log_audit(
        db, org_id, current_admin, "MATRIX_PASTE",
        f"Lipire multiplă Excel ({body.month}, {site_name}): {updated} celule actualizate la {len(touched_profiles)} angajați",
        month=body.month,
    )
    db.commit()
    return {"updated": updated}


@router.post("/sync-timesheets")
def sync_live_timesheets_into_payroll(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    overwrite_manual: bool = Query(False),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    """Non-destructively read live Pontaj Digital Timesheets/Segments for the month into Payroll Matrix & MonthlyRecords."""
    org_id = current_admin.organization_id
    _assert_month_unlocked(db, org_id, month)

    year_num, mon_num = int(month[:4]), int(month[5:7])
    days_in_month = calendar.monthrange(year_num, mon_num)[1]
    start_dt = date(year_num, mon_num, 1)
    end_dt = date(year_num, mon_num, days_in_month)

    profiles = (
        db.query(PayrollProfile)
        .filter(PayrollProfile.organization_id == org_id, PayrollProfile.user_id.isnot(None))
        .all()
    )
    prof_by_user = {p.user_id: p for p in profiles if p.user_id}
    if not prof_by_user:
        return {"synced_profiles": 0, "synced_days": 0}

    sites_by_id = {
        s.id: s.name
        for s in db.query(ConstructionSite).filter(ConstructionSite.organization_id == org_id).all()
    }

    ts_rows = (
        db.query(Timesheet)
        .filter(
            Timesheet.organization_id == org_id,
            Timesheet.owner_user_id.in_(list(prof_by_user.keys())),
            Timesheet.date >= start_dt,
            Timesheet.date <= end_dt,
        )
        .all()
    )
    if not ts_rows:
        return {"synced_profiles": 0, "synced_days": 0}

    ts_ids = [t.id for t in ts_rows]
    segments = db.query(TimesheetSegment).filter(TimesheetSegment.timesheet_id.in_(ts_ids)).all()
    segs_by_ts: Dict[str, List[TimesheetSegment]] = defaultdict(list)
    for seg in segments:
        segs_by_ts[seg.timesheet_id].append(seg)

    daily_totals: Dict[tuple[str, str, int], float] = defaultdict(float)
    touched_profiles: set[str] = set()
    for ts in ts_rows:
        prof = prof_by_user.get(ts.owner_user_id)
        if not prof or (prof.category or "teren").lower() == "tesa":
            continue
        for seg in segs_by_ts.get(ts.id, []):
            start_t = seg.actual_check_in_time or seg.check_in_time
            end_t = seg.check_out_time
            if not start_t or not end_t or end_t <= start_t:
                continue
            secs = (end_t - start_t).total_seconds()
            if seg.break_start_time and seg.break_end_time and seg.break_end_time > seg.break_start_time:
                secs -= (seg.break_end_time - seg.break_start_time).total_seconds()
            hrs = max(0.0, round(secs / 3600.0, 2))
            if hrs <= 0:
                continue
            sname = sites_by_id.get(seg.site_id, "Pontaj GPS")
            daily_totals[(prof.id, sname, ts.date.day)] += hrs
            touched_profiles.add(prof.id)

    synced_days = 0
    for (pid, sname, day_int), hrs in daily_totals.items():
        entry = (
            db.query(PayrollDailyEntry)
            .filter(
                PayrollDailyEntry.organization_id == org_id,
                PayrollDailyEntry.profile_id == pid,
                PayrollDailyEntry.site_name == sname,
                PayrollDailyEntry.month == month,
                PayrollDailyEntry.day == day_int,
            )
            .first()
        )
        val_str = f"{hrs:g}"
        if entry is None:
            db.add(
                PayrollDailyEntry(
                    organization_id=org_id,
                    profile_id=pid,
                    site_name=sname,
                    month=month,
                    day=day_int,
                    work_value=val_str,
                    source="gps",
                    updated_by_admin_id=current_admin.id,
                )
            )
            synced_days += 1
        elif overwrite_manual or entry.source == "gps" or not entry.work_value:
            entry.work_value = val_str
            entry.source = "gps"
            entry.updated_by_admin_id = current_admin.id
            synced_days += 1

    db.flush()
    for pid in touched_profiles:
        prof = next(p for p in profiles if p.id == pid)
        _recompute_profile_month_from_daily(db, org_id, prof, month)

    _log_audit(db, org_id, current_admin, "SYNC_TIMESHEETS", f"Sincronizat din Pontaj Digital ({month}): {len(touched_profiles)} angajați, {synced_days} zile", month=month)
    db.commit()
    return {"synced_profiles": len(touched_profiles), "synced_days": synced_days}


@router.get("/time-bank")
def get_time_bank(
    year: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    profiles = db.query(PayrollProfile).filter(PayrollProfile.organization_id == org_id).order_by(PayrollProfile.full_name.asc()).all()
    rec_q = db.query(PayrollMonthlyRecord).filter(PayrollMonthlyRecord.organization_id == org_id)
    act_q = db.query(PayrollTimeBankAction).filter(PayrollTimeBankAction.organization_id == org_id)
    if year:
        rec_q = rec_q.filter(PayrollMonthlyRecord.month.like(f"{year}-%"))
        act_q = act_q.filter(PayrollTimeBankAction.month.like(f"{year}-%"))

    recs_by_prof: Dict[str, List[PayrollMonthlyRecord]] = defaultdict(list)
    for r in rec_q.all():
        recs_by_prof[r.profile_id].append(r)

    acts_by_prof: Dict[str, List[PayrollTimeBankAction]] = defaultdict(list)
    for a in act_q.order_by(PayrollTimeBankAction.created_at.desc()).all():
        acts_by_prof[a.profile_id].append(a)

    rows = []
    for p in profiles:
        if (p.category or "teren").lower() == "tesa":
            continue
        p_recs = recs_by_prof.get(p.id, [])
        p_acts = acts_by_prof.get(p.id, [])
        acc_work = 0.0
        acc_drv = 0.0
        for r in p_recs:
            # Since Oct 2026 normal hours cap is 207h & driving goes to time bank
            if r.month >= "2026-10":
                if float(r.hours_worked or 0) > 207.0:
                    acc_work += float(r.hours_worked) - 207.0
                acc_drv += float(r.driving_hours or 0.0)
        adj_work = sum(float(a.hours_delta or 0) for a in p_acts if a.bank_kind == "work")
        adj_drv = sum(float(a.hours_delta or 0) for a in p_acts if a.bank_kind == "driving")
        sold_work = round(acc_work + adj_work, 2)
        sold_drv = round(acc_drv + adj_drv, 2)
        if not p.is_active and acc_work == 0 and acc_drv == 0 and not p_acts:
            continue
        rows.append({
            "profile_id": p.id,
            "full_name": p.full_name,
            "is_active": p.is_active,
            "hourly_rate": float(p.hourly_rate or 0),
            "driving_rate": float(p.driving_rate or DEFAULT_DRIVING_RATE),
            "currency_symbol": currency_symbol(p.currency),
            "accumulated_work": round(acc_work, 2),
            "sold_work": sold_work,
            "accumulated_driving": round(acc_drv, 2),
            "sold_driving": sold_drv,
            "actions_count": len(p_acts),
        })
    return {"rows": rows}


@router.post("/time-bank/action")
def add_time_bank_action(
    body: TimeBankActionBody,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    prof = db.query(PayrollProfile).filter(PayrollProfile.id == body.profile_id, PayrollProfile.organization_id == org_id).first()
    if not prof:
        raise HTTPException(404, "Angajat negăsit")

    delta = -abs(body.hours_delta) if body.action_type == "payout" else body.hours_delta
    act = PayrollTimeBankAction(
        organization_id=org_id,
        profile_id=prof.id,
        month=body.month,
        bank_kind=body.bank_kind,
        action_type=body.action_type,
        hours_delta=delta,
        amount_delta=body.amount_delta,
        note=body.note,
        created_by_admin_id=current_admin.id,
    )
    db.add(act)
    _log_audit(db, org_id, current_admin, "TIME_BANK_ACTION", f"{prof.full_name}: {body.bank_kind} {body.action_type} {delta}h ({body.note or '-'})", month=body.month, profile_id=prof.id, profile_name=prof.full_name)
    db.commit()
    return {"id": act.id}


@router.get("/annual")
def get_annual_report(
    year: int = Query(2026, ge=2020, le=2099),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    org_id = current_admin.organization_id
    prefix = f"{year}-"
    profiles = db.query(PayrollProfile).filter(PayrollProfile.organization_id == org_id).all()
    prof_map = {p.id: p for p in profiles}

    records = db.query(PayrollMonthlyRecord).filter(PayrollMonthlyRecord.organization_id == org_id, PayrollMonthlyRecord.month.like(f"{prefix}%")).all()
    txs = db.query(PayrollTransaction).filter(PayrollTransaction.organization_id == org_id, PayrollTransaction.month.like(f"{prefix}%")).all()
    locks = {l.month: l.is_locked for l in db.query(PayrollMonthLock).filter(PayrollMonthLock.organization_id == org_id, PayrollMonthLock.month.like(f"{prefix}%")).all()}

    tx_by_rec: Dict[str, List[PayrollTransaction]] = defaultdict(list)
    for tx in txs:
        tx_by_rec[tx.record_id].append(tx)

    rec_by_month: Dict[str, List[PayrollMonthlyRecord]] = defaultdict(list)
    rec_by_prof: Dict[str, List[PayrollMonthlyRecord]] = defaultdict(list)
    for r in records:
        rec_by_month[r.month].append(r)
        rec_by_prof[r.profile_id].append(r)

    months_summary = []
    total_year_hours = 0.0
    total_year_driving = 0.0
    total_year_paid_marks = 0
    year_currencies: Dict[str, float] = defaultdict(float)

    for m_idx in range(1, 13):
        m_str = f"{year}-{m_idx:02d}"
        m_recs = rec_by_month.get(m_str, [])
        m_rows = []
        for r in m_recs:
            p = prof_map.get(r.profile_id)
            if p:
                m_rows.append(compute_payroll_row(p, r, tx_by_rec.get(r.id, [])))

        m_hours = round(sum(r["hours_worked"] for r in m_rows), 2)
        m_driving = round(sum(r["driving_hours"] for r in m_rows), 2)
        m_paid = sum(1 for r in m_rows if r["payment_status"] == "platit")
        curr_sums: Dict[str, float] = defaultdict(float)
        for r in m_rows:
            curr_sums[r["currency"]] += r["salariu_real"]
            year_currencies[r["currency"]] += r["salariu_real"]
        non_zero_currs = {k: round(v, 2) for k, v in curr_sums.items() if abs(v) > 0.001}

        if len(non_zero_currs) > 1:
            total_display = "Monede mixte"
        elif len(non_zero_currs) == 1:
            c_code, c_val = next(iter(non_zero_currs.items()))
            total_display = f"{c_val:,.2f} {currency_symbol(c_code)}"
        else:
            total_display = "0 €"

        total_year_hours += m_hours
        total_year_driving += m_driving
        total_year_paid_marks += m_paid

        months_summary.append({
            "month": m_str,
            "label": f"{MONTH_NAMES_RO[m_idx]} {year}",
            "employees_count": len(m_rows),
            "hours_worked": m_hours,
            "driving_hours": m_driving,
            "paid_count": m_paid,
            "totals_by_currency": non_zero_currs,
            "total_display": total_display,
            "is_locked": bool(locks.get(m_str, False)),
        })

    employee_annual = []
    for p in sorted(profiles, key=lambda x: x.full_name.lower()):
        p_recs = rec_by_prof.get(p.id, [])
        if not p_recs:
            continue
        p_rows = [compute_payroll_row(p, r, tx_by_rec.get(r.id, [])) for r in p_recs]
        employee_annual.append({
            "profile_id": p.id,
            "full_name": p.full_name,
            "category": p.category,
            "is_active": p.is_active,
            "end_date": p.end_date.isoformat() if p.end_date else None,
            "months_with_data": len(p_rows),
            "hours_worked": round(sum(r["hours_worked"] for r in p_rows), 2),
            "driving_hours": round(sum(r["driving_hours"] for r in p_rows), 2),
            "total_annual": round(sum(r["salariu_real"] for r in p_rows), 2),
            "currency_symbol": currency_symbol(p.currency),
        })

    nz_year_currs = {k: round(v, 2) for k, v in year_currencies.items() if abs(v) > 0.001}
    if len(nz_year_currs) > 1:
        year_total_label = "Monede mixte"
    elif len(nz_year_currs) == 1:
        c_code, c_val = next(iter(nz_year_currs.items()))
        year_total_label = f"{c_val:,.2f} {currency_symbol(c_code)}"
    else:
        year_total_label = "0 €"

    return {
        "year": year,
        "summary": {
            "employees_in_year": len(employee_annual),
            "hours_worked": round(total_year_hours, 2),
            "driving_hours": round(total_year_driving, 2),
            "paid_marks": total_year_paid_marks,
            "total_display": year_total_label,
            "totals_by_currency": nz_year_currs,
        },
        "months": months_summary,
        "employees": employee_annual,
    }


@router.get("/audit-logs")
def get_audit_logs(
    month: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    q = db.query(PayrollAuditLog).filter(PayrollAuditLog.organization_id == current_admin.organization_id)
    if month:
        q = q.filter((PayrollAuditLog.month == month) | (PayrollAuditLog.month.is_(None)))
    logs = q.order_by(PayrollAuditLog.created_at.desc()).limit(limit).all()
    return {
        "logs": [
            {
                "id": l.id,
                "month": l.month,
                "profile_name": l.profile_name,
                "admin_name": l.admin_name,
                "action": l.action,
                "details": l.details,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ]
    }


@router.post("/import-backup")
async def import_backup_json(
    dry_run: bool = Query(True),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    try:
        raw = await file.read()
        payload = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(400, f"Fișier JSON invalid: {exc}")

    return import_igs_backup(
        db=db,
        organization_id=current_admin.organization_id,
        payload=payload,
        dry_run=dry_run,
        admin_id=current_admin.id,
        admin_name=current_admin.full_name,
    )


@router.get("/export/excel")
def export_payroll_excel(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    limit_mode: str = Query("normal_207"),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    rows, _ = _load_month_rows(db, current_admin.organization_id, month, limit_mode=limit_mode)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Ore și salarii"

    headers = [
        "Angajat", "Categorie", "Status", "Ore lucrate total", "Ore plătibile",
        "Bancă muncă + (h)", "Ore condus total", "Bancă condus + (h)",
        "Tarif / Salariu fix", "Monedă", "Avansuri", "Rețineri",
        "Lichidări plătite", "Salariu real", "Rest de plată",
        "Salariu cu bancă (ipotetic)", "Plus condus (ipotetic)", "Status plată", "Observații",
    ]
    ws.append([f"IGS · CENTRALIZATOR ORE ȘI SALARII · {month}"])
    ws.append(headers)

    header_fill = PatternFill(start_color="1D4ED8", end_color="1D4ED8", fill_type="solid")
    for c_idx in range(1, len(headers) + 1):
        cell = ws.cell(2, c_idx)
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center")

    for r in rows:
        ws.append([
            r["full_name"],
            "TESA" if r["category"] == "tesa" else "Teren",
            "Activ" if r["is_active"] else "Inactiv",
            r["hours_worked"],
            r["payable_hours"],
            r["time_bank_plus"],
            r["driving_hours"],
            r["driving_bank_plus"],
            r["monthly_salary"] if r["category"] == "tesa" else r["hourly_rate"],
            r["currency_symbol"],
            r["advances"],
            r["retentions"],
            r["lichidare"],
            r["salariu_real"],
            r["rest_de_plata"],
            r["salariu_cu_banca"],
            r["diferenta_condus"],
            r["payment_status"],
            r["notes"],
        ])

    for col in ws.columns:
        max_len = max((len(str(c.value or "")) for c in col), default=10)
        ws.column_dimensions[col[0].column_letter].width = min(max_len + 4, 34)

    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="IGS_SALARIZARE_{month}.xlsx"'},
    )


@router.get("/payslips/pdf")
def export_payslips_pdf(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    profile_id: Optional[str] = Query(None),
    limit_mode: str = Query("normal_207"),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(require_payroll_admin),
):
    rows, _ = _load_month_rows(db, current_admin.organization_id, month, limit_mode=limit_mode)
    if profile_id:
        rows = [r for r in rows if r["profile_id"] == profile_id]
    if not rows:
        raise HTTPException(404, "Nu există date de salarizare pentru selecție")

    doc = fitz.open()
    for idx, r in enumerate(rows):
        if idx % 2 == 0:
            page = doc.new_page(width=595, height=842)  # A4
        y_base = 36 if idx % 2 == 0 else 435

        # Card outline
        rect = fitz.Rect(36, y_base, 559, y_base + 375)
        page.draw_rect(rect, color=(0.78, 0.8, 0.84), width=0.8)
        header_rect = fitz.Rect(36, y_base, 559, y_base + 42)
        page.draw_rect(header_rect, color=(0.11, 0.14, 0.22), fill=(0.11, 0.14, 0.22))

        page.insert_text((50, y_base + 25), _ascii_safe(f"FLUTURAS SALARIU - {month}"), fontsize=13, fontname="helv", color=(1, 1, 1))
        page.insert_text((430, y_base + 25), _ascii_safe("Pontaj Digital IGS"), fontsize=10, fontname="helv", color=(0.8, 0.85, 0.95))

        y = y_base + 66
        page.insert_text((50, y), _ascii_safe(f"Angajat: {r['full_name']} ({'TESA' if r['category']=='tesa' else 'Teren'})"), fontsize=11, fontname="helv", color=(0.1, 0.1, 0.12))
        y += 22

        curr = "EUR" if r["currency"] == "EUR" else "RON"
        lines = [
            ("Ore lucrate / Ore platibile:", f"{r['hours_worked']:.2f} h / {r['payable_hours']:.2f} h" if r["category"] != "tesa" else "Salariu fix TESA"),
            ("Banca timp + / Condus +:", f"+{r['time_bank_plus']:.2f} h / +{r['driving_bank_plus']:.2f} h"),
            ("Tarif / Salariu baza:", f"{r['monthly_salary']:.2f} {curr}" if r["category"] == "tesa" else f"{r['hourly_rate']:.2f} {curr}/h -> {r['base_salary']:.2f} {curr}"),
            ("Bonusuri:", f"+{r['bonus']:.2f} {curr}"),
            ("Avansuri:", f"-{r['advances']:.2f} {curr}"),
            ("Retineri:", f"-{r['retentions']:.2f} {curr}"),
            ("Salariu net calculat:", f"{r['salariu_real']:.2f} {curr}"),
            ("Lichidari platite:", f"-{r['lichidare']:.2f} {curr}"),
        ]
        for label, val in lines:
            page.insert_text((50, y), _ascii_safe(label), fontsize=10, fontname="helv", color=(0.3, 0.32, 0.36))
            page.insert_text((320, y), _ascii_safe(val), fontsize=10, fontname="helv", color=(0.1, 0.1, 0.12))
            y += 20

        y += 10
        page.draw_line(fitz.Point(50, y), fitz.Point(545, y), color=(0.82, 0.84, 0.88), width=0.6)
        y += 22
        page.insert_text((50, y), _ascii_safe("REST DE PLATA:"), fontsize=12, fontname="helv", color=(0.08, 0.35, 0.72))
        page.insert_text((320, y), _ascii_safe(f"{r['rest_de_plata']:.2f} {curr}"), fontsize=12, fontname="helv", color=(0.08, 0.35, 0.72))
        if r["notes"]:
            page.insert_text((50, y + 22), _ascii_safe(f"Obs: {r['notes'][:80]}"), fontsize=9, fontname="helv", color=(0.4, 0.42, 0.46))

    pdf_bytes = doc.tobytes()
    doc.close()
    fname = f"Fluturasi_{month}.pdf" if not profile_id else f"Fluturas_{month}_{profile_id[:8]}.pdf"
    return StreamingResponse(
        io.BytesIO(pdf_bytes),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )
