import {
  clearSession, getSession, onUnauthorized, request, setSession,
} from './client';

const respond = (status, data) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(data),
  });
};

afterEach(() => {
  clearSession();
  onUnauthorized(() => {})(); // remove any handler a test registered
  delete global.fetch;
});

test('sends JSON and the session token when asked, and returns the parsed response', async () => {
  setSession({ role: 'owner', token: 'a'.repeat(64) });
  respond(200, { ok: true });

  await expect(request('/owners/me/listings', { method: 'PATCH', auth: true, json: { name: 'X' } }))
    .resolves.toEqual({ ok: true });

  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toBe('/api/owners/me/listings');
  expect(options.method).toBe('PATCH');
  expect(options.headers).toEqual({ Authorization: `Bearer ${'a'.repeat(64)}`, 'Content-Type': 'application/json' });
  expect(options.body).toBe('{"name":"X"}');
});

test('a 401 on the current session clears the saved token and runs the logout handler', async () => {
  const token = 'b'.repeat(64);
  setSession({ role: 'boarder', token });
  expect(JSON.parse(localStorage.getItem('boardease:session'))).toEqual({ role: 'boarder', token });
  const handler = jest.fn();
  onUnauthorized(handler);
  respond(401, { error: 'Your session has expired. Please log in again.' });

  await expect(request('/boarders/me', { token })).rejects.toThrow('Your session has expired');
  expect(handler).toHaveBeenCalledWith('Your session has expired. Please log in again.');
  expect(getSession()).toBeNull();
  expect(localStorage.getItem('boardease:session')).toBeNull();
});

test('a 401 from the login form (no token) only shows its error', async () => {
  setSession({ role: 'owner', token: 'c'.repeat(64) });
  const handler = jest.fn();
  onUnauthorized(handler);
  respond(401, { error: 'Incorrect email or password.' });

  await expect(request('/owners/login', { method: 'POST', json: {} })).rejects.toThrow('Incorrect email or password.');
  expect(handler).not.toHaveBeenCalled();
  expect(getSession()).not.toBeNull();
});

test('an unreachable server gives the "start the server" message', async () => {
  global.fetch = jest.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  await expect(request('/health')).rejects.toThrow(/npm run server/);
});

describe('API address', () => {
  const page = (url) => new URL(url);
  const { resolveApiUrl } = jest.requireActual('./client');

  test('without REACT_APP_API_URL, requests go to the page\'s own address (dev proxy → Express)', () => {
    expect(resolveApiUrl(undefined, page('http://localhost:3000/'))).toBe('');
    expect(resolveApiUrl('', page('https://abc123-3000.asse.devtunnels.ms/own'))).toBe('');
  });

  test('a REACT_APP_API_URL on localhost is used on this computer only', () => {
    expect(resolveApiUrl('http://localhost:5000/', page('http://localhost:3000/'))).toBe('http://localhost:5000');
    expect(resolveApiUrl('http://localhost:5000', page('http://192.168.100.33:3000/'))).toBe('');
    expect(resolveApiUrl('http://localhost:5000', page('https://abc123-3000.asse.devtunnels.ms/'))).toBe('');
    expect(resolveApiUrl('https://api.example.com', page('http://192.168.100.33:3000/'))).toBe('https://api.example.com');
  });
});
