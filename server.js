const express = require('express');
const path = require('path');
const fs = require('fs');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const db = require('./db');
const auth = require('./auth');
const mcpServer = require('./mcpServer');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware setup
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use('/static', express.static(path.join(__dirname, 'static')));

// Questions for interactive trip builder chat
const QUESTIONS = [
  { field: "Destination", text: "Hi {User Name}! I'm your AI Travel Planner. Let's plan your next trip! 🧳\nWhat's your destination?" },
  { field: "Start Location", text: "Awesome destination choice! Where will you be starting your journey from?" },
  { field: "Days", text: "How many days is the trip? (enter a number)" },
  { field: "Budget", text: "What's your total budget for the trip? (e.g. ₹50000)" },
  { field: "Number Of Travelers", text: "How many people are traveling in total? (enter a number)" },
  { field: "Travel Type", text: "What type of trip is this? (e.g. Family, Solo, Business, Adventure, Honeymoon)" },
  { field: "Transportation", text: "What mode of transportation will you use? (Flight, Train, Bus, Car, etc.)" },
  { field: "Hotel", text: "Do you have a preferred hotel or hotel category? (e.g. 3-star, 5-star, name of hotel)" },
  { field: "Estimated Cost", text: "What's the estimated total cost for the trip?" },
  { field: "Status", text: "What's the current status of this trip? (Planned, Confirmed, Completed, Cancelled)" }
];

// In-memory conversation state map: username -> state
const conversationStates = new Map();

function getConversationState(user) {
  if (!conversationStates.has(user.username)) {
    resetConversationState(user);
  }
  return conversationStates.get(user.username);
}

function resetConversationState(user) {
  const state = {
    step: 0,
    done: false,
    answers: {
      "User Name": user.full_name || user.username
    }
  };
  conversationStates.set(user.username, state);
  return state;
}

// ---------------------------------------------------------------------------
// Auth Routes
// ---------------------------------------------------------------------------

// POST /login (Authenticate with bcrypt, return JWT token)
app.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const query = (username || '').trim();

    if (!query || !password) {
      return res.status(400).json({ success: false, message: 'Username/Email and password are required.' });
    }

    let user = await db.getUserByUsername(query);
    if (!user) {
      user = await db.getUserByEmail(query);
    }

    if (!user) {
      return res.status(400).json({ success: false, message: 'Invalid username/email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Invalid username/email or password.' });
    }

    // Generate JWT token
    const token = auth.generateToken(user);

    // Set HTTP cookie
    res.cookie('token', token, {
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    });

    return res.json({
      success: true,
      token,
      message: 'Login successful!',
      user: {
        username: user.username,
        full_name: user.full_name,
        email: user.email
      },
      redirect: '/'
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, message: 'Server error during login.' });
  }
});

