/* Review and review-request calls to the Boardease API (server/routes/reviews.js). Student and owner calls
   send the logged-in account's token (auth: true). */

import { request } from './client';

const AVATAR_COLORS = ['#1d4ed8', '#e5383b', '#16a34a', '#0b1b4d', '#f59e0b'];
const colorFor = (name = '') => AVATAR_COLORS[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];

/* "Just now", "5 days ago", "2 weeks ago", "3 months ago" … from a date the server sent. */
export function timeAgo(date, now = Date.now()) {
  const seconds = Math.max(0, (now - new Date(date).getTime()) / 1000);
  const steps = [[60, 'minute', 60], [3600, 'hour', 24], [86400, 'day', 7], [604800, 'week', 4.35], [2629800, 'month', 12], [31557600, 'year', Infinity]];
  if (seconds < 60) return 'Just now';
  for (const [size, unit, max] of steps) {
    const n = Math.floor(seconds / size);
    if (n < max || max === Infinity) return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  }
  return '';
}

/* API review → the shape the screens use: author (name), color, when, rating, text, tags, mine. */
export const toReview = (r) => ({
  id: r.id,
  listingId: r.listingId,
  listing: r.listing,
  author: r.author.name,
  color: colorFor(r.author.name),
  when: timeAgo(r.createdAt),
  rating: r.rating,
  text: r.body,
  tags: r.tags,
  mine: r.mine,
});

/* A listing's reviews (newest first) and summary { total, average, breakdown: counts for 5…1 stars }. */
export async function getListingReviews(listingId) {
  const data = await request(`/listings/${listingId}/reviews`, { auth: true });
  return { reviews: data.reviews.map(toReview), summary: { ...data.summary, average: data.summary.average ?? 0 } };
}

/* ---------- student ---------- */

export const requestReview = async (listingId) =>
  (await request(`/listings/${listingId}/review-requests`, { method: 'POST', auth: true })).request;

// The student's request status for each listing they asked about: { [listingId]: 'pending' | 'accepted' | … }.
export async function getMyReviewRequests() {
  const { requests } = await request('/boarders/me/review-requests', { auth: true });
  return Object.fromEntries(requests.map((r) => [r.listingId, r.status]));
}

export const submitReview = async (listingId, { rating, tags, text }) => toReview((await request(
  `/listings/${listingId}/reviews`, { method: 'POST', auth: true, json: { rating, tags, body: text } })).review);

export const getMyReviews = async () => (await request('/boarders/me/reviews', { auth: true })).reviews.map(toReview);

export const deleteReview = (reviewId) => request(`/reviews/${reviewId}`, { method: 'DELETE', auth: true });

/* ---------- owner ---------- */

// Pending requests for the owner's listings: [{ id, listing: { id, name }, boarder: { name }, createdAt }].
export async function getOwnerReviewRequests() {
  const { requests } = await request('/owners/me/review-requests', { auth: true });
  return requests.map((r) => ({ ...r, when: timeAgo(r.createdAt) }));
}

export const answerReviewRequest = async (requestId, status) =>
  (await request(`/review-requests/${requestId}`, { method: 'PATCH', auth: true, json: { status } })).request;
