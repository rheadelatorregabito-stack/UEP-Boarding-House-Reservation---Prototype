const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const { imageSize } = require('image-size');
const { UPLOAD_DIR } = require('./credentials');
const { httpError } = require('./http');

/* Profile pictures for owners and students, saved in server/uploads/avatars/ under random names and
   served by GET /api/owners/:id/avatar and /api/boarders/:id/avatar. */
const AVATAR_DIR = path.join(UPLOAD_DIR, 'avatars');
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MIN_SIDE = 64;
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// The real file type from its first bytes (not what the browser claims).
function detectType(buffer) {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/* Check an uploaded picture (multer file) and save it. Returns the new file name. */
async function saveAvatar(file, role, accountId) {
  if (!file) throw httpError(400, 'Choose a picture to upload.', 'photo');
  const ext = detectType(file.buffer);
  if (!ext) throw httpError(400, 'Choose a JPG, PNG or WebP picture.', 'photo');
  let size;
  try {
    size = imageSize(file.buffer);
  } catch {
    throw httpError(400, 'That picture could not be read. Choose another one.', 'photo');
  }
  if (Math.min(size.width, size.height) < MIN_SIDE) throw httpError(400, 'That picture is too small.', 'photo');

  await fs.mkdir(AVATAR_DIR, { recursive: true });
  const fileName = `${role}-${accountId}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(AVATAR_DIR, fileName), file.buffer);
  return fileName;
}

async function deleteAvatarFile(fileName) {
  if (!fileName) return;
  await fs.unlink(path.join(AVATAR_DIR, path.basename(fileName))).catch(() => {});
}

const avatarPath = (fileName) => path.join(AVATAR_DIR, path.basename(fileName));
const avatarMime = (fileName) => TYPES[path.extname(fileName).slice(1)] || 'application/octet-stream';

// multer options: one picture in memory, at most 5 MB.
const avatarUpload = { limits: { fileSize: MAX_AVATAR_BYTES, files: 1, fields: 0 } };

module.exports = { AVATAR_DIR, MAX_AVATAR_BYTES, saveAvatar, deleteAvatarFile, avatarPath, avatarMime, avatarUpload };