// POST /register (Register user, hash password with bcrypt, return JWT token)
app.post('/register', async (req, res) => {
  try {
    const { full_name, email, username, password } = req.body || {};

    const cleanUsername = (username || '').trim().toLowerCase();
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanFullName = (full_name || '').trim();

    if (!cleanUsername || cleanUsername.length < 3) {
      return res.status(400).json({ success: false, message: 'Username must be at least 3 characters long.' });
    }
    if (!password || password.length < 4) {
      return res.status(400).json({ success: false, message: 'Password must be at least 4 characters long.' });
    }
    if (!cleanFullName) {
      return res.status(400).json({ success: false, message: 'Full passenger name is required.' });
    }

    const existingUsername = await db.getUserByUsername(cleanUsername);
    if (existingUsername) {
      return res.status(400).json({ success: false, message: 'Username already exists. Please pick another.' });
    }

    if (cleanEmail) {
      const existingEmail = await db.getUserByEmail(cleanEmail);
      if (existingEmail) {
        return res.status(400).json({ success: false, message: 'An account with this email already exists.' });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const newUser = await db.createUser(cleanUsername, cleanEmail, passwordHash, cleanFullName);

    // Generate JWT token
    const token = auth.generateToken(newUser);

    // Set HTTP cookie
    res.cookie('token', token, {
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000
    });

    return res.json({
      success: true,
      token,
      message: 'Registration successful!',
      user: {
        username: newUser.username,
        full_name: newUser.full_name,
        email: newUser.email
      },
      redirect: '/'
    });
  } catch (err) {
    console.error('Registration error:', err);
    return res.status(500).json({ success: false, message: 'Server error during registration.' });
  }
});

// GET & POST /logout
app.all('/logout', (req, res) => {
  res.clearCookie('token');
  if (req.is('json') || req.headers['x-requested-with'] === 'XMLHttpRequest') {
    return res.json({ success: true, redirect: '/login' });
  }
  return res.redirect('/login');
});

// ---------------------------------------------------------------------------
// Manual JWT Testing Routes (Custom Key Support)
// ---------------------------------------------------------------------------

// POST /api/jwt/generate — Generate JWT using custom or server secret key
app.post('/api/jwt/generate', (req, res) => {
  try {
    const { username, full_name, email, custom_key, expires_in, custom_claims } = req.body || {};

    let extraClaims = {};
    if (custom_claims) {
      if (typeof custom_claims === 'object') {
        extraClaims = custom_claims;
      } else if (typeof custom_claims === 'string' && custom_claims.trim() !== '') {
        try {
          extraClaims = JSON.parse(custom_claims);
        } catch (e) {
          return res.status(400).json({ success: false, message: 'Invalid custom claims JSON string.' });
        }
      }
    }

    const payload = {
      username: (username || 'demo').trim(),
      full_name: (full_name || 'Alex Traveler').trim(),
      email: (email || 'demo@travelplanner.com').trim(),
      ...extraClaims
    };

    const result = auth.generateTokenWithCustomKey(payload, custom_key, expires_in || '24h');
    return res.json({
      success: true,
      message: 'JWT token generated successfully!',
      server_secret_key: auth.JWT_SECRET,
      ...result
    });
  } catch (err) {
    console.error('JWT generation error:', err);
    return res.status(500).json({ success: false, message: `Failed to generate JWT: ${err.message}` });
  }
});

// POST /api/jwt/verify — Verify and decode JWT using custom or server secret key
app.post('/api/jwt/verify', (req, res) => {
  try {
    const { token, custom_key } = req.body || {};
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ success: false, message: 'Token is required for verification.' });
    }

    const result = auth.verifyTokenWithCustomKey(token.trim(), custom_key);
    return res.json({
      success: true,
      server_secret_key: auth.JWT_SECRET,
      ...result
    });
  } catch (err) {
    console.error('JWT verification error:', err);
    return res.status(500).json({ success: false, message: `Verification failed: ${err.message}` });
  }
});

// POST /api/jwt/test-auth — Test live endpoint request using current Bearer Authorization header
app.post('/api/jwt/test-auth', auth.authenticateJWT, (req, res) => {
  return res.json({
    success: true,
    message: '🎉 Live Server Authentication PASSED! Your JWT token is active and valid for backend API access.',
    authenticated_user: req.user,
    server_time: new Date().toISOString()
  });
});

// GET /login (Render login page)
app.get('/login', auth.optionalJWT, (req, res) => {
  if (req.user) {
    return res.redirect('/');
  }
  const loginPath = path.join(__dirname, 'templates', 'login.html');
  let html = fs.readFileSync(loginPath, 'utf-8');
  res.send(html);
});

// ---------------------------------------------------------------------------
// Web & API Routes (Protected by JWT Auth)
// ---------------------------------------------------------------------------

// GET / (Main Chat Dashboard)
app.get('/', auth.authenticateJWT, (req, res) => {
  const user = req.user;
  const state = resetConversationState(user);

  const indexPath = path.join(__dirname, 'templates', 'index.html');
  let html = fs.readFileSync(indexPath, 'utf-8');

  const firstQuestion = QUESTIONS[0].text.replace('{User Name}', user.full_name || user.username);
  const airportCode = (user.full_name || user.username).substring(0, 3).toUpperCase();

  // Template substitution
  html = html
    .replace(/\{\{\s*user_name\s*\}\}/g, user.full_name || user.username)
    .replace(/\{\{\s*username\s*\}\}/g, user.username)
    .replace(/\{\{\s*user_airport\s*\}\}/g, airportCode)
    .replace('{{ first_question|tojson }}', JSON.stringify(firstQuestion));

  res.send(html);
});

// GET /api/user
app.get('/api/user', auth.authenticateJWT, (req, res) => {
  return res.json({
    username: req.user.username,
    full_name: req.user.full_name,
    email: req.user.email
  });
});

