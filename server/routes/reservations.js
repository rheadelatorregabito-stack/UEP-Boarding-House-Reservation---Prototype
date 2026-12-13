const express = require('express');
const { db } = require('../db');
const { requireBoarder, requireOwner } = require('../middleware/auth');
const { DOCUMENTS } = require('../utils/credentials');
const { httpError, route } = require('../utils/http');

/* Reservations. Mounted at /api:

   Student (Authorization: Bearer <student token>)
     POST   /api/listings/:id/reservations   { moveInDate, note? } ask to reserve one slot
     GET    /api/boarders/me/reservations    the student's reservations, newest first
     POST   /api/reservations/:id/cancel     cancel a pending or approved reservation
   Owner (Authorization: Bearer <owner token>)
     GET    /api/owners/me/reservations      pending and approved reservations for the owner's listings
     PATCH  /api/reservations/:id            { status: 'approved' | 'declined' }

   Status: pending → approved | declined (by the owner); pending or approved → cancelled (by the student).
   Approving takes one slot (listings.slots_left) and cancelling an approved reservation gives it back.
   Every change runs in a transaction that locks the listing row first, so two requests made at the same
   moment can't take the same slot. */

const router = express.Router();

const MAX_NOTE = 300;

// The same visibility rule as the feed (routes/listings.js): published, and the owner is approved.
const OWNER_APPROVED = `((SELECT COUNT(*) FROM owner_credentials c
  WHERE c.owner_id = l.owner_id AND c.status = 'approved') = ${Object.keys(DOCUMENTS).length})`;

const id = (value, what = 'Listing') => {
  if (!/^\d{1,9}$/.test(String(value))) throw httpError(404, `${what} not found.`);
  return Number(value);
};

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

// DATE_FORMAT keeps the move-in date as typed (a DATE read as a JS Date would shift with the time zone).
const SELECT = `
  SELECT r.id, r.listing_id, r.boarder_id, r.status, DATE_FORMAT(r.move_in_date, '%Y-%m-%d') AS move_in_date,
    r.note, r.created_at, r.responded_at, l.name AS listing_name, b.full_name AS boarder_name,
    b.contact_number AS boarder_contact
  FROM reservations r
  JOIN listings l ON l.id = r.listing_id
  JOIN boarders b ON b.id = r.boarder_id`;

const reservationJson = (row) => ({
  id: row.id,
  listingId: row.listing_id,
  listing: { id: row.listing_id, name: row.listing_name },
  boarder: { id: row.boarder_id, name: row.boarder_name, contactNumber: row.boarder_contact },
  status: row.status,
  moveInDate: row.move_in_date,
  note: row.note || '',
  createdAt: row.created_at,
  respondedAt: row.responded_at,
});

async function reservationById(reservationId) {
  const [rows] = await db().query(`${SELECT} WHERE r.id = ?`, [reservationId]);
  return reservationJson(rows[0]);
}

/* The move-in date (today or later, within a year) and the optional note. Throws 400 with `field`. */
function readReservation(body = {}) {
  const moveInDate = String(body.moveInDate ?? '');
  const note = String(body.note ?? '').trim();
  const time = /^\d{4}-\d{2}-\d{2}$/.test(moveInDate) ? Date.parse(`${moveInDate}T00:00:00Z`) : NaN;
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== moveInDate) {
    throw httpError(400, 'Choose your move-in date.', 'moveInDate');
  }
  // One day of slack, because the student's date can be ahead of or behind the server's.
  const days = (time - Date.now()) / 86400000;
  if (days < -2 || days > 366) throw httpError(400, 'Choose a move-in date from today up to a year ahead.', 'moveInDate');
  if (note.length > MAX_NOTE) throw httpError(400, `Keep the note under ${MAX_NOTE} characters.`, 'note');
  return { moveInDate, note: note || null };
}

/* ---------- student ---------- */

