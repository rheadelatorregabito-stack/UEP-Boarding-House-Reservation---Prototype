const express = require('express');
const { db } = require('../db');
const { bearerToken, requireBoarder } = require('../middleware/auth');
const { autoRepliesFor } = require('../utils/autoReply');
const { DOCUMENTS, credentialsStatus } = require('../utils/credentials');
const { httpError, route } = require('../utils/http');

/* Messages between students and owners. Mounted at /api. A conversation is one student and one listing.

   Student (Authorization: Bearer <student token>)
     POST /api/conversations                      { listingId } open the chat about a listing (or return it)
   Student or owner, only their own conversations
     GET  /api/conversations                      inbox: last message and unreadCount of each
     GET  /api/messages/unread-count              { unreadCount } over all of them (the Messages badge)
     GET  /api/conversations/:id/messages?after=  messages (oldest first), only those with id > after;
                                                  marks what the other side sent as read
     POST /api/conversations/:id/messages         { body, topic? } send; a student may get auto-replies

   Only owners with approved credentials may send. Auto-replies (sender_role 'bot') are written here from
   the listing's data; owners see them as incoming messages. */

const router = express.Router();

const MAX_BODY = 1000;

const OWNER_APPROVED = `((SELECT COUNT(*) FROM owner_credentials c
  WHERE c.owner_id = l.owner_id AND c.status = 'approved') = ${Object.keys(DOCUMENTS).length})`;

const id = (value, what) => {
  if (!/^\d{1,9}$/.test(String(value))) throw httpError(404, `${what} not found.`);
  return Number(value);
};

/* A student or an owner: sets req.role ('boarder' | 'owner') and req.account. */
const requireMember = route(async (req, res, next) => {
  const token = bearerToken(req);
  if (/^[a-f0-9]{64}$/.test(token)) {
    for (const role of ['boarder', 'owner']) {
      const [rows] = await db().query(
        `SELECT a.* FROM ${role}_sessions s JOIN ${role}s a ON a.id = s.${role}_id
         WHERE s.token = ? AND s.expires_at > NOW()`, [token]);
      if (rows[0]) {
        req.role = role;
        req.account = rows[0];
        next();
        return;
      }
    }
  }
  throw httpError(401, 'Your session has expired. Please log in again.');
});

// Which sender roles are "incoming" for each side (and so count as unread).
const INCOMING = { boarder: ['owner'], owner: ['boarder', 'bot'] };

const messageJson = (row) => ({
  id: row.id,
  conversationId: row.conversation_id,
  senderRole: row.sender_role,
  senderId: row.sender_id,
  body: row.body,
  createdAt: row.created_at,
  isRead: Boolean(row.is_read),
});

/* The signed-in account's conversations (or just one of them). Owners don't see a chat nobody has written in. */
async function conversationsFor(req, conversationId) {
  const other = req.role === 'boarder' ? 'owner' : 'boarder';
  const [rows] = await db().query(
    `SELECT c.id, c.listing_id, c.created_at, l.name AS listing_name,
       o.id AS other_id, o.full_name AS other_name, o.avatar_file, o.avatar_updated_at,
       m.id AS last_id, m.sender_role AS last_role, m.body AS last_body, m.created_at AS last_at,
       (SELECT COUNT(*) FROM messages u WHERE u.conversation_id = c.id AND u.is_read = 0
          AND u.sender_role IN (?)) AS unread_count
     FROM conversations c
     JOIN ${other}s o ON o.id = c.${other}_id
     LEFT JOIN listings l ON l.id = c.listing_id
     LEFT JOIN messages m ON m.id = (SELECT MAX(x.id) FROM messages x WHERE x.conversation_id = c.id)
     WHERE c.${req.role}_id = ? ${conversationId ? 'AND c.id = ?' : ''}
       ${req.role === 'owner' ? 'AND m.id IS NOT NULL' : ''}
     ORDER BY COALESCE(m.created_at, c.created_at) DESC, m.id DESC, c.id DESC`,
    [INCOMING[req.role], req.account.id, ...(conversationId ? [conversationId] : [])]);

  return rows.map((row) => ({
    id: row.id,
    listing: row.listing_id ? { id: row.listing_id, name: row.listing_name } : null,
    with: {
      role: other,
      id: row.other_id,
      name: row.other_name,
      avatarUrl: row.avatar_file
        ? `/api/${other}s/${row.other_id}/avatar?v=${new Date(row.avatar_updated_at || 0).getTime()}` : null,
    },
    lastMessage: row.last_id
      ? { id: row.last_id, senderRole: row.last_role, body: row.last_body, createdAt: row.last_at } : null,
    unread_count: Number(row.unread_count),
    createdAt: row.created_at,
  }));
}

/* The conversation `:id` if the signed-in account is in it (404 otherwise, so ids can't be probed). */
async function ownConversation(req) {
  const conversationId = id(req.params.id, 'Conversation');
  const [rows] = await db().query(
    `SELECT id, listing_id FROM conversations WHERE id = ? AND ${req.role}_id = ?`, [conversationId, req.account.id]);
  if (!rows[0]) throw httpError(404, 'Conversation not found.');
  return rows[0];
}