// POST /api/message (Process chat step)
app.post('/api/message', auth.authenticateJWT, async (req, res) => {
  const user = req.user;
  const userText = (req.body.message || '').trim();
  const state = getConversationState(user);

  if (state.done) {
    return res.json({
      reply: 'This trip has already been saved. Refresh the page to plan a new trip!',
      done: true
    });
  }

  const currentStep = state.step;
  if (currentStep < QUESTIONS.length) {
    if (!userText && currentStep > 0) {
      const prevQ = QUESTIONS[currentStep].text.replace('{User Name}', user.full_name || user.username);
      return res.json({ reply: `I didn't quite catch that. ${prevQ}`, done: false });
    }

    const fieldKey = QUESTIONS[currentStep].field;
    state.answers[fieldKey] = userText;
  }

  state.step += 1;

  if (state.step < QUESTIONS.length) {
    const nextQuestionTemplate = QUESTIONS[state.step].text;
    const nextQuestion = nextQuestionTemplate.replace('{User Name}', user.full_name || user.username);
    return res.json({ reply: nextQuestion, done: false });
  }

  // Final step reached -> save trip to SQLite
  state.done = true;
  const nextId = await db.getNextTripId();

  const newTrip = {
    trip_id: nextId,
    username: user.username,
    user_name: user.full_name || user.username,
    destination: state.answers['Destination'] || 'Unspecified',
    start_location: state.answers['Start Location'] || 'Unspecified',
    days: state.answers['Days'] || '1',
    budget: state.answers['Budget'] || 'Unspecified',
    number_of_travelers: state.answers['Number Of Travelers'] || '1',
    travel_type: state.answers['Travel Type'] || 'General',
    transportation: state.answers['Transportation'] || 'Flight',
    hotel: state.answers['Hotel'] || 'Standard',
    estimated_cost: state.answers['Estimated Cost'] || state.answers['Budget'] || '0',
    status: state.answers['Status'] || 'Planned'
  };

  const savedTrip = await db.addTrip(newTrip);

  return res.json({
    reply: `🎉 **Trip Saved!**\n\n- **Trip ID:** ${savedTrip.trip_id}\n- **Destination:** ${savedTrip.destination}\n- **Duration:** ${savedTrip.days} days\n- **Budget:** ${savedTrip.budget}\n- **Status:** ${savedTrip.status}\n\nYour itinerary is saved in SQLite database and available via MCP server! Refresh to plan another trip.`,
    done: true,
    trip: savedTrip
  });
});

// GET /api/recent
app.get('/api/recent', auth.authenticateJWT, async (req, res) => {
  const trips = await db.getTrips(req.user.username, 10);
  // Map fields to match existing frontend UI labels if needed
  const formattedTrips = trips.map(t => ({
    'Trip ID': t.trip_id,
    'User Name': t.user_name,
    'Destination': t.destination,
    'Start Location': t.start_location,
    'Days': t.days,
    'Budget': t.budget,
    'Number Of Travelers': t.number_of_travelers,
    'Travel Type': t.travel_type,
    'Transportation': t.transportation,
    'Hotel': t.hotel,
    'Estimated Cost': t.estimated_cost,
    'Status': t.status,
    'Created Date': t.created_at
  }));
  return res.json({ trips: formattedTrips });
});

// ---------------------------------------------------------------------------
// MCP Server Routes (Protected by JWT Auth: Verifies SAME JWT on every request)
// ---------------------------------------------------------------------------

// GET /mcp/sse or /sse (SSE Transport connection endpoint)
app.get('/mcp/sse', auth.authenticateJWT, mcpServer.handleSseConnect);
app.get('/sse', auth.authenticateJWT, mcpServer.handleSseConnect);

// POST /messages (SSE message poster endpoint)
app.post('/messages', auth.authenticateJWT, mcpServer.handleSseMessage);

// POST /mcp (Direct HTTP JSON-RPC endpoint for MCP tools)
app.post('/mcp', auth.authenticateJWT, mcpServer.handleDirectJsonRpc);

// Start Server
db.initDB().then(() => {
  app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(`🚀 AI Travel Planner Server running on http://localhost:${PORT}`);
    console.log(`🔐 JWT + bcrypt authentication enabled`);
    console.log(`💾 SQLite Database initialized (data/travel_planner.db)`);
    console.log(`🔌 MCP Server active at http://localhost:${PORT}/mcp & /sse (JWT Protected)`);
    console.log(`=======================================================`);
  });
});
