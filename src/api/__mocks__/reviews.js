/* In-memory stand-in for the reviews API (jest.mock('./api/reviews')), with the server's rules
   (server/routes/reviews.js): a review needs a request the listing's owner accepted, one review per
   student per listing, and only the listing's owner answers requests. Seed data matches database/seed.sql. */

import { getSession } from '../client';
import { __boarderForToken } from '../boarders';
import { __ownerIdForToken } from '../owners';
import { __listingInfo } from '../listings';

const { toReview, timeAgo } = jest.requireActual('../reviews');

const DAY = 86400000;
// [listing id (see ./listings.js), reviewer, rating, text, tags, days ago]
const SEED = [
  [1, 'Maria Santos', 5, 'Very clean and the owner is super approachable. Walking distance to UEP!', ['Clean', 'Friendly owner', 'Near UEP'], 14],
  [1, 'Angel Mae Pascual', 5, 'Safe and quiet, perfect for studying. Curfew is strict but fair.', ['Safe'], 30],
  [1, 'Kevin Lim', 4, 'Spacious room and water is always available. Would love faster WiFi.', ['Clean'], 60],
  [1, 'John Paul Dela Cruz', 4, 'Good value for the price. Friendly housemates.', ['Good value'], 90],
  [3, 'Carlo Mendoza', 5, 'Right beside the main gate — I wake up 10 minutes before class.', ['Near UEP'], 7],
  [3, 'Rica Bautista', 4, 'Private CR is a big plus. Kitchenette is small but enough.', ['Clean'], 30],
];

let reviews = [];
let requests = [];
let nextId = 1;

export function __resetFakeReviews() {
  nextId = 1;
  reviews = SEED.map(([listingId, author, rating, body, tags, daysAgo], i) => ({
    id: nextId++, listingId, boarderId: 1000 + i, author, rating, body, tags, createdAt: new Date(Date.now() - daysAgo * DAY),
  }));
  requests = reviews.map((r) => ({ id: nextId++, listingId: r.listingId, boarderId: r.boarderId, boarderName: r.author, status: 'reviewed', createdAt: r.createdAt }));
  // Maria's request to review the Annex (listing 2) waits for the owner, as in seed.sql.
  requests.push({ id: nextId++, listingId: 2, boarderId: 1000, boarderName: 'Maria Santos', status: 'pending', createdAt: new Date(Date.now() - DAY) });
}
__resetFakeReviews();

const fail = (status, message, field) => Promise.reject(Object.assign(new Error(message), { status, ...(field && { field }) }));
const token = () => getSession()?.token;
const asApi = (r, viewerId) => {
  const listing = __listingInfo(r.listingId);
  return {
    id: r.id, listingId: r.listingId, listing: { id: r.listingId, name: listing?.name, slug: listing?.slug },
    author: { name: r.author }, rating: r.rating, body: r.body, tags: r.tags, createdAt: r.createdAt, mine: r.boarderId === viewerId,
  };
};

export async function getListingReviews(listingId) {
  const listing = __listingInfo(listingId);
  if (!listing) return fail(404, 'This listing isn’t available. It may have been removed or archived.');
  const viewer = __boarderForToken(token());
  const mine = reviews.filter((r) => r.listingId === Number(listingId)).sort((a, b) => b.createdAt - a.createdAt);
  const breakdown = [5, 4, 3, 2, 1].map((stars) => mine.filter((r) => r.rating === stars).length);
  const average = mine.length ? Math.round((mine.reduce((s, r) => s + r.rating, 0) / mine.length) * 10) / 10 : 0;
  return { reviews: mine.map((r) => toReview(asApi(r, viewer?.id))), summary: { total: mine.length, average, breakdown } };
}

const student = () => __boarderForToken(token());

export async function requestReview(listingId) {
  const me = student();
  if (!me) return fail(401, 'Please log in again.');
  const existing = requests.find((q) => q.listingId === Number(listingId) && q.boarderId === me.id);
  if (existing?.status === 'declined') return fail(409, 'The owner declined your review request for this boarding house.');
  if (existing) return existing;
  const request = { id: nextId++, listingId: Number(listingId), boarderId: me.id, boarderName: me.name, status: 'pending', createdAt: new Date() };
  requests.push(request);
  return request;
}

export async function getMyReviewRequests() {
  const me = student();
  if (!me) return fail(401, 'Please log in again.');
  return Object.fromEntries(requests.filter((q) => q.boarderId === me.id).map((q) => [q.listingId, q.status]));
}

export async function submitReview(listingId, { rating, tags = [], text }) {
  const me = student();
  if (!me) return fail(401, 'Please log in again.');
  const request = requests.find((q) => q.listingId === Number(listingId) && q.boarderId === me.id);
  if (request?.status !== 'accepted') return fail(request?.status === 'reviewed' ? 409 : 403, 'You can’t review this boarding house right now.');
  if (!(rating >= 1 && rating <= 5)) return fail(400, 'Choose a rating from 1 to 5 stars.', 'rating');
  const review = { id: nextId++, listingId: Number(listingId), boarderId: me.id, author: me.name, rating, body: text, tags, createdAt: new Date() };
  reviews.push(review);
  request.status = 'reviewed';
  return toReview(asApi(review, me.id));
}

export async function getMyReviews() {
  const me = student();
  if (!me) return fail(401, 'Please log in again.');
  return reviews.filter((r) => r.boarderId === me.id).map((r) => toReview(asApi(r, me.id)));
}

export async function deleteReview(reviewId) {
  const me = student();
  const review = reviews.find((r) => r.id === reviewId);
  if (!review) return fail(404, 'Review not found.');
  if (review.boarderId !== me?.id) return fail(403, 'You can delete only your own reviews.');
  reviews = reviews.filter((r) => r !== review);
  const request = requests.find((q) => q.listingId === review.listingId && q.boarderId === me.id);
  if (request) request.status = 'accepted';
  return { ok: true };
}

export async function getOwnerReviewRequests() {
  const ownerId = __ownerIdForToken(token());
  if (!ownerId) return fail(401, 'Please log in again.');
  return requests
    .filter((q) => q.status === 'pending' && __listingInfo(q.listingId)?.ownerId === ownerId)
    .map((q) => ({
      id: q.id, listingId: q.listingId, listing: { id: q.listingId, name: __listingInfo(q.listingId).name },
      boarder: { id: q.boarderId, name: q.boarderName }, status: q.status, createdAt: q.createdAt, when: timeAgo(q.createdAt),
    }));
}

export async function answerReviewRequest(requestId, status) {
  const ownerId = __ownerIdForToken(token());
  const request = requests.find((q) => q.id === requestId);
  if (!request) return fail(404, 'Review request not found.');
  if (__listingInfo(request.listingId)?.ownerId !== ownerId) return fail(403, 'This review request is for another owner’s listing.');
  if (request.status !== 'pending') return fail(409, `This request was already ${request.status}.`);
  request.status = status;
  return request;
}

export { timeAgo, toReview };
