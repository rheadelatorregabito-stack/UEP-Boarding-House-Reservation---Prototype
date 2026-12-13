/* Admin calls to the Boardease API (server/routes/admin.js). The admin logs in with an email and password;
   only the session token is saved, under its own localStorage key, so it never mixes with an owner or
   student session. After a refresh, restoreAdminSession() asks GET /api/admin/me who it belongs to. */

import { API_URL, request } from './client';

const TOKEN_KEY = 'boardease:admin';
let memoryToken = null; // used when localStorage is unavailable

export function getAdminToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || null;
  } catch {
    return memoryToken;
  }
}

function setAdminToken(token) {
  memoryToken = token;
  try { window.localStorage.setItem(TOKEN_KEY, token); } catch { /* the session lasts until the tab closes */ }
}

export function clearAdminToken() {
  memoryToken = null;
  try { window.localStorage.removeItem(TOKEN_KEY); } catch { /* nothing to clear */ }
}

const expired = () => Object.assign(new Error('Your admin session has ended. Please sign in again.'), { status: 401 });

/* Every admin call sends the admin token. A 401 means the session expired or was logged out: the token is
   dropped and the error (status 401) tells the page to show the sign-in screen again. */
async function adminRequest(path, options = {}) {
  const token = getAdminToken();
  if (!token) throw expired();
  try {
    return await request(`/admin${path}`, { ...options, token });
  } catch (error) {
    if (error.status === 401) { clearAdminToken(); throw expired(); }
    throw error;
  }
}

/* ---------- session ---------- */

export async function adminLogin({ email, password }) {
  const { token, admin } = await request('/admin/login', { method: 'POST', json: { email, password } });
  setAdminToken(token);
  return admin;
}

// The admin for the saved token, or null when there is none (or it no longer works).
export async function restoreAdminSession() {
  if (!getAdminToken()) return null;
  try {
    return (await adminRequest('/me')).admin;
  } catch (error) {
    if (error.status === 401) return null;
    throw error;
  }
}

export async function adminLogout() {
  try { await adminRequest('/logout', { method: 'POST' }); } catch { /* signing out locally is enough */ }
  clearAdminToken();
}

/* ---------- owner credentials ---------- */

// status: 'pending' | 'approved' | 'rejected' | 'none' | 'all'. Returns { owners, counts }.
export const listOwners = (status = 'all') => adminRequest(`/owners?status=${encodeURIComponent(status)}`);

// How many owners are waiting for a decision (polled for the tab badge).
export const getPendingCount = async () => (await adminRequest('/pending-count')).pendingCount;

/* A credential photo needs the admin token, so it is downloaded and shown from a temporary blob URL
   (call URL.revokeObjectURL when done). */
export async function credentialPhotoUrl(ownerId, type) {
  const token = getAdminToken();
  if (!token) throw expired();
  const response = await fetch(`${API_URL}/api/admin/owners/${ownerId}/credentials/${type}/file`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) { clearAdminToken(); throw expired(); }
  if (!response.ok) throw Object.assign(new Error('No photo file.'), { status: response.status });
  return URL.createObjectURL(await response.blob());
}

// decision: 'approved' | 'rejected'; a rejection needs a reason (the owner sees it).
export const decideCredentials = (ownerId, { decision, reason = '' }) =>
  adminRequest(`/owners/${ownerId}/credentials`, { method: 'POST', json: { decision, reason } });

/* ---------- listings & reviews ---------- */

export const listAdminListings = ({ status = 'all', q = '' } = {}) =>
  adminRequest(`/listings?status=${encodeURIComponent(status)}&q=${encodeURIComponent(q)}`);

export const setAdminListingStatus = (listingId, status) =>
  adminRequest(`/listings/${listingId}/status`, { method: 'PATCH', json: { status } });

export const listAdminListingReviews = async (listingId) => (await adminRequest(`/listings/${listingId}/reviews`)).reviews;

export const deleteAdminReview = (reviewId) => adminRequest(`/reviews/${reviewId}`, { method: 'DELETE' });

/* ---------- stats ---------- */

export const getAdminStats = () => adminRequest('/stats');
