const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { SSEServerTransport } = require('@modelcontextprotocol/sdk/server/sse.js');
const { z } = require('zod');
const db = require('./db');
const auth = require('./auth');

// Initialize Official Node.js MCP SDK Server instance
function createMcpServer() {
  const server = new McpServer({
    name: 'travel-planner-mcp',
    version: '1.0.0'
  });

  // Tool 1: list_recent_trips
  server.tool(
    'list_recent_trips',
    'List most recently saved travel itineraries',
    {
      limit: z.number().optional().describe('Number of recent trips to return (default 5)')
    },
    async ({ limit }) => {
      const trips = await db.getTrips(null, limit || 5);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(trips, null, 2)
          }
        ]
      };
    }
  );

  // Tool 2: get_trip_by_id
  server.tool(
    'get_trip_by_id',
    'Get full details of one saved trip itinerary by Trip ID (e.g., TRIP001)',
    {
      trip_id: z.string().describe('The trip ID to look up')
    },
    async ({ trip_id }) => {
      const trip = await db.getTripById(trip_id);
      if (!trip) {
        return {
          content: [{ type: 'text', text: `Trip with ID '${trip_id}' not found.` }]
        };
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(trip, null, 2) }]
      };
    }
  );

  // Tool 3: search_trips
  server.tool(
    'search_trips',
    'Search trips by destination, status, travel type, or keyword',
    {
      query: z.string().describe('Search query string')
    },
    async ({ query }) => {
      const trips = await db.searchTrips(query);
      return {
        content: [{ type: 'text', text: JSON.stringify(trips, null, 2) }]
      };
    }
  );

  // Tool 4: list_all_trips
  server.tool(
    'list_all_trips',
    'Retrieve all saved travel itineraries',
    {},
    async () => {
      const trips = await db.getAllTrips();
      return {
        content: [{ type: 'text', text: JSON.stringify(trips, null, 2) }]
      };
    }
  );

  // Tool 5: get_sheet_summary
  server.tool(
    'get_sheet_summary',
    'Get summary metadata of the trips database',
    {},
    async () => {
      const trips = await db.getAllTrips();
      const summary = {
        total_trips: trips.length,
        database: 'SQLite (travel_planner.db)',
        columns: [
          'trip_id',
          'username',
          'user_name',
          'destination',
          'start_location',
          'days',
          'budget',
          'number_of_travelers',
          'travel_type',
          'transportation',
          'hotel',
          'estimated_cost',
          'status',
          'created_at'
        ]
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }]
      };
    }
  );

  return server;
}

// Map of active SSE transports by sessionId
const activeTransports = new Map();

// Express handler to setup SSE connection (GET /sse or GET /mcp/sse)
async function handleSseConnect(req, res) {
  // Authentication is checked before calling handleSseConnect via authenticateJWT middleware
  const transport = new SSEServerTransport('/messages', res);
  const sessionId = transport.sessionId;

  activeTransports.set(sessionId, {
    transport,
    user: req.user
  });

  const server = createMcpServer();

  req.on('close', () => {
    activeTransports.delete(sessionId);
  });

  await server.connect(transport);
}

// Express handler to handle incoming messages (POST /messages)
async function handleSseMessage(req, res) {
  // Authentication is checked before calling handleSseMessage via authenticateJWT middleware
  const sessionId = req.query.sessionId;
  if (!sessionId) {
    return res.status(400).json({ error: 'Missing sessionId query parameter' });
  }

  const sessionEntry = activeTransports.get(sessionId);
  if (!sessionEntry) {
    return res.status(404).json({ error: 'Active SSE session not found' });
  }

  await sessionEntry.transport.handlePostMessage(req, res);
}

