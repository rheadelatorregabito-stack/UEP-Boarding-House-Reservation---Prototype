const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

/* XAMPP's defaults: user "root" with no password on localhost:3306.
   Change them with environment variables if your MySQL is set up differently. */
const config = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'boardease',
};

const SCHEMA_FILE = path.join(__dirname, '..', 'database', 'schema.sql');
const SEED_FILE = path.join(__dirname, '..', 'database', 'seed.sql');

let pool = null;

/* Create the database and tables if they don't exist yet, then open a connection pool. */
async function initDatabase() {
  const { database, ...server } = config;
  const setup = await mysql.createConnection({ ...server, multipleStatements: true });
  try {
    const schema = fs.readFileSync(SCHEMA_FILE, 'utf8')
      .replace(/\bboardease\b/g, database); // honour DB_NAME
    await setup.query(schema);
  } finally {
    await setup.end();
  }

  pool = mysql.createPool({ ...config, waitForConnections: true, connectionLimit: 10 });
  await upgradeDatabase();
  await ensureDefaultAdmin();
  return pool;
}

/* The default admin, used for local testing: admin@boardease.local / admin12345. Set ADMIN_EMAIL,
   ADMIN_PASSWORD (and ADMIN_NAME) in server/.env to choose your own before the first start; they are used
   only while the admins table is empty. Change a password later with: npm run admin:password */
const DEFAULT_ADMIN = { name: 'Boardease Admin', email: 'admin@boardease.local', password: 'admin12345' };

async function ensureDefaultAdmin() {
  const [[{ count }]] = await pool.query('SELECT COUNT(*) AS count FROM admins');
  if (count > 0) return;
  const name = (process.env.ADMIN_NAME || DEFAULT_ADMIN.name).trim();
  const email = (process.env.ADMIN_EMAIL || DEFAULT_ADMIN.email).trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || DEFAULT_ADMIN.password;
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters with a letter and a number.');
  }
  await pool.query('INSERT INTO admins (full_name, email, password_hash) VALUES (?, ?, ?)',
    [name, email, await bcrypt.hash(password, 10)]);
  console.log(`Created the admin account ${email} for the /admin page.`);
  if (!process.env.ADMIN_PASSWORD) {
    console.log(`  It uses the default password "${DEFAULT_ADMIN.password}". Change it with: npm run admin:password`);
  }
}

// Text keys of the sample listings (database/seed.sql), matched by name in databases seeded before Phase 2.
const SAMPLE_SLUGS = {
  sampaguita: "Sampaguita Girls' Boarding House",
  'sampaguita-annex': 'Sampaguita Annex',
  'villa-marites': 'Villa Marites Rooms',
  'kuya-jun': "Kuya Jun's Bunkhouse",
  'casa-ligaya': 'Casa Ligaya Dormitory',
  'bahay-ni-lola': 'Bahay ni Lola Rooms',
  'palm-studio': 'Palm Studio Apartments',
};

/* CREATE TABLE IF NOT EXISTS never changes a table that already exists, so columns added in a later
   phase are added here, once. Existing rows are kept. */
/* Profile columns (bio, school/address, social links, profile picture), added to databases created before
   profiles were saved on the server. Existing accounts keep their rows; the new columns start empty. */
const PROFILE_COLUMNS = {
  owners: { address: 'VARCHAR(255) NULL' },
  boarders: { school: 'VARCHAR(150) NULL' },
};
const SHARED_PROFILE_COLUMNS = {
  bio: 'VARCHAR(400) NULL',
  facebook_url: 'VARCHAR(255) NULL',
  instagram_url: 'VARCHAR(255) NULL',
  messenger_url: 'VARCHAR(255) NULL',
  avatar_file: 'VARCHAR(120) NULL',
  avatar_updated_at: 'DATETIME(3) NULL',
};

