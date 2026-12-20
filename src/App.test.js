import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import Root from './Root';
import { __lastResetCode as lastOwnerCode, __resetFakeServer, __setOwnerCredentials } from './api/owners';
import { __lastResetCode as lastBoarderCode, __resetFakeBoarders } from './api/boarders';
import { __resetFakeListings } from './api/listings';
import { __resetFakeReviews } from './api/reviews';
import { __resetFakeReservations } from './api/reservations';
import { __receive, __resetFakeMessages } from './api/messages';
import { __acceptSavedAdminToken, __expireAdminSessions, __resetFakeAdmin, __submitCredentials } from './api/admin';
import { __resetFakeProfiles } from './api/profile';

// Accounts and listings live in the MySQL database; the tests use the in-memory fakes in api/__mocks__.
jest.mock('./api/owners');
jest.mock('./api/boarders');
jest.mock('./api/listings');
jest.mock('./api/reviews');
jest.mock('./api/reservations');
jest.mock('./api/messages');
jest.mock('./api/admin');
jest.mock('./api/profile');

// A fresh router per render, so every test (and every simulated refresh) starts at '/'.
// Root picks the student/owner app or the standalone admin console (/admin) by address.
const renderApp = (path = '/') => render(<MemoryRouter initialEntries={[path]}><Root /></MemoryRouter>);

// The admin console is loaded on demand (React.lazy in Root.js); load it once up front so the first admin
// test doesn't spend its waiting time on the import.
beforeAll(() => import('./components/Admin/AdminApp'));

beforeAll(() => {
  // jsdom does not implement scrolling.
  window.scrollTo = () => {};
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  localStorage.clear();
  __resetFakeServer();
  __resetFakeBoarders();
  __resetFakeListings();
  __resetFakeReviews();
  __resetFakeReservations();
  __resetFakeMessages();
  __resetFakeAdmin();
  __resetFakeProfiles();
  window.confirm = () => true;
});

const logIn = async (role, email, password = 'secret123') => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`log in as ${role}`, 'i') }));
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  await screen.findByRole('navigation', { name: 'Main' });
};

// The Home feed has loaded its listings from the (fake) API.
const feedLoaded = () => screen.findByRole('article', { name: "Sampaguita Girls' Boarding House" });

const logOut = () => fireEvent.click(screen.getByRole('button', { name: /log ?out/i }));

const goTo = (page) =>
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: page }));

const chatList = () => within(screen.getByRole('complementary', { name: 'Conversations' }));
// Opens a chat and waits for its messages to arrive from the (fake) API.
const openChat = async (contact) => {
  await screen.findByRole('complementary', { name: 'Conversations' });
  fireEvent.click(await chatList().findByRole('button', { name: new RegExp(contact) }));
  await waitFor(() => expect(activeChat().queryByText('Loading messages…')).not.toBeInTheDocument());
};
const activeChat = () => within(screen.getByRole('region', { name: /conversation with/i }));

// Sends and waits until the message box is free again.
const sendMessage = async (text) => {
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: text } });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await activeChat().findByText(text);
};

test('a boarder logs in and sees their name in the top bar and chat greetings', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');

  expect(screen.getByText('Ana Reyes')).toBeInTheDocument();

  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  expect(activeChat().getByText(/Hello Ana Reyes!/)).toBeInTheDocument();
});

test('a registered account must use its password', async () => {
  renderApp();
  fireEvent.click(screen.getByRole('button', { name: /log in as boarder/i }));
  fireEvent.click(screen.getByRole('button', { name: /create (an )?account|sign up|register/i }));

  fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Ana Reyes' } });
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'ana.new@uep.edu.ph' } });
  fireEvent.change(screen.getByLabelText(/contact number/i), { target: { value: '09171234567' } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret123' } });
  fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: /create account/i }));
  expect(await screen.findByText(/account created for ana\.new@uep\.edu\.ph/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'wrong-password' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  expect(await screen.findByText(/incorrect email or password/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
});

test('messages between a boarder and the owner reach both inboxes', async () => {
  renderApp();

  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  await sendMessage('Can I move in on June 1?');
  await openChat('Ramon Abella');
  await sendMessage('A question only for Villa Marites');
  logOut();

  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/messages/i);
  expect(screen.queryByText(/only for Villa Marites/)).not.toBeInTheDocument();
  await openChat('Ana Reyes');
  expect(activeChat().getByText('Can I move in on June 1?')).toBeInTheDocument();
  await sendMessage('Yes, June 1 works!');
  logOut();

  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  expect(activeChat().getByText('Yes, June 1 works!')).toBeInTheDocument();
});

test('messages are still there after a page refresh', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  await sendMessage('Saved before refresh');

  cleanup();
  renderApp(); // the refresh keeps the student logged in (saved session)

  await screen.findByRole('navigation', { name: 'Main' });
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  expect(activeChat().getByText('Saved before refresh')).toBeInTheDocument();
});

const autoReplies = () => activeChat()
  .queryAllByText((_, bubble) => bubble.tagName === 'P' && bubble.textContent.startsWith('Auto-reply'))
  .map((bubble) => bubble.textContent);

