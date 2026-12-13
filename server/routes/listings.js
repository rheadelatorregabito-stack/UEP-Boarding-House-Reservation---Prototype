const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { imageSize } = require('image-size');
const { db } = require('../db');
const { requireOwner, requireApprovedOwner, optionalOwner } = require('../middleware/auth');
const { httpError, route } = require('../utils/http');
const { DOCUMENTS, UPLOAD_DIR } = require('../utils/credentials');

/* Listings, their photos and amenities. Mounted at /api:

   Public
     GET    /api/amenities                         every amenity name, for the post editor
     GET    /api/listings                          the feed: filter, sort, paginate (see readFeedQuery)
     GET    /api/listings/:id                      details with photos and amenities
     GET    /api/listings/:id/photos/:photoId      one photo file
   Owner (Authorization: Bearer <owner token>)
     GET    /api/owners/me/listings                the owner's own listings, published or archived
   Owner with approved credentials, own listings only
     POST   /api/listings                          create
     PUT    /api/listings/:id                      replace the details and amenities
     PATCH  /api/listings/:id/status               { status: 'published' | 'archived' }
     DELETE /api/listings/:id                      delete, with its photo rows and files
     POST   /api/listings/:id/photos               upload photos (multipart field "photos")
     DELETE /api/listings/:id/photos/:photoId      remove one photo
     PATCH  /api/listings/:id/photos/order         { photoIds: [...] }, first = cover photo

   The public sees a listing only while it is 'published' and its owner's credentials are approved. */

const router = express.Router();

const PHOTO_DIR = path.join(UPLOAD_DIR, 'listings'); // server/uploads/listings/<listing id>/<random>.jpg
const MAX_PHOTOS = 10; // per listing
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MIN_PHOTO_SIDE = 200; // pixels
const MAX_PHOTO_SIDE = 10000;
const PHOTO_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

const GENDERS = ['boys', 'girls', 'mixed'];
const ROOM_TYPES = ['shared', 'studio'];
const STATUSES = ['published', 'archived'];

/* ---------- SQL pieces ---------- */

// An owner is approved when both credential documents are approved (the same rule as statusOf()).
const OWNER_APPROVED = `((SELECT COUNT(*) FROM owner_credentials c
  WHERE c.owner_id = l.owner_id AND c.status = 'approved') = ${Object.keys(DOCUMENTS).length})`;
const PUBLIC = `(l.status = 'published' AND ${OWNER_APPROVED})`;

const LISTING_SELECT = `
  SELECT l.*, o.full_name AS owner_name, YEAR(o.created_at) AS owner_since,
    o.avatar_file AS owner_avatar_file, o.avatar_updated_at AS owner_avatar_updated_at,
    o.facebook_url AS owner_facebook, o.instagram_url AS owner_instagram, o.messenger_url AS owner_messenger,
    r.review_count, r.average_rating, ${OWNER_APPROVED} AS owner_approved,
    (SELECT p.id FROM listing_photos p WHERE p.listing_id = l.id ORDER BY p.sort_order, p.id LIMIT 1) AS cover_photo_id,
    (SELECT COUNT(*) FROM listing_photos p WHERE p.listing_id = l.id) AS photo_count,
    (SELECT GROUP_CONCAT(a.name ORDER BY a.id SEPARATOR '\\n')
       FROM listing_amenities la JOIN amenities a ON a.id = la.amenity_id WHERE la.listing_id = l.id) AS amenity_names
  FROM listings l
  JOIN owners o ON o.id = l.owner_id
  LEFT JOIN listing_ratings r ON r.listing_id = l.id`;

// The text a search word is matched against (the same fields the app's search box describes).
const SEARCH_TEXT = `CONCAT_WS(' ', l.name, CONCAT('zone ', l.zone), l.area, o.full_name,
  CASE l.gender WHEN 'boys' THEN 'Boys only' WHEN 'girls' THEN 'Girls only' ELSE 'Boys & Girls' END,
  CASE l.room_type WHEN 'studio' THEN 'Studio' ELSE 'Shared room' END)`;

