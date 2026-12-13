const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { adminLimiter, adminLoginLimiter, adminPollLimiter } = require('../middleware/rateLimit');
const { httpError, route } = require('../utils/http');
const { DOCUMENTS, sendCredentialFile, statusOf } = require('../utils/credentials');

/* The /admin page: admin log-in, owner credential review, listing moderation, review removal and stats.
   Mounted at /api/admin. Every route except /login needs an admin session token (requireAdmin) and all of
   them are rate-limited (middleware/rateLimit.js). */
const router = express.Router();

const SESSION_HOURS = 12;
const CREDENTIAL_STATUSES = ['none', 'pending', 'approved', 'rejected'];
const LISTING_STATUSES = ['published', 'archived'];
const REASON_MIN = 5;
const REASON_MAX = 500;
const DOCUMENT_TYPES = Object.values(DOCUMENTS).map((d) => d.type);

const normalizeEmail = (email = '') => String(email).trim().toLowerCase();
const publicAdmin = (row) => ({ id: row.id, fullName: row.full_name, email: row.email, lastLoginAt: row.last_login_at });
const idParam = (value) => {
  if (!/^\d{1,9}$/.test(String(value))) throw httpError(404, 'Not found.');
  return Number(value);
};

/* Tables that exist in this database, so the routes for later phases (e.g. reservations) answer with an
   empty result instead of an error while their table hasn't been created yet. */
async function existingTables() {
  const [rows] = await db().query(
    'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
  return new Set(rows.map((r) => r.name));
}

/* Run fn(conn) in a transaction on one pooled connection. */
async function inTransaction(fn) {
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

/* How many owners are waiting for a decision, for the badge on the admin's "Owner credentials" tab. Same
   meaning as 'pending' in statusOf (utils/credentials.js): both documents sent, none rejected, not all
   approved. Declared before adminLimiter because it is polled (it has its own limit). */
router.get('/pending-count', adminPollLimiter, requireAdmin, route(async (req, res) => {
  const [rows] = await db().query(
    `SELECT COUNT(*) AS pending FROM (
       SELECT owner_id FROM owner_credentials GROUP BY owner_id
       HAVING COUNT(*) >= ? AND SUM(status = 'rejected') = 0 AND SUM(status = 'approved') < COUNT(*)
     ) waiting`, [DOCUMENT_TYPES.length]);
  res.json({ pendingCount: Number(rows[0].pending) });
}));

router.use(adminLimiter);

/* ---------- session ---------- */

router.post('/login', adminLoginLimiter, route(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password || '');
  if (!email) throw httpError(400, 'Enter your admin email.', 'email');
  if (!password) throw httpError(400, 'Enter your password.', 'password');

  const [rows] = await db().query('SELECT * FROM admins WHERE email = ?', [email]);
  // Same message for an unknown email and a wrong password, so admin emails can't be guessed.
  if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) {
    throw httpError(401, 'Incorrect email or password.');
  }

  const token = crypto.randomBytes(32).toString('hex');
  await db().query('DELETE FROM admin_sessions WHERE expires_at <= NOW()');
  await db().query(
    'INSERT INTO admin_sessions (token, admin_id, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))',
    [token, rows[0].id, SESSION_HOURS]);
  await db().query('UPDATE admins SET last_login_at = NOW() WHERE id = ?', [rows[0].id]);
  res.json({ token, admin: publicAdmin(rows[0]) });
}));

router.use(requireAdmin);

router.post('/logout', route(async (req, res) => {
  await db().query('DELETE FROM admin_sessions WHERE token = ?', [req.token]);
  res.json({ ok: true });
}));

router.get('/me', route(async (req, res) => {
  res.json({ admin: publicAdmin(req.admin) });
}));

/* ---------- owner credentials ---------- */

/* Owners with their documents, credential status and latest decision. ?status=none|pending|approved|rejected
   (or all / nothing for everyone). counts are for the filter chips. */
