/* In-memory stand-in for the admin API (jest.mock('./api/admin')) with the server's rules: email +
   password log-in, a token kept in localStorage, a reason required to reject, statuses as in
   server/routes/admin.js. */

const TOKEN_KEY = 'boardease:admin';
const TOKEN = 'admin-token-1';
const ADMIN = { id: 1, fullName: 'Boardease Admin', email: 'admin@boardease.local' };
const DAY = 86400000;
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

let owners = [];
let listings = [];
let reviews = [];
let validTokens = new Set();

const docs = (status) => ['valid_id', 'business_permit'].map((documentType) => ({ documentType, status, width: 1000, height: 630 }));

export function __resetFakeAdmin() {
  validTokens = new Set();
  owners = [
    { id: 2, fullName: 'Pedro Cruz', email: 'pedro.cruz@email.com', contactNumber: '09181112222', listingCount: 1, credentialsStatus: 'pending', documents: docs('pending'), lastDecision: null, registeredAt: new Date(Date.now() - 2 * DAY), submittedAt: new Date(Date.now() - DAY) },
    { id: 1, fullName: 'Lourdes Cabal', email: 'lourdes.cabal@email.com', contactNumber: '09171234567', listingCount: 2, credentialsStatus: 'approved', documents: docs('approved'), lastDecision: { decision: 'approved', reason: null, adminName: 'Boardease Admin', decidedAt: new Date(Date.now() - 30 * DAY) }, registeredAt: new Date(Date.now() - 60 * DAY), submittedAt: new Date(Date.now() - 31 * DAY) },
    { id: 3, fullName: 'Rosa Lim', email: 'rosa.lim@email.com', contactNumber: '09183334444', listingCount: 0, credentialsStatus: 'rejected', documents: docs('rejected'), lastDecision: { decision: 'rejected', reason: 'The ID photo is blurry.', adminName: 'Boardease Admin', decidedAt: new Date(Date.now() - 3 * DAY) }, registeredAt: new Date(Date.now() - 5 * DAY), submittedAt: new Date(Date.now() - 4 * DAY) },
    { id: 4, fullName: 'Ben Ortiz', email: 'ben.ortiz@email.com', contactNumber: '09185556666', listingCount: 0, credentialsStatus: 'none', documents: [], lastDecision: null, registeredAt: new Date(Date.now() - DAY), submittedAt: null },
  ];
  listings = [
    { id: 1, name: "Sampaguita Girls' Boarding House", area: 'Brgy. Zone 1', price: 2500, status: 'published', ownerId: 1, createdAt: new Date(Date.now() - 50 * DAY), coverPhoto: null },
    { id: 2, name: 'Sampaguita Annex', area: 'Brgy. Zone 1', price: 3200, status: 'published', ownerId: 1, createdAt: new Date(Date.now() - 40 * DAY), coverPhoto: null },
    { id: 7, name: 'Cruz Bedspace', area: 'Brgy. Zone 3', price: 1500, status: 'published', ownerId: 2, createdAt: new Date(Date.now() - DAY), coverPhoto: null },
  ];
  reviews = [
    { id: 11, listingId: 1, author: 'Maria Santos', rating: 5, body: 'Very clean and the owner is super approachable.', tags: ['Clean'], createdAt: new Date(Date.now() - 14 * DAY) },
    { id: 12, listingId: 1, author: 'Kevin Lim', rating: 3, body: 'Okay place but the WiFi is slow at night.', tags: [], createdAt: new Date(Date.now() - 20 * DAY) },
  ];
}
__resetFakeAdmin();

const fail = (status, message, field) => Promise.reject(Object.assign(new Error(message), { status, ...(field && { field }) }));
const expired = () => fail(401, 'Your admin session has ended. Please sign in again.');

export function getAdminToken() { return window.localStorage.getItem(TOKEN_KEY); }
export function clearAdminToken() { window.localStorage.removeItem(TOKEN_KEY); }
const signedIn = () => validTokens.has(getAdminToken());
const guard = () => {
  if (signedIn()) return null;
  clearAdminToken();
  return expired();
};

// Test helper: pretend the server already knows this browser's saved token (a session from an earlier visit).
export const __acceptSavedAdminToken = () => { window.localStorage.setItem(TOKEN_KEY, TOKEN); validTokens.add(TOKEN); };
// Test helper: the server ends the session (expired / logged out elsewhere).
export const __expireAdminSessions = () => { validTokens = new Set(); };

