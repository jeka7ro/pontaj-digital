from sqlalchemy import Column, String, Boolean, DateTime, ForeignKey, Text, Integer, Numeric, Date, Float, Time, JSON
from sqlalchemy.orm import relationship
from app.database import Base
import uuid
from datetime import datetime, time, date

def generate_uuid():
    return str(uuid.uuid4())

# Models
class Organization(Base):
    __tablename__ = "organizations"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    name = Column(String(255), nullable=False)
    
    # White-labeling & SaaS features
    slug = Column(String(100), unique=True, nullable=True)
    custom_domain = Column(String(255), unique=True, nullable=True)
    logo_url = Column(String(500), nullable=True)
    favicon_url = Column(String(500), nullable=True)
    primary_color = Column(String(7), default="#3b82f6", nullable=True)
    secondary_color = Column(String(7), nullable=True)
    support_email = Column(String(255), nullable=True)
    plan_tier = Column(String(50), default="basic", nullable=False)
    max_users = Column(Integer, nullable=True)
    features = Column(JSON, nullable=True)
    
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

class Role(Base):
    __tablename__ = "roles"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    code = Column(String(50), nullable=False)
    name = Column(String(100), nullable=False)
    is_employee = Column(Boolean, default=False, nullable=False)
    permissions = Column(Text)  # JSON as text for SQLite
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")

