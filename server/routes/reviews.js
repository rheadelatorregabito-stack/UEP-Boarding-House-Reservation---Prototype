const express = require('express');
const { db } = require('../db');
const {
  bearerToken, optionalOwner, requireBoarder, requireOwner,
} = require('../middleware/auth');
const { DOCUMENTS } = require('../utils/credentials');
const { httpError, route } = require('../utils/http');

/* Reviews and review requests. Mounted at /api:

   Public
     GET    /api/listings/:id/reviews            reviews (newest first, with tags) and the 5…1 star counts
   Student (Authorization: Bearer <student token>)
     POST   /api/listings/:id/review-requests    ask the owner for permission to review
     GET    /api/boarders/me/review-requests     the student's requests and their status
     POST   /api/listings/:id/reviews            post a review (needs an accepted request)
     GET    /api/boarders/me/reviews             the student's reviews
     DELETE /api/reviews/:id                     delete the student's own review
   Owner (Authorization: Bearer <owner token>)
     GET    /api/owners/me/review-requests       pending requests for the owner's listings
     PATCH  /api/review-requests/:id             { status: 'accepted' | 'declined' }

   Request status: pending → accepted | declined (by the owner) → reviewed (when the review is posted). */

const router = express.Router();

const REVIEW_TAGS = ['Clean', 'Safe', 'Good value', 'Friendly owner', 'Fast WiFi', 'Near UEP']; // = review_tags.tag
const MIN_BODY = 10;
const MAX_BODY = 1000;

// The same visibility rule as the feed (routes/listings.js): published, and the owner is approved.
const OWNER_APPROVED = `((SELECT COUNT(*) FROM owner_credentials c
  WHERE c.owner_id = l.owner_id AND c.status = 'approved') = ${Object.keys(DOCUMENTS).length})`;

const id = (value, what = 'Listing') => {
  if (!/^\d{1,9}$/.test(String(value))) throw httpError(404, `${what} not found.`);
  return Number(value);
};

async function listingRow(listingId) {
  const [rows] = await db().query(
    `SELECT l.id, l.name, l.owner_id, (l.status = 'published' AND ${OWNER_APPROVED}) AS is_public
     FROM listings l WHERE l.id = ?`, [listingId]);
  return rows[0] || null;
}

/* The student whose token this is, if it is a valid student token (for marking "your review"). */
async function boarderIdFromToken(req) {
  const token = bearerToken(req);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const [rows] = await db().query(
    'SELECT boarder_id FROM boarder_sessions WHERE token = ? AND expires_at > NOW()', [token]);
  return rows[0]?.boarder_id ?? null;
}

async function inTransaction(work) {
  const conn = await db().getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
}

const REVIEW_SELECT = `
  SELECT r.id, r.listing_id, r.boarder_id, r.rating, r.body, r.created_at, b.full_name AS author,
    l.name AS listing_name, l.slug AS listing_slug,
    (SELECT GROUP_CONCAT(t.tag ORDER BY t.tag SEPARATOR '\\n') FROM review_tags t WHERE t.review_id = r.id) AS tag_list
  FROM reviews r
  JOIN boarders b ON b.id = r.boarder_id
  JOIN listings l ON l.id = r.listing_id`;

const reviewJson = (row, viewerId) => ({
  id: row.id,
  listingId: row.listing_id,
  listing: { id: row.listing_id, name: row.listing_name, slug: row.listing_slug },
  author: { name: row.author },
  rating: row.rating,
  body: row.body,
  tags: row.tag_list ? row.tag_list.split('\n') : [],
  createdAt: row.created_at,
  mine: viewerId !== undefined && row.boarder_id === viewerId,
});

const requestJson = (row) => ({
  id: row.id,
  listingId: row.listing_id,
  listing: { id: row.listing_id, name: row.listing_name },
  ...(row.boarder_name !== undefined && { boarder: { id: row.boarder_id, name: row.boarder_name } }),
  status: row.status,
  createdAt: row.created_at,
  respondedAt: row.responded_at,
});

/* ---------- public ---------- */