router.post('/listings/:id/reservations', requireBoarder, route(async (req, res) => {
  const listingId = id(req.params.id);
  const { moveInDate, note } = readReservation(req.body);
  const reservationId = await inTransaction(async (conn) => {
    const [listings] = await conn.query(
      `SELECT l.slots_left, (l.status = 'published' AND ${OWNER_APPROVED}) AS is_public
       FROM listings l WHERE l.id = ? FOR UPDATE`, [listingId]);
    if (!listings[0] || !listings[0].is_public) {
      throw httpError(404, 'This listing isn’t available. It may have been removed or archived.');
    }
    const [active] = await conn.query(
      "SELECT id FROM reservations WHERE listing_id = ? AND boarder_id = ? AND status IN ('pending', 'approved') FOR UPDATE",
      [listingId, req.account.id]);
    if (active.length) throw httpError(409, 'You already have a reservation for this boarding house.');
    if (listings[0].slots_left < 1) throw httpError(409, 'This boarding house is fully booked.');
    const [result] = await conn.query(
      'INSERT INTO reservations (listing_id, boarder_id, move_in_date, note) VALUES (?, ?, ?, ?)',
      [listingId, req.account.id, moveInDate, note]);
    return result.insertId;
  });
  res.status(201).json({ reservation: await reservationById(reservationId) });
}));

router.get('/boarders/me/reservations', requireBoarder, route(async (req, res) => {
  const [rows] = await db().query(`${SELECT} WHERE r.boarder_id = ? ORDER BY r.created_at DESC, r.id DESC`, [req.account.id]);
  res.json({ reservations: rows.map(reservationJson) });
}));

/* Lock the reservation's listing, then the reservation (always in this order, to avoid deadlocks). */
async function lockReservation(conn, reservationId) {
  const [found] = await conn.query('SELECT listing_id FROM reservations WHERE id = ?', [reservationId]);
  if (!found[0]) throw httpError(404, 'Reservation not found.');
  const [listings] = await conn.query(
    'SELECT id, owner_id, slots_left, total_slots FROM listings WHERE id = ? FOR UPDATE', [found[0].listing_id]);
  const [reservations] = await conn.query(
    'SELECT id, boarder_id, status FROM reservations WHERE id = ? FOR UPDATE', [reservationId]);
  if (!listings[0] || !reservations[0]) throw httpError(404, 'Reservation not found.');
  return { listing: listings[0], reservation: reservations[0] };
}

router.post('/reservations/:id/cancel', requireBoarder, route(async (req, res) => {
  const reservationId = id(req.params.id, 'Reservation');
  await inTransaction(async (conn) => {
    const { listing, reservation } = await lockReservation(conn, reservationId);
    if (reservation.boarder_id !== req.account.id) throw httpError(403, 'You can cancel only your own reservations.');
    if (!['pending', 'approved'].includes(reservation.status)) {
      throw httpError(409, `This reservation was already ${reservation.status}.`);
    }
    if (reservation.status === 'approved') {
      // Never above total_slots: the owner may have edited the slot numbers since approving.
      await conn.query('UPDATE listings SET slots_left = LEAST(slots_left + 1, total_slots) WHERE id = ?', [listing.id]);
    }
    await conn.query("UPDATE reservations SET status = 'cancelled' WHERE id = ?", [reservationId]);
  });
  res.json({ reservation: await reservationById(reservationId) });
}));

/* ---------- owner ---------- */

router.get('/owners/me/reservations', requireOwner, route(async (req, res) => {
  const [rows] = await db().query(
    `${SELECT} WHERE l.owner_id = ? AND r.status IN ('pending', 'approved') ORDER BY r.created_at ASC, r.id ASC`,
    [req.account.id]);
  res.json({ reservations: rows.map(reservationJson) });
}));

router.patch('/reservations/:id', requireOwner, route(async (req, res) => {
  const reservationId = id(req.params.id, 'Reservation');
  const { status } = req.body;
  if (!['approved', 'declined'].includes(status)) throw httpError(400, 'Status must be "approved" or "declined".', 'status');

  await inTransaction(async (conn) => {
    const { listing, reservation } = await lockReservation(conn, reservationId);
    if (listing.owner_id !== req.account.id) throw httpError(403, 'This reservation is for another owner’s listing.');
    if (reservation.status !== 'pending') throw httpError(409, `This reservation was already ${reservation.status}.`);
    if (status === 'approved') {
      if (listing.slots_left < 1) throw httpError(409, 'This boarding house is full. Decline the request or add a slot first.');
      await conn.query('UPDATE listings SET slots_left = slots_left - 1 WHERE id = ?', [listing.id]);
    }
    await conn.query('UPDATE reservations SET status = ?, responded_at = NOW() WHERE id = ?', [status, reservationId]);
  });
  res.json({ reservation: await reservationById(reservationId) });
}));

module.exports = router;