test('the auto-reply answers quick replies from the listing details', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await feedLoaded();
  goTo(/messages/i);
  await openChat('Ramon Abella');

  fireEvent.click(screen.getByRole('button', { name: 'Is there a vacant slot?' }));
  await waitFor(() => expect(autoReplies()).toHaveLength(1));
  fireEvent.click(screen.getByRole('button', { name: 'How much is the monthly rent?' }));
  await waitFor(() => expect(autoReplies()).toHaveLength(2));
  fireEvent.click(screen.getByRole('button', { name: 'What are the payment terms?' }));
  await waitFor(() => expect(autoReplies()).toHaveLength(3));
  fireEvent.click(screen.getByRole('button', { name: 'Can I schedule a visit?' }));
  await waitFor(() => expect(autoReplies()).toHaveLength(4));

  const replies = autoReplies();
  expect(replies).toHaveLength(4);
  expect(replies[0]).toMatch(/Villa Marites Rooms has 1 slot left out of 8/);
  expect(replies[1]).toMatch(/Rent at Villa Marites Rooms is ₱2,500 per month/);
  expect(replies[2]).toMatch(/Deposit, advance and due dates are set by Ramon Abella/);
  expect(replies[3]).toMatch(/Ramon Abella will reply here to confirm a day and time for your visit/);
});

test('the auto-reply answers typed questions, and only when it knows the answer', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await feedLoaded();
  goTo(/messages/i);
  await openChat('Ramon Abella');

  await sendMessage('Hi po, good morning!');
  expect(autoReplies()).toHaveLength(0);

  await sendMessage('Is a room still available, and is WiFi included?');
  const replies = autoReplies();
  expect(replies).toHaveLength(2);
  expect(replies[0]).toMatch(/slot left/);
  expect(replies[1]).toMatch(/Villa Marites Rooms offers: .*Free WiFi/);
});

test('auto-replies in a chat with the owner also reach the owner, who gets none of their own', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  await sendMessage('How much is the rent?');
  logOut();

  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/messages/i);
  await openChat('Ana Reyes');
  expect(activeChat().getByText('How much is the rent?')).toBeInTheDocument();
  expect(autoReplies()).toHaveLength(1);

  await sendMessage('Rent is ₱1,800, how much can you pay as deposit?');
  expect(autoReplies()).toHaveLength(1);
});

test('a reply that arrives while the chat is open appears without a refresh', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  __receive('Lourdes Cabal', 'You can visit on Saturday.');
  expect(await activeChat().findByText('You can visit on Saturday.', {}, { timeout: 5000 })).toBeInTheDocument();
});

test('an owner whose credentials are not approved can read messages but not send them', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  goTo(/messages/i);
  await openChat('Lourdes Cabal');
  logOut();

  __setOwnerCredentials('lourdes.cabal@email.com', 'pending');
  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/messages/i);
  await openChat('Ana Reyes');
  expect(screen.getByText(/once the admin approves your credentials/)).toBeInTheDocument();
  expect(screen.getByLabelText('Message')).toBeDisabled();
});

// The fake camera starts only when a test calls turnOnCamera(), inside act(), so React sees the update.
let pendingCameras = [];
const turnOnCamera = async () => {
  await screen.findByRole('heading', { name: 'Send your credentials' });
  await act(async () => {
    pendingCameras.splice(0).forEach((start) => start());
  });
  expect(screen.getByText('Camera on')).toBeInTheDocument();
};

const mockCamera = () => {
  pendingCameras = [];
  const track = { stop: () => {}, addEventListener: () => {} };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: () => new Promise((resolve) => pendingCameras.push(() => resolve(stream))) },
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', { configurable: true, get: () => 640 });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', { configurable: true, get: () => 480 });
  HTMLCanvasElement.prototype.getContext = () => ({
    drawImage: () => {},
    // A sharp black-and-white pattern, so the photo quality check passes.
    getImageData: (x, y, w, h) => ({
      data: Uint8ClampedArray.from({ length: w * h * 4 }, (_, i) => (Math.floor(i / 4) % 2 ? 0 : 255)),
    }),
  });
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,AAAA';
  global.fetch = async () => ({ blob: async () => new Blob(['photo'], { type: 'image/jpeg' }) });
};

// Photograph both documents (the camera moves on to the permit by itself), then send them.
const captureAndSendCredentials = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Capture Valid ID' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Capture Business Permit' }));
  const send = screen.getByRole('button', { name: /^send credentials/i });
  await waitFor(() => expect(send).toBeEnabled());
  fireEvent.click(send);
};

const submitOwnerLogin = () => {
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'pedro.cruz@email.com' } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
};

