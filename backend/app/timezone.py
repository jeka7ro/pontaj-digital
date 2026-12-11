"""
Timezone helpers for Romanian time.
Render server runs UTC — all timestamps must be in Europe/Bucharest.
"""
from datetime import datetime, date
from typing import Optional
from zoneinfo import ZoneInfo

DE_TZ = ZoneInfo("Europe/Berlin")


def get_local_now() -> datetime:
    """Current time in Germany (naive datetime for DB storage)"""
    return datetime.now(DE_TZ).replace(tzinfo=None)


def get_local_today() -> date:
    """Current date in Germany"""
    return datetime.now(DE_TZ).date()


def format_local_iso(dt: Optional[datetime]) -> Optional[str]:
    """Serialize naive DE_TZ datetimes as ISO-8601 with explicit +01:00/+02:00 offset."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=DE_TZ).isoformat()
    return dt.astimezone(DE_TZ).isoformat()