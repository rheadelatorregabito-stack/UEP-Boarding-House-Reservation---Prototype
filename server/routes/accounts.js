const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { httpError, route } = require('../utils/http');
const {
  loginLimiter, forgotPasswordLimiter, resetCodeLimiter, passwordChangeLimiter,
} = require('../middleware/rateLimit');
const multer = require('multer');
const { PLATFORMS, normalizeSocialLink } = require('../utils/socialLinks');
const {
  saveAvatar, deleteAvatarFile, avatarPath, avatarMime, avatarUpload,
} = require('../utils/avatars');

const BIO_MAX = 400;
const PLACE_MAX = { school: 150, address: 255 };

const SESSION_DAYS = 7;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RESET_CODE_MINUTES = 10; // a reset code expires this long after it is sent
const RESET_CODE_MAX_ATTEMPTS = 5; // wrong tries before the code stops working

const normalizeEmail = (email = '') => String(email).trim().toLowerCase();
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

/* The password rule, the same as the app's forms (src/utils/password.js): at least 8 characters with at
   least one letter and one number. bcrypt only reads the first 72 bytes, so longer passwords are refused. */
function passwordProblem(password) {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must include at least one letter and one number.';
  if (Buffer.byteLength(password) > 72) return 'Password must be at most 72 characters.';
  return '';
}

/* Register, log in, password reset, log out and "who am I" for one kind of account.
   Used twice: owners (table `owners`) and students (table `boarders`).

   role         'owner' | 'boarder' — also the key the account is returned under, and password_resets.account_role
   table        accounts table; sessions are in `${role}_sessions` with a `${role}_id` column
   label        word used in messages ("owner", "student")
   requireAuth  the session middleware for this role (middleware/auth.js)
   extra(row)   optional: more fields for the login/register response (e.g. credentials status)
   place        the profile's place field: 'school' (students) or 'address' (owners) */
