"""Shared payroll calculation helpers and idempotent JSON backup importer."""

from __future__ import annotations

import hashlib
import secrets
import unicodedata
import uuid
from datetime import date, datetime
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.models import (
    Admin,
    ConstructionSite,
    PayrollAuditLog,
    PayrollDailyEntry,
    PayrollMonthLock,
    PayrollMonthlyRecord,
    PayrollProfile,
    PayrollTransaction,
    Role,
    User,
)

DEFAULT_NORMAL_HOURS_CAP = 207.0
DEFAULT_DRIVING_RATE = 10.0

# Explicit alias table so known legacy spellings map deterministically without duplicating live DB rows.
_SITE_ALIAS_MAP = {
    "schonefeld": "schonefeld",
    "seemanhausen": "seemanshausen",
    "eggesdorf": "eggersdorf",
    "bucuresti ogrezeni": "ogrezeni romania",
}

_USER_ALIAS_MAP = {
    "alexandrescu mihai": "alexandrescu mihail",
    "trofimov gavrilas": "trofimov gavrila",
    "dinca ioan": "dinca ion",
    "apfelbock radu": "apfelbock radu vlad",
    "dulau cosmin": "dulau cosmin cristian",
    "macovei florin": "macovei florin gheorghe",
    "stoica cosmin": "stoica dan cosmin",
    "lazar liviu marian": "lazar liviu",
    "jorda dumitru": "jorda dumitru ioan",
    "parvu cristian mihai": "parvu cristian",
    "palcu alexandru": "palcu alexandru bogdan",
    "juganaru eduard": "juganaru eduard gheorghe",
    "stoica doru": "stoica doru gabriel",
    "trofimov catalin": "trofimov mihai catalin",
    "stoica adrian": "stoica adrian petru",
    "stoica alin": "stoica alin vasile",
    "gaina alexandru": "gaina alexandru constantin",
}


def normalize_text(value: Optional[str]) -> str:
    """Normalize names for accent/hyphen/case-insensitive matching."""
    if not value:
        return ""
    decomposed = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    cleaned = decomposed.replace("-", " ").replace(".", " ")
    return " ".join(cleaned.lower().strip().split())


def token_set(value: Optional[str]) -> set[str]:
    return set(w for w in normalize_text(value).split() if len(w) > 1)


def normalize_currency(raw: Optional[str]) -> str:
    if not raw:
        return "EUR"
    s = raw.strip().lower()
    if s in ("€", "eur", "euro"):
        return "EUR"
    if s in ("lei", "ron"):
        return "RON"
    return raw.strip().upper()


def currency_symbol(curr: Optional[str]) -> str:
    return "€" if normalize_currency(curr) == "EUR" else "lei"


def parse_iso_date(raw: Optional[str]) -> Optional[date]:
    if not raw or not isinstance(raw, str):
        return None
    s = raw.strip()
    if not s:
        return None
    try:
        return datetime.strptime(s[:10], "%Y-%m-%d").date()
    except ValueError:
        return None


