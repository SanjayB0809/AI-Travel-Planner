const jwt = require('jsonwebtoken');

const JWT_SECRET = process.env.JWT_SECRET || 'travel-planner-jwt-secret-key-2026';
const JWT_EXPIRES_IN = '24h';

function generateToken(user) {
  const payload = {
    id: user.id,
    username: user.username,
    email: user.email,
    full_name: user.full_name
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function verifyToken(token) {
  if (!token) {
    throw new Error('No token provided');
  }
  return jwt.verify(token, JWT_SECRET);
}

function extractToken(req) {
  // Check Authorization header: Bearer <token>
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (authHeader) {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      return parts[1];
    }
    if (parts.length === 1) {
      return parts[0];
    }
  }

  // Check cookies
  if (req.cookies && req.cookies.token) {
    return req.cookies.token;
  }

  // Check query params
  if (req.query && (req.query.token || req.query.access_token)) {
    return req.query.token || req.query.access_token;
  }

  return null;
}

function isApiOrMcpPath(path) {
  return path.startsWith('/api/') || path.startsWith('/mcp') || path.startsWith('/sse') || path.startsWith('/messages');
}

function authenticateJWT(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    if (isApiOrMcpPath(req.path) || !req.accepts('html')) {
      return res.status(401).json({ error: 'Unauthorized: Missing JWT token', login_required: true });
    }
    return res.redirect('/login');
  }

  try {
    const decoded = verifyToken(token);
    req.user = decoded;
    next();
  } catch (err) {
    if (isApiOrMcpPath(req.path) || !req.accepts('html')) {
      return res.status(401).json({ error: 'Unauthorized: Invalid or expired JWT token', login_required: true });
    }
    return res.redirect('/login');
  }
}

function optionalJWT(req, res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      req.user = verifyToken(token);
    } catch (err) {
      req.user = null;
    }
  } else {
    req.user = null;
  }
  next();
}

function generateTokenWithCustomKey(userPayload, customSecretKey, expiresIn = '24h') {
  const secret = (customSecretKey !== undefined && customSecretKey !== null && customSecretKey !== '')
    ? customSecretKey
    : JWT_SECRET;

  const payload = {
    username: userPayload.username || 'demo',
    email: userPayload.email || 'demo@travelplanner.com',
    full_name: userPayload.full_name || 'Alex Traveler',
    ...userPayload
  };

  const options = {};
  if (expiresIn) {
    options.expiresIn = expiresIn;
  }

  const token = jwt.sign(payload, secret, options);
  const completeDecoded = jwt.decode(token, { complete: true });

  return {
    token,
    secretUsed: secret,
    isServerSecret: secret === JWT_SECRET,
    header: completeDecoded ? completeDecoded.header : null,
    payload: completeDecoded ? completeDecoded.payload : payload
  };
}

function verifyTokenWithCustomKey(token, customSecretKey) {
  if (!token) {
    return { valid: false, status: 'MALFORMED', error: 'No token provided' };
  }

  const secret = (customSecretKey !== undefined && customSecretKey !== null && customSecretKey !== '')
    ? customSecretKey
    : JWT_SECRET;

  const completeDecoded = jwt.decode(token, { complete: true });
  const header = completeDecoded ? completeDecoded.header : null;
  const payload = completeDecoded ? completeDecoded.payload : null;
  const isServerSecret = (secret === JWT_SECRET);

  let matchesServerVerification = false;
  try {
    jwt.verify(token, JWT_SECRET);
    matchesServerVerification = true;
  } catch (e) {
    matchesServerVerification = false;
  }

  try {
    const decoded = jwt.verify(token, secret);
    return {
      valid: true,
      status: 'VERIFIED',
      message: isServerSecret
        ? 'Signature successfully verified using the Server Secret Key.'
        : 'Signature successfully verified using the provided Custom Secret Key.',
      header,
      payload: decoded,
      secretUsed: secret,
      isServerSecret,
      matchesServerVerification
    };
  } catch (err) {
    let status = 'INVALID_SIGNATURE';
    let msg = 'Signature verification failed. The secret key does not match.';

    if (err.name === 'TokenExpiredError') {
      status = 'EXPIRED';
      msg = `Token expired at ${err.expiredAt}. Signature was valid for key '${secret}'.`;
    } else if (err.name === 'JsonWebTokenError' && err.message.includes('jwt malformed')) {
      status = 'MALFORMED';
      msg = 'Malformed JWT format. Expected 3 parts separated by dots.';
    }

    return {
      valid: false,
      status,
      error: err.message,
      message: msg,
      header,
      payload,
      secretUsed: secret,
      isServerSecret,
      matchesServerVerification
    };
  }
}

module.exports = {
  JWT_SECRET,
  generateToken,
  verifyToken,
  extractToken,
  authenticateJWT,
  optionalJWT,
  generateTokenWithCustomKey,
  verifyTokenWithCustomKey
};

