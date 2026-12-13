/* In-memory stand-in for the student side of the Boardease API (used by the tests). */

let boarders = {};
let nextId = 1;
let resetCodes = {};
let codeSeq = 0;

export function __resetFakeBoarders() {
  boarders = {};
  nextId = 1;
  resetCodes = {};
  [{ fullName: 'Ana Reyes', email: 'ana.reyes@uep.edu.ph' }].forEach((b) => {
    boarders[b.email] = { ...b, id: nextId++, contactNumber: '09171234567', password: 'secret123' };
  });
}
__resetFakeBoarders();

const key = (email = '') => email.trim().toLowerCase();

export async function registerBoarder({ fullName, email, contactNumber, password }) {
  if (boarders[key(email)]) throw new Error('A student account with this email already exists. Log in instead.');
  boarders[key(email)] = { id: nextId++, fullName, email: key(email), contactNumber, password };
}

export async function loginBoarder({ email, password }) {
  const b = boarders[key(email)];
  if (!b || b.password !== password) throw new Error('Incorrect email or password.');
  return { token: `boarder-${b.id}`, boarder: publicBoarder(b) };
}

const publicBoarder = (b) => ({
  id: b.id, fullName: b.fullName, email: b.email, contactNumber: b.contactNumber,
  ...require('../profile').__accountProfile(`boarder-${b.id}`, 'school'),
});

// Same shape as GET /api/boarders/me; rejects an unknown token like the server's 401.
export async function getBoarderMe(token) {
  const b = Object.values(boarders).find((x) => `boarder-${x.id}` === token);
  if (!b) throw Object.assign(new Error('Your session has expired. Please log in again.'), { status: 401 });
  return { boarder: publicBoarder(b) };
}

/* Password reset, with the server's rules: one active 6-digit code per account, 5 tries, then a new code
   is needed. Tests read the code with __lastResetCode(email), as a person would read the server terminal. */

export const __lastResetCode = (email) => resetCodes[key(email)]?.code;

const codeError = (message) => Object.assign(new Error(message), { status: 400, field: 'code' });

function checkCode(email, code) {
  const entry = resetCodes[key(email)];
  if (!entry || entry.attempts >= 5) throw codeError('This code has expired or was already used. Send a new code.');
  if (code !== entry.code) {
    entry.attempts += 1;
    const left = 5 - entry.attempts;
    throw codeError(left > 0
      ? `That code isn’t right. ${left} ${left === 1 ? 'try' : 'tries'} left.`
      : 'Too many wrong attempts. Send a new code.');
  }
}

export async function requestBoarderResetCode(email) {
  if (boarders[key(email)]) {
    codeSeq += 1;
    resetCodes[key(email)] = { code: String(100000 + codeSeq * 7919).slice(-6), attempts: 0 };
  }
  return { ok: true, expiresInMinutes: 10 };
}

export async function verifyBoarderResetCode({ email, code }) {
  checkCode(email, code);
  return { ok: true };
}

export async function resetBoarderPassword({ email, code, password }) {
  checkCode(email, code);
  boarders[key(email)].password = password;
  delete resetCodes[key(email)];
  return { ok: true };
}

export async function logoutBoarder() {}

/* Used by the fake reviews API (./reviews.js): the student a token belongs to. */
export const __boarderForToken = (token) => {
  const b = Object.values(boarders).find((x) => `boarder-${x.id}` === token);
  return b ? { id: b.id, name: b.fullName } : null;
};

export const __changeBoarderPassword = (token, current, next) => {
  const b = Object.values(boarders).find((x) => `boarder-${x.id}` === token);
  if (!b || b.password !== current) return false;
  b.password = next;
  return true;
};