const SORTS = {
  'price-asc': 'l.price ASC, l.id ASC',
  'price-desc': 'l.price DESC, l.id ASC',
  rating: 'COALESCE(r.average_rating, 0) DESC, COALESCE(r.review_count, 0) DESC, l.id ASC',
  slots: 'l.slots_left DESC, l.id ASC',
  newest: 'l.created_at DESC, l.id DESC',
};

const photoUrl = (listingId, photoId) => `/api/listings/${listingId}/photos/${photoId}`;

/* A database row → the JSON the app gets. `photos` (details only) lists every photo in order. */
function listingJson(row, photos) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    address: row.address,
    area: row.area,
    zone: row.zone,
    gender: row.gender,
    roomType: row.room_type,
    price: row.price,
    totalSlots: row.total_slots,
    slotsLeft: row.slots_left,
    distance: row.distance_label,
    description: row.description,
    status: row.status,
    // Whether the public can see it right now (published and the owner is approved).
    isPublic: row.status === 'published' && Boolean(row.owner_approved),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // The owner's profile picture and social links (from Edit profile), shown on the listing page.
    owner: {
      id: row.owner_id,
      name: row.owner_name,
      since: row.owner_since,
      avatarUrl: row.owner_avatar_file
        ? `/api/owners/${row.owner_id}/avatar?v=${new Date(row.owner_avatar_updated_at || 0).getTime()}` : null,
      facebook: row.owner_facebook || '',
      instagram: row.owner_instagram || '',
      messenger: row.owner_messenger || '',
    },
    rating: row.average_rating === null || row.average_rating === undefined ? null : Number(row.average_rating),
    reviewCount: Number(row.review_count || 0),
    amenities: row.amenity_names ? row.amenity_names.split('\n') : [],
    coverPhoto: row.cover_photo_id ? photoUrl(row.id, row.cover_photo_id) : null,
    photoCount: Number(row.photo_count || 0),
    ...(photos && { photos }),
  };
}

async function photosOf(listingId, conn = db()) {
  const [rows] = await conn.query(
    'SELECT id, width, height FROM listing_photos WHERE listing_id = ? ORDER BY sort_order, id', [listingId]);
  return rows.map((p) => ({ id: p.id, url: photoUrl(listingId, p.id), width: p.width, height: p.height }));
}

async function findListing(id) {
  const [rows] = await db().query(`${LISTING_SELECT} WHERE l.id = ?`, [id]);
  return rows[0] || null;
}

const listingId = (value) => {
  if (!/^\d{1,9}$/.test(String(value))) throw httpError(404, 'Listing not found.');
  return Number(value);
};

