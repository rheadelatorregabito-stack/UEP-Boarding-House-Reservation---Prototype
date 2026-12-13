/* Reservation calls to the Boardease API (server/routes/reservations.js). Every call sends the logged-in
   account's token (auth: true). */

import { request } from './client';

/* ---------- student ---------- */

export const createReservation = async (listingId, { moveInDate, note }) => (await request(
  `/listings/${listingId}/reservations`, { method: 'POST', auth: true, json: { moveInDate, note } })).reservation;

export const getMyReservations = async () =>
  (await request('/boarders/me/reservations', { auth: true })).reservations;

export const cancelReservation = async (reservationId) =>
  (await request(`/reservations/${reservationId}/cancel`, { method: 'POST', auth: true })).reservation;

/* ---------- owner ---------- */

// Pending and approved reservations for the owner's listings, oldest first.
export const getOwnerReservations = async () =>
  (await request('/owners/me/reservations', { auth: true })).reservations;

export const answerReservation = async (reservationId, status) => (await request(
  `/reservations/${reservationId}`, { method: 'PATCH', auth: true, json: { status } })).reservation;
