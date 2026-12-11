from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from pydantic import BaseModel
from typing import List, Optional, Dict
from datetime import date

from app.database import get_db
from app.models import VehicleFuelEntry, VehicleDailyKm, Vehicle, Admin, ConstructionSite
from app.api.admin_auth import get_current_admin

router = APIRouter(prefix="/admin/fleet/reports", tags=["admin-fleet-reports"])

CURRENCY_ORDER = {"EUR": 0, "RON": 1, "HUF": 2}


def _normalize_currency(code: Optional[str]) -> str:
    cleaned = (code or "EUR").strip().upper()
    return cleaned or "EUR"


def _sort_currency_map(totals: Dict[str, float]) -> Dict[str, float]:
    return {
        curr: round(amt, 2)
        for curr, amt in sorted(totals.items(), key=lambda kv: (CURRENCY_ORDER.get(kv[0], 99), kv[0]))
    }


class FleetReportFilter(BaseModel):
    month: str # YYYY-MM
    vehicle_id: Optional[str] = None
    site_id: Optional[str] = None
    supplier: Optional[str] = None

class FleetReportRow(BaseModel):
    vehicle_id: str
    vehicle_name: str
    plate_number: str
    driver_name: Optional[str] = None
    site_name: Optional[str] = None
    km_driven: float
    total_fuel_entries: int
    total_liters: float
    total_cost: float
    costs_by_currency: Dict[str, float] = {}
    avg_consumption: float
    cost_per_km: float
    cost_per_km_by_currency: Dict[str, float] = {}
    supplier_costs: Dict[str, float]
    supplier_costs_by_currency: Dict[str, Dict[str, float]] = {}