async function addProfileColumns() {
  for (const [table, own] of Object.entries(PROFILE_COLUMNS)) {
    const wanted = { bio: SHARED_PROFILE_COLUMNS.bio, ...own, ...SHARED_PROFILE_COLUMNS };
    const [rows] = await pool.query(
      'SELECT COLUMN_NAME AS name FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?',
      [config.database, table]);
    const have = new Set(rows.map((r) => r.name));
    const missing = Object.entries(wanted).filter(([name]) => !have.has(name));
    if (!missing.length) continue;
    await pool.query(`ALTER TABLE ${table} ${missing.map(([name, type]) => `ADD COLUMN ${name} ${type}`).join(', ')}`);
    console.log(`Added profile columns to ${table}: ${missing.map(([name]) => name).join(', ')}.`);
  }
}

/* messages.is_read was added after the table: messages already seen (read_at) stay read. */
async function addMessageReadFlag() {
  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'messages' AND COLUMN_NAME = 'is_read'`, [config.database]);
  if (cols.length) return;
  await pool.query('ALTER TABLE messages ADD COLUMN is_read TINYINT(1) NOT NULL DEFAULT 0 AFTER created_at');
  await pool.query('UPDATE messages SET is_read = 1 WHERE read_at IS NOT NULL');
  console.log('Added messages.is_read.');
}

async function upgradeDatabase() {
  await addProfileColumns();
  await addMessageReadFlag();

  // Admin accounts: decisions made with the old shared admin key are recorded once, without an admin.
  await pool.query(
    `INSERT INTO credential_reviews (owner_id, admin_id, decision, reason, created_at)
     SELECT c.owner_id, NULL, MIN(c.status), 'Decided before admin accounts existed (shared admin key).', MAX(c.submitted_at)
     FROM owner_credentials c
     WHERE NOT EXISTS (SELECT 1 FROM credential_reviews cr WHERE cr.owner_id = c.owner_id)
     GROUP BY c.owner_id
     HAVING COUNT(*) = 2 AND COUNT(DISTINCT c.status) = 1 AND MIN(c.status) IN ('approved', 'rejected')`);

  // Phase 4: reviews posted before review requests existed count as allowed by the owner ('reviewed').
  await pool.query(
    `INSERT IGNORE INTO review_requests (listing_id, boarder_id, status, created_at, responded_at)
     SELECT listing_id, boarder_id, 'reviewed', created_at, created_at FROM reviews`);

  const [cols] = await pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'listings' AND COLUMN_NAME = 'slug'`, [config.database]);
  if (cols.length) return;
  await pool.query('ALTER TABLE listings ADD COLUMN slug VARCHAR(80) NULL AFTER owner_id, ADD UNIQUE KEY uq_listings_slug (slug)');
  for (const [slug, name] of Object.entries(SAMPLE_SLUGS)) {
    await pool.query('UPDATE listings SET slug = ? WHERE slug IS NULL AND name = ? ORDER BY id LIMIT 1', [slug, name]);
  }
  console.log('Upgraded the listings table for Phase 2 (added listings.slug).');
}

function db() {
  if (!pool) throw new Error('Database not initialised');
  return pool;
}

/* Load database/seed.sql (sample owners, students, listings, amenities and reviews) when the
   `listings` table is empty, e.g. on the first start or after the tables were emptied.
   It runs in one transaction: if any statement fails, nothing from the file is saved.
   Set SEED_DATABASE=false to skip it. Returns the row counts, or null when nothing was loaded. */
async function seedDatabaseIfEmpty() {
  if (process.env.SEED_DATABASE === 'false') return null;

  const [[{ count }]] = await db().query('SELECT COUNT(*) AS count FROM listings');
  if (count > 0) return null;

  const seed = fs.readFileSync(SEED_FILE, 'utf8');
  const conn = await mysql.createConnection({ ...config, multipleStatements: true });
  try {
    await conn.beginTransaction();
    await conn.query(seed);
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    await conn.end();
  }

  const [[{ listings }]] = await db().query('SELECT COUNT(*) AS listings FROM listings');
  const [[{ reviews }]] = await db().query('SELECT COUNT(*) AS reviews FROM reviews');
  return { listings, reviews };
}

module.exports = {
  config, initDatabase, seedDatabaseIfEmpty, db,
};