/* The listing `:id` if it belongs to the logged-in owner (404 if missing, 403 if another owner's). */
async function ownListing(req) {
  const id = listingId(req.params.id);
  const [rows] = await db().query('SELECT id, owner_id FROM listings WHERE id = ?', [id]);
  if (!rows[0]) throw httpError(404, 'Listing not found.');
  if (rows[0].owner_id !== req.account.id) throw httpError(403, 'This listing belongs to another owner.');
  return id;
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

/* ---------- reading the request ---------- */

const int = (value) => (value === '' || value === null || value === undefined ? NaN : Number(value));

/* Validate a create/update body and return clean column values. Throws 400 with `field`. */
async function readListingBody(body = {}) {
  const text = (key) => String(body[key] ?? '').trim();
  const name = text('name');
  const address = text('address');
  const area = text('area') || address.split(',')[0].trim();
  const distance = text('distance');
  const description = text('description');
  const zone = int(body.zone);
  const price = int(body.price);
  const totalSlots = int(body.totalSlots);
  const slotsLeft = int(body.slotsLeft);

  if (name.length < 2 || name.length > 150) throw httpError(400, 'Enter the boarding house name (2 to 150 characters).', 'name');
  if (address.length < 5 || address.length > 255) throw httpError(400, 'Enter the address (5 to 255 characters).', 'address');
  if (area.length > 120) throw httpError(400, 'The first part of the address (the barangay) is too long.', 'address');
  if (![1, 2, 3].includes(zone)) throw httpError(400, 'Choose zone 1, 2 or 3.', 'zone');
  if (!GENDERS.includes(body.gender)) throw httpError(400, 'Choose who may stay: boys, girls or both.', 'gender');
  if (!ROOM_TYPES.includes(body.roomType)) throw httpError(400, 'Choose a room type: shared or studio.', 'roomType');
  if (!Number.isInteger(price) || price < 300 || price > 50000) throw httpError(400, 'Enter a price between ₱300 and ₱50,000.', 'price');
  if (!Number.isInteger(totalSlots) || totalSlots < 1 || totalSlots > 500) throw httpError(400, 'Total slots must be between 1 and 500.', 'totalSlots');
  if (!Number.isInteger(slotsLeft) || slotsLeft < 0 || slotsLeft > totalSlots) throw httpError(400, 'Available slots must be between 0 and the total slots.', 'slotsLeft');
  if (distance.length > 60) throw httpError(400, 'Keep the distance short, like "400 m from UEP".', 'distance');
  if (description.length < 20 || description.length > 2000) throw httpError(400, 'Describe the place in 20 to 2,000 characters.', 'description');

  const names = body.amenities === undefined ? [] : body.amenities;
  if (!Array.isArray(names) || names.length > 30 || names.some((a) => typeof a !== 'string')) {
    throw httpError(400, 'Amenities must be a list of names.', 'amenities');
  }
  const unique = [...new Set(names.map((a) => a.trim()).filter(Boolean))];
  let amenityIds = [];
  if (unique.length) {
    const [rows] = await db().query('SELECT id, name FROM amenities WHERE name IN (?)', [unique]);
    const known = new Set(rows.map((r) => r.name.toLowerCase()));
    const unknown = unique.filter((a) => !known.has(a.toLowerCase()));
    if (unknown.length) throw httpError(400, `Unknown amenity: ${unknown.join(', ')}.`, 'amenities');
    amenityIds = rows.map((r) => r.id);
  }

  return {
    columns: {
      name, address, area, zone, gender: body.gender, room_type: body.roomType, price,
      total_slots: totalSlots, slots_left: slotsLeft, distance_label: distance || null, description,
    },
    amenityIds,
  };
}

async function saveAmenities(conn, id, amenityIds) {
  await conn.query('DELETE FROM listing_amenities WHERE listing_id = ?', [id]);
  if (amenityIds.length) {
    await conn.query('INSERT INTO listing_amenities (listing_id, amenity_id) VALUES ?', [amenityIds.map((a) => [id, a])]);
  }
}

/* Feed query string → SQL. All parameters are optional:
   q          words; a number of 100 or more ("2000", "₱2,500") means "at most that price",
              any other word must appear in the name, zone, area, owner, gender or room type
   gender     boys | girls | mixed
   roomType   studio | notStudio (= shared)
   minPrice, maxPrice   pesos per month
   zones      comma-separated, e.g. 1,3
   sort       price-asc (default) | price-desc | rating | slots | newest
   page       1, 2, ...      limit   listings per page, 1–100 (default 12) */
function readFeedQuery(query) {
  const where = [PUBLIC];
  const params = [];

  const words = String(query.q || '').slice(0, 100).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  for (const word of words) {
    const digits = word.replace(/[₱,]/g, '');
    if (/^\d+$/.test(digits) && Number(digits) >= 100) {
      where.push('l.price <= ?');
      params.push(Number(digits));
    } else {
      where.push(`${SEARCH_TEXT} LIKE ?`);
      params.push(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
    }
  }
  if (GENDERS.includes(query.gender)) { where.push('l.gender = ?'); params.push(query.gender); }
  if (query.roomType === 'studio') where.push("l.room_type = 'studio'");
  if (query.roomType === 'notStudio' || query.roomType === 'shared') where.push("l.room_type = 'shared'");
  const minPrice = int(query.minPrice);
  const maxPrice = int(query.maxPrice);
  if (Number.isFinite(minPrice)) { where.push('l.price >= ?'); params.push(minPrice); }
  if (Number.isFinite(maxPrice)) { where.push('l.price <= ?'); params.push(maxPrice); }
  const zones = String(query.zones || '').split(',').map(Number).filter((z) => [1, 2, 3].includes(z));
  if (zones.length) { where.push('l.zone IN (?)'); params.push(zones); }

  const limit = Math.min(Math.max(int(query.limit) || 12, 1), 100);
  const page = Math.max(int(query.page) || 1, 1);
  const sort = SORTS[query.sort] ? query.sort : 'price-asc';
  return { where: where.join(' AND '), params, limit, page, sort };
}

/* ---------- public routes ---------- */

router.get('/amenities', route(async (req, res) => {
  const [rows] = await db().query('SELECT name FROM amenities ORDER BY id');
  res.json({ amenities: rows.map((r) => r.name) });
}));

router.get('/listings', route(async (req, res) => {
  const { where, params, limit, page, sort } = readFeedQuery(req.query);
  const [[{ total }]] = await db().query(
    `SELECT COUNT(*) AS total FROM listings l JOIN owners o ON o.id = l.owner_id WHERE ${where}`, params);
  const [rows] = await db().query(
    `${LISTING_SELECT} WHERE ${where} ORDER BY ${SORTS[sort]} LIMIT ? OFFSET ?`,
    [...params, limit, (page - 1) * limit]);
  // How many public listings each zone has (for the zone filter), whatever the other filters are.
  const [zoneRows] = await db().query(`SELECT l.zone, COUNT(*) AS n FROM listings l WHERE ${PUBLIC} GROUP BY l.zone`);
  res.json({
    listings: rows.map((row) => listingJson(row)),
    total,
    page,
    limit,
    pages: Math.max(Math.ceil(total / limit), 1),
    sort,
    zoneCounts: Object.fromEntries(zoneRows.map((z) => [z.zone, z.n])),
  });
}));

// Details. The owner (with their token) may also open their own archived or not-yet-public listings.
router.get('/listings/:id', optionalOwner, route(async (req, res) => {
  const row = await findListing(listingId(req.params.id));
  const isPublic = row && row.status === 'published' && row.owner_approved;
  const isOwn = row && req.account && row.owner_id === req.account.id;
  if (!isPublic && !isOwn) throw httpError(404, 'This listing isn’t available. It may have been removed or archived.');
  res.json({ listing: listingJson(row, await photosOf(row.id)) });
}));

// Photo files are served by id under random file names (images can't send a login token).
router.get('/listings/:id/photos/:photoId', route(async (req, res) => {
  const id = listingId(req.params.id);
  if (!/^\d{1,9}$/.test(req.params.photoId)) throw httpError(404, 'Photo not found.');
  const [rows] = await db().query(
    'SELECT file_name, mime_type FROM listing_photos WHERE id = ? AND listing_id = ?', [req.params.photoId, id]);
  if (!rows[0]) throw httpError(404, 'Photo not found.');
  res.set('Cache-Control', 'public, max-age=86400');
  res.type(rows[0].mime_type).sendFile(path.join(PHOTO_DIR, String(id), rows[0].file_name), (error) => {
    if (error && !res.headersSent) res.status(404).json({ error: 'The photo file is missing.' });
  });
}));

/* ---------- owner routes ---------- */

router.get('/owners/me/listings', requireOwner, route(async (req, res) => {
  const [rows] = await db().query(`${LISTING_SELECT} WHERE l.owner_id = ? ORDER BY l.created_at DESC, l.id DESC`, [req.account.id]);
  res.json({ listings: rows.map((row) => listingJson(row)) });
}));

/* The numbers on the owner's profile. boarders = students with an approved reservation; rating = the
   average of every review of the owner's listings (null when there are none). */
router.get('/owners/me/stats', requireOwner, route(async (req, res) => {
  const one = async (sql) => (await db().query(sql, [req.account.id]))[0][0];
  const listings = await one('SELECT COUNT(*) AS total, COALESCE(SUM(slots_left), 0) AS slots_left FROM listings WHERE owner_id = ?');
  const reservations = await one(
    `SELECT COUNT(DISTINCT IF(r.status = 'approved', r.boarder_id, NULL)) AS boarders,
       COALESCE(SUM(r.status = 'pending'), 0) AS pending
     FROM reservations r JOIN listings l ON l.id = r.listing_id WHERE l.owner_id = ?`);
  const reviews = await one(
    `SELECT COUNT(*) AS total, ROUND(AVG(r.rating), 1) AS average
     FROM reviews r JOIN listings l ON l.id = r.listing_id WHERE l.owner_id = ?`);
  res.json({
    stats: {
      listings: Number(listings.total),
      slotsLeft: Number(listings.slots_left),
      boarders: Number(reservations.boarders),
      pendingReservations: Number(reservations.pending),
      reviewCount: Number(reviews.total),
      rating: reviews.average === null ? null : Number(reviews.average),
    },
  });
}));

const ownerWrite = [requireOwner, requireApprovedOwner];

router.post('/listings', ...ownerWrite, route(async (req, res) => {
  const { columns, amenityIds } = await readListingBody(req.body);
  const id = await inTransaction(async (conn) => {
    const [result] = await conn.query('INSERT INTO listings SET ?', [{ ...columns, owner_id: req.account.id, status: 'published' }]);
    await saveAmenities(conn, result.insertId, amenityIds);
    return result.insertId;
  });
  res.status(201).json({ listing: listingJson(await findListing(id), []) });
}));

router.put('/listings/:id', ...ownerWrite, route(async (req, res) => {
  const id = await ownListing(req);
  const { columns, amenityIds } = await readListingBody(req.body);
  await inTransaction(async (conn) => {
    await conn.query('UPDATE listings SET ? WHERE id = ?', [columns, id]);
    await saveAmenities(conn, id, amenityIds);
  });
  res.json({ listing: listingJson(await findListing(id), await photosOf(id)) });
}));

router.patch('/listings/:id/status', ...ownerWrite, route(async (req, res) => {
  const id = await ownListing(req);
  if (!STATUSES.includes(req.body.status)) throw httpError(400, 'Status must be "published" or "archived".', 'status');
  await db().query('UPDATE listings SET status = ? WHERE id = ?', [req.body.status, id]);
  res.json({ listing: listingJson(await findListing(id)) });
}));

router.delete('/listings/:id', ...ownerWrite, route(async (req, res) => {
  const id = await ownListing(req);
  // Photo rows, amenities and reviews go with the listing (ON DELETE CASCADE); then the files.
  await db().query('DELETE FROM listings WHERE id = ?', [id]);
  await fs.rm(path.join(PHOTO_DIR, String(id)), { recursive: true, force: true });
  res.json({ ok: true });
}));

/* ---------- photos ---------- */

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_PHOTOS, fields: 0 },
  fileFilter: (req, file, cb) => {
    if (file.fieldname !== 'photos') cb(httpError(400, 'Send the pictures in the "photos" field.'));
    else if (!Object.values(PHOTO_TYPES).includes(file.mimetype)) cb(httpError(400, `${file.originalname} is not a JPG, PNG or WebP picture.`));
    else cb(null, true);
  },
});

