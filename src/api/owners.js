/* Owner account and credential calls to the Boardease API. The HTTP details (server address,
   tokens, errors, 401 handling) live in ./client.js. */

import { request } from './client';

export const getOwnerStatus = (token) => request('/owners/me', { token });

export const registerOwner = ({ fullName, email, contactNumber, password }) =>
  request('/owners/register', { method: 'POST', json: { fullName, email, contactNumber, password } });

export const loginOwner = ({ email, password }) =>
  request('/owners/login', { method: 'POST', json: { email, password } });

/* Password reset: send a code (printed in the server terminal), check it, then save the new password. */
export const requestOwnerResetCode = (email) =>
  request('/owners/forgot-password', { method: 'POST', json: { email } });

export const verifyOwnerResetCode = ({ email, code }) =>
  request('/owners/verify-reset-code', { method: 'POST', json: { email, code } });

export const resetOwnerPassword = ({ email, code, password }) =>
  request('/owners/reset-password', { method: 'POST', json: { email, code, password } });

export const logoutOwner = (token) =>
  request('/owners/logout', { method: 'POST', token }).catch(() => {});

/* `documents` comes from SendCredentials: [{ field: 'validId' | 'businessPermit', file }]. */
export const uploadCredentials = (token, documents) => {
  const body = new FormData();
  documents.forEach(({ field, file }) => body.append(field, file));
  return request('/owners/me/credentials', { method: 'POST', token, body });
};