test('without a live camera (plain http on a phone), the owner uploads both photos instead', async () => {
  mockCamera();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined }); // no getUserMedia
  const decoded = [];
  window.createImageBitmap = async (file) => { decoded.push(file.name); return { width: 2000, height: 1500, close: () => {} }; };
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: /log in as owner/i }));
  submitOwnerLogin();
  expect(await screen.findByText(/Live camera isn’t available here/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /take photo of valid id/i })).toBeInTheDocument();

  // Not an image: refused with a clear message.
  const pick = (label, file) => fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } });
  pick('Choose a photo of your Valid ID', new File(['x'], 'notes.pdf', { type: 'application/pdf' }));
  expect(await screen.findByText('Choose a photo (JPG or PNG).')).toBeInTheDocument();

  pick('Choose a photo of your Valid ID', new File(['id'], 'id.jpg', { type: 'image/jpeg' }));
  // Like the camera, the screen moves on to the permit by itself.
  expect(await screen.findByRole('button', { name: 'Valid ID: captured' })).toBeInTheDocument();
  pick('Take a photo of your Business Permit', new File(['permit'], 'permit.jpg', { type: 'image/jpeg' }));
  expect(await screen.findByText(/Cropped to the document’s shape/)).toBeInTheDocument();

  const send = screen.getByRole('button', { name: /^send credentials/i });
  await waitFor(() => expect(send).toBeEnabled());
  expect(decoded).toEqual(['id.jpg', 'permit.jpg']);
  fireEvent.click(send);
  expect(await screen.findByRole('heading', { name: 'Credentials sent!' }, { timeout: 3000 })).toBeInTheDocument();
  delete window.createImageBitmap;
});

test('a new owner must send credentials before reaching the dashboard', async () => {
  mockCamera();
  renderApp();

  fireEvent.click(screen.getByRole('button', { name: /log in as owner/i }));
  submitOwnerLogin();
  await turnOnCamera();
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
  expect(screen.getByRole('button', { name: /^log in$/i })).toBeInTheDocument();

  submitOwnerLogin();
  await turnOnCamera();
  expect(screen.getByRole('button', { name: /^send credentials/i })).toBeDisabled(); // both photos needed
  await captureAndSendCredentials();

  expect(await screen.findByRole('heading', { name: 'Credentials sent!' }, { timeout: 3000 })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /continue/i }));
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();

  logOut();
  await logIn('owner', 'pedro.cruz@email.com');
  goTo(/profile/i);
  expect(screen.getByText('Credentials under review')).toBeInTheDocument();
});

const registerOwner = async ({ name, email, password }) => {
  fireEvent.click(screen.getByRole('button', { name: /log in as owner/i }));
  fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
  fireEvent.change(screen.getByLabelText(/^full name$/i), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^contact number$/i), { target: { value: '09171234567' } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: password } });
  fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: /^create account$/i }));
};

test('a newly registered owner goes straight to the camera step, then the dashboard', async () => {
  mockCamera();
  renderApp();

  await registerOwner({ name: 'Rosa Villanueva', email: 'rosa@email.com', password: 'boarding1' });
  await turnOnCamera();

  await captureAndSendCredentials();
  fireEvent.click(await screen.findByRole('button', { name: /continue/i }, { timeout: 3000 }));

  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  expect(screen.getAllByText('Rosa Villanueva').length).toBeGreaterThan(0);
});

test('an owner can reset a forgotten password with a verification code', async () => {
  mockCamera();
  renderApp();
  await registerOwner({ name: 'Rosa Villanueva', email: 'rosa@email.com', password: 'boarding1' });
  await turnOnCamera();
  fireEvent.click(screen.getByRole('button', { name: 'Go back' }));

  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'rosa@email.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

  // The code is never shown in the app; the server prints it (the fake server keeps it for the test).
  expect(await screen.findByText(/printed in the terminal/i)).toBeInTheDocument();
  const code = lastOwnerCode('rosa@email.com');
  expect(code).toMatch(/^\d{6}$/);
  expect(screen.queryByText(code)).not.toBeInTheDocument();

  const wrong = code === '000000' ? '111111' : '000000';
  fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: wrong } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  expect(await screen.findByText(/that code isn’t right\. 4 tries left/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  await screen.findByLabelText('New password');

  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'short' } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'short' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
  expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'newpass123' } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'newpass123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Back to log in' }));

  expect(screen.getByText(/your password has been updated/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/^email$/i)).toHaveValue('rosa@email.com');

  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'boarding1' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  expect(await screen.findByText(/incorrect email or password/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'newpass123' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  await turnOnCamera();
});

test('a boarder can reset a forgotten password with the same three steps', async () => {
  renderApp();
  fireEvent.click(screen.getByRole('button', { name: /log in as boarder/i }));
  fireEvent.click(screen.getByRole('button', { name: /create (an )?account/i }));
  fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Ana Reyes' } });
  fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'ana.new@uep.edu.ph' } });
  fireEvent.change(screen.getByLabelText(/contact number/i), { target: { value: '09171234567' } });
  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret123' } });
  fireEvent.change(screen.getByLabelText(/^confirm password$/i), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: /create account/i }));
  await screen.findByText(/account created for/i);

  fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
  expect(screen.getByText('BOARDER ACCOUNT')).toBeInTheDocument();
  expect(screen.getByLabelText(/^email$/i)).toHaveValue('ana.new@uep.edu.ph');
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));

  await screen.findByLabelText('Verification code');
  fireEvent.change(screen.getByLabelText('Verification code'), { target: { value: lastBoarderCode('ana.new@uep.edu.ph') } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  await screen.findByLabelText('New password');

  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'fresh2025' } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'fresh2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
  expect(screen.getByText('Passwords don’t match.')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: 'fresh2025' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save new password' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Back to log in' }));
  expect(screen.getByText(/your password has been updated/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'secret123' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  expect(await screen.findByText(/incorrect email or password/i)).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'fresh2025' } });
  fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
});