/* The listing data the auto-reply answers from, or null when the listing is gone or hidden. */
async function replyListing(listingId) {
  if (!listingId) return null;
  const [rows] = await db().query(
    `SELECT l.name, o.full_name AS owner, l.price, l.gender, l.room_type AS roomType, l.slots_left AS slotsLeft,
       l.total_slots AS totalSlots, l.zone, l.area, l.distance_label AS distance,
       (SELECT GROUP_CONCAT(a.name ORDER BY a.id SEPARATOR '\\n')
          FROM listing_amenities la JOIN amenities a ON a.id = la.amenity_id WHERE la.listing_id = l.id) AS amenity_names
     FROM listings l JOIN owners o ON o.id = l.owner_id
     WHERE l.id = ? AND l.status = 'published' AND ${OWNER_APPROVED}`, [listingId]);
  return rows[0] ? { ...rows[0], amenities: rows[0].amenity_names ? rows[0].amenity_names.split('\n') : [] } : null;
}

router.post('/conversations', requireBoarder, route(async (req, res) => {
  const listingId = id(req.body.listingId, 'Listing');
  const find = async () => (await db().query(
    'SELECT id FROM conversations WHERE boarder_id = ? AND listing_id = ?', [req.account.id, listingId]))[0][0];

  let existing = await find();
  let created = false;
  if (!existing) {
    const [rows] = await db().query(
      `SELECT l.owner_id FROM listings l WHERE l.id = ? AND l.status = 'published' AND ${OWNER_APPROVED}`, [listingId]);
    if (!rows[0]) throw httpError(404, 'This listing isn’t available. It may have been removed or archived.');
    // IGNORE: two taps at the same moment still make one conversation (unique student + listing).
    const [result] = await db().query(
      'INSERT IGNORE INTO conversations (boarder_id, owner_id, listing_id) VALUES (?, ?, ?)',
      [req.account.id, rows[0].owner_id, listingId]);
    created = result.affectedRows === 1;
    existing = await find();
  }
  req.role = 'boarder';
  const [conversation] = await conversationsFor(req, existing.id);
  res.status(created ? 201 : 200).json({ conversation });
}));

router.get('/conversations', requireMember, route(async (req, res) => {
  res.json({ conversations: await conversationsFor(req) });
}));

router.get('/messages/unread-count', requireMember, route(async (req, res) => {
  const [[{ unreadCount }]] = await db().query(
    `SELECT COUNT(*) AS unreadCount FROM messages m JOIN conversations c ON c.id = m.conversation_id
     WHERE c.${req.role}_id = ? AND m.is_read = 0 AND m.sender_role IN (?)`,
    [req.account.id, INCOMING[req.role]]);
  res.json({ unreadCount: Number(unreadCount) });
}));

router.get('/conversations/:id/messages', requireMember, route(async (req, res) => {
  const conversation = await ownConversation(req);
  const after = /^\d{1,12}$/.test(String(req.query.after ?? '')) ? Number(req.query.after) : 0;
  const [rows] = await db().query(
    'SELECT * FROM messages WHERE conversation_id = ? AND id > ? ORDER BY id', [conversation.id, after]);
  // Everything up to the newest message the reader now has is read; one saved after the SELECT stays unread.
  const newest = rows.length ? rows[rows.length - 1].id : after;
  await db().query(
    'UPDATE messages SET is_read = 1, read_at = NOW() WHERE conversation_id = ? AND id <= ? AND is_read = 0 AND sender_role IN (?)',
    [conversation.id, newest, INCOMING[req.role]]);
  rows.forEach((row) => { if (INCOMING[req.role].includes(row.sender_role)) row.is_read = 1; });
  res.json({ messages: rows.map(messageJson) });
}));

router.post('/conversations/:id/messages', requireMember, route(async (req, res) => {
  const conversation = await ownConversation(req);
  if (req.role === 'owner' && await credentialsStatus(req.account.id) !== 'approved') {
    throw httpError(403, 'Your credentials must be approved by the admin before you can send messages.');
  }
  const body = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!body) throw httpError(400, 'Type a message first.', 'body');
  if (body.length > MAX_BODY) throw httpError(400, `Keep messages under ${MAX_BODY} characters.`, 'body');

  const replies = req.role === 'boarder'
    ? autoRepliesFor({ text: body, topic: req.body.topic }, await replyListing(conversation.listing_id))
    : [];

  const conn = await db().getConnection();
  const ids = [];
  try {
    await conn.beginTransaction();
    // One writer per conversation at a time, so ids become visible in order and ?after= never skips one.
    await conn.query('SELECT id FROM conversations WHERE id = ? FOR UPDATE', [conversation.id]);
    const insert = async (role, senderId, text) => {
      const [result] = await conn.query(
        'INSERT INTO messages (conversation_id, sender_role, sender_id, body) VALUES (?, ?, ?, ?)',
        [conversation.id, role, senderId, text]);
      ids.push(result.insertId);
    };
    await insert(req.role, req.account.id, body);
    for (const reply of replies) await insert('bot', null, reply);
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
  const [rows] = await db().query('SELECT * FROM messages WHERE id IN (?) ORDER BY id', [ids]);
  res.status(201).json({ messages: rows.map(messageJson) });
}));

module.exports = router;