router.get('/listings/:id/reviews', optionalOwner, route(async (req, res) => {
  const listing = await listingRow(id(req.params.id));
  // Hidden listings' reviews are shown only to their owner, like the listing itself.
  if (!listing || (!listing.is_public && listing.owner_id !== req.account?.id)) {
    throw httpError(404, 'This listing isn’t available. It may have been removed or archived.');
  }
  const viewerId = await boarderIdFromToken(req);
  const [rows] = await db().query(`${REVIEW_SELECT} WHERE r.listing_id = ? ORDER BY r.created_at DESC, r.id DESC`, [listing.id]);
  const [counts] = await db().query('SELECT rating, COUNT(*) AS n FROM reviews WHERE listing_id = ? GROUP BY rating', [listing.id]);
  const [[rating]] = await db().query(
    'SELECT review_count, average_rating FROM listing_ratings WHERE listing_id = ?', [listing.id]);

  const byStars = Object.fromEntries(counts.map((c) => [c.rating, c.n]));
  res.json({
    listingId: listing.id,
    reviews: rows.map((row) => reviewJson(row, viewerId)),
    summary: {
      total: Number(rating?.review_count ?? 0),
      average: rating?.average_rating === null || rating?.average_rating === undefined ? null : Number(rating.average_rating),
      breakdown: [5, 4, 3, 2, 1].map((stars) => byStars[stars] ?? 0), // counts for 5, 4, 3, 2, 1 stars
    },
  });
}));

/* ---------- student ---------- */

const REQUEST_SELECT = `
  SELECT q.id, q.listing_id, q.boarder_id, q.status, q.created_at, q.responded_at, l.name AS listing_name
  FROM review_requests q JOIN listings l ON l.id = q.listing_id`;

router.post('/listings/:id/review-requests', requireBoarder, route(async (req, res) => {
  const listing = await listingRow(id(req.params.id));
  if (!listing || !listing.is_public) throw httpError(404, 'This listing isn’t available. It may have been removed or archived.');

  const [existing] = await db().query(`${REQUEST_SELECT} WHERE q.listing_id = ? AND q.boarder_id = ?`, [listing.id, req.account.id]);
  if (existing[0]) {
    if (existing[0].status === 'declined') {
      throw httpError(409, 'The owner declined your review request for this boarding house.');
    }
    res.json({ request: requestJson(existing[0]) }); // already asked: nothing new to create
    return;
  }
  const [result] = await db().query(
    'INSERT INTO review_requests (listing_id, boarder_id) VALUES (?, ?)', [listing.id, req.account.id]);
  const [rows] = await db().query(`${REQUEST_SELECT} WHERE q.id = ?`, [result.insertId]);
  res.status(201).json({ request: requestJson(rows[0]) });
}));

router.get('/boarders/me/review-requests', requireBoarder, route(async (req, res) => {
  const [rows] = await db().query(`${REQUEST_SELECT} WHERE q.boarder_id = ? ORDER BY q.created_at DESC`, [req.account.id]);
  res.json({ requests: rows.map(requestJson) });
}));

/* Validate the review the student wrote. Throws 400 with `field`. */
function readReview(body = {}) {
  const rating = Number(body.rating);
  const text = String(body.body ?? '').trim();
  const tags = body.tags === undefined ? [] : body.tags;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw httpError(400, 'Choose a rating from 1 to 5 stars.', 'rating');
  if (text.length < MIN_BODY || text.length > MAX_BODY) {
    throw httpError(400, `Write ${MIN_BODY} to ${MAX_BODY} characters about your stay.`, 'body');
  }
  if (!Array.isArray(tags) || tags.some((t) => !REVIEW_TAGS.includes(t))) {
    throw httpError(400, `Tags must be chosen from: ${REVIEW_TAGS.join(', ')}.`, 'tags');
  }
  return { rating, text, tags: [...new Set(tags)] };
}

const NOT_ALLOWED = {
  none: 'Ask the owner for permission to review this boarding house first.',
  pending: 'The owner hasn’t answered your review request yet.',
  declined: 'The owner declined your review request for this boarding house.',
  reviewed: 'You already reviewed this boarding house.',
};

