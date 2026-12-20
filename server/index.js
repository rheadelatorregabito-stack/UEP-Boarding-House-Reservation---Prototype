// Load server/.env first, so every module below sees its values.
require('./config');

const express = require('express');
const multer = require('multer');

const { config, initDatabase, seedDatabaseIfEmpty, db } = require('./db');
const { requireOwner, requireBoarder } = require('./middleware/auth');
const { route } = require('./utils/http');
const { CredentialError, MAX_FILE_BYTES, credentialsStatus, rejectionReason } = require('./utils/credentials');
const { accountRoutes } = require('./routes/accounts');
const ownerCredentialRoutes = require('./routes/ownerCredentials');
const adminRoutes = require('./routes/admin');
const listingRoutes = require('./routes/listings');
const reviewRoutes = require('./routes/reviews');
const reservationRoutes = require('./routes/reservations');
const messageRoutes = require('./routes/messages');

const os = require('os');

const PORT = Number(process.env.PORT) || 5000;
// Listen on every network interface, so phones on the same Wi-Fi can reach the API (e.g. 192.168.100.33:5000).
const HOST = process.env.HOST || '0.0.0.0';

// This computer's Wi-Fi / LAN addresses, printed at start-up so you know what to open on a phone.
const lanAddresses = () => Object.values(os.networkInterfaces()).flat()
  .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => n.address);

// The React app (npm start) runs on a different port, so the browser needs permission (CORS)
// to call this API. Add more origins, comma-separated, with CLIENT_ORIGIN.
const ALLOWED_ORIGINS = (process.env.CLIENT_ORIGIN || '')
  .split(',').map((o) => o.trim()).filter(Boolean);

// Allow the app from this computer on any port (localhost:3000, :3001, ...) and from the local network
// (e.g. http://192.168.100.33:3000 on a phone using the same Wi-Fi).
const isAllowedOrigin = (origin) => ALLOWED_ORIGINS.includes(origin)
  || /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin);

const app = express();

app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && isAllowedOrigin(origin)) {
    res.set({
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      Vary: 'Origin',
    });
  }
  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }
  next();
});

// In development the React dev server forwards /api here (src/setupProxy.js) and adds X-Forwarded-For.
// Trusting only a proxy on this same computer lets req.ip (used by the rate limits) be each device's own
// address instead of 127.0.0.1 for everyone, while a forwarded header from anywhere else is ignored.
app.set('trust proxy', 'loopback');

app.use(express.json({ limit: '40kb' }));

/* ---------- routes ---------- */

app.get('/api/health', route(async (req, res) => {
  await db().query('SELECT 1');
  res.json({ ok: true, database: config.database });
}));

// Owners: /api/owners/register, /login, /reset-password, /logout, /me
app.use('/api/owners', accountRoutes({
  role: 'owner',
  table: 'owners',
  label: 'owner',
  requireAuth: requireOwner,
  place: 'address',
  // credentialsReason: the admin's reason when the credentials were rejected (shown on the camera step).
  extra: async (row) => {
    const status = await credentialsStatus(row.id);
    return { credentialsStatus: status, credentialsReason: await rejectionReason(row.id, status) };
  },
}));

// Owner credentials: GET/POST /api/owners/me/credentials, GET /api/owners/me/credentials/:type/file
app.use('/api/owners/me/credentials', ownerCredentialRoutes);

// Students: /api/boarders/register, /login, /reset-password, /logout, /me
app.use('/api/boarders', accountRoutes({
  role: 'boarder',
  table: 'boarders',
  label: 'student',
  requireAuth: requireBoarder,
  place: 'school',
}));

// Admin (admin accounts and sessions): /api/admin/login, /logout, /me, /owners, /owners/:id/credentials...,
// /listings, /listings/:id/status, /listings/:id/reviews, /reviews/:id, /stats
app.use('/api/admin', adminRoutes);

// Listings, photos and amenities: /api/listings..., /api/amenities, /api/owners/me/listings
app.use('/api', listingRoutes);

// Reviews and review requests: /api/listings/:id/reviews, /review-requests, /api/reviews/:id,
// /api/boarders/me/reviews, /api/boarders/me/review-requests, /api/owners/me/review-requests, /api/review-requests/:id
app.use('/api', reviewRoutes);

// Reservations: /api/listings/:id/reservations, /api/boarders/me/reservations, /api/owners/me/reservations,
// /api/reservations/:id (and /cancel)
app.use('/api', reservationRoutes);

// Messages: /api/conversations, /api/conversations/:id/messages and /read
app.use('/api', messageRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// Serve the built React app (npm run build), so the whole site, including /admin, opens on this port.
const path = require('path');
const buildDir = path.join(__dirname, '..', 'build');
if (require('fs').existsSync(path.join(buildDir, 'index.html'))) {
  app.use(express.static(buildDir));
  app.get('*', (req, res) => res.sendFile(path.join(buildDir, 'index.html')));
}

/* ---------- errors ---------- */

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  if (error instanceof multer.MulterError && req.path.endsWith('/avatar')) {
    const avatarMessages = { LIMIT_FILE_SIZE: 'The picture must be smaller than 5 MB.' };
    res.status(400).json({ error: avatarMessages[error.code] || 'Send one picture (JPG, PNG or WebP).', field: 'photo' });
    return;
  }
  if (error instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: `Each photo must be smaller than ${MAX_FILE_BYTES / 1024 / 1024} MB.`,
      LIMIT_FILE_COUNT: 'Send exactly two photos: a Valid ID and a Business Permit.',
      LIMIT_UNEXPECTED_FILE: 'Only one Valid ID and one Business Permit can be uploaded.',
      LIMIT_FIELD_COUNT: 'Only the two document photos can be sent.',
    };
    res.status(400).json({ error: messages[error.code] || 'The upload could not be read.' });
    return;
  }
  if (error instanceof CredentialError || error.status) {
    res.status(error.status || 400).json({ error: error.message, ...(error.field && { field: error.field }) });
    return;
  }
  if (error.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }
  console.error(error);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

/* ---------- start ---------- */

async function start() {
  try {
    await initDatabase();
  } catch (error) {
    if (!error.code) { // not a connection problem, e.g. a bad ADMIN_PASSWORD in server/.env
      console.error(`\n${error.message}\n`);
      process.exit(1);
    }
    console.error('\nCould not connect to MySQL.');
    console.error('Open the XAMPP Control Panel and click "Start" next to MySQL, then run this again.');
    console.error(`(${error.code || ''} ${error.message})\n`);
    process.exit(1);
  }

  try {
    const seeded = await seedDatabaseIfEmpty();
    if (seeded) {
      console.log(`Loaded sample data from database/seed.sql (${seeded.listings} listings, ${seeded.reviews} reviews).`);
    }
  } catch (error) {
    // The app still works without sample data, so a failed seed is reported but doesn't stop the server.
    console.error(`\nCould not load database/seed.sql; nothing from it was saved. (${error.code || ''} ${error.message})\n`);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Boardease API running on http://localhost:${PORT}`);
    lanAddresses().forEach((ip) => console.log(`  On your Wi-Fi: open http://${ip}:3000 (the app forwards /api here)`));
    console.log(`Connected to MySQL database "${config.database}" on ${config.host}:${config.port}`);
  });
}

start();