const feedCard = (name) => screen.queryByRole('article', { name });
const findFeedCard = (name) => screen.findByRole('article', { name });

const postListing = async (name) => {
  goTo(/^post$/i);
  fireEvent.change(await screen.findByLabelText('Boarding house name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Address'), { target: { value: 'Brgy. Mabini, Catarman, Northern Samar' } });
  fireEvent.change(screen.getByLabelText(/^price per month/i), { target: { value: '2100' } });
  fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Quiet rooms for UEP students, five minutes from the gate.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Free WiFi' }));
  fireEvent.click(screen.getByRole('button', { name: /save post/i }));
  fireEvent.click(await screen.findByRole('button', { name: /view on home/i }));
};

test('a new post by an approved owner appears on the owner and boarder Home feeds', async () => {
  renderApp();
  await logIn('owner', 'lourdes.cabal@email.com');
  await postListing('Mabini Student Dorm');
  expect(await findFeedCard('Mabini Student Dorm')).toBeInTheDocument();
  logOut();

  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  expect(await findFeedCard('Mabini Student Dorm')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View Post: Mabini Student Dorm' }));
  expect(await screen.findByRole('heading', { name: 'Mabini Student Dorm' })).toBeInTheDocument();
  expect(screen.getByText('Free WiFi')).toBeInTheDocument();
});

test('listings of owners who are not approved stay off the feed', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await feedLoaded();
  expect(feedCard('Cruz Bedspace')).not.toBeInTheDocument();
  expect(screen.getByText('7 listings', { selector: '[aria-live]' })).toBeInTheDocument();
});

test('the feed is searched and filtered by the server', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await feedLoaded();

  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'studio 2600' } });
  expect(await screen.findByText('2 listings', { selector: '[aria-live]' })).toBeInTheDocument();
  expect(feedCard('Villa Marites Rooms')).toBeInTheDocument();
  expect(feedCard('Sampaguita Annex')).toBeInTheDocument();
  expect(feedCard("Sampaguita Girls' Boarding House")).not.toBeInTheDocument();
});

test('an owner can archive a listing, which hides it from students, and publish it again', async () => {
  window.confirm = () => true;
  renderApp();
  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/profile/i);
  fireEvent.click(await screen.findByRole('button', { name: 'Archive Sampaguita Annex' }));
  expect(await screen.findByText('Archived · hidden from Home')).toBeInTheDocument();
  logOut();

  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await feedLoaded();
  expect(feedCard('Sampaguita Annex')).not.toBeInTheDocument();
  logOut();

  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/profile/i);
  fireEvent.click(await screen.findByRole('button', { name: 'Publish Sampaguita Annex' }));
  await waitFor(() => expect(screen.queryByText('Archived · hidden from Home')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Delete Sampaguita Annex' }));
  await waitFor(() => expect(screen.queryByText('Sampaguita Annex')).not.toBeInTheDocument());
});

test('a listing page opens from its own address, also after a refresh', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');

  cleanup();
  renderApp('/listings/3'); // Villa Marites Rooms
  expect(await screen.findByRole('heading', { name: 'Villa Marites Rooms' })).toBeInTheDocument();

  cleanup();
  renderApp('/listings/999');
  expect(await screen.findByRole('heading', { name: 'Listing not found' })).toBeInTheDocument();
});

test('a refresh keeps a student logged in, on the page they were on', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  expect(JSON.parse(localStorage.getItem('boardease:session'))).toEqual({ role: 'boarder', token: 'boarder-1' });

  cleanup();
  renderApp('/boarder-messages'); // F5 on the Messages page
  expect(screen.getByText(/checking your log-in/i)).toBeInTheDocument();
  expect(await screen.findByRole('complementary', { name: 'Conversations' })).toBeInTheDocument();
  expect(screen.getByText('Ana Reyes')).toBeInTheDocument();
});

test('a refresh keeps an owner logged in and opens their dashboard from the start screen', async () => {
  renderApp();
  await logIn('owner', 'lourdes.cabal@email.com');

  cleanup();
  renderApp('/');
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^post$/i })).toBeInTheDocument();
});

test('logging out, or a token the server rejects, means a refresh shows the start screen', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  logOut();
  expect(localStorage.getItem('boardease:session')).toBeNull();

  cleanup();
  localStorage.setItem('boardease:session', JSON.stringify({ role: 'boarder', token: 'expired-token' }));
  renderApp('/boarder-home');
  expect(await screen.findByRole('button', { name: /log in as boarder/i })).toBeInTheDocument();
  expect(localStorage.getItem('boardease:session')).toBeNull();
});

/* ---------- reviews (Phase 4) ---------- */

const openReviewsOf = async (name) => {
  fireEvent.click(await screen.findByRole('button', { name: `View Post: ${name}` }));
  await screen.findByRole('heading', { name });
  fireEvent.click(screen.getByRole('button', { name: /^review$|see reviews/i }));
  await screen.findByRole('heading', { name: 'Reviews' });
};

test('a listing shows its reviews from the server, with tags and star counts', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await openReviewsOf("Sampaguita Girls' Boarding House");

  expect(screen.getByText('Based on 4 reviews')).toBeInTheDocument();
  expect(screen.getByText('5 stars: 2')).toBeInTheDocument();
  expect(screen.getByText(/Very clean and the owner is super approachable/)).toBeInTheDocument();
  expect(screen.getAllByText('Friendly owner').length).toBeGreaterThan(0);
});