export async function adminLogin({ email, password }) {
  if (!email) return fail(400, 'Enter your admin email.', 'email');
  if (!password) return fail(400, 'Enter your password.', 'password');
  if (email.trim().toLowerCase() !== ADMIN.email || password !== 'admin12345') return fail(401, 'Incorrect email or password.');
  validTokens.add(TOKEN);
  window.localStorage.setItem(TOKEN_KEY, TOKEN);
  return ADMIN;
}

export async function restoreAdminSession() {
  if (!getAdminToken()) return null;
  if (!signedIn()) { clearAdminToken(); return null; }
  return ADMIN;
}

export async function adminLogout() {
  validTokens.delete(getAdminToken());
  clearAdminToken();
}

const ownerCounts = () => {
  const counts = { all: owners.length, none: 0, pending: 0, approved: 0, rejected: 0 };
  owners.forEach((o) => { counts[o.credentialsStatus] += 1; });
  return counts;
};

export async function listOwners(status = 'all') {
  return guard() || { owners: status === 'all' ? [...owners] : owners.filter((o) => o.credentialsStatus === status), counts: ownerCounts() };
}

export async function getPendingCount() {
  return guard() || ownerCounts().pending;
}

// Test helper: an owner sends their documents, so they are waiting for review.
export const __submitCredentials = (ownerId) => {
  const owner = owners.find((o) => o.id === ownerId);
  owner.credentialsStatus = 'pending';
  owner.documents = docs('pending');
  owner.submittedAt = new Date();
};

export async function credentialPhotoUrl(ownerId) {
  if (!signedIn()) return expired();
  return ownerId === 1 ? fail(404, 'No photo file.') : PHOTO; // sample owners have no photo files
}

export async function decideCredentials(ownerId, { decision, reason = '' }) {
  if (!signedIn()) return expired();
  const owner = owners.find((o) => o.id === ownerId);
  if (!owner) return fail(404, 'Owner not found.');
  if (owner.credentialsStatus === 'none') return fail(409, 'This owner has not sent both credentials yet.');
  if (decision === 'rejected' && reason.trim().length < 5) {
    return fail(400, 'Tell the owner why their credentials were rejected (at least 5 characters).', 'reason');
  }
  owner.credentialsStatus = decision;
  owner.documents = docs(decision);
  owner.lastDecision = { decision, reason: reason.trim() || null, adminName: ADMIN.fullName, decidedAt: new Date() };
  return { ok: true, status: decision };
}

const ownerOf = (l) => owners.find((o) => o.id === l.ownerId);
const toAdminListing = (l) => {
  const mine = reviews.filter((r) => r.listingId === l.id);
  const approved = ownerOf(l)?.credentialsStatus === 'approved';
  return {
    ...l,
    owner: { id: l.ownerId, name: ownerOf(l)?.fullName, approved },
    reviewCount: mine.length,
    rating: mine.length ? Math.round((mine.reduce((s, r) => s + r.rating, 0) / mine.length) * 10) / 10 : null,
    public: l.status === 'published' && approved,
  };
};

export async function listAdminListings({ status = 'all', q = '' } = {}) {
  if (!signedIn()) return expired();
  const text = q.trim().toLowerCase();
  const shown = listings
    .filter((l) => status === 'all' || l.status === status)
    .filter((l) => !text || [l.name, l.area, ownerOf(l)?.fullName].some((v) => v?.toLowerCase().includes(text)));
  return {
    listings: shown.map(toAdminListing),
    counts: { all: listings.length, published: listings.filter((l) => l.status === 'published').length, archived: listings.filter((l) => l.status === 'archived').length },
  };
}

export async function setAdminListingStatus(listingId, status) {
  if (!signedIn()) return expired();
  const listing = listings.find((l) => l.id === listingId);
  if (!listing) return fail(404, 'Listing not found.');
  listing.status = status;
  return { ok: true, id: listingId, status };
}

export async function listAdminListingReviews(listingId) {
  if (!signedIn()) return expired();
  return reviews.filter((r) => r.listingId === listingId);
}

export async function deleteAdminReview(reviewId) {
  if (!signedIn()) return expired();
  if (!reviews.some((r) => r.id === reviewId)) return fail(404, 'Review not found.');
  reviews = reviews.filter((r) => r.id !== reviewId);
  return { ok: true };
}

export async function getAdminStats() {
  if (!signedIn()) return expired();
  const counts = ownerCounts();
  return {
    owners: { total: counts.all, none: counts.none, pending: counts.pending, approved: counts.approved, rejected: counts.rejected },
    students: { total: 12 },
    listings: { total: listings.length, published: listings.filter((l) => l.status === 'published').length, archived: listings.filter((l) => l.status === 'archived').length },
    reviews: { total: reviews.length, average: reviews.length ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 : null, pendingRequests: 1 },
    reservations: null,
    generatedAt: new Date(),
  };
}