const PHOTO_UPLOAD_ERRORS = {
  LIMIT_FILE_SIZE: `Each photo must be smaller than ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`,
  LIMIT_FILE_COUNT: `You can upload up to ${MAX_PHOTOS} photos.`,
  LIMIT_UNEXPECTED_FILE: 'Send the pictures in the "photos" field.',
  LIMIT_FIELD_COUNT: 'Send only photos.',
};

// multer's own errors, worded for listing photos.
const receivePhotos = (req, res, next) => upload.array('photos', MAX_PHOTOS)(req, res, (error) => {
  if (error instanceof multer.MulterError) next(httpError(400, PHOTO_UPLOAD_ERRORS[error.code] || 'The upload could not be read.'));
  else next(error);
});

/* Check the real bytes of the file (not the name or the browser's claim). */
function detectPhotoType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function checkPhoto(file) {
  const ext = detectPhotoType(file.buffer);
  if (!ext) throw httpError(400, `${file.originalname} is not a JPG, PNG or WebP picture.`);
  let size;
  try {
    size = imageSize(file.buffer);
  } catch {
    throw httpError(400, `${file.originalname} could not be read as a picture.`);
  }
  if (Math.min(size.width, size.height) < MIN_PHOTO_SIDE) {
    throw httpError(400, `${file.originalname} is too small. Use pictures at least ${MIN_PHOTO_SIDE} pixels wide and tall.`);
  }
  if (Math.max(size.width, size.height) > MAX_PHOTO_SIDE) throw httpError(400, `${file.originalname} is too large in pixels.`);
  return { buffer: file.buffer, ext, width: size.width, height: size.height };
}

