# Boardease — UEP Boarding House Reservation System

Boardease is a web prototype that helps University of Eastern Philippines (UEP) students find, compare and reserve boarding houses near campus, and helps boarding house owners post and manage their listings.

The app has two roles:

- **Boarders (students)** browse listings, message owners, send reservation requests and write reviews.
- **Owners** post and edit boarding houses, reply to students and approve or decline review requests.

> Owner and student accounts, owner credentials (Valid ID and Business Permit photos), and **listings with their photos and amenities**, **reviews with their review requests**, **reservations** and **messages** are stored in a **MySQL database** through a small Node.js server. **Profiles** (bio, school/address, social links and the profile picture) are saved in MySQL too.

---

## Features

### Boarder

| Feature | Description |
|---|---|
| Register and log in | Create an account with full name, email, contact number and password, then log in with it. |
| Forgot password | Same three-step recovery as owners: email, 6-digit verification code, new password. |
| Browse listings | Search by name, area, owner or price (e.g. "2000" shows listings at or below ₱2,000). |
| Filter and sort | Filter by price range, gender, room type and zone; sort by price, rating or slots left. |
| Post details | Photo gallery, rent, slots left, distance from UEP, amenities and owner info. |
| Reserve | Send a reservation request (move-in date and optional note), follow its status on the profile, or cancel it. The owner approves or declines it from their profile; approving takes one slot. |
| Messages | Chat with owners from any device; history is kept. Quick replies and typed questions get an instant auto-reply built from the listing details. |
| Reviews | Request to review a boarding house, then write a review with a star rating once the owner accepts. |
| Profile | View and edit name, bio, contact details and social links, and change the password. |

### Owner

| Feature | Description |
|---|---|
| Register and log in | Separate owner account and login. |
| Credential verification | After registering, or on the first login, the owner photographs both a valid ID and a business permit with the device camera. The frame changes shape for each document (landscape card for the ID, portrait page for the permit), only the area inside the frame is saved, and a quick check warns about dark or blurry photos. The dashboard opens only after both credentials are sent. |
| Forgot password | Three-step recovery (shared with boarders): enter email, enter a 6-digit verification code (expires in 10 minutes, 5 tries), then set a new password. |
| Browse (view-only) | See other owners' listings, without reserving or messaging. |
| Post and edit listings | Add up to 10 photos, rent, slots, room type, amenities and a description, with a live preview. |
| Messages | Reply to students from any device. Sending needs approved credentials; an owner still under review can read only. |
| Review requests | Accept or decline a student's request to review a boarding house (Profile → Review requests; Messages shows a reminder). |
| Profile | Edit owner details, change the password, manage "My boarding houses", and see listing, boarder and rating numbers. |

### Auto-reply helper

When a boarder asks about a listing, the server answers straight from the listing data (`server/utils/autoReply.js`):

| Topic | Example question | Answer includes |
|---|---|---|
| Slots | "Is there a vacant slot?" | Slots left and room type |
| Rent | "How much is the monthly rent?" | Monthly rent and main amenities |
| Payment | "What are the payment terms?" | Rent, and that the owner sets deposit and due dates |
| Visit | "Can I schedule a visit?" | Location and distance from UEP; the owner confirms the time |
| Amenities | "Is WiFi included?" | The full amenities list |

Messages the helper can't answer (e.g. "Hi po!") get no auto-reply, so the owner answers them personally.

---

## Tech stack

| Technology | Version | Purpose |
|---|---|---|
| React | 19.3.0 | Builds every screen as function components with hooks (`useState`, `useEffect`, `useMemo`, `useRef`, `useId`). |
| React DOM | 19.3.0 | Renders the app in the browser. |
| Create React App (`react-scripts`) | 5.0.1 | Dev server, production build and test runner (Webpack, Babel and ESLint included). |
| JavaScript (ES6+) with JSX | — | App logic: search, filters, reservations, reviews, messaging and form validation. |
| CSS Modules | built into react-scripts | One stylesheet per component, so class names never clash. |
| Google Fonts (Inter) | — | Typography for all screens. |
| localStorage | browser API | Keeps only the login token after a page refresh. |
| MediaDevices and Canvas APIs | browser APIs | Device camera capture on the Send Credentials screen. |
| Jest and React Testing Library | Jest 27.5.1, RTL 16.3.3 | Automated tests of the login and messaging flows. |