// Direct HTTP JSON-RPC MCP endpoint handler (POST /mcp)
async function handleDirectJsonRpc(req, res) {
  // Verify JWT on every request via authenticateJWT middleware
  const user = req.user;
  const jsonRpcRequest = req.body;

  if (!jsonRpcRequest || jsonRpcRequest.jsonrpc !== '2.0') {
    return res.status(400).json({
      jsonrpc: '2.0',
      error: { code: -32600, message: 'Invalid Request: Expected valid JSON-RPC 2.0 payload' },
      id: jsonRpcRequest ? jsonRpcRequest.id : null
    });
  }

  const { method, params, id } = jsonRpcRequest;

  // Handle standard MCP methods directly or via server instance
  try {
    if (method === 'initialize') {
      return res.json({
        jsonrpc: '2.0',
        result: {
          protocolVersion: '2024-11-05',
          capabilities: {
            tools: {}
          },
          serverInfo: {
            name: 'travel-planner-mcp',
            version: '1.0.0'
          },
          authenticatedUser: user.username
        },
        id
      });
    }

    if (method === 'notifications/initialized') {
      return res.json({ jsonrpc: '2.0', result: {}, id });
    }

    if (method === 'tools/list') {
      return res.json({
        jsonrpc: '2.0',
        result: {
          tools: [
            {
              name: 'list_recent_trips',
              description: 'List most recently saved travel itineraries',
              inputSchema: {
                type: 'object',
                properties: {
                  limit: { type: 'number', description: 'Number of recent trips to return (default 5)' }
                }
              }
            },
            {
              name: 'get_trip_by_id',
              description: 'Get full details of one saved trip itinerary by Trip ID (e.g., TRIP001)',
              inputSchema: {
                type: 'object',
                properties: {
                  trip_id: { type: 'string', description: 'The trip ID to look up' }
                },
                required: ['trip_id']
              }
            },
            {
              name: 'search_trips',
              description: 'Search trips by destination, status, travel type, or keyword',
              inputSchema: {
                type: 'object',
                properties: {
                  query: { type: 'string', description: 'Search query string' }
                },
                required: ['query']
              }
            },
            {
              name: 'list_all_trips',
              description: 'Retrieve all saved travel itineraries',
              inputSchema: {
                type: 'object',
                properties: {}
              }
            },
            {
              name: 'get_sheet_summary',
              description: 'Get summary metadata of the trips database',
              inputSchema: {
                type: 'object',
                properties: {}
              }
            }
          ]
        },
        id
      });
    }

    if (method === 'tools/call') {
      const { name, arguments: args } = params || {};
      let resultText = '';

      if (name === 'list_recent_trips') {
        const trips = await db.getTrips(user.username, args?.limit || 5);
        resultText = JSON.stringify(trips, null, 2);
      } else if (name === 'get_trip_by_id') {
        const trip = await db.getTripById(args?.trip_id);
        resultText = trip ? JSON.stringify(trip, null, 2) : `Trip with ID '${args?.trip_id}' not found.`;
      } else if (name === 'search_trips') {
        const trips = await db.searchTrips(args?.query);
        resultText = JSON.stringify(trips, null, 2);
      } else if (name === 'list_all_trips') {
        const trips = await db.getAllTrips();
        resultText = JSON.stringify(trips, null, 2);
      } else if (name === 'get_sheet_summary') {
        const trips = await db.getAllTrips();
        const summary = {
          total_trips: trips.length,
          authenticated_user: user.username,
          database: 'SQLite (travel_planner.db)',
          columns: [
            'trip_id',
            'username',
            'user_name',
            'destination',
            'start_location',
            'days',
            'budget',
            'number_of_travelers',
            'travel_type',
            'transportation',
            'hotel',
            'estimated_cost',
            'status',
            'created_at'
          ]
        };
        resultText = JSON.stringify(summary, null, 2);
      } else {
        return res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32601, message: `Method or tool '${name}' not found` },
          id
        });
      }

      return res.json({
        jsonrpc: '2.0',
        result: {
          content: [{ type: 'text', text: resultText }]
        },
        id
      });
    }

    return res.status(400).json({
      jsonrpc: '2.0',
      error: { code: -32601, message: `Method '${method}' not found` },
      id
    });
  } catch (err) {
    return res.status(500).json({
      jsonrpc: '2.0',
      error: { code: -32603, message: err.message },
      id
    });
  }
}

module.exports = {
  createMcpServer,
  handleSseConnect,
  handleSseMessage,
  handleDirectJsonRpc
};