class User(Base):
    """Employee/User with complete personal information"""
    __tablename__ = "users"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    role_id = Column(String(36), ForeignKey("roles.id", ondelete="RESTRICT"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    
    # Login credentials
    employee_code = Column(String(50), nullable=False, unique=True)
    pin_hash = Column(String(255))
    
    # Personal information
    full_name = Column(String(255), nullable=False)
    birth_date = Column(Date)
    cnp = Column(String(13), unique=True)  # Cod Numeric Personal (Romanian SSN)
    birth_place = Column(String(255))  # Loc naștere
    id_card_series = Column(String(20))  # Serie + Număr buletin (ex: RD 123456)
    
    # Contact information
    phone = Column(String(20))
    email = Column(String(255))
    address = Column(Text)
    
    # Avatar
    avatar_path = Column(String(500))  # Path to avatar image
    
    # ID Card
    id_card_path = Column(String(500))  # Path to ID card front image
    
    # Contract
    contract_path = Column(String(500))  # Path to work contract (PDF/JPG)
    
    # Financial & HR (admin-only visibility)
    hourly_rate = Column(Numeric(8, 2), nullable=True)  # Tarif orar in Lei/EUR
    hire_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    work_category = Column(String(30), nullable=True)  # 'teren' | 'tesa'
    monthly_salary = Column(Numeric(10, 2), nullable=True)
    payroll_currency = Column(String(10), nullable=True)
    private_notes = Column(Text, nullable=True)
    legacy_external_id = Column(String(100), nullable=True)
    
    # Status
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    # Relationships
    role = relationship("Role")
    site = relationship("ConstructionSite")
    documents = relationship("EmployeeDocument", back_populates="user", cascade="all, delete-orphan")
    evaluations = relationship("UserEvaluation", foreign_keys="[UserEvaluation.user_id]")

class EmployeeDocument(Base):
    """Additional documents for an employee (medical certs, safety training, etc)"""
    __tablename__ = "employee_documents"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    file_path = Column(String(500), nullable=False)
    uploaded_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    user = relationship("User", back_populates="documents")

class Site(Base):
    __tablename__ = "sites"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    address = Column(Text)
    latitude = Column(Float)
    longitude = Column(Float)
    geofence_radius = Column(Integer, default=100)  # meters
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")

class ActivityCategory(Base):
    """Activity categories / work stages (e.g., Baterea stâlpilor, Structura, Module)"""
    __tablename__ = "activity_categories"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    color = Column(String(7), default="#3b82f6")  # hex color
    sort_order = Column(Integer, default=0)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    activities = relationship("Activity", back_populates="category")


class Activity(Base):
    __tablename__ = "activities"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    category_id = Column(String(36), ForeignKey("activity_categories.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(255), nullable=False)
    description = Column(Text)  # detailed work description
    unit_type = Column(String(50), nullable=False)
    quantity_rules = Column(Text)  # JSON as text
    sort_order = Column(Integer, default=0)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    category = relationship("ActivityCategory", back_populates="activities")


class Timesheet(Base):
    __tablename__ = "timesheets"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    date = Column(Date, nullable=False)
    owner_type = Column(String(10), nullable=False)  # USER or TEAM
    owner_user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"))
    owner_team_id = Column(String(36), ForeignKey("teams.id", ondelete="CASCADE"))
    team_category = Column(String(10))  # TEAM or NO_TEAM
    status = Column(String(20), default="DRAFT", nullable=False)
    note_text = Column(Text)
    locked_at = Column(DateTime)
    locked_by_user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"))
    unlocked_at = Column(DateTime)
    unlocked_by_user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"))
    unlock_reason = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    owner_user = relationship("User", foreign_keys=[owner_user_id])
    locked_by = relationship("User", foreign_keys=[locked_by_user_id])
    unlocked_by = relationship("User", foreign_keys=[unlocked_by_user_id])

class TimesheetSegment(Base):
    __tablename__ = "timesheet_segments"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    timesheet_id = Column(String(36), ForeignKey("timesheets.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="RESTRICT"), nullable=False)
    check_in_time = Column(DateTime, nullable=False)
    actual_check_in_time = Column(DateTime, nullable=True)
    break_start_time = Column(DateTime)
    break_end_time = Column(DateTime)
    check_out_time = Column(DateTime, nullable=True)
    segment_note = Column(Text)
    
    # GPS tracking for clock-in/out
    check_in_latitude = Column(Float)
    check_in_longitude = Column(Float)
    check_out_latitude = Column(Float)
    check_out_longitude = Column(Float)
    break_start_latitude = Column(Float)
    break_start_longitude = Column(Float)
    
    # Geofence validation
    is_within_geofence = Column(Boolean, default=True)
    distance_from_site = Column(Float)  # meters
    last_ping_at = Column(DateTime)  # last GPS location ping received
    
    # Overtime tracking
    overtime_minutes = Column(Integer, default=0)  # calculated overtime in minutes
    overtime_approved = Column(Boolean, default=False)
    overtime_approved_by = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    overtime_approved_at = Column(DateTime, nullable=True)
    
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    timesheet = relationship("Timesheet")
    site = relationship("ConstructionSite")
    geofence_pauses = relationship("GeofencePause", back_populates="segment", cascade="all, delete-orphan")


class GeofencePause(Base):
    """Tracks periods when a worker is outside the geofence radius (>300m from site).
    Hours during these pauses are NOT counted as worked time."""
    __tablename__ = "geofence_pauses"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    segment_id = Column(String(36), ForeignKey("timesheet_segments.id", ondelete="CASCADE"), nullable=False)
    pause_start = Column(DateTime, nullable=False)
    pause_end = Column(DateTime, nullable=True)  # NULL = still outside zone
    distance_at_pause = Column(Float)  # distance in meters when pause was triggered
    latitude = Column(Float)  # worker's position when pause started
    longitude = Column(Float)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    segment = relationship("TimesheetSegment", back_populates="geofence_pauses")


class TimesheetLine(Base):
    __tablename__ = "timesheet_lines"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    timesheet_id = Column(String(36), ForeignKey("timesheets.id", ondelete="CASCADE"), nullable=False)
    segment_id = Column(String(36), ForeignKey("timesheet_segments.id", ondelete="CASCADE"), nullable=False)
    activity_id = Column(String(36), ForeignKey("activities.id", ondelete="RESTRICT"), nullable=False)
    quantity_numeric = Column(Numeric(12, 4), nullable=False)
    unit_type = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    timesheet = relationship("Timesheet")
    segment = relationship("TimesheetSegment")
    activity = relationship("Activity")


class Admin(Base):
    """Admin users with email/password authentication"""
    __tablename__ = "admins"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    email = Column(String(255), unique=True, nullable=False, index=True)
    password_hash = Column(String(255), nullable=False)
    full_name = Column(String(255), nullable=False)
    role = Column(String(50), default='ADMIN', nullable=False)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    is_super_admin = Column(Boolean, default=False, nullable=False, server_default='false')
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class Client(Base):
    """Clients of the organization"""
    __tablename__ = "clients"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    cui = Column(String(50), nullable=True)
    reg_com = Column(String(50), nullable=True)
    address = Column(Text, nullable=True)
    contact_person = Column(String(255), nullable=True)
    phone = Column(String(50), nullable=True)
    email = Column(String(255), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    sites = relationship("ConstructionSite", back_populates="client")


class ConstructionSite(Base):
    """Solar panel installation sites"""
    __tablename__ = "construction_sites"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    address = Column(Text)
    description = Column(Text)
    status = Column(String(50), default="active", nullable=False)  # active, completed, suspended
    
    # Solar panel installation specific fields
    client_id = Column(String(36), ForeignKey("clients.id", ondelete="SET NULL"), nullable=True)
    client_name = Column(String(255))  # Client name (legacy or fallback)
    panel_count = Column(Integer)  # Number of panels to install
    system_power_kw = Column(Float)  # System power in kW
    installation_type = Column(String(100))  # residential, commercial, industrial
    
    # Location / geofencing fields
    county = Column(String(100))  # Județ
    latitude = Column(Float)
    longitude = Column(Float)
    geofence_radius = Column(Integer, default=100)  # meters
    
    # Work schedule
    work_start_time = Column(Time, default=time(7, 0))   # Program start (default 07:00)
    work_end_time = Column(Time, default=time(16, 0))     # Program end (default 16:00)
    lunch_break_start = Column(String(10), default="12:00")   # Break start (default 12:00)
    lunch_break_end = Column(String(10), default="13:00")     # Break end (default 13:00)
    max_overtime_minutes = Column(Integer, default=120)    # Max overtime without approval (default 2h)
    
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    client = relationship("Client", back_populates="sites")


class TimesheetPhoto(Base):
    """Photos uploaded by site managers during the day"""
    __tablename__ = "timesheet_photos"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    timesheet_id = Column(String(36), ForeignKey("timesheets.id", ondelete="CASCADE"), nullable=True)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="CASCADE"), nullable=False)
    uploaded_by = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"))
    
    # File information
    filename = Column(String(255), nullable=False)
    file_path = Column(String(500), nullable=False)
    file_size = Column(Integer)  # Size in bytes
    thumbnail_path = Column(String(500))
    
    # Metadata
    uploaded_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    description = Column(Text)
    
    timesheet = relationship("Timesheet")
    site = relationship("ConstructionSite")
    uploader = relationship("User")


class Team(Base):
    """Teams managed by team leaders"""
    __tablename__ = "teams"
    __table_args__ = {'extend_existing': True}
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    team_leader_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    team_leader = relationship("User", foreign_keys=[team_leader_id])
    site = relationship("ConstructionSite")


class TeamMember(Base):
    """Team members (many-to-many relationship)"""
    __tablename__ = "team_members"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    team_id = Column(String(36), ForeignKey("teams.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    joined_date = Column(Date, nullable=False)
    left_date = Column(Date)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    team = relationship("Team")
    user = relationship("User")


class TeamDailyComposition(Base):
    """Daily team compositions for tracking changes over time"""
    __tablename__ = "team_daily_compositions"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    team_id = Column(String(36), ForeignKey("teams.id", ondelete="CASCADE"), nullable=False)
    date = Column(Date, nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    member_ids = Column(Text, nullable=False)  # JSON array of user IDs
    notes = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    team = relationship("Team")
    site = relationship("ConstructionSite")


class SitePhoto(Base):
    """Photos taken by site managers on construction sites"""
    __tablename__ = "site_photos"
    
    id = Column(String(36), primary_key=True, default=generate_uuid)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="CASCADE"), nullable=False)
    uploaded_by_user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    photo_path = Column(String(500), nullable=False)
    description = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    site = relationship("ConstructionSite")
    uploaded_by = relationship("User")


# =================== FLEET MANAGEMENT ===================

class Vehicle(Base):
    """Fleet vehicles and machinery"""
    __tablename__ = "vehicles"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)  # ex: "VW Transporter BV-12-XYZ", "Excavator Volvo"
    plate_number = Column(String(20), nullable=True)  # Numar inmatriculare
    chassis_number = Column(String(50), nullable=True) # Serie sasiu / utilaj
    type = Column(String(50), default="car", nullable=False)  # car, van, truck, excavator, generator, other
    year = Column(Integer, nullable=True)
    status = Column(String(20), default="active", nullable=False)  # active, service, inactive
    notes = Column(Text, nullable=True)
    documents = Column(JSON, nullable=True) # JSON list of document
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")


class VehicleCategory(Base):
    """Dynamic categories for vehicles and equipment"""
    __tablename__ = "vehicle_categories"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    group = Column(String(50), nullable=False, default="equipment")  # 'car' or 'equipment'
    icon = Column(String(50), nullable=True)  # lucide react icon name (e.g. "Truck", "Tractor")
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")

class EquipmentDailyLog(Base):
    """Daily tracking for equipment (utilaje) use and refueling"""
    __tablename__ = "equipment_daily_logs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    operator_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    date = Column(Date, nullable=False, default=date.today)
    
    is_used = Column(Boolean, default=False)
    refueled = Column(Boolean, default=False)
    refuel_liters = Column(Float, nullable=True)
    
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    site = relationship("ConstructionSite")
    operator = relationship("User")


class VehicleSiteAssignment(Base):
    """Many-to-Many: Vehicle assigned to Construction Site(s)"""
    __tablename__ = "vehicle_site_assignments"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="CASCADE"), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    site = relationship("ConstructionSite")


class VehicleUserAssignment(Base):
    """Many-to-Many: Vehicle assigned to User (driver/operator)"""
    __tablename__ = "vehicle_user_assignments"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    assigned_date = Column(Date, nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    user = relationship("User")


class VehicleFuelEntry(Base):
    """Fuel entries for vehicles"""
    __tablename__ = "vehicle_fuel_entries"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    date = Column(Date, nullable=False)
    time = Column(Time, nullable=True)
    supplier = Column(String(100), nullable=False)  # DKV, OMV, altul
    fuel_card = Column(String(100), nullable=True)
    country = Column(String(100), nullable=True)
    city = Column(String(100), nullable=True)
    liters = Column(Float, nullable=False)
    total_cost = Column(Float, nullable=False)
    currency = Column(String(10), default="EUR")
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)
    receipt_photo_url = Column(String(500), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    site = relationship("ConstructionSite")


class VehicleDailyKm(Base):
    """Daily kilometers log for vehicles"""
    __tablename__ = "vehicle_daily_km"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    date = Column(Date, nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    km_driven = Column(Float, nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    vehicle = relationship("Vehicle")
    site = relationship("ConstructionSite")

# =================== WAREHOUSE MANAGEMENT ===================

class WarehouseItem(Base):
    """Virtual Warehouse Items (Magazie Virtuala)"""
    __tablename__ = "warehouse_items"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(255), nullable=False)
    category = Column(String(50), nullable=False)  # SCULE, CONSUMABILE, STRUCTURA, COMBUSTIBIL
    unit = Column(String(20), nullable=False)      # e.g., buc, L, kg, m, rola
    total_quantity = Column(Float, default=0.0, nullable=False)
    
    # Tool specific tracking fields
    model = Column(String(255), nullable=True)
    inventory_code = Column(String(100), nullable=True)
    current_holder_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    current_site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    checked_out_at = Column(DateTime, nullable=True)
    is_defective = Column(Boolean, default=False, nullable=False)
    is_lost = Column(Boolean, default=False, nullable=False)

    # Tool Bundling / Kits
    parent_id = Column(String(36), ForeignKey("warehouse_items.id", ondelete="SET NULL"), nullable=True)

    # Two-step return: worker requests return, admin confirms
    pending_return = Column(Boolean, default=False, nullable=False)
    pending_return_at = Column(DateTime, nullable=True)  # when worker pressed "Returnez"
    pending_return_by_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)  # which worker

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    accessories = relationship("WarehouseItem", backref="parent_item", remote_side=[id])

class WarehouseTransaction(Base):
    """Stock in/out history for warehouse items"""
    __tablename__ = "warehouse_transactions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    item_id = Column(String(36), ForeignKey("warehouse_items.id", ondelete="CASCADE"), nullable=False)
    transaction_type = Column(String(10), nullable=False)  # IN or OUT
    quantity = Column(Float, nullable=False)
    date = Column(Date, nullable=False, default=date.today)
    
    # Who performed the transaction (Logistic/Admin user). No foreign key because it can be an Admin OR a User.
    operated_by_id = Column(String(36), nullable=True)
    
    # Destination assignments (for OUT transactions)
    assigned_to_user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    assigned_to_vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="SET NULL"), nullable=True)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)
    attachment_url = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    item = relationship("WarehouseItem")
    assigned_to_user = relationship("User", foreign_keys=[assigned_to_user_id])
    assigned_to_vehicle = relationship("Vehicle", foreign_keys=[assigned_to_vehicle_id])
    site = relationship("ConstructionSite", foreign_keys=[site_id])


# ─────────────────────────────────────────────────────────────────────────────
# SESIZARI SI RECLAMATII / URGENTE / MATERIALE
# ─────────────────────────────────────────────────────────────────────────────

class MaterialRequest(Base):
    """Necesar materiale cerut de un angajat/responsabil"""
    __tablename__ = "material_requests"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)

    items_text = Column(Text, nullable=False)
    items_json = Column(Text, nullable=True) # stores JSON array of {id, qty, name, type}
    notes = Column(Text, nullable=True)
    
    # Valori posibile: pending, approved, rejected, delivered
    status = Column(String(20), nullable=False, default="pending")
    is_fulfilled = Column(Boolean, nullable=False, default=False)

    admin_response = Column(Text, nullable=True)
    responded_by = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    responded_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    user = relationship("User", foreign_keys=[user_id])
    site = relationship("ConstructionSite", foreign_keys=[site_id])
    responder = relationship("Admin", foreign_keys=[responded_by])

class Emergency(Base):
    """Alerta de urgenta trimisa de un angajat"""
    __tablename__ = "emergencies"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)

    description = Column(Text, nullable=False)
    severity = Column(String(20), nullable=False, default="high") # high, critical
    
    # Valori posibile: active, resolved
    status = Column(String(20), nullable=False, default="active")

    admin_response = Column(Text, nullable=True)
    resolved_by = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    resolved_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    user = relationship("User", foreign_keys=[user_id])
    site = relationship("ConstructionSite", foreign_keys=[site_id])
    resolver = relationship("Admin", foreign_keys=[resolved_by])

