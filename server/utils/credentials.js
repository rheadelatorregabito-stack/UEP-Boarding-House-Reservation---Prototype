const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { imageSize } = require('image-size');
const { db } = require('../db');
const { httpError } = require('./http');

// Credential photos are saved in server/uploads/<owner id>/ (private: not served as a public folder).
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');

/* The only two documents the server accepts. The upload field name is what the app sends;
   the aspect range (width / height) matches the camera frame for that document:
   ID cards are landscape (85.6 × 54 mm ≈ 1.59), business permits are portrait A4 (≈ 0.71). */
const DOCUMENTS = {
  validId: { type: 'valid_id', label: 'Valid ID', minAspect: 1.3, maxAspect: 1.9 },
  businessPermit: { type: 'business_permit', label: 'Business Permit', minAspect: 0.55, maxAspect: 0.9 },
};

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per photo
const MIN_SHORT_SIDE = 300; // pixels; anything smaller is too small to read
const ALLOWED_TYPES = { jpg: 'image/jpeg', png: 'image/png' };

class CredentialError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

/* Check the real file contents, not just what the browser claims the file is. */
function detectImageType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  return null;
}

/* Validate the uploaded files from multer (`req.files`) and return clean records ready to save.
   Throws CredentialError with a message the owner can act on. */
function validateCredentialFiles(files = {}) {
  const missing = Object.entries(DOCUMENTS)
    .filter(([field]) => !files[field]?.[0])
    .map(([, doc]) => doc.label);
  if (missing.length) throw new CredentialError(`Missing photo: ${missing.join(' and ')}. Both documents are required.`);

  const records = Object.entries(DOCUMENTS).map(([field, doc]) => {
    const file = files[field][0];
    const ext = detectImageType(file.buffer);
    if (!ext) throw new CredentialError(`${doc.label} must be a JPG or PNG photo.`);

    let size;
    try {
      size = imageSize(file.buffer);
    } catch {
      throw new CredentialError(`${doc.label} photo could not be read. Please retake it.`);
    }

    const { width, height } = size;
    if (Math.min(width, height) < MIN_SHORT_SIDE) {
      throw new CredentialError(`${doc.label} photo is too small to read. Move closer and retake it.`);
    }

    const aspect = width / height;
    if (aspect < doc.minAspect || aspect > doc.maxAspect) {
      const shape = doc.minAspect > 1 ? 'a landscape ID card' : 'a portrait business permit';
      throw new CredentialError(`${doc.label} photo doesn't look like ${shape}. Fit the document inside the frame and retake it.`);
    }

    return {
      field,
      documentType: doc.type,
      label: doc.label,
      buffer: file.buffer,
      ext,
      mimeType: ALLOWED_TYPES[ext],
      fileSize: file.buffer.length,
      width,
      height,
      sha256: crypto.createHash('sha256').update(file.buffer).digest('hex'),
    };
  });

  if (records[0].sha256 === records[1].sha256) {
    throw new CredentialError('The Valid ID and Business Permit photos are the same image. Take a separate photo of each.');
  }

  return records;
}

/* multer options: keep files in memory, accept only the two document fields, one photo each. */
const uploadOptions = {
  limits: { fileSize: MAX_FILE_BYTES, files: 2, fields: 0 },
  fileFilter: (req, file, cb) => {
    if (!DOCUMENTS[file.fieldname]) {
      cb(new CredentialError('Only a Valid ID and a Business Permit can be uploaded.'));
      return;
    }
    if (!Object.values(ALLOWED_TYPES).includes(file.mimetype)) {
      cb(new CredentialError(`${DOCUMENTS[file.fieldname].label} must be a JPG or PNG photo.`));
      return;
    }
    cb(null, true);
  },
};

const uploadFields = Object.keys(DOCUMENTS).map((name) => ({ name, maxCount: 1 }));

/* One status for an owner's credential rows: none → pending → approved (or rejected). */
function statusOf(rows) {
  if (rows.length < Object.keys(DOCUMENTS).length) return 'none';
  if (rows.some((r) => r.status === 'rejected')) return 'rejected';
  if (rows.every((r) => r.status === 'approved')) return 'approved';
  return 'pending';
}

async function credentialsStatus(ownerId) {
  const [rows] = await db().query('SELECT status FROM owner_credentials WHERE owner_id = ?', [ownerId]);
  return statusOf(rows);
}

/* The admin's reason for the owner's latest rejection, or null when the credentials aren't rejected. */
async function rejectionReason(ownerId, status) {
  if (status !== 'rejected') return null;
  const [rows] = await db().query(
    "SELECT reason FROM credential_reviews WHERE owner_id = ? AND decision = 'rejected' ORDER BY id DESC LIMIT 1", [ownerId]);
  return rows[0]?.reason ?? null;
}

/* Send one owner's credential photo (`type` = 'valid_id' | 'business_permit'), or a 404 if there is none.
   Sample owners from database/seed.sql have approved rows but no photo files. */
async function sendCredentialFile(res, ownerId, type) {
  const [rows] = await db().query(
    'SELECT file_name, mime_type FROM owner_credentials WHERE owner_id = ? AND document_type = ?',
    [ownerId, type]);
  if (!rows[0]) throw httpError(404, 'No photo uploaded for that document.');
  const file = path.join(UPLOAD_DIR, String(ownerId), rows[0].file_name);
  try {
    await fs.access(file);
  } catch {
    throw httpError(404, 'The photo file is missing.');
  }
  res.type(rows[0].mime_type).sendFile(file);
}

module.exports = {
  rejectionReason,
  DOCUMENTS,
  MAX_FILE_BYTES,
  UPLOAD_DIR,
  CredentialError,
  uploadFields,
  uploadOptions,
  validateCredentialFiles,
  statusOf,
  credentialsStatus,
  sendCredentialFile,
};