router.get('/owners', route(async (req, res) => {
  const filter = req.query.status ? String(req.query.status) : 'all';
  if (filter !== 'all' && !CREDENTIAL_STATUSES.includes(filter)) {
    throw httpError(400, `Status must be one of: all, ${CREDENTIAL_STATUSES.join(', ')}.`, 'status');
  }

  const [owners] = await db().query(
    `SELECT o.id, o.full_name, o.email, o.contact_number, o.created_at,
            (SELECT COUNT(*) FROM listings l WHERE l.owner_id = o.id) AS listing_count
     FROM owners o ORDER BY o.created_at DESC, o.id DESC`);
  const [docs] = await db().query(
    'SELECT owner_id, document_type, status, width, height, file_size, submitted_at FROM owner_credentials');
  // The newest decision per owner, with the admin who made it.
  const [decisions] = await db().query(
    `SELECT cr.owner_id, cr.decision, cr.reason, cr.created_at, a.full_name AS admin_name
     FROM credential_reviews cr LEFT JOIN admins a ON a.id = cr.admin_id
     WHERE cr.id = (SELECT MAX(x.id) FROM credential_reviews x WHERE x.owner_id = cr.owner_id)`);

  const all = owners.map((o) => {
    const mine = docs.filter((d) => d.owner_id === o.id);
    const last = decisions.find((d) => d.owner_id === o.id);
    return {
      id: o.id,
      fullName: o.full_name,
      email: o.email,
      contactNumber: o.contact_number,
      registeredAt: o.created_at,
      listingCount: Number(o.listing_count),
      credentialsStatus: statusOf(mine),
      submittedAt: mine.length ? new Date(Math.max(...mine.map((d) => new Date(d.submitted_at)))) : null,
      documents: mine.map((d) => ({
        documentType: d.document_type,
        status: d.status,
        width: d.width,
        height: d.height,
        fileSize: d.file_size,
        submittedAt: d.submitted_at,
      })),
      lastDecision: last ? {
        decision: last.decision, reason: last.reason, adminName: last.admin_name, decidedAt: last.created_at,
      } : null,
    };
  });

  const counts = Object.fromEntries(CREDENTIAL_STATUSES.map((s) => [s, all.filter((o) => o.credentialsStatus === s).length]));
  counts.all = all.length;
  res.json({ owners: filter === 'all' ? all : all.filter((o) => o.credentialsStatus === filter), counts });
}));

router.get('/owners/:id/credentials/:type/file', route(async (req, res) => {
  if (!DOCUMENT_TYPES.includes(req.params.type)) throw httpError(404, 'No photo uploaded for that document.');
  await sendCredentialFile(res, idParam(req.params.id), req.params.type);
}));

/* Approve or reject both of an owner's documents at once, and record the decision in credential_reviews,
   in one transaction. Body: { decision: 'approved' | 'rejected', reason }. A rejection needs a reason,
   which the owner sees when they are asked to send their documents again. */
router.post('/owners/:id/credentials', route(async (req, res) => {
  const ownerId = idParam(req.params.id);
  const decision = String(req.body.decision ?? '');
  const reason = String(req.body.reason ?? '').trim();
  if (!['approved', 'rejected'].includes(decision)) throw httpError(400, 'Decision must be approved or rejected.', 'decision');
  if (decision === 'rejected' && reason.length < REASON_MIN) {
    throw httpError(400, `Tell the owner why their credentials were rejected (at least ${REASON_MIN} characters).`, 'reason');
  }
  if (reason.length > REASON_MAX) throw httpError(400, `Keep the reason under ${REASON_MAX} characters.`, 'reason');

  const review = await inTransaction(async (conn) => {
    const [[owner]] = await conn.query('SELECT id FROM owners WHERE id = ?', [ownerId]);
    if (!owner) throw httpError(404, 'Owner not found.');
    const [docs] = await conn.query('SELECT id FROM owner_credentials WHERE owner_id = ? FOR UPDATE', [ownerId]);
    if (docs.length < DOCUMENT_TYPES.length) throw httpError(409, 'This owner has not sent both credentials yet.');

    // submitted_at = submitted_at keeps the upload time (the column updates itself on any change otherwise).
    await conn.query(
      'UPDATE owner_credentials SET status = ?, submitted_at = submitted_at WHERE owner_id = ?', [decision, ownerId]);
    const [result] = await conn.query(
      'INSERT INTO credential_reviews (owner_id, admin_id, decision, reason) VALUES (?, ?, ?, ?)',
      [ownerId, req.admin.id, decision, reason || null]);
    return { id: result.insertId, ownerId, decision, reason: reason || null, adminName: req.admin.full_name };
  });
  res.json({ ok: true, status: decision, review });
}));

