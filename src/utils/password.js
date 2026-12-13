/* The password rule, the same one the server enforces (server/routes/accounts.js → passwordProblem):
   at least 8 characters with at least one letter and one number, at most 72 characters. */

// Bytes the password takes in UTF-8 (what bcrypt on the server counts). Each %XX escape is one byte.
const utf8Length = (text) => encodeURIComponent(text).replace(/%[0-9A-F]{2}/gi, '_').length;

export const PASSWORD_HINT = 'Use at least 8 characters with at least one letter and one number.';

/* The message to show for `password`, or '' when it is acceptable. */
export function passwordError(password, { emptyMessage = 'Create a password.' } = {}) {
  if (!password) return emptyMessage;
  if (password.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Include at least one letter and one number.';
  if (utf8Length(password) > 72) return 'Use at most 72 characters.';
  return '';
}
