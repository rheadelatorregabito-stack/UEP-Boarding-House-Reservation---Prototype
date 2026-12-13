/* In-memory stand-in for the profile API (jest.mock('./api/profile')): saves what it is sent for the
   logged-in account, normalizes social links like the server, and turns an uploaded picture into an avatar
   URL. The accounts fakes send the saved profile back with log-in and /me (__profileOf). */

import { getSession } from '../client';
import { __changeBoarderPassword } from '../boarders';
import { __ownerStats } from '../listings';
import { __changeOwnerPassword, __ownerIdForToken } from '../owners';
import { __ownerBoarderCount } from '../reservations';

const { normalizeSocialLink, SOCIAL_PLATFORMS } = jest.requireActual('../../utils/socialLinks');
const { profileFromAccount } = jest.requireActual('../profile');

let saved = {};
let version = 0;
export function __resetFakeProfiles() { saved = {}; version = 0; }

const token = () => getSession()?.token;
// The account fields a saved profile changes, in the shape the server sends them.
export const __accountProfile = (accountToken, place) => {
  const p = saved[accountToken];
  if (!p) return {};
  return {
    fullName: p.name,
    contactNumber: p.phone,
    profile: {
      bio: p.bio, [place]: p[place], facebook: p.facebook, instagram: p.instagram, messenger: p.messenger, avatarUrl: p.photo,
    },
  };
};
const store = (changes) => {
  const next = { ...saved[token()], ...changes };
  saved[token()] = next;
  return { ...next };
};

const fail = (status, message, field) => Promise.reject(Object.assign(new Error(message), { status, field }));

export { profileFromAccount };

export async function saveMyProfile(role, profile) {
  if (!profile.name?.trim()) return fail(400, 'Enter your full name.', 'name');
  const links = {};
  for (const { key } of SOCIAL_PLATFORMS) {
    const { url, error } = normalizeSocialLink(key, profile[key]);
    if (error) return fail(400, error, key);
    links[key] = url;
  }
  return store({ ...profile, ...links });
}

export async function uploadMyAvatar(role, file) {
  version += 1;
  return store({ photo: `/api/${role}s/1/avatar?v=${version}&name=${file.name}` });
}

export async function removeMyAvatar(role) {
  return store({ photo: null });
}

export async function changeMyPassword(role, { currentPassword, newPassword }) {
  const change = role === 'owner' ? __changeOwnerPassword : __changeBoarderPassword;
  if (!change(token(), currentPassword, newPassword)) return fail(400, 'Your current password isn’t right.', 'currentPassword');
  return { ok: true };
}

export async function getOwnerStats() {
  const ownerId = __ownerIdForToken(token());
  if (!ownerId) return fail(401, 'Please log in again.');
  return { ...__ownerStats(ownerId), boarders: __ownerBoarderCount(ownerId) };
}