def compute_payroll_row(
    profile: PayrollProfile,
    record: Optional[PayrollMonthlyRecord],
    txs: List[PayrollTransaction],
    limit_mode: str = "normal_207",
) -> Dict[str, Any]:
    """Compute exact monthly figures matching Salarizare IGS Cloud rules."""
    hours_worked = float(record.hours_worked if record else 0.0)
    driving_hours = float(record.driving_hours if record else 0.0)
    hourly_rate = float(record.hourly_rate if record and record.hourly_rate else profile.hourly_rate or 0.0)
    monthly_salary = float(record.monthly_salary if record and record.monthly_salary else profile.monthly_salary or 0.0)
    driving_rate = float(record.driving_rate if record and record.driving_rate else profile.driving_rate or DEFAULT_DRIVING_RATE)
    currency = normalize_currency(record.currency if record and record.currency else profile.currency)
    bonus = float(record.bonus if record else 0.0)
    legacy_deductions = float(record.legacy_deductions if record else 0.0)
    payment_status = record.payment_status if record else "de_calculat"
    payment_date = record.payment_date if record else None
    notes = record.notes if record else ""
    private_notes = record.private_notes if record and record.private_notes is not None else (profile.private_notes or "")

    is_tesa = (profile.category or "teren").lower() == "tesa"
    advances = sum(float(t.amount or 0.0) for t in txs if t.tx_type == "advance")
    retentions = sum(float(t.amount or 0.0) for t in txs if t.tx_type == "retention") + legacy_deductions
    lichidare = sum(float(t.amount or 0.0) for t in txs if t.tx_type == "salary_payment")

    if is_tesa:
        payable_hours = 0.0
        time_bank_plus = 0.0
        driving_bank_plus = 0.0
        base_salary = monthly_salary
    else:
        cap = DEFAULT_NORMAL_HOURS_CAP if limit_mode == "normal_207" else None
        if cap is not None and hours_worked > cap:
            payable_hours = cap
            time_bank_plus = round(hours_worked - cap, 2)
        else:
            payable_hours = hours_worked
            time_bank_plus = 0.0
        driving_bank_plus = round(driving_hours, 2)
        base_salary = round(payable_hours * hourly_rate, 2)

    salariu_real = round(base_salary + bonus - advances - retentions, 2)
    rest_de_plata = round(salariu_real - lichidare, 2)
    plus_banca = round(time_bank_plus * hourly_rate, 2) if not is_tesa else 0.0
    salariu_cu_banca = round(salariu_real + plus_banca, 2)
    diferenta_condus = round(driving_bank_plus * driving_rate, 2) if not is_tesa else 0.0

    # Verification warnings (matches "Verifica luna" & banner)
    warnings: List[str] = []
    if salariu_real < 0 or rest_de_plata < 0:
        warnings.append("Sold negativ după rețineri/avansuri")
    if profile.is_active and not is_tesa and hours_worked > 0 and hourly_rate <= 0:
        warnings.append("Lipsește tariful orar")
    if profile.is_active and is_tesa and monthly_salary <= 0:
        warnings.append("Lipsește salariul fix TESA")

    return {
        "profile_id": profile.id,
        "user_id": profile.user_id,
        "admin_id": profile.admin_id,
        "record_id": record.id if record else None,
        "full_name": profile.full_name,
        "category": profile.category,
        "is_active": profile.is_active,
        "hire_date": profile.hire_date.isoformat() if profile.hire_date else None,
        "end_date": profile.end_date.isoformat() if profile.end_date else None,
        "hours_worked": round(hours_worked, 2),
        "payable_hours": round(payable_hours, 2),
        "time_bank_plus": round(time_bank_plus, 2),
        "driving_hours": round(driving_hours, 2),
        "driving_bank_plus": round(driving_bank_plus, 2),
        "hourly_rate": round(hourly_rate, 2),
        "monthly_salary": round(monthly_salary, 2),
        "driving_rate": round(driving_rate, 2),
        "currency": currency,
        "currency_symbol": currency_symbol(currency),
        "base_salary": base_salary,
        "bonus": round(bonus, 2),
        "advances": round(advances, 2),
        "retentions": round(retentions, 2),
        "legacy_deductions": round(legacy_deductions, 2),
        "lichidare": round(lichidare, 2),
        "salariu_real": salariu_real,
        "rest_de_plata": rest_de_plata,
        "plus_banca": plus_banca,
        "salariu_cu_banca": salariu_cu_banca,
        "diferenta_condus": diferenta_condus,
        "payment_status": payment_status,
        "payment_date": payment_date or "",
        "notes": notes or "",
        "private_notes": private_notes or "",
        "needs_review": len(warnings) > 0,
        "warnings": warnings,
        "transactions": [
            {
                "id": t.id,
                "tx_type": t.tx_type,
                "amount": float(t.amount or 0.0),
                "tx_date": t.tx_date or "",
                "note": t.note or "",
            }
            for t in txs
        ],
    }


