const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const multer = require('multer');
const { db } = require('../db');
const { requireOwner } = require('../middleware/auth');
const { route } = require('../utils/http');
const {
  UPLOAD_DIR, credentialsStatus, sendCredentialFile, uploadFields, uploadOptions, validateCredentialFiles,
} = require('../utils/credentials');

/* The logged-in owner's credentials. Mounted at /api/owners/me/credentials. */
const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), ...uploadOptions });

router.use(requireOwner);

router.get('/', route(async (req, res) => {
  const [rows] = await db().query(
    `SELECT document_type, mime_type, file_size, width, height, status, submitted_at
     FROM owner_credentials WHERE owner_id = ? ORDER BY document_type`, [req.account.id]);
  res.json({ status: await credentialsStatus(req.account.id), documents: rows });
}));

/* Upload both documents at once (multipart fields: validId, businessPermit).
   Sending again replaces the previous photos and puts the account back under review. */
router.post('/', upload.fields(uploadFields), route(async (req, res) => {
  const records = validateCredentialFiles(req.files);
  const ownerId = req.account.id;
  const ownerDir = path.join(UPLOAD_DIR, String(ownerId));
  await fs.mkdir(ownerDir, { recursive: true });

  const [oldRows] = await db().query(
    'SELECT file_name FROM owner_credentials WHERE owner_id = ?', [ownerId]);

  // Save new files under random names, then record them in one transaction.
  const saved = [];
  const conn = await db().getConnection();
  try {
    for (const record of records) {
      const fileName = `${record.documentType}-${crypto.randomBytes(8).toString('hex')}.${record.ext}`;
      await fs.writeFile(path.join(ownerDir, fileName), record.buffer);
      saved.push({ ...record, fileName });
    }

    await conn.beginTransaction();
    for (const r of saved) {
      await conn.query(
        `INSERT INTO owner_credentials
           (owner_id, document_type, file_name, mime_type, file_size, width, height, sha256, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')
         ON DUPLICATE KEY UPDATE file_name = VALUES(file_name), mime_type = VALUES(mime_type),
           file_size = VALUES(file_size), width = VALUES(width), height = VALUES(height),
           sha256 = VALUES(sha256), status = 'pending'`,
        [ownerId, r.documentType, r.fileName, r.mimeType, r.fileSize, r.width, r.height, r.sha256]);
    }
    await conn.commit();
  } catch (error) {
    await conn.rollback().catch(() => {});
    await Promise.all(saved.map((r) => fs.rm(path.join(ownerDir, r.fileName), { force: true })));
    throw error;
  } finally {
    conn.release();
  }

  // Remove the photos that were replaced, so only the current ones are kept.
  await Promise.all(oldRows.map((r) => fs.rm(path.join(ownerDir, r.file_name), { force: true })));

  res.status(201).json({
    status: 'pending',
    documents: saved.map((r) => ({
      documentType: r.documentType, width: r.width, height: r.height, fileSize: r.fileSize,
    })),
  });
}));

/* The owner's own photo, e.g. /api/owners/me/credentials/valid_id/file */
router.get('/:type/file', route(async (req, res) => {
  await sendCredentialFile(res, req.account.id, req.params.type);
}));

module.exports = router;