class Complaint(Base):
    """Sesizare / Reclamatie trimisa de un angajat"""
    __tablename__ = "complaints"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=False)
    photo_url = Column(String(255), nullable=True)

    # Valori posibile: open, in_review, resolved, closed
    status = Column(String(20), nullable=False, default="open")

    admin_response = Column(Text, nullable=True)
    responded_by = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    user_seen_response = Column(Boolean, default=False)
    responded_at = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    user = relationship("User", foreign_keys=[user_id])
    responder = relationship("Admin", foreign_keys=[responded_by])


# ─────────────────────────────────────────────────────────────────────────────
# CAZARI
# ─────────────────────────────────────────────────────────────────────────────

class Accommodation(Base):
    """Cazare (pensiune, apartament, etc.) unde sunt cazati muncitorii"""
    __tablename__ = "accommodations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)

    name = Column(String(200), nullable=False)
    address = Column(String(500), nullable=True)
    capacity = Column(Integer, nullable=True)  # numar maxim persoane
    notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    assignments = relationship("AccommodationAssignment", back_populates="accommodation", cascade="all, delete-orphan")


class AccommodationAssignment(Base):
    """Repartizare muncitor la o cazare"""
    __tablename__ = "accommodation_assignments"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    accommodation_id = Column(String(36), ForeignKey("accommodations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    assigned_from = Column(Date, nullable=True)
    assigned_until = Column(Date, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    accommodation = relationship("Accommodation", back_populates="assignments")
    user = relationship("User", foreign_keys=[user_id])

class ExpenseCategory(Base):
    __tablename__ = "expense_categories"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    name = Column(String(100), nullable=False)
    color = Column(String(50), nullable=False, default="bg-slate-100 text-slate-700")

    created_at = Column(DateTime, default=datetime.utcnow)

class Expense(Base):
    __tablename__ = "expenses"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    category = Column(String(50), nullable=False)
    amount = Column(Float, nullable=False)
    currency = Column(String(10), default="RON")
    date = Column(Date, nullable=False)
    description = Column(Text, nullable=True)
    document_url = Column(String(255), nullable=True)
    
    status = Column(String(20), default="achitat")
    partial_amount = Column(Float, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class BankAccount(Base):
    """Company bank accounts & reconciliation summary imported from legacy app or managed live."""
    __tablename__ = "bank_accounts"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    account_code = Column(String(80), nullable=False)
    bank_name = Column(String(100), nullable=True)
    currency = Column(String(10), nullable=False, default="RON")
    total_inflow = Column(Float, nullable=False, default=0.0)
    allocated_amount = Column(Float, nullable=False, default=0.0)
    unallocated_amount = Column(Float, nullable=False, default=0.0)
    reported_total = Column(Float, nullable=True)
    transactions_count = Column(Integer, nullable=False, default=0)
    allocated_pct = Column(Float, nullable=False, default=0.0)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

# ─────────────────────────────────────────────────────────────────────────────
# ALERTS / AVIZIER DIGITAL
# ─────────────────────────────────────────────────────────────────────────────

class Alert(Base):
    """Admin alerts broadcasted to employees"""
    __tablename__ = "alerts"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    
    message = Column(Text, nullable=False)
    target_type = Column(String(20), nullable=False) # 'ALL', 'SITE', 'TEAM', 'USER'
    target_id = Column(String(36), nullable=True) # ID of site, team, or user. Null if ALL.
    
    author_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    
    is_active = Column(Boolean, default=True, nullable=False)
    expires_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    organization = relationship("Organization")
    author = relationship("Admin", foreign_keys=[author_id])

class AlertAcknowledgement(Base):
    """Tracks which user has seen/acknowledged which alert"""
    __tablename__ = "alert_acknowledgements"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    alert_id = Column(String(36), ForeignKey("alerts.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    
    acknowledged_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    alert = relationship("Alert")
    user = relationship("User", foreign_keys=[user_id])

# ─────────────────────────────────────────────────────────────────────────────
# CONCEDII (LEAVES)
# ─────────────────────────────────────────────────────────────────────────────

class LeaveRequest(Base):
    """Cereri de concediu / Înregistrări concedii"""
    __tablename__ = "leave_requests"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    
    leave_type = Column(String(50), nullable=False) # medical, odihna, fara_plata, altul
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    status = Column(String(20), default="approved", nullable=False) # pending, approved, rejected
    notes = Column(Text, nullable=True)
    approved_by_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    approved_by_name = Column(String(255), nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    user = relationship("User", foreign_keys=[user_id])


class Task(Base):
    __tablename__ = "tasks"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    frequency = Column(String(50), nullable=True)
    priority = Column(String(50), default="Medie", nullable=False)
    status = Column(String(50), default="De făcut", nullable=False)
    
    assignee_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    due_date = Column(Date, nullable=True)
    start_time = Column(DateTime, nullable=True)
    end_time = Column(DateTime, nullable=True)
    reminder = Column(DateTime, nullable=True)
    
    recurrence_end_date = Column(Date, nullable=True)
    deleted_dates = Column(JSON, nullable=True, default=list)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    assignee = relationship("User", foreign_keys=[assignee_id])

# ─────────────────────────────────────────────────────────────────────────────
# USER EVALUATIONS / RATINGS
# ─────────────────────────────────────────────────────────────────────────────

class UserEvaluation(Base):
    """Evaluari angajati facute de admini"""
    __tablename__ = "user_evaluations"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    evaluator_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    
    score_attendance = Column(Float, nullable=False)
    score_quality = Column(Float, nullable=False)
    score_productivity = Column(Float, nullable=False)
    score_responsibility = Column(Float, nullable=False)
    score_attitude = Column(Float, nullable=False)
    score_initiative = Column(Float, nullable=False)
    score_adaptability = Column(Float, nullable=False)
    
    notes = Column(Text, nullable=True)
    evaluation_month = Column(String(7), nullable=True)
    
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    user = relationship("User", foreign_keys=[user_id])
    evaluator = relationship("Admin", foreign_keys=[evaluator_id])

# ─────────────────────────────────────────────────────────────────────────────
# VEHICLE CLEANING SESSIONS
# ─────────────────────────────────────────────────────────────────────────────
class VehicleCleaningSession(Base):
    """Dosare poze curatenie auto saptamanala"""
    __tablename__ = "vehicle_cleaning_sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    vehicle_id = Column(String(36), ForeignKey("vehicles.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    
    # JSON containing specific photo categories:
    # {
    #   "exterior": { "fata": "url", "laterala_stanga": "url", "laterala_dreapta": "url", "spate": "url" },
    #   "interior": { "bord": "url", "scaune": "url", "portbagaj": "url" }
    # }
    photos = Column(JSON, default=dict)
    
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    vehicle = relationship("Vehicle")
    user = relationship("User")

# ─────────────────────────────────────────────────────────────────────────────
# LOGISTICS - DELIVERIES
# ─────────────────────────────────────────────────────────────────────────────
class Delivery(Base):
    """Livrari pe santier"""
    __tablename__ = "deliveries"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="CASCADE"), nullable=False)
    
    delivery_date = Column(Date, nullable=False, default=date.today)
    materials_delivered = Column(Text, nullable=False)
    photo_url = Column(String(500), nullable=True)
    
    created_by_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    site = relationship("ConstructionSite")
    creator = relationship("Admin", foreign_keys=[created_by_id])


# ─────────────────────────────────────────────────────────────────────────────
# PAYROLL, TIME BANK & MATRIX TIMESHEET MODULE
# ─────────────────────────────────────────────────────────────────────────────
class PayrollProfile(Base):
    """Canonical payroll identity linked to an existing User (worker) and/or Admin (TESA), or historical archive."""
    __tablename__ = "payroll_profiles"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    admin_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    legacy_id = Column(String(100), nullable=True)

    full_name = Column(String(255), nullable=False)
    category = Column(String(20), default="teren", nullable=False)  # 'teren' | 'tesa'
    is_active = Column(Boolean, default=True, nullable=False)
    hire_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)

    hourly_rate = Column(Numeric(10, 2), default=0, nullable=False)
    monthly_salary = Column(Numeric(10, 2), default=0, nullable=False)
    driving_rate = Column(Numeric(10, 2), default=10, nullable=False)
    currency = Column(String(10), default="EUR", nullable=False)  # 'EUR' | 'RON'
    private_notes = Column(Text, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    user = relationship("User", foreign_keys=[user_id])
    admin = relationship("Admin", foreign_keys=[admin_id])


class PayrollMonthlyRecord(Base):
    """Per-employee monthly payroll calculation snapshot."""
    __tablename__ = "payroll_monthly_records"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    profile_id = Column(String(36), ForeignKey("payroll_profiles.id", ondelete="CASCADE"), nullable=False)
    month = Column(String(7), nullable=False)  # YYYY-MM

    hours_worked = Column(Float, default=0.0, nullable=False)
    driving_hours = Column(Float, default=0.0, nullable=False)
    hourly_rate = Column(Float, default=0.0, nullable=False)
    monthly_salary = Column(Float, default=0.0, nullable=False)
    driving_rate = Column(Float, default=10.0, nullable=False)
    currency = Column(String(10), default="EUR", nullable=False)

    bonus = Column(Float, default=0.0, nullable=False)
    legacy_deductions = Column(Float, default=0.0, nullable=False)
    payment_status = Column(String(30), default="de_calculat", nullable=False)  # de_calculat | calculat | platit
    payment_date = Column(String(30), nullable=True)
    notes = Column(Text, nullable=True)
    private_notes = Column(Text, nullable=True)
    source = Column(String(30), default="manual", nullable=False)

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    profile = relationship("PayrollProfile")
    transactions = relationship("PayrollTransaction", back_populates="record", cascade="all, delete-orphan")


class PayrollTransaction(Base):
    """Individual advance, retention, or salary settlement ('lichidare') entry."""
    __tablename__ = "payroll_transactions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    record_id = Column(String(36), ForeignKey("payroll_monthly_records.id", ondelete="CASCADE"), nullable=False)
    profile_id = Column(String(36), ForeignKey("payroll_profiles.id", ondelete="CASCADE"), nullable=False)
    month = Column(String(7), nullable=False)

    tx_type = Column(String(30), nullable=False)  # 'advance' | 'retention' | 'salary_payment'
    amount = Column(Float, default=0.0, nullable=False)
    tx_date = Column(String(30), nullable=True)
    note = Column(Text, nullable=True)
    legacy_id = Column(String(100), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    record = relationship("PayrollMonthlyRecord", back_populates="transactions")
    profile = relationship("PayrollProfile")


class PayrollTimeBankAction(Base):
    """Manual adjustments or payouts against accumulated work/driving time bank."""
    __tablename__ = "payroll_time_bank_actions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    profile_id = Column(String(36), ForeignKey("payroll_profiles.id", ondelete="CASCADE"), nullable=False)
    month = Column(String(7), nullable=False)
    bank_kind = Column(String(20), default="work", nullable=False)  # 'work' | 'driving'
    action_type = Column(String(20), default="payout", nullable=False)  # 'payout' | 'adjust' | 'add'
    hours_delta = Column(Float, default=0.0, nullable=False)
    amount_delta = Column(Float, default=0.0, nullable=False)
    note = Column(Text, nullable=True)
    created_by_admin_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    organization = relationship("Organization")


class PayrollMonthLock(Base):
    """Locks or reopens a monthly payroll period."""
    __tablename__ = "payroll_month_locks"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    month = Column(String(7), nullable=False)
    is_locked = Column(Boolean, default=False, nullable=False)
    locked_at = Column(DateTime, nullable=True)
    locked_by_admin_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    reopened_at = Column(DateTime, nullable=True)
    note = Column(Text, nullable=True)

    organization = relationship("Organization")


class PayrollDailyEntry(Base):
    """Matrix daily cell (hours or CO/CM/ABS/A/P code) and driving minutes per profile, site, and month."""
    __tablename__ = "payroll_daily_entries"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    profile_id = Column(String(36), ForeignKey("payroll_profiles.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    site_name = Column(String(255), nullable=True)
    month = Column(String(7), nullable=False)  # YYYY-MM
    day = Column(Integer, nullable=False)  # 1..31
    work_value = Column(String(20), nullable=True)
    driving_minutes = Column(Float, default=0.0, nullable=False)
    source = Column(String(30), default="manual", nullable=False)
    updated_by_admin_id = Column(String(36), ForeignKey("admins.id", ondelete="SET NULL"), nullable=True)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    profile = relationship("PayrollProfile")
    site = relationship("ConstructionSite")


class PayrollAuditLog(Base):
    """Audit trail of payroll changes and imports."""
    __tablename__ = "payroll_audit_logs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    month = Column(String(7), nullable=True)
    profile_id = Column(String(36), nullable=True)
    profile_name = Column(String(255), nullable=True)
    admin_id = Column(String(36), nullable=True)
    admin_name = Column(String(255), nullable=True)
    action = Column(String(100), nullable=False)
    details = Column(Text, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    organization = relationship("Organization")


# ─────────────────────────────────────────────────────────────────────────────
# SITE PROGRESS REPORTS (DAILY / WEEKLY / CONTORIZARE / ROW TRACKING)
# ─────────────────────────────────────────────────────────────────────────────
class SiteProgressConfig(Base):
    """Per-site Daily Report template (work categories/items, staff roles, machines, Contorizare, Row Tracking)."""
    __tablename__ = "site_progress_configs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    legacy_site_id = Column(String(100), nullable=True)

    site_name = Column(String(255), nullable=False)
    city = Column(String(255), nullable=True)
    client_name = Column(String(255), nullable=True)
    executioner = Column(String(255), default="Intervalle Group Solar", nullable=True)
    default_completed_by = Column(String(255), nullable=True)

    staff_defs = Column(JSON, default=list)       # [{id, name}]
    machine_defs = Column(JSON, default=list)     # [{id, name}]
    categories_json = Column(JSON, default=list)  # [{id, name, items: [{id, name, unit, planned}]}]
    tracking_tasks = Column(JSON, default=dict)   # {taskId: {start, end, enabled}}
    tracking_man_by_date = Column(JSON, default=dict)  # {taskId__YYYY-MM-DD: int}
    row_tracking_json = Column(JSON, default=dict)     # {columns: [...], fields: [...]}

    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    site = relationship("ConstructionSite")


class SiteDailyReport(Base):
    """Daily construction progress report (quantities per work item, manpower, machines, weather, notes)."""
    __tablename__ = "site_daily_reports"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    config_id = Column(String(36), ForeignKey("site_progress_configs.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    legacy_id = Column(String(100), nullable=True)

    date = Column(String(10), nullable=False)  # YYYY-MM-DD
    work_from = Column(String(10), default="07:30", nullable=True)
    work_to = Column(String(10), default="16:30", nullable=True)
    temperature = Column(String(20), nullable=True)
    completed_by = Column(String(255), nullable=True)
    status = Column(String(20), default="final", nullable=False)  # draft | final

    work_description = Column(Text, nullable=True)
    extra_works = Column(Text, nullable=True)
    staff_counts = Column(JSON, default=dict)    # {staffId: count}
    machine_counts = Column(JSON, default=dict)  # {machineId: count}
    daily_values = Column(JSON, default=dict)    # {itemId: float}

    created_by_email = Column(String(255), nullable=True)
    updated_by_email = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    config = relationship("SiteProgressConfig")
    site = relationship("ConstructionSite")


class SiteWeeklyReport(Base):
    """Weekly construction progress summary (aggregates Daily Reports + editable remarks)."""
    __tablename__ = "site_weekly_reports"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    organization_id = Column(String(36), ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False)
    config_id = Column(String(36), ForeignKey("site_progress_configs.id", ondelete="CASCADE"), nullable=False)
    site_id = Column(String(36), ForeignKey("construction_sites.id", ondelete="SET NULL"), nullable=True)
    legacy_id = Column(String(100), nullable=True)

    year = Column(Integer, nullable=False)
    week = Column(Integer, nullable=False)
    week_start = Column(String(10), nullable=False)
    week_end = Column(String(10), nullable=False)
    status = Column(String(20), default="final", nullable=False)

    problems = Column(Text, nullable=True)
    next_week_plan = Column(Text, nullable=True)
    comments = Column(Text, nullable=True)

    created_by_email = Column(String(255), nullable=True)
    updated_by_email = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    organization = relationship("Organization")
    config = relationship("SiteProgressConfig")
    site = relationship("ConstructionSite")
