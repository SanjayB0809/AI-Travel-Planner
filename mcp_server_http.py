"""
mcp_server_http.py — HTTP version of the Travel Planner MCP server, protected
with a bearer token.

Unlike mcp_server.py (stdio — launched automatically by Claude Desktop), this
version runs as a standalone web server that you start yourself and leave
running. Any client (Claude Desktop, another machine, curl, etc.) must send
a correct `Authorization: Bearer <token>` header or every request is
rejected with 401.

Run with:
    python mcp_server_http.py

By default it listens on http://127.0.0.1:8000/mcp and prints the token it
generated (or the one you set) on startup.

Set your own fixed token instead of a random one:
    Windows (PowerShell):  $env:TRAVEL_PLANNER_MCP_TOKEN = "your-long-secret"
    macOS/Linux:           export TRAVEL_PLANNER_MCP_TOKEN="your-long-secret"
    then run:              python mcp_server_http.py
"""

import os
import secrets

import uvicorn
from starlette.applications import Starlette
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

from mcp.server.fastmcp import FastMCP
from excel_store import (
    EXCEL_PATH,
    COLUMNS,
    read_all_trips,
    get_trip_by_id as _get_trip_by_id,
    search_trips as _search_trips,
    recent_trips as _recent_trips,
)

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
HOST = os.environ.get("TRAVEL_PLANNER_MCP_HOST", "127.0.0.1")
PORT = int(os.environ.get("TRAVEL_PLANNER_MCP_PORT", "8000"))

# Use a fixed token via env var if you want it to stay the same across
# restarts (needed so Claude Desktop's saved config keeps working). If not
# set, a new random token is generated every run and printed to the console.
TOKEN = os.environ.get("TRAVEL_PLANNER_MCP_TOKEN") or secrets.token_urlsafe(32)

# ---------------------------------------------------------------------------
# MCP server + tools (identical to mcp_server.py)
# ---------------------------------------------------------------------------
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


# ---------------------------------------------------------------------------
# Bearer-token auth middleware
# ---------------------------------------------------------------------------
class BearerAuthMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        auth_header = request.headers.get("authorization", "")
        expected = f"Bearer {TOKEN}"
        if auth_header != expected:
            return JSONResponse(
                {"error": "Unauthorized. Provide a valid 'Authorization: Bearer <token>' header."},
                status_code=401,
            )
        return await call_next(request)


def build_app() -> Starlette:
    """Wrap the MCP streamable-HTTP app with the bearer-auth middleware."""
    inner_app = mcp.streamable_http_app()
    inner_app.add_middleware(BearerAuthMiddleware)
    return inner_app


if __name__ == "__main__":
    app = build_app()
    print("=" * 70)
    print(" AI Travel Planner — HTTP MCP server (authenticated)")
    print("=" * 70)
    print(f" URL:   http://{HOST}:{PORT}/mcp")
    print(f" TOKEN: {TOKEN}")
    print(" Keep this token secret. Set TRAVEL_PLANNER_MCP_TOKEN as an env")
    print(" variable to reuse the same token across restarts.")
    print("=" * 70)
    uvicorn.run(app, host=HOST, port=PORT)
