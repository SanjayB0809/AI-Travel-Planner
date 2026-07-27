# AI Travel Planner (Node.js + Express + SQLite + MCP Server)

A passenger chat web application with **bcrypt password security**, **JWT authentication**, **SQLite persistent database**, and an integrated **Official Node.js MCP Server SDK** endpoint that verifies the **exact same JWT on every request**.

---

## 🌟 Key Features

1. **Website Authentication**:
   - Register and Login with password hashing powered by `bcryptjs`.
   - Generates signed **JWT tokens** upon authentication.
   - Preserves user sessions across page reloads via cookies and `localStorage`.

2. **Database Engine**:
   - Persistent **SQLite database** stored at `data/travel_planner.db`.
   - Stores `users` and completed `trips` itineraries.
   - Pre-seeded demo account (`demo` / `password123`).

3. **Official Node.js MCP SDK Integration**:
   - Built using `@modelcontextprotocol/sdk` (`McpServer`).
   - Supports both SSE Transport (`/sse` & `/messages`) and direct HTTP JSON-RPC (`/mcp`).
   - **Enforces JWT verification on every request**: MCP requests without a valid `Authorization: Bearer <jwt_token>` header or query token are rejected with `401 Unauthorized`.

---

## 🚀 Quick Start

### 1. Install Dependencies

```bash
npm install
```

### 2. Start the Express & MCP Server

```bash
npm start
# Server runs at http://localhost:5000
```

### 3. Open in Browser

Go to [http://localhost:5000](http://localhost:5000)

- **Quick Login with Demo Account**:
  - **Username**: `demo`
  - **Password**: `password123`
- Or register a new account on the Passenger Terminal login page.

---

## 🔌 Connecting to the MCP Server

The MCP server endpoint requires authentication using the **same JWT token** generated during website login/register.

### Endpoints
- **HTTP JSON-RPC Endpoint**: `POST http://localhost:5000/mcp`
- **SSE Transport Endpoints**: `GET http://localhost:5000/sse` & `POST http://localhost:5000/messages`

### Required Header on Every MCP Request
```http
Authorization: Bearer <YOUR_JWT_TOKEN>
```

### Exposed MCP Tools
| Tool | Description |
| --- | --- |
| `list_recent_trips` | Returns most recently saved travel itineraries |
| `get_trip_by_id` | Fetches details of a specific trip by `trip_id` (e.g., `TRIP001`) |
| `search_trips` | Filters trips by keyword, destination, status, or travel type |
| `list_all_trips` | Returns all travel itineraries saved in SQLite |
| `get_sheet_summary` | Returns database metadata and total trip count |

---

## 🧪 Running Automated Tests

Run the full end-to-end verification test suite:

```bash
npm test
```

Tests verify:
- ✅ Password hashing & verification with `bcrypt`
- ✅ JWT generation & token validation
- ✅ Web API protected endpoints
- ✅ Rejection of unauthenticated / invalid JWT requests on MCP Server (`401 Unauthorized`)
- ✅ Execution of MCP tools with valid JWT token