Navigation between screens uses [React Router](https://reactrouter.com/) (`react-router-dom`): each screen has its own URL, such as `/boarder-login` or `/listings/:id`. `src/Root.js` separates the `/admin` console from the student and owner app, and the routes for that app are in `src/App.js`.

---

## Getting started

**Requirements:** [Node.js](https://nodejs.org/) (LTS version), npm, and [XAMPP](https://www.apachefriends.org/) for MySQL.

### 1. Start MySQL

Open the **XAMPP Control Panel** and click **Start** next to **MySQL**. (Apache isn't needed.)

### 2. The admin account

The first time the server starts it creates an admin for the `/admin` console: **admin@boardease.local / admin12345**. To choose your own instead, copy `server/.env.example` to `server/.env` and set `ADMIN_EMAIL` and `ADMIN_PASSWORD` before that first start. Change a password (or add another admin) at any time with:

```bash
npm run admin:password -- admin@boardease.local <new password>
```

`server/.env` is ignored by git, so each group member keeps their own. (`ADMIN_KEY` from earlier versions is no longer used.)

### 3. Install and run

```bash
npm install     # install dependencies (first time only)
npm run dev     # starts the API server (port 5000) and the app (http://localhost:3000) together
```

Or run them in two terminals: `npm run server` in one and `npm start` in the other.

**One address for everything.** The app calls the API at its own address (`/api/…`), and in development the React dev server forwards `/api` to Express on port 5000 (`src/setupProxy.js`). So only port 3000 has to be reachable:

- this computer: <http://localhost:3000>
- a phone on the same Wi-Fi: `http://<this computer's IP>:3000` (the server prints it at start-up). If it doesn't load, allow Node.js through Windows Firewall on private networks.
- a **VS Code Dev Tunnel** (Ports panel → forward port **3000** → set it to Public if others need it): open the `https://….devtunnels.ms` link. No tunnel for port 5000 is needed. Over HTTPS the owner's credential camera works on phones too.

Set `REACT_APP_API_URL` in a root `.env` only to call an API somewhere else (or for a production build served without this proxy).

The first time the server starts, it creates the `boardease` database and its tables automatically. You can see them in phpMyAdmin at <http://localhost/phpmyadmin> (start Apache in XAMPP for that). To create them by hand instead, import `database/schema.sql` in phpMyAdmin.

If your MySQL doesn't use XAMPP's default login (user `root`, no password, port 3306), set `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` or `DB_NAME` before starting the server.

```bash
npm test        # run the automated tests (they don't need MySQL)
npm run build   # create an optimized build in the build/ folder
```

### Demo accounts

**Sample accounts.** On the first start the server loads `database/seed.sql`: six verified owners with seven listings, and twelve students with eleven reviews. Every sample account uses the password **secret123**, for example owner `lourdes.cabal@email.com` and student `ana.reyes@uep.edu.ph`. Maria Santos has one review request waiting for Lourdes Cabal (for Sampaguita Annex).

**Owners** are saved in the database, so you can also register one with **Create an account** on the owner login. The new owner goes straight to the camera step and must send both credentials before the dashboard opens. After that, logging in with the same email and password opens the dashboard directly.

**Students (boarders)** are saved in the database too, so register first with **Create an account** on the student login, then log in with that email and password.

### Approving owners (admin page)

New owners can browse and read their messages, but **cannot send messages, post a boarding house or upload listing pictures until their credentials are approved.**

The admin console is a separate app at <http://localhost:3000/admin>: its own sign-in and layout, with no links to it from the student or owner screens.

1. Sign in with the admin account (see step 2 above).
2. **Owner credentials → Waiting:** check the Valid ID and Business Permit photos (click one for full size), then **Approve**, or **Reject** with a reason (required; the owner sees it on the camera screen).
3. The owner's next screen change picks it up: approved owners can post; rejected owners are sent back to resend both photos.
4. **Listings** hides or restores any listing and removes reviews; **System stats** shows the counts.

Every decision is recorded in `credential_reviews` (admin, decision, reason, time). Admin sessions are in `admin_sessions` (12 hours); the browser keeps only the token (`boardease:admin` in localStorage).

### Suggested demo flow

1. **Boarder:** log in as a student, search and filter listings, open a post and send a reservation request.
2. **Messages:** open the chat with the Sampaguita owner and tap the quick replies to show the auto-reply.
3. **Owner:** on a second device or in a private window, log in as that listing's owner and open Messages. The student's message is there; reply and it appears on the student's screen within a few seconds. (Two normal tabs of one browser share one log-in.)
4. **Reviews:** as the boarder, open a post → **Review** → **Request to review**; as the owner, open **Profile → Review requests** and accept it; then, as the boarder, open the post's reviews again → **Write review**. The listing's rating changes for everyone.
5. **Post a listing:** as the owner, create a new post with photos and check the live preview.
6. **Owner verification:** register a new owner, photograph the Valid ID and then the Business Permit, and send them. The dashboard opens only after that. Open phpMyAdmin to see the new rows in `owners` and `owner_credentials`, and the photos in `server/uploads/`.
7. **Forgot password:** on the boarder or owner login, click **Forgot password?**, enter the registered email, copy the 6-digit code that the **server terminal** prints (`[password reset] … code 123456`), and set a new password. The code expires after 10 minutes and allows 5 wrong tries. The old password and every open session stop working.

**To reset the demo data:** the data is in the MySQL `boardease` database. **This permanently deletes every account, listing, reservation, review and message in it.**

1. Stop the server.
2. In phpMyAdmin, drop the `boardease` database.
3. To remove the old uploaded photos too, delete the `server/uploads/` folder.
4. Start the server again (`npm run dev`). It recreates the database from `database/schema.sql`, loads the sample data from `database/seed.sql` and creates the admin account.

Importing the two SQL files over an existing database does not reset it.

---

## Project structure

```
database/
├── schema.sql                MySQL tables: accounts, sessions, owner credentials, listings, amenities, reviews
└── seed.sql                  Sample owners, students, listings, amenities and reviews (loaded when listings is empty)
server/
├── index.js                  API server (Express): CORS, routers, error handler, start-up
├── db.js                     MySQL connection; creates the tables and loads seed.sql on start
├── middleware/auth.js        Session checks (requireOwner, requireApprovedOwner, requireBoarder, requireAdmin)
├── routes/accounts.js        Register / login / reset password / logout / me, shared by owners and students
├── routes/ownerCredentials.js  Owner credential upload and status
├── routes/admin.js           Admin console API: sign-in, credential review, listings, reviews, stats
├── scripts/adminPassword.js  npm run admin:password (change an admin password / add an admin)
├── routes/reviews.js         Reviews and review requests (request, accept/decline, post, list, delete)
├── routes/reservations.js    Reservations (create, cancel, approve/decline)
├── routes/messages.js        Conversations and messages between students and owners
├── utils/autoReply.js        The auto-reply helper's answers
├── routes/listings.js        Listings feed, details, owner create/edit/archive/delete, photo upload/order
├── utils/credentials.js      Upload rules: only a Valid ID and a Business Permit, real images, right shape
├── utils/http.js             httpError and the async route wrapper
└── uploads/                  Saved credential photos (private) and listings/<id>/ photos (created automatically)
src/
├── App.js                    App state, login/session handling and screen navigation
├── App.test.js               Automated tests (login, registration, messaging, auto-reply, owner credentials, password recovery)
├── api/
│   ├── client.js             Shared request(): server address, session token, 401 → logout
│   ├── listings.js           Listing, photo and amenity calls (feed, details, owner changes)
│   ├── reviews.js            Review and review-request calls
│   ├── reservations.js  messages.js   Reservation and message calls
│   ├── saveListing.js        Saves the post editor: details, photo removals, uploads and order
│   ├── owners.js  boarders.js  Calls to the API server
│   └── __mocks__/owners.js   In-memory fake of the API used by the tests
├── notifications/
│   └── UnreadMessages.jsx    The Messages badge count and the "new message" notice
├── data/
│   ├── messages.js           The student's quick replies
│   └── reviews.js            REVIEW_TAGS (the tags a review may have)
└── components/
    ├── WelcomeRoleSelect/    Choose boarder or owner
    ├── BoarderLogin/  BoarderRegister/
    ├── OwnerLogin/    OwnerRegister/
    ├── Admin/                Standalone admin console (/admin), loaded only when opened
    ├── BoarderHome/          Listing feed, search, filters (FilterDrawer) and listing cards
    ├── BoarderTopBar/        Top navigation bar for both roles
    ├── PostDetails/          Single listing page
    ├── PostEditor/           Owner: create or edit a listing
    ├── Messages/             Inbox and chat for both roles (MessagesPage loads and polls)
    ├── Reviews/  WriteReview/
    ├── Profile/  EditProfile/
    ├── StatusScreens/        Confirmation screens (reservation sent, review submitted, post saved…)
    ├── SendCredentials/  CredentialsUnderReview/   Owner ID capture before the dashboard
    └── shared/               Reusable UI pieces (layout, avatar, buttons, listing photo, password recovery)
```

Each component folder holds its `.jsx` file and its own `.module.css` stylesheet.

---

## Data and persistence

### MySQL database (accounts, credentials, listings)

| Table | What it stores |
|---|---|
| `owners` | Full name, email (unique), contact number and a **bcrypt hash** of the password (never the password itself). |
| `boarders` | Student accounts: same columns as `owners`, with a hashed password. |
| `boarder_sessions` | Student login tokens. |
| `owner_sessions` | Login tokens. The app sends the token with each request instead of the password; tokens expire after 7 days. |
| `owner_credentials` | One row per document per owner: type, file name, size, width × height, SHA-256 fingerprint and review status (`pending`, `approved`, `rejected`). |

**Profiles.** `owners` and `boarders` also hold the profile from **Edit profile**: `bio`, `address` (owners) or `school` (students), `facebook_url`, `instagram_url`, `messenger_url`, and the profile picture (`avatar_file`, `avatar_updated_at`). A database created before this gets the columns automatically on the next server start; existing accounts keep their rows.

- **Profile picture:** JPG, PNG or WebP, under 5 MB, at least 64 px (the file's bytes are checked). Saved under a random name in `server/uploads/avatars/` and served by `GET /api/owners/:id/avatar` or `/api/boarders/:id/avatar`. The URL carries `?v=<time of change>`, so the top bar, the profile and the listing page show a new picture at once. The top bar shows the picture for both students and owners, and the first letter of the name when there is none (or it can't load).
- **Social links:** you can type `facebook.com/your.name`, `www.instagram.com/handle`, `@handle` or just `handle`; the server saves a full `https://` link. Only links on that platform's own site are accepted (Facebook: facebook.com, fb.com, fb.me; Instagram: instagram.com; Messenger: m.me, messenger.com), so `javascript:` links or look-alike sites are refused with a message on the field. The same rules run in the form (`src/utils/socialLinks.js`) and on the server (`server/utils/socialLinks.js`). Links are shown as real links that open in a new tab (`target="_blank" rel="noopener noreferrer"`, named e.g. "Lourdes Cabal on Facebook (opens in a new tab)") on the profile and, for owners, on their listing pages.
- **Change password:** `PUT /api/:role/me/password` (`{ currentPassword, newPassword }`), on the Edit profile screen. It needs the current password, keeps this device logged in and logs out the others. Ten wrong tries per 15 minutes are allowed.
- **Owner numbers:** `GET /api/owners/me/stats` returns the listings, free slots, boarders (approved reservations), pending reservations, review count and average rating of the logged-in owner only.
- **API:** `PUT /api/:role/me/profile` (name, contact number, bio, school/address, links; the email is the log-in and isn't changed here), `POST /api/:role/me/avatar` (multipart field `photo`), `DELETE /api/:role/me/avatar`. Log-in and `GET /api/:role/me` return the profile, so it is loaded again on every log-in and refresh.

**Keeping the credentials clean.** The camera saves only the area inside the on-screen frame, and the server checks every upload before saving it:

- Only two documents are accepted: one **Valid ID** and one **Business Permit**. Any other file, a second ID or a missing document is refused. In the database, `document_type` is an `ENUM('valid_id', 'business_permit')` with one row per owner per document.
- The file must really be a JPG or PNG (its contents are checked, not just its name), under 5 MB, and at least 300 px on its short side.
- The shape must match the document: landscape for the ID card, portrait for the A4 permit.
- The two photos can't be the same image.
- Photos are saved under random names in `server/uploads/<owner id>/`, which isn't a public folder. Sending again replaces the old photos and deletes the old files.

**Listings (Phase 2).** `listings`, `listing_photos`, `amenities` and `listing_amenities` hold every boarding house post. The Home feed shows only listings that are `published` **and** whose owner's credentials are approved, so a post appears on every device as soon as it is saved, and disappears if the owner archives it. Only approved owners can post, and each owner can change only their own listings.

- **Photos:** up to 10 per listing, JPG/PNG/WebP, under 5 MB and at least 200 px on each side (the file's bytes are checked, not its name). They are saved under random names in `server/uploads/listings/<listing id>/` and served by `GET /api/listings/:id/photos/:photoId`. The first photo is the cover; the editor's **Make cover** button changes the order. Deleting a photo or a listing deletes the files too.
- **API:** `GET /api/listings` (search `q`, `gender`, `roomType`, `minPrice`, `maxPrice`, `zones`, `sort`, `page`, `limit`), `GET /api/listings/:id`, `GET /api/amenities`, `GET /api/owners/me/listings`, `POST /api/listings`, `PUT /api/listings/:id`, `PATCH /api/listings/:id/status`, `DELETE /api/listings/:id`, `POST /api/listings/:id/photos`, `DELETE /api/listings/:id/photos/:photoId`, `PATCH /api/listings/:id/photos/order`.
- **Ratings** on listing cards come from the `listing_ratings` view over the `reviews` table.

**Reviews (Phase 4).** `review_requests`, `reviews` and `review_tags`, with the `listing_ratings` view (`review_count`, `average_rating`) computing each listing's rating, so it is never typed in by hand.

- A student can review a listing only after its owner accepts their **review request**: `pending` → `accepted` or `declined` → `reviewed`. One request and one review per student per listing. Posting the review and marking the request `reviewed` happen in one transaction.
- A review has a 1–5 star rating, 10–1,000 characters, and optional tags from a fixed list (`Clean`, `Safe`, `Good value`, `Friendly owner`, `Fast WiFi`, `Near UEP`). A student can delete their own review; the owner's permission still stands, so they may write a new one.
- **API:** `GET /api/listings/:id/reviews`, `POST /api/listings/:id/review-requests`, `GET /api/boarders/me/review-requests`, `POST /api/listings/:id/reviews`, `GET /api/boarders/me/reviews`, `DELETE /api/reviews/:id`, `GET /api/owners/me/review-requests`, `PATCH /api/review-requests/:id`.
- Reviews posted before Phase 4 get a matching `reviewed` request automatically when the server starts.
- `listings.slug` is a short text key for the seven sample listings, which `database/seed.sql` uses to find them. A database created before Phase 2 gets this column automatically on the next server start.

To approve an owner, set `status` to `approved` for both of their rows in `owner_credentials` (e.g. in phpMyAdmin). Their profile then shows **Verified owner** on the next login.

- **Reservations** are in MySQL (`reservations` table): `POST /api/listings/:id/reservations`, `GET /api/boarders/me/reservations`, `POST /api/reservations/:id/cancel`, `GET /api/owners/me/reservations`, `PATCH /api/reservations/:id`. Approving locks the listing row and takes one slot in a transaction, so a full house can't be double-booked.

**Messages (Phase 5).** `conversations` (one per student and listing) and `messages` (sender role and id, body, `is_read`, sent and read times). Both are created automatically when the server starts; existing data is kept. A new database also gets two sample chats for the demo student.

- Only the student and the owner in a conversation can read it. Students start chats; only approved owners can send replies (`403` otherwise).
- Auto-replies are written by the server (`sender_role = 'bot'`), so they can't be faked from the browser.
- The open Messages screen asks for new messages every 3 seconds while the tab is visible.
- Deleting a listing keeps its chats.
- **Unread badge:** the **Messages** tab shows a red number (`9+` above nine) on desktop and phones. It is asked for on log-in, every 4 seconds and when the tab comes back into view, and a small notice appears when it goes up (not while you are on Messages). Unread chats are bold with a red dot in the inbox.
- A new message is saved with `is_read = 0`. Fetching a chat's messages marks what the other side sent as read, so the app fetches only the chat that is on screen. A database made before `is_read` gets the column on the next server start.
- **API:** `GET /api/conversations`, `POST /api/conversations` (`{ listingId }`), `GET /api/conversations/:id/messages?after=`, `POST /api/conversations/:id/messages` (`{ body, topic? }`), `GET /api/messages/unread-count` (`{ unreadCount }`). Each conversation in the list has an `unread_count`.

### Browser localStorage

- **Saved in localStorage:** only the login token. Profiles are loaded from the server on every log-in and refresh.
- **Old browser-only chats and profiles** are not copied to the database; the app removes them on start-up.

---

## Security notes

- **Staying logged in:** after logging in, only the session token (and whether it is an owner or a student) is saved in the browser (`boardease:session` in localStorage). On a refresh the app asks `GET /api/:role/me` who it belongs to. Log out, an expired session (7 days) or a password reset ends it.
- **Passwords:** at least 8 characters with at least one letter and one number, checked by both the forms and the server.
- **Rate limits (per IP, 15 minutes):** 10 failed log-ins, 5 reset-code requests, 20 code checks, 5 failed admin sign-ins, 300 admin requests. Behind the dev proxy each device is still counted separately (X-Forwarded-For, trusted only from this computer). A blocked request gets "Please wait 15 minutes". The counters are kept in memory, so restarting the server clears them.

## Testing

```bash
npm test
```

`src/App.test.js` runs the real app the way a user would:

1. A boarder logs in and sees their own name in the top bar and chat greetings.
2. A registered account rejects a wrong password and accepts the right one.
3. Messages between a boarder and the owner reach both inboxes; chats with other owners stay private.
   A reply appears while the chat is open, an owner who isn't approved can't send, and the Messages badge counts up and clears once the chat is read.
4. Messages are still there after a page refresh.
5. The auto-reply answers all four quick replies from the listing details.
6. The auto-reply answers typed questions, and stays silent when it can't help.
7. Auto-replies reach the owner's inbox, and the owner's own messages never trigger one.
8. A new owner must send credentials (using a simulated camera) before reaching the dashboard, and goes straight to the dashboard on later logins.
9. A newly registered owner goes straight to the camera step, then the dashboard.
10. An owner resets a forgotten password: a wrong code is rejected, a weak password is rejected, the old password stops working and the new one logs in.
11. A boarder resets a forgotten password with the same three steps: mismatched passwords are rejected, the old password stops working and the new one logs in.

---

## Limitations and future work

- **Messages are polled,** not pushed, so a reply can take about 3 seconds to appear. The badge can take up to 4 seconds.
- **No email is sent for password recovery:** there is no email service, so the server prints the verification code in its terminal. Only a SHA-256 hash of the code is stored (`password_resets`). A real system would email it.
- **Admin passwords** are changed from the terminal (`npm run admin:password`); there is no admin password screen yet.
- **Auto-reply is keyword-based:** it matches words, so unusual phrasing may get no answer or an extra one.

---

## Developers

| Name | Role |
|---|---|
| Gabito, Rhea D. | **Backend & Database:** Express REST API, MySQL schema and seed data, authentication and sessions, slot-locked reservations, server auto-reply and admin verification APIs |
| Arce, Rowecker Brent | **Frontend:** React screens, search and multi-filter drawer, listing feed, details and editor, messaging inbox and responsive layouts |
| Espelimbergo, Jerica Mae | **Frontend, UI/UX & System Documentation:** interface layouts, visual design system, component styling, user flow refinement and documentation |

- **Course / Section:** BSIT-3E
- **University:** University of Eastern Philippines

IPT project prototype.