router.post('/listings/:id/reviews', requireBoarder, route(async (req, res) => {
  const listingId = id(req.params.id);
  const { rating, text, tags } = readReview(req.body);
  const reviewId = await inTransaction(async (conn) => {
    // Lock the request so the same permission can't be used twice at the same moment.
    const [requests] = await conn.query(
      'SELECT id, status FROM review_requests WHERE listing_id = ? AND boarder_id = ? FOR UPDATE', [listingId, req.account.id]);
    const status = requests[0]?.status ?? 'none';
    if (status !== 'accepted') throw httpError(status === 'reviewed' ? 409 : 403, NOT_ALLOWED[status]);

    const [result] = await conn.query(
      'INSERT INTO reviews (listing_id, boarder_id, rating, body) VALUES (?, ?, ?, ?)', [listingId, req.account.id, rating, text]);
    if (tags.length) {
      await conn.query('INSERT INTO review_tags (review_id, tag) VALUES ?', [tags.map((tag) => [result.insertId, tag])]);
    }
    await conn.query("UPDATE review_requests SET status = 'reviewed' WHERE id = ?", [requests[0].id]);
    return result.insertId;
  });
  const [rows] = await db().query(`${REVIEW_SELECT} WHERE r.id = ?`, [reviewId]);
  res.status(201).json({ review: reviewJson(rows[0], req.account.id) });
}));

router.get('/boarders/me/reviews', requireBoarder, route(async (req, res) => {
  const [rows] = await db().query(`${REVIEW_SELECT} WHERE r.boarder_id = ? ORDER BY r.created_at DESC`, [req.account.id]);
  res.json({ reviews: rows.map((row) => reviewJson(row, req.account.id)) });
}));

router.delete('/reviews/:id', requireBoarder, route(async (req, res) => {
  const reviewId = id(req.params.id, 'Review');
  const [rows] = await db().query('SELECT id, listing_id, boarder_id FROM reviews WHERE id = ?', [reviewId]);
  if (!rows[0]) throw httpError(404, 'Review not found.');
  if (rows[0].boarder_id !== req.account.id) throw httpError(403, 'You can delete only your own reviews.');
  await inTransaction(async (conn) => {
    await conn.query('DELETE FROM reviews WHERE id = ?', [reviewId]); // its tags go with it (ON DELETE CASCADE)
    // The owner's permission still stands, so the student may write a new review.
    await conn.query(
      "UPDATE review_requests SET status = 'accepted' WHERE listing_id = ? AND boarder_id = ? AND status = 'reviewed'",
      [rows[0].listing_id, req.account.id]);
  });
  res.json({ ok: true });
}));

/* ---------- owner ---------- */

router.get('/owners/me/review-requests', requireOwner, route(async (req, res) => {
  const [rows] = await db().query(
    `SELECT q.id, q.listing_id, q.boarder_id, q.status, q.created_at, q.responded_at,
       l.name AS listing_name, b.full_name AS boarder_name
     FROM review_requests q
     JOIN listings l ON l.id = q.listing_id
     JOIN boarders b ON b.id = q.boarder_id
     WHERE l.owner_id = ? AND q.status = 'pending'
     ORDER BY q.created_at ASC`, [req.account.id]);
  res.json({ requests: rows.map(requestJson) });
}));

router.patch('/review-requests/:id', requireOwner, route(async (req, res) => {
  const requestId = id(req.params.id, 'Review request');
  const { status } = req.body;
  if (!['accepted', 'declined'].includes(status)) throw httpError(400, 'Status must be "accepted" or "declined".', 'status');

  const [rows] = await db().query(
    `SELECT q.id, q.status, l.owner_id FROM review_requests q JOIN listings l ON l.id = q.listing_id WHERE q.id = ?`, [requestId]);
  if (!rows[0]) throw httpError(404, 'Review request not found.');
  if (rows[0].owner_id !== req.account.id) throw httpError(403, 'This review request is for another owner’s listing.');
  if (rows[0].status !== 'pending') throw httpError(409, `This request was already ${rows[0].status}.`);

  await db().query('UPDATE review_requests SET status = ?, responded_at = NOW() WHERE id = ? AND status = ?', [status, requestId, 'pending']);
  const [updated] = await db().query(
    `SELECT q.id, q.listing_id, q.boarder_id, q.status, q.created_at, q.responded_at,
       l.name AS listing_name, b.full_name AS boarder_name
     FROM review_requests q JOIN listings l ON l.id = q.listing_id JOIN boarders b ON b.id = q.boarder_id
     WHERE q.id = ?`, [requestId]);
  res.json({ request: requestJson(updated[0]) });
}));

module.exports = router;
