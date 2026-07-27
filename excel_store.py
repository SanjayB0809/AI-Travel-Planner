"""
excel_store.py
Shared helper for reading/writing TravelPlanner.xlsx.
Used by both the Flask web app (app.py) and the MCP server (mcp_server.py)
so both processes agree on the exact same file, sheet, and column layout.
"""

import os
import threading
from datetime import datetime
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, Alignment, PatternFill
from openpyxl.utils import get_column_letter

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
EXCEL_PATH = os.path.join(BASE_DIR, "data", "TravelPlanner.xlsx")
SHEET_NAME = "TravelPlanner"

COLUMNS = [
    "Trip ID",
    "User Name",
    "Destination",
    "Start Location",
    "Days",
    "Budget",
    "Number Of Travelers",
    "Travel Type",
    "Transportation",
    "Hotel",
    "Estimated Cost",
    "Status",
    "Created Date",
]

# A simple file lock so the Flask app and the MCP server (run as separate
# processes) never corrupt the workbook if they happen to write at once.
_lock = threading.Lock()


def _ensure_workbook():
    """Create the workbook with headers if it doesn't exist yet. Never
    overwrites an existing file."""
    os.makedirs(os.path.dirname(EXCEL_PATH), exist_ok=True)
    if os.path.exists(EXCEL_PATH):
        return

    wb = Workbook()
    ws = wb.active
    ws.title = SHEET_NAME

    header_font = Font(bold=True, color="FFFFFF", name="Arial")
    header_fill = PatternFill(start_color="2F5496", end_color="2F5496", fill_type="solid")
    center = Alignment(horizontal="center", vertical="center")

    for col_idx, name in enumerate(COLUMNS, start=1):
        cell = ws.cell(row=1, column=col_idx, value=name)
        cell.font = header_font
        cell.fill = header_fill
        cell.alignment = center

    widths = [10, 18, 18, 18, 8, 12, 18, 14, 16, 20, 16, 12, 20]
    for col_idx, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(col_idx)].width = w

    ws.freeze_panes = "A2"
    wb.save(EXCEL_PATH)


def _open_ws():
    _ensure_workbook()
    wb = load_workbook(EXCEL_PATH)
    if SHEET_NAME not in wb.sheetnames:
        # Defensive: if someone renamed/removed the sheet, recreate it.
        ws = wb.create_sheet(SHEET_NAME)
        for col_idx, name in enumerate(COLUMNS, start=1):
            ws.cell(row=1, column=col_idx, value=name)
    else:
        ws = wb[SHEET_NAME]
    return wb, ws


def next_trip_id():
    """Compute the next Trip ID as TRIP001, TRIP002, ... based on existing rows."""
    with _lock:
        _wb, ws = _open_ws()
        max_num = 0
        for row in ws.iter_rows(min_row=2, max_col=1, values_only=True):
            val = row[0]
            if val is None:
                continue
            digits = "".join(ch for ch in str(val) if ch.isdigit())
            if digits:
                max_num = max(max_num, int(digits))
        return f"TRIP{max_num + 1:03d}"


def append_trip(record: dict):
    """Append one trip record (dict keyed by COLUMNS) as a new row and save."""
    with _lock:
        wb, ws = _open_ws()
        row = [record.get(col, "") for col in COLUMNS]
        ws.append(row)
        wb.save(EXCEL_PATH)
    return record


def read_all_trips():
    """Return a list of dicts, one per saved trip, most-recent-last (sheet order)."""
    with _lock:
        _wb, ws = _open_ws()
        results = []
        for row in ws.iter_rows(min_row=2, values_only=True):
            if row[0] is None:
                continue
            results.append({col: row[i] for i, col in enumerate(COLUMNS)})
        return results


def get_trip_by_id(trip_id: str):
    trip_id = str(trip_id).strip().upper()
    for trip in read_all_trips():
        if str(trip["Trip ID"]).strip().upper() == trip_id:
            return trip
    return None


def search_trips(**filters):
    """Case-insensitive substring match on any of the given column filters,
    e.g. search_trips(**{'User Name': 'ravi', 'Destination': 'goa'})."""
    trips = read_all_trips()
    out = []
    for trip in trips:
        ok = True
        for key, val in filters.items():
            if val is None or val == "":
                continue
            cell = str(trip.get(key, "")).lower()
            if str(val).lower() not in cell:
                ok = False
                break
        if ok:
            out.append(trip)
    return out


def recent_trips(n=5):
    trips = read_all_trips()
    return trips[-n:][::-1]  # most recent first


def now_str():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")