def _find_matching_user(emp_name: str, users: List[User]) -> Optional[User]:
    n_name = normalize_text(emp_name)
    target_name = _USER_ALIAS_MAP.get(n_name, n_name)
    target_tokens = set(target_name.split())

    for u in users:
        if normalize_text(u.full_name) == target_name:
            return u
    for u in users:
        if token_set(u.full_name) == target_tokens and target_tokens:
            return u
    # Unique partial >=2 token subset match (e.g. missing middle name)
    cands = [u for u in users if len(target_tokens & token_set(u.full_name)) >= 2]
    if len(cands) == 1:
        return cands[0]
    return None


def _find_matching_admin(emp_name: str, admins: List[Admin]) -> Optional[Admin]:
    t_set = token_set(emp_name)
    for a in admins:
        if token_set(a.full_name) == t_set and t_set:
            return a
    return None


def _find_matching_site(site_name: str, sites: List[ConstructionSite]) -> Optional[ConstructionSite]:
    n_name = normalize_text(site_name)
    alias_name = _SITE_ALIAS_MAP.get(n_name, n_name)
    for s in sites:
        if normalize_text(s.name) in (n_name, alias_name):
            return s
    return None


def _generate_unique_employee_code(full_name: str, existing_codes: set[str]) -> str:
    parts = normalize_text(full_name).split()
    initials = "".join(p[0].upper() for p in parts[:2]) or "EMP"
    for suffix in range(1, 999):
        candidate = f"{initials}IGS{suffix:02d}"
        if candidate not in existing_codes:
            existing_codes.add(candidate)
            return candidate
    code = f"IGS{secrets.token_hex(3).upper()}"
    existing_codes.add(code)
    return code