@router.post("", response_model=List[FleetReportRow])
def generate_fleet_report(
    filters: FleetReportFilter,
    current_admin: Admin = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    try:
        year, month = map(int, filters.month.split('-'))
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid month format. Use YYYY-MM")

    # Get all vehicles or specific one
    v_query = db.query(Vehicle).filter(Vehicle.organization_id == current_admin.organization_id)
    if filters.vehicle_id:
        v_query = v_query.filter(Vehicle.id == filters.vehicle_id)

    vehicles = v_query.all()
    if not vehicles:
        return []

    filtered_site = None
    if filters.site_id:
        filtered_site = db.query(ConstructionSite).filter(
            ConstructionSite.id == filters.site_id,
            ConstructionSite.organization_id == current_admin.organization_id
        ).first()
        if not filtered_site:
            raise HTTPException(status_code=404, detail="Șantier negăsit")

    from calendar import monthrange
    last_day = monthrange(year, month)[1]
    month_start = date(year, month, 1)
    month_end = date(year, month, last_day)

    vehicle_ids = [v.id for v in vehicles]

    f_query = db.query(VehicleFuelEntry).filter(
        VehicleFuelEntry.vehicle_id.in_(vehicle_ids),
        VehicleFuelEntry.date >= month_start,
        VehicleFuelEntry.date <= month_end
    )
    if filters.site_id:
        f_query = f_query.filter(VehicleFuelEntry.site_id == filters.site_id)
    if filters.supplier and filters.supplier.lower() != 'toate':
        f_query = f_query.filter(func.lower(VehicleFuelEntry.supplier) == filters.supplier.lower())

    fuel_by_vehicle: Dict[str, list] = {}
    for fe in f_query.all():
        fuel_by_vehicle.setdefault(fe.vehicle_id, []).append(fe)

    k_query = db.query(VehicleDailyKm).filter(
        VehicleDailyKm.vehicle_id.in_(vehicle_ids),
        VehicleDailyKm.date >= month_start,
        VehicleDailyKm.date <= month_end
    )
    if filters.site_id:
        k_query = k_query.filter(VehicleDailyKm.site_id == filters.site_id)

    km_by_vehicle: Dict[str, list] = {}
    km_site_ids = set()
    for ke in k_query.all():
        km_by_vehicle.setdefault(ke.vehicle_id, []).append(ke)
        if ke.site_id:
            km_site_ids.add(ke.site_id)

    sites_map = {}
    if not filters.site_id and km_site_ids:
        sites_map = {
            s.id: s.name
            for s in db.query(ConstructionSite).filter(
                ConstructionSite.id.in_(list(km_site_ids)),
                ConstructionSite.organization_id == current_admin.organization_id
            ).all()
        }

    results = []
    for v in vehicles:
        fuel_entries = fuel_by_vehicle.get(v.id, [])
        km_entries = km_by_vehicle.get(v.id, [])

        # Aggregate data (separately per currency so mixed EUR/RON/HUF totals never collide)
        km_driven = sum(k.km_driven for k in km_entries)
        total_liters = sum(f.liters for f in fuel_entries)
        total_cost = sum(f.total_cost for f in fuel_entries)

        costs_by_currency_raw: Dict[str, float] = {}
        supplier_costs: Dict[str, float] = {}
        supplier_costs_by_currency_raw: Dict[str, Dict[str, float]] = {}
        for f in fuel_entries:
            sup = (f.supplier or "ALTUL").upper()
            curr = _normalize_currency(f.currency)
            amt = float(f.total_cost or 0.0)
            costs_by_currency_raw[curr] = costs_by_currency_raw.get(curr, 0.0) + amt
            supplier_costs[sup] = supplier_costs.get(sup, 0.0) + amt
            if sup not in supplier_costs_by_currency_raw:
                supplier_costs_by_currency_raw[sup] = {}
            supplier_costs_by_currency_raw[sup][curr] = supplier_costs_by_currency_raw[sup].get(curr, 0.0) + amt

        costs_by_currency = _sort_currency_map(costs_by_currency_raw)
        supplier_costs_by_currency = {
            sup: _sort_currency_map(curr_map)
            for sup, curr_map in supplier_costs_by_currency_raw.items()
        }

        # Calculate averages
        avg_consumption = (total_liters / km_driven * 100) if km_driven > 0 else 0
        cost_per_km = (total_cost / km_driven) if km_driven > 0 else 0
        cost_per_km_by_currency = (
            _sort_currency_map({curr: amt / km_driven for curr, amt in costs_by_currency_raw.items()})
            if km_driven > 0
            else {}
        )

        # Try to guess primary site if not filtered
        primary_site_name = filtered_site.name if filtered_site else None
        if not filtered_site:
            site_freq = {}
            for k in km_entries:
                if k.site_id:
                    site_freq[k.site_id] = site_freq.get(k.site_id, 0) + 1
            if site_freq:
                top_site_id = max(site_freq, key=site_freq.get)
                primary_site_name = sites_map.get(top_site_id)

        # For driver_name, we can try to look at VehicleUserAssignment but that's current.
        # We can leave it as "Multipli" or empty, or pick the first assigned user.
        # The frontend can handle driver display if needed.

        # If there's no data and it's heavily filtered, maybe skip? We'll include all matching vehicles for now.
        if filters.vehicle_id or total_liters > 0 or km_driven > 0:
            results.append(FleetReportRow(
                vehicle_id=v.id,
                vehicle_name=v.name,
                plate_number=v.plate_number or v.chassis_number or "",
                driver_name=None,
                site_name=primary_site_name,
                km_driven=round(km_driven, 2),
                total_fuel_entries=len(fuel_entries),
                total_liters=round(total_liters, 2),
                total_cost=round(total_cost, 2),
                costs_by_currency=costs_by_currency,
                avg_consumption=round(avg_consumption, 2),
                cost_per_km=round(cost_per_km, 2),
                cost_per_km_by_currency=cost_per_km_by_currency,
                supplier_costs={k: round(v, 2) for k, v in supplier_costs.items()},
                supplier_costs_by_currency=supplier_costs_by_currency,
            ))

    return results
