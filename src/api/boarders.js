/* Student (boarder) account calls to the Boardease API. Same server and rules as owners; the HTTP
   details (server address, tokens, errors, 401 handling) live in ./client.js. */

import { request } from './client';

export const getBoarderMe = (token) => request('/boarders/me', { token });

export const registerBoarder = ({ fullName, email, contactNumber, password }) =>
  request('/boarders/register', { method: 'POST', json: { fullName, email, contactNumber, password } });

export const loginBoarder = ({ email, password }) =>
  request('/boarders/login', { method: 'POST', json: { email, password } });

/* Password reset: send a code (printed in the server terminal), check it, then save the new password. */
export const requestBoarderResetCode = (email) =>
  request('/boarders/forgot-password', { method: 'POST', json: { email } });

export const verifyBoarderResetCode = ({ email, code }) =>
  request('/boarders/verify-reset-code', { method: 'POST', json: { email, code } });

export const resetBoarderPassword = ({ email, code, password }) =>
  request('/boarders/reset-password', { method: 'POST', json: { email, code, password } });

export const logoutBoarder = (token) =>
  request('/boarders/logout', { method: 'POST', token }).catch(() => {});
