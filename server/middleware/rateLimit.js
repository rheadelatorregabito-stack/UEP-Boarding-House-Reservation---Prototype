const { rateLimit } = require('express-rate-limit');

/* Per-IP limits on the routes people could hammer to guess passwords or reset codes.
   A blocked request gets 429 with { error } like every other API error, so the screens show it. */

const MINUTES = 60 * 1000;
const WINDOW_MINUTES = 15;

const limiter = ({ limit, message, countOnly401 = false, skipSuccessfulRequests = false }) => rateLimit({
  windowMs: WINDOW_MINUTES * MINUTES,
  limit,
  standardHeaders: 'draft-7', // RateLimit header tells the client when it can try again
  legacyHeaders: false,
  skipSuccessfulRequests,
  // Count only rejected credentials (401), not e.g. a missing photo (404) on the admin page.
  ...(countOnly401 && { requestWasSuccessful: (req, res) => res.statusCode !== 401 }),
  handler: (req, res) => res.status(429).json({ error: message }),
});

const tryAgain = `Please wait ${WINDOW_MINUTES} minutes and try again.`;

// Owner and student log-in: 10 failed attempts per IP (successful log-ins don't count).
const loginLimiter = limiter({
  limit: 10, skipSuccessfulRequests: true, message: `Too many failed log-in attempts. ${tryAgain}`,
});

// Sending reset codes: 5 requests per IP.
const forgotPasswordLimiter = limiter({
  limit: 5, message: `Too many password reset requests. ${tryAgain}`,
});

// Checking codes and saving the new password. Each code also allows only 5 wrong tries (routes/accounts.js).
const resetCodeLimiter = limiter({
  limit: 20, message: `Too many verification attempts. ${tryAgain}`,
});

// Change password while logged in: 10 failed attempts per IP (guessing the current password).
const passwordChangeLimiter = limiter({
  limit: 10, skipSuccessfulRequests: true, message: `Too many failed password changes. ${tryAgain}`,
});

// Admin routes: 300 requests per IP (one page load fetches the list and two photos per owner) ...
const adminLimiter = limiter({
  limit: 300, message: `Too many admin requests. ${tryAgain}`,
});

// The pending-credentials badge asks every 4 seconds (225 per open tab per window), so it has its own limit
// instead of using up adminLimiter's.
const adminPollLimiter = limiter({
  limit: 1200, message: `Too many admin requests. ${tryAgain}`,
});

// ... and 5 failed admin log-ins per IP (stricter than owners and students).
const adminLoginLimiter = limiter({
  limit: 5, countOnly401: true, skipSuccessfulRequests: true, message: `Too many failed admin log-in attempts. ${tryAgain}`,
});

module.exports = {
  loginLimiter, forgotPasswordLimiter, resetCodeLimiter, passwordChangeLimiter, adminLimiter, adminPollLimiter,
  adminLoginLimiter,
};
