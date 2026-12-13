const { db } = require('../db');
const { httpError, route } = require('../utils/http');
const { credentialsStatus } = require('../utils/credentials');

const TOKEN_RE = /^[a-f0-9]{64}$/;

const bearerToken = (req) => (req.get('authorization') || '').replace(/^Bearer\s+/i, '');

/* Requires "Authorization: Bearer <token>" for one kind of account.
   role   'owner' | 'boarder' — sessions are in `${role}_sessions` with a `${role}_id` column
   table  the accounts table ('owners' | 'boarders')
   Puts the account row on req.account and the token on req.token. */
function requireSession({ role, table }) {
  const sessions = `${role}_sessions`;
  const idColumn = `${role}_id`;

  return route(async (req, res, next) => {
    const token = bearerToken(req);
    if (!TOKEN_RE.test(token)) throw httpError(401, 'Please log in again.');
    const [rows] = await db().query(
      `SELECT a.* FROM ${sessions} s JOIN ${table} a ON a.id = s.${idColumn}
       WHERE s.token = ? AND s.expires_at > NOW()`, [token]);
    if (!rows.length) throw httpError(401, 'Your session has expired. Please log in again.');
    req.account = rows[0];
    req.token = token;
    next();
  });
}

const requireOwner = requireSession({ role: 'owner', table: 'owners' });
const requireBoarder = requireSession({ role: 'boarder', table: 'boarders' });

/* Use after requireOwner: only owners whose credentials the admin approved may post or change listings. */
const requireApprovedOwner = route(async (req, res, next) => {
  if (await credentialsStatus(req.account.id) !== 'approved') {
    throw httpError(403, 'Your credentials must be approved by the admin before you can post or edit listings.');
  }
  next();
});

/* Like requireOwner, but lets the request through without an owner (req.account stays unset) when there
   is no valid owner token. Used by public routes that show an owner more of their own listings. */
const optionalOwner = (req, res, next) => {
  if (!bearerToken(req)) { next(); return; }
  requireOwner(req, res, (error) => {
    if (error) { delete req.account; delete req.token; }
    next();
  });
};

/* Admin routes need "Authorization: Bearer <token>" from POST /api/admin/login (a row in admin_sessions).
   Puts the admin row on req.admin (and req.account) and the token on req.token. */
const adminSession = requireSession({ role: 'admin', table: 'admins' });
const requireAdmin = (req, res, next) => adminSession(req, res, (error) => {
  if (!error) req.admin = req.account;
  next(error);
});

module.exports = {
  bearerToken, requireSession, requireOwner, requireApprovedOwner, optionalOwner, requireBoarder, requireAdmin,
};
