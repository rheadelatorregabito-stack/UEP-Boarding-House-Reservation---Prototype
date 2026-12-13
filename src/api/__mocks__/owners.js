/* In-memory stand-in for the Boardease API, used by the tests (jest.mock('./api/owners')).
   It follows the same rules and messages as server/index.js, without MySQL. */

let owners = {};
let nextId = 1;
let resetCodes = {};
let codeSeq = 0;

const SEED = [
  // The sample owner with the sample listings and chats; credentials already under review.
  { fullName: 'Lourdes Cabal', email: 'lourdes.cabal@email.com', contactNumber: '09171234567', password: 'secret123', credentials: 'approved' },
  // An owner who registered but hasn't sent credentials yet.
  { fullName: 'Pedro Cruz', email: 'pedro.cruz@email.com', contactNumber: '09181234567', password: 'secret123', credentials: 'none' },
];

export function __resetFakeServer() {
  owners = {};
  nextId = 1;
  resetCodes = {};
  SEED.forEach((o) => { owners[o.email] = { ...o, id: nextId++ }; });
}
__resetFakeServer();

const key = (email = '') => email.trim().toLowerCase();
const tokenFor = (owner) => `token-${owner.id}`;
const ownerForToken = (token) => Object.values(owners).find((o) => tokenFor(o) === token);

// The profile saved by the profile fake (required when used: the two fakes need each other).
const accountProfile = (token, place) => require('../profile').__accountProfile(token, place);

const session = (owner) => ({
  token: tokenFor(owner),
  owner: {
    id: owner.id, fullName: owner.fullName, email: owner.email, contactNumber: owner.contactNumber,
    ...accountProfile(tokenFor(owner), 'address'),
  },
  credentialsStatus: owner.credentials,
});

export async function registerOwner({ fullName, email, contactNumber, password }) {
  if (owners[key(email)]) throw new Error('An owner account with this email already exists. Log in instead.');
  const owner = { id: nextId++, fullName, email: key(email), contactNumber, password, credentials: 'none' };
  owners[owner.email] = owner;
  return session(owner);
}

export async function loginOwner({ email, password }) {
  const owner = owners[key(email)];
  if (!owner || owner.password !== password) throw new Error('Incorrect email or password.');
  return session(owner);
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

export async function requestOwnerResetCode(email) {
  if (owners[key(email)]) {
    codeSeq += 1;
    resetCodes[key(email)] = { code: String(100000 + codeSeq * 7919).slice(-6), attempts: 0 };
  }
  return { ok: true, expiresInMinutes: 10 };
}

export async function verifyOwnerResetCode({ email, code }) {
  checkCode(email, code);
  return { ok: true };
}

export async function resetOwnerPassword({ email, code, password }) {
  checkCode(email, code);
  owners[key(email)].password = password;
  delete resetCodes[key(email)];
  return { ok: true };
}

export async function logoutOwner() {}

export async function getOwnerStatus(token) {
  const owner = ownerForToken(token);
  if (!owner) throw new Error('Please log in again.');
  const { token: _token, ...me } = session(owner); // same shape as GET /api/owners/me
  return me;
}

export async function uploadCredentials(token, documents) {
  const owner = ownerForToken(token);
  if (!owner) throw new Error('Please log in again.');
  const fields = documents.map((d) => d.field).sort().join(',');
  if (fields !== 'businessPermit,validId') throw new Error('Both documents are required.');
  owner.credentials = 'pending';
  return { status: 'pending' };
}

/* Used by the fake listings API (./listings.js): who a token belongs to, and whether an owner may post. */
export const __ownerIdForToken = (token) => ownerForToken(token)?.id ?? null;
export const __ownerApproved = (id) => {
  const owner = Object.values(owners).find((o) => o.id === id);
  return owner ? owner.credentials === 'approved' : null; // null: not an owner of this fake
};
export const __ownerName = (id) => Object.values(owners).find((o) => o.id === id)?.fullName;

/* Test helper: what the admin decided in /admin ('pending' | 'approved' | 'rejected' | 'none'). */
export const __setOwnerCredentials = (email, status) => { owners[key(email)].credentials = status; };

export const __changeOwnerPassword = (token, current, next) => {
  const owner = ownerForToken(token);
  if (!owner || owner.password !== current) return false;
  owner.password = next;
  return true;
};