test('a student asks to review, the owner accepts, and the review is posted (and can be deleted)', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await openReviewsOf('Sampaguita Annex');
  expect(screen.getByText('No reviews yet.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /request to review/i }));

  expect(await screen.findByRole('heading', { name: 'Review request sent' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /preview/i })).not.toBeInTheDocument(); // no self-approval
  logOut();

  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/profile/i);
  fireEvent.click(await screen.findByRole('button', { name: "Accept Ana Reyes's request to review Sampaguita Annex" }));
  await waitFor(() => expect(screen.queryByText('Ana Reyes')).not.toBeInTheDocument());
  expect(screen.getByText('Maria Santos')).toBeInTheDocument(); // still waiting
  logOut();

  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await openReviewsOf('Sampaguita Annex');
  expect(screen.getByText('The owner accepted your request')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /write review/i }));

  fireEvent.click(await screen.findByRole('radio', { name: /4 stars/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Clean' }));
  fireEvent.change(screen.getByLabelText('Your review'), { target: { value: 'Nice studio and a very kind owner.' } });
  fireEvent.click(screen.getByRole('button', { name: /submit review/i }));

  expect(await screen.findByRole('heading', { name: 'Thank you for your review!' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /see all reviews/i }));
  expect(await screen.findByText('Nice studio and a very kind owner.')).toBeInTheDocument();
  expect(screen.getByText('Your review')).toBeInTheDocument();
  expect(screen.getByText('Thanks — you already reviewed this place')).toBeInTheDocument();

  goTo(/profile/i);
  fireEvent.click(await screen.findByRole('button', { name: 'Delete your review of Sampaguita Annex' }));
  expect(await screen.findByText(/You have not left a review yet/)).toBeInTheDocument();
});

test('a declined request means the student cannot write a review', async () => {
  renderApp();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await openReviewsOf('Sampaguita Annex');
  fireEvent.click(screen.getByRole('button', { name: /request to review/i }));
  await screen.findByRole('heading', { name: 'Review request sent' });
  logOut();

  await logIn('owner', 'lourdes.cabal@email.com');
  goTo(/messages/i);
  expect(await screen.findByText(/2 students want to review your boarding house/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View requests' }));
  fireEvent.click(await screen.findByRole('button', { name: "Decline Ana Reyes's request to review Sampaguita Annex" }));
  await waitFor(() => expect(screen.queryByText('Ana Reyes')).not.toBeInTheDocument());
  logOut();

  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  await openReviewsOf('Sampaguita Annex');
  expect(screen.getByText('Your review request was declined')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /write review/i })).not.toBeInTheDocument();
});

/* ---------- admin (/admin) ---------- */

const adminSignIn = async (email = 'admin@boardease.local', password = 'admin12345') => {
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
};
const adminTabs = () => within(screen.getByRole('navigation', { name: 'Admin sections' }));

test('/admin has its own sign-in, without the app navigation, and refuses a wrong password', async () => {
  renderApp('/admin');
  expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /log in as/i })).not.toBeInTheDocument();

  await adminSignIn('admin@boardease.local', 'wrong-pass1');
  expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect email or password.');
  expect(localStorage.getItem('boardease:admin')).toBeNull();
});

test('the admin approves an owner and rejects another with a required reason', async () => {
  renderApp('/admin');
  await adminSignIn();

  expect(await screen.findByRole('heading', { name: 'Owner credential review' })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Pedro Cruz' })).toBeInTheDocument();
  expect(adminTabs().getByRole('link', { name: /owner credentials/i })).toHaveTextContent('1');
  // Only the token is stored for the admin.
  expect(localStorage.getItem('boardease:admin')).toBe('admin-token-1');

  // Rejecting needs a reason: the confirm button stays disabled until one is written.
  fireEvent.click(screen.getByRole('button', { name: 'Reject Pedro Cruz' }));
  const confirm = screen.getByRole('button', { name: 'Confirm rejection' });
  expect(confirm).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'The document is expired.' }));
  expect(confirm).toBeEnabled();
  fireEvent.click(confirm);
  expect(await screen.findByText(/Pedro Cruz was rejected/)).toBeInTheDocument();
  expect(await screen.findByText('No owners are waiting for review. New submissions appear here.')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /^Rejected/ }));
  expect(await screen.findByText(/Reason: “The document is expired.”/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Approve Pedro Cruz' }));
  expect(await screen.findByText(/Pedro Cruz was approved/)).toBeInTheDocument();
});

test('the admin session survives a refresh and ends on sign out or when it expires', async () => {
  __acceptSavedAdminToken();
  renderApp('/admin/stats'); // a refresh on the stats tab
  expect(await screen.findByRole('heading', { name: 'System stats' })).toBeInTheDocument();
  expect(await screen.findByRole('article', { name: 'Owners' })).toHaveTextContent('4');
  expect(screen.getByRole('article', { name: 'Reservations' })).toHaveTextContent(/Not tracked yet/);

  fireEvent.click(screen.getByRole('button', { name: 'LOG OUT' }));
  expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeInTheDocument();
  expect(localStorage.getItem('boardease:admin')).toBeNull();

  await adminSignIn();
  // Signing back in returns to the tab the admin was on.
  expect(await screen.findByRole('heading', { name: 'System stats' })).toBeInTheDocument();
  __expireAdminSessions();
  fireEvent.click(adminTabs().getByRole('link', { name: /listings/i }));
  expect(await screen.findByText('Your admin session has ended. Please sign in again.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Admin sign in' })).toBeInTheDocument();
});

