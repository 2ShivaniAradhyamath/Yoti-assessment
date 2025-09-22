// server.js
require('dotenv').config();
const express = require('express');
const bodyParser = require('body-parser');
const axios = require('axios');
const { db, init } = require('./db');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const YOTI_BASE = process.env.YOTI_API_BASE || 'https://api.yoti.com/sandbox/v1';
const YOTI_KEY = process.env.YOTI_API_KEY;
const SDK_ID = process.env.YOTI_SDK_ID;
let BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

// Middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

// Initialize DB
init();

// Helpers
function saveVerificationLog(userId, method, status, resultJson, verifiedAt) {
  db.run(
    `INSERT INTO verification_logs 
      (user_id, verification_method, verification_status, verification_timestamp, result_json)
     VALUES (?, ?, ?, ?, ?)`,
    [userId, method, status, verifiedAt || new Date().toISOString(), JSON.stringify(resultJson || {})],
    (err) => {
      if (err) console.error('DB save error:', err);
    }
  );
}

function getUserById(userId) {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM users WHERE id = ?', [userId], (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

function getUserByUsername(username) {
  return new Promise((resolve, reject) => {
    db.get('SELECT * FROM users WHERE username = ?', [username], (err, row) => {
      if (err) return reject(err);
      resolve(row);
    });
  });
}

// Routes

// health
app.get('/health', (req, res) => res.json({ ok: true }));

// Register user
app.post('/api/register', (req, res) => {
  const { username, email, password } = req.body;
  if (!username || !email || !password) return res.status(400).json({ error: 'Missing fields' });

  // NOTE: For demo only: store plaintext password. In production use bcrypt hashing.
  db.run(
    `INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)`,
    [username, email, password],
    function (err) {
      if (err) {
        console.error('DB insert user error:', err.message);
        return res.status(400).json({ error: 'Username already exists or DB error' });
      }
      res.json({ userId: this.lastID, username });
    }
  );
});

// Start Yoti verification session (minimal payload + fallbacks)
app.post('/api/start-verification', async (req, res) => {
  const { userId, username } = req.body;
  try {
    let user = null;
    if (userId) user = await getUserById(userId);
    else if (username) user = await getUserByUsername(username);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Build minimal payload - start with AGE_ESTIMATION + LIVENESS
    const callbackUrl = `${BASE_URL}/api/yoti/callback`;

    const payload = {
      sdk_id: SDK_ID,
      user_tracking_id: String(user.username),
      callback_url: callbackUrl,
      resources: ["AGE_ESTIMATION", "LIVENESS"],
      requested_checks: [
        { type: "age_over", config: { age: 18 } }
      ]
    };

    console.log('Sending Yoti session payload:', JSON.stringify(payload, null, 2));

    // POST to Yoti sessions endpoint
    const response = await axios.post(`${YOTI_BASE}/sessions`, payload, {
      headers: {
        Authorization: `Bearer ${YOTI_KEY}`,
        'Content-Type': 'application/json'
      },
      timeout: 15000
    });

    console.log('Yoti response status:', response.status);
    console.log('Yoti response data:', JSON.stringify(response.data, null, 2));

    const session = response.data;
    const sessionId = session.session_id || session.sessionId || null;

    // Save PENDING log
    saveVerificationLog(user.id, 'AGE_ESTIMATION', 'PENDING', session, new Date().toISOString());

    // Return session info to frontend
    res.json({
      sessionId,
      method: 'AGE_ESTIMATION',
      redirectUrl: session.redirect_url || null,
      clientSessionToken: session.client_session_token || null
    });
  } catch (err) {
    console.error('Error creating Yoti session:', err.response?.status, err.response?.data || err.message);
    return res.status(500).json({
      error: 'Failed to create Yoti session',
      details: err.response?.data || err.message
    });
  }
});

// Yoti callback endpoint
app.post('/api/yoti/callback', async (req, res) => {
  console.log('Callback body received:', JSON.stringify(req.body || {}, null, 2));
  // NOTE: Production - validate signature/header as per Yoti docs.

  try {
    const body = req.body;
    // Attempt to read user_tracking_id or equivalent
    const userTracking = body.user_tracking_id || body.userTrackingId || (body.session && body.session.user_tracking_id);
    const sessionId = body.session_id || body.session?.id || (body.session && body.session.session_id);

    if (!userTracking) {
      console.warn('Callback missing user_tracking_id. Storing raw callback.');
      // Optionally save raw callback with no user mapping
      return res.status(200).json({ received: true });
    }

    const user = await getUserByUsername(String(userTracking));
    if (!user) {
      console.warn('User not found for tracking id:', userTracking);
      return res.status(200).json({ received: true });
    }

    // Try to fetch session result from Yoti using sessionId if present
    let fullSession = null;
    if (sessionId) {
      try {
        const sessResp = await axios.get(`${YOTI_BASE}/sessions/${sessionId}`, {
          headers: { Authorization: `Bearer ${YOTI_KEY}`, Accept: 'application/json' },
          timeout: 15000
        });
        fullSession = sessResp.data;
      } catch (e) {
        console.warn('Could not fetch session detail:', e.response?.status, e.response?.data || e.message);
      }
    }

    // Derive fields to save
    const method = fullSession?.resources?.[0] || body.resources?.[0] || 'UNKNOWN';
    const finalStatus = fullSession?.outcome || fullSession?.state || body.state || body.outcome || 'COMPLETED';
    const verifiedAt = fullSession?.verified_at || new Date().toISOString();

    // Save verification result
    saveVerificationLog(user.id, method, finalStatus, fullSession || body, verifiedAt);

    res.json({ received: true });
  } catch (err) {
    console.error('Callback handling error:', err);
    res.status(500).json({ error: 'Callback processing failed' });
  }
});

// Fetch latest verification result by userId
app.get('/api/verification/:userId', (req, res) => {
  const userId = req.params.userId;
  db.get(
    `SELECT verification_method, verification_status, verification_timestamp, result_json
     FROM verification_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`,
    [userId],
    (err, row) => {
      if (err) {
        console.error('DB fetch error:', err);
        return res.status(500).json({ error: 'DB error' });
      }
      if (!row) return res.status(404).json({ error: 'No verification found' });
      try {
        row.result_json = row.result_json ? JSON.parse(row.result_json) : {};
      } catch (e) {
        row.result_json = {};
      }
      res.json(row);
    }
  );
});

// Fallback static route (serve index)
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start server
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}. BASE_URL=${BASE_URL}`);
});
