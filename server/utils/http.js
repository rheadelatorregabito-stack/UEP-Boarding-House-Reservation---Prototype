/* Small helpers shared by every route file. */

// An error with an HTTP status; the error handler in index.js sends `message` to the app.
// `field` (optional) names the form field the message is about, e.g. 'password' or 'code'.
const httpError = (status, message, field) => Object.assign(new Error(message), { status, field });

// Wrap async route handlers so thrown errors reach the error handler in index.js.
const route = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

module.exports = { httpError, route };