def import_igs_backup(
    db: Session,
    organization_id: str,
    payload: Dict[str, Any],
    dry_run: bool = True,
    admin_id: Optional[str] = None,
    admin_name: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Idempotent non-destructive importer for `backup-salarizare-*.json`.
    - Matches existing `User`, `Admin`, `ConstructionSite`, and `PayrollProfile` rows cleanly.
    - Never duplicates existing workers/sites; only enriches missing fields.
    - When `dry_run=True`, performs zero database writes and returns a detailed preview.
    """
    employees_raw = payload.get("employees") or []
    records_raw = payload.get("records") or {}
    timesheets_raw = payload.get("timesheets") or {}
    months_raw = payload.get("months") or {}
    site_catalog_raw = payload.get("siteCatalog") or []

    users = db.query(User).filter(User.organization_id == organization_id).all()
    admins = db.query(Admin).filter(Admin.organization_id == organization_id).all()
    sites = db.query(ConstructionSite).filter(ConstructionSite.organization_id == organization_id).all()
    existing_profiles = db.query(PayrollProfile).filter(PayrollProfile.organization_id == organization_id).all()
    worker_role = (
        db.query(Role)
        .filter(Role.organization_id == organization_id, Role.code == "WORKER")
        .first()
    )

    existing_codes = {u.employee_code for u in users if u.employee_code}
    profile_by_legacy = {p.legacy_id: p for p in existing_profiles if p.legacy_id}
    profile_by_user = {p.user_id: p for p in existing_profiles if p.user_id}
    profile_by_admin = {p.admin_id: p for p in existing_profiles if p.admin_id}
    profile_by_norm_name = {normalize_text(p.full_name): p for p in existing_profiles}

    # Latest record per legacy employee id (to infer canonical rate/salary/currency)
    latest_rec_by_emp: Dict[str, Tuple[str, dict]] = {}
    for rk, rv in records_raw.items():
        if "__" not in rk or not isinstance(rv, dict):
            continue
        eid, m = rk.split("__", 1)
        prev = latest_rec_by_emp.get(eid)
        if prev is None or m > prev[0]:
            latest_rec_by_emp[eid] = (m, rv)

    report = {
        "dry_run": dry_run,
        "sites_matched": [],
        "sites_created": [],
        "users_matched_enriched": [],
        "admins_matched_tesa": [],
        "active_users_created": [],
        "archive_profiles_created": [],
        "records_upserted": 0,
        "transactions_created": 0,
        "daily_entries_upserted": 0,
        "month_locks_upserted": 0,
    }

    # 1. Sites matching / creation
    site_map_by_name: Dict[str, ConstructionSite] = {}
    for sc in site_catalog_raw:
        sname = (sc.get("name") or "").strip() if isinstance(sc, dict) else str(sc).strip()
        if not sname:
            continue
        matched_site = _find_matching_site(sname, sites)
        if matched_site:
            site_map_by_name[normalize_text(sname)] = matched_site
            report["sites_matched"].append({"backup": sname, "db": matched_site.name, "id": matched_site.id})
        else:
            report["sites_created"].append(sname)
            if not dry_run:
                new_site = ConstructionSite(
                    organization_id=organization_id,
                    name=sname,
                    status="completed" if isinstance(sc, dict) and sc.get("archived") else "active",
                )
                db.add(new_site)
                db.flush()
                sites.append(new_site)
                site_map_by_name[normalize_text(sname)] = new_site

    # Map existing DB sites by normalized name too
    for s in sites:
        site_map_by_name.setdefault(normalize_text(s.name), s)

    # 2. Employees -> Users / Admins / PayrollProfiles
    legacy_to_profile: Dict[str, PayrollProfile] = {}

    for emp in employees_raw:
        eid = emp.get("id")
        full_name = (emp.get("name") or "").strip()
        if not eid or not full_name:
            continue
        is_active = bool(emp.get("active", True))
        cat_raw = (emp.get("category") or "teren").lower()
        category = "tesa" if cat_raw == "tesa" else "teren"
        hire_dt = parse_iso_date(emp.get("hireDate"))
        end_dt = parse_iso_date(emp.get("endDate"))

        _, latest_rec = latest_rec_by_emp.get(eid, ("", {}))
        curr = normalize_currency(latest_rec.get("currency"))
        hourly_rate = float(latest_rec.get("hourlyRate") or 0.0)
        monthly_sal = float(latest_rec.get("monthlySalary") or 0.0)
        priv_notes = (latest_rec.get("privateNotes") or "").strip() or None

        matched_user = _find_matching_user(full_name, users)
        matched_admin = _find_matching_admin(full_name, admins)

        profile = (
            profile_by_legacy.get(eid)
            or (profile_by_user.get(matched_user.id) if matched_user else None)
            or (profile_by_admin.get(matched_admin.id) if matched_admin else None)
            or profile_by_norm_name.get(normalize_text(full_name))
        )

        if matched_user:
            report["users_matched_enriched"].append({"backup": full_name, "db_user": matched_user.full_name, "active": is_active})
            if not dry_run:
                if matched_user.hire_date is None and hire_dt is not None:
                    matched_user.hire_date = hire_dt
                if matched_user.end_date is None and end_dt is not None:
                    matched_user.end_date = end_dt
                if not matched_user.work_category:
                    matched_user.work_category = category
                if matched_user.hourly_rate is None and hourly_rate > 0:
                    matched_user.hourly_rate = hourly_rate
                if matched_user.monthly_salary is None and monthly_sal > 0:
                    matched_user.monthly_salary = monthly_sal
                if not matched_user.payroll_currency:
                    matched_user.payroll_currency = curr
                if not matched_user.private_notes and priv_notes:
                    matched_user.private_notes = priv_notes
                if not matched_user.legacy_external_id:
                    matched_user.legacy_external_id = eid
        if matched_admin and category == "tesa":
            report["admins_matched_tesa"].append({"backup": full_name, "db_admin": matched_admin.full_name})
        elif not matched_user and not matched_admin:
            if is_active and category == "teren":
                report["active_users_created"].append(full_name)
                if not dry_run and worker_role:
                    code = _generate_unique_employee_code(full_name, existing_codes)
                    # Random unusable PIN hash until admin explicitly sets PIN if worker needs mobile app login
                    pin_hash = hashlib.sha256(secrets.token_hex(16).encode()).hexdigest()
                    matched_user = User(
                        organization_id=organization_id,
                        role_id=worker_role.id,
                        employee_code=code,
                        pin_hash=pin_hash,
                        full_name=full_name,
                        hire_date=hire_dt,
                        end_date=end_dt,
                        work_category=category,
                        hourly_rate=hourly_rate if hourly_rate > 0 else None,
                        monthly_salary=monthly_sal if monthly_sal > 0 else None,
                        payroll_currency=curr,
                        private_notes=priv_notes,
                        legacy_external_id=eid,
                        is_active=True,
                    )
                    db.add(matched_user)
                    db.flush()
                    users.append(matched_user)
            else:
                report["archive_profiles_created"].append({"name": full_name, "category": category, "active": is_active})

        if not dry_run:
            if profile is None:
                profile = PayrollProfile(
                    organization_id=organization_id,
                    user_id=matched_user.id if matched_user else None,
                    admin_id=matched_admin.id if matched_admin else None,
                    legacy_id=eid,
                    full_name=matched_user.full_name if matched_user else (matched_admin.full_name if matched_admin else full_name),
                    category=category,
                    is_active=is_active,
                    hire_date=hire_dt,
                    end_date=end_dt,
                    hourly_rate=hourly_rate,
                    monthly_salary=monthly_sal,
                    driving_rate=DEFAULT_DRIVING_RATE,
                    currency=curr,
                    private_notes=priv_notes,
                )
                db.add(profile)
                db.flush()
                profile_by_legacy[eid] = profile
                if matched_user:
                    profile_by_user[matched_user.id] = profile
                if matched_admin:
                    profile_by_admin[matched_admin.id] = profile
                profile_by_norm_name[normalize_text(profile.full_name)] = profile
            else:
                # Enrich only missing fields on existing profile
                if not profile.legacy_id:
                    profile.legacy_id = eid
                if not profile.user_id and matched_user:
                    profile.user_id = matched_user.id
                if not profile.admin_id and matched_admin:
                    profile.admin_id = matched_admin.id
                if profile.hire_date is None and hire_dt is not None:
                    profile.hire_date = hire_dt
                if profile.end_date is None and end_dt is not None:
                    profile.end_date = end_dt
                if float(profile.hourly_rate or 0) == 0 and hourly_rate > 0:
                    profile.hourly_rate = hourly_rate
                if float(profile.monthly_salary or 0) == 0 and monthly_sal > 0:
                    profile.monthly_salary = monthly_sal
                if not profile.private_notes and priv_notes:
                    profile.private_notes = priv_notes
            legacy_to_profile[eid] = profile

    # 3. Monthly Records + Transactions
    if dry_run:
        report["records_upserted"] = sum(1 for k in records_raw if "__" in k)
        report["transactions_created"] = sum(len(v.get("advances") or []) for v in records_raw.values() if isinstance(v, dict))
        daily_cnt = 0
        for m, site_dict in timesheets_raw.items():
            if not isinstance(site_dict, dict):
                continue
            for sname, sdata in site_dict.items():
                if not isinstance(sdata, dict):
                    continue
                for mode in ("work", "driving"):
                    for eid, days in (sdata.get(mode) or {}).items():
                        if isinstance(days, dict):
                            daily_cnt += len(days)
        report["daily_entries_upserted"] = daily_cnt
        report["month_locks_upserted"] = len(months_raw)
        return report

    existing_records = {
        (r.profile_id, r.month): r
        for r in db.query(PayrollMonthlyRecord).filter(PayrollMonthlyRecord.organization_id == organization_id).all()
    }
    existing_tx_legacy = {
        t.legacy_id
        for t in db.query(PayrollTransaction.legacy_id).filter(
            PayrollTransaction.organization_id == organization_id,
            PayrollTransaction.legacy_id.isnot(None),
        ).all()
    }

    now_dt = datetime.utcnow()
    pending_records: Dict[Tuple[str, str], Dict[str, Any]] = {}
    pending_txs: List[Dict[str, Any]] = []

    for rk, rv in records_raw.items():
        if "__" not in rk or not isinstance(rv, dict):
            continue
        eid, month = rk.split("__", 1)
        profile = legacy_to_profile.get(eid)
        if not profile:
            continue

        rec_key = (profile.id, month)
        rec = existing_records.get(rec_key)
        pending_rec = pending_records.get(rec_key)

        if rec is None and pending_rec is None:
            rec_id = str(uuid.uuid4())
            pending_rec = {
                "id": rec_id,
                "organization_id": organization_id,
                "profile_id": profile.id,
                "month": month,
                "hours_worked": float(rv.get("hoursWorked") or 0.0),
                "driving_hours": float(rv.get("drivingHours") or 0.0),
                "hourly_rate": float(rv.get("hourlyRate") or 0.0),
                "monthly_salary": float(rv.get("monthlySalary") or 0.0),
                "driving_rate": DEFAULT_DRIVING_RATE,
                "currency": normalize_currency(rv.get("currency")),
                "bonus": float(rv.get("bonus") or 0.0),
                "legacy_deductions": float(rv.get("legacyDeductions") or 0.0),
                "payment_status": rv.get("paymentStatus") or "de_calculat",
                "payment_date": rv.get("paymentDate") or None,
                "notes": rv.get("notes") or None,
                "private_notes": rv.get("privateNotes") or None,
                "source": "imported",
                "created_at": now_dt,
                "updated_at": now_dt,
            }
            pending_records[rec_key] = pending_rec
            report["records_upserted"] += 1
        elif rec is not None:
            rec_id = rec.id
            changed = False
            if rec.hours_worked == 0 and float(rv.get("hoursWorked") or 0) > 0:
                rec.hours_worked = float(rv.get("hoursWorked") or 0)
                changed = True
            if rec.driving_hours == 0 and float(rv.get("drivingHours") or 0) > 0:
                rec.driving_hours = float(rv.get("drivingHours") or 0)
                changed = True
            if rec.hourly_rate == 0 and float(rv.get("hourlyRate") or 0) > 0:
                rec.hourly_rate = float(rv.get("hourlyRate") or 0)
                changed = True
            if rec.monthly_salary == 0 and float(rv.get("monthlySalary") or 0) > 0:
                rec.monthly_salary = float(rv.get("monthlySalary") or 0)
                changed = True
            if rec.bonus == 0 and float(rv.get("bonus") or 0) > 0:
                rec.bonus = float(rv.get("bonus") or 0)
                changed = True
            if not rec.notes and rv.get("notes"):
                rec.notes = rv.get("notes")
                changed = True
            if changed:
                report["records_upserted"] += 1
        else:
            rec_id = pending_rec["id"]

        for tx in rv.get("advances") or []:
            if not isinstance(tx, dict):
                continue
            tx_leg_id = tx.get("id") or f"{rk}__{tx.get('type')}__{tx.get('date')}__{tx.get('amount')}"
            if tx_leg_id in existing_tx_legacy:
                continue
            tx_type = tx.get("type") or "advance"
            if tx_type not in ("advance", "retention", "salary_payment"):
                tx_type = "advance"
            pending_txs.append({
                "id": str(uuid.uuid4()),
                "organization_id": organization_id,
                "record_id": rec_id,
                "profile_id": profile.id,
                "month": month,
                "tx_type": tx_type,
                "amount": float(tx.get("amount") or 0.0),
                "tx_date": tx.get("date") or None,
                "note": tx.get("note") or None,
                "legacy_id": tx_leg_id,
                "created_at": now_dt,
            })
            existing_tx_legacy.add(tx_leg_id)
            report["transactions_created"] += 1

    if pending_records:
        db.bulk_insert_mappings(PayrollMonthlyRecord, list(pending_records.values()))
    if pending_txs:
        db.bulk_insert_mappings(PayrollTransaction, pending_txs)

    # 4. Daily Matrix Entries (work + driving minutes) — bulk insert for speed
    existing_daily = {
        (d.profile_id, d.site_name or "", d.month, d.day): d
        for d in db.query(PayrollDailyEntry).filter(PayrollDailyEntry.organization_id == organization_id).all()
    }
    pending_daily: Dict[Tuple[str, str, str, int], Dict[str, Any]] = {}

    for month, sites_obj in timesheets_raw.items():
        if not isinstance(sites_obj, dict):
            continue
        for site_key_raw, site_payload in sites_obj.items():
            if not isinstance(site_payload, dict):
                continue
            site_obj = site_map_by_name.get(normalize_text(site_key_raw))
            canonical_site_name = site_obj.name if site_obj else site_key_raw

            merged_cells: Dict[Tuple[str, int], Dict[str, Any]] = {}
            for eid, days_map in (site_payload.get("work") or {}).items():
                if not isinstance(days_map, dict):
                    continue
                for day_str, val in days_map.items():
                    try:
                        day_int = int(day_str)
                    except ValueError:
                        continue
                    wval = str(val).strip()
                    if wval:
                        merged_cells.setdefault((eid, day_int), {})["work_value"] = wval

            for eid, days_map in (site_payload.get("driving") or {}).items():
                if not isinstance(days_map, dict):
                    continue
                for day_str, val in days_map.items():
                    try:
                        day_int = int(day_str)
                        mins = float(str(val).replace(",", "."))
                    except ValueError:
                        continue
                    if mins != 0:
                        merged_cells.setdefault((eid, day_int), {})["driving_minutes"] = mins

            for (eid, day_int), cell in merged_cells.items():
                profile = legacy_to_profile.get(eid)
                if not profile or not (1 <= day_int <= 31):
                    continue
                k = (profile.id, canonical_site_name, month, day_int)
                existing_cell = existing_daily.get(k)
                if existing_cell is not None:
                    changed = False
                    if not existing_cell.work_value and cell.get("work_value"):
                        existing_cell.work_value = cell.get("work_value")
                        changed = True
                    if existing_cell.driving_minutes == 0 and float(cell.get("driving_minutes") or 0.0) > 0:
                        existing_cell.driving_minutes = float(cell.get("driving_minutes") or 0.0)
                        changed = True
                    if changed:
                        report["daily_entries_upserted"] += 1
                else:
                    p_cell = pending_daily.get(k)
                    if p_cell is None:
                        pending_daily[k] = {
                            "id": str(uuid.uuid4()),
                            "organization_id": organization_id,
                            "profile_id": profile.id,
                            "site_id": site_obj.id if site_obj else None,
                            "site_name": canonical_site_name,
                            "month": month,
                            "day": day_int,
                            "work_value": cell.get("work_value"),
                            "driving_minutes": float(cell.get("driving_minutes") or 0.0),
                            "source": "imported",
                            "updated_at": now_dt,
                        }
                        report["daily_entries_upserted"] += 1
                    else:
                        if not p_cell["work_value"] and cell.get("work_value"):
                            p_cell["work_value"] = cell.get("work_value")
                        if p_cell["driving_minutes"] == 0 and float(cell.get("driving_minutes") or 0.0) > 0:
                            p_cell["driving_minutes"] = float(cell.get("driving_minutes") or 0.0)

    if pending_daily:
        daily_list = list(pending_daily.values())
        for chunk_start in range(0, len(daily_list), 2000):
            db.bulk_insert_mappings(PayrollDailyEntry, daily_list[chunk_start:chunk_start + 2000])

    # 5. Month locks
    existing_locks = {
        ml.month: ml
        for ml in db.query(PayrollMonthLock).filter(PayrollMonthLock.organization_id == organization_id).all()
    }
    for month, mdata in months_raw.items():
        if not isinstance(mdata, dict):
            continue
        is_locked = bool(mdata.get("locked"))
        ml = existing_locks.get(month)
        if ml is None:
            ml = PayrollMonthLock(
                organization_id=organization_id,
                month=month,
                is_locked=is_locked,
            )
            db.add(ml)
            report["month_locks_upserted"] += 1

    db.add(
        PayrollAuditLog(
            organization_id=organization_id,
            admin_id=admin_id,
            admin_name=admin_name or "System",
            action="IMPORT_JSON_BACKUP",
            details=(
                f"Matched users={len(report['users_matched_enriched'])}, "
                f"matched admins={len(report['admins_matched_tesa'])}, "
                f"created users={len(report['active_users_created'])}, "
                f"archive profiles={len(report['archive_profiles_created'])}, "
                f"records={report['records_upserted']}, txs={report['transactions_created']}, "
                f"daily={report['daily_entries_upserted']}"
            ),
        )
    )
    db.commit()
    return report
