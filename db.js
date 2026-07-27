const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'data', 'travel_planner.db');
let db = null;

async function initDB() {
  if (db) return db;

  const SQL = await initSqlJs();

  // Ensure data folder exists
  const dataDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  // Create users table
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  // Create trips table
  db.run(`
    CREATE TABLE IF NOT EXISTS trips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trip_id TEXT UNIQUE NOT NULL,
      username TEXT NOT NULL,
      user_name TEXT NOT NULL,
      destination TEXT NOT NULL,
      start_location TEXT NOT NULL,
      days TEXT NOT NULL,
      budget TEXT NOT NULL,
      number_of_travelers TEXT NOT NULL,
      travel_type TEXT NOT NULL,
      transportation TEXT NOT NULL,
      hotel TEXT NOT NULL,
      estimated_cost TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  saveDB();

  // Seed demo user if not present
  await seedDemoUser();

  return db;
}

function saveDB() {
  if (!db) return;
  const data = db.export();
  const buffer = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buffer);
}

async function seedDemoUser() {
  const stmt = db.prepare('SELECT * FROM users WHERE username = ?');
  stmt.bind(['demo']);
  const hasDemo = stmt.step();
  stmt.free();

  if (!hasDemo) {
    const passwordHash = await bcrypt.hash('password123', 10);
    const createdAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
    db.run(
      `INSERT INTO users (username, email, full_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
      ['demo', 'demo@travelplanner.com', 'Alex Traveler', passwordHash, createdAt]
    );
    saveDB();
    console.log('[DB] Demo user seeded successfully (demo / password123)');
  }
}

// User Helpers
async function getUserByUsername(username) {
  await initDB();
  const stmt = db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)');
  stmt.bind([username]);
  let user = null;
  if (stmt.step()) {
    user = stmt.getAsObject();
  }
  stmt.free();
  return user;
}

async function getUserByEmail(email) {
  await initDB();
  const stmt = db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)');
  stmt.bind([email]);
  let user = null;
  if (stmt.step()) {
    user = stmt.getAsObject();
  }
  stmt.free();
  return user;
}

async function createUser(username, email, passwordHash, fullName) {
  await initDB();
  const createdAt = new Date().toISOString().replace('T', ' ').substring(0, 19);
  db.run(
    `INSERT INTO users (username, email, full_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
    [username.toLowerCase(), email.toLowerCase(), fullName, passwordHash, createdAt]
  );
  saveDB();
  return getUserByUsername(username);
}

// Trip Helpers
async function getNextTripId() {
  await initDB();
  const res = db.exec('SELECT trip_id FROM trips ORDER BY id DESC LIMIT 1');
  if (res.length > 0 && res[0].values.length > 0) {
    const lastIdStr = res[0].values[0][0]; // e.g., TRIP005
    const num = parseInt(lastIdStr.replace('TRIP', ''), 10);
    if (!isNaN(num)) {
      return `TRIP${String(num + 1).padStart(3, '0')}`;
    }
  }
  return 'TRIP001';
}

async function addTrip(tripData) {
  await initDB();
  const tripId = tripData.trip_id || (await getNextTripId());
  const createdAt = tripData.created_at || new Date().toISOString().replace('T', ' ').substring(0, 19);

  db.run(
    `INSERT INTO trips (
      trip_id, username, user_name, destination, start_location, days, budget,
      number_of_travelers, travel_type, transportation, hotel, estimated_cost, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tripId,
      tripData.username || 'demo',
      tripData.user_name || 'Traveler',
      tripData.destination || '',
      tripData.start_location || '',
      String(tripData.days || ''),
      String(tripData.budget || ''),
      String(tripData.number_of_travelers || ''),
      tripData.travel_type || '',
      tripData.transportation || '',
      tripData.hotel || '',
      String(tripData.estimated_cost || ''),
      tripData.status || 'Planned',
      createdAt
    ]
  );
  saveDB();
  return getTripById(tripId);
}

async function getTrips(username, limit = 5) {
  await initDB();
  let sql = 'SELECT * FROM trips';
  const params = [];
  if (username) {
    sql += ' WHERE LOWER(username) = LOWER(?)';
    params.push(username);
  }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(limit);

  const stmt = db.prepare(sql);
  stmt.bind(params);
  const trips = [];
  while (stmt.step()) {
    trips.push(stmt.getAsObject());
  }
  stmt.free();
  return trips;
}

async function getAllTrips(username = null) {
  await initDB();
  let sql = 'SELECT * FROM trips';
  const params = [];
  if (username) {
    sql += ' WHERE LOWER(username) = LOWER(?)';
    params.push(username);
  }
  sql += ' ORDER BY id DESC';

  const stmt = db.prepare(sql);
  stmt.bind(params);
  const trips = [];
  while (stmt.step()) {
    trips.push(stmt.getAsObject());
  }
  stmt.free();
  return trips;
}

async function getTripById(tripId) {
  await initDB();
  const stmt = db.prepare('SELECT * FROM trips WHERE LOWER(trip_id) = LOWER(?)');
  stmt.bind([tripId]);
  let trip = null;
  if (stmt.step()) {
    trip = stmt.getAsObject();
  }
  stmt.free();
  return trip;
}

async function searchTrips(query = '', username = null) {
  await initDB();
  let sql = 'SELECT * FROM trips WHERE 1=1';
  const params = [];

  if (username) {
    sql += ' AND LOWER(username) = LOWER(?)';
    params.push(username);
  }

  if (query) {
    sql += ` AND (
      LOWER(destination) LIKE LOWER(?) OR
      LOWER(start_location) LIKE LOWER(?) OR
      LOWER(travel_type) LIKE LOWER(?) OR
      LOWER(transportation) LIKE LOWER(?) OR
      LOWER(status) LIKE LOWER(?) OR
      LOWER(trip_id) LIKE LOWER(?)
    )`;
    const q = `%${query}%`;
    params.push(q, q, q, q, q, q);
  }

  sql += ' ORDER BY id DESC';

  const stmt = db.prepare(sql);
  stmt.bind(params);
  const trips = [];
  while (stmt.step()) {
    trips.push(stmt.getAsObject());
  }
  stmt.free();
  return trips;
}

module.exports = {
  initDB,
  getUserByUsername,
  getUserByEmail,
  createUser,
  getNextTripId,
  addTrip,
  getTrips,
  getAllTrips,
  getTripById,
  searchTrips
};