test('the admin hides and restores a listing and removes a review', async () => {
  renderApp('/admin/listings');
  await adminSignIn();
  expect(await screen.findByRole('heading', { name: "Sampaguita Girls' Boarding House" })).toBeInTheDocument();
  expect(screen.getByText('Not public: owner not approved')).toBeInTheDocument(); // Cruz Bedspace

  fireEvent.click(screen.getByRole('button', { name: 'Hide Sampaguita Annex' }));
  expect(await screen.findByText('"Sampaguita Annex" is hidden from the feed.')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Restore Sampaguita Annex' }));
  expect(await screen.findByText('"Sampaguita Annex" is published again.')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Search listings'), { target: { value: 'cruz' } });
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Sampaguita Annex' })).not.toBeInTheDocument());
  fireEvent.change(screen.getByLabelText('Search listings'), { target: { value: '' } });

  fireEvent.click(await screen.findByRole('button', { name: 'Reviews (2)' }));
  fireEvent.click(await screen.findByRole('button', { name: "Remove Kevin Lim's review" }));
  await waitFor(() => expect(screen.queryByText(/WiFi is slow at night/)).not.toBeInTheDocument());
  expect(await screen.findByRole('button', { name: 'Hide reviews' })).toBeInTheDocument();
});

test('the student and owner app has no way into the admin console', async () => {
  renderApp();
  expect(screen.queryByText(/admin/i)).not.toBeInTheDocument(); // start screen
  await logIn('owner', 'lourdes.cabal@email.com');
  expect(screen.queryByRole('link', { name: /admin/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /admin/i })).not.toBeInTheDocument();
  logOut();
  await logIn('boarder', 'ana.reyes@uep.edu.ph');
  expect(screen.queryByRole('link', { name: /admin/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /admin/i })).not.toBeInTheDocument();
});

test('an owner or student session does not open the admin console', async () => {
  renderApp();
  await logIn('owner', 'lourdes.cabal@email.com');
  cleanup();
  renderApp('/admin'); // the owner is still signed in (saved session) but is asked for an admin sign-in
  expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeInTheDocument();
});

test('the credentials tab counts waiting owners live and announces new ones on other tabs', async () => {
  const badge = () => adminTabs().getByRole('link', { name: /owner credentials/i });
  renderApp('/admin/stats');
  await adminSignIn();
  await screen.findByRole('navigation', { name: 'Admin sections' });
  expect(await adminTabs().findByLabelText('1 waiting')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument(); // no notice on sign-in

  __submitCredentials(4);
  window.dispatchEvent(new Event('focus')); // coming back to the window asks at once
  expect(await adminTabs().findByLabelText('2 waiting')).toBeInTheDocument();
  expect(await screen.findByText('2 owners are waiting for review')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  expect(await screen.findByRole('heading', { name: 'Ben Ortiz' })).toBeInTheDocument();
  expect(screen.queryByText('2 owners are waiting for review')).not.toBeInTheDocument();

  // Deciding lowers the number at once.
  fireEvent.click(screen.getByRole('button', { name: 'Approve Ben Ortiz' }));
  await waitFor(() => expect(badge()).toHaveTextContent('1'));
  fireEvent.click(await screen.findByRole('button', { name: 'Approve Pedro Cruz' }));
  await waitFor(() => expect(adminTabs().queryByLabelText(/waiting/)).not.toBeInTheDocument());

  // A submission that arrives while the list is open appears without a reload (and without a notice).
  __submitCredentials(3);
  window.dispatchEvent(new Event('focus'));
  expect(await screen.findByRole('heading', { name: 'Rosa Lim' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Review' })).not.toBeInTheDocument();
});

/* ---------- owner approval unlocks the owner screens ---------- */

const UNDER_REVIEW = /Your credentials are under review/;

test('an approved owner sees no "under review" banner', async () => {
  renderApp();
  await logIn('owner', 'lourdes.cabal@email.com');
  await feedLoaded();
  expect(screen.queryByText(UNDER_REVIEW)).not.toBeInTheDocument();
  expect(screen.queryByText(/View-only mode/)).not.toBeInTheDocument();
});

test('the banner goes away as soon as the admin approves, without logging out', async () => {
  __setOwnerCredentials('pedro.cruz@email.com', 'pending');
  renderApp();
  await logIn('owner', 'pedro.cruz@email.com');
  await feedLoaded();
  expect(screen.getByText(UNDER_REVIEW)).toBeInTheDocument();

  __setOwnerCredentials('pedro.cruz@email.com', 'approved'); // the admin approves in /admin
  // Coming back to the tab (e.g. the phone returns to the browser) checks the status again.
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await waitFor(() => expect(screen.queryByText(UNDER_REVIEW)).not.toBeInTheDocument());

  // A refresh (saved session → GET /api/owners/me) keeps the approval.
  cleanup();
  renderApp();
  await feedLoaded();
  expect(screen.queryByText(UNDER_REVIEW)).not.toBeInTheDocument();
});

/* ---------- Profile picture in the top bar, and social links ---------- */

// The account badge in the top bar: the profile picture (an <img>) or the letter badge.
const topBarPicture = () => screen.getByRole('banner').querySelector('img');
const openEditProfile = async () => {
  goTo('Profile');
  fireEvent.click(await screen.findByRole('button', { name: 'Change profile photo' }));
  await screen.findByRole('heading', { name: 'Edit profile' });
};
const choosePicture = (name = 'me.png') => fireEvent.change(screen.getByLabelText('Choose a profile picture'), {
  target: { files: [new File(['png'], name, { type: 'image/png' })] },
});
const saveProfile = async () => {
  fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
  await screen.findByRole('button', { name: 'Change profile photo' }); // back on the profile
};

describe('profile picture and social links', () => {
  beforeEach(() => {
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();
  });

  test.each([
    ['boarder', 'ana.reyes@uep.edu.ph', 'A'],
    ['owner', 'lourdes.cabal@email.com', 'L'],
  ])('a %s sees their new picture in the top bar at once, and the letter again after removing it', async (role, email, letter) => {
    renderApp();
    await logIn(role, email);
    const banner = within(screen.getByRole('banner'));
    expect(topBarPicture()).toBeNull();
    expect(banner.getByText(letter)).toBeInTheDocument();

    await openEditProfile();
    choosePicture();
    await saveProfile();
    await waitFor(() => expect(topBarPicture()).toHaveAttribute('src', expect.stringContaining('/avatar?v=1')));
    expect(within(screen.getByRole('banner')).queryByText(letter)).not.toBeInTheDocument();

    // A newer picture replaces it straight away (a new URL, so nothing stale from the cache).
    await openEditProfile();
    choosePicture('newer.png');
    await saveProfile();
    await waitFor(() => expect(topBarPicture()).toHaveAttribute('src', expect.stringContaining('/avatar?v=2')));

    await openEditProfile();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await saveProfile();
    await waitFor(() => expect(topBarPicture()).toBeNull());
    expect(within(screen.getByRole('banner')).getByText(letter)).toBeInTheDocument();
  });

  test('social links are saved as https:// links and shown as links that open in a new tab', async () => {
    renderApp();
    await logIn('boarder', 'ana.reyes@uep.edu.ph');
    await openEditProfile();
    fireEvent.change(screen.getByLabelText('Facebook'), { target: { value: 'facebook.com/ana.reyes' } });
    fireEvent.change(screen.getByLabelText('Instagram'), { target: { value: '@ana_r' } });
    await saveProfile();

    const facebook = screen.getByRole('link', { name: /Ana Reyes on Facebook: facebook\.com\/ana\.reyes \(opens in a new tab\)/ });
    expect(facebook).toHaveAttribute('href', 'https://facebook.com/ana.reyes');
    expect(facebook).toHaveAttribute('target', '_blank');
    expect(facebook).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: /Ana Reyes on Instagram/ })).toHaveAttribute('href', 'https://www.instagram.com/ana_r');
    expect(screen.queryByRole('link', { name: /Messenger/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Messenger' })).toBeInTheDocument();

    // Edit profile shows the saved full links.
    await openEditProfile();
    expect(screen.getByLabelText('Facebook')).toHaveValue('https://facebook.com/ana.reyes');
  });

  test('a link to another site (or javascript:) is refused with a message on that field', async () => {
    renderApp();
    await logIn('owner', 'lourdes.cabal@email.com');
    await openEditProfile();
    fireEvent.change(screen.getByLabelText('Facebook'), { target: { value: 'javascript:alert(1)' } });
    fireEvent.change(screen.getByLabelText('Instagram'), { target: { value: 'https://evil.example/ana' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByText('Enter a Facebook link that starts with https://')).toBeInTheDocument();
    expect(screen.getByText('That link isn’t on Instagram. Use instagram.com/your.handle')).toBeInTheDocument();
    expect(screen.getByLabelText('Facebook')).toHaveFocus();
    expect(screen.getByLabelText('Facebook')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('heading', { name: 'Edit profile' })).toBeInTheDocument(); // not saved
  });
});

describe('reservations', () => {
  const HOUSE = "Sampaguita Girls' Boarding House";

  const reserveSampaguita = async () => {
    await logIn('boarder', 'ana.reyes@uep.edu.ph');
    await feedLoaded();
    fireEvent.click(within(screen.getByRole('article', { name: HOUSE })).getByRole('button', { name: /view/i }));
    fireEvent.click(await screen.findByRole('button', { name: /^reserve$/i }));
  };

  test('a student reserves, the owner approves (taking a slot), and the student cancels', async () => {
    renderApp();
    await reserveSampaguita();
    fireEvent.click(screen.getByRole('button', { name: /send reservation request/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose your move-in date.');
    fireEvent.change(screen.getByLabelText('Move-in date'), { target: { value: '2027-01-05' } });
    fireEvent.click(screen.getByRole('button', { name: /send reservation request/i }));
    expect(await screen.findByText('Reservation request sent!')).toBeInTheDocument();
    logOut();

    await logIn('owner', 'lourdes.cabal@email.com');
    goTo(/profile/i);
    fireEvent.click(await screen.findByRole('button', { name: `Approve Ana Reyes's reservation at ${HOUSE}` }));
    expect(await screen.findByText('1 students staying')).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('2 slots left')).toHaveLength(2)); // Sampaguita went 3 → 2, like the Annex
    logOut();

    await logIn('boarder', 'ana.reyes@uep.edu.ph');
    goTo(/profile/i);
    expect(await screen.findByText('Approved')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: `Cancel your reservation at ${HOUSE}` }));
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
  });
});

describe('profiles and stats', () => {
  const fillPassword = (current, next) => {
    fireEvent.change(screen.getByLabelText('Current password'), { target: { value: current } });
    fireEvent.change(screen.getByLabelText('New password'), { target: { value: next } });
    fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: next } });
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  };

  test('two owners on the same browser each see only their own profile and numbers', async () => {
    renderApp();
    await logIn('owner', 'lourdes.cabal@email.com');
    await openEditProfile();
    fireEvent.change(screen.getByLabelText('Bio'), { target: { value: 'Lourdes only bio' } });
    fireEvent.change(screen.getByLabelText('Contact number'), { target: { value: '09171234567' } });
    await saveProfile();
    const stats = () => within(screen.getByRole('region', { name: 'Stats' }));
    expect(await stats().findByText('2')).toBeInTheDocument(); // Lourdes has two listings
    logOut();

    // Pedro's credentials are approved for this test, so he reaches the dashboard.
    __setOwnerCredentials('pedro.cruz@email.com', 'approved');
    await logIn('owner', 'pedro.cruz@email.com');
    goTo('Profile');
    expect(await screen.findByRole('heading', { name: 'Pedro Cruz' })).toBeInTheDocument();
    expect(screen.queryByText('Lourdes only bio')).not.toBeInTheDocument();
    expect(await stats().findByText('1')).toBeInTheDocument(); // Pedro has one
  });

  test('changing the password needs the current one, and the new one then logs in', async () => {
    renderApp();
    await logIn('boarder', 'ana.reyes@uep.edu.ph');
    await openEditProfile();
    fillPassword('wrong-pass1', 'newpass123');
    expect(await screen.findByText('Your current password isn’t right.')).toBeInTheDocument();
    fillPassword('secret123', 'newpass123');
    expect(await screen.findByText(/Password changed/)).toBeInTheDocument();
    logOut();

    await logIn('boarder', 'ana.reyes@uep.edu.ph', 'newpass123');
    expect(screen.getByText('Ana Reyes')).toBeInTheDocument();
  });
});

describe('unread messages badge', () => {
  const messagesTab = () => within(screen.getByRole('navigation', { name: 'Main' })).getByRole('button', { name: /messages/i });

  test('shows the count, grows with a notice when a message arrives, and clears once the chat is read', async () => {
    renderApp();
    await logIn('boarder', 'ana.reyes@uep.edu.ph');
    await waitFor(() => expect(messagesTab()).toHaveTextContent('(1 unread)'));
    expect(screen.queryByText(/unread messages|new message/i)).not.toBeInTheDocument(); // no notice on log-in

    __receive('Lourdes Cabal', 'Are you still interested?');
    window.dispatchEvent(new Event('focus')); // coming back to the tab asks at once
    await waitFor(() => expect(messagesTab()).toHaveTextContent('(2 unread)'));
    expect(screen.getByText('You have 2 unread messages')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    await openChat('Lourdes Cabal');
    await waitFor(() => expect(messagesTab()).not.toHaveTextContent('unread'));
    expect(chatList().queryByLabelText(/unread/)).not.toBeInTheDocument();
  });

  test('a message counts for the other side until they read it, also after a reload', async () => {
    renderApp();
    await logIn('boarder', 'ana.reyes@uep.edu.ph');
    goTo(/messages/i);
    await openChat('Lourdes Cabal');
    await sendMessage('See you Saturday.');
    logOut();

    await logIn('owner', 'lourdes.cabal@email.com');
    await waitFor(() => expect(messagesTab()).toHaveTextContent('unread'));
    cleanup();
    renderApp('/owner-home'); // F5: the session and the unread messages are still there
    await screen.findByRole('navigation', { name: 'Main' });
    await waitFor(() => expect(messagesTab()).toHaveTextContent('unread'));

    goTo(/messages/i);
    await openChat('Ana Reyes');
    expect(activeChat().getByText('See you Saturday.')).toBeInTheDocument();
    await waitFor(() => expect(messagesTab()).not.toHaveTextContent('unread'));
  });
});

test('the Back button cannot reopen a log-in screen while signed in', async () => {
  let back;
  function BackButton() {
    const navigate = useNavigate();
    back = () => act(() => { navigate(-1); });
    return null;
  }
  render(<MemoryRouter initialEntries={['/']}><Root /><BackButton /></MemoryRouter>);
  await logIn('owner', 'lourdes.cabal@email.com');

  await back();

  expect(screen.queryByLabelText(/^password$/i)).not.toBeInTheDocument();
  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem('boardease:session')).role).toBe('owner');
});