/* ---------- listings ---------- */

/* Every listing (published or archived, approved owner or not). ?status=published|archived, ?q= searches
   the name, area and owner's name. */
router.get('/listings', route(async (req, res) => {
  const tables = await existingTables();
  if (!tables.has('listings')) { res.json({ listings: [], counts: { all: 0, published: 0, archived: 0 } }); return; }

  const status = req.query.status ? String(req.query.status) : 'all';
  if (status !== 'all' && !LISTING_STATUSES.includes(status)) {
    throw httpError(400, 'Status must be all, published or archived.', 'status');
  }
  const q = String(req.query.q || '').trim().slice(0, 100);

  const where = [];
  const params = [];
  if (status !== 'all') { where.push('l.status = ?'); params.push(status); }
  if (q) {
    where.push('(l.name LIKE ? OR l.area LIKE ? OR o.full_name LIKE ?)');
    params.push(...Array(3).fill(`%${q.replace(/[\\%_]/g, '\\$&')}%`));
  }
  const ratings = tables.has('listing_ratings');
  const photos = tables.has('listing_photos');
  const [rows] = await db().query(
    `SELECT l.id, l.name, l.area, l.price, l.status, l.created_at, l.owner_id, o.full_name AS owner_name,
            (SELECT COUNT(*) FROM owner_credentials c WHERE c.owner_id = l.owner_id AND c.status = 'approved') = 2 AS owner_approved
            ${ratings ? ', COALESCE(r.review_count, 0) AS review_count, r.average_rating' : ''}
            ${photos ? ', (SELECT p.id FROM listing_photos p WHERE p.listing_id = l.id ORDER BY p.sort_order, p.id LIMIT 1) AS cover_id' : ''}
     FROM listings l JOIN owners o ON o.id = l.owner_id
     ${ratings ? 'LEFT JOIN listing_ratings r ON r.listing_id = l.id' : ''}
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY l.created_at DESC, l.id DESC`, params);
  const [[counts]] = await db().query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'published'), 0) AS published,
            COALESCE(SUM(status = 'archived'), 0) AS archived FROM listings`);

  res.json({
    listings: rows.map((l) => ({
      id: l.id,
      name: l.name,
      area: l.area,
      price: l.price,
      status: l.status,
      createdAt: l.created_at,
      owner: { id: l.owner_id, name: l.owner_name, approved: Boolean(l.owner_approved) },
      reviewCount: Number(l.review_count || 0),
      rating: l.average_rating === null || l.average_rating === undefined ? null : Number(l.average_rating),
      coverPhoto: l.cover_id ? `/api/listings/${l.id}/photos/${l.cover_id}` : null,
      // In the public feed only when published and the owner is approved.
      public: l.status === 'published' && Boolean(l.owner_approved),
    })),
    counts: { all: Number(counts.total), published: Number(counts.published), archived: Number(counts.archived) },
  });
}));

/* Hide (archived) or restore (published) any listing. Body: { status }. */
router.patch('/listings/:id/status', route(async (req, res) => {
  const tables = await existingTables();
  if (!tables.has('listings')) throw httpError(404, 'Listings are not set up on this server yet.');
  const id = idParam(req.params.id);
  const status = String(req.body.status || '');
  if (!LISTING_STATUSES.includes(status)) throw httpError(400, 'Status must be published or archived.', 'status');
  const [result] = await db().query('UPDATE listings SET status = ? WHERE id = ?', [status, id]);
  if (!result.affectedRows) throw httpError(404, 'Listing not found.');
  res.json({ ok: true, id, status });
}));

/* A listing's reviews (hidden listings too), so the admin can remove one. */
router.get('/listings/:id/reviews', route(async (req, res) => {
  const tables = await existingTables();
  if (!tables.has('reviews')) { res.json({ reviews: [] }); return; }
  const id = idParam(req.params.id);
  const [rows] = await db().query(
    `SELECT r.id, r.rating, r.body, r.created_at, b.full_name AS author,
            (SELECT GROUP_CONCAT(t.tag ORDER BY t.tag SEPARATOR ',') FROM review_tags t WHERE t.review_id = r.id) AS tags
     FROM reviews r JOIN boarders b ON b.id = r.boarder_id
     WHERE r.listing_id = ? ORDER BY r.created_at DESC, r.id DESC`, [id]);
  res.json({
    reviews: rows.map((r) => ({
      id: r.id, author: r.author, rating: r.rating, body: r.body, tags: r.tags ? r.tags.split(',') : [], createdAt: r.created_at,
    })),
  });
}));

/* ---------- reviews ---------- */

/* Remove any review (e.g. an abusive one). The student's review request goes back to 'accepted', the same
   as when they delete it themselves; the listing_ratings view recalculates the rating. */
router.delete('/reviews/:id', route(async (req, res) => {
  const tables = await existingTables();
  if (!tables.has('reviews')) throw httpError(404, 'Review not found.');
  const id = idParam(req.params.id);
  await inTransaction(async (conn) => {
    const [[review]] = await conn.query('SELECT listing_id, boarder_id FROM reviews WHERE id = ? FOR UPDATE', [id]);
    if (!review) throw httpError(404, 'Review not found.');
    await conn.query('DELETE FROM reviews WHERE id = ?', [id]);
    if (tables.has('review_requests')) {
      await conn.query(
        "UPDATE review_requests SET status = 'accepted' WHERE listing_id = ? AND boarder_id = ? AND status = 'reviewed'",
        [review.listing_id, review.boarder_id]);
    }
  });
  res.json({ ok: true });
}));

/* ---------- stats ---------- */

/* Counts for the System stats tab. A section is null while its table doesn't exist yet (reservations
   arrive with Phase 3). */
router.get('/stats', route(async (req, res) => {
  const tables = await existingTables();
  const one = async (sql) => (await db().query(sql))[0][0];

  const [owners] = await db().query('SELECT id FROM owners');
  const [creds] = await db().query('SELECT owner_id, status FROM owner_credentials');
  const ownerCounts = Object.fromEntries(CREDENTIAL_STATUSES.map((s) => [s, 0]));
  owners.forEach((o) => { ownerCounts[statusOf(creds.filter((c) => c.owner_id === o.id))] += 1; });

  const students = await one('SELECT COUNT(*) AS total FROM boarders');
  const listings = tables.has('listings') ? await one(
    `SELECT COUNT(*) AS total, COALESCE(SUM(status = 'published'), 0) AS published,
            COALESCE(SUM(status = 'archived'), 0) AS archived FROM listings`) : null;
  const reviews = tables.has('reviews')
    ? await one('SELECT COUNT(*) AS total, ROUND(AVG(rating), 1) AS average FROM reviews') : null;
  const requests = tables.has('review_requests')
    ? await one("SELECT COALESCE(SUM(status = 'pending'), 0) AS pending FROM review_requests") : null;
  const reservations = tables.has('reservations')
    ? await one("SELECT COUNT(*) AS total, COALESCE(SUM(status = 'pending'), 0) AS pending FROM reservations") : null;

  res.json({
    owners: { total: owners.length, ...ownerCounts },
    students: { total: Number(students.total) },
    listings: listings && {
      total: Number(listings.total), published: Number(listings.published), archived: Number(listings.archived),
    },
    reviews: reviews && {
      total: Number(reviews.total),
      average: reviews.average === null ? null : Number(reviews.average),
      pendingRequests: requests ? Number(requests.pending) : 0,
    },
    reservations: reservations && { total: Number(reservations.total), pending: Number(reservations.pending) },
    generatedAt: new Date(),
  });
}));

module.exports = router;