router.post('/listings/:id/photos', ...ownerWrite, receivePhotos, route(async (req, res) => {
  const id = await ownListing(req);
  const files = req.files || [];
  if (!files.length) throw httpError(400, 'Choose at least one photo.');
  const photos = files.map(checkPhoto);
  const dir = path.join(PHOTO_DIR, String(id));
  await fs.mkdir(dir, { recursive: true });

  const written = [];
  try {
    await inTransaction(async (conn) => {
      await conn.query('SELECT id FROM listings WHERE id = ? FOR UPDATE', [id]); // one upload at a time per listing
      const [[{ count, last }]] = await conn.query(
        'SELECT COUNT(*) AS count, COALESCE(MAX(sort_order), -1) AS last FROM listing_photos WHERE listing_id = ?', [id]);
      if (count + photos.length > MAX_PHOTOS) {
        throw httpError(400, `A listing can have up to ${MAX_PHOTOS} photos. It has ${count}, so you can add ${MAX_PHOTOS - count} more.`);
      }
      for (const [i, photo] of photos.entries()) {
        const fileName = `${crypto.randomBytes(16).toString('hex')}.${photo.ext}`; // never the uploaded name
        await fs.writeFile(path.join(dir, fileName), photo.buffer, { flag: 'wx' });
        written.push(fileName);
        await conn.query(
          `INSERT INTO listing_photos (listing_id, file_name, mime_type, file_size, width, height, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, fileName, PHOTO_TYPES[photo.ext], photo.buffer.length, photo.width, photo.height, last + 1 + i]);
      }
    });
  } catch (error) {
    await Promise.all(written.map((f) => fs.rm(path.join(dir, f), { force: true })));
    throw error;
  }
  res.status(201).json({ photos: await photosOf(id) });
}));

router.delete('/listings/:id/photos/:photoId', ...ownerWrite, route(async (req, res) => {
  const id = await ownListing(req);
  const [rows] = await db().query(
    'SELECT id, file_name FROM listing_photos WHERE id = ? AND listing_id = ?', [req.params.photoId, id]);
  if (!rows[0]) throw httpError(404, 'Photo not found.');
  await inTransaction(async (conn) => {
    await conn.query('DELETE FROM listing_photos WHERE id = ?', [rows[0].id]);
    // Close the gap so the order stays 0, 1, 2, ...
    const [rest] = await conn.query('SELECT id FROM listing_photos WHERE listing_id = ? ORDER BY sort_order, id', [id]);
    for (const [i, p] of rest.entries()) await conn.query('UPDATE listing_photos SET sort_order = ? WHERE id = ?', [i, p.id]);
  });
  await fs.rm(path.join(PHOTO_DIR, String(id), rows[0].file_name), { force: true });
  res.json({ photos: await photosOf(id) });
}));

router.patch('/listings/:id/photos/order', ...ownerWrite, route(async (req, res) => {
  const id = await ownListing(req);
  const order = req.body.photoIds;
  const current = (await photosOf(id)).map((p) => p.id);
  const sameSet = Array.isArray(order) && order.length === current.length
    && new Set(order).size === order.length && order.every((p) => current.includes(Number(p)));
  if (!sameSet) throw httpError(400, 'Send every photo id of this listing once, in the new order.', 'photoIds');
  await inTransaction(async (conn) => {
    for (const [i, photoId] of order.entries()) {
      await conn.query('UPDATE listing_photos SET sort_order = ? WHERE id = ? AND listing_id = ?', [i, Number(photoId), id]);
    }
  });
  res.json({ photos: await photosOf(id) });
}));

module.exports = router;
