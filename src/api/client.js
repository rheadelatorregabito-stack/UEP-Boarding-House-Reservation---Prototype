/* Shared HTTP client for the Boardease API (server/index.js).

   Where requests go: with no REACT_APP_API_URL, to the same address the page came from ("/api/…"). In
   development the React dev server forwards /api to Express on port 5000 (src/setupProxy.js), so the app
   works from http://localhost:3000, from a phone at http://192.168.x.x:3000, and through a VS Code Dev
   Tunnel (https://….devtunnels.ms) without a separate backend URL. Set REACT_APP_API_URL (e.g.
   http://localhost:5000) only to call the API directly; one that names localhost is ignored when the page
   is opened from another device, since localhost would then mean that device.

   - request(path, options) sends JSON or FormData to `${API_URL}/api${path}` and returns the parsed JSON.
   - The logged-in account's token is kept here (setSession / getSession / clearSession) and saved in
     localStorage, so App.js can restore the login after a refresh with GET /api/:role/me.
   - When the server answers 401 to a request made with the current session's token (expired or deleted
     session), the token is cleared and the handler registered with onUnauthorized() runs, so the app can
     send the user back to the start screen. A 401 from the login form itself (wrong password) carries no
     token, so it only shows its error message.
   - Each tab remembers its own session. If another tab logs in or out, the saved session no longer matches:
     watchSession() reloads this tab, and requests that need the session are refused until it does, so a tab
     never sends, or clears, another tab's token. */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/* The API base URL: '' (same address as the page, through the dev proxy) unless REACT_APP_API_URL is set. */
export function resolveApiUrl(configured = process.env.REACT_APP_API_URL, location = window.location) {
  if (!configured) return '';
  try {
    const { hostname } = new URL(configured);
    if (LOCAL_HOSTS.has(hostname) && location?.hostname && !LOCAL_HOSTS.has(location.hostname)) return '';
  } catch {
    // Not a full URL (e.g. "/backend"): use it as given.
  }
  return configured.replace(/\/$/, '');
}

export const API_URL = resolveApiUrl();

export const SERVER_DOWN = 'Can’t reach the server. Run "npm run server" and make sure MySQL is started in XAMPP. '
  + '(On a phone: use the same Wi-Fi and allow Node.js through the Windows firewall.)';

const SESSION_KEY = 'boardease:session';

function readStoredSession() {
  try {
    const stored = JSON.parse(window.localStorage.getItem(SESSION_KEY));
    return stored && typeof stored.token === 'string' && typeof stored.role === 'string' ? stored : null;
  } catch {
    return null;
  }
}

// Only the token and which account type it belongs to are stored; account details come from GET /api/:role/me.
// The session this tab's screens belong to (also the only copy when localStorage is disabled or private).
let tabSession = readStoredSession();
let unauthorizedHandler = null;
let changedHandler = null;

function storageWorks() {
  try {
    window.localStorage.getItem(SESSION_KEY);
    return true;
  } catch {
    return false;
  }
}

/* The saved session ({ role: 'owner' | 'boarder', token }) or null. localStorage is the source of truth,
   so a log-out in another tab, or clearing storage, is seen here too. */
export const getSession = () => (storageWorks() ? readStoredSession() : tabSession);

/* This tab's own session, which differs from getSession() after another tab has logged in or out. */
export const getTabSession = () => tabSession;

const changedElsewhere = () => (getSession()?.token ?? null) !== (tabSession?.token ?? null);

/* Call `onChange` (by default: reload the page) when another tab changes the saved session. Returns a
   function that stops watching. */
export function watchSession(onChange = () => window.location.reload()) {
  changedHandler = onChange;
  const onStorage = (event) => {
    // key is null when the other tab cleared all of localStorage.
    if ((event.key === SESSION_KEY || event.key === null) && changedElsewhere()) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener('storage', onStorage);
    if (changedHandler === onChange) changedHandler = null;
  };
}

/* Remember the account that just logged in: `role` is 'owner' or 'boarder'. */
export function setSession({ role, token }) {
  tabSession = { role, token };
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(tabSession));
  } catch {
    // Storage can be disabled or full; the session still works until the page is closed.
  }
}

/* Forget this tab's session. A different session saved since by another tab is left alone. */
export function clearSession() {
  const own = tabSession?.token;
  tabSession = null;
  try {
    const stored = readStoredSession();
    if (stored && stored.token !== own) return;
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}

/* Run `handler(message)` when the current session is rejected with 401. Returns a function that removes it. */
export function onUnauthorized(handler) {
  unauthorizedHandler = handler;
  return () => {
    if (unauthorizedHandler === handler) unauthorizedHandler = null;
  };
}

/* options:
   method   'GET' (default), 'POST', 'PUT', 'PATCH' or 'DELETE'
   token    send this token as "Authorization: Bearer <token>"
   auth     true = send the current session's token (when `token` isn't given)
   role     'owner' | 'boarder': with auth, refuse unless the session is of this account type
   json     a value to send as JSON
   body     a FormData (file uploads) or other raw body, when `json` isn't given
   headers  extra headers */
export async function request(path, {
  method = 'GET', token, auth = false, role, json, body, headers: extraHeaders = {},
} = {}) {
  let authToken = token;
  if (token === undefined && auth) {
    if (changedElsewhere()) {
      changedHandler?.();
      throw apiError('Your log-in changed in another tab. Reload this page.', 409);
    }
    if (role && tabSession && tabSession.role !== role) {
      throw apiError('You are logged in with a different account type.', 403);
    }
    authToken = tabSession?.token;
  }
  const headers = { ...extraHeaders };
  if (authToken) headers.Authorization = `Bearer ${authToken}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`${API_URL}/api${path}`, {
      method,
      headers,
      body: json !== undefined ? JSON.stringify(json) : body,
    });
  } catch {
    throw new Error(SERVER_DOWN);
  }

  const data = await response.json().catch(() => null);

  // Only a rejection of this tab's current token ends the session; a late 401 for an older one changes nothing.
  if (response.status === 401 && authToken && authToken === tabSession?.token) {
    const message = data?.error || 'Your session has expired. Please log in again.';
    clearSession();
    unauthorizedHandler?.(message);
    throw apiError(message, 401);
  }

  if (!data) throw new Error(SERVER_DOWN);
  if (!response.ok) throw apiError(data.error || `Request failed (${response.status})`, response.status, data.field);
  return data;
}

/* An Error with the HTTP `status` and, when the server names one, the form `field` it is about
   (e.g. 'code' or 'password'), so a form can show the message next to the right input. */
function apiError(message, status, field) {
  return Object.assign(new Error(message), { status, ...(field && { field }) });
}