function accountRoutes({ role, table, label, requireAuth, extra = async () => ({}), place }) {
  const sessions = `${role}_sessions`;
  const idColumn = `${role}_id`;
  const router = express.Router();

  // The account and its profile. avatarUrl changes (?v=) whenever the picture changes, so screens and the
  // browser cache show the new one at once.
  const publicAccount = (row) => ({
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    contactNumber: row.contact_number,
    profile: {
      bio: row.bio ?? '',
      [place]: row[place] ?? '',
      facebook: row.facebook_url ?? '',
      instagram: row.instagram_url ?? '',
      messenger: row.messenger_url ?? '',
      avatarUrl: row.avatar_file
        ? `/api/${table}/${row.id}/avatar?v=${new Date(row.avatar_updated_at || 0).getTime()}` : null,
    },
  });
  const upload = multer({ storage: multer.memoryStorage(), ...avatarUpload });

  async function sessionResponse(row) {
    const token = crypto.randomBytes(32).toString('hex');
    await db().query(
      `INSERT INTO ${sessions} (token, ${idColumn}, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? DAY))`,
      [token, row.id, SESSION_DAYS]);
    return { token, [role]: publicAccount(row), ...(await extra(row)) };
  }

  router.post('/register', route(async (req, res) => {
    const fullName = String(req.body.fullName || '').trim();
    const email = normalizeEmail(req.body.email);
    const contactNumber = String(req.body.contactNumber || '').trim();
    const password = String(req.body.password || '');

    if (fullName.length < 2 || fullName.length > 120) throw httpError(400, 'Enter your full name.', 'fullName');
    if (!EMAIL_RE.test(email) || email.length > 190) throw httpError(400, 'Enter a valid email address.', 'email');
    if (!/^[0-9+\-\s()]{7,20}$/.test(contactNumber)) throw httpError(400, 'Enter a valid contact number.', 'contactNumber');
    const weak = passwordProblem(password);
    if (weak) throw httpError(400, weak, 'password');

    const passwordHash = await bcrypt.hash(password, 10);
    try {
      const [result] = await db().query(
        `INSERT INTO ${table} (full_name, email, contact_number, password_hash) VALUES (?, ?, ?, ?)`,
        [fullName, email, contactNumber, passwordHash]);
      const [rows] = await db().query(`SELECT * FROM ${table} WHERE id = ?`, [result.insertId]);
      res.status(201).json(await sessionResponse(rows[0]));
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw httpError(409, `A ${label} account with this email already exists. Log in instead.`, 'email');
      throw error;
    }
  }));

  router.post('/login', loginLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');
    const [rows] = await db().query(`SELECT * FROM ${table} WHERE email = ?`, [email]);
    // Same message for unknown email and wrong password, so emails can't be guessed.
    if (!rows[0] || !(await bcrypt.compare(password, rows[0].password_hash))) {
      throw httpError(401, 'Incorrect email or password.');
    }
    res.json(await sessionResponse(rows[0]));
  }));

  /* ---------- password reset: email → 6-digit code → new password ---------- */

  /* Step 1. Creates a code for the account (replacing any earlier one) and stores only its SHA-256 hash.
     There is no email service, so the code is printed in the server terminal for local testing.
     The answer is the same whether or not the email is registered. */
  router.post('/forgot-password', forgotPasswordLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    if (!EMAIL_RE.test(email) || email.length > 190) throw httpError(400, 'Enter a valid email address.', 'email');

    const [rows] = await db().query(`SELECT id FROM ${table} WHERE email = ?`, [email]);
    if (rows[0]) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const conn = await db().getConnection();
      try {
        await conn.beginTransaction();
        await conn.query(
          'UPDATE password_resets SET used_at = NOW() WHERE account_role = ? AND account_id = ? AND used_at IS NULL',
          [role, rows[0].id]);
        await conn.query(
          `INSERT INTO password_resets (account_role, account_id, code_hash, expires_at)
           VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`,
          [role, rows[0].id, sha256(code), RESET_CODE_MINUTES]);
        await conn.commit();
      } catch (error) {
        await conn.rollback().catch(() => {});
        throw error;
      } finally {
        conn.release();
      }
      console.log(`[password reset] ${label} ${email}: code ${code} (valid for ${RESET_CODE_MINUTES} minutes)`);
    }
    res.json({ ok: true, expiresInMinutes: RESET_CODE_MINUTES });
  }));

  /* Checks `code` for `email` inside the open transaction on `conn` and returns the reset row and the
     account id. A wrong code uses up one of the code's tries; the last wrong try ends the code. */
  async function checkResetCode(conn, email, code) {
    if (!/^\d{6}$/.test(code)) throw httpError(400, 'Enter the 6-digit code.', 'code');

    const expired = httpError(400, 'This code has expired or was already used. Send a new code.', 'code');
    const [accounts] = await conn.query(`SELECT id FROM ${table} WHERE email = ?`, [email]);
    if (!accounts[0]) throw expired; // same answer as for a registered email with no code

    const [resets] = await conn.query(
      `SELECT id, code_hash, attempts FROM password_resets
       WHERE account_role = ? AND account_id = ? AND used_at IS NULL AND expires_at > NOW()
       ORDER BY id DESC LIMIT 1 FOR UPDATE`, [role, accounts[0].id]);
    const reset = resets[0];
    if (!reset || reset.attempts >= RESET_CODE_MAX_ATTEMPTS) throw expired;

    const matches = crypto.timingSafeEqual(Buffer.from(sha256(code)), Buffer.from(reset.code_hash));
    if (!matches) {
      const attempts = reset.attempts + 1;
      const left = RESET_CODE_MAX_ATTEMPTS - attempts;
      await conn.query(
        `UPDATE password_resets SET attempts = ?, used_at = IF(? <= 0, NOW(), used_at) WHERE id = ?`,
        [attempts, left, reset.id]);
      await conn.commit(); // keep the used-up try even though the request fails
      throw httpError(400, left > 0
        ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.`
        : 'Too many wrong attempts. Send a new code.', 'code');
    }
    return { reset, accountId: accounts[0].id };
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

  /* Step 2. Lets the app tell the user right away whether the code is right. The code stays valid for step 3. */
  router.post('/verify-reset-code', resetCodeLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    await inTransaction((conn) => checkResetCode(conn, email, code));
    res.json({ ok: true });
  }));

  /* Step 3. Needs email + code + new password. Saves the password, ends the code and logs the account out
     everywhere. */
  router.post('/reset-password', resetCodeLimiter, route(async (req, res) => {
    const email = normalizeEmail(req.body.email);
    const code = String(req.body.code || '').trim();
    const password = String(req.body.password || '');
    const weak = passwordProblem(password);
    if (weak) throw httpError(400, weak, 'password');

    const passwordHash = await bcrypt.hash(password, 10);
    await inTransaction(async (conn) => {
      const { reset, accountId } = await checkResetCode(conn, email, code);
      await conn.query(`UPDATE ${table} SET password_hash = ? WHERE id = ?`, [passwordHash, accountId]);
      await conn.query('UPDATE password_resets SET used_at = NOW() WHERE id = ?', [reset.id]);
      await conn.query(`DELETE FROM ${sessions} WHERE ${idColumn} = ?`, [accountId]);
    });
    res.json({ ok: true });
  }));

  /* ---------- session ---------- */

  router.post('/logout', requireAuth, route(async (req, res) => {
    await db().query(`DELETE FROM ${sessions} WHERE token = ?`, [req.token]);
    res.json({ ok: true });
  }));

  // Who is logged in: the app calls this on start-up to restore a saved session.
  router.get('/me', requireAuth, route(async (req, res) => {
    res.json({ [role]: publicAccount(req.account), ...(await extra(req.account)) });
  }));

  /* Change the password while logged in. Needs the current one; every other device is logged out.
     A wrong current password is a 400, not a 401, which the app would read as an expired session. */
  router.put('/me/password', requireAuth, passwordChangeLimiter, route(async (req, res) => {
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    if (!(await bcrypt.compare(currentPassword, req.account.password_hash))) {
      throw httpError(400, 'Your current password isn’t right.', 'currentPassword');
    }
    const weak = passwordProblem(newPassword);
    if (weak) throw httpError(400, weak, 'newPassword');
    if (newPassword === currentPassword) throw httpError(400, 'Choose a password different from the current one.', 'newPassword');

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await inTransaction(async (conn) => {
      await conn.query(`UPDATE ${table} SET password_hash = ? WHERE id = ?`, [passwordHash, req.account.id]);
      await conn.query(`DELETE FROM ${sessions} WHERE ${idColumn} = ? AND token <> ?`, [req.account.id, req.token]);
      await conn.query(
        'UPDATE password_resets SET used_at = NOW() WHERE account_role = ? AND account_id = ? AND used_at IS NULL',
        [role, req.account.id]);
    });
    res.json({ ok: true });
  }));

  /* ---------- profile (Edit profile) ---------- */

  const reload = async (id) => (await db().query(`SELECT * FROM ${table} WHERE id = ?`, [id]))[0][0];

  /* Save name, contact number, bio, school/address and social links. The email is the log-in and is not
     changed here. Social links are checked and saved as full https:// URLs (utils/socialLinks.js). */
  router.put('/me/profile', requireAuth, route(async (req, res) => {
    const fullName = String(req.body.fullName ?? '').trim();
    const contactNumber = String(req.body.contactNumber ?? '').trim();
    const bio = String(req.body.bio ?? '').trim();
    const placeValue = String(req.body[place] ?? '').trim();
    if (fullName.length < 2 || fullName.length > 120) throw httpError(400, 'Enter your full name.', 'name');
    if (!/^[0-9+\-\s()]{7,20}$/.test(contactNumber)) throw httpError(400, 'Enter a valid contact number.', 'phone');
    if (bio.length > BIO_MAX) throw httpError(400, `Keep your bio under ${BIO_MAX} characters.`, 'bio');
    if (placeValue.length > PLACE_MAX[place]) throw httpError(400, `Keep your ${place} under ${PLACE_MAX[place]} characters.`, place);

    const links = {};
    for (const platform of Object.keys(PLATFORMS)) {
      const { url, error } = normalizeSocialLink(platform, req.body[platform]);
      if (error) throw httpError(400, error, platform);
      links[platform] = url || null;
    }

    await db().query(
      `UPDATE ${table} SET full_name = ?, contact_number = ?, bio = ?, ${place} = ?,
         facebook_url = ?, instagram_url = ?, messenger_url = ? WHERE id = ?`,
      [fullName, contactNumber, bio || null, placeValue || null, links.facebook, links.instagram, links.messenger, req.account.id]);
    res.json({ [role]: publicAccount(await reload(req.account.id)) });
  }));

  // Upload a new profile picture (multipart field "photo"; JPG, PNG or WebP up to 5 MB). Replaces the old one.
  router.post('/me/avatar', requireAuth, upload.single('photo'), route(async (req, res) => {
    const fileName = await saveAvatar(req.file, role, req.account.id);
    await db().query(`UPDATE ${table} SET avatar_file = ?, avatar_updated_at = NOW(3) WHERE id = ?`, [fileName, req.account.id]);
    await deleteAvatarFile(req.account.avatar_file);
    res.json({ [role]: publicAccount(await reload(req.account.id)) });
  }));

  router.delete('/me/avatar', requireAuth, route(async (req, res) => {
    await db().query(`UPDATE ${table} SET avatar_file = NULL, avatar_updated_at = NOW(3) WHERE id = ?`, [req.account.id]);
    await deleteAvatarFile(req.account.avatar_file);
    res.json({ [role]: publicAccount(await reload(req.account.id)) });
  }));

  // The picture itself, for <img> tags (no token needed: profile pictures are shown to other users).
  router.get('/:id(\\d+)/avatar', route(async (req, res) => {
    const [[row]] = await db().query(`SELECT avatar_file FROM ${table} WHERE id = ?`, [Number(req.params.id)]);
    if (!row?.avatar_file) throw httpError(404, 'No profile picture.');
    res.set('Cache-Control', 'public, max-age=31536000, immutable'); // the URL changes with the picture
    res.type(avatarMime(row.avatar_file)).sendFile(avatarPath(row.avatar_file), (error) => {
      if (error && !res.headersSent) res.status(404).json({ error: 'No profile picture.' });
    });
  }));

  return router;
}

module.exports = { accountRoutes, passwordProblem };
