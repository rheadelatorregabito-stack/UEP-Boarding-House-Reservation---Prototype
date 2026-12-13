/* In-memory stand-in for the reservations API (jest.mock('./api/reservations')), with the server's rules
   (server/routes/reservations.js): one active reservation per student per listing, only the listing's owner
   answers, and approving takes a slot while cancelling an approved one gives it back. */

import { getSession } from '../client';
import { __boarderForToken } from '../boarders';
import { __ownerIdForToken } from '../owners';
import { __changeSlots, __listingInfo } from '../listings';

let reservations = [];
let nextId = 1;

export function __resetFakeReservations() {
  reservations = [];
  nextId = 1;
}

const fail = (status, message) => Promise.reject(Object.assign(new Error(message), { status }));
const token = () => getSession()?.token;
const student = () => __boarderForToken(token());
const active = (r) => r.status === 'pending' || r.status === 'approved';
const asApi = (r) => ({ ...r, listing: { id: r.listingId, name: __listingInfo(r.listingId)?.name }, boarder: { ...r.boarder } });

export async function createReservation(listingId, { moveInDate, note = '' }) {
  const me = student();
  if (!me) return fail(401, 'Please log in again.');
  const listing = __listingInfo(listingId);
  if (!listing) return fail(404, 'This listing isn’t available. It may have been removed or archived.');
  if (reservations.some((r) => r.listingId === Number(listingId) && r.boarder.id === me.id && active(r))) {
    return fail(409, 'You already have a reservation for this boarding house.');
  }
  if (listing.slotsLeft < 1) return fail(409, 'This boarding house is fully booked.');
  const reservation = {
    id: nextId++, listingId: Number(listingId), boarder: { id: me.id, name: me.name, contactNumber: '09171234567' },
    status: 'pending', moveInDate, note, createdAt: new Date(),
  };
  reservations.push(reservation);
  return asApi(reservation);
}

export async function getMyReservations() {
  const me = student();
  if (!me) return fail(401, 'Please log in again.');
  return reservations.filter((r) => r.boarder.id === me.id).reverse().map(asApi);
}

export async function cancelReservation(reservationId) {
  const me = student();
  const reservation = reservations.find((r) => r.id === reservationId);
  if (!reservation) return fail(404, 'Reservation not found.');
  if (reservation.boarder.id !== me?.id) return fail(403, 'You can cancel only your own reservations.');
  if (!active(reservation)) return fail(409, `This reservation was already ${reservation.status}.`);
  if (reservation.status === 'approved') __changeSlots(reservation.listingId, 1);
  reservation.status = 'cancelled';
  return asApi(reservation);
}

export async function getOwnerReservations() {
  const ownerId = __ownerIdForToken(token());
  if (!ownerId) return fail(401, 'Please log in again.');
  return reservations.filter((r) => active(r) && __listingInfo(r.listingId)?.ownerId === ownerId).map(asApi);
}

export async function answerReservation(reservationId, status) {
  const ownerId = __ownerIdForToken(token());
  const reservation = reservations.find((r) => r.id === reservationId);
  if (!reservation) return fail(404, 'Reservation not found.');
  const listing = __listingInfo(reservation.listingId);
  if (listing?.ownerId !== ownerId) return fail(403, 'This reservation is for another owner’s listing.');
  if (reservation.status !== 'pending') return fail(409, `This reservation was already ${reservation.status}.`);
  if (status === 'approved') {
    if (listing.slotsLeft < 1) return fail(409, 'This boarding house is full. Decline the request or add a slot first.');
    __changeSlots(reservation.listingId, -1);
  }
  reservation.status = status;
  return asApi(reservation);
}

export const __ownerBoarderCount = (ownerId) => new Set(reservations
  .filter((r) => r.status === 'approved' && __listingInfo(r.listingId)?.ownerId === ownerId)
  .map((r) => r.boarder.id)).size;
