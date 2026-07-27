"""
mcp_server.py — Own MCP server that connects TravelPlanner.xlsx to Claude Desktop.

Exposes tools:
  - list_recent_trips(limit=5)     -> most recently saved trips
  - get_trip_by_id(trip_id)        -> a single trip's full details
  - search_trips(...)              -> filter trips by any column
  - list_all_trips()               -> every saved trip
  - get_sheet_summary()            -> row count, columns, file path

Run with:  python mcp_server.py
Then point Claude Desktop's config at this script (see README.md).
"""

from mcp.server.fastmcp import FastMCP
from excel_store import (
    EXCEL_PATH,
    COLUMNS,
    read_all_trips,
    get_trip_by_id as _get_trip_by_id,
    search_trips as _search_trips,
    recent_trips as _recent_trips,
)

mcp = FastMCP("travel-planner")


@mcp.tool()
def list_recent_trips(limit: int = 5) -> list[dict]:
    """Show the most recently saved trip plans, most recent first.

    Args:
        limit: how many recent trips to return (default 5).
    """
    return _recent_trips(n=limit)


@mcp.tool()
def get_trip_by_id(trip_id: str) -> dict:
    """Get full details of one trip by its Trip ID (e.g. 'TRIP003').

    Args:
        trip_id: the Trip ID to look up.
    """
    trip = _get_trip_by_id(trip_id)
    if trip is None:
        return {"error": f"No trip found with Trip ID '{trip_id}'."}
    return trip


@mcp.tool()
def search_trips(
    user_name: str = "",
    destination: str = "",
    start_location: str = "",
    travel_type: str = "",
    transportation: str = "",
    status: str = "",
) -> list[dict]:
    """Search saved trips by any combination of fields (case-insensitive, partial match).

    Args:
        user_name: filter by traveler's name.
        destination: filter by destination.
        start_location: filter by starting location.
        travel_type: filter by trip type (Family, Solo, Business, etc.)
        transportation: filter by transport mode (Flight, Train, Car, etc.)
        status: filter by trip status (Planned, Confirmed, Completed, Cancelled).
    """
    return _search_trips(**{
        "User Name": user_name,
        "Destination": destination,
        "Start Location": start_location,
        "Travel Type": travel_type,
        "Transportation": transportation,
        "Status": status,
    })


@mcp.tool()
def list_all_trips() -> list[dict]:
    """Return every trip plan saved so far in TravelPlanner.xlsx."""
    return read_all_trips()


@mcp.tool()
def get_sheet_summary() -> dict:
    """Return basic stats about the TravelPlanner sheet: file path, row count, and columns."""
    trips = read_all_trips()
    return {
        "file_path": EXCEL_PATH,
        "total_trips": len(trips),
        "columns": COLUMNS,
    }


if __name__ == "__main__":
    mcp.run(transport="stdio")
