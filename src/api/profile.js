/* Profile calls (Edit profile) for owners and students: name, contact number, bio, school/address, social
   links and the profile picture, saved in MySQL (server/routes/accounts.js). */

import { API_URL, request } from './client';

const BASE = { owner: '/owners', boarder: '/boarders' };
const PLACE = { owner: 'address', boarder: 'school' };

// "/api/boarders/3/avatar?v=…" → a URL the browser can load (through the dev proxy, or REACT_APP_API_URL).
const avatarSrc = (url) => (url ? `${API_URL}${url}` : null);

/* An account from the API (login, register, /me, profile saves) → the fields the profile screens use.
   Only the fields the server sent are returned, so a reply without a profile changes nothing else. */
export function profileFromAccount(account, role) {
  if (!account) return {};
  const fields = { name: account.fullName, email: account.email };
  if (account.contactNumber) fields.phone = account.contactNumber;
  const p = account.profile;
  if (!p) return fields;
  return {
    ...fields,
    bio: p.bio ?? '',
    [PLACE[role]]: p[PLACE[role]] ?? '',
    facebook: p.facebook ?? '',
    instagram: p.instagram ?? '',
    messenger: p.messenger ?? '',
    photo: avatarSrc(p.avatarUrl),
  };
}

const accountOf = (role, data) => data[role];

export async function saveMyProfile(role, profile) {
  const data = await request(`${BASE[role]}/me/profile`, {
    method: 'PUT',
    auth: true,
    role,
    json: {
      fullName: profile.name,
      contactNumber: profile.phone,
      bio: profile.bio ?? '',
      [PLACE[role]]: profile[PLACE[role]] ?? '',
      facebook: profile.facebook ?? '',
      instagram: profile.instagram ?? '',
      messenger: profile.messenger ?? '',
    },
  });
  return profileFromAccount(accountOf(role, data), role);
}

export async function uploadMyAvatar(role, file) {
  const body = new FormData();
  body.append('photo', file);
  const data = await request(`${BASE[role]}/me/avatar`, { method: 'POST', auth: true, role, body });
  return profileFromAccount(accountOf(role, data), role);
}

export async function removeMyAvatar(role) {
  const data = await request(`${BASE[role]}/me/avatar`, { method: 'DELETE', auth: true, role });
  return profileFromAccount(accountOf(role, data), role);
}

// { currentPassword, newPassword }. A wrong current password rejects with field 'currentPassword'.
export const changeMyPassword = (role, passwords) =>
  request(`${BASE[role]}/me/password`, { method: 'PUT', auth: true, role, json: passwords });

// Owner: { listings, slotsLeft, boarders, pendingReservations, reviewCount, rating }.
export const getOwnerStats = async () => (await request('/owners/me/stats', { auth: true, role: 'owner' })).stats;
